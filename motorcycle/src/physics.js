// Motorcycle dynamics, run at 240 Hz.
//
// The bike is a rigid body in its pitch plane: position, velocity, pitch and pitch rate are
// fully simulated from spring-damper suspension on each wheel, tyre forces limited by a
// friction circle, gravity, drag, engine torque through the gearbox, and the rider shifting
// weight. Yaw is steered (lean-to-turn is folded into a lateral-grip limited turn rate) and
// lean is derived from the turn, which is what keeps it controllable on a keyboard.

import * as THREE from '../vendor/three.min.js';
import { clamp, lerp } from './noise.js';

const V3 = THREE.Vector3;
const G = 9.81;
const YUP = new V3(0, 1, 0);

const F = new V3(), R = new V3(), U = new V3(), A = new V3(), n = new V3(), P = new V3(), r = new V3();
const t = new V3(), l = new V3(), vp = new V3(), om = new V3(), tmp = new V3(), force = new V3(), fv = new V3();

export class BikePhysics {
  constructor(spec, world, info) {
    this.spec = spec;
    this.world = world;
    this.m = spec.mass + spec.rider;
    this.I = 42; // pitch inertia, bike + rider (kg m^2)
    const L = spec.wheelbase, comZ = info.COMZ, rearZ = info.rearZ;
    const by = spec.R - info.COMY;
    const k = 15000, d = 1300;
    const rearShare = (rearZ + L - comZ) / L;
    this.wheels = [
      { rear: true, bz: rearZ - comZ, by, k, d, travel: 0.104, share: rearShare },
      { rear: false, bz: rearZ + L - comZ, by, k, d, travel: 0.11, share: 1 - rearShare },
    ];
    for (const w of this.wheels) w.sag = (w.share * this.m * G) / w.k;
    // Pitch angle where the COM sits right over the rear contact patch.
    this.balance = Math.atan2(-this.wheels[0].bz, spec.R - this.wheels[0].by);
    // Bash plate under the engine and the rider's helmet (for crash detection).
    this.plate = { by: 0.16 - info.COMY, bz: -0.02 - comZ };
    this.headPt = { by: 1.62 - info.COMY, bz: rearZ + 0.5 - comZ };
    this.pos = new V3();
    this.vel = new V3();
    this.reset(0, 0, 0);
  }

  reset(x, z, yaw) {
    const w = this.world, L = this.spec.wheelbase;
    this.yaw = yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const hr = w.heightAt(x - fx * L * 0.5, z - fz * L * 0.5), hf = w.heightAt(x + fx * L * 0.5, z + fz * L * 0.5);
    this.pitch = Math.atan2(hf - hr, L);
    this.pos.set(x, Math.max(hr, hf) + this.spec.R - this.wheels[0].by + 0.01, z);
    this.vel.set(0, 0, 0);
    this.pitchRate = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.rpm = 1500;
    this.gear = 1;
    this.shiftT = 0;
    this.crashed = false;
    this.crashT = 0;
    this.airT = 0;
    this.grounded = true;
    this.paddleT = 0;
    this.badT = 0;
    this.leanHeld = false;
    this.wheelSpin = [0, 0];
    this.wheelAngle = [0, 0];
    this.impact = 0;
    this.slip = 0;
    for (const wh of this.wheels) { wh.c = 0; wh.N = 0; wh.contact = false; wh.slip = 0; wh.vt = 0; wh.cp = new V3(); wh.n = new V3(0, 1, 0); wh.comp = wh.sag; }
  }

  torqueAt(rpm) {
    const T = this.spec.torque;
    if (rpm <= T[0][0]) return T[0][1];
    for (let i = 1; i < T.length; i++) {
      if (rpm <= T[i][0]) return lerp(T[i - 1][1], T[i][1], (rpm - T[i - 1][0]) / (T[i][0] - T[i - 1][0]));
    }
    return T[T.length - 1][1];
  }

  ratio(g = this.gear) {
    const s = this.spec;
    return s.primary * s.gears[g - 1] * s.final;
  }

  basis() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    F.set(sy * cp, sp, cy * cp);
    R.set(-cy, 0, sy);
    U.crossVectors(R, F);
  }

  bodyPoint(by, bz, out) {
    return out.copy(this.pos).addScaledVector(U, by).addScaledVector(F, bz);
  }

  // input: { throttle 0..1, brake 0..1, steer -1..1 (+right), lean -1..1 (+back) }
  step(dt, input) {
    const s = this.spec, W = this.world, m = this.m;
    const inp = this.crashed ? { throttle: 0, brake: 0.6, steer: 0, lean: 0 } : input;
    this.basis();
    force.set(0, -m * G, 0);
    let tq = 0;
    let contacts = 0;
    this.impact = 0;
    const speedF = this.vel.dot(tmp.set(F.x, 0, F.z).normalize());

    // Engine and gearbox -> drive force at the rear contact.
    const rear = this.wheels[0];
    const ratio = this.ratio();
    const linkRpm = (rear.vt / s.R) * ratio * 60 / (2 * Math.PI);
    let target;
    if (rear.contact) {
      const clutchRpm = 1500 + inp.throttle * 2800; // slipping clutch pulling away in 1st
      target = this.gear === 1 ? Math.max(linkRpm, clutchRpm) : Math.max(linkRpm, 1500);
      if (rear.slip > 0.1 && inp.throttle > 0.3) target = Math.max(target, linkRpm * (1 + rear.slip)); // wheelspin
    } else {
      target = 1500 + inp.throttle * (s.redline - 1000);
    }
    this.rpm += (target - this.rpm) * Math.min(1, dt * (rear.contact ? 30 : 5));
    this.rpm = clamp(this.rpm, 1300, s.redline + 150);
    let T = inp.throttle * this.torqueAt(this.rpm) - (1 - inp.throttle) * 2.6 * (this.rpm / 8000);
    if (this.rpm >= s.redline) T = Math.min(T, 0);
    if (this.shiftT > 0) { this.shiftT -= dt; T = 0; }
    if (this.gear === 1 && linkRpm < 1800 && inp.throttle < 0.05) T = 0; // clutch in at a stop
    let drive = (T * ratio * 0.9) / s.R;
    // A rider feathers the throttle near the balance point of a wheelie instead of looping it.
    const front0 = this.wheels[1];
    const balance = this.balance;
    if (rear.contact && !front0.contact && this.pitch > balance - 0.25) drive *= clamp((balance + 0.05 - this.pitch) / 0.3, 0, 1);
    // Clutch pop: leaning back with the throttle open at low speed in 1st snaps the front up.
    if (inp.lean > 0.5 && !this.leanHeld && inp.throttle > 0.5 && rear.contact && front0.contact && this.gear <= 2 && Math.abs(rear.vt) < 9) this.pitchRate += 1.7;
    this.leanHeld = inp.lean > 0.5;

    // Walk it backwards: hold brake at a standstill.
    const stopped = Math.abs(speedF) < 0.6 || (this.paddling && speedF < 0.3);
    if (!this.crashed && stopped && inp.brake > 0.5 && inp.throttle < 0.05) this.paddleT += dt; else this.paddleT = 0;
    const paddling = this.paddleT > 0.45;

    // Auto gearbox.
    if (this.shiftT <= 0 && rear.contact && !this.crashed) {
      if (linkRpm > s.redline - 700 && this.gear < s.gears.length && inp.throttle > 0.2) { this.gear++; this.shiftT = 0.16; }
      else if (this.gear > 1) {
        const down = linkRpm * s.gears[this.gear - 2] / s.gears[this.gear - 1];
        if (linkRpm < (inp.throttle > 0.5 ? 4300 : 3000) && down < s.redline - 900) { this.gear--; this.shiftT = 0.1; }
      }
    }

    // Wheels: suspension, then tyre forces.
    for (let i = 0; i < 2; i++) {
      const w = this.wheels[i];
      this.bodyPoint(w.by - w.sag, w.bz, A); // axle at full extension
      const gh = W.heightAt(A.x, A.z);
      W.normalAt(A.x, A.z, n);
      const c = (gh + s.R - A.y) * n.y;
      if (c > 0) {
        const cd = (c - w.c) / dt;
        let Fs = w.k * Math.min(c, w.travel) + w.d * cd;
        if (c > w.travel) {
          Fs += 180000 * (c - w.travel) + 4000 * cd;
          this.impact = Math.max(this.impact, cd);
        }
        if (Fs < 0) Fs = 0;
        w.c = c; w.N = Fs; w.contact = true; contacts++;
        P.copy(A).addScaledVector(n, -(s.R - c));
        w.cp.copy(P);
        r.subVectors(P, this.pos);
        fv.copy(n).multiplyScalar(Fs);
        force.add(fv);
        tq += tmp.crossVectors(r, fv).dot(R);

        // Tyre frame on the ground plane.
        t.copy(F).addScaledVector(n, -F.dot(n)).normalize();
        l.crossVectors(n, t);
        om.copy(R).multiplyScalar(this.pitchRate).addScaledVector(YUP, this.yawRate);
        vp.crossVectors(om, r).add(this.vel);
        const vt = vp.dot(t), vl = vp.dot(l);
        const surf = W.surfaceAt(A.x, A.z);
        const mi = m * w.share;
        let Fl = 0;
        if (w.rear) {
          if (paddling) Fl += clamp((-1.4 - vt) * mi / dt, -320, 320);
          else Fl += drive;
        }
        // ABS-style front brake: backs off when the rear goes light, unless you lean forward on purpose.
        const rearLoad = this.wheels[0].contact ? this.wheels[0].N / (this.wheels[0].share * m * G) : 0;
        const fbScale = inp.lean < -0.5 ? 1 : clamp((rearLoad - 0.12) / 0.3, 0.15, 1);
        const bmax = (w.rear ? 850 : 1650 * fbScale) * (paddling ? 0 : inp.brake);
        if (bmax > 0) Fl += clamp(-vt * mi / dt, -bmax, bmax);
        Fl -= surf.crr * Fs * clamp(vt / 0.3, -1, 1);
        let Flat = -vl * mi / dt;
        const maxF = surf.mu * Fs;
        const tot = Math.hypot(Fl, Flat);
        w.slip = 0;
        if (tot > maxF) {
          const k = maxF / tot;
          // Slip = how fast the tyre is actually sliding (sideways or spinning), 0..1.
          w.slip = clamp(Math.abs(vl) / 3 + (w.rear && Math.abs(Fl) > maxF * 0.7 && drive > 0 ? 0.4 : 0), 0, 1);
          Fl *= k; Flat *= k;
        }
        fv.copy(t).multiplyScalar(Fl).addScaledVector(l, Flat);
        force.add(fv);
        tq += tmp.crossVectors(r, fv).dot(R);
        w.vt = vt;
        w.dirt = surf.dirt;
        w.n.copy(n);
      } else {
        w.c = 0; w.N = 0; w.contact = false; w.slip = 0;
      }
      w.comp = clamp(c, 0, w.travel + 0.03);
    }

    // Bash plate: the frame can ground out on a lip or a crest instead of falling through.
    this.bodyPoint(this.plate.by, this.plate.bz, A);
    const ph = W.heightAt(A.x, A.z);
    if (A.y < ph) {
      W.normalAt(A.x, A.z, n);
      const pen = (ph - A.y) * n.y;
      r.subVectors(A, this.pos);
      om.copy(R).multiplyScalar(this.pitchRate).addScaledVector(YUP, this.yawRate);
      vp.crossVectors(om, r).add(this.vel);
      const vn = vp.dot(n);
      const Fn = Math.max(0, 60000 * pen - 3000 * vn);
      fv.copy(n).multiplyScalar(Fn);
      tmp.copy(vp).addScaledVector(n, -vn);
      const vs = tmp.length();
      if (vs > 0.01) fv.addScaledVector(tmp, -Math.min(0.45 * Fn, m * vs / dt * 0.5) / vs);
      force.add(fv);
      tq += tmp.crossVectors(r, fv).dot(R);
    }

    // Aero drag.
    const v = this.vel.length();
    force.addScaledVector(this.vel, -0.5 * 1.2 * s.cda * v);

    // Rider: shifting weight pitches the bike; in the air, gas/brake spin the rear wheel
    // and the reaction pitches the bike (gas = nose up, brake = nose down).
    const grounded = contacts > 0;
    tq += inp.lean * (grounded ? 190 : 170);
    // In a wheelie near the balance point the rider covers the rear brake, which pulls the nose down.
    if (this.wheels[0].contact && !this.wheels[1].contact && this.pitch > this.balance - 0.2 && !this.crashed) {
      tq -= Math.max(0, (this.pitch - (this.balance - 0.2)) * 1400 + Math.max(0, this.pitchRate) * 260);
    }
    if (!grounded && !this.crashed) tq += inp.throttle * 40 - inp.brake * 75;

    // Integrate.
    this.vel.addScaledVector(force, dt / m);
    this.pos.addScaledVector(this.vel, dt);
    this.pitchRate += (tq / this.I) * dt;
    if (!grounded) this.pitchRate *= Math.exp(-0.25 * dt);
    this.pitch += this.pitchRate * dt;
    if (this.pitch > Math.PI) this.pitch -= Math.PI * 2;
    if (this.pitch < -Math.PI) this.pitch += Math.PI * 2;

    // Steering. Input smoothing lives here so the physics owns the feel.
    const tgt = inp.steer;
    this.steer += clamp(tgt - this.steer, -dt * (Math.abs(tgt) < Math.abs(this.steer) ? 5 : 3.2), dt * (Math.abs(tgt) < Math.abs(this.steer) ? 5 : 3.2));
    const front = this.wheels[1];
    if (front.contact && !this.crashed) {
      const vf = front.vt;
      const sp = Math.max(Math.abs(vf), 0.5);
      // Max steer is what the tyres can hold at this speed, plus a little more so you can slide it.
      const lock = Math.min(s.steerLock, Math.atan((s.maxLatAcc * s.wheelbase) / (sp * sp)));
      const target = -(vf * Math.tan(this.steer * lock)) / s.wheelbase;
      this.yawRate += (target - this.yawRate) * Math.min(1, dt * 9);
    } else if (!grounded && !this.crashed) {
      this.yawRate += -this.steer * 1.4 * dt; // a little whip in the air
      this.yawRate *= Math.exp(-0.7 * dt);
    } else {
      this.yawRate *= Math.exp(-4 * dt);
    }
    this.yaw += this.yawRate * dt;

    // Wheel spin for visuals and engine sound.
    for (let i = 0; i < 2; i++) {
      const w = this.wheels[i];
      if (w.contact) this.wheelSpin[i] = w.vt / s.R + (w.rear && w.slip > 0.1 && inp.throttle > 0.3 ? 20 * inp.throttle : 0);
      else if (w.rear && this.gear && inp.throttle > 0.05) this.wheelSpin[i] = lerp(this.wheelSpin[i], (this.rpm / ratio) * 2 * Math.PI / 60, dt * 4);
      else this.wheelSpin[i] *= Math.exp(-(inp.brake > 0.2 ? 12 : 0.3) * dt);
      this.wheelAngle[i] += this.wheelSpin[i] * dt;
    }

    this.slip = Math.max(this.wheels[0].contact ? this.wheels[0].slip : 0, this.wheels[1].contact ? this.wheels[1].slip : 0);
    this.grounded = grounded;
    this.airT = grounded ? 0 : this.airT + dt;
    this.contacts = contacts;
    this.speed = v;
    this.speedF = speedF;
    this.paddling = paddling;

    if (this.crashed) {
      this.crashT += dt;
      if (grounded) this.vel.multiplyScalar(Math.exp(-2.2 * dt));
      return null;
    }

    // Crash checks: helmet into the ground, landing way off angle, or a brutal flat landing.
    this.bodyPoint(this.headPt.by, this.headPt.bz, A);
    if (A.y < W.heightAt(A.x, A.z) + 0.05) return this.crash('head');
    if (grounded) {
      // Tyres skim steep edges for an instant all the time; only a sustained bad angle is a crash.
      let bad = false;
      for (const w of this.wheels) if (w.contact && U.dot(w.n) < 0.42) bad = true;
      this.badT = bad ? this.badT + dt : 0;
      if (this.badT > 0.12) return this.crash('angle');
      if (this.impact > 11) return this.crash('impact');
    }
    return null;
  }

  // Posts, trees, poles and the boundary fence.
  collide(colliders, bounds) {
    if (this.crashed) return null;
    this.softDrag = 0;
    this.basis();
    const pts = [[this.wheels[0].by, this.wheels[0].bz], [this.wheels[1].by, this.wheels[1].bz], [0, 0]];
    for (const [by, bz] of pts) {
      this.bodyPoint(by, bz, A);
      for (const c of colliders) {
        let dx, dz, d, rr;
        if (c.ax !== undefined) {
          // Line collider (a fence run): nearest point on the segment.
          const sx = c.bx - c.ax, sz = c.bz - c.az;
          if (Math.min(c.ax, c.bx) - 1 > A.x || Math.max(c.ax, c.bx) + 1 < A.x || Math.min(c.az, c.bz) - 1 > A.z || Math.max(c.az, c.bz) + 1 < A.z) continue;
          const t = clamp(((A.x - c.ax) * sx + (A.z - c.az) * sz) / (sx * sx + sz * sz), 0, 1);
          dx = A.x - (c.ax + sx * t); dz = A.z - (c.az + sz * t);
          rr = c.r + 0.3;
        } else {
          dx = A.x - c.x; dz = A.z - c.z;
          rr = c.r + 0.3;
          if (Math.abs(dx) > rr || Math.abs(dz) > rr) continue;
        }
        d = Math.hypot(dx, dz);
        if (d >= rr) continue;
        if (c.soft) {
          // Bushes and plastic fencing: they grab the bike and slow it, no crash.
          this.softDrag = 2.2;
          continue;
        }
        const nx = dx / (d || 1), nz = dz / (d || 1);
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (-vn > 4.5) return this.crash('hit');
        this.pos.x += nx * (rr - d); this.pos.z += nz * (rr - d);
        if (vn < 0) { this.vel.x -= nx * vn * 1.4; this.vel.z -= nz * vn * 1.4; }
      }
      for (const [ax, sgn] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]]) {
        const over = A[ax] * sgn - bounds;
        if (over > 0) {
          const vn = this.vel[ax] * sgn;
          if (vn > 7) return this.crash('fence');
          this.pos[ax] -= over * sgn;
          if (vn > 0) this.vel[ax] -= vn * sgn * 1.3;
        }
      }
    }
    if (this.softDrag) {
      const k = Math.exp(-this.softDrag * (1 / 240));
      this.vel.x *= k; this.vel.z *= k;
      this.softDrag = 0;
    }
    return null;
  }

  crash(reason) {
    this.crashed = true;
    this.crashT = 0;
    this.crashReason = reason;
    return reason;
  }
}
