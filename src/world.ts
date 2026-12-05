import * as THREE from 'three';
import { CHUNK_LEN, LANE_X, MAX_SPEED, PLAYER_DEPTH, PLAYER_WIDTH, START_SPEED, TRACK_WIDTH } from './config';
import { box, getBlobTexture, makeSignTexture, mergeParts } from './visuals';

type ObstacleKind = 'barrier' | 'overhead' | 'train';

interface Chunk {
  group: THREE.Group;
  z: number;
}

interface Obstacle {
  kind: ObstacleKind;
  mesh: THREE.Group;
  lane: number;
  z: number;
  prevZ: number;
  width: number;
  depth: number;
  bottom: number;
  top: number;
}

interface Coin {
  mesh: THREE.Object3D;
  z: number;
  baseY: number;
}

export interface WorldModels {
  barrier: THREE.Object3D;
  overhead: THREE.Object3D;
  train: THREE.Object3D;
  coin: THREE.Object3D;
}

export interface WorldUpdate {
  hit: Obstacle | null;
  picked: number;
}

export class World {
  distance = 0;
  speed = START_SPEED;
  coins = 0;

  private scene: THREE.Scene;
  private models: WorldModels;
  private chunks: Chunk[] = [];
  private obstacles: Obstacle[] = [];
  private coinItems: Coin[] = [];
  private chunkSerial = 0;

  private matTrack = new THREE.MeshStandardMaterial({ color: 0x24283a, roughness: 0.95, metalness: 0.03, flatShading: true });
  private matSleeper = new THREE.MeshStandardMaterial({ color: 0x5b4438, roughness: 0.9, metalness: 0.02, flatShading: true });
  private matRail = new THREE.MeshStandardMaterial({ color: 0x9da8b8, roughness: 0.34, metalness: 0.72, flatShading: true });
  private matBarrier = new THREE.MeshStandardMaterial({ color: 0x343b4e, roughness: 0.84, metalness: 0.08, flatShading: true });
  private matBuilding = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0, flatShading: true });
  private matWindow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true });
  private matLampPole = new THREE.MeshStandardMaterial({ color: 0x1b2030, roughness: 0.5, metalness: 0.55, flatShading: true });
  private matGlow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true });
  private matGantry = new THREE.MeshStandardMaterial({ color: 0x263147, roughness: 0.5, metalness: 0.4, flatShading: true });
  private matSign = new THREE.MeshBasicMaterial({
    map: makeSignTexture('NIGHT LINE', '#5ff0ff'),
    toneMapped: false,
    transparent: true,
    side: THREE.DoubleSide,
  });
  private obstacleShadowMat = new THREE.MeshBasicMaterial({
    map: getBlobTexture(), transparent: true, depthWrite: false, color: 0x000000, opacity: 0.42,
  });

  constructor(scene: THREE.Scene, models: WorldModels) {
    this.scene = scene;
    this.models = models;
    this.reset();
  }

  reset(): void {
    for (const chunk of this.chunks) this.disposeChunk(chunk);
    for (const obstacle of this.obstacles) this.disposeObstacle(obstacle);
    for (const coin of this.coinItems) this.scene.remove(coin.mesh);
    this.chunks = [];
    this.obstacles = [];
    this.coinItems = [];
    this.distance = 0;
    this.speed = START_SPEED;
    this.coins = 0;
    this.chunkSerial = 0;

    const firstCenter = 6;
    for (let i = 0; i < 8; i++) {
      this.createChunk(firstCenter - i * CHUNK_LEN, i >= 2);
    }
  }

  update(dt: number, runnerX: number, runnerY: number, runnerHeight: number, frozen = false): WorldUpdate {
    if (!frozen) {
      this.distance += this.speed * dt;
      this.speed = Math.min(MAX_SPEED, START_SPEED + this.distance * 0.014);
    }
    const move = frozen ? 0 : this.speed * dt;

    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const chunk = this.chunks[i];
      chunk.z += move;
      chunk.group.position.z = chunk.z;
      if (chunk.z > 22 + CHUNK_LEN / 2) {
        this.disposeChunk(chunk);
        this.chunks.splice(i, 1);
        // Attach the replacement behind the current farthest chunk. Using a
        // fixed spawn coordinate would open a gap as the whole world scrolls.
        const farthest = this.chunks[this.chunks.length - 1];
        if (farthest) this.createChunk(farthest.z - CHUNK_LEN, true);
      }
    }

    let hit: Obstacle | null = null;
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obstacle = this.obstacles[i];
      obstacle.prevZ = obstacle.z;
      obstacle.z += move;
      obstacle.mesh.position.z = obstacle.z;

      if (!frozen && !hit && this.hits(obstacle, runnerX, runnerY, runnerHeight)) hit = obstacle;
      if (obstacle.z > 18) {
        this.disposeObstacle(obstacle);
        this.obstacles.splice(i, 1);
      }
    }

    let picked = 0;
    for (let i = this.coinItems.length - 1; i >= 0; i--) {
      const coin = this.coinItems[i];
      coin.z += move;
      coin.mesh.position.z = coin.z;
      coin.mesh.rotation.y += dt * 3.2;
      coin.mesh.position.y = coin.baseY + Math.sin(this.distance * 0.8 + coin.z) * 0.06;

      if (!frozen && Math.abs(coin.z) < 0.6 && Math.abs(coin.mesh.position.x - runnerX) < 0.62) {
        this.scene.remove(coin.mesh);
        this.coinItems.splice(i, 1);
        this.coins++;
        picked++;
        continue;
      }
      if (coin.z > 14) {
        this.scene.remove(coin.mesh);
        this.coinItems.splice(i, 1);
      }
    }

    return { hit, picked };
  }

  get score(): number {
    return Math.floor(this.distance * 8 + this.coins * 25);
  }

  private hits(obstacle: Obstacle, x: number, y: number, height: number): boolean {
    const halfWidth = (obstacle.width + PLAYER_WIDTH) * 0.5;
    if (Math.abs(x - LANE_X[obstacle.lane]) > halfWidth) return false;
    if (y >= obstacle.top - 0.02 || y + height <= obstacle.bottom + 0.02) return false;
    const halfDepth = obstacle.depth * 0.5;
    const zMin = Math.min(obstacle.prevZ, obstacle.z) - halfDepth;
    const zMax = Math.max(obstacle.prevZ, obstacle.z) + halfDepth;
    return zMax > -PLAYER_DEPTH * 0.5 && zMin < PLAYER_DEPTH * 0.5;
  }

  private createChunk(z: number, withObstacles: boolean): void {
    const group = new THREE.Group();
    group.position.z = z;

    const base = new THREE.Mesh(new THREE.BoxGeometry(TRACK_WIDTH + 1.4, 0.4, CHUNK_LEN), this.matTrack);
    base.position.y = -0.22;
    group.add(base);

    const sleepers: THREE.BufferGeometry[] = [];
    const rails: THREE.BufferGeometry[] = [];
    for (let lane = 0; lane < 3; lane++) {
      const laneX = LANE_X[lane];
      for (let i = 0; i < 9; i++) {
        const zz = -CHUNK_LEN / 2 + (i + 0.5) * (CHUNK_LEN / 9);
        sleepers.push(box(2.25, 0.06, 0.25, laneX, 0.025, zz));
      }
      rails.push(box(0.07, 0.08, CHUNK_LEN, laneX - 0.57, 0.075, 0));
      rails.push(box(0.07, 0.08, CHUNK_LEN, laneX + 0.57, 0.075, 0));
    }
    group.add(new THREE.Mesh(mergeParts(sleepers), this.matSleeper));
    group.add(new THREE.Mesh(mergeParts(rails), this.matRail));

    const barriers: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      barriers.push(box(0.5, 0.55, CHUNK_LEN, side * (TRACK_WIDTH / 2 + 0.35), 0.275, 0));
      for (let i = 0; i < 5; i++) {
        barriers.push(box(0.62, 0.72, 0.18, side * (TRACK_WIDTH / 2 + 0.35), 0.36, -CHUNK_LEN / 2 + 3 + i * 5.5));
      }
    }
    group.add(new THREE.Mesh(mergeParts(barriers), this.matBarrier));

    const buildingParts: THREE.BufferGeometry[] = [];
    const windowParts: THREE.BufferGeometry[] = [];
    const buildingPalette = [0x1d2342, 0x242b4d, 0x31284a, 0x172d3a, 0x3b2a50, 0x20213b];
    const windowPalette = [0xffc76b, 0x5ff0ff, 0xff4fd8, 0xa9c6ff];
    let buildingIndex = 0;
    for (const side of [-1, 1]) {
      for (let b = 0; b < 2; b++) {
        const w = 3.2 + Math.random() * 3.2;
        const d = 4.2 + Math.random() * 5;
        const h = 7 + Math.random() * 15;
        const bx = side * (7.2 + Math.random() * 5.5);
        const bz = -CHUNK_LEN / 2 + 4.5 + Math.random() * (CHUNK_LEN - 9);
        const color = buildingPalette[buildingIndex++ % buildingPalette.length];
        buildingParts.push(box(w, h, d, bx, h / 2, bz, color));
        const roofColor = new THREE.Color(color).multiplyScalar(1.45).getHex();
        buildingParts.push(box(w + 0.35, 0.35, d + 0.35, bx, h + 0.17, bz, roofColor));

        const innerX = bx - side * (w / 2 + 0.05);
        const rows = 3;
        const cols = 3;
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++) {
            if (Math.random() < 0.22) continue;
            const wy = 1.8 + row * (h - 3.2) / rows;
            const wz = bz + (col - 1) * d * 0.27;
            const wc = windowPalette[(row + col + buildingIndex) % windowPalette.length];
            windowParts.push(box(0.1, 0.36, 0.55, innerX, wy, wz, wc));
          }
        }
        if (buildingIndex % 2 === 0) {
          const neon = buildingIndex % 4 === 0 ? 0xff4fd8 : 0x5ff0ff;
          windowParts.push(box(0.09, h * 0.66, 0.12, innerX, h * 0.52, bz + d / 2 - 0.35, neon));
        }
      }
    }
    group.add(new THREE.Mesh(mergeParts(buildingParts), this.matBuilding));
    group.add(new THREE.Mesh(mergeParts(windowParts), this.matWindow));

    const lampPoles: THREE.BufferGeometry[] = [];
    const lampBulbs: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const lx = side * (TRACK_WIDTH / 2 + 1.05);
      for (const zz of [-9, 4]) {
        lampPoles.push(box(0.12, 4.7, 0.12, lx, 2.35, zz));
        lampPoles.push(box(1.1, 0.1, 0.1, lx - side * 0.5, 4.65, zz));
        lampBulbs.push(box(0.2, 0.14, 0.2, lx - side * 1.0, 4.54, zz, (zz + side) % 2 === 0 ? 0xffc76b : 0x5ff0ff));
      }
    }
    group.add(new THREE.Mesh(mergeParts(lampPoles), this.matLampPole));
    group.add(new THREE.Mesh(mergeParts(lampBulbs), this.matGlow));

    if (this.chunkSerial % 2 === 0) {
      const gantryParts: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        gantryParts.push(box(0.18, 7.8, 0.18, side * (TRACK_WIDTH / 2 + 1.05), 3.9, 0));
      }
      gantryParts.push(box(TRACK_WIDTH + 2.4, 0.2, 0.2, 0, 7.75, 0));
      const gantry = new THREE.Mesh(mergeParts(gantryParts), this.matGantry);
      group.add(gantry);
      // Keep the sign above the portrait camera's sight line; at 5.6m it used
      // to fill the middle of a narrow screen and hide the track ahead.
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 0.86), this.matSign);
      sign.position.set(0, 7.2, 0.13);
      group.add(sign);
    }
    this.chunkSerial++;
    this.scene.add(group);
    this.chunks.push({ group, z });
    if (withObstacles) this.spawnEvent(z);
  }

  private spawnEvent(chunkZ: number): void {
    const eventZ = chunkZ + (Math.random() * 8 - 4);
    const doubleChance = Math.min(0.55, 0.13 + this.distance / 3200);
    const blockedCount = Math.random() < doubleChance ? 2 : 1;
    const laneOrder = [0, 1, 2].sort(() => Math.random() - 0.5);
    const blocked = laneOrder.slice(0, blockedCount);
    const safe = laneOrder.slice(blockedCount)[0] ?? laneOrder[2];

    for (let i = 0; i < blocked.length; i++) {
      const kind = this.rollObstacle();
      this.createObstacle(kind, blocked[i], eventZ + i * 1.2);
    }

    const count = 4 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) {
      this.createCoin(safe, eventZ - 2.8 + i * 1.35);
    }
  }

  private rollObstacle(): ObstacleKind {
    const roll = Math.random();
    if (roll < 0.38) return 'barrier';
    if (roll < 0.68) return 'overhead';
    return 'train';
  }

  private createObstacle(kind: ObstacleKind, lane: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(LANE_X[lane], 0, z);
    const model = this.models[kind].clone(true);
    group.add(model);

    const specs: Record<ObstacleKind, { width: number; depth: number; bottom: number; top: number; shadow: number }> = {
      barrier: { width: 1.8, depth: 0.55, bottom: 0, top: 1.02, shadow: 1.1 },
      overhead: { width: 1.95, depth: 0.55, bottom: 1.32, top: 2.18, shadow: 1.1 },
      train: { width: 1.86, depth: 4.8, bottom: 0, top: 2.14, shadow: 5.3 },
    };
    const spec = specs[kind];
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.width + 0.35, spec.shadow),
      this.obstacleShadowMat,
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    shadow.renderOrder = 1;
    group.add(shadow);

    this.scene.add(group);
    this.obstacles.push({
      kind, mesh: group, lane, z, prevZ: z,
      width: spec.width, depth: spec.depth, bottom: spec.bottom, top: spec.top,
    });
  }

  private createCoin(lane: number, z: number): void {
    const mesh = this.models.coin.clone(true);
    mesh.position.set(LANE_X[lane], 1.02, z);
    mesh.rotation.z = Math.PI / 4;
    this.scene.add(mesh);
    this.coinItems.push({ mesh, z, baseY: 1.02 });
  }

  private disposeChunk(chunk: Chunk): void {
    this.scene.remove(chunk.group);
    chunk.group.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
  }

  private disposeObstacle(obstacle: Obstacle): void {
    // The obstacle model is cloned from a shared GLB template; its geometry and
    // materials are reused by the next clone, so only detach it here.
    this.scene.remove(obstacle.mesh);
  }
}
