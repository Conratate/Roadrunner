// Turns a map definition into: a heightfield the physics drives on, the meshes you see
// (terrain, grass, trees, poles, fence, far hills, the bay), and the collider list.
// Physics samples the exact same triangles that are drawn, so wheels sit on what you see.

import * as THREE from '../vendor/three.min.js';
import { clamp, lerp, smooth, fbm, tfbm, vnoise, rng } from './noise.js';

const SIZE = 400, RES = 0.8, N = Math.round(SIZE / RES) + 1, HALF = SIZE / 2;
const srgb = (c) => Math.pow(c, 2.2);

export class World {
  constructor(map) {
    this.map = map;
    this.heights = new Float32Array(N * N);
    this.dirt = new Float32Array(N * N);
    for (let j = 0; j < N; j++) {
      const z = -HALF + j * RES;
      for (let i = 0; i < N; i++) {
        const s = map.sample(-HALF + i * RES, z);
        this.heights[j * N + i] = s.h;
        this.dirt[j * N + i] = s.dirt;
      }
    }
    this.colliders = [];
    this._surf = { mu: 0, crr: 0, dirt: 0 };
  }

  // Height on the drawn triangles: each grid cell is split a-b-d / b-c-d.
  heightAt(x, z) {
    const fx = (x + HALF) / RES, fz = (z + HALF) / RES;
    if (fx < 0 || fz < 0 || fx >= N - 1 || fz >= N - 1) return this.map.baseHeight(x, z);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, H = this.heights;
    const a = H[j * N + i], d = H[j * N + i + 1], b = H[(j + 1) * N + i], c = H[(j + 1) * N + i + 1];
    return u + v <= 1 ? a + (d - a) * u + (b - a) * v : c + (b - c) * (1 - u) + (d - c) * (1 - v);
  }

  normalAt(x, z, out) {
    const fx = (x + HALF) / RES, fz = (z + HALF) / RES;
    if (fx < 0 || fz < 0 || fx >= N - 1 || fz >= N - 1) return out.set(0, 1, 0);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, H = this.heights;
    const a = H[j * N + i], d = H[j * N + i + 1], b = H[(j + 1) * N + i], c = H[(j + 1) * N + i + 1];
    let du, dv;
    if (u + v <= 1) { du = d - a; dv = b - a; } else { du = c - b; dv = c - d; }
    return out.set(-du / RES, 1, -dv / RES).normalize();
  }

  dirtAt(x, z) {
    const fx = (x + HALF) / RES, fz = (z + HALF) / RES;
    if (fx < 0 || fz < 0 || fx >= N - 1 || fz >= N - 1) return 0;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, D = this.dirt;
    const a = D[j * N + i], b = D[j * N + i + 1], c = D[(j + 1) * N + i], d = D[(j + 1) * N + i + 1];
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  }

  // Dry dirt: decent grip, low rolling drag. Dry grass: less grip, more drag.
  surfaceAt(x, z) {
    const d = this.dirtAt(x, z);
    this._surf.dirt = d;
    this._surf.mu = lerp(0.62, 0.8, d);
    this._surf.crr = lerp(0.06, 0.03, d);
    return this._surf;
  }

  build(scene, opts = {}) {
    const group = new THREE.Group();
    this.group = group;
    scene.add(group);
    const tex = makeGroundTextures();
    group.add(this.buildTerrain(tex));
    group.add(this.buildOuter(tex));
    group.add(buildMountains());
    group.add(buildWater());
    this.buildGrass(group, opts.denseGrass !== false);
    this.buildScenery(group);
    return group;
  }

  dispose() {
    if (!this.group) return;
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) for (const m of [].concat(o.material)) {
        for (const k of ['map', 'normalMap', 'alphaMap']) if (m[k]) m[k].dispose();
        m.dispose();
      }
    });
    this.group.removeFromParent();
  }

  buildTerrain(tex) {
    const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2);
    const nrm = new Float32Array(N * N * 3);
    const H = this.heights, D = this.dirt;
    const n = new THREE.Vector3();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = -HALF + i * RES, z = -HALF + j * RES, h = H[k];
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 3; uv[k * 2 + 1] = z / 3;
      // Smooth vertex normal from neighbours.
      const hl = H[j * N + Math.max(0, i - 1)], hr = H[j * N + Math.min(N - 1, i + 1)];
      const hu = H[Math.max(0, j - 1) * N + i], hd = H[Math.min(N - 1, j + 1) * N + i];
      n.set((hl - hr) / (2 * RES), 1, (hu - hd) / (2 * RES)).normalize();
      nrm[k * 3] = n.x; nrm[k * 3 + 1] = n.y; nrm[k * 3 + 2] = n.z;
      groundColor(x, z, h, D[k], n.y, col, k * 3);
    }
    const idx = new Uint32Array((N - 1) * (N - 1) * 6);
    let p = 0;
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
      const a = j * N + i, d = a + 1, b = a + N, c = b + 1;
      idx[p++] = a; idx[p++] = b; idx[p++] = d;
      idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      vertexColors: true, map: tex.map, normalMap: tex.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.96, metalness: 0,
    }));
    m.receiveShadow = true;
    return m;
  }

  // Coarse ground out to the horizon; sunk under the play area so the seams never show.
  buildOuter(tex) {
    const EXT = 2600, STEP = 40, M = EXT * 2 / STEP + 1;
    const pos = new Float32Array(M * M * 3), col = new Float32Array(M * M * 3), uv = new Float32Array(M * M * 2);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const k = j * M + i, x = -EXT + i * STEP, z = -EXT + j * STEP;
      let h = this.map.baseHeight(x, z);
      if (Math.max(Math.abs(x), Math.abs(z)) < HALF - 1) h -= 4;
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 3; uv[k * 2 + 1] = z / 3;
      groundColor(x, z, h, 0, 1, col, k * 3);
    }
    const idx = [];
    for (let j = 0; j < M - 1; j++) for (let i = 0; i < M - 1; i++) {
      const a = j * M + i, d = a + 1, b = a + M, c = b + 1;
      idx.push(a, b, d, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, map: tex.map, roughness: 0.97 }));
    m.receiveShadow = true;
    return m;
  }

  // Dense grass only near the camera: a window of cells that slides with you. Each cell owns a
  // fixed block of instances; when you cross a cell edge only the newly uncovered cells get
  // re-scattered, so there's no hitch.
  buildGrass(group, dense = true) {
    const CELL = 16, W = 9, K = dense ? 640 : 320;
    const geo = tuftGeometry();
    const mat = new THREE.MeshStandardMaterial({ map: bladeTexture(), alphaTest: 0.5, roughness: 0.92 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.windTime = { value: 0 };
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
        float sway = sin(uTime*1.7 + wp.x*0.21 + wp.z*0.17) * 0.5 + sin(uTime*2.9 + wp.x*0.5) * 0.25;
        transformed.x += sway * 0.08 * position.y;
        transformed.z += sway * 0.05 * position.y;`);
    };
    const im = new THREE.InstancedMesh(geo, mat, W * W * K);
    im.frustumCulled = false;
    im.receiveShadow = true;
    group.add(im);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < W * W * K; i++) im.setMatrixAt(i, zero);
    const slots = new Map(); // slot index -> "cx,cz" currently held
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    const fill = (cx, cz, slot) => {
      const rand = rng((cx * 73856093) ^ (cz * 19349663));
      const base = slot * K;
      for (let k = 0; k < K; k++) {
        const x = (cx + rand()) * CELL, z = (cz + rand()) * CELL;
        const r1 = rand(), r2 = rand(), r3 = rand(), r4 = rand(), r5 = rand();
        const d = this.dirtAt(x, z);
        const clump = vnoise(x * 0.15, z * 0.15, 41);
        if (Math.abs(x) > 198 || Math.abs(z) > 198 || d > 0.4 || r1 < d * 2.2 || (clump < -0.4 && r2 < 0.75)) { im.setMatrixAt(base + k, zero); continue; }
        p.set(x, this.heightAt(x, z) - 0.03, z);
        q.setFromAxisAngle(up, r3 * Math.PI);
        const s0 = (0.65 + r4 * 0.8) * (1 - d * 1.2) * (0.85 + clump * 0.3);
        sc.set(s0 * (0.8 + r5 * 0.5), s0 * (0.75 + r2 * 0.6), s0);
        m4.compose(p, q, sc);
        im.setMatrixAt(base + k, m4);
        const g = vnoise(x * 0.03, z * 0.03, 43) * 0.5 + 0.5;
        col.setRGB(srgb(lerp(0.8, 0.6, g) + r3 * 0.06), srgb(lerp(0.66, 0.62, g) + r4 * 0.05), srgb(lerp(0.36, 0.3, g)));
        im.setColorAt(base + k, col);
      }
    };
    let lastCx = null, lastCz = null;
    this.updateGrass = (camX, camZ) => {
      const ccx = Math.floor(camX / CELL), ccz = Math.floor(camZ / CELL);
      if (ccx === lastCx && ccz === lastCz) return;
      lastCx = ccx; lastCz = ccz;
      const h = (W - 1) / 2;
      let changed = false;
      for (let dz = -h; dz <= h; dz++) for (let dx = -h; dx <= h; dx++) {
        const cx = ccx + dx, cz = ccz + dz;
        const slot = (((cx % W) + W) % W) + (((cz % W) + W) % W) * W;
        const key = cx + ',' + cz;
        if (slots.get(slot) === key) continue;
        slots.set(slot, key);
        fill(cx, cz, slot);
        changed = true;
      }
      if (changed) {
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    };
    this.updateGrass(0, 0);
  }

  buildScenery(group) {
    const rand = rng(1234);
    const L = this.map.layout(rand, (x, z) => this.dirtAt(x, z));
    const C = this.colliders;
    const up = new THREE.Vector3(0, 1, 0);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const col = new THREE.Color();

    // Trees: instanced trunks and foliage clumps.
    const trunkGeo = new THREE.CylinderGeometry(0.6, 1, 1, 9, 1);
    trunkGeo.translate(0, 0.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    // Foliage = a dark inner blob (so you can't see through the tree) wrapped in leaf cards.
    const clumpGeo = blobGeometry(5);
    const clumpMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, L.trees.length * 3);
    const clumps = new THREE.InstancedMesh(clumpGeo, clumpMat, L.trees.length * 9);
    const cards = new THREE.InstancedMesh(cardGeometry(), new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.5, roughness: 0.8 }), L.trees.length * 18);
    let nk = 0;
    const leafCards = (m, c) => {
      for (let j = 0; j < 2; j++) {
        const e = new THREE.Euler(rand() * 6.28, rand() * 6.28, rand() * 6.28);
        const mm = new THREE.Matrix4().makeRotationFromEuler(e).scale(new THREE.Vector3(1.45, 1.45, 1.45));
        cards.setMatrixAt(nk, new THREE.Matrix4().multiplyMatrices(m, mm));
        cards.setColorAt(nk++, col.copy(c).multiplyScalar(1.25 + rand() * 0.2));
      }
    };
    let nt = 0, nc = 0;
    for (const t of L.trees) {
      const y = this.heightAt(t.x, t.z) - 0.2;
      if (t.kind === 'euc') {
        const hgt = 20 * t.s, r = 0.35 * t.s;
        q.setFromAxisAngle(new THREE.Vector3(rand() - 0.5, 0, rand() - 0.5).normalize(), 0.06 * rand());
        m4.compose(p.set(t.x, y, t.z), q, s.set(r, hgt * 0.75, r));
        trunks.setMatrixAt(nt, m4); trunks.setColorAt(nt++, col.setRGB(srgb(0.78), srgb(0.74), srgb(0.66)));
        for (let k = 0; k < 7; k++) {
          const hh = hgt * (0.45 + 0.55 * rand()), sp = 1.2 + 2.4 * (1 - (hh / hgt - 0.45) / 0.55);
          const a = rand() * 6.28;
          q.setFromAxisAngle(up, rand() * 6.28);
          m4.compose(p.set(t.x + Math.cos(a) * sp, y + hh, t.z + Math.sin(a) * sp), q, s.set(1.8 + rand() * 1.2, 2.6 + rand() * 1.6, 1.8 + rand() * 1.2).multiplyScalar(t.s));
          const cc = new THREE.Color().setRGB(srgb(0.33 + rand() * 0.05), srgb(0.42 + rand() * 0.05), srgb(0.34));
          clumps.setMatrixAt(nc, m4); clumps.setColorAt(nc++, col.copy(cc).multiplyScalar(0.7));
          leafCards(m4, cc);
        }
        C.push({ x: t.x, z: t.z, r: r + 0.1 });
      } else {
        const hgt = 7 * t.s, r = 0.45 * t.s;
        q.setFromAxisAngle(new THREE.Vector3(rand() - 0.5, 0, rand() - 0.5).normalize(), 0.15 * rand());
        m4.compose(p.set(t.x, y, t.z), q, s.set(r, hgt * 0.55, r));
        trunks.setMatrixAt(nt, m4); trunks.setColorAt(nt++, col.setRGB(srgb(0.32), srgb(0.27), srgb(0.22)));
        for (let k = 0; k < 9; k++) {
          const a = rand() * 6.28, sp = (1.5 + rand() * 3.5) * t.s;
          q.setFromAxisAngle(up, rand() * 6.28);
          m4.compose(p.set(t.x + Math.cos(a) * sp, y + hgt * (0.55 + rand() * 0.4), t.z + Math.sin(a) * sp), q, s.set(2.6 + rand() * 1.5, 1.7 + rand(), 2.6 + rand() * 1.5).multiplyScalar(t.s));
          const cc = new THREE.Color().setRGB(srgb(0.25 + rand() * 0.05), srgb(0.33 + rand() * 0.05), srgb(0.17));
          clumps.setMatrixAt(nc, m4); clumps.setColorAt(nc++, col.copy(cc).multiplyScalar(0.7));
          leafCards(m4, cc);
        }
        C.push({ x: t.x, z: t.z, r: r + 0.15 });
      }
    }
    trunks.count = nt; clumps.count = nc; cards.count = nk;
    for (const im of [trunks, clumps, cards]) { im.castShadow = true; im.receiveShadow = true; group.add(im); }

    // Wooden power poles with sagging wires along the road.
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b5643, roughness: 0.95 });
    const poleGeo = new THREE.CylinderGeometry(0.13, 0.17, 11, 8); poleGeo.translate(0, 5.5, 0);
    const armGeo = new THREE.BoxGeometry(2.2, 0.12, 0.12);
    const poles = new THREE.InstancedMesh(poleGeo, wood, L.poles.length);
    const arms = new THREE.InstancedMesh(armGeo, wood, L.poles.length);
    const tops = [];
    L.poles.forEach((pl, i) => {
      const y = this.heightAt(pl.x, pl.z) - 0.3;
      m4.makeTranslation(pl.x, y, pl.z); poles.setMatrixAt(i, m4);
      m4.makeTranslation(pl.x, y + 10.3, pl.z); arms.setMatrixAt(i, m4);
      tops.push([pl.x, y + 10.4, pl.z]);
      C.push({ x: pl.x, z: pl.z, r: 0.22 });
    });
    for (const im of [poles, arms]) { im.castShadow = true; group.add(im); }
    const wirePts = [];
    for (let w = -1; w <= 1; w++) for (let i = 0; i < tops.length - 1; i++) {
      const a = tops[i], b = tops[i + 1];
      for (let k = 0; k < 12; k++) {
        for (const t of [k / 12, (k + 1) / 12]) {
          wirePts.push(a[0] + w + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * 0.9, a[2] + (b[2] - a[2]) * t);
        }
      }
    }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
    group.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: 0.7 })));

    // Lot light poles.
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.35 });
    for (const l of L.lights) {
      const y = this.heightAt(l.x, l.z);
      const g = new THREE.Group(); g.position.set(l.x, y, l.z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.7, 12), new THREE.MeshStandardMaterial({ color: 0xa8a39a, roughness: 0.9 }));
      base.position.y = 0.35;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 10, 10), steel); pole.position.y = 5.5;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.6), steel); arm.position.set(0, 10.3, 0.7);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.8), steel); head.position.set(0, 10.25, 1.45);
      for (const o of [base, pole, arm, head]) { o.castShadow = true; g.add(o); }
      group.add(g);
      C.push({ x: l.x, z: l.z, r: 0.42 });
    }

    // Bollards.
    const postGeo = new THREE.CylinderGeometry(0.11, 0.12, 0.9, 7); postGeo.translate(0, 0.42, 0);
    const posts = new THREE.InstancedMesh(postGeo, wood, L.posts.length);
    L.posts.forEach((pt, i) => {
      m4.compose(p.set(pt.x, this.heightAt(pt.x, pt.z), pt.z), q.setFromAxisAngle(up, rand() * 3), s.set(1, 0.9 + rand() * 0.2, 1));
      posts.setMatrixAt(i, m4);
      C.push({ x: pt.x, z: pt.z, r: 0.14 });
    });
    posts.castShadow = true; group.add(posts);

    // Ranch fence around the edge of the riding area (the edge you can't ride past).
    const B = this.map.bounds + 1.5, fpos = [];
    const fpGeo = new THREE.CylinderGeometry(0.07, 0.08, 1.4, 6); fpGeo.translate(0, 0.65, 0);
    const corners = [[-B, -B], [B, -B], [B, B], [-B, B], [-B, -B]];
    const fenceTops = [];
    for (let e = 0; e < 4; e++) {
      const [ax, az] = corners[e], [bx, bz] = corners[e + 1];
      const len = Math.hypot(bx - ax, bz - az), cnt = Math.round(len / 4);
      for (let k = 0; k < cnt; k++) {
        const x = ax + (bx - ax) * k / cnt, z = az + (bz - az) * k / cnt;
        fpos.push([x, this.heightAt(x, z), z]);
      }
    }
    fpos.push(fpos[0]);
    const fposts = new THREE.InstancedMesh(fpGeo, wood, fpos.length);
    fpos.forEach((f, i) => { m4.makeTranslation(f[0], f[1], f[2]); fposts.setMatrixAt(i, m4); });
    group.add(fposts);
    for (const hgt of [0.45, 0.8, 1.15]) for (let i = 0; i < fpos.length - 1; i++) {
      fenceTops.push(fpos[i][0], fpos[i][1] + hgt, fpos[i][2], fpos[i + 1][0], fpos[i + 1][1] + hgt, fpos[i + 1][2]);
    }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fenceTops, 3));
    group.add(new THREE.LineSegments(fg, new THREE.LineBasicMaterial({ color: 0x55504a })));

    // Low office buildings off to the south-east, generic and far away.
    const wall = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.8 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x5d7a8c, roughness: 0.08, metalness: 0.6 });
    for (let i = 0; i < 9; i++) {
      const x = 140 + i * 70 + rand() * 30, z = 330 + rand() * 160, w = 40 + rand() * 40, d = 25 + rand() * 30, fl = 2 + Math.floor(rand() * 3);
      const y = this.map.baseHeight(x, z);
      const b = new THREE.Group(); b.position.set(x, y, z); b.rotation.y = (rand() - 0.5) * 0.4;
      for (let f = 0; f < fl; f++) {
        const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d), wall); slab.position.y = f * 4 + 0.45;
        const band = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 3.1, d - 0.6), glass); band.position.y = f * 4 + 2.45;
        b.add(slab, band);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8, d), wall); roof.position.y = fl * 4 + 0.4; b.add(roof);
      group.add(b);
    }

    // Rocks on the hill, decoration only.
    const rockGeo = blobGeometry(9, 0.35);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a7f72, roughness: 0.95, flatShading: true });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 90);
    let nr = 0;
    for (let k = 0; k < 600 && nr < 90; k++) {
      const x = -60 + rand() * 140, z = -180 + rand() * 120;
      if (this.dirtAt(x, z) > 0.02) continue;
      const sc = 0.15 + rand() * 0.45;
      q.setFromEuler(new THREE.Euler(rand() * 3, rand() * 3, rand() * 3));
      m4.compose(p.set(x, this.heightAt(x, z), z), q, s.set(sc, sc * 0.7, sc));
      rocks.setMatrixAt(nr++, m4);
    }
    rocks.count = nr; rocks.castShadow = true; rocks.receiveShadow = true;
    group.add(rocks);
  }
}

// --- colours and procedural textures ---------------------------------------------------

function groundColor(x, z, h, dirt, ny, out, o) {
  const n1 = fbm(x * 0.02, z * 0.02, 3, 51) * 0.5 + 0.5;
  const n2 = fbm(x * 0.11, z * 0.11, 2, 52);
  // Dry California grass: gold with olive patches.
  let gr = lerp(0.74, 0.55, n1), gg = lerp(0.62, 0.56, n1), gb = lerp(0.38, 0.3, n1);
  // Packed dirt: pale tan, darker in the low damp ditch.
  const damp = smooth(-0.6, -1.9, h) * (z < -40 && z > -75 ? 1 : 0);
  const n3 = fbm(x * 0.045 + 7, z * 0.045, 3, 53), n4 = fbm(x * 0.4, z * 0.4, 2, 54);
  let dr = 0.6 + n2 * 0.05 + n3 * 0.07 + n4 * 0.02, dg = 0.5 + n2 * 0.04 + n3 * 0.06 + n4 * 0.02, db = 0.38 + n2 * 0.03 + n3 * 0.045;
  dr = lerp(dr, 0.5, damp * 0.7); dg = lerp(dg, 0.42, damp * 0.7); db = lerp(db, 0.33, damp * 0.7);
  // Steep faces show more raw soil.
  const steep = smooth(0.95, 0.8, ny);
  const t = clamp(dirt + steep * 0.4, 0, 1);
  const shade = 1 - steep * 0.2;
  out[o] = srgb(lerp(gr, dr, t) * shade);
  out[o + 1] = srgb(lerp(gg, dg, t) * shade);
  out[o + 2] = srgb(lerp(gb, db, t) * shade);
}

function makeGroundTextures() {
  const S = 512, P = 8;
  const hgt = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * P, v = y / S * P;
    let h = tfbm(u, v, P, 5, 3) * 0.6 + tfbm(u * 4, v * 4, P * 4, 3, 9) * 0.4;
    // Pebbles.
    const pb = vnoise(u * 9, v * 9, 17, P * 9);
    if (pb > 0.72) h += (pb - 0.72) * 3;
    hgt[y * S + x] = h;
  }
  const cMap = document.createElement('canvas'), cNrm = document.createElement('canvas');
  cMap.width = cMap.height = cNrm.width = cNrm.height = S;
  const im = cMap.getContext('2d').createImageData(S, S), nm = cNrm.getContext('2d').createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = y * S + x, h = hgt[k];
    const v = clamp(0.84 + h * 0.22, 0.55, 1) * 255;
    im.data[k * 4] = v; im.data[k * 4 + 1] = v * 0.985; im.data[k * 4 + 2] = v * 0.96; im.data[k * 4 + 3] = 255;
    const hx = hgt[y * S + ((x + 1) % S)] - hgt[y * S + ((x - 1 + S) % S)];
    const hy = hgt[((y + 1) % S) * S + x] - hgt[((y - 1 + S) % S) * S + x];
    const nx = -hx * 2.2, ny = -hy * 2.2, l = Math.hypot(nx, ny, 1);
    nm.data[k * 4] = (nx / l * 0.5 + 0.5) * 255; nm.data[k * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; nm.data[k * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; nm.data[k * 4 + 3] = 255;
  }
  cMap.getContext('2d').putImageData(im, 0, 0);
  cNrm.getContext('2d').putImageData(nm, 0, 0);
  const map = new THREE.CanvasTexture(cMap), normal = new THREE.CanvasTexture(cNrm);
  for (const t of [map, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normal };
}

function bladeTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const rand = rng(5);
  for (let i = 0; i < 16; i++) {
    const x0 = 14 + rand() * 100, lean = (rand() - 0.5) * 60, top = 6 + rand() * 50, w = 2 + rand() * 3;
    const shade = 200 + rand() * 55;
    g.fillStyle = `rgb(${shade},${shade},${shade * 0.92})`;
    g.beginPath();
    g.moveTo(x0 - w, 128);
    g.quadraticCurveTo(x0 + lean * 0.3, (128 + top) / 2, x0 + lean, top);
    g.quadraticCurveTo(x0 + lean * 0.3 + w * 0.5, (128 + top) / 2, x0 + w, 128);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Copy every triangle with reversed winding but the SAME normals, so both faces of a card
// are lit like its front (DoubleSide would flip the back face's normal and turn it black).
function twoSided(g) {
  const idx = g.index.array, n = idx.length, out = new Array(n * 2);
  for (let i = 0; i < n; i += 3) {
    out[i] = idx[i]; out[i + 1] = idx[i + 1]; out[i + 2] = idx[i + 2];
    out[n + i] = idx[i]; out[n + i + 1] = idx[i + 2]; out[n + i + 2] = idx[i + 1];
  }
  g.setIndex(out);
  return g;
}

// Three crossed quads; normals point up so the tufts shade like the ground under them.
function tuftGeometry() {
  const pos = [], uv = [], nrm = [], idx = [];
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI / 3, cx = Math.cos(a) * 0.3, cz = Math.sin(a) * 0.3, b = pos.length / 3;
    pos.push(-cx, 0, -cz, cx, 0, cz, cx, 0.5, cz, -cx, 0.5, -cz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let i = 0; i < 4; i++) nrm.push(0, 1, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return twoSided(g);
}

// Three crossed squares centred on the origin, for leaf clusters.
function cardGeometry() {
  const pos = [], uv = [], nrm = [], idx = [];
  const axes = [[1, 0, 0, 0, 1, 0], [0, 0, 1, 0, 1, 0], [1, 0, 0, 0, 0, 1]];
  for (const [ax, ay, az, bx, by, bz] of axes) {
    const b = pos.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(ax * u + bx * v, ay * u + by * v, az * u + bz * v);
      uv.push((u + 1) / 2, (v + 1) / 2);
      nrm.push(ax * u * 0.5 + bx * v * 0.5, 0.7 + (ay * u + by * v) * 0.3, az * u * 0.5 + bz * v * 0.5);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return twoSided(g);
}

function leafTexture() {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rand = rng(99);
  for (let i = 0; i < 520; i++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * S * 0.44;
    const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
    const v = 150 + rand() * 105;
    g.fillStyle = `rgb(${v * 0.92},${v},${v * 0.85})`;
    g.save();
    g.translate(x, y);
    g.rotate(rand() * Math.PI * 2);
    g.beginPath();
    g.ellipse(0, 0, 3 + rand() * 4, 1.5 + rand() * 2, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function blobGeometry(seed, amt = 0.22) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + vnoise(x * 2.1 + seed, y * 2.1 + z * 1.7, seed) * amt;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

// Hazy ridgelines all round: tall to the south-west, lower east, flat over the bay.
function buildMountains() {
  const SEG = 256, RINGS = [2300, 3000, 3700, 4400, 5200, 6200];
  const pos = [], col = [], idx = [];
  for (let r = 0; r < RINGS.length; r++) for (let s = 0; s <= SEG; s++) {
    const a = s / SEG * Math.PI * 2;
    const x = Math.sin(a) * RINGS[r], z = Math.cos(a) * RINGS[r];
    // Direction weights: SW (x<0, z>0) tall, E medium, N (z<0) low.
    const sw = Math.max(0, (-Math.sin(a) + Math.cos(a)) / Math.SQRT2);
    const east = Math.max(0, Math.sin(a));
    const north = Math.max(0, -Math.cos(a));
    const amp = 120 + 620 * sw ** 1.5 + 300 * east - 200 * north ** 2;
    const ridge = 1 - Math.abs(vnoise(a * 9, r * 0.7, 61));
    const prof = [-12, 0.35, 0.8, 1, 0.85, 0.55][r];
    const h = r === 0 ? -12 : Math.max(-4, amp * prof * (0.55 + 0.45 * ridge + 0.25 * fbm(a * 22, r, 3, 62)));
    pos.push(x, h, z);
    const t = clamp(h / 700, 0, 1);
    col.push(srgb(lerp(0.52, 0.36, t)), srgb(lerp(0.5, 0.42, t)), srgb(lerp(0.36, 0.33, t)));
  }
  for (let r = 0; r < RINGS.length - 1; r++) for (let s = 0; s < SEG; s++) {
    const a = r * (SEG + 1) + s, b = a + SEG + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
}

function buildWater() {
  const g = new THREE.PlaneGeometry(14000, 7000);
  g.rotateX(-Math.PI / 2);
  g.translate(0, -1.6, -205 - 3500);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x51707a, roughness: 0.12, metalness: 0.1 }));
  m.receiveShadow = true;
  return m;
}

export { lerp, smooth, clamp };
