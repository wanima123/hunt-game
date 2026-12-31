// Bow ("弓"): ranged weapon with a 3-level draw, charge-step rhythm and the evasive
// dodge-slash 「流し斬り」.
//
//   斬 attack tap  : quick shot at the current level (min draw 14 f)
//   斬 hold        : draw & aim (slow strafe, stamina 12/s). Lv1 → Lv2 at 27 f (0.45 s) → Lv3 at 60 f (1.0 s),
//                    full draw at 96 f (1.6 s, ×1.15). Release fires.
//   charge-step    : 斬 again within the follow-up window after a shot → next draw starts one level higher (cap 3).
//                    Rolling keeps the step (the window is frozen during the roll).
//   薙 wide        : 流し斬り — a quick evasive step (stick direction, default back): 13 i-frames, 26 f total,
//                    stamina 15, chains into aiming from f12. If the i-frames evade a monster attack ("perfect"):
//                    event 'perfectDodge', the bow glows and the next volley deals ×1.3 (expires after 5 s).
//   Shot types     : Lv1 2 rapid arrows (MV 6 each), Lv2 3-arrow fan (MV 5), Lv3 4-arrow fan (MV 5). 50 m/s, slight gravity.
//                    Critical distance 7–16 m of travel ×1.5, otherwise ×0.8.
import * as THREE from 'three';
import { sampleClip, addPose } from '../../core/rig.js';
import { approachAngle, angleDiff } from '../../core/mathx.js';
import { k, commonClips, tinted } from './common.js';
import { Parts, G, makeMats } from '../body.js';
import { arrowParts, mergeAttrs } from '../arrows.js';

export const BOW = {
  LV_T: [0, 0, 27, 60], FULL: 96, MIN_DRAW: 14,
  SPEED: 50, GRAVITY: 3.2,
  SHOTS: { 1: { n: 2, mv: 6, spread: 0, seq: 5 }, 2: { n: 3, mv: 5, spread: 0.045 }, 3: { n: 4, mv: 5, spread: 0.055 } },
  FULL_MUL: 1.15, PERFECT_MUL: 1.3, PERFECT_FRAMES: 300, DODGE_IFRAMES: 13,
  CRIT_MIN: 7, CRIT_MAX: 16, CRIT_MUL: 1.5, OFF_MUL: 0.8,
  STEP_WINDOW: 40, DODGE_STAMINA: 15, DRAW_STAMINA: 12,
};

// ---------------------------------------------------------------------------
// Poses (FK-solved: bow grip/limb axis/arrow direction for the left hand, right hand position)
// ---------------------------------------------------------------------------
const P = {};
P.IDLE = { hips: [0, -0.1, 0], spine: [0.06, 0, 0], chest: [0.04, 0.05, 0], neck: [-0.05, 0.04, 0], head: [-0.04, 0, 0], uaR: [0.36, -0.07, -0.1], faR: [-1.18, 0, 0], hR: [0, 0, 0], uaL: [0.36, 0.07, 0.13], faL: [-1.38, 0.09, 0], hL: [-0.3, 0.19, 0.05], thR: [0.22, 0, 0.08], shR: [0.28, 0, 0], ftR: [-0.12, 0, 0], thL: [-0.32, 0, -0.06], shL: [0.3, 0, 0], ftL: [0.04, 0, 0], 'hips@p': [0, -0.04, 0] };
P.DRAW0 = { hips: [0, -0.55, 0], spine: [0.04, -0.25, 0], chest: [-0.02, -0.2, 0], neck: [-0.01, 0.85, 0], head: [-0.05, 0, 0], uaR: [-1.86, 0.54, 0.9], faR: [-0.94, 0, 0], hR: [0, 0, 0], uaL: [-1.09, 0.49, 0.64], faL: [-1.94, 0.09, 0], hL: [1.23, 0.18, 0.31], thR: [0.18, 0, 0.14], shR: [0.15, 0, 0], ftR: [-0.05, 0, 0], thL: [-0.28, 0, -0.12], shL: [0.2, 0, 0], ftL: [0.05, 0, 0], 'hips@p': [0, -0.06, 0] };
P.AIM = { hips: [0, -0.55, 0], spine: [0.04, -0.25, 0], chest: [-0.02, -0.2, 0], neck: [-0.01, 0.85, 0], head: [-0.05, 0, 0], uaR: [-2.12, 0.37, 0.9], faR: [-2.24, 0, 0], hR: [0, 0, 0], uaL: [-1.49, 0.41, 0.58], faL: [-1.46, 0.12, 0], hL: [1.12, -0.23, 0.44], thR: [0.18, 0, 0.14], shR: [0.15, 0, 0], ftR: [-0.05, 0, 0], thL: [-0.28, 0, -0.12], shL: [0.2, 0, 0], ftL: [0.05, 0, 0], 'hips@p': [0, -0.06, 0] };
P.SHOT = { hips: [0, -0.55, 0], spine: [0.04, -0.25, 0], chest: [-0.02, -0.2, 0], neck: [-0.01, 0.85, 0], head: [-0.05, 0, 0], uaR: [-2.02, 0.26, -0.76], faR: [-2.28, 0, 0], hR: [0, 0, 0], uaL: [-1.59, 0.39, 0.6], faL: [-1.33, 0.03, 0], hL: [1.02, -0.21, 0.36], thR: [0.18, 0, 0.14], shR: [0.15, 0, 0], ftR: [-0.05, 0, 0], thL: [-0.28, 0, -0.12], shL: [0.2, 0, 0], ftL: [0.05, 0, 0], 'hips@p': [0, -0.06, 0] };
P.DODGE = { hips: [0, -0.2, 0], spine: [0.35, -0.2, 0], chest: [0.2, -0.1, 0], neck: [-0.28, 0.43, 0], uaR: [0.02, -0.15, -0.08], faR: [-2.39, 0, 0], hR: [0, 0, 0], uaL: [-0.29, 1.6, 0.87], faL: [-2.42, 0.95, 0], hL: [-0.06, 1.01, 0.19], thR: [-0.7, 0, 0.15], shR: [1.2, 0, 0], ftR: [-0.4, 0, 0], thL: [-0.9, 0, -0.15], shL: [1.3, 0, 0], ftL: [-0.4, 0, 0], 'hips@p': [0, -0.24, 0] };
export const IDLE = P.IDLE;

const common = commonClips(IDLE);
export const CLIPS = {
  aim: { len: 12, keys: [k(0, IDLE), k(6, P.DRAW0, 'out'), k(12, P.AIM, 'inout')] },
  shot: { len: 24, keys: [k(0, P.AIM), k(3, P.SHOT, 'out'), k(13, P.SHOT), k(24, IDLE, 'inout')] },
  dodge: { len: 26, keys: [k(0, IDLE), k(4, P.DODGE, 'out'), k(11, P.DODGE), k(26, IDLE, 'inout')] },
  ...common.clips,
};

// "Moves" (the hunter's attack state runs one of these sub-moves; cancel.* are read by tools/bots)
export const MOVES = {
  aim: { clip: 'aim', cancel: { roll: 0, attack: 999, wide: 0 }, end: 1e9 },
  shot: { clip: 'shot', cancel: { roll: 3, attack: 10, wide: 3 }, end: 24 },
  dodge: { clip: 'dodge', cancel: { roll: 14, attack: 12, wide: 18 }, end: 26 },
};

// ---------------------------------------------------------------------------
// Model: recurve bow with bladed outer limbs (left hand), quiver on the back.
// Bow-local frame = left hand frame: limbs along ±Z, string side +Y (toward the archer), arrows fly along -Y.
// ---------------------------------------------------------------------------
const LIMB = 0.72;
const limbPt = (t, s, p) => p.set(0, -0.045 * t + 0.165 * t * t, s * (0.07 + (LIMB - 0.07) * t)); // s = +1 upper, -1 lower

function buildModel({ rig, color }) {
  const handL = rig.joints.hL, chest = rig.joints.chest;
  const col = (base, t) => tinted(THREE, base, color, t);
  const wood = '#4a3626', horn = '#3a2c22', accent = col('#8f7448', 0.5), blade = col('#c0c6cc', 0.12);
  const T = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));

  const bow = new THREE.Group();
  handL.add(bow);
  bow.position.set(0, -0.04, 0);
  const B = new Parts();
  // Riser + grip wrap
  B.add(G.box(0.03, 0.05, 0.2, 0.01), 'wood', wood, T(0, 0.005, 0));
  const wrap = [];
  for (let i = 0; i <= 6; i++) wrap.push([i % 2 ? 0.02 : 0.023, -0.055 + i * 0.018]);
  B.add(G.lathe(wrap, 8).rotateX(Math.PI / 2), 'leather', '#5a3d28', T(0, 0.01, 0));
  B.add(G.box(0.036, 0.02, 0.05, 0.006), 'metal', accent, T(0, -0.022, 0.09));
  B.add(G.box(0.036, 0.02, 0.05, 0.006), 'metal', accent, T(0, -0.022, -0.09));
  for (const s of [1, -1]) {
    B.add(G.horn((t, p) => limbPt(t, s, p), 0.022, 10, 6, 0.35).scale(0.75, 1, 1), 'wood', horn);
    // Blade fins along the outer limb (the cutting edge for 流し斬り), facing the target (-Y)
    for (let i = 0; i < 4; i++) {
      const t0 = 0.45 + i * 0.13, p0 = limbPt(t0, s, new THREE.Vector3()), p1 = limbPt(t0 + 0.13, s, new THREE.Vector3());
      const len = p0.distanceTo(p1), mid = p0.clone().add(p1).multiplyScalar(0.5);
      const ang = Math.atan2(p1.y - p0.y, p1.z - p0.z);
      const fin = G.plate(0.006, 0.035 - i * 0.004, len * 1.08, { sx: 1, sy: 1 });
      B.add(fin, 'steel', blade, T(0, mid.y - 0.03, mid.z, -ang, 0, 0));
    }
    const tip = limbPt(1, s, new THREE.Vector3());
    B.add(G.sphere(0.016, 6, 5), 'metal', accent, T(0, tip.y, tip.z));
    B.add(G.horn((t, p) => p.set(0, tip.y + t * 0.03, tip.z + s * t * 0.06), 0.012, 3, 5), 'shell', '#cfc4ad');
  }
  B.build(bow, makeMats());
  // String (rest: straight tip to tip; drawn: via the nock point)
  const tipU = limbPt(1, 1, new THREE.Vector3()), tipD = limbPt(1, -1, new THREE.Vector3());
  const sg = new THREE.BufferGeometry().setFromPoints([tipU, new THREE.Vector3(0, tipU.y, 0), tipD]);
  const string = new THREE.Line(sg, new THREE.LineBasicMaterial({ color: '#efe6cf' }));
  string.frustumCulled = false;
  bow.add(string);
  // Nocked arrow (visible while drawing)
  const AP = arrowParts();
  const ag = mergeAttrs(AP.kinds().map((kd) => AP.merge(kd, null)));
  const nocked = new THREE.Mesh(ag, makeMats().wood.clone());
  nocked.castShadow = true;
  nocked.visible = false;
  bow.add(nocked);
  // Glow on the bow while charged
  const glowMat = new THREE.MeshBasicMaterial({ color: '#ffd28a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 1.3), glowMat);
  glow.position.y = 0.04; glow.visible = false;
  bow.add(glow);

  // Quiver on the back (chest bone)
  const Q = new Parts();
  const qm = T(0.07, 0.1, -0.2, 0.25, 0, -0.5);
  Q.add(G.ring([[0.05, 0.25], [0.055, -0.22]], 0.006, 10), 'leather', '#5a3d28', qm);
  Q.add(new THREE.CircleGeometry(0.05, 10).rotateX(Math.PI / 2).translate(0, -0.22, 0), 'leather', '#3a281c', qm);
  Q.add(G.ring([[0.058, 0.2], [0.058, 0.17]], 0.006, 10), 'metal', accent, qm);
  Q.add(G.ring([[0.058, -0.15], [0.058, -0.18]], 0.006, 10), 'metal', accent, qm);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05, r = 0.025;
    const m = qm.clone().multiply(T(Math.sin(a) * r, 0.3, Math.cos(a) * r, 0.05 * Math.cos(a), 0, 0.05 * Math.sin(a)));
    Q.add(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 4), 'wood', '#8a6a44', m.clone().multiply(T(0, -0.04, 0)));
    for (const rr of [0, Math.PI / 2]) Q.add(G.box(0.002, 0.08, 0.035), 'cloth', i % 2 ? '#8a3a2a' : '#d6ccbb', m.clone().multiply(T(0, 0.02, 0, 0, rr, 0)));
  }
  Q.add(G.box(0.03, 0.5, 0.008, 0.003), 'leather', '#3a281c', T(-0.02, 0.1, -0.205, 0.1, 0, 0.62)); // strap
  Q.build(chest, makeMats());

  // Hit/trail points along the bladed upper limb (bow local)
  const bladePts = [0.3, 0.48, 0.66, 0.84, 1.0].map((t) => limbPt(t, 1, new THREE.Vector3()).add(new THREE.Vector3(0, -0.03, 0)));
  return { sword: bow, bladePts, glowMat, glow, bowString: string, nocked, tipU, tipD };
}

// ---------------------------------------------------------------------------
// Logic
// ---------------------------------------------------------------------------
const st = (h) => h.bow || (h.bow = { step: 1, stepT: 0, lastLevel: 0, perfect: 0, queue: null, dodgeX: 0, dodgeZ: 0 });
const levelAt = (t) => (t >= BOW.LV_T[3] ? 3 : t >= BOW.LV_T[2] ? 2 : 1);

function startAim(h, c, startLv, blend = 4) {
  const b = st(h);
  b.startLv = Math.max(1, Math.min(3, startLv));
  h.yaw = c.aimYaw;
  h.chargeHeld = 0; h.chargeLevel = 0;
  h.startMove('aim', blend);
}

function startDodge(h, c) {
  const b = st(h);
  if (b.stepT > 0) b.stepT = 999; // an active charge-step is held through the dodge (not raised)
  if (c.mag > 0.1) { b.dodgeX = c.dirX / c.mag; b.dodgeZ = c.dirZ / c.mag; } else { b.dodgeX = -Math.sin(h.yaw); b.dodgeZ = -Math.cos(h.yaw); }
  // Face the target (lock) so the slash lands; otherwise keep facing.
  const lt = c.ctx.lockTarget;
  if (lt) h.yaw = Math.atan2(lt.x - h.pos.x, lt.z - h.pos.z);
  h.stamina -= BOW.DODGE_STAMINA; h.staminaDelay = 40;
  h.iframes = BOW.DODGE_IFRAMES;
  b.perfectArmed = true;
  h.chargeHeld = 0; h.chargeLevel = 0;
  h.startMove('dodge', 3);
  h.events.push({ type: 'roll', back: true }, { type: 'bowDodge' });
}

const curStep = (h) => { const b = st(h); return b.stepT > 0 ? b.step : 1; };

function neutral(h, c) {
  const { input } = c;
  const b = st(h);
  if (b.stepT > 0 && b.stepT < 999) b.stepT--;
  if (b.stepT === 0) b.step = 1;
  if (input.pressed('attack', 6)) { input.consume('attack'); startAim(h, c, curStep(h)); return true; }
  if (input.pressed('wide', 6) && h.stamina >= 10) { input.consume('wide'); startDodge(h, c); return true; }
  return false;
}

function rollAttack(h, c) {
  if (c.input.pressed('attack', 8)) { c.input.consume('attack'); h._endRoll(); startAim(h, c, curStep(h), 4); return true; }
  if (c.input.pressed('wide', 8) && h.stamina >= 10) { c.input.consume('wide'); h._endRoll(); startDodge(h, c); return true; }
  return false;
}

// Aim direction from the bow: lock target, else aim assist toward the nearest monster hurt sphere in a cone,
// else camera forward. Compensates gravity.
const _o = new THREE.Vector3(), _t = new THREE.Vector3(), _dir = new THREE.Vector3(), _tmp = new THREE.Vector3();
function aimDir(h, c, out) {
  h.sword.getWorldPosition(_o);
  _o.y += 0.02;
  const lt = c.ctx.lockTarget;
  let target = null;
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
  const hints = h.aimHints;
  if (hints && hints.length) {
    let best = null, bestA = lt ? 0.12 : 0.26; // ~7° with lock, ~15° free
    const refX = lt ? lt.x - _o.x : fx, refZ = lt ? lt.z - _o.z : fz;
    const refL = Math.hypot(refX, refZ) || 1;
    for (const s of hints) {
      const dx = s.w.x - _o.x, dz = s.w.z - _o.z, dl = Math.hypot(dx, dz);
      if (dl > 45 || dl < 0.5) continue;
      const a = Math.acos(Math.max(-1, Math.min(1, (dx * refX + dz * refZ) / (dl * refL))));
      if (a < bestA) { bestA = a; best = s; }
    }
    if (best) target = _t.copy(best.w);
  }
  if (!target && lt) target = _t.copy(lt);
  if (!target) target = _t.set(_o.x + fx * 30, _o.y + 0.5, _o.z + fz * 30);
  const d = Math.hypot(target.x - _o.x, target.z - _o.z), tt = d / BOW.SPEED;
  target.y += 0.5 * BOW.GRAVITY * tt * tt;
  out.copy(target).sub(_o).normalize();
  return _o;
}

function fire(h, c, level, full) {
  const b = st(h);
  const S = BOW.SHOTS[level];
  const bonus = (full ? BOW.FULL_MUL : 1) * (b.perfect ? BOW.PERFECT_MUL : 1);
  const origin = aimDir(h, c, _dir);
  const yaw0 = Math.atan2(_dir.x, _dir.z), flat = Math.hypot(_dir.x, _dir.z), dy = _dir.y;
  const n = S.seq ? 1 : S.n;
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * S.spread;
    _tmp.set(Math.sin(yaw0 + off) * flat, dy, Math.cos(yaw0 + off) * flat);
    h.arrows.fire(origin, _tmp, BOW.SPEED, S.mv * bonus, level);
  }
  b.queue = S.seq ? { t: S.seq, left: S.n - 1, mv: S.mv * bonus, level } : null;
  if (b.perfect) h.events.push({ type: 'perfectShot', level });
  b.perfect = 0;
  b.lastLevel = level;
  b.step = 1; b.stepT = 0;
  h.yaw = yaw0;
  h.events.push({ type: 'release', level }, { type: 'arrowShot', level, n: S.n, full });
}

function attack(h, c) {
  const b = st(h);
  const id = h.moveId;
  const { input, mag } = c;
  if (id === 'aim') {
    const f = h.f;
    const t = f + BOW.LV_T[b.startLv];
    const level = Math.max(b.startLv, levelAt(t));
    const full = t >= BOW.FULL;
    h.chargeHeld = f + 1;
    if (level > h.chargeLevel) { if (h.chargeLevel > 0 || level > 1) h.events.push({ type: 'chargeLevel', level }); h.chargeLevel = level; }
    if (full && !b.fullSent) { b.fullSent = true; h.events.push({ type: 'chargeMax' }); }
    if (!full) b.fullSent = false;
    h.glowMat.opacity = level >= 2 ? 0.08 + 0.08 * level + (full ? 0.12 + Math.sin(f * 0.5) * 0.05 : 0) : 0;
    h.stamina -= BOW.DRAW_STAMINA / 60; h.staminaDelay = 30;
    // Facing: lock target, else camera forward; strafe slowly along the stick.
    const lt = c.ctx.lockTarget;
    const want = lt ? Math.atan2(lt.x - h.pos.x, lt.z - h.pos.z) : c.ctx.camYaw;
    h.yaw = approachAngle(h.yaw, want, 0.22);
    c.pose = sampleClip(CLIPS.aim, Math.min(f, CLIPS.aim.len));
    if (mag > 0.1) {
      c.slideX = c.dirX * 1.4; c.slideZ = c.dirZ * 1.4;
      h.phase += c.dt * 6;
      const s = Math.sin(h.phase);
      c.pose = addPose(c.pose, { thR: [s * 0.25, 0, 0], thL: [-s * 0.25, 0, 0], shR: [Math.max(0, -s) * 0.45, 0, 0], shL: [Math.max(0, s) * 0.45, 0, 0] });
    }
    if (level >= 2 && f > 12) { const sh = Math.sin(f * 1.3) * 0.004 * level; c.pose = addPose(c.pose, { chest: [sh, sh, 0] }); }
    // Cancels
    if (input.pressed('wide', 8) && h.stamina >= 10) { input.consume('wide'); if (level > 1) { b.step = level; b.stepT = 999; } startDodge(h, c); return; }
    if (input.pressed('roll', 6) && h.stamina >= 10) { input.consume('roll'); h._roll(c.wantYaw, mag); return; }
    if ((!input.held.attack || h.stamina <= 0) && f >= BOW.MIN_DRAW) {
      fire(h, c, level, full);
      h.chargeHeld = 0; h.chargeLevel = 0;
      h.startMove('shot', 1);
      return;
    }
    h.f++;
    return;
  }
  const mv = h.move;
  c.pose = sampleClip(CLIPS[mv.clip], h.f);
  if (id === 'shot') {
    if (b.queue && h.f === b.queue.t) { // Lv1 second arrow
      aimDir(h, c, _dir);
      h.arrows.fire(_o, _dir, BOW.SPEED, b.queue.mv, b.queue.level);
      h.events.push({ type: 'arrowShot', level: b.queue.level, n: 1 });
      b.queue.left--; b.queue.t += 5;
      if (b.queue.left <= 0) b.queue = null;
    }
    if (h.glowMat.opacity > 0) h.glowMat.opacity = Math.max(0, h.glowMat.opacity - 0.05);
    const next = Math.min(3, b.lastLevel + 1);
    if (h.f >= mv.cancel.attack && input.pressed('attack', 12)) { input.consume('attack'); b.queue = null; startAim(h, c, next, 3); return; }
    if (h.f >= mv.cancel.wide && input.pressed('wide', 10) && h.stamina >= 10) { input.consume('wide'); b.queue = null; b.step = next; b.stepT = 999; startDodge(h, c); return; }
    if (h.f >= mv.cancel.roll && input.pressed('roll', 10) && h.stamina >= 10) { input.consume('roll'); b.queue = null; b.step = next; b.stepT = BOW.STEP_WINDOW; h._roll(c.wantYaw, mag); return; }
    h.f++;
    if (h.f >= mv.end) { b.step = next; b.stepT = BOW.STEP_WINDOW; h.setState('move', 6); }
    return;
  }
  if (id === 'dodge') {
    const f = h.f;
    if (f < 14) { const sp = 14 * (1 - f / 15); c.slideX = b.dodgeX * sp; c.slideZ = b.dodgeZ * sp; }
    else { const lt = c.ctx.lockTarget; if (lt) h.yaw = approachAngle(h.yaw, Math.atan2(lt.x - h.pos.x, lt.z - h.pos.z), 0.2); }
    const held = b.stepT === 999;
    const release = () => { if (held) b.stepT = BOW.STEP_WINDOW; };
    if (f >= mv.cancel.attack && input.pressed('attack', 18)) { input.consume('attack'); release(); startAim(h, c, curStep(h), 3); return; }
    if (f >= mv.cancel.wide && input.pressed('wide', 8) && h.stamina >= 10) { input.consume('wide'); startDodge(h, c); return; }
    if (f >= mv.cancel.roll && input.pressed('roll', 8) && h.stamina >= 10) { input.consume('roll'); release(); h._roll(c.wantYaw, mag); return; }
    h.f++;
    if (h.f >= mv.end) { release(); h.setState('move', 6); }
  }
}

// 流し斬り: the bladed limb slashes during the step (frames 3–11). `reach` adds a hit sphere in front
// of the hunter so the cut connects reliably even though the bow sweeps a small arc.
function activeHit(h) {
  if (h.moveId !== 'dodge' || h.f < 3 || h.f > 11) return null;
  return { id: h.swingId * 8 + 3, mv: 20, level: 0, hitstop: 2, shake: 0.12, reach: 1.3, reachR: 1.1 };
}

// The i-frames of 流し斬り absorbed a hit → perfect dodge.
function onIframeHit(h) {
  const b = st(h);
  if (h.state === 'attack' && h.moveId === 'dodge' && b.perfectArmed) {
    b.perfectArmed = false;
    b.perfect = BOW.PERFECT_FRAMES;
    h.events.push({ type: 'perfectDodge', pos: h.pos.clone() });
  }
}

// String + nocked arrow follow the right hand while drawing (after transforms are updated).
const _hand = new THREE.Vector3(), _inv = new THREE.Matrix4(), _nock = new THREE.Vector3(), _grip = new THREE.Vector3(0, 0.0, 0);
function postUpdate(h) {
  const b = st(h);
  // Perfect-evade buff: pulsing cool glow on the bow + glowing nocked arrow until fired or expired.
  if (b.perfect > 0) {
    b.perfect--;
    if (b.perfect === 0) h.events.push({ type: 'perfectExpired' });
    const pulse = 0.38 + Math.sin(b.perfect * 0.25) * 0.1;
    h.glowMat.color.set('#9fe3ff');
    h.glowMat.opacity = Math.max(h.glowMat.opacity, pulse);
    h.nocked.material.emissive.set('#5fc8ff'); h.nocked.material.emissiveIntensity = 1.4;
  } else if (b.wasPerfect) {
    h.glowMat.color.set('#ffd28a');
    if (!(h.state === 'attack' && h.moveId === 'aim')) h.glowMat.opacity = 0;
    h.nocked.material.emissive.set('#000000'); h.nocked.material.emissiveIntensity = 0;
  }
  b.wasPerfect = b.perfect > 0;
  if (h.glow) h.glow.visible = h.glowMat.opacity > 0.001;
  const bow = h.sword, pos = h.bowString.geometry.attributes.position;
  const drawing = h.state === 'attack' && h.moveId === 'aim' && h.f >= 4;
  if (drawing) {
    h.rig.joints.hR.getWorldPosition(_hand);
    _inv.copy(bow.matrixWorld).invert();
    _nock.copy(_hand).applyMatrix4(_inv);
    _nock.x = 0; _nock.z *= 0.2;
    if (_nock.y < h.tipU.y) _nock.y = h.tipU.y;
    if (_nock.y > 0.78) _nock.y = 0.78;
  } else _nock.set(0, h.tipU.y, 0);
  pos.setXYZ(1, _nock.x, _nock.y, _nock.z);
  pos.needsUpdate = true;
  h.nocked.visible = drawing;
  if (drawing) {
    // Arrow lies from the nock toward the grip (along -Y), tip just past the riser.
    const len = _nock.distanceTo(_grip);
    h.nocked.position.copy(_nock).lerp(_grip, 0.5).add(_tmp.set(0, -(0.78 - len) * 0.5 - 0.02, 0));
    h.nocked.quaternion.setFromUnitVectors(_tmp.set(0, 0, 1), _dir.set(0, -1, 0));
  }
}

export default {
  type: 'bow',
  ranged: true,
  IDLE, CLIPS, MOVES,
  drink: { heal: 34, len: CLIPS.drink.len, speed: 1.6, turn: 8, rollFrom: 44 },
  locoArmL: 0.6,
  buildModel, neutral, rollAttack, activeHit, onIframeHit, postUpdate,
  states: { attack },
};
