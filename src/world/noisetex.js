// Shared procedural textures + GLSL helpers used by terrain, grass, sky and props.
// Everything is generated once at startup (no external assets).
import * as THREE from 'three';
import { makeRng } from '../core/mathx.js';

let _noiseTex = null;

// 256x256 RGBA tileable noise. R: low-freq fbm, G: high-freq fbm, B: cellular (pebbles), A: very low-freq fbm.
export function getNoiseTexture() {
  if (_noiseTex) return _noiseTex;
  const S = 256;
  const rng = makeRng(4242);
  const lattice = (P) => { const a = new Float32Array(P * P); for (let i = 0; i < a.length; i++) a[i] = rng(); return a; };
  const valueNoise = (P) => {
    const L = lattice(P), out = new Float32Array(S * S), k = P / S;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const fx = x * k, fy = y * k, ix = Math.floor(fx), iy = Math.floor(fy);
      let tx = fx - ix, ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const x0 = ix % P, x1 = (ix + 1) % P, y0 = iy % P, y1 = (iy + 1) % P;
      const a = L[y0 * P + x0], b = L[y0 * P + x1], c = L[y1 * P + x0], d = L[y1 * P + x1];
      out[y * S + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
    return out;
  };
  const fbm = (P0, oct) => {
    const out = new Float32Array(S * S);
    let amp = 1, norm = 0;
    for (let o = 0, P = P0; o < oct && P <= S; o++, P *= 2) {
      const n = valueNoise(P);
      for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
      norm += amp; amp *= 0.5;
    }
    // normalise to 0..1 using actual range (gives good contrast)
    let mn = 1e9, mx = -1e9;
    for (let i = 0; i < out.length; i++) { mn = Math.min(mn, out[i]); mx = Math.max(mx, out[i]); }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) / (mx - mn);
    return out;
  };
  const cellular = (P) => {
    const pts = new Float32Array(P * P * 2);
    for (let i = 0; i < P * P; i++) { pts[i * 2] = rng(); pts[i * 2 + 1] = rng(); }
    const out = new Float32Array(S * S), k = P / S;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const fx = x * k, fy = y * k, ix = Math.floor(fx), iy = Math.floor(fy);
      let d1 = 9, d2 = 9;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const cx = ix + ox, cy = iy + oy, wx = ((cx % P) + P) % P, wy = ((cy % P) + P) % P;
        const px = cx + pts[(wy * P + wx) * 2], py = cy + pts[(wy * P + wx) * 2 + 1];
        const d = Math.hypot(px - fx, py - fy);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      out[y * S + x] = Math.min(1, (d2 - d1) * 1.6); // cell edges dark -> pebble/crack look
    }
    return out;
  };
  const R = fbm(8, 5), G = fbm(32, 3), B = cellular(32), A = fbm(4, 4);
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    data[i * 4] = R[i] * 255; data[i * 4 + 1] = G[i] * 255; data[i * 4 + 2] = B[i] * 255; data[i * 4 + 3] = A[i] * 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  _noiseTex = t;
  return t;
}

// Uniform objects shared by every world material (same JS objects -> one update per frame).
export const WORLD_UNIFORMS = {
  uNoise: { value: null },
  uMap: { value: null },
  uMapXf: { value: new THREE.Vector4(-64, -64, 1 / 128, 1 / 128) },
  uTime: { value: 0 },
};

// GLSL shared by terrain + grass so the grass roots match the ground beneath exactly.
export const WORLD_GLSL = /* glsl */`
uniform sampler2D uNoise;
uniform sampler2D uMap;
uniform vec4 uMapXf;
uniform float uTime;
vec4 mapAt(vec2 xz) { return texture(uMap, (xz - uMapXf.xy) * uMapXf.zw); }
vec3 grassBase(vec2 xz) {
  float m = texture(uNoise, xz * 0.0045).r;
  float d = texture(uNoise, xz * 0.019 + vec2(0.37, 0.11)).r;
  vec3 lush = vec3(0.115, 0.205, 0.045);
  vec3 dry  = vec3(0.255, 0.255, 0.075);
  vec3 deep = vec3(0.07, 0.14, 0.04);
  vec3 c = mix(lush, dry, smoothstep(0.42, 0.78, m));
  c = mix(c, deep, smoothstep(0.55, 0.85, d) * 0.55);
  return c;
}
float cloudShade(vec2 xz) {
  float c = texture(uNoise, xz * 0.0028 + uTime * vec2(0.0045, 0.0022)).a;
  return mix(0.62, 1.0, smoothstep(0.36, 0.6, c));
}
`;
