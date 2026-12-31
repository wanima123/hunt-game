// Camera-following GPU grass patch made of alpha-tested cards from the generated grass atlas
// (lush tufts, dry tufts with seed heads, ferns, wildflowers). A fixed N x N grid of clumps wraps
// toroidally around a point ahead of the camera; each clump reads height / density / masks from the
// shared map texture and tints itself with the same macro variation the terrain uses.
import * as THREE from 'three';
import { WORLD_UNIFORMS, WORLD_GLSL } from './noisetex.js';

const CFG = {
  low: [{ N: 72, sp: 0.34, quads: 2 }, { N: 40, sp: 0.9, quads: 2, far: true }],
  mid: [{ N: 120, sp: 0.27, quads: 3 }, { N: 70, sp: 0.75, quads: 2, far: true }],
  high: [{ N: 150, sp: 0.24, quads: 3 }, { N: 84, sp: 0.7, quads: 2, far: true }],
};

function clumpGeometry(quads) {
  const pos = [], uv = [], idx = [];
  for (let q = 0; q < quads; q++) {
    const a = (q / quads) * Math.PI + 0.3, c = Math.cos(a), s = Math.sin(a), b = pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const x = u - 0.5; pos.push(x * c, v, x * s); uv.push(u, v); }
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

export function createGrass(group, quality, TEX) {
  const cfgs = CFG[quality] || CFG.mid;
  const near = makePatch(group, cfgs[0], null, TEX);
  const far = makePatch(group, cfgs[1], near.R, TEX);
  return {
    meshes: [near.mesh, far.mesh],
    aoExclude: (on) => { near.aoExclude(on); far.aoExclude(on); },
    update(time, a, b) { near.update(a, b); far.update(a, b); },
  };
}

function makePatch(group, cfg, nearR, TEX) {
  const H = cfg.N * cfg.sp * 0.5, R = H * 0.98;
  const geo = clumpGeometry(cfg.quads);
  const COUNT = cfg.N * cfg.N;
  geo.instanceCount = COUNT;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const U = {
    uPatch: { value: new THREE.Vector4(0, 0, cfg.sp, cfg.N) },
    uPush: { value: new THREE.Vector4(0, 0, 0, 0) },
    uPush2: { value: new THREE.Vector4(0, 0, 0, 0) },
    uCamPos: { value: new THREE.Vector3() },
    uFade: { value: new THREE.Vector2(R * (cfg.far ? 0.6 : 0.55), R) },
    uFadeIn: { value: new THREE.Vector2(nearR ? nearR * 0.55 : -2, nearR ? nearR * 0.9 : -1) },
    uScale: { value: new THREE.Vector2(cfg.far ? 1.55 : 1, cfg.far ? 1.5 : 1) },
    tGrass: { value: TEX.grass.alb },
    uAtlasSize: { value: TEX.grass.alb.image.width || 512 },
  };
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, WORLD_UNIFORMS, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        ${WORLD_GLSL}
        uniform vec4 uPatch; uniform vec4 uPush; uniform vec4 uPush2; uniform vec3 uCamPos; uniform vec2 uFade; uniform vec2 uFadeIn; uniform vec2 uScale;
        varying vec3 vGTint; varying vec2 vGUv; varying vec2 vGXZ; varying float vGv;
        vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        float gN = uPatch.w, gSp = uPatch.z;
        float iid = float(gl_InstanceID);
        vec2 cell = vec2(mod(iid, gN), floor(iid / gN));
        vec2 org = uPatch.xy / gSp - 0.5 * gN;
        vec2 widx = cell + gN * ceil((org - cell) / gN);
        vec2 hh = hash22(widx), hh2 = hash22(widx + 17.31), hh3 = hash22(widx + 41.7);
        vec2 wxz = (widx + hh) * gSp;
        vec4 M = mapAt(wxz);
        float dist = length(wxz - uCamPos.xz);
        float fade = (1.0 - smoothstep(uFade.x, uFade.y, dist)) * smoothstep(uFadeIn.x, uFadeIn.y, dist);
        float dens = min(M.g, 1.0) * M.a;
        float lush = clamp((M.g - 1.0) * 4.0, 0.0, 1.0);
        float alive = step(hh2.x, dens * 1.3);
        vec4 mac = texture(uNoise, wxz * 0.0035);
        float dry = clamp(smoothstep(0.45, 0.8, mac.r) + max(-M.b, 0.0) * 2.0, 0.0, 1.0);
        // atlas cell: 0 lush tuft, 1 dry tuft, 2 fern, 3 flowers
        float k = 0.0;
        if (hh3.x < dry * 0.75 + 0.08) k = 1.0;
        else if (lush > 0.3 && hh3.y < 0.45) k = 2.0;
        else if (lush < 0.3 && M.g > 0.55 && hh3.y < 0.07) k = 3.0;
        float hgt = uScale.x * mix(0.32, 0.62, min(M.g, 1.2)) * (0.75 + 0.5 * hh2.y) * smoothstep(0.04, 0.35, dens) * fade * alive;
        if (k > 1.5 && k < 2.5) hgt *= 1.35;
        float ang = hh.x * 6.2832;
        float ca = cos(ang), sa = sin(ang);
        float t = position.y;
        float wS = uScale.y * (1.0 + dist * 0.02) * min(1.0, hgt * 4.0) * (k > 1.5 && k < 2.5 ? 1.25 : 1.0);
        vec3 lp = vec3(position.x * wS * hgt * 1.15, position.y * hgt, position.z * wS * hgt * 1.15);
        vec3 rp = vec3(lp.x * ca + lp.z * sa, lp.y, -lp.x * sa + lp.z * ca);
        float gust = texture(uNoise, wxz * 0.014 - uTime * vec2(0.03, 0.017)).r;
        float sway = (gust - 0.38) * 1.2 + sin(uTime * 2.3 + wxz.x * 0.55 + wxz.y * 0.31) * 0.12;
        vec2 D = vec2(0.85, 0.5) * sway * 0.5 * hgt;
        float flat_ = 0.0;
        for (int i = 0; i < 2; i++) {
          vec4 P = i == 0 ? uPush : uPush2;
          vec2 d = wxz - P.xy; float dl = length(d);
          float f = (1.0 - smoothstep(0.0, P.z, dl)) * P.w;
          D += (dl > 0.001 ? d / dl : vec2(0.0)) * f * 0.9 * hgt;
          flat_ = max(flat_, f);
        }
        rp.xz += D * t * t;
        rp.y *= inversesqrt(1.0 + dot(D, D) / (hgt * hgt + 1e-4)) * (1.0 - flat_ * 0.35);
        vec3 gPos = vec3(wxz.x, M.r - 0.03, wxz.y) + rp;
        vec3 objectNormal = normalize(vec3(sa * 0.25, 1.0, ca * 0.25));
        vGTint = mix(vec3(1.0), vec3(1.35, 1.1, 0.7), smoothstep(0.45, 0.8, mac.r) * 0.7) * (0.85 + 0.3 * mac.a) * (0.85 + 0.3 * hh2.y);
        vGUv = vec2(mod(k, 2.0), floor(k / 2.0)) * 0.5 + uv * 0.5;
        vGXZ = wxz; vGv = t;
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3( tangent.xyz );
        #endif`)
      .replace('#include <begin_vertex>', 'vec3 transformed = gPos;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        ${WORLD_GLSL}
        uniform sampler2D tGrass; uniform float uAtlasSize;
        varying vec3 vGTint; varying vec2 vGUv; varying vec2 vGXZ; varying float vGv;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec4 gc = texture(tGrass, vGUv);
        // keep coverage stable across mip levels (alpha-tested foliage otherwise thins out with distance)
        vec2 dx = dFdx(vGUv * uAtlasSize), dy = dFdy(vGUv * uAtlasSize);
        float lod = 0.5 * log2(max(dot(dx, dx), dot(dy, dy)));
        float a = gc.a * (1.0 + max(lod, 0.0) * 0.3);
        if (a < 0.5) discard;
        diffuseColor.rgb = gc.rgb * vGTint * mix(0.45, 1.0, smoothstep(0.0, 0.6, vGv));`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directDiffuse *= cloudShade(vGXZ);');
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'grass';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  const fwd = new THREE.Vector3();
  mesh.onBeforeRender = (renderer, scene, camera) => {
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1);
    fwd.normalize();
    U.uPatch.value.x = camera.position.x + fwd.x * H * 0.5;
    U.uPatch.value.y = camera.position.z + fwd.z * H * 0.5;
    U.uCamPos.value.copy(camera.position);
  };
  group.add(mesh);
  return {
    mesh, R, aoExclude: (on) => { geo.instanceCount = on ? 0 : COUNT; },
    update(a, b) {
      if (a) U.uPush.value.set(a.x, a.z, a.r, a.w);
      if (b) U.uPush2.value.set(b.x, b.z, b.r, b.w);
    },
  };
}
