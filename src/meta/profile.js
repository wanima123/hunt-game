// Player profile: money, item box, owned equipment, loadout, cleared quests, stats.
// Persistence via localStorage — every access is wrapped in try/catch so the game keeps
// working purely in memory when storage is missing, blocked or full.
import { ITEMS, MIX, POUCH_ITEMS } from '../data/items.js';
import { WEAPONS, ARMORS, RECIPES, BASE_MAX_HP, getEquip } from '../data/equipment.js';
import { QUESTS, getQuest } from '../data/quests.js';

export const SAVE_KEY = 'hunt-proto-save-v1';
const VERSION = 1;

function storage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

/** True if a save exists (false when storage is unavailable). */
export function hasSave() {
  try { return !!storage()?.getItem(SAVE_KEY); } catch { return false; }
}

function defaults() {
  return {
    v: VERSION,
    money: 1000,
    items: { potion: 10, herb: 5, honey: 1, iron_ore: 4, bone: 4 },
    owned: ['gs_iron', 'ss_iron', 'bw_wood', 'ar_leather'],
    equipped: { weapon: 'gs_iron', armor: 'ar_leather' },
    cleared: {},          // questId -> times cleared
    best: {},             // questId -> best clear time (sec)
    stats: { hunts: 0, wins: 0, fails: 0, carves: 0, crafted: 0, playSec: 0 },
    createdAt: Date.now(),
  };
}

// Make any loaded object safe to use (unknown ids dropped, numbers clamped).
function sanitize(raw) {
  const d = defaults();
  if (!raw || typeof raw !== 'object') return d;
  const num = (x, def = 0) => (Number.isFinite(x) && x >= 0 ? Math.floor(x) : def);
  d.money = num(raw.money, d.money);
  if (raw.items && typeof raw.items === 'object') {
    d.items = {};
    for (const [k, v] of Object.entries(raw.items)) if (ITEMS[k] && num(v) > 0) d.items[k] = Math.min(9999, num(v));
  }
  if (Array.isArray(raw.owned)) {
    const o = raw.owned.filter((id) => getEquip(id));
    if (o.length) d.owned = [...new Set(o)];
    // Saves from before the bow existed get the starter bow.
    if (!d.owned.some((id) => WEAPONS[id]?.type === 'bow')) d.owned.push('bw_wood');
  }
  const eq = raw.equipped || {};
  d.equipped.weapon = WEAPONS[eq.weapon] && d.owned.includes(eq.weapon) ? eq.weapon : d.owned.find((id) => WEAPONS[id]) || 'gs_iron';
  d.equipped.armor = ARMORS[eq.armor] && d.owned.includes(eq.armor) ? eq.armor : d.owned.find((id) => ARMORS[id]) || 'ar_leather';
  if (!d.owned.includes(d.equipped.weapon)) d.owned.push(d.equipped.weapon);
  if (!d.owned.includes(d.equipped.armor)) d.owned.push(d.equipped.armor);
  for (const k of ['cleared', 'best']) if (raw[k] && typeof raw[k] === 'object') for (const [q, v] of Object.entries(raw[k])) if (getQuest(q) && num(v) > 0) d[k][q] = num(v);
  if (raw.stats && typeof raw.stats === 'object') for (const k of Object.keys(d.stats)) d.stats[k] = num(raw.stats[k]);
  d.createdAt = num(raw.createdAt, d.createdAt);
  return d;
}

export class Profile {
  constructor(data) {
    Object.assign(this, sanitize(data));
    this.storageOk = true;   // false after a failed save → UI can show a hint
    this._listeners = new Set();
  }

  /** Load the save (or a fresh profile). Never throws. */
  static load() {
    let raw = null;
    try {
      const s = storage()?.getItem(SAVE_KEY);
      if (s) raw = JSON.parse(s);
    } catch { raw = null; }
    return new Profile(raw);
  }

  static fresh() { return new Profile(null); }

  toJSON() {
    const { v, money, items, owned, equipped, cleared, best, stats, createdAt } = this;
    return { v, money, items, owned, equipped, cleared, best, stats, createdAt, savedAt: Date.now() };
  }

  /** Persist. Returns true on success; false (and storageOk=false) when storage is unavailable. */
  save() {
    try {
      const s = storage();
      if (!s) throw new Error('no storage');
      s.setItem(SAVE_KEY, JSON.stringify(this));
      this.storageOk = true;
    } catch {
      this.storageOk = false;
    }
    return this.storageOk;
  }

  /** Delete the save and reset to a fresh profile (in place). */
  reset() {
    try { storage()?.removeItem(SAVE_KEY); } catch { /* ignore */ }
    const l = this._listeners;
    Object.assign(this, defaults());
    this._listeners = l;
    this._emit();
  }

  onChange(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }
  _emit() { for (const fn of this._listeners) { try { fn(this); } catch (e) { console.error(e); } } }

  // ---------- items ----------
  count(id) { return id === 'silver' ? this.money : this.items[id] || 0; }
  add(id, n = 1) { if (!ITEMS[id] || n <= 0) return; this.items[id] = Math.min(9999, (this.items[id] || 0) + n); this._emit(); }
  remove(id, n = 1) {
    if ((this.items[id] || 0) < n) return false;
    this.items[id] -= n;
    if (this.items[id] <= 0) delete this.items[id];
    this._emit();
    return true;
  }

  /** Check a materials+money requirement. → { ok, missing:[{id,need,have}], moneyShort } */
  check(mats, money = 0) {
    const missing = [];
    for (const m of mats) { const have = this.count(m.id); if (have < m.n) missing.push({ id: m.id, need: m.n, have }); }
    const moneyShort = Math.max(0, money - this.money);
    return { ok: missing.length === 0 && moneyShort === 0, missing, moneyShort };
  }

  buy(id, n = 1) {
    const it = ITEMS[id];
    if (!it?.price || n <= 0) return { ok: false, reason: '購入できません' };
    const cost = it.price * n;
    if (this.money < cost) return { ok: false, reason: '銀貨が足りません' };
    this.money -= cost;
    this.add(id, n);
    return { ok: true, cost };
  }

  mix(mixId) {
    const r = MIX[mixId];
    if (!r) return { ok: false, reason: '不明な調合' };
    const c = this.check(r.mats, r.money);
    if (!c.ok) return { ok: false, reason: '素材が足りません', ...c };
    for (const m of r.mats) this.remove(m.id, m.n);
    this.money -= r.money;
    this.add(r.out, r.n);
    return { ok: true, id: r.out };
  }

  // ---------- equipment ----------
  owns(id) { return this.owned.includes(id); }

  /** Crafting state of a recipe → { ok, state:'owned'|'locked'|'short'|'ready', reason, missing, moneyShort, upgrade } */
  canCraft(recipeId) {
    const r = RECIPES[recipeId];
    if (!r) return { ok: false, state: 'locked', reason: '不明なレシピ', missing: [], moneyShort: 0 };
    const upgrade = !!r.from;
    if (this.owns(recipeId)) return { ok: false, state: 'owned', reason: '所持済み', missing: [], moneyShort: 0, upgrade };
    // An upgrade whose source was already upgraded past it counts as owned (tree is linear).
    if (upgrade && !this.owns(r.from)) {
      return { ok: false, state: 'locked', reason: `「${getEquip(r.from).name}」が必要`, missing: [], moneyShort: 0, upgrade };
    }
    const c = this.check(r.mats, r.money);
    return { ...c, state: c.ok ? 'ready' : 'short', reason: c.ok ? '' : c.missing.length ? '素材が足りません' : '銀貨が足りません', upgrade };
  }

  /** Craft (生産) or upgrade (強化). Upgrades consume the source item; equipped status carries over. */
  craft(recipeId) {
    const st = this.canCraft(recipeId);
    if (!st.ok) return { ok: false, reason: st.reason, ...st };
    const r = RECIPES[recipeId];
    for (const m of r.mats) this.items[m.id] -= m.n, this.items[m.id] <= 0 && delete this.items[m.id];
    this.money -= r.money;
    if (r.from) {
      this.owned = this.owned.filter((id) => id !== r.from);
      if (this.equipped.weapon === r.from) this.equipped.weapon = recipeId;
      if (this.equipped.armor === r.from) this.equipped.armor = recipeId;
    }
    this.owned.push(recipeId);
    this.stats.crafted++;
    this._emit();
    return { ok: true, id: recipeId, upgrade: !!r.from };
  }

  /** Is the item "owned" or superseded by an upgrade of it (for tree display). */
  ownsOrUpgraded(id) {
    if (this.owns(id)) return true;
    for (const o of this.owned) { let r = RECIPES[o]; while (r?.from) { if (r.from === id) return true; r = RECIPES[r.from]; } }
    return false;
  }

  equip(id) {
    if (!this.owns(id)) return false;
    if (WEAPONS[id]) this.equipped.weapon = id;
    else if (ARMORS[id]) this.equipped.armor = id;
    else return false;
    this._emit();
    return true;
  }

  get weapon() { return WEAPONS[this.equipped.weapon]; }
  get armor() { return ARMORS[this.equipped.armor]; }

  /** Loadout for createHunter (weapon-dev contract). */
  getLoadout() {
    const w = this.weapon, a = this.armor;
    return {
      weapon: { id: w.id, type: w.type, name: w.name, attack: w.attack, affinity: w.affinity, sharpness: w.sharpness, color: w.color },
      defense: a.defense,
      maxHp: a.maxHp || BASE_MAX_HP,
      armor: { id: a.id, name: a.name, tier: a.tier, color: a.color },
    };
  }

  // ---------- hunt pouch ----------
  /** Take consumables into the hunt (removed from the box). → { potion } (POUCH_ITEMS only) */
  packPouch() {
    const pouch = {};
    for (const id of POUCH_ITEMS) {
      const n = Math.min(ITEMS[id].max || 10, this.count(id));
      pouch[id] = n;
      if (n) this.items[id] -= n, this.items[id] <= 0 && delete this.items[id];
    }
    this._emit();
    return pouch;
  }
  /** Return unused consumables to the box. */
  unpackPouch(pouch) { for (const [id, n] of Object.entries(pouch || {})) if (n > 0) this.add(id, n); }
  /** Preview of what packPouch() would take (no side effects). */
  pouchPreview() { return Object.fromEntries(POUCH_ITEMS.map((id) => [id, Math.min(ITEMS[id].max || 10, this.count(id))])); }

  // ---------- quests ----------
  isCleared(qid) { return (this.cleared[qid] || 0) > 0; }
  isUnlocked(qid) {
    const q = getQuest(qid);
    return !!q && (!q.unlock || this.isCleared(q.unlock.cleared));
  }
  unlockedQuests() { return QUESTS.filter((q) => this.isUnlocked(q.id)); }

  /**
   * Record a finished hunt and pay out rewards (from rewards.rollRewards).
   * result: { win, timeSec, carves } → returns { newlyUnlocked:[questId], firstClear }
   */
  applyHuntResult(quest, result, rewards) {
    const before = new Set(this.unlockedQuests().map((q) => q.id));
    this.stats.hunts++;
    this.stats.playSec += Math.max(0, Math.floor(result.timeSec || 0));
    let firstClear = false;
    if (result.win) {
      this.stats.wins++;
      firstClear = !this.isCleared(quest.id);
      this.cleared[quest.id] = (this.cleared[quest.id] || 0) + 1;
      const t = Math.floor(result.timeSec || 0);
      if (t > 0 && (!this.best[quest.id] || t < this.best[quest.id])) this.best[quest.id] = t;
      this.stats.carves += (result.carves || []).length;
    } else this.stats.fails++;
    this.money += rewards?.money || 0;
    for (const it of rewards?.items || []) if (ITEMS[it.id]) this.items[it.id] = Math.min(9999, (this.items[it.id] || 0) + it.n);
    this._emit();
    const newlyUnlocked = this.unlockedQuests().map((q) => q.id).filter((id) => !before.has(id));
    return { newlyUnlocked, firstClear };
  }
}
