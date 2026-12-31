// CampUI — the hub between hunts (quest board / smithy / equipment / item box).
//   const camp = new CampUI(rootEl, profile, { onDepart(questId), onSound?(kind), onTitle?(), onCoop?() });
//   camp.show(); camp.hide();
// Saves the profile after every change it makes (craft / equip / buy / mix).
import { ITEMS, ITEM_ORDER, SHOP, MIX, RARITY_COLORS, MONSTER, CURRENCY } from '../data/items.js';
import { WEAPONS, ARMORS, WEAPON_TYPES, RECIPES, BASE_MAX_HP, getEquip } from '../data/equipment.js';
import { QUESTS, getQuest } from '../data/quests.js';
import { rewardPreview } from './rewards.js';
import { icon, starsHtml } from './icons.js';
import { ensureStyle, esc, fmtNum, CREST } from './style.js';

const TABS = [
  { id: 'quest', k: '依', l: 'クエスト', title: 'クエスト受付' },
  { id: 'smith', k: '鍛', l: '鍛冶', title: '鍛冶屋' },
  { id: 'equip', k: '装', l: '装備', title: '装備変更' },
  { id: 'items', k: '袋', l: 'アイテム', title: 'アイテムボックス' },
];
const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];

const rc = (r) => RARITY_COLORS[r] || RARITY_COLORS[1];
const eqIcon = (e) => (e.type ? e.type : 'armor');
const frame = (ic, color, rarity, size = 30) => `<span class="mu-frame" style="--rc:${rc(rarity)}">${icon(ic, color, size)}</span>`;
const itemFrame = (id, size = 30) => { const it = ITEMS[id]; return frame(it.icon, it.color, it.rarity, size); };
const coin = (size = 18) => icon('coin', '#d9c27a', size);

export class CampUI {
  constructor(root, profile, opts = {}) {
    ensureStyle();
    this.root = root;
    this.profile = profile;
    this.opts = opts;
    this.tab = 'quest';
    this.sel = { quest: null, smith: null, equip: null, items: null };
    this.smithCat = 'greatsword';
    this.equipCat = 'weapon';
    this.confirm = null;     // { kind, id }
    this.justCrafted = null; // id → offer 「装備する」
    root.classList.add('mu-root', 'mu-camp');
    root.hidden = true;
    root.innerHTML = `
      <header class="mu-top">
        <span class="mu-crest">${CREST}</span>
        <div class="mu-title"><b>狩人の拠点</b><span>渓谷のふもと・宿営地</span></div>
        <span class="sp"></span>
        <span class="mu-warn" data-r="warn" hidden>⚠ 保存できません（記録はこの間だけ）</span>
        <button type="button" class="mu-coop" data-act="coop">マルチプレイ<small>試作</small></button>
        <span class="mu-chip" data-r="eq"></span>
        <span class="mu-chip" data-r="money"></span>
      </header>
      <nav class="mu-tabs" role="tablist">${TABS.map((t) => `<button class="mu-tab" role="tab" data-act="tab" data-id="${t.id}"><span class="k">${t.k}</span><span class="l">${t.l}</span></button>`).join('')}</nav>
      <main class="mu-body">
        <section class="mu-panel mu-list"><div class="mu-head" data-r="lhead"></div><div class="mu-cue"><div class="mu-items mu-scroll" data-r="list"></div></div></section>
        <section class="mu-panel mu-detail" data-r="detail"></section>
      </main>`;
    this.$ = (k) => root.querySelector(`[data-r="${k}"]`);
    root.addEventListener('click', (e) => this._onClick(e));
    // Scroll cue (fade + chevron) on any scroll area that has more content below / above.
    root.addEventListener('scroll', (e) => { if (e.target.classList?.contains('mu-scroll')) this._cue(e.target); }, true);
    addEventListener('resize', () => { if (!root.hidden) this._cueAll(); });
    profile.onChange(() => { if (!root.hidden) this._renderTop(); });
  }

  show(tab) {
    if (tab) this.tab = tab;
    this.confirm = null;
    this.root.hidden = false;
    this.root.classList.remove('mu-fade');
    this.render();
  }
  hide() { this.root.hidden = true; this.confirm = null; }
  get visible() { return !this.root.hidden; }

  _cue(el) {
    const host = el.parentElement;
    if (!host?.classList.contains('mu-cue')) return;
    host.classList.toggle('more', el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    host.classList.toggle('less', el.scrollTop > 4);
  }
  _cueAll() { for (const el of this.root.querySelectorAll('.mu-cue > .mu-scroll')) this._cue(el); }

  _sound(k) { try { this.opts.onSound?.(k); } catch { /* ignore */ } }
  _save() { this.profile.save(); this._renderTop(); }

  toast(html) {
    this.root.querySelector('.mu-toast')?.remove();
    const t = document.createElement('div');
    t.className = 'mu-toast';
    t.innerHTML = html;
    this.root.appendChild(t);
    setTimeout(() => t.remove(), 1900);
  }

  // ------------------------------------------------------------------ events
  _onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled || !this.root.contains(b)) return;
    const { act, id } = b.dataset;
    const P = this.profile;
    switch (act) {
      case 'tab': if (this.tab !== id) { this.tab = id; this.confirm = null; this.justCrafted = null; this._sound('tab'); this.render(true); } return;
      case 'sel': if (this.sel[this.tab] !== id) { this.sel[this.tab] = id; this.confirm = null; this.justCrafted = null; this._sound('tap'); this.render(false, true); } return;
      case 'cat':
        if (this.tab === 'smith') this.smithCat = id; else this.equipCat = id;
        this.sel[this.tab] = null; this.confirm = null; this.justCrafted = null; this._sound('tab'); this.render(true); return;
      case 'coop': this._sound('tap'); this.opts.onCoop?.(); return;
      case 'cancel': this.confirm = null; this._sound('tap'); this._renderDetail(); return;
      case 'ask': this.confirm = { kind: b.dataset.kind, id }; this._sound('tap'); this._renderDetail(); return;
      case 'depart': {
        this.confirm = null;
        this._sound('depart');
        this.opts.onDepart?.(id);
        return;
      }
      case 'craft': {
        const r = P.craft(id);
        this.confirm = null;
        if (r.ok) {
          this._save();
          const it = getEquip(id);
          this.justCrafted = id;
          this._sound('craft');
          this.toast(`${frame(eqIcon(it), it.color, it.rarity, 28)}「${esc(it.name)}」${r.upgrade ? 'に強化した！' : 'が完成！'}`);
          this.sel.smith = id;
        } else this._sound('error');
        this.render();
        return;
      }
      case 'equip': {
        if (P.equip(id)) { this._save(); this._sound('equip'); const it = getEquip(id); this.toast(`${frame(eqIcon(it), it.color, it.rarity, 28)}「${esc(it.name)}」を装備した`); }
        this.justCrafted = null;
        this.render();
        return;
      }
      case 'buy': {
        const n = +b.dataset.n || 1;
        const r = P.buy(id, n);
        if (r.ok) { this._save(); this._sound('buy'); this.toast(`${itemFrame(id, 26)}${esc(ITEMS[id].name)} ×${n} を購入`); } else this._sound('error');
        this.render();
        return;
      }
      case 'mix': {
        const r = P.mix(id);
        if (r.ok) { this._save(); this._sound('craft'); this.toast(`${itemFrame(r.id, 26)}${esc(ITEMS[r.id].name)} を調合した`); } else this._sound('error');
        this.render();
        return;
      }
      case 'title': this.opts.onTitle?.(); return;
    }
  }

  // ------------------------------------------------------------------ render
  render(resetListScroll = false, keepListScroll = true) {
    for (const el of this.root.querySelectorAll('.mu-tab')) {
      el.classList.toggle('on', el.dataset.id === this.tab);
      el.setAttribute('aria-selected', el.dataset.id === this.tab);
    }
    this._renderTop();
    this._renderBadges();
    const list = this.$('list');
    const st = resetListScroll ? 0 : list.scrollTop;
    this[`_list_${this.tab}`]();
    list.scrollTop = keepListScroll ? st : 0;
    this._renderDetail();
    this._cueAll();
  }

  _renderTop() {
    const P = this.profile;
    this.$('money').innerHTML = `${coin()}<span class="lbl">所持金</span><b>${fmtNum(P.money)}</b>${CURRENCY.unit}`;
    const w = P.weapon, a = P.armor;
    this.$('eq').innerHTML = `${icon(w.type, w.color, 22)}<b style="color:var(--ink)">${w.attack}</b><span class="lbl">攻</span>${icon('armor', a.color, 20)}<b style="color:var(--ink)">${a.defense}</b><span class="lbl">防</span>`;
    this.$('warn').hidden = P.storageOk;
  }

  _renderBadges() {
    const ready = Object.keys(RECIPES).filter((id) => this.profile.canCraft(id).ok).length;
    const newQ = QUESTS.filter((q) => this.profile.isUnlocked(q.id) && !this.profile.isCleared(q.id)).length;
    for (const el of this.root.querySelectorAll('.mu-tab')) {
      el.querySelector('.mu-badge')?.remove();
      const n = el.dataset.id === 'smith' ? ready : el.dataset.id === 'quest' ? newQ : 0;
      if (n) el.insertAdjacentHTML('beforeend', `<span class="mu-badge">${n}</span>`);
    }
  }

  _head(title, extra = '') {
    const h = this.$('lhead');
    h.classList.toggle('has-seg', extra.includes('mu-seg'));
    h.innerHTML = `<h2>${title}</h2><span class="sp"></span>${extra}`;
  }

  _detail(html, foot) {
    const d = this.$('detail');
    const prev = d.querySelector('.mu-dbody');
    const keep = prev && prev.dataset.key === this._dkey ? prev.scrollTop : 0;
    d.innerHTML = `${html.head || ''}<div class="mu-cue"><div class="mu-dbody mu-scroll" data-key="${esc(this._dkey)}">${html.body}</div></div>${foot ? `<div class="mu-foot">${foot}</div>` : ''}`;
    const body = d.querySelector('.mu-dbody');
    body.scrollTop = keep;
    this._cue(body);
  }

  _renderDetail() {
    this._dkey = `${this.tab}:${this.sel[this.tab]}`;
    this[`_detail_${this.tab}`]();
  }

  _confirmBar(q, yesAct, yesLabel, id, danger = false) {
    return `<div class="mu-confirm"><div class="q">${q}</div><button class="mu-btn${danger ? ' danger' : ''}" data-act="${yesAct}" data-id="${esc(id)}">${yesLabel}</button><button class="mu-btn ghost" data-act="cancel">やめる</button></div>`;
  }

  // ---------------- quest board ----------------
  _list_quest() {
    const P = this.profile;
    const avail = QUESTS.filter((q) => P.isUnlocked(q.id));
    if (!getQuest(this.sel.quest)) this.sel.quest = (avail.find((q) => !P.isCleared(q.id)) || avail[avail.length - 1] || QUESTS[0]).id;
    this._head('クエスト', `<span class="mu-tag">${QUESTS.filter((q) => P.isCleared(q.id)).length} / ${QUESTS.length} 達成</span>`);
    this.$('list').innerHTML = QUESTS.map((q) => {
      const unlocked = P.isUnlocked(q.id), n = P.cleared[q.id] || 0;
      const tag = !unlocked ? `<span class="mu-tag">${icon('lock', '', 12).replace('mu-ico', 'mu-ico" style="display:inline;vertical-align:-2px')} 未解放</span>` : n ? `<span class="mu-tag green">クリア ×${n}</span>` : `<span class="mu-tag gold">NEW</span>`;
      return `<button class="mu-row${this.sel.quest === q.id ? ' on' : ''}${unlocked ? '' : ' dim'}" data-act="sel" data-id="${q.id}">
        <span class="mu-frame" style="--rc:${unlocked ? '#e7b04a' : '#555'};flex-direction:column;font:700 15px var(--mincho);color:#ffd27a">★${q.stars}</span>
        <span class="tx"><span class="nm mu-m">${esc(q.name)}</span><span class="sub">${starsHtml(q.stars)}　${esc(q.monsterName || MONSTER.name)}の狩猟</span></span>
        <span class="rt">${tag}<span>${coin(13).replace('mu-ico', 'mu-ico" style="display:inline;vertical-align:-2px')} ${fmtNum(q.rewardMoney)}</span></span></button>`;
    }).join('');
  }

  _detail_quest() {
    const P = this.profile, q = getQuest(this.sel.quest);
    const unlocked = P.isUnlocked(q.id);
    const m = q.monster;
    const pct = (x) => `${Math.round(x * 100)}%`;
    const best = P.best[q.id];
    const pouch = P.pouchPreview();
    const pouchHtml = Object.entries(pouch).filter(([, n]) => n > 0).map(([id, n]) => `<span class="mu-tag" style="display:inline-flex;align-items:center;gap:3px">${icon(ITEMS[id].icon, ITEMS[id].color, 16)}${esc(ITEMS[id].name)} ×${n}</span>`).join(' ') || '<span class="mu-tag red">回復薬がありません</span>';
    const body = `
      <div class="mu-dtitle"><span class="mu-frame" style="--rc:#e7b04a">${icon('tail', '#c0643a', 36)}</span>
        <div><h3>${esc(q.name)}</h3><div class="sub">${starsHtml(q.stars)}　依頼主：${esc(q.client)}</div></div></div>
      <dl class="mu-kv">
        <dt>目標</dt><dd>${esc(q.monsterTitle || MONSTER.title)} 1頭の狩猟</dd>
        <dt>制限時間</dt><dd>${Math.round(q.timeLimitSec / 60)}分</dd>
        <dt>報酬金</dt><dd style="color:var(--gold2)">${fmtNum(q.rewardMoney)} ${CURRENCY.unit}</dd>
        <dt>強さ</dt><dd>体力 ${pct(m.hpMul)}・攻撃 ${pct(m.dmgMul)}${m.startEnraged ? '<br><span style="color:#ff8a6a">最初から怒り状態</span>' : ''}</dd>
        ${best ? `<dt>最速記録</dt><dd>${Math.floor(best / 60)}分${String(best % 60).padStart(2, '0')}秒</dd>` : ''}
      </dl>
      <div class="mu-sec">主な報酬</div>
      <div class="mu-icons">${rewardPreview(q).map((id) => itemFrame(id, 26)).join('')}</div>
      <div class="mu-sec">持ち込み</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px">${pouchHtml}</div>
      <div class="mu-sec">依頼内容</div>
      <p class="mu-desc">${esc(q.description)}</p>`;
    let foot;
    if (!unlocked) foot = `<div class="mu-lockmsg">${icon('lock', '', 20)}「${esc(getQuest(q.unlock.cleared).name)}」をクリアすると受注できます</div>`;
    else if (this.confirm?.kind === 'depart') {
      foot = this._confirmBar('出発しますか？', 'depart', '出発', q.id);
    } else foot = `<button class="mu-btn mu-tap" data-act="ask" data-kind="depart" data-id="${q.id}">出　発</button>`;
    this._detail({ body }, foot);
  }

  // ---------------- smithy ----------------
  _smithIds() {
    if (this.smithCat === 'armor') return Object.keys(ARMORS);
    return Object.values(WEAPONS).filter((w) => w.type === this.smithCat).map((w) => w.id);
  }

  _smithState(id) {
    const P = this.profile;
    if (P.owns(id)) return { tag: '<span class="mu-tag green">所持</span>', dim: false };
    if (P.ownsOrUpgraded(id)) return { tag: '<span class="mu-tag">強化済</span>', dim: true };
    const s = P.canCraft(id);
    if (s.state === 'ready') return { tag: `<span class="mu-tag gold">${s.upgrade ? '強化可' : '生産可'}</span>`, dim: false };
    if (s.state === 'locked') return { tag: '<span class="mu-tag">未解放</span>', dim: true };
    return { tag: '<span class="mu-tag red">素材不足</span>', dim: false };
  }

  _list_smith() {
    const ids = this._smithIds();
    if (!ids.includes(this.sel.smith)) {
      const P = this.profile;
      this.sel.smith = ids.find((id) => P.canCraft(id).ok) || ids.find((id) => !P.ownsOrUpgraded(id)) || ids[ids.length - 1];
    }
    const cats = [['greatsword', '大剣'], ['swordshield', '片手剣'], ['bow', '弓'], ['armor', '防具']];
    this._head('鍛冶', `<span class="mu-seg">${cats.map(([k, l]) => `<button class="${this.smithCat === k ? 'on' : ''}" data-act="cat" data-id="${k}">${l}</button>`).join('')}</span>`);
    this.$('list').innerHTML = ids.map((id, i) => {
      const e = getEquip(id), s = this._smithState(id);
      const sub = e.type ? `攻撃 ${e.attack}・会心 ${e.affinity}%` : `防御 ${e.defense}${e.maxHp ? `・体力 ${e.maxHp}` : ''}`;
      const branch = e.recipe.from ? '<span class="mu-tree"></span>' : '';
      return `<button class="mu-row${this.sel.smith === id ? ' on' : ''}${s.dim ? ' dim' : ''}" data-act="sel" data-id="${id}">${i ? branch : ''}
        ${frame(eqIcon(e), e.color, e.rarity)}
        <span class="tx"><span class="nm">${esc(e.name)}</span><span class="sub">${sub}</span></span>
        <span class="rt">${s.tag}<span class="mu-tier">${e.recipe.from ? '強化' : '生産'} ${ROMAN[e.tier]}</span></span></button>`;
    }).join('');
  }

  _statGrid(e, cmp) {
    const cell = (k, v, base, unit = '', fmt = (x) => x, lowerBetter = false) => {
      let d = '';
      if (cmp && base !== undefined && v !== base) {
        const good = lowerBetter ? v < base : v > base;
        d = `<span class="d ${good ? 'mu-up' : 'mu-down'}">${v > base ? '▲' : '▼'}${+Math.abs(v - base).toFixed(2)}</span>`;
      }
      return `<div class="mu-stat"><span class="k">${k}</span><span class="v">${fmt(v)}${unit}${d}</span></div>`;
    };
    if (e.type) {
      const c = cmp && cmp.type ? cmp : null;
      return `<div class="mu-stats">${cell('攻撃力', e.attack, c?.attack)}${cell('会心率', e.affinity, c?.affinity, '%')}${cell('切れ味', e.sharpness, c?.sharpness, '', (x) => `×${(+x).toFixed(2)}`)}</div>`;
    }
    const c = cmp && !cmp.type ? cmp : null;
    return `<div class="mu-stats">${cell('防御力', e.defense, c?.defense)}${cell('体力上限', e.maxHp || BASE_MAX_HP, c ? c.maxHp || BASE_MAX_HP : undefined)}${cell('被ダメージ', Math.round(10000 / (100 + e.defense)), c ? Math.round(10000 / (100 + c.defense)) : undefined, '%', (x) => x, true)}</div>`;
  }

  // What to compare an item against: the equipped item of the same slot/type, else the best owned
  // weapon of the same type. Across weapon types there is no delta — a type-change note instead.
  _compare(e) {
    const P = this.profile;
    const note = (t) => `<div class="mu-cmpnote">${t}</div>`;
    if (!e.type) {
      const cur = P.armor;
      return cur.id === e.id ? { ref: null, html: '' } : { ref: cur, html: note(`▲▼ は装備中「${esc(cur.name)}」との差`) };
    }
    const cur = P.weapon;
    if (cur.id === e.id) return { ref: null, html: '' };
    if (cur.type === e.type) return { ref: cur, html: note(`▲▼ は装備中「${esc(cur.name)}」との差`) };
    const change = `<span class="mu-typechg">武器種 ${WEAPON_TYPES[cur.type].name} → ${WEAPON_TYPES[e.type].name}</span>`;
    const same = P.owned.map((id) => WEAPONS[id]).filter((w) => w && w.type === e.type && w.id !== e.id).sort((a, b) => b.attack - a.attack)[0];
    if (same) return { ref: same, html: note(`${change} ▲▼ は所持中の${WEAPON_TYPES[e.type].name}「${esc(same.name)}」との差`) };
    return { ref: null, html: note(`${change} 比較できる${WEAPON_TYPES[e.type].name}を所持していません`) };
  }

  _detail_smith() {
    const P = this.profile, id = this.sel.smith, e = getEquip(id), r = RECIPES[id];
    const st = P.canCraft(id);
    const cmp = this._compare(e);
    const reqRows = r.mats.map((m) => {
      const have = P.count(m.id), ok = have >= m.n;
      return `<div class="r ${st.state === 'owned' ? '' : ok ? 'ok' : 'short'}">${itemFrame(m.id, 24).replace('mu-frame"', 'mu-frame" style="width:30px;height:30px;--rc:' + rc(ITEMS[m.id].rarity) + '"')}<span class="n">${esc(ITEMS[m.id].name)}</span><span class="c">${have}<small> / ${m.n}</small></span></div>`;
    }).join('');
    const moneyOk = P.money >= r.money;
    const body = `
      <div class="mu-dtitle">${frame(eqIcon(e), e.color, e.rarity, 38)}<div><h3>${esc(e.name)}</h3><div class="sub">${e.type ? WEAPON_TYPES[e.type].name : '防具（一式）'}　レア${e.rarity}</div></div></div>
      ${this._statGrid(e, cmp.ref)}${cmp.html}
      <div class="mu-sec">必要素材</div>
      <div class="mu-req">${reqRows}
        <div class="r ${st.state === 'owned' ? '' : moneyOk ? 'ok' : 'short'}"><span class="mu-frame" style="width:30px;height:30px">${coin(20)}</span><span class="n">${CURRENCY.name}</span><span class="c">${fmtNum(r.money)}<small> / 所持 ${fmtNum(P.money)}</small></span></div></div>
      ${r.from ? `<div class="mu-sec">強化元</div><div class="mu-req"><div class="r ${P.owns(r.from) ? 'ok' : st.state === 'owned' ? '' : 'short'}">${frame(eqIcon(getEquip(r.from)), getEquip(r.from).color, getEquip(r.from).rarity, 22).replace('mu-frame"', 'mu-frame" style="width:30px;height:30px;--rc:#888"')}<span class="n">${esc(getEquip(r.from).name)}</span><span class="c">${P.owns(r.from) ? '所持' : P.ownsOrUpgraded(r.from) ? '強化済' : '未所持'}</span></div></div>` : ''}
      <p class="mu-desc">${esc(e.desc)}</p>`;
    let foot;
    const verb = r.from ? '強化' : '生産';
    if (st.state === 'owned') {
      const eqd = P.equipped.weapon === id || P.equipped.armor === id;
      foot = this.justCrafted === id && !eqd ? `<span class="note">完成しました！</span><button class="mu-btn" data-act="equip" data-id="${id}">装備する</button>` : `<span class="note">${eqd ? '装備中です' : '所持しています'}</span>${eqd ? '' : `<button class="mu-btn ghost" data-act="equip" data-id="${id}">装備する</button>`}`;
    } else if (P.ownsOrUpgraded(id)) foot = `<span class="note">この先の武具へ強化済みです</span>`;
    else if (this.confirm?.kind === 'craft' && this.confirm.id === id && st.ok) {
      foot = this._confirmBar(`${verb}しますか？`, 'craft', verb, id);
    } else foot = `<button class="mu-btn" data-act="ask" data-kind="craft" data-id="${id}" ${st.ok ? '' : 'disabled'}>${st.ok ? `${verb}する` : esc(st.reason)}</button>`;
    this._detail({ body }, foot);
  }

  // ---------------- equipment ----------------
  _list_equip() {
    const P = this.profile;
    const ids = P.owned.filter((id) => (this.equipCat === 'weapon' ? WEAPONS[id] : ARMORS[id]));
    const cur = this.equipCat === 'weapon' ? P.equipped.weapon : P.equipped.armor;
    if (!ids.includes(this.sel.equip)) this.sel.equip = cur;
    const cats = [['weapon', '武器'], ['armor', '防具']];
    this._head('装備', `<span class="mu-seg">${cats.map(([k, l]) => `<button class="${this.equipCat === k ? 'on' : ''}" data-act="cat" data-id="${k}">${l}</button>`).join('')}</span>`);
    ids.sort((a, b) => (b === cur) - (a === cur));
    this.$('list').innerHTML = ids.map((id) => {
      const e = getEquip(id);
      const sub = e.type ? `${WEAPON_TYPES[e.type].name}・攻撃 ${e.attack}・会心 ${e.affinity}%` : `防御 ${e.defense}・体力 ${e.maxHp || BASE_MAX_HP}`;
      return `<button class="mu-row${this.sel.equip === id ? ' on' : ''}" data-act="sel" data-id="${id}">${frame(eqIcon(e), e.color, e.rarity)}
        <span class="tx"><span class="nm">${esc(e.name)}</span><span class="sub">${sub}</span></span>
        <span class="rt">${id === cur ? '<span class="mu-tag gold">装備中</span>' : ''}</span></button>`;
    }).join('') + `<div class="mu-empty">武具は「鍛冶」で生産・強化できます</div>`;
  }

  _detail_equip() {
    const P = this.profile, id = this.sel.equip, e = getEquip(id);
    const isCur = P.equipped.weapon === id || P.equipped.armor === id;
    const cmp = this._compare(e);
    const body = `
      <div class="mu-dtitle">${frame(eqIcon(e), e.color, e.rarity, 38)}<div><h3>${esc(e.name)}</h3><div class="sub">${e.type ? WEAPON_TYPES[e.type].name : '防具（一式）'}　レア${e.rarity}</div></div></div>
      ${this._statGrid(e, cmp.ref)}${cmp.html}
      <p class="mu-desc">${esc(e.desc)}</p>
      ${e.type === 'swordshield' ? '<div class="mu-lockmsg">片手剣：一撃は軽いが手数が多く、素早く動ける。</div>' : e.type === 'greatsword' ? '<div class="mu-lockmsg">大剣：溜め斬りで大きな一撃を叩き込む。</div>' : e.type === 'bow' ? '<div class="mu-lockmsg">弓：溜め撃ちと流し斬り。7〜16mの適正距離で威力1.5倍。</div>' : ''}`;
    const foot = isCur ? `<span class="note">装備中です</span>` : `<button class="mu-btn" data-act="equip" data-id="${id}">装備する</button>`;
    this._detail({ body }, foot);
  }

  // ---------------- item box ----------------
  _itemIds() {
    const P = this.profile;
    const mixOut = new Set(Object.values(MIX).map((m) => m.out));
    return ITEM_ORDER.filter((id) => P.count(id) > 0 || SHOP.includes(id) || mixOut.has(id));
  }

  _list_items() {
    const P = this.profile, ids = this._itemIds();
    if (!ids.includes(this.sel.items)) this.sel.items = ids.find((id) => P.count(id) > 0) || ids[0];
    const total = ITEM_ORDER.reduce((a, id) => a + P.count(id), 0);
    this._head('アイテム', `<span class="mu-tag">${total} 個</span>`);
    this.$('list').innerHTML = `<div class="mu-grid">${ids.map((id) => {
      const it = ITEMS[id], n = P.count(id);
      return `<button class="mu-cell${this.sel.items === id ? ' on' : ''}${n ? '' : ' zero'}" style="--rc:${rc(it.rarity)}" data-act="sel" data-id="${id}" aria-label="${esc(it.name)} ${n}">${icon(it.icon, it.color, 34)}${SHOP.includes(id) ? '<span class="shop">店</span>' : ''}${it.campOnly ? '<span class="camp">拠点</span>' : ''}<span class="cnt">${n}</span></button>`;
    }).join('')}</div>`;
  }

  _detail_items() {
    const P = this.profile, id = this.sel.items, it = ITEMS[id];
    const mix = Object.values(MIX).find((m) => m.out === id);
    let mixHtml = '';
    if (mix) {
      mixHtml = `<div class="mu-sec">調合</div><div class="mu-req">${mix.mats.map((m) => {
        const have = P.count(m.id);
        return `<div class="r ${have >= m.n ? 'ok' : 'short'}">${itemFrame(m.id, 22).replace('mu-frame"', 'mu-frame" style="width:30px;height:30px;--rc:' + rc(ITEMS[m.id].rarity) + '"')}<span class="n">${esc(ITEMS[m.id].name)}</span><span class="c">${have}<small> / ${m.n}</small></span></div>`;
      }).join('')}${mix.money ? `<div class="r ${P.money >= mix.money ? 'ok' : 'short'}"><span class="mu-frame" style="width:30px;height:30px">${coin(18)}</span><span class="n">手数料</span><span class="c">${mix.money}</span></div>` : ''}</div>`;
    }
    const body = `
      <div class="mu-dtitle">${itemFrame(id, 38)}<div><h3>${esc(it.name)}</h3><div class="sub">${it.kind === 'material' ? '素材' : '消耗品'}　レア${it.rarity}　所持 <b style="color:var(--ink)">${P.count(id)}</b></div></div></div>
      ${it.campOnly ? '<div class="mu-lockmsg">拠点専用：現在は狩りに持ち込めません</div>' : ''}
      <p class="mu-desc">${esc(it.desc)}</p>
      ${it.price && SHOP.includes(id) ? `<div class="mu-sec">道具屋</div><div class="mu-req"><div class="r"><span class="mu-frame" style="width:30px;height:30px">${coin(18)}</span><span class="n">1個の値段</span><span class="c">${it.price} ${CURRENCY.unit}</span></div></div>` : ''}
      ${mixHtml}`;
    const btns = [];
    if (mix) { const ok = P.check(mix.mats, mix.money).ok; btns.push(`<button class="mu-btn" data-act="mix" data-id="${mix.id}" ${ok ? '' : 'disabled'}>調合</button>`); }
    if (it.price && SHOP.includes(id)) {
      btns.push(`<button class="mu-btn ghost" data-act="buy" data-id="${id}" data-n="1" ${P.money >= it.price ? '' : 'disabled'}>買う<small>×1</small></button>`);
      btns.push(`<button class="mu-btn ghost" data-act="buy" data-id="${id}" data-n="5" ${P.money >= it.price * 5 ? '' : 'disabled'}>買う<small>×5</small></button>`);
    }
    this._detail({ body }, btns.length ? btns.join('') : `<span class="note">${it.kind === 'material' ? '鍛冶の素材として使えます' : ''}</span>`);
  }
}
