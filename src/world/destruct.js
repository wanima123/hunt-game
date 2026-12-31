// Destructible trees / dead trees / stone pillars: hp, hit wobble, toppling (rigid rod about its base),
// bounce + settle, fallen logs, falling-hazard capsules for combat, debris particles, reset.
// Trees are animated in place through their InstancedMesh matrix (no extra draw calls); pillars use one
// temporary mesh while falling and are baked back into the merged pillar mesh when they land.
import * as THREE from 'three';
import { mergeGeos } from './terrain.js';

const TREE = {
  oak: { kind: 'tree', hp: 240, trunk: 0.5, height: 10.5, crush: 1.1, leaf: '#3f5a22' },
  pine: { kind: 'tree', hp: 200, trunk: 0.36, height: 12.5, crush: 0.9, leaf: '#22381f' },
  birch: { kind: 'tree', hp: 180, trunk: 0.22, height: 9.5, crush: 0.8, leaf: '#b8963a' },
  dead: { kind: 'deadtree', hp: 120, trunk: 0.42, height: 7.0, crush: 0.7, leaf: '#3a302a' },
};
const STEP = 1 / 120;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _v = new THREE.Vector3(), _ax = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export function createDestruction({ props, heightAt, areaAt, walkW, colliders, group }) {
  const list = [];        // public records (same objects as internal)
  const events = [];
  const debris = createDebris(group);
  let nextId = 1;

  for (const t of props.trees) {
    if (!t.im) continue;
    const S = TREE[t.sp], s = t.s;
    list.push({
      id: nextId++, kind: S.kind, x: t.x, z: t.z, r: S.trunk * s, height: S.height * t.scale.y, hp: S.hp, maxHp: S.hp,
      state: 'standing', hurt: [], _t: t, _S: S, _type: 'inst', baseY: t.pos.y,
    });
  }
  for (const p of props.pillars) {
    list.push({
      id: nextId++, kind: 'pillar', x: p.x, z: p.z, r: p.r, height: p.height, hp: 400, maxHp: 400,
      state: 'standing', hurt: [], _p: p, _S: { crush: 0.9, leaf: '#8f887a' }, _type: 'pillar', baseY: p.baseY,
    });
  }
  const byId = new Map(list.map((o) => [o.id, o]));
  const pillarRec = list.filter((o) => o._type === 'pillar');

  const setHurt = (o) => {
    o.hurt.length = 0;
    const n = o.kind === 'pillar' ? 3 : 3;
    for (let i = 0; i < n; i++) {
      const y = o.baseY + (o.kind === 'pillar' ? o.height * (0.2 + i * 0.3) : 0.7 + i * 1.1);
      o.hurt.push({ x: o.x, y, z: o.z, r: o.r + 0.2 });
    }
  };

  // ---- pillar mesh rebuild (standing shafts + landed ones baked in their fallen pose) ----
  const lintel = props.pillarLintel;
  const rebuildPillars = () => {
    const parts = [];
    for (const o of pillarRec) {
      if (o.state === 'falling') continue;
      const g = o._p.geo.clone();
      if (o.state === 'standing') g.translate(o.x, o.baseY, o.z);
      else if (o.state === 'fallen') g.applyMatrix4(o._fallM);
      parts.push(g);
      if (o._lintel && o.state === 'fallen') parts.push(lintel.geo.clone().applyMatrix4(o._lintelM));
    }
    if (lintel.geo && !pillarRec.some((o) => o._lintel)) parts.push(lintel.geo.clone());
    const old = props.pillarMesh.geometry;
    props.pillarMesh.geometry = parts.length ? mergeGeos(parts) : new THREE.BufferGeometry();
    old.dispose();
  };
  let fallMesh = []; // temporary meshes for falling pillars

  const writeInst = (o, angle, axis, sink = 0, shrink = 1) => {
    const t = o._t;
    _qa.setFromAxisAngle(axis, angle);
    _q.copy(_qa).multiply(t.quat);
    _v.copy(t.scale).multiplyScalar(shrink);
    _m.compose(_ax.set(t.pos.x, t.pos.y - sink, t.pos.z), _q, _v);
    t.im.setMatrixAt(t.index, _m);
    t.im.instanceMatrix.needsUpdate = true;
  };

  const reset = () => {
    for (const o of list) {
      o.hp = o.maxHp; o.state = 'standing'; o._wob = 0; o._anim = null; o._fadeOut = 0; o._fadeT = 0;
      if (o._logCols) { for (const c of o._logCols) { const i = colliders.indexOf(c); if (i >= 0) colliders.splice(i, 1); } o._logCols = null; }
      const col = o._type === 'inst' ? o._t.collider : o._p.collider;
      if (col && !colliders.includes(col)) colliders.push(col);
      if (o._type === 'inst') { o._t.im.setMatrixAt(o._t.index, _m.compose(o._t.pos, o._t.quat, o._t.scale)); o._t.im.instanceMatrix.needsUpdate = true; o._t.im.computeBoundingSphere(); }
      o._lintel = false;
      setHurt(o);
    }
    for (const m of fallMesh) m.removeFromParent();
    fallMesh = [];
    rebuildPillars();
    debris.clear();
    events.length = 0;
  };

  const startFall = (o, fromX, fromZ) => {
    let dx = o.x - fromX, dz = o.z - fromZ;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) { dx = 1; dz = 0; } else { dx /= l; dz /= l; }
    // landing angle: where the top meets the (possibly sloped) ground along the fall direction
    const L = o.height;
    let land = Math.PI / 2;
    for (let k = 0; k < 3; k++) {
      const reach = L * Math.sin(land) * 0.85;
      const dh = heightAt(o.x + dx * reach, o.z + dz * reach) - o.baseY;
      land = Math.PI / 2 + Math.atan2(-dh, reach);
    }
    land = Math.min(1.85, Math.max(1.15, land)) - (o._type === 'inst' ? 0.06 : 0.02);
    o._anim = { dir: [dx, dz], axis: new THREE.Vector3(dz, 0, -dx), th: 0.12, w: 0.5, land, bounced: 0, t: 0, settleT: 0 };
    o.state = 'falling';
    const col = o._type === 'inst' ? o._t.collider : o._p.collider;
    if (col) { const i = colliders.indexOf(col); if (i >= 0) colliders.splice(i, 1); }
    o.hurt.length = 0;
    if (o._type === 'pillar') {
      const pi = pillarRec.indexOf(o);
      if (lintel.geo && lintel.on.includes(pi) && !pillarRec.some((p) => p._lintel)) o._lintel = true; // the gate's lintel rides down with it
      const parts = [o._p.geo.clone()];
      if (o._lintel) parts.push(lintel.geo.clone().translate(-o.x, -o.baseY, -o.z));
      const m = new THREE.Mesh(parts.length > 1 ? mergeGeos(parts) : parts[0], props.lmMat);
      m.castShadow = m.receiveShadow = true;
      m.position.set(o.x, o.baseY, o.z);
      o._mesh = m; group.add(m); fallMesh.push(m);
      rebuildPillars();
    }
    events.push({ type: 'objectFall', id: o.id, pos: { x: o.x, y: o.baseY + 1, z: o.z }, kind: o.kind });
  };

  const damageObject = (id, dmg, fromX, fromZ) => {
    const o = byId.get(id);
    if (!o || o.state !== 'standing') return { hit: false, fell: false, pos: o ? { x: o.x, y: o.baseY + 1, z: o.z } : { x: 0, y: 0, z: 0 } };
    o.hp -= dmg;
    // hit point on the trunk side facing the attacker
    let dx = fromX - o.x, dz = fromZ - o.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const pos = { x: o.x + dx * o.r, y: o.baseY + 1.3, z: o.z + dz * o.r };
    o._wob = 1; o._wobT = 0; o._wobAxis = (o._wobAxis || new THREE.Vector3()).set(-dz, 0, dx);
    const leaf = o._S.leaf;
    debris.burst(pos, o.kind === 'pillar' ? 10 : 8, o.kind === 'pillar' ? '#a49c8c' : '#6b4f33', 4, 0.09, 0.6, 9);
    if (o.kind !== 'pillar' && o.kind !== 'deadtree') debris.burst({ x: o.x, y: o.baseY + o.height * 0.75, z: o.z }, 10, leaf, 1.5, 0.16, 1.6, 1.2, true);
    events.push({ type: 'objectHit', id: o.id, pos });
    let fell = false;
    if (o.hp <= 0) { o.hp = 0; startFall(o, fromX, fromZ); fell = true; }
    return { hit: true, fell, pos };
  };

  const landed = (o) => {
    const A = o._anim, [dx, dz] = A.dir;
    const L = o.height;
    // corridor check: logs never block corridors permanently
    let inCorr = false;
    for (let k = 1; k <= 4; k++) { const d = (L * k) / 4.5, px = o.x + dx * d, pz = o.z + dz * d; if (areaAt(px, pz) === 0 && walkW(px, pz) > -1) inCorr = true; }
    o._fadeOut = inCorr ? 1 : 0;
    if (!inCorr) {
      o._logCols = [];
      const n = Math.max(2, Math.round((L * 0.6) / (o.r * 2.2 + 0.6)));
      for (let k = 0; k < n; k++) {
        const d = 0.4 + (k / (n - 1)) * L * 0.6;
        const c = { x: o.x + dx * d, z: o.z + dz * d, r: Math.max(0.45, o.r * 1.1) };
        colliders.push(c); o._logCols.push(c);
      }
    }
    const mid = { x: o.x + dx * L * 0.5, y: o.baseY + 0.4, z: o.z + dz * L * 0.5 };
    debris.burst(mid, 18, '#8a7558', 3, 0.5, 1.4, -0.4, false, true);
    debris.burst({ x: o.x + dx * L * 0.9, y: o.baseY + 0.6, z: o.z + dz * L * 0.9 }, 10, o.kind === 'pillar' ? '#a49c8c' : o._S.leaf, 4, 0.14, 1.0, 8);
    events.push({ type: 'objectLand', id: o.id, pos: mid, kind: o.kind });
  };

  const stepFall = (o, h) => {
    const A = o._anim;
    A.t += h;
    if (o.state === 'falling') {
      const k = o._type === 'pillar' ? 3.0 : 3.6; // effective gravity / length (tuned for ~1.1-1.3 s)
      A.w += k * Math.sin(A.th) * h;
      A.th += A.w * h;
      if (A.th >= A.land) {
        A.th = A.land;
        if (A.bounced === 0) { A.w = -A.w * 0.22; A.bounced = 1; landed(o); o.state = 'fallen'; }
      }
    } else if (o.state === 'fallen' && A.bounced === 1) { // small bounce, settle back down
      A.w += 6 * h;
      A.th += A.w * h;
      if (A.th >= A.land) { A.th = A.land; A.bounced = 2; A.done = true; }
    }
  };

  const apply = (o) => {
    const A = o._anim;
    const fade = o._fadeOut && A.done ? Math.max(0, 1 - o._fadeT / 1.2) : 1;
    if (o._type === 'inst') {
      writeInst(o, A.th, A.axis, (1 - fade) * 1.5, Math.max(1e-4, fade));
    } else if (o._mesh) {
      o._mesh.quaternion.setFromAxisAngle(A.axis, A.th);
      o._mesh.position.y = o.baseY - (1 - fade) * 1.5;
      o._mesh.scale.setScalar(Math.max(1e-4, fade));
    }
  };

  const finishPillar = (o) => {
    if (!o._mesh) return;
    o._mesh.updateMatrix();
    o._fallM = o._mesh.matrix.clone();
    if (o._lintel) o._lintelM = new THREE.Matrix4().multiplyMatrices(o._fallM, new THREE.Matrix4().makeTranslation(-o.x, -o.baseY, -o.z));
    o._mesh.removeFromParent();
    fallMesh = fallMesh.filter((m) => m !== o._mesh);
    o._mesh.geometry.dispose();
    o._mesh = null;
    if (o._fadeOut) { o.state = 'broken'; o._lintel = false; }
    rebuildPillars();
  };

  let last = null;
  const update = (time) => {
    let dt = last === null ? 0 : time - last;
    last = time;
    if (!(dt > 0) || dt > 0.5) dt = dt > 0.5 ? 0.05 : 0; // time base switch / pause
    if (dt > 0) debris.update(dt);
    for (const o of list) {
      if (o.state === 'standing') {
        if (o._wob > 0 && o._type === 'inst' && dt > 0) {
          o._wobT += dt;
          const a = 0.05 * Math.exp(-5 * o._wobT) * Math.sin(o._wobT * 22);
          writeInst(o, a, o._wobAxis);
          if (o._wobT > 1) { o._wob = 0; writeInst(o, 0, o._wobAxis); }
        }
        continue;
      }
      const A = o._anim;
      if (!A || o.state === 'broken' || A.finished || dt <= 0) continue;
      let t = dt;
      while (t > 1e-6) { const h = Math.min(STEP, t); stepFall(o, h); t -= h; }
      if (A.done && o._fadeOut) o._fadeT = (o._fadeT || 0) + dt;
      apply(o);
      if (A.done && (!o._fadeOut || o._fadeT > 1.25)) {
        A.finished = true;
        if (o._type === 'inst') { if (o._fadeOut) o.state = 'broken'; o._t.im.computeBoundingSphere(); }
        else finishPillar(o);
      }
    }
  };

  // capsules of trunks during the fast part of the fall (for crushing the monster)
  const hz = [];
  const fallingHazards = () => {
    hz.length = 0;
    for (const o of list) {
      if (o.state !== 'falling' || !o._anim || o._anim.th < 0.35) continue;
      const A = o._anim, [dx, dz] = A.dir, s = Math.sin(A.th), c = Math.cos(A.th);
      const L = o.height;
      hz.push({
        id: o.id,
        a: { x: o.x + dx * s * L * 0.25, y: o.baseY + c * L * 0.25, z: o.z + dz * s * L * 0.25 },
        b: { x: o.x + dx * s * L * 0.95, y: o.baseY + c * L * 0.95, z: o.z + dz * s * L * 0.95 },
        r: o._S.crush * (o._type === 'inst' ? o._t.s : 1),
        speed: A.w * L,
      });
    }
    return hz;
  };

  reset();
  return { destructibles: list, events, damageObject, fallingHazards, resetDestructibles: reset, update };
}

// Tiny CPU particle pool for wood chips, stone chips, leaves and dust (1 draw call).
function createDebris(group) {
  const N = 260;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N);
  const vel = new Float32Array(N * 3), life = new Float32Array(N), maxLife = new Float32Array(N), grav = new Float32Array(N), base = new Float32Array(N), flutter = new Uint8Array(N), dust = new Uint8Array(N);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, vertexColors: true, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 } }]),
    vertexShader: /* glsl */`
      #include <common>
      #include <fog_pars_vertex>
      attribute float size; uniform float uScale; varying vec3 vC; varying float vA;
      void main(){ vC = color; vA = clamp(size * 10.0, 0.0, 1.0); vec4 mvPosition = modelViewMatrix * vec4(position,1.0);
        gl_PointSize = clamp(abs(size) * uScale / -mvPosition.z, 0.0, 64.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      varying vec3 vC; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vC, smoothstep(0.5, 0.2, d) * 0.9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.name = 'debris';
  const sz = new THREE.Vector2();
  pts.onBeforeRender = (renderer, scene, camera) => { renderer.getDrawingBufferSize(sz); mat.uniforms.uScale.value = sz.y / (2 * Math.tan((camera.fov * Math.PI) / 360)); };
  group.add(pts);
  let n = 0, active = 0;
  const c = new THREE.Color();
  const burst = (p, count, color, speed, sizeM, lifeS, gr, flut = false, isDust = false) => {
    c.set(color);
    for (let k = 0; k < count; k++) {
      const i = n; n = (n + 1) % N;
      pos[i * 3] = p.x + (Math.random() - 0.5) * (isDust ? 3 : 0.4); pos[i * 3 + 1] = p.y + (Math.random() - 0.3) * 0.5; pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * (isDust ? 3 : 0.4);
      const a = Math.random() * Math.PI * 2, u = Math.random();
      vel[i * 3] = Math.cos(a) * speed * (0.4 + u); vel[i * 3 + 1] = speed * (isDust ? 0.25 : 0.6 + Math.random() * 0.8); vel[i * 3 + 2] = Math.sin(a) * speed * (0.4 + u);
      const v = 0.8 + Math.random() * 0.4;
      col[i * 3] = c.r * v; col[i * 3 + 1] = c.g * v; col[i * 3 + 2] = c.b * v;
      life[i] = maxLife[i] = lifeS * (0.7 + Math.random() * 0.6);
      base[i] = sizeM * (0.7 + Math.random() * 0.6); grav[i] = gr; flutter[i] = flut ? 1 : 0; dust[i] = isDust ? 1 : 0;
    }
    active = N;
  };
  const update = (dt) => {
    if (!active) return;
    let alive = 0;
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) { size[i] = 0; continue; }
      life[i] -= dt; alive++;
      const k = i * 3, drag = dust[i] ? 1.5 : flutter[i] ? 2.2 : 0.4;
      vel[k + 1] -= grav[i] * dt;
      vel[k] *= 1 - drag * dt; vel[k + 1] *= 1 - drag * dt * 0.5; vel[k + 2] *= 1 - drag * dt;
      if (flutter[i]) { vel[k] += Math.sin(life[i] * 7 + i) * dt * 2; vel[k + 2] += Math.cos(life[i] * 6 + i) * dt * 2; }
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      const f = life[i] / maxLife[i];
      size[i] = Math.max(0, base[i] * (dust[i] ? (1.6 - f) * Math.min(1, f * 3) : Math.min(1, f * 4)));
    }
    if (!alive) active = 0;
    g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = g.attributes.size.needsUpdate = true;
  };
  const clear = () => { life.fill(0); size.fill(0); g.attributes.size.needsUpdate = true; active = 0; };
  return { burst, update, clear };
}
