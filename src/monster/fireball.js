// Fireball projectile: arcs toward a target point, explodes on ground/player
// contact. Visual: hot core + additive glow + instanced ember trail (3 draws
// while alive). No per-frame allocation.
import * as THREE from 'three';

const G = 7, SPEED = 17, MIN_T = 0.42, ARM_F = 12, R_FLY = 0.75, R_BLAST = 2.2, BLAST_F = 7, TRAIL = 14;
const _d = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export class Fireball {
  constructor(scene, world) {
    this.world = world;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.alive = false; this.blast = 0; this.age = 0; this.id = -1; this.charging = 0; this.fading = false;
    this.hit = { p: new THREE.Vector3(), r: R_FLY };
    const core = new THREE.MeshBasicMaterial({ color: '#fff0b0' });
    const glow = new THREE.MeshBasicMaterial({ color: '#ff6a1a', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), core);
    this.glow = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), glow);
    this.trailMat = new THREE.MeshBasicMaterial({ color: '#ff8a2a', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    this.trail = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.3, 0), this.trailMat, TRAIL);
    this.trail.frustumCulled = false;
    this.trailPts = Array.from({ length: TRAIL }, () => ({ p: new THREE.Vector3(), life: 0 }));
    this.trailI = 0;
    for (const m of [this.core, this.glow, this.trail]) { m.visible = false; scene.add(m); }
  }

  // from: muzzle (world), target: aim point (world, usually player feet)
  launch(from, target, id) {
    this.pos.copy(from);
    const dx = target.x - from.x, dz = target.z - from.z;
    const flat = Math.max(1, Math.hypot(dx, dz));
    const T = Math.max(MIN_T, flat / SPEED); // never arrives in under ~25 frames
    this.vel.set(dx / T, (target.y + 0.6 - from.y) / T + 0.5 * G * T, dz / T);
    this.alive = true; this.blast = 0; this.age = 0; this.id = id; this.charging = 0; this.fading = false;
    this.core.visible = this.glow.visible = this.trail.visible = true;
    this.glow.material.opacity = 0.55;
    for (const t of this.trailPts) t.life = 0;
  }

  get active() { return this.alive || this.blast > 0; }
  // armed: can hurt the player (not during the first ARM_F frames of flight)
  get armed() { return this.blast > 0 || (this.alive && this.age * 60 >= ARM_F); }

  // Muzzle telegraph before launch: show the fireball growing at `pos` (k 0..1).
  charge(pos, k) {
    if (this.alive) return;
    this.pos.copy(pos);
    this.core.visible = this.glow.visible = true;
    this.core.position.copy(pos); this.glow.position.copy(pos);
    const s = 0.25 + k * 0.75, fl = 1 + Math.sin(k * 60) * 0.1;
    this.core.scale.setScalar(s * fl); this.glow.scale.setScalar(s * 1.1 * fl);
    this.glow.material.opacity = 0.35 + k * 0.3;
    this.charging = 2;
  }

  // Returns {type:'explode', pos, radius} when it detonates this frame, else null.
  update(dt, player) {
    let ev = null;
    if (this.alive) {
      this.age += dt;
      this.vel.y -= G * dt;
      this.pos.addScaledVector(this.vel, dt);
      const gh = this.world.heightAt(this.pos.x, this.pos.z);
      _p.set(player.pos.x, player.pos.y + 1.0, player.pos.z);
      const nearPlayer = !player.dead && this.age * 60 >= ARM_F && _p.distanceTo(this.pos) < R_FLY + 0.45;
      if (this.pos.y <= gh + 0.25 || nearPlayer || this.age > 3.5) {
        if (this.pos.y < gh + 0.25) this.pos.y = gh + 0.25;
        this.alive = false; this.blast = BLAST_F; this.fading = true;
        ev = { type: 'explode', pos: this.pos.clone(), radius: R_BLAST };
      }
      // trail
      const t = this.trailPts[this.trailI++ % TRAIL];
      t.p.copy(this.pos); t.life = 1;
    }
    if (this.blast > 0) this.blast--;
    // visuals
    const pulse = 1 + Math.sin(this.age * 40) * 0.12;
    if (this.alive) {
      this.core.position.copy(this.pos); this.glow.position.copy(this.pos);
      this.core.scale.setScalar(pulse); this.glow.scale.setScalar(0.95 * pulse);
    } else if (this.charging > 0) { this.charging--;
    } else if (this.fading) {
      const k = 1 - this.blast / BLAST_F;
      this.core.visible = false;
      this.glow.position.copy(this.pos);
      this.glow.scale.setScalar(R_BLAST * (0.5 + k * 0.9));
      this.glow.material.opacity *= this.blast > 0 ? 0.92 : 0.75;
      if (this.blast === 0 && this.glow.material.opacity < 0.02) this.fading = false;
    } else { this.glow.visible = false; this.core.visible = false; }
    let any = false;
    for (let i = 0; i < TRAIL; i++) {
      const t = this.trailPts[i];
      t.life = Math.max(0, t.life - dt * 3.2);
      if (t.life > 0) any = true;
      _s.setScalar(t.life * 1.4 + 0.05);
      _d.compose(t.p, _q, _s);
      this.trail.setMatrixAt(i, _d);
      if (t.life > 0) t.p.y += dt * 0.8;
    }
    this.trail.instanceMatrix.needsUpdate = true;
    if (!any && !this.alive) this.trail.visible = false;
    // hit sphere
    this.hit.p.copy(this.pos);
    this.hit.r = this.alive ? R_FLY : R_BLAST;
    return ev;
  }
}
