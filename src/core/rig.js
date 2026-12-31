// Lightweight rigid-joint animation system.
// A Rig is a map of named joints (THREE.Object3D) with rest rotations.
// A pose is { joint: [rx, ry, rz] } offsets added to the rest rotation,
// plus optional special channels: root: [x, y, z] position offset.
// A clip is { len, keys: [{ f, pose, ease }] } in 60Hz frames.
import { EASE, lerp } from './mathx.js';

export class Rig {
  constructor() {
    this.joints = {};
    this.rest = {};
    this.restPos = {};
    this.current = {}; // last applied pose (for blending)
    this.from = null;
    this.blendT = 1;
    this.blendLen = 1;
  }
  add(name, obj) {
    this.joints[name] = obj;
    this.rest[name] = [obj.rotation.x, obj.rotation.y, obj.rotation.z];
    this.restPos[name] = obj.position.clone();
    return obj;
  }
  // Start blending from the current pose over n frames.
  blend(n) {
    this.from = clonePose(this.current);
    this.blendT = 0;
    this.blendLen = Math.max(1, n);
  }
  apply(pose, stepBlend = true) {
    let out = pose;
    if (this.from && this.blendT < 1) {
      const t = EASE.inout(this.blendT);
      out = mixPose(this.from, pose, t);
      if (stepBlend) this.blendT += 1 / this.blendLen;
    }
    for (const name in this.joints) {
      const j = this.joints[name];
      const r = this.rest[name];
      const o = out[name];
      if (o) j.rotation.set(r[0] + o[0], r[1] + o[1], r[2] + o[2]);
      else j.rotation.set(r[0], r[1], r[2]);
      // Position channel: "<joint>@p"
      const op = out[name + '@p'];
      const rp = this.restPos[name];
      if (op) j.position.set(rp.x + op[0], rp.y + op[1], rp.z + op[2]);
      else j.position.copy(rp);
    }
    this.current = out;
  }
}

export function clonePose(p) {
  const o = {};
  for (const k in p) o[k] = p[k].slice();
  return o;
}

export function mixPose(a, b, t) {
  const o = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const va = a[k] || ZERO, vb = b[k] || ZERO;
    o[k] = [lerp(va[0], vb[0], t), lerp(va[1], vb[1], t), lerp(va[2], vb[2], t)];
  }
  return o;
}

export function addPose(base, add, w = 1) {
  const o = clonePose(base);
  for (const k in add) {
    const v = o[k] || [0, 0, 0];
    const a = add[k];
    o[k] = [v[0] + a[0] * w, v[1] + a[1] * w, v[2] + a[2] * w];
  }
  return o;
}

const ZERO = [0, 0, 0];

// Sample a keyframed clip at frame f. Each key's `ease` shapes the segment
// that ENDS at that key.
export function sampleClip(clip, f) {
  const keys = clip.keys;
  if (f <= keys[0].f) return keys[0].pose;
  for (let i = 1; i < keys.length; i++) {
    const k1 = keys[i];
    if (f <= k1.f) {
      const k0 = keys[i - 1];
      const t = (f - k0.f) / Math.max(1e-6, k1.f - k0.f);
      const e = EASE[k1.ease || 'inout'](t);
      return mixPose(k0.pose, k1.pose, e);
    }
  }
  return keys[keys.length - 1].pose;
}
