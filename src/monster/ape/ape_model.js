// Model of the silverback ape "Gouenzaru": deformed torso with fur tufts, bony-browed head + jaw, glowing eyes,
// 4 dynamic tube limbs (arms/legs; one merged mesh, CPU-updated in world space every frame) and a throwable rock.
import * as THREE from 'three';
import { makeApeTextures } from './ape_tex.js';

export const NL = 4, NRL = 16, NSL = 10; // limbs (0,1 arms +x/-x; 2,3 legs +x/-x), rings, sides
export const BS = 0.9;
export const ARM_L = 1.25, LEG_L = 0.8;
export const SHOULDER = [1.0, 0.72, 0.08], HIP = [0.52, -0.95, -0.05];
export const HEAD_POS = [0, 1.02, 0.42], JAW_PIV = [0, -0.26, 0.1];
const sm = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ring radius along limb (u 0 = shoulder/hip, 1 = fist/foot tip)
export function limbR(i, u) {
  if (i < 2) { // arm
    let r;
    if (u < 0.5) r = lerp(0.56, 0.38, sm(u / 0.5)); else r = lerp(0.38, 0.47, sm((u - 0.5) / 0.22)) * (u > 0.7 ? 1 - 0.38 * sm((u - 0.7) / 0.14) : 1);
    if (u > 0.84) { const f = (u - 0.84) / 0.16; r = lerp(0.28, 0.5, sm(Math.min(1, f * 2.6))) * (f > 0.55 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((f - 0.55) / 0.45, 2))) : 1); }
    return r;
  }
  let r = u < 0.5 ? lerp(0.5, 0.3, sm(u / 0.5)) : lerp(0.3, 0.26, sm((u - 0.5) / 0.4));
  if (u > 0.82) { const f = (u - 0.82) / 0.18; r = lerp(0.26, 0.36, sm(Math.min(1, f * 2.5))) * (f > 0.6 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((f - 0.6) / 0.4, 2))) : 1); }
  return r;
}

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
// ellipsoid piece with position/scale/rotation baked in
function blob(r, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0, seg = 14) {
  const g = new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7));
  g.scale(sx, sy, sz); if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z); return g;
}

// torso surface: unit sphere direction -> local position (upright ape torso; y up, z forward)
function torsoPoint(nx, ny, nz, out) {
  const w = sm((ny + 0.1) / 1.0), lo = Math.max(0, -ny - 0.2);
  let x = nx * 1.12 * (1 + 0.38 * w) * (1 - 0.3 * lo), y = ny * 1.2 + 0.02, z = nz * 0.82 * (1 - 0.1 * lo);
  z += 0.16 * Math.max(0, -ny) * (nz > 0 ? 1 : 0.4); // pot belly
  z -= 0.26 * w * w * (nz < 0 ? 1 : 0.35); y += 0.12 * w * w; // shoulder hump behind
  out.set(x, y, z); return out;
}

function torsoGeo(seg, tufts, rng) {
  const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7));
  const p = g.attributes.position, t = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { t.fromBufferAttribute(p, i); torsoPoint(t.x, t.y, t.z, t); p.setXYZ(i, t.x, t.y, t.z); }
  g.computeVertexNormals();
  const parts = [g];
  // fur tufts: drooping open cones scattered over back / shoulders / flanks / belly
  const n = new THREE.Vector3(), q = new THREE.Vector3(), nm = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const tmpQ = new THREE.Quaternion();
  for (let k = 0; k < tufts; k++) {
    let ny = rng() * 2 - 1, ph = rng() * Math.PI * 2;
    ny = Math.sign(ny) * Math.pow(Math.abs(ny), 1.3); if (ny < -0.65) ny *= 0.5;
    const rr = Math.sqrt(1 - ny * ny), nx = Math.cos(ph) * rr, nz = Math.sin(ph) * rr;
    if (nz > 0.55 && ny < 0.5 && Math.abs(nx) < 0.5) continue; // keep the bare chest clear
    torsoPoint(nx, ny, nz, q);
    nm.set(nx / 1.12, ny / 1.2, nz / 0.82).normalize();
    dir.copy(nm).multiplyScalar(0.22).add(new THREE.Vector3(0, -1, -0.1)).normalize();
    const len = 0.4 + rng() * 0.45 + Math.max(0, ny) * 0.12;
    const c = new THREE.ConeGeometry(0.16 + rng() * 0.07, len, 5, 1, true);
    c.translate(0, len / 2 - 0.08, 0);
    tmpQ.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    c.applyQuaternion(tmpQ); c.translate(q.x, q.y, q.z);
    const u = (Math.atan2(nz, nx) / (Math.PI * 2) + 1) % 1, v = 0.5 - Math.asin(Math.max(-1, Math.min(1, ny))) / Math.PI;
    const uv = c.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
    parts.push(c);
  }
  void up; void n;
  return merge(parts);
}

export function buildApeModel(quality) {
  const low = quality === 'low';
  const TX = makeApeTextures(quality);
  let s = 12345; const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const root = new THREE.Group();
  const bodyG = new THREE.Group(); root.add(bodyG);
  const fur = (t, extra) => new THREE.MeshStandardMaterial(Object.assign({ map: t.map, normalMap: t.normalMap, roughness: 0.92, metalness: 0, normalScale: new THREE.Vector2(1.5, 1.5) }, extra));
  const mats = {
    torso: fur(TX.torso, { side: THREE.DoubleSide }), limb: fur(TX.limb, { side: THREE.DoubleSide }),
    skin: fur(TX.skin, { roughness: 0.6, normalScale: new THREE.Vector2(1.0, 1.0) }),
    crest: fur(TX.torso, { side: THREE.DoubleSide }),
    eye: new THREE.MeshStandardMaterial({ map: TX.eye, roughness: 0.2, emissive: new THREE.Color('#ff9a20'), emissiveMap: TX.eye, emissiveIntensity: 0.4 }),
    fang: new THREE.MeshStandardMaterial({ color: '#d8ceb4', roughness: 0.45 }),
    flesh: new THREE.MeshStandardMaterial({ color: '#7a1c24', roughness: 0.4 }),
    rock: new THREE.MeshStandardMaterial({ color: '#6c665e', roughness: 0.95, flatShading: true }),
  };
  const torso = new THREE.Mesh(torsoGeo(low ? 24 : 36, low ? 150 : 240, rng), mats.torso); torso.castShadow = true; bodyG.add(torso);
  torso.scale.setScalar(BS);

  // ---- head (skin) : skull, heavy brow, muzzle, ears; crest of fur on top; jaw pivots at the chin hinge
  const headG = new THREE.Group(); headG.position.set(HEAD_POS[0] * BS, HEAD_POS[1] * BS, HEAD_POS[2] * BS); bodyG.add(headG);
  const sd = low ? 12 : 16;
  const hg = merge([
    blob(0.5, 1.0, 0.92, 1.05, 0, 0, 0, 0, 0, 0, sd),
    blob(0.3, 1.55, 0.3, 0.55, 0, 0.17, 0.4, 0.12, 0, 0, sd), // brow ridge
    blob(0.3, 1.2, 0.95, 1.25, 0, -0.17, 0.5, 0, 0, 0, sd), // muzzle
    blob(0.1, 1.5, 0.9, 1, 0, -0.05, 0.77, 0, 0, 0, 8), // nose pad
    blob(0.11, 0.6, 1, 0.5, 0.52, 0.0, -0.05, 0, 0, 0, 8), blob(0.11, 0.6, 1, 0.5, -0.52, 0.0, -0.05, 0, 0, 0, 8), // ears
    blob(0.2, 1.6, 0.7, 1.1, 0.0, -0.37, 0.18, 0, 0, 0, 10), // throat
  ]);
  const head = new THREE.Mesh(hg, mats.skin); head.castShadow = true; headG.add(head);
  const cg = merge([blob(0.3, 0.9, 1.0, 2.0, 0, 0.4, -0.12, -0.25, 0, 0, 12), blob(0.4, 1.1, 0.8, 1.1, 0, 0.28, -0.3, 0, 0, 0, 12)]);
  const crest = new THREE.Mesh(cg, mats.crest); headG.add(crest);
  const jawG = new THREE.Group(); jawG.position.set(JAW_PIV[0], JAW_PIV[1], JAW_PIV[2]); headG.add(jawG);
  const jg = merge([blob(0.3, 1.25, 0.6, 1.5, 0, -0.1, 0.34, 0, 0, 0, 12), blob(0.2, 1.3, 0.8, 1.2, 0, -0.12, 0.55, 0, 0, 0, 10)]);
  const jaw = new THREE.Mesh(jg, mats.skin); jaw.castShadow = true; jawG.add(jaw);
  const fangGeo = (up, x, z) => { const c = new THREE.ConeGeometry(0.055, 0.26, 6, 1); if (!up) c.rotateX(Math.PI); c.translate(x, up ? -0.34 : 0.0, z); return c; };
  const fangs = new THREE.Mesh(merge([fangGeo(true, 0.14, 0.62), fangGeo(true, -0.14, 0.62)]), mats.fang); headG.add(fangs);
  const lfangs = new THREE.Mesh(merge([fangGeo(false, 0.12, 0.66), fangGeo(false, -0.12, 0.66)]), mats.fang); lfangs.position.y = -0.02; jawG.add(lfangs);
  // eyes (one merged draw): sunk beneath the brow
  const eg = merge([blob(0.075, 1, 1, 1, 0.2, 0.06, 0.45, 0, 0, 0, 10), blob(0.075, 1, 1, 1, -0.2, 0.06, 0.45, 0, 0, 0, 10)]);
  const eyes = new THREE.Mesh(eg, mats.eye); headG.add(eyes);
  const scar = new THREE.Mesh(blob(0.2, 0.25, 1.5, 0.3, 0.22, 0.12, 0.5, 0, 0, 0.5, 8), mats.flesh); scar.visible = false; headG.add(scar);
  const armScar = [1, -1].map((sg) => { const m = new THREE.Mesh(blob(0.3, 0.8, 0.8, 0.8, sg * 1.05 * BS, 0.7 * BS, 0.1 * BS, 0, 0, 0, 8), mats.flesh); m.visible = false; bodyG.add(m); return m; });

  // ---- limbs: one world-space dynamic tube mesh
  const NV = NSL + 1, nverts = NL * NRL * NV;
  const posA = new Float32Array(nverts * 3), norA = new Float32Array(nverts * 3), uvA = new Float32Array(nverts * 2);
  const index = new Uint16Array(NL * (NRL - 1) * NSL * 6);
  for (let i = 0; i < NL; i++) for (let k = 0; k < NRL; k++) for (let j = 0; j < NV; j++) { const vi = (i * NRL + k) * NV + j; uvA[vi * 2] = j / NSL; uvA[vi * 2 + 1] = k / (NRL - 1); }
  let ii = 0;
  for (let i = 0; i < NL; i++) for (let k = 0; k < NRL - 1; k++) for (let j = 0; j < NSL; j++) {
    const a = (i * NRL + k) * NV + j, b = a + NV, c = a + 1, d = b + 1;
    index[ii++] = a; index[ii++] = c; index[ii++] = b; index[ii++] = c; index[ii++] = d; index[ii++] = b;
  }
  const tg = new THREE.BufferGeometry();
  const pAttr = new THREE.BufferAttribute(posA, 3); pAttr.setUsage(THREE.DynamicDrawUsage);
  const nAttr = new THREE.BufferAttribute(norA, 3); nAttr.setUsage(THREE.DynamicDrawUsage);
  tg.setAttribute('position', pAttr); tg.setAttribute('normal', nAttr); tg.setAttribute('uv', new THREE.BufferAttribute(uvA, 2)); tg.setIndex(new THREE.BufferAttribute(index, 1));
  tg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const limbMesh = new THREE.Mesh(tg, mats.limb);
  limbMesh.frustumCulled = false; limbMesh.castShadow = true;
  limbMesh.matrixAutoUpdate = false; limbMesh.matrixWorldAutoUpdate = false;
  root.add(limbMesh);

  // ---- thrown rock
  const rg = new THREE.IcosahedronGeometry(0.7, 1); const rp = rg.attributes.position;
  for (let i = 0; i < rp.count; i++) { const f = 0.8 + 0.4 * Math.abs(Math.sin(rp.getX(i) * 7.3 + rp.getY(i) * 5.1 + rp.getZ(i) * 3.7)); rp.setXYZ(i, rp.getX(i) * f, rp.getY(i) * f * 0.85, rp.getZ(i) * f); }
  rg.computeVertexNormals();
  const rock = new THREE.Mesh(rg, mats.rock); rock.castShadow = true; rock.visible = false; rock.frustumCulled = false; root.add(rock);
  rock.matrixAutoUpdate = false; rock.matrixWorldAutoUpdate = false;

  return { root, bodyG, headG, jawG, torso, head, eyes, fangs, scar, armScar, mats, limbMesh, tg, posA, norA, pAttr, nAttr, rock };
}
