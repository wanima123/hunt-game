// Procedural geometry helpers for the monster: lofted tapered bodies, horns,
// blade plates, vertex-colour painting and a small static merge (per joint).
import * as THREE from 'three';

const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Color();

// Loft a closed tube along +Z through a list of rings.
// ring: { z, w, h | ht/hb, x, y, keel, sq }  sq>1 = angular (diamond), <1 = boxy.
export function loft(rings, { seg = 10, sq = 1, caps = true } = {}) {
  const pos = [], idx = [];
  for (const r of rings) {
    const ht = r.ht ?? r.h, hb = r.hb ?? r.h, e = r.sq ?? sq, keel = r.keel || 0;
    const x0 = r.x || 0, y0 = r.y || 0;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
      const x = Math.sign(s) * Math.pow(Math.abs(s), e) * r.w;
      let y = Math.sign(c) * Math.pow(Math.abs(c), e) * (c > 0 ? ht : hb);
      if (c > 0) y += keel * Math.pow(c, 10);
      pos.push(x0 + x, y0 + y, r.z);
    }
  }
  const n = rings.length;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < seg; i++) {
    const a = j * seg + i, b = j * seg + ((i + 1) % seg), c = (j + 1) * seg + i, d = (j + 1) * seg + ((i + 1) % seg);
    idx.push(a, c, b, b, c, d);
  }
  if (caps) {
    const cap = (j, flip) => {
      const r = rings[j];
      if (r.w < 0.02) return;
      const ci = pos.length / 3;
      pos.push(r.x || 0, (r.y || 0) + ((r.ht ?? r.h) - (r.hb ?? r.h)) * 0.3, r.z + (flip ? 0.08 : -0.08) * r.w);
      for (let i = 0; i < seg; i++) {
        const a = j * seg + i, b = j * seg + ((i + 1) % seg);
        if (flip) idx.push(ci, b, a); else idx.push(ci, a, b);
      }
    };
    cap(0, false); cap(n - 1, true);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Tapered horn along +Z curving toward +Y (curve = tip rise / length).
export function horn(len, r0, { seg = 7, steps = 7, curve = 0.3, side = 0, sq = 1.2, flat = 1 } = {}) {
  const rings = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const w = i === steps ? 0.004 : r0 * Math.pow(1 - t, 0.85);
    rings.push({ z: t * len, w: w * flat, h: w, y: curve * len * t * t, x: side * len * t * t, sq });
  }
  return loft(rings, { seg, caps: true });
}

// Angular blade/plate: 4-sided pyramid, base on XZ plane, tip at +Y.
export function blade(height, length, thick) {
  const g = new THREE.ConeGeometry(1, 1, 4, 1);
  g.rotateY(Math.PI / 4);
  g.translate(0, 0.5, 0);
  g.scale(thick, height, length);
  return g;
}

// Low-poly ellipsoid.
export function ell(rx, ry, rz, ws = 9, hs = 6) {
  return new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz);
}

export const mat4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => {
  const m = new THREE.Matrix4();
  m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
  return m;
};

// ---- Palette & painters -------------------------------------------------
export const PAL = {
  back: new THREE.Color('#1d1b1b'), flank: new THREE.Color('#342b28'), rust: new THREE.Color('#7a3a22'), rustDark: new THREE.Color('#4a2a1e'),
  belly: new THREE.Color('#7d7062'), plate: new THREE.Color('#181514'), plateEdge: new THREE.Color('#7a3216'),
  bone: new THREE.Color('#ddd0b3'), boneDark: new THREE.Color('#5e4e3c'), claw: new THREE.Color('#cdbf9f'),
  mouth: new THREE.Color('#5c1412'), teeth: new THREE.Color('#efe6d2'), flesh: new THREE.Color('#8e2a22'),
  memb: new THREE.Color('#2e1a14'), membEdge: new THREE.Color('#583224'),
};
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };
const vnoise = (x, y, z) => {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let r = 0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1;
    r += hash(xi + dx, yi + dy, zi + dz) * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return r;
};

// Hide: charcoal back, rust tiger bands on the upper flanks, pale belly.
export function paintHide(p, n, out, { stripes = 1, bellyK = 1 } = {}) {
  const up = n.y;
  out.copy(PAL.belly).lerp(PAL.flank, sstep(-0.88 * bellyK, -0.35, up));
  // ventral scute bands
  if (up < -0.3) out.multiplyScalar(0.82 + 0.18 * sstep(-0.4, 0.4, Math.sin(p.z * 7.5 + p.y * 3)));
  out.lerp(PAL.back, sstep(0.25, 0.8, up));
  const band = sstep(0.55, 0.85, Math.sin(p.z * 2.1 + Math.abs(p.x) * 1.4 + vnoise(p.x * 2, p.y * 2, p.z * 2) * 1.6));
  const flankMask = sstep(-0.15, 0.25, up) * (1 - sstep(0.75, 0.95, up));
  out.lerp(PAL.rust, band * flankMask * 0.38 * stripes);
  out.lerp(PAL.rustDark, sstep(0.55, 0.8, vnoise(p.x * 0.9 + 7, p.y * 0.9, p.z * 0.9)) * 0.35); // weathered mottling
  const m = 0.86 + vnoise(p.x * 4.1, p.y * 4.1, p.z * 4.1) * 0.22 + hash(p.x, p.y, p.z) * 0.06;
  out.multiplyScalar(m);
}
export const solid = (col, jitter = 0.08) => (p, n, out) => {
  out.copy(col).multiplyScalar(1 - jitter + vnoise(p.x * 5, p.y * 5, p.z * 5) * jitter * 2);
};
// Gradient along local Z of the piece (horns: dark base -> bone tip).
export const grad = (a, b, z0, z1) => (p, n, out, pl) => {
  out.copy(a).lerp(b, sstep(z0, z1, pl.z));
  out.multiplyScalar(0.92 + vnoise(p.x * 6, p.y * 6, p.z * 6) * 0.16);
};
export const plateCol = (p, n, out, pl) => {
  out.copy(PAL.plate).lerp(PAL.plateEdge, sstep(0.25, 1.0, pl.y) * 0.85);
  out.multiplyScalar(0.9 + hash(p.x, p.y, p.z) * 0.2);
};

// ---- Bake pieces into one geometry -------------------------------------
// piece: { g: BufferGeometry, m: Matrix4 (piece -> joint), c: painter(pWorld, nWorld, out, pPiece) }
// jointWorld: rest world matrix of the joint (used only for painting).
export function bake(pieces, jointWorld) {
  const parts = [];
  let vCount = 0, iCount = 0;
  const nm = new THREE.Matrix3();
  for (const pc of pieces) {
    let g = pc.g.index ? pc.g : indexify(pc.g);
    if (!g.attributes.normal) g.computeVertexNormals();
    const src = g.attributes.position, srcN = g.attributes.normal;
    const pos = new Float32Array(src.count * 3), nor = new Float32Array(src.count * 3), col = new Float32Array(src.count * 3);
    const m = pc.m || new THREE.Matrix4();
    nm.getNormalMatrix(m);
    const wm = new THREE.Matrix4().multiplyMatrices(jointWorld, m);
    const wn = new THREE.Matrix3().getNormalMatrix(wm);
    const pl = new THREE.Vector3();
    for (let i = 0; i < src.count; i++) {
      pl.fromBufferAttribute(src, i);
      _p.copy(pl).applyMatrix4(m); pos[i * 3] = _p.x; pos[i * 3 + 1] = _p.y; pos[i * 3 + 2] = _p.z;
      _n.fromBufferAttribute(srcN, i).applyMatrix3(nm).normalize(); nor[i * 3] = _n.x; nor[i * 3 + 1] = _n.y; nor[i * 3 + 2] = _n.z;
      _p.copy(pl).applyMatrix4(wm);
      _n.fromBufferAttribute(srcN, i).applyMatrix3(wn).normalize();
      (pc.c || solid(PAL.flank))(_p, _n, _c, pl);
      col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
    }
    parts.push({ pos, nor, col, idx: g.index.array, count: src.count });
    vCount += src.count; iCount += g.index.count;
  }
  const P = new Float32Array(vCount * 3), N = new Float32Array(vCount * 3), C = new Float32Array(vCount * 3);
  const I = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  let vo = 0, io = 0;
  for (const pt of parts) {
    P.set(pt.pos, vo * 3); N.set(pt.nor, vo * 3); C.set(pt.col, vo * 3);
    for (let i = 0; i < pt.idx.length; i++) I[io + i] = pt.idx[i] + vo;
    vo += pt.count; io += pt.idx.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  out.setIndex(new THREE.BufferAttribute(I, 1));
  out.computeBoundingSphere();
  return out;
}

function indexify(g) {
  const n = g.attributes.position.count;
  const idx = new Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  const o = g.clone();
  o.setIndex(idx);
  return o;
}

// Matrix mapping local +Z to `dir` (and local +Y roughly to `up`), at (x,y,z), scale s.
const _e = new THREE.Vector3(), _t = new THREE.Vector3(0, 0, 0), _u = new THREE.Vector3();
export function aim(x, y, z, dir, up = [0, 1, 0], s = 1) {
  const m = new THREE.Matrix4();
  _e.set(dir[0], dir[1], dir[2]).normalize();
  _u.set(up[0], up[1], up[2]);
  if (Math.abs(_e.dot(_u.clone().normalize())) > 0.999) _u.set(1, 0, 0);
  m.lookAt(_e, _t, _u);
  if (s !== 1) m.scale(typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
  m.setPosition(x, y, z);
  return m;
}
