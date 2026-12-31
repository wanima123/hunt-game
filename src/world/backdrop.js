// Distant mountain silhouettes: 3 concentric ridge rings with aerial perspective (1 draw call).
import * as THREE from 'three';
import { makeNoise2D } from '../core/noise.js';
import { SKY } from '../render/scene.js';

export function createBackdrop(group, quality, center = { cx: 0, cz: 0 }) {
  const noise = makeNoise2D(313);
  const K = quality === 'low' ? 110 : 180;
  const layers = [
    { r: 235, base: 34, amp: 40, f: 5.0, haze: 0.58, col: '#4a5249', seed: 1 },
    { r: 390, base: 50, amp: 95, f: 3.4, haze: 0.72, col: '#5a6268', seed: 7 },
    { r: 640, base: 80, amp: 200, f: 2.2, haze: 0.84, col: '#7a8490', seed: 13, snow: true },
  ];
  const pos = [], col = [], data = [], idx = [];
  const c = new THREE.Color();
  for (const L of layers) {
    const start = pos.length / 3;
    const lc = new THREE.Color(L.col);
    for (let i = 0; i <= K; i++) {
      const th = (i / K) * Math.PI * 2;
      const cx = Math.cos(th), sz = Math.sin(th);
      let h = 0;
      // ridged multi-octave profile around the circle
      let amp = 1, f = L.f, norm = 0;
      for (let o = 0; o < 4; o++) {
        const n = 1 - Math.abs(noise(cx * f + L.seed, sz * f - L.seed));
        h += n * n * amp; norm += amp; amp *= 0.5; f *= 2.1;
      }
      h = L.base + (h / norm) * L.amp * (0.6 + 0.4 * (noise(cx * 1.2 + L.seed * 3, sz * 1.2) * 0.5 + 0.5));
      const x = center.cx + cx * L.r, z = center.cz + sz * L.r;
      const shade = 0.85 + 0.3 * (noise(cx * 30 + L.seed, sz * 30) * 0.5 + 0.5);
      // rows: bottom, mid, top
      for (const [y, k] of [[-40, 0], [h * 0.55, 0.55], [h, 1]]) {
        pos.push(x, y, z);
        c.copy(lc).multiplyScalar(shade * (0.8 + 0.25 * k));
        if (L.snow && k === 1 && h > L.base + L.amp * 0.55) c.lerp(new THREE.Color('#c9cfd8'), 0.55);
        col.push(c.r, c.g, c.b);
        data.push(L.haze, k);
      }
      if (i < K) {
        const a = start + i * 3;
        for (let rrow = 0; rrow < 2; rrow++) {
          const p0 = a + rrow, p1 = a + rrow + 1, q0 = a + 3 + rrow, q1 = a + 3 + rrow + 1;
          idx.push(p0, q0, p1, p1, q0, q1);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aHaze', new THREE.Float32BufferAttribute(data, 2));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    fog: false, depthWrite: true, side: THREE.DoubleSide, vertexColors: true,
    uniforms: { uHorizon: { value: SKY.fogColor }, uSunDir: { value: SKY.sunDir }, uSunCol: { value: SKY.scatter } },
    vertexShader: /* glsl */`
      attribute vec2 aHaze; varying vec3 vC; varying vec2 vH; varying vec3 vDir;
      void main() { vC = color; vH = aHaze; vec4 wp = modelMatrix * vec4(position, 1.0); vDir = normalize(wp.xyz - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uHorizon, uSunDir, uSunCol; varying vec3 vC; varying vec2 vH; varying vec3 vDir;
      void main() {
        float s = pow(max(dot(vDir, uSunDir), 0.0), 5.0);
        vec3 haze = mix(uHorizon, uSunCol, s * 0.7);
        float h = clamp(vH.x + (1.0 - vH.y) * 0.45, 0.0, 1.0);
        vec3 c = mix(vC, haze, h);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.name = 'backdrop';
  m.frustumCulled = false;
  m.renderOrder = -1;
  group.add(m);
  return m;
}
