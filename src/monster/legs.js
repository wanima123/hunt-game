// Procedural foot planting + analytic leg IK for the digitigrade legs.
// Feet stay fixed in world space while planted (no skating); a foot steps
// when it lags too far behind its predicted home position. Works for any
// root motion (walk, strafe, turn in place, lunges, charges).
import * as THREE from 'three';
import { clamp, lerp } from '../core/mathx.js';
import { ANKLE_H } from './model.js';

const HOME_X = 1.18, HOME_Z = 0.25;
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _fwd = new THREE.Vector3(), _off = new THREE.Vector3();

export class Feet {
  constructor(legs, world) {
    this.legs = legs;
    this.world = world;
    this.feet = ['L', 'R'].map((side) => ({
      side, s: side === 'L' ? 1 : -1, leg: legs[side],
      planted: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), cur: new THREE.Vector3(), tgt: new THREE.Vector3(),
      swing: false, t: 1, dur: 0.4, lift: 0.4, still: 0,
    }));
    this.steps = 0;
    this.wasAir = false;
    this.bob = 0; this.roll = 0; this.toe = [0, 0];
  }

  home(f, pos, yaw, out) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const lx = f.s * HOME_X, lz = HOME_Z;
    out.set(pos.x + lx * c + lz * s, 0, pos.z - lx * s + lz * c);
    out.y = this.world.heightAt(out.x, out.z);
    return out;
  }

  reset(pos, yaw) {
    for (const f of this.feet) { this.home(f, pos, yaw, f.planted); f.cur.copy(f.planted); f.swing = false; f.t = 1; }
  }

  // vel: world velocity (m/s). Returns number of foot plants this frame.
  update(dt, pos, yaw, vel, air, { limp = false, enabled = true } = {}) {
    let plants = 0;
    const speed = Math.hypot(vel.x, vel.z);
    this.bob = 0; this.roll = 0;
    if (!enabled) { for (const f of this.feet) { f.swing = false; this.home(f, pos, yaw, f.planted); f.cur.copy(f.planted); } return 0; }
    if (air > 0.05) {
      for (const f of this.feet) {
        this.home(f, pos, yaw, f.cur);
        f.cur.y = pos.y + air + 0.45;
        f.planted.copy(f.cur); f.swing = false; f.t = 1;
      }
      this.wasAir = true;
      return 0;
    }
    if (this.wasAir) { // landing: plant both feet at home
      this.wasAir = false;
      for (const f of this.feet) { this.home(f, pos, yaw, f.planted); f.cur.copy(f.planted); }
      return 2;
    }
    const fast = speed > 6;
    for (const f of this.feet) {
      f.dur = clamp(0.44 - speed * 0.021, 0.19, 0.44) * (limp && f.side === 'R' ? 0.72 : 1);
      this.home(f, pos, yaw, f.tgt);
      const lead = f.dur * 0.55;
      f.tgt.x += vel.x * lead; f.tgt.z += vel.z * lead;
      f.tgt.y = this.world.heightAt(f.tgt.x, f.tgt.z);
      f.still++;
    }
    // Pick a foot to lift.
    const thr = 0.2 + speed * 0.15;
    let best = null, bestErr = 0;
    for (const f of this.feet) {
      if (f.swing) continue;
      const err = Math.hypot(f.planted.x - f.tgt.x, f.planted.z - f.tgt.z);
      const other = this.feet[f.s > 0 ? 1 : 0];
      const okOther = !other.swing || other.t > (fast ? 0.3 : 0.8);
      const need = speed < 0.3 ? (f.still > 12 && err > 0.16) : err > thr;
      const force = err > thr * 2.2 + 0.7;
      if ((need && okOther) || force) { if (err > bestErr) { bestErr = err; best = f; } }
    }
    if (best) {
      best.swing = true; best.t = 0; best.from.copy(best.planted); best.still = 0;
      best.lift = clamp(0.22 + speed * 0.05, 0.22, 0.85) * (limp && best.side === 'R' ? 0.5 : 1);
    }
    for (const f of this.feet) {
      if (f.swing) {
        f.t += dt / f.dur;
        if (f.t < 0.75) f.to.copy(f.tgt);
        const t = Math.min(1, f.t), e = t * t * (3 - 2 * t);
        f.cur.lerpVectors(f.from, f.to, e);
        f.cur.y = lerp(f.from.y, f.to.y, e) + Math.sin(Math.PI * t) * f.lift;
        this.bob -= Math.sin(Math.PI * t) * (0.05 + Math.min(speed, 8) * 0.012) * (limp && f.side === 'R' ? 2.2 : 1);
        this.roll += f.s * Math.sin(Math.PI * t) * 0.035 * (limp ? 1.8 : 1);
        if (f.t >= 1) { f.swing = false; f.planted.copy(f.to); f.cur.copy(f.to); this.steps++; plants++; }
      } else f.cur.copy(f.planted);
    }
    return plants;
  }

  // Solve both legs (call after rig.apply + root.updateMatrixWorld).
  // offsets: pose channels footL/footR ([x,y,z] root-local); w: IK weight 0..1.
  solve(root, body, pose, w) {
    if (w <= 0.001) return;
    _m.copy(body.matrixWorld).invert();
    // body world pitch (for keeping the feet flat)
    _fwd.set(0, 0, 1).transformDirection(body.matrixWorld);
    const bodyPitch = -Math.asin(clamp(_fwd.y, -1, 1));
    for (const f of this.feet) {
      const { th, sh, mt, ft } = f.leg;
      const o = pose['foot' + f.side];
      _off.set(o[0], o[1], o[2]).applyQuaternion(root.quaternion);
      _v.copy(f.cur).add(_off);
      _v.y += ANKLE_H;
      _v.applyMatrix4(_m); // body local
      const H = th.position;
      const dx = _v.x - H.x, dy = _v.y - H.y, dz = _v.z - H.z;
      const L1 = -sh.position.y;
      // knee->ankle through shin + metatarsus at the current ankle angle
      const ml = -mt.position.y, fl = -ft.position.y, a = mt.rotation.x;
      const ky = -ml - fl * Math.cos(a), kz = -fl * Math.sin(a);
      const L2 = Math.hypot(ky, kz), phi = Math.atan2(kz, -ky);
      const d = clamp(Math.hypot(dx, dy, dz), Math.abs(L1 - L2) + 0.05, (L1 + L2) * 0.995);
      const beta = Math.atan2(dz, -dy);
      const alpha = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
      const gam = Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
      const thRx = -(beta + alpha), shRx = Math.PI - gam + phi;
      const lat = clamp(Math.atan2(dx, Math.hypot(dy, dz)), -0.5, 0.5);
      th.rotation.x = lerp(th.rotation.x, thRx, w);
      th.rotation.z = lerp(th.rotation.z, lat, w);
      sh.rotation.x = lerp(sh.rotation.x, shRx, w);
      const toe = f.swing ? Math.sin(Math.PI * Math.min(1, f.t)) * 0.5 : 0;
      ft.rotation.x = lerp(ft.rotation.x, -(bodyPitch + th.rotation.x + sh.rotation.x + mt.rotation.x) + toe, w);
      th.updateMatrixWorld(true);
    }
  }
}
