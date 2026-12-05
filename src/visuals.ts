import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Shared runtime-generated textures and low-poly geometry helpers. */

let blob: THREE.Texture | null = null;
let glow: THREE.Texture | null = null;

function canvasTexture(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w = 128, h = 128): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.shared = true;
  return texture;
}

export function getBlobTexture(): THREE.Texture {
  if (!blob) {
    blob = canvasTexture((ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,.9)');
      g.addColorStop(.4, 'rgba(0,0,0,.5)');
      g.addColorStop(.75, 'rgba(0,0,0,.14)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
  }
  return blob;
}

export function getGlowTexture(): THREE.Texture {
  if (!glow) {
    glow = canvasTexture((ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(.18, 'rgba(255,255,255,.7)');
      g.addColorStop(.48, 'rgba(255,255,255,.18)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
  }
  return glow;
}

export function makeShadow(size: number, opacity = 0.45): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: getBlobTexture(),
    transparent: true,
    depthWrite: false,
    color: 0x000000,
    opacity,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.012;
  mesh.renderOrder = 1;
  return mesh;
}

/** Adds a per-vertex colour to a geometry, used by merged building meshes. */
export function paint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  geo.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

export function box(
  w: number, h: number, d: number,
  x: number, y: number, z: number,
  color?: THREE.ColorRepresentation,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(x, y, z);
  return color === undefined ? geo : paint(geo, color);
}

export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('mergeGeometries failed');
  parts.forEach(part => part.dispose());
  return merged;
}

export function makeSignTexture(text: string, accent = '#5ff0ff'): THREE.Texture {
  return canvasTexture((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(5, 9, 20, .92)';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(95, 240, 255, .35)';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.font = '700 42px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = accent;
    ctx.shadowBlur = 18;
    ctx.fillStyle = accent;
    ctx.fillText(text, w / 2, h / 2 + 2);
  }, 512, 128);
}

/**
 * Low-poly dusk sky: vertex-coloured inside of a sphere. Keeps the scene cheap
 * and gives the endless track a strong horizon silhouette.
 */
export function createSky(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'sky';

  const geo = new THREE.SphereGeometry(260, 24, 16);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const top = new THREE.Color(0x050817);
  const mid = new THREE.Color(0x141231);
  const violet = new THREE.Color(0x3a1747);
  const horizon = new THREE.Color(0xff8a4c);
  const below = new THREE.Color(0x04050c);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 260;
    if (y <= -0.02) {
      c.copy(below);
    } else if (y < 0.08) {
      c.copy(horizon).lerp(violet, Math.min(1, y / 0.08));
    } else if (y < 0.34) {
      c.copy(violet).lerp(mid, (y - 0.08) / 0.26);
    } else {
      c.copy(mid).lerp(top, Math.min(1, (y - 0.34) / 0.55));
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    side: THREE.BackSide,
    vertexColors: true,
    fog: false,
    depthWrite: false,
  }));
  dome.renderOrder = -20;
  group.add(dome);

  // Stars in a shallow band above the horizon.
  const starPositions: number[] = [];
  for (let i = 0; i < 260; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 180 + Math.random() * 55;
    const y = 18 + Math.random() * 120;
    starPositions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius - 40);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: 0xc7d6ff,
    size: 1.1,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    fog: false,
    sizeAttenuation: true,
  }));
  stars.renderOrder = -10;
  group.add(stars);

  const sun = new THREE.Mesh(
    new THREE.CircleGeometry(13, 24),
    new THREE.MeshBasicMaterial({ color: 0xffb15a, fog: false }),
  );
  sun.position.set(-58, 34, -206);
  group.add(sun);

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowTexture(),
    color: 0xff9a5a,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  }));
  glow.position.copy(sun.position);
  glow.scale.setScalar(88);
  group.add(glow);

  return group;
}

/** Distant skyline silhouette behind the moving track. */
export function createSkyline(): THREE.Mesh {
  const palette = [0x11142a, 0x171732, 0x1c1432, 0x101a28, 0x211735];
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 54; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const w = 6 + Math.random() * 14;
    const h = 12 + Math.random() * 42;
    const d = 6 + Math.random() * 12;
    const x = side * (24 + Math.random() * 90);
    const z = -150 - Math.random() * 80;
    parts.push(box(w, h, d, x, h / 2 - 2, z, palette[i % palette.length]));
  }
  const mesh = new THREE.Mesh(
    mergeParts(parts),
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0,
      flatShading: true,
    }),
  );
  mesh.name = 'skyline';
  return mesh;
}
