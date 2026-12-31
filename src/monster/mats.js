// Materials for the monster. A small shader patch adds per-vertex roughness (aRough) and
// reads micro-roughness from the normal map's alpha; thin surfaces (wing membrane) get
// back-lit transmission from the key light.
import * as THREE from 'three';
import { getTextures } from './tex.js';

export function patch(mat, { thin = 0 } = {}) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aRough;\nvarying float vRough;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = aRough;');
    let f = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRough;')
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * vRough;
#ifdef USE_NORMALMAP
roughnessFactor *= 0.35 + 1.3 * texture2D( normalMap, vNormalMapUv ).a;
#endif
roughnessFactor = clamp( roughnessFactor, 0.06, 1.0 );`);
    if (thin > 0) f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{ float bl = max( 0.0, -dot( normal, directionalLights[ 0 ].direction ) );
  totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.0, 0.55, 0.35 ) * directionalLights[ 0 ].color * ( 0.15 + bl ) * ${thin.toFixed(2)}; }
#endif`);
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'monster-' + thin;
  return mat;
}

export function makeMaterials(quality) {
  const T = getTextures(quality);
  const hi = quality === 'high';
  const std = (o) => (hi ? new THREE.MeshPhysicalMaterial(o) : new THREE.MeshStandardMaterial(o));
  const base = { vertexColors: true, metalness: 0, roughness: 1 };
  const hide = std({ ...base, map: T.scales.map, normalMap: T.scales.normalMap, normalScale: new THREE.Vector2(1.1, 1.1),
    ...(hi ? { sheen: 0.5, sheenColor: new THREE.Color('#6a2410'), sheenRoughness: 0.55 } : {}) });
  const plate = std({ ...base, map: T.keratin.map, normalMap: T.keratin.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), ...(hi ? { clearcoat: 0.15, clearcoatRoughness: 0.5 } : {}) });
  const horn = std({ ...base, map: T.horn.map, normalMap: T.horn.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), ...(hi ? { clearcoat: 0.35, clearcoatRoughness: 0.3 } : {}) });
  const flesh = std({ ...base, map: T.flesh.map, normalMap: T.flesh.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), ...(hi ? { clearcoat: 0.6, clearcoatRoughness: 0.2 } : {}) });
  const memb = new THREE.MeshStandardMaterial({ ...base, map: T.membrane.map, normalMap: T.membrane.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), side: THREE.DoubleSide });
  for (const m of [hide, plate, horn, flesh]) patch(m);
  patch(memb, { thin: 0.28 });
  const eye = quality === 'low'
    ? new THREE.MeshStandardMaterial({ map: T.iris, emissiveMap: T.iris, emissive: '#ffb020', emissiveIntensity: 2, roughness: 0.08 })
    : new THREE.MeshPhysicalMaterial({ map: T.iris, emissiveMap: T.iris, emissive: '#ffb020', emissiveIntensity: 2, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.03 });
  const ember = new THREE.MeshStandardMaterial({ color: '#2a1410', emissive: '#ff5a10', emissiveIntensity: 0, roughness: 0.5 });
  return { hide, plate, horn, flesh, memb, eye, ember };
}
