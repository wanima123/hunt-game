// Combat resolution: player blade / arrows vs monster parts and destructible objects, monster attacks
// vs player and objects, falling trees vs monster/player, body pushing. Emits feedback events.
import * as THREE from 'three';
import { BOW } from '../player/weapons/bow.js';

// Fallback stats (prototype greatsword) when the player has no loadout stats.
const DEFAULT_STATS = { attack: 220, affinity: 10, sharpness: 1.1, defense: 0 };
const BLADE_R = 0.28;
const ARROW_R = 0.14;
const MONSTER_VS_OBJECT_DMG = 400;
const CRUSH_DMG = 380;
const CRUSH_PLAYER_DMG = 30;
const _a = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3(), _c = new THREE.Vector3();

// Closest distance from point c to segment ab (all {x,y,z}); also returns t via out[0].
function segDist(ax, ay, az, bx, by, bz, cx, cy, cz, out) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const l2 = abx * abx + aby * aby + abz * abz;
  let t = l2 > 1e-9 ? ((cx - ax) * abx + (cy - ay) * aby + (cz - az) * abz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  if (out) out[0] = t;
  const dx = ax + abx * t - cx, dy = ay + aby * t - cy, dz = az + abz * t - cz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
const _t = [0];

export class Combat {
  constructor() {
    this.lastSwing = -1;
    this.lastObjSwing = -1;
    this.hitsDealt = 0;
    this.totalDamage = 0;
    this.objHitBy = new Map(); // objectId -> monster attackId (monster vs object, once per attack window)
    this.crushed = new Set(); // falling hazards that already hit the monster
    this.crushedPlayer = new Set();
  }

  // Returns a list of feedback events. `world` (optional) enables destructible objects.
  step(player, monster, rng, world = null) {
    const out = [];
    const st = player.stats || DEFAULT_STATS;
    const objs = world && world.destructibles;
    player.aimHints = monster.dead ? null : monster.hurt;

    // --- Player blade -> monster ---
    const sw = player.activeSwing();
    let swingHitMonster = false;
    if (sw && sw.id !== this.lastSwing && !monster.dead) {
      let best = null;
      // Swept test along the blade between last and current frame.
      for (let i = 0; i < player.bladeWorld.length; i++) {
        for (let s = 0; s <= 3; s++) {
          _p.lerpVectors(player.bladePrev[i], player.bladeWorld[i], s / 3);
          for (const h of monster.hurt) {
            const d = _p.distanceTo(h.w) - h.r - BLADE_R;
            if (d < 0 && (!best || d < best.d)) best = { d, h, p: _p.clone() };
          }
        }
      }
      if (!best && sw.reach) { // extra slash volume in front of the hunter (bow dodge-slash)
        _p.set(player.pos.x + Math.sin(player.yaw) * sw.reach, player.pos.y + 1.1, player.pos.z + Math.cos(player.yaw) * sw.reach);
        for (const h of monster.hurt) {
          const d = _p.distanceTo(h.w) - h.r - sw.reachR;
          if (d < 0 && (!best || d < best.d)) best = { d, h, p: _p.clone() };
        }
      }
      if (best) {
        this.lastSwing = sw.id;
        swingHitMonster = true;
        const part = best.h.part;
        const zone = monster.zone(part);
        const crit = rng() < Math.max(0, st.affinity) / 100;
        const dmg = st.attack * (sw.mv / 100) * zone * st.sharpness * (crit ? 1.25 : 1);
        const info = monster.applyDamage(part, dmg);
        this.hitsDealt++;
        this.totalDamage += dmg;
        // Contact point: pull toward the surface of the hurt sphere.
        const contact = _a.copy(best.p).sub(best.h.w).normalize().multiplyScalar(best.h.r * 0.9).add(best.h.w);
        const strength = sw.mv / 60 + (sw.level >= 3 ? 0.6 : 0);
        out.push({
          type: 'playerHit', part, dmg, crit, weak: zone >= 0.7, pos: contact.clone(), level: sw.level, moveId: sw.moveId,
          hitstop: Math.round(sw.hitstop + sw.mv / 22 + (zone >= 0.7 ? 1 : 0)), shake: sw.shake * (0.7 + strength * 0.5), strength, info,
        });
      }
    }
    // --- Player blade -> destructible (one object per swing, only if the swing missed the monster) ---
    if (sw && objs && !swingHitMonster && sw.id !== this.lastSwing && sw.id !== this.lastObjSwing) {
      let best = null;
      for (let i = 0; i < player.bladeWorld.length && !best; i++) {
        for (let s = 0; s <= 2 && !best; s++) {
          _p.lerpVectors(player.bladePrev[i], player.bladeWorld[i], s / 2);
          for (const o of objs) {
            if (o.state !== 'standing' || Math.abs(o.x - _p.x) > 4 || Math.abs(o.z - _p.z) > 4) continue;
            for (const hs of o.hurt) {
              const dx = _p.x - hs.x, dy = _p.y - hs.y, dz = _p.z - hs.z;
              if (dx * dx + dy * dy + dz * dz < (hs.r + BLADE_R) ** 2) { best = o; break; }
            }
            if (best) break;
          }
        }
      }
      if (best) {
        this.lastObjSwing = sw.id;
        const crit = rng() < Math.max(0, st.affinity) / 100;
        const dmg = st.attack * (sw.mv / 100) * st.sharpness * (crit ? 1.25 : 1);
        const r = world.damageObject(best.id, dmg, player.pos.x, player.pos.z);
        if (r.hit) out.push({ type: 'objectHit', id: best.id, kind: best.kind, dmg, fell: r.fell, pos: new THREE.Vector3(r.pos.x, r.pos.y, r.pos.z), hitstop: Math.min(4, 2 + Math.round(sw.mv / 40)), source: 'blade' });
      }
    }

    // --- Arrows -> monster / destructibles ---
    if (player.arrows) {
      for (const ar of player.arrows.list) {
        if (!ar.active || ar.stuck) continue;
        const ax = ar.prev.x, ay = ar.prev.y, az = ar.prev.z, bx = ar.pos.x, by = ar.pos.y, bz = ar.pos.z;
        // Piercing arrows: every monster hurt sphere along this step not yet hit by this arrow takes a hit.
        const pierce = [];
        if (!monster.dead && ar.pierceLeft > 0) {
          for (let hi = 0; hi < monster.hurt.length; hi++) {
            if (ar.hitSet.has(hi)) continue;
            const h = monster.hurt[hi];
            const d = segDist(ax, ay, az, bx, by, bz, h.w.x, h.w.y, h.w.z, _t);
            if (d < h.r + ARROW_R) pierce.push({ hi, h, t: _t[0] });
          }
          pierce.sort((p, q) => p.t - q.t);
        }
        let hit = null, bestT = 2;
        let obj = null;
        if (objs) {
          for (const o of objs) {
            if (o.state !== 'standing' || Math.abs(o.x - bx) > 6 || Math.abs(o.z - bz) > 6) continue;
            for (const hs of o.hurt) {
              const d = segDist(ax, ay, az, bx, by, bz, hs.x, hs.y, hs.z, _t);
              if (d < hs.r + ARROW_R && _t[0] < bestT) { bestT = _t[0]; obj = o; hit = null; }
            }
          }
        }
        const objT = obj ? bestT : 2;
        let monHits = 0;
        for (const pc of pierce) {
          if (pc.t > objT || ar.pierceLeft <= 0) break;
          ar.hitSet.add(pc.hi); ar.pierceLeft--; monHits++;
          const h = pc.h;
          const travel = ar.travel - (1 - pc.t) * ar.prev.distanceTo(ar.pos);
          const critDist = travel >= BOW.CRIT_MIN && travel <= BOW.CRIT_MAX;
          const distMul = critDist ? BOW.CRIT_MUL : BOW.OFF_MUL;
          const affCrit = rng() < Math.max(0, st.affinity) / 100;
          _c.lerpVectors(ar.prev, ar.pos, pc.t);
          const zone = monster.zone(h.part);
          const dmg = st.attack * (ar.mv / 100) * zone * st.sharpness * distMul * (affCrit ? 1.25 : 1);
          const info = monster.applyDamage(h.part, dmg);
          this.hitsDealt++;
          this.totalDamage += dmg;
          const contact = _a.copy(_c).sub(h.w).normalize().multiplyScalar(h.r * 0.9).add(h.w);
          out.push({
            type: 'arrowHit', part: h.part, dmg, crit: critDist, affCrit, weak: zone >= 0.7, level: ar.level, travel,
            pos: contact.clone(), hitstop: monHits === 1 && ar.level >= 3 && critDist ? 1 : 0, strength: 0.25 + ar.level * 0.08 + (critDist ? 0.15 : 0), info, pierce: monHits > 1,
          });
          if (monster.dead) break;
        }
        if (monHits && ar.pierceLeft <= 0 && !obj) { player.arrows.kill(ar); continue; }
        if (!obj) continue;
        {
          const travel = ar.travel - (1 - bestT) * ar.prev.distanceTo(ar.pos);
          const critDist = travel >= BOW.CRIT_MIN && travel <= BOW.CRIT_MAX;
          const distMul = critDist ? BOW.CRIT_MUL : BOW.OFF_MUL;
          const affCrit = rng() < Math.max(0, st.affinity) / 100;
          _c.lerpVectors(ar.prev, ar.pos, bestT);
          const dmg = st.attack * (ar.mv / 100) * st.sharpness * distMul * (affCrit ? 1.25 : 1);
          const r = world.damageObject(obj.id, dmg, ax, az);
          if (r.hit) out.push({ type: 'objectHit', id: obj.id, kind: obj.kind, dmg, fell: r.fell, pos: new THREE.Vector3(r.pos.x, r.pos.y, r.pos.z), hitstop: 0, source: 'arrow', crit: critDist });
          ar.pos.copy(_c);
          player.arrows.kill(ar, 40); // stick in the trunk
        }
      }
    }

    // --- Monster -> player ---
    const hits = monster.activeHits(this._tmp || (this._tmp = []));
    // Monster attack windows smash standing objects (charges / tail spins snap trees).
    if (hits && objs) {
      for (const hb of hits) {
        for (const o of objs) {
          if (o.state !== 'standing' || this.objHitBy.get(o.id) === monster.attackId) continue;
          if (Math.abs(o.x - hb.p.x) > hb.r + 2 || Math.abs(o.z - hb.p.z) > hb.r + 2) continue;
          for (const hs of o.hurt) {
            const dx = hb.p.x - hs.x, dy = hb.p.y - hs.y, dz = hb.p.z - hs.z;
            if (dx * dx + dy * dy + dz * dz < (hb.r + hs.r) ** 2) {
              this.objHitBy.set(o.id, monster.attackId);
              const r = world.damageObject(o.id, MONSTER_VS_OBJECT_DMG, monster.pos.x, monster.pos.z);
              if (r.hit) out.push({ type: 'objectHit', id: o.id, kind: o.kind, dmg: MONSTER_VS_OBJECT_DMG, fell: r.fell, pos: new THREE.Vector3(r.pos.x, r.pos.y, r.pos.z), hitstop: 0, source: 'monster' });
              break;
            }
          }
        }
      }
    }
    if (hits && monster.hitPlayer !== monster.attackId && !player.dead) {
      for (const hb of hits) {
        let hit = false;
        for (const y of [0.45, 1.25]) {
          _q.set(player.pos.x, player.pos.y + y, player.pos.z);
          if (_q.distanceTo(hb.p) < hb.r + 0.42) { hit = true; break; }
        }
        if (hit) {
          monster.hitPlayer = monster.attackId; // one hit per attack, even if dodged
          const a = monster.attack;
          // The single place where armour defense scales incoming damage.
          const dmg = a.dmg * (monster.dmgMul ?? 1) * (monster.enraged > 0 ? 1.15 : 1) * (player.damageTakenMul ?? 1);
          const landed = player.takeHit(dmg, monster.pos.x, monster.pos.z, a.kind);
          const g = player.lastGuard;
          if (landed) out.push({ type: 'monsterHit', dmg, kind: a.kind, pos: _q.clone() });
          else if (g) {
            // Blocked with the shield: one hit per attack, like a landed hit.
            player.lastGuard = null;
            out.push({ type: g.broke ? 'guardBreak' : 'guard', dmg, chip: g.chip, kind: a.kind, strength: g.strength, pos: g.pos.clone() });
          } else { out.push({ type: 'dodge', pos: _q.clone() }); monster.hitPlayer = -1; monster._dodged = monster.attackId; }
          break;
        }
      }
      // A dodged attack can't hit on later frames of the same attack once i-frames end
      if (monster._dodged === monster.attackId) monster.hitPlayer = monster.attackId;
    }

    // --- Falling trees / pillars -> monster (topple) and player ---
    if (world && world.fallingHazards) {
      for (const hz of world.fallingHazards()) {
        const { a, b, r } = hz;
        if (!this.crushed.has(hz.id) && !monster.dead) {
          let best = null, bd = 1e9;
          for (const h of monster.hurt) {
            const d = segDist(a.x, a.y, a.z, b.x, b.y, b.z, h.w.x, h.w.y, h.w.z, _t) - h.r - r;
            if (d < 0 && d < bd) { bd = d; best = h; }
          }
          if (best) {
            this.crushed.add(hz.id);
            const info = monster.applyDamage(best.part, CRUSH_DMG);
            const toppled = monster.forceTopple ? monster.forceTopple() : false;
            this.totalDamage += CRUSH_DMG;
            out.push({ type: 'treeCrush', id: hz.id, part: best.part, dmg: CRUSH_DMG, toppled, info, pos: best.w.clone() });
          }
        }
        if (!this.crushedPlayer.has(hz.id) && !player.dead) {
          let touch = false;
          for (const y of [0.45, 1.25]) {
            if (segDist(a.x, a.y, a.z, b.x, b.y, b.z, player.pos.x, player.pos.y + y, player.pos.z) < r + 0.42) { touch = true; break; }
          }
          if (touch) {
            this.crushedPlayer.add(hz.id);
            const dmg = CRUSH_PLAYER_DMG * (player.damageTakenMul ?? 1);
            const landed = player.takeHit(dmg, a.x, a.z, 'down');
            if (landed) out.push({ type: 'monsterHit', dmg, kind: 'down', pos: player.pos.clone().setY(player.pos.y + 1), source: 'tree' });
            else if (!player.lastGuard) out.push({ type: 'dodge', pos: player.pos.clone().setY(player.pos.y + 1) });
            if (player.lastGuard) { const g = player.lastGuard; player.lastGuard = null; out.push({ type: g.broke ? 'guardBreak' : 'guard', dmg, chip: g.chip, kind: 'down', strength: g.strength, pos: g.pos.clone() }); }
          }
        }
      }
    }

    // --- Body push (player out of monster torso/legs) ---
    for (const h of monster.hurt) {
      if (h.part !== 'body' && h.part !== 'leg') continue;
      if (h.w.y - h.r > player.pos.y + 1.6) continue;
      const dx = player.pos.x - h.w.x, dz = player.pos.z - h.w.z;
      const d = Math.hypot(dx, dz), min = h.r * 0.8 + 0.4;
      if (d < min && d > 1e-4) { player.pos.x = h.w.x + (dx / d) * min; player.pos.z = h.w.z + (dz / d) * min; }
    }
    return out;
  }
}
