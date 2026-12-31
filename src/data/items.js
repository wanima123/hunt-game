// Item catalogue: monster materials, generic materials, consumables, currency.
// Pure data (no DOM). Icons are drawn by src/meta/icons.js from `icon` + `color`.

export const CURRENCY = { id: 'silver', name: '銀貨', unit: '銀' };

// The one monster of the prototype (display data only; behaviour lives in src/monster).
export const MONSTER = { id: 'rustwyvern', name: '錆竜', title: '錆竜ガルザーク', desc: '黒い甲殻に錆色の鱗をまとう飛竜。火球と突進を得意とする。' };

// rarity 1..6 → frame colour in the UI.
export const RARITY_COLORS = ['#9a9184', '#c9c2b5', '#7fc27a', '#6aa7e0', '#c48ae8', '#f0b44a', '#ff7a4a'];

/** @type {Record<string, {id:string,name:string,kind:'material'|'consumable',rarity:number,icon:string,color:string,desc:string,price?:number,heal?:number,max?:number}>} */
export const ITEMS = {
  // --- 錆竜素材 ---
  rw_scale:  { id: 'rw_scale',  name: '錆竜の鱗',   kind: 'material', rarity: 2, icon: 'scale', color: '#c0643a', desc: '錆色に光る小さな鱗。熱を帯びると赤く色づく。' },
  rw_shell:  { id: 'rw_shell',  name: '錆竜の甲殻', kind: 'material', rarity: 2, icon: 'shell', color: '#4a4440', desc: '黒鉄のように硬い背の甲殻。防具の芯材に使われる。' },
  rw_claw:   { id: 'rw_claw',   name: '錆竜の爪',   kind: 'material', rarity: 3, icon: 'claw',  color: '#d8cdb8', desc: '大地を掴む鋭い鉤爪。刃物の素材として重宝される。' },
  rw_fang:   { id: 'rw_fang',   name: '錆竜の牙',   kind: 'material', rarity: 3, icon: 'fang',  color: '#efe6d0', desc: '獲物を噛み砕く太い牙。研げば上質な刃になる。' },
  rw_horn:   { id: 'rw_horn',   name: '錆竜の角',   kind: 'material', rarity: 4, icon: 'horn',  color: '#7b5a3c', desc: '頭部を破壊すると手に入る、ねじれた角。' },
  rw_tail:   { id: 'rw_tail',   name: '錆竜の尻尾', kind: 'material', rarity: 4, icon: 'tail',  color: '#9a4a2a', desc: '切断した尻尾。棘の並んだ骨はしなやかで強靭。' },
  oc_skin:   { id: 'oc_skin',   name: '沼蛸の滑皮', kind: 'material', rarity: 2, icon: 'scale', color: '#6a3a6e', desc: 'ぬめりを帯びた紫の皮。乾くと驚くほど強靭になる。' },
  oc_sucker: { id: 'oc_sucker', name: '沼蛸の吸盤', kind: 'material', rarity: 3, icon: 'shell', color: '#b48aa8', desc: '一度張り付くと岩も剥がす吸盤。弓の握りに重宝する。' },
  oc_beak:   { id: 'oc_beak',   name: '沼蛸の嘴',   kind: 'material', rarity: 4, icon: 'fang',  color: '#2e2a26', desc: '黒曜石のように硬い嘴。頭部を壊すと手に入りやすい。' },
  oc_arm:    { id: 'oc_arm',    name: '沼蛸の触腕', kind: 'material', rarity: 4, icon: 'tail',  color: '#7a3f78', desc: '切り落とした太い触腕。しなやかで弦や鞭の素材になる。' },
  ap_fur:  { id: 'ap_fur',  name: '豪猿の銀毛', kind: 'material', rarity: 2, icon: 'scale', color: '#b8b4aa', desc: '背中を覆う硬い銀色の剛毛。' },
  ap_fang: { id: 'ap_fang', name: '豪猿の牙',   kind: 'material', rarity: 3, icon: 'fang',  color: '#d8ceb4', desc: '岩も噛み砕く太い牙。頭部を壊すと手に入りやすい。' },
  ap_fist: { id: 'ap_fist', name: '豪猿の剛腕', kind: 'material', rarity: 4, icon: 'tail',  color: '#5a4638', desc: '叩き潰す力を宿した太い腕の筋骨。腕を壊すと手に入りやすい。' },
  ap_hide: { id: 'ap_hide', name: '豪猿の厚皮', kind: 'material', rarity: 2, icon: 'shell', color: '#4a3c34', desc: '胸板を覆う分厚い黒革。' },
  ap_gem:  { id: 'ap_gem',  name: '猿王の琥珀', kind: 'material', rarity: 6, icon: 'gem',   color: '#e0901c', desc: '豪猿の眼に宿る琥珀色の宝珠。滅多に手に入らない。' },
  oc_pearl:  { id: 'oc_pearl',  name: '沼蛸の墨珠', kind: 'material', rarity: 6, icon: 'gem',   color: '#3a2a5a', desc: '墨袋の奥で固まった黒い宝珠。滅多に手に入らない。' },
  rw_gem:    { id: 'rw_gem',    name: '錆竜の焔玉', kind: 'material', rarity: 6, icon: 'gem',   color: '#ff6a2a', desc: '錆竜の体内で長い年月をかけて育つ灼熱の宝玉。滅多に手に入らない。' },
  // --- 汎用素材 ---
  iron_ore:  { id: 'iron_ore',  name: '鉄鉱石',     kind: 'material', rarity: 1, icon: 'ore',   color: '#8f9aa6', desc: 'どこでも採れる鉄の鉱石。武具の基本素材。', price: 40 },
  bone:      { id: 'bone',      name: '獣骨',       kind: 'material', rarity: 1, icon: 'bone',  color: '#e4dac4', desc: '草食獣の丈夫な骨。', price: 30 },
  honey:     { id: 'honey',     name: 'ハチミツ',   kind: 'material', rarity: 1, icon: 'honey', color: '#f0b030', desc: '甘い蜜。薬の効き目を高める。', price: 60 },
  herb:      { id: 'herb',      name: '薬草',       kind: 'material', rarity: 1, icon: 'herb',  color: '#6cc060', desc: '傷に効く野草。回復薬の材料。', price: 20 },
  // --- 消耗品 ---
  potion:    { id: 'potion',    name: '回復薬',     kind: 'consumable', rarity: 1, icon: 'potion', color: '#5fd07a', desc: '体力を回復する（50）。狩りには最大10個まで持ち込める。', price: 60, heal: 50, max: 10 },
  potion_g:  { id: 'potion_g',  name: '上回復薬', kind: 'consumable', rarity: 3, icon: 'potion', color: '#e8d24a', desc: '体力を大きく回復する（90）。※試作版では狩りに持ち込めません（拠点専用）。', heal: 90, max: 5, campOnly: true },
  whetstone: { id: 'whetstone', name: '砥石',       kind: 'consumable', rarity: 1, icon: 'whetstone', color: '#a7b4b8', desc: '刃を研ぎ直す。※試作版では狩りに持ち込めません（拠点専用）。', price: 15, max: 10, campOnly: true },
};

// Items the 道具屋 sells (price per unit, in silver).
export const SHOP = ['potion', 'herb', 'honey', 'iron_ore', 'bone'];

// Consumables taken into a hunt by packPouch(). Others (campOnly) stay in the box until the hunt supports them.
export const POUCH_ITEMS = ['potion'];

// 調合 (mixing) recipes, shown in the アイテム tab.
export const MIX = {
  mix_potion:   { id: 'mix_potion',   out: 'potion',   n: 1, mats: [{ id: 'herb', n: 1 }], money: 10 },
  mix_potion_g: { id: 'mix_potion_g', out: 'potion_g', n: 1, mats: [{ id: 'potion', n: 1 }, { id: 'honey', n: 1 }], money: 0 },
};

// Display order of the item box.
export const ITEM_ORDER = Object.keys(ITEMS);

export function itemName(id) { return ITEMS[id]?.name ?? id; }
