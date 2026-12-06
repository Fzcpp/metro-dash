import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BEST_KEY } from './config';
import { Sfx } from './audio';
import { Runner } from './runner';
import { World, type PowerUpKind } from './world';
import { centerModel, createSky, createSkyline, mergeModelByMaterial } from './visuals';

type GameState = 'ready' | 'running' | 'paused' | 'crash' | 'over';

const $ = (id: string) => document.getElementById(id)!;
const canvas = $('stage') as HTMLCanvasElement;
const startBtn = $('start-btn') as HTMLButtonElement;
const startOverlay = $('start-overlay');
const pauseOverlay = $('pause-overlay');
const overOverlay = $('over-overlay');
const scoreEl = $('score');
const distanceEl = $('distance');
const coinsEl = $('coins');
const bestEl = $('best');
const startBestEl = $('start-best');
const finalScoreEl = $('final-score');
const finalCoinsEl = $('final-coins');
const finalDistanceEl = $('final-distance');
const finalBestEl = $('final-best');
const soundBtn = $('sound-btn') as HTMLButtonElement;
const pauseBtn = $('pause-btn') as HTMLButtonElement;
const toastEl = $('toast');
const puShield = $('pu-shield');
const puMagnet = $('pu-magnet');
const puX2 = $('pu-x2');
const puMagnetTime = $('pu-magnet-time');
const puX2Time = $('pu-x2-time');
const newRecordEl = $('new-record');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x141027, 42, 180);
scene.add(createSky());
scene.add(createSkyline());

scene.add(new THREE.HemisphereLight(0x94b2ff, 0x2c1a1f, 0.9));
const sun = new THREE.DirectionalLight(0xffb070, 2.5);
sun.position.set(-14, 26, 12);
const fill = new THREE.DirectionalLight(0x6f8cff, 0.55);
fill.position.set(14, 9, -16);
const rim = new THREE.DirectionalLight(0xff5fd0, 0.34);
rim.position.set(-10, 12, -22);
scene.add(sun, fill, rim);

// Slow drifting embers: cheap atmosphere that also sells forward motion.
const MOTE_COUNT = 170;
const motePositions = new Float32Array(MOTE_COUNT * 3);
const moteColors = new Float32Array(MOTE_COUNT * 3);
const motePalette = [0x5ff0ff, 0xffc76b, 0xff4fd8, 0xa9c6ff];
const moteColor = new THREE.Color();
for (let i = 0; i < MOTE_COUNT; i++) {
  motePositions[i * 3] = (Math.random() - 0.5) * 26;
  motePositions[i * 3 + 1] = 0.2 + Math.random() * 9;
  motePositions[i * 3 + 2] = -60 + Math.random() * 72;
  moteColor.setHex(motePalette[i % motePalette.length]);
  moteColors[i * 3] = moteColor.r;
  moteColors[i * 3 + 1] = moteColor.g;
  moteColors[i * 3 + 2] = moteColor.b;
}
const moteGeo = new THREE.BufferGeometry();
moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
moteGeo.setAttribute('color', new THREE.BufferAttribute(moteColors, 3));
const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({
  size: 0.11,
  vertexColors: true,
  transparent: true,
  opacity: 0.62,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
}));
motes.frustumCulled = false;
scene.add(motes);

function updateMotes(dt: number, speed: number): void {
  const position = moteGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < MOTE_COUNT; i++) {
    let z = position.getZ(i) + speed * dt * 0.32;
    if (z > 12) {
      z -= 72;
      position.setX(i, (Math.random() - 0.5) * 26);
      position.setY(i, 0.2 + Math.random() * 9);
    }
    position.setZ(i, z);
  }
  position.needsUpdate = true;
}

const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 500);
let baseX = 0;
let baseY = 5.2;
let baseZ = 8.8;
let lookY = 1.15;

// Bloom sells the neon city; skip it on very narrow phones where fill-rate is
// the limiting factor.
const bloomEnabled = window.innerWidth >= 560
  && new URLSearchParams(location.search).get('bloom') !== '0';
let composer: EffectComposer | null = null;
if (bloomEnabled) {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.52, 0.45, 0.82));
  composer.addPass(new OutputPass());
}

const sfx = new Sfx();
const loader = new GLTFLoader();
let world: World;
let runner: Runner;

const MODEL_ROOT = 'assets/models/generated/';
try {
  const [runnerGltf, barrierGltf, overheadGltf, trainGltf, rampGltf, coinGltf, powerGltf] = await Promise.all([
    loader.loadAsync(`${MODEL_ROOT}metro_runner.glb`),
    loader.loadAsync(`${MODEL_ROOT}metro_barrier.glb`),
    loader.loadAsync(`${MODEL_ROOT}metro_overhead.glb`),
    loader.loadAsync(`${MODEL_ROOT}metro_train.glb`),
    loader.loadAsync(`${MODEL_ROOT}metro_train_ramp.glb`),
    loader.loadAsync(`${MODEL_ROOT}metro_coin.glb`),
    loader.loadAsync(`${MODEL_ROOT}metro_powerups.glb`),
  ]);
  const powerRoot = powerGltf.scene;
  const powerNode = (name: PowerUpKind) => {
    const node = powerRoot.getObjectByName(name);
    if (!node) throw new Error(`metro_powerups.glb missing "${name}"`);
    return centerModel(node);
  };
  world = new World(scene, {
    barrier: mergeModelByMaterial(barrierGltf.scene),
    overhead: mergeModelByMaterial(overheadGltf.scene),
    train: mergeModelByMaterial(trainGltf.scene),
    ramp: mergeModelByMaterial(rampGltf.scene),
    coin: coinGltf.scene,
    powerups: {
      shield: powerNode('shield'),
      magnet: powerNode('magnet'),
      x2: powerNode('x2'),
    },
  });
  runner = new Runner(scene, runnerGltf.scene);
  startBtn.disabled = false;
  startBtn.innerHTML = '开始奔跑 <kbd>Enter</kbd>';
} catch (error) {
  console.error('metro-dash models failed to load', error);
  startBtn.textContent = '模型载入失败';
  throw error;
}

let state: GameState = 'ready';
let crashTimer = 0;
let shake = 0;
let best = readBest();
let lastHudScore = -1;
let lastHudDistance = -1;
let lastHudCoins = -1;
let milestone = 300;
let wasOnRamp = false;

function readBest(): number {
  try {
    return Math.max(0, Number(localStorage.getItem(BEST_KEY) ?? 0) || 0);
  } catch {
    return 0;
  }
}

function saveBest(value: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(value));
  } catch {}
}

function format(n: number): string {
  return Math.floor(n).toLocaleString('zh-CN');
}

function fit(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  if (composer) composer.setSize(w, h);
  const aspect = w / h;
  camera.aspect = aspect;
  if (aspect < 0.92) {
    // Keep the camera below the overhead gantry sign; a high portrait camera
    // looks straight through the first "NIGHT LINE" beam and hides the runner.
    baseY = 6.8;
    baseZ = 14.5;
    lookY = 1.0;
    camera.fov = 58;
  } else {
    baseY = 5.2;
    baseZ = 8.8;
    lookY = 1.15;
    camera.fov = 52;
  }
  camera.position.set(baseX, baseY, baseZ);
  camera.lookAt(0, lookY, -7);
  camera.updateProjectionMatrix();
}

function setState(next: GameState): void {
  state = next;
  document.body.className = `state-${next}`;
  startOverlay.hidden = next !== 'ready';
  pauseOverlay.hidden = next !== 'paused';
  overOverlay.hidden = next !== 'over';
  if (next === 'ready') {
    startBestEl.textContent = format(best);
    newRecordEl.hidden = true;
  }
  if (next === 'over') {
    finalScoreEl.textContent = format(world.score);
    finalCoinsEl.textContent = format(world.coins);
    finalDistanceEl.textContent = `${format(world.distance)} m`;
    finalBestEl.textContent = format(best);
  }
}

function updateHud(force = false): void {
  const score = world.score;
  const distance = Math.floor(world.distance);
  if (force || score !== lastHudScore) {
    scoreEl.textContent = format(score);
    lastHudScore = score;
  }
  if (force || distance !== lastHudDistance) {
    distanceEl.textContent = `${format(distance)} m`;
    lastHudDistance = distance;
  }
  if (force || world.coins !== lastHudCoins) {
    coinsEl.textContent = format(world.coins);
    lastHudCoins = world.coins;
  }
  bestEl.textContent = format(best);
}

function updateSoundButton(): void {
  soundBtn.textContent = sfx.enabled ? '♪' : '×';
  soundBtn.classList.toggle('is-muted', !sfx.enabled);
  soundBtn.setAttribute('aria-label', sfx.enabled ? '关闭音效' : '开启音效');
  soundBtn.title = sfx.enabled ? '关闭音效' : '开启音效';
}

const power = { shield: false, magnet: 0, x2: 0 };

function resetPower(): void {
  power.shield = false;
  power.magnet = 0;
  power.x2 = 0;
  world.magnet = false;
  world.scoreMultiplier = 1;
  runner.setShield(false);
  updatePowerHud();
}

function activatePower(kind: PowerUpKind): void {
  if (kind === 'shield') {
    power.shield = true;
    runner.setShield(true);
    toast('护盾已装备 · 抵挡一次撞击');
  } else if (kind === 'magnet') {
    power.magnet = 8;
    toast('磁铁 · 自动吸取金币');
  } else {
    power.x2 = 12;
    toast('双倍得分 · 12 秒');
  }
  sfx.powerup();
  updatePowerHud();
}

function updatePowerHud(): void {
  puShield.hidden = !power.shield;
  puMagnet.hidden = power.magnet <= 0;
  puX2.hidden = power.x2 <= 0;
  if (power.magnet > 0) puMagnetTime.textContent = `${Math.ceil(power.magnet)}s`;
  if (power.x2 > 0) puX2Time.textContent = `${Math.ceil(power.x2)}s`;
}

function flashNearMiss(): void {
  document.body.classList.add('near-miss');
  window.setTimeout(() => document.body.classList.remove('near-miss'), 220);
}

function startRun(): void {
  sfx.ensure();
  world.reset();
  runner.reset();
  resetPower();
  newRecordEl.hidden = true;
  lastHudScore = -1;
  lastHudDistance = -1;
  lastHudCoins = -1;
  milestone = 300;
  wasOnRamp = false;
  crashTimer = 0;
  shake = 0;
  setState('running');
  updateHud(true);
  sfx.start();
  sfx.startMusic();
}

function pauseRun(): void {
  if (state !== 'running') return;
  sfx.stopMusic();
  setState('paused');
}

function resumeRun(): void {
  if (state !== 'paused') return;
  setState('running');
  sfx.startMusic();
}

function crash(): void {
  if (state !== 'running') return;
  setState('crash');
  crashTimer = 0;
  shake = 1;
  runner.crash();
  sfx.stopMusic();
  sfx.crash();
}

function endRun(): void {
  if (state === 'over') return;
  const isRecord = world.score > best;
  if (isRecord) {
    best = world.score;
    saveBest(best);
  }
  newRecordEl.hidden = !isRecord;
  updateHud(true);
  setState('over');
}

function exitToHub(): void {
  if (window.parent !== window) {
    window.parent.postMessage({ type: 'lowpoly:exit', game: 'metro-dash' }, '*');
    return;
  }
  if (history.length > 1) history.back();
  else window.location.reload();
}

function action(kind: 'left' | 'right' | 'jump' | 'slide'): void {
  if (state !== 'running') return;
  if (kind === 'left' || kind === 'right') {
    if (runner.move(kind === 'left' ? -1 : 1)) sfx.lane();
    return;
  }
  if (kind === 'jump') {
    const jumped = runner.jump();
    if (jumped === 'wall') {
      sfx.climb();
      toast('飞檐走壁 · 攀上车顶');
    } else if (jumped) {
      sfx.jump();
    }
    return;
  }
  if (runner.startSlide()) sfx.slide();
}

function toast(text: string): void {
  toastEl.textContent = text;
  toastEl.hidden = false;
  window.clearTimeout((toast as any)._timer);
  (toast as any)._timer = window.setTimeout(() => {
    toastEl.hidden = true;
  }, 1400);
}

function updateCamera(dt: number): void {
  // Lean the camera toward the wall so the clinging runner stays visible.
  const targetX = runner.x * (runner.wall ? 0.45 : 0.16);
  const follow = 1 - Math.exp(-dt * 4.2);
  camera.position.x += (targetX - camera.position.x) * follow;
  camera.position.y = baseY;
  camera.position.z = baseZ;
  if (shake > 0) {
    shake = Math.max(0, shake - dt * 2.8);
    camera.position.x += (Math.random() - 0.5) * shake * 0.3;
    camera.position.y += (Math.random() - 0.5) * shake * 0.22;
  }
  camera.lookAt(camera.position.x * 0.35, lookY, -7);
}

// ---------------------------------------------------------------- input

window.addEventListener('keydown', event => {
  const code = event.code;
  const handled = [
    'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS',
    'Space', 'Enter', 'KeyP', 'Escape', 'KeyR', 'KeyM',
  ].includes(code);
  if (handled) event.preventDefault();

  if (code === 'KeyM') {
    sfx.toggle();
    updateSoundButton();
    return;
  }

  if (code === 'Enter' || code === 'Space') {
    if (state === 'ready' || state === 'over') { startRun(); return; }
    if (state === 'paused') { resumeRun(); return; }
    if (state === 'running' && code === 'Space') action('jump');
    return;
  }

  if (code === 'KeyP' || code === 'Escape') {
    if (state === 'running') pauseRun();
    else if (state === 'paused') resumeRun();
    return;
  }

  if (code === 'KeyR') {
    if (state === 'over') startRun();
    return;
  }

  if (state !== 'running') return;
  if (code === 'ArrowLeft' || code === 'KeyA') action('left');
  else if (code === 'ArrowRight' || code === 'KeyD') action('right');
  else if (code === 'ArrowUp' || code === 'KeyW') action('jump');
  else if (code === 'ArrowDown' || code === 'KeyS') action('slide');
});

let swipeStart: { x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', event => {
  swipeStart = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture?.(event.pointerId);
});
canvas.addEventListener('pointerup', event => {
  if (!swipeStart || state !== 'running') { swipeStart = null; return; }
  const dx = event.clientX - swipeStart.x;
  const dy = event.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(dx) < 26 && Math.abs(dy) < 26) return;
  if (Math.abs(dx) > Math.abs(dy)) action(dx < 0 ? 'left' : 'right');
  else action(dy < 0 ? 'jump' : 'slide');
});
canvas.addEventListener('pointercancel', () => { swipeStart = null; });

$('touch-pad').addEventListener('pointerdown', event => {
  const target = (event.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
  if (!target) return;
  event.preventDefault();
  action(target.dataset.action as 'left' | 'right' | 'jump' | 'slide');
});

$('start-btn').addEventListener('click', startRun);
$('resume-btn').addEventListener('click', resumeRun);
$('pause-restart').addEventListener('click', startRun);
$('pause-exit').addEventListener('click', exitToHub);
$('again-btn').addEventListener('click', startRun);
$('over-exit').addEventListener('click', exitToHub);
pauseBtn.addEventListener('click', () => {
  if (state === 'running') pauseRun();
  else if (state === 'paused') resumeRun();
});
soundBtn.addEventListener('click', () => {
  sfx.toggle();
  updateSoundButton();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && state === 'running') pauseRun();
});

// A small debug handle, consistent with boxhead's window.__game. The hub
// itself never depends on it, but it makes smoke tests much easier.
(window as any).__metro = {
  world,
  runner,
  sfx,
  camera,
  scene,
  start: startRun,
  pause: pauseRun,
  get state() { return state; },
  get best() { return best; },
};

// ---------------------------------------------------------------- loop

window.addEventListener('resize', fit);

fit();
runner.reset();
setState('ready');
updateSoundButton();
updateHud(true);

// Small capture/testing helpers; the normal hub entry has no query string.
const debugParams = new URLSearchParams(location.search);
if (debugParams.get('hud') === '0') $('hud').style.display = 'none';
if (debugParams.get('autostart') === '1') startRun();

const clock = new THREE.Clock();
function frame(): void {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (state === 'running' || state === 'crash') {
    sfx.setIntensity(Math.min(1, world.distance / 4000));
    world.magnet = power.magnet > 0;
    world.scoreMultiplier = power.x2 > 0 ? 2 : 1;
    const frozen = state === 'crash';
    const result = world.update(dt, runner.x, runner.y, runner.height, frozen, runner.ignoredObstacle);
    const surface = world.getSurface(runner.x, runner.y);
    const wallCandidate = world.getWall(runner.x, runner.y);
    runner.update(dt, world.speed, state, surface, wallCandidate);

    if (runner.onRamp && !wasOnRamp) {
      sfx.wallRun();
      toast('沿坡道冲上车顶');
    }
    if (wasOnRamp && !runner.onRamp && runner.y >= 2.0) {
      world.addBonus(30);
      sfx.climb();
      toast('车顶 +30');
    }
    wasOnRamp = runner.onRamp;
    if (runner.wallStarted) {
      world.addBonus(40);
      sfx.wallRun();
      toast('飞檐走壁 +40');
    }
    if (runner.wallEnded) {
      world.addBonus(25);
      sfx.climb();
      toast('攀上车顶 +25');
    }

    if (result.picked > 0) sfx.coin();
    if (result.nearMiss > 0) {
      sfx.nearMiss();
      flashNearMiss();
      toast(`擦身而过 +${result.nearMiss * 15}`);
    }
    if (result.powerup) activatePower(result.powerup);

    const hit = frozen ? null : world.checkCollision(runner.x, runner.y, runner.height, runner.ignoredObstacle);
    if (hit && state === 'running') {
      if (power.shield) {
        power.shield = false;
        runner.setShield(false);
        world.removeObstacle(hit);
        sfx.shieldBreak();
        shake = 0.65;
        toast('护盾抵挡了撞击');
      } else {
        crash();
      }
    }

    if (state === 'running') {
      if (power.magnet > 0) {
        power.magnet = Math.max(0, power.magnet - dt);
        if (power.magnet === 0) toast('磁铁结束');
      }
      if (power.x2 > 0) {
        power.x2 = Math.max(0, power.x2 - dt);
        if (power.x2 === 0) toast('双倍得分结束');
      }
      world.magnet = power.magnet > 0;
      world.scoreMultiplier = power.x2 > 0 ? 2 : 1;
      updatePowerHud();
    }

    if (state === 'crash') {
      crashTimer += dt;
      if (crashTimer > 0.95) endRun();
    }
    if (world.distance >= milestone && state === 'running') {
      toast(`速度提升 · ${milestone} m`);
      milestone += 300;
    }
    updateHud();
  } else {
    runner.update(dt, 0, state);
  }

  updateCamera(dt);
  updateMotes(dt, state === 'running' ? world.speed : 0);
  if (composer) composer.render();
  else renderer.render(scene, camera);
}

requestAnimationFrame(frame);
