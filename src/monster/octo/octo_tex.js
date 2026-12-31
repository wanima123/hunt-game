// Procedural skin textures for the swamp octopus (albedo / normal / roughness), generated at load.
import * as THREE from 'three';

function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y, s, px) { // value noise, wraps horizontally with period px
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const w = (i) => ((i % px) + px) % px;
  const a = hash(w(xi), yi, s), b = hash(w(xi + 1), yi, s), c = hash(w(xi), yi + 1, s), d = hash(w(xi + 1), yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, px, oct = 4) { let a = 0.5, f = 1, t = 0; for (let o = 0; o < oct; o++) { t += a * vnoise(x * f, y * f, s + o * 17, px * f); f *= 2; a *= 0.5; } return t; }
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function tex(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// kind 'body': u around, v top->bottom (belly lighter). kind 'tent': u around (underside at u=.5), v along (suckers).
function build(kind, W, H) {
  const alb = new Uint8ClampedArray(W * H * 4), rgh = new Uint8ClampedArray(W * H * 4), nrm = new Uint8ClampedArray(W * H * 4);
  const hgt = new Float32Array(W * H);
  const body = kind === 'body';
  const DARK = [78, 28, 66], VIO = [96, 52, 132], MAR = [152, 44, 72], BELLY = [172, 128, 126], BELLY2 = [138, 82, 104], BLOT = [196, 124, 146], RING = [226, 186, 176], CUP = [120, 52, 74];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H, i = y * W + x;
    const n1 = fbm(x / 22, y / 22, 3, W / 22, 5), n2 = fbm(x / 7, y / 7, 11, W / 7, 3), n3 = fbm(x / 48, y / 48, 29, W / 48, 3);
    let c = mixc(mixc(DARK, VIO, sm(0.3, 0.7, n3)), MAR, sm(0.45, 0.8, n1));
    const blot = sm(0.62, 0.72, fbm(x / 13, y / 13, 41, W / 13, 3));
    c = mixc(c, BLOT, blot * 0.5);
    const dots = hash(x >> 1, y >> 1, 7) > 0.965 ? 0.35 : 0; // chromatophore speckles
    c = mixc(c, [220, 200, 200], dots * 0.6);
    let belly;
    if (body) belly = sm(0.55, 0.78, v + (n1 - 0.5) * 0.15);
    else belly = 1 - sm(0.12, 0.24, Math.abs(u - 0.5) + (n1 - 0.5) * 0.06);
    c = mixc(c, mixc(BELLY2, BELLY, n2), belly);
    let h = 0.5 * n2 + 0.3 * n1 + (dots ? 0.2 : 0) + blot * 0.1, rough = 0.34 + 0.18 * n2 - 0.1 * blot;
    if (!body) { // suckers: two staggered columns on the underside
      const per = 64;
      for (let col = 0; col < 2; col++) {
        const cx = (0.5 + (col ? 0.075 : -0.075)) * W, cy = (((y + (col ? per / 2 : 0)) % per) - per / 2);
        const rr = Math.hypot(x - cx, cy) / 21, ringM = Math.exp(-Math.pow((rr - 0.72) / 0.22, 2)), inner = rr < 0.55 ? 1 : 0;
        if (rr < 1.15) {
          h += ringM * 0.9 - inner * 0.55;
          c = mixc(c, RING, ringM * 0.8);
          c = mixc(c, CUP, inner * 0.8);
          rough = rough * (1 - ringM * 0.6) + 0.18 * ringM;
        }
      }
      c = mixc(c, [0, 0, 0], 0);
    } else {
      h += 0.25 * fbm(x / 3, y / 3, 5, W / 3, 2) + 0.15 * Math.abs(Math.sin(y * 0.35 + n1 * 9));
    }
    hgt[i] = h;
    const o = i * 4;
    alb[o] = c[0]; alb[o + 1] = c[1]; alb[o + 2] = c[2]; alb[o + 3] = 255;
    const r = Math.max(0.12, Math.min(0.9, rough)) * 255;
    rgh[o] = 255; rgh[o + 1] = r; rgh[o + 2] = 0; rgh[o + 3] = 255;
  }
  const S = body ? 2.2 : 3.2;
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
  return { map: mk(alb, true), normalMap: mk(nrm, false), roughnessMap: mk(rgh, false) };
}

function eyeTexture() {
  const W = 256, H = 128, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#3a1c14'; g.fillRect(0, 0, W, H);
  const cx = W * 0.25, cy = H * 0.5; // iris faces +Z of the sphere (u = .25)
  const gr = g.createRadialGradient(cx, cy, 2, cx, cy, 46);
  gr.addColorStop(0, '#ffd870'); gr.addColorStop(0.55, '#e69a28'); gr.addColorStop(0.85, '#8a4414'); gr.addColorStop(1, '#3a1c14');
  g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, 46, 40, 0, 0, 7); g.fill();
  for (let i = 0; i < 40; i++) { const a = i / 40 * 6.283; g.strokeStyle = 'rgba(90,30,0,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx + Math.cos(a) * 12, cy + Math.sin(a) * 12); g.lineTo(cx + Math.cos(a) * 40, cy + Math.sin(a) * 36); g.stroke(); }
  g.fillStyle = '#05010a'; g.beginPath(); g.ellipse(cx, cy, 7, 30, 0, 0, 7); g.fill(); // slit pupil (vertical)
  return tex(cv, true);
}

export function makeOctoTextures(quality = 'mid') {
  const b = build('body', 512, 256), t = build('tent', 256, 512);
  return { body: b, tent: t, eye: eyeTexture() };
}
