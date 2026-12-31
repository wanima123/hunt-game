// Quests: the one arena, the one monster, at different strengths. Pure data.
//
// monster: multipliers the PMO applies at hunt start
//   hpMul     → monster.maxHp = monster.hp = 5600 * hpMul
//   dmgMul    → monster.dmgMul (scale applied to every monster hit)
//   speedMul  → optional, movement/animation speed (if the monster supports it)
//   rageMul   → optional, rage build-up multiplier (>1 = enrages sooner)
//   startEnraged → optional, the monster begins the hunt aware + enraged
//
// rewards (win only):
//   base:  guaranteed [{id,n}] + `rolls` weighted draws from `table`
//   head / tail: bonus draws when that part was broken / cut
//   carve: table used by rewards.carve() for the corpse (3 carves) — tailCarve for the cut tail (1)
// weighted table rows: { id, w, n: [min,max] }

const T = (id, w, n = [1, 1]) => ({ id, w, n });

export const QUESTS = [
  {
    id: 'q1', stars: 1, name: '若き錆竜',
    description: '渓谷に若い錆竜が姿を見せた。まだ力は弱いが、放っておけば手に負えなくなる。腕試しに狩ってきてほしい。',
    client: '渓谷の見張り番',
    monster: { hpMul: 0.6, dmgMul: 0.7, speedMul: 0.95, rageMul: 0.8 },
    timeLimitSec: 50 * 60,
    rewardMoney: 500,
    rewards: {
      base: {
        fixed: [{ id: 'rw_scale', n: 1 }],
        rolls: 3,
        table: [T('rw_scale', 30), T('rw_shell', 22), T('rw_claw', 10), T('iron_ore', 18, [1, 2]), T('herb', 14, [2, 3]), T('honey', 8)],
      },
      head: { rolls: 1, table: [T('rw_horn', 60), T('rw_fang', 40)] },
      tail: { rolls: 1, table: [T('rw_tail', 70), T('rw_scale', 30, [2, 2])] },
      carve: [T('rw_scale', 38), T('rw_shell', 30), T('rw_claw', 18), T('rw_fang', 12), T('rw_gem', 2)],
      tailCarve: [T('rw_tail', 80), T('rw_scale', 18), T('rw_gem', 2)],
    },
    unlock: null,
  },
  {
    id: 'q2', stars: 2, name: '錆竜討伐',
    description: '成熟した錆竜が渓谷に居着き、行き交う行商人を襲っている。火球と突進に注意し、確実に仕留めてほしい。弱ると高台の巣へ逃げ込むようだ。',
    client: '街道の行商組合',
    monster: { hpMul: 1.0, dmgMul: 1.0, speedMul: 1.0, rageMul: 1.0 },
    timeLimitSec: 50 * 60,
    rewardMoney: 1000,
    rewards: {
      base: {
        fixed: [{ id: 'rw_shell', n: 1 }],
        rolls: 4,
        table: [T('rw_scale', 26, [1, 2]), T('rw_shell', 22), T('rw_claw', 16), T('rw_fang', 14), T('iron_ore', 10, [2, 3]), T('honey', 8), T('rw_gem', 4)],
      },
      head: { rolls: 1, table: [T('rw_horn', 80), T('rw_gem', 8), T('rw_fang', 12)] },
      tail: { rolls: 1, table: [T('rw_tail', 85), T('rw_gem', 5), T('rw_claw', 10)] },
      carve: [T('rw_scale', 32), T('rw_shell', 28), T('rw_claw', 18), T('rw_fang', 16), T('rw_gem', 3)],
      tailCarve: [T('rw_tail', 82), T('rw_shell', 14), T('rw_gem', 4)],
    },
    unlock: { cleared: 'q1' },
  },
  {
    id: 'q3', stars: 3, name: '怒れる錆竜',
    description: '縄張りを荒らされて怒り狂った錆竜が暴れている。出会った瞬間から激しく襲いかかり、一撃もいっそう重い。熟練の狩人にのみ受注を許す。',
    client: '狩人組合長',
    monster: { hpMul: 1.5, dmgMul: 1.4, speedMul: 1.1, rageMul: 1.6, startEnraged: true },
    timeLimitSec: 50 * 60,
    rewardMoney: 1800,
    rewards: {
      base: {
        fixed: [{ id: 'rw_claw', n: 1 }, { id: 'rw_fang', n: 1 }],
        rolls: 4,
        table: [T('rw_scale', 20, [2, 3]), T('rw_shell', 22, [1, 2]), T('rw_claw', 16), T('rw_fang', 16), T('rw_horn', 8), T('rw_tail', 8), T('rw_gem', 10)],
      },
      head: { rolls: 2, table: [T('rw_horn', 75), T('rw_gem', 15), T('rw_fang', 10)] },
      tail: { rolls: 2, table: [T('rw_tail', 80), T('rw_gem', 12), T('rw_claw', 8)] },
      carve: [T('rw_scale', 28), T('rw_shell', 26), T('rw_claw', 20), T('rw_fang', 18), T('rw_gem', 6)],
      tailCarve: [T('rw_tail', 80), T('rw_claw', 12), T('rw_gem', 8)],
    },
    unlock: { cleared: 'q2' },
  },
  {
    id: 'q4', stars: 2, name: '滝壺の怪', monsterType: 'octo', monsterName: '沼蛸', monsterTitle: '沼蛸ヌラドゥーム',
    description: '滝の水場に巨大な蛸の怪物が棲みついた。触腕の叩きつけや薙ぎ払い、掴みかかり、墨吐きに注意せよ。触腕は切り落とせるらしい。',
    client: '水汲みの村人',
    monster: { hpMul: 1.0, dmgMul: 1.0, speedMul: 1.0, rageMul: 1.0 },
    timeLimitSec: 50 * 60,
    rewardMoney: 1100,
    rewards: {
      base: {
        fixed: [{ id: 'oc_skin', n: 1 }],
        rolls: 4,
        table: [T('oc_skin', 30, [1, 2]), T('oc_sucker', 24), T('oc_beak', 8), T('bone', 12, [1, 2]), T('herb', 10, [2, 3]), T('oc_pearl', 3)],
      },
      head: { rolls: 1, table: [T('oc_beak', 80), T('oc_pearl', 8), T('oc_sucker', 12)] },
      tail: { rolls: 1, table: [T('oc_arm', 85), T('oc_sucker', 15)] },
      carve: [T('oc_skin', 36), T('oc_sucker', 30), T('oc_beak', 14), T('oc_arm', 16), T('oc_pearl', 3)],
      tailCarve: [T('oc_arm', 82), T('oc_sucker', 16), T('oc_pearl', 2)],
    },
    unlock: { cleared: 'q1' },
  },
  {
    id: 'q5', stars: 2, name: '古樹の暴れ猿', monsterType: 'ape', monsterName: '豪猿', monsterTitle: '豪猿ゴウエンザル',
    description: '古樹の森に銀色の背をした大猿が現れ、森を荒らしている。跳びかかりと拳の連打、投石に注意せよ。腕を狙えば破壊できるはずだ。',
    client: '森番の老人',
    monster: { hpMul: 1.0, dmgMul: 1.0, speedMul: 1.0, rageMul: 1.0 },
    timeLimitSec: 50 * 60,
    rewardMoney: 1200,
    rewards: {
      base: { fixed: [{ id: 'ap_fur', n: 1 }], rolls: 4,
        table: [T('ap_fur', 30, [1, 2]), T('ap_hide', 24), T('ap_fang', 8), T('bone', 12, [1, 2]), T('herb', 10, [2, 3]), T('ap_gem', 3)] },
      head: { rolls: 1, table: [T('ap_fang', 80), T('ap_gem', 8), T('ap_hide', 12)] },
      tail: { rolls: 1, table: [T('ap_fist', 85), T('ap_fur', 15)] },
      carve: [T('ap_fur', 36), T('ap_hide', 30), T('ap_fang', 14), T('ap_fist', 16), T('ap_gem', 3)],
      tailCarve: [T('ap_fist', 82), T('ap_fur', 16), T('ap_gem', 2)],
    },
    unlock: { cleared: 'q1' },
  },
];

export const QUEST_MAP = Object.fromEntries(QUESTS.map((q) => [q.id, q]));
export function getQuest(id) { return QUEST_MAP[id] || null; }

// Base monster HP of the prototype (src/monster/monster.js) — used for display only.
export const MONSTER_BASE_HP = 5600;
