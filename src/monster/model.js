// Realistic-leaning procedural model for the first large monster (Rathgore, working title):
// a heavy charcoal/rust wyvern. One continuous skinned trunk (tail -> body -> neck -> head)
// and skinned limbs, so there are no seams at joints; sculpted muscle masses, ribs, skin folds,
// ventral scale bands, crocodilian osteoderm rows, chipped keratin plates, ridged horns,
// teeth/gums/tongue/nostrils/eyelids, generated scale/keratin/horn/flesh/membrane textures.
// Skeleton (joint names, rest transforms) is identical to the previous model, so all
// animation, hurtboxes and attacks are unchanged. LOD by quality ('low' | 'mid' | 'high').
import * as THREE from 'three';
import { Rig } from '../core/rig.js';
import { PAL, paintHide } from './geo.js';
import { tube, hornGeo, finGeo, scuteGeo, aimM, eulerM, Builder, chainWeights, fbm3, sstep, noise3 } from './sculpt.js';
import { makeMaterials } from './mats.js';
import { Membrane } from './membrane.js';

export const TAIL_N = 6;
export const TAIL_LEN = [1.25, 1.2, 1.12, 1.05, 0.98, 0.92];
export const TAIL_R = [0.66, 0.55, 0.45, 0.36, 0.29, 0.23, 0.18];
export const FINGERS = [2.7, 2.35, 1.95];
export const ANKLE_H = 0.24;

const LOD = {
  low: { trunk: [84, 20], leg: [26, 12], arm: [18, 10], skull: [30, 18], jaw: [20, 12], fin: [5, 4], horn: [10, 8], scute: [3, 9], memb: 3, toe: [6, 8], teeth: 6, scuteStep: 0.62 },
  mid: { trunk: [150, 30], leg: [40, 18], arm: [28, 12], skull: [46, 26], jaw: [30, 16], fin: [8, 6], horn: [16, 10], scute: [4, 12], memb: 4, toe: [8, 10], teeth: 8, scuteStep: 0.42 },
  high: { trunk: [260, 44], leg: [64, 26], arm: [40, 16], skull: [72, 36], jaw: [46, 24], fin: [12, 9], horn: [26, 14], scute: [5, 16], memb: 6, toe: [12, 14], teeth: 9, scuteStep: 0.34 },
};

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const gauss = (d2, r) => Math.exp(-d2 / (r * r));
const BRIGHT = 1.12; // compensates the albedo detail maps

export function buildModel(quality = 'mid') {
  const Q = LOD[quality] || LOD.mid;
  const mats = makeMaterials(quality);
  const root = new THREE.Group();
  root.name = 'monster';
  const rig = new Rig();
  const bones = [], bi = {};
  const J = (name, parent, x, y, z, rx = 0, ry = 0, rz = 0, inRig = true) => {
    const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); b.rotation.set(rx, ry, rz); parent.add(b);
    bi[name] = bones.length; bones.push(b);
    if (inRig) rig.add(name, b);
    return b;
  };
  // ---------------- Skeleton (rest pose; identical to the previous model) ----------------
  const body = J('body', root, 0, 2.3, 0);
  const neck0 = J('neck0', body, 0, 0.62, 2.45, 0.05);
  const neck1 = J('neck1', neck0, 0, 0.02, 1.25, 0.14);
  const head = J('head', neck1, 0, 0.02, 1.02, 0.3);
  head.scale.setScalar(1.12);
  const jaw = J('jaw', head, 0, -0.14, -0.1, 0.02);
  const tails = [];
  let tp = body;
  for (let i = 0; i < TAIL_N; i++) {
    const t = J('tail' + i, tp, 0, i === 0 ? 0.2 : 0, i === 0 ? -1.85 : -TAIL_LEN[i - 1], i === 0 ? -0.06 : -0.03);
    tails.push(t); tp = t;
  }
  const legs = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const th = J('th' + side, body, s * 1.14, -0.28, -0.2, -0.72, 0, 0);
    const sh = J('sh' + side, th, 0, -1.15, 0, 1.5);
    const mt = J('mt' + side, sh, 0, -1.0, 0, -1.0);
    const ft = J('ft' + side, mt, 0, -0.78, 0, 0.22);
    legs[side] = { th, sh, mt, ft, s };
  }
  const wings = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const w0 = J('wing' + side, body, s * 0.78, 0.98, 1.5, 0, s * 1.2, s * 0.32);
    const w1 = J('wing' + side + 'e', w0, s * 1.5, 0, 0, 0, -s * 2.6, -s * 0.22);
    const w2 = J('wing' + side + 'w', w1, s * 1.9, 0, 0, 0, s * 2.75, 0);
    const f = FINGERS.map((len, i) => J('wing' + side + 'f' + (i + 1), w2, 0, 0, 0, 0, s * (0.06 + i * 0.1), -s * (0.25 + i * 0.2)));
    wings[side] = { w0, w1, w2, f, s };
  }
  // helper bones (not animated): intact / broken horns, tail stump cap
  const hornA = J('hornA', head, 0, 0.12, 0.2, 0, 0, 0, false);
  const hornB = J('hornB', head, 0, 0.12, 0.2, 0, 0, 0, false);
  const stump = J('stump', tails[3], 0, 0, -TAIL_LEN[3], -0.03, 0, 0, false);

  // Bind pose: wings straightened (the folded rest pose is too sharp to skin cleanly).
  for (const side of ['L', 'R']) {
    const W = wings[side], s = W.s;
    W.w1.rotation.set(0, -s * 0.35, 0); W.w2.rotation.set(0, s * 0.35, 0);
    W.f.forEach((f, i) => f.rotation.set(0, s * (-0.55 + i * 0.5), -s * 0.05));
  }
  root.updateMatrixWorld(true);
  const BW = (n) => bones[bi[n]].matrixWorld;
  const PJ = (n, x = 0, y = 0, z = 0) => V(x, y, z).applyMatrix4(BW(n));

  // ---------------- painters ----------------
  const hide = (o) => (p, n, out) => { paintHide(p, n, out, o); out.multiplyScalar(BRIGHT); };
  const col = (c, j = 0.06) => (p, n, out) => out.copy(c).multiplyScalar(BRIGHT * (1 - j + (noise3(p.x * 5, p.y * 5, p.z * 5) * 0.5 + 0.5) * j * 2));
  const PL0 = new THREE.Color('#2b2522'), PL1 = new THREE.Color('#5c4a3e'), PL2 = new THREE.Color('#9a8a74');
  // keratin: dark base, worn lighter edges/tips, mottled
  const plateC = (p, n, out, pl) => { const t = sstep(0.15, 1.0, pl.y / 0.5); out.copy(PL0).lerp(PL1, t * 0.8).lerp(PL2, sstep(0.75, 1, t) * 0.5).multiplyScalar(0.8 + (noise3(p.x * 3, p.y * 3, p.z * 3) * 0.5 + 0.5) * 0.4); };
  const scuteC = (p, n, out, pl) => { paintHide(p, n, out, { stripes: 0.5 }); out.lerp(PL1, 0.25 + sstep(0.02, 0.12, pl.y) * 0.25).multiplyScalar(BRIGHT * 1.1); };
  const hornC = (len) => (p, n, out, pl) => { out.copy(PAL.boneDark).lerp(PAL.bone, sstep(0.05, 0.85, pl.z / len)).multiplyScalar(BRIGHT); };
  const hornR = (len) => (p, pl) => 1.15 - 0.55 * sstep(0.5, 1, pl.z / len); // polished tips
  const B = { hide: new Builder(), plate: new Builder(), horn: new Builder(), flesh: new Builder(), ember: new Builder() };
  const one = (n) => [[bi[n], 1]];
  const I4 = new THREE.Matrix4();

  // ================= TRUNK (tail tip -> body -> neck -> back of the skull) =================
  const st = [];
  st.push({ p: PJ('tail5', 0, 0, -1.05), w: 0.15, ht: 0.14, hb: 0.13 });
  for (let i = 5; i >= 0; i--) { const r = TAIL_R[i]; st.push({ p: PJ('tail' + i), w: r * 1.02, ht: r * 0.97, hb: r * 0.9, keel: 0.03 + r * 0.05, sq: 1.05 }); }
  const torso = [[-1.25, 0.12, 0.96, 0.88, 0.8, 0.06], [-0.45, 0.06, 1.08, 1.0, 0.92, 0.1], [0.5, 0.1, 1.16, 1.08, 1.04, 0.12], [1.4, 0.26, 1.24, 1.3, 1.14, 0.16], [2.15, 0.46, 1.02, 1.08, 0.98, 0.1]];
  for (const [z, y, w, ht, hb, keel] of torso) st.push({ p: PJ('body', 0, y, z), w, ht, hb, keel, sq: 1.02 });
  st.push({ p: PJ('neck0', 0, 0, 0.55), w: 0.8, ht: 0.78, hb: 0.84, keel: 0.07 });
  st.push({ p: PJ('neck1', 0, 0, 0.0), w: 0.7, ht: 0.67, hb: 0.73, keel: 0.06 });
  st.push({ p: PJ('neck1', 0, 0, 0.55), w: 0.62, ht: 0.6, hb: 0.65, keel: 0.05 });
  st.push({ p: PJ('head', 0, 0.06, 0.0), w: 0.52, ht: 0.5, hb: 0.42 });
  st.push({ p: PJ('head', 0, 0.1, 0.38), w: 0.36, ht: 0.34, hb: 0.25 });
  // arc positions of bone origins (chain boundaries)
  const tmp = tube(st, { rings: 60, seg: 6 });
  const sOf = (p) => { let best = 0, bd = Infinity; for (let k = 0; k <= 600; k++) { const d = tmp.curve.getPointAt(k / 600).distanceToSquared(p); if (d < bd) { bd = d; best = k; } } return (best / 600) * tmp.L; };
  const chainNames = ['tail5', 'tail4', 'tail3', 'tail2', 'tail1', 'tail0', 'body', 'neck0', 'neck1', 'head'];
  const bnd = [...[5, 4, 3, 2, 1, 0].map((i) => sOf(PJ('tail' + i))), sOf(PJ('neck0')), sOf(PJ('neck1')), sOf(PJ('head'))];
  const sTail0 = bnd[5], sNeck0 = bnd[6], sHead = bnd[8];
  const trunkW = chainWeights(chainNames.map((n) => bi[n]), bnd, 0.32);
  const trunkDisp = (c) => {
    const s = c.s, a = c.a, w = c.w;
    const side = Math.abs(Math.sin(a)), up = -Math.cos(a), down = Math.cos(a);
    const px = c.P.x + c.X.x * c.x, py = c.P.y + c.U.y * c.y, pz = c.P.z;
    let d = fbm3(px * 0.9, py * 0.9, pz * 0.9, 3) * 0.035 * w;
    if (s > sTail0 - 0.3 && s < sNeck0 + 0.2) { // torso
      const zb = s - sTail0;
      const chest = sstep(1.4, 2.6, zb) * (1 - sstep(4.0, 4.6, zb));
      d -= 0.022 * w * Math.pow(Math.max(0, Math.sin(zb * Math.PI / 0.3)), 6) * side * chest * sstep(-0.3, 0.3, down + 0.2); // ribs
      d += 0.13 * gauss((zb - 3.3) ** 2, 0.55) * gauss((Math.abs(Math.sin(a)) - 0.75) ** 2 + (up - 0.55) ** 2, 0.35); // shoulder mass
      d += 0.08 * gauss((zb - 1.6) ** 2, 0.6) * gauss((side - 0.95) ** 2 + up * up, 0.45); // haunch
      d -= 0.014 * Math.pow(Math.max(0, down), 3) * Math.pow(Math.abs(Math.sin(zb * Math.PI / 0.24)), 0.3); // ventral scale bands
      d += 0.025 * w * Math.pow(Math.max(0, up), 24) * (0.5 + 0.5 * Math.sin(zb * Math.PI * 2 / 0.36)); // vertebrae
    } else if (s >= sNeck0 + 0.2 && s < sHead) { // neck folds
      d -= 0.02 * Math.pow(Math.max(0, Math.sin((s - sNeck0) * Math.PI / 0.17)), 8) * sstep(-0.4, 0.3, down);
      d += 0.022 * Math.pow(Math.max(0, up), 20) * (0.5 + 0.5 * Math.sin(s * Math.PI * 2 / 0.3));
    } else if (s < sTail0) { // tail: segmental bands, flattened sides toward the tip
      d -= 0.012 * w * Math.pow(Math.abs(Math.sin(s * Math.PI / 0.3)), 8) * 2;
      d -= w * 0.08 * side * sstep(sTail0, 0, s) * 0.6;
    }
    return d;
  };
  const trunk = tube(st, { rings: Q.trunk[0], seg: Q.trunk[1], uvAround: quality === 'low' ? 8 : 9, disp: trunkDisp });
  {
    const rs = trunk.ringS, vr = trunk.vRing;
    B.hide.add(trunk.geo, I4, (p, i) => trunkW(rs[vr[i]]), hide({ stripes: 1 }), (p) => 1);
  }
  const curve = trunk.curve, Ltr = trunk.L;
  const frameAt = (s) => {
    const u = Math.min(1, Math.max(0, s / Ltr));
    const P = curve.getPointAt(u), T = curve.getTangentAt(u);
    const X = V(1, 0, 0).addScaledVector(T, -T.x).normalize(), U = new THREE.Vector3().crossVectors(T, X).normalize();
    return { P, T, X, U };
  };
  const sectAt = (s) => { // approximate half-extents at arc s (from stations)
    let i = 0; const stS = st.map((q) => sOf(q.p));
    while (i < st.length - 2 && stS[i + 1] < s) i++;
    const t = Math.min(1, Math.max(0, (s - stS[i]) / Math.max(1e-6, stS[i + 1] - stS[i])));
    const g = (k) => st[i][k] + ((st[i + 1][k] ?? st[i + 1].w) - (st[i][k] ?? st[i].w)) * t;
    return { w: g('w'), ht: g('ht') + (st[i].keel || 0), hb: g('hb') };
  };
  // Dorsal fins along the spine (forward = toward the head)
  const fins = [];
  for (let s = sHead - 0.5; s > 0.35; s -= s > sTail0 ? 0.52 : 0.46) fins.push(s);
  fins.forEach((s, k) => {
    const { P, T, U } = frameAt(s), sec = sectAt(s);
    const big = sstep(sHead, sNeck0 + 0.3, s) * (1 - sstep(sTail0 - 1, sTail0 - 4.5, s) * 0.55);
    const h = (0.18 + 0.48 * big) * (s < sTail0 ? Math.max(0.35, s / sTail0) : 1);
    const g = finGeo(h * 0.95, h, 0.07 + h * 0.08, { sweep: 0.55, nI: Q.fin[0], nJ: Q.fin[1], chip: 0.08, seed: k * 7 + 3 });
    const m = aimM(P.x + U.x * (sec.ht - 0.04), P.y + U.y * (sec.ht - 0.04), P.z + U.z * (sec.ht - 0.04), [T.x, T.y, T.z], [U.x, U.y, U.z]);
    B.plate.add(g, m, trunkW(s), plateC, 1, 1.4);
  });
  // Osteoderm rows (paired scutes along the back and tail) + flank scutes
  let sk = 0;
  for (let s = sHead - 0.9; s > 0.5; s -= Q.scuteStep * (s < sTail0 ? 0.85 : 1)) {
    const { P, T, X, U } = frameAt(s), sec = sectAt(s);
    const rows = s > sTail0 && s < sNeck0 ? [0.42, 0.9] : [0.55];
    for (const sd of [-1, 1]) for (const ang of rows) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const lx = sd * sa * sec.w * 0.98, ly = ca * sec.ht * 0.96;
      const pos = V(P.x + X.x * lx + U.x * ly, P.y + X.y * lx + U.y * ly, P.z + X.z * lx + U.z * ly);
      const nrm = V(X.x * lx / sec.w + U.x * ly / sec.ht, X.y * lx / sec.w + U.y * ly / sec.ht, X.z * lx / sec.w + U.z * ly / sec.ht).normalize();
      const sz = Math.min(0.42, 0.12 + sec.w * 0.24) * (ang > 0.6 ? 0.8 : 1);
      const g = scuteGeo(sz * 1.3, sz, sz * 0.4, { nR: Q.scute[0], nA: Q.scute[1], chip: 0.12, keel: 0.7, seed: sk++ });
      // scute local +Y = surface normal, +Z = along the body (toward head)
      const m = new THREE.Matrix4().lookAt(V(0, 0, 0), V(-T.x, -T.y, -T.z), nrm);
      const zx = V().setFromMatrixColumn(m, 2);
      if (zx.dot(T) < 0) m.makeBasis(V().setFromMatrixColumn(m, 0).negate(), V().setFromMatrixColumn(m, 1), zx.negate());
      m.setPosition(pos.x - nrm.x * 0.02, pos.y - nrm.y * 0.02, pos.z - nrm.z * 0.02);
      B.plate.add(g, m, trunkW(s), scuteC, 1.05, 1.3);
    }
  }
  // shoulder armour + flank scutes (body)
  for (const sd of [-1, 1]) {
    for (const [z, y, x, sz, rz] of [[1.35, 1.0, 0.92, 0.75, 0.45], [0.95, 0.72, 1.12, 0.6, 1.0], [0.15, 0.55, 1.15, 0.55, 1.2], [-0.7, 0.45, 1.05, 0.5, 1.25]]) {
      const g = scuteGeo(sz * 1.3, sz, sz * 0.25, { nR: Q.scute[0] + 1, nA: Q.scute[1] + 2, chip: 0.1, keel: 0.4, seed: sk++ });
      B.plate.add(g, new THREE.Matrix4().multiplyMatrices(BW('body'), eulerM(sd * x, y, z, -0.1, 0, -sd * rz)), one('body'), plateC, 1, 1.3);
    }
  }
  // throat ember plates (glow before the fire breath) - under neck1
  for (let i = 0; i < 5; i++) {
    const g = scuteGeo(0.26, 0.5 - i * 0.05, 0.05, { nR: 2, nA: 10, chip: 0.05, keel: 0.1, seed: 90 + i });
    B.ember.add(g, new THREE.Matrix4().multiplyMatrices(BW('neck1'), eulerM(0, -0.57 + i * 0.012, -0.15 + i * 0.27, Math.PI + 0.12, 0, 0)), one('neck1'), col(new THREE.Color('#2a1410')));
  }

  // ================= LEGS =================
  for (const side of ['L', 'R']) {
    const s = legs[side].s, n = (k) => k + side;
    const lst = [
      { p: PJ(n('th'), 0, 0.5, 0.05), w: 0.5, ht: 0.55, hb: 0.55 },
      { p: PJ(n('th')), w: 0.62, ht: 0.66, hb: 0.72 },
      { p: PJ(n('th'), 0, -0.42, -0.04), w: 0.74, ht: 0.74, hb: 0.92 },
      { p: PJ(n('th'), 0, -0.85, 0), w: 0.48, ht: 0.48, hb: 0.6 },
      { p: PJ(n('sh')), w: 0.3, ht: 0.38, hb: 0.36 },
      { p: PJ(n('sh'), 0, -0.45, 0), w: 0.26, ht: 0.3, hb: 0.34 },
      { p: PJ(n('mt')), w: 0.21, ht: 0.22, hb: 0.24 },
      { p: PJ(n('mt'), 0, -0.4, 0), w: 0.19, ht: 0.19, hb: 0.21 },
      { p: PJ(n('ft')), w: 0.2, ht: 0.22, hb: 0.2 },
      { p: PJ(n('ft'), 0, -0.12, 0.08), w: 0.22, ht: 0.22, hb: 0.18 },
    ];
    const leg = tube(lst, { rings: Q.leg[0], seg: Q.leg[1], uvAround: 4, disp: (c) => {
      const lp = c.s / c.L;
      let d = fbm3(c.P.x * 2 + c.x * 2, c.P.y * 2 + c.y * 2, c.P.z * 2, 3) * 0.03 * c.w;
      d += 0.035 * Math.pow(Math.abs(Math.sin(c.a * 2 + lp * 3)), 6) * sstep(0.05, 0.25, lp) * (1 - sstep(0.3, 0.42, lp)); // muscle separation
      d -= 0.012 * Math.pow(Math.abs(Math.sin(c.s * Math.PI / 0.09)), 10) * sstep(0.45, 0.55, lp); // scaly lower leg rings
      return d;
    } });
    const legSO = (p) => { let best = 0, bd = Infinity; for (let k = 0; k <= 300; k++) { const d = leg.curve.getPointAt(k / 300).distanceToSquared(p); if (d < bd) { bd = d; best = k; } } return (best / 300) * leg.L; };
    const lw = chainWeights([bi.body, bi[n('th')], bi[n('sh')], bi[n('mt')], bi[n('ft')]], [legSO(PJ(n('th'))) - 0.15, legSO(PJ(n('sh'))), legSO(PJ(n('mt'))), legSO(PJ(n('ft')))], 0.22);
    B.hide.add(leg.geo, I4, (p, i) => lw(leg.ringS[leg.vRing[i]]), hide({ stripes: 0.7 }));
    // thigh armour + knee spur
    B.plate.add(scuteGeo(0.85, 0.55, 0.13, { nR: Q.scute[0] + 1, nA: Q.scute[1] + 2, seed: 70 + s }), new THREE.Matrix4().multiplyMatrices(BW(n('th')), eulerM(s * 0.68, -0.3, 0.05, 0, 0, -s * 1.35)), one(n('th')), plateC, 1, 1.3);
    B.plate.add(finGeo(0.3, 0.28, 0.1, { sweep: -0.5, nI: Q.fin[0], nJ: Q.fin[1], seed: 72 + s }), new THREE.Matrix4().multiplyMatrices(BW(n('sh')), aimM(0, -0.05, 0.22, [0, -1, 0.2], [0, 0.2, 1])), one(n('sh')), plateC, 1, 1.3);
    // foot: pad + three toes with claws + dewclaw
    const FT = BW(n('ft'));
    const pad = tube([{ p: V(0, -ANKLE_H + 0.1, -0.22), w: 0.12, h: 0.1 }, { p: V(0, -ANKLE_H + 0.12, -0.05), w: 0.3, ht: 0.16, hb: 0.12 }, { p: V(0, -ANKLE_H + 0.1, 0.25), w: 0.3, ht: 0.12, hb: 0.1 }, { p: V(0, -ANKLE_H + 0.08, 0.38), w: 0.16, h: 0.08 }], { rings: Q.toe[0], seg: Q.toe[1] + 2, uvAround: 3, capStart: true, capEnd: true });
    B.hide.add(pad.geo, FT, one(n('ft')), col(PAL.back.clone().multiplyScalar(1.1)));
    for (const [tx, ty, len] of [[-0.17, -0.3, 0.62], [0, 0, 0.74], [0.17, 0.3, 0.62]]) {
      const dir = V(Math.sin(ty), -0.06, Math.cos(ty)), o = V(tx * 0.8, -ANKLE_H + 0.1, 0.12);
      const pts = [0, 0.33, 0.66, 1].map((t) => o.clone().addScaledVector(dir, t * len).add(V(0, Math.sin(t * Math.PI) * 0.04, 0)));
      const toe = tube(pts.map((p, k) => ({ p, w: 0.11 - k * 0.012, ht: 0.1 - k * 0.01, hb: 0.08 })), { rings: Q.toe[0], seg: Q.toe[1], uvAround: 2, capStart: true, capEnd: true,
        disp: (c) => 0.012 * Math.pow(Math.abs(Math.cos(c.s / len * Math.PI * 3)), 4) });
      B.hide.add(toe.geo, FT, one(n('ft')), col(PAL.back.clone().multiplyScalar(1.15)));
      const tip = pts[3];
      B.horn.add(hornGeo(0.32, 0.065, { rings: Q.horn[0] >> 1, seg: Q.horn[1] - 2, curve: -0.45, ridges: 0.5, seed: tx * 9 }), new THREE.Matrix4().multiplyMatrices(FT, aimM(tip.x, tip.y, tip.z - 0.03, [dir.x, 0.35, dir.z])), one(n('ft')), col(PAL.claw.clone().multiplyScalar(0.55)), hornR(0.32));
    }
    B.horn.add(hornGeo(0.24, 0.05, { rings: 6, seg: 8, curve: -0.35 }), new THREE.Matrix4().multiplyMatrices(FT, aimM(0, -ANKLE_H + 0.12, -0.18, [0, -0.25, -1])), one(n('ft')), col(PAL.claw.clone().multiplyScalar(0.55)), hornR(0.24));
  }

  // ================= WINGS (arm + fingers; membrane is dynamic) =================
  for (const side of ['L', 'R']) {
    const W = wings[side], s = W.s, n = 'wing' + side;
    const ast = [
      { p: PJ('body', s * 0.45, 0.92, 1.5), w: 0.3, h: 0.3 },
      { p: PJ(n), w: 0.27, h: 0.26 },
      { p: PJ(n, s * 0.7, 0, 0), w: 0.22, ht: 0.24, hb: 0.2 },
      { p: PJ(n + 'e'), w: 0.17, h: 0.17 },
      { p: PJ(n + 'e', s * 0.95, 0, 0), w: 0.13, h: 0.14 },
      { p: PJ(n + 'w'), w: 0.13, h: 0.13 },
      { p: PJ(n + 'w', 0.06, 0, 0).lerp(PJ(n + 'f2', s * 0.15, 0, 0), 0.6), w: 0.1, h: 0.1 },
    ];
    const arm = tube(ast, { rings: Q.arm[0], seg: Q.arm[1], uvAround: 3, capEnd: true, side: V(0, 0, 1), disp: (c) => fbm3(c.P.x * 3, c.P.y * 3 + c.y * 3, c.P.z * 3) * 0.015 + 0.02 * gauss((c.s - 0.9) ** 2, 0.3) });
    const aSO = (p) => { let best = 0, bd = Infinity; for (let k = 0; k <= 300; k++) { const d = arm.curve.getPointAt(k / 300).distanceToSquared(p); if (d < bd) { bd = d; best = k; } } return (best / 300) * arm.L; };
    const aw = chainWeights([bi.body, bi[n], bi[n + 'e'], bi[n + 'w']], [aSO(PJ(n)), aSO(PJ(n + 'e')), aSO(PJ(n + 'w'))], 0.18);
    B.hide.add(arm.geo, I4, (p, i) => aw(arm.ringS[arm.vRing[i]]), hide({ stripes: 0 }));
    // fingers
    W.f.forEach((fb, i) => {
      const fn = n + 'f' + (i + 1), len = FINGERS[i];
      const fst = [0, 0.04, 0.3, 0.6, 0.85, 1].map((t, k) => ({ p: PJ(fn, s * t * len, 0, 0), w: [0.085, 0.08, 0.065, 0.05, 0.035, 0.018][k], h: [0.085, 0.08, 0.065, 0.05, 0.035, 0.018][k] }));
      const fg = tube(fst, { rings: Q.arm[0] - 4, seg: Math.max(6, Q.arm[1] - 4), uvAround: 2, side: V(0, 1, 0), disp: (c) => 0.012 * gauss(((c.s / c.L) - 0.33) ** 2, 0.05) + 0.01 * gauss(((c.s / c.L) - 0.66) ** 2, 0.04) });
      const fw = chainWeights([bi[n + 'w'], bi[fn]], [0.06], 0.05);
      B.hide.add(fg.geo, I4, (p, k) => fw(fg.ringS[fg.vRing[k]]), col(PAL.back.clone().multiplyScalar(1.2)));
    });
    // thumb claw at the wrist
    B.horn.add(hornGeo(0.45, 0.08, { rings: Q.horn[0] >> 1, seg: Q.horn[1] - 2, curve: -0.4, ridges: 0.6 }), new THREE.Matrix4().multiplyMatrices(BW(n + 'e'), aimM(s * 1.9, 0.02, 0, [s * 0.3, -0.3, 1])), one(n + 'e'), hornC(0.45), hornR(0.45));
    B.plate.add(finGeo(0.6, 0.28, 0.08, { sweep: 0.3, nI: Q.fin[0], nJ: Q.fin[1], seed: 80 + s }), new THREE.Matrix4().multiplyMatrices(BW(n), aimM(s * 0.55, 0.16, 0, [s, 0, 0], [0, 1, 0])), one(n), plateC, 1, 1.3);
  }

  // ================= HEAD =================
  const HB = BW('head');
  const headM = (m) => new THREE.Matrix4().multiplyMatrices(HB, m);
  const skullSt = [[-0.45, 0.12, 0.46, 0.46, 0.38, 0], [-0.08, 0.14, 0.62, 0.5, 0.34, 0.06], [0.42, 0.12, 0.55, 0.42, 0.28, 0.08], [0.95, 0.04, 0.42, 0.32, 0.23, 0.06], [1.42, -0.02, 0.32, 0.25, 0.19, 0.04], [1.7, -0.05, 0.22, 0.17, 0.15, 0.02], [1.86, -0.07, 0.08, 0.07, 0.06, 0]];
  const skullDisp = (c) => {
    const x = c.P.x + c.X.x * c.x, y = c.P.y + c.U.y * c.y, z = c.P.z + c.U.z * c.y; // head-local (frame ~axis aligned)
    let d = fbm3(x * 4, y * 4, z * 4, 2) * 0.012;
    for (const sd of [-1, 1]) {
      d += 0.1 * gauss((x - sd * 0.36) ** 2 + (y - 0.42) ** 2 * 2 + (z - 0.42) ** 2 * 0.6, 0.17); // brow ridge
      d -= 0.055 * gauss((x - sd * 0.45) ** 2 + (y - 0.26) ** 2 + (z - 0.6) ** 2, 0.1); // eye socket
      d += 0.06 * gauss((x - sd * 0.58) ** 2 + (y - 0.02) ** 2 + (z + 0.05) ** 2, 0.2); // jaw muscle
      d -= 0.035 * gauss((x - sd * 0.1) ** 2 + (y - 0.12) ** 2 + (z - 1.66) ** 2, 0.05); // nostril
      d += 0.015 * gauss((x - sd * 0.28) ** 2 * 3 + (y + 0.06) ** 2 * 20, 0.25) * sstep(0.2, 0.5, z); // lip line
    }
    return d;
  };
  const skull = tube(skullSt.map(([z, y, w, ht, hb, keel]) => ({ p: V(0, y, z), w, ht, hb, keel, sq: 0.95 })), { rings: Q.skull[0], seg: Q.skull[1], uvAround: 13, disp: skullDisp, capEnd: true });
  const inMouth = (p, nn) => p.y < 0.0 && nn.y < -0.55 && Math.abs(p.x) < 0.3 && p.z > -0.1;
  const skullPaint = (p, nn, out, pl) => {
    paintHide(p, nn, out, { stripes: 0.4 }); out.multiplyScalar(BRIGHT);
    for (const sd of [-1, 1]) if (gauss((pl.x - sd * 0.1) ** 2 + (pl.y - 0.12) ** 2 + (pl.z - 1.66) ** 2, 0.045) > 0.5) out.multiplyScalar(0.25);
  };
  const [skH, skF] = splitTris(skull.geo, (p, nn) => inMouth(p, nn));
  B.hide.add(skH, HB, one('head'), skullPaint, (p, pl) => (pl.z > 1.4 ? 0.75 : 1));
  B.flesh.add(skF, HB, one('head'), col(PAL.mouth.clone().multiplyScalar(1.6)), 0.8);
  // jaw
  const JB = BW('jaw');
  const jawT = tube([[-0.28, -0.1, 0.43, 0.12, 0.2], [0.3, -0.13, 0.46, 0.12, 0.24], [0.95, -0.11, 0.36, 0.1, 0.17], [1.5, -0.1, 0.24, 0.08, 0.12], [1.74, -0.1, 0.11, 0.05, 0.06]].map(([z, y, w, ht, hb]) => ({ p: V(0, y, z), w, ht, hb, sq: 1.1 })),
    { rings: Q.jaw[0], seg: Q.jaw[1], uvAround: 10, capStart: true, capEnd: true, disp: (c) => fbm3(c.P.z * 4, c.x * 4, c.y * 4, 2) * 0.01 + 0.03 * gauss((c.P.z + 0.1) ** 2, 0.25) * Math.abs(Math.sin(c.a)) });
  const [jH, jF] = splitTris(jawT.geo, (p, nn) => nn.y > 0.5 && Math.abs(p.x) < 0.27);
  B.hide.add(jH, JB, one('jaw'), hide({ stripes: 0.2 }));
  B.flesh.add(jF, JB, one('jaw'), col(PAL.mouth.clone().multiplyScalar(1.15)), 0.8);
  // tongue
  const tongue = tube([{ p: V(0, -0.02, 0.05), w: 0.18, ht: 0.06, hb: 0.04 }, { p: V(0, -0.0, 0.6), w: 0.16, ht: 0.07, hb: 0.04 }, { p: V(0, -0.02, 1.15), w: 0.1, ht: 0.05, hb: 0.03 }, { p: V(0, -0.04, 1.32), w: 0.03, h: 0.02 }],
    { rings: Q.jaw[0] >> 1, seg: Q.jaw[1], uvAround: 3, capStart: true, disp: (c) => -0.012 * Math.max(0, -Math.cos(c.a)) * gauss(c.x * c.x, 0.03) });
  B.flesh.add(tongue.geo, JB, one('jaw'), col(new THREE.Color('#7a2b2b')), 0.6);
  // teeth + gums (upper on the head, lower on the jaw)
  const toothRow = (bone, BM, up, rowY, rowZ0, step, xs) => {
    for (const sd of [-1, 1]) {
      const gumPts = [];
      for (let i = 0; i < Q.teeth; i++) {
        const t = i / (Q.teeth - 1);
        const z = rowZ0 + t * step * 7, x = sd * (xs - t * 0.17) * 0.9, y = rowY(z);
        gumPts.push({ p: V(x * 0.94, y + up * -0.015, z), w: 0.045, ht: 0.03, hb: 0.03 });
        const big = i === Math.round(Q.teeth * 0.72);
        const len = big ? 0.26 : 0.1 + 0.06 * Math.sin(t * Math.PI) + (i % 2) * 0.02;
        const g = hornGeo(len, big ? 0.05 : 0.032, { rings: 4, seg: 6, curve: -0.25, ridges: 0, tipR: 0.003 });
        B.horn.add(g, new THREE.Matrix4().multiplyMatrices(BM, aimM(x, y, z, [sd * 0.08, up, -0.25], [0, 0, -1])), one(bone), col(PAL.teeth.clone().multiplyScalar(0.92), 0.04), 0.6);
      }
      const gum = tube(gumPts, { rings: Q.teeth * 2, seg: 6, uvAround: 2 });
      B.flesh.add(gum.geo, BM, one(bone), col(new THREE.Color('#3e1814')), 0.7);
    }
  };
  toothRow('head', HB, -1, (z) => -0.03 - (z - 0.25) * 0.11, 0.25, 0.2, 0.36);
  toothRow('jaw', JB, 1, (z) => -0.04, 0.35, 0.19, 0.34);
  // eyelids + closed-lid skin behind the eyeballs
  const eyes = {};
  for (const sd of [-1, 1]) {
    const em = aimM(sd * 0.43, 0.27, 0.6, [sd * 0.6, 0.1, 1]);
    const lidU = new THREE.SphereGeometry(0.105, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.4); lidU.rotateX(-0.25);
    const lidD = new THREE.SphereGeometry(0.1, 14, 5, 0, Math.PI * 2, Math.PI * 0.68, Math.PI * 0.32);
    const back = new THREE.SphereGeometry(0.075, 12, 8);
    for (const g of [lidU, lidD, back]) g.scale(1, 0.75, 1.15);
    for (const g of [lidU, lidD]) B.hide.add(g, headM(em), one('head'), col(PAL.back.clone().multiplyScalar(1.2)), 0.8);
    B.hide.add(back, headM(em), one('head'), col(PAL.flank.clone().multiplyScalar(0.9)), 0.8);
    const eg = new THREE.SphereGeometry(0.085, 20, 14); eg.scale(1, 0.72, 1.12);
    const eye = new THREE.Mesh(eg, mats.eye);
    eye.matrixAutoUpdate = true;
    em.decompose(eye.position, eye.quaternion, eye.scale);
    head.add(eye);
    eyes[sd < 0 ? 'R' : 'L'] = eye;
  }
  // brow and cheek scutes, crest
  for (const sd of [-1, 1]) {
    B.plate.add(scuteGeo(0.55, 0.26, 0.08, { nR: Q.scute[0], nA: Q.scute[1], seed: 60 + sd }), headM(eulerM(sd * 0.35, 0.47, 0.42, -0.15, sd * 0.25, -sd * 0.45)), one('head'), plateC, 0.9, 1.4);
    B.plate.add(scuteGeo(0.45, 0.22, 0.06, { nR: Q.scute[0], nA: Q.scute[1], seed: 62 + sd }), headM(eulerM(sd * 0.55, 0.12, 0.2, 0, sd * 0.2, -sd * 1.2)), one('head'), plateC, 0.9, 1.4);
    B.plate.add(scuteGeo(0.4, 0.18, 0.05, { nR: Q.scute[0], nA: Q.scute[1], seed: 64 + sd }), new THREE.Matrix4().multiplyMatrices(JB, eulerM(sd * 0.33, -0.3, 0.45, 0.2, 0, sd * 2.2)), one('jaw'), plateC, 0.9, 1.4);
  }
  for (let i = 0; i < 3; i++) B.plate.add(finGeo(0.28, 0.24 - i * 0.05, 0.05, { sweep: 0.6, nI: Q.fin[0], nJ: Q.fin[1], seed: 66 + i }), headM(aimM(0, 0.58 - i * 0.04, 0.3 - i * 0.3, [0, 0, 1])), one('head'), plateC, 1, 1.3);
  // horns: intact (hornA) and broken (hornB) sets
  const horns = (broken, bone) => {
    const hb = one(bone);
    for (const sd of [-1, 1]) {
      const L1 = 1.75, L2 = 0.75;
      B.horn.add(hornGeo(L1, 0.19, { rings: Q.horn[0], seg: Q.horn[1], curve: 0.32, ridges: 1, flutes: 1, broken: broken ? 0.42 : 0, seed: 3 + sd }), headM(aimM(sd * 0.34, 0.4, -0.15, [sd * 0.38, 0.28, -1])), hb, hornC(L1), hornR(L1));
      B.horn.add(hornGeo(L2, 0.11, { rings: Q.horn[0] >> 1, seg: Q.horn[1] - 2, curve: 0.12, ridges: 1, broken: broken ? 0.45 : 0, seed: 5 + sd }), headM(aimM(sd * 0.52, 0.05, -0.2, [sd * 0.9, -0.15, -0.75])), hb, hornC(L2), hornR(L2));
    }
    B.horn.add(hornGeo(0.48, 0.12, { rings: 6, seg: Q.horn[1] - 2, curve: -0.15, ridges: 0.6, broken: broken ? 0.5 : 0, seed: 9 }), headM(aimM(0, 0.22, 1.18, [0, 0.85, 0.5], [0, 0, -1])), hb, hornC(0.48), hornR(0.48));
  };
  horns(false, 'hornA');
  horns(true, 'hornB');
  // mouth glow (fire breath) - ember material
  const mg = new THREE.SphereGeometry(1, 10, 6); mg.scale(0.2, 0.08, 0.5);
  B.ember.add(mg, headM(eulerM(0, -0.12, 0.6)), one('head'), col(new THREE.Color('#2a1410')));

  // ================= TAIL CLUB =================
  const T5 = BW('tail5');
  const club = tube([[-0.45, 0.24], [-0.72, 0.5], [-1.05, 0.62], [-1.38, 0.44], [-1.6, 0.1]].map(([z, w], k) => ({ p: V(0, 0, z), w, ht: w * 0.82, hb: w * 0.72, sq: 1.2 })),
    { rings: Q.jaw[0], seg: Q.jaw[1], uvAround: 4, capStart: true, capEnd: true, side: V(1, 0, 0), disp: (c) => fbm3(c.P.z * 3 + c.x * 3, c.x * 3, c.y * 3, 3) * 0.09 + 0.05 * Math.pow(Math.abs(Math.cos(c.a * 2)), 6) });
  B.plate.add(club.geo, T5, one('tail5'), (p, nn, out) => { out.copy(PAL.plate).multiplyScalar(1.6 * (0.85 + (noise3(p.x * 4, p.y * 4, p.z * 4) * 0.5 + 0.5) * 0.3)); }, 1.1, 1.2);
  const spikes = [[0, 1, 0.2], [0.85, 0.5, 0], [-0.85, 0.5, 0], [0.7, -0.35, 0.1], [-0.7, -0.35, 0.1], [0, 0.6, -0.6], [0.5, 0.85, -0.3], [-0.5, 0.85, -0.3]];
  spikes.forEach(([x, y, zb], k) => {
    const len = k === 5 ? 0.7 : 0.55;
    B.horn.add(hornGeo(len, 0.13, { rings: Q.horn[0] >> 1, seg: Q.horn[1] - 2, curve: -0.1, ridges: 1, seed: k }), new THREE.Matrix4().multiplyMatrices(T5, aimM(x * 0.42, y * 0.36, -1.0 + zb, [x, y, -0.7 + zb], [0, 0, -1])), one('tail5'), hornC(len), hornR(len));
  });
  B.horn.add(hornGeo(0.55, 0.16, { rings: 8, seg: Q.horn[1] - 2, ridges: 1 }), new THREE.Matrix4().multiplyMatrices(T5, aimM(0, 0, -1.6, [0, 0.1, -1])), one('tail5'), hornC(0.55), hornR(0.55));

  // ================= STUMP CAP (shown when the tail is cut) =================
  const capR = TAIL_R[4] * 1.04;
  const ragged = (r, seed, face) => { // flesh disc with ragged rim, facing +Z (face=1) or -Z
    const g = new THREE.CircleGeometry(r, 18, 0, Math.PI * 2);
    const p = g.attributes.position;
    for (let i = 1; i < p.count; i++) { const k = 1 + (noise3(i * 1.7, seed, 0) * 0.18); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, (noise3(i, seed, 2) * 0.04)); }
    p.setZ(0, 0.05);
    if (face < 0) g.rotateY(Math.PI);
    g.computeVertexNormals();
    return g;
  };
  B.flesh.add(ragged(capR, 1, -1), BW('stump'), one('stump'), (p, nn, out, pl) => out.copy(PAL.flesh).lerp(new THREE.Color('#3a0c08'), sstep(0.6, 1, Math.hypot(pl.x, pl.y) / capR)).multiplyScalar(1.3), 0.5);
  B.horn.add(hornGeo(0.08, 0.075, { rings: 2, seg: 8, broken: 0.9 }), new THREE.Matrix4().multiplyMatrices(BW('stump'), aimM(0, 0.02, -0.02, [0, 0, -1])), one('stump'), col(PAL.bone), 0.8);

  // ================= Build meshes =================
  const skeleton = new THREE.Skeleton(bones);
  const meshes = {};
  for (const [k, b] of Object.entries(B)) {
    if (!b.count) continue;
    const m = new THREE.SkinnedMesh(b.build(), mats[k]);
    m.castShadow = k !== 'ember'; m.receiveShadow = true; m.frustumCulled = false;
    root.add(m);
    m.bind(skeleton, new THREE.Matrix4());
    meshes[k] = m;
  }
  meshes.eyeL = eyes.L; meshes.eyeR = eyes.R;
  // severed tail piece (static) built from the tail4/tail5 part of the skinned geometry
  const toT4 = BW('tail4').clone().invert();
  const sevGeos = ['hide', 'plate', 'horn'].map((k) => [k, B[k].extract([bi.tail4, bi.tail5], toT4)]);
  const sevCap = ragged(capR, 2, 1);
  const makeSevered = () => {
    const g = new THREE.Group();
    for (const [k, geo] of sevGeos) { const m = new THREE.Mesh(geo, mats[k]); m.castShadow = m.receiveShadow = true; g.add(m); }
    const cap = new THREE.Mesh(sevCap, mats.flesh); cap.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(sevCap.attributes.position.count * 3).fill(0).map((_, i) => [0.55, 0.14, 0.11][i % 3]), 3));
    if (!sevCap.attributes.aRough) sevCap.setAttribute('aRough', new THREE.Float32BufferAttribute(new Array(sevCap.attributes.position.count).fill(0.5), 1));
    g.add(cap);
    return g;
  };

  // Restore the rest pose (wings folded) and hide the alternate parts.
  rig.apply({});
  hornB.scale.setScalar(1e-4); stump.scale.setScalar(1e-4);
  root.updateMatrixWorld(true);

  // Wing membranes (dynamic)
  const membranes = {};
  for (const side of ['L', 'R']) { membranes[side] = new Membrane(mats.memb, Q.memb); root.add(membranes[side].mesh); }

  return { root, rig, mats, meshes, legs, wings, tails, membranes, bones: { hornA, hornB, stump }, makeSevered, skeleton, quality };
}

// Split a geometry's triangles by a predicate on (centroid, face normal) -> [rest, matched].
function splitTris(geo, pred) {
  const p = geo.attributes.position, idx = geo.index.array;
  const A = [], Bm = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), cen = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(p, idx[i]); b.fromBufferAttribute(p, idx[i + 1]); c.fromBufferAttribute(p, idx[i + 2]);
    cen.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    nn.subVectors(b, a).cross(c.clone().sub(a)).normalize();
    (pred(cen, nn) ? Bm : A).push(idx[i], idx[i + 1], idx[i + 2]);
  }
  const g1 = geo.clone(), g2 = geo.clone();
  g1.setIndex(A); g2.setIndex(Bm);
  return [g1, g2];
}
