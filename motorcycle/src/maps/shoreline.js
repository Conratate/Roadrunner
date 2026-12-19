// "Shoreline Lot": a dirt overflow lot off a dirt road, a grassy landfill hill to the
// north with trails down it, and a drainage ditch at the foot of the hill you can gap.
// Inspired by the dirt lots by Shoreline in Mountain View; not a survey-accurate copy.
//
// Coordinates: metres. +x = east, -z = north (the hill), +z = south.

import { clamp, lerp, smooth, fbm, vnoise, segDist, smoothPath } from '../noise.js';

const LOT = { x0: -80, x1: 80, z0: -46, z1: 50 };
const HILL = { x: 10, z: -118, r: 58, top: 9, h: 15 };
const LIP_X = -1;
const ditchZ = (x) => -57 + 1.6 * Math.sin(x * 0.031 + 0.4);
const roadX = (z) => -95 + 3 * Math.sin(z * 0.012);
const ZC0 = ditchZ(LIP_X);
const LIP_TOP = ZC0 - 3.6; // north bank edge: the take-off
const LAND_TOP = ZC0 + 3.6; // south bank edge: the landing

const PILES = [
  { x: 58, z: 22, r: 7, h: 2.0 },
  { x: 67, z: 37, r: 5, h: 1.4 },
  { x: 47, z: 39, r: 4, h: 0.9 },
];

// Trails, as Catmull-Rom smoothed polylines with a bounding box for fast rejection.
const TRAILS = [
  // A: straight down the south face of the hill onto the lip over the ditch (the gap line).
  [[11, -112], [9, -100], [5, -88], [1, -77], [LIP_X, -68], [LIP_X, LIP_TOP]],
  // B: the long way up from the dirt road on the west side.
  [[-92, -78], [-72, -84], [-52, -96], [-40, -118], [-24, -134], [-6, -132], [6, -122]],
  // C: steep east line that drops off the hill and wraps around the end of the ditch.
  [[14, -114], [32, -104], [48, -90], [60, -72], [66, -56], [62, -42]],
  // D: a loop around the summit.
  [[10, -127], [20, -122], [21, -112], [12, -106], [1, -112], [2, -124], [10, -127]],
].map((pts) => {
  const p = smoothPath(pts, 6);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { p, x0: x0 - 4, x1: x1 + 4, z0: z0 - 4, z1: z1 + 4 };
});

function trailDist(x, z) {
  let d = 1e9;
  for (const t of TRAILS) {
    if (x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) continue;
    const p = t.p;
    for (let i = 0; i < p.length - 1; i++) {
      const q = segDist(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]);
      if (q < d) d = q;
    }
  }
  return d;
}

function rectDist(x, z, r) {
  const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz);
}

// Everything outside the play area: rolling dry hills, falling away to the bay in the north.
export function baseHeight(x, z) {
  const r = Math.hypot(x, z);
  const far = fbm(x * 0.004 + 3, z * 0.004 - 7, 4, 1) * 7 + fbm(x * 0.015, z * 0.015, 3, 2) * 1.3;
  const bay = -6 * smooth(-215, -320, z);
  const north = 1 - 0.75 * smooth(-200, -320, z);
  return far * smooth(70, 260, r) * north + bay + fbm(x * 0.06, z * 0.06, 3, 3) * 0.25 * smooth(40, 120, r);
}

// Height and "how much bare dirt" at a point (dirt drives grip, colour, dust and grass).
export function sample(x, z) {
  let h = baseHeight(x, z);
  let dirt = 0;

  // Dirt road and the spur into the lot.
  const rx = roadX(z);
  const rd = Math.abs(x - rx);
  const roadM = 1 - smooth(3.6, 6.5, rd);
  if (roadM > 0) {
    const crown = 0.07 * (1 - clamp(rd / 3.6, 0, 1) ** 2);
    const ruts = -0.05 * (1 - smooth(0.0, 0.35, Math.abs(rd - 1.0)));
    h = lerp(h, baseHeight(rx, z) * 0.6 + crown + ruts, roadM);
    dirt = Math.max(dirt, 1 - smooth(3.0, 4.6, rd));
  }
  const spurD = rectDist(x, z, { x0: rx, x1: LOT.x0 + 2, z0: -4, z1: 4 });
  const spurM = 1 - smooth(0, 3, spurD);
  if (spurM > 0) { h = lerp(h, 0.02, spurM); dirt = Math.max(dirt, 1 - smooth(0, 1.2, spurD)); }

  // The lot: flattened, compacted dirt with potholes and ruts. Edges wander a little.
  const ex = vnoise(x * 0.07, z * 0.07, 11) * 3.5, ez = vnoise(x * 0.07 + 9, z * 0.07, 12) * 3.5;
  const ld = rectDist(x + ex, z + ez, LOT);
  const lotM = 1 - smooth(0, 10, ld);
  if (lotM > 0) {
    const pot = Math.max(0, vnoise(x * 0.17, z * 0.17, 9) - 0.62) * 0.35;
    const flat = fbm(x * 0.3, z * 0.3, 2, 7) * 0.03 + fbm(x * 0.05, z * 0.05, 2, 8) * 0.08 - pot;
    h = lerp(h, flat, lotM);
    dirt = Math.max(dirt, 1 - smooth(0, 2.5, ld));
  }

  // Dirt piles left at the east end of the lot.
  for (const p of PILES) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r) {
      const k = 0.5 * (1 + Math.cos(Math.PI * d / p.r));
      h += p.h * k + fbm(x * 0.5, z * 0.5, 2, 21) * 0.08 * k;
      dirt = Math.max(dirt, smooth(0, 0.3, k));
    }
  }

  // The hill: wide flattish top, 15 m tall, slopes up to ~25 degrees.
  const dh = Math.hypot(x - HILL.x, z - HILL.z);
  if (dh < HILL.r) {
    const hp = 1 - smooth(HILL.top, HILL.r, dh);
    h += HILL.h * hp + fbm(x * 0.07, z * 0.07, 3, 5) * 1.2 * hp * (1 - hp) * 2 + fbm(x * 0.25, z * 0.25, 2, 6) * 0.12 * hp;
  }

  // Trails: worn into the ground a little.
  const td = trailDist(x, z);
  if (td < 4) {
    const tm = 1 - smooth(0.6, 2.4, td);
    h -= 0.1 * tm;
    dirt = Math.max(dirt, 1 - smooth(1.2, 2.6, td + vnoise(x * 0.4, z * 0.4, 31) * 0.5));
  }

  // Take-off lip on the north bank and a landing ramp on the south bank.
  const lx = Math.abs(x - LIP_X);
  const latLip = 1 - smooth(2.4, 4.0, lx);
  if (latLip > 0) {
    const u = clamp((z - (LIP_TOP - 9)) / 9, 0, 1);
    const lip = 1.2 * Math.pow(u, 1.8) * (1 - smooth(LIP_TOP, LIP_TOP + 1.1, z));
    h += lip * latLip;
    dirt = Math.max(dirt, latLip * smooth(LIP_TOP - 10, LIP_TOP - 7, z) * (1 - smooth(LIP_TOP + 1, LIP_TOP + 2, z)));
  }
  const latLand = 1 - smooth(4.0, 7.0, lx);
  if (latLand > 0) {
    const land = 1.1 * (1 - smooth(LAND_TOP, LAND_TOP + 13, z)) * smooth(LAND_TOP - 1.6, LAND_TOP - 0.2, z);
    h += land * latLand;
    dirt = Math.max(dirt, latLand * smooth(LAND_TOP - 2, LAND_TOP - 1, z) * (1 - smooth(LAND_TOP + 11, LAND_TOP + 14, z)));
  }

  // Drainage ditch across the foot of the hill, ~2 m deep, fading out at both ends.
  const endF = smooth(-92, -82, x) * (1 - smooth(52, 64, x));
  if (endF > 0) {
    const dz = Math.abs(z - ditchZ(x));
    const dd = (1 - smooth(1.2, 3.6, dz)) * 2.1 * endF;
    h -= dd;
    dirt = Math.max(dirt, (1 - smooth(2.2, 4.0, dz)) * endF * 0.9);
  }

  // Hand the edge of the play area back to the open hills.
  const edge = smooth(168, 198, Math.max(Math.abs(x), Math.abs(z)));
  h = lerp(h, baseHeight(x, z), edge);
  dirt *= 1 - edge;

  return { h, dirt: clamp(dirt, 0, 1) };
}

// Scenery layout. Colliders are vertical cylinders (x, z, r).
export function layout(rand, dirtAt) {
  const trees = []; // {x,z,kind:'euc'|'oak', s}
  const poles = []; // power poles along the road
  const lights = []; // lot light poles
  const posts = []; // short wooden bollards

  // Eucalyptus windbreak along the west side of the road.
  for (let z = -175; z <= 175; z += 8 + rand() * 4) {
    trees.push({ x: roadX(z) - 13 - rand() * 4, z, kind: 'euc', s: 0.8 + rand() * 0.5 });
  }
  // Oaks and a few eucalyptus scattered on the grass, kept off dirt and the hill trails.
  let tries = 0;
  while (trees.length < 72 && tries++ < 3000) {
    const x = -175 + rand() * 350, z = -175 + rand() * 350;
    if (dirtAt(x, z) > 0.05) continue;
    if (rectDist(x, z, LOT) < 18) continue;
    if (Math.abs(x - roadX(z)) < 12) continue;
    if (Math.hypot(x - HILL.x, z - HILL.z) < HILL.r + 6) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 9)) continue;
    trees.push({ x, z, kind: rand() < 0.75 ? 'oak' : 'euc', s: 0.7 + rand() * 0.6 });
  }

  for (let z = -170; z <= 170; z += 38) poles.push({ x: roadX(z) + 6.5, z });

  for (const [x, z] of [[-40, -20], [40, -20], [-40, 26], [40, 26]]) lights.push({ x, z });

  // Bollards on the south and west edges of the lot, with the west entrance left open.
  for (let x = LOT.x0; x <= LOT.x1; x += 5) posts.push({ x, z: LOT.z1 + 2.5 });
  for (let z = LOT.z0 + 4; z <= LOT.z1; z += 5) if (Math.abs(z) > 7) posts.push({ x: LOT.x0 - 2.5, z });

  return { trees, poles, lights, posts };
}

export const shoreline = {
  id: 'shoreline',
  name: 'Shoreline Lot',
  blurb: 'Dirt overflow lot on the dirt road. Hill at the top, trails down it, and a ditch you can gap.',
  sample,
  baseHeight,
  layout,
  spawn: { x: -2, z: 30, yaw: Math.PI },
  gapSpot: { x: LIP_X, z: LIP_TOP },
  bounds: 186,
  sunDir: [-0.5, 0.62, 0.6],
  ditchZ,
  roadX,
};
