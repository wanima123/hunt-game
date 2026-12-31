// Weapon registry + loadout defaults.
import greatsword from './greatsword.js';
import swordshield from './swordshield.js';
import bow from './bow.js';

export const WEAPON_MODULES = { greatsword, swordshield, bow };

export const DEFAULT_LOADOUT = {
  weapon: { id: 'gs_proto', type: 'greatsword', name: '大剣', attack: 220, affinity: 10, sharpness: 1.1 },
  defense: 0,
  maxHp: 150,
};

// Fill in missing fields; unknown weapon types fall back to the greatsword.
export function normalizeLoadout(lo) {
  const d = DEFAULT_LOADOUT;
  const w = { ...d.weapon, ...((lo && lo.weapon) || {}) };
  if (!WEAPON_MODULES[w.type]) w.type = 'greatsword';
  const num = (v, def) => (typeof v === 'number' && isFinite(v) ? v : def);
  w.attack = num(w.attack, d.weapon.attack);
  w.affinity = num(w.affinity, d.weapon.affinity);
  w.sharpness = num(w.sharpness, d.weapon.sharpness);
  const ar = (lo && lo.armor) || {};
  const armor = { id: ar.id || 'ar_default', name: ar.name || '', tier: Math.max(1, Math.min(3, Math.round(num(ar.tier, 1)))), color: ar.color };
  const quality = lo && typeof lo.quality === 'string' ? lo.quality : undefined; // optional visual LOD override
  return { weapon: w, defense: num(lo && lo.defense, 0), maxHp: num(lo && lo.maxHp, d.maxHp), armor, quality };
}
