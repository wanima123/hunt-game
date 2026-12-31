// Sword & Shield ("片手剣"): fast, mobile, cancel-friendly. Guard with the shield.
//
// Input (works with the existing buttons):
//   斬 attack tap   : slash1 → slash2 → slash3 → spin (round slash finisher)
//   斬 hold (≥14f) during slash2/slash3/spin/bash/rising : leaping slash finisher
//   薙 wide tap     : shield bash → rising slash → bash ... (branches from any combo step)
//   薙 hold (≥13f) while not attacking (or after a move's recovery) : raise the shield (guard)
//   optional input action 'guard' (held) : guard immediately
//   避 roll during recovery : roll; with no stick / stick pulled back : backstep (→ 斬 = leaping slash)
//   薬 item : quick drink (weapon stays drawn, can walk, roll-cancel after the gulp)
import * as THREE from 'three';
import { sampleClip, addPose } from '../../core/rig.js';
import { approachAngle, angleDiff } from '../../core/mathx.js';
import { k, commonClips, tinted } from './common.js';
import { Parts, G, makeMats } from '../body.js';

const HOLD = 14; // frames 斬 must be held for the leaping finisher
const GUARD_HOLD = 13; // frames 薙 must be held to raise the shield (a release before that = bash)
const GUARD_ARC = (70 * Math.PI) / 180;

// ---------------------------------------------------------------------------
// Poses (generated with an FK solver from hand/blade/shield targets, then hand-tuned).
// Right arm: uaR/faR/hR. Shield is strapped to the left forearm's outer side.
// ---------------------------------------------------------------------------
const P = {};
P.IDLE = { hips: [0, -0.25, 0], spine: [0.08, 0.05, 0], chest: [0.05, 0.05, 0], neck: [-0.06, 0.13, 0], head: [-0.04, 0, 0], uaR: [-0.28, 0, -0.18], faR: [-1.05, 0, 0], hR: [1.33, -0.05, 0.17], uaL: [-0.36, -0.96, 0.25], faL: [-1.84, 0.43, 0], hL: [0, 0, 0], thR: [0.22, 0, 0.08], shR: [0.28, 0, 0], ftR: [-0.12, 0, 0], thL: [-0.32, 0, -0.06], shL: [0.3, 0, 0], ftL: [0.04, 0, 0], 'hips@p': [0, -0.05, 0] };
P.GUARD = { hips: [0, -0.3, 0], spine: [0.22, 0, 0], chest: [0.1, 0.05, 0], neck: [-0.16, 0.21, 0], head: [-0.1, 0, 0], uaR: [0.64, -0.16, -0.21], faR: [-2.28, 0, 0], hR: [1.03, 0.21, 0.29], uaL: [-1.17, -0.99, -0.1], faL: [-1.72, 0.61, 0], hL: [0, 0, 0], thR: [0.35, 0, 0.12], shR: [0.6, 0, 0], ftR: [-0.25, 0, 0], thL: [-0.55, 0, -0.1], shL: [0.75, 0, 0], ftL: [-0.2, 0, 0], 'hips@p': [0, -0.14, 0] };
P.W1 = { hips: [0, -0.35, 0], spine: [-0.05, -0.15, 0.05], chest: [-0.1, -0.2, 0], neck: [0.08, 0.6, 0], uaR: [-1.68, -1.03, 0.62], faR: [-0.77, 0, 0], hR: [1.12, 0.46, 0.68], uaL: [0.27, -0.35, 0.5], faL: [-1.88, 0.53, 0], hL: [0, 0, 0], thR: [0.22, 0, 0.08], shR: [0.28, 0, 0], ftR: [-0.12, 0, 0], thL: [-0.32, 0, -0.06], shL: [0.3, 0, 0], ftL: [0.04, 0, 0], 'hips@p': [0, -0.06, -0.03] };
P.H1 = { hips: [0, 0.05, 0], spine: [0.2, 0.2, 0], chest: [0.15, 0.3, -0.05], neck: [-0.17, -0.47, 0], head: [-0.05, 0, 0], uaR: [-1.56, -1.6, 0.9], faR: [-0.05, 0, 0], hR: [1.4, -0.62, -0.9], uaL: [0.32, -0.92, 0.44], faL: [-2.52, -0.04, 0], hL: [0, 0, 0], thR: [0.35, 0, 0.08], shR: [0.45, 0, 0], ftR: [-0.1, 0, 0], thL: [-0.6, 0, -0.06], shL: [0.6, 0, 0], ftL: [0.1, 0, 0], 'hips@p': [0, -0.14, 0.08] };
P.F1 = { hips: [0, 0.15, 0], spine: [0.32, 0.3, 0], chest: [0.2, 0.35, -0.05], neck: [-0.26, -0.68, 0], uaR: [-0.51, -0.22, 0.9], faR: [-0.78, 0, 0], hR: [1.4, -0.38, 0.08], uaL: [0.73, -0.64, 0.82], faL: [-2.25, 0.02, 0], hL: [0, 0, 0], thR: [0.4, 0, 0.08], shR: [0.5, 0, 0], ftR: [-0.12, 0, 0], thL: [-0.65, 0, -0.06], shL: [0.65, 0, 0], ftL: [0.1, 0, 0], 'hips@p': [0, -0.17, 0.1] };
P.W2 = { hips: [0, 0.2, 0], spine: [0.15, 0.35, 0], chest: [0.1, 0.4, 0], neck: [-0.12, -0.81, 0], uaR: [-1.66, 0.26, 0.88], faR: [0.05, 0, 0], hR: [1.4, 0.26, 0.9], uaL: [0.26, -0.69, 0.27], faL: [-1.77, 0.07, 0], hL: [0, 0, 0], thR: [0.35, 0, 0.08], shR: [0.45, 0, 0], ftR: [-0.1, 0, 0], thL: [-0.6, 0, -0.06], shL: [0.6, 0, 0], ftL: [0.1, 0, 0], 'hips@p': [0, -0.15, 0.08] };
P.H2 = { hips: [0, -0.15, 0], spine: [0.15, -0.25, 0], chest: [0.1, -0.35, 0], neck: [-0.12, 0.64, 0], uaR: [-1.78, -0.68, 0.9], faR: [-0.02, 0, 0], hR: [1.16, -0.48, 0.48], uaL: [0.98, -0.07, -0.31], faL: [-2.25, -0.34, 0], hL: [0, 0, 0], thR: [-0.35, 0, 0.1], shR: [0.5, 0, 0], ftR: [0, 0, 0], thL: [0.15, 0, -0.06], shL: [0.35, 0, 0], ftL: [0, 0, 0], 'hips@p': [0, -0.13, 0.06] };
P.F2 = { hips: [0, -0.3, 0], spine: [0.12, -0.4, 0], chest: [0.08, -0.5, 0], neck: [-0.1, 1.02, 0], uaR: [-1.8, -1.27, 0.9], faR: [-0.04, 0, 0], hR: [0.84, 0.03, 0.17], uaL: [1, 0, -0.03], faL: [-2.6, -0.17, 0], hL: [0, 0, 0], thR: [-0.35, 0, 0.1], shR: [0.5, 0, 0], ftR: [0, 0, 0], thL: [0.15, 0, -0.06], shL: [0.35, 0, 0], ftL: [0, 0, 0], 'hips@p': [0, -0.13, 0.06] };
P.W3 = { hips: [0, -0.35, 0], spine: [0.25, -0.35, 0], chest: [0.15, -0.4, 0], neck: [-0.2, 0.94, 0], uaR: [-0.03, -0.98, 0.8], faR: [-1.21, 0, 0], hR: [1.34, -0.47, 0.9], uaL: [0.81, -0.2, 0.15], faL: [-2.6, -0.39, 0], hL: [0, 0, 0], thR: [0.3, 0, 0.12], shR: [0.7, 0, 0], ftR: [-0.2, 0, 0], thL: [-0.6, 0, -0.08], shL: [0.85, 0, 0], ftL: [-0.1, 0, 0], 'hips@p': [0, -0.2, 0] };
P.H3 = { hips: [0, 0.1, 0], spine: [0.05, 0.25, 0], chest: [0, 0.35, 0], neck: [-0.02, -0.59, 0], uaR: [-1.86, 0.46, -0.12], faR: [0.05, 0, 0], hR: [1.4, -0.17, -0.9], uaL: [0.51, -0.7, 0.54], faL: [-1.74, 0.17, 0], hL: [0, 0, 0], thR: [0.4, 0, 0.08], shR: [0.4, 0, 0], ftR: [-0.1, 0, 0], thL: [-0.55, 0, -0.06], shL: [0.4, 0, 0], ftL: [0.1, 0, 0], 'hips@p': [0, -0.08, 0.1] };
P.F3 = { hips: [0, 0.25, 0], spine: [-0.1, 0.35, 0], chest: [-0.1, 0.45, 0], neck: [0.1, -0.89, 0], uaR: [-2.31, 0.21, 0.47], faR: [-0.08, 0, 0], hR: [1.4, -0.05, -0.88], uaL: [0.25, -0.84, 0.44], faL: [-1.54, 0.29, 0], hL: [0, 0, 0], thR: [0.4, 0, 0.08], shR: [0.4, 0, 0], ftR: [-0.1, 0, 0], thL: [-0.55, 0, -0.06], shL: [0.4, 0, 0], ftL: [0.1, 0, 0], 'hips@p': [0, -0.06, 0.1] };
P.WS = { hips: [0, -0.75, 0], spine: [0.25, -0.25, 0], chest: [0.1, -0.25, 0], neck: [-0.17, 1.06, 0], uaR: [-0.72, -1.05, 0.9], faR: [-1.23, 0, 0], hR: [1.4, -0.24, 0.53], uaL: [1, -0.47, -0.68], faL: [-2.6, -0.79, 0], hL: [0, 0, 0], thR: [0.25, 0, 0.25], shR: [0.6, 0, 0], ftR: [-0.2, 0, 0], thL: [-0.45, 0, -0.25], shL: [0.7, 0, 0], ftL: [-0.1, 0, 0], 'hips@p': [0, -0.2, 0] };
P.HS = { spine: [0.15, 0.15, 0], chest: [0.05, 0.1, 0], neck: [-0.1, -0.21, 0], uaR: [-1.07, 0.36, -1.8], faR: [0.05, 0, 0], hR: [1.4, 0.15, -0.82], uaL: [-0.35, -1.25, -0.28], faL: [-2.14, -0.14, 0], hL: [0, 0, 0], thR: [-0.1, 0, 0.2], shR: [0.35, 0, 0], ftR: [0, 0, 0], thL: [-0.25, 0, -0.2], shL: [0.35, 0, 0], ftL: [0, 0, 0], 'hips@p': [0, -0.12, 0.05] };
P.WB = { hips: [0, -0.4, 0], spine: [0.12, -0.3, 0], chest: [0.05, -0.3, 0], neck: [-0.08, 0.85, 0], uaR: [0.15, -0.67, 0.42], faR: [-1.86, 0, 0], hR: [0.74, -0.67, -0.82], uaL: [1, -0.45, -0.56], faL: [-2.44, -0.81, 0], hL: [0, 0, 0], thR: [0.3, 0, 0.1], shR: [0.55, 0, 0], ftR: [-0.15, 0, 0], thL: [-0.4, 0, -0.08], shL: [0.6, 0, 0], ftL: [0, 0, 0], 'hips@p': [0, -0.15, -0.04] };
P.HB = { hips: [0, 0.2, 0], spine: [0.25, 0.2, 0], chest: [0.15, 0.2, 0], neck: [-0.2, -0.51, 0], uaR: [0.84, 1.6, 0.07], faR: [-0.33, 0, 0], hR: [1.4, 0.72, -0.9], uaL: [-3.13, -0.72, -0.88], faL: [-1.21, 1.49, 0], hL: [0, 0, 0], thR: [0.45, 0, 0.08], shR: [0.5, 0, 0], ftR: [-0.2, 0, 0], thL: [-0.85, 0, -0.06], shL: [0.8, 0, 0], ftL: [0.15, 0, 0], 'hips@p': [0, -0.16, 0.16] };
P.WR = { hips: [0, -0.25, 0], spine: [0.35, -0.2, 0], chest: [0.2, -0.2, 0], neck: [-0.28, 0.55, 0], uaR: [-0.7, -1.51, -0.16], faR: [-0.63, 0, 0], hR: [1.4, -0.71, -0.9], uaL: [0.41, -0.76, 0.5], faL: [-2.6, -0.44, 0], hL: [0, 0, 0], thR: [0.35, 0, 0.1], shR: [0.7, 0, 0], ftR: [-0.2, 0, 0], thL: [-0.55, 0, -0.08], shL: [0.85, 0, 0], ftL: [-0.1, 0, 0], 'hips@p': [0, -0.2, 0] };
P.HR = { hips: [0, -0.05, 0], spine: [-0.05, 0, 0], chest: [-0.1, 0, 0], neck: [0.08, 0.04, 0], uaR: [-1.84, -0.01, 0.11], faR: [-0.11, 0, 0], hR: [1.4, -0.12, -0.03], uaL: [0.59, -0.34, 0.01], faL: [-1.6, -0.14, 0], hL: [0, 0, 0], thR: [0.25, 0, 0.08], shR: [0.2, 0, 0], ftR: [-0.05, 0, 0], thL: [-0.45, 0, -0.06], shL: [0.25, 0, 0], ftL: [0.05, 0, 0], 'hips@p': [0, -0.05, 0.08] };
P.FR = { hips: [0, -0.05, 0], spine: [-0.2, 0, 0], chest: [-0.2, 0.05, 0], neck: [0.2, 0, 0], uaR: [-2.19, -0.26, 0.13], faR: [-0.66, 0, 0], hR: [0.84, 0.23, -0.18], uaL: [0.65, -0.19, -0.01], faL: [-1.5, -0.08, 0], hL: [0, 0, 0], thR: [0.25, 0, 0.08], shR: [0.2, 0, 0], ftR: [-0.05, 0, 0], thL: [-0.45, 0, -0.06], shL: [0.25, 0, 0], ftL: [0.05, 0, 0], 'hips@p': [0, -0.02, 0.08] };
P.LC = { hips: [0, -0.2, 0], spine: [0.45, -0.1, 0], chest: [0.25, -0.1, 0], neck: [-0.35, 0.34, 0], uaR: [-0.35, -1.6, -0.13], faR: [-0.69, 0, 0], hR: [1.4, -0.59, 0.73], uaL: [-0.11, -0.8, 0.46], faL: [-2.6, -0.12, 0], hL: [0, 0, 0], thR: [-0.75, 0, 0.1], shR: [1.3, 0, 0], ftR: [-0.5, 0, 0], thL: [-0.95, 0, -0.1], shL: [1.35, 0, 0], ftL: [-0.4, 0, 0], 'hips@p': [0, -0.3, -0.05] };
P.LU = { spine: [-0.25, 0, 0], chest: [-0.25, 0, 0], neck: [0.25, 0, 0], uaR: [-1.74, -0.05, 0.21], faR: [-1.74, 0, 0], hR: [1.34, 0.13, -0.17], uaL: [-0.56, 0.25, 0.3], faL: [-2.57, 0.64, 0], hL: [0, 0, 0], thR: [-1, 0, 0.1], shR: [1.5, 0, 0], ftR: [0.4, 0, 0], thL: [-0.6, 0, -0.1], shL: [1, 0, 0], ftL: [0.4, 0, 0], 'hips@p': [0, 0.45, 0.05] };
P.LH = { spine: [0, 0, 0], chest: [0.05, 0, 0], neck: [-0.02, 0, 0], uaR: [-1.85, -0.63, 0.71], faR: [-0.68, 0, 0], hR: [1.4, -0.12, -0.9], uaL: [0.64, 0.46, 0.69], faL: [-2.6, 0.52, 0], hL: [0, 0, 0], thR: [-1, 0, 0.1], shR: [1.5, 0, 0], ftR: [0.4, 0, 0], thL: [-0.6, 0, -0.1], shL: [1, 0, 0], ftL: [0.4, 0, 0], 'hips@p': [0, 0.5, 0.1] };
P.LL = { spine: [0.5, 0, 0], chest: [0.3, 0, 0], neck: [-0.4, 0, 0], uaR: [-0.56, -0.36, 0.85], faR: [-1.13, 0, 0], hR: [1.4, -0.09, -0.9], uaL: [0.71, -0.19, -0.02], faL: [-2.02, -0.37, 0], hL: [0, 0, 0], thR: [0.25, 0, 0.1], shR: [1.4, 0, 0], ftR: [-0.3, 0, 0], thL: [-1.2, 0, -0.08], shL: [1.3, 0, 0], ftL: [0.2, 0, 0], 'hips@p': [0, -0.3, 0.15] };
P.BACK = { spine: [-0.12, -0.1, 0], chest: [-0.1, 0, 0], neck: [0.11, 0.09, 0], uaR: [-0.3, -0.55, -0.18], faR: [-0.4, 0, 0], hR: [0.72, 0.48, -0.04], uaL: [-0.78, -1.6, -0.24], faL: [-0.91, 0.89, 0], hL: [0, 0, 0], thR: [-0.35, 0, 0.1], shR: [0.7, 0, 0], ftR: [0.3, 0, 0], thL: [-0.15, 0, -0.1], shL: [0.6, 0, 0], ftL: [0.3, 0, 0], 'hips@p': [0, 0.12, -0.05] };
P.GHIT = { hips: [0, -0.3, 0], spine: [0, 0, 0], chest: [-0.15, 0.05, 0], neck: [0.08, 0.21, 0], head: [0.05, 0, 0], uaR: [0.35, -0.1, -0.3], faR: [-2.03, 0, 0], hR: [1.4, 0.27, 0.45], uaL: [-0.85, -1.52, 0.33], faL: [-1.15, 1.03, 0], hL: [0, 0, 0], thR: [0.45, 0, 0.12], shR: [0.6, 0, 0], ftR: [-0.25, 0, 0], thL: [-0.4, 0, -0.1], shL: [0.75, 0, 0], ftL: [-0.2, 0, 0], 'hips@p': [0, -0.16, -0.1] };
P.GBRK = { spine: [-0.3, 0.2, 0], chest: [-0.25, 0.15, 0.1], neck: [0.28, -0.3, 0], head: [0.3, 0, 0], uaR: [-0.58, -1.17, -1.39], faR: [-1.71, 0, 0], hR: [1.4, -1.35, -0.66], uaL: [1, -0.98, 1.63], faL: [-1.33, 0.8, 0], hL: [0, 0, 0], thR: [0.3, 0, 0.1], shR: [0.4, 0, 0], ftR: [0, 0, 0], thL: [-0.3, 0, -0.1], shL: [0.2, 0, 0], ftL: [0, 0, 0], 'hips@p': [0, -0.1, -0.12] };
P.DRINK = { hips: [0, -0.25, 0], spine: [-0.05, 0.05, 0], chest: [0, 0.05, 0], neck: [0.4, 0.13, 0], head: [0.3, 0, 0], uaR: [-0.34, -0.18, -0.08], faR: [-0.76, 0, 0], hR: [1.26, 0.11, 0], uaL: [-1.52, -0.1, -0.64], faL: [-1.7, -0.49, 0], hL: [0, 0, 0], thR: [0.22, 0, 0.08], shR: [0.28, 0, 0], ftR: [-0.12, 0, 0], thL: [-0.32, 0, -0.06], shL: [0.3, 0, 0], ftL: [0.04, 0, 0], 'hips@p': [0, -0.05, 0] };
export const IDLE = P.IDLE;

const common = commonClips(IDLE, { drinkPose: P.DRINK, drinkLen: 50, drinkKeys: (D) => [k(0, IDLE), k(9, D, 'out'), k(34, D), k(50, IDLE, 'inout')] });

export const CLIPS = {
  slash1: { len: 30, keys: [k(0, IDLE), k(5, P.W1, 'out'), k(9, P.H1, 'in3'), k(13, P.F1, 'out'), k(19, P.F1), k(30, IDLE, 'inout')] },
  slash2: { len: 30, keys: [k(0, P.F1), k(4, P.W2, 'out'), k(8, P.H2, 'in3'), k(12, P.F2, 'out'), k(18, P.F2), k(30, IDLE, 'inout')] },
  slash3: { len: 36, keys: [k(0, P.F2), k(6, P.W3, 'out'), k(10, P.H3, 'in3'), k(15, P.F3, 'out'), k(22, P.F3), k(36, IDLE, 'inout')] },
  spin: { len: 50, keys: [k(0, IDLE), k(8, P.WS, 'out'), k(11, { ...P.HS, hips: [0, 0.45, 0] }, 'in'), k(20, { ...P.HS, hips: [0, Math.PI * 2 - 0.3, 0] }, 'linear'), k(24, { ...P.HS, hips: [0, Math.PI * 2 - 0.18, 0], 'hips@p': [0, -0.16, 0.06] }, 'out'), k(32, { ...P.HS, hips: [0, Math.PI * 2 - 0.2, 0], 'hips@p': [0, -0.16, 0.06] }), k(50, { ...IDLE, hips: [0, Math.PI * 2 - 0.25, 0] }, 'inout')] },
  bash: { len: 34, keys: [k(0, IDLE), k(6, P.WB, 'out'), k(10, P.HB, 'in3'), k(17, P.HB), k(34, IDLE, 'inout')] },
  rising: { len: 36, keys: [k(0, IDLE), k(5, P.WR, 'out'), k(9, P.HR, 'in3'), k(13, P.FR, 'out'), k(20, P.FR), k(36, IDLE, 'inout')] },
  leap: { len: 58, keys: [k(0, IDLE), k(7, P.LC, 'out'), k(15, P.LU, 'out'), k(18, P.LH, 'in'), k(22, P.LL, 'in3'), k(34, P.LL), k(58, IDLE, 'inout')] },
  backstep: { len: 24, keys: [k(0, IDLE), k(4, P.BACK, 'out'), k(13, P.BACK), k(24, IDLE, 'inout')] },
  guard: { len: 5, keys: [k(0, IDLE), k(4, P.GUARD, 'out')] },
  guardHit: { len: 22, keys: [k(0, P.GUARD), k(3, P.GHIT, 'out'), k(22, P.GUARD, 'inout')] },
  guardBreak: { len: 50, keys: [k(0, P.GUARD), k(6, P.GBRK, 'out'), k(30, P.GBRK), k(50, IDLE, 'inout')] },
  ...common.clips,
};

// Frame data (60 Hz). active: hit window. root: [from, to, metres]. turn: last frame the
// hunter may still re-aim. cancel: earliest frame for each follow-up (buffered).
// next: what 斬 (attack) / 薙 (wide) / holding 斬 (hold) leads into.
export const MOVES = {
  slash1: { clip: 'slash1', mv: 21, active: [7, 11], hitstop: 2, shake: 0.1, root: [[2, 10, 0.45]], turn: 4,
    cancel: { roll: 10, attack: 11, wide: 11, move: 16 }, next: { attack: 'slash2', wide: 'bash' }, end: 30 },
  slash2: { clip: 'slash2', mv: 18, active: [5, 12], hitstop: 2, shake: 0.1, root: [[1, 9, 0.35]], turn: 3,
    cancel: { roll: 10, attack: 11, wide: 11, move: 16 }, next: { attack: 'slash3', wide: 'bash', hold: 'leap' }, end: 30 },
  slash3: { clip: 'slash3', mv: 26, active: [8, 13], hitstop: 3, shake: 0.14, root: [[2, 11, 0.6]], turn: 5,
    cancel: { roll: 13, attack: 15, wide: 14, move: 20 }, next: { attack: 'spin', wide: 'bash', hold: 'leap' }, end: 36 },
  spin: { clip: 'spin', mv: 31, active: [11, 20], hitstop: 4, shake: 0.2, root: [[6, 20, 0.8]], turn: 8,
    cancel: { roll: 22, attack: 28, wide: 26, move: 32 }, next: { attack: 'slash1', wide: 'bash', hold: 'leap' }, end: 50 },
  bash: { clip: 'bash', mv: 20, active: [8, 12], hitstop: 4, shake: 0.18, root: [[3, 11, 0.95]], turn: 5, hitShield: true,
    cancel: { roll: 12, attack: 14, wide: 15, move: 20 }, next: { attack: 'slash2', wide: 'rising', hold: 'leap' }, end: 34 },
  rising: { clip: 'rising', mv: 26, active: [6, 11], hitstop: 3, shake: 0.14, root: [[1, 9, 0.3]], turn: 4,
    cancel: { roll: 12, attack: 14, wide: 14, move: 20 }, next: { attack: 'spin', wide: 'bash', hold: 'leap' }, end: 36 },
  leap: { clip: 'leap', mv: 42, active: [17, 23], hitstop: 5, shake: 0.32, root: [[7, 22, 2.0]], turn: 8,
    cancel: { roll: 30, attack: 34, wide: 34, move: 40 }, next: { attack: 'slash1', wide: 'bash' }, end: 58 },
};

// ---------------------------------------------------------------------------
// Model: one-handed sword (right hand) + round shield (left forearm).
// ---------------------------------------------------------------------------
function buildModel({ rig, color }) {
  const handR = rig.joints.hR, faL = rig.joints.faL;
  const col = (base, t) => tinted(THREE, base, color, t);
  const steel = col('#a9b0b7', 0.15), edge = col('#d8dde2', 0.06), dark = '#33373d', accent = col('#8f7448', 0.5);
  const paint = col('#6a2a22', 0.45);
  const T = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

  // --- Sword --- (grip runs along hand +Z through the fist; blade edge in the hand's Y-Z plane)
  const sword = new THREE.Group();
  handR.add(sword);
  sword.position.set(0, -0.04, 0);
  const S = new Parts();
  const outline = (k, kl = 1) => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.034 * k, 0); sh.lineTo(0.034 * k, 0); sh.lineTo(0.041 * k, 0.47 * kl); sh.quadraticCurveTo(0.043 * k, 0.66 * kl, 0, 0.8 * kl);
    sh.quadraticCurveTo(-0.043 * k, 0.66 * kl, -0.041 * k, 0.47 * kl); sh.lineTo(-0.034 * k, 0);
    return sh;
  };
  const blade = (sh, depth, bev) => {
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 1.3, bevelSegments: 1, curveSegments: 6 });
    g.translate(0, 0, -depth / 2); g.rotateX(Math.PI / 2); g.rotateZ(Math.PI / 2);
    return g;
  };
  S.add(blade(outline(1), 0.006, 0.004), 'steel', edge, T(0, 0, 0.095));
  S.add(blade(outline(0.74, 0.95), 0.016, 0.005), 'steel', steel, T(0, 0, 0.095));
  S.add(new THREE.BoxGeometry(0.028, 0.012, 0.5), 'steel', '#5a6068', T(0, 0, 0.38)); // fuller
  // Crossguard (slim bar with down-swept tips) + ferrule + pommel
  const guardGeo = new THREE.BoxGeometry(0.026, 0.2, 0.03, 1, 6, 1);
  const gp = guardGeo.attributes.position;
  for (let i = 0; i < gp.count; i++) { const y = gp.getY(i); gp.setZ(i, gp.getZ(i) + y * y * 1.6); }
  guardGeo.computeVertexNormals();
  S.add(guardGeo, 'metal', accent, T(0, 0, 0.08));
  for (const s2 of [-1, 1]) S.add(G.sphere(0.016, 6, 5), 'metal', accent, T(0, s2 * 0.1, 0.096));
  S.add(new THREE.CylinderGeometry(0.024, 0.024, 0.02, 8), 'metal', accent, T(0, 0, 0.065, Math.PI / 2));
  const wrap = [];
  for (let i = 0; i <= 8; i++) wrap.push([i % 2 ? 0.018 : 0.0215, -0.075 + i * 0.019]);
  S.add(G.lathe(wrap, 8).rotateX(Math.PI / 2), 'leather', '#4a3324', T(0, 0, -0.005));
  S.add(G.lathe([[0.001, -0.05], [0.02, -0.045], [0.031, -0.02], [0.022, 0.0]], 10).rotateX(-Math.PI / 2), 'metal', accent, T(0, 0, -0.085));
  S.build(sword, makeMats());
  const bladePts = [0.22, 0.4, 0.57, 0.74, 0.88].map((z) => new THREE.Vector3(0, 0, z));
  const glowMat = new THREE.MeshBasicMaterial({ color: '#ffd28a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.8), glowMat);
  glow.position.z = 0.49;
  glow.visible = false;
  sword.add(glow);

  // --- Shield --- built facing +Y, then turned so its face points out of the forearm (+X).
  const shield = new THREE.Group();
  faL.add(shield);
  shield.position.set(0.085, -0.15, 0.0);
  const face = new THREE.Group();
  shield.add(face);
  face.rotation.z = -Math.PI / 2;
  const R = 0.62, TH = 0.45, rimY = R * Math.cos(TH), rad = R * Math.sin(TH), top = R - rimY;
  const H = new Parts();
  H.add(new THREE.SphereGeometry(R, 24, 4, 0, Math.PI * 2, 0, TH).translate(0, -rimY, 0), 'wood', paint);
  H.add(new THREE.CircleGeometry(rad, 20).rotateX(Math.PI / 2).translate(0, -0.004, 0), 'leather', '#3a2a1e'); // back face
  H.add(new THREE.TorusGeometry(rad, 0.022, 6, 32), 'metal', '#8d939b', T(0, 0, 0, Math.PI / 2));
  H.add(new THREE.TorusGeometry(rad * 0.62, 0.011, 4, 28), 'metal', '#5a5f67', T(0, top - 0.025, 0, Math.PI / 2));
  for (let i = 0; i < 4; i++) H.add(G.box(0.03, 0.01, rad * 0.75, 0.003), 'metal', '#5a5f67', T(Math.sin(i * Math.PI / 2 + 0.785) * rad * 0.8 * 0.5, top - 0.05, Math.cos(i * Math.PI / 2 + 0.785) * rad * 0.8 * 0.5, 0.12, i * Math.PI / 2 + 0.785, 0)); // cross straps
  const rivet = new THREE.SphereGeometry(0.014, 6, 4);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, rr = rad - 0.035;
    H.add(rivet, 'metal', '#9aa0a8', T(Math.cos(a) * rr, Math.sqrt(R * R - rr * rr) - rimY, Math.sin(a) * rr));
  }
  H.add(new THREE.SphereGeometry(0.075, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), 'metal', accent, T(0, top - 0.012, 0, 0, 0, 0, 1, 0.8, 1));
  H.add(new THREE.ConeGeometry(0.022, 0.07, 8), 'metal', accent, T(0, top + 0.07, 0));
  H.add(G.box(0.06, 0.03, 0.3, 0.008), 'leather', '#4a3324', T(0, -0.02, 0)); // arm strap
  H.build(face, makeMats());
  // Shield hit/trail points: a line across the face (local to `face`).
  const shieldPts = [-0.2, -0.1, 0, 0.1, 0.2].map((x) => new THREE.Vector3(x, 0.06, 0));

  return { sword, bladePts, glowMat, glow, shield, shieldFace: face, shieldPts };
}

// ---------------------------------------------------------------------------
// Logic
// ---------------------------------------------------------------------------
const wantsGuard = (h, input) => !!input.held.guard || (input.held.wide && h.holdWide >= GUARD_HOLD);

function startBackstep(h) {
  h.stamina -= 15;
  h.staminaDelay = 35;
  h.iframes = 8;
  h.setState('backstep', 3);
  h.events.push({ type: 'roll', back: true });
}

function neutral(h, c) {
  const { input } = c;
  if (input.pressed('attack', 6)) { input.consume('attack'); h.yaw = c.aimYaw; h.startMove('slash1'); return true; }
  if (wantsGuard(h, input) && h.stamina > 0) { input.consume('wide'); h.yaw = c.aimYaw; h.setState('guard', 4); return true; }
  // 薙 tap: fires on release (a hold becomes guard instead).
  if (input.pressed('wide', 28) && !input.held.wide) { input.consume('wide'); h.yaw = c.aimYaw; h.startMove('bash'); return true; }
  return false;
}

function rollAttack(h, c) {
  const { input } = c;
  if (input.pressed('attack', 8)) { input.consume('attack'); h._endRoll(); h.yaw = c.aimYaw; h.startMove('rising', 4); return true; }
  if (input.pressed('wide', 8)) { input.consume('wide'); h._endRoll(); h.yaw = c.aimYaw; h.startMove('bash', 4); return true; }
  return false;
}

function attack(h, c) {
  const { input, mag, wantYaw } = c;
  const mv = h.move, f = h.f;
  if (f <= mv.turn) h.yaw = approachAngle(h.yaw, c.aimYaw, 0.12);
  for (const [a, b, d] of mv.root) if (f >= a && f < b) c.moveSpeed = (d / (b - a)) * 60;
  c.pose = sampleClip(CLIPS[mv.clip], f);
  if (f === mv.active[0] - 2) h.events.push({ type: 'swing', moveId: h.moveId, strength: mv.mv / 30 });
  if (h.glowMat.opacity > 0 && f > mv.active[1]) h.glowMat.opacity = Math.max(0, h.glowMat.opacity - 0.06);
  const cn = mv.cancel, nx = mv.next;
  // Roll / backstep (no stick, or stick pulled back = backstep).
  if (f >= cn.roll && input.pressed('roll', 14) && h.stamina >= 10) {
    input.consume('roll');
    if (mag < 0.1 || Math.abs(angleDiff(h.yaw, wantYaw)) > 2.2) startBackstep(h);
    else h._roll(wantYaw, mag);
    return;
  }
  let pending = false;
  if (f >= cn.attack) {
    // Holding 斬 → leaping finisher.
    if (nx.hold && input.held.attack && h.holdAtk >= HOLD) { input.consume('attack'); h.holdAtk = -1e6; h.yaw = c.aimYaw; h.startMove(nx.hold, 4); return; }
    if (input.pressed('attack', 22)) {
      // A fresh press still held could become a hold: wait until release or HOLD.
      if (nx.hold && input.held.attack && h.holdAtk >= 0) pending = true;
      else { input.consume('attack'); h.yaw = c.aimYaw; h.startMove(nx.attack, 4); return; }
    }
  }
  if (f >= cn.wide && input.pressed('wide', 22)) { input.consume('wide'); h.yaw = c.aimYaw; h.startMove(nx.wide, 4); return; }
  // Keep holding 薙 through a move's recovery → shield up.
  if (f >= cn.roll && wantsGuard(h, input) && h.stamina > 0) { h.setState('guard', 5); return; }
  // Walk out of the recovery.
  if (!pending && f >= cn.move && mag > 0.3) { h.setState('move', 8); h.speed = 2.6; return; }
  h.f++;
  if (pending && h.f >= mv.end - 1) h.f = mv.end - 1;
  if (h.f >= mv.end) { h.glowMat.opacity = 0; h.setState('move', 7); }
}

function guard(h, c) {
  const { input, mag } = c;
  const g = CLIPS.guard;
  c.pose = sampleClip(g, Math.min(h.f, g.len));
  if (!wantsGuard(h, input) && h.f >= 4) { h.setState('move', 6); return; }
  h.guarding = h.f >= 1;
  if (input.pressed('roll', 6) && h.stamina >= 10) { input.consume('roll'); h._roll(c.wantYaw, mag); return; }
  if (input.pressed('attack', 8)) { input.consume('attack'); h.yaw = c.aimYaw; h.startMove('slash1', 4); return; }
  // Face the lock target, else slowly turn toward the stick; shuffle along the stick.
  const lt = c.ctx.lockTarget;
  if (lt) h.yaw = approachAngle(h.yaw, Math.atan2(lt.x - h.pos.x, lt.z - h.pos.z), 0.08);
  else if (mag > 0.1) h.yaw = approachAngle(h.yaw, c.wantYaw, 0.035);
  if (mag > 0.1) {
    const sp = 1.6;
    c.slideX = c.dirX * sp; c.slideZ = c.dirZ * sp;
    h.phase += c.dt * 7;
    const s = Math.sin(h.phase);
    c.pose = addPose(c.pose, { thR: [s * 0.22, 0, 0], thL: [-s * 0.22, 0, 0], shR: [Math.max(0, -s) * 0.4, 0, 0], shL: [Math.max(0, s) * 0.4, 0, 0], 'hips@p': [0, -Math.abs(Math.cos(h.phase)) * 0.025, 0] });
  }
  if (h.f < 1000) h.f++;
}

function guardHit(h, c) {
  const { input } = c;
  const down = h.guardKind === 'down';
  const len = down ? 22 : 14, dist = down ? 1.3 : 0.55;
  h.guarding = true;
  // Negative f = extra hold (main.js sets f = -40 after a roar): brace in place.
  if (h.f < 0) { c.pose = sampleClip(CLIPS.guardHit, 3); h.f++; return; }
  const f = h.f;
  c.pose = sampleClip(CLIPS.guardHit, Math.min(22, f * (22 / len)));
  if (f < len) c.moveSpeed = -(dist * 120 / len) * (1 - f / len);
  if (f >= 6 && input.pressed('roll', 8) && h.stamina >= 10) { input.consume('roll'); h._roll(c.wantYaw, c.mag); return; }
  // Guard counter: 斬 right out of a block.
  if (f >= 7 && input.pressed('attack', 10)) { input.consume('attack'); h.yaw = c.aimYaw; h.startMove('slash1', 3); return; }
  h.f++;
  if (h.f >= len) {
    if (wantsGuard(h, input) && h.stamina > 0) { h.setState('guard', 3); h.f = 4; } else h.setState('move', 6);
  }
}

function guardBreak(h, c) {
  if (h.f < 0) { c.pose = sampleClip(CLIPS.guardBreak, 6); h.f++; return; }
  const f = h.f;
  c.pose = sampleClip(CLIPS.guardBreak, f);
  if (f < 14) c.moveSpeed = -3 * (1 - f / 14);
  if (f >= 34 && c.input.pressed('roll', 6) && h.stamina >= 10) { c.input.consume('roll'); h._roll(c.wantYaw, c.mag); return; }
  h.f++;
  if (h.f >= CLIPS.guardBreak.len) h.setState('move', 6);
}

function backstep(h, c) {
  const { input } = c;
  const f = h.f;
  c.moveSpeed = f < 2 ? -3 : f < 12 ? -7 : f < 18 ? -2 : 0;
  c.pose = sampleClip(CLIPS.backstep, f);
  if (f >= 8 && input.pressed('attack', 10)) { input.consume('attack'); h.yaw = c.aimYaw; h.startMove('leap', 3); return; }
  if (f >= 10 && input.pressed('wide', 10)) { input.consume('wide'); h.yaw = c.aimYaw; h.startMove('bash', 4); return; }
  if (f >= 16 && input.pressed('roll', 8) && h.stamina >= 10) { input.consume('roll'); h._roll(c.wantYaw, c.mag); return; }
  h.f++;
  if (h.f >= CLIPS.backstep.len) h.setState('move', 6);
}

const _gpos = new THREE.Vector3();
// Called from Hunter.takeHit. Returns true if the shield took the hit.
function tryGuard(h, dmg, fromX, fromZ, kind) {
  const up = (h.state === 'guard' && h.f >= 1) || h.state === 'guardHit';
  if (!up) return false;
  const ang = Math.atan2(fromX - h.pos.x, fromZ - h.pos.z);
  if (Math.abs(angleDiff(h.yaw, ang)) > GUARD_ARC) return false;
  const down = kind === 'down';
  const cost = (down ? 14 : 8) + dmg * (down ? 1.3 : 0.9);
  const broke = h.stamina < cost;
  const chip = down || broke ? dmg * 0.25 : 0;
  if (h.hp - chip <= 0) return false; // lethal chip goes through as a normal hit
  h.hp -= chip; // chip stays "red" (recoverable): redHp is left where it was
  h.stamina = broke ? 0 : h.stamina - cost;
  h.staminaDelay = broke ? 70 : 35;
  h.guardKind = kind;
  h.chargeHeld = 0; h.chargeLevel = 0;
  h.setState(broke ? 'guardBreak' : 'guardHit', 2);
  h.shield.getWorldPosition(_gpos);
  h.lastGuard = { chip, broke, strength: Math.min(1.5, dmg / 25) * (down ? 1.4 : 1), pos: _gpos };
  return true;
}

function activeHit(h) {
  const mv = h.move;
  if (h.f < mv.active[0] || h.f > mv.active[1]) return null;
  return { id: h.swingId * 8, mv: mv.mv, level: 0, hitstop: mv.hitstop, shake: mv.shake };
}

// Which points feed bladeWorld (hit sweep + trail): the shield face during a bash.
function bladeSource(h) {
  return h.state === 'attack' && h.move.hitShield ? 'shield' : 'sword';
}

export default {
  type: 'swordshield',
  IDLE, CLIPS, MOVES,
  drink: { heal: 26, len: CLIPS.drink.len, speed: 2.2, turn: 9, rollFrom: 30, blend: 5 },
  locoArmL: 0.35,
  // Square up the shield-forward stance while running.
  locoAdd(add, s, k) {
    const m = Math.min(1, k * 1.4);
    add.hips[1] += 0.25 * m; add.neck = [0, -0.13 * m, 0];
    add.thR[0] -= 0.22 * m; add.thL[0] += 0.32 * m; add.shR[0] -= 0.2 * m; add.shL[0] -= 0.2 * m;
  },
  buildModel, neutral, rollAttack, activeHit, tryGuard, bladeSource,
  staminaRegen: (h) => (h.state === 'guard' || h.state === 'guardHit' ? 0.5 : 1),
  states: { attack, guard, guardHit, guardBreak, backstep },
};
