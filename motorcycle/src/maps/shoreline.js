// "Crittenden Hill": Shoreline at Mountain View Park, by Google. Built from a reference photo
// taken on the summit looking down the gravel trail: a long grassy ridge with the trail running
// straight down its crest, scrub bushes (coyote brush, red toyon) on the slopes, a gravel loop path
// round the foot of the hill, a dirt road, orange construction fencing, and the big pale dirt
// overflow lot beyond it. The amphitheatre's white tents sit off to the west, the bay to the north.
// Layout and sizes are estimated from photos, not surveyed.
//
// Coordinates: metres. +x = east, -z = north. The hill is east, the lot is west.

import { clamp, lerp, smooth, fbm, vnoise, segDist, smoothPath } from '../noise.js';

const HILL = { x: 74, z: -6, rx: 82, rz: 56, h: 18 };
const LOT = { x0: -172, x1: -36, z0: -64, z1: 64 };
const ditchX = (z) => -4 + 1.4 * Math.sin(z * 0.035 + 0.5);
const roadX = (z) => -27 + 2 * Math.sin(z * 0.011);
const TRAIL_Z = -3.4; // where the main trail meets the ditch
const LIP_TOP = ditchX(TRAIL_Z) + 3.6; // east bank: take-off
const LAND_TOP = ditchX(TRAIL_Z) - 3.6; // west bank: landing
const LIP_H = 1.1, LAND_H = 1.6;

// Other rolls of the park behind the main hill.
const KNOLLS = [
  { x: 150, z: -95, r: 70, h: 11 },
  { x: 145, z: 95, r: 60, h: 7 },
];

const PUDDLES = [
  { x: -120, z: 24, rx: 5.5, rz: 3.2 }, { x: -95, z: -30, rx: 3.5, rz: 2.4 }, { x: -140, z: -12, rx: 7, rz: 4 },
  { x: -70, z: 40, rx: 3, rz: 2 }, { x: -60, z: -48, rx: 4.5, rz: 2.6 },
];

function ellipse(cx, cz, rx, rz, n, a0 = 0, a1 = Math.PI * 2) {
  const p = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); p.push([cx + Math.cos(a) * rx, cz + Math.sin(a) * rz]); }
  return p;
}

const TRAILS = [
  // Main trail: straight down the ridge crest from the summit to the lip over the ditch.
  { w: 1.5, pts: [[70, -6.5], [58, -6], [46, -5.4], [34, -4.6], [22, -4], [12, -3.6], [LIP_TOP + 6, TRAIL_Z], [LIP_TOP, TRAIL_Z]] },
  // Gravel loop round the foot of the hill (wider, smoother).
  { w: 2.2, pts: ellipse(HILL.x - 2, HILL.z, 70, 52, 40) },
  // Side trail climbing the south flank.
  { w: 1.2, pts: [[20, 40], [34, 30], [50, 22], [62, 12], [70, 2]] },
  // North flank switchback.
  { w: 1.2, pts: [[30, -52], [44, -40], [38, -30], [54, -22], [66, -14]] },
  // Over to the north-east knoll.
  { w: 1.3, pts: [[90, -40], [112, -62], [135, -80], [150, -95]] },
].map((t) => {
  const p = smoothPath(t.pts, 5);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { p, w: t.w, x0: x0 - 5, x1: x1 + 5, z0: z0 - 5, z1: z1 + 5 };
});

// Distance to the nearest trail, scaled by that trail's width (1 = right at the edge).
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
  const far = fbm(x * 0.004 + 3, z * 0.004 - 7, 4, 1) * 6 + fbm(x * 0.015, z * 0.015, 3, 2) * 1.2;
  const bay = -6 * smooth(-215, -320, z);
  const north = 1 - 0.75 * smooth(-200, -320, z);
  return far * smooth(90, 260, r) * north + bay + fbm(x * 0.06, z * 0.06, 3, 3) * 0.25 * smooth(40, 120, r);
}

function hillHeight(x, z) {
  const dn = Math.hypot((x - HILL.x) / HILL.rx, (z - HILL.z) / HILL.rz);
  if (dn >= 1) return 0;
  const hp = 1 - smooth(0.08, 1, dn);
  // A ridge: the crest runs east-west, so the north and south sides fall off a bit faster.
  const ridge = 1 - 0.12 * smooth(0, 0.7, Math.abs(z - HILL.z) / HILL.rz);
  return HILL.h * hp * ridge + fbm(x * 0.06, z * 0.06, 3, 5) * 1.3 * hp * (1 - hp) * 2 + fbm(x * 0.25, z * 0.25, 2, 6) * 0.15 * hp;
}

const PAD_H = hillHeight(LIP_TOP + 9, TRAIL_Z);

export function sample(x, z) {
  let h = baseHeight(x, z);
  let dirt = 0;

  // The overflow lot: flat, pale, rutted, with puddle hollows.
  const ex = vnoise(x * 0.06, z * 0.06, 11) * 4, ez = vnoise(x * 0.06 + 9, z * 0.06, 12) * 4;
  const ld = rectDist(x + ex, z + ez, LOT);
  const lotM = 1 - smooth(0, 10, ld);
  if (lotM > 0) {
    let flat = fbm(x * 0.3, z * 0.3, 2, 7) * 0.03 + fbm(x * 0.05, z * 0.05, 2, 8) * 0.1;
    flat -= Math.max(0, vnoise(x * 0.17, z * 0.17, 9) - 0.62) * 0.3;
    for (const p of PUDDLES) {
      const d = Math.hypot((x - p.x) / (p.rx + 2), (z - p.z) / (p.rz + 2));
      if (d < 1) flat -= 0.16 * (1 - smooth(0.3, 1, d));
    }
    h = lerp(h, flat, lotM);
    dirt = Math.max(dirt, 1 - smooth(0, 2.5, ld));
  }

  // Dirt road between the lot and the hill.
  const rd = Math.abs(x - roadX(z));
  const roadM = 1 - smooth(3.6, 6.5, rd);
  if (roadM > 0) {
    h = lerp(h, baseHeight(roadX(z), z) * 0.5 + 0.06 * (1 - clamp(rd / 3.6, 0, 1) ** 2), roadM);
    dirt = Math.max(dirt, 1 - smooth(3.0, 4.6, rd));
  }

  // Crittenden Hill and the knolls behind it. The last stretch of the main trail is built up into
  // a flat run-in pad, so the take-off lip kicks up from level ground instead of off the hill's skirt.
  let hh = hillHeight(x, z);
  const pad = (1 - smooth(2.6, 4.4, Math.abs(z - TRAIL_Z))) * smooth(LIP_TOP + 16, LIP_TOP + 9, x) * (1 - smooth(LIP_TOP - 0.2, LIP_TOP - 1.6, x));
  if (pad > 0) hh = lerp(hh, Math.max(hh, PAD_H), pad);
  h += hh;
  for (const k of KNOLLS) {
    const d = Math.hypot(x - k.x, z - k.z);
    if (d < k.r) h += k.h * (1 - smooth(5, k.r, d)) + fbm(x * 0.07, z * 0.07, 2, 15) * 0.6 * (1 - smooth(5, k.r, d));
  }

  // Gravel trails.
  const tn = trailNear(x, z);
  if (tn < 3) {
    h -= 0.08 * (1 - smooth(0.4, 1.6, tn));
    dirt = Math.max(dirt, 1 - smooth(0.9, 1.5, tn + vnoise(x * 0.4, z * 0.4, 31) * 0.25));
  }

  // Take-off lip at the bottom of the main trail, landing ramp across the ditch.
  const lz = Math.abs(z - TRAIL_Z);
  const latLip = 1 - smooth(2.4, 4.0, lz);
  if (latLip > 0) {
    const u = clamp(((LIP_TOP + 8) - x) / 8, 0, 1);
    h += LIP_H * Math.pow(u, 1.7) * (1 - smooth(LIP_TOP, LIP_TOP - 1.1, x)) * latLip;
    dirt = Math.max(dirt, latLip * smooth(LIP_TOP + 9, LIP_TOP + 7, x) * (1 - smooth(LIP_TOP - 1, LIP_TOP - 2, x)));
  }
  const latLand = 1 - smooth(4.0, 7.0, lz);
  if (latLand > 0) {
    h += LAND_H * (1 - smooth(LAND_TOP, LAND_TOP - 18, x)) * smooth(LAND_TOP + 1.6, LAND_TOP + 0.2, x) * latLand;
    dirt = Math.max(dirt, latLand * smooth(LAND_TOP + 2, LAND_TOP + 1, x) * (1 - smooth(LAND_TOP - 16, LAND_TOP - 19, x)));
  }

  // Drainage ditch along the west foot of the hill, ~2 m deep, fading out at the ends.
  const endF = smooth(-95, -80, z) * (1 - smooth(70, 88, z));
  if (endF > 0) {
    const dx = Math.abs(x - ditchX(z));
    h -= (1 - smooth(1.2, 3.6, dx)) * 2.1 * endF;
    dirt = Math.max(dirt, (1 - smooth(2.2, 4.0, dx)) * endF * 0.9);
  }

  const edge = smooth(168, 198, Math.max(Math.abs(x), Math.abs(z)));
  h = lerp(h, baseHeight(x, z), edge);
  dirt *= 1 - edge;
  return { h, dirt: clamp(dirt, 0, 1) };
}

// Low wet ground: the ditch bottom and the puddle hollows in the lot.
function damp(x, z, h) {
  let d = smooth(-0.8, -1.9, h) * (Math.abs(x - ditchX(z)) < 4 ? 1 : 0);
  for (const p of PUDDLES) {
    const q = Math.hypot((x - p.x) / (p.rx + 2.5), (z - p.z) / (p.rz + 2.5));
    if (q < 1) d = Math.max(d, 0.75 * (1 - smooth(0.4, 1, q)));
  }
  return d * 0.8;
}

export function layout(rand, dirtAt, heightAt) {
  const trees = [];
  const spaced = (x, z, r) => !trees.some((t) => Math.hypot(t.x - x, t.z - z) < r);

  // Scrub on the hill: coyote brush everywhere, toyon (red) here and there. Off the trails.
  let tries = 0;
  while (trees.length < 95 && tries++ < 6000) {
    const x = HILL.x - HILL.rx + rand() * HILL.rx * 2, z = HILL.z - HILL.rz + rand() * HILL.rz * 2;
    if (hillHeight(x, z) < 1.2 || dirtAt(x, z) > 0.03 || trailNear(x, z) < 3) continue;
    if (!spaced(x, z, 5)) continue;
    trees.push({ x, z, kind: rand() < 0.2 ? 'toyon' : 'bush', s: 0.8 + rand() * 0.8 });
  }
  // A few lone trees on the hill sides and the knolls.
  for (const [x, z] of [[40, 34], [96, 30], [110, -40], [28, -38], [150, 70], [160, -70], [130, -110]]) trees.push({ x, z, kind: 'oak', s: 0.7 + rand() * 0.4 });
  // Eucalyptus line along the far west edge of the lot, and scattered oaks on open ground.
  for (let z = -170; z <= 170; z += 9 + rand() * 4) trees.push({ x: -182 + rand() * 3, z, kind: 'euc', s: 0.8 + rand() * 0.4 });
  tries = 0;
  while (trees.length < 150 && tries++ < 3000) {
    const x = -175 + rand() * 350, z = -175 + rand() * 350;
    if (dirtAt(x, z) > 0.05 || rectDist(x, z, LOT) < 16 || Math.abs(x - roadX(z)) < 10 || hillHeight(x, z) > 0.5 || !spaced(x, z, 9)) continue;
    trees.push({ x, z, kind: rand() < 0.6 ? 'oak' : 'bush', s: 0.7 + rand() * 0.6 });
  }

  const poles = [];
  for (let z = -170; z <= 170; z += 38) poles.push({ x: roadX(z) - 6, z });

  // Orange construction fence along the lot edge, with a gap where the trail line comes through
  // and another for the lot entrance off the road.
  const fx = LOT.x1 + 4;
  const orange = [[[fx, -70], [fx, -16]], [[fx, 10], [fx, 30]], [[fx, 44], [fx, 72]]];

  const puddles = PUDDLES.map((p) => ({ ...p, y: heightAt(p.x, p.z) + 0.03 }));

  return {
    trees, poles, orange, puddles,
    tents: [{ x: -640, z: 40, s: 1 }],
    buildings: [
      { x: -380, z: 320, w: 70, d: 40, floors: 4, yaw: 0.1 }, { x: -260, z: 380, w: 55, d: 45, floors: 3 },
      { x: -120, z: 330, w: 80, d: 35, floors: 4, yaw: -0.05 }, { x: 40, z: 360, w: 60, d: 50, floors: 3 },
      { x: -520, z: 200, w: 60, d: 40, floors: 3, yaw: 0.2 }, { x: 180, z: 420, w: 70, d: 40, floors: 2 },
    ],
    rocks: { x0: 0, x1: 150, z0: -70, z1: 60, count: 70 },
  };
}

export const shoreline = {
  id: 'shoreline',
  name: 'Crittenden Hill',
  blurb: 'Shoreline at Mountain View Park, by Google. Gravel trail straight down the ridge, a ditch to gap at the bottom, the big dirt overflow lot beyond.',
  intro: ['Crittenden Hill', 'Trail runs straight down to the gap. Send it.'],
  sample, baseHeight, layout, damp,
  water: true,
  palette: {
    // Winter green, like the reference photo, with dry patches.
    grassA: [0.47, 0.55, 0.27], grassB: [0.6, 0.6, 0.34],
    dirt: [0.63, 0.59, 0.52], damp: [0.45, 0.42, 0.38],
    tuftA: [0.5, 0.62, 0.28], tuftB: [0.7, 0.68, 0.38],
  },
  spawn: { x: 64, z: -6, yaw: -Math.PI / 2 },
  bounds: 186,
  sunDir: [-0.5, 0.62, 0.6],
};
