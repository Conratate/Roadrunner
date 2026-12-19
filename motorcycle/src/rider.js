// A rider made of simple shapes, posed with two-bone IK so hands stay on the grips
// and feet stay on the pegs while the body shifts forward and back.

import * as THREE from '../vendor/three.min.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

function limbMesh(r, len, mat) {
  const g = new THREE.CapsuleGeometry(r, len, 4, 10);
  g.translate(0, len / 2, 0);
  const m = new THREE.Mesh(g, mat);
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
  const jacket = new THREE.MeshStandardMaterial({ color: 0x222326, roughness: 0.55, metalness: 0.05 });
  const jeans = new THREE.MeshStandardMaterial({ color: 0x3b4f72, roughness: 0.9 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.7 });
  const helmet = new THREE.MeshPhysicalMaterial({ color: helmetColor, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  const visor = new THREE.MeshStandardMaterial({ color: 0x111418, metalness: 0.6, roughness: 0.05 });

  const g = new THREE.Group();
  const parts = {
    torso: limbMesh(0.15, 0.32, jacket),
    head: new THREE.Group(),
    uArmL: limbMesh(0.058, 0.26, jacket), uArmR: limbMesh(0.058, 0.26, jacket),
    fArmL: limbMesh(0.05, 0.26, jacket), fArmR: limbMesh(0.05, 0.26, jacket),
    thighL: limbMesh(0.068, 0.4, jeans), thighR: limbMesh(0.068, 0.4, jeans),
    shinL: limbMesh(0.052, 0.4, jeans), shinR: limbMesh(0.052, 0.4, jeans),
    handL: new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glove), handR: new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glove),
    footL: new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.24), boot), footR: new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.24), boot),
    hips: new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), jeans),
  };
  parts.torso.scale.set(1.15, 1, 0.85);
  parts.hips.scale.set(1.05, 0.7, 0.85);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.15, 28, 20), helmet);
  shell.scale.set(0.95, 1, 1.08);
  const vis = new THREE.Mesh(new THREE.SphereGeometry(0.152, 24, 12, -0.9, 1.8, 1.15, 0.75), visor);
  vis.rotation.y = 0;
  vis.scale.set(0.95, 1, 1.08);
  parts.head.add(shell, vis);
  for (const k in parts) {
    parts[k].traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.add(parts[k]);
  }
  return { group: g, parts };
}

const tmp = { hip: new V3(), sh: new V3(), shL: new V3(), shR: new V3(), el: new V3(), kn: new V3(), hipL: new V3(), hipR: new V3() };

// All positions are in bike model coordinates. `shift` is rider weight: -1 forward, +1 back.
export function poseRider(rider, gripL, gripR, shift, info, upright = 0) {
  const p = rider.parts;
  const hip = tmp.hip.set(0, 0.86, info.rearZ + 0.36 - shift * 0.12);
  // Lean the torso forward to reach the bars, more when weight is forward.
  const reach = 0.13 - shift * 0.1;
  const sh = tmp.sh.set(0, hip.y + 0.47 - Math.max(0, -shift) * 0.06 + upright * 0.05, hip.z + reach);
  p.hips.position.copy(hip);
  orient(p.torso, hip, sh);
  p.head.position.set(0, sh.y + 0.2, sh.z + 0.06);
  p.head.rotation.x = 0.15 - shift * 0.1;

  for (const s of [1, -1]) {
    const L = s === 1;
    const shoulder = (L ? tmp.shL : tmp.shR).set(s * 0.19, sh.y - 0.03, sh.z - 0.02);
    const grip = L ? gripL : gripR;
    const el = solveIK(shoulder, grip, 0.28, 0.28, new V3(s * 0.8, -0.6, -0.2), tmp.el);
    orient(L ? p.uArmL : p.uArmR, shoulder, el);
    orient(L ? p.fArmL : p.fArmR, el, grip);
    (L ? p.handL : p.handR).position.copy(grip);

    const hp = (L ? tmp.hipL : tmp.hipR).set(s * 0.12, hip.y, hip.z + 0.02);
    const foot = new V3(s * 0.2, 0.33, -0.08);
    const kn = solveIK(hp, foot, 0.45, 0.45, new V3(s * 0.35, 0.5, 1), tmp.kn);
    orient(L ? p.thighL : p.thighR, hp, kn);
    orient(L ? p.shinL : p.shinR, kn, foot);
    (L ? p.footL : p.footR).position.set(s * 0.2, 0.33, -0.04);
  }
}

// Limp, spread-eagle pose for a crash tumble (rider-local coordinates around the hips).
export function poseRagdoll(rider, t) {
  const p = rider.parts;
  const hip = new V3(0, 0, 0), sh = new V3(0, 0.47, 0.05);
  p.hips.position.copy(hip);
  orient(p.torso, hip, sh);
  p.head.position.set(0, 0.68, 0.08);
  const flail = Math.sin(t * 9) * 0.2;
  for (const s of [1, -1]) {
    const L = s === 1;
    const shoulder = new V3(s * 0.19, 0.44, 0.03);
    const el = new V3(s * 0.45, 0.5 + flail, 0.1);
    const hand = new V3(s * 0.7, 0.42 - flail, 0.2);
    orient(L ? p.uArmL : p.uArmR, shoulder, el);
    orient(L ? p.fArmL : p.fArmR, el, hand);
    (L ? p.handL : p.handR).position.copy(hand);
    const hp = new V3(s * 0.12, 0, 0.02), kn = new V3(s * 0.25, -0.4, 0.2 + flail), ft = new V3(s * 0.3, -0.82, 0.05);
    orient(L ? p.thighL : p.thighR, hp, kn);
    orient(L ? p.shinL : p.shinR, kn, ft);
    (L ? p.footL : p.footR).position.copy(ft);
  }
}
