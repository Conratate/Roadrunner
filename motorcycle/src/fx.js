// Dust kicked up by the tyres, and tyre tracks left in the dirt.

import * as THREE from '../vendor/three.min.js';

export class Dust {
  constructor(scene, max = 500) {
    this.max = max;
    this.p = Array.from({ length: max }, () => ({ life: 0, age: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0, s1: 0, a: 0 }));
    this.next = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uColor: { value: new THREE.Color(0.78, 0.68, 0.54) }, uLight: { value: 1 } },
      vertexShader: `attribute float aSize; attribute float aAlpha; varying float vA; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale / max(0.1, -mv.z); vA = aAlpha; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uLight; varying float vA;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c,c)*4.0; if(d>1.0) discard;
        float a = (1.0-d); a *= a; float shade = 0.85 + 0.15*(0.5 - gl_PointCoord.y);
        gl_FragColor = vec4(uColor*shade*uLight, a*vA);
        #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, size, alpha) {
    const q = this.p[this.next];
    this.next = (this.next + 1) % this.max;
    q.x = x; q.y = y; q.z = z;
    q.vx = vx + (Math.random() - 0.5) * 1.2; q.vy = vy + Math.random() * 0.8; q.vz = vz + (Math.random() - 0.5) * 1.2;
    q.age = 0; q.life = 1.2 + Math.random() * 1.2;
    q.s0 = size * (0.5 + Math.random() * 0.5); q.s1 = size * (2.5 + Math.random() * 2);
    q.a = alpha;
  }

  update(dt, viewportH, fov) {
    this.mat.uniforms.uScale.value = viewportH / (2 * Math.tan((fov * Math.PI) / 360));
    for (let i = 0; i < this.max; i++) {
      const q = this.p[i];
      if (q.age >= q.life) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      q.age += dt;
      const k = Math.exp(-2.2 * dt);
      q.vx *= k; q.vz *= k; q.vy = q.vy * k + 0.25 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const t = q.age / q.life;
      this.pos[i * 3] = q.x; this.pos[i * 3 + 1] = q.y; this.pos[i * 3 + 2] = q.z;
      this.size[i] = q.s0 + (q.s1 - q.s0) * Math.sqrt(t);
      this.alpha[i] = q.a * (1 - t) * Math.min(1, q.age * 8);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
  }

  clear() { for (const q of this.p) q.age = q.life = 0; }
}

export class Tracks {
  constructor(scene, max = 2400) {
    this.max = max;
    this.pos = new Float32Array(max * 4 * 3);
    this.col = new Float32Array(max * 4 * 4);
    this.ages = new Float32Array(max);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) {
      const b = i * 4;
      idx.set([b, b + 2, b + 1, b + 1, b + 2, b + 3], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: 0x3b2d21, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.next = 0;
    this.pens = [null, null];
  }

  // Lay a segment from the pen's last point to here. `pen` is 0 (rear) or 1 (front).
  mark(pen, x, y, z, nx, ny, nz, dirx, dirz, width, strength) {
    const last = this.pens[pen];
    // Side vector = ground normal x travel direction.
    let sx = ny * dirz, sy = nz * dirx - nx * dirz, sz = -ny * dirx;
    const sl = Math.hypot(sx, sy, sz) || 1;
    sx = (sx / sl) * width * 0.5; sy = (sy / sl) * width * 0.5; sz = (sz / sl) * width * 0.5;
    const cur = { x: x + nx * 0.012, y: y + ny * 0.012, z: z + nz * 0.012, sx, sy, sz, a: strength };
    if (last && Math.hypot(cur.x - last.x, cur.z - last.z) < 0.25) return;
    if (last && Math.hypot(cur.x - last.x, cur.z - last.z) < 1.2) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      const p = this.pos, c = this.col, o = i * 12;
      p.set([last.x - last.sx, last.y - last.sy, last.z - last.sz, last.x + last.sx, last.y + last.sy, last.z + last.sz,
        cur.x - sx, cur.y - sy, cur.z - sz, cur.x + sx, cur.y + sy, cur.z + sz], o);
      c.set([1, 1, 1, last.a, 1, 1, 1, last.a, 1, 1, 1, cur.a, 1, 1, 1, cur.a], i * 16);
      this.mesh.geometry.attributes.position.needsUpdate = true;
      this.mesh.geometry.attributes.color.needsUpdate = true;
    }
    this.pens[pen] = cur;
  }

  lift(pen) { this.pens[pen] = null; }

  clear() {
    this.pos.fill(0); this.col.fill(0);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
    this.pens = [null, null];
  }
}
