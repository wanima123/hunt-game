// Model of the swamp octopus "Nuradoom": deformed mantle/head, slit-pupil eyes, beak, siphon, fins and
// 8 dynamic tube tentacles (one merged mesh, CPU-updated in world space every frame).
import * as THREE from 'three';
import { makeOctoTextures } from './octo_tex.js';

export const NT = 8, NR = 20, NS = 10, NB = 11; // tentacles, rings, sides, rings on the Bezier part
export const R0 = 0.95, BS = 1.25;
export const ringRest = (k) => R0 * Math.pow(1 - k / (NR - 1), 0.9) + 0.06;
export const ANG = Array.from({ length: NT }, (_, i) => ((i + 0.5) / NT) * Math.PI * 2);

function merge(geos) {
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3); uv.set(g.attributes.uv.array, vo * 2);
    for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo;
    vo += g.attributes.position.count; io += g.index.count;
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.BufferAttribute(pos, 3)); r.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); r.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  r.setIndex(new THREE.BufferAttribute(idx, 1));
  return r;
}

function mantleGeo(seg) {
  const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7));
  const p = g.attributes.position, tmp = new THREE.Vector3();
  const sm = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    tmp.fromBufferAttribute(p, i);
    const nx = tmp.x, ny = tmp.y, nz = tmp.z;
    let x = nx * 1.85, y = ny * 1.75 + 0.8, z = nz * 2.05 - 0.35;
    const w = sm((ny - nz * 0.55 + 0.1) / 1.3);
    y += w * w * 1.1; z -= w * w * 1.9;
    const q = 1 - 0.38 * w * w; x *= q; z = (z + 0.35) * q - 0.35;
    const lo = Math.max(0, -ny - 0.25); x *= 1 - 0.28 * lo; z *= 1 - 0.1 * lo;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

export function buildOctoModel(quality) {
  const low = quality === 'low';
  const TX = makeOctoTextures(quality);
  const root = new THREE.Group();
  const bodyG = new THREE.Group(); root.add(bodyG);
  const phys = (t, extra) => new THREE.MeshPhysicalMaterial(Object.assign({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1, metalness: 0, clearcoat: 0.18, clearcoatRoughness: 0.3, normalScale: new THREE.Vector2(1.0, 1.0), sheen: 0.4, sheenColor: new THREE.Color('#9a5a8a'), sheenRoughness: 0.5 }, extra));
  const mats = {
    body: phys(TX.body), tent: phys(TX.tent, { side: THREE.DoubleSide }),
    eye: new THREE.MeshPhysicalMaterial({ map: TX.eye, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, emissive: new THREE.Color('#ff9a20'), emissiveMap: TX.eye, emissiveIntensity: 0.25 }),
    beak: new THREE.MeshStandardMaterial({ color: '#2a1a16', roughness: 0.35, metalness: 0.1 }),
    flesh: new THREE.MeshStandardMaterial({ color: '#8a2a34', roughness: 0.3 }),
    ink: new THREE.MeshStandardMaterial({ color: '#150a22', roughness: 0.18, metalness: 0.1 }),
  };
  const seg = low ? 32 : 48;
  const body = new THREE.Mesh(mantleGeo(seg), mats.body); body.castShadow = true; bodyG.add(body);
  // eyes
  const eyes = [];
  for (const s of [1, -1]) {
    const grp = new THREE.Group(); grp.position.set(s * 1.52, 0.55, 1.12); bodyG.add(grp);
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.62, low ? 14 : 20, low ? 10 : 14), mats.eye); m.rotation.y = s * 1.05; m.scale.set(1, 1, 1); grp.add(m);
    const lid = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.14, 8, low ? 14 : 22), mats.body); lid.position.set(0, 0, 0); lid.rotation.y = s * 1.05; lid.position.set(Math.sin(s * 1.05) * 0.18, 0, Math.cos(s * 1.05) * 0.18); grp.add(lid);
    eyes.push({ grp, m, lid });
  }
  // beak + siphon (merged)
  const beakParts = [];
  const up = new THREE.ConeGeometry(0.36, 0.95, 10); up.rotateX(2.35); up.translate(0, -0.55, 1.3);
  const lo = new THREE.ConeGeometry(0.3, 0.7, 10); lo.rotateX(1.1); lo.translate(0, -0.85, 1.28);
  beakParts.push(up, lo);
  const sg = new THREE.CylinderGeometry(0.2, 0.3, 1.4, 10); sg.rotateX(1.9); sg.translate(1.0, -0.5, 1.1);
  const beak = new THREE.Mesh(merge([up, lo]), mats.beak); beak.castShadow = true; bodyG.add(beak);
  const siphon = new THREE.Mesh(sg, mats.body); siphon.castShadow = true; bodyG.add(siphon);
  // fins (cuttlefish-like flaps at the back of the mantle)
  const fins = [];
  for (const s of [1, -1]) {
    const fg = new THREE.SphereGeometry(1, 16, 10);
    const f = new THREE.Mesh(fg, mats.body); f.scale.set(1.45, 0.14, 1.25); f.position.set(s * 1.9, 1.6, -2.1); f.rotation.set(0.2, s * -0.5, s * -0.35); f.castShadow = true; bodyG.add(f); fins.push(f);
  }
  const scar = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 8), mats.flesh); scar.scale.set(1, 0.35, 1); scar.position.set(-1.45, 1.55, -2.0); scar.rotation.set(0.1, 0.5, 0.45); scar.visible = false; bodyG.add(scar);

  // ---- tentacles (world-space dynamic tube) ----
  const NV = NS + 1, nverts = NT * NR * NV;
  const posA = new Float32Array(nverts * 3), norA = new Float32Array(nverts * 3), uvA = new Float32Array(nverts * 2);
  const index = new Uint16Array(NT * (NR - 1) * NS * 6);
  const vRest = new Float32Array(NR);
  let vacc = 0;
  for (let k = 0; k < NR; k++) { if (k > 0) vacc += (k <= NB - 1 ? 0.55 : 0.45) / (6.283 * Math.max(0.1, ringRest(k))) * 0.5; vRest[k] = vacc; }
  for (let i = 0; i < NT; i++) for (let k = 0; k < NR; k++) for (let j = 0; j < NV; j++) {
    const vi = (i * NR + k) * NV + j; uvA[vi * 2] = j / NS; uvA[vi * 2 + 1] = vRest[k];
  }
  let ii = 0;
  for (let i = 0; i < NT; i++) for (let k = 0; k < NR - 1; k++) for (let j = 0; j < NS; j++) {
    const a = (i * NR + k) * NV + j, b = a + NV, c = a + 1, d = b + 1;
    index[ii++] = a; index[ii++] = b; index[ii++] = c; index[ii++] = c; index[ii++] = b; index[ii++] = d;
  }
  const tg = new THREE.BufferGeometry();
  const pAttr = new THREE.BufferAttribute(posA, 3); pAttr.setUsage(THREE.DynamicDrawUsage);
  const nAttr = new THREE.BufferAttribute(norA, 3); nAttr.setUsage(THREE.DynamicDrawUsage);
  tg.setAttribute('position', pAttr); tg.setAttribute('normal', nAttr); tg.setAttribute('uv', new THREE.BufferAttribute(uvA, 2)); tg.setIndex(new THREE.BufferAttribute(index, 1));
  tg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const tentMesh = new THREE.Mesh(tg, mats.tent);
  tentMesh.frustumCulled = false; tentMesh.castShadow = true; tentMesh.receiveShadow = false;
  tentMesh.matrixAutoUpdate = false; tentMesh.matrixWorldAutoUpdate = false; // vertices are written in world space
  root.add(tentMesh);

  // ink droplets (10) + puddles (10)
  const ink = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 8, 6), mats.ink, 20);
  ink.frustumCulled = false; ink.matrixAutoUpdate = false; ink.matrixWorldAutoUpdate = false; ink.castShadow = false;
  ink.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(ink);

  return { root, bodyG, body, eyes, beak, siphon, fins, scar, mats, tentMesh, tg, posA, norA, pAttr, nAttr, vRest, ink };
}
