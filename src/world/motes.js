// Floating pollen / dust motes that catch the late-afternoon sun around the camera (1 draw call).
import * as THREE from 'three';
import { makeRng } from '../core/mathx.js';

export function createMotes(group, quality) {
  const N = quality === 'low' ? 110 : quality === 'mid' ? 260 : 400;
  const B = 22; // box size around the camera
  const rng = makeRng(77);
  const seed = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) seed[i] = rng();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const U = {
    uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uScale: { value: 400 }, uBox: { value: B },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: U,
    vertexShader: /* glsl */`
      attribute vec4 aSeed; uniform float uTime, uScale, uBox; uniform vec3 uCenter; varying float vA;
      void main() {
        vec3 p = aSeed.xyz * uBox;
        float t = uTime + aSeed.w * 50.0;
        p += vec3(uTime * 0.35, sin(t * 0.4) * 0.6 + uTime * 0.05, uTime * 0.18);
        p += vec3(sin(t * 0.9 + aSeed.y * 6.0), cos(t * 0.7 + aSeed.x * 6.0) * 0.5, cos(t * 0.8 + aSeed.z * 6.0)) * 0.5;
        vec3 o = uCenter - uBox * 0.5;
        p = mod(p - o, uBox) + o;
        p.y = uCenter.y - 1.5 + mod(p.y - uCenter.y + 1.5, uBox * 0.35);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        vec3 rel = (p - uCenter) / (uBox * 0.5);
        float edge = 1.0 - smoothstep(0.65, 1.0, max(abs(rel.x), abs(rel.z)));
        vA = edge * smoothstep(0.6, 2.0, d) * (0.55 + 0.45 * sin(t * 2.0 + aSeed.x * 30.0));
        gl_PointSize = clamp((0.045 + aSeed.w * 0.04) * uScale / d, 1.0, 14.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() { vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(d)) * vA; gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * a * 0.9, a); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.name = 'motes';
  const fwd = new THREE.Vector3(), size = new THREE.Vector2();
  pts.onBeforeRender = (renderer, scene, camera) => {
    camera.getWorldDirection(fwd);
    U.uCenter.value.copy(camera.position).addScaledVector(fwd, B * 0.35);
    renderer.getDrawingBufferSize(size);
    U.uScale.value = size.y / (2 * Math.tan((camera.fov * Math.PI) / 360));
  };
  group.add(pts);
  return { update(time) { U.uTime.value = time; } };
}
