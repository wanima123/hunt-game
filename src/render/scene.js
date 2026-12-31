// Renderer, physically-based sky (Preetham) with clouds, sun + sky IBL, atmospheric haze, shadows.
import * as THREE from 'three';
import { Sky } from '../../lib/addons/objects/Sky.js';
import { getNoiseTexture, WORLD_UNIFORMS } from '../world/noisetex.js';
import { setTexRenderer } from '../world/texgen.js';

const SKY_PARAMS = { turbidity: 4.2, rayleigh: 1.35, mieCoefficient: 0.0045, mieDirectionalG: 0.82 };
const SUN_DIR = new THREE.Vector3(-0.72, 0.3, -0.56).normalize(); // late afternoon, ~17 deg elevation

// ---- CPU port of the Preetham sky (same maths as the Sky addon) to derive fog / sun / ambient colours ----
function preetham(dir, sun, P) {
  const e = Math.E, pi = Math.PI;
  const totalRayleigh = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
  const MieConst = [1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14];
  const cutoffAngle = 1.6110731556870734, steepness = 1.5, EE = 1000;
  const zc = Math.max(-1, Math.min(1, sun.y));
  const sunE = EE * Math.max(0, 1 - Math.pow(e, -((cutoffAngle - Math.acos(zc)) / steepness)));
  const sunfade = 1 - Math.min(1, Math.max(0, 1 - Math.exp(sun.y / 450000)));
  const rc = P.rayleigh - (1 - sunfade);
  const c = 0.2 * P.turbidity * 10e-18;
  const bR = totalRayleigh.map((v) => v * rc), bM = MieConst.map((v) => 0.434 * c * v * P.mieCoefficient);
  const za = Math.acos(Math.max(0, dir.y));
  const inv = 1 / (Math.cos(za) + 0.15 * Math.pow(93.885 - (za * 180) / pi, -1.253));
  const sR = 8.4e3 * inv, sM = 1.25e3 * inv;
  const Fex = [0, 1, 2].map((i) => Math.exp(-(bR[i] * sR + bM[i] * sM)));
  const cosT = dir.x * sun.x + dir.y * sun.y + dir.z * sun.z;
  const rPhase = 0.05968310365946075 * (1 + Math.pow(cosT * 0.5 + 0.5, 2));
  const g = P.mieDirectionalG, g2 = g * g;
  const mPhase = 0.07957747154594767 * ((1 - g2) / Math.pow(1 - 2 * g * cosT + g2, 1.5));
  const out = new THREE.Color();
  const k = Math.min(1, Math.max(0, Math.pow(1 - sun.y, 5)));
  const rgb = [0, 1, 2].map((i) => {
    const r = (bR[i] * rPhase + bM[i] * mPhase) / (bR[i] + bM[i]);
    let Lin = Math.pow(sunE * r * (1 - Fex[i]), 1.5);
    Lin *= 1 + (Math.pow(sunE * r * Fex[i], 0.5) - 1) * k;
    const L0 = 0.1 * Fex[i];
    const tex = (Lin + L0) * 0.04 + [0, 0.0003, 0.00075][i];
    return Math.pow(tex, 1 / (1.2 + 1.2 * sunfade));
  });
  out.setRGB(rgb[0], rgb[1], rgb[2], THREE.LinearSRGBColorSpace);
  out.Fex = Fex;
  return out;
}

const dirFrom = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
const sunAz = Math.atan2(SUN_DIR.x, SUN_DIR.z);
const horizonAway = preetham(dirFrom(sunAz + Math.PI * 0.6, 0.05), SUN_DIR, SKY_PARAMS);
const horizonSide = preetham(dirFrom(sunAz + Math.PI * 0.5, 0.04), SUN_DIR, SKY_PARAMS);
const horizonSun = preetham(dirFrom(sunAz, 0.06), SUN_DIR, SKY_PARAMS);
const zenith = preetham(new THREE.Vector3(0, 1, 0), SUN_DIR, SKY_PARAMS);
const sunT = preetham(SUN_DIR, SUN_DIR, SKY_PARAMS).Fex; // transmittance toward the sun = sunlight colour
const sunCol = new THREE.Color().setRGB(sunT[0], sunT[1], sunT[2], THREE.LinearSRGBColorSpace);
sunCol.multiplyScalar(1 / Math.max(sunCol.r, sunCol.g, sunCol.b));

export const SKY = {
  sunDir: SUN_DIR,
  sun: sunCol,
  fogColor: horizonSide.clone().lerp(horizonAway, 0.5),
  scatter: horizonSun.clone(),
  zenith: zenith.clone(),
  // legacy names used by older code
  horizon: horizonSide.clone(), top: zenith.clone(),
};

// Exp2 haze, thicker near the ground, with an aerial-perspective floor and sun-side in-scattering.
// The fog colour is converted to the output space of the material (tone mapped on screen, linear in post).
let fogPatched = false;
function patchFog() {
  if (fogPatched) return;
  fogPatched = true;
  const sd = SKY.sunDir, sc = SKY.scatter;
  const f = (v) => v.toFixed(4);
  THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
    varying float vFogDepth; varying vec3 vFogWorld;
  #endif`;
  THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
    vFogDepth = - mvPosition.z;
    vFogWorld = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
  #endif`;
  THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogWorld;
    #ifdef FOG_EXP2
      uniform float fogDensity;
    #else
      uniform float fogNear; uniform float fogFar;
    #endif
    const vec3 FOG_SUN_DIR = vec3(${f(sd.x)}, ${f(sd.y)}, ${f(sd.z)});
    const vec3 FOG_SUN_COL = vec3(${f(sc.r)}, ${f(sc.g)}, ${f(sc.b)});
  #endif`;
  THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
    #ifdef FOG_EXP2
      float fDist = length(vFogWorld);
      vec3 fDir = vFogWorld / max(fDist, 1e-3);
      float fH = cameraPosition.y + vFogWorld.y * 0.5;
      float fHf = mix(0.45, 1.0, exp(-max(fH - 1.0, 0.0) * 0.045));
      float fogFactor = 1.0 - exp(-fogDensity * fHf * fDist);
      float fSun = pow(max(dot(fDir, FOG_SUN_DIR), 0.0), 10.0);
      vec3 fCol = mix(fogColor, FOG_SUN_COL, fSun * 0.45);
    #else
      float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
      vec3 fCol = fogColor;
    #endif
    #ifdef TONE_MAPPING
      fCol = toneMapping(fCol);
    #endif
    fCol = linearToOutputTexel(vec4(fCol, 1.0)).rgb;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fCol, fogFactor);
  #endif`;
}

export const SHADOW_CFG = {
  low: { size: 1024, ext: 30, type: THREE.PCFSoftShadowMap, radius: 1 },
  mid: { size: 2048, ext: 38, type: THREE.PCFShadowMap, radius: 2.2 },
  high: { size: 4096, ext: 44, type: THREE.PCFShadowMap, radius: 2.6 },
};

export function createRenderer(canvas, quality) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'high' ? 2 : quality === 'mid' ? 1.5 : 1.25));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.68;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = (SHADOW_CFG[quality] || SHADOW_CFG.mid).type;
  setTexRenderer(renderer);
  return renderer;
}

export function createScene(quality) {
  patchFog();
  WORLD_UNIFORMS.uNoise.value = getNoiseTexture();
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(SKY.fogColor, 0.0024);

  // Preetham sky + a procedural cloud layer (composited in the sky's output space).
  const makeSky = () => {
    const sky = new Sky();
    const u = sky.material.uniforms;
    u.turbidity.value = SKY_PARAMS.turbidity; u.rayleigh.value = SKY_PARAMS.rayleigh;
    u.mieCoefficient.value = SKY_PARAMS.mieCoefficient; u.mieDirectionalG.value = SKY_PARAMS.mieDirectionalG;
    u.sunPosition.value.copy(SUN_DIR);
    u.uNoise = WORLD_UNIFORMS.uNoise; u.uTime = WORLD_UNIFORMS.uTime;
    u.uFog = { value: SKY.fogColor };
    sky.material.fragmentShader = sky.material.fragmentShader
      .replace('uniform vec3 up;', 'uniform vec3 up; uniform sampler2D uNoise; uniform float uTime; uniform vec3 uFog;')
      .replace('gl_FragColor = vec4( retColor, 1.0 );', /* glsl */`
        float hY = direction.y;
        if (hY > 0.0) {
          vec2 cuv = direction.xz / (hY + 0.08) * 0.055 + uTime * vec2(0.0009, 0.0004);
          float n = texture2D(uNoise, cuv).r * 0.55 + texture2D(uNoise, cuv * 2.7 + 0.31).g * 0.3 + texture2D(uNoise, cuv * 7.1 + 0.7).g * 0.15;
          float cov = smoothstep(0.52, 0.72, n) * smoothstep(0.0, 0.12, hY) * (1.0 - smoothstep(0.55, 0.9, hY) * 0.6);
          float dens = smoothstep(0.52, 0.85, n);
          float toSun = max(dot(direction, vSunDirection), 0.0);
          vec3 lit = mix(vec3(0.62, 0.62, 0.64), vec3(1.0, 0.86, 0.66), 0.55) * (0.75 + 0.6 * pow(toSun, 6.0));
          vec3 cc = mix(lit, lit * vec3(0.55, 0.57, 0.62), dens * 0.65);
          retColor = mix(retColor, cc, cov * 0.85);
        }
        // below the horizon: blend into the haze colour (terrain/backdrop covers it anyway)
        retColor = mix(retColor, uFog, smoothstep(0.02, -0.06, direction.y));
        gl_FragColor = vec4( retColor, 1.0 );`);
    return sky;
  };
  const sky = makeSky();
  sky.scale.setScalar(1800);
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  sky.name = 'sky';
  scene.add(sky);

  // IBL: the same sky over a dark ground disc (bounce light), baked once into a PMREM environment.
  const envScene = new THREE.Scene();
  const envSky = makeSky();
  envSky.scale.setScalar(100);
  envScene.add(envSky);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.05, 0.035) }));
  ground.position.y = -1;
  envScene.add(ground);
  scene.userData.envScene = envScene;

  const hemi = new THREE.HemisphereLight(SKY.zenith.clone().multiplyScalar(0.9), new THREE.Color(0.12, 0.1, 0.07), 0.25);
  scene.add(hemi);

  const cfg = SHADOW_CFG[quality] || SHADOW_CFG.mid;
  const sun = new THREE.DirectionalLight(SKY.sun, 4.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(cfg.size, cfg.size);
  const ext = cfg.ext;
  Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 220 });
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = cfg.radius;
  scene.add(sun, sun.target);

  // Shadow frustum follows a focus point, snapped to texels to avoid shimmering.
  const followSun = (focus) => {
    const texel = (ext * 2) / cfg.size;
    const fx = Math.round(focus.x / texel) * texel;
    const fz = Math.round(focus.z / texel) * texel;
    sun.target.position.set(fx, focus.y, fz);
    sun.position.set(fx, focus.y, fz).addScaledVector(SKY.sunDir, 110);
    sky.position.copy(focus);
  };

  const bakeEnv = (renderer) => {
    const pm = new THREE.PMREMGenerator(renderer);
    envSky.material.toneMapped = false;
    ground.material.toneMapped = false;
    scene.environment = pm.fromScene(envScene, 0.0).texture;
    scene.environmentIntensity = 0.7;
    pm.dispose();
  };
  return { scene, sun, hemi, sky, followSun, bakeEnv };
}
