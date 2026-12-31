// Duel: hunters hitting each other. No page or engine dependencies beyond the hunter objects.
// The attacker decides whether a swing or arrow touched the opponent as shown on their screen; the one
// being hit decides the outcome (dodge / guard / damage) at the moment the swing is visible to THEM.
//   hit:    { t:'h', n: id, c: sender ms, k: 0 blade | 1 arrow, w: weapon type, mv, lv, d: 1 sweet spot, x, z: attacker, p: [x,y,z] contact }
//   result: { t:'r', n: id, o: OUT, d: damage }
import * as THREE from 'three';
import { BOW } from '../player/weapons/bow.js';

// Everyone fights with the same strength; only the weapon type matters, not how far the gear is upgraded.
export const DUEL_HP = 150, DUEL_POTIONS = 2;
const POWER = { greatsword: 0.6, swordshield: 0.52, bow: 0.55 }; // damage per motion value
const ARROW_POWER = 1.6;
const MV_MAX = 200;
export const OUT = { dodge: 0, hit: 1, guard: 2, broke: 3 };
const BODY = [0.45, 1.25], BODY_R = 0.42, BLADE_R = 0.28, ARROW_R = 0.14;
const RESEND = 250, GIVE_UP = 1500, COMBO_GAP = 90, COMBO_DOWN = 4;

const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _ab = new THREE.Vector3();
function nearSegment(a, b, c, out) {
  _ab.subVectors(b, a);
  const l2 = _ab.lengthSq();
  const t = l2 > 1e-9 ? Math.min(1, Math.max(0, _q.subVectors(c, a).dot(_ab) / l2)) : 0;
  return out.copy(a).addScaledVector(_ab, t).distanceTo(c);
}

const ok = (v, max) => Number.isFinite(v) && Math.abs(v) <= max;
function validHit(m) {
  return Number.isSafeInteger(m.n) && Number.isFinite(m.c) && Object.hasOwn(POWER, m.w) && m.mv > 0 && ok(m.mv, MV_MAX) && ok(m.lv, 3) && ok(m.x, 1e4) && ok(m.z, 1e4)
    && Array.isArray(m.p) && m.p.length === 3 && m.p.every((v) => ok(v, 1e4));
}

export function duelDamage(m) {
  if (m.k === 1) return m.mv * ARROW_POWER * (0.4 + 0.25 * m.lv) * (m.d ? BOW.CRIT_MUL : BOW.OFF_MUL) / BOW.CRIT_MUL;
  return m.mv * POWER[m.w];
}

export class Duel {
  // send(msg): to the opponent. One Duel per connected opponent.
  constructor(player, mate, send) {
    this.player = player; this.mate = mate; this.send = send;
    this.n = 0; this.lastSwing = -1;
    this.sent = new Map(); // id -> { m, pos, born, last }
    this.inbox = []; this.answers = new Map();
    this.tick = 0; this.combo = 0; this.lastHurt = -1e9;
    this.hurt = BODY.map(() => ({ w: new THREE.Vector3(), r: BODY_R, part: 'body' }));
  }

  // Once per simulation tick. Returns feedback events for main.js (same types as combat.js, plus 'duelTouch').
  step() {
    const out = [], P = this.player, M = this.mate;
    this.tick++;
    const target = M.visible && !M.dead && !M.paused;
    this.hurt.forEach((h, i) => h.w.set(M.pos.x, M.pos.y + BODY[i], M.pos.z));
    P.aimHints = target ? this.hurt : null;
    if (target && !P.dead) {
      this._blade(out); this._arrows(out);
      // Two bodies do not share one spot. Each side moves itself.
      const dx = P.pos.x - M.pos.x, dz = P.pos.z - M.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.8 && d > 1e-3) { P.pos.x += dx / d * (0.8 - d) * 0.5; P.pos.z += dz / d * (0.8 - d) * 0.5; P.world.resolve(P.pos, 0.4); }
    }
    this._receive(out);
    this._resend();
    return out;
  }

  _blade(out) {
    const P = this.player, sw = P.activeSwing();
    if (!sw || sw.id === this.lastSwing) return;
    let best = null;
    for (const h of this.hurt) {
      for (let i = 0; i < P.bladeWorld.length; i++) {
        const d = nearSegment(P.bladePrev[i], P.bladeWorld[i], h.w, _p) - h.r - BLADE_R;
        if (d < 0 && (!best || d < best.d)) best = { d, h, p: _p.clone() };
      }
      if (sw.reach) { // the bow's dodge-slash hits a volume in front of the hunter
        _p.set(P.pos.x + Math.sin(P.yaw) * sw.reach, P.pos.y + 1.1, P.pos.z + Math.cos(P.yaw) * sw.reach);
        const d = _p.distanceTo(h.w) - h.r - sw.reachR;
        if (d < 0 && (!best || d < best.d)) best = { d, h, p: _p.clone() };
      }
    }
    if (!best) return;
    this.lastSwing = sw.id;
    this._touch(out, best.p.lerp(best.h.w, 0.5), { k: 0, mv: sw.mv, lv: sw.level || 0, d: 0 }, Math.min(5, 1 + (sw.hitstop || 0)), sw.shake || 0.1);
  }

  _arrows(out) {
    const P = this.player;
    if (!P.arrows) return;
    for (const a of P.arrows.list) {
      if (!a.active || a.stuck) continue;
      for (const h of this.hurt) {
        if (nearSegment(a.prev, a.pos, h.w, _p) > h.r + ARROW_R) continue;
        const sweet = a.travel >= BOW.CRIT_MIN && a.travel <= BOW.CRIT_MAX;
        this._touch(out, _p.clone(), { k: 1, mv: a.mv, lv: a.level, d: sweet ? 1 : 0 }, 0, 0.04);
        P.arrows.kill(a);
        break;
      }
    }
  }

  _touch(out, pos, part, hitstop, shake) {
    const P = this.player, r2 = (v) => Math.round(v * 100) / 100, now = performance.now();
    const m = { t: 'h', n: ++this.n, c: Math.round(now), w: P.weaponType, ...part, mv: r2(Math.min(MV_MAX, part.mv)), x: r2(P.pos.x), z: r2(P.pos.z), p: [r2(pos.x), r2(pos.y), r2(pos.z)] };
    this.sent.set(m.n, { m, pos, born: now, last: now });
    this.send(m);
    out.push({ type: 'duelTouch', pos, hitstop, shake, strength: Math.min(1.5, m.mv / 60) });
  }

  // Messages can get lost: repeat a hit until its result is back.
  _resend() {
    const now = performance.now();
    for (const [n, s] of this.sent) {
      if (now - s.born > GIVE_UP) this.sent.delete(n);
      else if (now - s.last > RESEND) { s.last = now; this.send(s.m); }
    }
  }

  onHit(m) {
    if (!validHit(m)) return;
    const done = this.answers.get(m.n);
    if (done) { if (done !== true) this.send(done); return; }
    if (this.inbox.length > 40) return;
    this.answers.set(m.n, true); // known, not decided yet
    if (this.answers.size > 200) this.answers.delete(this.answers.keys().next().value);
    this.inbox.push({ m, at: performance.now() });
  }

  // → { pos, outcome, dmg } for the attacker's screen, or null
  onResult(m) {
    const s = this.sent.get(m.n);
    if (!s || !Object.values(OUT).includes(m.o)) return null;
    this.sent.delete(m.n);
    return { pos: s.pos, outcome: m.o, dmg: ok(m.d, 1000) ? Math.max(0, m.d) : 0, big: s.m.mv >= 90 };
  }

  _receive(out) {
    const now = performance.now(), shown = this.mate.playTime();
    for (let i = 0; i < this.inbox.length; i++) {
      const { m, at } = this.inbox[i];
      if (shown !== null && m.c > shown && now - at < 400) continue; // not visible here yet
      this.inbox.splice(i--, 1);
      const late = now - at > 1000; // this phone was asleep: nobody could have reacted
      const [o, d] = late || this.player.dead ? [OUT.dodge, 0] : this._apply(m, out);
      const a = { t: 'r', n: m.n, o, d: Math.round(d * 10) / 10 };
      this.answers.set(m.n, a);
      this.send(a);
    }
  }

  _apply(m, out) {
    const P = this.player, dmg = duelDamage(m), pos = new THREE.Vector3(...m.p);
    if (m.k === 1) this._removeArrow(pos);
    // The rest of a volley still counts while the first arrow's flinch protects against new attacks.
    if (m.k === 1 && P.state === 'flinch' && P.f < 12 && P.hp > dmg) {
      P.hp -= dmg; P.redHp = Math.max(P.hp, P.redHp - dmg * 0.5);
      out.push({ type: 'monsterHit', dmg, kind: 'light', pos });
      return [OUT.hit, dmg];
    }
    this.combo = this.tick - this.lastHurt < COMBO_GAP ? this.combo : 0;
    // Knock-down (with its protection) on heavy blows, and to end a chain of quick hits.
    const kind = m.mv >= 100 || this.combo + 1 >= COMBO_DOWN ? 'down' : 'flinch';
    const landed = P.takeHit(dmg, m.x, m.z, kind);
    const g = P.lastGuard;
    if (landed) {
      this.combo = kind === 'down' ? 0 : this.combo + 1; this.lastHurt = this.tick;
      out.push({ type: 'monsterHit', dmg, kind, pos });
      return [OUT.hit, dmg];
    }
    if (g) {
      P.lastGuard = null;
      out.push({ type: g.broke ? 'guardBreak' : 'guard', dmg, chip: g.chip, kind, strength: g.strength, pos: g.pos.clone() });
      return [g.broke ? OUT.broke : OUT.guard, g.chip];
    }
    out.push({ type: 'dodge', pos });
    return [OUT.dodge, 0];
  }

  _removeArrow(pos) {
    const A = this.mate.h?.arrows;
    if (!A) return;
    let best = null, bd = 6;
    for (const a of A.list) { const d = a.active && !a.stuck ? a.pos.distanceTo(pos) : 1e9; if (d < bd) { bd = d; best = a; } }
    if (best) A.kill(best);
  }
}
