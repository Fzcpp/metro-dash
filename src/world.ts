import * as THREE from 'three';
import { CHUNK_LEN, LANE_X, MAX_SPEED, PLAYER_DEPTH, PLAYER_HEIGHT, PLAYER_WIDTH, START_SPEED, TRACK_WIDTH } from './config';
import { box, getBlobTexture, makeSignTexture, mergeModelToVertexColors, mergeParts } from './visuals';

type ObstacleKind = 'barrier' | 'overhead' | 'train';
export type PowerUpKind = 'shield' | 'magnet' | 'x2';
const MAX_COINS = 96;
const RAMP_LEN = 3.8;

interface Chunk {
  group: THREE.Group;
  z: number;
}

export interface Obstacle {
  kind: ObstacleKind;
  mesh: THREE.Group;
  lane: number;
  z: number;
  prevZ: number;
  width: number;
  depth: number;
  bottom: number;
  top: number;
  cars: number;
  ramp: boolean;
  nearMissed: boolean;
}

export interface Surface {
  y: number;
  obstacle: Obstacle | null;
}

export interface WallCandidate {
  obstacle: Obstacle;
  side: -1 | 1;
}

interface Coin {
  lane: number;
  x: number;
  y: number;
  z: number;
  baseY: number;
  spin: number;
}

interface PowerUpItem {
  kind: PowerUpKind;
  mesh: THREE.Object3D;
  z: number;
  baseY: number;
  spin: number;
}

export interface WorldModels {
  barrier: THREE.Object3D;
  overhead: THREE.Object3D;
  train: THREE.Object3D;
  ramp: THREE.Object3D;
  coin: THREE.Object3D;
  powerups: Record<PowerUpKind, THREE.Object3D>;
}

export interface WorldUpdate {
  picked: number;
  nearMiss: number;
  powerup: PowerUpKind | null;
}

export class World {
  distance = 0;
  speed = START_SPEED;
  coins = 0;
  nearMisses = 0;
  magnet = false;
  scoreMultiplier = 1;
  private doubleBonus = 0;
  private bonusScore = 0;

  private scene: THREE.Scene;
  private models: WorldModels;
  private chunks: Chunk[] = [];
  private obstacles: Obstacle[] = [];
  private coinItems: Coin[] = [];
  private powerupItems: PowerUpItem[] = [];
  private chunkSerial = 0;
  private coinMesh: THREE.InstancedMesh;
  private coinDummy = new THREE.Object3D();
  private coinSpin = 0;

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
    const coinGeo = mergeModelToVertexColors(models.coin);
    this.coinMesh = new THREE.InstancedMesh(
      coinGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.72,
        roughness: 0.22,
        emissive: 0x3a2200,
        emissiveIntensity: 0.4,
        flatShading: true,
      }),
      MAX_COINS,
    );
    this.coinMesh.count = 0;
    this.coinMesh.frustumCulled = false;
    scene.add(this.coinMesh);
    this.reset();
  }

  reset(): void {
    for (const chunk of this.chunks) this.disposeChunk(chunk);
    for (const obstacle of this.obstacles) this.disposeObstacle(obstacle);
    for (const item of this.powerupItems) this.scene.remove(item.mesh);
    this.chunks = [];
    this.obstacles = [];
    this.coinItems = [];
    this.powerupItems = [];
    this.coinMesh.count = 0;
    this.coinMesh.instanceMatrix.needsUpdate = true;
    this.distance = 0;
    this.speed = START_SPEED;
    this.coins = 0;
    this.nearMisses = 0;
    this.doubleBonus = 0;
    this.bonusScore = 0;
    this.scoreMultiplier = 1;
    this.magnet = false;
    this.chunkSerial = 0;

    const firstCenter = 6;
    for (let i = 0; i < 8; i++) {
      this.createChunk(firstCenter - i * CHUNK_LEN, i >= 2);
    }
  }

  update(
    dt: number,
    runnerX: number,
    runnerY: number,
    runnerHeight: number,
    frozen = false,
    ignoredObstacle: Obstacle | null = null,
  ): WorldUpdate {
    const distanceDelta = frozen ? 0 : this.speed * dt;
    if (!frozen) {
      this.distance += distanceDelta;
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

    let nearMiss = 0;
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obstacle = this.obstacles[i];
      obstacle.prevZ = obstacle.z;
      obstacle.z += move;
      obstacle.mesh.position.z = obstacle.z;

      if (!frozen && obstacle !== ignoredObstacle && !obstacle.nearMissed && obstacle.prevZ <= 0.5 && obstacle.z > 0.5) {
        // A roof runner is already on top of the train, not brushing past it.
        if (obstacle.kind === 'train' && runnerY >= obstacle.top - 0.02) continue;
        const lateral = Math.abs(runnerX - LANE_X[obstacle.lane]);
        const halfWidth = (obstacle.width + PLAYER_WIDTH) * 0.5;
        const sideClose = lateral > halfWidth - 0.03 && lateral < halfWidth + 0.55;
        const jumpClose = lateral < halfWidth && runnerY > 0.5 && runnerY < obstacle.top + 0.45;
        const slideClose = lateral < halfWidth && runnerHeight < PLAYER_HEIGHT - 0.2
          && runnerY + runnerHeight < obstacle.bottom + 0.4;
        if (sideClose || jumpClose || slideClose) {
          obstacle.nearMissed = true;
          nearMiss++;
        }
      }

      if (obstacle.z > 18) {
        this.disposeObstacle(obstacle);
        this.obstacles.splice(i, 1);
      }
    }

    let picked = 0;
    this.coinSpin += dt * 3.2;
    const runnerCenterY = runnerY + 0.9;
    for (let i = this.coinItems.length - 1; i >= 0; i--) {
      const coin = this.coinItems[i];
      const previousZ = coin.z;
      coin.z += move;

      // The magnet is a local pickup radius, not a global lane snap. Coins
      // outside it stay in their lane; coins inside curve toward the runner in
      // 3D and fly into the collection radius.
      // Only coins ahead of (or level with) the runner are attracted; a coin
      // that already passed is not dragged sideways behind the player.
      const inRange = this.magnet
        && coin.z > -8 && coin.z < 0.4
        && Math.abs(coin.x - runnerX) < 5
        && Math.abs(coin.y - runnerCenterY) < 1.6;
      const targetX = inRange ? runnerX : LANE_X[coin.lane];
      const targetY = inRange ? runnerCenterY : coin.baseY;
      const ease = Math.min(1, dt * (inRange ? 10 : 5));
      coin.x += (targetX - coin.x) * ease;
      coin.y += (targetY - coin.y) * ease;

      coin.spin += dt * 3.2;
      // Swept z check so a coin cannot tunnel through the runner at high speed.
      const closeZ = this.magnet ? (coin.z > -1.0 && coin.z < 0.9) : (previousZ <= 0.6 && coin.z >= -0.6);
      const closeX = Math.abs(coin.x - runnerX) < (this.magnet ? 0.95 : 0.62);
      const closeY = Math.abs(coin.y - runnerCenterY) < 0.95;
      if (!frozen && closeZ && closeX && closeY) {
        this.coinItems.splice(i, 1);
        this.coins++;
        picked++;
        continue;
      }
      if (coin.z > 14) this.coinItems.splice(i, 1);
    }

    this.coinMesh.count = this.coinItems.length;
    for (let i = 0; i < this.coinItems.length; i++) {
      const coin = this.coinItems[i];
      this.coinDummy.position.set(
        coin.x,
        coin.y + Math.sin(this.distance * 0.8 + coin.z) * 0.06,
        coin.z,
      );
      this.coinDummy.rotation.set(0, coin.spin, Math.PI / 4);
      this.coinDummy.updateMatrix();
      this.coinMesh.setMatrixAt(i, this.coinDummy.matrix);
    }
    this.coinMesh.instanceMatrix.needsUpdate = true;

    let powerup: PowerUpKind | null = null;
    for (let i = this.powerupItems.length - 1; i >= 0; i--) {
      const item = this.powerupItems[i];
      item.z += move;
      item.mesh.position.z = item.z;
      item.mesh.position.y = item.baseY + Math.sin(this.distance * 0.9 + item.z) * 0.08;
      item.mesh.rotation.y += dt * 2.5;
      if (!frozen && Math.abs(item.z) < 0.8 && Math.abs(item.mesh.position.x - runnerX) < 0.85) {
        this.scene.remove(item.mesh);
        this.powerupItems.splice(i, 1);
        powerup = item.kind;
        continue;
      }
      if (item.z > 14) {
        this.scene.remove(item.mesh);
        this.powerupItems.splice(i, 1);
      }
    }

    this.nearMisses += nearMiss;
    if (!frozen && this.scoreMultiplier > 1) {
      this.doubleBonus += (distanceDelta * 8 + picked * 25 + nearMiss * 15) * (this.scoreMultiplier - 1);
    }

    return { picked, nearMiss, powerup };
  }

  /**
   * Highest solid surface under the runner right now. Trains are the only
   * elevated surface; a jump that reaches the roof is caught here instead of
   * being treated as a side collision.
   */
  getSurface(x: number, y: number): Surface {
    let surface: Surface = { y: 0, obstacle: null };
    for (const obstacle of this.obstacles) {
      if (obstacle.kind !== 'train') continue;
      if (Math.abs(x - LANE_X[obstacle.lane]) > obstacle.width * 0.5 + 0.12) continue;
      const near = obstacle.z + obstacle.depth * 0.5;
      // A ramp is walkable from track level: the runner is carried up its
      // slope, which is the intended way onto a roof.
      if (obstacle.ramp && near > -RAMP_LEN - 0.2 && near < 0.2) {
        const height = this.rampHeight(obstacle);
        if (y <= height + 0.32 && height > surface.y) surface = { y: height, obstacle };
      }
      // Keep the roof under the runner until the whole car has passed the
      // player's collision box, otherwise falling off the back clips it.
      if (Math.abs(obstacle.z) > obstacle.depth * 0.5 + 0.7) continue;
      if (y < obstacle.top - 0.34) continue;
      if (obstacle.top > surface.y) surface = { y: obstacle.top, obstacle };
    }
    return surface;
  }

  /** A train side close enough to grab while airborne. */
  getWall(x: number, y: number): WallCandidate | null {
    if (y < 0.45 || y > 1.95) return null;
    let best: WallCandidate | null = null;
    let bestGap = Infinity;
    for (const obstacle of this.obstacles) {
      if (obstacle.kind !== 'train') continue;
      if (Math.abs(obstacle.z) > obstacle.depth * 0.5 - 0.1) continue;
      const dx = x - LANE_X[obstacle.lane];
      const distance = Math.abs(dx);
      const edge = obstacle.width * 0.5;
      if (distance < edge + 0.02 || distance > edge + 0.9) continue;
      const gap = Math.abs(distance - edge);
      if (gap < bestGap) {
        bestGap = gap;
        best = { obstacle, side: dx > 0 ? 1 : -1 };
      }
    }
    return best;
  }

  /** Height of the ramp deck under the runner as the train passes. */
  private rampHeight(obstacle: Obstacle): number {
    const near = obstacle.z + obstacle.depth * 0.5;
    return THREE.MathUtils.clamp((near + RAMP_LEN) / RAMP_LEN, 0, 1) * obstacle.top;
  }

  checkCollision(x: number, y: number, height: number, ignoredObstacle: Obstacle | null): Obstacle | null {
    for (const obstacle of this.obstacles) {
      if (obstacle === ignoredObstacle) continue;
      if (this.hits(obstacle, x, y, height)) return obstacle;
    }
    return null;
  }

  addBonus(points: number): void {
    this.bonusScore += points;
  }

  removeObstacle(obstacle: Obstacle): void {
    const index = this.obstacles.indexOf(obstacle);
    if (index < 0) return;
    this.disposeObstacle(obstacle);
    this.obstacles.splice(index, 1);
  }

  get score(): number {
    return Math.floor(this.distance * 8 + this.coins * 25 + this.nearMisses * 15 + this.doubleBonus + this.bonusScore);
  }

  private hits(obstacle: Obstacle, x: number, y: number, height: number): boolean {
    const halfWidth = (obstacle.width + PLAYER_WIDTH) * 0.5;
    if (Math.abs(x - LANE_X[obstacle.lane]) > halfWidth) return false;
    if (y >= obstacle.top - 0.02 || y + height <= obstacle.bottom + 0.02) return false;
    if (obstacle.kind === 'train' && obstacle.ramp) {
      const near = obstacle.z + obstacle.depth * 0.5;
      if (near > -RAMP_LEN - 0.2 && near < 0.3 && y <= this.rampHeight(obstacle) + 0.18) return false;
    }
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

    if (this.distance > 90 && Math.random() < 0.17) {
      const kinds: PowerUpKind[] = ['shield', 'magnet', 'x2'];
      this.createPowerup(kinds[(Math.random() * kinds.length) | 0], safe, eventZ - 5.2);
    }

    // A late-game slalom: the safe lane changes once, with 9m to make the
    // switch. The coins show the required route.
    if (this.distance > 240 && Math.random() < 0.28) {
      const routeB = (safe + 1 + ((Math.random() * 2) | 0)) % 3;
      for (let lane = 0; lane < 3; lane++) {
        if (lane === routeB) continue;
        this.createObstacle(this.rollObstacle(), lane, eventZ + 9 + lane * 0.25);
      }
      for (let i = 0; i < 5; i++) {
        this.createCoin(routeB, eventZ + 4.2 + i * 1.25);
      }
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

    const specs: Record<ObstacleKind, { width: number; depth: number; bottom: number; top: number; shadow: number }> = {
      barrier: { width: 1.8, depth: 0.55, bottom: 0, top: 0.98, shadow: 1.1 },
      overhead: { width: 1.95, depth: 0.55, bottom: 1.52, top: 2.14, shadow: 1.1 },
      train: { width: 1.86, depth: 4.8, bottom: 0, top: 2.50, shadow: 5.3 },
    };
    const spec = specs[kind];

    // Trains are one to three cars long. Longer trains give the side-grab
    // enough runway to feel like a wall run instead of a single-frame trick.
    const carLength = 4.8;
    const carGap = 0.12;
    const roll = Math.random();
    const cars = kind === 'train' ? (roll < 0.35 ? 1 : roll < 0.75 ? 2 : 3) : 1;
    const depth = kind === 'train' ? cars * carLength + (cars - 1) * carGap : spec.depth;
    for (let i = 0; i < cars; i++) {
      const car = this.models[kind].clone(true);
      if (kind === 'train') car.position.z = (i - (cars - 1) / 2) * (carLength + carGap);
      group.add(car);
    }
    const hasRamp = kind === 'train' && Math.random() < 0.48;
    if (hasRamp) {
      const ramp = this.models.ramp.clone(true);
      // The slope sits *ahead* of the car: its high end is flush with the roof
      // at the train's front edge, its low end 3.8m further toward the player.
      ramp.position.z = depth * 0.5 + 1.4;
      group.add(ramp);
    }

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.width + 0.35, kind === 'train' ? depth + 0.5 : spec.shadow),
      this.obstacleShadowMat,
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    shadow.renderOrder = 1;
    shadow.userData.lowpolyShadow = true;
    group.add(shadow);

    this.scene.add(group);
    this.obstacles.push({
      kind, mesh: group, lane, z, prevZ: z,
      width: spec.width, depth, bottom: spec.bottom, top: spec.top,
      cars, ramp: hasRamp, nearMissed: false,
    });

    if (kind === 'train') {
      // A coin trail climbing the ramp makes the boarding route obvious from
      // a distance, then the roof trail continues the reward.
      if (hasRamp) {
        const near = z + depth * 0.5;
        for (let i = 0; i < 4; i++) {
          this.createCoin(lane, near + 3.3 - i * 0.9, 1.30 + i * 0.60);
        }
      }
      const count = Math.floor(depth / 1.35);
      for (let i = 0; i < count; i++) {
        this.createCoin(lane, z - depth * 0.5 + 0.9 + i * 1.35, spec.top + 0.64);
      }
    }
  }

  private createCoin(lane: number, z: number, baseY = 1.02, x = LANE_X[lane]): void {
    if (this.coinItems.length >= MAX_COINS) return;
    this.coinItems.push({
      lane,
      x,
      y: baseY,
      z,
      baseY,
      spin: Math.random() * Math.PI * 2,
    });
  }

  private createPowerup(kind: PowerUpKind, lane: number, z: number): void {
    const mesh = this.models.powerups[kind].clone(true);
    mesh.position.set(LANE_X[lane], 1.1, z);
    this.scene.add(mesh);
    this.powerupItems.push({ kind, mesh, z, baseY: 1.1, spin: 0 });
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
    // materials are reused by the next clone. Only the per-instance shadow
    // plane is owned by this clone.
    this.scene.remove(obstacle.mesh);
    obstacle.mesh.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.userData.lowpolyShadow) mesh.geometry.dispose();
    });
  }
}
