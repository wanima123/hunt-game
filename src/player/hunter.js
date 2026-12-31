// The hunter: procedural body, shared locomotion / roll / hit reactions / drinking,
// and a pluggable weapon module (model + moves + state handlers).
//
// new Hunter(scene, world, loadout?)
//   loadout = { weapon: { id, type: 'greatsword'|'swordshield', name, attack, affinity, sharpness, color? },
//               defense: number, maxHp?: number, armor?: { id, name, tier 1..3, color } }
import * as THREE from 'three';
import { sampleClip, addPose } from '../core/rig.js';
import { clamp, damp, dampAngle, wrapAngle } from '../core/mathx.js';
import { WEAPON_MODULES, DEFAULT_LOADOUT, normalizeLoadout } from './weapons/index.js';
import { buildBody } from './body.js';
import { Arrows } from './arrows.js';

// Test hook (only when no loadout is passed): ?weapon=swordshield&wcolor=ff8a4a&armor=1|2|3
function urlLoadout() {
  try {
    const q = new URLSearchParams(location.search);
    const w = q.get('weapon'), col = q.get('wcolor'), ar = q.get('armor');
    if ((w && WEAPON_MODULES[w]) || ar) {
      const TEST_W = { swordshield: { id: 'ss_test', type: 'swordshield', name: '片手剣', attack: 155, affinity: 5, sharpness: 1.15 }, bow: { id: 'bow_test', type: 'bow', name: '弓', attack: 160, affinity: 5, sharpness: 1.0 } };
      const weapon = { ...DEFAULT_LOADOUT.weapon, ...(TEST_W[w] || {}) };
      if (col) weapon.color = '#' + col;
      return { ...DEFAULT_LOADOUT, weapon, armor: { tier: +ar || 1 } };
    }
  } catch (_) { /* no location (node) */ }
  return null;
}

export class Hunter {
  constructor(scene, world, loadout) {
    const lo = normalizeLoadout(loadout || urlLoadout());
    this.loadout = lo;
    this.weapon = WEAPON_MODULES[lo.weapon.type];
    this.weaponType = lo.weapon.type;
    // Damage stats read by combat.js.
    this.stats = { attack: lo.weapon.attack, affinity: lo.weapon.affinity, sharpness: lo.weapon.sharpness, defense: lo.defense };
    this.damageTakenMul = 100 / (100 + Math.max(0, lo.defense));

    const body = buildBody(lo.armor, lo.quality);
    this.root = body.root; this.rig = body.rig; this.mats = body.mats;
    this.cloth = body.cloth; this.bodyMeshes = body.meshes; this.armorTier = body.tier; this.bodyTris = body.tris;
    const wm = this.weapon.buildModel({ rig: this.rig, mats: this.mats, mesh: body.mesh, color: lo.weapon.color });
    Object.assign(this, wm); // sword, bladePts, glowMat (+ shield, ...)
    scene.add(this.root);
    this.world = world;
    this.arrows = this.weapon.ranged ? new Arrows(scene, world) : null; // projectiles (combat.js hit-tests them)
    this.aimHints = null; // monster hurt spheres, refreshed by combat.step for aim assist
    this.pos = new THREE.Vector3(0, 0, -14);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.hp = this.maxHp = lo.maxHp;
    this.redHp = this.maxHp;
    this.stamina = this.maxStamina = 100;
    this.staminaDelay = 0;
    this.potions = 5;
    this.state = 'move';
    this.f = 0;
    this.move = null;
    this.moveId = null;
    this.swingId = 0;
    this.chargeLevel = 0;
    this.chargeHeld = 0;
    this.speed = 0;
    this.phase = 0;
    this.iframes = 0;
    this.sprinting = false;
    this.dead = false;
    this.guarding = false; // true while the shield is up (HUD/FX may read it)
    this.lastGuard = null; // set by takeHit when a hit was blocked (consumed by combat.js)
    this.holdAtk = 0; this.holdWide = 0; // frames the buttons have been held
    this.lastFlash = 0;
    this.bladeWorld = this.bladePts.map(() => new THREE.Vector3());
    this.bladePrev = this.bladePts.map(() => new THREE.Vector3());
    this.events = [];
    this._c = { input: null, mag: 0, wantYaw: 0, aimYaw: 0, dt: 1 / 60, pose: null, moveSpeed: 0, slideX: 0, slideZ: 0, ctx: null };
    this._bladeSrc = 'sword';
    this.rig.apply(this.weapon.IDLE);
    this.root.updateMatrixWorld(true);
    for (let i = 0; i < this.bladePts.length; i++) this.bladeWorld[i].copy(this.bladePts[i]).applyMatrix4(this.sword.matrixWorld);
  }

  get busy() { return this.state !== 'move'; }
  get clips() { return this.weapon.CLIPS; }

  setState(s, blend = 6) {
    // Unwind full flips/spins so blending never rotates the long way round.
    const h = this.rig.current.hips;
    if (h && (Math.abs(h[0]) > Math.PI || Math.abs(h[1]) > Math.PI)) this.rig.current = { ...this.rig.current, hips: [wrapAngle(h[0]), wrapAngle(h[1]), h[2]] };
    this.state = s;
    this.f = 0;
    this.rig.blend(blend);
  }

  startMove(id, blend = 5) {
    this.move = this.weapon.MOVES[id];
    this.moveId = id;
    this.swingId++;
    this.setState('attack', blend);
  }

  // ctx: { input, camYaw, lockTarget (Vector3|null), fx }
  update(ctx) {
    const { input } = ctx;
    const dt = 1 / 60;
    const W = this.weapon, CLIPS = W.CLIPS;
    this.events.length = 0;
    this.lastGuard = null;
    if (this.arrows) this.arrows.update(dt);
    if (this.iframes > 0) this.iframes--;
    this.holdAtk = input.held.attack ? this.holdAtk + 1 : 0;
    this.holdWide = input.held.wide ? this.holdWide + 1 : 0;
    const [mx, my] = input.moveVector();
    const mag = Math.hypot(mx, my);
    // World-space desired direction from camera yaw.
    const cs = Math.cos(ctx.camYaw), sn = Math.sin(ctx.camYaw);
    const dirX = mx * -cs + my * sn, dirZ = mx * sn + my * cs;
    const wantYaw = mag > 0.1 ? Math.atan2(dirX, dirZ) : this.yaw;
    // Attack facing: stick direction, else toward the locked target (auto-aim), else current.
    const lt = ctx.lockTarget;
    const aimYaw = mag > 0.1 ? wantYaw : lt ? Math.atan2(lt.x - this.pos.x, lt.z - this.pos.z) : this.yaw;
    const c = this._c;
    c.input = input; c.mag = mag; c.wantYaw = wantYaw; c.aimYaw = aimYaw; c.dt = dt; c.ctx = ctx;
    c.dirX = dirX; c.dirZ = dirZ;
    c.pose = null; c.moveSpeed = 0; c.slideX = 0; c.slideZ = 0;

    // Red HP slowly recovers.
    if (this.redHp > this.hp) this.hp = Math.min(this.redHp, this.hp + dt * 1.2);

    // Stamina
    if (this.staminaDelay > 0) this.staminaDelay--;
    else if (!this.sprinting) this.stamina = Math.min(this.maxStamina, this.stamina + 30 * dt * (W.staminaRegen ? W.staminaRegen(this) : 1));

    this.sprinting = false;
    this.guarding = false;

    switch (this.state) {
      case 'move': {
        // Actions
        if (input.pressed('roll', 6) && this.stamina >= 10) { input.consume('roll'); this._roll(wantYaw, mag); break; }
        if (W.neutral(this, c)) break;
        if (input.pressed('item', 4) && this.potions > 0) { input.consume('item'); this.setState('drink', W.drink.blend || 8); break; }
        const wantSprint = input.held.sprint && mag > 0.5 && this.stamina > 1;
        this.sprinting = wantSprint;
        const target = mag < 0.1 ? 0 : wantSprint ? 6.6 : mag < 0.55 ? 1.9 : 4.3;
        if (wantSprint) { this.stamina -= 17 * dt; this.staminaDelay = 30; }
        this.speed = damp(this.speed, target, target > this.speed ? 9 : 12, dt);
        if (mag > 0.1) this.yaw = dampAngle(this.yaw, wantYaw, 13, dt);
        c.moveSpeed = this.speed;
        c.pose = this._locoPose(dt);
        break;
      }
      case 'roll': {
        const f = this.f;
        c.moveSpeed = f < 3 ? 4 : f < 18 ? 8.2 : f < 24 ? 3.5 : 1;
        c.pose = sampleClip(CLIPS.roll, f);
        if (f >= 22 && W.rollAttack(this, c)) break;
        if (f >= 24 && input.pressed('roll', 6) && this.stamina >= 10) { input.consume('roll'); this._endRoll(); this._roll(wantYaw, mag); break; }
        this.f++;
        if (this.f >= CLIPS.roll.len) { this._endRoll(); this.setState('move', 4); this.speed = mag > 0.1 ? 4.3 : 0; }
        break;
      }
      case 'flinch': {
        c.moveSpeed = this.f >= 0 && this.f < 10 ? -3.5 * (1 - this.f / 10) : 0;
        c.pose = sampleClip(CLIPS.flinch, Math.max(0, this.f));
        this.f++;
        if (this.f >= CLIPS.flinch.len) this.setState('move', 6);
        break;
      }
      case 'down': {
        c.moveSpeed = this.f < 18 ? -9 * (1 - this.f / 18) : 0;
        c.pose = sampleClip(CLIPS.down, this.f);
        if (this.f === 52) this.iframes = 40;
        // Can roll out of the wake-up.
        if (this.f >= 56 && input.pressed('roll', 4) && this.stamina >= 10) { input.consume('roll'); this._roll(wantYaw, mag); break; }
        this.f++;
        if (this.f >= CLIPS.down.len) this.setState('move', 6);
        break;
      }
      case 'drink': {
        const D = W.drink;
        c.pose = sampleClip(CLIPS.drink, this.f);
        if (this.f === D.heal) { this.potions--; this.redHp = Math.min(this.maxHp, this.hp + 50); this.hp = this.redHp; this.events.push({ type: 'heal' }); }
        c.moveSpeed = mag > 0.1 ? D.speed : 0;
        if (mag > 0.1) this.yaw = dampAngle(this.yaw, wantYaw, D.turn, dt);
        // Light weapons can roll out once the potion is down.
        if (D.rollFrom != null && this.f > D.heal && this.f >= D.rollFrom && input.pressed('roll', 6) && this.stamina >= 10) { input.consume('roll'); this._roll(wantYaw, mag); break; }
        this.f++;
        if (this.f >= CLIPS.drink.len) this.setState('move', 8);
        break;
      }
      case 'dead': {
        c.pose = sampleClip(CLIPS.down, Math.min(this.f, 40));
        this.f++;
        break;
      }
      default: {
        const fn = W.states[this.state];
        if (fn) fn(this, c);
        else this.setState('move', 6);
      }
    }

    // Integrate
    if (c.pose) this.rig.apply(c.pose);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.pos.x += (fx * c.moveSpeed + c.slideX) * dt;
    this.pos.z += (fz * c.moveSpeed + c.slideZ) * dt;
    this.world.resolve(this.pos, 0.4);
    this.pos.y = this.world.heightAt(this.pos.x, this.pos.z);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.cloth.step(this.rig.current, this.pos, this.yaw);
    this.root.updateMatrixWorld(true);

    if (this.glow) this.glow.visible = this.glowMat.opacity > 0.001; // skip the draw call while dark
    if (W.postUpdate) W.postUpdate(this);
    // Blade points (world) for hit detection / trails. A weapon may switch the
    // source (e.g. the shield face during a bash); no sweep across a switch.
    const src = W.bladeSource ? W.bladeSource(this) : 'sword';
    const obj = src === 'shield' ? this.shieldFace : this.sword;
    const pts = src === 'shield' ? this.shieldPts : this.bladePts;
    const jump = src !== this._bladeSrc;
    this._bladeSrc = src;
    for (let i = 0; i < pts.length; i++) {
      this.bladePrev[i].copy(this.bladeWorld[i]);
      this.bladeWorld[i].copy(pts[i]).applyMatrix4(obj.matrixWorld);
      if (jump) this.bladePrev[i].copy(this.bladeWorld[i]);
    }
  }

  _roll(wantYaw, mag) {
    if (mag > 0.1) this.yaw = wantYaw;
    this.stamina -= 25;
    this.staminaDelay = 40;
    this.iframes = 13; // frames 1..13
    this.chargeHeld = 0; this.chargeLevel = 0; this.glowMat.opacity = 0;
    this.setState('roll', 3);
    this.events.push({ type: 'roll' });
  }
  _endRoll() {
    // Unwind the full flip so blending back to idle doesn't spin backwards.
    const h = this.rig.current.hips;
    if (h) h[0] = h[0] % (Math.PI * 2);
  }

  _locoPose(dt) {
    const sp = this.speed;
    const k = clamp(sp / 4.3, 0, 1.5);
    this.phase += dt * (sp * 2.25 + (sp > 0.2 ? 1.5 : 0));
    const ph = this.phase;
    const s = Math.sin(ph), c = Math.cos(ph);
    this.breathT = (this.breathT || 0) + dt;
    const breathe = Math.sin(this.breathT * 2.2) * 0.02;
    const legA = 0.55 * Math.min(k, 1.15);
    const knee = (p) => Math.max(0, Math.sin(p + 1.9)) * 1.1 * Math.min(k, 1.2) + 0.08;
    const add = {
      thR: [-s * legA, 0, 0], shR: [knee(ph), 0, 0], ftR: [s * 0.3 * k, 0, 0],
      thL: [s * legA, 0, 0], shL: [knee(ph + Math.PI), 0, 0], ftL: [-s * 0.3 * k, 0, 0],
      spine: [0.1 * k + breathe, s * 0.05 * k, 0], chest: [0.05 * k - breathe, -s * 0.08 * k, 0],
      uaL: [s * 0.25 * k * (this.weapon.locoArmL ?? 1), 0, 0],
      'hips@p': [0, -Math.abs(c) * 0.06 * k - 0.04 * k, 0],
      hips: [0, s * 0.08 * k, 0],
    };
    if (this.weapon.locoAdd) this.weapon.locoAdd(add, s, k, this);
    return addPose(this.weapon.IDLE, add, 1);
  }

  // Kneel-and-saw pose while carving (main.js calls this instead of update()).
  // progress 0..1 is the carve progress; the hunter does not move. Leaves state 'carve',
  // which update() turns back into 'move' with a blend.
  carvePose(progress = 0) {
    if (this.state !== 'carve') { this.setState('carve', 10); this.speed = 0; this.glowMat.opacity = 0; this.chargeHeld = 0; this.chargeLevel = 0; }
    this.f++;
    const t = this.f, saw = Math.sin(t * 0.38) * (t > 8 ? 1 : t / 8);
    const lean = Math.sin(t * 0.38 - 0.6) * 0.04;
    const pose = addPose(this.weapon.CLIPS.carve.keys[0].pose, {
      uaL: [saw * 0.42, 0, 0], faL: [-saw * 0.5, 0, 0], hL: [saw * 0.2, 0, 0],
      chest: [lean, saw * 0.04, 0], spine: [0.04 * Math.min(1, progress * 3), 0, 0],
    });
    this.rig.apply(pose);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.cloth.step(this.rig.current, this.pos, this.yaw);
    this.root.updateMatrixWorld(true);
    if (this.glow) this.glow.visible = false;
    for (let i = 0; i < this.bladePts.length; i++) {
      this.bladeWorld[i].copy(this.bladePts[i]).applyMatrix4(this.sword.matrixWorld);
      this.bladePrev[i].copy(this.bladeWorld[i]);
    }
    this._bladeSrc = 'sword';
  }

  // Returns true if the hit landed (false if dodged or blocked; see lastGuard).
  // dmg is already scaled by defense (combat.js applies damageTakenMul).
  takeHit(dmg, fromX, fromZ, kind = 'flinch') {
    if (this.state === 'dead') return false;
    if (this.iframes > 0) { if (this.weapon.onIframeHit) this.weapon.onIframeHit(this); return false; }
    if (this.weapon.tryGuard && this.weapon.tryGuard(this, dmg, fromX, fromZ, kind)) return false;
    this.hp -= dmg;
    this.redHp = Math.max(this.hp, this.redHp - dmg * 0.5);
    this.glowMat.opacity = 0;
    this.chargeHeld = 0; this.chargeLevel = 0;
    // Face the attacker so knockback pushes backwards.
    this.yaw = Math.atan2(fromX - this.pos.x, fromZ - this.pos.z);
    if (this.hp <= 0) { this.hp = 0; this.redHp = 0; this.setState('dead', 4); this.dead = true; return true; }
    this.setState(kind === 'down' ? 'down' : 'flinch', 3);
    this.iframes = kind === 'down' ? 70 : 12; // invulnerable while knocked down
    return true;
  }

  // Active swing info, or null.
  activeSwing() {
    if (this.state !== 'attack') return null;
    const w = this.weapon.activeHit(this);
    if (!w) return null;
    w.moveId = this.moveId;
    return w;
  }
}
