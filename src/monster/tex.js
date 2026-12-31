// Procedural, tileable surface textures for the monster (generated once at load, cached).
// Each material gets: map (albedo detail, multiplied with vertex colour) and normalMap
// (RGB = tangent-space normal, A = roughness, read by a small shader patch).
import * as THREE from 'three';

const cache = new Map();

// ---- tileable noise ----
const hash2 = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, y, P, s) { // period P (integer) in both axes
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % P) + P) % P, y0 = ((yi % P) + P) % P, x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
  const a = hash2(x0, y0, s), b = hash2(x1, y0, s), c = hash2(x0, y1, s), d = hash2(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, P, oct, s) { let a = 0, f = 1, w = 0.5, n = 0; for (let i = 0; i < oct; i++) { a += w * vnoise(x * f, y * f, P * f, s + i); n += w; f *= 2; w *= 0.5; } return a / n; }

// Height field -> RGBA normal (A = roughness 0..1), RGBA albedo.
function finish(N, H, rough, alb, strength) {
  const nrm = new Uint8Array(N * N * 4), col = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const hx = H[y * N + ((x + 1) % N)] - H[y * N + ((x - 1 + N) % N)];
    const hy = H[((y + 1) % N) * N + x] - H[((y - 1 + N) % N) * N + x];
    let nx = -hx * strength, ny = -hy * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    nrm[i * 4] = (nx * 0.5 + 0.5) * 255; nrm[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; nrm[i * 4 + 2] = (nz * 0.5 + 0.5) * 255;
    nrm[i * 4 + 3] = Math.max(0, Math.min(255, rough[i] * 255));
    col[i * 4] = Math.min(255, alb[i * 3] * 255); col[i * 4 + 1] = Math.min(255, alb[i * 3 + 1] * 255); col[i * 4 + 2] = Math.min(255, alb[i * 3 + 2] * 255); col[i * 4 + 3] = 255;
  }
  const mk = (data, srgb) => {
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: mk(col, true), normalMap: mk(nrm, false) };
}

// Imbricated rhombic scales: CX x CY scales per tile (offset rows), domed, overlapping toward -v.
function scales(N, CX, CY) {
  const H = new Float32Array(N * N), R = new Float32Array(N * N), A = new Float32Array(N * N * 3);
  const cx = [], cy = [], cv = [];
  for (let j = 0; j < CY; j++) for (let i = 0; i < CX; i++) {
    cx.push((i + (j % 2) * 0.5 + (hash2(i, j, 7) - 0.5) * 0.42) / CX);
    cy.push((j + (hash2(i, j, 9) - 0.5) * 0.36) / CY);
    cv.push(hash2(i, j, 11));
  }
  const sx = CX, sy = CY * 0.85; // anisotropic metric: scales a bit longer than wide
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    const gi = Math.floor(u * CX), gj = Math.floor(v * CY);
    let f1 = 9, f2 = 9, best = 0, bdx = 0, bdy = 0;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const i = (((gi + di) % CX) + CX) % CX, j = (((gj + dj) % CY) + CY) % CY, k = j * CX + i;
      let dx = cx[k] - u, dy = cy[k] - v;
      dx -= Math.round(dx); dy -= Math.round(dy);
      // overlap: scales lie over their neighbour toward -v (shift metric)
      const d = Math.hypot(dx * sx, (dy + (dy > 0 ? 0.12 / CY : 0)) * sy) * (0.8 + cv[k] * 0.4);
      if (d < f1) { f2 = f1; f1 = d; best = k; bdx = dx * sx; bdy = dy * sy; } else if (d < f2) f2 = d;
    }
    const edge = f2 - f1;
    const dome = Math.max(0, 1 - f1 * f1 * 2.2);
    const groove = Math.min(1, edge / 0.09);
    const tilt = Math.max(-0.4, Math.min(0.4, -bdy * 0.9)); // raised trailing edge
    const pores = fbm(u * 48, v * 48, 48, 2, 3) - 0.5;
    const i = y * N + x;
    H[i] = groove * (0.55 + 0.35 * dome + tilt * 0.4) + pores * 0.05 + cv[best] * 0.06;
    R[i] = 0.5 + (1 - groove) * 0.35 + cv[best] * 0.1 + pores * 0.15;
    const a = (0.88 + 0.12 * groove) * (0.86 + cv[best] * 0.28) * (0.94 + dome * 0.1) + pores * 0.06;
    A[i * 3] = a; A[i * 3 + 1] = a * 0.97; A[i * 3 + 2] = a * 0.94;
  }
  return finish(N, H, R, A, N / 40);
}

// Keratin plate: layered growth lines along v, fibres, scratches and chips.
function keratin(N) {
  const H = new Float32Array(N * N), R = new Float32Array(N * N), A = new Float32Array(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x;
    const warp = fbm(u * 4, v * 4, 4, 3, 21) * 1.6;
    const layer = Math.sin((v * 14 + warp) * Math.PI * 2) * 0.5 + 0.5;
    const fib = fbm(u * 64, v * 6, 64, 2, 22);
    H[i] = layer * 0.25 + fib * 0.35 + fbm(u * 16, v * 16, 16, 3, 23) * 0.3;
    R[i] = 0.42 + fib * 0.2 + (1 - layer) * 0.1;
    const a = 0.8 + layer * 0.12 + (fib - 0.5) * 0.25;
    A[i * 3] = a; A[i * 3 + 1] = a * 0.96; A[i * 3 + 2] = a * 0.92;
  }
  // scratches (wrapping line segments)
  let s = 0;
  for (let k = 0; k < Math.round(N / 6); k++) {
    const x0 = hash2(k, 1, 31) * N, y0 = hash2(k, 2, 31) * N, ang = hash2(k, 3, 31) * Math.PI, len = (0.05 + hash2(k, 4, 31) * 0.25) * N;
    const depth = 0.25 + hash2(k, 5, 31) * 0.5;
    for (let t = 0; t < len; t++) {
      const px = Math.round(x0 + Math.cos(ang) * t), py = Math.round(y0 + Math.sin(ang) * t);
      const i = (((py % N) + N) % N) * N + (((px % N) + N) % N);
      H[i] -= depth * 0.4; R[i] = Math.min(1, R[i] + 0.3); A[i * 3] += 0.12; A[i * 3 + 1] += 0.11; A[i * 3 + 2] += 0.1;
      s++;
    }
  }
  return finish(N, H, R, A, N / 60);
}

// Horn / bone / tooth: growth rings across v, longitudinal fibres, polished.
function horn(N) {
  const H = new Float32Array(N * N), R = new Float32Array(N * N), A = new Float32Array(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x;
    const w = fbm(u * 2, v * 2, 2, 2, 41) * 0.8;
    const ringP = (v * 9 + w) % 1;
    const ring = Math.exp(-Math.pow((ringP - 0.5) * 7, 2));
    const fib = fbm(u * 96, v * 3, 96, 2, 42);
    H[i] = -ring * 0.5 + fib * 0.25 + fbm(u * 24, v * 24, 24, 2, 43) * 0.15;
    R[i] = 0.32 + ring * 0.25 + (fib - 0.5) * 0.15;
    const a = 0.86 + (fib - 0.5) * 0.18 - ring * 0.14;
    A[i * 3] = a; A[i * 3 + 1] = a * 0.97; A[i * 3 + 2] = a * 0.9;
  }
  return finish(N, H, R, A, N / 50);
}

// Wet flesh (mouth, gums, tongue, wound): folds and papillae.
function flesh(N) {
  const H = new Float32Array(N * N), R = new Float32Array(N * N), A = new Float32Array(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x;
    const fold = 1 - Math.abs(fbm(u * 6, v * 6, 6, 3, 51) * 2 - 1);
    const pap = fbm(u * 80, v * 80, 80, 1, 52);
    H[i] = fold * 0.6 + pap * 0.15;
    R[i] = 0.28 + (1 - fold) * 0.15 + pap * 0.08;
    const a = 0.8 + fold * 0.2;
    A[i * 3] = a; A[i * 3 + 1] = a * 0.9; A[i * 3 + 2] = a * 0.9;
  }
  return finish(N, H, R, A, N / 70);
}

// Wing membrane in its UV chart (u across span, v along chord): veins radiating from the bones.
function membrane(N) {
  const H = new Float32Array(N * N), R = new Float32Array(N * N), A = new Float32Array(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x;
    const vein = Math.pow(1 - Math.abs(fbm(u * 7 + v * 2, v * 9, 9, 4, 61) * 2 - 1), 10);
    const vein2 = Math.pow(1 - Math.abs(fbm(u * 15, v * 4 + u * 3, 15, 3, 62) * 2 - 1), 14);
    const wr = fbm(u * 30, v * 12, 30, 3, 63);
    H[i] = vein * 0.7 + vein2 * 0.4 + wr * 0.2;
    R[i] = 0.55 + wr * 0.2;
    const a = 0.85 + wr * 0.15 - vein * 0.35 - vein2 * 0.2;
    A[i * 3] = a; A[i * 3 + 1] = a * 0.85; A[i * 3 + 2] = a * 0.8;
  }
  return finish(N, H, R, A, N / 60);
}

// Eye: amber iris with radial fibres and a vertical slit pupil (sphere UV: u around, v pole->pole; front at u=0.75).
function iris(N) {
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = '#2a1a08'; g.fillRect(0, 0, N, N);
  const cx = N * 0.25, cy = N * 0.5, R = N * 0.2; // u=0.25 faces +Z after our rotation
  const rg = g.createRadialGradient(cx, cy, 0, cx, cy, R);
  rg.addColorStop(0, '#fff2a0'); rg.addColorStop(0.35, '#ffbb30'); rg.addColorStop(0.75, '#d0600a'); rg.addColorStop(0.95, '#401500'); rg.addColorStop(1, '#1a0a00');
  g.fillStyle = rg; g.beginPath(); g.ellipse(cx, cy, R, R * 1.0, 0, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 0.35; g.strokeStyle = '#5a2000'; g.lineWidth = Math.max(1, N / 256);
  for (let k = 0; k < 90; k++) { const a = (k / 90) * Math.PI * 2 + hash2(k, 1, 71) * 0.05; g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 0.3, cy + Math.sin(a) * R * 0.3); g.lineTo(cx + Math.cos(a) * R * 0.95, cy + Math.sin(a) * R * 0.95); g.stroke(); }
  g.globalAlpha = 1; g.fillStyle = '#050200';
  g.beginPath(); g.ellipse(cx, cy, R * 0.12, R * 0.78, 0, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function getTextures(quality) {
  if (cache.has(quality)) return cache.get(quality);
  const N = quality === 'low' ? 256 : quality === 'high' ? 1024 : 512;
  const T = {
    scales: scales(N, quality === 'low' ? 6 : 8, quality === 'low' ? 6 : 8),
    keratin: keratin(N), horn: horn(N), flesh: flesh(N >> 1), membrane: membrane(N >> 1), iris: iris(Math.max(128, N >> 1)),
  };
  cache.set(quality, T);
  return T;
}

export function detectQuality(opt) {
  if (opt === 'low' || opt === 'mid' || opt === 'high') return opt;
  try {
    const sp = new URLSearchParams(location.search), q = sp.get('mq') || sp.get('q'); // mq: monster-only override (testing)
    if (q === 'low' || q === 'mid' || q === 'high') return q;
    if (matchMedia('(pointer: coarse)').matches) return 'low';
  } catch (e) { /* non-browser */ }
  return 'mid';
}
