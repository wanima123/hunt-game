// First large monster: "Rathgore" (working title) - a heavy bipedal fire wyvern.
// Model: model.js (merged per-joint meshes). Animation: anim.js (key poses /
// clips / frame data) + additive procedural layers (foot planting IK, tail lag,
// breathing, look-at, hit wobble). AI: weighted choice by distance / angle /
// HP / rage with cooldowns, anti-repeat and repositioning.
import * as THREE from 'three';
import { clamp, damp, angleDiff, approachAngle, makeRng, lerp, EASE } from '../core/mathx.js';
import { buildModel, TAIL_N, FINGERS } from './model.js';
import { PoseBuf, CLIPS, ATTACKS, PARTS, FIRE_HIT } from './anim.js';
import { Feet } from './legs.js';
import { Fireball } from './fireball.js';
import { Nav } from './nav.js';
import { canSee, SENSE } from './sense.js';
import { detectQuality } from './tex.js';

export const MONSTER_CLIPS = CLIPS;
export { ATTACKS };

const COOLDOWN = { bite: 0, bite2: 150, spin: 220, sweep: 130, charge: 300, charge2: 0, hip: 160, fireball: 560, pounce: 460, roar: 2400 };
const WALK = 3.4, WALK_RAGE = 4.3, WALK_LIMP = 2.3;
const WOB_K = 520, WOB_C = 16;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const BODY_ATTACH = [0.72, 0.5, -1.25];
const EYE_CALM = new THREE.Color('#ffb020'), EYE_RAGE = new THREE.Color('#ff3412');
const TRI = [2, 3, 4, 2, 4, 5, 2, 5, 6, 2, 6, 7, 2, 7, 8, 2, 8, 9, 2, 9, 1, 1, 9, 0, 0, 10, 2, 0, 2, 1];

export class Monster {
  constructor(scene, world, seed = 3, opts = {}) {
    Object.assign(this, buildModel(detectQuality(opts.quality)));
    scene.add(this.root);
    this.scene = scene;
    this.world = world;
    this.rng = makeRng(seed);
    this.pos = new THREE.Vector3(0, 0, 12);
    this.yaw = Math.PI;
    this.prevYaw = this.yaw;
    this.prevPos = this.pos.clone();
    this.vel = new THREE.Vector3();
    this.hp = this.maxHp = 5600;
    this.state = 'idle';
    this.f = 0; this.curF = 0;
    this.atk = null; this.attack = null; this.attackName = null; this.attackId = 0; this.hitPlayer = -1;
    this.cooldown = 60;
    this.speed = 0; this.phase = 0; this.t = 0;
    this.aware = false; this.enraged = 0; this.rage = 0;
    this.staggerAcc = 0; this.staggerThresh = 930;
    this.calmT = 0; // frames before rage can build again
    this.partDmg = { head: 0, neck: 0, body: 0, leg: 0, tail: 0 };
    this.broken = {};
    this.events = [];
    this.dead = false; this.frozen = false;
    this.lockPoint = new THREE.Vector3();
    this.air = 0;
    this.move = 'approach'; this.moveT = 0; this.strafeDir = 1;
    this.limp = false; this.limpShown = false;
    this.ikW = 1;
    this.tellV = 0; this.emberV = 0; this.eyeFade = 1;
    this.cd = {}; this.hist = [];
    this.chain = 0;
    this._done = [-1, -1, -1, -1, -1, -1]; this._doneI = 0;
    this.winIds = [-1, -1, -1];
    this._rel = 0; this._dist = 99; this._lat = 0; this._angTo = 0;
    this.wanderT = 0; this.wanderYaw = this.yaw;
    this.fakeHold = 0; this.lunge = 0;
    this.leapFrom = new THREE.Vector3(); this.leapTo = new THREE.Vector3();
    this.severed = null;
    // multi-area navigation (falls back to a single arena when world.areas is missing)
    this.nav = new Nav(world);
    this.area = 0; this.inCorridor = false; this.trip = null; this.lostT = 0;
    this.travelT = 3600 + this.rng() * 3600; this.idleMode = 'graze'; this.idleT = 120; this.wanderPt = { x: 0, z: 0 };
    this.nestBound = false; this.retaliate = 0; this.sleepT = 0;
    const ms = world.monsterStart;
    if (ms) {
      this.pos.set(ms.x, 0, ms.z);
      this.area = ms.area || (world.areaAt ? world.areaAt(ms.x, ms.z) : 0);
      const A = world.areas && world.areas.find((a) => a.id === this.area);
      this.yaw = A ? Math.atan2(A.cx - ms.x, A.cz - ms.z) + 1.2 : this.yaw;
      this.prevYaw = this.yaw; this.prevPos.copy(this.pos); this.wanderYaw = this.yaw;
      this.wanderPt.x = ms.x; this.wanderPt.z = ms.z;
    }
    // pose buffers
    const names = [...Object.keys(this.rig.joints), 'body@p', 'footL', 'footR'];
    this.buf = new PoseBuf(names); this.last = new PoseBuf(names); this.snap = new PoseBuf(names);
    this.blendT = 1; this.blendLen = 1;
    this.tailLag = new Float32Array(TAIL_N);
    this.wob = {};
    for (const p of Object.keys(PARTS)) this.wob[p] = { x: 0, v: 0, side: 1 };
    this.feet = new Feet(this.legs, world);
    this.fire = new Fireball(scene, world);
    this.hitPool = Array.from({ length: 6 }, () => ({ p: new THREE.Vector3(), r: 1 }));
    this.hurt = [];
    for (const [part, def] of Object.entries(PARTS)) for (const [j, r, o] of def.spheres) {
      this.hurt.push({ part, jname: j, joint: this.rig.joints[j], r, o: new THREE.Vector3(...o), w: new THREE.Vector3(), off: false });
    }
    this._eyeSY = this.meshes.eyeL.scale.y;
    this._membTmp = Array.from({ length: 11 }, () => new THREE.Vector3());
    this._n = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._place();
    this.feet.reset(this.pos, this.yaw);
    this.rig.apply(this.buf.pose);
    this._finish();
  }

  zone(part) { return PARTS[part].zone; }

  setState(s, blend = 10) {
    this.state = s; this.f = 0;
    this.snap.copy(this.last); this.blendT = 0; this.blendLen = Math.max(1, blend);
  }

  startAttack(id) {
    const a = ATTACKS[id];
    if (!a) return;
    this.atk = a; this.attackName = id;
    this.attackId++;
    this.attack = a.hits ? a.hits[0] : { dmg: 0, kind: 'flinch' };
    this.hitPlayer = -1;
    this.winIds.fill(-1);
    this.clipName = a.clip; this.atkSide = 1;
    if (a.spin) { this.atkSide = this._rel >= 0 ? 1 : -1; if (this.atkSide < 0) this.clipName += '_m'; }
    if (a.sided) { this.atkSide = this._lat >= 0 ? 1 : -1; if (this.atkSide < 0) this.clipName += '_m'; }
    if (a.sweep) {
      const d = angleDiff(this.yaw + Math.PI, this._angTo);
      this.atkSide = d >= 0 ? 1 : -1;
      if (this.atkSide < 0) this.clipName += '_m';
      this.sweepSpan = Math.abs(d) + 0.9; this.sweepDone = 0;
    }
    if (id === 'charge') this.chain = 0;
    this.fakeHold = a.fake && this.rng() < 0.12 ? a.fake[1] : 0;
    this.cd[id] = COOLDOWN[id] || 0;
    this.hist.push(id); if (this.hist.length > 3) this.hist.shift();
    this.setState('attack', id === 'charge2' ? 6 : 9);
  }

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
    if (this.enraged > 0) { this.enraged--; if (this.enraged === 0) { this.events.push({ type: 'calm' }); this.rage = 0; this.calmT = 60 * 20; } }
    else if (this.calmT > 0) this.calmT--;
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k]--;
    this.prevYaw = this.yaw;
    this.prevPos.copy(this.pos);
    this.tellV = Math.max(0, this.tellV - 0.05);
    this.emberV = Math.max(0, this.emberV - 0.04);

    if (this.frozen) {
      this.buf.zero(); this.last.zero(); this.blendT = 1;
      this.rig.apply(this.buf.pose);
      this._place();
      this.feet.reset(this.pos, this.yaw);
      this.root.updateMatrixWorld(true);
      this.feet.solve(this.root, this.rig.joints.body, this.buf.pose, 1);
      this._finish();
      return;
    }

    const B = this.buf.zero();
    let fwd = 0, side = 0, ikTarget = 1, loco = false;
    this.curF = this.f;
    switch (this.state) {
      case 'idle': {
        loco = true;
        if (this.nav.enabled) { this._idleAreas(player, dist, angTo, B, dt); fwd = this.speed; break; }
        // Unaware: slow wander.
        if (--this.wanderT <= 0) { this.wanderT = 150 + this.rng() * 200; this.wanderYaw = Math.atan2(-this.pos.x, -this.pos.z) + (this.rng() - 0.5) * 2.4; }
        this.yaw = approachAngle(this.yaw, this.wanderYaw, 0.012);
        this.speed = damp(this.speed, Math.abs(angleDiff(this.yaw, this.wanderYaw)) < 0.6 ? 1.1 : 0.4, 2, dt);
        fwd = this.speed;
        if (!this.aware && (this._detect(player, dist) || this.hp < this.maxHp)) this.aware = true;
        if (this.aware) { this.yaw = approachAngle(this.yaw, angTo, 0.4); this._rel = angleDiff(this.yaw, angTo); this.startAttack('roar'); }
        break;
      }
      case 'chase': {
        loco = true;
        if (player.dead) { this.speed = damp(this.speed, 0, 3, dt); fwd = this.speed; break; }
        const absRel = Math.abs(rel);
        // punish players loitering at the flank / rear sooner (hip check, sweep, spin)
        this.cooldown -= rageMul * (dist < 7.5 && absRel > 0.8 ? 2.5 : 1);
        this.moveT--;
        if (this.limp && !this.limpShown) {
          this.limpShown = true; this.move = 'flee'; this.moveT = 300;
          this.events.push({ type: 'limp' });
        }
        const walk = this.limp ? WALK_LIMP : rage ? WALK_RAGE : WALK;
        if (this.move === 'flee') {
          let fh = angTo + Math.PI;
          if (this.nav.enabled) fh += this.nav.avoid(this.pos, fh);
          this.yaw = approachAngle(this.yaw, fh, 0.035);
          this.speed = damp(this.speed, Math.abs(angleDiff(this.yaw, fh)) < 1 ? walk : 0.8, 3, dt);
          fwd = this.speed;
          if (this.moveT <= 0) {
            this.move = 'approach'; this.cooldown = 30;
            if (this.nav.enabled && this.world.nestArea && this.area !== this.world.nestArea) this.nestBound = true;
          }
          break;
        }
        if (this.nav.enabled) {
          if (this.retaliate > 0 && --this.retaliate === 0 && this.nestBound) { /* gave up retaliating */ }
          if (this.nestBound && this.retaliate === 0) { this._startTravel(this.world.nestArea, 'nest'); break; }
          // lose the player: outside our area and far for 40 s
          const pa = this.world.areaAt(player.pos.x, player.pos.z);
          this.lostT = dist > SENSE.loseDist ? this.lostT + 1 : 0;
          if (this.lostT > SENSE.loseTicks) { this._lose(); break; }
          // player went to another area: navigate there instead of pushing into walls
          if (pa && pa !== this.area && dist > 16 && this.move !== 'strafe') { this._startTravel(pa, 'pursue', player.pos); break; }
        }
        if (this.move === 'strafe') {
          this.yaw = approachAngle(this.yaw, angTo, 0.05);
          side = this.strafeDir * 2.1;
          this.speed = damp(this.speed, dist > 11 ? 1.5 : dist < 6 ? -0.9 : 0, 3, dt);
          fwd = this.speed;
          if (this.moveT <= 0 || dist > 18) { this.move = 'approach'; this.cooldown = Math.min(this.cooldown, 8); }
          break;
        }
        if (this.cooldown <= 0 && !this.fire.active) {
          const choice = this._choose(dist, absRel);
          if (choice === 'strafe') { this.move = 'strafe'; this.moveT = 50 + this.rng() * 60; this.strafeDir = this.rng() < 0.5 ? -1 : 1; this.cooldown = 0; break; }
          if (choice) {
            if (choice !== 'spin' && choice !== 'sweep' && choice !== 'hip') { this.yaw = approachAngle(this.yaw, angTo, 0.25); this._rel = angleDiff(this.yaw, angTo); }
            this.startAttack(choice);
            break;
          }
        }
        const want = dist > 7.5 ? walk : absRel > 0.5 ? 0.9 : 0;
        this.speed = damp(this.speed, want, 3, dt);
        const ch = this.nav.enabled && dist > 9 ? angTo + this.nav.avoid(this.pos, angTo) * 0.8 : angTo;
        this.yaw = approachAngle(this.yaw, ch, (this.speed > 1 ? 0.03 : 0.032) * rageMul);
        fwd = this.speed;
        break;
      }
      case 'attack': {
        const a = this.atk, f = this.f;
        const holding = this.fakeHold > 0 && f === a.fake[0];
        B.addClip(CLIPS[this.clipName], f);
        if (holding) { this.fakeHold--; B.add3('head', Math.sin(this.t * 1.9) * 0.03, Math.sin(this.t * 1.3) * 0.04, 0); B.add3('jaw', Math.sin(this.t * 2.3) * 0.06, 0, 0); }
        if (f >= a.tell[0] && f <= a.tell[1]) this.tellV = Math.min(1, this.tellV + 0.12);
        if (f === a.tell[0] && !holding) this.events.push({ type: 'tell', name: this.attackName });
        if (a.root) for (const [s, e, fd, sd] of a.root) if (f >= s && f < e) {
          if (fd === 'auto' && f === s) this.lunge = clamp(dist - 5.7, -0.3, 2.8);
          fwd += ((fd === 'auto' ? this.lunge : fd) / (e - s)) * 60; side += ((sd * this.atkSide) / (e - s)) * 60; }
        if (a.turn) for (const [s, e, r] of a.turn) if (f >= s && f < e) this.yaw = approachAngle(this.yaw, angTo, r * rageMul);
        if (a.spin) {
          const [s, e] = a.spin;
          if (f >= s && f < e) { const t = (f - s) / (e - s); this.yaw += this.atkSide * ((Math.PI * 2) / (e - s)) * (1.6 - 1.2 * t); }
        }
        if (a.sweep) {
          const ant = f >= 6 && f < 24 ? -0.3 * (EASE.inout((f - 5) / 18) - EASE.inout(Math.max(0, f - 6) / 18)) : 0;
          let whip = 0;
          if (f >= 24 && f < 42) whip = this.sweepSpan * (EASE.out3((f - 23) / 18) - EASE.out3((f - 24) / 18)) + (f === 24 ? 0.3 : 0);
          this.yaw += this.atkSide * (ant + whip);
        }
        if (a.run) {
          const [s, e] = a.run;
          if (f < s) this.yaw = approachAngle(this.yaw, angTo, a.turnWind);
          else if (f < e) {
            const t = (f - s) / (e - s);
            fwd = lerp(9, 14, Math.min(1, t * 3)) * rageMul;
            if (t < 0.35) this.yaw = approachAngle(this.yaw, angTo, 0.012);
          } else fwd = Math.max(0, 9 * (1 - (f - e) / 16));
        }
        if (a.hop) { const [s, e, h] = a.hop; this.air = f >= s && f < e ? Math.sin(Math.PI * (f - s) / (e - s)) * h : 0; if (f === e) this.events.push({ type: 'stomp', strength: 0.4 }); }
        if (a.leap) {
          const [s, e] = a.leap;
          if (f === s) {
            const d = clamp(dist - 2.2, 3, 16);
            this.leapFrom.copy(this.pos);
            this.leapTo.set(this.pos.x + Math.sin(this.yaw) * d, 0, this.pos.z + Math.cos(this.yaw) * d);
            this.world.resolve(this.leapTo, 2.0);
            this.leapH = 2.2 + d * 0.1;
          }
          if (f >= s && f <= e) {
            const t = (f - s) / (e - s);
            this.pos.x = lerp(this.leapFrom.x, this.leapTo.x, t); this.pos.z = lerp(this.leapFrom.z, this.leapTo.z, t);
            this.air = 4 * this.leapH * t * (1 - t);
          }
          if (f === e) {
            this.air = 0;
            this.events.push({ type: 'land', pos: this.pos.clone(), radius: 3.6 }, { type: 'stomp', strength: 1.0 });
          }
        }
        if (a.ember && f >= a.ember[0] && f <= a.ember[1]) this.emberV = Math.min(1, this.emberV + 0.08);
        if (a.fireAt && f >= a.fireAt - 22 && f < a.fireAt) { // muzzle telegraph: fireball grows in the jaws
          const head = this.rig.joints.head; head.updateMatrixWorld(true);
          _v.set(0, -0.12, 1.5).applyMatrix4(head.matrixWorld);
          this.fire.charge(_v, (f - (a.fireAt - 22)) / 22);
        }
        if (a.fireAt && f === a.fireAt) this._spit(player);
        if (a.roarAt && f === a.roarAt) this.events.push({ type: 'roar' });
        if (a.roarAt && f > a.roarAt && f < 96) { B.add3('head', Math.sin(this.t * 2.7) * 0.035, Math.sin(this.t * 2.1) * 0.05, 0); B.add3('jaw', Math.sin(this.t * 3.1) * 0.05, 0, 0); }
        if (a.hits) for (let i = 0; i < a.hits.length; i++) if (f === a.hits[i].f[0]) { this.attackId++; this.winIds[i] = this.attackId; this.attack = a.hits[i]; }
        // gallop stomps
        if (!holding) this.f++;
        const clip = CLIPS[this.clipName];
        if (a.run && rage && this.chain < 2 && this.f === a.run[1] + 16 && !player.dead) {
          this.chain++;
          const c = this.chain;
          this.startAttack('charge2');
          this.chain = c;
          break;
        }
        if (this.f >= clip.len) {
          if (this.retaliate > 0 && this.attackName !== 'roar') this.retaliate = 0; // one counter-attack, then back on the way to the nest
          this.cooldown = (rage ? 22 : 40) + this.rng() * (rage ? 35 : 55);
          if (this.rng() < 0.2 && !this.limp) { this.move = 'strafe'; this.moveT = 50 + this.rng() * 50; this.strafeDir = this.rng() < 0.5 ? -1 : 1; }
          this.setState('chase', 14);
        }
        break;
      }
      case 'travel': {
        loco = true;
        const tr = this.trip;
        if (tr.purpose === 'wander' && (this.aware || this._detect(player, dist))) { this._notice(angTo); break; }
        const pa = tr.purpose === 'pursue' ? this.world.areaAt(player.pos.x, player.pos.z) : 0;
        if (tr.purpose === 'pursue') {
          if (player.dead || pa === this.area || dist < 16) { this.setState('chase', 12); break; }
          this.lostT = dist > SENSE.loseDist ? this.lostT + 1 : 0;
          if (this.lostT > SENSE.loseTicks) { this._lose(); break; }
          if (pa && pa !== tr.to) this._startTravel(pa, 'pursue', player.pos, false);
        }
        const want = this.nav.steer(this.pos);
        // arrived, or already inside the destination area but blocked short of the exact spot
        if (want === null || (this.area === tr.to && this.nav.i === this.nav.pts.length - 1 && (this.nav.stuck >= 1 || this.nav.remaining(this.pos) < 6))) { this._arrive(); break; }
        const err = angleDiff(this.yaw, want);
        this.yaw = approachAngle(this.yaw, want, 0.042);
        const top = tr.purpose === 'nest' ? WALK_LIMP + 0.4 : tr.purpose === 'pursue' ? (rage ? WALK_RAGE : WALK) : 2.3;
        this.speed = damp(this.speed, Math.abs(err) > 1.1 ? 0.7 : top * (1 - Math.min(0.6, Math.abs(err) * 0.45)), 3, dt);
        fwd = this.speed;
        if (this.nav.progress(this.pos) && this.nav.stuck >= 2 && this.area !== tr.to) this._startTravel(tr.to, tr.purpose, this.nav.final, false);
        if (tr.purpose === 'nest' && this.nav.remaining(this.pos) < 12) B.add3('neck0', 0.12, 0, 0);
        break;
      }
      case 'sleep': {
        ikTarget = 0;
        B.addClip(CLIPS.lie, Math.min(this.f, CLIPS.lie.len));
        if (this.f === 58) this.events.push({ type: 'stomp', strength: 0.5 });
        this.f++;
        if (this.f > CLIPS.lie.len) {
          const br = Math.sin(this.t * 0.045); // slow snoring breath
          B.add3('body', br * 0.03, 0, 0); B.add3('body@p', 0, br * 0.05, 0); B.add3('neck0', -br * 0.03, 0, 0); B.add3('jaw', Math.max(0, br) * 0.08, 0, 0);
          this.hp = Math.min(this.maxHp, this.hp + (this.maxHp * 0.005) / 60);
          this.emberV = Math.max(this.emberV, 0.12 + Math.max(0, br) * 0.15); // embers glow with each breath
          if (this.hp >= this.maxHp * 0.5 || ++this.sleepT > 60 * 90) this._wake(false);
        }
        this.eyeFade = Math.max(0.05, this.eyeFade - 0.03);
        break;
      }
      case 'flinch': {
        const topple = this.flinchClip === 'topple';
        B.addClip(CLIPS[this.flinchClip], this.f);
        if (topple) {
          ikTarget = this.f > 8 && this.f < 150 ? 0 : 1;
          if (this.f > 40 && this.f < 128) { // struggling legs
            const s = Math.sin(this.f * 0.35);
            B.add3('thL', s * 0.35, 0, 0); B.add3('shL', -s * 0.3, 0, 0); B.add3('thR', -s * 0.3, 0, 0); B.add3('tail3', 0, s * 0.15, 0); B.add3('neck0', Math.sin(this.f * 0.2) * 0.1, 0, 0);
          }
          if (this.f === 30) this.events.push({ type: 'stomp', strength: 0.9 });
        }
        fwd = this.f < 10 ? (topple ? -1 : -2.5) : 0;
        this.f++;
        if (this.f >= CLIPS[this.flinchClip].len) { this.cooldown = 20; this.setState('chase', 12); }
        break;
      }
      case 'dead': {
        B.addClip(CLIPS.dead, this.f);
        ikTarget = this.f < 30 ? 1 : 0;
        fwd = this.f < 14 ? -1.5 : 0;
        if (this.f === 68) this.events.push({ type: 'stomp', strength: 1.2 });
        this.eyeFade = Math.max(0, 1 - Math.max(0, this.f - 100) / 60);
        if (this.f < CLIPS.dead.len) this.f++;
        break;
      }
    }
    if (this.state !== 'attack' || !this.atk.leap) this.air = this.state === 'attack' && this.atk.hop ? this.air : Math.max(0, this.air - 0.15);

    // ---- integrate root motion ----
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.pos.x += (fx * fwd + fz * side) * dt;
    this.pos.z += (fz * fwd - fx * side) * dt;
    this.world.resolve(this.pos, 2.0);
    this._place();
    if (this.nav.enabled) {
      const ar = this.world.areaAt(this.pos.x, this.pos.z);
      this.inCorridor = ar === 0;
      if (ar && ar !== this.area) { this.events.push({ type: 'areaChange', from: this.area, to: ar }); this.area = ar; }
    }
    if (this.state !== 'sleep' && this.state !== 'dead' && this.eyeFade < 1) this.eyeFade = Math.min(1, this.eyeFade + 0.05);
    this.vel.set((this.pos.x - this.prevPos.x) / dt, 0, (this.pos.z - this.prevPos.z) / dt);
    if (this.state !== 'idle' && this.state !== 'chase' && this.state !== 'travel') this.speed = this.vel.length();
    const ikOn = ikTarget > 0.5 && this.state !== 'dead';
    const plants = this.feet.update(dt, this.pos, this.yaw, this.vel, this.air, { limp: this.limp, enabled: ikOn });
    if (plants) {
      this.phase = this.feet.steps * Math.PI + 0.1;
      this.events.push({ type: 'step', strength: Math.min(1, 0.25 + this.speed * 0.06) });
      if (this.state === 'attack' && this.atk.run) this.events.push({ type: 'stomp', strength: 0.35 });
    }

    // ---- blend from previous state ----
    if (this.blendT < 1) { B.mixFrom(this.snap, EASE.inout(this.blendT)); this.blendT += 1 / this.blendLen; }
    this.last.copy(B);

    // ---- additive layers ----
    const t = this.t / 60;
    if (loco) {
      const k = clamp(this.speed / WALK, -0.5, 1.4);
      B.add3('body', 0.03 * k, 0, 0);
      B.add3('neck0', -0.1 * k, 0, 0); B.add3('head', 0.04 * k, 0, 0); // keep the head carried while walking
      if (this.aware && !player.dead && this.move !== 'flee') { // look at the player
        const lr = clamp(rel, -1.0, 1.0);
        B.add3('neck0', 0, lr * 0.3, 0); B.add3('neck1', 0, lr * 0.25, 0); B.add3('head', 0, lr * 0.25, -lr * 0.1);
        if (this.move === 'strafe') B.add3('body', 0, lr * 0.15, 0);
      }
      if (!this.aware) { const sn = Math.max(0, Math.sin(t * 0.7)) ** 3; B.add3('neck0', sn * 0.35, 0, 0); B.add3('head', sn * 0.2, 0, 0); }
      if (this.limp) { B.add3('body', 0.06, 0, -0.07); B.add3('neck0', 0.12, 0, 0); B.add3('head', 0.08, 0, 0); }
    }
    if (ikOn) { B.add3('body@p', 0, this.feet.bob, 0); B.add3('body', 0, 0, -this.feet.roll); B.add3('neck0', -this.feet.bob * 0.6, 0, 0); }
    const yawVel = angleDiff(this.prevYaw, this.yaw);
    const alive = this.state !== 'dead';
    for (let i = 0; i < TAIL_N; i++) {
      this.tailLag[i] = damp(this.tailLag[i], clamp(-yawVel * (3 + i * 1.6), -0.5, 0.5), 5 - i * 0.5, dt);
      const sway = alive ? Math.sin(t * 1.3 - i * 0.6) * 0.045 * (1 + i * 0.3) : 0;
      B.add3('tail' + i, alive ? Math.sin(t * 0.9 - i * 0.5) * 0.02 : 0, this.tailLag[i] + sway, 0);
    }
    if (alive) {
      const br = Math.sin(t * 1.7);
      B.add3('body', br * 0.014, 0, 0); B.add3('neck0', Math.sin(t * 1.7 + 0.5) * 0.02, 0, 0); B.add3('jaw', Math.max(0, br) * 0.03, 0, 0);
      B.add3('wingL', 0, 0, br * 0.015); B.add3('wingR', 0, 0, -br * 0.015);
    }
    this._wobble(B, dt);
    this.rig.apply(B.pose);

    // ---- transforms, IK, derived data ----
    this.root.updateMatrixWorld(true);
    this.ikW = damp(this.ikW, ikOn ? 1 : 0, ikOn ? 10 : 6, dt);
    this.feet.solve(this.root, this.rig.joints.body, B.pose, this.ikW);
    this._finish();
    const ev = this.fire.update(dt, player);
    if (ev) this.events.push(ev);
    this._updateSevered(dt);
  }

  // Root transform: position, air offset, slope pitch.
  _place() {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const hF = this.world.heightAt(this.pos.x + fx * 2, this.pos.z + fz * 2);
    const hB = this.world.heightAt(this.pos.x - fx * 2, this.pos.z - fz * 2);
    this.pos.y = (hF + hB) * 0.5;
    this.root.position.set(this.pos.x, this.pos.y + this.air, this.pos.z);
    this.root.rotation.set(0, this.yaw, 0);
    this.root.rotateX(-Math.atan2(hF - hB, 4) * 0.6);
  }

  _finish() {
    for (const h of this.hurt) { if (h.off) h.w.set(0, -1000, 0); else h.w.copy(h.o).applyMatrix4(h.joint.matrixWorld); }
    this.lockPoint.set(0, 0.45, 2.2).applyMatrix4(this.rig.joints.body.matrixWorld);
    this._updateMembranes();
    const rage = this.enraged > 0;
    this.mats.eye.emissiveIntensity = (0.6 + this.tellV * 5 + (rage ? 1.6 : 0)) * this.eyeFade;
    // eyelids: blink every few seconds, closed while asleep / dead
    const blink = this.t % 263 < 7 ? Math.abs(this.t % 263 - 3.5) / 3.5 : 1;
    const open = Math.max(0.08, Math.min(blink, this.eyeFade < 0.5 ? this.eyeFade * 2 : 1));
    this.meshes.eyeL.scale.y = this.meshes.eyeR.scale.y = this._eyeSY * open;
    this.mats.eye.emissive.copy(rage ? EYE_RAGE : EYE_CALM);
    this.mats.ember.emissiveIntensity = (this.emberV * 6 + (rage ? 0.5 + 0.35 * Math.sin(this.t * 0.15) : 0)) * this.eyeFade;
  }

  _wobble(B, dt) {
    for (const p in this.wob) {
      const w = this.wob[p];
      if (Math.abs(w.x) < 1e-4 && Math.abs(w.v) < 1e-3) { w.x = w.v = 0; continue; }
      w.v += (-WOB_K * w.x - WOB_C * w.v) * dt;
      w.x += w.v * dt;
      const x = w.x, s = w.side;
      if (p === 'head') { B.add3('head', -x, x * 0.7 * s, x * 0.5 * s); B.add3('neck1', -x * 0.5, x * 0.3 * s, 0); B.add3('jaw', Math.abs(x) * 0.8, 0, 0); }
      else if (p === 'neck') { B.add3('neck0', -x * 0.6, x * 0.5 * s, 0); B.add3('neck1', -x * 0.4, x * 0.3 * s, 0); }
      else if (p === 'body') { B.add3('body', -x * 0.3, x * 0.25 * s, x * 0.4 * s); B.add3('body@p', -s * x * 0.3, 0, -x * 0.4); }
      else if (p === 'leg') { B.add3('body', 0, 0, -x * 0.5 * s); B.add3('body@p', 0, -Math.abs(x) * 0.6, 0); B.add3(s < 0 ? 'footL' : 'footR', 0, Math.abs(x) * 0.8, 0); }
      else if (p === 'tail') { for (let i = 1; i < 5; i++) B.add3('tail' + i, -x * 0.25, x * (0.5 + i * 0.12) * s, 0); }
    }
  }

  _spit(player) {
    const head = this.rig.joints.head;
    head.updateMatrixWorld(true);
    _v.set(0, -0.1, 2.0).applyMatrix4(head.matrixWorld);
    // aim at the player, clamped to +-60 degrees of facing (no snipes behind it), at least 6 m out
    const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
    const ang = this.yaw + clamp(angleDiff(this.yaw, Math.atan2(dx, dz)), -Math.PI / 3, Math.PI / 3);
    const d = Math.max(6, Math.hypot(dx, dz));
    _v2.set(this.pos.x + Math.sin(ang) * d, 0, this.pos.z + Math.cos(ang) * d);
    _v2.y = this.world.heightAt(_v2.x, _v2.z);
    this.attackId++;
    this.fire.launch(_v, _v2, this.attackId);
    this.emberV = 1;
    this.events.push({ type: 'fire', pos: _v.clone() });
  }

  _choose(dist, absRel) {
    const r = this.rng, rage = this.enraged > 0;
    const opts = [];
    const ok = (id) => !(this.cd[id] > 0) && !(this.hist.length >= 2 && this.hist[this.hist.length - 1] === id && this.hist[this.hist.length - 2] === id);
    const push = (id, w) => { if (w > 0 && ok(id)) opts.push([id, w]); };
    const front = absRel < 0.6, back = absRel > 2.0, flank = !front && !back;
    if (dist > 3.2 && dist < 8.5 && front) { push('bite', 3); push('bite2', rage ? 2.5 : 1.4); }
    if (dist < 8) push('spin', back ? 2.2 : flank ? 1.2 : 0.5);
    if (dist < 7.5 && absRel > 1.4) push('sweep', 3);
    if (dist < 6.5 && absRel > 0.45 && absRel < 2.0) push('hip', 2.4);
    if (dist > 9 && dist < 32 && absRel < 0.5) push('charge', rage ? 3 : 2);
    if (dist > 7 && dist < 26 && absRel < 0.7) push('fireball', 1.2);
    if (dist < 5.5 && front) push('fireball', 0.35); // backstep punish
    if (dist > 8 && dist < 17 && absRel < 0.6) push('pounce', rage ? 2.2 : 1.4);
    if (dist > 12 && absRel < 0.9 && !rage && r() < 0.04) push('roar', 1);
    if (dist < 14 && !this.limp && r() < 0.12) opts.push(['strafe', 1.2]);
    if (!opts.length) return null;
    const total = opts.reduce((s, o) => s + o[1], 0);
    let x = r() * total;
    for (const [id, w] of opts) if ((x -= w) <= 0) return id;
    return opts[0][0];
  }

  // Active hit spheres (melee window or fireball), or null.
  // Each hit window / projectile has its own attackId; combat's one-hit-per-id rule applies to each.
  activeHits(out) {
    if (this.hitPlayer >= 0 && !this._isDone(this.hitPlayer)) { this._done[this._doneI++ % this._done.length] = this.hitPlayer; }
    out.length = 0;
    if (this.state === 'attack' && this.atk.hits) {
      const f = this.curF;
      const hits = this.atk.hits;
      for (let i = 0; i < hits.length; i++) {
        const w = hits[i];
        if (f < w.f[0] || f > w.f[1] || this._isDone(this.winIds[i])) continue;
        let n = 0;
        for (const [j, r, o, fr, flag] of w.s) {
          if (this.broken.tail && (j === 'tail4' || j === 'tail5')) continue;
          if (fr && (f < fr[0] || f > fr[1])) continue;
          if (flag === 'ground' && this._pl && this._pl.pos.y - this.world.heightAt(this._pl.pos.x, this._pl.pos.z) > 0.4) continue;
          const h = this.hitPool[n++];
          h.r = r;
          h.p.set(o[0] * this.atkSide, o[1], o[2]).applyMatrix4(j === 'root' ? this.root.matrixWorld : this.rig.joints[j].matrixWorld);
          out.push(h);
        }
        this.attack = w; this.attackId = this.winIds[i]; this.hitPlayer = -1;
        return out.length ? out : null;
      }
    }
    if (this.fire.active && this.fire.armed && !this._isDone(this.fire.id)) {
      out.push(this.fire.hit);
      this.attack = FIRE_HIT; this.attackId = this.fire.id; this.hitPlayer = -1;
      return out;
    }
    return null;
  }
  _isDone(id) { return id >= 0 && this._done.includes(id); }

  applyDamage(part, dmg) {
    if (this.dead) return null;
    const sleepBonus = this.state === 'sleep';
    if (sleepBonus) dmg *= 2;
    this.hp -= dmg;
    this.partDmg[part] += dmg;
    this.staggerAcc += dmg;
    if (this.enraged === 0 && this.calmT <= 0) this.rage += dmg; // no build-up while enraged or in the post-rage calm period
    const info = { flinch: false, broke: null, enraged: false, killed: false, cut: null, sleepBonus };
    const w = this.wob[part];
    if (w) { w.side = this._lat >= 0 ? -1 : 1; w.v += 2.6 + Math.min(4, dmg / 45); }
    if (this.hp <= 0) {
      this.hp = 0; this.dead = true; this.setState('dead', 6); info.killed = true; return info;
    }
    if (part === 'head' && !this.broken.head && this.partDmg.head >= PARTS.head.breakAt) {
      this.broken.head = true;
      this.bones.hornA.scale.setScalar(1e-4); this.bones.hornB.scale.setScalar(1); // snapped horns
      info.broke = 'head';
      this.events.push({ type: 'break', part: 'head' });
    }
    if (part === 'tail' && !this.broken.tail && this.partDmg.tail >= PARTS.tail.cutAt) {
      this._cutTail();
      info.broke = 'tail'; info.cut = 'tail';
      this.events.push({ type: 'break', part: 'tail' });
    }
    if (!this.limp && this.hp < this.maxHp * 0.2) this.limp = true;
    const canFlinch = this.state !== 'flinch' && !(this.state === 'attack' && this.attackName === 'roar');
    if ((this.staggerAcc >= this.staggerThresh || info.broke) && canFlinch) {
      this.staggerAcc = 0; this.staggerThresh *= 1.15;
      this.flinchClip = part === 'leg' || info.cut ? 'topple' : this._lat >= 0 ? 'flinch_m' : 'flinch';
      this.air = 0;
      this.setState('flinch', 4);
      info.flinch = true;
    }
    if (this.enraged === 0 && this.calmT <= 0 && this.rage >= 1470 && this.state !== 'flinch') {
      this.rage = 0; this.enraged = 60 * 45; info.enraged = true;
      this.startAttack('roar');
    }
    if (sleepBonus && !info.killed) { this._wake(true); info.flinch = false; }
    else if (this.state === 'travel') {
      if (this.trip.purpose === 'nest') { this.retaliate = 360; this.move = 'approach'; this.cooldown = 0; this.setState('chase', 8); }
      else if (this.trip.purpose === 'wander') { this.aware = true; }
    }
    this.aware = true;
    this.lostT = 0;
    return info;
  }

  // External knockdown (e.g. crushed by a falling tree): topple over regardless of the stagger meter.
  // Returns true if it toppled. PMO addition — monster dev may refine.
  forceTopple() {
    if (this.dead || this.state === 'flinch') return false;
    if (this.state === 'sleep') this._wake?.(true);
    this.flinchClip = 'topple';
    this.air = 0;
    this.staggerAcc = 0;
    this.aware = true;
    this.setState('flinch', 4);
    return true;
  }

  // ---------------- multi-area behaviour ----------------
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
    this.setState('idle', 14);
  }
  _startTravel(to, purpose, point, blend = true) {
    const w = this.world;
    let pt = point;
    if (!pt) pt = w.randomPointInArea ? w.randomPointInArea(to, this.rng) : { x: 0, z: 0 };
    if (purpose === 'nest' && !point) { const A = w.areas.find((a) => a.id === to); if (A) pt = w.randomPointInArea ? w.randomPointInArea(to, this.rng) : { x: A.cx, z: A.cz }; }
    this.nav.plan(this.pos, this.area, to, pt, this.inCorridor);
    this.trip = { purpose, to };
    if (blend) this.setState('travel', 14); else this.state = 'travel';
  }
  _arrive() {
    const tr = this.trip;
    this.trip = null;
    if (tr.purpose === 'nest') {
      this.nestBound = false; this.retaliate = 0; this.sleepT = 0;
      this.events.push({ type: 'sleep' });
      this.setState('sleep', 16);
    } else if (tr.purpose === 'pursue') this.setState('chase', 12);
    else { this.idleMode = 'graze'; this.idleT = 200 + this.rng() * 200; this.travelT = 3600 + this.rng() * 3600; this.setState('idle', 14); }
  }
  _wake(byHit) {
    this.events.push({ type: 'wake' });
    this.nestBound = false; this.sleepT = 0;
    this.limp = this.hp < this.maxHp * 0.2;
    this.limpShown = this.limp; // no second back-off
    this.aware = byHit || this.aware;
    if (this.aware) this.startAttack('roar');
    else { this.idleMode = 'graze'; this.idleT = 200; this.setState('idle', 20); }
  }
  // Unaware life inside the current area: walk to a random spot, graze/sniff, occasionally move area.
  _idleAreas(player, dist, angTo, B, dt) {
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
      const g = Math.max(0, Math.sin(this.t * 0.02)) ** 2;
      B.add3('neck0', 0.45 * g, 0.1 * Math.sin(this.t * 0.011), 0); B.add3('head', 0.25 * g, 0, 0); B.add3('jaw', g * Math.max(0, Math.sin(this.t * 0.25)) * 0.12, 0, 0);
      if (--this.idleT <= 0) {
        const p = w.randomPointInArea ? w.randomPointInArea(this.area, this.rng) : { x: this.pos.x, z: this.pos.z };
        this.wanderPt.x = p.x; this.wanderPt.z = p.z; this.idleMode = 'walk'; this.idleT = 900;
      }
    } else {
      const h = Math.atan2(this.wanderPt.x - this.pos.x, this.wanderPt.z - this.pos.z);
      const want = h + this.nav.avoid(this.pos, h);
      const err = angleDiff(this.yaw, want);
      this.yaw = approachAngle(this.yaw, want, 0.02);
      this.speed = damp(this.speed, Math.abs(err) > 1 ? 0.5 : 1.3, 2, dt);
      if (Math.hypot(this.wanderPt.x - this.pos.x, this.wanderPt.z - this.pos.z) < 3 || --this.idleT <= 0) { this.idleMode = 'graze'; this.idleT = 240 + this.rng() * 300; }
    }
  }

  _cutTail() {
    this.broken.tail = true;
    const t4 = this.tails[4];
    t4.updateMatrixWorld(true);
    const mesh = this.makeSevered();
    t4.matrixWorld.decompose(mesh.position, mesh.quaternion, _v);
    this.scene.add(mesh);
    // resting orientation: lying flat along the tail's heading
    _v.set(0, 0, -1).applyQuaternion(mesh.quaternion);
    const yaw = Math.atan2(-_v.x, -_v.z);
    const rest = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.08, yaw, 0.25, 'YXZ'));
    this.severed = { mesh, vel: new THREE.Vector3(_v.x * 3, 3.5, _v.z * 3), rest, settled: false };
    t4.scale.setScalar(1e-4); // collapse the skinned tail end into the cut
    this.bones.stump.scale.setScalar(1); // show the flesh/bone stump cap
    for (const h of this.hurt) if (h.jname === 'tail4' || h.jname === 'tail5') h.off = true;
  }

  _updateSevered(dt) {
    const s = this.severed;
    if (!s || s.settled) return;
    const m = s.mesh;
    s.vel.y -= 14 * dt;
    m.position.addScaledVector(s.vel, dt);
    m.quaternion.slerp(s.rest, 0.08);
    const g = this.world.heightAt(m.position.x, m.position.z) + 0.3;
    if (m.position.y < g) {
      m.position.y = g;
      if (s.vel.y < -3) { s.vel.y *= -0.3; s.vel.x *= 0.5; s.vel.z *= 0.5; this.events.push({ type: 'stomp', strength: 0.3 }); }
      else { s.vel.set(0, 0, 0); m.quaternion.copy(s.rest); s.settled = true; }
    }
  }

  // Rebuild membrane vertices from wing bone positions (root space).
  _updateMembranes() {
    _m.copy(this.root.matrixWorld).invert();
    const P = this._membTmp;
    const body = this.rig.joints.body;
    for (const side of ['L', 'R']) {
      const W = this.wings[side], s = W.s;
      P[0].setFromMatrixPosition(W.w0.matrixWorld);
      P[1].setFromMatrixPosition(W.w1.matrixWorld);
      P[2].setFromMatrixPosition(W.w2.matrixWorld);
      P[3].set(s * FINGERS[0], 0, 0).applyMatrix4(W.f[0].matrixWorld);
      P[5].set(s * FINGERS[1], 0, 0).applyMatrix4(W.f[1].matrixWorld);
      P[7].set(s * FINGERS[2], 0, 0).applyMatrix4(W.f[2].matrixWorld);
      P[9].set(s * BODY_ATTACH[0], BODY_ATTACH[1], BODY_ATTACH[2]).applyMatrix4(body.matrixWorld);
      P[4].lerpVectors(P[3], P[5], 0.5).lerp(P[2], 0.24);
      P[6].lerpVectors(P[5], P[7], 0.5).lerp(P[2], 0.24);
      P[8].lerpVectors(P[7], P[9], 0.5).lerp(P[2], 0.18);
      P[10].lerpVectors(P[0], P[2], 0.5).lerp(P[1], 0.12);
      for (let i = 0; i < 11; i++) P[i].applyMatrix4(_m); // -> root space
      this.membranes[side].update(P);
    }
  }
}
