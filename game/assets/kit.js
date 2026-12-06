// Low-poly toolkit shared by every asset: palette, flat-shaded materials and
// helpers for faceted, slightly irregular shapes (the look of the style refs).

import * as THREE from '../vendor/three.module.min.js?v=48';

export { THREE };

/** Soft, sunny low-poly palette (from the style references). */
export const PAL = {
  sky: 0x4fb3ff, white: 0xf4f1ea, cloud: 0xffffff, snow: 0xf2f4f7,
  grass: 0x8cc63f, grassDark: 0x5c9e3a, leaf: 0x9ccc3b, leafDark: 0x6aa33a, pine: 0x2f6b3a, pineDark: 0x24563a,
  trunk: 0x7a4a2a, rock: 0x8c8f99, rockDark: 0x6a6d78, cliff: 0xa0603a, cliffDark: 0x7a4628, sand: 0xe8c98a,
  water: 0x36c5d6, waterDeep: 0x2a9fc0, asphalt: 0x4a4e57, stripe: 0xf7f3e8,
  red: 0xe8533a, orange: 0xf39c4a, yellow: 0xf7c948, blue: 0x3c78d8, glass: 0x7fd3ff, navy: 0x2b3a55,
  purple: 0x8a5cd6, black: 0x26262b, metal: 0xc9ced6, roof: 0xb8452f,
};

const cache = new Map();
/** Flat-shaded material per colour (shared). */
export function mat(color, opts = {}) {
  const key = `${color}|${JSON.stringify(opts)}`;
  if (!cache.has(key)) cache.set(key, new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts }));
  return cache.get(key);
}

const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** Nudge vertices for an irregular, hand-made facet look (deterministic). */
export function jitter(geo, amount = 0.15, seed = 1, { keepBottom = false } = {}) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  const p = geo.attributes.position;
  const moved = new Map();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    if (!moved.has(key)) {
      const s = seed * 13.1 + x * 3.7 + y * 5.3 + z * 7.9;
      const lock = keepBottom && y <= geo.boundingBox?.min.y + 1e-3;
      moved.set(key, lock ? [0, 0, 0] : [(hash(s) - 0.5) * amount, (hash(s + 1) - 0.5) * amount, (hash(s + 2) - 0.5) * amount]);
    }
    const [dx, dy, dz] = moved.get(key);
    p.setXYZ(i, x + dx, y + dy, z + dz);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Mesh helper: geometry + colour (+ position/rotation/scale). */
export function part(geo, color, { pos, rot, scale, opts } = {}) {
  const m = new THREE.Mesh(geo, mat(color, opts));
  if (pos) m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  if (scale) (Array.isArray(scale) ? m.scale.set(...scale) : m.scale.setScalar(scale));
  return m;
}

/** A flat extruded shape from 2D points (x,y), thickness along y after rotation. */
export function slab(points, depth, color, opts = {}) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  return part(geo, color, opts);
}

export { hash };
