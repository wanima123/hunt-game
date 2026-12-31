// Monster animation data: a non-allocating pose buffer, key poses, clips and
// attack frame data. Poses are additive offsets on the rest skeleton
// ({joint:[rx,ry,rz], 'body@p':[x,y,z], footL/footR:[x,y,z] IK target offsets}).
import { EASE } from '../core/mathx.js';

// ---------------- Pose buffer (no per-frame allocation) ----------------
export class PoseBuf {
  constructor(names) {
    this.names = names;
    this.pose = {};
    for (const n of names) this.pose[n] = [0, 0, 0];
  }
  zero() { for (const n of this.names) { const a = this.pose[n]; a[0] = a[1] = a[2] = 0; } return this; }
  copy(o) { for (const n of this.names) { const a = this.pose[n], b = o.pose[n]; a[0] = b[0]; a[1] = b[1]; a[2] = b[2]; } return this; }
  add(p, w = 1) {
    if (w === 0) return this;
    for (const k in p) { const a = this.pose[k]; if (!a) continue; const v = p[k]; a[0] += v[0] * w; a[1] += v[1] * w; a[2] += v[2] * w; }
    return this;
  }
  add3(k, x, y, z) { const a = this.pose[k]; a[0] += x; a[1] += y; a[2] += z; }
  // this = lerp(from, this, t)
  mixFrom(from, t) {
    for (const n of this.names) { const a = this.pose[n], b = from.pose[n]; a[0] = b[0] + (a[0] - b[0]) * t; a[1] = b[1] + (a[1] - b[1]) * t; a[2] = b[2] + (a[2] - b[2]) * t; }
    return this;
  }
  addClip(clip, f, w = 1) {
    const keys = clip.keys;
    if (f <= keys[0].f) return this.add(keys[0].pose, w);
    for (let i = 1; i < keys.length; i++) {
      const k1 = keys[i];
      if (f <= k1.f) {
        const k0 = keys[i - 1];
        const e = EASE[k1.ease || 'inout']((f - k0.f) / Math.max(1e-6, k1.f - k0.f));
        this.add(k0.pose, w * (1 - e));
        return this.add(k1.pose, w * e);
      }
    }
    return this.add(keys[keys.length - 1].pose, w);
  }
}

// ---------------- Pose helpers ----------------
const swapLR = (k) => k.replace(/^(th|sh|mt|ft|wing|foot)([LR])/, (m, a, s) => a + (s === 'L' ? 'R' : 'L'));
// Mirror a pose across the monster's mid-plane (left <-> right).
export function mirror(p) {
  const o = {};
  for (const k in p) {
    const v = p[k];
    if (k.endsWith('@p') || k.startsWith('foot')) o[swapLR(k)] = [-v[0], v[1], v[2]];
    else o[swapLR(k)] = [v[0], -v[1], -v[2]];
  }
  return o;
}
export const scale = (p, s) => { const o = {}; for (const k in p) o[k] = p[k].map((x) => x * s); return o; };
export const merge = (...ps) => { const o = {}; for (const p of ps) for (const k in p) { const v = p[k]; o[k] = o[k] ? o[k].map((x, i) => x + v[i]) : v.slice(); } return o; };
// Wing pose given for the LEFT wing; right wing is mirrored.
const W = ({ sh = [0, 0, 0], el = [0, 0, 0], wr = [0, 0, 0], f1 = [0, 0, 0], f2 = [0, 0, 0], f3 = [0, 0, 0] }) => {
  const L = { wingL: sh, wingLe: el, wingLw: wr, wingLf1: f1, wingLf2: f2, wingLf3: f3 };
  return merge(L, mirror(L));
};
// tail(lift, side): lift>0 raises the tail (tapered so it doesn't curl), side>0 swings the tip to the monster's right.
const LIFT_K = [1, 0.75, 0.5, 0.3, 0.15, 0.05];
const tail = (rx, ry, k = [1, 1, 1, 1, 1, 1]) => { const o = {}; for (let i = 0; i < 6; i++) o['tail' + i] = [rx * LIFT_K[i] * Math.sign(k[i]) * Math.min(1, Math.abs(k[i]) + 0.5), ry * k[i], 0]; return o; };
const k = (f, pose, ease) => ({ f, pose, ease });
const REST = {};

// Wings: spread for display, half for balance.
export const WING_SPREAD = W({ sh: [-0.1, -1.1, 0.12], el: [0, 2.35, 0.05], wr: [0, -2.3, 0], f1: [0, -0.6, 0.2], f2: [0, -0.1, 0.1], f3: [0, 0.4, 0.05] });
export const WING_HALF = W({ sh: [0, -0.55, 0.45], el: [0, 1.0, 0.05], wr: [0, -1.0, 0], f1: [0, -0.25, 0.1], f2: [0, -0.04, 0.06], f3: [0, 0.2, 0] });
const WING_TUCK = W({ sh: [0, 0.08, -0.1] });

// ---------------- Key poses ----------------
const BITE_ANT = { body: [-0.05, 0, 0], neck0: [-0.14, 0, 0], head: [-0.1, 0, 0], jaw: [0.15, 0, 0] };
const BITE_WIND = merge({ body: [-0.15, 0, 0], 'body@p': [0, 0.1, -0.45], neck0: [-0.45, 0, 0], neck1: [-0.3, 0, 0], head: [-0.08, 0, 0], jaw: [0.8, 0, 0] }, tail(-0.08, 0), scale(WING_HALF, 0.25));
const BITE_HIT = merge({ body: [0.1, 0, 0], 'body@p': [0, -0.22, 0.55], neck0: [0.03, 0, 0], neck1: [0.08, 0, 0], head: [-0.04, 0, 0], jaw: [0.04, 0, 0] }, tail(0.08, 0));
const BITE_OVER = merge({ body: [0.13, 0, 0], 'body@p': [0, -0.28, 0.7], neck0: [0.07, 0, 0], neck1: [0.1, 0, 0], head: [-0.02, 0, 0], jaw: [0, 0, 0] }, tail(0.12, 0, [1, 1, 0.5, -0.5, -1, -1]));
const SETTLE = { body: [-0.04, 0, 0], neck0: [-0.1, 0, 0], head: [-0.06, 0, 0], 'body@p': [0, 0.04, 0] };

const SPIN_WIND = merge({ body: [0.1, -0.35, 0], 'body@p': [0, -0.45, 0], neck0: [0.15, -0.35, 0], neck1: [0, -0.2, 0], head: [0, -0.25, 0], jaw: [0.2, 0, 0] }, tail(0.04, 0.32), scale(WING_HALF, 0.3));
const SPIN_ACT = merge({ body: [0.05, 0.22, 0.1], 'body@p': [0, -0.3, 0], neck0: [0.12, 0.25, 0], head: [0, 0.15, 0] }, tail(-0.07, -0.22), scale(WING_HALF, 0.55));
const SPIN_OVER = merge({ body: [0.08, 0.32, 0.06], 'body@p': [0, -0.25, 0], neck0: [0.15, 0.3, 0], head: [0, 0.2, 0] }, tail(0, -0.42), scale(WING_HALF, 0.3));

const SWEEP_ANT = merge({ neck0: [0, -0.3, 0], neck1: [0, -0.2, 0], head: [0, -0.3, 0.1] }, tail(0, -0.18));
const SWEEP_WIND = merge({ body: [0.08, -0.15, 0.06], 'body@p': [0, -0.35, 0], neck0: [0.05, -0.4, 0], neck1: [0, -0.25, 0], head: [0, -0.3, 0.15], jaw: [0.25, 0, 0] }, tail(-0.06, -0.34), scale(WING_HALF, 0.2));
const SWEEP_ACT = merge({ body: [0.05, 0.05, -0.08], 'body@p': [0, -0.2, 0], neck0: [0.05, -0.1, 0], head: [0, -0.1, 0] }, tail(-0.07, -0.08));
const SWEEP_FOLLOW = merge({ body: [0.05, 0.2, -0.05], 'body@p': [0, -0.22, 0], neck0: [0.1, 0.2, 0], head: [0, 0.15, 0] }, tail(0.02, 0.48), scale(WING_HALF, 0.3));

const SCRAPE = { body: [0.2, 0, 0], 'body@p': [0, -0.28, -0.2], neck0: [0.3, 0, 0], neck1: [0.1, 0, 0], head: [0.15, 0, 0], footR: [0, 0.35, -0.35] };
const SCRAPE2 = { body: [0.22, 0, 0], 'body@p': [0, -0.3, -0.25], neck0: [0.32, 0, 0], neck1: [0.1, 0, 0], head: [0.18, 0, 0], footR: [0, 0.05, -0.6] };
const CHARGE_WIND = merge({ body: [0.28, 0, 0], 'body@p': [0, -0.42, -0.35], neck0: [0.3, 0, 0], neck1: [0.15, 0, 0], head: [0.22, 0, 0], jaw: [0.3, 0, 0] }, tail(-0.05, 0), scale(WING_HALF, 0.3));
const CHARGE_RUN = merge({ body: [0.3, 0, 0], 'body@p': [0, -0.25, 0.1], neck0: [0.3, 0, 0], neck1: [0.08, 0, 0], head: [0.14, 0, 0], jaw: [0.35, 0, 0] }, tail(-0.1, 0), scale(WING_HALF, 0.7));
const SKID = merge({ body: [-0.18, 0, 0], 'body@p': [0, -0.35, -0.5], neck0: [-0.2, 0, 0], head: [-0.1, 0, 0], jaw: [0.2, 0, 0], footL: [0, 0, 0.3], footR: [0, 0, 0.3] }, tail(-0.15, 0), scale(WING_HALF, 0.8));

// Hip check toward the monster's LEFT (+X); mirrored for the right.
const HIP_ANT = merge({ body: [0, 0, 0.12], 'body@p': [-0.15, -0.1, 0], neck0: [0, 0.25, 0], head: [0, 0.2, 0] }, tail(0, 0.1));
const HIP_WIND = merge({ body: [0.05, -0.1, 0.28], 'body@p': [-0.4, -0.25, 0], neck0: [0.05, 0.4, 0], neck1: [0, 0.2, 0], head: [0, 0.2, -0.1], footL: [0, 0.3, 0] }, tail(0, 0.3), W({ sh: [0, -0.2, 0.15] }));
const HIP_HIT = merge({ body: [0.05, 0.08, -0.36], 'body@p': [0.5, -0.28, 0], neck0: [0.05, -0.25, 0], neck1: [0, -0.1, 0], head: [0, -0.15, 0.1] }, tail(0, -0.32));
const HIP_OVER = merge({ body: [0.08, 0.1, -0.44], 'body@p': [0.62, -0.32, 0], neck0: [0.1, -0.3, 0], head: [0, -0.2, 0.15] }, tail(0, -0.42), W({ sh: [0, -0.15, 0.2] }));

const FB_CROUCH = { body: [0.12, 0, 0], 'body@p': [0, -0.4, 0], neck0: [0.12, 0, 0], head: [0.05, 0, 0] };
const FB_HOP = merge({ body: [-0.18, 0, 0], 'body@p': [0, 0.05, 0], neck0: [-0.15, 0, 0], head: [-0.05, 0, 0] }, scale(WING_HALF, 0.9), tail(0.1, 0));
const FB_LAND = merge({ body: [0.14, 0, 0], 'body@p': [0, -0.38, 0.1], neck0: [0.15, 0, 0], head: [0.05, 0, 0] }, scale(WING_HALF, 0.5));
const FB_REAR = merge({ body: [-0.26, 0, 0], 'body@p': [0, 0.22, -0.35], neck0: [-0.36, 0, 0], neck1: [-0.08, 0, 0], head: [0.12, 0, 0], jaw: [0.38, 0, 0] }, scale(WING_HALF, 0.7), tail(-0.1, 0));
const FB_SPIT = merge({ body: [0.2, 0, 0], 'body@p': [0, -0.15, 0.35], neck0: [0.32, 0, 0], neck1: [0.2, 0, 0], head: [0.1, 0, 0], jaw: [0.95, 0, 0] }, scale(WING_HALF, 0.9), tail(0.1, 0));
const FB_RECOIL = merge({ body: [-0.1, 0, 0], 'body@p': [0, -0.05, -0.15], neck0: [-0.22, 0, 0], neck1: [-0.1, 0, 0], head: [-0.28, 0, 0], jaw: [0.5, 0, 0] }, scale(WING_HALF, 0.6));

const PO_ANT = { body: [0.1, 0, 0], 'body@p': [0, -0.2, 0], neck0: [0.15, 0, 0], head: [0.1, 0, 0] };
const PO_CROUCH = merge({ body: [0.25, 0, 0], 'body@p': [0, -0.62, -0.2], neck0: [0.22, 0, 0], neck1: [0.05, 0, 0], head: [0.12, 0, 0], jaw: [0.2, 0, 0] }, scale(WING_HALF, 0.8), tail(0.18, 0));
const PO_LAUNCH = merge({ body: [-0.35, 0, 0], 'body@p': [0, 0.15, 0.2], neck0: [-0.3, 0, 0], neck1: [-0.1, 0, 0], head: [-0.1, 0, 0], jaw: [0.4, 0, 0] }, WING_SPREAD, tail(-0.18, 0));
const PO_AIR = merge({ body: [0.02, 0, 0], neck0: [-0.05, 0, 0], head: [0.05, 0, 0], jaw: [0.6, 0, 0], footL: [0, 0.3, 0.4], footR: [0, 0.3, 0.4] }, WING_SPREAD, tail(0.05, 0));
const PO_DROP = merge({ body: [0.25, 0, 0], neck0: [0.2, 0, 0], head: [0.1, 0, 0], jaw: [0.35, 0, 0], footL: [0, 0.1, 0.5], footR: [0, 0.1, 0.5] }, W({ sh: [0, -1.0, 1.1], el: [0, 1.9, 0], wr: [0, -1.9, 0], f1: [0, -0.4, 0.2], f3: [0, 0.3, 0] }));
const PO_LAND = merge({ body: [0.35, 0, 0], 'body@p': [0, -0.75, 0.25], neck0: [0.38, 0, 0], neck1: [0.1, 0, 0], head: [0.2, 0, 0], jaw: [0.05, 0, 0] }, W({ sh: [0, -0.9, -0.1], el: [0, 1.6, 0], wr: [0, -1.6, 0], f1: [0, -0.3, -0.1] }), tail(-0.06, 0));
const PO_REC = merge({ body: [0.15, 0, 0], 'body@p': [0, -0.45, 0.15], neck0: [0.12, 0, 0], head: [0.05, 0, 0] }, scale(WING_HALF, 0.4));

const ROAR_ANT = merge({ body: [0.15, 0, 0], 'body@p': [0, -0.3, 0], neck0: [0.25, 0, 0], neck1: [0.1, 0, 0], head: [0.2, 0, 0] }, scale(WING_HALF, 0.3));
const ROAR = merge({ body: [-0.3, 0, 0], 'body@p': [0, 0.3, -0.45], neck0: [-0.42, 0, 0], neck1: [-0.08, 0, 0], head: [0.12, 0, 0], jaw: [1.0, 0, 0] }, WING_SPREAD, tail(-0.15, 0));

const FLINCH = merge({ body: [-0.25, 0, 0.18], 'body@p': [0, -0.1, -0.5], neck0: [-0.45, 0.4, 0], neck1: [-0.3, 0.3, 0], head: [-0.35, 0.35, 0.3], jaw: [0.55, 0, 0] }, scale(WING_HALF, 0.5), tail(0, 0.15));
const FLINCH2 = merge({ body: [-0.1, 0, 0.05], 'body@p': [0, -0.15, -0.3], neck0: [-0.15, -0.25, 0], neck1: [-0.1, -0.2, 0], head: [-0.1, -0.3, -0.2], jaw: [0.3, 0, 0] }, tail(0, -0.1));

// Topple (leg flinch): falls on its right side, struggles, gets up. IK off.
const LEGS_SPLAY = { thL: [-0.6, 0, 0.3], shL: [-0.4, 0, 0], mtL: [0.5, 0, 0], thR: [0.3, 0, 0.1], shR: [-0.6, 0, 0], mtR: [0.6, 0, 0] };
const TOP_STUMBLE = merge({ body: [0.1, 0, 0.35], 'body@p': [0, -0.4, 0], neck0: [-0.2, -0.3, 0], head: [-0.2, -0.3, 0], jaw: [0.5, 0, 0], thR: [0.4, 0, 0], shR: [-0.5, 0, 0] }, scale(WING_HALF, 0.6));
const TOP_DOWN = merge({ body: [0, 0, 1.42], 'body@p': [0.1, -1.5, 0], neck0: [0.15, 0.25, -0.2], neck1: [0.1, 0.2, -0.1], head: [-0.2, 0.3, -0.2], jaw: [0.45, 0, 0] }, LEGS_SPLAY, { wingL: [0, 0.1, -0.25], wingLe: [0, 0.3, 0], wingR: [0, 0.5, 0.4], wingRe: [0, -1.0, 0] }, tail(0.05, 0.15));
const TOP_BOUNCE = merge(TOP_DOWN, { body: [0, 0, -0.12], 'body@p': [0, 0.2, 0] });
const TOP_UP = merge({ body: [0.15, 0, 0.1], 'body@p': [0, -0.6, 0], neck0: [0.2, 0, 0], head: [0.1, 0, 0] }, scale(WING_HALF, 0.8));

const DEAD_HIT = merge({ body: [-0.28, 0, 0.12], 'body@p': [0, 0.05, -0.45], neck0: [-0.45, 0.2, 0], neck1: [-0.3, 0.1, 0], head: [-0.35, 0.1, 0.1], jaw: [0.75, 0, 0] }, scale(WING_HALF, 0.8), tail(-0.1, 0));
const DEAD_STAG = merge({ body: [0.18, 0, -0.12], 'body@p': [0.1, -0.5, -0.2], neck0: [0.25, -0.15, 0], neck1: [0.15, 0, 0], head: [0.25, 0, -0.1], jaw: [0.4, 0, 0] }, scale(WING_HALF, 0.4), tail(0.1, 0.05));
const DEAD_DOWN = merge({ body: [0.05, 0, 1.45], 'body@p': [0.2, -1.55, 0], neck0: [0.3, 0.35, -0.25], neck1: [0.15, 0.3, -0.1], head: [0.12, 0.3, -0.25], jaw: [0.55, 0, 0] }, LEGS_SPLAY, { wingL: [0, 0.1, -0.3], wingLe: [0, 0.3, 0], wingLw: [0, -0.2, 0], wingLf1: [0, 0, -0.2], wingLf2: [0, 0, -0.2], wingLf3: [0, 0, -0.2], wingR: [0, 0.6, 0.5], wingRe: [0, -1.3, 0], wingRw: [0, 1.0, 0] }, tail(0.08, 0.2));
const DEAD_BOUNCE = merge(DEAD_DOWN, { body: [0, 0, -0.13], 'body@p': [0, 0.22, 0], neck0: [-0.15, 0, 0], head: [-0.1, 0, 0] });
const DEAD_BREATH = merge(DEAD_DOWN, { neck0: [-0.12, 0, 0], head: [-0.12, 0, 0], jaw: [-0.2, 0, 0] });

// Sleep: lying on the belly in the nest, legs folded (IK off), chin on the ground, tail curled.
const LEGS_FOLD = { thL: [-0.85, 0, 0.1], shL: [1.05, 0, 0], mtL: [-0.5, 0, 0], ftL: [0.3, 0, 0], thR: [-0.85, 0, -0.1], shR: [1.05, 0, 0], mtR: [-0.5, 0, 0], ftR: [0.3, 0, 0] };
const LIE_CROUCH = merge({ body: [0.15, 0, 0], 'body@p': [0, -0.7, 0], neck0: [0.3, 0, 0], head: [0.05, 0, 0] }, scale(LEGS_FOLD, 0.5), scale(WING_HALF, 0.3));
export const SLEEP = merge({ body: [0.04, 0, 0.03], 'body@p': [0, -1.45, 0.1], neck0: [0.22, 0.25, 0], neck1: [0.12, 0.2, 0], head: [-0.3, 0.2, 0.1], jaw: [0, 0, 0] }, LEGS_FOLD, W({ sh: [0, 0.06, -0.08] }), tail(-0.05, -0.28, [0.5, 1, 1, 1, 1, 1]));

// ---------------- Clips ----------------
const charge = (w, first = REST) => ({
  len: w + 104,
  keys: [k(0, first), k(Math.round(w * 0.35), SCRAPE, 'out'), k(Math.round(w * 0.6), SCRAPE2, 'inout'), k(w, CHARGE_WIND, 'out'), k(w + 8, CHARGE_RUN, 'out'), k(w + 66, CHARGE_RUN), k(w + 80, SKID, 'out'), k(w + 104, REST, 'inout')],
});

export const CLIPS = {
  bite: { len: 74, keys: [k(0, REST), k(8, BITE_ANT, 'out'), k(24, BITE_WIND, 'out'), k(30, BITE_HIT, 'in3'), k(35, BITE_OVER, 'out'), k(46, scale(BITE_OVER, 0.85)), k(62, SETTLE, 'inout'), k(74, REST, 'inout')] },
  bite2: { len: 116, keys: [k(0, REST), k(8, BITE_ANT, 'out'), k(24, BITE_WIND, 'out'), k(30, BITE_HIT, 'in3'), k(35, BITE_OVER, 'out'), k(44, scale(BITE_OVER, 0.85)), k(64, BITE_WIND, 'out'), k(70, BITE_HIT, 'in3'), k(75, BITE_OVER, 'out'), k(88, scale(BITE_OVER, 0.85)), k(104, SETTLE, 'inout'), k(116, REST, 'inout')] },
  spin: { len: 104, keys: [k(0, REST), k(30, SPIN_WIND, 'out'), k(36, SPIN_ACT, 'in'), k(60, SPIN_ACT), k(70, SPIN_OVER, 'out'), k(86, scale(SPIN_OVER, 0.2), 'inout'), k(104, REST, 'inout')] },
  sweep: { len: 84, keys: [k(0, REST), k(8, SWEEP_ANT, 'out'), k(24, SWEEP_WIND, 'out'), k(32, SWEEP_ACT, 'in'), k(44, SWEEP_FOLLOW, 'out'), k(60, scale(SWEEP_FOLLOW, 0.3), 'inout'), k(84, REST, 'inout')] },
  charge: charge(32),
  charge2: charge(26, SKID),
  hip: { len: 86, keys: [k(0, REST), k(10, HIP_ANT, 'out'), k(26, HIP_WIND, 'out'), k(34, HIP_HIT, 'in3'), k(40, HIP_OVER, 'out'), k(52, scale(HIP_OVER, 0.8)), k(68, scale(HIP_ANT, -0.4), 'inout'), k(86, REST, 'inout')] },
  fireball: { len: 128, keys: [k(0, REST), k(7, FB_CROUCH, 'out'), k(14, FB_HOP, 'out'), k(22, FB_HOP), k(27, FB_LAND, 'out'), k(50, FB_REAR, 'out'), k(56, merge(FB_REAR, { neck0: [-0.04, 0, 0] })), k(60, FB_SPIT, 'in3'), k(70, FB_RECOIL, 'out'), k(92, scale(FB_RECOIL, 0.3), 'inout'), k(128, REST, 'inout')] },
  pounce: { len: 126, keys: [k(0, REST), k(10, PO_ANT, 'out'), k(28, PO_CROUCH, 'out'), k(32, PO_LAUNCH, 'in3'), k(46, PO_AIR, 'out'), k(58, PO_DROP, 'inout'), k(64, PO_LAND, 'out3'), k(76, merge(PO_LAND, { 'body@p': [0, 0.2, 0], body: [-0.1, 0, 0] }), 'out'), k(98, PO_REC, 'inout'), k(126, REST, 'inout')] },
  roar: { len: 124, keys: [k(0, REST), k(14, ROAR_ANT, 'out'), k(30, ROAR, 'back'), k(96, ROAR), k(110, scale(ROAR, 0.2), 'inout'), k(124, REST, 'inout')] },
  flinch: { len: 72, keys: [k(0, REST), k(6, FLINCH, 'out'), k(26, scale(FLINCH, 0.85)), k(44, FLINCH2, 'inout'), k(72, REST, 'inout')] },
  topple: { len: 176, keys: [k(0, REST), k(12, TOP_STUMBLE, 'out'), k(30, TOP_DOWN, 'in'), k(36, TOP_BOUNCE, 'out'), k(44, TOP_DOWN, 'inout'), k(128, TOP_DOWN), k(146, TOP_UP, 'inout'), k(176, REST, 'inout')] },
  lie: { len: 80, keys: [k(0, REST), k(18, merge(REST, { neck0: [0.25, 0, 0], head: [0.15, 0, 0] }), 'inout'), k(40, LIE_CROUCH, 'out'), k(58, merge(SLEEP, { 'body@p': [0, 0.15, 0.1] }), 'in'), k(66, merge(SLEEP, { 'body@p': [0, -0.08, 0] }), 'out'), k(80, SLEEP, 'inout')] },
  dead: { len: 170, keys: [k(0, REST), k(12, DEAD_HIT, 'out'), k(40, DEAD_STAG, 'inout'), k(68, DEAD_DOWN, 'in'), k(76, DEAD_BOUNCE, 'out'), k(88, DEAD_DOWN, 'inout'), k(120, DEAD_BREATH, 'inout'), k(150, DEAD_DOWN, 'inout'), k(170, DEAD_DOWN)] },
};
// Mirrored variants (sides / spin direction).
for (const n of ['spin', 'sweep', 'hip', 'flinch']) CLIPS[n + '_m'] = { len: CLIPS[n].len, keys: CLIPS[n].keys.map((kk) => ({ ...kk, pose: mirror(kk.pose) })) };

// ---------------- Attack frame data ----------------
// hits: windows {f:[start,end], dmg, kind, s:[[joint|'root', radius, [x,y,z], [f0,f1]?, 'ground'?]]} ('ground': only hits a grounded player) - each window gets its own hit id.
// root: [[start, end, forwardMetres|'auto', sideMetres]] root motion ('auto' = lunge to the player's distance). tell: [start, end] eye-glow ramp; `tell` event at start.
const TAIL_HITS = [['tail2', 0.95, [0, 0, -0.5]], ['tail3', 0.9, [0, 0, -0.5]], ['tail4', 0.9, [0, 0, -0.5]], ['tail5', 1.15, [0, 0, -1.4]]];
export const ATTACKS = {
  bite: { clip: 'bite', tell: [0, 26], hits: [{ f: [28, 35], dmg: 22, kind: 'flinch', s: [['head', 1.1, [0, -0.1, 1.0]], ['jaw', 0.8, [0, 0, 1.2]]] }], root: [[24, 33, 'auto', 0]], fake: [22, 18] },
  bite2: { clip: 'bite2', tell: [0, 26], hits: [{ f: [28, 35], dmg: 18, kind: 'flinch', s: [['head', 1.1, [0, -0.1, 1.0]], ['jaw', 0.8, [0, 0, 1.2]]] }, { f: [68, 75], dmg: 24, kind: 'flinch', s: [['head', 1.15, [0, -0.1, 1.0]], ['jaw', 0.85, [0, 0, 1.2]]] }], root: [[24, 32, 'auto', 0], [64, 73, 'auto', 0]], turn: [[40, 64, 0.06]] },
  spin: { clip: 'spin', tell: [0, 32], hits: [{ f: [33, 60], dmg: 28, kind: 'down', s: TAIL_HITS }], spin: [34, 62] },
  sweep: { clip: 'sweep', tell: [0, 24], hits: [{ f: [26, 42], dmg: 20, kind: 'flinch', s: TAIL_HITS }], sweep: true },
  charge: { clip: 'charge', tell: [0, 32], hits: [{ f: [40, 100], dmg: 34, kind: 'down', s: [['body', 1.9, [0, 0, 1.0]], ['head', 1.25, [0, 0, 0.8]]] }], run: [38, 98], turnWind: 0.045 },
  charge2: { clip: 'charge2', tell: [0, 26], hits: [{ f: [34, 94], dmg: 30, kind: 'down', s: [['body', 1.9, [0, 0, 1.0]], ['head', 1.25, [0, 0, 0.8]]] }], run: [32, 92], turnWind: 0.13 },
  hip: { clip: 'hip', tell: [0, 26], hits: [{ f: [29, 41], dmg: 26, kind: 'down', s: [['body', 1.55, [1.0, -0.1, 0.4]], ['body', 1.3, [0.9, -0.2, -0.9]]] }], root: [[6, 24, 0, -0.45], [26, 37, 0.3, 2.6]], sided: true },
  fireball: { clip: 'fireball', tell: [0, 56], root: [[8, 23, -3.6, 0]], hop: [8, 23, 0.7], turn: [[26, 54, 0.05]], fireAt: 58, ember: [26, 58] },
  pounce: { clip: 'pounce', tell: [0, 30], hits: [{ f: [58, 68], dmg: 32, kind: 'down', s: [['body', 1.7, [0, -0.4, 0.6], [58, 63]], ['root', 3.4, [0, -2.4, 1.2], [63, 68], 'ground']] }], leap: [31, 63], turn: [[0, 26, 0.06]] },
  roar: { clip: 'roar', tell: [0, 30], roarAt: 30 },
};
export const FIRE_HIT = { dmg: 24, kind: 'down', fireball: true };

// Part definitions: hurt spheres [joint, radius, offset] + hitzone value.
export const PARTS = {
  head: { zone: 0.78, spheres: [['head', 0.8, [0, 0.12, 0.7]], ['jaw', 0.55, [0, -0.15, 0.9]]], breakAt: 690 },
  neck: { zone: 0.48, spheres: [['neck1', 0.68, [0, 0, 0.45]], ['neck0', 0.8, [0, 0, 0.45]]] },
  body: { zone: 0.4, spheres: [['body', 1.35, [0, 0.15, 1.1]], ['body', 1.3, [0, 0.05, -0.75]]] },
  leg: { zone: 0.46, spheres: [['thR', 0.72, [0, -0.45, 0]], ['thL', 0.72, [0, -0.45, 0]], ['shR', 0.42, [0, -0.45, 0]], ['shL', 0.42, [0, -0.45, 0]]] },
  tail: { zone: 0.6, spheres: [['tail1', 0.62, [0, 0, -0.55]], ['tail2', 0.52, [0, 0, -0.55]], ['tail3', 0.45, [0, 0, -0.5]], ['tail4', 0.38, [0, 0, -0.5]], ['tail5', 0.6, [0, 0, -1.5]]], cutAt: 830 },
};
