// The rider: lofted torso, tapered limbs, full-face helmet, gloves and boots. Posed with
// two-bone IK so hands stay on the grips and feet on the pegs, and the torso leans to whatever
// reach the bike's bars need, so arms don't fold up on tall bars or overstretch on low ones.

import * as THREE from '../vendor/three.min.js';
import { loftGeo } from './bikes.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

// A limb along +y from 0 to len, tapering from r0 to r1, with rounded ends.
function limbGeo(r0, r1, len) {
  const pts = [];
  for (let k = 0; k <= 4; k++) { const a = (k / 4) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r0, r0 - Math.cos(a) * r0 - r0 * 0.9)); }
  pts.push(new THREE.Vector2(r0 * 0.98, len * 0.35));
  pts.push(new THREE.Vector2((r0 + r1) / 2, len * 0.7));
  for (let k = 0; k <= 4; k++) { const a = (k / 4) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r1, len + Math.sin(a) * r1 * 0.9)); }
  return new THREE.LatheGeometry(pts, 16);
}

// Lofted along +y (built along z then stood up). Cross-section y runs back(+) to front(-).
function standUp(g) { g.rotateX(-Math.PI / 2); g.computeVertexNormals(); return g; }

function mesh(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

function solveIK(a, target, l1, l2, pole, out) {
  const d = Math.min(a.distanceTo(target), l1 + l2 - 1e-4);
  const dir = new V3().subVectors(target, a).normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  return out.copy(a).addScaledVector(dir, along).addScaledVector(perp, h);
}

function orient(m, a, b) {
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(UP, new V3().subVectors(b, a).normalize());
}

export function buildRider(helmetColor = '#e8e8e8') {
  const jacket = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.6, metalness: 0.05 });
  const panel = new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.75 });
  const jeans = new THREE.MeshStandardMaterial({ color: 0x3b4f72, roughness: 0.92 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.55 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.65 });
  const sole = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  const shellMat = new THREE.MeshPhysicalMaterial({ color: helmetColor, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 });
  const stripeMat = new THREE.MeshPhysicalMaterial({ color: helmetColor === '#202326' ? '#c4161c' : '#1b1b1d', roughness: 0.3, clearcoat: 1 });
  const visor = new THREE.MeshStandardMaterial({ color: 0x0c0f12, metalness: 0.7, roughness: 0.04 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.7 });

  const g = new THREE.Group();

  // Torso: hips to neck, broad at the shoulders, a little hunched.
  const torso = new THREE.Group();
  torso.add(mesh(standUp(loftGeo([
    { z: -0.02, y0: -0.09, y1: 0.1, w: 0.14 },
    { z: 0.1, y0: -0.095, y1: 0.095, w: 0.135 },
    { z: 0.25, y0: -0.115, y1: 0.11, w: 0.16, split: 0.5 },
    { z: 0.38, y0: -0.1, y1: 0.12, w: 0.19, nt: 2.8, nb: 2.8 },
    { z: 0.46, y0: -0.07, y1: 0.08, w: 0.15 },
    { z: 0.5, y0: -0.05, y1: 0.05, w: 0.07 },
  ], { ring: 24, sub: 5 })), jacket));
  // Jacket details: collar, zip line, back panel.
  const collar = mesh(new THREE.TorusGeometry(0.058, 0.02, 8, 20), jacket);
  collar.rotation.x = Math.PI / 2; collar.position.y = 0.5; torso.add(collar);
  torso.add(mesh(standUp(loftGeo([{ z: 0.12, y0: 0.06, y1: 0.105, w: 0.09 }, { z: 0.36, y0: 0.08, y1: 0.125, w: 0.13 }], { ring: 16, sub: 3 })), panel));

  const hips = mesh(standUp(loftGeo([
    { z: -0.1, y0: -0.08, y1: 0.08, w: 0.1 }, { z: -0.04, y0: -0.1, y1: 0.11, w: 0.155 }, { z: 0.06, y0: -0.095, y1: 0.1, w: 0.145 },
  ], { ring: 20, sub: 4 })), jeans);

  // Helmet: full-face shell, chin bar, dark visor, stripe over the top.
  const head = new THREE.Group();
  const shell = mesh(new THREE.SphereGeometry(0.14, 32, 22), shellMat);
  shell.scale.set(0.95, 1, 1.12);
  const chin = mesh(new THREE.TorusGeometry(0.105, 0.04, 12, 24, Math.PI * 0.9), shellMat);
  chin.rotation.set(Math.PI / 2 + 0.35, 0, Math.PI * 0.05 + Math.PI);
  chin.position.set(0, -0.065, 0.025);
  const vis = mesh(new THREE.SphereGeometry(0.143, 28, 12, -1.05, 2.1, 1.05, 0.62), visor);
  vis.scale.set(0.96, 1, 1.12);
  vis.rotation.y = 0;
  const stripe = mesh(new THREE.TorusGeometry(0.1385, 0.008, 6, 36, Math.PI * 1.15), stripeMat);
  stripe.rotation.set(0, Math.PI / 2, Math.PI * 0.43);
  stripe.scale.set(1.12, 1, 0.95);
  const spoiler = mesh(new THREE.BoxGeometry(0.1, 0.02, 0.05), trim);
  spoiler.position.set(0, 0.07, -0.145); spoiler.rotation.x = -0.6;
  const neck = mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 12), trim);
  neck.position.y = -0.13;
  head.add(shell, chin, vis, stripe, spoiler, neck);

  const glovesGeo = standUp(loftGeo([
    { z: 0, y0: -0.03, y1: 0.03, w: 0.042, nt: 3, nb: 3 }, { z: 0.06, y0: -0.035, y1: 0.03, w: 0.05, nt: 3, nb: 3 }, { z: 0.11, y0: -0.025, y1: 0.02, w: 0.045, nt: 3, nb: 3 },
  ], { ring: 16, sub: 3 }));
  const bootGeo = loftGeo([
    { z: -0.07, y0: 0, y1: 0.16, w: 0.05, nb: 5 },
    { z: 0.0, y0: 0, y1: 0.14, w: 0.055, nb: 5 },
    { z: 0.09, y0: 0, y1: 0.08, w: 0.05, nb: 5 },
    { z: 0.15, y0: 0.0, y1: 0.05, w: 0.04, nb: 5 },
  ], { ring: 20, sub: 4 });
  bootGeo.translate(0, -0.05, 0);
  const soleGeo = new THREE.BoxGeometry(0.1, 0.02, 0.23); soleGeo.translate(0, -0.055, 0.04);

  const parts = {
    torso, head, hips,
    uArmL: mesh(limbGeo(0.055, 0.046, 0.28), jacket), uArmR: mesh(limbGeo(0.055, 0.046, 0.28), jacket),
    fArmL: mesh(limbGeo(0.046, 0.038, 0.24), jacket), fArmR: mesh(limbGeo(0.046, 0.038, 0.24), jacket),
    thighL: mesh(limbGeo(0.078, 0.056, 0.43), jeans), thighR: mesh(limbGeo(0.078, 0.056, 0.43), jeans),
    shinL: mesh(limbGeo(0.056, 0.046, 0.42), jeans), shinR: mesh(limbGeo(0.056, 0.046, 0.42), jeans),
    handL: mesh(glovesGeo, glove), handR: mesh(glovesGeo, glove),
    footL: new THREE.Group(), footR: new THREE.Group(),
  };
  for (const f of [parts.footL, parts.footR]) f.add(mesh(bootGeo, boot), mesh(soleGeo, sole));
  // Boot shafts and glove cuffs ride on the lower limbs.
  for (const s of [parts.shinL, parts.shinR]) {
    const shaft = mesh(limbGeo(0.06, 0.058, 0.16), boot);
    shaft.position.y = 0.27; s.add(shaft);
  }
  for (const a of [parts.fArmL, parts.fArmR]) {
    const cuff = mesh(new THREE.CylinderGeometry(0.045, 0.042, 0.06, 12), glove);
    cuff.position.y = 0.23; a.add(cuff);
  }
  for (const k in parts) g.add(parts[k]);
  return { group: g, parts };
}

const tmp = { hip: new V3(), sh: new V3(), shL: new V3(), shR: new V3(), el: new V3(), kn: new V3(), hipL: new V3(), hipR: new V3(), d: new V3() };
const TORSO = 0.47, ARM = 0.52, REACH = 0.44;

// All positions are in bike model coordinates. `shift` is rider weight: -1 forward, +1 back.
export function poseRider(rider, gripL, gripR, shift, info, upright = 0) {
  const p = rider.parts;
  const hip = tmp.hip.set(0, info.hipY ?? 0.86, info.rearZ + 0.36 - shift * 0.12);
  // Pick the torso lean that puts the shoulders a comfortable arm's reach from the grips.
  let best = 0.3, bestErr = 1e9;
  for (let th = -0.1; th <= 1.0; th += 0.02) {
    const sy = hip.y + TORSO * Math.cos(th) - 0.03, sz = hip.z + TORSO * Math.sin(th) - 0.02;
    const err = Math.abs(Math.hypot(0.19 - Math.abs(gripL.x), sy - gripL.y, sz - gripL.z) - REACH);
    if (err < bestErr) { bestErr = err; best = th; }
  }
  const th = Math.min(1.1, Math.max(-0.15, best + Math.max(0, -shift) * 0.25 - upright * 0.1));
  const sh = tmp.sh.set(0, hip.y + TORSO * Math.cos(th), hip.z + TORSO * Math.sin(th));
  p.hips.position.copy(hip);
  orient(p.torso, hip, sh);
  p.head.position.set(0, sh.y + 0.17, sh.z + 0.05);
  p.head.rotation.x = th * 0.55 - 0.1 - shift * 0.08; // keep looking ahead

  for (const s of [1, -1]) {
    const L = s === 1;
    const shoulder = (L ? tmp.shL : tmp.shR).set(s * 0.19, sh.y - 0.03, sh.z - 0.02);
    const grip = L ? gripL : gripR;
    const el = solveIK(shoulder, grip, ARM / 2 + 0.02, ARM / 2 - 0.02, new V3(s * 0.7, -0.7, -0.15), tmp.el);
    orient(L ? p.uArmL : p.uArmR, shoulder, el);
    orient(L ? p.fArmL : p.fArmR, el, grip);
    const hand = L ? p.handL : p.handR;
    const fd = tmp.d.subVectors(grip, el).normalize();
    orient(hand, grip.clone().addScaledVector(fd, -0.055), grip.clone().addScaledVector(fd, 0.2));

    const hp = (L ? tmp.hipL : tmp.hipR).set(s * 0.11, hip.y, hip.z + 0.02);
    const pg = info.peg || { x: 0.2, y: 0.33, z: -0.08 };
    const foot = new V3(s * pg.x, pg.y + 0.06, pg.z);
    const kn = solveIK(hp, foot, 0.44, 0.42, new V3(s * 0.35, 0.5, 1), tmp.kn);
    orient(L ? p.thighL : p.thighR, hp, kn);
    orient(L ? p.shinL : p.shinR, kn, foot);
    const f = L ? p.footL : p.footR;
    f.position.set(s * pg.x, pg.y + 0.035, pg.z + 0.02);
    f.rotation.set(-0.1, s * 0.12, 0);
  }
}

// Limp, spread-eagle pose for a crash tumble (rider-local coordinates around the hips).
export function poseRagdoll(rider, t) {
  const p = rider.parts;
  const hip = new V3(0, 0, 0), sh = new V3(0, 0.47, 0.05);
  p.hips.position.copy(hip);
  orient(p.torso, hip, sh);
  p.head.position.set(0, 0.65, 0.08);
  p.head.rotation.x = 0;
  const flail = Math.sin(t * 9) * 0.2;
  for (const s of [1, -1]) {
    const L = s === 1;
    const shoulder = new V3(s * 0.19, 0.44, 0.03);
    const el = new V3(s * 0.45, 0.5 + flail, 0.1);
    const hand = new V3(s * 0.7, 0.42 - flail, 0.2);
    orient(L ? p.uArmL : p.uArmR, shoulder, el);
    orient(L ? p.fArmL : p.fArmR, el, hand);
    orient(L ? p.handL : p.handR, hand, hand.clone().add(new V3(s * 0.2, -0.05, 0.05)));
    const hp = new V3(s * 0.11, 0, 0.02), kn = new V3(s * 0.25, -0.4, 0.2 + flail), ft = new V3(s * 0.3, -0.82, 0.05);
    orient(L ? p.thighL : p.thighR, hp, kn);
    orient(L ? p.shinL : p.shinR, kn, ft);
    (L ? p.footL : p.footR).position.copy(ft);
  }
}
