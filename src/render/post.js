// Post-processing.
//   high: HDR render (MSAA) -> GTAO ambient occlusion -> subtle bloom -> neutral grade -> OutputPass (AgX + sRGB, once)
//   mid : HDR render (MSAA) -> subtle bloom -> neutral grade -> OutputPass
//   low (phones): no composer, renderer.render() straight to screen (tone mapping in materials).
import * as THREE from 'three';
import { EffectComposer } from '../../lib/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../../lib/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../../lib/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from '../../lib/addons/postprocessing/ShaderPass.js';
import { OutputPass } from '../../lib/addons/postprocessing/OutputPass.js';
import { GTAOPass } from '../../lib/addons/postprocessing/GTAOPass.js';

// Neutral, photographic grade in linear HDR (before tone mapping): tiny contrast + saturation recovery
// for AgX, no colour cast.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.08 }, uContrast: { value: 1.04 } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uSat, uContrast; varying vec2 vUv;
    void main(){
      vec4 t = texture2D(tDiffuse, vUv);
      vec3 c = max(t.rgb, 0.0);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      // contrast around middle grey in log space
      c = exp2((log2(c + 1e-5) - log2(0.18)) * uContrast + log2(0.18));
      gl_FragColor = vec4(c, t.a);
    }`,
};

export function createPost(renderer, scene, camera, quality) {
  if (quality === 'low') {
    return { enabled: false, render() { renderer.render(scene, camera); }, setSize() {} };
  }
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 2 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  let gtao = null;
  if (quality === 'high') {
    gtao = new GTAOPass(scene, camera, size.x, size.y);
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.85;
    gtao.updateGtaoMaterial({ radius: 1.2, distanceExponent: 1.5, thickness: 1.5, distanceFallOff: 1.0, scale: 1.0, samples: 12 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    // exclude alpha-card foliage / GPU grass from the AO g-buffer (they would render as solid quads)
    const gRender = gtao.render.bind(gtao);
    gtao.render = (...args) => {
      const hooks = scene.userData.aoExclude || [];
      for (const h of hooks) h(true);
      try { gRender(...args); } finally { for (const h of hooks) h(false); }
    };
    composer.addPass(gtao);
  }
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.16, 0.35, 1.6);
  composer.addPass(bloom);
  composer.addPass(new ShaderPass(GradeShader));
  composer.addPass(new OutputPass()); // tone mapping + colour space conversion (the only place they happen)
  return {
    enabled: true, composer, bloom, gtao,
    render() { composer.render(); },
    setSize(w, h) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); },
  };
}
