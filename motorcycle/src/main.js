import * as THREE from '../vendor/three.min.js';
import { World } from './world.js';
import { MAPS } from './maps/index.js';
import { BIKES, TUNES, tunedSpec, buildBike, updateShocks } from './bikes.js';
import { buildRider, poseRider, poseRagdoll } from './rider.js';
import { BikePhysics } from './physics.js';
import { Dust, Tracks } from './fx.js';
import { Sound } from './audio.js';
import { clamp, lerp } from './noise.js';

const $ = (id) => document.getElementById(id);
const V3 = THREE.Vector3;

// --- preferences -------------------------------------------------------------------------
const PREF_KEY = 'motorcycle.prefs.v1';
const prefs = Object.assign({ bike: 'monkey', color: 0, tune: 'stock', map: 'shoreline', units: 'mph', cam: 0, muted: false, best: {} }, (() => {
  try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; }
})());
const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* private mode */ } };
if (!BIKES[prefs.bike]) prefs.bike = 'monkey';
if (!TUNES[prefs.tune]) prefs.tune = 'stock';
if (!MAPS.find((m) => m.id === prefs.map)) prefs.map = MAPS[0].id;

// --- renderer, scene, sky, light -----------------------------------------------------------
const canvas = $('view');
const isTouch = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.62;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 12000);

const sky = new THREE.Sky();
sky.scale.setScalar(10000);
scene.add(sky);
const sun = new THREE.DirectionalLight(0xfff1dc, 4.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 260 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
sun.shadow.radius = 2;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x8a7350, 0.4);
scene.add(hemi);

function setSun(dir) {
  const d = new V3(...dir).normalize();
  const u = sky.material.uniforms;
  u.turbidity.value = 3.2;
  u.rayleigh.value = 1.25;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(d);
  sun.userData.dir = d;
  // Image-based lighting from the same sky so chrome and paint reflect the real scene sky.
  const envScene = new THREE.Scene();
  const s2 = new THREE.Sky();
  s2.scale.setScalar(10);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) s2.material.uniforms[k].value = u[k].value;
  s2.material.uniforms.sunPosition.value.copy(d);
  envScene.add(s2);
  // A warm ground disc so reflections show dirt below the horizon, not more sky.
  const ground = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: 0x8c7a5c }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.6;
  envScene.add(ground);
  const pm = new THREE.PMREMGenerator(renderer);
  if (scene.environment) scene.environment.dispose();
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.32;
  pm.dispose();
  const horizon = new THREE.Color(0xc9d6de);
  scene.fog = new THREE.Fog(horizon, 380, 7000);
}

// --- game state --------------------------------------------------------------------------
let map, world, phys, bike, rider, dust, tracks;
const sound = new Sound();
sound.muted = prefs.muted;
let mode = 'loading'; // 'menu' | 'ride'
const safe = []; // recent safe spots for respawn
let safeTimer = 0;
const jump = { on: false, t: 0, x: 0, z: 0, maxH: 0, flip: 0, lastPitch: 0 };
let popTimer = 0;
const ragdoll = { on: false, pos: new V3(), vel: new V3(), q: new THREE.Quaternion(), w: new V3(), t: 0 };

function buildMap(id) {
  if (world) world.dispose();
  map = MAPS.find((m) => m.id === id) || MAPS[0];
  world = new World(map);
  world.build(scene, { denseGrass: !isTouch });
  setSun(map.sunDir);
  if (!dust) { dust = new Dust(scene); tracks = new Tracks(scene); }
  dust.clear(); tracks.clear();
}

function buildBikeModel() {
  if (rider) rider.group.removeFromParent(); // may be tumbling loose after a crash
  if (bike) {
    bike.root.removeFromParent();
    bike.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
  const spec = tunedSpec(BIKES[prefs.bike], prefs.tune);
  bike = buildBike(spec, prefs.color);
  scene.add(bike.root);
  rider = buildRider(prefs.bike === 'grom' ? '#f2f2f2' : '#202326');
  bike.body.add(rider.group);
  const st = phys ? { x: phys.pos.x, z: phys.pos.z, yaw: phys.yaw } : null;
  phys = new BikePhysics(spec, world, bike.info);
  if (st) phys.reset(st.x, st.z, st.yaw); else phys.reset(map.spawn.x, map.spawn.z, map.spawn.yaw);
  ragdoll.on = false;
}

function respawn(toStart = false) {
  let s = map.spawn;
  if (!toStart && safe.length) s = safe[Math.max(0, safe.length - 4)];
  phys.reset(s.x, s.z, s.yaw);
  if (ragdoll.on) { bike.body.attach(rider.group); rider.group.position.set(0, 0, 0); rider.group.quaternion.identity(); ragdoll.on = false; }
  tracks.lift(0); tracks.lift(1);
  jump.on = false;
  cam.snap = true;
}

// --- input ------------------------------------------------------------------------------
const keys = new Set();
const touchState = { gas: 0, brake: 0, l: 0, r: 0, back: 0, fwd: 0 };
const input = { throttle: 0, brake: 0, steer: 0, lean: 0 };
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.code;
  keys.add(k);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();
  if (k === 'Escape' || k === 'KeyP') toggleMenu();
  if (mode !== 'ride') return;
  if (k === 'KeyR') respawn(false);
  if (k === 'KeyT') respawn(true);
  if (k === 'KeyC') { prefs.cam = (prefs.cam + 1) % 3; savePrefs(); cam.snap = true; }
  if (k === 'KeyM') { prefs.muted = !prefs.muted; sound.setMuted(prefs.muted); savePrefs(); }
  if (k === 'KeyU') { prefs.units = prefs.units === 'mph' ? 'kmh' : 'mph'; savePrefs(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function readInput(dt) {
  const k = (c) => keys.has(c);
  let thr = k('KeyW') || k('ArrowUp') || touchState.gas ? 1 : 0;
  let brk = k('KeyS') || k('ArrowDown') || touchState.brake ? 1 : 0;
  let st = (k('KeyD') || k('ArrowRight') || touchState.r ? 1 : 0) - (k('KeyA') || k('ArrowLeft') || touchState.l ? 1 : 0);
  let ln = (k('Space') || touchState.back ? 1 : 0) - (k('ShiftLeft') || k('ShiftRight') || touchState.fwd ? 1 : 0);
  // Gamepad: left stick steer, triggers gas/brake, right stick lean.
  for (const gp of navigator.getGamepads ? navigator.getGamepads() : []) {
    if (!gp) continue;
    const ax = gp.axes[0] || 0, ry = gp.axes[3] || 0;
    if (Math.abs(ax) > 0.12) st = ax;
    const rt = gp.buttons[7]?.value || 0, lt = gp.buttons[6]?.value || 0;
    if (rt > 0.05) thr = rt;
    if (lt > 0.05) brk = lt;
    if (Math.abs(ry) > 0.15) ln = ry;
    if (gp.buttons[3]?.pressed && !gp._y) respawn(false);
    gp._y = gp.buttons[3]?.pressed;
  }
  const ramp = (cur, tgt, up, down) => cur + clamp(tgt - cur, -down * dt, up * dt);
  input.throttle = ramp(input.throttle, thr, 5, 8);
  input.brake = ramp(input.brake, brk, 7, 10);
  input.steer = st;
  input.lean = ramp(input.lean, ln, 5, 5);
}

function bindTouch() {
  document.body.classList.add('touch');
  const map2 = { tGas: 'gas', tBrake: 'brake', tL: 'l', tR: 'r', tBack: 'back', tFwd: 'fwd' };
  for (const [id, key] of Object.entries(map2)) {
    const el = $(id);
    const on = (e) => { e.preventDefault(); touchState[key] = 1; el.classList.add('on'); sound.start(); };
    const off = (e) => { e.preventDefault(); touchState[key] = 0; el.classList.remove('on'); };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
  }
  $('tMenu').onclick = () => toggleMenu();
  $('tReset').onclick = () => respawn(false);
  $('tCam').onclick = () => { prefs.cam = (prefs.cam + 1) % 3; savePrefs(); cam.snap = true; };
}

// --- camera -----------------------------------------------------------------------------
const cam = { pos: new V3(), look: new V3(), yaw: 0, orbitYaw: 0, orbitPitch: 0, zoom: 1, idle: 99, snap: true, dragging: false, menuT: 0 };
let lastPointer = null;
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && mode === 'ride') return; cam.dragging = true; lastPointer = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!cam.dragging) return;
  cam.orbitYaw -= (e.clientX - lastPointer[0]) * 0.006;
  cam.orbitPitch = clamp(cam.orbitPitch + (e.clientY - lastPointer[1]) * 0.004, -0.35, 1.1);
  lastPointer = [e.clientX, e.clientY];
  cam.idle = 0;
});
canvas.addEventListener('pointerup', () => { cam.dragging = false; });
canvas.addEventListener('wheel', (e) => { cam.zoom = clamp(cam.zoom * (1 + Math.sign(e.deltaY) * 0.1), 0.55, 2.6); }, { passive: true });

const _f = new V3(), _t = new V3(), _h = new V3();
function updateCamera(dt) {
  if (window.__debugCam) { camera.position.set(...window.__debugCam.pos); camera.lookAt(...window.__debugCam.look); return; }
  const p = phys.pos;
  const fwdYaw = phys.yaw;
  // Ease the camera heading toward the bike heading so it doesn't snap through turns.
  let dy = fwdYaw - cam.yaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  cam.yaw += dy * Math.min(1, dt * (cam.snap ? 99 : 3.2));
  if (!cam.dragging) {
    cam.idle += dt;
    if (cam.idle > 1.2) {
      cam.orbitYaw *= Math.exp(-dt * 2.5);
      cam.orbitPitch *= Math.exp(-dt * 2.5);
    }
  }
  if (mode === 'menu') {
    cam.menuT += dt;
    const a = map.spawn.yaw + 2.2 + Math.sin(cam.menuT * 0.15) * 0.5;
    _t.set(p.x + Math.sin(a) * 3.4, 0, p.z + Math.cos(a) * 3.4);
    _t.y = Math.max(world.heightAt(_t.x, _t.z) + 0.5, p.y + 0.45);
    // Bias the bike to the right of the screen so the menu panel doesn't cover it.
    _h.set(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(innerWidth > 700 ? -1.2 : 0);
    cam.pos.copy(_t).add(_h);
    cam.look.set(p.x, p.y - 0.05, p.z).add(_h);
    camera.position.copy(cam.pos);
    camera.lookAt(cam.look);
    cam.snap = true;
    return;
  }
  if (prefs.cam === 2) {
    // Helmet cam.
    bike.root.updateMatrixWorld();
    _t.set(0, 1.62, bike.info.rearZ + 0.62);
    bike.body.localToWorld(_t);
    _f.set(0, 1.45, bike.info.rearZ + 6);
    bike.body.localToWorld(_f);
    camera.position.copy(_t);
    camera.up.set(0, 1, 0);
    camera.lookAt(_f);
    camera.rotateZ(-bike.root.rotation.z * 0.5);
    cam.snap = false;
    return;
  }
  const far = prefs.cam === 1;
  // Pull back and up during a crash so you see the tumble, not the back of a pole.
  const crashK = phys.crashed ? Math.min(1, phys.crashT * 1.5) : 0;
  const dist = (far ? 7.2 : 3.9) * cam.zoom * (1 + crashK * 0.8), hgt = (far ? 2.5 : 1.45) * Math.sqrt(cam.zoom) + crashK * 2.2;
  const a = cam.yaw + Math.PI + cam.orbitYaw;
  const pitchUp = cam.orbitPitch;
  _t.set(p.x + Math.sin(a) * dist * Math.cos(pitchUp), p.y + hgt + Math.sin(pitchUp) * dist, p.z + Math.cos(a) * dist * Math.cos(pitchUp));
  const gh = world.heightAt(_t.x, _t.z) + 0.45;
  if (_t.y < gh) _t.y = gh;
  const look = _f.set(p.x + Math.sin(cam.yaw) * 1.2, p.y + 0.5, p.z + Math.cos(cam.yaw) * 1.2);
  const k = cam.snap ? 1 : 1 - Math.exp(-dt * 10);
  cam.pos.lerp(_t, k);
  cam.look.lerp(look, cam.snap ? 1 : 1 - Math.exp(-dt * 14));
  camera.position.copy(cam.pos);
  camera.up.set(0, 1, 0);
  camera.lookAt(cam.look);
  cam.snap = false;
}

// --- per-frame bike visuals ---------------------------------------------------------------
const _gl = new V3(), _gr = new V3(), _n = new V3();
let crashRoll = 0, crashSide = 1, visRoll = 0;
function updateBikeVisual(dt) {
  const info = bike.info;
  bike.root.position.copy(phys.pos);
  // Lean from the turn: tan(lean) = v * yawRate / g.
  let roll = Math.atan((-phys.speedF * phys.yawRate) / 9.81);
  roll = clamp(roll, -0.8, 0.8);
  // A real bike takes a moment to roll into a lean.
  visRoll += (roll - visRoll) * (1 - Math.exp(-dt * 7));
  roll = visRoll;
  if (phys.crashed) {
    crashRoll = lerp(crashRoll, 1.4 * crashSide, 1 - Math.exp(-dt * 5));
    roll = crashRoll;
    bike.root.position.y -= Math.min(1, phys.crashT * 2) * 0.38;
  } else {
    crashRoll = roll;
    crashSide = roll >= 0 ? 1 : -1;
  }
  bike.root.rotation.set(-phys.pitch, phys.yaw, roll, 'YXZ');

  // Suspension and steering.
  const [rw, fw] = phys.wheels;
  const rearDelta = rw.comp - rw.sag, frontDelta = fw.comp - fw.sag;
  bike.swing.rotation.x = Math.asin(clamp(rearDelta / info.swingLen, -0.5, 0.5));
  bike.lower.position.y = frontDelta / Math.cos(info.rake);
  bike.steerYaw.rotation.y = -phys.steer * (0.5 - 0.4 * clamp(Math.abs(phys.speedF) / 15, 0, 1)) * (phys.crashed ? 0 : 1);
  bike.rearWheel.rotation.x = phys.wheelAngle[0];
  bike.frontWheel.rotation.x = phys.wheelAngle[1];
  bike.root.updateMatrixWorld();
  updateShocks(bike);

  // Rider.
  if (!ragdoll.on) {
    bike.gripL.getWorldPosition(_gl); bike.body.worldToLocal(_gl);
    bike.gripR.getWorldPosition(_gr); bike.body.worldToLocal(_gr);
    poseRider(rider, _gl, _gr, input.lean, info, 0);
  } else {
    ragdoll.t += dt;
    ragdoll.vel.y -= 9.81 * dt;
    ragdoll.pos.addScaledVector(ragdoll.vel, dt);
    const gh = world.heightAt(ragdoll.pos.x, ragdoll.pos.z) + 0.25;
    if (ragdoll.pos.y < gh) {
      ragdoll.pos.y = gh;
      if (ragdoll.vel.y < -1.5) sound.thud(Math.min(0.6, -ragdoll.vel.y * 0.06));
      ragdoll.vel.y = Math.abs(ragdoll.vel.y) * 0.25;
      ragdoll.vel.x *= 0.82; ragdoll.vel.z *= 0.82;
      ragdoll.w.multiplyScalar(0.8);
    }
    const wl = ragdoll.w.length();
    if (wl > 1e-3) ragdoll.q.premultiply(new THREE.Quaternion().setFromAxisAngle(_n.copy(ragdoll.w).divideScalar(wl), wl * dt));
    rider.group.position.copy(ragdoll.pos);
    rider.group.quaternion.copy(ragdoll.q);
    poseRagdoll(rider, ragdoll.t);
  }
}

function startRagdoll() {
  bike.root.updateMatrixWorld();
  const hips = rider.parts.hips.getWorldPosition(new V3());
  scene.attach(rider.group);
  // Re-center the rider group on the hips so it tumbles around its middle.
  const q = rider.group.getWorldQuaternion(new THREE.Quaternion());
  rider.group.position.copy(hips);
  ragdoll.on = true;
  ragdoll.t = 0;
  ragdoll.pos.copy(hips);
  ragdoll.q.copy(q);
  ragdoll.vel.copy(phys.vel).multiplyScalar(0.9).add(new V3(0, 2.2, 0));
  ragdoll.w.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6).addScaledVector(new V3(Math.cos(phys.yaw), 0, -Math.sin(phys.yaw)), -phys.speed * 0.5);
}

// --- effects, jumps, HUD ---------------------------------------------------------------------
const _c = new V3();
function updateEffects(dt) {
  const v = phys.speed;
  for (let i = 0; i < 2; i++) {
    const w = phys.wheels[i];
    if (!w.contact || phys.crashed) { tracks.lift(i); continue; }
    const d = w.dirt ?? 0;
    world.normalAt(w.cp.x, w.cp.z, _n);
    const hx = Math.sin(phys.yaw), hz = Math.cos(phys.yaw);
    if (d > 0.25 && v > 0.8) tracks.mark(i, w.cp.x, world.heightAt(w.cp.x, w.cp.z), w.cp.z, _n.x, _n.y, _n.z, hx, hz, i === 0 ? 0.13 : 0.11, clamp(0.25 + w.slip * 1.5, 0, 0.75) * d);
    else tracks.lift(i);
    // Dust: mostly from the rear, more on dirt, more when the tyre is sliding or spinning.
    const rate = (i === 0 ? 1 : 0.35) * (lerp(0.15, 1, d)) * (clamp(v / 12, 0, 1) * 14 + w.slip * 70) * dt;
    let n = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
    while (n-- > 0) {
      _c.copy(w.cp);
      dust.emit(_c.x, _c.y + 0.08, _c.z, -phys.vel.x * 0.25, 0.5 + w.slip, -phys.vel.z * 0.25, lerp(0.25, 0.45, d), lerp(0.12, 0.42, d));
    }
  }
  if (phys.crashed && phys.speed > 1 && phys.grounded && Math.random() < 0.6) {
    dust.emit(phys.pos.x, phys.pos.y - 0.4, phys.pos.z, 0, 0.6, 0, 0.5, 0.4);
  }
  dust.update(dt, renderer.domElement.height, camera.fov);
}

function pop(big, small, t = 2.4) {
  $('popBig').textContent = big;
  $('popSmall').textContent = small;
  $('pop').classList.add('on');
  popTimer = t;
}

function fmtDist(m) {
  return prefs.units === 'mph' ? `${(m * 3.281).toFixed(0)} ft` : `${m.toFixed(1)} m`;
}

function trackJump() {
  if (phys.crashed) { jump.on = false; return; }
  if (!phys.grounded) {
    if (!jump.on && phys.airT > 0.06) {
      jump.on = true; jump.t = 0; jump.x = phys.pos.x; jump.z = phys.pos.z; jump.maxH = 0; jump.flip = 0; jump.lastPitch = phys.pitch;
    }
    if (jump.on) {
      jump.t = phys.airT;
      jump.maxH = Math.max(jump.maxH, phys.pos.y - world.heightAt(phys.pos.x, phys.pos.z) - bike.info.COMY);
      let dp = phys.pitch - jump.lastPitch;
      dp = Math.atan2(Math.sin(dp), Math.cos(dp));
      jump.flip += dp;
      jump.lastPitch = phys.pitch;
    }
  } else if (jump.on) {
    jump.on = false;
    const dist = Math.hypot(phys.pos.x - jump.x, phys.pos.z - jump.z);
    const flips = Math.round(jump.flip / (Math.PI * 2));
    if (jump.t > 0.45 || flips) {
      const trick = flips >= 1 ? (flips > 1 ? `${flips}× backflip` : 'Backflip!') : flips <= -1 ? (flips < -1 ? `${-flips}× frontflip` : 'Frontflip!') : jump.t > 1.4 ? 'Huge air' : 'Air';
      pop(trick, `${jump.t.toFixed(2)} s · ${fmtDist(dist)} · ${fmtDist(Math.max(0, jump.maxH))} high`);
      const best = prefs.best[map.id] || 0;
      if (dist > best && jump.t > 0.45) { prefs.best[map.id] = dist; savePrefs(); }
    }
    if (phys.impact > 3) sound.thud(clamp(phys.impact / 10, 0.2, 1));
  }
}

function updateHud(dt) {
  const mph = prefs.units === 'mph';
  const v = Math.abs(phys.speedF) * (mph ? 2.23694 : 3.6);
  $('spd').textContent = Math.round(v);
  $('unit').textContent = mph ? 'MPH' : 'KM/H';
  $('gear').textContent = phys.paddling ? 'R' : phys.gear;
  $('rpmFill').style.width = `${clamp(phys.rpm / phys.spec.redline, 0, 1) * 100}%`;
  const best = prefs.best[map.id];
  $('best').textContent = `${map.name} · ${BIKES[prefs.bike].name}${prefs.tune !== 'stock' ? ` (${TUNES[prefs.tune].name.toLowerCase()})` : ''}${best ? ` · best jump ${fmtDist(best)}` : ''}`;
  if (popTimer > 0) { popTimer -= dt; if (popTimer <= 0) $('pop').classList.remove('on'); }
}

// --- menu ---------------------------------------------------------------------------------
function renderMenu() {
  const bl = $('bikeList');
  bl.innerHTML = '';
  for (const b of Object.values(BIKES)) {
    const el = document.createElement('button');
    el.className = 'card';
    el.setAttribute('aria-pressed', String(prefs.bike === b.id));
    el.innerHTML = `<b>${b.name}<i>${b.tag}</i></b><small>${b.blurb}</small>`;
    el.onclick = () => { if (prefs.bike !== b.id) { prefs.bike = b.id; prefs.color = 0; savePrefs(); buildBikeModel(); renderMenu(); } };
    bl.appendChild(el);
  }
  const sw = $('swatches');
  sw.innerHTML = '';
  BIKES[prefs.bike].colors.forEach((c, i) => {
    const el = document.createElement('button');
    el.className = 'sw';
    el.style.background = c.paint;
    el.title = c.name;
    el.setAttribute('aria-label', c.name);
    el.setAttribute('aria-pressed', String(prefs.color === i));
    el.onclick = () => { prefs.color = i; savePrefs(); buildBikeModel(); renderMenu(); };
    sw.appendChild(el);
  });
  const name = document.createElement('span');
  name.id = 'colorName';
  name.textContent = BIKES[prefs.bike].colors[prefs.color]?.name || '';
  sw.appendChild(name);
  const tl = $('tuneList');
  tl.innerHTML = '';
  for (const t of Object.values(TUNES)) {
    const el = document.createElement('button');
    el.className = 'card';
    el.setAttribute('aria-pressed', String(prefs.tune === t.id));
    el.innerHTML = `<b>${t.name}</b><small>${t.blurb}</small>`;
    el.onclick = () => { if (prefs.tune !== t.id) { prefs.tune = t.id; savePrefs(); buildBikeModel(); renderMenu(); } };
    tl.appendChild(el);
  }
  const ml = $('mapList');
  ml.innerHTML = '';
  for (const m of MAPS) {
    const el = document.createElement('button');
    el.className = 'card';
    el.setAttribute('aria-pressed', String(prefs.map === m.id));
    el.innerHTML = `<b>${m.name}</b><small>${m.blurb}</small>`;
    el.onclick = () => {
      if (prefs.map === m.id) return;
      prefs.map = m.id; savePrefs();
      buildMap(m.id);
      phys = null; buildBikeModel();
      started = false; // new map: show its intro on Ride
      renderMenu();
    };
    ml.appendChild(el);
  }
  $('ride').textContent = started ? 'Resume' : 'Ride';
}

let started = false;
function toggleMenu(force) {
  if (mode === 'loading') return;
  const toMenu = force ?? mode === 'ride';
  if (toMenu) {
    mode = 'menu';
    renderMenu();
    $('menu').hidden = false; $('hud').hidden = true; $('touch').hidden = true;
    if (sound.ctx) sound.ctx.suspend();
  } else {
    mode = 'ride';
    $('menu').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch;
    sound.start(); sound.setMuted(prefs.muted);
    if (!started) pop(...(map.intro || ['Ride', '']), 4);
    started = true;
    cam.snap = true;
  }
}
$('ride').onclick = () => toggleMenu(false);

// --- main loop --------------------------------------------------------------------------
const STEP = 1 / 240;
let acc = 0, last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (mode === 'loading') return;

  if (mode === 'ride') {
    readInput(dt);
    acc += dt;
    let crashed = null;
    while (acc >= STEP) {
      crashed = phys.step(STEP, input) || crashed;
      crashed = phys.collide(world.colliders, map.bounds) || crashed;
      acc -= STEP;
    }
    if (crashed) {
      startRagdoll();
      sound.thud(1);
      const why = { head: 'Head first', angle: 'Landed sideways', impact: 'Cased it', hit: 'Hit something', fence: 'Into the fence' }[crashed] || '';
      pop('Crashed', `${why} · R to reset`, 2.4);
    }
    if (phys.crashed && phys.crashT > 2.6) respawn(false);
    // Remember safe spots (upright, both wheels down, not in the ditch).
    safeTimer += dt;
    if (safeTimer > 0.5 && !phys.crashed && phys.contacts === 2 && phys.speed < 25 && phys.pos.y - bike.info.COMY > -0.6) {
      safeTimer = 0;
      safe.push({ x: phys.pos.x, z: phys.pos.z, yaw: phys.yaw });
      if (safe.length > 30) safe.shift();
    }
    trackJump();
    updateHud(dt);
    sound.update({
      rpm: phys.rpm, throttle: phys.crashed ? 0 : input.throttle, speed: phys.speed, slip: phys.grounded ? phys.slip : 0,
      dirt: phys.wheels[0].dirt ?? 1, running: !phys.crashed, redline: phys.spec.redline,
    });
  } else {
    // Menu: settle the bike on its suspension at the spawn and idle.
    acc += dt;
    while (acc >= STEP) { phys.step(STEP, { throttle: 0, brake: 0.4, steer: 0, lean: 0 }); acc -= STEP; }
  }

  updateBikeVisual(dt);
  if (mode === 'ride') updateEffects(dt); else dust.update(dt, renderer.domElement.height, camera.fov);
  updateCamera(dt);

  // Shadow camera follows the bike.
  const d = sun.userData.dir;
  sun.target.position.copy(phys.pos);
  sun.position.copy(phys.pos).addScaledVector(d, 120);
  if (world.windTime) world.windTime.value = now / 1000;
  world.updateGrass(camera.position.x, camera.position.z);

  renderer.render(scene, camera);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w / h < 1 ? 75 : 62;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// --- boot ---------------------------------------------------------------------------------
async function boot() {
  resize();
  await new Promise((r) => setTimeout(r, 30)); // let the loading screen paint
  buildMap(prefs.map);
  buildBikeModel();
  if (isTouch) bindTouch();
  $('loading').hidden = true;
  mode = 'ride';
  toggleMenu(true);
  requestAnimationFrame(frame);
  window.__moto = { sun, renderer, scene, bike: () => bike, rider: () => rider, phys: () => phys, world: () => world, input, keys, respawn, prefs, setMode: toggleMenu };
}
boot();
