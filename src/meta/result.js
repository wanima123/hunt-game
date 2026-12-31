// ResultUI (after a hunt) and TitleUI (title screen).
//   const res = new ResultUI(rootEl, { onBack() , onSound?(kind) });
//   res.show({ quest, result, rewards, newlyUnlocked, firstClear });  res.hide();
//   const title = new TitleUI(rootEl, { hasSave: () => bool, onStart({ continue }), touch?: bool, onSound?, onInstall? });
//   title.show(); title.hide();
import { ITEMS, RARITY_COLORS, CURRENCY, MONSTER } from '../data/items.js';
import { getQuest } from '../data/quests.js';
import { icon, starsHtml } from './icons.js';
import { ensureStyle, esc, fmtNum, fmtTime, CREST } from './style.js';

const SRC = { base: '基本報酬', head: '頭部破壊', tail: '尻尾切断', carve: '剥ぎ取り' };
const FAIL = { dead: '力尽きました', time: '時間切れ', abandon: 'リタイア' };

export class ResultUI {
  constructor(root, opts = {}) {
    ensureStyle();
    this.root = root;
    this.opts = opts;
    this.timers = [];
    root.classList.add('mu-root', 'mu-result');
    root.hidden = true;
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b?.dataset.act === 'back' && !b.disabled) { this._sound('tap'); this.opts.onBack?.(); return; }
      if (this.animating) this.skip();
    });
  }

  _sound(k) { try { this.opts.onSound?.(k); } catch { /* ignore */ } }

  /**
   * @param d { quest, result:{win,timeSec,broken,carves,reason?}, rewards:{money,lines,bonuses}, newlyUnlocked?:[id], firstClear? }
   */
  show(d) {
    this._clear();
    const { quest, result, rewards } = d;
    const win = !!result.win;
    this.root.classList.toggle('lose', !win);
    // Merge identical (item, source) rows so the list stays short.
    const lines = [];
    for (const l of rewards?.lines || []) {
      const m = lines.find((x) => x.id === l.id && x.src === l.src);
      if (m) m.n += l.n; else lines.push({ ...l });
    }
    const bonuses = rewards?.bonuses || [];
    this.root.innerHTML = `
      <div class="mu-rhead"><h1>${win ? '狩猟成功' : '狩猟失敗'}</h1><div class="q">${starsHtml(quest.stars)}　${esc(quest.name)}${win ? '' : `　―　${FAIL[result.reason] || '失敗'}`}</div></div>
      <div class="mu-rbody">
        <section class="mu-panel mu-rside mu-scroll">
          <div class="mu-rline"><span>${win ? '狩猟時間' : '経過時間'}</span><b>${fmtTime(result.timeSec || 0)}</b></div>
          <div class="mu-rline"><span>制限時間</span><b style="font-size:14px;color:var(--ink2)">${Math.round(quest.timeLimitSec / 60)}分</b></div>
          <div class="mu-rline money"><span>報酬金</span><b data-r="money">0</b></div>
          <div data-r="bonus" style="display:flex;flex-direction:column;gap:5px"></div>
        </section>
        <section class="mu-panel mu-rmain"><div class="mu-head"><h2>${win ? '入手した素材' : '報酬'}</h2><span class="sp"></span><span class="mu-skip" data-r="skip">${lines.length ? 'タップでスキップ' : ''}</span></div>
          <div class="mu-rgrid mu-scroll" data-r="grid">${lines.length ? '' : `<div class="mu-empty" style="grid-column:1/-1">${win ? '報酬はありません' : '依頼に失敗したため、報酬はありません。<br>装備を整えて再挑戦しましょう。'}</div>`}</div></section>
      </div>
      <div class="mu-rfoot"><div class="mu-notes" data-r="unlock"></div><button class="mu-btn" data-act="back" ${lines.length ? 'disabled' : ''}>拠点へ戻る</button></div>`;
    this.root.hidden = false;
    const $ = (k) => this.root.querySelector(`[data-r="${k}"]`);
    const grid = $('grid');
    // Build all reward rows now (hidden), reveal one by one.
    this.items = lines.map((l) => {
      const it = ITEMS[l.id];
      const el = document.createElement('div');
      el.className = `mu-ritem${it.rarity >= 5 ? ' rare' : ''}`;
      el.innerHTML = `<span class="mu-frame" style="--rc:${RARITY_COLORS[it.rarity]}">${icon(it.icon, it.color, 28)}</span><span class="nm">${esc(it.name)}<span class="src">${SRC[l.src] || ''}</span></span><span class="n">×${l.n}</span>`;
      grid.appendChild(el);
      return el;
    });
    this.bonusHtml = bonuses.map((b) => `<div class="mu-bonus">${icon(b.key === 'head' ? 'horn' : 'tail', '#ffd27a', 18)}${b.label}ボーナス</div>`).join('');
    this.unlockHtml = (d.firstClear ? '<div class="mu-newq">★ 初クリア！</div>' : '') +
      (d.newlyUnlocked || []).map((id) => `<div class="mu-newq">新クエスト「${esc(getQuest(id)?.name || id)}」解放</div>`).join('');
    this.money = rewards?.money || 0;
    this.animating = true;
    const step = 230;
    const t0 = 450;
    this._later(() => { $('bonus').innerHTML = this.bonusHtml; }, 300);
    this._countMoney($('money'), this.money, t0, 700);
    this.items.forEach((el, i) => this._later(() => { el.classList.add('in'); grid.scrollTop = grid.scrollHeight; this._sound(ITEMS[lines[i].id].rarity >= 5 ? 'rare' : 'item'); }, t0 + 300 + i * step));
    this._later(() => this._finish(), t0 + 300 + this.items.length * step + 150);
  }

  _countMoney(el, target, delay, dur) {
    const start = performance.now() + delay;
    const tick = () => {
      if (!this.animating) return;
      const k = Math.min(1, Math.max(0, (performance.now() - start) / dur));
      el.textContent = `${fmtNum(target * k)} ${CURRENCY.unit}`;
      if (k < 1) this._raf = requestAnimationFrame(tick);
    };
    el.textContent = `0 ${CURRENCY.unit}`;
    this._raf = requestAnimationFrame(tick);
  }

  _later(fn, ms) { this.timers.push(setTimeout(fn, ms)); }
  _clear() { for (const t of this.timers) clearTimeout(t); this.timers = []; cancelAnimationFrame(this._raf); }

  /** Reveal everything immediately. */
  skip() { this._finish(); }

  _finish() {
    if (!this.animating) return;
    this._clear();
    this.animating = false;
    const $ = (k) => this.root.querySelector(`[data-r="${k}"]`);
    for (const el of this.items) el.classList.add('in');
    $('money').textContent = `${fmtNum(this.money)} ${CURRENCY.unit}`;
    $('bonus').innerHTML = this.bonusHtml;
    $('unlock').innerHTML = this.unlockHtml;
    $('skip').textContent = '';
    const b = this.root.querySelector('[data-act="back"]');
    b.disabled = false;
    b.classList.add('mu-tap');
  }

  hide() { this._clear(); this.animating = false; this.root.hidden = true; }
}

// ---------------------------------------------------------------- title
const BG = `<svg class="bg" viewBox="0 0 800 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
<path d="M0 300 L90 230 L150 260 L240 180 L320 250 L400 200 L470 240 L560 170 L640 235 L720 205 L800 250 V400 H0Z" fill="#1d1a15"/>
<path d="M0 340 L120 290 L200 320 L300 280 L380 310 L470 275 L560 315 L660 285 L800 320 V400 H0Z" fill="#141210"/>
<g transform="translate(560 92) scale(.9)" fill="#0d0c0a" opacity=".85">
<path d="M0 30 C20 22 40 20 58 24 L64 18 L70 24 C90 22 110 26 124 34 C104 34 88 36 72 42 L80 60 L66 46 L58 62 L56 44 C40 40 20 36 0 30Z"/>
<path d="M58 26 C40 0 10 -20 -40 -26 C-20 -14 -6 -2 4 10 C-10 4 -26 2 -44 4 C-24 10 -8 18 4 26 C20 24 40 24 58 26Z"/>
<path d="M70 26 C90 4 120 -12 166 -18 C146 -6 134 6 126 16 C140 12 156 12 172 14 C152 20 136 26 124 32 C106 28 88 26 70 26Z"/>
<path d="M124 34 C140 36 156 42 176 54 C158 50 144 46 128 42Z"/></g>
</svg>`;

export class TitleUI {
  constructor(root, opts = {}) {
    ensureStyle();
    this.root = root;
    this.opts = opts;
    root.classList.add('mu-root', 'mu-titlescr');
    root.hidden = true;
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const a = b.dataset.act;
      try { this.opts.onSound?.('tap'); } catch { /* ignore */ }
      if (a === 'install') this.opts.onInstall?.();
      else if (a === 'continue') this.opts.onStart?.({ continue: true });
      else if (a === 'new') { if (this._hasSave()) { this.confirming = true; this.render(); } else this.opts.onStart?.({ continue: false }); }
      else if (a === 'new-yes') { this.confirming = false; this.opts.onStart?.({ continue: false }); }
      else if (a === 'new-no') { this.confirming = false; this.render(); }
    });
  }

  _hasSave() { try { return typeof this.opts.hasSave === 'function' ? !!this.opts.hasSave() : !!this.opts.hasSave; } catch { return false; } }

  render() {
    const save = this._hasSave();
    const touch = this.opts.touch ?? (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
    let btns;
    if (this.confirming) {
      btns = `<div style="font-size:13.5px;color:#ffe0b0;line-height:1.5">セーブデータを消去して<br>最初から始めますか？</div>
        <button class="mu-btn danger" data-act="new-yes">はじめから</button><button class="mu-btn ghost" data-act="new-no">やめる</button>`;
    } else if (save) {
      btns = `<button class="mu-btn mu-tap" data-act="continue">つづきから</button><button class="mu-btn ghost" data-act="new">はじめから</button>`;
    } else btns = `<button class="mu-btn mu-tap" data-act="new">はじめる</button>`;
    const hint = touch
      ? `<span><b>左ドラッグ</b>移動</span><span><b>右ドラッグ</b>カメラ</span><span><b>斬・薙</b>攻撃</span><span><b>避</b>回避</span>`
      : `<span><b>WASD</b>移動</span><span><b>マウス</b>カメラ</span><span><b>左/右クリック</b>攻撃</span><span><b>Space</b>回避</span>`;
    this.root.innerHTML = `${BG}<div class="emb">${CREST}</div><h1>HUNT</h1><div class="sub">錆竜狩猟記</div>
      <div class="mu-tbtns">${btns}</div>${this.confirming ? '' : `<div class="mu-hint">${hint}</div>`}${this.opts.onInstall ? '<button type="button" class="mu-install" data-act="install">全画面で遊ぶ方法</button>' : ''}<div class="mu-ver">PROTOTYPE · ${esc(MONSTER.title)}</div>`;
  }

  show() { this.confirming = false; this.render(); this.root.hidden = false; }
  hide() { this.root.hidden = true; }
}
