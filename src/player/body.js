// Hunter body: procedural armoured hunter, three armour looks (tier 1 leather ranger,
// tier 2 iron lamellar, tier 3 wyvern shell). All body pieces are merged into ONE skinned
// mesh per material kind (soft / hard / metal, vertex coloured), each vertex rigidly bound
// to a rig joint (cloth flaps get two-bone blended weights). The skeleton offsets match the
// original rig exactly, so every animation clip and hit reach is unchanged.
import * as THREE from 'three';
import { Rig } from '../core/rig.js';
import { getHunterMats, UV_DENSITY, detectQuality } from './tex.js';

const TAU = Math.PI * 2;
const V3 = THREE.Vector3;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// Level-of-detail segment multiplier (set per build from the quality).
let LODM = 1;
export const setLOD = (q) => { LODM = q === 'low' ? 0.85 : q === 'high' ? 1.7 : 1.15; return LODM; };
const sg = (n, min = 3) => Math.max(min, Math.round(n * LODM));

// ---------------------------------------------------------------------------
// Geometry helpers (all return indexed or non-indexed BufferGeometry with normals)
// ---------------------------------------------------------------------------
export const G = {
  lathe(pts, seg = 12, phi0 = 0, phiLen = TAU) {
    return new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), sg(seg), phi0, phiLen);
  },
  // Closed ring with thickness: profile [[r, y], ...] top→bottom outer surface, inset by t.
  ring(pts, t, seg = 12, phi0 = 0, phiLen = TAU) {
    const outer = pts.map((p) => [p[0], p[1]]);
    const inner = pts.slice().reverse().map((p) => [Math.max(0.001, p[0] - t), p[1]]);
    return G.lathe([...outer, ...inner, outer[0]], seg, phi0, phiLen);
  },
  deform(g, fn) {
    const p = g.attributes.position, v = new V3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v, i); p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals();
    return g;
  },
  // Plate: box w×h×t, tapered (bot/top width scale), bent around Y (R) and X (Rv), convex toward +Z.
  // The outer face is chamfered toward the edges (thickness reads, edges catch light).
  plate(w, h, t, o = {}) {
    const g = new THREE.BoxGeometry(w, h, t, sg(o.sx ?? 6, 1), sg(o.sy ?? 4, 1), 1);
    const bw = Math.min(w, h) * 0.2;
    return G.deform(g, (v) => {
      const ty = (v.y + h / 2) / h;
      if (o.bevel !== false && v.z > 0) { const e = Math.min(w / 2 - Math.abs(v.x), h / 2 - Math.abs(v.y)); v.z = (t / 2) * (0.3 + 0.7 * Math.sqrt(clamp(e / bw, 0, 1))); }
      v.x *= lerp(o.bot ?? 1, o.top ?? 1, ty);
      if (o.round) { const ex = Math.abs(v.x) / (w / 2); if (ty < 0.5) v.y += o.round * ex * ex * h * (0.5 - ty) * 2; }
      if (o.R) { const a = v.x / o.R, r = o.R + v.z; v.x = Math.sin(a) * r; v.z = Math.cos(a) * r - o.R; }
      if (o.Rv) { const a = v.y / o.Rv, r = o.Rv + v.z; v.y = Math.sin(a) * r; v.z = Math.cos(a) * r - o.Rv; }
      if (o.fn) o.fn(v, ty);
    });
  },
  box(w, h, d, bevel = 0) {
    if (!bevel) return new THREE.BoxGeometry(w, h, d);
    const s = new THREE.Shape(), x = w / 2 - bevel, y = h / 2 - bevel;
    s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.lineTo(-x, -y);
    const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 });
    g.translate(0, 0, -(d - bevel * 2) / 2);
    g.computeVertexNormals();
    return g;
  },
  sphere(r, ws = 10, hs = 8, t0 = 0, tl = Math.PI, p0 = 0, pl = TAU) { return new THREE.SphereGeometry(r, sg(ws), sg(hs, 2), p0, pl, t0, tl); },
  // Tapered horn/spike along a curve: c(t) -> V3, radius r0 at the base.
  horn(c, r0, seg = 7, sides = 6, tipR = 0.08) {
    seg = sg(seg, 2); sides = sg(sides, 4);
    const pos = [], idx = [];
    const p = new V3(), q = new V3(), tng = new V3(), n = new V3(), b = new V3(), up = new V3(0, 0, 1);
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      c(t, p); c(Math.min(1, t + 0.01), q);
      if (i === seg) { c(t - 0.01, q); tng.subVectors(p, q); } else tng.subVectors(q, p);
      tng.normalize();
      n.crossVectors(tng, Math.abs(tng.z) > 0.9 ? new V3(1, 0, 0) : up).normalize();
      b.crossVectors(tng, n);
      const r = r0 * lerp(1, tipR, Math.pow(t, 0.9));
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * TAU;
        pos.push(p.x + (n.x * Math.cos(a) + b.x * Math.sin(a)) * r, p.y + (n.y * Math.cos(a) + b.y * Math.sin(a)) * r, p.z + (n.z * Math.cos(a) + b.z * Math.sin(a)) * r);
      }
    }
    for (let i = 0; i < seg; i++) for (let s = 0; s < sides; s++) {
      const a = i * sides + s, bb = i * sides + ((s + 1) % sides), c2 = a + sides, d = bb + sides;
      idx.push(a, c2, bb, bb, c2, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  },
  // Shaggy fur: a torus/ellipsoid with hashed radial spikes.
  fur(r, tube, o = {}) {
    const g = o.sphere ? new THREE.SphereGeometry(r, 12, 8) : new THREE.TorusGeometry(r, tube, 6, 18);
    const h = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    const p = g.attributes.position, v = new V3(), c = new V3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      if (o.sphere) c.set(0, 0, 0); else c.set(v.x, v.y, 0).setLength(r);
      const d = v.clone().sub(c), k = 1 + (h(Math.round(v.x * 997) + Math.round(v.y * 991) * 7 + Math.round(v.z * 983) * 13) - 0.3) * (o.shag ?? 0.7);
      v.copy(c).addScaledVector(d, k);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  },
};

const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, order = 'XYZ') =>
  new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, order)), new V3(sx, sy, sz));

// ---------------------------------------------------------------------------
// Part collector → merged meshes. kind: 'soft' | 'hard' | 'metal'
// ---------------------------------------------------------------------------
export class Parts {
  constructor() { this.list = []; }
  // opts: { keepUV } — keep the geometry's own UVs (cards, eyes) instead of box projection.
  add(geo, kind, color, m, bone = null, blend = null, opts = null) { this.list.push({ geo, kind, color: new THREE.Color(color), m, bone, blend, opts }); return this; }
  kinds() { return [...new Set(this.list.map((p) => p.kind))]; }
  // Merge into one non-indexed geometry per kind (position, normal, uv, color [+ skin attrs]).
  // UVs: per-triangle box projection in the piece's local space (metres × UV_DENSITY[kind]).
  // skin: { boneIndex(bone), restOf(bone), dirt? } — dirt darkens the vertex colour toward the ground.
  merge(kind, skin) {
    const pos = [], nor = [], col = [], uvs = [], si = [], sw = [];
    const v = new V3(), nm = new THREE.Matrix3(), m = new THREE.Matrix4();
    const a = new V3(), b = new V3(), c = new V3(), e1 = new V3(), e2 = new V3(), fn = new V3();
    const D = UV_DENSITY[kind] || 3;
    let tris = 0;
    for (const p of this.list) {
      if (p.kind !== kind) continue;
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
      if (!g.attributes.normal) g.computeVertexNormals();
      m.copy(p.m || new THREE.Matrix4());
      if (skin && p.bone) m.premultiply(skin.restOf(p.bone));
      nm.getNormalMatrix(m);
      const P = g.attributes.position, N = g.attributes.normal, UV = g.attributes.uv, VC = g.attributes.color;
      const keepUV = p.opts && p.opts.keepUV && UV;
      const b0 = skin && p.bone ? skin.boneIndex(p.bone) : 0;
      const b1 = skin && p.blend ? skin.boneIndex(p.blend.bone) : b0;
      // per-piece UV offset so neighbouring pieces don't repeat the same texels
      const ox = (p.color.r * 13.7 + p.color.g * 7.1 + this.list.indexOf(p) * 0.618) % 1, oy = (p.color.b * 11.3 + this.list.indexOf(p) * 0.382) % 1;
      for (let i = 0; i < P.count; i++) {
        if (!keepUV && i % 3 === 0) {
          a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2);
          fn.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
          const ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z);
          for (const q of [a, b, c]) {
            if (ax >= ay && ax >= az) uvs.push(q.z * D + ox, q.y * D + oy);
            else if (ay >= az) uvs.push(q.x * D + ox, q.z * D + oy);
            else uvs.push(q.x * D + ox, q.y * D + oy);
          }
        } else if (keepUV) uvs.push(UV.getX(i), UV.getY(i));
        v.fromBufferAttribute(P, i).applyMatrix4(m);
        pos.push(v.x, v.y, v.z);
        let dirt = 1;
        if (skin) {
          let w1 = 0;
          if (p.blend) w1 = clamp((p.blend.y0 - v.y) / p.blend.w + 0.5, 0, 1); // below y0 → second bone
          w1 = w1 * w1 * (3 - 2 * w1);
          si.push(b0, b1, 0, 0); sw.push(1 - w1, w1, 0, 0);
          if (skin.dirt && v.y < 0.62) dirt = lerp(0.66, 1, clamp((v.y - 0.02) / 0.6, 0, 1));
        }
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
        nor.push(v.x, v.y, v.z);
        const vr = VC ? VC.getX(i) : 1, vg = VC ? VC.getY(i) : 1, vb = VC ? VC.getZ(i) : 1;
        col.push(p.color.r * vr * dirt, p.color.g * vg * dirt, p.color.b * vb * dirt);
      }
      tris += P.count / 3;
    }
    if (!pos.length) return null;
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    if (skin) {
      out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    }
    out.computeBoundingSphere();
    out.userData.tris = tris;
    return out;
  }
  // Static meshes (weapons): one Mesh per surface kind, added to `parent`.
  build(parent, mats) {
    const out = {};
    for (const kind of this.kinds()) {
      const g = this.merge(kind, null);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, mats[kind] || mats.leather || mats.soft);
      mesh.castShadow = kind !== 'eye'; mesh.receiveShadow = true;
      parent.add(mesh);
      out[kind] = mesh;
    }
    return out;
  }
}

// Shared per-surface materials (textured when a renderer is available).
export function makeMats(quality) { return getHunterMats(quality || detectQuality()); }

// ---------------------------------------------------------------------------
// Palettes per armour tier
// ---------------------------------------------------------------------------
function palette(tier, color) {
  const c = (h) => new THREE.Color(h);
  const hex = (col) => '#' + col.getHexString();
  const desat = (h, k = 0.3) => { const col = c(h); const l = col.r * 0.3 + col.g * 0.59 + col.b * 0.11; return hex(col.lerp(new THREE.Color(l, l, l), k)); };
  const skin = '#b48f80', hair = '#3a2c22';
  if (tier === 3) {
    const sc = desat(color || '#b0583a', 0.25);
    return { tier, skin, hair, base: '#3d2a24', pants: '#40302a', shell: '#34302d', shellHi: '#4c4440', scale: sc, scaleDk: hex(c(sc).multiplyScalar(0.72)),
      bone: '#cfc4ad', boneDk: '#a39478', cloth: '#5a2a22', clothDk: '#3e1d18', leather: '#43322a', strap: '#30241c', metal: '#5e6064', trim: '#8c5e3a', fur: '#3b302a', furDk: '#2a221d' };
  }
  if (tier === 2) {
    return { tier, skin, hair, base: '#45464a', pants: '#3a3c40', iron: desat(color || '#8f9aa6', 0.35), ironDk: '#5a5f66', lam: '#7c8288', lace: '#2e3442',
      cloth: '#3a4255', clothDk: '#2a3040', leather: '#4a382a', strap: '#3a2b20', trim: '#8c7346', metal: '#868c92', fur: '#5a4b3c', furDk: '#3e342a' };
  }
  const lc = c(desat(color || '#8a6a48', 0.25));
  return { tier: 1, skin, hair, base: '#5b5246', pants: '#4a4238', leather: hex(lc.clone().multiplyScalar(0.8)), leatherDk: '#3f3024',
    leatherLt: hex(lc), fur: '#9a8b74', furDk: '#5f5243', cloth: '#4a5040', clothDk: '#363b30', strap: '#3a2c20', metal: '#7d8084', trim: '#8f7448' };
}

// Pseudo-random in [0,1) from an integer/seed.
const rnd = (i, k = 0) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

// Fur / hair cards: alpha quads rooted on an ellipse ring, standing outward (tilt) with droop.
// o: { x, y, z, rx, rz, n, len, w, tilt, phi0, phiLen, droop, dy, cross }
function cards(P, bone, col, o) {
  const n = Math.max(4, Math.round(o.n * LODM));
  const cc = new THREE.Color(col);
  const geo = new THREE.PlaneGeometry(o.w, o.len, 1, 3).translate(0, o.len / 2, 0);
  if (o.droop) G.deform(geo, (v) => { const t = v.y / o.len; v.z -= t * t * o.droop * o.len; });
  for (let i = 0; i < n; i++) {
    const phi = (o.phi0 ?? 0) + ((i + rnd(i, 1) * 0.8) / n) * (o.phiLen ?? TAU);
    const sl = 0.75 + rnd(i, 2) * 0.45;
    const tilt = (o.tilt ?? 0.8) + (rnd(i, 3) - 0.5) * 0.5;
    const roll = (rnd(i, 4) - 0.5) * 0.5 + (o.cross && i % 2 ? Math.PI / 2 : 0);
    const m = M4((o.x ?? 0) + Math.sin(phi) * o.rx, (o.y ?? 0) + (rnd(i, 5) - 0.5) * (o.dy ?? 0), (o.z ?? 0) + Math.cos(phi) * o.rz, tilt, phi, roll, 1, sl, 1, 'YXZ');
    P.add(geo, 'fur', cc.clone().multiplyScalar(0.8 + rnd(i, 6) * 0.4), m, bone, null, { keepUV: true });
  }
}

// ---------------------------------------------------------------------------
// Head sculpt: unit-sphere direction d → head-local point (metres). +X = hunter's left, +Z = face.
// Adult proportions: 15.6 cm wide, 22.4 cm chin-crown, 19 cm deep.
// ---------------------------------------------------------------------------
export const HEAD_C = new V3(0, 0.088, 0.008);
export function sculpt(d, out = new V3(), inflate = 0) {
  let x = d.x * 0.078, y = d.y * 0.112, z = d.z * 0.095;
  if (d.y < 0) { const k = -d.y; x *= 1 - 0.3 * k * k; z *= 1 - 0.08 * k; }   // jaw narrows to the chin
  if (d.z < 0) z *= 1.1;                                                       // occiput
  if (d.y > 0.25) x *= 1 + (d.y - 0.25) * 0.08;                                // cranium width
  const f = clamp(d.z * 2, 0, 1), f2 = f * f;
  const g = (cx, cy, sx, sy) => Math.exp(-(((d.x - cx) ** 2) / (2 * sx * sx) + ((d.y - cy) ** 2) / (2 * sy * sy)));
  let r = 0;
  r += 0.009 * g(0, 0.33, 0.42, 0.06) * f2;                                    // brow ridge
  r -= 0.011 * (g(0.36, 0.15, 0.12, 0.075) + g(-0.36, 0.15, 0.12, 0.075)) * f2; // eye sockets
  const nose = g(0, -0.1, 0.065, 0.16) * (0.45 + 0.55 * clamp((0.2 - d.y) / 0.35, 0, 1)) * (d.y > -0.3 ? 1 : Math.exp(-((d.y + 0.3) ** 2) / 0.002));
  r += 0.028 * nose * f2;                                                       // nose bridge → tip
  r += 0.006 * (g(0.1, -0.25, 0.045, 0.035) + g(-0.1, -0.25, 0.045, 0.035)) * f2; // nostril wings
  r += 0.005 * (g(0.52, 0.0, 0.14, 0.12) + g(-0.52, 0.0, 0.14, 0.12)) * f;     // cheekbones
  r -= 0.004 * (g(0.42, -0.35, 0.12, 0.12) + g(-0.42, -0.35, 0.12, 0.12)) * f; // cheek hollows
  r += 0.006 * g(0, -0.43, 0.17, 0.045) * f2;                                   // lips
  r -= 0.004 * g(0, -0.465, 0.17, 0.012) * f2;                                  // mouth line
  r += 0.009 * g(0, -0.8, 0.17, 0.09) * f2;                                     // chin
  r += 0.006 * (g(0.62, -0.6, 0.12, 0.12) + g(-0.62, -0.6, 0.12, 0.12)) * f;   // jaw angle
  r += inflate;
  const l = Math.hypot(x, y, z) || 1;
  return out.set(x + (x / l) * r + HEAD_C.x, y + (y / l) * r + HEAD_C.y, z + (z / l) * r + HEAD_C.z);
}
function headGeo(ws, hs, inflate = 0, t0 = 0, tl = Math.PI, p0 = 0, pl = TAU) {
  const g = new THREE.SphereGeometry(1, ws, hs, p0, pl, t0, tl);
  const p = g.attributes.position, d = new V3(), q = new V3();
  for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).normalize(); sculpt(d, q, inflate); p.setXYZ(i, q.x, q.y, q.z); }
  g.computeVertexNormals();
  return g;
}
// Eye with sclera / iris / pupil vertex colours, looking along +Z.
function eyeGeo(r, iris = '#4a3524') {
  const g = new THREE.SphereGeometry(r, sg(14), sg(10));
  const p = g.attributes.position, cols = [], ci = new THREE.Color(iris), cw = new THREE.Color('#d9d2c8'), ck = new THREE.Color('#0a0806');
  for (let i = 0; i < p.count; i++) {
    const a = Math.acos(clamp(p.getZ(i) / r, -1, 1));
    const col = a < 0.2 ? ck : a < 0.46 ? ci.clone().multiplyScalar(0.8 + (a - 0.2) * 1.2) : cw;
    cols.push(col.r, col.g, col.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return g;
}

// Ring of tiles (lamellae / scales) around an ellipse. o: {rx, rz, y, n, phi0, phiLen, w, h, t, tilt, shape, jitter}
function tiles(P, bone, kind, col, o, base = new THREE.Matrix4()) {
  const cc = new THREE.Color(col);
  const make = () => {
    if (o.shape === 'scale') {
      const g = new THREE.CylinderGeometry(o.w / 2, o.w / 2, o.t, 6, 1);
      g.rotateX(Math.PI / 2); g.rotateZ(Math.PI / 6); g.scale(1, o.h / o.w, 1);
      return g;
    }
    return G.plate(o.w, o.h, o.t, { sx: 1, sy: 2, round: 0.25, bot: 0.92 });
  };
  const g = make();
  for (let i = 0; i < o.n; i++) {
    const phi = o.phi0 + ((i + 0.5) / o.n) * o.phiLen;
    const m = M4(Math.sin(phi) * o.rx, o.y, Math.cos(phi) * o.rz, o.tilt ?? -0.2, phi, 0, 1, 1, 1, 'YXZ');
    const j = o.jitter ?? 0.08, h = Math.sin(i * 12.9898 + o.y * 78.233) * 43758.5453, r = (h - Math.floor(h) - 0.5) * 2 * j;
    P.add(g, kind, cc.clone().multiplyScalar(1 + r), base.clone().multiply(m), bone);
  }
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------
export function buildBody(armor = {}, quality) {
  quality = quality || detectQuality();
  const tier = clamp(Math.round(armor.tier || 1), 1, 3);
  const C = palette(tier, armor.color);
  setLOD(quality);
  const mats = getHunterMats(quality);
  // Legacy materials for weapon modules (and anything that still wants plain mats).
  const M = (color, rough = 0.6, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  const legacy = {
    steel: M('#8d939b', 0.38, 0.85), darkSteel: M('#4a4f57', 0.45, 0.8), leather: M('#5b3d27', 0.85), cloth: M('#8e2b23', 0.9),
    skin: M('#c79a7a', 0.7), gold: M('#b8913f', 0.35, 0.9), blade: M('#c9ced4', 0.22, 1.0), bladeEdge: M('#eef2f6', 0.12, 1.0), grip: M('#2c211a', 0.9),
  };
  const shadow = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
  const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = shadow(new THREE.Mesh(geo, mat)); m.position.set(x, y, z); return m; };

  // ---- Skeleton (identical offsets to the original rig) ----
  const root = new THREE.Group();
  const rig = new Rig();
  const bones = [];
  const joint = (parent, x, y, z, name) => { const b = new THREE.Bone(); b.position.set(x, y, z); if (name) b.name = name; parent.add(b); bones.push(b); return b; };
  const hips = rig.add('hips', joint(root, 0, 0.98, 0, 'hips'));
  const spine = rig.add('spine', joint(hips, 0, 0.1, 0));
  const chest = rig.add('chest', joint(spine, 0, 0.2, 0));
  const neck = rig.add('neck', joint(chest, 0, 0.3, 0));
  const head = rig.add('head', joint(neck, 0, 0.08, 0));
  const J = { hips, spine, chest, neck, head };
  for (const side of ['R', 'L']) {
    const s = side === 'R' ? -1 : 1;
    const sh = joint(chest, s * 0.24, 0.2, 0);
    J['sh' + side] = sh;
    J['ua' + side] = rig.add('ua' + side, joint(sh, 0, 0, 0));
    J['fa' + side] = rig.add('fa' + side, joint(J['ua' + side], 0, -0.3, 0));
    J['h' + side] = rig.add('h' + side, joint(J['fa' + side], 0, -0.27, 0));
    J['th' + side] = rig.add('th' + side, joint(hips, s * 0.1, -0.06, 0));
    J['kn' + side] = rig.add('sh' + side, joint(J['th' + side], 0, -0.44, 0));
    J['ft' + side] = rig.add('ft' + side, joint(J['kn' + side], 0, -0.44, 0));
  }
  // Cloth bones (driven by ClothSim, not by clips)
  const clothF = joint(hips, 0, -0.03, 0.155); const clothF2 = joint(clothF, 0, -0.21, 0.0);
  const clothB = joint(hips, 0, -0.01, -0.16); const clothB2 = joint(clothB, 0, -0.24, 0.0);
  root.updateMatrixWorld(true);
  const skin = { boneIndex: (b) => bones.indexOf(b), restOf: (b) => b.matrixWorld, dirt: true };

  const P = new Parts();
  // Resolve legacy kinds (soft / hard / metal) + palette colour → physical surface material.
  const SURFS = new Set(['leather', 'cloth', 'skin', 'hair', 'metal', 'steel', 'shell', 'wood', 'fur', 'eye']);
  const clothCols = new Set([C.base, C.pants, C.cloth, C.clothDk, C.lace].filter(Boolean));
  const surf = (kind, col) => {
    if (SURFS.has(kind)) return kind;
    if (kind === 'metal') return 'metal';
    const h = typeof col === 'string' ? col.toLowerCase() : '#' + new THREE.Color(col).getHexString();
    if (h === C.skin) return 'skin';
    if (h === C.hair) return 'hair';
    if (clothCols.has(h)) return 'cloth';
    if (kind === 'hard') return tier === 1 ? 'leather' : 'shell';
    return 'leather';
  };
  const rawAdd = P.add.bind(P);
  P.add = (geo, kind, col, m, bone, blend, opts) => rawAdd(geo, surf(kind, col), col, m, bone, blend, opts);
  const toLocal = (bone, m) => new THREE.Matrix4().copy(bone.matrixWorld).invert().multiply(m); // root space → bone space
  const add = (bone, geo, kind, col, m) => P.add(geo, kind, col, m || new THREE.Matrix4(), bone);
  const T1 = tier === 1, T2 = tier === 2, T3 = tier === 3;
  const plateKind = T1 ? 'hard' : T2 ? 'metal' : 'hard';
  const plateCol = T1 ? C.leather : T2 ? C.iron : C.shell;
  const plateHi = T1 ? C.leatherLt : T2 ? C.iron : C.shellHi;
  const trimKind = 'metal';

  // ---------------- Pelvis ----------------
  add(hips, G.lathe([[0.001, -0.135], [0.12, -0.125], [0.155, -0.07], [0.16, 0.0], [0.15, 0.06], [0.14, 0.11]], 14).scale(1.08, 1, 0.82), 'soft', C.pants);
  add(hips, G.ring([[0.172, 0.095], [0.176, 0.03]], 0.02, 16).scale(1.08, 1, 0.84), 'soft', T3 ? C.leather : C.strap); // belt
  add(hips, G.box(0.065, 0.055, 0.022, 0.006), trimKind, C.trim, M4(0, 0.062, 0.15)); // buckle
  for (const s of [-1, 1]) add(hips, G.box(0.07, 0.085, 0.05, 0.012), 'soft', T3 ? C.leather : C.leatherDk || C.leather, M4(s * 0.16, 0.035, 0.05, 0, s * 1.05, 0));
  add(hips, G.box(0.09, 0.075, 0.05, 0.012), 'soft', C.leather, M4(-0.07, 0.04, -0.145, 0, Math.PI, 0));
  add(hips, G.box(0.03, 0.03, 0.03, 0.006), trimKind, C.trim, M4(-0.07, 0.07, -0.172));

  // Cloth flaps (front tabard + back flap) — two-bone blended
  {
    const yF = 0.98 - 0.03 - 0.21, yB = 0.98 - 0.01 - 0.24;
    const front = G.plate(0.2, 0.42, 0.012, { sx: 3, sy: 8, R: 0.3, top: 0.95, bot: 1.12, round: 0.15 });
    P.add(front, 'soft', C.cloth, toLocal(clothF, M4(0, 0.98 - 0.03 - 0.2, 0.158)), clothF, { bone: clothF2, y0: yF, w: 0.12 });
    const back = G.plate(0.3, 0.5, 0.012, { sx: 4, sy: 8, R: 0.32, top: 0.95, bot: 1.18, round: 0.2 });
    P.add(back, 'soft', C.clothDk, toLocal(clothB, M4(0, 0.98 - 0.01 - 0.25, -0.162, 0, Math.PI, 0)), clothB, { bone: clothB2, y0: yB, w: 0.14 });
    // Hem trims
    const hemF = G.plate(0.23, 0.035, 0.016, { sx: 3, R: 0.3 });
    P.add(hemF, T2 ? 'metal' : 'soft', T2 ? C.trim : T3 ? C.scale : C.leatherDk, toLocal(clothF2, M4(0, 0.98 - 0.03 - 0.4, 0.162)), clothF2, null);
    const hemB = G.plate(0.35, 0.04, 0.016, { sx: 4, R: 0.32 });
    P.add(hemB, T2 ? 'metal' : 'soft', T2 ? C.trim : T3 ? C.scale : C.leatherDk, toLocal(clothB2, M4(0, 0.98 - 0.01 - 0.48, -0.166, 0, Math.PI, 0)), clothB2, null);
    if (T3) { // scale fringe on the back flap
      for (let i = 0; i < 6; i++) P.add(G.plate(0.05, 0.07, 0.012, { sx: 1, sy: 2, round: 0.5 }), 'hard', i % 2 ? C.scale : C.scaleDk, toLocal(clothB2, M4(-0.125 + i * 0.05, 0.98 - 0.01 - 0.52, -0.168, 0, Math.PI, 0)), clothB2, null);
    }
  }

  // ---------------- Abdomen (spine) ----------------
  add(spine, G.lathe([[0.138, -0.03], [0.14, 0.05], [0.15, 0.13], [0.162, 0.21]], 14).scale(1.05, 1, 0.8), 'soft', C.base);
  if (T1) {
    add(spine, G.plate(0.22, 0.17, 0.016, { R: 0.13, top: 1.05, bot: 0.9 }), 'hard', C.leather, M4(0, 0.08, 0.13));
    for (let i = 0; i < 4; i++) add(spine, G.box(0.11, 0.008, 0.008), 'soft', C.strap, M4(0, 0.025 + i * 0.035, 0.144, 0, 0, i % 2 ? 0.35 : -0.35)); // lacing
  } else if (T2) {
    for (let r = 0; r < 3; r++) tiles(P, spine, 'metal', r % 2 ? C.lam : C.iron, { rx: 0.155, rz: 0.126, y: 0.02 + r * 0.06, n: 18, phi0: 0, phiLen: TAU, w: 0.06, h: 0.075, t: 0.008, tilt: -0.12 });
    add(spine, G.ring([[0.165, 0.2], [0.165, 0.18]], 0.01, 16).scale(1.05, 1, 0.82), 'soft', C.lace);
  } else {
    for (let r = 0; r < 4; r++) tiles(P, spine, 'hard', r % 2 ? C.scaleDk : C.scale, { rx: 0.153 + r * 0.002, rz: 0.125, y: 0.0 + r * 0.045, n: 22, phi0: r % 2 ? 0.14 : 0, phiLen: TAU, w: 0.052, h: 0.075, t: 0.008, tilt: -0.22, shape: 'scale', jitter: 0.12 });
    add(spine, G.plate(0.15, 0.08, 0.02, { R: 0.12, top: 1.1, bot: 0.8, round: 0.3 }), 'hard', C.shell, M4(0, 0.07, 0.138));
    add(spine, G.plate(0.17, 0.08, 0.02, { R: 0.12, top: 1.1, bot: 0.85, round: 0.3 }), 'hard', C.shellHi, M4(0, 0.145, 0.15));
  }

  // ---------------- Chest ----------------
  add(chest, G.lathe([[0.15, -0.07], [0.172, 0.0], [0.192, 0.09], [0.198, 0.17], [0.183, 0.24], [0.135, 0.29], [0.07, 0.315], [0.001, 0.316]], 16).scale(1.12, 1, 0.72), 'soft', C.base);
  if (!T1) {
    // Breastplate with centre ridge + backplate
    add(chest, G.plate(0.36, 0.27, 0.024, { sx: 8, sy: 5, R: 0.19, Rv: 0.45, top: 0.92, bot: 0.74, round: 0.12 }), plateKind, plateCol, M4(0, 0.135, 0.158, -0.06, 0, 0));
    add(chest, G.box(0.016, 0.24, 0.016, 0.004), plateKind, plateHi, M4(0, 0.13, 0.186, -0.08, 0, 0));
    add(chest, G.plate(0.34, 0.28, 0.022, { sx: 8, sy: 5, R: 0.2, Rv: 0.5, top: 0.95, bot: 0.8 }), plateKind, plateCol, M4(0, 0.13, -0.15, 0.04, Math.PI, 0));
    // Upper trim + rivets
    add(chest, G.plate(0.3, 0.02, 0.02, { sx: 8, R: 0.17 }), 'metal', T2 ? C.trim : C.metal, M4(0, 0.258, 0.14, -0.2, 0, 0));
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(chest, G.sphere(0.008, 5, 4), 'metal', C.trim, M4(s * (0.06 + i * 0.045), 0.235 - i * 0.012, 0.17 - i * 0.014));
  }
  if (T2) {
    for (let r = 0; r < 2; r++) tiles(P, chest, 'metal', r % 2 ? C.lam : C.iron, { rx: 0.19, rz: 0.13, y: -0.02 + r * 0.055, n: 14, phi0: Math.PI * 0.55, phiLen: Math.PI * 0.9, w: 0.06, h: 0.07, t: 0.008, tilt: -0.1 });
    add(chest, G.ring([[0.105, 0.33], [0.12, 0.27]], 0.012, 14).scale(1.1, 1, 0.9), 'metal', C.ironDk); // gorget
    add(chest, G.ring([[0.124, 0.285], [0.126, 0.27]], 0.006, 14).scale(1.1, 1, 0.9), 'metal', C.trim);
  }
  if (T1) {
    // Leather jerkin panels, crossed bandoliers, fur collar
    add(chest, G.plate(0.3, 0.2, 0.014, { sx: 6, R: 0.2, top: 0.9, bot: 0.85, round: 0.15 }), 'hard', C.leather, M4(0, 0.1, 0.15, -0.05, 0, 0));
    for (const s of [-1, 1]) {
      add(chest, G.plate(0.045, 0.46, 0.012, { sx: 1, sy: 8, R: 0.18 }), 'soft', C.strap, M4(s * 0.02, 0.12, 0.163, -0.04, 0, s * 0.55));
      add(chest, G.plate(0.045, 0.4, 0.012, { sx: 1, sy: 8, R: 0.18 }), 'soft', C.strap, M4(s * 0.02, 0.12, -0.152, 0.04, Math.PI, s * 0.55));
    }
    add(chest, G.box(0.04, 0.04, 0.012, 0.004), 'metal', C.trim, M4(0, 0.115, 0.18));
    add(chest, G.ring([[0.13, 0.31], [0.14, 0.26]], 0.03, 14).scale(1.15, 1, 0.95), 'cloth', C.furDk); // collar base
    cards(P, chest, C.fur, { x: 0, y: 0.27, z: -0.005, rx: 0.15, rz: 0.125, n: 70, len: 0.11, w: 0.07, tilt: 1.15, droop: 0.5, dy: 0.04, cross: true });
  }
  if (T3) {
    // High shell collar with bone spurs, scale mantle
    for (const s of [-1, 1]) add(chest, G.plate(0.14, 0.1, 0.02, { R: 0.1, top: 1.25, bot: 0.8 }), 'hard', C.shell, M4(s * 0.07, 0.31, 0.04, -0.3, s * 0.55, 0));
    add(chest, G.plate(0.22, 0.11, 0.02, { R: 0.12, top: 1.2, bot: 0.9 }), 'hard', C.shellHi, M4(0, 0.31, -0.07, 0.25, Math.PI, 0));
    for (const s of [-1, 1]) add(chest, G.horn((t, p) => p.set(s * (0.11 + t * 0.06), 0.32 + t * 0.1, -0.02 - t * 0.08), 0.018, 5, 5), 'hard', C.bone);
    for (let r = 0; r < 2; r++) tiles(P, chest, 'hard', r ? C.scaleDk : C.scale, { rx: 0.2, rz: 0.136, y: 0.24 - r * 0.05, n: 14, phi0: Math.PI * 0.6 + r * 0.1, phiLen: Math.PI * 0.8, w: 0.06, h: 0.08, t: 0.008, tilt: -0.3, shape: 'scale', jitter: 0.12 });
  }

  // ---------------- Neck & head ----------------
  add(neck, G.lathe([[0.056, -0.04], [0.05, 0.05], [0.047, 0.11]], 10), 'soft', T2 ? '#4b4f58' : C.skin);
  // Sculpted head: skull/face, eyes in sockets with lids, brows, ears, beard, hair under the helm.
  const HW = sg(28, 12), HH = sg(22, 9);
  add(head, headGeo(HW, HH), 'skin', C.skin);
  const dv = new V3(), sp = new V3();
  for (const s of [-1, 1]) {
    dv.set(s * 0.36, 0.15, 0).setZ(Math.sqrt(1 - 0.36 * 0.36 - 0.15 * 0.15));
    sculpt(dv, sp, 0);
    const ec = sp.clone().addScaledVector(dv, -0.0062);
    add(head, eyeGeo(0.0118), 'eye', '#ffffff', M4(ec.x, ec.y, ec.z, 0, s * 0.05, 0), null, null, { keepUV: true });
    add(head, G.sphere(0.0128, 10, 5, 0, 1.15), 'skin', C.skin, M4(ec.x, ec.y, ec.z, 0.55, 0, 0)); // upper lid
    add(head, G.sphere(0.0126, 10, 4, 2.2, 0.8), 'skin', C.skin, M4(ec.x, ec.y, ec.z, -0.35, 0, 0)); // lower lid
    dv.set(s * 0.35, 0.33, 0).setZ(Math.sqrt(1 - 0.35 * 0.35 - 0.33 * 0.33));
    sculpt(dv, sp, 0.0015);
    add(head, G.box(0.034, 0.007, 0.009, 0.003), 'hair', C.hair, M4(sp.x, sp.y, sp.z, -0.25, s * 0.35, s * -0.12)); // brow
    add(head, G.sphere(0.03, 8, 6).scale(0.3, 1, 0.62), 'skin', C.skin, M4(s * 0.08, 0.087, -0.004, 0, s * 0.25, 0)); // ear
  }
  if (tier !== 2) add(head, headGeo(sg(18, 10), sg(8, 4), 0.0032, Math.PI * 0.6, Math.PI * 0.36, Math.PI / 2 - 1.35, 2.7), 'hair', C.hair); // short beard
  add(head, headGeo(sg(16, 8), sg(8, 4), 0.006, 0, Math.PI * 0.64, Math.PI / 2 + 1.05, TAU - 2.1), 'hair', C.hair); // hair cap (back + sides)
  cards(P, head, C.hair, { x: 0, y: 0.03, z: -0.07, rx: 0.06, rz: 0.03, n: 10, len: 0.075, w: 0.035, tilt: 2.6, phi0: Math.PI - 1.2, phiLen: 2.4, droop: -0.2 }); // nape locks
  // Helm
  const helmKind = T2 ? 'metal' : 'hard', helmCol = T1 ? C.leather : T2 ? C.iron : C.shell;
  add(head, G.sphere(0.118, 16, 8, 0, Math.PI * 0.52).scale(0.94, 1.0, 1.05), helmKind, helmCol, M4(0, 0.13, -0.004));
  add(head, G.ring([[0.122, 0.14], [0.132, 0.06], [0.142, 0.01]], 0.01, 12, Math.PI - 2.1, 4.2).scale(0.98, 1, 1.0), helmKind, T3 ? C.shellHi : helmCol); // neck guard
  for (const s of [-1, 1]) add(head, G.plate(0.055, 0.1, 0.012, { sx: 2, sy: 3, R: 0.12, bot: 0.7 }), helmKind, helmCol, M4(s * 0.094, 0.08, 0.035, 0.05, s * 0.8, 0)); // cheek guards
  add(head, G.plate(0.21, 0.042, 0.02, { sx: 8, R: 0.105, top: 1.05, bot: 0.92 }), T1 ? 'metal' : helmKind, T1 ? C.metal : T3 ? C.shellHi : C.ironDk, M4(0, 0.148, 0.112, -0.3, 0, 0)); // brow plate
  add(head, G.box(0.014, 0.05, 0.012, 0.004), T1 ? 'metal' : helmKind, T1 ? C.metal : helmCol, M4(0, 0.115, 0.132, 0.12, 0, 0)); // nasal
  add(head, G.ring([[0.121, 0.145], [0.123, 0.13]], 0.008, 16).scale(0.95, 1, 1.06), 'metal', T3 ? C.metal : C.trim, M4(0, 0, -0.004)); // brow band
  if (T1) {
    // Fur ruff + two feathers sweeping back
    cards(P, head, C.fur, { x: 0, y: 0.09, z: -0.06, rx: 0.09, rz: 0.06, n: 26, len: 0.08, w: 0.06, tilt: 1.9, phi0: Math.PI - 1.4, phiLen: 2.8, droop: 0.4 }); // fur ruff
    for (const s of [-1, 1]) add(head, G.horn((t, p) => p.set(s * (0.03 + t * 0.03), 0.23 + t * 0.06 - t * t * 0.05, -0.04 - t * 0.2), 0.018, 6, 4, 0.2).scale(1, 1, 1), 'soft', s < 0 ? '#e6dccb' : C.furDk);
  } else if (T2) {
    add(head, new THREE.TorusGeometry(0.124, 0.024, 4, 14, Math.PI * 0.78).rotateZ(Math.PI * 0.1).rotateY(Math.PI / 2).scale(0.35, 1, 1), 'metal', C.ironDk, M4(0, 0.13, -0.004)); // ridge crest
    add(head, G.horn((t, p) => p.set(0, 0.23 + t * 0.02, -0.08 - t * 0.16), 0.024, 6, 6, 0.3), 'cloth', '#6e2a24'); // plume
    for (let r = 0; r < 2; r++) tiles(P, head, 'metal', r ? C.lam : C.iron, { rx: 0.14, rz: 0.14, y: 0.02 - r * 0.045, n: 9, phi0: Math.PI - 1.8, phiLen: 3.6, w: 0.05, h: 0.06, t: 0.007, tilt: -0.35 });
    for (const s of [-1, 1]) add(head, G.plate(0.05, 0.03, 0.01, { sx: 2 }), 'metal', C.trim, M4(s * 0.1, 0.17, 0.04, 0, s * 0.9, s * 0.3)); // side wings
  } else {
    // Swept-back bone horns + brow spurs, scale neck guard
    for (const s of [-1, 1]) {
      add(head, G.horn((t, p) => p.set(s * (0.085 + t * 0.07), 0.18 + t * 0.11 - t * t * 0.06, 0.02 - t * 0.24 - t * t * 0.04), 0.03, 9, 7), 'hard', C.bone);
      add(head, G.horn((t, p) => p.set(s * (0.06 + t * 0.03), 0.17 + t * 0.03, 0.1 + t * 0.03), 0.013, 4, 5), 'hard', C.boneDk);
    }
    add(head, new THREE.TorusGeometry(0.122, 0.022, 4, 14, Math.PI * 0.7).rotateZ(Math.PI * 0.12).rotateY(Math.PI / 2).scale(0.4, 1, 1), 'hard', C.shellHi, M4(0, 0.13, -0.004));
    for (let r = 0; r < 2; r++) tiles(P, head, 'hard', r ? C.scaleDk : C.scale, { rx: 0.142 + r * 0.006, rz: 0.142 + r * 0.006, y: 0.01 - r * 0.04, n: 11, phi0: Math.PI - 1.7 + r * 0.15, phiLen: 3.4, w: 0.048, h: 0.06, t: 0.008, tilt: -0.35, shape: 'scale', jitter: 0.12 });
  }

  // ---------------- Arms ----------------
  for (const side of ['R', 'L']) {
    const s = side === 'R' ? -1 : 1;
    const ua = J['ua' + side], fa = J['fa' + side], hd = J['h' + side];
    const out = s * Math.PI / 2; // outward phi
    add(ua, G.lathe([[0.058, 0.03], [0.064, -0.05], [0.06, -0.15], [0.05, -0.26], [0.047, -0.31]], 10), 'soft', C.base);
    // Pauldron
    if (T1 && side === 'R') {
      add(ua, G.sphere(0.085, 10, 6, 0, Math.PI * 0.55).scale(1.15, 0.7, 1.05), 'cloth', C.furDk, M4(s * 0.02, 0.03, 0));
      for (let r = 0; r < 3; r++) cards(P, ua, C.fur, { x: s * 0.02, y: 0.06 - r * 0.04, z: 0, rx: 0.06 + r * 0.025, rz: 0.06 + r * 0.02, n: 16, len: 0.09, w: 0.07, tilt: 1.0 + r * 0.35, droop: 0.5, cross: true });
      add(ua, G.ring([[0.075, -0.08], [0.075, -0.1]], 0.01, 10), 'soft', C.strap);
    } else {
      const capCol = T1 ? C.leatherLt : T2 ? C.iron : C.shell;
      add(ua, G.sphere(0.105, 12, 6, 0, Math.PI * 0.5).scale(1.12, 0.78, 1.05), plateKind, capCol, M4(s * 0.015, 0.02, 0, 0, 0, -s * 0.28));
      add(ua, G.ring([[0.107, 0.004], [0.112, -0.006]], 0.01, 12).scale(1.12, 1, 1.05), 'metal', T3 ? C.metal : C.trim, M4(s * 0.015, 0.02, 0, 0, 0, -s * 0.28));
      if (T2) {
        for (let r = 0; r < 4; r++) tiles(P, ua, 'metal', r % 2 ? C.lam : C.iron, { rx: 0.095 + r * 0.006, rz: 0.09 + r * 0.006, y: -0.03 - r * 0.045, n: 8, phi0: out - 1.7, phiLen: 3.4, w: 0.045, h: 0.06, t: 0.007, tilt: -0.28 }, M4(s * 0.01, 0, 0));
      } else if (T1) {
        for (let r = 0; r < 3; r++) add(ua, G.ring([[0.095 + r * 0.01, -0.0 - r * 0.045], [0.105 + r * 0.01, -0.06 - r * 0.045]], 0.012, 10, out - 1.6, 3.2), 'hard', r % 2 ? C.leather : C.leatherLt, M4(s * 0.01, 0, 0));
        for (let i = 0; i < 3; i++) add(ua, G.sphere(0.008, 5, 4), 'metal', C.trim, M4(s * 0.11, -0.02 - i * 0.045, 0));
      } else {
        for (let r = 0; r < 4; r++) tiles(P, ua, 'hard', r % 2 ? C.scaleDk : C.scale, { rx: 0.088 + r * 0.004, rz: 0.084 + r * 0.004, y: -0.04 - r * 0.036, n: 10, phi0: out - 1.6 + (r % 2) * 0.16, phiLen: 3.2, w: 0.044, h: 0.06, t: 0.008, tilt: -0.3, shape: 'scale', jitter: 0.12 }, M4(s * 0.01, 0, 0));
        for (let i = 0; i < 2; i++) add(ua, G.horn((t, p) => p.set(s * (0.09 + t * 0.07), 0.06 + t * 0.1, -0.03 + i * 0.06 - t * 0.04), 0.022, 5, 6), 'hard', C.bone);
      }
    }
    // Elbow cop
    add(fa, G.sphere(0.05, 8, 6, 0, Math.PI * 0.55), plateKind, plateCol, M4(0, 0.005, -0.012, -Math.PI / 2 - 0.3, 0, 0));
    // Forearm + vambrace
    add(fa, G.lathe([[0.05, 0.02], [0.05, -0.06], [0.043, -0.2], [0.038, -0.27]], 10), 'soft', C.base);
    add(fa, G.ring([[0.056, -0.05], [0.058, -0.12], [0.05, -0.23]], 0.012, 12), plateKind, T1 ? C.leather : plateCol);
    if (T1) for (const y of [-0.08, -0.17]) add(fa, G.ring([[0.06, y + 0.008], [0.058, y - 0.008]], 0.006, 10), 'soft', C.strap);
    if (T2) for (let i = 0; i < 6; i++) { const a = out - 1.25 + i * 0.5; add(fa, G.box(0.014, 0.15, 0.01, 0.003), 'metal', C.ironDk, M4(Math.sin(a) * 0.059, -0.14, Math.cos(a) * 0.059, -0.05, a, 0)); }
    if (T3) add(fa, G.horn((t, p) => p.set(s * 0.02, -0.1 - t * 0.05, -0.055 - t * 0.06), 0.016, 4, 5), 'hard', C.bone);
    add(fa, G.ring([[0.06, -0.045], [0.06, -0.06]], 0.006, 12), 'metal', T3 ? C.metal : C.trim);
    // Gauntlet
    // Gauntlet cuff + fist: back of the hand on the outer side, four curled fingers wrapped around the
    // grip axis (hand-local Z through y = -0.04, where weapons are held), thumb over the top.
    const glove = T1 ? C.leatherDk : C.leather;
    add(hd, G.ring([[0.05, 0.005], [0.058, -0.035]], 0.008, 10), plateKind, plateCol);
    add(hd, G.box(0.028, 0.075, 0.078, 0.011), 'leather', glove, M4(s * 0.03, -0.038, 0));
    add(hd, G.box(0.024, 0.05, 0.07, 0.01), 'leather', glove, M4(-s * 0.026, -0.03, 0.0)); // palm heel
    const gap = s < 0 ? Math.PI : 0, L = Math.PI * 1.45;
    const FR = [[0.029, 0.0098], [0.0305, 0.0102], [0.0298, 0.0099], [0.027, 0.0088]];
    for (let i = 0; i < 4; i++) {
      const [R, tr] = FR[i];
      const tor = new THREE.TorusGeometry(R, tr, sg(6, 4), sg(10, 6), L).rotateZ(gap + (TAU - L) / 2);
      add(hd, tor, 'leather', glove, M4(0, -0.04, 0.03 - i * 0.0195));
    }
    add(hd, G.horn((t, q) => q.set(-s * (0.026 - t * 0.03), -0.012 - t * 0.008, 0.028 + t * 0.022), 0.0105, 5, 6, 0.75), 'leather', glove); // thumb
    add(hd, G.plate(0.07, 0.055, 0.012, { sx: 2, sy: 2, R: 0.06 }), T1 ? 'hard' : 'metal', T1 ? C.leather : T2 ? C.iron : C.shellHi, M4(s * 0.046, -0.035, 0, 0, s * Math.PI / 2, 0)); // knuckle guard
  }

  // ---------------- Legs ----------------
  for (const side of ['R', 'L']) {
    const s = side === 'R' ? -1 : 1;
    const th = J['th' + side], kn = J['kn' + side], ft = J['ft' + side];
    add(th, G.lathe([[0.09, 0.05], [0.09, -0.04], [0.08, -0.2], [0.066, -0.36], [0.058, -0.45]], 10).scale(1, 1, 0.95), 'soft', C.pants);
    // Tassets (hang from the belt; ride with the thigh)
    const fo = s * 0.75; // front-outer phi
    if (T2) {
      for (let r = 0; r < 3; r++) tiles(P, th, 'metal', r % 2 ? C.lam : C.iron, { rx: 0.115 + r * 0.005, rz: 0.11 + r * 0.005, y: 0.0 - r * 0.055, n: 5, phi0: fo - 0.85, phiLen: 1.7, w: 0.055, h: 0.07, t: 0.008, tilt: -0.22 });
      add(th, G.plate(0.11, 0.17, 0.016, { R: 0.085, top: 0.95, bot: 0.8 }), 'metal', C.iron, M4(0, -0.24, 0.07, 0.04, 0, 0)); // cuisse
    } else if (T1) {
      for (let i = 0; i < 3; i++) { const a = fo - 0.55 + i * 0.55; add(th, G.plate(0.06, 0.2, 0.01, { sx: 1, sy: 3, round: 0.4, bot: 0.85 }), 'hard', i % 2 ? C.leatherLt : C.leather, M4(Math.sin(a) * 0.112, -0.06, Math.cos(a) * 0.106, -0.12, a, 0, 1, 1, 1, 'YXZ')); }
      for (const y of [-0.27, -0.33]) add(th, G.ring([[0.075, y + 0.01], [0.072, y - 0.01]], 0.006, 10), 'soft', C.strap);
    } else {
      for (let i = 0; i < 2; i++) add(th, G.plate(0.15, 0.1, 0.02, { R: 0.1, top: 1.0, bot: 0.8, round: 0.35 }), 'hard', i ? C.shellHi : C.shell, M4(Math.sin(fo) * 0.1, -0.02 - i * 0.075, Math.cos(fo) * 0.1, -0.2, fo, 0, 1, 1, 1, 'YXZ'));
      for (let r = 0; r < 3; r++) tiles(P, th, 'hard', r % 2 ? C.scaleDk : C.scale, { rx: 0.084, rz: 0.08, y: -0.19 - r * 0.042, n: 9, phi0: -1.3 + (r % 2) * 0.14, phiLen: 2.6, w: 0.044, h: 0.06, t: 0.008, tilt: -0.25, shape: 'scale', jitter: 0.12 });
    }
    // Shin, knee, greave
    add(kn, G.lathe([[0.062, 0.03], [0.065, -0.07], [0.06, -0.16], [0.047, -0.32], [0.042, -0.43]], 10), 'soft', C.pants, M4(0, 0, -0.005));
    add(kn, G.sphere(0.054, 10, 6, 0, Math.PI * 0.55), plateKind, plateHi, M4(0, 0.0, 0.035, Math.PI / 2 - 0.1, 0, 0));
    for (const w of [-1, 1]) add(kn, G.plate(0.04, 0.05, 0.01, { sx: 2, R: 0.05 }), plateKind, plateCol, M4(w * 0.045, 0.0, 0.03, 0, w * 0.8, 0));
    if (T1) {
      add(kn, G.plate(0.095, 0.26, 0.012, { sx: 4, sy: 4, R: 0.06, top: 1.0, bot: 0.8 }), 'hard', C.leather, M4(0, -0.22, 0.045));
      for (const y of [-0.12, -0.2, -0.28]) add(kn, G.ring([[0.066, y + 0.008], [0.062, y - 0.008]], 0.006, 10), 'soft', C.strap);
    } else {
      add(kn, G.plate(0.105, 0.3, 0.016, { sx: 4, sy: 5, R: 0.065, top: 1.0, bot: 0.78 }), plateKind, plateCol, M4(0, -0.22, 0.045));
      add(kn, G.box(0.012, 0.26, 0.012, 0.003), plateKind, plateHi, M4(0, -0.22, 0.062));
      if (T3) add(kn, G.horn((t, p) => p.set(0, -0.06 - t * 0.02, 0.07 + t * 0.06), 0.018, 4, 5), 'hard', C.bone);
    }
    // Boot
    add(ft, G.ring([[0.054, 0.1], [0.058, 0.0]], 0.01, 10), T1 ? 'soft' : plateKind, T1 ? C.leatherDk : plateCol);
    if (T1) cards(P, ft, C.fur, { x: 0, y: 0.085, z: 0, rx: 0.058, rz: 0.058, n: 16, len: 0.06, w: 0.05, tilt: 1.4, droop: 0.5, cross: true });
    const boot = G.deform(new THREE.BoxGeometry(0.095, 0.085, 0.245, 2, 2, 7), (v) => {
      const tz = (v.z + 0.1225) / 0.245;
      if (v.y > 0) v.y -= tz * tz * 0.045;
      if (tz > 0.55) v.x *= 1 - (tz - 0.55) * 0.5;
      if (tz > 0.9) v.y *= 0.8;
    });
    add(ft, boot, 'soft', T1 ? C.leatherDk : C.leather, M4(0, -0.03, 0.05));
    add(ft, G.box(0.1, 0.018, 0.25, 0.005), 'soft', '#1e1712', M4(0, -0.076, 0.05));
    if (T2) add(ft, G.plate(0.085, 0.06, 0.012, { sx: 2, R: 0.05, Rv: 0.08 }), 'metal', C.iron, M4(0, -0.03, 0.13, -1.0, 0, 0));
    if (T3) for (let i = -1; i <= 1; i++) add(ft, G.horn((t, p) => p.set(i * 0.028, -0.05 - t * 0.02, 0.165 + t * 0.045), 0.013, 3, 5), 'hard', C.boneDk);
  }

  // ---- Build skinned meshes ----
  const skeleton = new THREE.Skeleton(bones);
  const meshes = {};
  let tris = 0;
  for (const kind of P.kinds()) {
    const g = P.merge(kind, skin);
    if (!g) continue;
    tris += g.userData.tris;
    const sm = new THREE.SkinnedMesh(g, mats[kind]);
    sm.castShadow = kind !== 'eye'; sm.receiveShadow = true;
    sm.frustumCulled = false;
    root.add(sm);
    sm.bind(skeleton, new THREE.Matrix4());
    meshes[kind] = sm;
  }
  const cloth = new ClothSim({ clothF, clothF2, clothB, clothB2 });
  return { root, rig, mats: legacy, bodyMats: mats, mesh, meshes, cloth, tris, tier, palette: C, quality };
}

// ---------------------------------------------------------------------------
// Cloth flaps: springy two-segment flaps that clear the thighs and trail with speed.
// ---------------------------------------------------------------------------
export class ClothSim {
  constructor(b) {
    this.b = b;
    this.s = { f1: [0, 0], f2: [0, 0], b1: [0, 0], b2: [0, 0], sz: [0, 0] };
    this.prev = null; this.pv = 0;
  }
  // pose: rig.current; pos: world position; yaw; dt
  step(pose, pos, yaw) {
    const thR = pose.thR ? pose.thR[0] : 0, thL = pose.thL ? pose.thL[0] : 0;
    const hipsX = pose.hips ? pose.hips[0] : 0;
    let fwd = 0, side = 0;
    if (this.prev) {
      const dx = pos.x - this.prev.x, dz = pos.z - this.prev.z;
      fwd = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) * 60;
      side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) * 60;
      if (Math.abs(fwd) > 20) fwd = 0; // teleport
      if (Math.abs(side) > 20) side = 0;
    } else this.prev = new THREE.Vector3();
    this.prev.copy(pos);
    const acc = fwd - this.pv; this.pv = fwd;
    const lift = Math.min(0, thR, thL); // most-forward thigh (negative)
    const back = Math.max(0, thR, thL);
    const sp = Math.max(0, fwd);
    const tgt = {
      f1: lift * 0.95 + sp * 0.035 + (hipsX > 0.3 ? -hipsX * 0.3 : 0),
      f2: lift * 0.25 + sp * 0.02,
      b1: back * 0.75 + sp * 0.07 + Math.max(0, -fwd) * -0.04,
      b2: sp * 0.06 + back * 0.2,
      sz: clamp(-side * 0.05, -0.35, 0.35),
    };
    const S = this.s;
    for (const k in S) {
      const st = S[k];
      st[1] += (tgt[k] - st[0]) * (k.endsWith('2') ? 0.16 : 0.24);
      if (k === 'b1' || k === 'b2') st[1] += -acc * 0.0015;
      st[1] *= k.endsWith('2') ? 0.8 : 0.74;
      st[0] += st[1];
      st[0] = clamp(st[0], -1.9, 1.6);
    }
    const b = this.b;
    b.clothF.rotation.set(Math.min(S.f1[0], 0.25), 0, S.sz[0] * 0.5);
    b.clothF2.rotation.set(S.f2[0], 0, S.sz[0] * 0.3);
    b.clothB.rotation.set(Math.max(S.b1[0], -0.2), 0, S.sz[0] * 0.6);
    b.clothB2.rotation.set(S.b2[0], 0, S.sz[0] * 0.4);
  }
}
