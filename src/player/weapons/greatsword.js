// Greatsword: model, poses, clips, frame data and the attack state handler.
// Conventions: character faces +Z. For limbs hanging along -Y,
// negative X rotation swings forward. Blade points along hand +Z, so the
// blade's pitch = sum of uaR + faR + hR (+ spine/chest) X rotations.
import * as THREE from 'three';
import { sampleClip, addPose } from '../../core/rig.js';
import { approachAngle } from '../../core/mathx.js';
import { k, commonClips, tinted } from './common.js';
import { Parts, G, makeMats } from '../body.js';

export const IDLE = {
  spine: [0.06, 0.1, 0], chest: [0.04, -0.12, 0], neck: [0, 0.06, 0], head: [-0.06, 0, 0],
  uaR: [-0.55, 0, 0.32], faR: [-1.85, 0, 0], hR: [0.2, 0, -0.25],
  uaL: [-0.75, 0, -0.42], faL: [-1.25, 0, 0], hL: [0, 0, 0],
  thR: [0.04, 0, 0.06], shR: [0.08, 0, 0], ftR: [-0.06, 0, 0],
  thL: [-0.08, 0, -0.06], shL: [0.1, 0, 0], ftL: [-0.04, 0, 0],
  'hips@p': [0, -0.02, 0],
};

// Overhead windup (also the charge-hold pose).
const WIND = {
  spine: [-0.18, 0.2, 0], chest: [-0.22, 0.15, 0], neck: [0.15, -0.1, 0], head: [0.1, -0.15, 0],
  uaR: [-2.85, 0, 0.18], faR: [-0.35, 0, 0], hR: [0.2, 0, 0.15],
  uaL: [-2.75, 0, -0.22], faL: [-0.45, 0, 0], hL: [0, 0, 0],
  thR: [-0.45, 0, 0.05], shR: [0.55, 0, 0], ftR: [-0.1, 0, 0],
  thL: [0.35, 0, -0.08], shL: [0.35, 0, 0], ftL: [0.2, 0, 0],
  'hips@p': [0, -0.12, 0],
};
const WIND_DEEP = { ...WIND, spine: [-0.28, 0.3, 0], chest: [-0.3, 0.2, 0], uaR: [-3.0, 0, 0.18], uaL: [-2.9, 0, -0.22], hR: [0.35, 0, 0.15], 'hips@p': [0, -0.2, -0.05] };

const SLAM = {
  spine: [0.42, 0, 0], chest: [0.32, -0.05, 0], neck: [-0.35, 0, 0], head: [-0.2, 0, 0],
  uaR: [-1.2, 0, 0.36], faR: [-0.08, 0, 0], hR: [0.98, 0, 0],
  uaL: [-1.15, 0, -0.38], faL: [-0.15, 0, 0], hL: [0, 0, 0],
  thR: [-1.0, 0, 0.05], shR: [1.0, 0, 0], ftR: [0.0, 0, 0],
  thL: [0.55, 0, -0.06], shL: [0.55, 0, 0], ftL: [0.25, 0, 0],
  'hips@p': [0, -0.24, 0.12],
};
const SLAM_HOLD = { ...SLAM, hR: [1.08, 0, 0], spine: [0.48, 0, 0], 'hips@p': [0, -0.27, 0.14] };

const WIDE_WIND = {
  spine: [0.05, -0.55, 0], chest: [0.0, -0.95, 0], neck: [0, 0.9, 0], head: [0, 0.4, 0],
  uaR: [-1.35, 0, 0.55], faR: [-0.25, 0, 0], hR: [1.35, 0, 0.5],
  uaL: [-1.3, 0, -0.1], faL: [-0.5, 0, 0], hL: [0, 0, 0],
  thR: [0.35, 0, 0.1], shR: [0.4, 0, 0], ftR: [0, 0, 0],
  thL: [-0.45, 0, -0.1], shL: [0.5, 0, 0], ftL: [0, 0, 0],
  'hips@p': [0, -0.16, 0],
};
const WIDE_HIT = {
  spine: [0.15, 0.55, 0], chest: [0.12, 0.85, 0], neck: [0, -0.8, 0], head: [0, -0.4, 0],
  uaR: [-1.3, 0, 0.55], faR: [-0.2, 0, 0], hR: [1.6, 0, 0.35],
  uaL: [-1.25, 0, -0.1], faL: [-0.45, 0, 0], hL: [0, 0, 0],
  thR: [-0.6, 0, 0.1], shR: [0.6, 0, 0], ftR: [0, 0, 0],
  thL: [0.4, 0, -0.1], shL: [0.45, 0, 0], ftL: [0.2, 0, 0],
  'hips@p': [0, -0.2, 0.1],
};
const WIDE_FOLLOW = { ...WIDE_HIT, spine: [0.2, 0.75, 0], chest: [0.16, 1.15, 0], hR: [1.8, 0, 0.3] };

const common = commonClips(IDLE);

export const CLIPS = {
  overhead: { len: 64, keys: [k(0, IDLE), k(19, WIND, 'out'), k(26, SLAM, 'in3'), k(32, SLAM_HOLD, 'out'), k(46, SLAM_HOLD), k(64, IDLE, 'inout')] },
  // Same timeline, but starts from the charge-hold pose (used after release).
  charged: { len: 64, keys: [k(19, WIND_DEEP), k(25, SLAM, 'in3'), k(31, SLAM_HOLD, 'out'), k(50, SLAM_HOLD), k(64, IDLE, 'inout')] },
  wide: { len: 58, keys: [k(0, IDLE), k(15, WIDE_WIND, 'out'), k(22, WIDE_HIT, 'in3'), k(30, WIDE_FOLLOW, 'out'), k(40, WIDE_FOLLOW), k(58, IDLE, 'inout')] },
  ...common.clips,
};

// Frame data. root: [startFrame, endFrame, metres] forward motion segments.
export const MOVES = {
  overhead: {
    clip: 'overhead', mv: 48, active: [22, 29], chargeable: true, holdFrame: 19,
    root: [[14, 26, 0.9]], turn: [0, 12], hitstop: 7, shake: 0.35,
    cancel: { roll: 40, attack: 42, wide: 38 }, end: 64,
  },
  charged: {
    clip: 'charged', mvByLevel: [52, 100, 132, 178], active: [21, 28],
    root: [[19, 25, 0.7]], turn: [0, 0], hitstop: 9, shake: 0.5,
    cancel: { roll: 44, attack: 46, wide: 42 }, end: 64,
  },
  wide: {
    clip: 'wide', mv: 38, active: [16, 24], root: [[10, 24, 0.6]], turn: [0, 10],
    hitstop: 6, shake: 0.28, cancel: { roll: 34, attack: 32, wide: 99 }, end: 58,
  },
};

// Charge thresholds (frames held since the hold frame was reached).
export const CHARGE = { levels: [0, 26, 52, 78], overcharge: 108 };

function buildModel({ rig, color }) {
  const handR = rig.joints.hR;
  const P = new Parts();
  const col = (base, t) => tinted(THREE, base, color, t);
  const steel = col('#a9b0b7', 0.15), edge = col('#d8dde2', 0.06), dark = '#33373d', accent = col('#8f7448', 0.5);
  const sword = new THREE.Group();
  handR.add(sword);
  sword.position.set(0, -0.04, 0);
  const M = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  // Blade outline (shape X = width, Y = length) → extruded, then turned so length runs along +Z.
  const outline = (k, kl = 1) => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.13 * k, 0); sh.lineTo(0.13 * k, 0); sh.lineTo(0.15 * k, 1.05 * kl); sh.lineTo(0.09 * k, 1.38 * kl); sh.lineTo(0, 1.5 * kl);
    sh.lineTo(-0.11 * k, 1.32 * kl); sh.lineTo(-0.14 * k, 0.9 * kl); sh.lineTo(-0.13 * k, 0);
    return sh;
  };
  const blade = (sh, depth, bev) => {
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 1.4, bevelSegments: 1 });
    g.translate(0, 0, -depth / 2); g.rotateX(Math.PI / 2); g.rotateZ(Math.PI / 2);
    return g;
  };
  P.add(blade(outline(1), 0.012, 0.006), 'steel', edge, M(0, 0, 0.18)); // bright bevelled edge
  P.add(blade(outline(0.78, 0.96), 0.036, 0.008), 'steel', steel, M(0, 0, 0.18)); // thicker core
  P.add(new THREE.BoxGeometry(0.052, 0.032, 0.9), 'steel', '#69707a', M(0, 0, 0.66)); // fuller (both faces)
  P.add(G.box(0.058, 0.2, 0.09, 0.008), 'metal', accent, M(0, 0, 0.215)); // ricasso band
  for (const y of [-0.06, 0.06]) for (const sx of [-1, 1]) P.add(G.sphere(0.011, 6, 4), 'metal', edge, M(sx * 0.03, y, 0.215));
  // Crossguard: centre block + swept quillons
  P.add(G.box(0.085, 0.13, 0.08, 0.012), 'metal', accent, M(0, 0, 0.14));
  for (const s2 of [-1, 1]) P.add(G.horn((t, p) => p.set(0, s2 * (0.05 + t * 0.17), 0.14 + t * t * 0.07), 0.032, 6, 6, 0.4), 'metal', accent);
  P.add(G.sphere(0.024, 8, 6), 'shell', col('#7a2a22', 0.3), M(0.04, 0, 0.14)); // gem
  P.add(G.sphere(0.024, 8, 6), 'shell', col('#7a2a22', 0.3), M(-0.04, 0, 0.14));
  // Wrapped grip + pommel
  const wrap = [];
  for (let i = 0; i <= 14; i++) wrap.push([i % 2 ? 0.024 : 0.0275, -0.21 + i * 0.03]);
  P.add(G.lathe(wrap, 8).rotateX(Math.PI / 2), 'leather', '#4a3324', M(0, 0, -0.08));
  P.add(G.lathe([[0.001, -0.07], [0.022, -0.065], [0.04, -0.035], [0.034, -0.005], [0.03, 0.0]], 10).rotateX(-Math.PI / 2), 'metal', accent, M(0, 0, -0.29));
  P.build(sword, makeMats());
  // Points used for hit detection & trails (local to sword).
  const bladePts = [0.35, 0.65, 0.95, 1.25, 1.55].map((z) => new THREE.Vector3(0, 0, z));
  const glowMat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 1.5), glowMat);
  glow.position.z = 0.95;
  glow.visible = false;
  sword.add(glow);
  return { sword, bladePts, glowMat, glow };
}

// ---- State handlers. c = per-tick context from Hunter.update ----

function neutral(h, c) {
  const { input } = c;
  if (input.pressed('attack', 6)) { input.consume('attack'); h.yaw = c.aimYaw; h.startMove('overhead'); return true; }
  if (input.pressed('wide', 6)) { input.consume('wide'); h.yaw = c.aimYaw; h.startMove('wide'); return true; }
  return false;
}

function rollAttack(h, c) {
  if (c.input.pressed('attack', 8)) { c.input.consume('attack'); h._endRoll(); h.yaw = c.aimYaw; h.startMove('overhead', 4); return true; }
  return false;
}

function attack(h, c) {
  const { input, mag, wantYaw } = c;
  const mv = h.move;
  const clip = CLIPS[mv.clip];
  // Charging: hold on the windup frame while attack is held.
  if (mv.chargeable && h.f === mv.holdFrame && input.held.attack) {
    h.chargeHeld++;
    const lv = CHARGE.levels.reduce((acc, t, i) => (h.chargeHeld >= t ? i : acc), 0);
    const over = h.chargeHeld >= CHARGE.overcharge;
    const level = over ? 2 : lv;
    if (level > h.chargeLevel && !over) h.events.push({ type: 'chargeLevel', level });
    h.chargeLevel = level;
    // Roll cancels a charge.
    if (input.pressed('roll', 4) && h.stamina >= 10) { input.consume('roll'); h._roll(wantYaw, mag); return; }
    if (mag > 0.1) h.yaw = approachAngle(h.yaw, wantYaw, 0.03);
    const p = sampleClip(clip, h.f);
    // Shiver while charging, stronger with level.
    const sh = Math.sin(h.chargeHeld * 1.7) * 0.012 * (1 + h.chargeLevel);
    c.pose = addPose(p, { chest: [sh, sh * 0.5, 0], 'hips@p': [0, -0.02 * h.chargeLevel, 0] });
    h.glowMat.opacity = h.chargeLevel > 0 ? 0.15 + 0.12 * h.chargeLevel + Math.sin(h.chargeHeld * 0.6) * 0.06 : 0;
    return;
  }
  if (mv.chargeable && h.f === mv.holdFrame && h.chargeHeld > 0) {
    // Released: switch to the charged strike from the same frame.
    const level = h.chargeLevel;
    h.move = { ...MOVES.charged, mv: MOVES.charged.mvByLevel[level], level };
    h.moveId = 'charged';
    h.swingId++;
    h.chargeHeld = 0;
    h.chargeLevel = 0;
    h.glowMat.opacity = level > 0 ? 0.6 : 0;
    h.events.push({ type: 'release', level });
  }
  const cur = h.move;
  if (h.f >= cur.turn[0] && h.f <= cur.turn[1] && mag > 0.1) h.yaw = approachAngle(h.yaw, wantYaw, 0.06);
  for (const [a, b, d] of cur.root) if (h.f >= a && h.f < b) c.moveSpeed = (d / (b - a)) * 60;
  c.pose = sampleClip(CLIPS[cur.clip], h.f);
  if (h.glowMat.opacity > 0 && h.f > cur.active[1]) h.glowMat.opacity = Math.max(0, h.glowMat.opacity - 0.05);
  // Cancels (with input buffering)
  const cn = cur.cancel;
  if (h.f >= cn.roll && input.pressed('roll', 16) && h.stamina >= 10) { input.consume('roll'); h._roll(wantYaw, mag); return; }
  if (h.f >= cn.attack && input.pressed('attack', 22)) { input.consume('attack'); h.yaw = c.aimYaw; h.startMove('overhead', 7); return; }
  if (h.f >= cn.wide && input.pressed('wide', 22)) { input.consume('wide'); h.yaw = c.aimYaw; h.startMove('wide', 6); return; }
  h.f++;
  if (h.f >= cur.end) { h.glowMat.opacity = 0; h.setState('move', 8); }
}

// Active hit window for the current move, or null.
function activeHit(h) {
  const mv = h.move;
  if (h.f < mv.active[0] || h.f > mv.active[1]) return null;
  if (mv.chargeable && h.f === mv.holdFrame) return null;
  return { id: h.swingId * 8, mv: mv.mv, level: mv.level || 0, hitstop: mv.hitstop, shake: mv.shake };
}

export default {
  type: 'greatsword',
  IDLE, CLIPS, MOVES, CHARGE,
  drink: { heal: 40, len: CLIPS.drink.len, speed: 1.2, turn: 6 },
  buildModel, neutral, rollAttack, activeHit,
  states: { attack },
};
