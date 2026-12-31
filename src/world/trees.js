// Procedural trees: recursive branching bark tubes (UV-mapped for tiling bark PBR textures) plus
// alpha-tested leaf / needle cards from the generated leaf atlas. One geometry per species with
// bark triangles first (userData.barkCount) so depth/AO override passes can draw bark only.
import * as THREE from 'three';
import { makeRng } from '../core/mathx.js';
import { WORLD_UNIFORMS } from './noisetex.js';
import { PBR_GLSL } from './pbr.js';

const CELL = { oak: [0, 0], birch: [0.5, 0], pine: [0, 0.5], oak2: [0.5, 0.5] };

class Builder {
  constructor() { this.b = { pos: [], nrm: [], uv: [], part: [], ao: [], idx: [] }; this.l = { pos: [], nrm: [], uv: [], part: [], ao: [], idx: [] }; }
  tube(pts, radii, radial, ao0 = 0.55) {
    const B = this.b, base = B.pos.length / 3;
    const U = Math.max(1, Math.round((2 * Math.PI * radii[0]) / 0.9));
    let v = 0;
    const t = new THREE.Vector3(), n = new THREE.Vector3(), bn = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      t.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
      if (i > 0) v += p.distanceTo(pts[i - 1]) / 1.6;
      n.copy(Math.abs(t.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up).cross(t).normalize();
      bn.crossVectors(t, n);
      for (let k = 0; k <= radial; k++) {
        const a = (k / radial) * Math.PI * 2;
        d.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(bn, Math.sin(a));
        B.pos.push(p.x + d.x * radii[i], p.y + d.y * radii[i], p.z + d.z * radii[i]);
        B.nrm.push(d.x, d.y, d.z);
        B.uv.push((k / radial) * U, v);
        B.part.push(0);
        B.ao.push(Math.min(1, ao0 + p.y * 0.08));
      }
    }
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < radial; k++) {
      const a = base + i * (radial + 1) + k, b = a + radial + 1;
      B.idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  // quad card centred at c, u axis along `ua`, v axis along `va` (both unit), size w x h, atlas cell
  card(c, ua, va, w, h, cell, nrm, ao, flipU = false) {
    const L = this.l, base = L.pos.length / 3;
    const cs = [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]];
    for (const [x, y] of cs) {
      L.pos.push(c.x + ua.x * x * w + va.x * y * h, c.y + ua.y * x * w + va.y * y * h, c.z + ua.z * x * w + va.z * y * h);
      L.nrm.push(nrm.x, nrm.y, nrm.z);
      const u = flipU ? 0.5 - x : x + 0.5;
      L.uv.push(cell[0] + (0.01 + u * 0.48), cell[1] + (0.01 + (y + 0.5) * 0.48));
      L.part.push(1);
      L.ao.push(ao);
    }
    L.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  build() {
    const g = new THREE.BufferGeometry();
    const B = this.b, L = this.l, off = B.pos.length / 3;
    const cat = (a, b) => a.concat(b);
    g.setAttribute('position', new THREE.Float32BufferAttribute(cat(B.pos, L.pos), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(cat(B.nrm, L.nrm), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(cat(B.uv, L.uv), 2));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(cat(B.part, L.part), 1));
    g.setAttribute('aAO', new THREE.Float32BufferAttribute(cat(B.ao, L.ao), 1));
    g.setIndex(cat(B.idx, L.idx.map((i) => i + off)));
    g.userData.barkCount = B.idx.length;
    g.computeBoundingSphere();
    return g;
  }
}

function pathPts(start, dir, len, segs, noise, seed, droop, wobble) {
  const pts = [];
  const side = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  const up2 = new THREE.Vector3().crossVectors(dir, side).normalize();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = start.clone().addScaledVector(dir, len * t);
    p.addScaledVector(side, noise(seed + t * 2.1, seed * 0.7) * len * wobble * t);
    p.addScaledVector(up2, noise(seed * 1.3, seed + t * 2.3) * len * wobble * t);
    p.y -= droop * len * t * t;
    pts.push(p);
  }
  return pts;
}
const rotToward = (dir, angle, az) => {
  // rotate `dir` away from itself by `angle`, around an axis perpendicular to it chosen by azimuth `az`
  const a = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
  const axis = new THREE.Vector3().crossVectors(dir, a);
  if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
  axis.normalize();
  return dir.clone().applyAxisAngle(axis, -angle).normalize();
};

export function buildTreeGeos(noise, quality) {
  const hq = quality !== 'low';
  const out = {};
  const UP = new THREE.Vector3(0, 1, 0);
  const cardAt = (b, rng, p, crownC, crownR, size, cell) => {
    // random orientation card, normal = crown-spherical (soft volumetric lighting)
    const n = p.clone().sub(crownC); const dd = n.length() / crownR; n.normalize().lerp(UP, 0.35).normalize();
    const ua = new THREE.Vector3(rng() - 0.5, (rng() - 0.5) * 0.6, rng() - 0.5).normalize();
    const va = new THREE.Vector3().crossVectors(n, ua).normalize();
    const ao = Math.min(1, 0.45 + 0.55 * Math.min(1, dd) * (0.75 + 0.25 * (p.y - crownC.y + crownR) / (2 * crownR)));
    b.card(p, ua, va, size, size, cell, n, ao, rng() < 0.5);
  };

  // ---------- broadleaf (oak-like) ----------
  {
    const b = new Builder(), rng = makeRng(101);
    const trunkPts = pathPts(new THREE.Vector3(0, -0.3, 0), UP, 6.2, 6, noise, 1.3, 0, 0.05);
    b.tube(trunkPts, trunkPts.map((_, i) => 0.46 * (1 - i / 6 * 0.55) + (i === 0 ? 0.12 : 0)), hq ? 9 : 7);
    const crownC = new THREE.Vector3(0, 7.6, 0), crownR = 4.6;
    const limbs = 6;
    for (let i = 0; i < limbs; i++) {
      const t = 0.5 + (i / limbs) * 0.45, base = trunkPts[Math.round(t * 6)].clone();
      const az = i * 2.4 + rng() * 0.5, ang = 0.75 + rng() * 0.35 - t * 0.25;
      const dir = rotToward(UP, ang, az);
      const len = 4.4 + rng() * 1.4 - t * 1.2;
      const lp = pathPts(base, dir, len, 4, noise, 3 + i * 1.7, 0.06, 0.1);
      b.tube(lp, lp.map((_, k) => 0.2 * (1 - k / 4 * 0.75)), hq ? 6 : 5, 0.6);
      for (let j = 0; j < 4; j++) {
        const bt = 0.35 + j * 0.18, bp = lp[Math.min(4, Math.round(bt * 4))].clone();
        const bdir = rotToward(dir, 0.6 + rng() * 0.5, az + (j % 2 ? 1.6 : -1.6) + rng());
        bdir.y = Math.abs(bdir.y) * 0.6 + 0.15; bdir.normalize();
        const bl = 1.8 + rng() * 1.2;
        const bpts = pathPts(bp, bdir, bl, 2, noise, 9 + i * 3 + j, 0.1, 0.12);
        b.tube(bpts, [0.07, 0.045, 0.02], 3, 0.7);
        for (let c = 0; c < 3; c++) {
          const cp = bpts[Math.min(2, 1 + (c > 0 ? 1 : 0))].clone().add(new THREE.Vector3((rng() - 0.5) * 1.2, (rng() - 0.2) * 0.9, (rng() - 0.5) * 1.2));
          cardAt(b, rng, cp, crownC, crownR, 2.0 + rng() * 0.7, rng() < 0.7 ? CELL.oak : CELL.oak2);
        }
      }
      const tip = lp[4].clone();
      for (let c = 0; c < 3; c++) cardAt(b, rng, tip.clone().add(new THREE.Vector3((rng() - 0.5) * 1.6, rng() * 1.0, (rng() - 0.5) * 1.6)), crownC, crownR, 2.3 + rng() * 0.6, CELL.oak);
    }
    for (let c = 0; c < 10; c++) { // fill the crown interior / top
      const p = crownC.clone().add(new THREE.Vector3((rng() - 0.5) * 5, (rng() - 0.1) * 3.2, (rng() - 0.5) * 5));
      cardAt(b, rng, p, crownC, crownR, 2.4 + rng() * 0.6, rng() < 0.5 ? CELL.oak : CELL.oak2);
    }
    out.oak = b.build(); out.oak.userData.height = 10.5; out.oak.userData.trunk = 0.5;
  }
  // ---------- conifer (spruce/pine) ----------
  {
    const b = new Builder(), rng = makeRng(202);
    const H = 12.5;
    const tp = pathPts(new THREE.Vector3(0, -0.3, 0), UP, H, 8, noise, 7.1, 0, 0.012);
    b.tube(tp, tp.map((_, i) => 0.34 * (1 - i / 8) + 0.03), hq ? 7 : 5, 0.5);
    for (let y = 1.8; y < H - 0.4; y += hq ? 0.62 : 0.8) {
      const f = (y - 1.8) / (H - 2.2);
      const L = 3.1 * Math.pow(1 - f, 0.95) + 0.35;
      const nb = f > 0.85 ? 3 : 5;
      for (let i = 0; i < nb; i++) {
        const az = i * (6.283 / nb) + y * 1.7 + rng() * 0.4;
        const dir = new THREE.Vector3(Math.cos(az), -0.12 - f * 0.1, Math.sin(az)).normalize();
        const base = new THREE.Vector3(0, y, 0);
        const bp = pathPts(base, dir, L, 1, noise, y * 3 + i, 0.18, 0.05);
        if (L > 0.8) b.tube(bp, [0.05 * (1 - f * 0.5), 0.015], 3, 0.55);
        const mid = bp[0].clone().lerp(bp[1], 0.55);
        const ua = dir.clone();
        const flatV = new THREE.Vector3().crossVectors(UP, ua).normalize();
        const n = new THREE.Vector3(dir.x, 0.55, dir.z).normalize();
        const ao = 0.5 + 0.5 * Math.min(1, f + 0.35);
        b.card(mid, ua, flatV.clone().applyAxisAngle(ua, 0.35), L * 1.05, L * 0.55 + 0.25, CELL.pine, n, ao);
        b.card(mid, ua, flatV.clone().applyAxisAngle(ua, -1.0), L * 1.0, L * 0.45 + 0.2, CELL.pine, n, ao * 0.92, true);
      }
    }
    // leader tuft
    b.card(new THREE.Vector3(0, H - 0.2, 0), UP, new THREE.Vector3(1, 0, 0), 1.0, 0.6, CELL.pine, UP, 1);
    b.card(new THREE.Vector3(0, H - 0.2, 0), UP, new THREE.Vector3(0, 0, 1), 1.0, 0.6, CELL.pine, UP, 1);
    out.pine = b.build(); out.pine.userData.height = 12.5; out.pine.userData.trunk = 0.36;
  }
  // ---------- birch ----------
  {
    const b = new Builder(), rng = makeRng(303);
    const tp = pathPts(new THREE.Vector3(0, -0.3, 0), UP, 9.0, 7, noise, 4.4, 0, 0.06);
    b.tube(tp, tp.map((_, i) => 0.2 * (1 - i / 7 * 0.7) + 0.02), hq ? 7 : 5, 0.6);
    const crownC = new THREE.Vector3(0, 7.0, 0), crownR = 3.0;
    for (let i = 0; i < 9; i++) {
      const t = 0.42 + (i / 9) * 0.5, base = tp[Math.round(t * 7)].clone();
      const az = i * 2.4 + rng(), dir = rotToward(UP, 0.45 + rng() * 0.35, az);
      const len = 2.6 + rng() * 1.2 - t;
      const lp = pathPts(base, dir, len, 2, noise, 13 + i, 0.15, 0.1);
      b.tube(lp, [0.06, 0.035, 0.015], 3, 0.7);
      for (let c = 0; c < 4; c++) {
        const cp = lp[1].clone().lerp(lp[2], rng()).add(new THREE.Vector3((rng() - 0.5) * 0.9, (rng() - 0.4) * 0.8, (rng() - 0.5) * 0.9));
        cardAt(b, rng, cp, crownC, crownR, 1.25 + rng() * 0.45, CELL.birch);
      }
    }
    for (let c = 0; c < 8; c++) cardAt(b, rng, crownC.clone().add(new THREE.Vector3((rng() - 0.5) * 3, (rng() - 0.2) * 3, (rng() - 0.5) * 3)), crownC, crownR, 1.4, CELL.birch);
    out.birch = b.build(); out.birch.userData.height = 9.5; out.birch.userData.trunk = 0.22;
  }
  // ---------- dead, charred tree ----------
  {
    const b = new Builder(), rng = makeRng(404);
    const tp = pathPts(new THREE.Vector3(0, -0.3, 0), UP, 6.8, 6, noise, 8.8, 0, 0.09);
    b.tube(tp, tp.map((_, i) => 0.42 * (1 - i / 6 * 0.8) + 0.03), hq ? 8 : 6, 0.5);
    for (let i = 0; i < 6; i++) {
      const t = 0.35 + (i / 6) * 0.55, base = tp[Math.round(t * 6)].clone();
      const az = i * 2.2 + rng(), dir = rotToward(UP, 0.6 + rng() * 0.5, az);
      const len = 2.4 + rng() * 1.4;
      const lp = pathPts(base, dir, len, 3, noise, 21 + i, 0.05, 0.22);
      b.tube(lp, [0.14, 0.09, 0.05, 0.015], 4, 0.6);
      for (let j = 0; j < 2; j++) {
        const sp = lp[1 + j].clone(), sd = rotToward(dir, 0.7, az + (j ? 1.5 : -1.5));
        const sl = pathPts(sp, sd, 1.1 + rng(), 1, noise, 31 + i * 2 + j, 0, 0.2);
        b.tube(sl, [0.045, 0.01], 3, 0.7);
      }
    }
    out.dead = b.build(); out.dead.userData.height = 7; out.dead.userData.trunk = 0.42;
  }
  return out;
}

// Tree material: bark (tiling PBR + derivative-frame normal map) / leaves (alpha-tested atlas cards).
export function makeTreeMaterial(barkSet, leaves, { low = false } = {}) {
  const u = { tBarkA: { value: barkSet.alb }, tBarkN: { value: barkSet.nrm }, tLeaves: { value: leaves.alb }, uAtlas: { value: leaves.alb.image.width || 512 }, uTime: WORLD_UNIFORMS.uTime };
  const vert = (sh, depth) => sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aPart; attribute float aAO; uniform float uTime; varying float vPart; varying float vAO; varying vec2 vUv2;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vPart = aPart; vAO = aAO; vUv2 = uv;
      #ifdef USE_INSTANCING
        float upr = smoothstep(0.85, 0.98, normalize(instanceMatrix[1].xyz).y);
        float sw = max(position.y - 2.0, 0.0) * upr;
        vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        float ph = uTime * 1.1 + ip.x * 0.21 + ip.y * 0.17;
        transformed.x += (sin(ph) * 0.7 + sin(ph * 2.3) * 0.3) * 0.0028 * sw * sw;
        transformed.z += cos(ph * 0.8) * 0.002 * sw * sw;
        transformed += aPart * upr * vec3(sin(uTime * 5.3 + position.y * 3.1 + ip.x), sin(uTime * 4.1 + position.x * 2.7), cos(uTime * 4.7 + position.z * 3.3)) * 0.035;
      #endif`);
  const leafAlpha = `
      vec4 lc = texture(tLeaves, vUv2);
      vec2 ddx = dFdx(vUv2 * uAtlas), ddy = dFdy(vUv2 * uAtlas);
      float lod = 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy)));
      float la = lc.a * (1.0 + max(lod, 0.0) * 0.5);`;
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = vert(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tBarkA; uniform sampler2D tBarkN; uniform sampler2D tLeaves; uniform float uAtlas;
        varying float vPart; varying float vAO; varying vec2 vUv2;
        ${PBR_GLSL}
        vec3 perturbUV(vec3 eye, vec3 N, vec2 uv, vec3 mapN) {
          vec3 q0 = dFdx(eye), q1 = dFdy(eye); vec2 st0 = dFdx(uv), st1 = dFdy(uv);
          vec3 q1p = cross(q1, N), q0p = cross(N, q0);
          vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y;
          float det = max(dot(T, T), dot(B, B)); float sc = det == 0.0 ? 0.0 : inversesqrt(det);
          return normalize(T * (mapN.x * sc) + B * (mapN.y * sc) + N * mapN.z);
        }`)
      .replace('#include <map_fragment>', `
        // dither the tree away where it is right in front of the camera (third-person occlusion)
        float camD = length(vViewPosition);
        float dith = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
        if (camD < 6.5 && dith > smoothstep(2.0, 6.5, camD)) discard;
        float tRough = 0.7; vec4 bN = vec4(0.5, 0.5, 1.0, 1.0);
        if (vPart < 0.5) {
          vec4 bA = texture(tBarkA, vUv2); bN = texture(tBarkN, vUv2);
          diffuseColor.rgb *= bA.rgb; tRough = bA.a;
        } else {
          ${leafAlpha}
          if (la < 0.5) discard;
          diffuseColor.rgb *= lc.rgb * 1.15;
          tRough = 0.62;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', `
        if (vPart < 0.5) normal = perturbUV(-vViewPosition, normal, vUv2, tsN(bN, 1.6));
        else normal = normalize(vNormal);`)
      .replace('#include <aomap_fragment>', `{
        float ao = vAO * mix(1.0, bN.b, 0.8);
        reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao; reflectedLight.directDiffuse *= mix(1.0, ao, 0.45);
        // cheap leaf translucency: some light through the canopy on the shadowed side
        if (vPart > 0.5) reflectedLight.indirectDiffuse += diffuseColor.rgb * 0.18 * ao;
      }`);
  };
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = vert(sh, true);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tLeaves; uniform float uAtlas; varying float vPart; varying float vAO; varying vec2 vUv2;')
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>\n if (vPart > 0.5) { ${leafAlpha} if (la < 0.5) discard; }`);
  };
  return { material: m, depth };
}
