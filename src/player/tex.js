// Hunter / weapon surface textures, generated once on the GPU at load and cached per quality.
// Each surface set = { map (sRGB albedo detail, ~1.0 mean so vertex colours keep the tint),
//                      normalMap (tangent space), orm (R = AO, G = roughness, B = metalness) }.
// Surfaces: leather (grain + stitching + wear), cloth (weave), skin (pores), hair (strands), metal (worn,
// scratches, rust in cavities), steel (polished, directional), shell (horn/chitin growth bands, chips),
// wood (grain), fur (alpha strand cards).
// The renderer comes from the world's texgen module (shared); without one (node tools) maps are skipped.
import * as THREE from 'three';
import { getTexRenderer } from '../world/texgen.js';

export function detectQuality() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('hq')) return q.get('hq'); // hunter-only override (tests / screenshots)
    if (q.get('q')) return q.get('q');
    const coarse = matchMedia('(pointer: coarse)').matches || q.has('touch');
    return q.has('test') || coarse ? 'low' : 'mid';
  } catch (_) { return 'mid'; }
}

const NOISE = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform float uMode; uniform vec2 uTexel;
vec2 hash22(vec2 p) { p = mod(p, 289.0); vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float hash12(vec2 p) { p = mod(p, 289.0); vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gn(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = hash22(mod(i, per)) * 2.0 - 1.0, b = hash22(mod(i + vec2(1, 0), per)) * 2.0 - 1.0;
  vec2 c = hash22(mod(i + vec2(0, 1), per)) * 2.0 - 1.0, d = hash22(mod(i + vec2(1, 1), per)) * 2.0 - 1.0;
  return mix(mix(dot(a, f), dot(b, f - vec2(1, 0)), u.x), mix(dot(c, f - vec2(0, 1)), dot(d, f - vec2(1, 1)), u.x), u.y) * 1.4;
}
float fbm(vec2 uv, vec2 base, int oct) {
  float s = 0.0, a = 0.5, n = 0.0; vec2 f = base;
  for (int i = 0; i < 6; i++) { if (i >= oct) break; s += a * gn(uv * f, f); n += a; a *= 0.5; f *= 2.0; }
  return s / n;
}
float ridged(vec2 uv, vec2 base, int oct) {
  float s = 0.0, a = 0.5, n = 0.0; vec2 f = base;
  for (int i = 0; i < 6; i++) { if (i >= oct) break; float r = 1.0 - abs(gn(uv * f, f)); s += a * r * r; n += a; a *= 0.5; f *= 2.0; }
  return s / n;
}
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
// Periodic scratch field: thin random line segments in a few directions.
float scratches(vec2 uv, float cells, float seed) {
  float s = 0.0;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    vec2 p = uv * cells, i = floor(p), f = fract(p);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(x, y), c = mod(i + o, vec2(cells));
      vec2 h = hash22(c + seed + fk * 13.1);
      if (h.x > 0.45) continue;
      float a = hash12(c + fk * 3.3 + seed) * 3.1416;
      vec2 d = vec2(cos(a), sin(a));
      vec2 q = f - o - h;
      float t = clamp(dot(q, d), -0.6, 0.6);
      float dd = length(q - d * t);
      s = max(s, smoothstep(0.018, 0.0, dd) * (0.4 + 0.6 * h.y));
    }
    cells *= 1.7;
  }
  return s;
}
`;

// Each body defines: float H(vec2 uv); vec3 ALB(vec2 uv, float h); float RGH(vec2 uv, float h); float MTL(vec2 uv, float h); float ALPHA(vec2 uv)
const SURF = {
  leather: /* glsl */`
    float stitch(vec2 uv) { float row = abs(fract(uv.y) - 0.07); float dash = smoothstep(0.35, 0.45, fract(uv.x * 26.0)) * smoothstep(0.95, 0.85, fract(uv.x * 26.0)); return smoothstep(0.011, 0.004, row) * dash; }
    float H(vec2 uv) {
      vec3 v = vor(uv, vec2(90.0));
      float pebble = smoothstep(0.0, 0.5, v.y - v.x);
      float wr = ridged(uv, vec2(4.0), 3);
      float groove = smoothstep(0.03, 0.0, abs(fract(uv.y) - 0.07) - 0.012) * 0.25;
      return sat(0.5 + pebble * 0.08 - wr * 0.2 + fbm(uv, vec2(14.0), 3) * 0.08 - groove + stitch(uv) * 0.35);
    }
    vec3 ALB(vec2 uv, float h) {
      float dirt = sat(fbm(uv, vec2(2.0), 4) * 0.9 + 0.45);
      float wear = sat((ridged(uv, vec2(4.0), 3) - 0.62) * 3.0);
      vec3 c = vec3(1.0) * (0.78 + 0.32 * h) * mix(0.72, 1.06, dirt) + wear * 0.12;
      return mix(c, vec3(1.25, 1.15, 0.95), stitch(uv) * 0.7);
    }
    float RGH(vec2 uv, float h) { return sat(0.58 + (1.0 - h) * 0.22 - sat((ridged(uv, vec2(4.0), 3) - 0.62) * 3.0) * 0.15); }
    float MTL(vec2 uv, float h) { return 0.0; }
    float ALPHA(vec2 uv) { return 1.0; }`,
  cloth: /* glsl */`
    float H(vec2 uv) {
      vec2 p = uv * 110.0;
      float wx = 0.5 + 0.5 * sin(p.x * 3.1416), wy = 0.5 + 0.5 * sin(p.y * 3.1416);
      float ck = mod(floor(p.x) + floor(p.y), 2.0);
      float weave = mix(wy * (0.6 + 0.4 * wx), wx * (0.6 + 0.4 * wy), ck);
      return sat(0.35 + weave * 0.35 + fbm(uv, vec2(40.0), 2) * 0.1 - ridged(uv, vec2(3.0), 3) * 0.12);
    }
    vec3 ALB(vec2 uv, float h) { float dirt = sat(fbm(uv, vec2(2.0), 4) * 0.9 + 0.5); return vec3(1.0) * (0.8 + 0.3 * h) * mix(0.7, 1.05, dirt); }
    float RGH(vec2 uv, float h) { return 0.9; }
    float MTL(vec2 uv, float h) { return 0.0; }
    float ALPHA(vec2 uv) { return 1.0; }`,
  skin: /* glsl */`
    float H(vec2 uv) { vec3 v = vor(uv, vec2(140.0)); float pore = smoothstep(0.0, 0.16, v.x); return sat(0.6 + pore * 0.1 + fbm(uv, vec2(12.0), 3) * 0.06); }
    vec3 ALB(vec2 uv, float h) { float m = fbm(uv, vec2(6.0), 3); return mix(vec3(1.0), vec3(1.06, 0.92, 0.9), sat(m + 0.5) * 0.6) * (0.95 + 0.08 * h); }
    float RGH(vec2 uv, float h) { return 0.48 + (1.0 - h) * 0.25; }
    float MTL(vec2 uv, float h) { return 0.0; }
    float ALPHA(vec2 uv) { return 1.0; }`,
  hair: /* glsl */`
    float H(vec2 uv) { float s = gn(vec2(uv.x * 160.0, uv.y * 3.0), vec2(160.0, 3.0)) * 0.6 + gn(vec2(uv.x * 320.0, uv.y * 5.0), vec2(320.0, 5.0)) * 0.4; return sat(0.5 + s * 0.5); }
    vec3 ALB(vec2 uv, float h) { return vec3(1.0) * (0.7 + 0.5 * h); }
    float RGH(vec2 uv, float h) { return 0.42 + (1.0 - h) * 0.25; }
    float MTL(vec2 uv, float h) { return 0.0; }
    float ALPHA(vec2 uv) { return 1.0; }`,
  metal: /* glsl */`
    float rust(vec2 uv) { return sat((fbm(uv, vec2(3.0), 5) - 0.18) * 3.0) * sat((fbm(uv + 0.37, vec2(9.0), 3) + 0.2) * 2.0); }
    float H(vec2 uv) {
      float fine = gn(vec2(uv.x * 220.0, uv.y * 30.0), vec2(220.0, 30.0)) * 0.03;
      float sc = scratches(uv, 14.0, 1.0);
      float pits = smoothstep(0.08, 0.0, vor(uv, vec2(70.0)).x) * sat(fbm(uv, vec2(4.0), 3) * 2.0);
      return sat(0.6 + fine + fbm(uv, vec2(5.0), 3) * 0.05 - sc * 0.12 - pits * 0.15 - rust(uv) * 0.08);
    }
    vec3 ALB(vec2 uv, float h) {
      float r = rust(uv), sc = scratches(uv, 14.0, 1.0);
      vec3 c = vec3(0.92) * (0.85 + 0.2 * h) + sc * 0.05;
      c *= mix(0.75, 1.0, sat(h * 1.6 - 0.2)); // grime in low spots
      return mix(c, vec3(0.55, 0.36, 0.22), r * 0.75);
    }
    float RGH(vec2 uv, float h) { return sat(0.34 + fbm(uv, vec2(6.0), 3) * 0.12 + rust(uv) * 0.45 - scratches(uv, 14.0, 1.0) * 0.08 + (1.0 - h) * 0.15); }
    float MTL(vec2 uv, float h) { return 1.0 - rust(uv) * 0.85; }
    float ALPHA(vec2 uv) { return 1.0; }`,
  steel: /* glsl */`
    float H(vec2 uv) {
      float streak = gn(vec2(uv.x * 3.0, uv.y * 300.0), vec2(3.0, 300.0)) * 0.5 + gn(vec2(uv.x * 7.0, uv.y * 700.0), vec2(7.0, 700.0)) * 0.5;
      return sat(0.55 + streak * 0.03 - scratches(uv, 6.0, 4.0) * 0.06);
    }
    vec3 ALB(vec2 uv, float h) { return vec3(0.97) * (0.92 + 0.12 * h); }
    float RGH(vec2 uv, float h) { float streak = gn(vec2(uv.x * 3.0, uv.y * 300.0), vec2(3.0, 300.0)); return sat(0.16 + streak * 0.06 + fbm(uv, vec2(4.0), 3) * 0.06 + scratches(uv, 6.0, 4.0) * 0.12); }
    float MTL(vec2 uv, float h) { return 1.0; }
    float ALPHA(vec2 uv) { return 1.0; }`,
  shell: /* glsl */`
    float bands(vec2 uv) { return 0.5 + 0.5 * sin((uv.y + fbm(uv, vec2(3.0), 3) * 0.25) * 6.2832 * 9.0); }
    float chips(vec2 uv) { vec3 v = vor(uv, vec2(18.0)); return smoothstep(0.04, 0.0, v.y - v.x) * step(0.85, v.z); }
    float H(vec2 uv) { return sat(0.55 + bands(uv) * 0.06 + fbm(uv, vec2(10.0), 3) * 0.12 - chips(uv) * 0.25); }
    vec3 ALB(vec2 uv, float h) { return vec3(1.0) * (0.82 + 0.22 * bands(uv)) * (0.9 + 0.15 * h) * (1.0 - chips(uv) * 0.25); }
    float RGH(vec2 uv, float h) { return sat(0.32 + fbm(uv, vec2(5.0), 3) * 0.12 + chips(uv) * 0.3); }
    float MTL(vec2 uv, float h) { return 0.0; }
    float ALPHA(vec2 uv) { return 1.0; }`,
  wood: /* glsl */`
    float grain(vec2 uv) { float w = uv.x * 16.0 + fbm(uv, vec2(3.0, 1.0), 4) * 2.5 + fbm(uv, vec2(1.0, 6.0), 2) * 0.6; return fract(w); }
    float H(vec2 uv) { float g = grain(uv); return sat(0.5 + smoothstep(0.0, 0.25, g) * smoothstep(1.0, 0.6, g) * 0.15 + gn(vec2(uv.x * 140.0, uv.y * 8.0), vec2(140.0, 8.0)) * 0.04); }
    vec3 ALB(vec2 uv, float h) { float g = grain(uv); return vec3(1.0) * mix(0.68, 1.08, smoothstep(0.0, 0.35, g)) * (0.92 + 0.1 * h); }
    float RGH(vec2 uv, float h) { return 0.62 + (1.0 - h) * 0.15; }
    float MTL(vec2 uv, float h) { return 0.0; }
    float ALPHA(vec2 uv) { return 1.0; }`,
  fur: /* glsl */`
    float strands(vec2 uv, out float shade) {
      float best = 0.0; shade = 0.0;
      for (int l = 0; l < 4; l++) {
        float fl = float(l);
        float cells = 9.0 + fl * 5.0;
        float x = uv.x * cells + gn(vec2(uv.y * 2.0, fl), vec2(2.0, 4.0)) * 0.6 * uv.y + fl * 0.37;
        float id = floor(x), fr = fract(x) - 0.5;
        float len = 0.55 + hash12(vec2(id, fl)) * 0.45;
        float t = uv.y / len;
        float w = 0.42 * (1.0 - t);
        float m = step(t, 1.0) * smoothstep(w, w * 0.4, abs(fr - (hash12(vec2(id, fl + 3.0)) - 0.5) * 0.3 * t));
        if (m > best) { best = m; shade = (0.6 + 0.4 * t) * (0.8 + 0.4 * hash12(vec2(id, fl + 7.0))); }
      }
      return best;
    }
    float H(vec2 uv) { float s; return strands(uv, s) * 0.6; }
    vec3 ALB(vec2 uv, float h) { float s; strands(uv, s); return vec3(1.0) * s; }
    float RGH(vec2 uv, float h) { return 0.8; }
    float MTL(vec2 uv, float h) { return 0.0; }
    float ALPHA(vec2 uv) { float s; return strands(uv, s); }`,
};

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FS = (body, nstr) => NOISE + body + /* glsl */`
void main() {
  vec2 uv = vUv;
  float h = H(uv);
  if (uMode < 0.5) gl_FragColor = vec4(ALB(uv, h), ALPHA(uv));
  else if (uMode < 1.5) {
    float hx = H(uv + vec2(uTexel.x, 0.0)), hy = H(uv + vec2(0.0, uTexel.y));
    float hx2 = H(uv - vec2(uTexel.x, 0.0)), hy2 = H(uv - vec2(0.0, uTexel.y));
    vec3 n = normalize(vec3((hx2 - hx) * ${nstr}, (hy2 - hy) * ${nstr}, 1.0));
    gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
  } else {
    float hx = H(uv + vec2(uTexel.x * 2.0, 0.0)), hx2 = H(uv - vec2(uTexel.x * 2.0, 0.0)), hy = H(uv + vec2(0.0, uTexel.y * 2.0)), hy2 = H(uv - vec2(0.0, uTexel.y * 2.0));
    float ao = clamp(1.0 - ((hx + hx2 + hy + hy2) * 0.25 - h) * 5.0, 0.55, 1.0);
    gl_FragColor = vec4(ao, RGH(uv, h), MTL(uv, h), 1.0);
  }
}`;
const NSTR = { leather: '6.0', cloth: '10.0', skin: '5.0', hair: '10.0', metal: '7.0', steel: '6.0', shell: '7.0', wood: '10.0', fur: '6.0' };

const _cache = {};
export function getHunterTextures(quality = 'mid') {
  if (_cache[quality] !== undefined) return _cache[quality];
  const r = getTexRenderer();
  if (!r) return (_cache[quality] = null);
  const S = quality === 'low' ? 256 : 512;
  const aniso = Math.min(r.capabilities.getMaxAnisotropy(), quality === 'low' ? 2 : 8);
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const prevRT = r.getRenderTarget(), prevXR = r.xr.enabled;
  r.xr.enabled = false;
  const makeRT = (srgb, clamp) => new THREE.WebGLRenderTarget(S, S, {
    wrapS: clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping, wrapT: clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping,
    magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: false,
    colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: aniso,
  });
  const out = {};
  for (const [name, body] of Object.entries(SURF)) {
    const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS(body, NSTR[name]), depthTest: false, depthWrite: false, uniforms: { uMode: { value: 0 }, uTexel: { value: new THREE.Vector2(1 / S, 1 / S) } } });
    const clamp = name === 'fur';
    const rts = [makeRT(true, clamp), makeRT(false, clamp), makeRT(false, clamp)];
    quad.material = mat;
    for (let m = 0; m < 3; m++) { mat.uniforms.uMode.value = m; r.setRenderTarget(rts[m]); r.render(scene, cam); }
    mat.dispose();
    out[name] = { map: rts[0].texture, normalMap: rts[1].texture, orm: rts[2].texture, _rts: rts };
  }
  r.setRenderTarget(prevRT); r.xr.enabled = prevXR;
  quad.geometry.dispose();
  return (_cache[quality] = out);
}

// UV density (texture repeats per metre) used by the box projection in Parts.merge.
export const UV_DENSITY = { leather: 3.2, cloth: 5, skin: 7, hair: 6, metal: 2.6, steel: 2.2, shell: 3, wood: 3.2, fur: 1, eye: 1 };

const BASE = {
  leather: { roughness: 0.7, metalness: 0 }, cloth: { roughness: 0.9, metalness: 0 }, skin: { roughness: 0.55, metalness: 0 },
  hair: { roughness: 0.5, metalness: 0 }, metal: { roughness: 0.4, metalness: 0.9 }, steel: { roughness: 0.2, metalness: 1 },
  shell: { roughness: 0.4, metalness: 0 }, wood: { roughness: 0.65, metalness: 0 }, fur: { roughness: 0.85, metalness: 0 },
};
const _mats = {};
// Shared materials per quality: { leather, cloth, skin, hair, metal, steel, shell, wood, fur, eye } (+ legacy soft/hard aliases).
export function getHunterMats(quality = detectQuality()) {
  if (_mats[quality]) return _mats[quality];
  const T = getHunterTextures(quality);
  const M = {};
  for (const name of Object.keys(BASE)) {
    const o = { vertexColors: true, ...BASE[name] };
    if (T && T[name]) {
      const t = T[name];
      Object.assign(o, { map: t.map, normalMap: t.normalMap, roughnessMap: t.orm, metalnessMap: t.orm, aoMap: t.orm, roughness: 1, metalness: 1, aoMapIntensity: 0.9 });
      o.normalScale = new THREE.Vector2(1, 1).multiplyScalar(name === 'skin' ? 0.5 : name === 'steel' ? 0.4 : 1);
    }
    if (name === 'fur') Object.assign(o, { alphaTest: 0.45, side: THREE.DoubleSide, transparent: false });
    if (name === 'skin') Object.assign(o, { emissive: new THREE.Color('#5a2014'), emissiveIntensity: 0.06 }); // a touch of warmth in shadow
    M[name] = new THREE.MeshStandardMaterial(o);
  }
  M.eye = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0 });
  M.soft = M.leather; M.hard = M.shell;
  return (_mats[quality] = M);
}
