// Third monster: "Gouenzaru" - a huge silverback-like ape. Drop-in replacement for the wyvern Monster (same public surface).
// Knuckle-walks on all fours, rears up to pound / beat its chest, leaps, charges and throws rocks.
import * as THREE from 'three';
import { clamp, damp, angleDiff, approachAngle, makeRng, lerp, EASE } from '../../core/mathx.js';
import { Nav } from '../nav.js';
import { canSee, SENSE } from '../sense.js';
import { detectQuality } from '../tex.js';
import { buildApeModel, NL, NRL, NSL, BS, ARM_L, LEG_L, SHOULDER, HIP, limbR } from './ape_model.js';

const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3(), _D = new THREE.Vector3(), _E = new THREE.Vector3();
const _T = new THREE.Vector3(), _S = new THREE.Vector3(), _U = new THREE.Vector3(), _P = new THREE.Vector3(), _Q = new THREE.Vector3(), _PS = new THREE.Vector3();
const _q = new THREE.Quaternion(), _sc = new THREE.Vector3(1, 1, 1);
const _eu = new THREE.Euler();
const NV = NSL + 1;
const SIN = new Float32Array(NV), COS = new Float32Array(NV);
for (let j = 0; j < NV; j++) { const a = (j / NSL) * Math.PI * 2; SIN[j] = Math.sin(a); COS[j] = Math.cos(a); }
const HANDK = NRL - 3, ELBK = 7;
const PH = [0, 0.5, 0.65, 0.15]; // gait phase offsets (arm+, arm-, leg+, leg-)

const WALK = 4.4, WALK_RAGE = 5.6, WALK_LIMP = 2.2, G = 14;
const HEAD_BREAK = 520, ARM_BREAK = 480;
const COOLDOWN = { pound: 60, haymaker: 90, leap: 170, charge: 320, rock: 200, roar: 2400 };

// Attack table. tell: [start,end] frames of the readable windup; hits: active windows.
export const ATTACKS = {
  pound: { len: 94, tell: [0, 30], hits: [{ f: [38, 50], dmg: 30, kind: 'flinch' }] },
  leap: { len: 106, tell: [0, 28], hits: [{ f: [62, 74], dmg: 38, kind: 'down' }] },
  haymaker: { len: 118, tell: [0, 28], hits: [{ f: [32, 43], dmg: 24, kind: 'flinch' }, { f: [56, 67], dmg: 28, kind: 'flinch' }] },
  charge: { len: 150, tell: [0, 32], hits: [{ f: [40, 108], dmg: 30, kind: 'down' }] },
  rock: { len: 100, tell: [0, 36], hits: [] },
  roar: { len: 112, tell: [0, 24], hits: [], roarAt: 34 },
};
const ROCK_HIT = { dmg: 26, kind: 'flinch' };
export const APE_PARTS = { head: { zone: 0.8 }, arm: { zone: 0.55 }, body: { zone: 0.45 } };

export class ApeMonster {
  constructor(scene, world, seed = 7, opts = {}) {
    Object.assign(this, buildApeModel(detectQuality(opts.quality)));
    scene.add(this.root);
    this.scene = scene; this.world = world;
    this.rng = makeRng(seed);
    this.pos = new THREE.Vector3(-80, 0, 56); this.yaw = 0;
    this.prevPos = this.pos.clone(); this.prevYaw = this.yaw; this.vel = new THREE.Vector3();
    this.hp = this.maxHp = 4600;
    this.state = 'idle'; this.f = 0; this.curF = 0; this.t = 0;
    this.atk = null; this.attack = null; this.attackName = null; this.attackId = 0; this.hitPlayer = -1; this.atkSide = 1;
    this.cooldown = 60; this.cd = {}; this.hist = [];
    this.speed = 0; this.phase = 0; this.strideK = 0;
    this.aware = false; this.enraged = 0; this.rage = 0; this.calmT = 0;
    this.staggerAcc = 0; this.staggerThresh = 820;
    this.partDmg = { head: 0, body: 0, arm: 0 };
    this.broken = { head: false, arm: false, tail: false }; this.armBroken = [false, false]; this.armDmg = [0, 0];
    this.severed = null; this.sevList = [];
    this.events = []; this.dead = false; this.frozen = false;
    this.lockPoint = new THREE.Vector3();
    this.limp = false; this.limpShown = false;
    this.move = 'approach'; this.moveT = 0; this.strafeDir = 1;
    this._done = [-1, -1, -1, -1, -1, -1]; this._doneI = 0; this.winIds = [-1, -1, -1];
    this._rel = 0; this._dist = 99; this._angTo = 0; this._pl = null;
    this.nav = new Nav(world);
    // home: the old forest (area 2); the octo keeps the waterfall (3)
    const areas = world.areas || [];
    this.homeId = areas.some((a) => a.id === 2) ? 2 : (areas[0] ? areas[0].id : 0);
    const A = areas.find((a) => a.id === this.homeId);
    if (A) { this.pos.set(A.cx + 6, 0, A.cz - 4); this.yaw = Math.atan2(A.cx - this.pos.x, A.cz - this.pos.z) + 2.2; }
    world.resolve(this.pos, 1.9);
    this.area = this.homeId; this.inCorridor = false; this.trip = null; this.lostT = 0;
    this.nestBound = false; this.retaliate = 0; this.sleepT = 0;
    this.travelT = 2400 + this.rng() * 2400; this.idleMode = 'graze'; this.idleT = 120; this.wanderPt = { x: this.pos.x, z: this.pos.z };
    // pose layer (targets damped each frame)
    this.stand = 0; this.crouch = 0; this.twist = 0; this.roll = 0; this.air = 0; this.leanAdd = 0; this.jaw = 0; this.headPitch = 0;
    this.tStand = 0; this.tCrouch = 0; this.tTwist = 0; this.tRoll = 0; this.tLeanAdd = 0; this.tJaw = 0; this.tHeadPitch = 0;
    this.tellV = 0; this.eyeFade = 1; this.wob = 0; this.wobV = 0; this.sink = 0; this.lean = 0.9; this.headYaw = 0;
    // limb state
    this.ov = []; this.rc = new Float32Array(NL * NRL * 3); this.prevS = []; this.lastStance = [false, false, false, false];
    for (let i = 0; i < NL; i++) { this.ov.push({ w: 0, tw: 0, p: new THREE.Vector3() }); this.prevS.push(new THREE.Vector3(1, 0, 0)); }
    this.stepCool = 0;
    this.rockS = { on: false, held: false, armed: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, id: -1 };
    this.hitPool = Array.from({ length: 8 }, () => ({ p: new THREE.Vector3(), r: 1 }));
    // hurt spheres
    this.hurt = [];
    const hb = (part, x, y, z, r) => this.hurt.push({ part, kind: 'b', o: new THREE.Vector3(x * BS, y * BS, z * BS), r: r * BS, w: new THREE.Vector3(), off: false });
    hb('head', 0, 1.02, 0.5, 0.7); hb('head', 0, 0.95, 0.95, 0.42);
    hb('body', 0, 0.25, 0.0, 1.3); hb('body', 0, -0.7, -0.05, 1.05); hb('body', 0, 0.55, -0.35, 1.0);
    for (let i = 0; i < 2; i++) for (const [k, r] of [[3, 0.62], [8, 0.62], [13, 0.78]]) this.hurt.push({ part: 'arm', kind: 'l', li: i, k, w: new THREE.Vector3(), r, off: false });
    for (let i = 2; i < 4; i++) this.hurt.push({ part: 'body', kind: 'l', li: i, k: 6, w: new THREE.Vector3(), r: 0.5, off: false });
    this._place(); this._pose(1 / 60); this._finish();
  }

  zone(part) { return APE_PARTS[part].zone; }
  setState(s) { this.state = s; this.f = 0; }

  // ------------------------------------------------------------------ helpers
  _place() {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.pos.y = (this.world.heightAt(this.pos.x + fx * 1.5, this.pos.z + fz * 1.5) + this.world.heightAt(this.pos.x - fx * 1.5, this.pos.z - fz * 1.5) + this.world.heightAt(this.pos.x, this.pos.z) * 2) * 0.25;
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.yaw, 0);
  }
  // world point at yaw+phi, radius R from the body centre, h above ground
  _pol(phi, R, h, out) {
    const a = this.yaw + phi;
    out.set(this.pos.x + Math.sin(a) * R, 0, this.pos.z + Math.cos(a) * R);
    out.y = this.world.heightAt(out.x, out.z) + h; return out;
  }
  // point in the yaw frame: lx lateral (+x local), lz forward, h above ground
  _fr(lx, lz, h, out) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    out.set(this.pos.x + c * lx + s * lz, 0, this.pos.z - s * lx + c * lz);
    out.y = this.world.heightAt(out.x, out.z) + h; return out;
  }
  _ov(i, p) { const o = this.ov[i]; o.tw = 1; o.p.copy(p); }
  _ovFr(i, lx, lz, h) { this._ov(i, this._fr(lx, lz, h, _P)); }
  _ovPol(i, phi, R, h) { this._ov(i, this._pol(phi, R, h, _P)); }
  _ovBody(i, x, y, z) { _P.set(x * BS, y * BS, z * BS).applyMatrix4(this.bodyG.matrixWorld); this._ov(i, _P); }
  _limbPt(i, k, out) { const o = (i * NRL + k) * 3; return out.set(this.rc[o], this.rc[o + 1], this.rc[o + 2]); }

  startAttack(id) {
    const a = ATTACKS[id]; if (!a) return;
    this.atk = a; this.attackName = id; this.attackId++; this.hitPlayer = -1; this.winIds.fill(-1);
    this.attack = a.hits.length ? a.hits[0] : { dmg: 0, kind: 'flinch' };
    this.atkSide = this._rel >= 0 ? 1 : -1;
    this.cd[id] = COOLDOWN[id] || 0;
    this.hist.push(id); if (this.hist.length > 3) this.hist.shift();
    this.cap = null;
    this.setState('attack');
  }

  _choose(dist, absRel) {
    const r = this.rng, rage = this.enraged > 0;
    const opts = [];
    const ok = (id) => !(this.cd[id] > 0) && !(this.hist.length >= 2 && this.hist[this.hist.length - 1] === id && this.hist[this.hist.length - 2] === id);
    const push = (id, w) => { if (w > 0 && ok(id)) opts.push([id, w]); };
    const front = absRel < 0.7, back = absRel > 2.0;
    if (dist < 7.5 && absRel < 1.3) push('pound', 2.6);
    if (dist < 6.5 && absRel < 1.8) push('haymaker', rage ? 3.2 : 2.6);
    if (dist < 7 && back) { push('pound', 1.5); push('haymaker', 1.5); }
    if (dist > 5 && dist < 19 && absRel < 0.9) push('leap', rage ? 3 : 2.4);
    if (dist > 8 && dist < 26 && front) push('charge', rage ? 3 : 2.2);
    if (dist > 9 && dist < 28 && front) push('rock', 2.0);
    if (dist > 12 && front && !rage && r() < 0.04) push('roar', 1);
    if (dist < 14 && !this.limp && r() < 0.1) opts.push(['strafe', 1.1]);
    if (!opts.length) return null;
    let x = r() * opts.reduce((s, o) => s + o[1], 0);
    for (const [id, w] of opts) if ((x -= w) <= 0) return id;
    return opts[0][0];
  }

  // ------------------------------------------------------------------ attacks
  _attackDrive(player, dist, angTo, rageMul) {
    const a = this.atk, f = this.f, id = this.attackName, S = this.atkSide, E = EASE;
    let fwd = 0;
    this.curF = f;
    if (f === a.tell[0]) this.events.push({ type: 'tell', name: id });
    if (f >= a.tell[0] && f <= a.tell[1]) this.tellV = Math.min(1, this.tellV + 0.12);
    const ia = S > 0 ? 0 : 1, ib = 1 - ia; // arm indices (S>0 -> local +x arm first)
    if (id === 'pound') {
      if (f < 28) this.yaw = approachAngle(this.yaw, angTo, 0.03 * rageMul);
      if (f === 28) { const d = clamp(dist, 3.4, 6.4); this.cap = { x: this.pos.x + Math.sin(angTo) * d, z: this.pos.z + Math.cos(angTo) * d, d }; }
      if (f < 36) {
        const u = E.inout(Math.min(1, f / 28));
        this.tStand = 0.9 * u; this.tLeanAdd = -0.1 * u;
        const up = 3.6 + 1.3 * u;
        for (const i of [0, 1]) this._ovFr(i, (i ? -1 : 1) * 0.95, 0.4 - 0.5 * u, up);
        if (f >= 30) { const k = E.in((f - 30) / 6); for (const i of [0, 1]) { this._fr((i ? -1 : 1) * 0.95, 0.4, up, _D); _C.set(this.cap.x + (i ? -1 : 1) * 0.9, this.world.heightAt(this.cap.x, this.cap.z) + 0.15, this.cap.z); _D.lerp(_C, k); this._ov(i, _D); } this.tStand = lerp(0.9, 0.35, k); this.tLeanAdd = lerp(-0.1, 0.5, k); }
      } else if (f < 68) {
        this.tStand = 0.35; this.tLeanAdd = 0.5;
        for (const i of [0, 1]) { _C.set(this.cap.x + (i ? -1 : 1) * 0.9, this.world.heightAt(this.cap.x, this.cap.z) + 0.15, this.cap.z); this._ov(i, _C); }
      }
      if (f >= 30 && f < 38) fwd = Math.max(0, this.cap.d - 3.2) / (8 / 60);
      if (f === 36) this.events.push({ type: 'stomp', strength: 1.0 }, { type: 'explode', pos: new THREE.Vector3(this.cap.x, this.world.heightAt(this.cap.x, this.cap.z) + 0.3, this.cap.z), radius: 3.0 });
    } else if (id === 'leap') {
      const T0 = 28, N = 34;
      if (f < T0) {
        const u = E.inout(f / 24 > 1 ? 1 : f / 24);
        this.yaw = approachAngle(this.yaw, angTo, 0.045 * rageMul);
        this.tCrouch = 0.9 * u; this.tLeanAdd = 0.15 * u;
        for (const i of [0, 1]) this._ovFr(i, (i ? -1 : 1) * 1.1, -0.7 * u, 0.6);
      }
      if (f === T0) { this.leapD = clamp(dist - 2.2, 4, 18); this.cap = { x: this.pos.x + Math.sin(this.yaw) * this.leapD, z: this.pos.z + Math.cos(this.yaw) * this.leapD }; }
      if (f >= T0 && f < T0 + N) {
        const u = (f - T0) / N, H = 2.0 + this.leapD * 0.09;
        fwd = this.leapD / (N / 60);
        this.air = 4 * H * u * (1 - u);
        this.tStand = 0.5 * Math.sin(Math.PI * u); this.tCrouch = 0.3 * (1 - u);
        const k = Math.min(1, u * 4);
        for (const i of [0, 1]) this._ovFr(i, (i ? -1 : 1) * 0.8, lerp(-0.5, 2.0, k), lerp(0.8, 3.8 + this.air * 0.5, k) + this.air * 0.4);
        for (const i of [2, 3]) this._ovFr(i, (i === 3 ? -1 : 1) * 0.6, 0.7, 0.35 + this.air * 0.6);
      } else this.air = 0;
      if (f >= T0 + N && f < T0 + N + 26) {
        this.tCrouch = 0.7; this.tLeanAdd = 0.3;
        for (const i of [0, 1]) this._ovFr(i, (i ? -1 : 1) * 0.9, 2.3, 0.1);
      }
      if (f === T0 + N) this.events.push({ type: 'land' }, { type: 'stomp', strength: 1.1 }, { type: 'explode', pos: new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * 2.2, this.world.heightAt(this.pos.x, this.pos.z) + 0.3, this.pos.z + Math.cos(this.yaw) * 2.2), radius: 3.4 });
    } else if (id === 'haymaker') {
      if (f < 30) this.yaw = approachAngle(this.yaw, angTo, (absAng(this._rel) > 1.5 ? 0.05 : 0.025));
      const u = E.inout(Math.min(1, f / 26));
      this.tStand = 0.55 * u; this.tLeanAdd = -0.1 * u;
      // arm A wind -> sweep across; arm B wind -> backhand
      let phA = S * 1.55, hA = lerp(1.2, 2.2, u), RA = lerp(2.4, 3.3, u), tw = S * 0.6 * u;
      if (f >= 30 && f < 43) { const s = E.inout((f - 30) / 13); phA = lerp(S * 1.55, -S * 0.9, s); hA = lerp(2.2, 1.2, s); RA = 3.5; tw = lerp(S * 0.6, -S * 0.45, s); this.yaw -= S * 0.01; }
      else if (f >= 43) { phA = -S * 0.9; hA = 1.2; RA = 3.4; tw = -S * 0.45; }
      let phB = -S * 1.4, hB = lerp(1.2, 2.0, u), RB = lerp(2.4, 3.2, u);
      if (f >= 54 && f < 67) { const s = E.inout((f - 54) / 13); phB = lerp(-S * 1.4, S * 1.0, s); hB = lerp(2.0, 1.1, s); RB = 3.5; tw = lerp(-S * 0.45, S * 0.55, s); this.yaw += S * 0.01; }
      else if (f >= 67) { phB = S * 1.0; hB = 1.1; RB = 3.4; tw = S * 0.55; }
      if (f < 84) { this._ovPol(ia, phA, RA, hA); this._ovPol(ib, phB, RB, hB); this.tTwist = tw; }
      if ((f >= 26 && f < 38) || (f >= 50 && f < 62)) fwd = Math.max(0, dist - 3.2) / 0.25;
      fwd = Math.min(fwd, 9);
      if (f === 36 || f === 60) this.events.push({ type: 'stomp', strength: 0.5 });
    } else if (id === 'charge') {
      const R0 = 34, RUN = 108;
      if (f < R0) {
        const u = E.inout(Math.min(1, f / 24));
        this.yaw = approachAngle(this.yaw, angTo, 0.04 * rageMul);
        this.tStand = 0.55 * u; this.tCrouch = 0.1 * u;
        const beat = f % 20 < 10 ? 1 : 0;
        if (f < 30) { this._ovFr(0, 1.0, 1.4 - beat * 0.0, beat ? 0.15 : 1.2 * u + 0.4); this._ovFr(1, -1.0, 1.4, beat ? 1.2 * u + 0.4 : 0.15); }
        if (f === 10 || f === 20 || f === 30) this.events.push({ type: 'stomp', strength: 0.6 });
        if (f === 22) this.events.push({ type: 'roar' });
      } else if (f < RUN) {
        const k = Math.min(1, (f - R0) / 14);
        fwd = k * (this.enraged > 0 ? 13 : 11);
        this.yaw = approachAngle(this.yaw, angTo, 0.012 * rageMul);
        this.tLeanAdd = 0.25;
      } else if (f < RUN + 22) {
        fwd = (this.enraged > 0 ? 13 : 11) * Math.pow(1 - (f - RUN) / 22, 1.6);
        this.tLeanAdd = -0.1;
      }
    } else if (id === 'rock') {
      const rs = this.rockS;
      if (f < 36) this.yaw = approachAngle(this.yaw, angTo, 0.04);
      if (f < 22) { const u = E.inout(f / 18 > 1 ? 1 : f / 18); this.tCrouch = 0.35 * u; this._ovFr(0, 1.0, lerp(0.6, 1.9, u), 0.12); }
      if (f === 16) { rs.held = true; rs.on = false; }
      if (f >= 22 && f < 44) { const u = E.inout((f - 22) / 20); this.tStand = 0.8 * u; this.tCrouch = 0.35 * (1 - u); this._ovFr(0, lerp(1.0, 0.9, u), lerp(1.9, -0.6, u), lerp(0.4, 4.7, u)); this._ovFr(1, -1.0, 0.8, 1.0); }
      if (f >= 44 && f < 54) { const u = E.in(Math.min(1, (f - 44) / 5)); this.tStand = 0.8; this.tLeanAdd = 0.35 * u; this._ovFr(0, lerp(0.9, 0.2, u), lerp(-0.6, 3.0, u), lerp(4.7, 2.2, u)); this._ovFr(1, -1.0, 0.8, 1.0); }
      if (f === 46) this._throw(player, dist);
    } else if (id === 'roar') {
      const u = E.inout(Math.min(1, f / 24));
      this.tStand = u; this.tHeadPitch = -0.45 * u; this.yaw = approachAngle(this.yaw, angTo, 0.01);
      if (f >= 28 && f < 92) this.tJaw = 0.75;
      if (f >= 28 && f < 96) {
        const beat = Math.floor((f - 28) / 8), ph = (f - 28) % 8, i = beat % 2, out = ph < 3;
        this._ovBody(i, i ? -0.5 : 0.5, 0.3, out ? 1.5 : 0.95); this._ovBody(1 - i, (1 - i) ? -0.9 : 0.9, 0.0, 1.5 + 0.5);
        if (ph === 3) this.events.push({ type: 'stomp', strength: 0.3 });
      } else if (f < 28) for (const i of [0, 1]) this._ovFr(i, (i ? -1 : 1) * 1.4, 0.2, 2.6 + 0.8 * u);
      if (f === a.roarAt) this.events.push({ type: 'roar' });
      if (f > a.roarAt && f < 92) this.wobV += 0.05 * Math.sin(f * 2.5);
    }
    const h = a.hits;
    for (let i = 0; i < h.length; i++) if (f === h[i].f[0]) { this.attackId++; this.winIds[i] = this.attackId; this.attack = h[i]; }
    this.f++;
    return fwd;
  }

  _throw(player, dist) {
    const rs = this.rockS;
    this._limbPt(0, HANDK, _D);
    rs.held = false; rs.on = true; rs.armed = false; rs.life = 150; rs.p.copy(_D); rs.p.y += 0.5;
    this.attackId++; rs.id = this.attackId; this.hitPlayer = -1;
    const tx = player.pos.x, tz = player.pos.z, ty = (player.pos.y || 0) + 1.0;
    const T = clamp(Math.hypot(tx - rs.p.x, tz - rs.p.z) / 22, 0.5, 1.3);
    rs.v.set((tx - rs.p.x) / T, (ty - rs.p.y) / T + 0.5 * G * T, (tz - rs.p.z) / T);
    this.events.push({ type: 'tell', name: 'rock_throw' });
  }

  _updateRock(dt) {
    const rs = this.rockS, rk = this.rock;
    let vis = false;
    if (rs.on) {
      vis = true;
      rs.life--; rs.v.y -= G * dt; rs.p.addScaledVector(rs.v, dt);
      rs.armed = rs.life < 146;
      const g = this.world.heightAt(rs.p.x, rs.p.z);
      if (rs.p.y < g + 0.5 || rs.life <= 0 || this._isDone(rs.id)) {
        rs.on = false; rs.armed = false; vis = false;
        this.events.push({ type: 'explode', pos: new THREE.Vector3(rs.p.x, g + 0.3, rs.p.z), radius: 1.8 });
        this.events.push({ type: 'stomp', strength: 0.35 });
      }
    } else if (rs.held && this.state === 'attack') { vis = true; this._limbPt(0, HANDK, rs.p); rs.p.y += 0.35; }
    else rs.held = false;
    rk.visible = vis;
    if (vis) {
      _q.setFromEuler(_eu.set(this.t * 0.15 * (rs.on ? 1 : 0), this.t * 0.07, 0));
      rk.matrix.compose(rs.p, _q, _sc.set(1, 1, 1)); rk.matrixWorld.copy(rk.matrix);
    }
  }

  // ------------------------------------------------------------------ main update
  update(player) {
    const dt = 1 / 60;
    this.events.length = 0;
    this.t++;
    this._pl = player;
    const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz), angTo = Math.atan2(dx, dz), rel = angleDiff(this.yaw, angTo);
    this._dist = dist; this._angTo = angTo; this._rel = rel;
    const rage = this.enraged > 0, rageMul = rage ? 1.25 : 1;
    if (this.enraged > 0) { this.enraged--; if (this.enraged === 0) { this.events.push({ type: 'calm' }); this.rage = 0; this.calmT = 1200; } }
    else if (this.calmT > 0) this.calmT--;
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k]--;
    this.prevYaw = this.yaw; this.prevPos.copy(this.pos);
    this.tellV = Math.max(0, this.tellV - 0.05);
    for (let i = 0; i < NL; i++) this.ov[i].tw = 0;
    this.tStand = 0; this.tCrouch = 0; this.tTwist = 0; this.tRoll = 0; this.tLeanAdd = 0; this.tJaw = 0; this.tHeadPitch = 0;

    if (!this.frozen) {
      let fwd = 0, side = 0;
      switch (this.state) {
        case 'idle': {
          if (this.nav.enabled) { this._idleAreas(player, dist, angTo, dt); fwd = this.speed; break; }
          this.speed = damp(this.speed, 0, 3, dt);
          if (!this.aware && (this._detect(player, dist) || this.hp < this.maxHp)) this.aware = true;
          if (this.aware) { this.yaw = approachAngle(this.yaw, angTo, 0.4); this._rel = angleDiff(this.yaw, angTo); this.startAttack('roar'); }
          break;
        }
        case 'chase': {
          if (player.dead) { this.speed = damp(this.speed, 0, 3, dt); fwd = this.speed; break; }
          const absRel = Math.abs(rel);
          this.cooldown -= rageMul * (dist < 6 && absRel > 0.8 ? 2.5 : 1);
          this.moveT--;
          if (this.limp && !this.limpShown) { this.limpShown = true; this.move = 'flee'; this.moveT = 300; this.events.push({ type: 'limp' }); }
          const walk = this.limp ? WALK_LIMP : rage ? WALK_RAGE : WALK;
          if (this.move === 'flee') {
            let fh = angTo + Math.PI;
            if (this.nav.enabled) fh += this.nav.avoid(this.pos, fh);
            this.yaw = approachAngle(this.yaw, fh, 0.04);
            this.speed = damp(this.speed, Math.abs(angleDiff(this.yaw, fh)) < 1 ? walk : 0.8, 3, dt);
            fwd = this.speed;
            if (this.moveT <= 0) { this.move = 'approach'; this.cooldown = 30; if (this.nav.enabled && this.area !== this.homeId) this.nestBound = true; }
            break;
          }
          if (this.nav.enabled) {
            if (this.retaliate > 0) this.retaliate--;
            if (this.nestBound && this.retaliate === 0) { this._startTravel(this.homeId, 'nest'); break; }
            const pa = this.world.areaAt(player.pos.x, player.pos.z);
            this.lostT = dist > SENSE.loseDist ? this.lostT + 1 : 0;
            if (this.lostT > SENSE.loseTicks) { this._lose(); break; }
            if (pa && pa !== this.area && dist > 16 && this.move !== 'strafe') { this._startTravel(pa, 'pursue', player.pos); break; }
          }
          if (this.move === 'strafe') {
            this.yaw = approachAngle(this.yaw, angTo, 0.04);
            side = this.strafeDir * 2.4;
            this.speed = damp(this.speed, dist > 10 ? 1.8 : dist < 5 ? -0.9 : 0, 3, dt);
            fwd = this.speed;
            if (this.moveT <= 0 || dist > 18) { this.move = 'approach'; this.cooldown = Math.min(this.cooldown, 8); }
            break;
          }
          if (this.cooldown <= 0) {
            const c = this._choose(dist, absRel);
            if (c === 'strafe') { this.move = 'strafe'; this.moveT = 40 + this.rng() * 50; this.strafeDir = this.rng() < 0.5 ? -1 : 1; this.cooldown = 0; break; }
            if (c) { if (c !== 'charge' && c !== 'leap') { this.yaw = approachAngle(this.yaw, angTo, 0.25); this._rel = angleDiff(this.yaw, angTo); } this.startAttack(c); break; }
          }
          const want = dist > 5.0 ? walk : absRel > 0.5 ? 0.9 : 0;
          this.speed = damp(this.speed, want, 3.5, dt);
          const ch = this.nav.enabled && dist > 9 ? angTo + this.nav.avoid(this.pos, angTo) * 0.8 : angTo;
          this.yaw = approachAngle(this.yaw, ch, 0.035 * rageMul);
          fwd = this.speed;
          break;
        }
        case 'attack': {
          fwd = this._attackDrive(player, dist, angTo, rageMul);
          if (this.f >= this.atk.len) {
            this.cooldown = (rage ? 16 : 34) + this.rng() * (rage ? 28 : 46);
            if (this.rng() < 0.25 && !this.limp) { this.move = 'strafe'; this.moveT = 40 + this.rng() * 40; this.strafeDir = this.rng() < 0.5 ? -1 : 1; }
            if (this.retaliate > 0 && this.attackName !== 'roar') this.retaliate = 0;
            this.air = 0; this.rockS.held = false;
            this.setState('chase');
          }
          break;
        }
        case 'travel': {
          const tr = this.trip;
          if (tr.purpose === 'wander' && (this.aware || this._detect(player, dist))) { this._notice(angTo); break; }
          if (tr.purpose === 'pursue') {
            const pa = this.world.areaAt(player.pos.x, player.pos.z);
            if (player.dead || pa === this.area || dist < 16) { this.setState('chase'); break; }
            this.lostT = dist > SENSE.loseDist ? this.lostT + 1 : 0;
            if (this.lostT > SENSE.loseTicks) { this._lose(); break; }
            if (pa && pa !== tr.to) this._startTravel(pa, 'pursue', player.pos);
          }
          const want = this.nav.steer(this.pos);
          if (want === null || (this.area === tr.to && this.nav.i === this.nav.pts.length - 1 && (this.nav.stuck >= 1 || this.nav.remaining(this.pos) < 6))) { this._arrive(); break; }
          const err = angleDiff(this.yaw, want);
          this.yaw = approachAngle(this.yaw, want, 0.045);
          const top = tr.purpose === 'nest' ? WALK_LIMP + 0.4 : tr.purpose === 'pursue' ? (rage ? WALK_RAGE : WALK) : 2.6;
          this.speed = damp(this.speed, Math.abs(err) > 1.1 ? 0.8 : top * (1 - Math.min(0.6, Math.abs(err) * 0.45)), 3, dt);
          fwd = this.speed;
          if (this.nav.progress(this.pos) && this.nav.stuck >= 2 && this.area !== tr.to) this._startTravel(tr.to, tr.purpose, this.nav.final);
          break;
        }
        case 'sleep': {
          this.speed = damp(this.speed, 0, 5, dt);
          this.f++;
          if (this.f > 60) {
            this.hp = Math.min(this.maxHp, this.hp + (this.maxHp * 0.005) / 60);
            if (this.hp >= this.maxHp * 0.5 || ++this.sleepT > 5400) this._wake(false);
          }
          break;
        }
        case 'flinch': {
          const topple = this.flinchTopple, len = topple ? 180 : 46, f = this.f;
          this.speed = 0;
          if (topple) {
            const u = f < 22 ? EASE.out3(f / 22) : f > 140 ? 1 - EASE.inout((f - 140) / 40) : 1;
            this.tCrouch = 0.9 * u; this.tRoll = 0.9 * u; this.tLeanAdd = 0.2 * u;
            if (f < 160) { this._ovFr(0, 2.2, 0.8, 0.3); this._ovFr(1, -2.2, 0.2, 0.3); }
            if (f === 26) this.events.push({ type: 'stomp', strength: 0.9 });
          } else {
            const s = Math.sin(Math.PI * f / len);
            this.tStand = 0.7 * s; this.tHeadPitch = -0.3 * s; this.wobV += f < 4 ? 1.2 : 0;
            if (f < 30) for (const i of [0, 1]) this._ovFr(i, (i ? -1 : 1) * 1.4, 0.4, 2.0);
          }
          fwd = f < 10 ? (topple ? -0.8 : -1.8) : 0;
          this.f++;
          if (this.f >= len) { this.cooldown = 18; this.setState('chase'); }
          break;
        }
        case 'dead': {
          const u = EASE.out3(Math.min(1, this.f / 80));
          this.tCrouch = 1.0 * u; this.tRoll = 1.1 * u; this.tLeanAdd = 0.3 * u; this.tHeadPitch = 0.4 * u;
          this._ovFr(0, 2.3, 1.2, 0.2); this._ovFr(1, -2.4, -0.4, 0.2);
          this.eyeFade = Math.max(0, 1 - Math.max(0, this.f - 50) / 60);
          if (this.f === 36) this.events.push({ type: 'stomp', strength: 1.2 });
          if (this.f < 400) this.f++;
          fwd = this.f < 14 ? -1.2 : 0;
          break;
        }
      }
      if (this.state === 'sleep') { this.tCrouch = 1.0; this.tLeanAdd = 0.35; this.tHeadPitch = 0.5; if (this.f > 20) { this._ovFr(0, 0.9, 0.9, 0.35); this._ovFr(1, -0.9, 0.9, 0.35); } }
      // broken arm hangs held against the chest unless attacking
      for (let i = 0; i < 2; i++) if (this.armBroken[i] && this.state !== 'dead' && this.state !== 'flinch' && this.ov[i].tw === 0) this._ovBody(i, i ? -0.75 : 0.75, 0.0, 0.95);
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      this.pos.x += (fx * fwd + fz * side) * dt;
      this.pos.z += (fz * fwd - fx * side) * dt;
      this.world.resolve(this.pos, 1.9);
      this._place();
      if (this.nav.enabled) {
        const ar = this.world.areaAt(this.pos.x, this.pos.z);
        this.inCorridor = ar === 0;
        if (ar && ar !== this.area) { this.events.push({ type: 'areaChange', from: this.area, to: ar }); this.area = ar; }
      }
      if (this.state !== 'sleep' && this.state !== 'dead' && this.eyeFade < 1) this.eyeFade = Math.min(1, this.eyeFade + 0.05);
      this.vel.set((this.pos.x - this.prevPos.x) / dt, 0, (this.pos.z - this.prevPos.z) / dt);
      if (this.state !== 'idle' && this.state !== 'chase' && this.state !== 'travel') this.speed = this.vel.length();
    }
    this._pose(dt);
    this._finish();
    this._updateRock(dt);
  }

  // Body pose, gait and limb meshes.
  _pose(dt) {
    const t = this.t / 60, sp = this.vel.length();
    const k = 9;
    this.stand = damp(this.stand, this.tStand, k, dt);
    this.crouch = damp(this.crouch, this.tCrouch, k, dt);
    this.twist = damp(this.twist, this.tTwist, 10, dt);
    this.roll = damp(this.roll, this.tRoll, 6, dt);
    this.leanAdd = damp(this.leanAdd, this.tLeanAdd, 9, dt);
    this.jaw = damp(this.jaw, this.tJaw, 12, dt);
    this.headPitch = damp(this.headPitch, this.tHeadPitch, 8, dt);
    this.wobV += (-300 * this.wob - 14 * this.wobV) * dt; this.wob += this.wobV * dt;
    const yawVel = angleDiff(this.prevYaw, this.yaw);
    this.sink = damp(this.sink, this.state === 'sleep' ? 0.25 : 0, 3, dt);
    const lean = lerp(0.88 + clamp(sp / 11, 0, 1) * 0.3, 0.1, this.stand) + this.leanAdd;
    this.lean = lean;
    const hipH = 1.3 - this.crouch * 0.5 - this.sink;
    const bob = Math.sin(this.phase * Math.PI * 4) * 0.07 * this.strideK + Math.sin(t * 1.7) * 0.025 * (1 - this.strideK);
    const alive = this.state !== 'dead';
    const br = alive ? Math.sin(t * 1.9) * 0.015 : 0;
    const g = this.bodyG;
    g.position.set(0, hipH + 1.0 * BS * Math.cos(lean) + this.air + bob, 0.38 * Math.sin(lean));
    g.rotation.set(lean + this.wob * 0.25, this.twist + clamp(-yawVel * 3, -0.2, 0.2), this.roll - clamp(yawVel * 4, -0.2, 0.2) + Math.sin(this.phase * Math.PI * 2) * 0.05 * this.strideK, 'YXZ');
    g.scale.set(1 + br, 1 + br, 1 + br);
    // head / jaw
    const hl = this.aware && this.state !== 'sleep' && this.state !== 'dead' ? clamp(angleDiff(this.yaw, this._angTo), -0.7, 0.7) : 0;
    this.headYaw = damp(this.headYaw, hl, 5, dt);
    this.headG.rotation.set(this.headPitch - lean * 0.45 + 0.1, this.headYaw - this.twist * 0.5, 0);
    this.jawG.rotation.x = this.jaw + (this.state === 'sleep' ? 0.05 : 0);
    this.root.updateMatrixWorld(true);
    g.updateMatrixWorld(true);
    // gait phase (distance based)
    this.strideK = damp(this.strideK, clamp(sp / 1.4, 0, 1), 8, dt);
    this.phase = (this.phase + sp * dt / 2.67) % 1;
    this._limbs(dt, t);
    this.pAttr.needsUpdate = true; this.nAttr.needsUpdate = true;
  }

  _limbs(dt, t) {
    const pa = this.posA, na = this.norA, rc = this.rc, W = this.bodyG.matrixWorld, world = this.world;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const leanK = clamp(this.lean / 0.9, 0, 1.3);
    for (let i = 0; i < NL; i++) {
      const arm = i < 2, s = i % 2 === 0 ? 1 : -1, O = this.ov[i];
      O.w += (O.tw - O.w) * (O.tw > O.w ? 0.34 : 0.1);
      if (O.w < 0.003 && O.tw === 0) O.w = 0;
      const an = arm ? SHOULDER : HIP;
      _A.set(an[0] * s * BS, an[1] * BS, an[2] * BS).applyMatrix4(W);
      // gait tip
      const ph = (this.phase + PH[i]) % 1, stance = 0.6;
      let off, lift = 0;
      if (ph < stance) off = 1 - 2 * ph / stance; else { const q = (ph - stance) / (1 - stance); off = -1 + 2 * q; lift = Math.sin(Math.PI * q); }
      const strideAmp = (arm ? 0.95 : 0.8) * this.strideK;
      const restF = arm ? 0.1 + 1.25 * leanK : 0.45;
      const restS = arm ? 0.25 : 0.0; // arms land slightly wider
      _D.set(_A.x + fx * (restF + off * strideAmp) + rx * s * restS, 0, _A.z + fz * (restF + off * strideAmp) + rz * s * restS);
      _D.y = world.heightAt(_D.x, _D.z) + (arm ? 0.1 : 0.05) + lift * (arm ? 0.6 : 0.4) * this.strideK + (arm ? 0 : 0);
      if (!this.lastStance[i] && lift === 0 && ph < 0.1 && this.strideK > 0.4) { /* planted */ }
      const stanceNow = ph < stance;
      if (stanceNow && !this.lastStance[i] && !arm && this.stepCool <= 0 && this.strideK > 0.3) { this.events.push({ type: 'step', strength: Math.min(1, 0.25 + this.vel.length() * 0.07) }); this.stepCool = 8; }
      this.lastStance[i] = stanceNow;
      if (O.w > 0) _D.lerp(O.p, O.w);
      // two-bone IK
      const l1 = arm ? ARM_L : LEG_L, l2 = l1;
      _T.subVectors(_D, _A); let d = _T.length(); const dmax = (l1 + l2) * 0.995;
      if (d > dmax) { _D.copy(_A).addScaledVector(_T, dmax / d); d = dmax; _T.subVectors(_D, _A); }
      _T.multiplyScalar(1 / (d || 1));
      const aa = (l1 * l1 - l2 * l2 + d * d) / (2 * d || 1), hh = Math.sqrt(Math.max(0.0001, l1 * l1 - aa * aa));
      if (arm) _PS.set(rx * s * 1.0 - fx * 0.5, 0.35, rz * s * 1.0 - fz * 0.5); else _PS.set(fx * 1.0 + rx * s * 0.35, 0.1, fz * 1.0 + rz * s * 0.35);
      _PS.addScaledVector(_T, -_PS.dot(_T)).normalize();
      _B.copy(_A).addScaledVector(_T, aa).addScaledVector(_PS, hh); // elbow / knee
      _C.copy(_B).multiplyScalar(2).sub(_E.copy(_A).add(_D).multiplyScalar(0.5)); // bezier control through the joint
      // ring centres
      for (let k = 0; k < NRL; k++) {
        const u = k / (NRL - 1), v = 1 - u, o = (i * NRL + k) * 3;
        rc[o] = v * v * _A.x + 2 * v * u * _C.x + u * u * _D.x;
        rc[o + 1] = v * v * _A.y + 2 * v * u * _C.y + u * u * _D.y;
        rc[o + 2] = v * v * _A.z + 2 * v * u * _C.z + u * u * _D.z;
      }
      // tube vertices with parallel-transported frames
      const ps = this.prevS[i];
      _S.set(rx, 0, rz);
      for (let k = 0; k < NRL; k++) {
        const o = (i * NRL + k) * 3, ko = (i * NRL + Math.min(NRL - 1, k + 1)) * 3, kp = (i * NRL + Math.max(0, k - 1)) * 3;
        _T.set(rc[ko] - rc[kp], rc[ko + 1] - rc[kp + 1], rc[ko + 2] - rc[kp + 2]).normalize();
        if (k > 0) _S.copy(_Q); else _S.copy(ps);
        _S.addScaledVector(_T, -_S.dot(_T));
        if (_S.lengthSq() < 0.01) { _S.set(fx, 0, fz); _S.addScaledVector(_T, -_S.dot(_T)); }
        _S.normalize(); _U.crossVectors(_T, _S).normalize();
        _Q.copy(_S); if (k === 0) ps.copy(_S);
        const u = k / (NRL - 1);
        let r = limbR(i, u);
        if (arm) r *= 1 + 0.06 * Math.sin(u * 14 + i);
        const vb = (i * NRL + k) * NV * 3;
        for (let j = 0; j < NV; j++) {
          const cs = COS[j], sn = SIN[j];
          const nx = _S.x * cs + _U.x * sn, ny = _S.y * cs + _U.y * sn, nz = _S.z * cs + _U.z * sn;
          const q = vb + j * 3;
          pa[q] = rc[o] + nx * r; pa[q + 1] = rc[o + 1] + ny * r; pa[q + 2] = rc[o + 2] + nz * r;
          na[q] = nx; na[q + 1] = ny; na[q + 2] = nz;
        }
      }
    }
    this.stepCool--;
  }

  _finish() {
    const W = this.bodyG.matrixWorld;
    for (const h of this.hurt) {
      if (h.off) { h.w.set(0, -1000, 0); continue; }
      if (h.kind === 'b') h.w.copy(h.o).applyMatrix4(W);
      else this._limbPt(h.li, h.k, h.w);
    }
    this.lockPoint.set(0, 0.5 * BS, 0.9 * BS).applyMatrix4(W);
    const rage = this.enraged > 0;
    this.mats.eye.emissiveIntensity = (0.5 + this.tellV * 3 + (rage ? 1.4 : 0)) * this.eyeFade;
    this.mats.eye.emissive.set(rage ? '#ff3a18' : '#ff9a20');
    this.eyes.visible = this.state !== 'sleep' && this.eyeFade > 0.05;
    this.scar.visible = this.broken.head;
    for (let i = 0; i < 2; i++) this.armScar[i].visible = this.armBroken[i];
  }

  // ------------------------------------------------------------------ hits
  activeHits(out) {
    if (this.hitPlayer >= 0 && !this._isDone(this.hitPlayer)) this._done[this._doneI++ % this._done.length] = this.hitPlayer;
    out.length = 0;
    if (this.state === 'attack' && this.atk.hits.length) {
      const f = this.curF, hits = this.atk.hits, id = this.attackName;
      for (let i = 0; i < hits.length; i++) {
        const w = hits[i];
        if (f < w.f[0] || f > w.f[1] || this._isDone(this.winIds[i])) continue;
        let n = 0;
        const add = (p, r) => { const h = this.hitPool[n++]; h.r = r; h.p.copy(p); out.push(h); };
        const addL = (li, k, r) => add(this._limbPt(li, k, _D), r);
        const S = this.atkSide, ia = S > 0 ? 0 : 1;
        if (id === 'pound') { addL(0, HANDK, 1.1); addL(1, HANDK, 1.1); add(_D.set(this.cap.x, this.world.heightAt(this.cap.x, this.cap.z) + 0.3, this.cap.z), 2.7); }
        else if (id === 'leap') { addL(0, HANDK, 1.1); addL(1, HANDK, 1.1); add(this.hurt[2].w, 2.0); add(_D.set(this.pos.x + Math.sin(this.yaw) * 2.2, this.world.heightAt(this.pos.x, this.pos.z) + 0.3, this.pos.z + Math.cos(this.yaw) * 2.2), 2.8); }
        else if (id === 'haymaker') { const li = i === 0 ? ia : 1 - ia; addL(li, HANDK, 1.5); addL(li, ELBK + 2, 1.3); addL(li, ELBK, 1.1); }
        else if (id === 'charge') { add(this.hurt[2].w, 2.1); add(this.hurt[3].w, 1.6); add(this.hurt[0].w, 1.2); addL(0, HANDK, 1.0); addL(1, HANDK, 1.0); }
        this.attack = w; this.attackId = this.winIds[i]; this.hitPlayer = -1;
        return out.length ? out : null;
      }
    }
    const rs = this.rockS;
    if (rs.on && rs.armed && !this._isDone(rs.id)) {
      const h = this.hitPool[0]; h.r = 1.0; h.p.copy(rs.p); out.push(h);
      this.attack = ROCK_HIT; this.attackId = rs.id; this.hitPlayer = -1; return out;
    }
    return null;
  }
  _isDone(id) { return id >= 0 && this._done.includes(id); }

  _nearestArm() {
    const pl = this._pl;
    const blade = pl && pl.bladeWorld && pl.bladeWorld.length ? pl.bladeWorld[pl.bladeWorld.length - 1] : (pl ? pl.pos : null);
    if (!blade) return -1;
    let best = -1, bd = 1e9;
    for (const h of this.hurt) {
      if (h.kind !== 'l' || h.part !== 'arm') continue;
      const d = h.w.distanceTo(blade) - h.r;
      if (d < bd) { bd = d; best = h.li; }
    }
    return best;
  }

  applyDamage(part, dmg) {
    if (this.dead) return null;
    const sleepBonus = this.state === 'sleep';
    if (sleepBonus) dmg *= 2;
    this.hp -= dmg;
    this.partDmg[part] = (this.partDmg[part] || 0) + dmg;
    this.staggerAcc += dmg;
    if (this.enraged === 0 && this.calmT <= 0) this.rage += dmg;
    const info = { flinch: false, broke: null, enraged: false, killed: false, cut: null, sleepBonus };
    this.wobV += 1.5 + Math.min(3, dmg / 60);
    if (this.hp <= 0) { this.hp = 0; this.dead = true; this.rockS.on = false; this.rockS.held = false; this.setState('dead'); info.killed = true; return info; }
    if (part === 'arm') {
      const ai = this._nearestArm();
      if (ai >= 0) {
        this.armDmg[ai] += dmg;
        if (!this.armBroken[ai] && this.armDmg[ai] >= ARM_BREAK) { this.armBroken[ai] = true; this.broken.arm = true; info.broke = 'arm'; this.events.push({ type: 'break', part: 'arm' }); }
      }
    }
    if (part === 'head' && !this.broken.head && this.partDmg.head >= HEAD_BREAK) {
      this.broken.head = true; info.broke = 'head'; this.events.push({ type: 'break', part: 'head' });
    }
    if (!this.limp && this.hp < this.maxHp * 0.2) this.limp = true;
    const canFlinch = this.state !== 'flinch' && !(this.state === 'attack' && this.attackName === 'roar');
    if ((this.staggerAcc >= this.staggerThresh || info.broke) && canFlinch) {
      this.staggerAcc = 0; this.staggerThresh *= 1.15;
      this.flinchTopple = false;
      this.setState('flinch'); info.flinch = true;
    }
    if (this.enraged === 0 && this.calmT <= 0 && this.rage >= 1400 && this.state !== 'flinch') { this.rage = 0; this.enraged = 60 * 45; info.enraged = true; this.startAttack('roar'); }
    if (sleepBonus && !info.killed) { this._wake(true); info.flinch = false; }
    else if (this.state === 'travel') {
      if (this.trip.purpose === 'nest') { this.retaliate = 360; this.move = 'approach'; this.cooldown = 0; this.setState('chase'); }
      else if (this.trip.purpose === 'wander') this.aware = true;
    }
    this.aware = true; this.lostT = 0;
    return info;
  }

  forceTopple() {
    if (this.dead || this.state === 'flinch') return false;
    if (this.state === 'sleep') this._wake(true);
    this.flinchTopple = true; this.staggerAcc = 0; this.aware = true;
    this.setState('flinch');
    return true;
  }

  // ------------------------------------------------------------------ multi-area behaviour
  _detect(player, dist) { return canSee(this, player, dist); }
  _notice(angTo) {
    this.aware = true; this.trip = null; this.lostT = 0;
    this.yaw = approachAngle(this.yaw, angTo, 0.4); this._rel = angleDiff(this.yaw, angTo);
    this.startAttack('roar');
  }
  _lose() {
    this.aware = false; this.lostT = 0; this.trip = null; this.move = 'approach';
    this.idleMode = 'graze'; this.idleT = 180; this.travelT = 1800 + this.rng() * 1800;
    this.events.push({ type: 'lost' });
    this.setState('idle');
  }
  _startTravel(to, purpose, point) {
    const w = this.world;
    let pt = point;
    if (!pt) pt = w.randomPointInArea ? w.randomPointInArea(to, this.rng) : { x: 0, z: 0 };
    this.nav.plan(this.pos, this.area, to, pt, this.inCorridor);
    this.trip = { purpose, to };
    this.setState('travel');
  }
  _arrive() {
    const tr = this.trip; this.trip = null;
    if (tr.purpose === 'nest') { this.nestBound = false; this.retaliate = 0; this.sleepT = 0; this.events.push({ type: 'sleep' }); this.setState('sleep'); }
    else if (tr.purpose === 'pursue') this.setState('chase');
    else { this.idleMode = 'graze'; this.idleT = 200 + this.rng() * 200; this.travelT = 2400 + this.rng() * 2400; this.setState('idle'); }
  }
  _wake(byHit) {
    this.events.push({ type: 'wake' });
    this.nestBound = false; this.sleepT = 0;
    this.limp = this.hp < this.maxHp * 0.2; this.limpShown = this.limp;
    this.aware = byHit || this.aware;
    if (this.aware) this.startAttack('roar');
    else { this.idleMode = 'graze'; this.idleT = 200; this.setState('idle'); }
  }
  _idleAreas(player, dist, angTo, dt) {
    const w = this.world;
    if (this.aware) { this._notice(angTo); return; }
    if (this._detect(player, dist)) { this._notice(angTo); return; }
    if (--this.travelT <= 0) {
      // roams the meadow and the forest only (the waterfall belongs to the octopus)
      const opts = w.areas.filter((a) => a.id !== this.area && (a.id === 1 || a.id === 2));
      if (opts.length) { this._startTravel(opts[Math.floor(this.rng() * opts.length)].id, 'wander'); return; }
      this.travelT = 3600;
    }
    if (this.idleMode === 'graze') {
      this.speed = damp(this.speed, 0, 4, dt);
      this.tStand = 0.35 + 0.35 * Math.sin(this.t * 0.01);
      if (--this.idleT <= 0) {
        const p = w.randomPointInArea ? w.randomPointInArea(this.area, this.rng) : { x: this.pos.x, z: this.pos.z };
        this.wanderPt.x = p.x; this.wanderPt.z = p.z; this.idleMode = 'walk'; this.idleT = 900;
      }
    } else {
      const h = Math.atan2(this.wanderPt.x - this.pos.x, this.wanderPt.z - this.pos.z);
      const want = h + this.nav.avoid(this.pos, h);
      const err = angleDiff(this.yaw, want);
      this.yaw = approachAngle(this.yaw, want, 0.02);
      this.speed = damp(this.speed, Math.abs(err) > 1 ? 0.5 : 1.6, 2, dt);
      if (Math.hypot(this.wanderPt.x - this.pos.x, this.wanderPt.z - this.pos.z) < 3 || --this.idleT <= 0) { this.idleMode = 'graze'; this.idleT = 300 + this.rng() * 400; }
    }
  }
}
function absAng(a) { return Math.abs(a); }
