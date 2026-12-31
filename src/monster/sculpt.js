// Organic geometry for the monster: spline-lofted tubes with sculpt displacement and
// UVs (scale density follows girth), chipped keratin plates, ridged horns/claws/teeth,
// and a builder that bakes everything into one skinned geometry per material.
import * as THREE from 'three';

// ---- 3D value noise (deterministic) ----
const h3 = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let r = 0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1;
    r += h3(xi + dx, yi + dy, zi + dz) * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return r * 2 - 1;
}
export const fbm3 = (x, y, z, o = 3) => { let a = 0, f = 1, w = 0.5; for (let i = 0; i < o; i++) { a += noise3(x * f, y * f, z * f) * w; f *= 2.03; w *= 0.5; } return a; };
export const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/**
 * Loft a tube along a spline.
 * stations: [{ p: Vector3, w, ht, hb, keel?, sq? }] (root/bind space)
 * opts: rings, seg, side (Vector3 lateral reference), uvAround (scale tiles around), disp(s, a, ctx) -> metres outward,
 *       capStart, capEnd
 * Returns { geo, ringS: Float32Array arc length per ring, L: total length, vRing: ring index per vertex }
 */
export function tube(stations, o) {
  const pts = stations.map((s) => s.p);
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const L = curve.getLength();
  const rings = o.rings, seg = o.seg, side = o.side || new THREE.Vector3(1, 0, 0);
  // arc position of each station
  const lens = curve.getLengths(400);
  const stS = stations.map((s, i) => {
    if (i === 0) return 0;
    if (i === stations.length - 1) return L;
    let best = 0, bd = Infinity;
    for (let k = 0; k <= 400; k++) { const d = curve.getPointAt(k / 400).distanceToSquared(s.p); if (d < bd) { bd = d; best = k; } }
    return (best / 400) * L;
  });
  const keys = ['w', 'ht', 'hb', 'keel', 'sq'];
  const param = (sArc, key) => {
    let i = 0;
    while (i < stations.length - 2 && stS[i + 1] < sArc) i++;
    const t = Math.min(1, Math.max(0, (sArc - stS[i]) / Math.max(1e-6, stS[i + 1] - stS[i])));
    const g = (j) => { const st = stations[Math.max(0, Math.min(stations.length - 1, j))]; return st[key] ?? (key === 'ht' || key === 'hb' ? st.h ?? st.w : key === 'sq' ? (o.sq ?? 1) : 0); };
    return cr(g(i - 1), g(i), g(i + 1), g(i + 2), t);
  };
  const nV = (rings + 1) * (seg + 1);
  const pos = new Float32Array(nV * 3), uv = new Float32Array(nV * 2), ringS = new Float32Array(rings + 1), vRing = new Uint16Array(nV);
  const P = new THREE.Vector3(), T = new THREE.Vector3(), X = new THREE.Vector3(), U = new THREE.Vector3();
  const ctx = { s: 0, a: 0, x: 0, y: 0, r: 0, P, X, U, T, L, w: 0 };
  let vi = 0;
  const avgCirc = (() => { let c = 0; for (let k = 0; k <= 20; k++) { const s = (k / 20) * L; c += Math.PI * (param(s, 'w') + (param(s, 'ht') + param(s, 'hb')) * 0.5); } return c / 21; })();
  const tileLen = avgCirc / (o.uvAround || 6);
  for (let r = 0; r <= rings; r++) {
    const u = r / rings, s = u * L;
    ringS[r] = s;
    curve.getPointAt(u, P); curve.getTangentAt(u, T);
    X.copy(side).addScaledVector(T, -side.dot(T)).normalize();
    U.crossVectors(T, X).normalize();
    const w = Math.max(0.002, param(s, 'w')), ht = Math.max(0.002, param(s, 'ht')), hb = Math.max(0.002, param(s, 'hb')), keel = param(s, 'keel'), sq = param(s, 'sq') || 1;
    ctx.s = s; ctx.w = w;
    for (let a = 0; a <= seg; a++) {
      const th = (a / seg) * Math.PI * 2; // 0 = belly, PI = back
      const sn = Math.sin(th), cs = -Math.cos(th);
      let x = Math.sign(sn) * Math.pow(Math.abs(sn), sq) * w;
      let y = Math.sign(cs) * Math.pow(Math.abs(cs), sq) * (cs > 0 ? ht : hb);
      if (cs > 0) y += keel * Math.pow(cs, 14);
      ctx.a = th; ctx.x = x; ctx.y = y; ctx.r = Math.hypot(x, y);
      const d = o.disp ? o.disp(ctx) : 0;
      const rl = Math.max(1e-6, ctx.r);
      x += (x / rl) * d; y += (y / rl) * d;
      pos[vi * 3] = P.x + X.x * x + U.x * y; pos[vi * 3 + 1] = P.y + X.y * x + U.y * y; pos[vi * 3 + 2] = P.z + X.z * x + U.z * y;
      uv[vi * 2] = (a / seg) * (o.uvAround || 6); uv[vi * 2 + 1] = s / tileLen;
      vRing[vi] = r;
      vi++;
    }
  }
  const idx = [];
  for (let r = 0; r < rings; r++) for (let a = 0; a < seg; a++) {
    const i0 = r * (seg + 1) + a, i1 = i0 + 1, i2 = i0 + seg + 1, i3 = i2 + 1;
    idx.push(i0, i1, i2, i1, i3, i2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  fixWrap(geo, rings, seg);
  // flip winding if normals point inward (depends on side/tangent handedness)
  const n = geo.attributes.normal;
  const mid = Math.floor(rings / 2) * (seg + 1) + Math.floor(seg / 2);
  curve.getPointAt(0.5, P);
  const out = new THREE.Vector3(pos[mid * 3] - P.x, pos[mid * 3 + 1] - P.y, pos[mid * 3 + 2] - P.z);
  if (out.dot(new THREE.Vector3(n.getX(mid), n.getY(mid), n.getZ(mid))) < 0) {
    const ia = geo.index.array;
    for (let i = 0; i < ia.length; i += 3) { const t = ia[i + 1]; ia[i + 1] = ia[i + 2]; ia[i + 2] = t; }
    geo.computeVertexNormals(); fixWrap(geo, rings, seg);
  }
  let vR = vRing;
  if (o.capEnd || o.capStart) {
    addCaps(geo, rings, seg, o.capStart, o.capEnd);
    // cap vertices take the ring index of the ring they close (so skin weights stay correct)
    vR = new Uint16Array(geo.attributes.position.count);
    vR.set(vRing);
    let k = vRing.length;
    const per = seg + 2;
    if (o.capStart) { vR.fill(0, k, k + per); k += per; }
    if (o.capEnd) vR.fill(rings, k, k + per);
  }
  return { geo, ringS, L, vRing: vR, curve };
}
function fixWrap(geo, rings, seg) {
  const n = geo.attributes.normal;
  for (let r = 0; r <= rings; r++) {
    const a = r * (seg + 1), b = a + seg;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
}
function addCaps(geo, rings, seg, start, end) {
  // rebuild as non-shared fan caps appended (small)
  const p = geo.attributes.position, u = geo.attributes.uv, nrm = geo.attributes.normal;
  const P = Array.from(p.array), UV = Array.from(u.array), N = Array.from(nrm.array), I = Array.from(geo.index.array);
  const cap = (r, flip) => {
    let cx = 0, cy = 0, cz = 0;
    for (let a = 0; a < seg; a++) { const i = r * (seg + 1) + a; cx += p.getX(i); cy += p.getY(i); cz += p.getZ(i); }
    cx /= seg; cy /= seg; cz /= seg;
    // normal from the ring plane
    const i0 = r * (seg + 1), i1 = i0 + Math.floor(seg / 4);
    const a = new THREE.Vector3(p.getX(i0) - cx, p.getY(i0) - cy, p.getZ(i0) - cz), b = new THREE.Vector3(p.getX(i1) - cx, p.getY(i1) - cy, p.getZ(i1) - cz);
    const nn = new THREE.Vector3().crossVectors(a, b).normalize();
    const r2 = r === 0 ? 1 : rings - 1, i2 = r2 * (seg + 1);
    const toIn = new THREE.Vector3(p.getX(i2) - cx, p.getY(i2) - cy, p.getZ(i2) - cz);
    if (nn.dot(toIn) > 0) nn.negate();
    const base = P.length / 3;
    P.push(cx + nn.x * 0.02, cy + nn.y * 0.02, cz + nn.z * 0.02); UV.push(0.5, 0.5); N.push(nn.x, nn.y, nn.z);
    for (let k = 0; k <= seg; k++) { const i = r * (seg + 1) + k; P.push(p.getX(i), p.getY(i), p.getZ(i)); UV.push(0.5 + Math.cos(k / seg * 6.283) * 0.5, 0.5 + Math.sin(k / seg * 6.283) * 0.5); N.push(nn.x, nn.y, nn.z); }
    for (let k = 0; k < seg; k++) {
      const A = base + 1 + k, B = base + 2 + k;
      // orient by normal
      const va = new THREE.Vector3(P[A * 3] - P[base * 3], P[A * 3 + 1] - P[base * 3 + 1], P[A * 3 + 2] - P[base * 3 + 2]);
      const vb = new THREE.Vector3(P[B * 3] - P[base * 3], P[B * 3 + 1] - P[base * 3 + 1], P[B * 3 + 2] - P[base * 3 + 2]);
      if (new THREE.Vector3().crossVectors(va, vb).dot(nn) >= 0) I.push(base, A, B); else I.push(base, B, A);
    }
  };
  if (start) cap(0); if (end) cap(rings);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setIndex(I);
}

// Curved, tapering horn/claw/tooth along +Z (base at origin), bending toward +Y.
// rings: growth-ring grooves; flutes: longitudinal ridges; broken: 0..1 fraction kept (jagged top).
export function hornGeo(len, r0, { rings = 14, seg = 10, curve = 0.3, side = 0, ridges = 1, flutes = 0, flat = 1, broken = 0, seed = 1, tipR = 0.004 } = {}) {
  const keep = broken > 0 ? broken : 1;
  const nR = Math.max(3, Math.round(rings * keep));
  const pos = [], uv = [], idx = [];
  const at = (t) => [side * len * t * t, curve * len * t * t, t * len];
  for (let r = 0; r <= nR; r++) {
    const t = (r / nR) * keep;
    const c = at(t), c2 = at(Math.min(1, t + 0.01)), c1 = at(Math.max(0, t - 0.01));
    const T = new THREE.Vector3(c2[0] - c1[0], c2[1] - c1[1], c2[2] - c1[2]).normalize();
    const X = new THREE.Vector3(1, 0, 0).addScaledVector(T, -T.x).normalize(), U = new THREE.Vector3().crossVectors(T, X);
    let rad = Math.max(tipR, r0 * Math.pow(1 - t, 0.85));
    rad *= 1 - ridges * 0.05 * Math.pow(Math.max(0, Math.sin(t * len * 42 + seed)), 6);
    for (let a = 0; a <= seg; a++) {
      const th = (a / seg) * Math.PI * 2;
      let rr = rad * (1 + flutes * 0.06 * Math.cos(th * 5 + seed));
      let tz = 0;
      if (broken > 0 && r === nR) { tz = (h3(a % seg, seed, 3) - 0.5) * r0 * 0.9; rr *= 0.8 + h3(a % seg, seed, 5) * 0.25; }
      const x = Math.cos(th) * rr * flat, y = Math.sin(th) * rr;
      pos.push(c[0] + X.x * x + U.x * y + T.x * tz, c[1] + X.y * x + U.y * y + T.y * tz, c[2] + X.z * x + U.z * y + T.z * tz);
      uv.push(a / seg, t * len * 2.2);
    }
  }
  for (let r = 0; r < nR; r++) for (let a = 0; a < seg; a++) {
    const i0 = r * (seg + 1) + a, i1 = i0 + 1, i2 = i0 + seg + 1, i3 = i2 + 1;
    idx.push(i0, i2, i1, i1, i2, i3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  fixWrap(g, nR, seg);
  if (broken > 0) addCaps(g, nR, seg, false, true);
  return g;
}

// Dorsal fin plate: base along Z (-len/2..len/2) at y=0, apex swept back, thickness th, chipped edges.
export function finGeo(len, height, th, { sweep = 0.4, nI = 10, nJ = 7, chip = 0.06, seed = 1 } = {}) {
  const pos = [], uv = [], idx = [];
  const apex = [-sweep * len, height];
  for (const sd of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= nJ; j++) for (let i = 0; i <= nI; i++) {
      const u = i / nI, v = j / nJ;
      const bz = (u - 0.5) * len;
      let z = bz + (apex[0] - bz) * Math.pow(v, 0.9), y = apex[1] * v;
      // concave trailing edge, convex leading edge
      y *= 1 - 0.18 * Math.sin(Math.PI * u) * (1 - v);
      const edge = Math.min(u, 1 - u, 1 - v) ;
      const ch = (i === 0 || i === nI || j === nJ) ? (h3(i, j, seed) - 0.6) * chip * len : 0;
      z += ch * 0.6; y += ch;
      const t = th * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.05)), 0.6) * (1 - v * 0.85) * (0.15 + 0.85 * Math.min(1, edge * 6));
      pos.push(sd * t * 0.5, y, z);
      uv.push(u * len * 1.5, v * height * 1.5);
    }
    for (let j = 0; j < nJ; j++) for (let i = 0; i < nI; i++) {
      const a = base + j * (nI + 1) + i, b = a + 1, c = a + nI + 1, d = c + 1;
      if (sd > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Domed armour scute lying on +Y (oval len along Z, wid along X), chipped rim, central keel.
export function scuteGeo(len, wid, h, { nR = 5, nA = 14, chip = 0.08, keel = 0.3, seed = 1 } = {}) {
  const pos = [0, h, 0], uv = [0.5, 0.5], idx = [];
  for (let r = 1; r <= nR; r++) for (let a = 0; a < nA; a++) {
    const t = r / nR, th = (a / nA) * Math.PI * 2;
    let rr = t * (1 + (r === nR ? (h3(a, seed, 7) - 0.5) * chip * 2 : 0));
    const x = Math.sin(th) * rr * wid * 0.5, z = Math.cos(th) * rr * len * 0.5;
    const y = h * (1 - t * t) * (1 + keel * Math.pow(Math.abs(Math.cos(th)), 4) * (1 - t)) - (r === nR ? h * 0.25 : 0);
    pos.push(x, y, z); uv.push(0.5 + Math.sin(th) * t * 0.5 * wid, 0.5 + Math.cos(th) * t * 0.5 * len);
  }
  for (let a = 0; a < nA; a++) idx.push(0, 1 + a, 1 + ((a + 1) % nA));
  for (let r = 1; r < nR; r++) for (let a = 0; a < nA; a++) {
    const i0 = 1 + (r - 1) * nA + a, i1 = 1 + (r - 1) * nA + ((a + 1) % nA), i2 = i0 + nA, i3 = i1 + nA;
    idx.push(i0, i2, i1, i1, i2, i3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Matrix mapping local +Z to dir (local +Y toward up) at (x,y,z) with scale.
const _e = new THREE.Vector3(), _o = new THREE.Vector3(), _u = new THREE.Vector3();
export function aimM(x, y, z, dir, up = [0, 1, 0], s = 1) {
  const m = new THREE.Matrix4();
  _e.set(dir[0], dir[1], dir[2]).normalize(); _u.set(up[0], up[1], up[2]).normalize();
  if (Math.abs(_e.dot(_u)) > 0.999) _u.set(1, 0, 0);
  m.lookAt(_e, _o.set(0, 0, 0), _u);
  if (s !== 1) m.scale(typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
  m.setPosition(x, y, z);
  return m;
}
export const eulerM = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));

// ---- Skinned geometry builder ----
const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Color(), _pl = new THREE.Vector3();
export class Builder {
  constructor() { this.P = []; this.N = []; this.UV = []; this.C = []; this.R = []; this.SI = []; this.SW = []; this.I = []; this.tag = []; }
  get count() { return this.P.length / 3; }
  // geo: BufferGeometry (with uv preferably). m: Matrix4 piece->root(bind). weights: (pRoot, i) => [[bone, w], ...] or single [[bone,1]].
  // paint(pRoot, nRoot, outColor, pLocal) ; rough: number or (pRoot, pLocal) => number ; uvS: uv scale
  add(geo, m, weights, paint, rough = 1, uvS = 1, tag = 0) {
    const g = geo.index ? geo : (() => { const c = geo.clone(); c.setIndex([...Array(geo.attributes.position.count).keys()]); return c; })();
    if (!g.attributes.normal) g.computeVertexNormals();
    const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const base = this.count;
    const fixedW = Array.isArray(weights) ? weights : null;
    for (let i = 0; i < pa.count; i++) {
      _pl.fromBufferAttribute(pa, i);
      _p.copy(_pl).applyMatrix4(m);
      _n.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
      this.P.push(_p.x, _p.y, _p.z); this.N.push(_n.x, _n.y, _n.z);
      if (ua) this.UV.push(ua.getX(i) * uvS, ua.getY(i) * uvS); else this.UV.push(0, 0);
      paint(_p, _n, _c, _pl, i);
      this.C.push(_c.r, _c.g, _c.b);
      this.R.push(typeof rough === 'function' ? rough(_p, _pl, i) : rough);
      const w = fixedW || weights(_p, i);
      const si = [0, 0, 0, 0], sw = [0, 0, 0, 0];
      let tot = 0;
      for (let k = 0; k < Math.min(4, w.length); k++) { si[k] = w[k][0]; sw[k] = w[k][1]; tot += w[k][1]; }
      for (let k = 0; k < 4; k++) sw[k] /= tot || 1;
      this.SI.push(...si); this.SW.push(...sw);
      this.tag.push(tag);
    }
    const ia = g.index.array;
    for (let i = 0; i < ia.length; i++) this.I.push(ia[i] + base);
  }
  build(filterTri) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.UV, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('aRough', new THREE.Float32BufferAttribute(this.R, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.SW, 4));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    g.computeBoundingSphere();
    return g;
  }
  // Static (unskinned) sub-geometry of all triangles whose vertices are dominated by `bones`,
  // transformed by `toLocal` (bind root space -> target local space).
  extract(bones, toLocal) {
    const keep = new Int32Array(this.count).fill(-1);
    const dom = (i) => { let b = this.SI[i * 4], w = this.SW[i * 4]; for (let k = 1; k < 4; k++) if (this.SW[i * 4 + k] > w) { w = this.SW[i * 4 + k]; b = this.SI[i * 4 + k]; } return b; };
    const ok = new Uint8Array(this.count);
    for (let i = 0; i < this.count; i++) ok[i] = bones.includes(dom(i)) ? 1 : 0;
    const P = [], N = [], UV = [], C = [], R = [], I = [];
    const nm = new THREE.Matrix3().getNormalMatrix(toLocal);
    const map = (i) => {
      if (keep[i] >= 0) return keep[i];
      keep[i] = P.length / 3;
      _p.set(this.P[i * 3], this.P[i * 3 + 1], this.P[i * 3 + 2]).applyMatrix4(toLocal);
      _n.set(this.N[i * 3], this.N[i * 3 + 1], this.N[i * 3 + 2]).applyMatrix3(nm).normalize();
      P.push(_p.x, _p.y, _p.z); N.push(_n.x, _n.y, _n.z); UV.push(this.UV[i * 2], this.UV[i * 2 + 1]); C.push(this.C[i * 3], this.C[i * 3 + 1], this.C[i * 3 + 2]); R.push(this.R[i]);
      return keep[i];
    };
    for (let t = 0; t < this.I.length; t += 3) {
      const a = this.I[t], b = this.I[t + 1], c = this.I[t + 2];
      if (ok[a] && ok[b] && ok[c]) I.push(map(a), map(b), map(c));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('aRough', new THREE.Float32BufferAttribute(R, 1));
    g.setIndex(I);
    return g;
  }
}

// Spine/limb skin weights: bones[i] owns the arc between boundaries[i-1] and boundaries[i];
// blends linearly to the neighbour within +-bw of each boundary.
export function chainWeights(bones, boundaries, bw) {
  return (s) => {
    let i = 0;
    while (i < boundaries.length && s > boundaries[i]) i++;
    // nearest boundary
    let res = [[bones[i], 1]];
    if (i > 0 && s - boundaries[i - 1] < bw) { const t = 0.5 + (s - boundaries[i - 1]) / (2 * bw); res = [[bones[i], t], [bones[i - 1], 1 - t]]; }
    else if (i < boundaries.length && boundaries[i] - s < bw) { const t = 0.5 + (boundaries[i] - s) / (2 * bw); res = [[bones[i], t], [bones[i + 1], 1 - t]]; }
    return res;
  };
}
