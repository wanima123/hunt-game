// Procedural PBR texture sets + foliage atlases, generated once on the GPU at load (render-to-texture).
// Each material set = { alb: sRGB albedo (rgb) + roughness (a), nrm: tangent normal (rg) + cavity AO (b) + height (a) }.
// Atlases (leaves / grass) = sRGB colour + alpha. All tile seamlessly (periodic noise) and are mip-mapped.
import * as THREE from 'three';

let _renderer = null;
export function setTexRenderer(r) { _renderer = r; }
export function getTexRenderer() { return _renderer; }

const NOISE = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform float uMode; uniform vec2 uTexel; uniform float uSeed;
vec2 hash22(vec2 p) { p = mod(p, 289.0); vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + uSeed * 0.013); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float hash12(vec2 p) { p = mod(p, 289.0); vec3 q = fract(vec3(p.xyx) * 0.1031 + uSeed * 0.017); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// periodic gradient noise: p in [0, per)
float gn(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = hash22(mod(i, per)) * 2.0 - 1.0, b = hash22(mod(i + vec2(1, 0), per)) * 2.0 - 1.0;
  vec2 c = hash22(mod(i + vec2(0, 1), per)) * 2.0 - 1.0, d = hash22(mod(i + vec2(1, 1), per)) * 2.0 - 1.0;
  return mix(mix(dot(a, f), dot(b, f - vec2(1, 0)), u.x), mix(dot(c, f - vec2(0, 1)), dot(d, f - vec2(1, 1)), u.x), u.y) * 1.4;
}
float fbm(vec2 uv, vec2 base, int oct, float gain) {
  float s = 0.0, a = 0.5, n = 0.0; vec2 f = base;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; s += a * gn(uv * f, f); n += a; a *= gain; f *= 2.0; }
  return s / n;
}
float ridged(vec2 uv, vec2 base, int oct) {
  float s = 0.0, a = 0.5, n = 0.0; vec2 f = base;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; float r = 1.0 - abs(gn(uv * f, f)); s += a * r * r; n += a; a *= 0.5; f *= 2.0; }
  return s / n;
}
// periodic voronoi: x = F1, y = F2, z = cell hash
vec3 vor(vec2 uv, vec2 cells) {
  vec2 p = uv * cells, i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y), c = mod(i + o, cells);
    vec2 r = o + hash22(c) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = hash12(c + 7.7); } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
float sat(float x) { return clamp(x, 0.0, 1.0); }
`;

// Per-material: float H(vec2 uv) height 0..1 ; vec4 A(vec2 uv, float h) albedo(linear)+roughness
const MATS = {
  // Grass turf seen from above: layers of short blade strokes over dark soil and litter.
  turf: /* glsl */`
    float blades(vec2 uv, float cells, float seed, out float tipT, out float hue) {
      vec2 p = uv * cells, i = floor(p), f = fract(p);
      float best = 0.0; tipT = 0.0; hue = 0.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(x, y), c = mod(i + o, vec2(cells));
        vec2 h = hash22(c + seed);
        vec2 ctr = o + h - f;
        float ang = hash12(c + seed * 3.1) * 6.2832;
        vec2 d = vec2(cos(ang), sin(ang));
        float len = 0.7 + hash12(c + seed * 5.3) * 0.9;
        float t = clamp(dot(-ctr, d) / len + 0.5, 0.0, 1.0);
        vec2 q = -ctr - d * (t - 0.5) * len;
        float w = 0.09 * (1.0 - t * 0.85);
        float m = smoothstep(w, w * 0.25, length(q));
        float v = m * (0.55 + 0.45 * t);
        if (v > best) { best = v; tipT = t; hue = hash12(c + seed * 9.7); }
      }
      return best;
    }
    float H(vec2 uv) {
      float t1, t2, t3, h1, h2, h3;
      float b = max(max(blades(uv, 44.0, 1.0, t1, h1), blades(uv, 58.0, 2.0, t2, h2) * 0.9), blades(uv, 73.0, 3.0, t3, h3) * 0.8);
      return sat(0.18 + b * 0.75 + fbm(uv, vec2(8.0), 3, 0.5) * 0.12);
    }
    vec4 A(vec2 uv, float h) {
      float t1, t2, t3, h1, h2, h3;
      float b1 = blades(uv, 44.0, 1.0, t1, h1), b2 = blades(uv, 58.0, 2.0, t2, h2) * 0.9, b3 = blades(uv, 73.0, 3.0, t3, h3) * 0.8;
      float t = t1, hue = h1, b = b1;
      if (b2 > b) { b = b2; t = t2; hue = h2; }
      if (b3 > b) { b = b3; t = t3; hue = h3; }
      float m = fbm(uv, vec2(4.0), 4, 0.5);
      vec3 soil = mix(vec3(0.05, 0.035, 0.02), vec3(0.11, 0.08, 0.045), sat(m + 0.5));
      vec3 litter = mix(vec3(0.24, 0.19, 0.1), vec3(0.32, 0.27, 0.15), hash12(floor(uv * 90.0)));
      vec3 g1 = vec3(0.07, 0.15, 0.025), g2 = vec3(0.16, 0.22, 0.05), dry = vec3(0.36, 0.3, 0.14);
      vec3 g = mix(g1, g2, hue);
      g = mix(g, dry, smoothstep(0.82, 1.0, hue) * 0.9);
      g *= 0.75 + 0.5 * t;
      vec3 base = mix(soil, litter, smoothstep(0.35, 0.65, fbm(uv, vec2(16.0), 3, 0.5) + 0.3) * 0.5);
      vec3 c = mix(base, g, smoothstep(0.05, 0.4, b));
      return vec4(c, mix(0.95, 0.8, b));
    }`,
  // Compacted dirt / path: mottled soil, pebbles, grit, faint cracks.
  dirt: /* glsl */`
    float H(vec2 uv) {
      vec3 v = vor(uv, vec2(26.0));
      float pm = smoothstep(0.55, 0.8, fbm(uv, vec2(4.0), 3, 0.5) + 0.5);
      float peb = step(0.8, v.z) * smoothstep(0.42, 0.2, v.x) * (0.5 + 0.5 * v.z) * pm;
      vec3 vc = vor(uv, vec2(5.0));
      float crack = smoothstep(0.035, 0.0, vc.y - vc.x) * 0.08 * smoothstep(0.2, 0.6, fbm(uv, vec2(3.0), 3, 0.5) + 0.5);
      return sat(0.4 + fbm(uv, vec2(6.0), 5, 0.55) * 0.25 + peb * 0.45 + gn(uv * 128.0, vec2(128.0)) * 0.05 - crack * 0.0);
    }
    vec4 A(vec2 uv, float h) {
      vec3 v = vor(uv, vec2(26.0));
      float pm = smoothstep(0.55, 0.8, fbm(uv, vec2(4.0), 3, 0.5) + 0.5);
      float peb = step(0.8, v.z) * smoothstep(0.42, 0.2, v.x) * pm;
      float m = fbm(uv, vec2(3.0), 5, 0.5);
      vec3 c = mix(vec3(0.085, 0.062, 0.04), vec3(0.17, 0.13, 0.085), sat(m * 1.2 + 0.5));
      c *= 0.85 + 0.3 * fbm(uv, vec2(32.0), 3, 0.5);
      c *= 0.8 + 0.4 * smoothstep(0.2, 0.8, fbm(uv, vec2(9.0), 4, 0.6) + 0.5);
      vec3 pc = mix(vec3(0.13, 0.12, 0.1), vec3(0.26, 0.23, 0.2), hash12(vec2(v.z * 91.0, 3.0)));
      c = mix(c, pc, peb * 0.6);
      c *= 0.8 + 0.2 * h / 0.6;
      return vec4(c, mix(0.93, 0.86, peb));
    }`,
  // Sedimentary rock: warped strata with ledges, vertical fractures, grain, lichen blotches. v = up.
  rock: /* glsl */`
    float strata(vec2 uv, out float id) {
      float w = fbm(uv, vec2(2.0, 1.0), 4, 0.5) * 0.35 + fbm(uv, vec2(6.0, 2.0), 3, 0.5) * 0.06;
      float y = uv.y * 7.0 + w * 2.2;
      id = floor(y);
      return fract(y);
    }
    float H(vec2 uv) {
      float id; float f = strata(uv, id);
      float hard = hash12(vec2(mod(id, 7.0), 2.0));
      float ledge = smoothstep(0.0, 0.12, f) * (0.55 + 0.45 * hard) - f * 0.25 * (1.0 - hard);
      float frac = smoothstep(0.035, 0.0, abs(gn(vec2(uv.x * 9.0 + fbm(uv, vec2(4.0), 2, 0.5) * 0.6, uv.y * 1.0), vec2(9.0, 1.0))));
      float grain = fbm(uv, vec2(24.0), 4, 0.55);
      float fmask = smoothstep(0.1, 0.5, fbm(uv, vec2(3.0, 2.0), 3, 0.5) + 0.3);
      return sat(0.35 + ledge * 0.3 + grain * 0.2 + ridged(uv, vec2(8.0), 4) * 0.16 - frac * 0.18 * fmask);
    }
    vec4 A(vec2 uv, float h) {
      float id; float f = strata(uv, id);
      float hb = hash12(vec2(mod(id, 7.0), 5.0));
      vec3 c = mix(vec3(0.12, 0.115, 0.105), vec3(0.27, 0.25, 0.22), hb);
      c = mix(c, c * vec3(1.08, 0.97, 0.88), hash12(vec2(mod(id, 7.0), 9.0)) * 0.6); // warm iron bands
      c *= 0.78 + 0.35 * fbm(uv, vec2(12.0), 4, 0.5);
      c *= 0.6 + 0.55 * h;
      // lichen: irregular crusty patches (fbm-masked, cell-broken), muted grey-green / ochre
      vec3 lv = vor(uv, vec2(30.0));
      float lmask = smoothstep(0.62, 0.78, fbm(uv, vec2(5.0), 4, 0.55) + 0.5);
      float lich = lmask * smoothstep(0.55, 0.25, lv.x) * step(0.35, lv.z);
      c = mix(c, mix(vec3(0.22, 0.23, 0.18), vec3(0.26, 0.21, 0.1), step(0.8, lv.z)), lich * 0.7);
      return vec4(c, mix(0.86, 0.95, lich));
    }`,
  // Moss: dense fuzzy cushions.
  moss: /* glsl */`
    float H(vec2 uv) {
      vec3 v = vor(uv, vec2(20.0)); vec3 w = vor(uv, vec2(48.0));
      return sat(0.25 + (1.0 - v.x) * 0.45 + (1.0 - w.x) * 0.2 + gn(uv * 160.0, vec2(160.0)) * 0.08);
    }
    vec4 A(vec2 uv, float h) {
      vec3 v = vor(uv, vec2(20.0));
      vec3 c = mix(vec3(0.05, 0.09, 0.02), vec3(0.16, 0.24, 0.05), h);
      c = mix(c, vec3(0.26, 0.28, 0.08), smoothstep(0.7, 1.0, v.z) * h * 0.6);
      c *= 0.85 + 0.3 * fbm(uv, vec2(6.0), 3, 0.5);
      return vec4(c, 0.96);
    }`,
  // Oak/pine bark: vertical fissured plates. v = along trunk.
  bark: /* glsl */`
    float H(vec2 uv) {
      vec2 w = uv + vec2(fbm(uv, vec2(3.0, 1.0), 3, 0.5) * 0.05, 0.0);
      vec3 v = vor(w, vec2(9.0, 3.0));
      float fis = smoothstep(0.0, 0.3, v.y - v.x);
      float ridge = 1.0 - abs(gn(vec2(w.x * 22.0, w.y * 4.0), vec2(22.0, 4.0)));
      return sat(fis * 0.6 + ridge * 0.25 + fbm(uv, vec2(16.0, 8.0), 3, 0.5) * 0.15);
    }
    vec4 A(vec2 uv, float h) {
      vec3 c = mix(vec3(0.05, 0.04, 0.032), vec3(0.24, 0.2, 0.16), h);
      c = mix(c, c * vec3(0.9, 1.05, 0.85), smoothstep(0.3, 0.7, fbm(uv, vec2(2.0), 3, 0.5) + 0.5) * 0.4);
      return vec4(c, 0.9);
    }`,
  // Birch bark: white with dark horizontal lenticels and black knots.
  birch: /* glsl */`
    float H(vec2 uv) {
      float l = smoothstep(0.6, 0.85, gn(vec2(uv.x * 6.0, uv.y * 40.0), vec2(6.0, 40.0)) * 0.5 + 0.5);
      return sat(0.6 - l * 0.4 + fbm(uv, vec2(8.0), 3, 0.5) * 0.15);
    }
    vec4 A(vec2 uv, float h) {
      float l = smoothstep(0.55, 0.85, gn(vec2(uv.x * 6.0, uv.y * 40.0), vec2(6.0, 40.0)) * 0.5 + 0.5);
      vec3 kv = vor(uv, vec2(3.0, 5.0));
      float knot = step(0.7, kv.z) * smoothstep(0.35, 0.1, kv.x * vec2(1.0, 2.0).y);
      vec3 c = mix(vec3(0.72, 0.7, 0.64), vec3(0.55, 0.52, 0.46), fbm(uv, vec2(4.0), 3, 0.5) + 0.5);
      c = mix(c, vec3(0.06, 0.055, 0.05), max(l * 0.85, knot));
      return vec4(c, mix(0.6, 0.9, l));
    }`,
  // Weathered dead wood: silver-grey grain + checks.
  dead: /* glsl */`
    float H(vec2 uv) {
      float warp = fbm(uv, vec2(2.0, 1.0), 3, 0.5);
      float grain = sin((uv.x + warp * 0.08) * 6.2832 * 28.0) * 0.5 + 0.5;
      vec3 v = vor(vec2(uv.x, uv.y * 0.25), vec2(7.0, 2.0));
      float chk = smoothstep(0.05, 0.0, v.y - v.x);
      return sat(0.5 + grain * 0.25 + fbm(uv, vec2(12.0, 4.0), 3, 0.5) * 0.2 - chk * 0.5);
    }
    vec4 A(vec2 uv, float h) {
      vec3 c = mix(vec3(0.12, 0.11, 0.1), vec3(0.4, 0.38, 0.34), h);
      c = mix(c, vec3(0.08, 0.06, 0.05), smoothstep(0.4, 0.0, h) * 0.7);
      return vec4(c, 0.85);
    }`,
  // Cut limestone blocks: pale, pitted, weathered.
  stone: /* glsl */`
    float H(vec2 uv) {
      vec3 p = vor(uv, vec2(40.0));
      float pit = smoothstep(0.2, 0.0, p.x) * step(0.6, p.z);
      return sat(0.55 + fbm(uv, vec2(5.0), 5, 0.55) * 0.3 - pit * 0.35 + ridged(uv, vec2(3.0), 3) * 0.1);
    }
    vec4 A(vec2 uv, float h) {
      vec3 c = mix(vec3(0.17, 0.16, 0.14), vec3(0.3, 0.285, 0.25), sat(fbm(uv, vec2(3.0), 4, 0.5) + 0.55));
      c *= 0.7 + 0.45 * h;
      c = mix(c, vec3(0.16, 0.15, 0.12), smoothstep(0.55, 0.85, fbm(uv, vec2(2.0), 4, 0.6) + 0.4) * 0.5);
      return vec4(c, 0.9);
    }`,
};

// Foliage atlases (2x2 cells). Output: rgb colour, a coverage.
const ATLAS = {
  leaves: /* glsl */`
    // leaf: ellipse with pointed tip along dir
    float leafShape(vec2 p, vec2 c, float ang, float L, float W, out float t, out float side) {
      vec2 d = vec2(cos(ang), sin(ang)), n = vec2(-d.y, d.x);
      vec2 q = p - c;
      float x = dot(q, d) / L, y = dot(q, n) / W;
      t = x; side = y;
      float wv = sqrt(max(0.0, 1.0 - x * x)) * (1.0 - 0.35 * max(x, 0.0));
      return (x > -1.0 && x < 1.0 && abs(y) < wv) ? 1.0 : 0.0;
    }
    vec4 cluster(vec2 p, float kind) {
      // twig from bottom-left toward top-right with leaves along it
      vec4 col = vec4(0.0);
      float N = kind < 0.5 ? 34.0 : kind < 1.5 ? 40.0 : 30.0;
      for (int i = 0; i < 44; i++) {
        float fi = float(i); if (fi >= N) break;
        vec2 r = hash22(vec2(fi, kind * 13.0 + 1.0));
        vec2 r2 = hash22(vec2(fi * 1.7, kind * 7.0 + 3.0));
        float along = r.x;
        vec2 stem = vec2(0.1, 0.1) + vec2(0.78, 0.78) * along + vec2(sin(along * 5.0 + kind) * 0.06, -sin(along * 4.0) * 0.06);
        float sideSign = r.y < 0.5 ? -1.0 : 1.0;
        float ang = 0.785 + sideSign * (0.6 + r2.x * 0.7);
        float L = kind < 0.5 ? 0.075 + r2.y * 0.04 : kind < 1.5 ? 0.05 + r2.y * 0.025 : 0.07 + r2.y * 0.04;
        float W = L * (kind < 0.5 ? 0.5 : kind < 1.5 ? 0.62 : 0.45);
        vec2 c = stem + vec2(cos(ang), sin(ang)) * L * 0.9 + (r2 - 0.5) * 0.12;
        float t, sd;
        float m = leafShape(p, c, ang, L, W, t, sd);
        if (m > 0.5) {
          vec3 g = kind < 0.5 ? mix(vec3(0.09, 0.17, 0.035), vec3(0.2, 0.3, 0.07), r2.x)
                 : kind < 1.5 ? mix(vec3(0.42, 0.34, 0.06), vec3(0.62, 0.5, 0.12), r2.x)
                 : mix(vec3(0.06, 0.12, 0.03), vec3(0.14, 0.22, 0.05), r2.x);
          g = mix(g, vec3(0.45, 0.3, 0.08), step(0.93, r2.y) * (kind < 0.5 ? 0.8 : 0.3)); // a few autumn leaves
          float vein = smoothstep(0.08, 0.0, abs(sd)) * 0.25;
          g *= (0.8 + 0.25 * (sd * 0.5 + 0.5)) * (1.0 + vein) * (0.85 + 0.3 * t * 0.5 + 0.15);
          col = vec4(g, 1.0);
        }
      }
      // twig
      vec2 s0 = vec2(0.06, 0.06), s1 = vec2(0.88, 0.88);
      vec2 sd = s1 - s0; float tt = clamp(dot(p - s0, sd) / dot(sd, sd), 0.0, 1.0);
      vec2 sp = s0 + sd * tt + vec2(sin(tt * 5.0 + kind) * 0.06, -sin(tt * 4.0) * 0.06);
      if (col.a < 0.5 && length(p - sp) < 0.012 * (1.2 - tt)) col = vec4(0.12, 0.09, 0.06, 1.0);
      return col;
    }
    vec4 needles(vec2 p) {
      vec4 col = vec4(0.0);
      // central stem along x, needles angled forward on both sides, several sprigs
      for (int s = 0; s < 5; s++) {
        float fs = float(s);
        vec2 o = vec2(0.04 + mod(fs, 2.0) * 0.06, 0.14 + fs * 0.18 + sin(fs * 3.0) * 0.03);
        vec2 q = p - o;
        float stemY = q.y - sin(q.x * 3.0 + fs) * 0.03;
        if (q.x > 0.0 && q.x < 0.9) {
          if (abs(stemY) < 0.006) col = vec4(0.1, 0.07, 0.04, 1.0);
          float k = q.x * 90.0, fi = floor(k);
          float lenN = (0.1 + 0.035 * hash12(vec2(fi, fs))) * (1.0 - q.x * 0.45);
          for (int sg = -1; sg <= 1; sg += 2) {
            float sgn = float(sg);
            // needle from (fi/60, 0) at angle 50deg forward
            vec2 a = vec2(fi / 90.0, 0.0), dir = normalize(vec2(0.55, 0.85 * sgn));
            vec2 r = vec2(q.x, stemY) - a;
            float t = dot(r, dir);
            float dd = length(r - dir * clamp(t, 0.0, lenN));
            if (t > 0.0 && t < lenN && dd < 0.0065) {
              vec3 g = mix(vec3(0.04, 0.09, 0.03), vec3(0.1, 0.17, 0.05), hash12(vec2(fi, fs + sgn)));
              col = vec4(g * (0.8 + 0.4 * t / lenN), 1.0);
            }
          }
        }
      }
      return col;
    }
    vec4 atlas(vec2 uv) {
      vec2 cell = floor(uv * 2.0), p = fract(uv * 2.0);
      float k = cell.x + cell.y * 2.0;
      if (k < 0.5) return cluster(p, 0.0);
      if (k < 1.5) return cluster(p, 1.0);
      if (k < 2.5) return needles(p);
      return cluster(p, 2.0);
    }`,
  grass: /* glsl */`
    vec4 tuft(vec2 p, float kind) {
      vec4 col = vec4(0.0);
      float N = kind < 1.5 ? 46.0 : 40.0;
      for (int i = 0; i < 48; i++) {
        float fi = float(i); if (fi >= N) break;
        vec2 r = hash22(vec2(fi, kind * 11.0 + 2.0)), r2 = hash22(vec2(fi * 3.1, kind * 5.0 + 9.0));
        float x0 = 0.5 + (r.x - 0.5) * 0.55;
        float h = 0.45 + r.y * 0.5;
        float lean = (r2.x - 0.5) * 0.5 + (x0 - 0.5) * 0.6;
        float t = p.y / h;
        if (t < 0.0 || t > 1.0) continue;
        float xc = x0 + lean * t * t;
        float w = (0.012 + r2.y * 0.008) * (1.0 - t * 0.92);
        if (abs(p.x - xc) < w) {
          vec3 base = kind < 0.5 ? vec3(0.07, 0.13, 0.025) : vec3(0.09, 0.12, 0.03);
          vec3 tip = kind < 0.5 ? mix(vec3(0.2, 0.3, 0.06), vec3(0.3, 0.32, 0.1), r2.x) : mix(vec3(0.42, 0.36, 0.17), vec3(0.55, 0.47, 0.25), r2.x);
          vec3 g = mix(base, tip, smoothstep(0.1, 1.0, t));
          g *= 0.85 + 0.3 * (p.x - xc + w) / (2.0 * w);
          col = vec4(g, 1.0);
        }
      }
      if (kind > 0.5 && kind < 1.5) { // seed heads on dry grass
        for (int i = 0; i < 6; i++) {
          vec2 r = hash22(vec2(float(i), 77.0));
          vec2 c = vec2(0.3 + r.x * 0.4, 0.82 + r.y * 0.14);
          vec2 q = (p - c) * vec2(1.0, 0.4);
          if (length(q) < 0.012) col = vec4(0.5, 0.42, 0.25, 1.0);
        }
      }
      return col;
    }
    vec4 fern(vec2 p) {
      vec4 col = vec4(0.0);
      for (int f = 0; f < 5; f++) {
        float ff = float(f);
        float ang = 1.5708 + (ff - 2.0) * 0.42;
        vec2 d = vec2(cos(ang), sin(ang)), n = vec2(-d.y, d.x);
        vec2 q = p - vec2(0.5, 0.02);
        float t = dot(q, d), s = dot(q, n);
        float L = 0.85 - abs(ff - 2.0) * 0.12;
        s -= t * t * 0.25 * (ff - 2.0) * 0.4; // droop
        if (t < 0.0 || t > L) continue;
        if (abs(s) < 0.006) col = vec4(0.08, 0.12, 0.03, 1.0);
        float k = t * 34.0, fi = floor(k), fr = fract(k);
        float pl = (0.1 * (1.0 - t / L) + 0.015) * (0.7 + 0.3 * sin(fi));
        float leaf = abs(s) < pl && fr > 0.15 && fr < 0.85 ? 1.0 : 0.0;
        if (leaf > 0.5) {
          vec3 g = mix(vec3(0.06, 0.13, 0.03), vec3(0.15, 0.24, 0.05), hash12(vec2(fi, ff)));
          col = vec4(g * (0.8 + 0.4 * (1.0 - abs(s) / pl)), 1.0);
        }
      }
      return col;
    }
    vec4 flowers(vec2 p) {
      vec4 col = tuft(p, 0.0);
      for (int i = 0; i < 7; i++) {
        vec2 r = hash22(vec2(float(i), 31.0)), r2 = hash22(vec2(float(i), 57.0));
        vec2 c = vec2(0.22 + r.x * 0.56, 0.5 + r.y * 0.42);
        float sx = abs(p.x - (c.x + (p.y - c.y) * 0.0));
        if (p.y < c.y && sx < 0.004) col = vec4(0.1, 0.16, 0.04, 1.0);
        float d = length(p - c);
        vec3 fc = r2.x < 0.33 ? vec3(0.8, 0.78, 0.7) : r2.x < 0.66 ? vec3(0.75, 0.55, 0.08) : vec3(0.35, 0.2, 0.5);
        if (d < 0.028) col = vec4(fc * (d < 0.01 ? 0.6 : 1.0), 1.0);
      }
      return col;
    }
    vec4 atlas(vec2 uv) {
      vec2 cell = floor(uv * 2.0), p = fract(uv * 2.0);
      p.x = 0.04 + p.x * 0.92; p.y = p.y * 1.02;
      float k = cell.x + cell.y * 2.0;
      if (k < 0.5) return tuft(p, 0.0);
      if (k < 1.5) return tuft(p, 1.0);
      if (k < 2.5) return fern(p);
      return flowers(p);
    }`,
};

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const MAT_FS = (body) => NOISE + body + /* glsl */`
void main() {
  vec2 uv = vUv;
  if (uMode < 0.5) { float h = H(uv); gl_FragColor = A(uv, h); }
  else {
    float h = H(uv), hx = H(uv + vec2(uTexel.x, 0.0)), hy = H(uv + vec2(0.0, uTexel.y));
    float hx2 = H(uv - vec2(uTexel.x, 0.0)), hy2 = H(uv - vec2(0.0, uTexel.y));
    float s = 5.0;
    vec3 n = normalize(vec3((hx2 - hx) * s / (uTexel.x * 512.0), (hy2 - hy) * s / (uTexel.y * 512.0), 1.0));
    float cav = clamp(1.0 - ((hx + hx2 + hy + hy2) * 0.25 - h) * 6.0, 0.4, 1.0);
    gl_FragColor = vec4(n.xy * 0.5 + 0.5, cav, h);
  }
}`;
const ATLAS_FS = (body) => NOISE + body + /* glsl */`
void main() { vec4 c = atlas(vUv); gl_FragColor = c.a > 0.5 ? vec4(c.rgb, 1.0) : vec4(0.12, 0.14, 0.06, 0.0); }`;

let _cache = null;
export function getWorldTextures(quality) {
  if (_cache) return _cache;
  const r = _renderer;
  if (!r) throw new Error('texgen: renderer not set (createRenderer must run first)');
  const t0 = performance.now();
  const S = quality === 'low' ? 512 : 1024;
  const SA = quality === 'low' ? 512 : 1024;
  const aniso = Math.min(r.capabilities.getMaxAnisotropy(), quality === 'low' ? 4 : 8);
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const prevRT = r.getRenderTarget(), prevAuto = r.autoClear, prevXR = r.xr.enabled;
  r.xr.enabled = false;
  const makeRT = (size, srgb) => {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter,
      generateMipmaps: true, depthBuffer: false, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: aniso,
    });
    return rt;
  };
  const run = (mat, rt, mode) => {
    mat.uniforms.uMode.value = mode;
    quad.material = mat;
    r.setRenderTarget(rt);
    r.render(scene, cam);
  };
  const out = {};
  for (const [name, body] of Object.entries(MATS)) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: MAT_FS(body), depthTest: false, depthWrite: false,
      uniforms: { uMode: { value: 0 }, uTexel: { value: new THREE.Vector2(1 / S, 1 / S) }, uSeed: { value: name.length * 3.7 } },
    });
    const alb = makeRT(S, true), nrm = makeRT(S, false);
    run(mat, alb, 0); run(mat, nrm, 1);
    mat.dispose();
    out[name] = { alb: alb.texture, nrm: nrm.texture, _rts: [alb, nrm] };
  }
  for (const [name, body] of Object.entries(ATLAS)) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: ATLAS_FS(body), depthTest: false, depthWrite: false,
      uniforms: { uMode: { value: 0 }, uTexel: { value: new THREE.Vector2(1 / SA, 1 / SA) }, uSeed: { value: 1 } },
    });
    const rt = makeRT(SA, true);
    rt.texture.wrapS = rt.texture.wrapT = THREE.ClampToEdgeWrapping;
    run(mat, rt, 0);
    mat.dispose();
    out[name] = { alb: rt.texture, _rts: [rt] };
  }
  r.setRenderTarget(prevRT); r.autoClear = prevAuto; r.xr.enabled = prevXR;
  quad.geometry.dispose();
  out.ms = performance.now() - t0;
  _cache = out;
  return out;
}
