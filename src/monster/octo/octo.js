// Second large monster: "Nuradoom" (working title) - a huge amphibious octopus-like beast that walks on its
// tentacles. Drop-in replacement for the wyvern Monster (same public surface).
import * as THREE from 'three';
import { clamp, damp, angleDiff, approachAngle, makeRng, lerp, EASE } from '../../core/mathx.js';
import { Nav } from '../nav.js';
import { canSee, SENSE } from '../sense.js';
import { detectQuality } from '../tex.js';
import { buildOctoModel, NT, NR, NS, NB, ANG, ringRest, R0, BS } from './octo_model.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m = new THREE.Matrix4(), _o = new THREE.Object3D();
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3(), _D = new THREE.Vector3();
const _T = new THREE.Vector3(), _S = new THREE.Vector3(), _U = new THREE.Vector3(), _P = new THREE.Vector3(), _dir = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const NV = NS + 1;
const SIN = new Float32Array(NV), COS = new Float32Array(NV);
for (let j = 0; j < NV; j++) { const a = ((j / NS) - 0.5) * Math.PI * 2; SIN[j] = Math.sin(a); COS[j] = Math.cos(a); }

const WALK = 2.7, WALK_RAGE = 3.5, WALK_LIMP = 1.9;
const BODY_H = 2.75, REST_R = 5.3, TENT_CUT = 480, HEAD_BREAK = 650, CUT_K = 10;
const COOLDOWN = { slam: 40, sweep: 110, grab: 260, ink: 420, roll: 300, roar: 2400 };
const ID_SIDE = (i) => (Math.sin(ANG[i]) >= 0 ? 1 : -1);

// Attack table. tell: [start,end] frames of the readable windup; hits: active windows.
export const ATTACKS = {
  slam: { len: 86, tell: [0, 24], hits: [{ f: [29, 38], dmg: 28, kind: 'flinch' }] },
  sweep: { len: 108, tell: [0, 28], hits: [{ f: [31, 42], dmg: 22, kind: 'flinch' }, { f: [53, 64], dmg: 24, kind: 'flinch' }] },
  grab: { len: 104, tell: [0, 30], hits: [{ f: [34, 46], dmg: 34, kind: 'down' }] },
  ink: { len: 100, tell: [0, 32], hits: [] },
  roll: { len: 122, tell: [0, 34], hits: [{ f: [37, 80], dmg: 26, kind: 'down' }] },
  roar: { len: 104, tell: [0, 22], hits: [], roarAt: 26 },
};
const INK_HIT = { dmg: 22, kind: 'flinch' };
export const OCTO_PARTS = { head: { zone: 0.75 }, tentacle: { zone: 0.55 }, body: { zone: 0.45 } };

export class OctoMonster {
  constructor(scene, world, seed = 5, opts = {}) {
    Object.assign(this, buildOctoModel(detectQuality(opts.quality)));
    scene.add(this.root);
    this.scene = scene; this.world = world;
    this.rng = makeRng(seed);
    this.pos = new THREE.Vector3(76, 0, 62); this.yaw = Math.PI * 0.9;
    this.prevPos = this.pos.clone(); this.prevYaw = this.yaw; this.vel = new THREE.Vector3();
    this.hp = this.maxHp = 5200;
    this.state = 'idle'; this.f = 0; this.curF = 0; this.t = 0;
    this.atk = null; this.attack = null; this.attackName = null; this.attackId = 0; this.hitPlayer = -1; this.atkSide = 1;
    this.cooldown = 60; this.cd = {}; this.hist = [];
    this.speed = 0; this.phase = 0;
    this.aware = false; this.enraged = 0; this.rage = 0; this.calmT = 0;
    this.staggerAcc = 0; this.staggerThresh = 930;
    this.partDmg = { head: 0, body: 0, tentacle: 0 }; this.tentDmg = new Float32Array(NT);
    this.broken = {}; this.severed = null; this.sevList = [];
    this.events = []; this.dead = false; this.frozen = false;
    this.lockPoint = new THREE.Vector3();
    this.limp = false; this.limpShown = false;
    this.move = 'approach'; this.moveT = 0; this.strafeDir = 1;
    this._done = [-1, -1, -1, -1, -1, -1]; this._doneI = 0; this.winIds = [-1, -1, -1];
    this._rel = 0; this._dist = 99; this._lat = 0; this._angTo = 0; this._pl = null;
    this.nav = new Nav(world);
    // home = waterfall pool (area 3 when present)
    const areas = world.areas || [];
    this.homeId = areas.some((a) => a.id === 3) ? 3 : (areas[0] ? areas[0].id : 0);
    const A = areas.find((a) => a.id === this.homeId);
    if (A) { this.pos.set(A.cx - 5, 0, A.cz - 3); this.yaw = Math.atan2(A.cx - this.pos.x, A.cz - this.pos.z) + 2.4; }
    world.resolve(this.pos, 3.0);
    this.area = this.homeId; this.inCorridor = false; this.trip = null; this.lostT = 0;
    this.nestBound = false; this.retaliate = 0; this.sleepT = 0;
    this.travelT = 3000 + this.rng() * 3000; this.idleMode = 'graze'; this.idleT = 120; this.wanderPt = { x: this.pos.x, z: this.pos.z };
    // body pose layer (targets damped each frame)
    this.crouch = 0; this.pitch = 0; this.roll = 0; this.inflate = 0; this.sink = 0;
    this.tCrouch = 0; this.tPitch = 0; this.tRoll = 0; this.tInflate = 0;
    this.tellV = 0; this.eyeFade = 1; this.wob = 0; this.wobV = 0;
    // tentacle state
    this.foot = []; this.ov = [];
    this.rc = new Float32Array(NT * NR * 3); this.rr = new Float32Array(NT * NR);
    this.tdir = []; this.tvel = [];
    for (let i = 0; i < NT; i++) {
      this.foot.push({ cur: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: -1, dur: 18 });
      this.ov.push({ w: 0, tw: 0, p: new THREE.Vector3(), arch: 0 });
      this.tdir.push(new THREE.Vector3(Math.sin(ANG[i]), 0, Math.cos(ANG[i]))); this.tvel.push(new THREE.Vector3());
    }
    this.cut = new Array(NT).fill(false); this.tentArch = new Float32Array(NT).fill(0.8);
    this.tipPrev = Array.from({ length: NT }, () => new THREE.Vector3());
    this.stepCool = 0;
    this.sprayId = -1; this.drops = Array.from({ length: 10 }, () => ({ on: false, armed: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
    this.puddles = Array.from({ length: 10 }, () => ({ life: 0, x: 0, y: 0, z: 0, s: 1 }));
    this._puddleI = 0;
    this.hitPool = Array.from({ length: 20 }, () => ({ p: new THREE.Vector3(), r: 1 }));
    // hurt spheres
    this.hurt = [];
    const hb = (part, x, y, z, r) => this.hurt.push({ part, kind: 'b', o: new THREE.Vector3(x, y, z), r: r * BS, w: new THREE.Vector3(), off: false });
    hb('head', 0, 1.9, -1.2, 1.55); hb('head', 0, 0.9, 0.0, 1.6); hb('head', 0, 2.9, -2.2, 1.15); hb('head', 1.2, 1.2, -0.9, 1.1); hb('head', -1.2, 1.2, -0.9, 1.1);
    hb('head', 1.5, 0.55, 1.2, 0.65); hb('head', -1.5, 0.55, 1.2, 0.65); hb('head', 0, -0.7, 1.4, 0.7);
    hb('body', 0, -0.7, 0.2, 1.5); hb('body', 0, -0.4, -1.0, 1.4);
    for (let i = 0; i < NT; i++) { this.hurt.push({ part: 'tentacle', kind: 't', ti: i, k: 5, w: new THREE.Vector3(), r: 0.5, off: false }); this.hurt.push({ part: 'tentacle', kind: 't', ti: i, k: 13, w: new THREE.Vector3(), r: 0.4, off: false }); }
    this._place(); this._initFeet();
    this._pose(1 / 60); this._finish();
  }

  zone(part) { return OCTO_PARTS[part].zone; }
  setState(s) { this.state = s; this.f = 0; }

  // ------------------------------------------------------------------ setup / feet
  _restTarget(i, out, lead = 0.35) {
    const a = ANG[i] + this.yaw;
    out.set(this.pos.x + Math.sin(a) * REST_R + this.vel.x * lead, 0, this.pos.z + Math.cos(a) * REST_R + this.vel.z * lead);
    out.y = this.world.heightAt(out.x, out.z);
    return out;
  }
  _initFeet() { for (let i = 0; i < NT; i++) { this._restTarget(i, this.foot[i].cur, 0); this.tipPrev[i].copy(this.foot[i].cur); } }
  _place() {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.pos.y = (this.world.heightAt(this.pos.x + fx * 2.5, this.pos.z + fz * 2.5) + this.world.heightAt(this.pos.x - fx * 2.5, this.pos.z - fz * 2.5) + this.world.heightAt(this.pos.x, this.pos.z) * 2) * 0.25;
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.yaw, 0);
  }

  // ------------------------------------------------------------------ attacks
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
    if (dist > 3 && dist < 9.5 && absRel < 1.1) push('slam', 3);
    if (dist < 9 && absRel < 1.4) push('sweep', rage ? 3 : 2.2);
    if (dist > 5.5 && dist < 15 && absRel < 0.5) push('grab', rage ? 3 : 2.2);
    if (dist > 6 && dist < 24 && front) push('ink', 1.8);
    if (dist < 5.5 && front) push('ink', 0.4);
    if (dist < 9.5) push('roll', back ? 3.5 : absRel > 1.1 ? 2.2 : 1.0);
    if (dist > 13 && front && !rage && r() < 0.04) push('roar', 1);
    if (dist < 14 && !this.limp && r() < 0.1) opts.push(['strafe', 1.1]);
    if (!opts.length) return null;
    let x = r() * opts.reduce((s, o) => s + o[1], 0);
    for (const [id, w] of opts) if ((x -= w) <= 0) return id;
    return opts[0][0];
  }

  // polar helper: world point at yaw+phi, radius R, height h above ground
  _pol(phi, R, h, out) {
    const a = this.yaw + phi;
    out.set(this.pos.x + Math.sin(a) * R, 0, this.pos.z + Math.cos(a) * R);
    out.y = this.world.heightAt(out.x, out.z) + h;
    return out;
  }
  _ov(i, p, arch = 0.8) { const o = this.ov[i]; o.tw = 1; o.p.copy(p); o.arch = arch; }
  _ovPol(i, phi, R, h, arch) { this._ov(i, this._pol(phi, R, h, _P), arch); }

  _attackDrive(player, dist, angTo, rageMul) {
    const a = this.atk, f = this.f, id = this.attackName, S = this.atkSide;
    let fwd = 0;
    this.curF = f;
    if (f === a.tell[0]) this.events.push({ type: 'tell', name: id });
    if (f >= a.tell[0] && f <= a.tell[1]) this.tellV = Math.min(1, this.tellV + 0.12);
    const E = EASE;
    if (id === 'slam') {
      const k = S > 0 ? 0 : 7, ph = (ANG[k] > Math.PI ? ANG[k] - 6.283 : ANG[k]) * 0.35;
      if (f < 22) this.yaw = approachAngle(this.yaw, angTo, 0.03 * rageMul);
      if (f === 22) { const d = clamp(dist, 3.8, 9.0); this.cap = { x: this.pos.x + Math.sin(angTo) * d, z: this.pos.z + Math.cos(angTo) * d }; }
      if (f < 30) {
        const u = E.inout(Math.min(1, f / 24));
        this._ovPol(k, ph, 2.2, 1.0 + 6.0 * u, 3.4 * u);
        this.tCrouch = 0.25 * u; this.tPitch = -0.2 * u;
        this.tInflate = 0.04 * u;
      } else if (f < 54) {
        const u = f < 34 ? E.in((f - 28) / 5) : 1;
        _D.set(this.cap.x, this.world.heightAt(this.cap.x, this.cap.z) + 0.55, this.cap.z);
        this._pol(ph, 2.2, 7.0, _P);
        _P.lerp(_D, clamp(u, 0, 1));
        this._ov(k, _P, lerp(3.4, 0.5, clamp(u, 0, 1)));
        this.tCrouch = 0.35; this.tPitch = 0.22;
      }
      if (f === 31) { this.events.push({ type: 'stomp', strength: 0.9 }, { type: 'explode', pos: new THREE.Vector3(this.cap.x, this.world.heightAt(this.cap.x, this.cap.z) + 0.3, this.cap.z), radius: 2.4 }); }
    } else if (id === 'sweep') {
      const kA = S > 0 ? 7 : 0, kB = S > 0 ? 0 : 7;
      const R = 6.8, wind = 1.5, end = 1.3;
      if (f < 26) this.yaw = approachAngle(this.yaw, angTo, 0.02);
      const u = E.inout(Math.min(1, f / 24));
      if (f < 66) {
        this.tCrouch = 0.25 * u; this.tPitch = -0.1 * u;
        // A: sweeps from -S*wind to +S*end ; B winds on the other side then sweeps back
        let phA = -S * wind, hA = lerp(0.6, 1.7, u), RA = lerp(3.2, 5.4, u);
        if (f >= 30 && f < 42) { const s = E.inout((f - 30) / 12); phA = lerp(-S * wind, S * end, s); hA = 0.9; RA = R; this.yaw += S * 0.012; }
        else if (f >= 42) { phA = S * end; hA = 0.8; RA = R; }
        this._ovPol(kA, phA, RA, hA, 1.4);
        let phB = S * wind, hB = lerp(0.6, 1.7, u), RB = lerp(3.2, 5.4, u);
        if (f >= 52 && f < 64) { const s = E.inout((f - 52) / 12); phB = lerp(S * wind, -S * end, s); hB = 0.9; RB = R; this.yaw -= S * 0.012; }
        else if (f >= 64) { phB = -S * end; hB = 0.8; RB = R; }
        this._ovPol(kB, phB, RB, hB, 1.4);
      }
      if (f === 34 || f === 56) this.events.push({ type: 'stomp', strength: 0.5 });
    } else if (id === 'grab') {
      if (f < 28) this.yaw = approachAngle(this.yaw, angTo, 0.035 * rageMul);
      if (f === 28) { const d = clamp(dist, 3.4, 13); this.cap = { x: this.pos.x + Math.sin(angTo) * d, z: this.pos.z + Math.cos(angTo) * d, d, ya: angTo }; this.lunge = clamp(dist - 3.7, 1.0, 9.5); }
      if (f < 30) {
        const u = E.inout(f / 30);
        this.tCrouch = 0.55 * u; this.tPitch = -0.32 * u;
        this._ovPol(0, 0.55, 2.4, 0.6 + 3.0 * u, 2.6); this._ovPol(7, -0.55, 2.4, 0.6 + 3.0 * u, 2.6);
        for (const k of [1, 6]) this._ovPol(k, ANG[k] > Math.PI ? ANG[k] - 6.283 : ANG[k], 3.4, 0.5, 1.0);
      } else if (f < 70) {
        if (f >= 30 && f < 42) fwd = (this.lunge / 12) * 60;
        const u = E.out3(clamp((f - 30) / 6, 0, 1));
        const cx = this.cap.x + Math.sin(this.cap.ya) * 0.5, cz = this.cap.z + Math.cos(this.cap.ya) * 0.5;
        const px = Math.cos(this.cap.ya) * 0.75, pz = -Math.sin(this.cap.ya) * 0.75;
        for (const s of [1, -1]) {
          const k = s > 0 ? 0 : 7;
          this._pol(s * 0.55, 2.4, 3.6, _P);
          _D.set(cx + px * s, this.world.heightAt(cx, cz) + 0.7, cz + pz * s);
          _P.lerp(_D, u); this._ov(k, _P, lerp(2.6, 0.6, u));
        }
        for (const k of [1, 6]) this._ovPol(k, ANG[k] > Math.PI ? ANG[k] - 6.283 : ANG[k], 3.4, 0.5, 1.0);
        this.tCrouch = f < 46 ? 0.7 : 0.4; this.tPitch = f < 46 ? 0.28 : 0.1;
      }
      if (f === 36) this.events.push({ type: 'stomp', strength: 1.0 }, { type: 'explode', pos: new THREE.Vector3(this.cap.x, this.world.heightAt(this.cap.x, this.cap.z) + 0.4, this.cap.z), radius: 2.6 });
    } else if (id === 'ink') {
      if (f < 30) this.yaw = approachAngle(this.yaw, angTo, 0.035);
      const u = E.inout(Math.min(1, f / 30));
      this.tPitch = f < 68 ? -0.5 * u : 0; this.tCrouch = 0.3 * u; this.tInflate = f < 58 ? 0.1 * u : 0;
      if (f < 74) { this._ovPol(0, 0.9, 3.2, 1.8 + 1.4 * u, 2.0); this._ovPol(7, -0.9, 3.2, 1.8 + 1.4 * u, 2.0); }
      if (f === 34 || f === 40 || f === 46 || f === 52) this._spray(player, dist, f === 34);
    } else if (id === 'roll') {
      const N0 = 36, N = 44;
      const u = E.inout(Math.min(1, f / 32));
      if (f < N0) { this.tCrouch = 0.55 * u; this.tPitch = 0.1 * u; }
      if (f < 100) {
        let R = lerp(5.0, 2.8, u), h = 0.5, lag = 0;
        if (f >= 28 && f < N0) R = lerp(2.8, 5.5, (f - 28) / 8);
        if (f >= N0) { const t = clamp((f - N0) / N, 0, 1); R = 7.0; h = 0.9 + 0.4 * Math.sin(Math.PI * t); lag = 1.1 * Math.sin(Math.PI * Math.min(1, t * 1.2)); }
        if (f >= 82) { R = lerp(7.0, 4.5, clamp((f - 82) / 12, 0, 1)); }
        for (let i = 0; i < NT; i++) this._ovPol(i, ANG[i] - S * lag, R, h, 0.7);
      }
      if (f >= N0 && f < N0 + N) {
        const t = (f - N0) / N, om = (2 * Math.PI * 1.45) * (Math.PI / 2) * Math.sin(Math.PI * t) / N * rageMul;
        this.yaw += S * om; this.tRoll = S * 0.45 * Math.sin(Math.PI * t); this.tCrouch = 0.35;
      } else this.tRoll = 0;
      if (f === 52 || f === 66) this.events.push({ type: 'stomp', strength: 0.6 });
    } else if (id === 'roar') {
      const u = E.inout(Math.min(1, f / 24));
      if (f < 100) {
        this.tCrouch = 0.35 * u; this.tPitch = -0.25 * u; this.tInflate = f > 24 && f < 80 ? 0.12 + 0.03 * Math.sin(f * 1.7) : 0.12 * u;
        if (f < 84) for (let i = 0; i < NT; i++) { const ph = ANG[i] > Math.PI ? ANG[i] - 6.283 : ANG[i]; this._ovPol(i, ph, 3.2, 2.0 + 2.2 * u + 0.4 * Math.sin(f * 0.25 + i), 2.6); }
      }
      if (f === a.roarAt) this.events.push({ type: 'roar' });
      if (f > a.roarAt && f < 80) this.wobV += 0.05 * Math.sin(f * 2.5);
    }
    // hit windows
    const h = a.hits;
    for (let i = 0; i < h.length; i++) if (f === h[i].f[0]) { this.attackId++; this.winIds[i] = this.attackId; this.attack = h[i]; }
    this.f++;
    return fwd;
  }

  _spray(player, dist, first) {
    if (first) { this.attackId++; this.sprayId = this.attackId; this.hitPlayer = -1; }
    this.bodyG.updateMatrixWorld(true);
    _v.set(1.0, -0.4, 1.9).applyMatrix4(this.bodyG.matrixWorld);
    const ang = this._angTo, base = clamp(dist, 6, 20);
    let n = 0;
    for (const d of this.drops) {
      if (d.on) continue;
      const k = n++, s = (k - 0.5) / 2; // two per volley: fan across
      const a = ang + (this.rng() - 0.5) * 0.08 + s * 0.16 + (this.rng() - 0.5) * 0.1, dd = clamp(base + (this.rng() - 0.3) * 4, 5, 22);
      const T = 0.62 + this.rng() * 0.1;
      d.on = true; d.armed = false; d.life = 90; d.p.copy(_v);
      d.v.set(Math.sin(a) * dd / T, 0, Math.cos(a) * dd / T);
      const gT = this.world.heightAt(_v.x + d.v.x * T, _v.z + d.v.z * T);
      d.v.y = (gT + 0.3 - _v.y + 0.5 * 12 * T * T) / T;
      d.t0 = 0;
      if (n >= 2) break;
    }
  }

  _updateDrops(dt) {
    const inkM = this.ink;
    let any = false;
    for (let i = 0; i < 10; i++) {
      const d = this.drops[i];
      if (d.on) {
        any = true;
        d.life--; d.v.y -= 12 * dt; d.p.addScaledVector(d.v, dt);
        d.armed = d.life < 88;
        const g = this.world.heightAt(d.p.x, d.p.z);
        if (d.p.y < g + 0.25 || d.life <= 0) {
          d.on = false; d.armed = false;
          this.events.push({ type: 'explode', pos: new THREE.Vector3(d.p.x, g + 0.3, d.p.z), radius: 1.6 });
          const pd = this.puddles[this._puddleI++ % 10]; pd.life = 140; pd.x = d.p.x; pd.y = g + 0.04; pd.z = d.p.z; pd.s = 0.9 + this.rng() * 0.7;
        }
        _o.position.copy(d.p); _o.scale.set(0.42, 0.42, 0.42 + Math.min(1.0, d.v.length() * 0.05));
        _v3.copy(d.p).add(d.v); _o.lookAt(_v3);
        _o.updateMatrix(); inkM.setMatrixAt(i, _o.matrix);
      } else { _o.scale.setScalar(0); _o.position.set(0, -500, 0); _o.rotation.set(0, 0, 0); _o.updateMatrix(); inkM.setMatrixAt(i, _o.matrix); }
    }
    for (let i = 0; i < 10; i++) {
      const p = this.puddles[i];
      if (p.life > 0) { any = true; p.life--; const s = p.s * (1 - Math.pow(1 - Math.min(1, (140 - p.life) / 14), 2)) * Math.min(1, p.life / 40); _o.position.set(p.x, p.y, p.z); _o.rotation.set(0, 0, 0); _o.scale.set(s * 1.7, 0.05, s * 1.7); }
      else { _o.scale.setScalar(0); _o.position.set(0, -500, 0); }
      _o.updateMatrix(); inkM.setMatrixAt(10 + i, _o.matrix);
    }
    if (any || this._inkDirty) { inkM.instanceMatrix.needsUpdate = true; this._inkDirty = any; }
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
    this._lat = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
    const rage = this.enraged > 0, rageMul = rage ? 1.25 : 1;
    if (this.enraged > 0) { this.enraged--; if (this.enraged === 0) { this.events.push({ type: 'calm' }); this.rage = 0; this.calmT = 1200; } }
    else if (this.calmT > 0) this.calmT--;
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k]--;
    this.prevYaw = this.yaw; this.prevPos.copy(this.pos);
    this.tellV = Math.max(0, this.tellV - 0.05);
    for (let i = 0; i < NT; i++) this.ov[i].tw = 0;
    this.tCrouch = 0; this.tPitch = 0; this.tRoll = 0; this.tInflate = 0;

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
          this.cooldown -= rageMul * (dist < 7 && absRel > 0.8 ? 2.5 : 1);
          this.moveT--;
          if (this.limp && !this.limpShown) { this.limpShown = true; this.move = 'flee'; this.moveT = 300; this.events.push({ type: 'limp' }); }
          const walk = this.limp ? WALK_LIMP : rage ? WALK_RAGE : WALK;
          if (this.move === 'flee') {
            let fh = angTo + Math.PI;
            if (this.nav.enabled) fh += this.nav.avoid(this.pos, fh);
            this.yaw = approachAngle(this.yaw, fh, 0.03);
            this.speed = damp(this.speed, Math.abs(angleDiff(this.yaw, fh)) < 1 ? walk : 0.6, 3, dt);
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
            this.yaw = approachAngle(this.yaw, angTo, 0.03);
            side = this.strafeDir * 1.7;
            this.speed = damp(this.speed, dist > 11 ? 1.2 : dist < 6 ? -0.7 : 0, 3, dt);
            fwd = this.speed;
            if (this.moveT <= 0 || dist > 18) { this.move = 'approach'; this.cooldown = Math.min(this.cooldown, 8); }
            break;
          }
          if (this.cooldown <= 0) {
            const c = this._choose(dist, absRel);
            if (c === 'strafe') { this.move = 'strafe'; this.moveT = 50 + this.rng() * 60; this.strafeDir = this.rng() < 0.5 ? -1 : 1; this.cooldown = 0; break; }
            if (c) { if (c !== 'roll') { this.yaw = approachAngle(this.yaw, angTo, 0.25); this._rel = angleDiff(this.yaw, angTo); } this.startAttack(c); break; }
          }
          const want = dist > 7.0 ? walk : absRel > 0.5 ? 0.8 : 0;
          this.speed = damp(this.speed, want, 3, dt);
          const ch = this.nav.enabled && dist > 9 ? angTo + this.nav.avoid(this.pos, angTo) * 0.8 : angTo;
          this.yaw = approachAngle(this.yaw, ch, 0.026 * rageMul);
          fwd = this.speed;
          break;
        }
        case 'attack': {
          fwd = this._attackDrive(player, dist, angTo, rageMul);
          if (this.f >= this.atk.len) {
            this.cooldown = (rage ? 22 : 42) + this.rng() * (rage ? 35 : 55);
            if (this.rng() < 0.2 && !this.limp) { this.move = 'strafe'; this.moveT = 50 + this.rng() * 50; this.strafeDir = this.rng() < 0.5 ? -1 : 1; }
            if (this.retaliate > 0 && this.attackName !== 'roar') this.retaliate = 0;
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
          this.yaw = approachAngle(this.yaw, want, 0.036);
          const top = tr.purpose === 'nest' ? WALK_LIMP + 0.3 : tr.purpose === 'pursue' ? (rage ? WALK_RAGE : WALK) : 1.9;
          this.speed = damp(this.speed, Math.abs(err) > 1.1 ? 0.6 : top * (1 - Math.min(0.6, Math.abs(err) * 0.45)), 3, dt);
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
          const topple = this.flinchTopple, len = topple ? 190 : 50, f = this.f;
          this.speed = 0;
          if (topple) {
            const u = f < 22 ? EASE.out3(f / 22) : f > 150 ? 1 - EASE.inout((f - 150) / 40) : 1;
            this.tCrouch = 1.5 * u; this.tPitch = -0.35 * u; this.tRoll = 0.6 * u;
            for (let i = 0; i < NT; i++) {
              const ph = (ANG[i] > Math.PI ? ANG[i] - 6.283 : ANG[i]) + (f > 30 && f < 150 ? Math.sin(f * 0.14 + i * 1.3) * 0.28 : 0);
              if (f < 175) this._ovPol(i, ph, 5.4 + Math.sin(f * 0.2 + i) * 0.6, 0.4, 0.5);
            }
            if (f === 26) this.events.push({ type: 'stomp', strength: 0.9 });
          } else {
            const s = Math.sin(Math.PI * f / len);
            this.tPitch = -0.38 * s; this.tCrouch = 0.5 * s; this.wobV += f < 4 ? 1.2 : 0;
            if (f < 30) for (let i = 0; i < NT; i++) { const ph = ANG[i] > Math.PI ? ANG[i] - 6.283 : ANG[i]; this._ovPol(i, ph, 3.4, 0.6, 1.2); }
          }
          fwd = f < 10 ? (topple ? -0.8 : -1.8) : 0;
          this.f++;
          if (this.f >= len) { this.cooldown = 20; this.setState('chase'); }
          break;
        }
        case 'dead': {
          const u = EASE.out3(Math.min(1, this.f / 90));
          this.tCrouch = 1.75 * u; this.tPitch = -0.25 * u; this.tRoll = 0.25 * u;
          for (let i = 0; i < NT; i++) { const ph = (ANG[i] > Math.PI ? ANG[i] - 6.283 : ANG[i]); this._ovPol(i, ph, 5.0 + 0.9 * u, 0.3, 0.5); }
          this.eyeFade = Math.max(0, 1 - Math.max(0, this.f - 60) / 60);
          if (this.f === 40) this.events.push({ type: 'stomp', strength: 1.2 });
          if (this.f < 400) this.f++;
          fwd = this.f < 14 ? -1.2 : 0;
          break;
        }
      }
      if (this.state === 'sleep') { this.tCrouch = 1.35; this.tPitch = -0.1; for (let i = 0; i < NT; i++) { if (this.f > 24) { const ph = ANG[i] > Math.PI ? ANG[i] - 6.283 : ANG[i]; this._ovPol(i, ph, 5.0, 0.3, 0.4); } } }
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      this.pos.x += (fx * fwd + fz * side) * dt;
      this.pos.z += (fz * fwd - fx * side) * dt;
      this.world.resolve(this.pos, 3.0);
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
    this._updateDrops(dt);
    this._updateSevered(dt);
  }

  // Body pose, gait and tentacle meshes.
  _pose(dt) {
    const t = this.t / 60;
    const sp = this.vel.length();
    this.phase += sp * dt * 1.3;
    const k = 8;
    this.crouch = damp(this.crouch, this.tCrouch * 1.0, k, dt);
    this.pitch = damp(this.pitch, this.tPitch, k, dt);
    this.roll = damp(this.roll, this.tRoll, 6, dt);
    this.inflate = damp(this.inflate, this.tInflate, 8, dt);
    this.wobV += (-300 * this.wob - 14 * this.wobV) * dt; this.wob += this.wobV * dt;
    const yawVel = angleDiff(this.prevYaw, this.yaw);
    const sink = this.state === 'sleep' ? Math.min(0.7, this.f * 0.02) : 0;
    this.sink = damp(this.sink, sink, 3, dt);
    const bob = Math.sin(this.phase * 2) * 0.09 * clamp(sp / WALK, 0, 1.2) + Math.sin(t * 1.5) * 0.04;
    const alive = this.state !== 'dead';
    const g = this.bodyG;
    g.position.y = BODY_H - this.crouch * 1.0 + bob - this.sink;
    g.rotation.set(this.pitch + this.wob * 0.25 + clamp(sp * 0.01, 0, 0.05), clamp(-yawVel * 3, -0.2, 0.2), this.roll - clamp(yawVel * 4, -0.2, 0.2), 'YXZ');
    const br = alive ? Math.sin(t * 1.6) * 0.016 : 0, inf = 1 + this.inflate + br;
    g.scale.set(inf * BS, inf * BS * (1 + br), inf * BS);
    this.root.updateMatrixWorld(true);
    g.updateMatrixWorld(true);
    this._gait(dt);
    this._tentacles(dt, t);
    this.pAttr.needsUpdate = true; this.nAttr.needsUpdate = true;
  }

  _gait(dt) {
    let stepping = 0;
    for (let i = 0; i < NT; i++) if (this.foot[i].t >= 0) stepping++;
    this.stepCool--;
    const moving = this.vel.lengthSq() > 0.04 || this.state === 'attack' || Math.abs(angleDiff(this.prevYaw, this.yaw)) > 0.004;
    for (let i = 0; i < NT; i++) {
      const F = this.foot[i], O = this.ov[i];
      // override weight
      O.w += (O.tw - O.w) * (O.tw > O.w ? 0.34 : 0.1);
      if (O.w < 0.003 && O.tw === 0) O.w = 0;
      if (F.t >= 0) {
        F.t += 1 / F.dur;
        const e = F.t >= 1 ? 1 : EASE.inout(F.t);
        F.cur.lerpVectors(F.from, F.to, e);
        F.cur.y = lerp(F.from.y, F.to.y, e) + Math.sin(Math.PI * Math.min(1, F.t)) * (0.9 + 0.12 * this.vel.length());
        if (F.t >= 1) {
          F.t = -1; F.cur.copy(F.to); stepping--;
          if (this.stepCool <= 0 && (i === 0 || i === 7 || i === 3 || i === 4)) { this.events.push({ type: 'step', strength: Math.min(1, 0.22 + this.vel.length() * 0.08) }); this.stepCool = 12; }
        }
        continue;
      }
      if (O.w > 0.25) continue;
      this._restTarget(i, _D);
      const d = Math.hypot(_D.x - F.cur.x, _D.z - F.cur.z);
      if (d > 7) { F.cur.copy(_D); continue; }
      const thr = moving ? 1.5 : 2.4;
      if (d > thr && stepping < 3 && this.foot[(i + 1) % NT].t < 0 && this.foot[(i + NT - 1) % NT].t < 0) {
        F.from.copy(F.cur); F.to.copy(_D); F.to.x += (_D.x - F.cur.x) * 0.25; F.to.z += (_D.z - F.cur.z) * 0.25;
        F.to.y = this.world.heightAt(F.to.x, F.to.z);
        F.t = 0; F.dur = clamp(26 - this.vel.length() * 3, 13, 26); stepping++;
      } else F.cur.y = this.world.heightAt(F.cur.x, F.cur.z);
    }
  }

  _tentacles(dt, t) {
    const pa = this.posA, na = this.norA, rc = this.rc, rr = this.rr;
    const W = this.bodyG.matrixWorld, world = this.world;
    const bx = this.pos.x, bz = this.pos.z;
    const rage = this.enraged > 0 ? 1.4 : 1;
    for (let i = 0; i < NT; i++) {
      const F = this.foot[i], O = this.ov[i];
      // anchor on the underside of the body
      _A.set(Math.sin(ANG[i]) * 1.45, -0.8, Math.cos(ANG[i]) * 1.45).applyMatrix4(W);
      // tip
      _D.copy(F.cur);
      let arch = 0.8;
      if (O.w > 0) { _D.lerp(O.p, O.w); arch = lerp(0.8, O.arch, O.w); }
      const tv = this.tvel[i];
      tv.set((_D.x - this.tipPrev[i].x) / dt, (_D.y - this.tipPrev[i].y) / dt, (_D.z - this.tipPrev[i].z) / dt);
      this.tipPrev[i].copy(_D);
      // control points
      let ox = _A.x - bx, oz = _A.z - bz; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
      _B.set(_A.x + ox * 1.8, _A.y + 0.45 + arch * 0.9, _A.z + oz * 1.8);
      _C.set(_D.x - ox * 0.7, _D.y + 0.8 + arch * 0.8, _D.z - oz * 0.7);
      // Bezier rings 0..NB-1
      for (let k = 0; k < NB; k++) {
        const u = k / (NB - 1), v = 1 - u, a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, d = u * u * u;
        const o = (i * NR + k) * 3;
        rc[o] = a * _A.x + b * _B.x + c * _C.x + d * _D.x;
        rc[o + 1] = a * _A.y + b * _B.y + c * _C.y + d * _D.y;
        rc[o + 2] = a * _A.z + b * _B.z + c * _C.z + d * _D.z;
      }
      // tail: continues past the tip, dragging on the ground
      let hx = _D.x - bx, hz = _D.z - bz; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
      const td = this.tdir[i];
      const tanY = clamp((_D.y - _C.y) * 0.25, -0.5, 0.5);
      _dir.set(hx - tv.x * 0.07, tanY * 0.6, hz - tv.z * 0.07);
      if (_dir.lengthSq() < 1e-4) _dir.set(hx, 0, hz);
      _dir.normalize();
      td.lerp(_dir, 0.3).normalize();
      _dir.copy(td);
      let px = _D.x, py = _D.y, pz = _D.z;
      const wig = 0.1 * rage;
      for (let k = NB; k < NR; k++) {
        const s = k - NB + 1;
        const cs = Math.cos(Math.sin(t * 1.1 + i * 1.7 + s * 0.55) * wig * (0.4 + s * 0.12)), sn = Math.sin(Math.sin(t * 1.1 + i * 1.7 + s * 0.55) * wig * (0.4 + s * 0.12));
        const dx2 = _dir.x * cs - _dir.z * sn, dz2 = _dir.x * sn + _dir.z * cs; _dir.x = dx2; _dir.z = dz2;
        _dir.y -= 0.1 + (this.cut[i] ? 0 : 0.03 * s);
        _dir.normalize();
        px += _dir.x * 0.5; py += _dir.y * 0.5; pz += _dir.z * 0.5;
        const gy = world.heightAt(px, pz) + rr[i * NR + k] * 0.8 + 0.02;
        if (py < gy) { py = gy; _dir.y = Math.max(_dir.y, 0) * 0.3; _dir.normalize(); }
        const o = (i * NR + k) * 3; rc[o] = px; rc[o + 1] = py; rc[o + 2] = pz;
      }
      // keep the last Bezier rings above ground
      for (let k = NB - 3; k < NB; k++) { const o = (i * NR + k) * 3; const gy = world.heightAt(rc[o], rc[o + 2]) + 0.25; if (rc[o + 1] < gy) rc[o + 1] = gy; }
      // radii (+ cut stump)
      const ck = this.cut[i] ? CUT_K : NR;
      for (let k = 0; k < NR; k++) {
        let r = ringRest(k);
        if (k > ck) { rc[(i * NR + k) * 3] = rc[(i * NR + ck) * 3]; rc[(i * NR + k) * 3 + 1] = rc[(i * NR + ck) * 3 + 1]; rc[(i * NR + k) * 3 + 2] = rc[(i * NR + ck) * 3 + 2]; r = k === ck + 1 ? ringRest(ck) * 0.4 : 0; }
        else if (k === ck && ck < NR) r *= 0.85;
        rr[i * NR + k] = r;
      }
      // write tube vertices
      for (let k = 0; k < NR; k++) {
        const o = (i * NR + k) * 3, ko = (i * NR + Math.min(NR - 1, k + 1)) * 3, kp = (i * NR + Math.max(0, k - 1)) * 3;
        _T.set(rc[ko] - rc[kp], rc[ko + 1] - rc[kp + 1], rc[ko + 2] - rc[kp + 2]);
        if (_T.lengthSq() < 1e-8) _T.set(ox, 0, oz);
        _T.normalize();
        if (Math.abs(_T.y) > 0.93) _S.set(-oz, 0, ox).cross(_T).multiplyScalar(-1); else _S.crossVectors(_T, UP);
        // note: for near-vertical tangents use the outward direction as reference
        if (Math.abs(_T.y) > 0.93) { _U.set(ox, 0, oz); _S.crossVectors(_T, _U); }
        _S.normalize(); _U.crossVectors(_S, _T).normalize();
        const r = rr[i * NR + k], vb = (i * NR + k) * NV * 3;
        for (let j = 0; j < NV; j++) {
          const sn = SIN[j], cs = COS[j];
          const nx = _S.x * sn - _U.x * cs, ny = _S.y * sn - _U.y * cs, nz = _S.z * sn - _U.z * cs;
          const q = vb + j * 3;
          // flatten the underside slightly (feet are wider than tall)
          const fl = ny < 0 ? 1 + ny * 0.0 : 1;
          pa[q] = rc[o] + nx * r * fl; pa[q + 1] = rc[o + 1] + ny * r; pa[q + 2] = rc[o + 2] + nz * r;
          na[q] = nx; na[q + 1] = ny; na[q + 2] = nz;
        }
      }
    }
  }

  _finish() {
    const W = this.bodyG.matrixWorld;
    for (const h of this.hurt) {
      if (h.off) { h.w.set(0, -1000, 0); continue; }
      if (h.kind === 'b') { h.w.copy(h.o).applyMatrix4(W); if (h.part === 'head' && h.r > 1 && false) h.w.y += 0; }
      else { const o = (h.ti * NR + h.k) * 3; h.w.set(this.rc[o], this.rc[o + 1], this.rc[o + 2]); h.r = this.rr[h.ti * NR + h.k] * 1.15 + 0.22; }
    }
    this.lockPoint.set(0, 1.1, 0.6).applyMatrix4(W);
    const rage = this.enraged > 0;
    this.mats.eye.emissiveIntensity = (0.25 + this.tellV * 3 + (rage ? 1.2 : 0)) * this.eyeFade;
    this.mats.eye.emissive.set(rage ? '#ff3a18' : '#ff9a20');
    const blink = this.t % 297 < 8 ? Math.abs(this.t % 297 - 4) / 4 : 1;
    const open = Math.max(0.1, Math.min(blink, this.state === 'sleep' ? 0.1 : this.eyeFade < 0.5 ? this.eyeFade * 2 : 1));
    for (const e of this.eyes) e.m.scale.y = open;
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
        const add = (ti, k, r) => { const h = this.hitPool[n++], o = (ti * NR + k) * 3; h.r = r; h.p.set(this.rc[o], this.rc[o + 1], this.rc[o + 2]); out.push(h); };
        const S = this.atkSide;
        if (id === 'slam') { const k = S > 0 ? 0 : 7; add(k, 10, 1.8); add(k, 8, 1.4); add(k, 9, 1.6); }
        else if (id === 'sweep') { const k = (i === 0) === (S > 0) ? 7 : 0; add(k, 10, 1.5); add(k, 12, 1.3); add(k, 15, 1.0); add(k, 8, 1.4); add(k, 6, 1.5); }
        else if (id === 'grab') { for (const k of [0, 7]) { add(k, 10, 1.7); add(k, 8, 1.4); } }
        else if (id === 'roll') { for (let k = 0; k < NT; k++) { add(k, 10, 1.5); add(k, 7, 1.4); } { const h = this.hitPool[n++]; h.r = 3.7; h.p.copy(this.hurt[8].w); out.push(h); } }
        this.attack = w; this.attackId = this.winIds[i]; this.hitPlayer = -1;
        return out.length ? out : null;
      }
    }
    if (this.sprayId >= 0 && !this._isDone(this.sprayId)) {
      let n = 0;
      for (const d of this.drops) if (d.on && d.armed) { const h = this.hitPool[n++]; h.r = 1.0; h.p.copy(d.p); out.push(h); }
      if (n) { this.attack = INK_HIT; this.attackId = this.sprayId; this.hitPlayer = -1; return out; }
    }
    return null;
  }
  _isDone(id) { return id >= 0 && this._done.includes(id); }

  _nearestTentacle() {
    const pl = this._pl;
    let best = -1, bd = 1e9;
    const blade = pl && pl.bladeWorld && pl.bladeWorld.length ? pl.bladeWorld[pl.bladeWorld.length - 1] : (pl ? pl.pos : null);
    if (!blade) return -1;
    for (const h of this.hurt) {
      if (h.kind !== 't' || h.off) continue;
      const d = h.w.distanceTo(blade) - h.r;
      if (d < bd) { bd = d; best = h.ti; }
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
    if (this.hp <= 0) { this.hp = 0; this.dead = true; this.setState('dead'); info.killed = true; return info; }
    let ti = -1;
    if (part === 'tentacle') {
      ti = this._nearestTentacle();
      if (ti >= 0) {
        this.tentDmg[ti] += dmg;
        if (!this.cut[ti] && this.tentDmg[ti] >= TENT_CUT) { this._cutTentacle(ti); info.broke = 'tentacle'; info.cut = 'tentacle'; this.events.push({ type: 'break', part: 'tentacle' }); }
      }
    }
    if (part === 'head' && !this.broken.head && this.partDmg.head >= HEAD_BREAK) {
      this.broken.head = true;
      this.fins[0].scale.set(0.6, 0.12, 0.5); this.fins[0].rotation.z += 0.5; this.scar.visible = true; // torn fin + scar
      info.broke = 'head'; this.events.push({ type: 'break', part: 'head' });
    }
    if (!this.limp && this.hp < this.maxHp * 0.2) this.limp = true;
    const canFlinch = this.state !== 'flinch' && !(this.state === 'attack' && this.attackName === 'roar');
    if ((this.staggerAcc >= this.staggerThresh || info.broke) && canFlinch) {
      this.staggerAcc = 0; this.staggerThresh *= 1.15;
      this.flinchTopple = !!info.cut;
      this.setState('flinch'); info.flinch = true;
    }
    if (this.enraged === 0 && this.calmT <= 0 && this.rage >= 1470 && this.state !== 'flinch') { this.rage = 0; this.enraged = 60 * 45; info.enraged = true; this.startAttack('roar'); }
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

  _cutTentacle(i) {
    this.cut[i] = true; this.broken.tentacle = true; this.broken.tail = true; // 'tail' mirrors the wyvern flag (carve / reward compat)
    const cnt = this.cut.filter(Boolean).length;
    // snapshot rings CUT_K..NR-1 into a falling piece
    const n = NR - CUT_K, NVv = NS + 1;
    const pos = new Float32Array(n * NVv * 3), nor = new Float32Array(n * NVv * 3), uv = new Float32Array(n * NVv * 2);
    const cx = this.rc[(i * NR + CUT_K) * 3], cy = this.rc[(i * NR + CUT_K) * 3 + 1], cz = this.rc[(i * NR + CUT_K) * 3 + 2];
    const srcU = this.tg.attributes.uv.array;
    for (let k = 0; k < n; k++) for (let j = 0; j < NVv; j++) {
      const s = ((i * NR + CUT_K + k) * NVv + j), d = (k * NVv + j);
      pos[d * 3] = this.posA[s * 3] - cx; pos[d * 3 + 1] = this.posA[s * 3 + 1] - cy; pos[d * 3 + 2] = this.posA[s * 3 + 2] - cz;
      nor[d * 3] = this.norA[s * 3]; nor[d * 3 + 1] = this.norA[s * 3 + 1]; nor[d * 3 + 2] = this.norA[s * 3 + 2];
      uv[d * 2] = srcU[s * 2]; uv[d * 2 + 1] = srcU[s * 2 + 1];
    }
    const idx = [];
    for (let k = 0; k < n - 1; k++) for (let j = 0; j < NS; j++) { const a = k * NVv + j, b = a + NVv; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.mats.tent); mesh.castShadow = true; mesh.frustumCulled = false;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(ringRest(CUT_K) * 0.95, 10, 8), this.mats.flesh); cap.scale.set(1, 1, 0.3); mesh.add(cap);
    mesh.position.set(cx, cy, cz);
    this.scene.add(mesh);
    const ox = cx - this.pos.x, oz = cz - this.pos.z, ol = Math.hypot(ox, oz) || 1;
    const piece = { mesh, vel: new THREE.Vector3(ox / ol * 3, 4.5, oz / ol * 3), settled: false };
    this.sevList.push(piece);
    if (!this.severed) this.severed = piece;
    // hurt sphere beyond the cut goes away
    for (const h of this.hurt) if (h.kind === 't' && h.ti === i && h.k > CUT_K) h.off = true;
    // cut stump stays hittable
    void cnt;
  }

  _updateSevered(dt) {
    for (const s of this.sevList) {
      if (s.settled) continue;
      const m = s.mesh;
      s.vel.y -= 14 * dt; m.position.addScaledVector(s.vel, dt);
      const g = this.world.heightAt(m.position.x, m.position.z) + 0.3;
      if (m.position.y < g) {
        m.position.y = g;
        if (s.vel.y < -3) { s.vel.y *= -0.3; s.vel.x *= 0.5; s.vel.z *= 0.5; this.events.push({ type: 'stomp', strength: 0.3 }); }
        else { s.vel.set(0, 0, 0); s.settled = true; }
      }
    }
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
    else { this.idleMode = 'graze'; this.idleT = 200 + this.rng() * 200; this.travelT = 3000 + this.rng() * 3000; this.setState('idle'); }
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
      const opts = w.areas.filter((a) => a.id !== this.area && a.id !== w.nestArea);
      if (opts.length) { this._startTravel(opts[Math.floor(this.rng() * opts.length)].id, 'wander'); return; }
      this.travelT = 3600;
    }
    if (this.idleMode === 'graze') {
      this.speed = damp(this.speed, 0, 4, dt);
      if (--this.idleT <= 0) {
        const p = w.randomPointInArea ? w.randomPointInArea(this.area, this.rng) : { x: this.pos.x, z: this.pos.z };
        this.wanderPt.x = p.x; this.wanderPt.z = p.z; this.idleMode = 'walk'; this.idleT = 900;
      }
    } else {
      const h = Math.atan2(this.wanderPt.x - this.pos.x, this.wanderPt.z - this.pos.z);
      const want = h + this.nav.avoid(this.pos, h);
      const err = angleDiff(this.yaw, want);
      this.yaw = approachAngle(this.yaw, want, 0.016);
      this.speed = damp(this.speed, Math.abs(err) > 1 ? 0.4 : 1.2, 2, dt);
      if (Math.hypot(this.wanderPt.x - this.pos.x, this.wanderPt.z - this.pos.z) < 3 || --this.idleT <= 0) { this.idleMode = 'graze'; this.idleT = 300 + this.rng() * 400; }
    }
  }
}
