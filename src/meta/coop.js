// CoopUI: make a room / enter a room code, shown over the camp.
//   const ui = new CoopUI(rootEl, { onHost(), onJoin(code), onCancel(), onSound? });
//   ui.show(code?);  ui.status(status, detail);  ui.hide();
// The code is typed on the screen's own keys: the phone keyboard would cover a landscape game.
import { ensureStyle, esc } from './style.js';

const ERRORS = {
  load: '通信の準備ができませんでした。電波の良い場所で、もう一度お試しください。',
  server: '接続を仲介するサーバーにつながりませんでした。少し待ってから、もう一度お試しください。',
  noroom: '部屋が見つかりません。合言葉と、相手がゲームの画面を開いたままにしているかを確認してください。',
  full: 'この部屋はもう2人そろっています。',
  timeout: '相手につながりませんでした。2人とも同じWi-Fiにするか、別の回線でお試しください。',
  nat: '今の回線の組み合わせではつながりませんでした。2人とも同じWi-Fiにするか、別の回線でお試しください。',
  version: 'ゲームの版が違います。2人ともページを再読み込みしてから、もう一度お試しください。',
  browser: 'このブラウザではマルチプレイを使えません。SafariやChromeで開いてください。',
};

const CSS = `
#meta-coop { z-index: 25; display: flex; flex-direction: column; gap: 8px; overflow-y: auto;
  padding: calc(8px + var(--st)) calc(16px + var(--sr)) calc(8px + var(--sb)) calc(16px + var(--sl)); }
#meta-coop[hidden] { display: none; }
.co-top { display: flex; align-items: center; gap: 12px; flex: none; }
.co-top h2 { margin: 0; font: 700 19px var(--mincho); letter-spacing: .12em; color: #f8e6c0; } .co-top span { font-size: 12px; color: var(--ink2); }
.co-top .mu-btn { margin-left: auto; min-height: 44px; font-size: 14px; letter-spacing: .08em; padding: 0 16px; }
.co-main { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; width: 100%; max-width: 860px; margin: 0 auto; align-content: center; }
.co-main.one { grid-template-columns: minmax(0, 520px); justify-content: center; }
.co-card { padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; justify-content: center; text-align: center; }
.co-card h3 { margin: 0; font: 700 16px var(--mincho); letter-spacing: .1em; color: var(--gold2); } .co-card p { margin: 0; font-size: 13px; color: var(--ink2); text-wrap: balance; }
.co-card .mu-btn { font-size: 16px; letter-spacing: .1em; } .co-row { display: flex; gap: 10px; } .co-row .mu-btn { flex: 1; padding: 0 8px; }
.co-code { font: 700 30px/1.15 var(--mincho); letter-spacing: .35em; padding-left: .35em; color: #ffe9bd; } .co-code i { font-style: normal; color: var(--ink3); } .co-code.big { font-size: 52px; }
.co-pad { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; } .co-pad button { min-height: 44px; border: 1px solid rgba(244,234,216,.28); border-radius: 3px; background: rgba(0,0,0,.28); font-size: 18px; } .co-pad button:active { background: rgba(231,176,74,.3); }
.co-wait { display: inline-block; width: 9px; height: 9px; margin-right: 8px; border-radius: 50%; background: var(--gold2); animation: co-blink 1.2s ease-in-out infinite; } @keyframes co-blink { 50% { opacity: .2; } }
@media (max-height: 360px) { .co-card { gap: 7px; padding: 8px 14px; } .co-code { font-size: 26px; } .co-code.big { font-size: 44px; } }
`;

export class CoopUI {
  constructor(root, opts = {}) {
    ensureStyle();
    const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
    this.root = root; this.opts = opts; this.mode = 'menu'; this.code = ''; this.detail = '';
    root.classList.add('mu-root'); root.hidden = true;
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-co]'); if (b && !b.disabled) this._act(b.dataset.co, b.dataset.n); });
    addEventListener('keydown', (e) => {
      if (root.hidden || this.mode !== 'menu') return;
      if (/^\d$/.test(e.key)) this._act('digit', e.key);
      else if (e.key === 'Backspace') this._act('del');
      else if (e.key === 'Enter' && this.code.length === 4) { e.preventDefault(); this._act('join'); }
    });
  }
  show(code) { this.mode = 'menu'; this.code = /^\d{4}$/.test(code || '') ? code : ''; this.root.hidden = false; this.render(); }
  hide() { this.root.hidden = true; }

  status(s, d = '') {
    if (s === 'ready') return;
    this.mode = s; this.detail = d; this.render();
  }

  _act(a, n) {
    try { this.opts.onSound?.('tap'); } catch { /* ignore */ }
    if (a === 'digit' && this.code.length < 4) this.code += n;
    else if (a === 'del') this.code = this.code.slice(0, -1);
    else if (a === 'host') { this.opts.onHost?.(); return; }
    else if (a === 'join') { if (this.code.length === 4) this.opts.onJoin?.(this.code); return; }
    else if (a === 'share') { this._share(); return; }
    else if (a === 'cancel') { this.opts.onCancel?.(); this.mode = 'menu'; }
    else if (a === 'back') { this.opts.onCancel?.(); this.hide(); return; }
    this.render();
  }

  async _share() {
    const url = `${location.origin}${location.pathname}?room=${this.detail}`;
    const text = `HUNTのマルチプレイ、合言葉は ${this.detail}`;
    try {
      if (navigator.share) { await navigator.share({ text, url }); return; }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      const b = this.root.querySelector('[data-co="share"]'); if (b) b.textContent = 'コピーしました';
    } catch { /* cancelled */ }
  }

  render() {
    const m = this.mode;
    const dots = [0, 1, 2, 3].map((i) => (this.code[i] ? esc(this.code[i]) : '<i>・</i>')).join('');
    let main;
    if (m === 'menu') {
      main = `<div class="co-main"><section class="mu-panel co-card"><h3>部屋を作る</h3><p>4桁の合言葉が出ます。相手に伝えてください。</p><button type="button" class="mu-btn" data-co="host">部屋を作る</button><p>回線の情報（IPアドレス）が相手の端末に伝わります。知り合いとだけ遊んでください。</p></section>
        <section class="mu-panel co-card"><h3>合言葉で入る</h3><div class="co-code" aria-live="polite">${dots}</div>
        <div class="co-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => `<button type="button" data-co="digit" data-n="${n}">${n}</button>`).join('')}</div>
        <div class="co-row"><button type="button" class="mu-btn ghost" data-co="del">消す</button><button type="button" class="mu-btn" data-co="join" ${this.code.length === 4 ? '' : 'disabled'}>入る</button></div></section></div>`;
    } else if (m === 'waiting') {
      main = `<div class="co-main one"><section class="mu-panel co-card"><h3>合言葉</h3><div class="co-code big">${esc(this.detail)}</div><p><span class="co-wait"></span>相手を待っています。この画面を開いたままにしてください。</p>
        <div class="co-row"><button type="button" class="mu-btn ghost" data-co="cancel">やめる</button><button type="button" class="mu-btn" data-co="share">合言葉を送る</button></div></section></div>`;
    } else if (m === 'error') {
      main = `<div class="co-main one"><section class="mu-panel co-card"><h3>つながりませんでした</h3><p>${ERRORS[this.detail] || ERRORS.server}</p><button type="button" class="mu-btn" data-co="cancel">もどる</button></section></div>`;
    } else {
      main = `<div class="co-main one"><section class="mu-panel co-card"><h3>${m === 'joining' ? '相手につないでいます' : '部屋を用意しています'}</h3><p><span class="co-wait"></span>少しお待ちください</p><button type="button" class="mu-btn ghost" data-co="cancel">やめる</button></section></div>`;
    }
    this.root.innerHTML = `<div class="co-top"><h2>マルチプレイ</h2><span>試作版：2人で手合わせができます。装備の強さは同じ条件になります。</span><button type="button" class="mu-btn ghost" data-co="back">拠点へ</button></div>${main}`;
  }
}
