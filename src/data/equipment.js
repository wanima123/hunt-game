// Weapons & armour + crafting recipes. Pure data.
// Attack scale: the current prototype greatsword (attack 220, sharpness 1.1) is the starter tier.
// Sword & Shield attack ≈ 70% of the same-tier greatsword (weapon-dev balance, it hits far more often).
//
// recipe: { mats:[{id,n}], money, from? }  — `from` = upgrade: requires owning `from`, which is
// consumed and replaced (equipped status carries over). No `from` = 生産 (new item).

export const WEAPON_TYPES = {
  greatsword: { name: '大剣', short: '大剣' },
  swordshield: { name: '片手剣', short: '片手' },
  bow: { name: '弓', short: '弓' },
};

/** @type {Record<string, any>} */
export const WEAPONS = {
  // ---------------- 大剣 ----------------
  gs_iron: {
    id: 'gs_iron', type: 'greatsword', tier: 1, name: '無骨な大鉈', rarity: 1,
    attack: 220, affinity: 0, sharpness: 1.10, color: '#a9b0b4',
    desc: '鉄塊を叩き伸ばしただけの大剣。重さで断ち切る。',
    recipe: { mats: [{ id: 'iron_ore', n: 4 }, { id: 'bone', n: 2 }], money: 400 },
  },
  gs_rust1: {
    id: 'gs_rust1', type: 'greatsword', tier: 2, name: '赤錆の断刀', rarity: 3,
    attack: 264, affinity: 5, sharpness: 1.15, color: '#c0643a',
    desc: '錆竜の爪と甲殻を鍛え込んだ大剣。刃に赤錆の紋が浮かぶ。',
    recipe: { from: 'gs_iron', mats: [{ id: 'rw_scale', n: 3 }, { id: 'rw_shell', n: 2 }, { id: 'rw_claw', n: 2 }, { id: 'iron_ore', n: 3 }], money: 1600 },
  },
  gs_rust2: {
    id: 'gs_rust2', type: 'greatsword', tier: 3, name: '焔錆の大顎', rarity: 5,
    attack: 312, affinity: 10, sharpness: 1.22, color: '#ff7a3a',
    desc: '錆竜の角と牙を並べた灼熱の大剣。振るえば火の粉が舞う。',
    recipe: { from: 'gs_rust1', mats: [{ id: 'rw_horn', n: 2 }, { id: 'rw_fang', n: 3 }, { id: 'rw_shell', n: 4 }, { id: 'rw_gem', n: 1 }], money: 4200 },
  },
  // ---------------- 片手剣 ----------------
  ss_iron: {
    id: 'ss_iron', type: 'swordshield', tier: 1, name: '旅人の剣と盾', rarity: 1,
    attack: 155, affinity: 5, sharpness: 1.15, color: '#b8c0c4',
    desc: '扱いやすい鉄の片手剣と小盾。手数で攻める。',
    recipe: { mats: [{ id: 'iron_ore', n: 3 }, { id: 'bone', n: 2 }], money: 300 },
  },
  ss_rust1: {
    id: 'ss_rust1', type: 'swordshield', tier: 2, name: '赤錆の牙剣', rarity: 3,
    attack: 185, affinity: 10, sharpness: 1.20, color: '#c86a3e',
    desc: '錆竜の牙を刃に、甲殻を盾に仕立てた片手剣。',
    recipe: { from: 'ss_iron', mats: [{ id: 'rw_fang', n: 2 }, { id: 'rw_scale', n: 3 }, { id: 'rw_shell', n: 1 }, { id: 'iron_ore', n: 2 }], money: 1400 },
  },
  ss_rust2: {
    id: 'ss_rust2', type: 'swordshield', tier: 3, name: '焔錆の竜尾剣', rarity: 5,
    attack: 220, affinity: 15, sharpness: 1.28, color: '#ff8a4a',
    desc: '尻尾の棘骨から削り出した刃。軽く鋭く、焔玉が熱を宿す。',
    recipe: { from: 'ss_rust1', mats: [{ id: 'rw_tail', n: 2 }, { id: 'rw_claw', n: 3 }, { id: 'rw_scale', n: 4 }, { id: 'rw_gem', n: 1 }], money: 4500 },
  },
  // ---------------- 弓 ----------------
  bw_wood: {
    id: 'bw_wood', type: 'bow', tier: 1, name: '狩人の長弓', rarity: 1,
    attack: 160, affinity: 5, sharpness: 1.0, color: '#b08a5a',
    desc: '堅木と獣骨を張り合わせた長弓。適正距離を保って射抜く。',
    recipe: { mats: [{ id: 'bone', n: 3 }, { id: 'iron_ore', n: 1 }], money: 300 },
  },
  bw_rust1: {
    id: 'bw_rust1', type: 'bow', tier: 2, name: '赤錆の翼弓', rarity: 3,
    attack: 190, affinity: 10, sharpness: 1.0, color: '#c86a3e',
    desc: '錆竜の翼膜の骨を弓柄に使った強弓。弦鳴りが鋭い。',
    recipe: { from: 'bw_wood', mats: [{ id: 'rw_scale', n: 3 }, { id: 'rw_claw', n: 2 }, { id: 'rw_shell', n: 1 }, { id: 'bone', n: 2 }], money: 1400 },
  },
  gs_ape: {
    id: 'gs_ape', type: 'greatsword', tier: 3, name: '猿王の剛断', rarity: 4,
    attack: 290, affinity: 5, sharpness: 1.18, color: '#b8b4aa',
    desc: '豪猿の牙と剛腕の骨で組んだ大剣。重い一撃が頭を割る。',
    recipe: { from: 'gs_iron', mats: [{ id: 'ap_fang', n: 2 }, { id: 'ap_fist', n: 2 }, { id: 'ap_fur', n: 3 }, { id: 'iron_ore', n: 3 }], money: 3000 },
  },
  bw_octo: {
    id: 'bw_octo', type: 'bow', tier: 3, name: '沼蛸の触弓', rarity: 4,
    attack: 210, affinity: 25, sharpness: 1.0, color: '#8a4a8e',
    desc: '触腕を弦に、嘴を弓端に据えた妖しい弓。会心が出やすい。',
    recipe: { from: 'bw_wood', mats: [{ id: 'oc_arm', n: 2 }, { id: 'oc_sucker', n: 3 }, { id: 'oc_beak', n: 1 }, { id: 'oc_skin', n: 3 }], money: 3200 },
  },
  bw_rust2: {
    id: 'bw_rust2', type: 'bow', tier: 3, name: '焔錆の天弓', rarity: 5,
    attack: 225, affinity: 15, sharpness: 1.0, color: '#ff8a4a',
    desc: '錆竜の角を両端に据えた弓。放つ矢が火の尾を引く。',
    recipe: { from: 'bw_rust1', mats: [{ id: 'rw_horn', n: 2 }, { id: 'rw_scale', n: 4 }, { id: 'rw_fang', n: 2 }, { id: 'rw_gem', n: 1 }], money: 4400 },
  },
};

// Armour is a single "set" item (one slot) to keep the phone UI simple.
/** @type {Record<string, any>} */
export const ARMORS = {
  ar_leather: {
    id: 'ar_leather', tier: 1, name: '狩人の革鎧', rarity: 1, defense: 10, color: '#8a6a48',
    desc: 'なめし革を重ねた軽装。駆け出しの狩人の定番。',
    recipe: { mats: [{ id: 'bone', n: 2 }], money: 200 },
  },
  ar_iron: {
    id: 'ar_iron', tier: 2, name: '鉄札の鎧', rarity: 2, defense: 35, color: '#8f9aa6',
    desc: '小さな鉄板を綴じ合わせた鎧。重いが頼れる。',
    recipe: { mats: [{ id: 'iron_ore', n: 6 }, { id: 'bone', n: 3 }], money: 800 },
  },
  ar_ape: {
    id: 'ar_ape', tier: 3, name: '銀毛の猿王鎧', rarity: 4, defense: 60, maxHp: 165, color: '#8a8478',
    desc: '銀毛と厚皮を重ねた剛鎧。防御力が高い。',
    recipe: { mats: [{ id: 'ap_fur', n: 5 }, { id: 'ap_hide', n: 3 }, { id: 'ap_fist', n: 1 }, { id: 'iron_ore', n: 3 }], money: 2800 },
  },
  ar_octo: {
    id: 'ar_octo', tier: 3, name: '沼蛸の滑革鎧', rarity: 4, defense: 55, maxHp: 175, color: '#6a3a6e',
    desc: '沼蛸の滑皮を幾重にも張った軽鎧。しなやかで体力上限+25。',
    recipe: { mats: [{ id: 'oc_skin', n: 5 }, { id: 'oc_sucker', n: 3 }, { id: 'oc_arm', n: 1 }, { id: 'iron_ore', n: 3 }], money: 2800 },
  },
  ar_rust: {
    id: 'ar_rust', tier: 3, name: '錆竜の鱗鎧', rarity: 4, defense: 65, maxHp: 170, color: '#b0583a',
    desc: '錆竜の鱗と甲殻で仕立てた一式。炎と衝撃に強い。体力上限+20。',
    recipe: { mats: [{ id: 'rw_scale', n: 5 }, { id: 'rw_shell', n: 4 }, { id: 'rw_claw', n: 2 }, { id: 'rw_fang', n: 1 }], money: 3000 },
  },
};

export const BASE_MAX_HP = 150;

export function getEquip(id) { return WEAPONS[id] || ARMORS[id] || null; }
export function isWeapon(id) { return !!WEAPONS[id]; }
export function isArmor(id) { return !!ARMORS[id]; }

// All recipes keyed by the item they produce.
export const RECIPES = Object.fromEntries(
  [...Object.values(WEAPONS), ...Object.values(ARMORS)].map((e) => [e.id, { id: e.id, ...e.recipe }]),
);
