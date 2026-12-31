// InstallGuide: how to add the game to the home screen (= full screen without browser bars).
//   const guide = new InstallGuide({ onSound? });
//   guide.available        → phone/tablet browser, not already opened from the home screen
//   guide.showFirstTime()  → opens once per browser;  guide.show() → opens any time
import { ensureStyle, CREST } from './style.js';

const SEEN_KEY = 'hunt.installGuide.seen';

function detect() {
  const ua = navigator.userAgent;
  // iPadOS Safari reports itself as a Mac
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const inApp = /\bLine\/|FBAN|FBAV|Instagram|Twitter|MicroMessenger|; wv\)/.test(ua);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  return { ios, android, inApp, installed };
}

const svg = (body) => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON = {
  share: svg('<path d="M11 13H8v14h16V13h-3M16 19V4M11.5 8.5 16 4l4.5 4.5"/>'),
  add: svg('<rect x="6" y="6" width="20" height="20" rx="5"/><path d="M16 11.5v9M11.5 16h9"/>'),
  menu: svg('<path d="M16 8v.01M16 16v.01M16 24v.01" stroke-width="4"/>'),
  open: svg('<path d="M14 8H7v17h17v-7M18 6h8v8M26 6 15 17"/>'),
  app: CREST.replaceAll('mu-g', 'ig-g'), // own gradient id: the title's copy may be hidden
};

function steps(env) {
  if (env.inApp) return [
    ['menu', 'このアプリのメニューを開く', '「…」や「︙」、共有ボタンなど'],
    ['open', `「${env.ios ? 'Safari' : 'ブラウザ'}で開く」を選ぶ`, '「ブラウザで開く」「外部ブラウザ」などの場合も'],
    ['add', '開いたページで続ける', 'ホーム画面に追加する手順が表示されます'],
  ];
  if (env.ios) return [
    ['share', '共有ボタンを押す', '見当たらないときは「…」の中にあります'],
    ['add', '「ホーム画面に追加」を選び「追加」', '見当たらないときは下へスクロールするか「もっと見る」'],
    ['app', 'ホーム画面の「HUNT」から開く', '上のバーがない全画面で遊べます'],
  ];
  return [
    ['menu', 'ブラウザのメニューを開く', '画面の端にある「︙」など'],
    ['add', '「ホーム画面に追加」を選ぶ', '「アプリをインストール」と表示される場合も'],
    ['app', 'ホーム画面の「HUNT」から開く', '上のバーがない全画面で遊べます'],
  ];
}

const CSS = `
#install-guide { z-index: 60; display: flex; overflow-y: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y;
  padding: calc(12px + env(safe-area-inset-top,0px)) calc(18px + var(--sr)) calc(12px + var(--sb)) calc(18px + var(--sl)); }
#install-guide[hidden] { display: none; }
.ig-in { margin: auto; width: 100%; max-width: 760px; display: flex; flex-direction: column; gap: 12px; text-align: center; }
.ig-in h2 { margin: 0; font: 700 21px/1.35 var(--mincho); letter-spacing: .06em; color: #f8e6c0; }
.ig-in h2, .ig-in p, .ig-steps b, .ig-steps small { text-wrap: balance; word-break: auto-phrase; }
.ig-in p { margin: 0; font-size: 13px; color: var(--ink2); }
.ig-steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.ig-steps li { position: relative; padding: 12px 10px; display: flex; flex-direction: column; align-items: center; gap: 6px; background: var(--pane); border: 1px solid rgba(231,176,74,.32); border-radius: 3px; }
.ig-n { position: absolute; left: 8px; top: 6px; font: 700 17px var(--mincho); color: var(--gold2); }
.ig-ic { width: 40px; height: 40px; flex: none; color: var(--gold2); } .ig-ic svg { width: 100%; height: 100%; display: block; }
.ig-steps b { display: block; font-size: 14px; line-height: 1.4; } .ig-steps small { display: block; margin-top: 2px; font-size: 12px; line-height: 1.4; color: var(--ink2); }
.ig-btns { display: flex; gap: 10px; justify-content: center; } .ig-btns .mu-btn { flex: 0 1 280px; letter-spacing: .08em; font-size: 16px; padding: 0 12px; }
@media (orientation: portrait) {
  .ig-in { max-width: 420px; gap: 16px; }
  .ig-steps { grid-template-columns: 1fr; }
  .ig-steps li { flex-direction: row; text-align: left; gap: 14px; padding: 12px 12px 12px 34px; }
  .ig-n { left: 12px; top: 50%; transform: translateY(-50%); }
  .ig-btns { flex-direction: column; } .ig-btns .mu-btn { flex: none; }
}
@media (max-height: 360px) { .ig-in { gap: 8px; } .ig-in h2 { font-size: 18px; } .ig-steps li { padding: 8px; gap: 4px; } .ig-ic { width: 32px; height: 32px; } .ig-btns .mu-btn { min-height: 44px; } }
`;

export class InstallGuide {
  constructor(opts = {}) {
    this.opts = opts;
    this.env = detect();
    this.prompt = null; // Android Chrome: native install dialog
    addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); this.prompt = e; if (this.root && !this.root.hidden) this.render(); });
    addEventListener('appinstalled', () => { this.prompt = null; this.hide(); });
  }

  get available() { return (this.env.ios || this.env.android) && !this.env.installed; }

  showFirstTime() {
    if (!this.available) return;
    try { if (localStorage.getItem(SEEN_KEY)) return; } catch { /* storage blocked: just show it */ }
    this.show();
  }

  show() {
    if (!this.root) this.build();
    this.render();
    this.root.hidden = false;
    this.root.scrollTop = 0;
  }

  hide() {
    if (this.root) this.root.hidden = true;
    try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
  }

  build() {
    ensureStyle();
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    const root = this.root = document.createElement('div');
    root.id = 'install-guide';
    root.className = 'mu-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'ig-title');
    root.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-ig]')?.dataset.ig;
      if (!act) return;
      try { this.opts.onSound?.('tap'); } catch { /* ignore */ }
      if (act === 'close') { this.hide(); return; }
      const p = this.prompt;
      this.prompt = null; // can only be used once
      try { await p?.prompt(); } catch { /* fall back to the written steps */ }
      this.render();
    });
    document.body.append(root);
  }

  render() {
    const inApp = this.env.inApp;
    const list = steps(this.env).map(([ic, t, d], i) => `<li><span class="ig-n">${i + 1}</span><span class="ig-ic">${ICON[ic]}</span><div><b>${t}</b><small>${d}</small></div></li>`).join('');
    this.root.innerHTML = `<div class="ig-in"><h2 id="ig-title">${inApp ? '全画面で遊ぶには、ブラウザで開いてください' : 'ホーム画面に追加すると全画面で遊べます'}</h2>
      <ol class="ig-steps">${list}</ol>
      <p>今のセーブデータは引き継がれないことがあります。追加してから始めるのがおすすめです。</p>
      <div class="ig-btns">${this.prompt ? '<button type="button" class="mu-btn" data-ig="install">ホーム画面に追加</button>' : ''}<button type="button" class="mu-btn ghost" data-ig="close">このまま遊ぶ</button></div></div>`;
  }
}
