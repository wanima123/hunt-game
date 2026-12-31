// Set dressing per area: 4 instanced tree species, instanced mossy rocks, merged landmarks, waterfall, stream.
import * as THREE from 'three';
import { makeRng, clamp, smooth } from '../core/mathx.js';
import { mergeGeos } from './terrain.js';
import { WORLD_UNIFORMS } from './noisetex.js';
import { buildTreeGeos, makeTreeMaterial } from './trees.js';
import { triplanarMaterial } from './pbr.js';
import { SKY } from '../render/scene.js';

const _c = new THREE.Color();
// Paint a non-indexed geometry with a per-vertex colour function fn(p, n, out:Color).
function paint(geo, fn) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const v = new THREE.Vector3(), nv = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); nv.fromBufferAttribute(n, i);
    fn(v, nv, _c, i);
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}
// Paint per-face (flat colour per triangle) using the face centroid + normal.
function paintFaces(geo, fn) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const v = new THREE.Vector3(), nv = new THREE.Vector3(), t = new THREE.Vector3();
  for (let f = 0; f < p.count; f += 3) {
    v.set(0, 0, 0); nv.set(0, 0, 0);
    for (let k = 0; k < 3; k++) { v.add(t.fromBufferAttribute(p, f + k)); nv.add(t.fromBufferAttribute(n, f + k)); }
    v.multiplyScalar(1 / 3); nv.normalize();
    fn(v, nv, _c, f / 3);
    for (let k = 0; k < 3; k++) { col[(f + k) * 3] = _c.r; col[(f + k) * 3 + 1] = _c.g; col[(f + k) * 3 + 2] = _c.b; }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}
const ni = (g) => (g.index ? g.toNonIndexed() : g);
const setMat = (g, id) => { g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(id), 1)); return g; };
function flat(g) { g = ni(g); g.computeVertexNormals(); return g; }
function displace(g, noise, amp, freq, seed, sy = 1) {
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + noise(v.x * freq + seed, v.y * freq * 0.9 + v.z * freq * 0.8 - seed) * amp;
    p.setXYZ(i, v.x * k, v.y * k * sy, v.z * k);
  }
  return g;
}

export function createProps(ctx) {
  const { quality, L, heightAt, normalAt, noise, colliders, obstacles, areaGroups, nearestArea, pathMask, TEX } = ctx;
  const rng = makeRng(991);
  const low = quality === 'low';
  const Q = low ? 1 : quality === 'mid' ? 1.45 : 1.8; // dressing density multiplier
  const { byId, walkW } = L;
  const keepout = []; // {x,z,r}: landmark zones that scatter must avoid
  const pillars = [], pillarLintel = { geo: null, on: [] }, treeCands = [];
  const blocked = (x, z, pad) => keepout.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + pad) || colliders.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + pad);
  const spawnClear = (x, z) => Math.hypot(x - L.spawn.x, z - L.spawn.z) > 7 && Math.hypot(x - L.monsterStart.x, z - L.monsterStart.z) > 7 && pathMask(x, z) < 0.15;

  // Standard material + world-space procedural breakup (leaf clusters / bark / stone grain) and optional wind sway.
  const detailMat = (opts, sway, amt = 0.5, freq = 0.7) => {
    const m = new THREE.MeshStandardMaterial(opts);
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = WORLD_UNIFORMS.uTime;
      sh.uniforms.uNoise = WORLD_UNIFORMS.uNoise;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vTW;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
          ${sway ? `float sw = max(position.y - 2.2, 0.0) * smoothstep(0.85, 0.98, normalize(instanceMatrix[1].xyz).y);
          vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          float ph = uTime * 1.25 + ip.x * 0.21 + ip.y * 0.17;
          transformed.x += (sin(ph) * 0.7 + sin(ph * 2.3) * 0.3) * 0.0035 * sw * sw;
          transformed.z += cos(ph * 0.8) * 0.0025 * sw * sw;` : ''}
          vTW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          #else
          vTW = (modelMatrix * vec4(transformed, 1.0)).xyz;
          #endif`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; varying vec3 vTW;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float cl = texture(uNoise, (vTW.xz + vTW.y * 0.7) * ${freq.toFixed(3)}).b;
          float gr = texture(uNoise, (vTW.xy + vTW.zy) * ${(freq * 0.6).toFixed(3)}).g;
          diffuseColor.rgb *= 1.0 - ${amt.toFixed(3)} * (1.0 - cl) * 0.8 + (gr - 0.5) * ${amt.toFixed(3)} * 0.6;`);
    };
    return m;
  };
  const lowQ = quality === 'low';
  const MOSS_GLSL = `
    float mossAmt = smoothstep(0.62, 0.9, Nn.y + (texture(uNoise, vTW.xz * 0.11 + vTW.y * 0.05).r - 0.5) * 0.9 + (pN.a - 0.5) * 0.6) * MOSS_K;
    if (mossAmt > 0.01) {
      vec4 mA = texture(tMossA, vTW.xz * 0.55), mN = texture(tMossN, vTW.xz * 0.55);
      mA.rgb *= 0.7; pA = mix(pA, mA, mossAmt); pN = mix(pN, mN, mossAmt); pW = normalize(mix(pW, perturbY(Nn, mN, 1.0), mossAmt));
    }`;
  // instanced boulders: triplanar strata rock + moss on top; vertex colour = baked concavity AO, instance colour = tint
  const rockMat = triplanarMaterial({ tex: TEX, names: ['rock', 'moss'], low: lowQ, body: `
    vec3 Nn = normalize(vTN);
    triplanar(tRockA, tRockN, vTW, Nn, vec2(1.0 / 3.2, 1.0 / 3.6), 1.35, pA, pN, pW);
    #define MOSS_K 0.6
    ${MOSS_GLSL}` });
  // landmarks: per-vertex material id (0 stone, 1 wood, 2 bone, 3 rock); vertex colour only tints bone
  const lmMat = triplanarMaterial({ tex: TEX, names: ['stone', 'bark', 'rock', 'moss'], low: lowQ,
    extraVert: 'vMat = aMat; vVC = color;',
    body: `
    vec3 Nn = normalize(vTN);
    if (vMat < 0.5) triplanar(tStoneA, tStoneN, vTW, Nn, vec2(0.45, 0.45), 1.1, pA, pN, pW);
    else if (vMat < 1.5) triplanar(tBarkA, tBarkN, vTW, Nn, vec2(0.55, 0.55), 1.4, pA, pN, pW);
    else if (vMat < 2.5) { triplanar(tStoneA, tStoneN, vTW, Nn, vec2(0.8, 0.8), 0.6, pA, pN, pW); pA.rgb = vVC * (0.75 + 0.5 * pA.rgb / 0.42); pA.a = 0.55; }
    else triplanar(tRockA, tRockN, vTW, Nn, vec2(1.0 / 4.0, 1.0 / 4.5), 1.3, pA, pN, pW);
    #define MOSS_K (vMat > 1.5 && vMat < 2.5 ? 0.0 : 0.75)
    ${MOSS_GLSL}` });
  lmMat.onBeforeCompile = ((orig) => (sh) => {
    orig(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMat; varying float vMat; varying vec3 vVC;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vMat; varying vec3 vVC;').replace('#include <color_fragment>', '');
  })(lmMat.onBeforeCompile);
  const treeMats = {
    oak: makeTreeMaterial(TEX.bark, TEX.leaves, { low: lowQ }), pine: makeTreeMaterial(TEX.bark, TEX.leaves, { low: lowQ }),
    birch: makeTreeMaterial(TEX.birch, TEX.leaves, { low: lowQ }), dead: makeTreeMaterial(TEX.dead, TEX.leaves, { low: lowQ }),
  };
  const treeMat = treeMats.oak.material;
  const moss = new THREE.Color('#4a6326');

  const SPECIES = buildTreeGeos(noise, quality);

  // ================= Rock geometries =================
  // fractured boulders: noise-displaced, cut by a few planes (flat fracture faces), faint strata terraces;
  // smooth normals + baked concavity AO in vertex colour. Variant 3 = small scree / pebbles.
  const weld = (g) => {
    const p = g.attributes.position, map = new Map(), idx = [], verts = [];
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
      let k = map.get(key);
      if (k === undefined) { k = verts.length / 3; map.set(key, k); verts.push(p.getX(i), p.getY(i), p.getZ(i)); }
      idx.push(k);
    }
    const o = new THREE.BufferGeometry();
    o.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    o.setIndex(idx);
    return o;
  };
  const rockGeo = (k, detail) => {
    const g = weld(new THREE.IcosahedronGeometry(1, detail));
    const p = g.attributes.position, v = new THREE.Vector3();
    const r2 = makeRng(500 + k * 17);
    const planes = [];
    for (let i = 0; i < 4; i++) { const n = new THREE.Vector3(r2() - 0.5, (r2() - 0.3) * 0.8, r2() - 0.5).normalize(); planes.push([n, 0.55 + r2() * 0.3]); }
    const sAx = new THREE.Vector3(r2() - 0.5, 2, r2() - 0.5).normalize();
    const ao = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n1 = noise(v.x * 1.3 + k * 4.1, v.y * 1.1 + v.z * 1.3) * 0.22 + noise(v.x * 3.7 - k, v.z * 3.7 + v.y * 2.9) * 0.08 + noise(v.x * 9 + k, v.y * 8.3 - v.z * 9) * 0.025;
      v.multiplyScalar(1 + n1);
      for (const [n, d] of planes) { const t = v.dot(n); if (t > d) v.addScaledVector(n, -(t - d) * 0.92); }
      const st = v.dot(sAx); v.addScaledVector(sAx, (Math.round(st * 5) / 5 - st) * 0.12);
      v.y *= 0.68 + k * 0.06;
      p.setXYZ(i, v.x, v.y, v.z);
      ao[i] = clamp(0.55 + n1 * 1.6 + (v.y + 0.3) * 0.25, 0.35, 1);
    }
    g.computeVertexNormals();
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao[i];
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeBoundingSphere();
    return g;
  };
  const rockGeos = [0, 1, 2].map((k) => rockGeo(k, lowQ ? 2 : 3)).concat([rockGeo(3, 1)]);

  // ================= Per-area buckets =================
  const B = new Map();
  for (const a of L.areas) B.set(a.id, { trees: { oak: [], pine: [], birch: [], dead: [] }, rocks: [[], [], [], []], lm: [] });
  const bucketAt = (x, z) => B.get(nearestArea(x, z).id);

  const addTree = (sp, x, z, s, solid) => {
    const W = walkW(x, z);
    const entry = [x, z, s, null];
    bucketAt(x, z).trees[sp].push(entry);
    let col = null;
    if (solid || W > -0.6) { col = { x, z, r: 0.55 * s }; colliders.push(col); } // trunks at the wall foot block too
    if (W > 0.3 || (sp === 'dead' && solid)) { entry[3] = { sp, x, z, s, collider: col }; treeCands.push(entry[3]); }
    obstacles.push({ x, z, r: 0.9 * s });
  };
  const addRock = (x, z, s, solid, sink = 0.2) => {
    let h = heightAt(x, z);
    for (let k = 0; k < 8; k++) { const a = k * 0.785; h = Math.min(h, heightAt(x + Math.cos(a) * s * 1.35, z + Math.sin(a) * s * 1.35)); }
    bucketAt(x, z).rocks[s < 0.6 ? 3 : Math.floor(rng() * 3)].push([x, h + s * (0.18 - sink), z, s]);
    if (solid) colliders.push({ x, z, r: s * 0.95 });
    obstacles.push({ x, z, r: s * 1.05 });
  };
  // Scatter around an area: W window (walkable metres; negative = into the walls).
  const scatter = (a, n, wMin, wMax, fn, { pad = 2.5, inside = false, slope = 0.72 } = {}) => {
    let placed = 0;
    for (let t = 0; t < n * 30 && placed < n; t++) {
      const ang = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (a.r + 26);
      const x = a.cx + Math.sin(ang) * rr, z = a.cz + Math.cos(ang) * rr;
      const W = walkW(x, z);
      if (W < wMin || W > wMax) continue;
      if (nearestArea(x, z).id !== a.id) continue;
      if (inside && (!spawnClear(x, z) || L.areaAt(x, z) !== a.id)) continue;
      if (normalAt(x, z).y < slope) continue;
      if (blocked(x, z, pad)) continue;
      fn(x, z, W);
      placed++;
    }
  };
  const scatterCorridor = (c, n, wMin, wMax, fn) => {
    let placed = 0;
    for (let t = 0; t < n * 40 && placed < n; t++) {
      const sgi = c.segs[Math.floor(rng() * c.segs.length)];
      const u = rng(), side = rng() < 0.5 ? -1 : 1, off = 4 + rng() * 14;
      const l = Math.hypot(sgi.vx, sgi.vz);
      const x = sgi.x0 + sgi.vx * u + (-sgi.vz / l) * off * side, z = sgi.z0 + sgi.vz * u + (sgi.vx / l) * off * side;
      const W = walkW(x, z);
      if (W < wMin || W > wMax) continue;
      if (normalAt(x, z).y < 0.7 || blocked(x, z, 2)) continue;
      fn(x, z, W);
      placed++;
    }
  };

  // ================= Landmarks =================
  const solid = (x, z, r) => { if (walkW(x, z) > -r - 1) colliders.push({ x, z, r }); obstacles.push({ x, z, r: r + 0.3 }); };
  const polarFrom = (a, ang, r) => [a.cx + Math.sin(ang) * r, a.cz + Math.cos(ang) * r];

  // --- Area 2: giant fallen tree ---
  const fallenTree = (lm, cx, cz, ang) => {
    const tx = Math.cos(ang), tz = -Math.sin(ang);
    const len = 24, A = [cx - tx * len * 0.45, cz - tz * len * 0.45], Bp = [cx + tx * len * 0.55, cz + tz * len * 0.55];
    const R0 = 1.75, R1 = 0.95;
    let yA = heightAt(A[0], A[1]) + R0 * 0.5, yB = heightAt(Bp[0], Bp[1]) + R1 * 0.45;
    let lift = -1e9;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const x = A[0] + (Bp[0] - A[0]) * t, z = A[1] + (Bp[1] - A[1]) * t;
      lift = Math.max(lift, heightAt(x, z) + (R0 + (R1 - R0) * t) * 0.4 - (yA + (yB - yA) * t));
    }
    yA += lift; yB += lift;
    const dir = new THREE.Vector3(Bp[0] - A[0], yB - yA, Bp[1] - A[1]);
    const Lg = dir.length(); dir.normalize();
    const parts = [];
    const bark = new THREE.Color('#4d4032'), barkD = new THREE.Color('#2e261d'), wood = new THREE.Color('#a8865a');
    let g = new THREE.CylinderGeometry(R1, R0, Lg, 16, 10, false);
    { const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), zz = p.getZ(i), an = Math.atan2(zz, x);
        const k = 1 + noise(an * 3.5, y * 0.25) * 0.09 + Math.abs(Math.sin(an * 8)) * 0.03;
        p.setXYZ(i, x * k, y, zz * k + Math.sin((y / Lg + 0.5) * Math.PI) * 0.4);
      } }
    g = flat(g);
    paintFaces(g, (c, n, o) => {
      if (Math.abs(n.y) > 0.95) { o.copy(wood).multiplyScalar(0.8 + 0.3 * Math.abs(Math.sin(Math.hypot(c.x, c.z) * 7))); return; }
      o.copy(barkD).lerp(bark, 0.5 + noise(c.y * 0.9, Math.atan2(c.z, c.x) * 3) * 0.5);
    });
    parts.push(g);
    const plate = flat(displace(new THREE.IcosahedronGeometry(3.1, 1), noise, 0.3, 0.7, 21));
    plate.scale(1, 0.28, 1); plate.rotateY(0.3);
    paintFaces(plate, (c, n, o) => o.copy(new THREE.Color('#2f241a')).lerp(new THREE.Color('#5d4a33'), clamp(0.5 + noise(c.x, c.z) * 0.6, 0, 1)));
    plate.translate(0, -Lg / 2 - 0.3, 0);
    parts.push(plate);
    for (let k = 0; k < 10; k++) {
      const a2 = (k / 10) * Math.PI * 2 + rng() * 0.4, len2 = 2.2 + rng() * 2.2;
      const sp = flat(new THREE.ConeGeometry(0.32, len2, 5).translate(0, len2 / 2, 0));
      paint(sp, (v, n, o) => o.set('#3a2c20'));
      sp.rotateZ(-Math.PI / 2 + (rng() - 0.3) * 0.5); sp.rotateY(a2);
      sp.translate(Math.cos(a2) * 1.6, -Lg / 2 - 0.3 + (rng() - 0.5) * 0.6, -Math.sin(a2) * 1.6);
      parts.push(sp);
    }
    for (let k = 0; k < 5; k++) {
      const y = -Lg / 2 + Lg * (0.3 + k * 0.13), a2 = rng() * Math.PI * 2, rr = R0 + (R1 - R0) * (y / Lg + 0.5);
      const st = flat(new THREE.CylinderGeometry(0.12, 0.38, 2 + rng() * 1.4, 6).translate(0, 1, 0));
      paint(st, (v, n, o) => o.copy(bark));
      st.rotateZ(-0.9); st.rotateY(a2);
      st.translate(Math.cos(a2) * rr * 0.8, y, -Math.sin(a2) * rr * 0.8);
      parts.push(st);
    }
    const logGeo = setMat(mergeGeos(parts), 1);
    logGeo.rotateY(rng() * 6.28);
    logGeo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    { const col = logGeo.attributes.color, nn = logGeo.attributes.normal, pp = logGeo.attributes.position;
      for (let i = 0; i < col.count; i += 3) {
        const ny = nn.getY(i);
        const patch = noise(pp.getX(i) * 0.35 + 3, pp.getZ(i) * 0.35 + pp.getY(i) * 0.5);
        const m = clamp((ny - 0.3) * 2.2, 0, 1) * smooth(clamp(patch * 1.6 + 0.55, 0, 1));
        for (let k = 0; k < 3; k++) col.setXYZ(i + k, col.getX(i) + (moss.r - col.getX(i)) * m, col.getY(i) + (moss.g - col.getY(i)) * m, col.getZ(i) + (moss.b - col.getZ(i)) * m);
      } }
    logGeo.translate((A[0] + Bp[0]) / 2, (yA + yB) / 2, (A[1] + Bp[1]) / 2);
    lm.push(logGeo);
    for (let t = 0; t <= 1.0001; t += 1 / 12) solid(A[0] + (Bp[0] - A[0]) * t, A[1] + (Bp[1] - A[1]) * t, R0 + (R1 - R0) * t);
    keepout.push({ x: cx, z: cz, r: 13 });
  };

  // --- Area 1: ruined stone pillars ---
  const ruins = (lm, cx, cz, a) => {
    const place = (g, x, y, z, ry = 0) => { g.rotateY(ry); g.translate(x, y, z); lm.push(g); return g; };
    const stone = new THREE.Color('#9a9384'), stoneD = new THREE.Color('#605a50');
    const stonePaint = (g, mossAmt = 1) => paintFaces(g, (c, n, o) => {
      o.copy(stoneD).lerp(stone, clamp(0.55 + noise(c.x * 1.7, c.y * 1.7 + c.z) * 0.4 + n.y * 0.15, 0, 1));
      const m = smooth(clamp((n.y - 0.4) * 2 + noise(c.x * 1.3 + 5, c.z * 1.3) * 0.5, 0, 1)) * mossAmt;
      o.lerp(moss, m * 0.8);
    });
    const ringR = 6.5, heights = [7.2, 7.3, 3.1, 1.6, 5.2, 2.4], tops = [];
    heights.forEach((h, k) => {
      const ang = a + (k / heights.length) * Math.PI * 2 + 0.2;
      const x = cx + Math.sin(ang) * ringR, z = cz + Math.cos(ang) * ringR;
      const y0 = heightAt(x, z) - 0.3;
      place(stonePaint(flat(new THREE.BoxGeometry(2.0, 0.7, 2.0))), x, y0 + 0.35, z, ang);
      let y = y0 + 0.7;
      const parts = [];
      const placeP = (g, px, py, pz, ry = 0) => { g.rotateY(ry); g.translate(px, py, pz); parts.push(g); return g; };
      const drums = Math.ceil(h / 1.3);
      for (let d = 0; d < drums; d++) {
        const dh = Math.min(1.3, h - d * 1.3);
        if (dh <= 0.1) break;
        let dg = flat(displace(new THREE.CylinderGeometry(0.66, 0.7, dh, 10, 1), noise, 0.05, 2.1, k * 3 + d));
        if (d === drums - 1 && h < 6) {
          const p = dg.attributes.position;
          for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) + noise(p.getX(i) * 2 + k, p.getZ(i) * 2) * 0.35 - 0.1);
          dg.computeVertexNormals();
        }
        stonePaint(dg, 0.6);
        placeP(dg, x + (rng() - 0.5) * 0.08, y + dh / 2, z + (rng() - 0.5) * 0.08, rng() * 6);
        y += dh;
      }
      if (h > 6) { placeP(stonePaint(flat(new THREE.BoxGeometry(1.8, 0.45, 1.8))), x, y + 0.22, z, ang); y += 0.45; }
      tops.push([x, y, z, h]);
      // each pillar shaft is a destructible piece (geometry local to its base on the plinth)
      const by = y0 + 0.7;
      const geo = mergeGeos(parts); geo.translate(-x, -by, -z);
      const col = { x, z, r: 1.0 };
      colliders.push(col); obstacles.push({ x, z, r: 1.3 });
      pillars.push({ kind: 'pillar', x, z, baseY: by, height: y - by, r: 0.7, geo, collider: col });
    });
    { const [x0, y0, z0] = tops[0], [x1, y1, z1] = tops[1];
      const dx = x1 - x0, dz = z1 - z0, Lb = Math.hypot(dx, dz) + 1.6;
      const beam = stonePaint(flat(displace(new THREE.BoxGeometry(Lb, 0.9, 1.4, 4, 1, 1), noise, 0.04, 0.9, 77)));
      beam.rotateZ(Math.atan2(y1 - y0, Lb));
      beam.rotateY(-Math.atan2(dz, dx)); beam.translate((x0 + x1) / 2, Math.max(y0, y1) + 0.4, (z0 + z1) / 2);
      pillarLintel.geo = beam; pillarLintel.on = [pillars.length - 6, pillars.length - 5]; }
    for (let k = 0; k < 4; k++) {
      const ang = rng() * 6.28, d = 2 + rng() * 3.5;
      const x = cx + Math.sin(ang) * d, z = cz + Math.cos(ang) * d;
      const dg = stonePaint(flat(displace(new THREE.CylinderGeometry(0.66, 0.7, 1.25, 10), noise, 0.06, 2, 40 + k)));
      dg.rotateZ(Math.PI / 2);
      place(dg, x, heightAt(x, z) + 0.45, z, rng() * 6);
      solid(x, z, 0.8);
    }
    place(stonePaint(flat(displace(new THREE.BoxGeometry(5.5, 0.5, 4, 3, 1, 3), noise, 0.05, 0.6, 9)), 1.4), cx, heightAt(cx, cz) + 0.05, cz, a);
    obstacles.push({ x: cx, z: cz, r: 2.6 });
    keepout.push({ x: cx, z: cz, r: 10 });
  };

  // --- Area 4: giant ribcage + skull, nest ring ---
  const bones = (lm, cx, cz, ry) => {
    const place = (g, x, y, z, r = 0) => { g.rotateY(r); g.translate(x, y, z); lm.push(g); return g; };
    const bone = new THREE.Color('#d9ceb0'), boneD = new THREE.Color('#8c7f62');
    const baseY = heightAt(cx, cz);
    const bonePaint = (g) => setMat(paint(g, (v, n, o) => o.copy(boneD).lerp(bone, clamp(0.35 + n.y * 0.4 + (v.y - baseY) * 0.25, 0, 1))), 2);
    const sx = Math.sin(ry), sz = Math.cos(ry), spineLen = 11, spinePts = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8 - 0.5, x = cx + sx * t * spineLen, z = cz + sz * t * spineLen;
      spinePts.push(new THREE.Vector3(x, heightAt(x, z) + 0.35 + Math.sin((t + 0.5) * Math.PI) * 0.5, z));
    }
    lm.push(bonePaint(ni(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spinePts), 24, 0.32, 6, false))));
    for (let i = 0; i < 7; i++) {
      const t = (i + 1) / 8 - 0.5;
      const bx = cx + sx * t * spineLen * 0.9, bz = cz + sz * t * spineLen * 0.9, by = heightAt(bx, bz) + 0.4;
      const h = 4.2 - Math.abs(t) * 4.5, w = 2.6 - Math.abs(t) * 1.8;
      for (const side of [-1, 1]) {
        if (i === 5 && side === 1) continue;
        const px = -sz * side, pz = sx * side, pts = [];
        for (let k = 0; k <= 6; k++) {
          const u = k / 6, an = u * Math.PI * 0.95;
          const rr = w * Math.sin(an) + 0.2, yy = Math.max(0, h * (1 - Math.cos(an)) * 0.5 + h * Math.sin(an) * 0.35 - u * u * 1.2);
          pts.push(new THREE.Vector3(bx + px * rr + sx * u * 0.6, by + yy * (1 - u * 0.15), bz + pz * rr + sz * u * 0.6));
        }
        const tip = pts[pts.length - 1];
        tip.y = Math.max(tip.y, heightAt(tip.x, tip.z) - 0.2);
        lm.push(bonePaint(ni(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.2 - Math.abs(t) * 0.1, 5, false))));
        solid(bx + px * (w + 0.2), bz + pz * (w + 0.2), 0.45);
      }
    }
    for (const p of spinePts) solid(p.x, p.z, 0.6);
    const hx = cx + sx * spineLen * 0.62, hz = cz + sz * spineLen * 0.62, hy = heightAt(hx, hz);
    const skull = new THREE.SphereGeometry(1.4, 10, 7);
    skull.scale(1, 0.75, 1.7);
    displace(skull, noise, 0.08, 1.2, 55);
    const sk = bonePaint(flat(skull));
    sk.rotateY(ry); sk.translate(hx, hy + 0.7, hz); lm.push(sk);
    for (const s of [-1, 1]) {
      const e = flat(new THREE.SphereGeometry(0.38, 6, 4));
      paint(e, (v, n, o) => o.set('#1e1a14'));
      e.translate(s * 0.75, 0.25, 1.35); e.rotateY(ry); e.translate(hx, hy + 0.7, hz); lm.push(e);
      const hn = new THREE.ConeGeometry(0.32, 2.6, 6).translate(0, 1.3, 0);
      hn.rotateX(-0.9); hn.rotateZ(s * -0.5);
      const hf = bonePaint(flat(hn));
      hf.translate(s * 0.8, 0.5, -0.5); hf.rotateY(ry); hf.translate(hx, hy + 0.7, hz); lm.push(hf);
    }
    solid(hx, hz, 1.6);
    const scatterBones = (n, ox, oz, r0, r1) => {
      for (let k = 0; k < n; k++) {
        const ang = rng() * 6.28, d = r0 + rng() * (r1 - r0);
        const x = ox + Math.sin(ang) * d, z = oz + Math.cos(ang) * d;
        const Lb = 1 + rng() * 1.4;
        const b = new THREE.CylinderGeometry(0.1, 0.12, Lb, 5).rotateZ(Math.PI / 2);
        const k1 = new THREE.SphereGeometry(0.2, 5, 4).translate(Lb / 2, 0, 0), k2 = new THREE.SphereGeometry(0.2, 5, 4).translate(-Lb / 2, 0, 0);
        const bg = bonePaint(mergeGeos([flat(b), flat(k1), flat(k2)]));
        place(bg, x, heightAt(x, z) + 0.12, z, rng() * 6);
      }
    };
    scatterBones(7, cx, cz, 3, 9);
    keepout.push({ x: cx, z: cz, r: 10 });
    return scatterBones;
  };

  // ---- Area 1 「渓谷の入口」: meadow, ruins, scattered boulders ----
  {
    const a = byId.get(1), bk = B.get(1);
    const [rx, rz] = polarFrom(a, 2.0, 24);
    ruins(bk.lm, rx, rz, 2.0);
    scatter(a, 3, 8, 30, (x, z) => addTree('oak', x, z, 1.15 + rng() * 0.25, true), { inside: true, pad: 4 });
    scatter(a, 2, 8, 30, (x, z) => addTree('birch', x, z, 1.0 + rng() * 0.2, true), { inside: true, pad: 4 });
    scatter(a, Math.round(16 * Q), -16, 1, (x, z) => addTree('oak', x, z, 0.85 + rng() * 0.5, false));
    scatter(a, Math.round(18 * Q), -26, -5, (x, z) => addTree('pine', x, z, 0.9 + rng() * 0.7, false));
    scatter(a, Math.round(10 * Q), -12, 2, (x, z) => addTree('birch', x, z, 0.85 + rng() * 0.4, false));
    scatter(a, 6, 6, 30, (x, z) => {
      const s = 0.9 + rng() * 1.5; addRock(x, z, s, true);
      for (let k = 0; k < 3; k++) { const an = rng() * 6.28, d = s * (1.1 + rng() * 0.6); addRock(x + Math.sin(an) * d, z + Math.cos(an) * d, 0.18 + rng() * 0.3, false); }
    }, { inside: true, pad: 4 });
    scatter(a, Math.round(24 * Q), -14, 1, (x, z) => addRock(x, z, 1.4 + rng() * 3.4, false, 0.3), { slope: 0, pad: 1 });
    scatter(a, Math.round(30 * Q), 2, 40, (x, z) => addRock(x, z, 0.12 + rng() * 0.22, false, 0.1), { pad: 0.5 });
  }
  // ---- Area 2 「古樹の森」: dense forest, stream, giant fallen tree ----
  let streamMesh = null;
  {
    const a = byId.get(2), bk = B.get(2);
    const [fx, fz] = polarFrom(a, -0.9, 21);
    fallenTree(bk.lm, fx, fz, -0.9 + 0.15);
    for (const [x, z] of L.stream.points) keepout.push({ x, z, r: 3.2 });
    scatter(a, Math.round(7 * Q), 5, 30, (x, z) => addTree('oak', x, z, 1.2 + rng() * 0.35, true), { inside: true, pad: 5 });
    scatter(a, Math.round(6 * Q), 5, 30, (x, z) => addTree('pine', x, z, 1.1 + rng() * 0.4, true), { inside: true, pad: 4 });
    scatter(a, Math.round(16 * Q), -14, 1, (x, z) => addTree('oak', x, z, 0.9 + rng() * 0.5, false), { pad: 2 });
    scatter(a, Math.round(28 * Q), -26, -3, (x, z) => addTree('pine', x, z, 1.0 + rng() * 0.7, false), { pad: 2 });
    scatter(a, Math.round(6 * Q), -10, 2, (x, z) => addTree('birch', x, z, 0.85 + rng() * 0.35, false));
    scatter(a, 4, 6, 30, (x, z) => addRock(x, z, 0.8 + rng() * 1.2, true), { inside: true, pad: 4 });
    scatter(a, Math.round(16 * Q), -14, 1, (x, z) => addRock(x, z, 1.2 + rng() * 3, false, 0.3), { slope: 0, pad: 1 });
    scatter(a, Math.round(20 * Q), 1, 40, (x, z) => addRock(x, z, 0.12 + rng() * 0.25, false, 0.1), { pad: 0.5 });
  }
  // ---- Area 3 「滝の水場」: waterfall + plunge pool, birch & pine ----
  let water = null;
  {
    const a = byId.get(3), bk = B.get(3);
    water = createWater(heightAt, L.wf, noise, bk.lm, moss);
    obstacles.push({ x: L.wf.x, z: L.wf.z, r: L.wf.poolR + 0.6 });
    keepout.push({ x: L.wf.x, z: L.wf.z, r: L.wf.poolR + 9 });
    scatter(a, 2, 8, 30, (x, z) => addTree('birch', x, z, 1.0 + rng() * 0.2, true), { inside: true, pad: 4 });
    scatter(a, Math.round(22 * Q), -24, -3, (x, z) => addTree('pine', x, z, 0.9 + rng() * 0.7, false));
    scatter(a, Math.round(14 * Q), -12, 2, (x, z) => addTree('birch', x, z, 0.9 + rng() * 0.4, false));
    scatter(a, Math.round(8 * Q), -12, 1, (x, z) => addTree('oak', x, z, 0.85 + rng() * 0.4, false));
    scatter(a, 5, 5, 30, (x, z) => addRock(x, z, 1.0 + rng() * 1.6, true), { inside: true, pad: 4 });
    scatter(a, Math.round(30 * Q), -14, 2, (x, z) => addRock(x, z, 1.2 + rng() * 3.4, false, 0.3), { slope: 0, pad: 1 });
    scatter(a, Math.round(24 * Q), 1, 40, (x, z) => addRock(x, z, 0.12 + rng() * 0.25, false, 0.1), { pad: 0.5 });
    streamMesh = makeStream(L.stream.points, heightAt, water.mat);
  }
  // ---- Area 4 「錆竜の巣」: scorched plateau, bones, dead trees, ring of boulders ----
  {
    const a = byId.get(4), bk = B.get(4);
    // corridors enter from the south (SW / SE); keep the north half for set pieces so the centre stays reachable
    const [bx, bz] = polarFrom(a, -0.55, 17);
    const scatterBones = bones(bk.lm, bx, bz, -0.55 + Math.PI / 2);
    scatterBones(10, a.cx, a.cz, 2, 12);
    for (let k = 0; k < 6; k++) { // arc of boulders framing the nest bowl (north-east side only)
      const an = 0.15 + k * 0.26 + rng() * 0.08, d = 10.5 + rng() * 1.5;
      const x = a.cx + Math.sin(an) * d, z = a.cz + Math.cos(an) * d;
      if (blocked(x, z, 1)) continue;
      addRock(x, z, 1.0 + rng() * 1.1, true);
    }
    keepout.push({ x: a.cx, z: a.cz, r: 9 });
    scatter(a, Math.round(14 * Q), -12, 3, (x, z) => addTree('dead', x, z, 0.9 + rng() * 0.5, walkW(x, z) > -1 && L.areaAt(x, z) === 4), { pad: 2 });
    scatter(a, Math.round(10 * Q), -26, -6, (x, z) => addTree('pine', x, z, 0.9 + rng() * 0.6, false));
    scatter(a, Math.round(32 * Q), -14, 2, (x, z) => addRock(x, z, 1.3 + rng() * 3.6, false, 0.3), { slope: 0, pad: 1 });
    scatter(a, Math.round(30 * Q), 1, 40, (x, z) => addRock(x, z, 0.12 + rng() * 0.3, false, 0.1), { pad: 0.5 });
  }
  // ---- Corridors: trees and boulders along the walls ----
  for (const c of L.cors) {
    const toNest = c.b === L.nestArea;
    scatterCorridor(c, Math.round(8 * Q), -14, -2, (x, z) => addTree(toNest && rng() < 0.5 ? 'dead' : rng() < 0.5 ? 'pine' : 'oak', x, z, 0.9 + rng() * 0.5, false));
    scatterCorridor(c, Math.round(10 * Q), -6, 0.5, (x, z) => addRock(x, z, 1.0 + rng() * 2.6, false, 0.3));
  }

  // ================= Build instanced meshes per area =================
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), tp = new THREE.Vector3(), eul = new THREE.Euler();
  for (const [id, bk] of B) {
    const grp = areaGroups.get(id);
    for (const [sp, list] of Object.entries(bk.trees)) {
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(SPECIES[sp], treeMats[sp].material, list.length);
      im.customDepthMaterial = treeMats[sp].depth;
      const geo = SPECIES[sp];

      list.forEach(([x, z, s, d], i) => {
        q.setFromEuler(eul.set((rng() - 0.5) * 0.06, rng() * 6.28, (rng() - 0.5) * 0.06));
        mtx.compose(tp.set(x, heightAt(x, z) - 0.25, z), q, sc.set(s, s * (0.9 + rng() * 0.25), s));
        im.setMatrixAt(i, mtx);
        if (d) Object.assign(d, { im, index: i, pos: tp.clone(), quat: q.clone(), scale: sc.clone(), area: id });
        im.setColorAt(i, _c.setRGB(0.88 + rng() * 0.2, 0.88 + rng() * 0.2, 0.85 + rng() * 0.15));
      });
      im.castShadow = im.receiveShadow = true;
      im.name = 'trees_' + sp;
      im.computeBoundingSphere();
      grp.add(im);
    }
    bk.rocks.forEach((list, k) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(rockGeos[k], rockMat, list.length);
      list.forEach(([x, y, z, s], i) => {
        q.setFromEuler(eul.set((rng() - 0.5) * 0.3, rng() * 6.28, (rng() - 0.5) * 0.3));
        mtx.compose(tp.set(x, y, z), q, sc.set(s * (0.9 + rng() * 0.3), s, s * (0.9 + rng() * 0.3)));
        im.setMatrixAt(i, mtx);
        im.setColorAt(i, id === 4 ? _c.setRGB(0.75 + rng() * 0.15, 0.68 + rng() * 0.12, 0.62 + rng() * 0.1) : _c.setRGB(0.9 + rng() * 0.2, 0.9 + rng() * 0.18, 0.88 + rng() * 0.15));
      });
      im.castShadow = im.receiveShadow = true;
      im.name = 'rocks';
      im.computeBoundingSphere();
      grp.add(im);
    });
    if (bk.lm.length) {
      const m = new THREE.Mesh(mergeGeos(bk.lm), lmMat);
      m.castShadow = m.receiveShadow = true;
      m.name = 'landmarks';
      grp.add(m);
    }
  }
  areaGroups.get(3).add(water.mesh, water.mist);
  // standing pillar shafts: one merged mesh, rebuilt when a pillar topples / resets
  const pillarMesh = new THREE.Mesh(new THREE.BufferGeometry(), lmMat);
  pillarMesh.castShadow = pillarMesh.receiveShadow = true;
  pillarMesh.name = 'pillars';
  areaGroups.get(1).add(pillarMesh);
  areaGroups.get(2).add(streamMesh);
  // trees are left out of the screen-space AO g-buffer: their leaves cannot be represented there, and AO from
  // hidden branches would darken the canopy. Trees carry baked AO instead.
  const aoExclude = (on) => { for (const g of Object.values(SPECIES)) g.setDrawRange(0, on ? 0 : Infinity); };
  return { aoExclude, update() {}, trees: treeCands, pillars, pillarLintel, pillarMesh, lmMat, treeMat, treeMats, SPECIES };
}

// Shallow stream ribbon following the carved bed (shares the waterfall's water material).
function makeStream(points, heightAt, mat) {
  const pos = [], uv = [], kind = [], idx = [];
  const pts = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, z0] = points[i], [x1, z1] = points[i + 1];
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.2);
    for (let k = 0; k < n; k++) pts.push([x0 + (x1 - x0) * (k / n), z0 + (z1 - z0) * (k / n)]);
  }
  pts.push(points[points.length - 1]);
  let v = 0;
  pts.forEach(([x, z], i) => {
    const [ax, az] = pts[Math.max(0, i - 1)], [bx, bz] = pts[Math.min(pts.length - 1, i + 1)];
    let tx = bx - ax, tz = bz - az; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const px = tz, pz = -tx, w = 1.25 + Math.sin(i * 0.7) * 0.2;
    if (i) v += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    const y = heightAt(x, z) + 0.32;
    pos.push(x - px * w, y, z - pz * w, x + px * w, y, z + pz * w);
    uv.push(0, v, 1, v); kind.push(0, 0);
    if (i < pts.length - 1) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.name = 'stream';
  m.renderOrder = 1;
  return m;
}

function createWater(heightAt, wf, noise, lm, moss) {
  const dx = Math.sin(wf.a), dz = Math.cos(wf.a), px = dz, pz = -dx;
  const lip = wf.pool + wf.poolR - 0.6; // cliff face position (along the waterfall axis)
  const depth = 7;
  const ox = wf.ox || 0, oz = wf.oz || 0;
  const yTop = heightAt(ox + dx * (lip + depth), oz + dz * (lip + depth)) + 0.4;
  const yBot = wf.level - 1.6;
  // --- cliff blocks the water pours over (go into the merged landmark mesh) ---
  const rockA = new THREE.Color('#3e3b37'), rockB = new THREE.Color('#6a655c');
  const block = (w, h, d, along, side, y0, seed) => {
    let g = new THREE.BoxGeometry(w, h, d, 5, 6, 3);
    g = displace(g, noise, 0.09, 0.35, seed);
    g = flat(g);
    paintFaces(g, (c, n, o) => {
      o.copy(rockA).lerp(rockB, clamp(0.45 + noise(c.x * 0.5 + seed, c.y * 0.9) * 0.45, 0, 1));
      const m = smooth(clamp((n.y - 0.45) * 2.5, 0, 1));
      o.lerp(moss, m * 0.75);
    });
    g.translate(0, y0 + h / 2, d / 2);
    g.rotateY(Math.atan2(dx, dz));
    g.translate(ox + dx * along + px * side, 0, oz + dz * along + pz * side);
    lm.push(setMat(g, 3));
  };
  block(11, yTop - yBot, depth, lip, 0, yBot, 3.1);
  block(7, (yTop - yBot) * 0.8, 6, lip + 0.8, 7.5, yBot, 5.7);
  block(7, (yTop - yBot) * 0.75, 6, lip + 0.6, -7.2, yBot, 8.3);

  const pos = [], uv = [], kind = [], idx = [];
  const strip = (pts, k) => { // pts: [{x,y,z,w,v}]
    const b = pos.length / 3;
    pts.forEach((q, i) => {
      pos.push(q.x - px * q.w, q.y, q.z - pz * q.w, q.x + px * q.w, q.y, q.z + pz * q.w);
      uv.push(0, q.v, 1, q.v); kind.push(k, k);
      if (i < pts.length - 1) { const a = b + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
  };
  // stream on top of the cliff and up the slope
  {
    const pts = []; let v = 0, prev = null;
    for (let i = 0; i <= 30; i++) {
      const along = lip + 0.1 + i * 1.1;
      const x = ox + dx * along, z = oz + dz * along;
      let y = Math.max(yTop + 0.06, heightAt(x, z) + 0.3);
      for (const o of [-1, 1]) y = Math.max(y, heightAt(x + px * o, z + pz * o) - 0.6);
      if (prev) v += Math.hypot(x - prev[0], y - prev[1], z - prev[2]);
      prev = [x, y, z];
      pts.push({ x, y, z, w: 1.5 - i * 0.025, v });
    }
    strip(pts, 0);
  }
  // falling sheet
  {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const s = i / 14;
      const along = lip + 0.1 - s * s * 1.4 - s * 0.2;
      pts.push({ x: ox + dx * along, y: yTop + 0.06 - s * (yTop + 0.06 - wf.level), z: oz + dz * along, w: 1.5 + s * 0.6, v: s * (yTop - wf.level) });
    }
    strip(pts, 2);
  }
  // plunge pool disc
  const base = pos.length / 3, seg = 28, R = wf.poolR + 0.7;
  pos.push(wf.x, wf.level, wf.z); uv.push(0.5, 0.5); kind.push(1);
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pos.push(wf.x + Math.cos(a) * R, wf.level, wf.z + Math.sin(a) * R);
    uv.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5); kind.push(1);
    if (i < seg) idx.push(base, base + i + 2, base + i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  const fallX = new THREE.Vector2(ox + dx * (lip - 1.5), oz + dz * (lip - 1.5));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uFallX: { value: fallX }, uFallN: { value: new THREE.Vector2(-dx, -dz) }, uZenith: { value: SKY.zenith }, uHorizon: { value: SKY.fogColor }, uSunDir: { value: SKY.sunDir }, uSunCol: { value: SKY.sun } }]),
    vertexShader: /* glsl */`
      #include <common>
      #include <fog_pars_vertex>
      attribute float aKind;
      varying vec2 vUv; varying float vKind; varying vec3 vW;
      void main() {
        vUv = uv; vKind = aKind;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uNoise; uniform float uTime; uniform vec2 uFallX; uniform vec2 uFallN; uniform vec3 uZenith, uHorizon, uSunDir, uSunCol;
      varying vec2 vUv; varying float vKind; varying vec3 vW;
      void main() {
        vec3 foamC = vec3(0.8, 0.83, 0.82);
        vec3 V = normalize(cameraPosition - vW);
        // animated normal from two scrolling noise layers (flow along the ribbon for streams/sheets)
        vec2 flow = vKind < 0.5 ? vec2(vUv.x * 0.6, vUv.y * 0.18 - uTime * 0.7) : vKind > 1.5 ? vec2(vUv.x * 0.5, vUv.y * 0.05 - uTime * 1.2) : vW.xz * 0.16;
        vec2 e = vec2(0.004, 0.0);
        vec2 o1 = vKind > 0.5 && vKind < 1.5 ? uTime * vec2(0.012, 0.018) : vec2(0.0);
        float h0 = texture(uNoise, flow + o1).g + texture(uNoise, flow * 2.3 - o1 * 1.7).r * 0.5;
        float hx = texture(uNoise, flow + o1 + e.xy).g + texture(uNoise, (flow + e.xy) * 2.3 - o1 * 1.7).r * 0.5;
        float hz = texture(uNoise, flow + o1 + e.yx).g + texture(uNoise, (flow + e.yx) * 2.3 - o1 * 1.7).r * 0.5;
        float ns = vKind < 0.5 ? 0.16 : vKind > 1.5 ? 0.6 : 0.14;
        vec3 Nw = normalize(vec3((h0 - hx) * ns / e.x * 0.02, 1.0, (h0 - hz) * ns / e.x * 0.02));
        if (vKind > 1.5) Nw = normalize(vec3(Nw.x, 0.35, Nw.z) + vec3(uFallN.x, 0.0, uFallN.y) * 0.9);
        vec3 R = reflect(-V, Nw);
        vec3 sky = mix(uHorizon, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.45));
        float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(Nw, V), 0.0, 1.0), 5.0);
        vec3 glint = uSunCol * pow(max(dot(R, uSunDir), 0.0), 260.0) * 6.0;
        vec3 c; float a;
        float edge = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
        if (vKind < 0.5) { // stream: shallow, the bed shows through
          vec3 body = vec3(0.045, 0.06, 0.045);
          float foam = smoothstep(0.75, 0.95, h0 * 0.75) * 0.35;
          c = mix(mix(body, sky, fres), foamC, foam) + glint;
          a = edge * mix(0.55, 0.85, max(fres * 0.7, foam));
        } else if (vKind > 1.5) { // falling sheet: aerated white water with darker gaps
          float n = texture(uNoise, vec2(vUv.x * 0.45, vUv.y * 0.035 - uTime * 0.9)).g;
          float n2 = texture(uNoise, vec2(vUv.x * 0.9 + 0.5, vUv.y * 0.08 - uTime * 1.6)).r;
          float streak = smoothstep(0.3, 0.75, n * 0.55 + n2 * 0.55);
          c = mix(mix(vec3(0.12, 0.16, 0.15), sky, 0.35), foamC * 1.15, streak) + glint * 0.3;
          a = edge * mix(0.5, 0.97, streak);
        } else { // plunge pool: dark deep body, sky reflection, foam where the fall hits
          vec3 body = vec3(0.012, 0.03, 0.028);
          c = mix(body, sky, fres) + glint;
          float d = length(vW.xz - uFallX);
          float foam = smoothstep(0.5, 0.85, h0 * 0.7 + (1.0 - smoothstep(0.0, 3.0, d)) * 0.7) * 0.85;
          c = mix(c, foamC, foam);
          float r = length(vUv - 0.5) * 2.0;
          a = smoothstep(1.0, 0.86, r) * mix(0.9, 0.98, foam);
        }
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.uniforms.uNoise = WORLD_UNIFORMS.uNoise;
  mat.uniforms.uTime = WORLD_UNIFORMS.uTime;
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'water';
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;

  // mist puffs at the base of the fall
  const M = 14, mp = new Float32Array(M * 3), ms = new Float32Array(M);
  for (let i = 0; i < M; i++) { mp[i * 3] = fallX.x; mp[i * 3 + 1] = wf.level; mp[i * 3 + 2] = fallX.y; ms[i] = i / M; }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
  mg.setAttribute('aSeed', new THREE.BufferAttribute(ms, 1));
  const mistMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uTime: WORLD_UNIFORMS.uTime, uScale: { value: 400 } },
    vertexShader: /* glsl */`
      attribute float aSeed; uniform float uTime, uScale; varying float vA;
      void main() {
        float t = fract(uTime * 0.18 + aSeed);
        float ang = aSeed * 37.0;
        vec3 p = position + vec3(cos(ang) * (0.6 + t * 2.4), t * 3.2, sin(ang) * (0.6 + t * 2.4));
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vA = sin(t * 3.14159) * 0.32;
        gl_PointSize = clamp((1.6 + t * 2.4) * uScale / -mv.z, 1.0, 256.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() { float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5)) * vA; gl_FragColor = vec4(vec3(0.92, 0.9, 0.86) * a, a); }`,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mist = new THREE.Points(mg, mistMat);
  mist.frustumCulled = false;
  mist.name = 'mist';
  mist.renderOrder = 2;
  const sz = new THREE.Vector2();
  mist.onBeforeRender = (renderer, scene, camera) => {
    renderer.getDrawingBufferSize(sz);
    mistMat.uniforms.uScale.value = sz.y / (2 * Math.tan((camera.fov * Math.PI) / 360));
  };
  return { mesh, mist, mat };
}
