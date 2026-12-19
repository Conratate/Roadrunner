// Pearson-Arastradero Preserve parking lot, Palo Alto. Built from a Street View reference: a long
// light gravel lot between split-rail fences, concrete wheel stops, oaks on the left down by
// Arastradero Creek, a golden grass hill rising straight up on the right with a trail along the
// fence, and eucalyptus on the far ridge. Sizes are estimated from the photo, not surveyed.
//
// Coordinates: metres. +x = east, -z = north. The lot runs north from the entrance.

import { clamp, lerp, smooth, fbm, vnoise, segDist, smoothPath } from '../noise.js';

const LOT = { x0: -12, x1: 12, z0: -50, z1: 42 };
const BEND = { x0: -40, x1: -10, z0: -64, z1: -40 }; // the lot doglegs left at the far end
const HILL = { x: 125, z: -20, rx: 112, rz: 125, h: 32 };
const creekX = (z) => -40 + 6 * Math.sin(z * 0.025);
const entryX = (z) => 2 + 4 * Math.sin((z - 42) * 0.02);

// Wheel stops: a row down each side, cars nose-in towards the fences.
const STOPS = [];
for (let k = 0; k < 13; k++) STOPS.push({ x: -10.2, z: 34 - 6 * k });
for (let k = 0; k < 10; k++) STOPS.push({ x: 10.4, z: 32 - 8 * k });

const TRAILS = [
  // Along the outside of the right fence, then up onto the hill (the one people walk in the photo).
  { w: 1.3, pts: [[17, 46], [17.5, 20], [18, -10], [19, -40], [26, -62], [40, -76], [58, -80], [76, -72], [92, -56], [108, -38], [122, -22]] },
  // Straight up the face of the hill from the lot entrance.
  { w: 1.1, pts: [[17, 40], [30, 34], [46, 24], [62, 14], [80, 4], [100, -8], [122, -22]] },
  // Ridge trail along the top.
  { w: 1.1, pts: [[122, -22], [128, -60], [120, -100], [96, -130], [60, -148]] },
  // Out of the far end of the lot, down across the creek and along the oaks.
  { w: 1.4, pts: [[-30, -60], [-36, -78], [-42, -96], [-40, -120], [-30, -150]] },
  { w: 1.2, pts: [[-26, -64], [-50, -50], [-58, -20], [-56, 20], [-50, 60], [-30, 90], [-4, 104]] },
].map((t) => {
  const p = smoothPath(t.pts, 5);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { p, w: t.w, x0: x0 - 5, x1: x1 + 5, z0: z0 - 5, z1: z1 + 5 };
});

function trailNear(x, z) {
  let best = 1e9;
  for (const t of TRAILS) {
    if (x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) continue;
    const p = t.p;
    for (let i = 0; i < p.length - 1; i++) {
      const q = segDist(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]) / t.w;
      if (q < best) best = q;
    }
  }
  return best;
}

function rectDist(x, z, r) {
  const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz);
}

export function baseHeight(x, z) {
  const r = Math.hypot(x, z);
  // Foothills all round: rolling, rising to the west and north.
  const far = fbm(x * 0.005 - 4, z * 0.005 + 2, 4, 21) * 10 + fbm(x * 0.017, z * 0.017, 3, 22) * 1.6;
  const rise = 10 * smooth(-60, -300, z) + 8 * smooth(-60, -300, x);
  return (far + rise) * smooth(70, 240, r) + fbm(x * 0.06, z * 0.06, 3, 23) * 0.3 * smooth(30, 110, r);
}

function hillHeight(x, z) {
  const dn = Math.hypot((x - HILL.x) / HILL.rx, (z - HILL.z) / HILL.rz);
  if (dn >= 1) return 0;
  const hp = 1 - smooth(0.05, 1, dn);
  return HILL.h * hp + fbm(x * 0.05, z * 0.05, 3, 25) * 1.6 * hp * (1 - hp) * 2 + fbm(x * 0.22, z * 0.22, 2, 26) * 0.12 * hp;
}

function lotDist(x, z) { return Math.min(rectDist(x, z, LOT), rectDist(x, z, BEND)); }

// Ground without the wheel stops (the stop meshes sit on this).
function ground(x, z) {
  let h = baseHeight(x, z);
  let dirt = 0;

  // Gravel lot and its dogleg: flat, with a gentle crown and a slight fall to the north.
  const ld = lotDist(x, z);
  const lotM = 1 - smooth(0, 7, ld);
  if (lotM > 0) {
    const flat = -0.004 * (42 - z) * 0.3 + fbm(x * 0.3, z * 0.3, 2, 27) * 0.02 - 0.0006 * x * x + fbm(x * 0.05, z * 0.05, 2, 28) * 0.06;
    h = lerp(h, flat, lotM);
    dirt = Math.max(dirt, 1 - smooth(0.5, 2.2, ld + vnoise(x * 0.3, z * 0.3, 29) * 0.6));
  }

  // Entry road south of the lot.
  if (z > 30) {
    const ed = Math.abs(x - entryX(z));
    const em = (1 - smooth(4, 7, ed)) * smooth(30, 44, z);
    if (em > 0) {
      h = lerp(h, baseHeight(entryX(z), z) * 0.4 + 0.05, em);
      dirt = Math.max(dirt, (1 - smooth(3.4, 4.6, ed)) * smooth(36, 44, z));
    }
  }

  // The golden hill on the right, with a short steep embankment right behind the fence.
  h += hillHeight(x, z);
  const emb = smooth(15, 23, x) * smooth(48, 30, z) * (1 - smooth(-70, -90, z));
  h += emb * 2.2;

  // Arastradero Creek: an oak-lined gully off the left side.
  const cd = Math.abs(x - creekX(z));
  const cm = (1 - smooth(2, 9, cd)) * smooth(-175, -150, z) * (1 - smooth(150, 175, z));
  if (cm > 0) {
    h -= cm * 2.6;
    dirt = Math.max(dirt, (1 - smooth(1.2, 2.4, cd)) * cm * 0.8);
  }

  const tn = trailNear(x, z);
  if (tn < 3) {
    h -= 0.07 * (1 - smooth(0.4, 1.6, tn));
    dirt = Math.max(dirt, 1 - smooth(0.9, 1.5, tn + vnoise(x * 0.4, z * 0.4, 31) * 0.25));
  }

  const edge = smooth(168, 198, Math.max(Math.abs(x), Math.abs(z)));
  h = lerp(h, baseHeight(x, z), edge);
  dirt *= 1 - edge;
  return { h, dirt: clamp(dirt, 0, 1) };
}

export function sample(x, z) {
  const g = ground(x, z);
  // Wheel stops: a 0.14 m concrete bump you ride over (the grid smooths it into a short hump).
  if (x > -11.5 && x < -9 || x > 9 && x < 11.7) {
    for (const s of STOPS) {
      const dx = Math.abs(x - s.x), dz = Math.abs(z - s.z);
      if (dx < 0.6 && dz < 1.05) g.h += 0.14 * (1 - smooth(0.13, 0.6, dx)) * (1 - smooth(0.85, 1.05, dz));
    }
  }
  return g;
}

function damp(x, z, h) {
  const cd = Math.abs(x - creekX(z));
  return cd < 6 ? 0.7 * (1 - smooth(1.5, 6, cd)) : 0;
}

export function layout(rand, dirtAt) {
  const trees = [];
  const spaced = (x, z, r) => !trees.some((t) => Math.hypot(t.x - x, t.z - z) < r);

  // Valley oaks along the creek and between the creek and the lot.
  let tries = 0;
  while (trees.length < 34 && tries++ < 4000) {
    const z = -170 + rand() * 340;
    const x = creekX(z) + (rand() - 0.5) * 34;
    if (x > -16 || dirtAt(x, z) > 0.05 || trailNear(x, z) < 3 || !spaced(x, z, 13)) continue;
    trees.push({ x, z, kind: 'oak', s: 0.9 + rand() * 0.5 });
  }
  // Eucalyptus on the north ridge.
  for (let x = -120; x <= 70; x += 7 + rand() * 5) trees.push({ x, z: -168 + rand() * 8, kind: 'euc', s: 0.85 + rand() * 0.4 });
  // A few oaks and coyote brush dotted on the golden hill.
  tries = 0;
  while (trees.length < 34 + 60 && tries++ < 4000) {
    const x = 25 + rand() * 150, z = -170 + rand() * 330;
    if (hillHeight(x, z) < 3 || trailNear(x, z) < 3 || !spaced(x, z, 10)) continue;
    trees.push({ x, z, kind: rand() < 0.35 ? 'oak' : 'bush', s: 0.7 + rand() * 0.6 });
  }

  // Split-rail fences down both sides of the lot, with gaps where the trails come through.
  const rails = [
    [[-13.6, 43], [-13.6, -38], [-40.5, -38.5]],
    [[13.6, 43], [13.6, 2]], [[13.6, -4], [13.6, -52], [-8, -66]],
  ];
  const stops = STOPS.map((s) => ({ ...s, yaw: 0 }));
  const cars = [
    { x: 7.6, z: 16, yaw: Math.PI / 2, color: 0x2f5fa8 },
    { x: -7.4, z: -8, yaw: -Math.PI / 2, color: 0xd9d9d6 },
    { x: -26, z: -58, yaw: 0.2, color: 0x3a3c40 },
    { x: -18, z: -60, yaw: -0.1, color: 0x8c1d1d },
  ];
  const posts = [];
  for (let x = -6; x <= 10; x += 2) posts.push({ x, z: 45 + (x % 4 ? 0.3 : 0) }); // bollards across the entrance verge
  posts.splice(2, 4); // leave the driveway open

  return {
    trees, rails, stops, cars, posts,
    poles: [-150, -112, -74, -36, 2, 40, 78, 116, 154].map((z) => ({ x: -24, z })),
    rocks: { x0: 20, x1: 170, z0: -160, z1: 160, count: 80 },
  };
}

export const arastradero = {
  id: 'arastradero',
  name: 'Arastradero Lot',
  blurb: 'Pearson-Arastradero Preserve, Palo Alto. Gravel lot between split-rail fences, golden hill to climb, oaks down by the creek.',
  intro: ['Arastradero', 'Trail along the fence goes up the hill. Mind the wheel stops.'],
  sample, baseHeight, layout, damp,
  baseGround: (x, z) => ground(x, z).h,
  water: false,
  palette: {
    // Dry-season gold.
    grassA: [0.8, 0.64, 0.38], grassB: [0.66, 0.56, 0.33],
    dirt: [0.72, 0.67, 0.58], damp: [0.42, 0.38, 0.3],
    tuftA: [0.86, 0.7, 0.42], tuftB: [0.7, 0.6, 0.34],
  },
  spawn: { x: 0, z: 36, yaw: Math.PI },
  bounds: 186,
  sunDir: [0.45, 0.6, 0.55],
};
