// Multi-area hunting ground: analytic layout (areas + corridors), walkable field, height function,
// navigation helpers and minimap shapes. Everything is deterministic and allocation-free on hot paths.
import { smooth, clamp } from '../core/mathx.js';

export const AREAS = [
  { id: 1, name: '渓谷の入口', cx: 0, cz: 0, r: 36, elev: 0, mood: 'meadow' },
  { id: 2, name: '古樹の森', cx: -80, cz: 56, r: 34, elev: 2.5, mood: 'forest' },
  { id: 3, name: '滝の水場', cx: 76, cz: 62, r: 32, elev: 1.0, mood: 'water' },
  { id: 4, name: '錆竜の巣', cx: -4, cz: 140, r: 32, elev: 9.0, mood: 'nest' },
];
// Corridor centre-lines run from area centre to area centre (first/last point = centres).
export const CORRIDORS = [
  { a: 1, b: 2, points: [[0, 0], [-36, 18], [-56, 36], [-80, 56]] },
  { a: 1, b: 3, points: [[0, 0], [36, 18], [54, 38], [76, 62]] },
  { a: 2, b: 4, points: [[-80, 56], [-70, 90], [-44, 116], [-4, 140]] },
  { a: 3, b: 4, points: [[76, 62], [68, 96], [40, 122], [-4, 140]] },
];
export const NEST_AREA = 4;

export function createLayout(noise) {
  const areas = AREAS.map((a) => ({ ...a }));
  const byId = new Map(areas.map((a) => [a.id, a]));
  // Pre-compute corridor segments with arc length + elevation ramps.
  const cors = CORRIDORS.map((c, k) => {
    const segs = [];
    let s = 0;
    for (let i = 0; i < c.points.length - 1; i++) {
      const [x0, z0] = c.points[i], [x1, z1] = c.points[i + 1];
      const vx = x1 - x0, vz = z1 - z0, len = Math.hypot(vx, vz);
      segs.push({ x0, z0, vx, vz, len, l2: len * len, s0: s });
      s += len;
    }
    const A = byId.get(c.a), B = byId.get(c.b);
    return { ...c, k, segs, L: s, eA: A.elev, eB: B.elev, sA: A.r * 0.9, sB: s - B.r * 0.9 };
  });

  // Noisy area radius (natural edges).
  const areaR = (a, ux, uz) => a.r * (1 + 0.09 * noise(ux * 1.2 + a.id * 5.3, uz * 1.2 - a.id * 3.1)) + 1.6 * noise(ux * 3.1 - a.id, uz * 3.1 + a.id * 2.7);

  // Scratch outputs of evalField (avoid allocations).
  const F = { W: 0, floor: 0, area: 0, areaD: 0 };
  // Walkable field W (>0 inside areas/corridors, = metres to the nearest edge) + blended floor elevation.
  const evalField = (x, z, wantFloor) => {
    let W = -1e9, sw = 0, se = 0, inArea = 0, bestAD = 1e9;
    for (let i = 0; i < areas.length; i++) {
      const a = areas[i];
      const dx = x - a.cx, dz = z - a.cz, dist = Math.hypot(dx, dz);
      const ux = dist > 1e-3 ? dx / dist : 1, uz = dist > 1e-3 ? dz / dist : 0;
      const d = dist - areaR(a, ux, uz);
      if (-d > W) W = -d;
      if (d < 0) { inArea = a.id; }
      if (d < bestAD) bestAD = d;
      if (wantFloor) {
        let e = a.elev;
        if (a.mood === 'nest') e -= 1.2 * Math.exp(-(dist * dist) / 120); // shallow nest bowl
        const w = Math.exp(-Math.max(d, 0) * 0.12) * (1 + Math.max(-d, 0));
        sw += w; se += w * e;
      }
    }
    for (let k = 0; k < cors.length; k++) {
      const c = cors[k];
      let best = 1e9, bs = 0;
      for (let i = 0; i < c.segs.length; i++) {
        const g = c.segs[i];
        let t = ((x - g.x0) * g.vx + (z - g.z0) * g.vz) / g.l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - g.x0 - g.vx * t, ez = z - g.z0 - g.vz * t;
        const dd = ex * ex + ez * ez;
        if (dd < best) { best = dd; bs = g.s0 + g.len * t; }
      }
      const hw = 5.2 + 1.3 * noise(bs * 0.07 + k * 17.1, k * 3.3);
      const d = Math.sqrt(best) - hw;
      if (-d > W) W = -d;
      if (wantFloor) {
        const u = smooth(clamp((bs - c.sA) / (c.sB - c.sA), 0, 1));
        const e = c.eA + (c.eB - c.eA) * u;
        const w = Math.exp(-Math.max(d, 0) * 0.12) * (1 + Math.max(-d, 0) * 0.6);
        sw += w; se += w * e;
      }
    }
    F.W = W; F.area = inArea; F.areaD = bestAD;
    F.floor = wantFloor ? se / sw : 0;
    return F;
  };
  const walkW = (x, z) => evalField(x, z, false).W;

  // ---- Waterfall (area 3) and forest stream (area 2) carving ----
  const A3 = byId.get(3), A2 = byId.get(2);
  const wf = { a: 1.15, pool: A3.r - 4, poolR: 4.2, ox: A3.cx, oz: A3.cz, area: 3 };
  wf.dx = Math.sin(wf.a); wf.dz = Math.cos(wf.a);
  wf.x = wf.ox + wf.dx * wf.pool; wf.z = wf.oz + wf.dz * wf.pool;
  const stream = { area: 2, points: [[-58, 84], [-66, 72], [-78, 62], [-88, 50], [-96, 38], [-108, 30]] };
  const streamSegs = [];
  for (let i = 0; i < stream.points.length - 1; i++) {
    const [x0, z0] = stream.points[i], [x1, z1] = stream.points[i + 1];
    streamSegs.push({ x0, z0, vx: x1 - x0, vz: z1 - z0, l2: (x1 - x0) ** 2 + (z1 - z0) ** 2 });
  }
  const streamDist = (x, z) => {
    let best = 1e9;
    for (const g of streamSegs) {
      let t = ((x - g.x0) * g.vx + (z - g.z0) * g.vz) / g.l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - g.x0 - g.vx * t, ez = z - g.z0 - g.vz * t;
      best = Math.min(best, ex * ex + ez * ez);
    }
    return Math.sqrt(best);
  };
  const sbx0 = -116, sbx1 = -50, sbz0 = 22, sbz1 = 92; // stream bbox (cheap reject)

  const baseHeight = (x, z) => {
    const f = evalField(x, z, true);
    let h = f.floor + noise.fbm(x * 0.012, z * 0.012, 3, 2, 0.4) * 2.0 + noise(x * 0.05, z * 0.05) * 0.12;
    const W = f.W;
    if (W < 3) {
      if (W > 0) { const k = 1 - W / 3; h += k * k * 0.8; } // gentle foot of the walls
      else {
        const d = -W;
        h += 0.8 + 15 * smooth(clamp(d / 7, 0, 1)) + Math.min(d, 45) * 0.22;
        const ridge = 1 - Math.abs(noise(x * 0.045 + 3, z * 0.045 - 7));
        h += ridge * ridge * 6 * smooth(clamp(d / 12, 0, 1)) + noise.fbm(x * 0.03 + 9, z * 0.03, 3) * 7 * smooth(clamp(d / 10, 0, 1));
        // jagged rock detail on the walls (crags, buttresses)
        const j1 = 1 - Math.abs(noise(x * 0.13 + 5.1, z * 0.13 - 2.7)), j2 = noise(x * 0.31 - 1.3, z * 0.31 + 4.4);
        h += (j1 * j1 * 2.6 + j2 * 0.7) * smooth(clamp(d / 5, 0, 1));
      }
    }
    return h;
  };
  const poolInner = baseHeight(wf.ox + wf.dx * (wf.pool - wf.poolR), wf.oz + wf.dz * (wf.pool - wf.poolR));
  const poolFloor = poolInner - 0.9;
  wf.level = poolFloor + 0.75;

  const heightAt = (x, z) => {
    let h = baseHeight(x, z);
    // plunge pool cut into the cliff (area 3)
    const px = x - wf.x, pz = z - wf.z;
    if (px * px + pz * pz < (wf.poolR + 2.5) ** 2) {
      const pd = Math.hypot(px, pz);
      const w = smooth(clamp((wf.poolR + 2.5 - pd) / 3, 0, 1));
      h += (Math.min(h, poolFloor + (pd / wf.poolR) ** 2 * 0.9) - h) * w;
    }
    // shallow stream bed (area 2)
    if (x > sbx0 && x < sbx1 && z > sbz0 && z < sbz1) {
      const sd = streamDist(x, z);
      if (sd < 4) h -= 0.6 * (1 - smooth(clamp(sd / 3.2, 0, 1)));
    }
    return h;
  };
  const normalAt = (x, z, out) => {
    const e = 0.4;
    const nx = heightAt(x - e, z) - heightAt(x + e, z), nz = heightAt(x, z - e) - heightAt(x, z + e), ny = 2 * e;
    const l = Math.hypot(nx, ny, nz);
    if (out) return out.set(nx / l, ny / l, nz / l);
    return { x: nx / l, y: ny / l, z: nz / l };
  };

  const areaAt = (x, z) => evalField(x, z, false).area;

  // ---- Navigation ----
  const adj = new Map(areas.map((a) => [a.id, []]));
  for (const c of cors) { adj.get(c.a).push({ to: c.b, c, rev: false }); adj.get(c.b).push({ to: c.a, c, rev: true }); }
  const navPath = (fromId, toId) => {
    const A = byId.get(fromId), B = byId.get(toId);
    if (!A || !B) return [];
    if (fromId === toId) return [{ x: A.cx, z: A.cz }];
    // BFS (few nodes) weighted by corridor length via simple Dijkstra
    const dist = new Map([[fromId, 0]]), prev = new Map(), open = new Set([fromId]);
    while (open.size) {
      let u = null, best = Infinity;
      for (const n of open) if (dist.get(n) < best) { best = dist.get(n); u = n; }
      open.delete(u);
      if (u === toId) break;
      for (const e of adj.get(u)) {
        const nd = best + e.c.L;
        if (nd < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, nd); prev.set(e.to, { from: u, e }); open.add(e.to); }
      }
    }
    if (!prev.has(toId)) return [];
    const chain = [];
    for (let n = toId; n !== fromId; n = prev.get(n).from) chain.unshift(prev.get(n).e);
    const out = [{ x: A.cx, z: A.cz }];
    for (const e of chain) {
      const pts = e.rev ? [...e.c.points].reverse() : e.c.points;
      for (let i = 1; i < pts.length; i++) out.push({ x: pts[i][0], z: pts[i][1] });
    }
    return out;
  };

  // ---- Minimap shapes / bounds ----
  const polyOf = (a, n = 48) => {
    const p = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2, ux = Math.sin(t), uz = Math.cos(t);
      const R = areaR(a, ux, uz);
      p.push([+(a.cx + ux * R).toFixed(2), +(a.cz + uz * R).toFixed(2)]);
    }
    return p;
  };
  const mapShapes = {
    areas: areas.map((a) => ({ id: a.id, name: a.name, cx: a.cx, cz: a.cz, r: a.r, poly: polyOf(a) })),
    corridors: cors.map((c) => ({ a: c.a, b: c.b, points: c.points.map((p) => [...p]), width: 10.4 })),
  };
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const a of mapShapes.areas) for (const [x, z] of a.poly) {
    bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minZ = Math.min(bounds.minZ, z); bounds.maxZ = Math.max(bounds.maxZ, z);
  }
  for (const c of cors) for (const [x, z] of c.points) {
    bounds.minX = Math.min(bounds.minX, x - 7); bounds.maxX = Math.max(bounds.maxX, x + 7);
    bounds.minZ = Math.min(bounds.minZ, z - 7); bounds.maxZ = Math.max(bounds.maxZ, z + 7);
  }

  // Hunter start: 6 m inside the southern edge of area 1, facing north into it.
  const A1 = byId.get(1);
  let sz = A1.cz;
  while (walkW(A1.cx, sz - 1) > 6) sz -= 1;
  const spawn = { x: A1.cx, z: sz, yaw: 0 };
  const monsterStart = { area: 2, x: A2.cx + 6, z: A2.cz - 4 };

  return {
    areas, byId, cors, wf, stream, evalField, walkW, heightAt, normalAt, areaAt, navPath, areaR,
    mapShapes, bounds, spawn, monsterStart, nestArea: NEST_AREA, streamDist,
  };
}
