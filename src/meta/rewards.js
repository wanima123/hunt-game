// Reward rolls (pure logic). rng: () => [0,1)  (defaults to Math.random).

function pick(table, rng) {
  let total = 0;
  for (const r of table) total += r.w;
  let x = rng() * total;
  for (const r of table) { x -= r.w; if (x < 0) return r; }
  return table[table.length - 1];
}

function amount(row, rng) {
  const [a, b] = row.n || [1, 1];
  return a + Math.floor(rng() * (b - a + 1));
}

/**
 * One carve from the corpse. where: 'body' (up to 3 per hunt) | 'tail' (1, only if cut).
 * @returns {string} item id
 */
export function carve(quest, rng = Math.random, where = 'body') {
  const t = where === 'tail' ? quest.rewards.tailCarve : quest.rewards.carve;
  return pick(t, rng).id;
}

/**
 * @param quest  quest object from data/quests.js
 * @param result { win, timeSec, broken:{head,tail}, carves:[itemId...], reason? }
 * @returns { money, items:[{id,n}], lines:[{id,n,src:'base'|'head'|'tail'|'carve'}], bonuses:[{key,label}] }
 *   items = merged totals (what to add to the box); lines = per-source list for the result screen.
 *   Carved items are included (they were already obtained in the field, the box receives them here).
 */
export function rollRewards(quest, result, rng = Math.random) {
  const lines = [];
  const bonuses = [];
  if (!result?.win) return { money: 0, items: [], lines, bonuses };
  const R = quest.rewards;
  for (const f of R.base.fixed || []) lines.push({ id: f.id, n: f.n, src: 'base' });
  for (let i = 0; i < (R.base.rolls || 0); i++) { const r = pick(R.base.table, rng); lines.push({ id: r.id, n: amount(r, rng), src: 'base' }); }
  for (const part of ['head', 'tail']) {
    if (!result.broken?.[part] || !R[part]) continue;
    bonuses.push({ key: part, label: part === 'head' ? '頭部破壊' : quest.monsterType === 'octo' ? '触腕切断' : quest.monsterType === 'ape' ? '腕部破壊' : '尻尾切断' });
    for (let i = 0; i < R[part].rolls; i++) { const r = pick(R[part].table, rng); lines.push({ id: r.id, n: amount(r, rng), src: part }); }
  }
  for (const id of result.carves || []) lines.push({ id, n: 1, src: 'carve' });
  const merged = new Map();
  for (const l of lines) merged.set(l.id, (merged.get(l.id) || 0) + l.n);
  return { money: quest.rewardMoney, items: [...merged].map(([id, n]) => ({ id, n })), lines, bonuses };
}

/** Distinct item ids a quest can give (for the quest board preview), rarest last. */
export function rewardPreview(quest) {
  const R = quest.rewards, ids = new Set();
  for (const f of R.base.fixed || []) ids.add(f.id);
  for (const t of [R.base.table, R.head?.table, R.tail?.table, R.carve, R.tailCarve]) for (const r of t || []) ids.add(r.id);
  return [...ids];
}
