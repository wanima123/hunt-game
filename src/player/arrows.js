// Arrow projectiles: pooled, drawn as two InstancedMeshes (arrow + additive trail streak).
// Integrated once per sim tick from Hunter.update; hit-tested in combat.js.
import * as THREE from 'three';
import { Parts, G, makeMats } from './body.js';

const MAX = 40;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _d = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);

// Arrow geometry along +Z (tip at +Z), length ~0.78. Shared with the nocked arrow on the bow.
export function arrowParts(fletch = '#8a3a2a') {
  const P = new Parts();
  const T = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  P.add(new THREE.CylinderGeometry(0.0075, 0.0075, 0.7, 5).rotateX(Math.PI / 2), 'wood', '#8a6a44', T(0, 0, 0));
  P.add(new THREE.ConeGeometry(0.02, 0.085, 4).rotateX(Math.PI / 2), 'wood', '#6a6e72', T(0, 0, 0.39));
  for (const r of [0, Math.PI / 2]) P.add(G.box(0.002, 0.04, 0.11), 'wood', fletch, T(0, 0, -0.3, 0, 0, r));
  return P;
}

export class Arrows {
  constructor(scene, world) {
    this.world = world;
    this.list = [];
    for (let i = 0; i < MAX; i++) this.list.push({ active: false, stuck: 0, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), travel: 0, age: 0, mv: 0, level: 0, id: 0, trailLen: 0 });
    this.nextId = 1;
    this.group = new THREE.Group();
    this.group.name = 'arrows';
    const P = arrowParts();
    const mats = makeMats();
    // One draw call: all parts share the wood material (vertex colours carry the look).
    const all = mergeAttrs(P.kinds().map((k) => P.merge(k, null)));
    this.mesh = new THREE.InstancedMesh(all, mats.wood, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    const tg = new THREE.PlaneGeometry(0.035, 1).translate(0, -0.5, 0).rotateX(Math.PI / 2); // along -Z from origin
    const tg2 = tg.clone().rotateZ(Math.PI / 2);
    this.trail = new THREE.InstancedMesh(mergeAttrs([tg, tg2]), new THREE.MeshBasicMaterial({ color: '#fff1cf', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), MAX);
    this.trail.frustumCulled = false;
    this.group.add(this.mesh, this.trail);
    scene.add(this.group);
    this.sync();
  }

  fire(origin, dir, speed, mv, level, extra = {}) {
    const a = this.list.find((x) => !x.active) || this.list.reduce((o, x) => (x.age > o.age ? x : o));
    a.active = true; a.stuck = 0; a.age = 0; a.travel = 0; a.trailLen = 0;
    a.pos.copy(origin); a.prev.copy(origin);
    a.vel.copy(dir).normalize().multiplyScalar(speed);
    a.mv = mv; a.level = level; a.id = this.nextId++;
    a.bonus = extra.bonus || 1;
    (a.hitSet ||= new Set()).clear(); a.pierceLeft = extra.pierce ?? (1 + level); // piercing: hurt spheres hit once each
    return a;
  }

  update(dt) {
    const g = 3.2;
    for (const a of this.list) {
      if (!a.active) continue;
      a.age += dt;
      if (a.stuck > 0) { if (--a.stuck <= 0) a.active = false; continue; }
      a.prev.copy(a.pos);
      a.vel.y -= g * dt;
      a.pos.addScaledVector(a.vel, dt);
      const step = a.pos.distanceTo(a.prev);
      a.travel += step;
      a.trailLen = Math.min(2.2, a.trailLen + step);
      const gy = this.world ? this.world.heightAt(a.pos.x, a.pos.z) : -1e9;
      if (a.pos.y <= gy + 0.02) { a.pos.y = gy + 0.05; a.stuck = 50; a.vel.multiplyScalar(0.001); a.trailLen = 0; } // stick in the ground
      else if (a.age > 1.6 || a.travel > 70) a.active = false;
    }
    this.sync();
  }

  // Called by combat when an arrow hits something.
  kill(a, stickFrames = 0) {
    if (stickFrames > 0) { a.stuck = stickFrames; a.vel.multiplyScalar(0.001); a.trailLen = 0; } else a.active = false;
  }

  sync() {
    for (let i = 0; i < MAX; i++) {
      const a = this.list[i];
      if (!a.active) { _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, _m); this.trail.setMatrixAt(i, _m); continue; }
      _d.copy(a.vel); if (_d.lengthSq() < 1e-8) _d.set(0, -0.3, 1);
      _q.setFromUnitVectors(Z, _d.normalize());
      _m.compose(a.pos, _q, _s.set(1, 1, 1));
      this.mesh.setMatrixAt(i, _m);
      _m.compose(a.pos, _q, _s.set(1, 1, Math.max(0.0001, a.trailLen)));
      this.trail.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.trail.instanceMatrix.needsUpdate = true;
  }

  activeCount() { return this.list.reduce((n, a) => n + (a.active && !a.stuck ? 1 : 0), 0); }
}

// Concatenate non-indexed geometries with matching attributes.
function mergeAttrs(geos) {
  geos = geos.filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geos[0].attributes)) {
    if (!geos.every((g) => g.attributes[name])) continue;
    const size = geos[0].attributes[name].itemSize;
    const arr = [];
    for (const g of geos) arr.push(...g.attributes[name].array);
    out.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
  }
  out.computeBoundingSphere();
  return out;
}
export { mergeAttrs };
