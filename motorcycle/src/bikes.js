// Bike specs and procedural 3D models.
// Specs are from published figures for the current (5-speed) Monkey 125 and Grom, rounded.
// Model coordinates: ground at y=0, +z forward, +x is the bike's LEFT side.
//
// The bodywork (tank, seat, covers, tail) is lofted: a smooth surface through a run of
// rounded cross-sections. Engine covers, lights and mufflers are lathed. Everything is built
// in code; there are no model files.

import * as THREE from '../vendor/three.min.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

export const BIKES = {
  monkey: {
    id: 'monkey', name: 'Monkey 125', tag: 'The everyday bike',
    blurb: '125cc single, 9.4 hp, 104 kg. Chrome fenders, fat 12-inch tyres, tops out in the low 50s (mph).',
    mass: 104, rider: 75, wheelbase: 1.145, R: 0.248, rake: 25 * Math.PI / 180,
    torque: [[1000, 5], [2000, 7.6], [3000, 9.1], [4000, 10.2], [5000, 10.9], [5500, 11], [6000, 10.8], [6750, 9.8], [7500, 8.6], [8500, 6.8]],
    gears: [3.142, 1.833, 1.333, 1.071, 0.9], primary: 3.35, final: 2.429, redline: 8500,
    cda: 0.6, steerLock: 0.6, maxLatAcc: 8.6,
    colors: [
      { name: 'Banana Yellow', paint: '#f2b705', seat: '#1b1a19', shock: '#c4161c' },
      { name: 'Pearl Nebula Red', paint: '#a3121c', seat: '#1b1a19', shock: '#d8d8d8' },
      { name: 'Pearl Shining Blue', paint: '#1d4f91', seat: '#4a3326', shock: '#d8d8d8' },
    ],
  },
  grom: {
    id: 'grom', name: 'Grom', tag: 'Same engine, sharper',
    blurb: '125cc single, 10 hp, 102 kg. Angular bodywork, longer wheelbase, a bit more steering.',
    mass: 102, rider: 75, wheelbase: 1.2, R: 0.245, rake: 25 * Math.PI / 180,
    torque: [[1000, 5], [2000, 7.6], [3000, 9.1], [4000, 10.2], [5000, 10.9], [5500, 11.1], [6000, 11], [7000, 10.2], [7500, 9.4], [8500, 7.4]],
    gears: [3.142, 1.833, 1.333, 1.071, 0.9], primary: 3.35, final: 2.533, redline: 8800,
    cda: 0.58, steerLock: 0.62, maxLatAcc: 9,
    colors: [
      { name: 'Grand Prix Red', paint: '#c8102e', seat: '#151515', shock: '#c8102e', accent: '#f2f2f2' },
      { name: 'Matte Black', paint: '#202224', seat: '#151515', shock: '#e1251b', accent: '#e1251b', matte: true },
      { name: 'Pearl White', paint: '#eef0f2', seat: '#151515', shock: '#1a5bb8', accent: '#1a5bb8' },
    ],
  },
};

// Engine tunes. Stock is the real bike. The others are the kind of big-bore builds owners
// actually do to these engines; the numbers are ballpark, not any one kit's dyno sheet.
export const TUNES = {
  stock: { id: 'stock', name: 'Stock', blurb: 'Factory 125. What the real bike does.', torque: 1, rev: 0 },
  bigbore: { id: 'bigbore', name: 'Big bore', blurb: '~165cc kit and exhaust. About 14 hp.', torque: 1.42, rev: 400 },
  built: { id: 'built', name: 'Full build', blurb: '~180cc, cam, big carb. About 19 hp. Wheelies everywhere.', torque: 1.85, rev: 1200 },
};

// A spec with the tune applied: torque scaled, rev ceiling raised, and the top of the curve
// stretched so the extra revs actually make power.
export function tunedSpec(spec, tuneId) {
  const t = TUNES[tuneId] || TUNES.stock;
  if (t === TUNES.stock) return spec;
  const red = spec.redline + t.rev;
  const torque = spec.torque.map(([rpm, nm]) => {
    const r = rpm < 5000 ? rpm : 5000 + (rpm - 5000) * ((red - 5000) / (spec.redline - 5000));
    return [r, nm * t.torque];
  });
  return { ...spec, torque, redline: red, tune: t.id };
}

// --- geometry helpers ------------------------------------------------------------------

function add(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function tube(parent, pts, r, mat, segs = 32, radial = 10, closed = false) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new V3(...p)), closed, 'centripetal');
  return add(parent, new THREE.TubeGeometry(curve, segs, r, radial, closed), mat);
}

function rod(parent, a, b, r, mat, radial = 10, r2 = r) {
  const A = new V3(...a), B = new V3(...b);
  const m = add(parent, new THREE.CylinderGeometry(r2, r, A.distanceTo(B), radial), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, B.sub(A).normalize());
  return m;
}

// Lathe a profile of [radius, t] (t = 0..1 along the axis) and stand it from a to b.
function latheAlong(parent, a, b, profile, mat, segs = 28) {
  const A = new V3(...a), B = new V3(...b), len = A.distanceTo(B);
  const g = new THREE.LatheGeometry(profile.map(([r, t]) => new THREE.Vector2(Math.max(r, 1e-4), t * len)), segs);
  const m = add(parent, g, mat);
  m.position.copy(A);
  m.quaternion.setFromUnitVectors(UP, B.sub(A).normalize());
  return m;
}

// Lathe around the X axis (wheel axle direction). Profile is [radius, x] pairs.
function latheX(profile, segs = 40) {
  const g = new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), segs);
  g.rotateZ(-Math.PI / 2);
  return g;
}

function smoothSide(pts, width, bevel = 0.025) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  s.splineThru(pts.slice(1).map(([a, b]) => new THREE.Vector2(a, b)));
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 24 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2); // shape x -> world z, extrude depth -> world x
  g.computeVertexNormals();
  return g;
}

function roundRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// A thin rounded plate lying in the local XZ plane, thickness along +y (for cylinder fins).
function plateGeo(w, d, t, r) {
  const g = new THREE.ExtrudeGeometry(roundRect(w, d, r), { depth: t, bevelEnabled: false, curveSegments: 4 });
  g.rotateX(-Math.PI / 2);
  return g;
}

const sgnpow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);
const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

// Loft a smooth body through cross-sections spaced along z. Each section:
//   z, y0 (bottom), y1 (top), w (half width), nt/nb (superellipse exponent for the top/bottom
//   half: 2 = round, bigger = boxier, <2 = pinched), split (where the widest point sits between
//   bottom and top, 0..1), x (centre offset).
// mod(z, angle) can scale the section radially, e.g. for the ribs of a tuck-and-roll seat.
export function loftGeo(secs, { ring = 32, sub = 6, mod = null } = {}) {
  const keys = ['z', 'y0', 'y1', 'w', 'nt', 'nb', 'split', 'x'];
  const S = secs.map((s) => ({ nt: 2.4, nb: 2.4, split: 0.5, x: 0, ...s })).sort((a, b) => a.z - b.z);
  const P = [], n = S.length;
  for (let i = 0; i < n - 1; i++) {
    const a = S[Math.max(0, i - 1)], b = S[i], c = S[i + 1], d = S[Math.min(n - 1, i + 2)];
    const last = i === n - 2;
    for (let k = 0; k <= (last ? sub : sub - 1); k++) {
      const t = k / sub, o = {};
      for (const key of keys) o[key] = cr(a[key], b[key], c[key], d[key], t);
      o.w = Math.max(o.w, 0.0008);
      if (o.y1 < o.y0 + 0.002) o.y1 = o.y0 + 0.002;
      P.push(o);
    }
  }
  const pos = [], idx = [];
  const ringPts = (s) => {
    const ym = s.y0 + (s.y1 - s.y0) * s.split, ht = s.y1 - ym, hb = ym - s.y0, out = [];
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), top = sa >= 0;
      const e = 2 / (top ? s.nt : s.nb);
      let x = s.w * sgnpow(ca, e), y = (top ? ht : hb) * sgnpow(sa, e);
      if (mod) { const f = mod(s.z, a, s); x *= f; y *= f; }
      out.push([s.x + x, ym + y, s.z]);
    }
    return out;
  };
  for (const s of P) for (const p of ringPts(s)) pos.push(...p);
  const R = P.length;
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < ring; j++) {
    const A = i * ring + j, B = (i + 1) * ring + j, C = i * ring + (j + 1) % ring, D = (i + 1) * ring + (j + 1) % ring;
    idx.push(A, C, B, C, D, B);
  }
  // Flat end caps with their own vertices, so the sides keep clean normals.
  for (const [s, sign] of [[P[0], -1], [P[R - 1], 1]]) {
    const base = pos.length / 3, pts = ringPts(s);
    pos.push(s.x, s.y0 + (s.y1 - s.y0) * s.split, s.z);
    for (const p of pts) pos.push(...p);
    for (let j = 0; j < ring; j++) {
      const a = base + 1 + j, b = base + 1 + ((j + 1) % ring);
      if (sign > 0) idx.push(base, a, b); else idx.push(base, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A fender/hugger arc around the wheel axle. Angles run from +z (forward) up over +y (top),
// so 0.5*PI is straight above the axle. The surface is crowned across its width and has a
// rolled edge.
function fenderGeo(r, width, a0, a1, crown = 0.012, segs = 48) {
  const pos = [], idx = [], across = 10;
  for (let i = 0; i <= segs; i++) {
    const a = a0 + (a1 - a0) * (i / segs);
    for (let j = 0; j <= across; j++) {
      const t = (j / across) * 2 - 1;
      const edge = Math.max(0, Math.abs(t) - 0.8) / 0.2;
      const rad = r + crown * (1 - t * t) - edge * edge * 0.018;
      const xx = (t * width) / 2 * (1 - edge * 0.06);
      pos.push(xx, rad * Math.sin(a), rad * Math.cos(a));
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < across; j++) {
    const a = i * (across + 1) + j, b = a + across + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A sprocket: toothed disc in the y-z plane, thickness along x.
function sprocketGeo(r, teeth, t) {
  const s = new THREE.Shape();
  for (let k = 0; k < teeth * 4; k++) {
    const a = (k / (teeth * 4)) * Math.PI * 2;
    const rr = k % 4 === 1 || k % 4 === 2 ? r : r - 0.009;
    if (k === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  s.closePath();
  const hole = new THREE.Path(); hole.absarc(0, 0, r * 0.35, 0, Math.PI * 2, true); s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -t / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

// A cast wheel spoke from hub to rim along +y, tapered, with soft edges, thickness along x.
function spokeGeo(r0, r1, w0, w1, t) {
  const s = new THREE.Shape();
  s.moveTo(-w0 / 2, r0); s.lineTo(-w1 / 2, r1); s.lineTo(w1 / 2, r1); s.lineTo(w0 / 2, r0); s.closePath();
  const b = Math.min(0.006, t / 3);
  const g = new THREE.ExtrudeGeometry(s, { depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.8, bevelSegments: 2 });
  g.translate(0, 0, -(t - 2 * b) / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

// --- textures --------------------------------------------------------------------------

let treadTex = null;
function treadBump() {
  if (treadTex) return treadTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#808080'; x.fillRect(0, 0, 128, 128);
  // Profile runs along v (canvas y): tread band in the middle, sidewall outside it.
  x.fillStyle = '#9a9a9a'; x.fillRect(0, 0, 128, 30); x.fillRect(0, 98, 128, 30);
  x.strokeStyle = '#1e1e1e'; x.lineWidth = 7; x.lineCap = 'round';
  // Staggered angled grooves, like a street/trail tyre.
  for (const [u0, v0, u1, v1] of [[10, 36, 40, 60], [74, 36, 104, 60], [40, 68, 10, 92], [104, 68, 74, 92], [58, 50, 70, 78]]) {
    x.beginPath(); x.moveTo(u0, v0); x.lineTo(u1, v1); x.stroke();
  }
  x.lineWidth = 3; x.beginPath(); x.moveTo(0, 30); x.lineTo(128, 30); x.moveTo(0, 98); x.lineTo(128, 98); x.stroke();
  treadTex = new THREE.CanvasTexture(c);
  treadTex.wrapS = THREE.RepeatWrapping; treadTex.repeat.set(22, 1);
  return treadTex;
}

let plateTex = null;
function plateTexture() {
  if (plateTex) return plateTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 80;
  const x = c.getContext('2d');
  x.fillStyle = '#f3f3ef'; x.fillRect(0, 0, 128, 80);
  x.strokeStyle = '#1a2a6c'; x.lineWidth = 4; x.strokeRect(3, 3, 122, 74);
  x.fillStyle = '#1a2a6c'; x.font = 'bold 34px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('M0T0', 64, 44);
  plateTex = new THREE.CanvasTexture(c);
  plateTex.colorSpace = THREE.SRGBColorSpace;
  return plateTex;
}

// --- materials ---------------------------------------------------------------------------

function materials(color, kind) {
  const paint = new THREE.MeshPhysicalMaterial({
    color: color.paint, metalness: color.matte ? 0.1 : 0.3, roughness: color.matte ? 0.62 : 0.32,
    clearcoat: color.matte ? 0 : 1, clearcoatRoughness: 0.06,
  });
  const ds = (m) => { const c = m.clone(); c.side = THREE.DoubleSide; return c; };
  const chrome = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.06 });
  const black = new THREE.MeshStandardMaterial({ color: 0x18191b, metalness: 0.35, roughness: 0.42 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
  return {
    paint, paintDS: ds(paint), chromeDS: ds(chrome), blackDS: ds(black),
    paintFlat: Object.assign(paint.clone(), { flatShading: true }),
    accent: new THREE.MeshPhysicalMaterial({ color: color.accent || '#f4f4f4', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }),
    chrome, black, rubber,
    alu: new THREE.MeshStandardMaterial({ color: 0xc4c8cd, metalness: 0.9, roughness: 0.28 }),
    satin: new THREE.MeshStandardMaterial({ color: 0x2b2d31, metalness: 0.6, roughness: 0.38 }),
    engine: new THREE.MeshStandardMaterial({ color: kind === 'monkey' ? 0xa7aaae : 0x2c2e32, metalness: 0.7, roughness: 0.36 }),
    engineDark: new THREE.MeshStandardMaterial({ color: 0x232427, metalness: 0.5, roughness: 0.5 }),
    fins: new THREE.MeshStandardMaterial({ color: kind === 'monkey' ? 0xc4c7cb : 0x3a3c40, metalness: 0.8, roughness: 0.3 }),
    finEdge: new THREE.MeshStandardMaterial({ color: 0xd9dcdf, metalness: 0.9, roughness: 0.2 }),
    tyre: new THREE.MeshStandardMaterial({ color: 0x171717, roughness: 0.88, bumpMap: treadBump(), bumpScale: 3 }),
    hose: new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.55 }),
    seat: new THREE.MeshStandardMaterial({ color: color.seat, roughness: 0.62, metalness: 0.02 }),
    shock: new THREE.MeshStandardMaterial({ color: color.shock, metalness: 0.4, roughness: 0.3 }),
    lens: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 1.6, roughness: 0.05 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.25, clearcoat: 1 }),
    red: new THREE.MeshStandardMaterial({ color: 0x9a0f0f, emissive: 0x6a0000, emissiveIntensity: 1, roughness: 0.15 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xff9a1f, emissive: 0x552200, roughness: 0.2 }),
    gauge: new THREE.MeshStandardMaterial({ color: 0x0b0d0e, emissive: 0x24343c, roughness: 0.08 }),
    disc: new THREE.MeshStandardMaterial({ color: 0xa6a9ad, metalness: 0.9, roughness: 0.22 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc8a24a, metalness: 0.85, roughness: 0.3 }),
    mirror: new THREE.MeshStandardMaterial({ color: 0xdfe6ea, metalness: 1, roughness: 0.02 }),
    plate: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.5 }),
  };
}

// --- wheels -----------------------------------------------------------------------------

function wheel(M, R, kind, front) {
  const g = new THREE.Group();
  const halfW = front ? 0.058 : 0.066;
  const rim = 0.153;
  // Tyre: rounded street tyre, profile from rim bead over the crown and back.
  const prof = [[rim - 0.004, -halfW * 0.82]];
  for (let k = 0; k <= 18; k++) {
    const a = -Math.PI / 2 + (k / 18) * Math.PI, sw = Math.cos(a);
    prof.push([rim + (R - rim) * (0.3 + 0.7 * Math.pow(sw, 0.7)), halfW * Math.sin(a) * (0.92 + 0.08 * sw)]);
  }
  prof.push([rim - 0.004, halfW * 0.82]);
  add(g, latheX(prof, 64), M.tyre);
  // Rim: polished lip, satin barrel.
  const rimMat = kind === 'monkey' ? M.alu : M.black;
  add(g, latheX([[rim + 0.012, -halfW * 0.86], [rim + 0.012, -halfW * 0.74], [rim - 0.004, -halfW * 0.68], [rim - 0.008, 0], [rim - 0.004, halfW * 0.68], [rim + 0.012, halfW * 0.74], [rim + 0.012, halfW * 0.86]], 48), rimMat);
  // Inner face of the rim, so you don't see through between the spokes.
  add(g, latheX([[rim - 0.01, -halfW * 0.6], [rim - 0.013, halfW * 0.6]], 48), M.satin);
  // Cast spokes: Monkey has 5 straight, Grom 5 split (Y) spokes.
  const nSp = 5;
  for (let k = 0; k < nSp; k++) {
    const a = (k / nSp) * Math.PI * 2;
    const make = (off, w0, w1) => {
      const sp = add(g, spokeGeo(0.045, rim - 0.006, w0, w1, 0.022), rimMat);
      sp.rotation.x = -a + off;
    };
    if (kind === 'monkey') make(0, 0.034, 0.026);
    else { make(0.13, 0.026, 0.016); make(-0.13, 0.026, 0.016); }
  }
  // Hub and axle.
  add(g, latheX([[0.05, -halfW * 0.95], [0.055, -halfW * 0.6], [0.055, halfW * 0.6], [0.05, halfW * 0.95]], 24), rimMat);
  add(g, latheX([[0.016, -halfW - 0.03], [0.016, halfW + 0.03]], 12), M.alu);
  // Brake disc on the right (-x) side: ring plus carrier.
  const dr = front ? 0.11 : 0.095;
  const disc = add(g, new THREE.RingGeometry(dr - 0.028, dr, 48, 1), M.disc);
  disc.rotation.y = -Math.PI / 2; disc.position.x = -halfW - 0.012;
  disc.material = disc.material.clone(); disc.material.side = THREE.DoubleSide;
  for (let k = 0; k < 12; k++) { // drilled holes, as dark dots
    const a = (k / 12) * Math.PI * 2;
    add(g, new THREE.CircleGeometry(0.004, 8), M.black, -halfW - 0.0135, Math.cos(a) * (dr - 0.014), Math.sin(a) * (dr - 0.014)).rotation.y = -Math.PI / 2;
  }
  const carrier = add(g, new THREE.CylinderGeometry(dr - 0.027, dr - 0.027, 0.004, 5), M.satin);
  carrier.rotation.z = Math.PI / 2; carrier.position.x = -halfW - 0.008;
  return g;
}

// --- engine ------------------------------------------------------------------------------
// Horizontal single, cylinder pointing forward and slightly up, cases behind it.
function engine(body, M, kind) {
  const caseMat = M.engine;
  // Crankcase / gearbox core.
  add(body, smoothSide([[-0.15, 0.24], [-0.06, 0.185], [0.07, 0.185], [0.15, 0.24], [0.15, 0.37], [0.07, 0.45], [-0.08, 0.46], [-0.17, 0.38]], 0.19, 0.03), caseMat);
  // Oil sump fins underneath.
  for (let k = 0; k < 4; k++) add(body, new THREE.BoxGeometry(0.15, 0.012, 0.006), M.fins, 0, 0.19, -0.06 + k * 0.04);
  // Right clutch cover: big dome, with an inspection cap and the oil filler.
  latheAlong(body, [-0.09, 0.31, 0.0], [-0.15, 0.31, 0.0], [[0.108, 0], [0.108, 0.25], [0.1, 0.55], [0.082, 0.8], [0.05, 0.95], [0, 1]], caseMat, 36);
  latheAlong(body, [-0.148, 0.31, 0.0], [-0.158, 0.31, 0.0], [[0.035, 0], [0.035, 0.6], [0.03, 1], [0, 1]], M.alu, 20);
  rod(body, [-0.12, 0.4, 0.06], [-0.135, 0.445, 0.07], 0.014, M.black, 10);
  // Left: stator cover and front sprocket cover.
  latheAlong(body, [0.09, 0.33, -0.05], [0.14, 0.33, -0.05], [[0.092, 0], [0.092, 0.3], [0.08, 0.7], [0.05, 0.95], [0, 1]], caseMat, 32);
  latheAlong(body, [0.09, 0.27, -0.14], [0.12, 0.27, -0.14], [[0.05, 0], [0.05, 0.5], [0.04, 1], [0, 1]], M.engineDark, 20);
  // Case bolts around the covers.
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    add(body, new THREE.CylinderGeometry(0.006, 0.006, 0.01, 6), M.alu, -0.13, 0.31 + Math.cos(a) * 0.095, Math.sin(a) * 0.095).rotation.z = Math.PI / 2;
  }

  // Cylinder: tilted 15 degrees up from horizontal, local +y along the bore.
  const ang = 15 * Math.PI / 180;
  const cyl = new THREE.Group();
  cyl.position.set(0, 0.31, 0.06);
  cyl.quaternion.setFromUnitVectors(UP, new V3(0, Math.sin(ang), Math.cos(ang)));
  body.add(cyl);
  add(cyl, new THREE.CylinderGeometry(0.048, 0.048, 0.2, 20), M.engineDark, 0, 0.1, 0);
  for (let k = 0; k < 8; k++) add(cyl, plateGeo(0.15, 0.14, 0.006, 0.02), k % 2 ? M.fins : M.finEdge, 0, 0.012 + k * 0.016, 0);
  // Head: rounded block with its own fins, then the cam cover.
  add(cyl, plateGeo(0.155, 0.15, 0.05, 0.025), caseMat, 0, 0.138, 0);
  for (let k = 0; k < 2; k++) add(cyl, plateGeo(0.168, 0.16, 0.005, 0.025), M.fins, 0, 0.145 + k * 0.016, 0);
  add(cyl, plateGeo(0.12, 0.11, 0.035, 0.03), caseMat, 0, 0.19, 0);
  for (const [x, z] of [[0.045, 0.04], [-0.045, 0.04], [0.045, -0.04], [-0.045, -0.04]]) add(cyl, new THREE.CylinderGeometry(0.007, 0.007, 0.01, 8), M.alu, x, 0.228, z);
  // Spark plug boot on top (local -z is up) and the lead back to the coil.
  rod(cyl, [0, 0.165, -0.07], [0, 0.17, -0.11], 0.012, M.rubber, 10);
  // Points in body space: along the bore at t, offset "up" (out of the top of the head).
  const dir = new V3(0, Math.sin(ang), Math.cos(ang)), upv = new V3(0, Math.cos(ang), -Math.sin(ang));
  const at = (t, u, x = 0) => new V3(0, 0.31, 0.06).addScaledVector(dir, t).addScaledVector(upv, u).setX(x).toArray();
  tube(body, [at(0.17, 0.11), at(0.12, 0.16), at(0.0, 0.2, 0.02), [0.03, 0.56, -0.02]], 0.005, M.hose, 20, 6);
  // Intake: throttle body off the top of the head, rubber boot back to the airbox under the seat.
  tube(body, [at(0.15, 0.07), at(0.1, 0.11), at(-0.02, 0.15), [0, 0.53, -0.1]], 0.024, M.rubber, 20, 12);
  latheAlong(body, at(0.07, 0.125), at(-0.01, 0.15), [[0.032, 0], [0.032, 1]], M.alu, 16);
  // Throttle cable off the throttle body.
  tube(body, [at(0.04, 0.17, -0.02), [-0.02, 0.62, 0.05], [-0.04, 0.74, 0.14], [-0.04, 0.82, 0.2]], 0.0045, M.hose, 16, 6);
  // Clutch cable to the left case.
  tube(body, [[0.12, 0.38, 0.02], [0.1, 0.55, 0.1], [0.06, 0.74, 0.16], [0.05, 0.83, 0.2]], 0.0045, M.hose, 16, 6);
  return { exhaustPort: at(0.19, -0.07) };
}

// --- builder -----------------------------------------------------------------------------

// Builds the whole bike. Returns the root plus handles the game animates.
export function buildBike(spec, colorIdx = 0) {
  const kind = spec.id, monkey = kind === 'monkey';
  const color = spec.colors[colorIdx] || spec.colors[0];
  const M = materials(color, kind);
  const R = spec.R, L = spec.wheelbase;
  const rearZ = -0.62, frontZ = rearZ + L;
  const COMY = 0.62, COMZ = rearZ + L * 0.47; // with a rider aboard

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.set(0, -COMY, -COMZ);
  root.add(body);

  // --- steering head and front end ---
  const rake = spec.rake, forkLen = 0.75;
  const head = new V3(0, R + forkLen * Math.cos(rake), frontZ - forkLen * Math.sin(rake));
  const steer = new THREE.Group();
  steer.position.copy(head);
  steer.rotation.x = -rake;
  body.add(steer);
  const steerYaw = new THREE.Group();
  steer.add(steerYaw);
  const lower = new THREE.Group(); // slides along the fork when it compresses
  steerYaw.add(lower);

  // Upside-down fork: fat outer tubes up top, chrome stanchions sliding out of them.
  const outerMat = monkey ? M.satin : M.gold;
  for (const sx of [1, -1]) {
    latheAlong(steerYaw, [sx * 0.085, -0.4, 0], [sx * 0.085, 0.09, 0], [[0.031, 0], [0.033, 0.04], [0.033, 0.75], [0.03, 0.8], [0.03, 1], [0.022, 1]], outerMat, 20);
    rod(lower, [sx * 0.085, -0.36, 0], [sx * 0.085, -forkLen + 0.05, 0.0], 0.02, M.chrome, 16);
    // Dust seal and axle lug.
    latheAlong(lower, [sx * 0.085, -0.41, 0], [sx * 0.085, -0.39, 0], [[0.026, 0], [0.026, 1]], M.rubber, 16);
    add(lower, smoothSide([[-0.04, -0.03], [0.03, -0.03], [0.04, 0.02], [0.0, 0.08], [-0.03, 0.05]], 0.05, 0.01), M.black, sx * 0.085, -forkLen, 0.0);
  }
  rod(lower, [0.12, -forkLen, 0], [-0.12, -forkLen, 0], 0.011, M.alu); // axle
  // Triple clamps.
  add(steerYaw, smoothSide([[-0.05, -0.02], [0.03, -0.02], [0.05, 0.0], [0.03, 0.02], [-0.05, 0.02]], 0.24, 0.012), M.satin, 0, 0.07, 0.0);
  add(steerYaw, smoothSide([[-0.05, -0.025], [0.04, -0.025], [0.06, 0.0], [0.04, 0.025], [-0.05, 0.025]], 0.24, 0.012), M.satin, 0, -0.085, 0.0);
  add(steerYaw, new THREE.CylinderGeometry(0.017, 0.017, 0.012, 12), M.alu, 0, 0.096, 0);

  const frontWheel = wheel(M, R, kind, true);
  frontWheel.position.set(0, -forkLen, 0.0);
  lower.add(frontWheel);
  // Front brake caliper on the right leg, behind the axle.
  const cal = add(lower, smoothSide([[-0.05, -0.03], [0.04, -0.035], [0.05, 0.03], [-0.04, 0.035]], 0.035, 0.01), monkey ? M.black : M.gold, -0.082, -forkLen + 0.055, -0.07);
  cal.rotation.x = 0.6;

  // Front fender: Monkey = tall chrome hoop on stays, Grom = short painted blade.
  const ff = new THREE.Group();
  ff.position.set(0, -forkLen, 0.0);
  ff.rotation.x = rake; // undo the rake so the fender sits level over the wheel
  lower.add(ff);
  if (monkey) {
    add(ff, fenderGeo(R + 0.045, 0.14, -0.08 * Math.PI, 0.82 * Math.PI, 0.014), M.chromeDS);
    for (const sx of [1, -1]) {
      for (const a of [0.15, 0.55]) rod(ff, [sx * 0.074, 0.0, 0.0], [sx * 0.074, (R + 0.045) * Math.sin(a * Math.PI), (R + 0.045) * Math.cos(a * Math.PI)], 0.0055, M.chrome);
    }
  } else {
    add(ff, fenderGeo(R + 0.03, 0.125, 0.1 * Math.PI, 0.64 * Math.PI, 0.012), M.paintDS);
  }

  // Brake hose from the bar master cylinder down the right fork leg to the caliper.
  const barY = monkey ? 0.13 : 0.07;
  tube(steerYaw, [[-0.2, barY + 0.03, -0.08], [-0.17, barY + 0.02, 0.06], [-0.13, -0.08, 0.1], [-0.12, -0.3, 0.06]], 0.0055, M.hose, 24, 6);
  tube(lower, [[-0.12, -0.28, 0.06], [-0.12, -0.5, 0.04], [-0.105, -forkLen + 0.1, -0.04]], 0.0055, M.hose, 16, 6);

  // Handlebars, grips, controls.
  const barMat = monkey ? M.chrome : M.black;
  const gx = monkey ? 0.33 : 0.32, gz = monkey ? -0.17 : -0.12;
  const barPts = (s) => monkey
    ? [[s * 0.37, barY + 0.05, gz - 0.01], [s * gx, barY + 0.045, gz], [s * 0.22, barY + 0.06, -0.09], [s * 0.13, barY + 0.03, -0.01], [s * 0.06, 0.1, 0.02], [0, 0.1, 0.02]]
    : [[s * 0.37, barY + 0.03, gz - 0.01], [s * gx, barY + 0.03, gz], [s * 0.18, barY + 0.025, -0.06], [s * 0.08, barY, -0.01], [0, barY, 0]];
  tube(steerYaw, [...barPts(1), ...barPts(-1).reverse().slice(1)], 0.011, barMat, 64, 10);
  if (!monkey) for (const sx of [1, -1]) add(steerYaw, new THREE.BoxGeometry(0.04, 0.03, 0.04), M.satin, sx * 0.06, barY - 0.015, 0); // risers
  else for (const sx of [1, -1]) add(steerYaw, new THREE.CylinderGeometry(0.018, 0.018, 0.04, 10), M.chrome, sx * 0.04, 0.085, 0.02);
  const gripL = new THREE.Object3D(), gripR = new THREE.Object3D();
  gripL.position.set(gx, barY + 0.045, gz); gripR.position.set(-gx, barY + 0.045, gz);
  steerYaw.add(gripL, gripR);
  for (const sx of [1, -1]) {
    const bp = barPts(sx), a = bp[1], b = bp[0];
    const dirv = new V3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const p0 = new V3(...a).addScaledVector(dirv, -0.06), p1 = new V3(...a).addScaledVector(dirv, 0.075);
    latheAlong(steerYaw, p0.toArray(), p1.toArray(), [[0.017, 0], [0.019, 0.08], [0.018, 0.5], [0.019, 0.92], [0.022, 0.96], [0.022, 1], [0.01, 1]], M.rubber, 16);
    latheAlong(steerYaw, p1.toArray(), p1.clone().addScaledVector(dirv, 0.02).toArray(), [[0.016, 0], [0.016, 1], [0, 1]], monkey ? M.chrome : M.alu, 12);
    // Switch housing inboard of the grip, lever pivot, lever.
    const sw = p0.clone().addScaledVector(dirv, -0.025);
    add(steerYaw, smoothSide([[-0.025, -0.02], [0.025, -0.02], [0.03, 0.02], [-0.02, 0.028]], 0.045, 0.008), M.black, sw.x, sw.y, sw.z);
    const pv = sw.clone().addScaledVector(dirv, -0.04);
    add(steerYaw, new THREE.BoxGeometry(0.035, 0.03, 0.04), M.black, pv.x, pv.y, pv.z + 0.02);
    tube(steerYaw, [[pv.x, pv.y, pv.z + 0.04], [pv.x + sx * 0.06, pv.y + 0.005, pv.z + 0.06], [pv.x + sx * 0.14, pv.y - 0.005, pv.z + 0.045]], 0.0065, M.alu, 12, 6);
    if (sx < 0) add(steerYaw, smoothSide([[-0.02, 0], [0.025, 0], [0.025, 0.035], [-0.02, 0.03]], 0.035, 0.008), M.black, pv.x, pv.y + 0.015, pv.z - 0.01); // master cylinder
    // Clutch/throttle cables looping down in front of the head.
    tube(steerYaw, [[pv.x - sx * 0.01, pv.y, pv.z + 0.01], [sx * 0.15, barY - 0.02, 0.09], [sx * 0.06, -0.06, 0.1], [sx * 0.04, -0.16, 0.02]], 0.0045, M.hose, 20, 6);
  }

  if (monkey) {
    // Round chrome headlight bucket with an LED ring, round gauge, round mirrors.
    const hl = new THREE.Group(); hl.position.set(0, -0.055, 0.12); hl.rotation.x = rake; steerYaw.add(hl);
    latheAlong(hl, [0, 0, -0.08], [0, 0, 0.012], [[0.02, 0], [0.05, 0.2], [0.075, 0.5], [0.088, 0.85], [0.09, 1]], M.chrome, 36);
    latheAlong(hl, [0, 0, 0.012], [0, 0, -0.03], [[0.082, 0], [0.06, 0.4], [0.025, 1]], M.chrome, 32); // reflector
    add(hl, new THREE.TorusGeometry(0.045, 0.007, 8, 32), M.lens, 0, 0, -0.006);
    add(hl, new THREE.CircleGeometry(0.018, 20), M.lens, 0, 0, -0.012);
    const dome = add(hl, new THREE.SphereGeometry(0.087, 32, 10, 0, Math.PI * 2, 0, 0.45), M.glass, 0, 0, -0.055);
    dome.rotation.x = Math.PI / 2;
    add(hl, new THREE.TorusGeometry(0.088, 0.007, 10, 40), M.chrome, 0, 0, 0.014);
    // Headlight ears.
    for (const sx of [1, -1]) rod(hl, [sx * 0.085, 0, -0.03], [sx * 0.07, 0.02, -0.11], 0.008, M.chrome);
    // Blinkers on stalks.
    for (const sx of [1, -1]) {
      rod(hl, [sx * 0.07, -0.02, -0.05], [sx * 0.16, -0.02, -0.045], 0.008, M.chrome);
      latheAlong(hl, [sx * 0.16, -0.02, -0.06], [sx * 0.16, -0.02, -0.005], [[0.012, 0], [0.026, 0.4], [0.026, 0.8], [0.02, 1], [0, 1]], M.chrome, 16);
      add(hl, new THREE.SphereGeometry(0.024, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.amber, sx * 0.16, -0.02, -0.004).rotation.x = Math.PI / 2;
    }
    const gauge = new THREE.Group(); gauge.position.set(0, 0.13, 0.01); gauge.rotation.x = -0.55; steerYaw.add(gauge);
    latheAlong(gauge, [0, -0.03, 0], [0, 0.012, 0], [[0.02, 0], [0.05, 0.3], [0.052, 1]], M.black, 28);
    add(gauge, new THREE.TorusGeometry(0.05, 0.005, 8, 32), M.chrome, 0, 0.012, 0).rotation.x = Math.PI / 2;
    add(gauge, new THREE.CircleGeometry(0.046, 28), M.gauge, 0, 0.011, 0).rotation.x = -Math.PI / 2;
    for (const sx of [1, -1]) {
      rod(steerYaw, [sx * 0.2, barY + 0.07, -0.07], [sx * 0.26, barY + 0.26, -0.06], 0.006, M.chrome);
      const mir = new THREE.Group(); mir.position.set(sx * 0.265, barY + 0.3, -0.055); mir.rotation.x = -0.15; steerYaw.add(mir);
      latheAlong(mir, [0, 0, 0.02], [0, 0, -0.01], [[0, 0], [0.04, 0.3], [0.05, 0.7], [0.052, 1]], M.chrome, 24);
      add(mir, new THREE.CircleGeometry(0.048, 24), M.mirror, 0, 0, -0.011).rotation.y = Math.PI;
    }
  } else {
    // Grom: compact angular LED headlight cowl, slim LCD, square mirrors.
    const hl = new THREE.Group(); hl.position.set(0, -0.05, 0.115); hl.rotation.x = rake; steerYaw.add(hl);
    add(hl, loftGeo([
      { z: -0.07, y0: -0.05, y1: 0.06, w: 0.06, nt: 2, nb: 2 },
      { z: -0.02, y0: -0.075, y1: 0.085, w: 0.095, nt: 1.7, nb: 2.2 },
      { z: 0.03, y0: -0.07, y1: 0.075, w: 0.09, nt: 1.5, nb: 2 },
      { z: 0.055, y0: -0.05, y1: 0.05, w: 0.07, nt: 1.5, nb: 2 },
    ], { ring: 8, sub: 2 }), M.paintFlat);
    add(hl, new THREE.BoxGeometry(0.12, 0.028, 0.012), M.lens, 0, 0.015, 0.058).rotation.x = -0.25;
    add(hl, new THREE.BoxGeometry(0.09, 0.016, 0.012), M.lens, 0, -0.03, 0.056);
    add(hl, new THREE.BoxGeometry(0.15, 0.09, 0.01), M.black, 0, -0.005, 0.05);
    for (const sx of [1, -1]) {
      const bl = add(hl, new THREE.BoxGeometry(0.03, 0.012, 0.035), M.amber, sx * 0.085, 0.06, 0.0);
      bl.rotation.z = sx * 0.3;
    }
    const lcd = add(steerYaw, loftGeo([{ z: -0.04, y0: -0.02, y1: 0.02, w: 0.065, nt: 4, nb: 4 }, { z: 0.04, y0: -0.02, y1: 0.03, w: 0.07, nt: 4, nb: 4 }], { ring: 16, sub: 2 }), M.black, 0, 0.13, 0.03);
    lcd.rotation.x = -0.45;
    const face = add(steerYaw, new THREE.PlaneGeometry(0.11, 0.06), M.gauge, 0, 0.157, 0.03);
    face.rotation.x = -Math.PI / 2 - 0.45 + 0.05;
    for (const sx of [1, -1]) {
      rod(steerYaw, [sx * 0.19, barY + 0.05, -0.06], [sx * 0.25, barY + 0.22, -0.06], 0.006, M.black);
      const mir = add(steerYaw, loftGeo([{ z: -0.012, y0: -0.03, y1: 0.03, w: 0.06, nt: 3, nb: 3 }, { z: 0.012, y0: -0.03, y1: 0.03, w: 0.06, nt: 3, nb: 3 }], { ring: 16, sub: 2 }), M.black, sx * 0.26, barY + 0.25, -0.06);
      mir.rotation.z = sx * 0.15;
    }
  }

  // --- frame ---
  const pivot = new V3(0, 0.36, rearZ + 0.5);
  add(body, new THREE.CylinderGeometry(0.034, 0.034, 0.17, 16), M.black, head.x, head.y - 0.07, head.z + 0.03).rotation.x = -rake;
  tube(body, [[0, head.y - 0.04, head.z - 0.01], [0, 0.8, head.z - 0.17], [0, 0.66, -0.04], [0, 0.52, pivot.z + 0.02], [0, pivot.y + 0.05, pivot.z]], 0.03, M.black, 30, 14);
  // Seat rails as one loop round the back, and the struts down to the pivot.
  const railSide = (sx) => [[sx * 0.05, 0.64, -0.05], [sx * 0.09, 0.68, -0.28], [sx * 0.095, 0.71, -0.56], [sx * 0.07, 0.72, -0.72]];
  const rail = [...railSide(1), [0, 0.725, -0.77], ...railSide(-1).reverse()];
  tube(body, rail, 0.016, M.black, 60, 8);
  for (const sx of [1, -1]) {
    rod(body, [sx * 0.09, pivot.y + 0.02, pivot.z - 0.02], [sx * 0.095, 0.69, -0.44], 0.014, M.black);
    add(body, smoothSide([[-0.06, -0.05], [0.05, -0.04], [0.06, 0.05], [-0.05, 0.06]], 0.012, 0.004), M.black, sx * 0.1, pivot.y, pivot.z); // pivot plate
  }
  add(body, new THREE.CylinderGeometry(0.018, 0.018, 0.23, 12), M.alu, 0, pivot.y, pivot.z).rotation.z = Math.PI / 2; // pivot bolt

  const eng = engine(body, M, kind);

  // --- exhaust (right side, -x) ---
  const port = eng.exhaustPort;
  if (monkey) {
    // Header under the engine, then the upswept muffler with a chrome heat shield.
    tube(body, [port, [-0.01, port[1] - 0.07, port[2] + 0.02], [-0.04, 0.18, 0.18], [-0.08, 0.165, 0.0], [-0.13, 0.22, -0.18], [-0.17, 0.35, -0.3], [-0.18, 0.4, -0.34]], 0.021, M.satin, 60, 12);
    const m0 = [-0.18, 0.39, -0.32], m1 = [-0.192, 0.565, -0.82];
    latheAlong(body, m0, m1, [[0.025, 0], [0.042, 0.08], [0.048, 0.2], [0.05, 0.85], [0.046, 0.94], [0.03, 0.97], [0.03, 1]], M.satin, 28);
    latheAlong(body, [m1[0], m1[1] - 0.006, m1[2] + 0.02], [m1[0], m1[1] + 0.006, m1[2] - 0.02], [[0.032, 0], [0.032, 1]], M.chrome, 20);
    const shield = latheAlong(body, [-0.183, 0.41, -0.38], [-0.19, 0.53, -0.74], [[0.058, 0], [0.06, 0.1], [0.06, 0.9], [0.058, 1]], M.chromeDS, 32);
    shield.geometry.dispose();
    // Only the outer, upper part of the shield: a partial lathe.
    const len = new V3(...[-0.183, 0.41, -0.38]).distanceTo(new V3(-0.19, 0.53, -0.74));
    shield.geometry = new THREE.LatheGeometry([[0.058, 0], [0.061, 0.08], [0.061, 0.92], [0.058, 1]].map(([r, t]) => new THREE.Vector2(r, t * len)), 32, Math.PI * 0.95, Math.PI * 1.05);
    for (let k = 0; k < 6; k++) { // perforations
      const t = 0.15 + k * 0.12, p = new V3(-0.183, 0.41, -0.38).lerp(new V3(-0.19, 0.53, -0.74), t);
      add(body, new THREE.CircleGeometry(0.009, 10), M.black, p.x - 0.062, p.y + 0.005, p.z).rotation.y = -Math.PI / 2;
    }
  } else {
    // Short, low muffler tucked behind the engine with a black shield and silver end can.
    tube(body, [port, [-0.01, port[1] - 0.07, port[2] + 0.02], [-0.04, 0.17, 0.16], [-0.07, 0.15, 0.0], [-0.11, 0.18, -0.14]], 0.021, M.satin, 50, 12);
    const m0 = [-0.12, 0.185, -0.15], m1 = [-0.17, 0.3, -0.47];
    latheAlong(body, m0, m1, [[0.025, 0], [0.055, 0.1], [0.064, 0.3], [0.062, 0.85], [0.05, 0.95], [0.04, 1]], M.black, 28);
    latheAlong(body, [-0.168, 0.296, -0.46], [-0.175, 0.31, -0.5], [[0.042, 0], [0.04, 0.6], [0.025, 1]], M.alu, 20);
    const sh = add(body, smoothSide([[0.0, -0.035], [0.26, 0.04], [0.26, 0.1], [0.02, 0.04]], 0.01, 0.004), M.satin, -0.215, 0.2, -0.16);
    sh.rotation.y = 0.12;
  }

  // --- bodywork ---
  if (monkey) {
    // Teardrop tank: rounded, widest a little forward of centre.
    add(body, loftGeo([
      { z: -0.17, y0: 0.72, y1: 0.78, w: 0.05, split: 0.4 },
      { z: -0.12, y0: 0.675, y1: 0.84, w: 0.12, split: 0.38, nb: 3 },
      { z: -0.02, y0: 0.655, y1: 0.885, w: 0.152, split: 0.36, nb: 3.2 },
      { z: 0.09, y0: 0.67, y1: 0.895, w: 0.148, split: 0.38, nb: 3 },
      { z: 0.17, y0: 0.72, y1: 0.885, w: 0.11, split: 0.42 },
      { z: 0.215, y0: 0.79, y1: 0.87, w: 0.04, split: 0.5 },
    ], { ring: 40, sub: 8 }), M.paint);
    // Chrome filler cap, knee rubbers, side emblems.
    latheAlong(body, [0, 0.885, 0.06], [0, 0.905, 0.065], [[0.032, 0], [0.032, 0.6], [0.026, 1], [0, 1]], M.chrome, 24);
    for (const sx of [1, -1]) {
      const kp = add(body, loftGeo([
        { z: -0.16, y0: 0.73, y1: 0.8, w: 0.008 }, { z: -0.1, y0: 0.71, y1: 0.82, w: 0.012 }, { z: -0.04, y0: 0.72, y1: 0.81, w: 0.01 },
      ], { ring: 16, sub: 4 }), M.rubber, sx * 0.132, 0, 0);
      kp.rotation.z = sx * 0.12;
      const em = add(body, new THREE.CylinderGeometry(0.035, 0.035, 0.006, 24), M.chrome, sx * 0.151, 0.79, 0.07);
      em.rotation.z = Math.PI / 2 + sx * 0.25; em.scale.set(1, 1, 0.55);
    }
    // Side covers under the seat.
    for (const sx of [1, -1]) {
      add(body, loftGeo([
        { z: -0.43, y0: 0.52, y1: 0.64, w: 0.012 }, { z: -0.36, y0: 0.49, y1: 0.665, w: 0.02 },
        { z: -0.25, y0: 0.49, y1: 0.67, w: 0.022 }, { z: -0.17, y0: 0.53, y1: 0.65, w: 0.012 },
      ], { ring: 20, sub: 4 }), M.paint, sx * 0.105, 0, 0);
    }
    // Black airbox / battery box between them.
    add(body, loftGeo([{ z: -0.42, y0: 0.47, y1: 0.68, w: 0.08, nt: 4, nb: 4 }, { z: -0.12, y0: 0.45, y1: 0.66, w: 0.085, nt: 4, nb: 4 }], { ring: 20, sub: 2 }), M.engineDark);
    // Thick tuck-and-roll seat with a chrome base trim.
    const rib = (z, a) => (z < -0.16 && z > -0.72 && Math.sin(a) > 0.25 ? 1 + 0.045 * Math.pow(Math.abs(Math.cos(((z + 0.16) / 0.07) * Math.PI)), 3) : 1);
    add(body, loftGeo([
      { z: -0.8, y0: 0.73, y1: 0.775, w: 0.06, nt: 3, nb: 5 },
      { z: -0.76, y0: 0.712, y1: 0.8, w: 0.115, nt: 3.5, nb: 6 },
      { z: -0.6, y0: 0.7, y1: 0.815, w: 0.138, nt: 4, nb: 6 },
      { z: -0.38, y0: 0.695, y1: 0.808, w: 0.142, nt: 4, nb: 6 },
      { z: -0.2, y0: 0.7, y1: 0.8, w: 0.14, nt: 4, nb: 6 },
      { z: -0.12, y0: 0.72, y1: 0.79, w: 0.105, nt: 3, nb: 5 },
      { z: -0.08, y0: 0.74, y1: 0.775, w: 0.05, nt: 3, nb: 4 },
    ], { ring: 40, sub: 10, mod: rib }), M.seat);
    add(body, loftGeo([
      { z: -0.79, y0: 0.703, y1: 0.722, w: 0.11, nt: 6, nb: 6 }, { z: -0.6, y0: 0.69, y1: 0.71, w: 0.142, nt: 6, nb: 6 },
      { z: -0.25, y0: 0.69, y1: 0.71, w: 0.146, nt: 6, nb: 6 }, { z: -0.13, y0: 0.705, y1: 0.725, w: 0.11, nt: 6, nb: 6 },
    ], { ring: 32, sub: 6 }), M.chrome);
    // Passenger grab strap.
    add(body, loftGeo([{ z: -0.62, y0: 0.81, y1: 0.822, w: 0.143, nt: 6, nb: 6 }, { z: -0.58, y0: 0.81, y1: 0.822, w: 0.143, nt: 6, nb: 6 }], { ring: 24, sub: 2 }), M.rubber);
    // Chrome rear fender hoop.
    add(body, fenderGeo(R + 0.06, 0.16, 0.28 * Math.PI, 1.1 * Math.PI, 0.014), M.chromeDS, 0, R, rearZ);
    // Taillight on the fender, blinkers, number plate.
    const tlZ = rearZ - 0.29, tlY = 0.5;
    const tl = new THREE.Group(); tl.position.set(0, tlY, tlZ); tl.rotation.x = -0.45; body.add(tl);
    latheAlong(tl, [0, 0, 0.03], [0, 0, -0.03], [[0.03, 0], [0.05, 0.4], [0.052, 1]], M.chrome, 24);
    add(tl, new THREE.SphereGeometry(0.048, 24, 8, 0, Math.PI * 2, 0, 0.6), M.red, 0, 0, -0.006).rotation.x = -Math.PI / 2;
    for (const sx of [1, -1]) {
      rod(body, [sx * 0.06, tlY + 0.03, tlZ + 0.05], [sx * 0.16, tlY + 0.035, tlZ + 0.04], 0.007, M.chrome);
      latheAlong(body, [sx * 0.165, tlY + 0.035, tlZ + 0.06], [sx * 0.165, tlY + 0.035, tlZ + 0.01], [[0.012, 0], [0.024, 0.4], [0.024, 0.8], [0.018, 1], [0, 1]], M.chrome, 16);
      add(body, new THREE.SphereGeometry(0.022, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.amber, sx * 0.165, tlY + 0.035, tlZ + 0.01).rotation.x = -Math.PI / 2;
    }
    const pl = add(body, new THREE.PlaneGeometry(0.17, 0.106), M.plate, 0, tlY - 0.1, tlZ - 0.04);
    pl.rotation.y = Math.PI; pl.rotation.x = 0.25;
    add(body, new THREE.BoxGeometry(0.18, 0.115, 0.006), M.black, 0, tlY - 0.1, tlZ - 0.036).rotation.x = -0.25;
  } else {
    // Grom: faceted tank cover and wing shrouds, flat seat, sharp tail.
    add(body, loftGeo([
      { z: -0.14, y0: 0.72, y1: 0.79, w: 0.06, nt: 2.2, nb: 4 },
      { z: -0.06, y0: 0.68, y1: 0.85, w: 0.13, nt: 2.2, nb: 4, split: 0.45 },
      { z: 0.08, y0: 0.66, y1: 0.87, w: 0.145, nt: 2, nb: 4, split: 0.45 },
      { z: 0.2, y0: 0.7, y1: 0.86, w: 0.12, nt: 1.9, nb: 3 },
      { z: 0.27, y0: 0.77, y1: 0.85, w: 0.06, nt: 2, nb: 3 },
    ], { ring: 14, sub: 4 }), M.paintFlat);
    for (const sx of [1, -1]) {
      // Shroud: thin angular wing from the tank side forward past the head.
      add(body, loftGeo([
        { z: -0.05, y0: 0.6, y1: 0.76, w: 0.012, x: sx * 0.14, nt: 1.6, nb: 1.6 },
        { z: 0.1, y0: 0.53, y1: 0.82, w: 0.02, x: sx * 0.152, nt: 1.4, nb: 1.6 },
        { z: 0.25, y0: 0.56, y1: 0.84, w: 0.02, x: sx * 0.14, nt: 1.4, nb: 1.6 },
        { z: 0.34, y0: 0.66, y1: 0.8, w: 0.012, x: sx * 0.11, nt: 1.6, nb: 1.6 },
      ], { ring: 10, sub: 4 }), M.paintFlat);
      // Accent graphic on the shroud.
      add(body, loftGeo([
        { z: 0.02, y0: 0.62, y1: 0.66, w: 0.004, x: sx * 0.165 },
        { z: 0.18, y0: 0.66, y1: 0.73, w: 0.004, x: sx * 0.168 },
        { z: 0.28, y0: 0.72, y1: 0.76, w: 0.003, x: sx * 0.155 },
      ], { ring: 8, sub: 3 }), M.accent);
      // Side panel under the seat.
      add(body, loftGeo([
        { z: -0.5, y0: 0.62, y1: 0.7, w: 0.01, x: sx * 0.1, nt: 1.6, nb: 1.6 },
        { z: -0.32, y0: 0.53, y1: 0.73, w: 0.016, x: sx * 0.11, nt: 1.6, nb: 1.6 },
        { z: -0.14, y0: 0.55, y1: 0.72, w: 0.012, x: sx * 0.11, nt: 1.6, nb: 1.6 },
      ], { ring: 10, sub: 3 }), M.paintFlat);
    }
    add(body, loftGeo([{ z: -0.42, y0: 0.5, y1: 0.69, w: 0.085, nt: 4, nb: 4 }, { z: -0.1, y0: 0.47, y1: 0.66, w: 0.09, nt: 4, nb: 4 }], { ring: 20, sub: 2 }), M.engineDark);
    // Flat bench seat.
    add(body, loftGeo([
      { z: -0.66, y0: 0.74, y1: 0.775, w: 0.07, nt: 4, nb: 5 },
      { z: -0.6, y0: 0.72, y1: 0.79, w: 0.115, nt: 5, nb: 6 },
      { z: -0.38, y0: 0.71, y1: 0.785, w: 0.13, nt: 5, nb: 6 },
      { z: -0.18, y0: 0.71, y1: 0.775, w: 0.13, nt: 5, nb: 6 },
      { z: -0.09, y0: 0.73, y1: 0.77, w: 0.09, nt: 4, nb: 5 },
      { z: -0.05, y0: 0.745, y1: 0.765, w: 0.04, nt: 3, nb: 4 },
    ], { ring: 36, sub: 8 }), M.seat);
    // Tail cowl rising behind the seat, LED taillight underneath its tip.
    add(body, loftGeo([
      { z: -0.92, y0: 0.775, y1: 0.8, w: 0.025, nt: 1.8, nb: 3 },
      { z: -0.8, y0: 0.74, y1: 0.795, w: 0.07, nt: 1.8, nb: 3 },
      { z: -0.62, y0: 0.68, y1: 0.765, w: 0.115, nt: 1.8, nb: 3 },
      { z: -0.5, y0: 0.66, y1: 0.73, w: 0.12, nt: 2, nb: 3 },
    ], { ring: 12, sub: 4 }), M.paintFlat);
    add(body, new THREE.BoxGeometry(0.1, 0.018, 0.03), M.red, 0, 0.765, -0.86);
    // Tail tidy with plate and blinkers.
    rod(body, [0, 0.72, -0.72], [0, 0.55, -0.9], 0.01, M.black);
    const pl = add(body, new THREE.PlaneGeometry(0.17, 0.106), M.plate, 0, 0.5, -0.915);
    pl.rotation.y = Math.PI; pl.rotation.x = 0.2;
    add(body, new THREE.BoxGeometry(0.18, 0.115, 0.006), M.black, 0, 0.5, -0.91).rotation.x = -0.2;
    for (const sx of [1, -1]) {
      rod(body, [sx * 0.03, 0.6, -0.87], [sx * 0.1, 0.6, -0.87], 0.006, M.black);
      add(body, new THREE.BoxGeometry(0.035, 0.016, 0.03), M.amber, sx * 0.11, 0.6, -0.87);
    }
    // Hugger over the rear tyre.
    add(body, fenderGeo(R + 0.03, 0.14, 0.4 * Math.PI, 0.92 * Math.PI, 0.01), M.blackDS, 0, R, rearZ);
  }

  // Footpegs, pedals, side stand.
  const pegZ = -0.06, pegY = 0.3;
  for (const sx of [1, -1]) {
    add(body, smoothSide([[-0.04, -0.03], [0.04, -0.02], [0.03, 0.03], [-0.03, 0.03]], 0.012, 0.004), M.black, sx * 0.1, pegY, pegZ);
    latheAlong(body, [sx * 0.1, pegY, pegZ], [sx * 0.215, pegY, pegZ], [[0.017, 0], [0.019, 0.1], [0.018, 0.5], [0.019, 0.9], [0.017, 1], [0, 1]], M.rubber, 12);
    // Passenger pegs on hangers.
    rod(body, [sx * 0.095, 0.5, -0.38], [sx * 0.11, 0.37, -0.42], 0.01, M.black);
    rod(body, [sx * 0.11, 0.37, -0.42], [sx * 0.19, 0.37, -0.43], 0.012, M.alu);
  }
  // Brake pedal (right) and shifter (left).
  tube(body, [[-0.12, pegY + 0.01, pegZ - 0.02], [-0.15, pegY - 0.01, pegZ + 0.08], [-0.155, pegY - 0.02, pegZ + 0.16]], 0.008, M.black, 12, 8);
  add(body, new THREE.BoxGeometry(0.05, 0.012, 0.035), M.alu, -0.165, pegY - 0.015, pegZ + 0.17);
  rod(body, [0.12, 0.33, -0.1], [0.14, 0.35, 0.1], 0.007, M.black);
  rod(body, [0.14, 0.35, 0.1], [0.18, 0.35, 0.1], 0.009, M.rubber);
  // Side stand, tucked up along the left.
  tube(body, [[0.1, 0.24, -0.06], [0.12, 0.2, -0.2], [0.13, 0.18, -0.33]], 0.011, M.black, 12, 8);
  add(body, new THREE.BoxGeometry(0.03, 0.01, 0.05), M.black, 0.13, 0.176, -0.34);

  // --- swingarm, rear wheel, chain, shocks ---
  const swing = new THREE.Group(); swing.position.copy(pivot); body.add(swing);
  const axleLocal = new V3(0, R - pivot.y, rearZ - pivot.z);
  const armMat = monkey ? M.black : M.alu;
  for (const sx of [1, -1]) {
    const y0 = 0, y1 = axleLocal.y, z1 = axleLocal.z;
    add(swing, loftGeo([
      { z: z1 - 0.03, y0: y1 - 0.02, y1: y1 + 0.02, w: 0.012, nt: 4, nb: 4 },
      { z: z1 * 0.6, y0: y1 * 0.6 - 0.025, y1: y1 * 0.6 + 0.025, w: 0.016, nt: 4, nb: 4 },
      { z: -0.03, y0: y0 - 0.032, y1: y0 + 0.03, w: 0.018, nt: 4, nb: 4 },
      { z: 0.02, y0: y0 - 0.025, y1: y0 + 0.025, w: 0.015, nt: 3, nb: 3 },
    ], { ring: 16, sub: 4 }), armMat, sx * 0.093, 0, 0);
    // Chain adjuster block at the axle.
    add(swing, new THREE.BoxGeometry(0.012, 0.03, 0.05), M.alu, sx * 0.108, y1, z1 + 0.005);
  }
  rod(swing, [0.093, -0.005, -0.08], [-0.093, -0.005, -0.08], 0.018, armMat);
  const rearWheel = wheel(M, R, kind, false);
  rearWheel.position.copy(axleLocal);
  swing.add(rearWheel);
  // Rear brake caliper on the right, on a bracket.
  add(swing, smoothSide([[-0.045, -0.025], [0.04, -0.03], [0.045, 0.03], [-0.04, 0.03]], 0.032, 0.01), M.black, -0.083, axleLocal.y + 0.075, axleLocal.z + 0.04);
  // Rear sprocket (left, +x) and chain with a guard over the top run.
  const spr = add(rearWheel, sprocketGeo(0.088, 34, 0.007), M.satin, 0.078, 0, 0);
  spr.castShadow = false;
  const fs = new V3(0.078, -0.06, 0.02); // front sprocket, relative to the pivot
  const rs = new V3(0.078, axleLocal.y, axleLocal.z);
  const chainPts = [];
  const rr = 0.088, rf = 0.035;
  for (let k = 0; k <= 10; k++) { const a = Math.PI / 2 + (k / 10) * Math.PI; chainPts.push([0.078, rs.y + Math.sin(a) * rr, rs.z + Math.cos(a) * rr * -1]); }
  for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + (k / 10) * Math.PI; chainPts.push([0.078, fs.y + Math.sin(a) * rf, fs.z + Math.cos(a) * rf]); }
  tube(swing, chainPts, 0.0065, M.satin, 90, 6, true);
  add(swing, loftGeo([
    { z: axleLocal.z + 0.06, y0: axleLocal.y + 0.095, y1: axleLocal.y + 0.105, w: 0.022 },
    { z: axleLocal.z * 0.5, y0: axleLocal.y * 0.5 + 0.05, y1: axleLocal.y * 0.5 + 0.06, w: 0.024 },
    { z: -0.05, y0: 0.0, y1: 0.012, w: 0.02 },
  ], { ring: 16, sub: 4 }), M.black, 0.085, 0, 0);

  // Rear shocks: twin on the Monkey, one on the Grom's left side.
  const shocks = [];
  const makeShock = (top, botLocal) => {
    const s = new THREE.Group();
    const spring = [];
    for (let k = 0; k <= 90; k++) {
      const a = (k / 90) * Math.PI * 2 * 8;
      spring.push([Math.cos(a) * 0.028, 0.13 + (k / 90) * 0.56, Math.sin(a) * 0.028]);
    }
    tube(s, spring, 0.0058, M.shock, 360, 6);
    add(s, new THREE.CylinderGeometry(0.012, 0.012, 0.6, 12), M.chrome, 0, 0.5, 0);
    latheAlong(s, [0, 0.02, 0], [0, 0.34, 0], [[0.021, 0], [0.021, 0.95], [0.025, 0.96], [0.025, 1]], M.black, 16);
    latheAlong(s, [0, 0.69, 0], [0, 0.73, 0], [[0.033, 0], [0.033, 1], [0, 1]], monkey ? M.chrome : M.black, 16);
    latheAlong(s, [0, 0.12, 0], [0, 0.135, 0], [[0.032, 0], [0.032, 1], [0, 1]], monkey ? M.chrome : M.black, 16);
    for (const y of [0.0, 0.86]) add(s, new THREE.TorusGeometry(0.018, 0.007, 8, 16), M.black, 0, y, 0).rotation.y = Math.PI / 2;
    body.add(s);
    shocks.push({ obj: s, top, botLocal });
  };
  if (monkey) {
    for (const sx of [1, -1]) makeShock(new V3(sx * 0.105, 0.74, -0.53), new V3(sx * 0.11, axleLocal.y + 0.03, axleLocal.z + 0.06));
  } else {
    makeShock(new V3(0.05, 0.63, -0.3), new V3(0.06, -0.01, -0.17));
  }

  // Shadows from tiny parts cost more than they show; keep them on the bigger pieces only.
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    if (o.geometry.boundingSphere.radius < 0.025) o.castShadow = false;
  });

  return {
    root, body, steer, steerYaw, lower, frontWheel, rearWheel, swing, shocks, gripL, gripR, materials: M,
    info: {
      COMY, COMZ, rearZ, frontZ, pivot: pivot.clone(), swingLen: axleLocal.length(), swingAngle0: Math.atan2(axleLocal.y, -axleLocal.z), rake, forkLen,
      hipY: monkey ? 0.85 : 0.83, peg: { x: 0.2, y: pegY + 0.03, z: pegZ - 0.02 },
    },
  };
}

const _a = new V3(), _b = new V3();
// Keep the shocks attached between frame and swingarm as the suspension moves.
export function updateShocks(bike) {
  for (const s of bike.shocks) {
    _b.copy(s.botLocal);
    bike.swing.localToWorld(_b);
    bike.body.worldToLocal(_b);
    _a.copy(s.top);
    const len = _a.distanceTo(_b);
    s.obj.position.copy(_b);
    s.obj.quaternion.setFromUnitVectors(UP, _a.sub(_b).normalize());
    s.obj.scale.set(1, len / 0.86, 1);
  }
}
