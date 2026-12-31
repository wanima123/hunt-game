// Wing membrane: 11 control points from the wing bones (root space) -> subdivided,
// billowing surface with a fixed UV chart (vein texture) and per-vertex tint. No allocation per frame.
import * as THREE from 'three';
import { PAL } from './geo.js';

// coarse fan: 0 shoulder 1 elbow 2 wrist 3 f1 4 m12 5 f2 6 m23 7 f3 8 m3b 9 body attach 10 leading edge
const TRI = [2, 3, 4, 2, 4, 5, 2, 5, 6, 2, 6, 7, 2, 7, 8, 2, 8, 9, 2, 9, 1, 1, 9, 0, 0, 10, 2, 0, 2, 1];
const CHART = [[0, 0], [0.35, 0.05], [0.7, 0.12], [1, 0.18], [0.84, 0.4], [0.94, 0.58], [0.68, 0.68], [0.74, 0.88], [0.42, 0.86], [0.05, 0.8], [0.36, -0.06]];
const EDGE = [0, 0, 0, 0.3, 1, 0.3, 1, 0.3, 1, 0.5, 0.7];

export class Membrane {
  constructor(material, n = 4) {
    const nT = TRI.length / 3, perV = ((n + 1) * (n + 2)) / 2, perT = n * n;
    this.n = n; this.nV = nT * perV;
    this.bary = new Float32Array(this.nV * 3); this.coarse = new Uint8Array(this.nV * 3);
    const uv = new Float32Array(this.nV * 2), col = new Float32Array(this.nV * 3), rough = new Float32Array(this.nV).fill(1), idx = [];
    const c = new THREE.Color();
    let v = 0;
    for (let t = 0; t < nT; t++) {
      const [a, b, cc] = [TRI[t * 3], TRI[t * 3 + 1], TRI[t * 3 + 2]];
      const base = v, id = (i, j) => base + (i * (2 * n + 3 - i)) / 2 + j; // row i has n+1-i verts
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const b1 = i / n, b2 = j / n, b0 = 1 - b1 - b2;
        this.bary.set([b0, b1, b2], v * 3); this.coarse.set([a, b, cc], v * 3);
        uv[v * 2] = CHART[a][0] * b0 + CHART[b][0] * b1 + CHART[cc][0] * b2;
        uv[v * 2 + 1] = CHART[a][1] * b0 + CHART[b][1] * b1 + CHART[cc][1] * b2;
        const e = EDGE[a] * b0 + EDGE[b] * b1 + EDGE[cc] * b2;
        c.copy(PAL.memb).lerp(PAL.membEdge, e);
        col.set([c.r, c.g, c.b], v * 3);
        v++;
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
        idx.push(id(i, j), id(i + 1, j), id(i, j + 1));
        if (j < n - i - 1) idx.push(id(i + 1, j), id(i + 1, j + 1), id(i, j + 1));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.nV * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nV * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aRough', new THREE.BufferAttribute(rough, 1));
    g.setIndex(idx);
    this.idx = g.index.array;
    this.geometry = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._c = new THREE.Vector3(); this._tn = new Float32Array(TRI.length);
  }
  // P: 11 control points in root space
  update(P) {
    const pa = this.geometry.attributes.position.array, na = this.geometry.attributes.normal.array, tn = this._tn;
    const a = this._a, b = this._b, c = this._c;
    // coarse triangle normals + sag amount (billow downward, scaled by size)
    for (let t = 0; t < TRI.length; t += 3) {
      const p0 = P[TRI[t]], p1 = P[TRI[t + 1]], p2 = P[TRI[t + 2]];
      a.subVectors(p1, p0); b.subVectors(p2, p0); c.crossVectors(a, b);
      const area = c.length() * 0.5; c.normalize();
      const s = c.y > 0 ? -1 : 1; // push along the normal toward -Y (gravity sag)
      const amp = Math.min(0.35, Math.sqrt(area) * 0.09) * s * Math.min(1, Math.abs(c.y) + 0.3);
      tn[t] = c.x * amp; tn[t + 1] = c.y * amp; tn[t + 2] = c.z * amp;
    }
    for (let v = 0, tIdx = 0; v < this.nV; v++) {
      const b0 = this.bary[v * 3], b1 = this.bary[v * 3 + 1], b2 = this.bary[v * 3 + 2];
      const q0 = P[this.coarse[v * 3]], q1 = P[this.coarse[v * 3 + 1]], q2 = P[this.coarse[v * 3 + 2]];
      tIdx = Math.floor(v / (((this.n + 1) * (this.n + 2)) / 2)) * 3;
      const bub = 27 * b0 * b1 * b2;
      pa[v * 3] = q0.x * b0 + q1.x * b1 + q2.x * b2 + tn[tIdx] * bub;
      pa[v * 3 + 1] = q0.y * b0 + q1.y * b1 + q2.y * b2 + tn[tIdx + 1] * bub;
      pa[v * 3 + 2] = q0.z * b0 + q1.z * b1 + q2.z * b2 + tn[tIdx + 2] * bub;
    }
    na.fill(0);
    const I = this.idx;
    for (let i = 0; i < I.length; i += 3) {
      const i0 = I[i] * 3, i1 = I[i + 1] * 3, i2 = I[i + 2] * 3;
      a.set(pa[i1] - pa[i0], pa[i1 + 1] - pa[i0 + 1], pa[i1 + 2] - pa[i0 + 2]);
      b.set(pa[i2] - pa[i0], pa[i2 + 1] - pa[i0 + 1], pa[i2 + 2] - pa[i0 + 2]);
      c.crossVectors(a, b);
      na[i0] += c.x; na[i0 + 1] += c.y; na[i0 + 2] += c.z; na[i1] += c.x; na[i1 + 1] += c.y; na[i1 + 2] += c.z; na[i2] += c.x; na[i2 + 1] += c.y; na[i2 + 2] += c.z;
    }
    for (let v = 0; v < this.nV; v++) { const x = na[v * 3], y = na[v * 3 + 1], z = na[v * 3 + 2], l = Math.hypot(x, y, z) || 1; na[v * 3] = x / l; na[v * 3 + 1] = y / l; na[v * 3 + 2] = z / l; }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.normal.needsUpdate = true;
  }
}
