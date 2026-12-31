// Shared PBR helpers: texture uniforms, triplanar sampling with whiteout normal blending, and an
// onBeforeCompile patch that turns a MeshStandardMaterial into a world-space triplanar PBR material.
import * as THREE from 'three';
import { WORLD_UNIFORMS } from './noisetex.js';

export const PBR_GLSL = /* glsl */`
vec3 tsN(vec4 n, float s) { vec2 xy = (n.xy * 2.0 - 1.0) * s; return vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy)))); }
// world normal perturbed by a texture projected along +Y (UDN)
vec3 perturbY(vec3 N, vec4 n, float s) { vec3 t = tsN(n, s); return normalize(vec3(N.x + t.x, N.y, N.z + t.y)); }
// triplanar sample: returns albedo/rough in A, height in H.w channel, world normal in nW
void triplanar(sampler2D tA, sampler2D tN, vec3 p, vec3 N, vec2 scale, float ns, out vec4 A, out vec4 NN, out vec3 nW) {
  vec3 w = pow(abs(N), vec3(4.0)); w /= (w.x + w.y + w.z);
  vec2 uvY = p.xz * scale.x;
  vec4 aY = texture(tA, uvY), nY = texture(tN, uvY);
  vec3 tY = tsN(nY, ns);
  vec3 wY = vec3(tY.x + N.x, abs(tY.z) * N.y, tY.y + N.z);
#ifdef PBR_LOW
  // biplanar: +Y and the dominant side axis only
  bool useX = w.x > w.z;
  vec2 uvS = useX ? vec2(p.z * scale.x, p.y * scale.y) : vec2(p.x * scale.x, p.y * scale.y);
  vec4 aS = texture(tA, uvS), nS = texture(tN, uvS);
  vec3 tS = tsN(nS, ns);
  vec3 wS = useX ? vec3(abs(tS.z) * N.x, tS.y + N.y, tS.x + N.z) : vec3(tS.x + N.x, tS.y + N.y, abs(tS.z) * N.z);
  float ws = useX ? w.x + w.z : w.x + w.z;
  A = aY * w.y + aS * ws; NN = nY * w.y + nS * ws;
  nW = normalize(wY * w.y + wS * ws);
#else
  vec2 uvX = vec2(p.z * scale.x, p.y * scale.y), uvZ = vec2(p.x * scale.x, p.y * scale.y);
  vec4 aX = texture(tA, uvX), nX = texture(tN, uvX), aZ = texture(tA, uvZ), nZ = texture(tN, uvZ);
  vec3 tX = tsN(nX, ns), tZ = tsN(nZ, ns);
  vec3 wX = vec3(abs(tX.z) * N.x, tX.y + N.y, tX.x + N.z);
  vec3 wZ = vec3(tZ.x + N.x, tZ.y + N.y, abs(tZ.z) * N.z);
  A = aX * w.x + aY * w.y + aZ * w.z; NN = nX * w.x + nY * w.y + nZ * w.z;
  nW = normalize(wX * w.x + wY * w.y + wZ * w.z);
#endif
}
`;

// Material sets become uniforms named t<Name>A / t<Name>N.
export function texUniforms(tex, names) {
  const u = {};
  for (const n of names) {
    const k = n[0].toUpperCase() + n.slice(1);
    u['t' + k + 'A'] = { value: tex[n].alb };
    if (tex[n].nrm) u['t' + k + 'N'] = { value: tex[n].nrm };
  }
  return u;
}
export const texDecl = (names) => names.map((n) => { const k = n[0].toUpperCase() + n.slice(1); return `uniform sampler2D t${k}A; uniform sampler2D t${k}N;`; }).join('\n');

// World-space triplanar PBR for props (rocks, landmarks). `body` is GLSL that must set:
//   vec4 pA (albedo rgb + rough a), vec4 pN (normal tex sample, for cavity in .b), vec3 pW (world normal)
// using vTW (world position), vTN (world normal), vC (vertex colour, if any) and the declared samplers.
export function triplanarMaterial({ tex, names, body, low, opts = {}, sway = false, extraVert = '', vertexColors = true }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors, ...opts });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, texUniforms(tex, names), { uTime: WORLD_UNIFORMS.uTime, uNoise: WORLD_UNIFORMS.uNoise });
    if (low) sh.defines = { ...(sh.defines || {}), PBR_LOW: '' };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vTW; varying vec3 vTN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${extraVert}
        #ifdef USE_INSTANCING
          vTW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          vTN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vTW = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vTN = normalize(mat3(modelMatrix) * objectNormal);
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uNoise; uniform float uTime; varying vec3 vTW; varying vec3 vTN;\n${texDecl(names)}\n${PBR_GLSL}`)
      .replace('#include <map_fragment>', `vec4 pA; vec4 pN; vec3 pW;\n{ ${body} }\n diffuseColor.rgb *= pA.rgb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pA.a;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(pW, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', '{ float cav = mix(1.0, pN.b, 0.85); reflectedLight.indirectDiffuse *= cav; reflectedLight.indirectSpecular *= cav; reflectedLight.directDiffuse *= mix(1.0, cav, 0.4); }');
  };
  return m;
}
