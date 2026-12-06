import * as THREE from 'three';
import { GRAVITY, JUMP_VELOCITY, LANE_X, PLAYER_HEIGHT, SLIDE_HEIGHT } from './config';
import { makeShadow } from './visuals';
import type { Obstacle, Surface, WallCandidate } from './world';

type RunnerState = 'ready' | 'running' | 'paused' | 'crash' | 'over';

type PartParent = 'torso' | 'head' | 'armL' | 'armR' | 'legL' | 'legR';

/**
 * Low-poly runner. The visual parts come from `assets/models/src/metro_runner.forma`
 * (exported to GLB) and are reparented onto simple runtime joint groups for the
 * run / jump / slide poses. No character boxes are authored in TypeScript.
 */
export class Runner {
  readonly root = new THREE.Group();
  readonly shadow: THREE.Mesh;

  lane = 1;
  x = 0;
  y = 0;
  vy = 0;
  slide = 0;
  surfaceY = 0;
  wall: { obstacle: Obstacle; side: -1 | 1 } | null = null;
  onRamp = false;
  rampObstacle: Obstacle | null = null;
  wallStarted = false;
  wallEnded = false;
  private targetX = 0;
  private phase = 0;
  private crashTime = 0;
  private jumpBuffer = 0;
  private wallTime = 0;
  private wallCooldown = 0;
  private lateralIntent = 0;
  private state: RunnerState = 'ready';

  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private shieldBubble: THREE.Mesh;
  private bodyMeshes: THREE.Mesh[] = [];
  private overlayActive = false;

  constructor(scene: THREE.Scene, template: THREE.Object3D) {
    this.build(template);
    // The forma model faces +Z by convention; the endless track runs toward -Z.
    this.root.rotation.y = Math.PI;
    scene.add(this.root);
    this.shadow = makeShadow(1.8, 0.5);
    this.shadow.position.set(0, 0.014, 0);
    scene.add(this.shadow);
  }

  private build(template: THREE.Object3D): void {
    this.root.add(this.body);

    this.legL.position.set(-0.145, 0.82, 0);
    this.legR.position.set(0.145, 0.82, 0);
    this.torso.position.set(0, 0.84, 0);
    this.head.position.set(0, 1.52, 0);
    this.armL.position.set(-0.34, 1.38, 0);
    this.armR.position.set(0.34, 1.38, 0);
    this.body.add(this.legL, this.legR, this.torso, this.head, this.armL, this.armR);

    const pivots: Record<PartParent, [number, number, number]> = {
      torso: [0, 0.84, 0],
      head: [0, 1.52, 0],
      armL: [-0.34, 1.38, 0],
      armR: [0.34, 1.38, 0],
      legL: [-0.145, 0.82, 0],
      legR: [0.145, 0.82, 0],
    };
    const groups: Record<PartParent, THREE.Group> = {
      torso: this.torso,
      head: this.head,
      armL: this.armL,
      armR: this.armR,
      legL: this.legL,
      legR: this.legR,
    };

    const attach = (name: string, parent: PartParent): void => {
      const source = template.getObjectByName(name) as THREE.Mesh | undefined;
      if (!source) throw new Error(`metro_runner.glb missing part "${name}"`);
      source.updateWorldMatrix(true, false);
      const geo = source.geometry.clone().applyMatrix4(source.matrixWorld);
      geo.computeBoundingBox();
      const center = new THREE.Vector3();
      geo.boundingBox!.getCenter(center);
      geo.translate(-center.x, -center.y, -center.z);
      const mesh = new THREE.Mesh(geo, source.material as THREE.Material | THREE.Material[]);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.bodyMeshes.push(mesh);
      const pivot = pivots[parent];
      mesh.position.set(center.x - pivot[0], center.y - pivot[1], center.z - pivot[2]);
      groups[parent].add(mesh);
    };

    for (const name of ['torso', 'collar', 'pack', 'pack_glow', 'scarf']) attach(name, 'torso');
    for (const name of ['head', 'hair', 'cap', 'brim', 'eye_l', 'eye_r', 'pupil_l', 'pupil_r']) attach(name, 'head');
    for (const name of ['arm_l', 'hand_l']) attach(name, 'armL');
    for (const name of ['arm_r', 'hand_r']) attach(name, 'armR');
    for (const name of ['leg_l', 'shoe_l', 'sole_l']) attach(name, 'legL');
    for (const name of ['leg_r', 'shoe_r', 'sole_r']) attach(name, 'legR');

    this.shieldBubble = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.08, 1),
      new THREE.MeshBasicMaterial({
        color: 0x5ff0ff,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.shieldBubble.position.y = 1.0;
    this.shieldBubble.visible = false;
    this.shieldBubble.renderOrder = 2;
    this.root.add(this.shieldBubble);
  }

  setShield(active: boolean): void {
    this.shieldBubble.visible = active;
  }

  reset(): void {
    this.x = 0;
    this.y = 0;
    this.vy = 0;
    this.lane = 1;
    this.targetX = LANE_X[1];
    this.slide = 0;
    this.surfaceY = 0;
    this.wall = null;
    this.onRamp = false;
    this.rampObstacle = null;
    this.wallStarted = false;
    this.wallEnded = false;
    this.wallTime = 0;
    this.wallCooldown = 0;
    this.lateralIntent = 0;
    this.phase = 0;
    this.crashTime = 0;
    this.jumpBuffer = 0;
    this.state = 'ready';
    this.shieldBubble.visible = false;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, Math.PI, 0);
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.body.scale.set(1, 1, 1);
    this.shadow.position.set(0, 0.014, 0);
    this.shadow.visible = true;
    this.shadow.scale.setScalar(1);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.5;
  }

  get height(): number { return this.slide > 0 ? SLIDE_HEIGHT : PLAYER_HEIGHT; }
  get alive(): boolean { return this.state !== 'crash' && this.state !== 'over'; }
  get wallObstacle(): Obstacle | null { return this.wall?.obstacle ?? null; }
  /** The train side being wall-run, which must not count as a collision. */
  get ignoredObstacle(): Obstacle | null { return this.wall?.obstacle ?? this.rampObstacle; }

  move(dir: -1 | 1): boolean {
    if (this.wall) {
      // Stepping away from the train drops off the side; stepping into it is
      // already blocked by the wall itself.
      if (dir === this.wall.side) {
        this.wall = null;
        this.surfaceY = 0;
        this.vy = 0;
        this.wallCooldown = 0.35;
        this.wallEnded = true;
        this.targetX = LANE_X[this.lane];
      }
      return true;
    }
    const next = Math.max(0, Math.min(2, this.lane + dir));
    if (next === this.lane) return false;
    this.lane = next;
    this.targetX = LANE_X[next];
    // A lane change while airborne is what lets the runner grab a train side.
    this.lateralIntent = 0.34;
    return true;
  }

  jump(): 'jump' | 'wall' | false {
    if (this.state !== 'running') return false;
    if (this.wall) {
      // Wall jump: pop up onto the roof of the train we are holding onto.
      const obstacle = this.wall.obstacle;
      this.wall = null;
      this.wallCooldown = 0.3;
      this.y = obstacle.top + 0.02;
      this.surfaceY = obstacle.top;
      this.vy = 0;
      this.slide = 0;
      this.jumpBuffer = 0;
      this.lateralIntent = 0;
      this.targetX = LANE_X[obstacle.lane];
      return 'wall';
    }
    if (this.y > this.surfaceY + 0.01) {
      // Buffer the press; it fires on the first grounded frame.
      this.jumpBuffer = 0.16;
      return false;
    }
    // Jumping cancels a slide immediately; this is the responsive choice.
    this.slide = 0;
    this.jumpBuffer = 0;
    // A normal jump cannot reach a train roof: ramps and wall jumps are the
    // intended ways up.
    this.vy = JUMP_VELOCITY;
    return 'jump';
  }

  startSlide(): boolean {
    if (this.state !== 'running') return false;
    if (this.wall) {
      this.wall = null;
      this.surfaceY = 0;
      this.vy = 0;
      this.wallCooldown = 0.3;
      this.wallEnded = true;
      this.targetX = LANE_X[this.lane];
    }
    // Down always works immediately, including in mid-air: the runner tucks
    // into the slide pose and is slammed into the ground instead of waiting
    // for the jump arc to finish.
    this.slide = Math.max(this.slide, 0.58);
    if (this.y > this.surfaceY + 0.01) this.vy = Math.min(this.vy, -14);
    return true;
  }

  crash(): void {
    this.state = 'crash';
    this.wall = null;
    this.onRamp = false;
    this.rampObstacle = null;
    this.crashTime = 0;
    this.vy = 0;
    this.y = 0;
    this.surfaceY = 0;
    this.slide = 0;
    this.body.rotation.z = 0;
  }

  update(
    dt: number,
    speed: number,
    state: RunnerState,
    surface: Surface = { y: 0, obstacle: null },
    wallCandidate: WallCandidate | null = null,
  ): void {
    this.state = state;
    this.wallStarted = false;
    this.wallEnded = false;
    const groundY = this.wall ? 0 : surface.y;
    this.surfaceY = groundY;

    if (state === 'running') {
      this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
      this.lateralIntent = Math.max(0, this.lateralIntent - dt);
      this.wallCooldown = Math.max(0, this.wallCooldown - dt);
      this.rampObstacle = surface.obstacle?.ramp && this.y > 0.05 && this.y < surface.obstacle.top - 0.05
        ? surface.obstacle
        : null;
      this.onRamp = this.rampObstacle !== null;

      if (this.wall) {
        const obstacle = this.wall.obstacle;
        this.wallTime += dt;
        const stillThere = Math.abs(obstacle.z) < obstacle.depth * 0.5 - 0.15;
        if (!stillThere || this.wallTime > 2.4) {
          // End of the car: vault up onto the roof rather than falling through
          // the side of the next one.
          this.wall = null;
          this.wallCooldown = 0.3;
          this.y = obstacle.top;
          this.surfaceY = obstacle.top;
          this.vy = 0;
          this.targetX = LANE_X[obstacle.lane];
          this.wallEnded = true;
        } else {
          // Sit clear of the train silhouette so the camera can actually see
          // the runner instead of hiding it behind the near car.
          const edge = obstacle.width * 0.5 + 0.32;
          const wallX = LANE_X[obstacle.lane] + this.wall.side * edge;
          // Keep the generic lane easing from pulling the runner back inside
          // the train body while the wall run is active.
          this.targetX = wallX;
          this.x += (wallX - this.x) * (1 - Math.exp(-dt * 18));
          const targetY = 1.12 + Math.sin(this.phase * 1.4) * 0.035;
          this.y += (targetY - this.y) * (1 - Math.exp(-dt * 10));
          this.vy = 0;
        }
      } else if (
        wallCandidate && this.lateralIntent > 0 && this.wallCooldown <= 0
        && this.y > 0.12 && this.y < 1.95
      ) {
        this.wall = { obstacle: wallCandidate.obstacle, side: wallCandidate.side };
        this.wallTime = 0;
        this.vy = 0;
        this.y = Math.max(0.3, Math.min(1.2, this.y));
        this.wallStarted = true;
      } else if (this.y <= groundY + 0.01 && this.vy <= 0) {
        this.y = groundY;
        this.vy = 0;
        if (this.jumpBuffer > 0) {
          this.jumpBuffer = 0;
          this.vy = JUMP_VELOCITY;
        }
      } else {
        this.vy -= GRAVITY * dt;
        this.y += this.vy * dt;
        if (this.y <= groundY) {
          this.y = groundY;
          this.vy = 0;
        }
      }

      if (this.slide > 0) this.slide = Math.max(0, this.slide - dt);
      this.phase += dt * (6.5 + speed * 0.55);
    } else if (state === 'crash') {
      this.wall = null;
      this.crashTime += dt;
    } else {
      this.phase += dt * 2.2;
    }

    this.x += (this.targetX - this.x) * (1 - Math.exp(-dt * 16));
    this.root.position.x = this.x;
    this.root.position.y = this.y;

    const lean = (this.targetX - this.x) * 0.22;
    const sliding = this.slide > 0;
    const onWall = this.wall !== null;
    if (onWall !== this.overlayActive) {
      // The train would otherwise hide the runner behind its near end. While
      // clinging to the side, draw the character over the car so the wall run
      // stays readable from the chase camera.
      this.overlayActive = onWall;
      for (const mesh of this.bodyMeshes) {
        mesh.renderOrder = onWall ? 6 : 0;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          material.depthTest = !onWall;
          material.needsUpdate = true;
        }
      }
    }
    const run = state === 'running' && !sliding;
    const swing = run ? Math.sin(this.phase) * 0.82 : 0;
    const bob = run ? Math.abs(Math.sin(this.phase)) * 0.045 : Math.sin(this.phase) * 0.015;

    this.body.position.y = onWall ? 0 : bob;
    this.body.scale.set(1, sliding ? 0.62 : 1, 1);
    // The body is rolled so the feet point into the train while the runner
    // keeps facing down the track.
    this.body.rotation.z = onWall ? -this.wall!.side * Math.PI / 2 : lean;
    this.body.rotation.x = onWall ? 0 : sliding ? -0.28 : state === 'crash' ? 0.35 : 0;

    if (state === 'crash') {
      const t = Math.min(1, this.crashTime * 2.2);
      this.root.rotation.z = t * 1.1;
      this.root.rotation.x = t * 0.7;
      this.root.position.y = Math.sin(Math.min(Math.PI, t * Math.PI)) * 0.6;
      this.legL.rotation.x = -0.7;
      this.legR.rotation.x = 0.4;
      this.armL.rotation.x = -1.2;
      this.armR.rotation.x = 1.1;
    } else if (onWall) {
      this.legL.rotation.x = swing * 1.15;
      this.legR.rotation.x = -swing * 1.15;
      this.armL.rotation.x = -swing * 1.35 - 0.25;
      this.armR.rotation.x = swing * 1.35 - 0.25;
    } else if (sliding) {
      this.legL.rotation.x = -0.7;
      this.legR.rotation.x = 0.4;
      this.armL.rotation.x = 0.65;
      this.armR.rotation.x = -0.4;
    } else if (this.y > this.surfaceY + 0.05) {
      this.legL.rotation.x = -0.55;
      this.legR.rotation.x = 0.45;
      this.armL.rotation.x = -1.2;
      this.armR.rotation.x = -1.2;
    } else if (state === 'running') {
      this.legL.rotation.x = swing;
      this.legR.rotation.x = -swing;
      this.armL.rotation.x = -swing * 0.9;
      this.armR.rotation.x = swing * 0.9;
    } else {
      this.legL.rotation.x = 0;
      this.legR.rotation.x = 0;
      this.armL.rotation.x = 0;
      this.armR.rotation.x = 0;
    }

    this.shadow.position.x = this.x;
    this.shadow.position.y = this.surfaceY + 0.014;
    this.shadow.visible = !onWall;
    const lift = Math.min(1, (this.y - this.surfaceY) / 2.4);
    this.shadow.scale.setScalar(1 - lift * 0.32);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.5 - lift * 0.24;

    if (this.shieldBubble.visible) {
      this.shieldBubble.rotation.y += dt * 1.4;
      this.shieldBubble.rotation.x += dt * 0.5;
      const pulse = 1 + Math.sin(this.phase * 1.7) * 0.035;
      this.shieldBubble.scale.setScalar(pulse);
    }
  }
}
