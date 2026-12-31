// Multi-area hunting ground: chunked heightfield terrain (shader-detailed), GPU grass, per-area props with
// distance culling, backdrop, motes. Layout / walkable field / navigation live in layout.js.
import * as THREE from 'three';
import { makeNoise2D } from '../core/noise.js';
import { makeRng, smooth, clamp } from '../core/mathx.js';
import { getNoiseTexture, WORLD_UNIFORMS, WORLD_GLSL } from './noisetex.js';
import { createGrass } from './grass.js';
import { createProps } from './props.js';
import { createBackdrop } from './backdrop.js';
import { createMotes } from './motes.js';
import { createLayout } from './layout.js';
import { createDestruction } from './destruct.js';
import { getWorldTextures } from './texgen.js';
import { PBR_GLSL, texUniforms, texDecl } from './pbr.js';

export const ARENA_R = 36; // legacy export (radius of area 1); callers should use world.areas instead

const CFG = {
  low: { sp: 48 / 26, chunkCull: 165, areaCull: 72 },
  mid: { sp: 48 / 40, chunkCull: 260, areaCull: 120 },
  high: { sp: 48 / 48, chunkCull: 320, areaCull: 170 },
};

export function createWorld(scene, quality, seed = 7) {
  const cfg = CFG[quality] || CFG.mid;
  const noise = makeNoise2D(seed);
  const rng = makeRng(seed * 31 + 1);
  const L = createLayout(noise);
  const { heightAt, evalField, walkW, areas, byId, cors, wf, bounds } = L;
  const normalAt = (x, z, out = new THREE.Vector3()) => L.normalAt(x, z, out);
  const group = new THREE.Group();
  group.name = 'world';
  scene.add(group);

  // ---- Masks ----
  const segDist = (x, z, a, b) => {
    const vx = b[0] - a[0], vz = b[1] - a[1];
    const t = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz), 0, 1);
    return Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t);
  };
  const PATHS = [...cors.map((c) => c.points), [[L.spawn.x, L.spawn.z - 4], [byId.get(1).cx, byId.get(1).cz]]];
  const pathMask = (x, z) => {
    let d = 1e9;
    for (const P of PATHS) for (let i = 0; i < P.length - 1; i++) d = Math.min(d, segDist(x, z, P[i], P[i + 1]));
    if (d > 6) return 0;
    const w = 1.3 + noise(x * 0.09 + 11, z * 0.09) * 0.6;
    return 1 - smooth(clamp((d - w) / 1.6, 0, 1));
  };
  const nest = byId.get(L.nestArea);
  // Per-texel ground data: grass (ground colour 0..1, >1 = lush tall grass), path (+) / scorch (-)
  const groundAt = (x, z, f) => {
    const d = noise.fbm(x * 0.045 + 40, z * 0.045 - 13, 3);
    const a = f.area ? byId.get(f.area) : null;
    let g = clamp(0.85 + d * 1.7, 0, 1), lush = 1, scorch = 0;
    if (a?.mood === 'forest') { g = clamp(0.95 + d * 1.2, 0, 1); lush = 1.25; }
    if (a?.mood === 'water') { g = clamp(1.0 + d * 1.4, 0, 1); lush = 1.2; }
    const nd = Math.hypot(x - nest.cx, z - nest.cz);
    if (nd < nest.r + 14) {
      scorch = clamp(1 - smooth(clamp((nd - 7) / 16, 0, 1)) + noise(x * 0.12, z * 0.12) * 0.35, 0, 1) * (1 - smooth(clamp((nd - nest.r) / 10, 0, 1)));
      g *= clamp(0.55 + d, 0, 1) * (1 - scorch);
      lush = 0.8;
    }
    g *= smooth(clamp((f.W + 0.5) / 2.5, 0, 1)); // thin out at the foot of walls
    const p = pathMask(x, z);
    if (x > -116 && x < -50 && z > 22 && z < 92) { const sd = L.streamDist(x, z); if (sd < 3) g *= smooth(clamp((sd - 1.2) / 1.8, 0, 1)); }
    const pd = Math.hypot(x - wf.x, z - wf.z);
    if (pd < wf.poolR + 0.8) g = 0;
    return { g: g * (1 - p * 0.92) * lush, b: p > scorch ? p : -scorch };
  };

  const colliders = [];
  const obstacles = []; // {x,z,r}: grass-free circles (rocks, landmarks, trunks)

  // ---- Shared textures ----
  WORLD_UNIFORMS.uNoise.value = getNoiseTexture();

  // ---- Per-area groups (distance culled) ----
  const areaGroups = new Map();
  for (const a of areas) {
    const g = new THREE.Group();
    g.name = 'area' + a.id;
    g.userData.area = a;
    group.add(g);
    areaGroups.set(a.id, g);
  }
  const nearestArea = (x, z) => {
    let best = null, bd = Infinity;
    for (const a of areas) { const d = Math.hypot(x - a.cx, z - a.cz) - a.r; if (d < bd) { bd = d; best = a; } }
    return best;
  };

  // ---- Props first (they add colliders/obstacles used by the grass map) ----
  const TEX = getWorldTextures(quality);
  const low = quality === 'low';
  const props = createProps({ quality, L, heightAt, normalAt, noise, rng, colliders, obstacles, areaGroups, nearestArea, pathMask, TEX });
  const destr = createDestruction({ props, heightAt, areaAt: L.areaAt, walkW, colliders, group });

  // ---- Map texture over the walkable bounds: R height, G grass, B path(+)/scorch(-), A grass-blade mask ----
  const M0X = bounds.minX - 10, M0Z = bounds.minZ - 10, MSX = bounds.maxX - bounds.minX + 20, MSZ = bounds.maxZ - bounds.minZ + 20;
  const MW = 384, MH = Math.round((MW * MSZ) / MSX);
  const tx = MSX / MW, tz = MSZ / MH;
  const mapData = new Uint16Array(MW * MH * 4);
  const toH = THREE.DataUtils.toHalfFloat;
  const obsGrid = new Float32Array(MW * MH).fill(1);
  for (const o of obstacles) {
    const r = o.r + 0.3;
    const x0 = Math.max(0, Math.floor((o.x - r - M0X) / tx)), x1 = Math.min(MW - 1, Math.ceil((o.x + r - M0X) / tx));
    const z0 = Math.max(0, Math.floor((o.z - r - M0Z) / tz)), z1 = Math.min(MH - 1, Math.ceil((o.z + r - M0Z) / tz));
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const x = M0X + (i + 0.5) * tx, z = M0Z + (j + 0.5) * tz;
      const d = Math.hypot(x - o.x, z - o.z);
      const k = clamp((d - o.r * 0.75) / (r - o.r * 0.75), 0, 1);
      obsGrid[j * MW + i] = Math.min(obsGrid[j * MW + i], k);
    }
  }
  const hSkip = toH(-50), gTop = toH(0.6), zero = toH(0);
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
    const x = M0X + (i + 0.5) * tx, z = M0Z + (j + 0.5) * tz;
    const k = (j * MW + i) * 4;
    const f = evalField(x, z, false);
    if (f.W < -4) { mapData[k] = hSkip; mapData[k + 1] = gTop; mapData[k + 2] = zero; mapData[k + 3] = zero; continue; }
    const W = f.W, area = f.area;
    const gd = groundAt(x, z, { W, area });
    mapData[k] = toH(heightAt(x, z));
    mapData[k + 1] = toH(gd.g);
    mapData[k + 2] = toH(gd.b);
    mapData[k + 3] = toH(W > -1 ? obsGrid[j * MW + i] : 0);
  }
  const mapTex = new THREE.DataTexture(mapData, MW, MH, THREE.RGBAFormat, THREE.HalfFloatType);
  mapTex.magFilter = mapTex.minFilter = THREE.LinearFilter;
  mapTex.wrapS = mapTex.wrapT = THREE.ClampToEdgeWrapping;
  mapTex.needsUpdate = true;
  WORLD_UNIFORMS.uMap.value = mapTex;
  WORLD_UNIFORMS.uMapXf.value.set(M0X, M0Z, 1 / MSX, 1 / MSZ);

  // ---- Terrain: 48 m chunks on one global grid (seamless; analytic-grid normals); distance culled ----
  const TNAMES = ['turf', 'dirt', 'rock', 'moss'];
  const streamU = L.stream.points.map(([x, z]) => new THREE.Vector2(x, z));
  const terrainMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  terrainMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, WORLD_UNIFORMS, texUniforms(TEX, TNAMES), {
      uStream: { value: streamU }, uPool: { value: new THREE.Vector4(wf.x, wf.z, wf.poolR + 1.2, wf.level) },
    });
    if (low) sh.defines = { ...(sh.defines || {}), PBR_LOW: '' };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vWN;\n${WORLD_GLSL}\n${texDecl(TNAMES)}\nuniform vec2 uStream[${streamU.length}]; uniform vec4 uPool;\n${PBR_GLSL}
        float segD(vec2 p, vec2 a, vec2 b) { vec2 v = b - a; float t = clamp(dot(p - a, v) / dot(v, v), 0.0, 1.0); return length(p - a - v * t); }`)
      .replace('#include <map_fragment>', /* glsl */`
        vec2 xz = vWPos.xz;
        vec3 Nw = normalize(vWN);
        vec4 M = mapAt(xz);
        float grass = min(M.g, 1.0), lush = clamp((M.g - 1.0) * 4.0, 0.0, 1.0);
        float path = max(M.b, 0.0), scorch = max(-M.b, 0.0);
        vec4 mac = texture(uNoise, xz * 0.0035), mac2 = texture(uNoise, xz * 0.021 + 0.37);
        // --- grass turf (two rotated scales on PC to kill tiling) ---
        vec2 uvT = xz * 0.42;
        vec4 tA = texture(tTurfA, uvT), tN = texture(tTurfN, uvT);
      #ifndef PBR_LOW
        vec2 uvT2 = mat2(0.8, 0.6, -0.6, 0.8) * xz * 0.16 + 0.5;
        vec4 tA2 = texture(tTurfA, uvT2), tN2 = texture(tTurfN, uvT2);
        float tb = smoothstep(0.3, 0.7, mac2.g);
        tA = mix(tA, tA2, tb * 0.6); tN = mix(tN, tN2, tb * 0.6);
      #endif
        // dry / lush hue drift across the field (shared with the grass cards)
        tA.rgb *= mix(vec3(1.0), vec3(1.35, 1.1, 0.7), smoothstep(0.45, 0.8, mac.r) * 0.7);
        tA.rgb *= 0.85 + 0.3 * mac.a;
        // --- dirt / path ---
        vec2 uvD = xz * 0.33;
        vec4 dA = texture(tDirtA, uvD), dN = texture(tDirtN, uvD);
        dA.rgb *= mix(1.0, 1.25, path) * (0.85 + 0.3 * mac2.r);
        float dBase = clamp(1.0 - grass * 1.1 + path * 0.7, 0.0, 1.0);
        float dAmt = smoothstep(0.42, 0.58, dBase + (mac2.g - 0.5) * 0.3 + (dN.a - tN.a) * 0.55);
        vec4 gA = mix(tA, dA, dAmt), gN = mix(tN, dN, dAmt);
        // --- forest moss floor ---
      #ifndef PBR_LOW
        if (lush > 0.01) {
          vec4 mA = texture(tMossA, xz * 0.5), mN = texture(tMossN, xz * 0.5);
          float mAmt = lush * smoothstep(0.45, 0.6, mac2.b + (mN.a - gN.a) * 0.4) * (1.0 - dAmt * 0.7);
          gA = mix(gA, mA, mAmt); gN = mix(gN, mN, mAmt);
        }
      #endif
        // --- scorched nest ash ---
        float ash = smoothstep(0.15, 0.6, scorch + (mac2.g - 0.5) * 0.3);
        gA.rgb = mix(gA.rgb, vec3(dot(dA.rgb, vec3(0.3, 0.5, 0.2))) * vec3(0.32, 0.24, 0.18) * (0.6 + 0.8 * mac2.r), ash);
        vec3 gW = perturbY(Nw, gN, 1.0);
        // --- rock (triplanar strata) on slopes ---
        float slope = 1.0 - Nw.y;
        float rk = smoothstep(0.24, 0.42, slope + (mac.r - 0.5) * 0.2);
        vec4 rA = vec4(0.0), rN = vec4(0.5, 0.5, 1.0, 0.5); vec3 rW = Nw;
        if (rk > 0.01) {
          triplanar(tRockA, tRockN, vWPos, Nw, vec2(1.0 / 11.0, 1.0 / 13.0), 2.0, rA, rN, rW);
        #ifndef PBR_LOW
          vec4 rA2, rN2; vec3 rW2;
          triplanar(tRockA, tRockN, vWPos + vec3(17.0, 5.0, 31.0), Nw, vec2(1.0 / 4.3, 1.0 / 5.1), 1.1, rA2, rN2, rW2);
          rA.rgb = mix(rA.rgb, rA2.rgb, 0.35); rN = mix(rN, rN2, 0.4); rW = normalize(mix(rW, rW2, 0.4));
        #endif
          // macro tone variation + darker vertical weathering streaks
          float streakV = texture(uNoise, vec2((vWPos.x + vWPos.z) * 0.06, vWPos.y * 0.004)).g;
          rA.rgb *= (0.7 + 0.5 * mac.g) * (0.75 + 0.35 * streakV) * mix(vec3(1.0), vec3(1.08, 0.98, 0.88), mac.b);
          rk = smoothstep(0.0, 1.0, clamp(rk + (rN.a - 0.5) * 0.6 * rk, 0.0, 1.0));
        }
        vec4 A = mix(gA, rA, rk); vec4 NN = mix(gN, rN, rk); vec3 W = normalize(mix(gW, rW, rk));
        // --- wetness near the stream / plunge pool ---
        float wd = 99.0;
        if (xz.x > -118.0 && xz.x < -48.0 && xz.y > 20.0 && xz.y < 94.0)
          for (int i = 0; i < ${streamU.length - 1}; i++) wd = min(wd, segD(xz, uStream[i], uStream[i + 1]));
        wd = min(wd, max(length(xz - uPool.xy) - uPool.z, 0.0) + 1.0);
        float wet = (1.0 - smoothstep(1.2, 4.5, wd)) * (1.0 - rk * 0.5);
        A.rgb *= mix(1.0, 0.5, wet); A.a = mix(A.a, 0.28, wet);
        vec4 pA = A; vec4 pN = NN; vec3 pW = W;
        diffuseColor.rgb *= pA.rgb;
      `)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pA.a;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(pW, 0.0)).xyz);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directDiffuse *= cloudShade(vWPos.xz);')
      .replace('#include <aomap_fragment>', '{ float cav = mix(1.0, pN.b, 0.9); reflectedLight.indirectDiffuse *= cav; reflectedLight.directDiffuse *= mix(1.0, cav, 0.5); reflectedLight.indirectSpecular *= cav; }');
  };
  const CH = 48, SEG = Math.round(CH / cfg.sp), sp = CH / SEG;
  const T0X = Math.floor((bounds.minX - 64) / CH) * CH, T1X = Math.ceil((bounds.maxX + 64) / CH) * CH;
  const T0Z = Math.floor((bounds.minZ - 64) / CH) * CH, T1Z = Math.ceil((bounds.maxZ + 64) / CH) * CH;
  const chunks = [];
  const terrain = new THREE.Group();
  terrain.name = 'terrain';
  const idxArr = [];
  for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) {
    const a = j * (SEG + 1) + i, b = a + 1, c = a + SEG + 1, d = c + 1;
    idxArr.push(a, c, b, b, c, d);
  }
  const N1 = SEG + 3; // with 1-vertex border for normals
  const hg = new Float32Array(N1 * N1);
  for (let cz = T0Z; cz < T1Z; cz += CH) for (let cx = T0X; cx < T1X; cx += CH) {
    for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) hg[j * N1 + i] = heightAt(cx + (i - 1) * sp, cz + (j - 1) * sp);
    const n = (SEG + 1) * (SEG + 1);
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
    for (let j = 0; j <= SEG; j++) for (let i = 0; i <= SEG; i++) {
      const v = j * (SEG + 1) + i, h = hg[(j + 1) * N1 + i + 1];
      pos[v * 3] = cx + i * sp; pos[v * 3 + 1] = h; pos[v * 3 + 2] = cz + j * sp;
      const nx = hg[(j + 1) * N1 + i] - hg[(j + 1) * N1 + i + 2], nz = hg[j * N1 + i + 1] - hg[(j + 2) * N1 + i + 1], ny = 2 * sp;
      const l = Math.hypot(nx, ny, nz);
      nrm[v * 3] = nx / l; nrm[v * 3 + 1] = ny / l; nrm[v * 3 + 2] = nz / l;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(idxArr);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, terrainMat);
    m.receiveShadow = true;
    m.name = 'terrainChunk';
    m.userData.c = [cx + CH / 2, cz + CH / 2];
    terrain.add(m);
    chunks.push(m);
  }
  group.add(terrain);

  // ---- Grass (camera-following GPU patch) ----
  const grass = createGrass(group, quality, TEX);
  // hooks the post chain calls around ambient-occlusion passes (render.post.js)
  scene.userData.aoExclude = [(on) => props.aoExclude(on), (on) => grass.aoExclude(on)];
  // ---- Backdrop mountains + floating motes ----
  createBackdrop(group, quality, { cx: (bounds.minX + bounds.maxX) / 2, cz: (bounds.minZ + bounds.maxZ) / 2 });
  const motes = createMotes(group, quality);

  // ---- Distance culling, evaluated before the render list is built ----
  const cull = (camera) => {
    const px = camera.position.x, pz = camera.position.z;
    const c2 = cfg.chunkCull * cfg.chunkCull;
    for (const m of chunks) { const dx = m.userData.c[0] - px, dz = m.userData.c[1] - pz; m.visible = dx * dx + dz * dz < c2; }
    for (const [id, g] of areaGroups) { const a = byId.get(id); g.visible = Math.hypot(a.cx - px, a.cz - pz) - a.r < cfg.areaCull; }
  };
  const prevBR = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, sc, camera, rt) {
    if (prevBR) prevBR.call(this, renderer, sc, camera, rt);
    if (camera && camera.isPerspectiveCamera) cull(camera);
  };

  // Push a circle out of colliders and keep it inside the walkable union of areas + corridors.
  const resolve = (p, radius) => {
    for (let i = 0; i < colliders.length; i++) {
      const cdr = colliders[i];
      const dx = p.x - cdr.x, dz = p.z - cdr.z;
      const min = cdr.r + radius;
      if (dx * dx + dz * dz >= min * min) continue;
      const d = Math.hypot(dx, dz);
      if (d > 1e-5) { p.x = cdr.x + (dx / d) * min; p.z = cdr.z + (dz / d) * min; }
    }
    for (let it = 0; it < 4; it++) {
      const W = walkW(p.x, p.z);
      if (W >= radius) break;
      const e = 0.5;
      let gx = walkW(p.x + e, p.z) - walkW(p.x - e, p.z), gz = walkW(p.x, p.z + e) - walkW(p.x, p.z - e);
      const gl = Math.hypot(gx, gz);
      if (gl < 1e-6) break;
      gx /= gl; gz /= gl;
      const push = radius - W + 0.02;
      p.x += gx * push; p.z += gz * push;
    }
  };

  const randomPointInArea = (id, rand = Math.random) => {
    const a = byId.get(id);
    if (!a) return { x: 0, z: 0 };
    for (let t = 0; t < 60; t++) {
      const ang = rand() * Math.PI * 2, rr = a.r * 0.82 * Math.sqrt(rand());
      const x = a.cx + Math.sin(ang) * rr, z = a.cz + Math.cos(ang) * rr;
      if (walkW(x, z) < 3.5) continue;
      if (colliders.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 2)) continue;
      return { x, z };
    }
    return { x: a.cx, z: a.cz };
  };

  const update = (time, a, b) => {
    WORLD_UNIFORMS.uTime.value = time;
    grass.update(time, a, b);
    props.update(time);
    destr.update(time);
    motes.update(time);
  };

  return {
    heightAt, normalAt, resolve, colliders, update, group, terrain, ARENA_R,
    areas: areas.map(({ id, name, cx, cz, r }) => ({ id, name, cx, cz, r })),
    areaAt: L.areaAt, navPath: L.navPath, randomPointInArea, walkW,
    spawn: L.spawn, monsterStart: L.monsterStart, nestArea: L.nestArea,
    bounds: { ...bounds }, mapShapes: L.mapShapes, areaGroups, texgenMs: TEX.ms,
    destructibles: destr.destructibles, damageObject: destr.damageObject, fallingHazards: destr.fallingHazards,
    events: destr.events, resetDestructibles: destr.resetDestructibles,
  };
}

// Minimal geometry merger (position/normal/color), used by props + backdrop.
export function mergeGeos(geos) {
  const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n);
  const hasN = list.every((g) => g.attributes.normal), hasC = list.some((g) => g.attributes.color), hasM = list.some((g) => g.attributes.aMat);
  let o = 0;
  for (const g of list) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    if (hasN) nrm.set(g.attributes.normal.array, o * 3);
    if (hasC) { if (g.attributes.color) col.set(g.attributes.color.array, o * 3); else col.fill(1, o * 3, (o + c) * 3); }
    if (hasM && g.attributes.aMat) mat.set(g.attributes.aMat.array, o);
    o += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (hasN) out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  if (hasC) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aMat', new THREE.BufferAttribute(mat, 1));
  return out;
}
