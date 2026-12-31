// Visual effects: hit sparks, dust, slash trail ribbon, damage numbers.
import * as THREE from 'three';

const _v = new THREE.Vector3();

export class Particles {
  constructor(scene, max = 1500) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.baseSize = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.n = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      uniforms: { scale: { value: innerHeight * 0.5 } },
      vertexShader: `attribute float size; varying vec3 vC; uniform float scale;
        void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(d)); gl_FragColor = vec4(vC * a, a); }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.mat = mat;
  }
  spawn(p, v, color, size, life, grav = 9, drag = 1.5) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.baseSize[i] = size; this.size[i] = size;
    this.life[i] = this.maxLife[i] = life;
    this.grav[i] = grav; this.drag[i] = drag;
  }
  burst(p, n, opts) {
    const { color, speed = 8, size = 0.12, life = 0.4, up = 2, grav = 9, spread = 1, dir = null } = opts;
    for (let i = 0; i < n; i++) {
      _v.set(Math.random() - 0.5, Math.random() - 0.5 + up * 0.15, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      if (dir) _v.addScaledVector(dir, speed * 0.6).multiplyScalar(spread);
      this.spawn(p, _v, color, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.8), grav);
    }
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const j = --this.n;
        if (i !== j) {
          for (let a = 0; a < 3; a++) { this.pos[i * 3 + a] = this.pos[j * 3 + a]; this.vel[i * 3 + a] = this.vel[j * 3 + a]; this.col[i * 3 + a] = this.col[j * 3 + a]; }
          this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j]; this.baseSize[i] = this.baseSize[j]; this.grav[i] = this.grav[j]; this.drag[i] = this.drag[j];
        }
        continue;
      }
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 2] *= d; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.size[i] = this.baseSize[i] * (0.3 + 0.7 * t);
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
  }
  resize() { this.mat.uniforms.scale.value = innerHeight * 0.5; }
}

// Ribbon trail between blade base and tip, fading over time.
export class Trail {
  constructor(scene, segs = 18) {
    this.segs = segs;
    this.base = []; this.tip = []; this.age = [];
    const g = new THREE.BufferGeometry();
    this.posArr = new Float32Array(segs * 2 * 3);
    this.alphaArr = new Float32Array(segs * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alphaArr, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < segs - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { color: { value: new THREE.Color('#fff4e0') } },
      vertexShader: `attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 color; varying float vA; void main(){ gl_FragColor = vec4(color * vA, vA); }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  push(b, t, active, color) {
    if (color) this.mat.uniforms.color.value.set(color);
    if (active) { this.base.unshift(b.clone()); this.tip.unshift(t.clone()); this.age.unshift(0); }
    for (let i = 0; i < this.age.length; i++) this.age[i] += 1;
    while (this.age.length > this.segs || (this.age.length && this.age[this.age.length - 1] > 10)) { this.base.pop(); this.tip.pop(); this.age.pop(); }
    const n = this.age.length;
    for (let i = 0; i < this.segs; i++) {
      const j = Math.min(i, n - 1);
      if (n === 0) { this.alphaArr[i * 2] = this.alphaArr[i * 2 + 1] = 0; continue; }
      const b2 = this.base[j], t2 = this.tip[j];
      this.posArr.set([b2.x, b2.y, b2.z], i * 6);
      this.posArr.set([t2.x, t2.y, t2.z], i * 6 + 3);
      const a = i < n ? Math.max(0, 1 - this.age[j] / 10) * (1 - i / this.segs) : 0;
      this.alphaArr[i * 2] = a * 0.15; this.alphaArr[i * 2 + 1] = a * 0.85;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
  }
}

// Floating damage numbers (DOM).
export class DamageNumbers {
  constructor(container, camera) {
    this.container = container; this.camera = camera; this.items = [];
  }
  add(p, value, opts = {}) {
    const el = document.createElement('div');
    el.className = 'dmg' + (opts.weak ? ' weak' : '') + (opts.big ? ' big' : '');
    el.textContent = typeof value === 'string' ? value : Math.round(value);
    this.container.appendChild(el);
    this.items.push({ el, p: p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.3, (Math.random() - 0.5) * 0.6)), t: 0 });
  }
  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      it.p.y += dt * 0.8;
      _v.copy(it.p).project(this.camera);
      const x = (_v.x * 0.5 + 0.5) * innerWidth, y = (-_v.y * 0.5 + 0.5) * innerHeight;
      const a = it.t < 0.1 ? it.t / 0.1 : Math.max(0, 1 - (it.t - 0.6) / 0.4);
      const s = it.t < 0.08 ? 1.5 - it.t * 6 : 1;
      it.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s})`;
      it.el.style.opacity = _v.z < 1 ? a : 0;
      if (it.t > 1) { it.el.remove(); this.items.splice(i, 1); }
    }
  }
}
