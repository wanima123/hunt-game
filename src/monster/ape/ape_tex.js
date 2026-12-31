// Procedural fur / skin textures for the silverback ape (albedo + normal), generated at load.
import * as THREE from 'three';

function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y, s, px) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const w = (i) => ((i % px) + px) % px;
  const a = hash(w(xi), yi, s), b = hash(w(xi + 1), yi, s), c = hash(w(xi), yi + 1, s), d = hash(w(xi + 1), yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, px, oct = 4) { let a = 0.5, f = 1, t = 0; for (let o = 0; o < oct; o++) { t += a * vnoise(x * f, y * f, s + o * 17, Math.max(1, Math.round(px * f))); f *= 2; a *= 0.5; } return t; }
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function tex(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// kind 'torso': u around (chest at .25, back at .75), v top->bottom. 'limb': v along (hand/foot skin at the end).
// 'skin': bare leathery face/hand skin.
function build(kind, W, H) {
  const alb = new Uint8ClampedArray(W * H * 4), nrm = new Uint8ClampedArray(W * H * 4), hgt = new Float32Array(W * H);
  const BLK = [92, 78, 68], BRN = [150, 114, 84], GRY = [176, 170, 162], SIL = [214, 212, 204], SKIN = [92, 78, 72], SKIN2 = [140, 120, 110];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H, i = y * W + x;
    let c, h;
    if (kind === 'skin') {
      const n1 = fbm(x / 14, y / 14, 3, W / 14, 4), w = Math.abs(Math.sin(n1 * 22 + x * 0.06)) ;
      c = mixc(SKIN, SKIN2, sm(0.35, 0.7, n1) * 0.7 + (1 - w) * 0.12);
      h = n1 * 0.8 + (1 - w) * 0.25;
    } else {
      // fur strands run along v (vertical), stretched noise
      const st1 = fbm(x / 2.2, y / 16, 5, W / 2.2, 3), st2 = vnoise(x / 1.1, y / 7, 9, W / 1.1), clump = fbm(x / 20, y / 34, 13, W / 20, 3), patch = fbm(x / 46, y / 70, 29, W / 46, 3);
      const strand = st1 * 0.65 + st2 * 0.35;
      c = mixc(BLK, BRN, sm(0.35, 0.8, clump) * 0.8);
      c = mixc(c, GRY, sm(0.45, 0.85, patch) * 0.5);
      c = mixc(c, [c[0] * 0.55, c[1] * 0.55, c[2] * 0.55], sm(0.55, 0.3, strand) * 0.7);
      c = mixc(c, [c[0] * 1.5, c[1] * 1.5, c[2] * 1.5], sm(0.6, 0.9, strand) * 0.6);
      if (kind === 'torso') {
        // silver saddle across the back (u ~ .75), shoulders to hips; bare dark chest at u ~ .25
        const du = Math.abs(((u - 0.75 + 1.5) % 1) - 0.5), back = 1 - sm(0.14, 0.32, du + (clump - 0.5) * 0.12);
        const sad = back * sm(0.04, 0.2, v) * (1 - sm(0.62, 0.85, v));
        c = mixc(c, mixc(GRY, SIL, sm(0.3, 0.8, strand)), sad * 0.9);
        const dc = Math.abs(u - 0.25), chest = (1 - sm(0.07, 0.15, dc + (clump - 0.5) * 0.05)) * sm(0.2, 0.32, v) * (1 - sm(0.62, 0.72, v));
        c = mixc(c, mixc(SKIN, SKIN2, st1), chest * 0.85);
      } else if (kind === 'limb') {
        const hand = sm(0.82, 0.87, v);
        const hs = fbm(x / 6, y / 6, 21, W / 6, 3);
        c = mixc(c, mixc(SKIN, SKIN2, hs), hand);
        // knuckle wrinkles on the hand
        const wr = Math.abs(Math.sin(y * 0.55 + hs * 6)) * hand * 0.25;
        c = [c[0] + wr * 40, c[1] + wr * 36, c[2] + wr * 34];
      }
      h = strand * 0.9 + clump * 0.25;
    }
    hgt[i] = h;
    const o = i * 4; alb[o] = c[0]; alb[o + 1] = c[1]; alb[o + 2] = c[2]; alb[o + 3] = 255;
  }
  const S = kind === 'skin' ? 1.6 : 3.4;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const xl = (x + W - 1) % W, xr = (x + 1) % W, yu = (y + H - 1) % H, yd = (y + 1) % H;
    const dx = (hgt[y * W + xr] - hgt[y * W + xl]) * S, dy = (hgt[yd * W + x] - hgt[yu * W + x]) * S;
    const l = Math.hypot(dx, dy, 1), o = (y * W + x) * 4;
    nrm[o] = (-dx / l * 0.5 + 0.5) * 255; nrm[o + 1] = (dy / l * 0.5 + 0.5) * 255; nrm[o + 2] = (1 / l * 0.5 + 0.5) * 255; nrm[o + 3] = 255;
  }
  const mk = (data, srgb) => {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d'); const id = ctx.createImageData(W, H); id.data.set(data); ctx.putImageData(id, 0, 0);
    return tex(cv, srgb);
  };
  return { map: mk(alb, true), normalMap: mk(nrm, false) };
}

function eyeTexture() {
  const W = 128, H = 64, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#1a0c06'; g.fillRect(0, 0, W, H);
  const cx = W * 0.25, cy = H * 0.5;
  const gr = g.createRadialGradient(cx, cy, 1, cx, cy, 22);
  gr.addColorStop(0, '#ffe08a'); gr.addColorStop(0.6, '#e88a1c'); gr.addColorStop(1, '#2a1006');
  g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, 22, 20, 0, 0, 7); g.fill();
  g.fillStyle = '#050200'; g.beginPath(); g.arc(cx, cy, 6, 0, 7); g.fill();
  return tex(cv, true);
}

export function makeApeTextures(quality = 'mid') {
  const k = quality === 'low' ? 0.5 : 1;
  return {
    torso: build('torso', 512 * k, 256 * k), limb: build('limb', 256 * k, 256 * k), skin: build('skin', 256 * k, 128 * k), eye: eyeTexture(),
  };
}
