// Area-to-area navigation for the monster: follows world.navPath waypoints with
// simple steering (collider avoidance + walkable-edge repulsion) and stuck
// detection (sidestep, then re-plan). No per-frame allocation.
import * as THREE from 'three';
import { angleDiff, clamp } from '../core/mathx.js';

export class Nav {
  constructor(world) {
    this.world = world;
    this.pts = [];
    this.i = 0;
    this.toArea = 0;
    this.final = { x: 0, z: 0 };
    this.lastPos = new THREE.Vector3();
    this.checkT = 0; this.stuck = 0; this.dodgeT = 0; this.dodgeDir = 1;
  }
  get enabled() { return !!(this.world.areas && this.world.navPath && this.world.areaAt); }
  get done() { return this.i >= this.pts.length; }

  // Plan from pos (last known area fromArea) to `final` in toArea. inCorridor: pos is between areas.
  plan(pos, fromArea, toArea, final, inCorridor = false) {
    const pts = this.pts;
    pts.length = 0;
    if (fromArea && toArea && fromArea !== toArea) {
      const path = this.world.navPath(fromArea, toArea) || [];
      // drop both area centres: we leave from where we stand and finish at `final`
      for (let i = 1; i < path.length - 1; i++) pts.push({ x: path[i].x, z: path[i].z });
    }
    pts.push({ x: final.x, z: final.z });
    // Mid-corridor start: begin at the closest waypoint, or the one after it if we're already past it.
    let k = 0, bd = Infinity;
    if (inCorridor) {
    for (let i = 0; i < pts.length; i++) { const d = Math.hypot(pts[i].x - pos.x, pts[i].z - pos.z); if (d < bd) { bd = d; k = i; } }
    if (k < pts.length - 1) {
      const n = pts[k + 1];
      if (Math.hypot(n.x - pos.x, n.z - pos.z) < Math.hypot(n.x - pts[k].x, n.z - pts[k].z)) k++;
    }
    }
    this.i = k; this.toArea = toArea; this.final.x = final.x; this.final.z = final.z;
    this.checkT = 0; this.stuck = 0; this.dodgeT = 0; this.lastPos.copy(pos);
  }

  // Desired heading toward the current waypoint (with avoidance), or null when arrived.
  steer(pos) {
    while (!this.done) {
      const p = this.pts[this.i], last = this.i === this.pts.length - 1;
      if (Math.hypot(p.x - pos.x, p.z - pos.z) < (last ? 2.5 : 5.5)) this.i++; else break;
    }
    if (this.done) return null;
    const p = this.pts[this.i];
    let want = Math.atan2(p.x - pos.x, p.z - pos.z);
    want += this.avoid(pos, want);
    if (this.dodgeT > 0) { this.dodgeT--; want += this.dodgeDir * 1.2; }
    return want;
  }
  remaining(pos) {
    if (this.done) return 0;
    let d = Math.hypot(this.pts[this.i].x - pos.x, this.pts[this.i].z - pos.z);
    for (let i = this.i + 1; i < this.pts.length; i++) d += Math.hypot(this.pts[i].x - this.pts[i - 1].x, this.pts[i].z - this.pts[i - 1].z);
    return d;
  }

  // Heading offset (rad) steering around colliders ahead and away from walkable edges.
  avoid(pos, h) {
    const w = this.world, fx = Math.sin(h), fz = Math.cos(h);
    let off = 0;
    const cs = w.colliders;
    if (cs) for (let i = 0; i < cs.length; i++) {
      const c = cs[i], dx = c.x - pos.x, dz = c.z - pos.z;
      const along = dx * fx + dz * fz;
      if (along < -1 || along > 10) continue;
      const lat = dx * fz - dz * fx, clear = c.r + 2.6; // lat > 0: obstacle on our left (+X local)
      if (Math.abs(lat) >= clear) continue;
      off += (lat > 0 ? -1 : 1) * (1 - Math.abs(lat) / clear) * (1 - Math.max(0, along) / 10) * 1.4;
    }
    if (w.walkW) {
      const px = pos.x + fx * 5, pz = pos.z + fz * 5;
      const W = w.walkW(px, pz);
      if (W < 3.2) {
        const e = 0.6, gx = w.walkW(px + e, pz) - w.walkW(px - e, pz), gz = w.walkW(px, pz + e) - w.walkW(px, pz - e);
        if (Math.abs(gx) + Math.abs(gz) > 1e-6) off += clamp(angleDiff(h, Math.atan2(gx, gz)), -1.2, 1.2) * clamp((3.2 - W) / 3.2, 0, 1) * 0.9;
      }
    }
    return clamp(off, -1.4, 1.4);
  }

  // Call every frame while trying to move. Returns true when stuck (caller should re-plan).
  progress(pos) {
    if (++this.checkT < 90) return false;
    const d = Math.hypot(pos.x - this.lastPos.x, pos.z - this.lastPos.z);
    this.checkT = 0; this.lastPos.copy(pos);
    if (d < 1.2) { this.stuck++; this.dodgeT = 55; this.dodgeDir = this.stuck % 2 ? 1 : -1; return true; }
    this.stuck = 0;
    return false;
  }
}
