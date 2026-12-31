// Shared pose/clip helpers used by every weapon module.
// Each weapon has its own IDLE (how it carries the weapon); the generic reactions
// (roll, flinch, knock-down, drink) are derived from it so they blend cleanly.

export const k = (f, pose, ease) => ({ f, pose, ease });

export const TUCK = {
  spine: [0.6, 0, 0], chest: [0.5, 0, 0], neck: [-0.4, 0, 0], head: [-0.3, 0, 0],
  uaR: [-1.4, 0, 0.4], faR: [-1.6, 0, 0], hR: [0.4, 0, 0],
  uaL: [-1.4, 0, -0.4], faL: [-1.6, 0, 0],
  thR: [-1.9, 0, 0.1], shR: [2.2, 0, 0], thL: [-1.8, 0, -0.1], shL: [2.2, 0, 0],
};

export const LIE = {
  hips: [-1.45, 0, 0], spine: [-0.1, 0, 0], chest: [0, 0.2, 0], head: [0.4, 0.3, 0],
  uaR: [-0.4, 0, 0.9], faR: [-1.2, 0, 0], uaL: [-0.3, 0, -1.0], faL: [-0.4, 0, 0],
  thR: [-0.6, 0, 0.15], shR: [1.1, 0, 0], thL: [-0.2, 0, -0.1], shL: [0.4, 0, 0],
  'hips@p': [0, -0.78, -0.4],
};

// Reaction clips built around a weapon's idle pose.
// opts: { tuck, drinkPose, drinkLen, drinkKeys }
export function commonClips(IDLE, opts = {}) {
  const tuck = opts.tuck || TUCK;
  const FLINCH = {
    ...IDLE, spine: [-0.35, 0.2, 0], chest: [-0.3, 0.1, 0.1], head: [0.35, 0, 0],
    thR: [0.3, 0, 0.1], shR: [0.4, 0, 0], thL: [-0.3, 0, -0.1], shL: [0.2, 0, 0], 'hips@p': [0, -0.08, -0.1],
    ...(opts.flinch || {}),
  };
  const KNEEL = {
    ...IDLE, spine: [0.5, 0, 0], chest: [0.3, 0, 0],
    thR: [-1.5, 0, 0.1], shR: [1.6, 0, 0], thL: [0.1, 0, -0.1], shL: [1.9, 0, 0], ftL: [0.6, 0, 0],
    'hips@p': [0, -0.48, 0],
  };
  const DRINK = opts.drinkPose || {
    ...IDLE, neck: [0.35, 0, 0], head: [0.25, 0, 0],
    uaL: [-1.2, 0, -0.75], faL: [-2.3, 0, 0], hL: [0.3, 0, 0],
  };
  // Carving: kneel on the right knee, lean over the carcass, left hand works the knife.
  const CARVE = {
    ...KNEEL, spine: [0.55, 0, 0], chest: [0.3, 0.1, 0], neck: [0.15, 0, 0], head: [0.25, 0, 0],
    uaL: [-1.0, 0, -0.15], faL: [-0.7, 0, 0], hL: [0.3, 0, 0],
  };
  const dl = opts.drinkLen || 78;
  return {
    FLINCH, KNEEL, DRINK,
    clips: {
      roll: { len: 30, keys: [k(0, { ...tuck, 'hips@p': [0, -0.1, 0] }), k(3, { ...tuck, hips: [0.5, 0, 0], 'hips@p': [0, -0.35, 0] }, 'out'), k(19, { ...tuck, hips: [6.0, 0, 0], 'hips@p': [0, -0.4, 0] }, 'linear'), k(24, { ...KNEEL, hips: [6.283, 0, 0] }, 'out'), k(30, { ...IDLE, hips: [6.283, 0, 0] }, 'inout')] },
      carve: { len: 1, keys: [k(0, CARVE)] },
      flinch: { len: 26, keys: [k(0, FLINCH), k(6, FLINCH, 'out'), k(26, IDLE, 'inout')] },
      down: { len: 96, keys: [k(0, FLINCH), k(10, { ...LIE, 'hips@p': [0, -0.4, -0.2] }, 'out'), k(18, LIE, 'out'), k(52, LIE), k(70, KNEEL, 'inout'), k(96, IDLE, 'inout')] },
      drink: opts.drinkKeys ? { len: dl, keys: opts.drinkKeys(DRINK) } : { len: dl, keys: [k(0, IDLE), k(14, DRINK, 'out'), k(56, DRINK), k(78, IDLE, 'inout')] },
    },
  };
}

// Tint helper for tier colours: returns a new colour mixed toward `color`.
export function tinted(THREE, base, color, t) {
  const c = new THREE.Color(base);
  if (color) c.lerp(new THREE.Color(color), t);
  return c;
}

// Merge several (geometry, matrix) pairs into one non-indexed geometry (position/normal/uv)
// so same-material parts cost a single draw call.
export function mergeGeos(THREE, parts) {
  const pos = [], nor = [], uv = [];
  for (const [geo, mat] of parts) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone());
    if (mat) g.applyMatrix4(mat); // also transforms normals
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      if (n) nor.push(n.getX(i), n.getY(i), n.getZ(i)); else nor.push(0, 1, 0);
      if (u) uv.push(u.getX(i), u.getY(i)); else uv.push(0, 0);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}
