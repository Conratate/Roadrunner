// Bike specs and procedural 3D models.
// Specs are from published figures for the current (5-speed) Monkey 125 and Grom, rounded.
// Model coordinates: ground at y=0, +z forward, +x is the bike's LEFT side.

import * as THREE from '../vendor/three.min.js';

const V3 = THREE.Vector3;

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

// --- small builders ---------------------------------------------------------------------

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
  m.quaternion.setFromUnitVectors(new V3(0, 1, 0), B.sub(A).normalize());
  return m;
}

// Lathe around the X axis (wheel axle direction). Profile is [radius, x] pairs.
function latheX(profile, segs = 40) {
  const g = new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), segs);
  g.rotateZ(-Math.PI / 2);
  return g;
}

// Extrude a side-profile shape (points in z,y) to a given width across x, with bevels.
function sideExtrude(pts, width, bevel = 0.02) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2); // shape x -> world z, extrude depth -> world x
  g.computeVertexNormals();
  return g;
}

function smoothSide(pts, width, bevel = 0.025) {
  // Same as sideExtrude but with a spline outline for soft, padded shapes.
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  s.splineThru(pts.slice(1).map(([a, b]) => new THREE.Vector2(a, b)));
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 24 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

// A fender/hugger arc around the wheel axle. Angles run from +z (forward) up over +y (top),
// so 0.5*PI is straight above the axle. The surface is crowned across its width.
function fenderGeo(r, width, a0, a1, crown = 0.012, segs = 40) {
  const pos = [], idx = [], across = 6;
  for (let i = 0; i <= segs; i++) {
    const a = a0 + (a1 - a0) * (i / segs);
    for (let j = 0; j <= across; j++) {
      const t = (j / across) * 2 - 1;
      const rad = r + crown * (1 - t * t) - (Math.abs(t) > 0.92 ? 0.012 : 0);
      pos.push((t * width) / 2, rad * Math.sin(a), rad * Math.cos(a));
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

function materials(color, kind) {
  const paint = new THREE.MeshPhysicalMaterial({
    color: color.paint, metalness: color.matte ? 0.1 : 0.25, roughness: color.matte ? 0.6 : 0.28,
    clearcoat: color.matte ? 0 : 1, clearcoatRoughness: 0.08,
  });
  const ds = (m) => { const c = m.clone(); c.side = THREE.DoubleSide; return c; };
  const chrome = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.07 });
  return {
    paint, paintDS: ds(paint), chromeDS: ds(chrome), blackDS: ds(new THREE.MeshStandardMaterial({ color: 0x1a1a1c, metalness: 0.3, roughness: 0.45 })),
    accent: new THREE.MeshPhysicalMaterial({ color: color.accent || '#f4f4f4', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }),
    chrome,
    alu: new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.9, roughness: 0.3 }),
    black: new THREE.MeshStandardMaterial({ color: 0x1a1a1c, metalness: 0.3, roughness: 0.45 }),
    satin: new THREE.MeshStandardMaterial({ color: 0x2b2d31, metalness: 0.6, roughness: 0.4 }),
    engine: new THREE.MeshStandardMaterial({ color: kind === 'monkey' ? 0x9b9ea3 : 0x2e3034, metalness: 0.75, roughness: 0.38 }),
    fins: new THREE.MeshStandardMaterial({ color: 0xb5b8bd, metalness: 0.85, roughness: 0.3 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 }),
    seat: new THREE.MeshStandardMaterial({ color: color.seat, roughness: 0.7 }),
    shock: new THREE.MeshStandardMaterial({ color: color.shock, metalness: 0.4, roughness: 0.35 }),
    lens: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 1.4, roughness: 0.05, metalness: 0.2 }),
    red: new THREE.MeshStandardMaterial({ color: 0x8a0d0d, emissive: 0x5a0000, emissiveIntensity: 1, roughness: 0.2 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xff9a1f, emissive: 0x552200, roughness: 0.25 }),
    gauge: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, emissive: 0x16222a, roughness: 0.1 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x9c9fa3, metalness: 0.9, roughness: 0.25 }),
  };
}

function wheel(M, R, kind, front) {
  const g = new THREE.Group();
  const halfW = front ? 0.055 : 0.065;
  // Tyre: fat, rounded street tyre on a 12-inch rim.
  const rim = 0.153;
  const prof = [];
  for (let k = 0; k <= 14; k++) {
    const a = -Math.PI / 2 + (k / 14) * Math.PI;
    const sw = Math.cos(a);
    prof.push([rim + (R - rim) * (0.35 + 0.65 * sw), halfW * Math.sin(a) * (0.9 + 0.1 * sw)]);
  }
  prof.unshift([rim, -halfW * 0.85]);
  prof.push([rim, halfW * 0.85]);
  add(g, latheX(prof, 48), M.rubber);
  // Tread grooves: a few thin dark rings read as tread at speed.
  for (const x of [-0.025, 0, 0.025]) {
    const ring = add(g, new THREE.TorusGeometry(R - 0.002, 0.004, 4, 48), M.black);
    ring.rotation.y = Math.PI / 2; ring.position.x = x;
  }
  // Rim lip and dish.
  add(g, latheX([[rim + 0.006, -halfW * 0.9], [rim + 0.008, -halfW * 0.7], [rim - 0.01, -halfW * 0.6], [rim - 0.012, halfW * 0.6], [rim + 0.008, halfW * 0.7], [rim + 0.006, halfW * 0.9]], 40), kind === 'monkey' ? M.satin : M.black);
  // Cast spokes.
  const nSp = kind === 'monkey' ? 6 : 5;
  for (let k = 0; k < nSp; k++) {
    const a = (k / nSp) * Math.PI * 2;
    const sp = add(g, new THREE.BoxGeometry(0.03, rim - 0.035, 0.022), kind === 'monkey' ? M.satin : M.black);
    sp.position.set(0, Math.cos(a) * (rim / 2 + 0.01), Math.sin(a) * (rim / 2 + 0.01));
    sp.rotation.x = -a;
  }
  add(g, latheX([[0.045, -halfW * 0.8], [0.045, halfW * 0.8]], 20), M.alu);
  // Brake disc on the right (-x) side.
  const disc = add(g, new THREE.CylinderGeometry(front ? 0.11 : 0.095, front ? 0.11 : 0.095, 0.005, 36), M.disc);
  disc.rotation.z = Math.PI / 2; disc.position.x = -halfW - 0.008;
  return g;
}

// Builds the whole bike. Returns the root plus handles the game animates.
export function buildBike(spec, colorIdx = 0) {
  const kind = spec.id;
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

  // Upside-down fork: fat outer tubes up top, slim chrome stanchions to the axle.
  for (const sx of [1, -1]) {
    rod(steerYaw, [sx * 0.085, 0.08, 0], [sx * 0.085, -0.38, 0], 0.028, kind === 'monkey' ? M.black : M.fins, 14);
    rod(lower, [sx * 0.085, -0.3, 0.01], [sx * 0.085, -forkLen + 0.03, 0.02], 0.019, M.chrome, 12);
    add(lower, new THREE.BoxGeometry(0.045, 0.07, 0.06), M.black, sx * 0.085, -forkLen, 0.02);
  }
  add(steerYaw, new THREE.BoxGeometry(0.24, 0.035, 0.08), M.satin, 0, 0.065, 0.01); // top clamp
  add(steerYaw, new THREE.BoxGeometry(0.24, 0.045, 0.08), M.satin, 0, -0.08, 0.01); // bottom clamp

  const frontWheel = wheel(M, R, kind, true);
  frontWheel.position.set(0, -forkLen, 0.02);
  lower.add(frontWheel);
  // Brake caliper.
  add(lower, new THREE.BoxGeometry(0.03, 0.09, 0.06), kind === 'monkey' ? M.black : M.shock, -0.075, -forkLen + 0.06, -0.06);

  // Front fender: Monkey = chrome hoop, Grom = short painted blade.
  const ff = new THREE.Group();
  ff.position.set(0, -forkLen, 0.02);
  ff.rotation.x = rake; // undo the rake so the fender sits level over the wheel
  lower.add(ff);
  if (kind === 'monkey') {
    add(ff, fenderGeo(R + 0.04, 0.13, -0.06 * Math.PI, 0.8 * Math.PI), M.chromeDS);
    for (const sx of [1, -1]) rod(ff, [sx * 0.07, 0.0, 0.0], [sx * 0.07, (R + 0.04) * Math.sin(0.62 * Math.PI), (R + 0.04) * Math.cos(0.62 * Math.PI)], 0.006, M.chrome);
  } else {
    add(ff, fenderGeo(R + 0.03, 0.12, 0.12 * Math.PI, 0.62 * Math.PI, 0.01), M.paintDS);
  }

  // Handlebars, grips, controls.
  const barY = kind === 'monkey' ? 0.2 : 0.11;
  const barMat = kind === 'monkey' ? M.chrome : M.black;
  tube(steerYaw, [[0.34, barY + 0.04, -0.16], [0.24, barY + 0.02, -0.1], [0.11, barY - 0.02, -0.02], [0.05, 0.075, 0.01]], 0.011, barMat);
  tube(steerYaw, [[-0.34, barY + 0.04, -0.16], [-0.24, barY + 0.02, -0.1], [-0.11, barY - 0.02, -0.02], [-0.05, 0.075, 0.01]], 0.011, barMat);
  rod(steerYaw, [0.11, barY - 0.02, -0.02], [-0.11, barY - 0.02, -0.02], 0.011, barMat);
  const gripL = new THREE.Object3D(), gripR = new THREE.Object3D();
  gripL.position.set(0.31, barY + 0.04, -0.15); gripR.position.set(-0.31, barY + 0.04, -0.15);
  steerYaw.add(gripL, gripR);
  for (const sx of [1, -1]) {
    rod(steerYaw, [sx * 0.27, barY + 0.035, -0.135], [sx * 0.37, barY + 0.045, -0.165], 0.017, M.rubber);
    rod(steerYaw, [sx * 0.22, barY + 0.03, -0.1], [sx * 0.3, barY + 0.02, -0.03], 0.006, M.alu); // lever
    add(steerYaw, new THREE.BoxGeometry(0.05, 0.04, 0.05), M.black, sx * 0.21, barY + 0.03, -0.1);
  }

  if (kind === 'monkey') {
    // Round chrome headlight bucket and round gauge.
    const hl = new THREE.Group(); hl.position.set(0, -0.06, 0.13); hl.rotation.x = rake; steerYaw.add(hl);
    const bucket = add(hl, new THREE.SphereGeometry(0.09, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), M.chrome);
    bucket.rotation.x = Math.PI / 2; bucket.scale.set(1, 1, 0.85);
    const lens = add(hl, new THREE.CircleGeometry(0.078, 28), M.lens); lens.position.z = 0.012;
    const bez = add(hl, new THREE.TorusGeometry(0.081, 0.008, 8, 32), M.chrome); bez.position.z = 0.012;
    const g = add(steerYaw, new THREE.CylinderGeometry(0.048, 0.05, 0.035, 24), M.black, 0, 0.12, 0.0);
    g.rotation.x = -0.6 + rake;
    const face = add(steerYaw, new THREE.CircleGeometry(0.04, 24), M.gauge, 0, 0.132, 0.012);
    face.rotation.x = -Math.PI / 2 + 0.9 + rake;
    // Round mirrors on stalks.
    for (const sx of [1, -1]) {
      rod(steerYaw, [sx * 0.22, barY + 0.03, -0.09], [sx * 0.27, barY + 0.2, -0.07], 0.006, M.chrome);
      const mir = add(steerYaw, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 24), M.chrome, sx * 0.275, barY + 0.24, -0.065);
      mir.rotation.x = Math.PI / 2 - 0.2;
      // Round front blinkers.
      rod(hl, [sx * 0.07, -0.02, -0.05], [sx * 0.16, -0.02, -0.04], 0.008, M.chrome);
      add(hl, new THREE.SphereGeometry(0.028, 14, 10), M.amber, sx * 0.17, -0.02, -0.035);
    }
  } else {
    // Grom: angular LED headlight cowl.
    const hl = new THREE.Group(); hl.position.set(0, -0.06, 0.12); hl.rotation.x = rake; steerYaw.add(hl);
    add(hl, sideExtrude([[-0.08, -0.07], [0.03, -0.09], [0.06, -0.02], [0.04, 0.09], [-0.09, 0.1]], 0.2, 0.015), M.paint);
    const l1 = add(hl, new THREE.BoxGeometry(0.15, 0.04, 0.01), M.lens, 0, 0.0, 0.062); l1.rotation.x = -0.2;
    add(hl, new THREE.BoxGeometry(0.12, 0.02, 0.01), M.lens, 0, -0.055, 0.052);
    const g = add(steerYaw, new THREE.BoxGeometry(0.13, 0.025, 0.08), M.black, 0, 0.12, 0.02);
    g.rotation.x = -0.5 + rake;
    const face = add(steerYaw, new THREE.PlaneGeometry(0.11, 0.06), M.gauge, 0, 0.134, 0.022);
    face.rotation.x = -Math.PI / 2 + 1.07 + rake;
    for (const sx of [1, -1]) {
      rod(steerYaw, [sx * 0.2, barY + 0.03, -0.09], [sx * 0.26, barY + 0.19, -0.08], 0.006, M.black);
      const mir = add(steerYaw, new THREE.BoxGeometry(0.11, 0.06, 0.02), M.black, sx * 0.27, barY + 0.22, -0.075);
      mir.rotation.z = sx * 0.2;
      add(hl, new THREE.BoxGeometry(0.035, 0.018, 0.03), M.amber, sx * 0.11, 0.06, 0.0);
    }
  }

  // --- frame ---
  const pivot = new V3(0, 0.36, rearZ + 0.5);
  tube(body, [[0, head.y - 0.02, head.z - 0.02], [0, 0.78, head.z - 0.2], [0, 0.66, -0.02], [0, 0.55, pivot.z + 0.08], [0, pivot.y + 0.05, pivot.z]], 0.03, M.black, 30, 12);
  for (const sx of [1, -1]) {
    tube(body, [[sx * 0.06, 0.65, 0.0], [sx * 0.09, 0.71, -0.3], [sx * 0.1, 0.74, -0.55], [sx * 0.08, 0.76, -0.72]], 0.016, M.black, 20, 8);
    rod(body, [sx * 0.08, pivot.y + 0.02, pivot.z], [sx * 0.1, 0.71, -0.35], 0.014, M.black);
  }
  add(body, new THREE.CylinderGeometry(0.035, 0.035, 0.15, 14), M.black, head.x, head.y - 0.06, head.z).rotation.x = -rake;

  // --- engine: horizontal single, cylinder pointing forward ---
  const eng = new THREE.Group(); eng.position.set(0, 0.36, -0.02); body.add(eng);
  add(eng, smoothSide([[-0.2, -0.12], [-0.05, -0.15], [0.12, -0.12], [0.16, 0.02], [0.08, 0.12], [-0.12, 0.13], [-0.22, 0.02]], 0.24, 0.03), M.engine);
  // Clutch cover bulge on the right, stator cover on the left.
  const cc = add(eng, new THREE.CylinderGeometry(0.1, 0.105, 0.04, 28), M.engine, -0.13, -0.01, -0.02); cc.rotation.z = Math.PI / 2;
  const sc = add(eng, new THREE.CylinderGeometry(0.085, 0.09, 0.04, 28), M.engine, 0.13, 0.0, -0.06); sc.rotation.z = Math.PI / 2;
  // Finned cylinder and head, tilted nearly horizontal.
  const cyl = new THREE.Group(); cyl.position.set(0, 0.02, 0.15); cyl.rotation.x = Math.PI / 2 - 0.2; eng.add(cyl);
  for (let k = 0; k < 7; k++) add(cyl, new THREE.BoxGeometry(0.17, 0.012, 0.15), M.fins, 0, 0.015 + k * 0.024, 0);
  add(cyl, new THREE.BoxGeometry(0.12, 0.17, 0.1), M.engine, 0, 0.085, 0);
  add(cyl, new THREE.BoxGeometry(0.15, 0.06, 0.13), M.engine, 0, 0.2, 0);

  // --- exhaust ---
  if (kind === 'monkey') {
    // Upswept on the right with a chrome heat shield.
    tube(body, [[-0.02, 0.33, 0.3], [-0.05, 0.22, 0.28], [-0.13, 0.2, 0.1], [-0.17, 0.3, -0.15], [-0.18, 0.47, -0.36]], 0.022, M.satin, 40, 10);
    const muf = add(body, new THREE.CylinderGeometry(0.045, 0.04, 0.38, 20), M.satin, -0.19, 0.53, -0.5);
    muf.rotation.x = Math.PI / 2 - 0.35;
    const shield = add(body, new THREE.CylinderGeometry(0.055, 0.052, 0.36, 20, 1, true, Math.PI * 0.6, Math.PI * 0.9), M.chrome, -0.19, 0.53, -0.47);
    shield.rotation.x = Math.PI / 2 - 0.35; shield.material = M.chromeDS;
    const tip = add(body, new THREE.CylinderGeometry(0.03, 0.03, 0.04, 16), M.black, -0.19, 0.6, -0.68);
    tip.rotation.x = Math.PI / 2 - 0.35;
  } else {
    // Low, short and stubby under the engine on the right.
    tube(body, [[-0.02, 0.33, 0.3], [-0.04, 0.2, 0.26], [-0.08, 0.16, 0.05], [-0.13, 0.2, -0.1]], 0.022, M.satin, 30, 10);
    add(body, smoothSide([[0.0, -0.06], [0.18, -0.05], [0.22, 0.04], [0.04, 0.07], [-0.04, 0.02]], 0.11, 0.02), M.satin).position.set(-0.15, 0.24, -0.3);
    add(body, sideExtrude([[0.0, -0.04], [0.2, -0.03], [0.22, 0.06], [0.02, 0.07]], 0.015, 0.004), M.black).position.set(-0.21, 0.24, -0.28);
  }

  // --- tank, side covers, seat, tail ---
  if (kind === 'monkey') {
    const tank = add(body, new THREE.SphereGeometry(1, 40, 24), M.paint, 0, 0.83, -0.02);
    tank.scale.set(0.15, 0.1, 0.25); tank.rotation.x = 0.12;
    add(body, new THREE.CylinderGeometry(0.03, 0.03, 0.015, 20), M.chrome, 0, 0.935, 0.03);
    // Rubber knee pads on the tank.
    for (const sx of [1, -1]) {
      const kp = add(body, new THREE.SphereGeometry(0.06, 16, 10), M.rubber, sx * 0.125, 0.8, -0.1); kp.scale.set(0.3, 0.8, 1.1);
    }
    // Side covers.
    for (const sx of [1, -1]) {
      const sc2 = add(body, smoothSide([[0, 0], [0.18, 0.02], [0.2, 0.14], [0.02, 0.15], [-0.03, 0.07]], 0.03, 0.012), M.paint);
      sc2.position.set(sx * 0.11, 0.55, -0.34);
    }
    // Thick padded tuck-and-roll seat.
    add(body, smoothSide([[0.0, 0.0], [0.15, 0.02], [0.1, 0.09], [-0.15, 0.115], [-0.45, 0.11], [-0.56, 0.06], [-0.55, 0.0]], 0.27, 0.04), M.seat).position.set(0, 0.73, -0.06);
    for (let k = 0; k < 5; k++) {
      const z = -0.15 - k * 0.08;
      const ridge = add(body, new THREE.CylinderGeometry(0.012, 0.012, 0.25, 8), M.seat, 0, 0.855 - (k > 3 ? 0.01 : 0), z);
      ridge.rotation.z = Math.PI / 2;
    }
    add(body, new THREE.BoxGeometry(0.27, 0.02, 0.5), M.chrome, 0, 0.725, -0.37);
    // Chrome rear fender hoop.
    add(body, fenderGeo(R + 0.055, 0.15, 0.3 * Math.PI, 1.12 * Math.PI), M.chromeDS, 0, R + 0.02, rearZ);
    // Taillight on the back of the fender, round blinkers either side.
    const tlZ = rearZ - 0.26, tlY = 0.5;
    const tl = add(body, new THREE.CylinderGeometry(0.045, 0.05, 0.05, 20), M.red, 0, tlY, tlZ); tl.rotation.x = Math.PI / 2 + 0.5;
    add(body, new THREE.TorusGeometry(0.048, 0.007, 6, 20), M.chrome, 0, tlY - 0.012, tlZ - 0.02).rotation.x = 0.5;
    for (const sx of [1, -1]) {
      rod(body, [sx * 0.05, tlY + 0.02, tlZ + 0.04], [sx * 0.15, tlY + 0.03, tlZ + 0.03], 0.007, M.chrome);
      add(body, new THREE.SphereGeometry(0.026, 14, 10), M.amber, sx * 0.165, tlY + 0.03, tlZ + 0.03);
    }
  } else {
    // Grom: tank cover + sharp side shrouds, flat seat, short tail.
    add(body, smoothSide([[0.2, 0.0], [0.17, 0.1], [0.0, 0.15], [-0.18, 0.13], [-0.22, 0.02], [0.0, -0.03]], 0.26, 0.03), M.paint).position.set(0, 0.72, 0.02);
    for (const sx of [1, -1]) {
      const sh = add(body, sideExtrude([[0.26, 0.24], [0.1, 0.3], [-0.12, 0.27], [-0.02, 0.1], [0.1, 0.02], [0.24, 0.05]], 0.03, 0.008), M.paint);
      sh.position.set(sx * 0.135, 0.5, 0.0);
      const acc = add(body, sideExtrude([[0.2, 0.2], [0.06, 0.24], [0.0, 0.18], [0.12, 0.12]], 0.01, 0.003), M.accent);
      acc.position.set(sx * 0.152, 0.5, 0.0);
      const tail = add(body, sideExtrude([[0.0, 0.0], [-0.42, 0.13], [-0.45, 0.09], [-0.05, -0.08]], 0.025, 0.008), M.paint);
      tail.position.set(sx * 0.1, 0.66, -0.3);
    }
    add(body, smoothSide([[0.02, 0.0], [0.05, 0.06], [-0.2, 0.08], [-0.5, 0.11], [-0.55, 0.06], [-0.5, 0.0]], 0.24, 0.03), M.seat).position.set(0, 0.74, -0.08);
    add(body, new THREE.BoxGeometry(0.12, 0.03, 0.02), M.red, 0, 0.77, rearZ - 0.12);
    for (const sx of [1, -1]) add(body, new THREE.BoxGeometry(0.03, 0.018, 0.04), M.amber, sx * 0.09, 0.66, rearZ - 0.1);
    // Hugger over the rear tyre.
    add(body, fenderGeo(R + 0.03, 0.13, 0.42 * Math.PI, 0.92 * Math.PI, 0.008), M.blackDS, 0, R, rearZ);
  }

  // Footpegs.
  for (const sx of [1, -1]) {
    rod(body, [sx * 0.1, 0.3, -0.06], [sx * 0.21, 0.3, -0.06], 0.016, M.rubber);
    rod(body, [sx * 0.1, 0.33, -0.33], [sx * 0.19, 0.36, -0.38], 0.012, M.alu); // passenger pegs
  }

  // --- swingarm, rear wheel, chain, shocks ---
  const swing = new THREE.Group(); swing.position.copy(pivot); body.add(swing);
  const axleLocal = new V3(0, R - pivot.y, rearZ - pivot.z);
  for (const sx of [1, -1]) rod(swing, [sx * 0.085, 0, 0], [sx * 0.085, axleLocal.y, axleLocal.z], 0.022, kind === 'monkey' ? M.black : M.alu, 8);
  rod(swing, [0.085, -0.01, -0.06], [-0.085, -0.01, -0.06], 0.02, kind === 'monkey' ? M.black : M.alu);
  const rearWheel = wheel(M, R, kind, false);
  rearWheel.position.copy(axleLocal);
  swing.add(rearWheel);
  // Chain on the left side (+x) from the countershaft sprocket to the rear sprocket.
  const sprR = add(rearWheel, new THREE.CylinderGeometry(0.085, 0.085, 0.008, 30), M.satin, 0.075, 0, 0); sprR.rotation.z = Math.PI / 2;
  const chain = [];
  const cs = new V3(0.075, 0.02, 0.06), rs = new V3(0.075, axleLocal.y, axleLocal.z);
  for (let k = 0; k <= 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const t = (Math.sin(a) + 1) / 2;
    const r = 0.04 + 0.045 * t;
    const c = cs.clone().lerp(rs, t);
    chain.push([0.075, c.y + Math.cos(a) * r, c.z]);
  }
  tube(swing, chain, 0.007, M.satin, 60, 6, true);

  // Rear shocks (twin on Monkey; Grom has a hidden mono-shock so we skip it).
  const shocks = [];
  if (kind === 'monkey') {
    for (const sx of [1, -1]) {
      const s = new THREE.Group();
      const spring = [];
      for (let k = 0; k <= 80; k++) {
        const a = (k / 80) * Math.PI * 2 * 7;
        spring.push([Math.cos(a) * 0.027, 0.12 + (k / 80) * 0.6, Math.sin(a) * 0.027]);
      }
      tube(s, spring, 0.0055, M.shock, 300, 5);
      add(s, new THREE.CylinderGeometry(0.014, 0.014, 0.85, 10), M.chrome, 0, 0.45, 0);
      add(s, new THREE.CylinderGeometry(0.024, 0.024, 0.12, 12), M.black, 0, 0.06, 0);
      add(s, new THREE.CylinderGeometry(0.032, 0.032, 0.03, 14), M.chrome, 0, 0.84, 0);
      body.add(s);
      shocks.push({ obj: s, top: new V3(sx * 0.1, 0.74, -0.52), botLocal: new V3(sx * 0.105, axleLocal.y + 0.03, axleLocal.z + 0.07) });
    }
  }

  return {
    root, body, steer, steerYaw, lower, frontWheel, rearWheel, swing, shocks, gripL, gripR, materials: M,
    info: { COMY, COMZ, rearZ, frontZ, pivot: pivot.clone(), swingLen: axleLocal.length(), swingAngle0: Math.atan2(axleLocal.y, -axleLocal.z), rake, forkLen },
  };
}

const _a = new V3(), _b = new V3(), _up = new V3(0, 1, 0);
// Keep the twin shocks attached between frame and swingarm as the suspension moves.
export function updateShocks(bike) {
  for (const s of bike.shocks) {
    _b.copy(s.botLocal);
    bike.swing.localToWorld(_b);
    bike.body.worldToLocal(_b);
    _a.copy(s.top);
    const len = _a.distanceTo(_b);
    s.obj.position.copy(_b);
    s.obj.quaternion.setFromUnitVectors(_up, _a.sub(_b).normalize());
    s.obj.scale.set(1, len / 0.86, 1);
  }
}
