// Shows the partner: packs this hunter's pose ~20 times a second and plays the partner's back smoothly.
//   packet: { t:'s', q: seq, c: sender ms, p: [x, z, yaw], r: [joint angles], f: flags, g: glow, e: [events], a: [arrows], h: [hp %, times defeated] }
import * as THREE from 'three';
import { Hunter } from '../player/hunter.js';
import { Trail } from '../render/fx.js';
import { wrapAngle, lerp } from '../core/mathx.js';

const F = { draw: 1, swing: 2, paused: 4, strong: 8, dead: 16 };
export const EVENTS = ['roll', 'swing', 'release', 'arrowShot', 'heal'];
const HIPS_POS = 'hips@p';
const DELAY = 110; // ms behind the partner: room for late packets
const r3 = (v) => Math.round(v * 1000);
const angle = (a, b, t) => a + wrapAngle(b - a) * t;

export class PoseSender {
  constructor(player) { this.player = player; this.names = Object.keys(player.rig.joints); this.seq = 0; this.ev = []; this.arrows = []; this.seen = 0; this.swing = 0; }
  // After every simulation tick: collect the short-lived things.
  tick() {
    const h = this.player;
    for (const e of h.events) { const i = EVENTS.indexOf(e.type); if (i >= 0 && this.ev.length < 8) this.ev.push(i); }
    const sw = h.activeSwing();
    if (sw) this.swing = sw.level >= 2 ? 2 : 1;
    if (h.arrows) for (const a of h.arrows.list) if (a.active && a.id > this.seen && this.arrows.length < 8) this.arrows.push([a.id, a.pos.x, a.pos.y, a.pos.z, a.vel.x, a.vel.y, a.vel.z].map((v, i) => (i ? Math.round(v * 100) : v)));
    if (this.arrows.length) this.seen = Math.max(this.seen, ...this.arrows.map((a) => a[0]));
  }
  packet(paused, losses = 0) {
    const h = this.player, pose = h.rig.current, r = [];
    for (const n of this.names) { const v = pose[n]; r.push(v ? r3(wrapAngle(v[0])) : 0, v ? r3(wrapAngle(v[1])) : 0, v ? r3(wrapAngle(v[2])) : 0); }
    const hp = pose[HIPS_POS] || [0, 0, 0];
    r.push(r3(hp[0]), r3(hp[1]), r3(hp[2]));
    const draw = h.weaponType === 'bow' && h.state === 'attack' && h.moveId === 'aim' && h.f >= 4;
    const msg = { t: 's', q: ++this.seq, c: Math.round(performance.now()), p: [Math.round(h.pos.x * 100), Math.round(h.pos.z * 100), r3(wrapAngle(h.yaw))], r,
      f: (draw ? F.draw : 0) | (this.swing ? F.swing : 0) | (this.swing === 2 ? F.strong : 0) | (paused ? F.paused : 0) | (h.dead ? F.dead : 0), h: [Math.ceil(h.hp / h.maxHp * 100), losses], g: Math.round((h.glowMat?.opacity || 0) * 100) };
    if (this.ev.length) msg.e = this.ev;
    if (this.arrows.length) msg.a = this.arrows.map((a) => a.slice(1));
    this.ev = []; this.arrows = []; this.swing = 0;
    return msg;
  }
}

const ints = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v) && Math.abs(v) < 1e6);

export class RemoteHunter {
  constructor(scene, world, loadout) {
    this.world = world;
    this.h = new Hunter(scene, world, loadout);
    this.trail = new Trail(scene);
    this.names = Object.keys(this.h.rig.joints);
    this.h.root.visible = false; // until the first position arrives
    this.buf = []; this.offset = null; this.events = []; this.paused = false; this.dead = false; this.hp = 100; this.losses = 0; this.acc = 0;
    this._o = new THREE.Vector3(); this._d = new THREE.Vector3();
  }
  get pos() { return this.h.pos; }
  get yaw() { return this.h.yaw; }
  // The sender's clock time that is on screen right now.
  playTime() { return this.offset === null ? null : performance.now() - this.offset - DELAY; }
  get visible() { return this.h.root.visible; }

  push(m) {
    if (!ints(m.p, 3) || !ints(m.r, this.names.length * 3 + 3) || !Number.isFinite(m.c) || !Number.isFinite(m.q)) return;
    if (Array.isArray(m.e)) for (const i of m.e.slice(0, 8)) if (EVENTS[i]) this.events.push(EVENTS[i]);
    if (this.h.arrows && Array.isArray(m.a)) for (const a of m.a.slice(0, 8)) if (ints(a, 6)) {
      const speed = this._d.set(a[3] / 100, a[4] / 100, a[5] / 100).length();
      if (speed > 0.1) this.h.arrows.fire(this._o.set(a[0] / 100, a[1] / 100, a[2] / 100), this._d, Math.min(speed, 80), 0, 0);
    }
    const last = this.buf[this.buf.length - 1];
    if (last && m.q <= last.q) return; // arrived out of order
    if (ints(m.h, 2)) { this.hp = Math.min(100, Math.max(0, m.h[0])); this.losses = Math.max(this.losses, Math.floor(m.h[1])); }
    this.dead = !!(m.f & F.dead);
    // Clock offset between the phones: the fastest packet counts, drifting slowly to follow changes.
    const off = performance.now() - m.c;
    this.offset = this.offset === null || off < this.offset || off > this.offset + 3000 ? off : this.offset + Math.min(1, (off - this.offset) * 0.02);
    this.buf.push({ q: m.q, c: m.c, x: m.p[0] / 100, z: m.p[1] / 100, yaw: m.p[2] / 1000, r: m.r, f: m.f | 0, g: Math.min(1, Math.max(0, (+m.g || 0) / 100)) });
    if (this.buf.length > 40) this.buf.shift();
  }

  update(dt) {
    const h = this.h, buf = this.buf;
    if (!buf.length) return;
    const t = this.playTime();
    while (buf.length > 2 && buf[1].c <= t) buf.shift();
    const a = buf[0], b = buf[1] || a;
    const k = b === a ? 0 : Math.min(1, Math.max(0, (t - a.c) / Math.max(1, b.c - a.c)));
    const jump = Math.hypot(b.x - a.x, b.z - a.z) > 6; // respawn: no gliding across the map
    h.pos.x = jump ? b.x : lerp(a.x, b.x, k); h.pos.z = jump ? b.z : lerp(a.z, b.z, k);
    h.pos.y = this.world.heightAt(h.pos.x, h.pos.z);
    h.yaw = angle(a.yaw, b.yaw, k);
    const pose = {}, n = this.names.length;
    for (let i = 0; i < n; i++) pose[this.names[i]] = [0, 1, 2].map((j) => angle(a.r[i * 3 + j] / 1000, b.r[i * 3 + j] / 1000, k));
    pose[HIPS_POS] = [0, 1, 2].map((j) => lerp(a.r[n * 3 + j], b.r[n * 3 + j], k) / 1000);
    h.rig.apply(pose);
    h.root.visible = true;
    h.root.position.copy(h.pos); h.root.rotation.y = h.yaw;
    const cur = k < 0.5 ? a : b;
    this.paused = !!(buf[buf.length - 1].f & F.paused);
    h.glowMat.opacity = cur.g;
    // The bow reads its state to bend the string and show the nocked arrow.
    if (cur.f & F.draw) { h.state = 'attack'; h.moveId = 'aim'; h.f = 10; } else { h.state = 'move'; h.moveId = null; h.f = 0; }
    this.acc = Math.min(0.1, this.acc + dt);
    while (this.acc >= 1 / 60) { this.acc -= 1 / 60; h.cloth.step(h.rig.current, h.pos, h.yaw); h.arrows?.update(1 / 60); }
    h.root.updateMatrixWorld(true);
    if (h.glow) h.glow.visible = h.glowMat.opacity > 0.001;
    h.weapon.postUpdate?.(h);
    for (let i = 0; i < h.bladePts.length; i++) h.bladeWorld[i].copy(h.bladePts[i]).applyMatrix4(h.sword.matrixWorld);
    this.trail.push(h.bladeWorld[0], h.bladeWorld[4] || h.bladeWorld[h.bladeWorld.length - 1], !!(cur.f & F.swing), cur.f & F.strong ? '#ffd08a' : '#fff4e0');
  }
}

// Stands in for the monster in the multiplayer field: carries the opponent's position and health for lock-on and the top bar.
export class NoMonster {
  constructor() {
    this.pos = new THREE.Vector3(0, 0, 1e4); this.lockPoint = new THREE.Vector3(0, 0, 1e4); this.events = []; this.hurt = []; this.broken = {}; this.partDmg = {};
    this.hp = this.maxHp = 100; this.enraged = 0; this.dead = false; this.aware = false; this.area = -1; this.state = 'none'; this.f = 0;
  }
  update() {}
  follow(mate, areaId) {
    this.aware = !!mate?.visible; this.area = areaId;
    if (!mate) return;
    this.pos.copy(mate.pos); this.lockPoint.set(mate.pos.x, mate.pos.y + 1.2, mate.pos.z);
    this.hp = mate.hp;
  }
}
