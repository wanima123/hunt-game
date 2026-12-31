// Shared CSS for the meta UIs (title / camp / result). Injected once.
const CSS = `
.mu-root { --ink:#f4ead8; --ink2:rgba(244,234,216,.68); --ink3:rgba(244,234,216,.45); --gold:#e7b04a; --gold2:#ffd27a; --red:#e0664f; --green:#7fd38a;
  --pane: linear-gradient(180deg, rgba(34,31,25,.94), rgba(19,18,15,.96));
  --mincho: 'Hiragino Mincho ProN','Yu Mincho','YuMincho','Noto Serif JP',serif;
  --sans: 'Hiragino Sans','Yu Gothic','YuGothic',system-ui,sans-serif;
  --sl: env(safe-area-inset-left,0px); --sr: env(safe-area-inset-right,0px); --st: env(safe-area-inset-top,0px); --sb: env(safe-area-inset-bottom,0px);
  position: fixed; inset: 0; z-index: 20; color: var(--ink); font: 14px/1.45 var(--sans); overflow: hidden;
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  background:
    radial-gradient(ellipse 80% 60% at 70% 0%, rgba(231,150,74,.16), transparent 60%),
    radial-gradient(ellipse 60% 70% at 0% 100%, rgba(90,110,70,.18), transparent 60%),
    repeating-linear-gradient(115deg, rgba(255,255,255,.012) 0 2px, transparent 2px 7px),
    linear-gradient(180deg, #23211b, #12120f);
  opacity: 1; transition: opacity .25s;
}
.mu-root[hidden] { display: none; }
.mu-root.mu-fade { opacity: 0; }
.mu-root *, .mu-root *::before, .mu-root *::after { box-sizing: border-box; }
.mu-root button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.mu-ico { display: block; flex: none; filter: drop-shadow(0 1px 1px rgba(0,0,0,.6)); }
.mu-stars { display: inline-flex; gap: 1px; vertical-align: -1px; }
.mu-star { font-style: normal; color: rgba(244,234,216,.32); font-size: 1em; line-height: 1; }
.mu-star.on { color: #ffcf5a; text-shadow: 0 0 6px rgba(255,190,90,.6), 0 1px 1px #000; }
.mu-m { font-family: var(--mincho); font-weight: 700; }

/* ---------- framed panel ---------- */
.mu-panel { position: relative; background: var(--pane); border: 1px solid rgba(231,176,74,.32); border-radius: 3px;
  box-shadow: 0 6px 24px rgba(0,0,0,.45), inset 0 0 0 1px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,240,200,.06); min-height: 0; }
.mu-panel::after { content: ''; position: absolute; inset: -1px; pointer-events: none; z-index: 2;
  --c: var(--gold); background:
   linear-gradient(var(--c),var(--c)) left top/12px 2px no-repeat, linear-gradient(var(--c),var(--c)) left top/2px 12px no-repeat,
   linear-gradient(var(--c),var(--c)) right top/12px 2px no-repeat, linear-gradient(var(--c),var(--c)) right top/2px 12px no-repeat,
   linear-gradient(var(--c),var(--c)) left bottom/12px 2px no-repeat, linear-gradient(var(--c),var(--c)) left bottom/2px 12px no-repeat,
   linear-gradient(var(--c),var(--c)) right bottom/12px 2px no-repeat, linear-gradient(var(--c),var(--c)) right bottom/2px 12px no-repeat; }
@media (max-height: 430px) { .mu-root { --st: 0px; } } /* landscape phones: host viewer's large top inset would push the UI down */
.mu-scroll { overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; scrollbar-width: thin; scrollbar-color: rgba(231,176,74,.45) transparent; touch-action: pan-y; }
.mu-scroll::-webkit-scrollbar { width: 5px; } .mu-scroll::-webkit-scrollbar-thumb { background: rgba(231,176,74,.4); border-radius: 3px; }

/* ---------- buttons ---------- */
.mu-btn { position: relative; min-height: 50px; padding: 0 22px; border: 1px solid rgba(255,210,122,.75); border-radius: 3px;
  background: linear-gradient(180deg, #6a4a1e, #3a2810 55%, #2a1c0b); color: #ffe9bd; font-family: var(--mincho); font-weight: 700; font-size: 18px; letter-spacing: .22em;
  box-shadow: 0 3px 10px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,230,170,.35), inset 0 0 0 2px rgba(0,0,0,.35); text-shadow: 0 1px 2px #000;
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; transition: transform .08s, filter .12s; }
.mu-btn:active:not(:disabled) { transform: scale(.97); filter: brightness(1.2); }
.mu-btn:disabled { cursor: default; border-color: rgba(244,234,216,.2); background: linear-gradient(180deg, #34312b, #23211d); color: rgba(244,234,216,.38); box-shadow: inset 0 0 0 2px rgba(0,0,0,.3); text-shadow: none; }
.mu-btn.ghost { background: rgba(0,0,0,.28); border-color: rgba(244,234,216,.32); color: var(--ink); font-size: 16px; }
.mu-btn.danger { border-color: rgba(240,120,100,.7); background: linear-gradient(180deg, #6a2a1e, #3a150e); }
.mu-btn small { font: 500 12px var(--sans); letter-spacing: .04em; opacity: .75; }
@media (hover: hover) { .mu-btn:hover:not(:disabled) { filter: brightness(1.15); } .mu-row:hover { background-color: rgba(255,240,200,.06); } .mu-tab:hover { color: var(--ink); } }

/* ---------- camp layout ---------- */
.mu-camp { display: grid; grid-template-columns: 78px 1fr; grid-template-rows: 46px 1fr; gap: 8px;
  padding: calc(8px + var(--st)) calc(10px + var(--sr)) calc(8px + var(--sb)) calc(10px + var(--sl)); }
.mu-camp > * { min-width: 0; min-height: 0; }
.mu-top { grid-column: 1 / 3; display: flex; align-items: center; gap: 12px; padding: 0 4px; }
.mu-crest { width: 40px; height: 40px; flex: none; }
.mu-crest svg, .mu-titlescr .emb svg { width: 100%; height: 100%; display: block; }
.mu-title { display: flex; flex-direction: column; line-height: 1.15; }
.mu-title b { font: 700 19px var(--mincho); letter-spacing: .2em; text-shadow: 0 2px 6px rgba(0,0,0,.8); }
.mu-title span { font-size: 12px; color: var(--ink3); letter-spacing: .12em; }
.mu-top .sp { flex: 1; }
.mu-coop { flex: none; min-height: 40px; padding: 0 12px; border: 1px solid rgba(127,211,234,.55); border-radius: 3px; background: rgba(24,58,68,.6); color: #d6f3fb !important; font-size: 13px !important; white-space: nowrap; } .mu-coop small { margin-left: 6px; font-size: 11px; opacity: .75; }
.mu-title { white-space: nowrap; } @media (max-width: 760px) { .mu-top .mu-title { display: none; } }
.mu-chip { display: flex; align-items: center; gap: 6px; height: 36px; padding: 0 12px 0 8px; border-radius: 18px; background: rgba(0,0,0,.4); border: 1px solid rgba(244,234,216,.16); font-size: 13px; white-space: nowrap; }
.mu-chip b { font-size: 15px; color: var(--gold2); font-variant-numeric: tabular-nums; }
.mu-chip .lbl { color: var(--ink3); font-size: 12px; }
.mu-warn { color: #ffb08a; font-size: 12px; }

.mu-tabs { display: flex; flex-direction: column; gap: 6px; }
.mu-tab { position: relative; flex: 1; max-height: 86px; min-height: 52px; border: 1px solid rgba(244,234,216,.14); border-radius: 3px; background: linear-gradient(180deg, rgba(40,37,30,.85), rgba(22,21,17,.9));
  color: var(--ink2); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 0; transition: color .15s, background .15s; }
.mu-tab .k { font: 700 24px/1 var(--mincho); }
.mu-tab .l { font-size: 11.5px; letter-spacing: .06em; }
.mu-tab.on { color: #ffe3a8; border-color: rgba(255,210,122,.7); background: linear-gradient(90deg, rgba(231,176,74,.32), rgba(60,44,20,.9) 70%); box-shadow: inset 3px 0 0 var(--gold2), 0 0 14px rgba(231,176,74,.18); }
.mu-tab.on .k { text-shadow: 0 0 10px rgba(255,190,90,.6); }
.mu-badge { position: absolute; top: 5px; right: 6px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #c0502f; color: #fff; font: 700 11px/18px var(--sans); }

.mu-body { display: flex; gap: 8px; min-height: 0; }
.mu-list { flex: 1.08 1 0; display: flex; flex-direction: column; min-width: 0; }
.mu-detail { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; }
.mu-head { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-bottom: 1px solid rgba(231,176,74,.2); flex: none;
  background: linear-gradient(180deg, rgba(231,176,74,.1), transparent); }
.mu-head h2 { margin: 0; font: 700 16px var(--mincho); letter-spacing: .18em; color: #f6dfb0; white-space: nowrap; }
.mu-head .sp { flex: 1; }
.mu-cue { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.mu-cue > .mu-scroll { flex: 1; min-height: 0; }
.mu-cue::before, .mu-cue::after { content: ''; position: absolute; left: 0; right: 6px; pointer-events: none; opacity: 0; transition: opacity .2s; z-index: 1; }
.mu-cue::before { top: 0; height: 18px; background: linear-gradient(rgba(10,9,7,.85), transparent); }
.mu-cue::after { bottom: 0; height: 34px; background: linear-gradient(transparent, rgba(14,13,10,.96) 80%); }
.mu-cue.less::before, .mu-cue.more::after { opacity: 1; }
.mu-cue.more::after { content: '▼ スクロール'; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 3px; font-size: 11px; letter-spacing: .15em; color: rgba(255,210,122,.9); text-shadow: 0 1px 2px #000; animation: mu-bob 1.6s ease-in-out infinite; }
@keyframes mu-bob { 50% { padding-bottom: 6px; } }
.mu-items { flex: 1; padding: 6px; display: flex; flex-direction: column; gap: 5px; }
.mu-seg { display: flex; gap: 4px; }
.mu-head.has-seg { height: 54px; padding-right: 6px; }
.mu-seg button { height: 44px; min-width: 56px; padding: 0 12px; border-radius: 22px; border: 1px solid rgba(244,234,216,.2); background: rgba(0,0,0,.3); color: var(--ink2); font-size: 13px; }
.mu-seg button.on { background: rgba(231,176,74,.28); border-color: var(--gold); color: #ffe6b0; }


.mu-row { position: relative; display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 6px 10px; text-align: left; width: 100%;
  border: 1px solid rgba(244,234,216,.1); border-radius: 3px; background: rgba(255,255,255,.025); transition: background-color .12s, border-color .12s; flex: none; }
.mu-row.on { border-color: rgba(255,210,122,.75); background: linear-gradient(90deg, rgba(231,176,74,.2), rgba(231,176,74,.04)); box-shadow: inset 3px 0 0 var(--gold2); }
.mu-row.dim { opacity: .55; }
.mu-row .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mu-row .nm { font-size: 15px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mu-row .sub { font-size: 12.5px; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mu-row .rt { flex: none; text-align: right; font-size: 12.5px; color: var(--ink2); display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
.mu-frame { flex: none; width: 42px; height: 42px; border-radius: 4px; display: flex; align-items: center; justify-content: center;
  background: radial-gradient(circle at 50% 35%, rgba(255,255,255,.1), rgba(0,0,0,.35)); border: 1px solid var(--rc, rgba(244,234,216,.25)); box-shadow: inset 0 0 8px rgba(0,0,0,.6); }
.mu-tag { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 11.5px; line-height: 17px; background: rgba(244,234,216,.1); color: var(--ink2); white-space: nowrap; }
.mu-tag.gold { background: rgba(231,176,74,.25); color: #ffe0a0; } .mu-tag.green { background: rgba(110,190,110,.22); color: #b8f0b8; } .mu-tag.red { background: rgba(220,100,80,.22); color: #ffc0b0; }
.mu-tier { font: 700 12px var(--mincho); color: var(--ink3); letter-spacing: .1em; }
.mu-tree { position: absolute; left: 30px; top: -6px; width: 2px; height: 6px; background: rgba(231,176,74,.4); }

.mu-dbody { flex: 1; padding: 10px 12px; display: flex; flex-direction: column; gap: 10px; }
.mu-dtitle { display: flex; align-items: center; gap: 10px; }
.mu-dtitle .mu-frame { width: 52px; height: 52px; }
.mu-dtitle h3 { margin: 0; font: 700 18px/1.25 var(--mincho); letter-spacing: .08em; }
.mu-dtitle .sub { font-size: 12.5px; color: var(--ink2); }
.mu-desc { margin: 0; font-size: 13.5px; color: var(--ink2); line-height: 1.6; }
.mu-sec { font: 700 12.5px var(--mincho); color: var(--gold); letter-spacing: .2em; display: flex; align-items: center; gap: 8px; margin-top: 2px; }
.mu-sec::after { content: ''; flex: 1; height: 1px; background: linear-gradient(90deg, rgba(231,176,74,.45), transparent); }
.mu-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.mu-stat { min-width: 0; background: rgba(0,0,0,.28); border: 1px solid rgba(244,234,216,.1); border-radius: 3px; padding: 4px 8px; display: flex; flex-direction: column; }
.mu-stat .k { font-size: 11.5px; color: var(--ink3); letter-spacing: .1em; }
.mu-stat .v { font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 4px; }
.mu-stat .d { font-size: 12px; font-weight: 700; white-space: nowrap; }
.mu-cmpnote { font-size: 12.5px; color: var(--ink3); line-height: 1.5; margin-top: -4px; }
.mu-typechg { display: inline-block; padding: 0 7px; margin-right: 4px; border-radius: 9px; background: rgba(110,160,230,.2); color: #bcd6ff; font-weight: 600; }
.mu-up { color: var(--green); } .mu-down { color: var(--red); }
.mu-req { display: flex; flex-direction: column; gap: 4px; }
.mu-req .r { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 2px 8px 2px 4px; background: rgba(0,0,0,.22); border-radius: 3px; font-size: 13.5px; }
.mu-req .r .n { flex: 1; } .mu-req .r .c { font-variant-numeric: tabular-nums; font-weight: 700; }
.mu-req .r.short .c { color: var(--red); } .mu-req .r.ok .c { color: var(--green); }
.mu-req .r .c small { color: var(--ink3); font-weight: 400; }
.mu-foot { flex: none; padding: 8px 10px; border-top: 1px solid rgba(231,176,74,.18); display: flex; gap: 8px; align-items: center; background: rgba(0,0,0,.2); min-height: 66px; }
.mu-foot .mu-btn { flex: 1; }
.mu-foot .note { flex: 1; font-size: 13px; color: var(--ink2); }
.mu-confirm { flex: 1; display: flex; gap: 8px; align-items: center; animation: mu-pop .18s ease-out; }
.mu-confirm .q { font: 700 14px/1.3 var(--mincho); color: #ffe6b0; flex: 0 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mu-confirm .mu-btn { flex: 1; min-width: 0; padding: 0 6px; letter-spacing: .06em; font-size: 16px; white-space: nowrap; }
.mu-dtitle > div { min-width: 0; } .mu-dtitle .sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@keyframes mu-pop { from { transform: scale(.94); opacity: 0; } }
.mu-toast { position: absolute; left: 50%; top: 18%; transform: translate(-50%, 0); z-index: 30; padding: 12px 26px; pointer-events: none;
  background: linear-gradient(180deg, rgba(60,42,18,.96), rgba(28,20,10,.96)); border: 1px solid var(--gold2); border-radius: 3px; box-shadow: 0 8px 30px rgba(0,0,0,.6), 0 0 30px rgba(231,176,74,.25);
  display: flex; align-items: center; gap: 12px; font: 700 17px var(--mincho); letter-spacing: .12em; color: #ffe6b0; animation: mu-toast 1.8s ease-out forwards; white-space: nowrap; }
@keyframes mu-toast { 0% { opacity: 0; transform: translate(-50%, 10px) scale(.9); } 12% { opacity: 1; transform: translate(-50%, 0) scale(1); } 80% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -8px); } }
.mu-empty { padding: 24px 12px; text-align: center; color: var(--ink3); font-size: 13px; }
.mu-icons { display: flex; flex-wrap: wrap; gap: 5px; }
.mu-icons .mu-frame { width: 38px; height: 38px; }
.mu-kv { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; font-size: 13.5px; }
.mu-kv dt { color: var(--ink3); } .mu-kv dd { margin: 0; font-weight: 600; }
.mu-qbadge { font: 700 12px var(--sans); color: var(--gold2); }
.mu-lockmsg { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px dashed rgba(244,234,216,.25); border-radius: 3px; font-size: 13px; color: var(--ink2); }

/* item box grid */
.mu-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(66px, 1fr)); gap: 6px; padding: 8px; align-content: start; }
.mu-cell { position: relative; aspect-ratio: 1; min-height: 56px; border-radius: 4px; border: 1px solid var(--rc, rgba(244,234,216,.18)); background: radial-gradient(circle at 50% 35%, rgba(255,255,255,.09), rgba(0,0,0,.4));
  display: flex; align-items: center; justify-content: center; padding: 0; }
.mu-cell.on { outline: 2px solid var(--gold2); outline-offset: 1px; box-shadow: 0 0 12px rgba(231,176,74,.4); }
.mu-cell .cnt { position: absolute; right: 4px; bottom: 2px; font: 700 13px var(--sans); text-shadow: 0 1px 2px #000, 0 0 3px #000; font-variant-numeric: tabular-nums; }
.mu-cell.zero { opacity: .35; }
.mu-items > .mu-grid { padding: 2px; }
.mu-cell .shop { position: absolute; left: 3px; top: 2px; font-size: 10px; color: var(--gold2); }
.mu-cell .camp { position: absolute; left: 3px; bottom: 2px; font-size: 9.5px; padding: 0 3px; border-radius: 3px; background: rgba(110,160,230,.3); color: #cfe0ff; }

/* ---------- result ---------- */
.mu-result { display: flex; flex-direction: column; align-items: center; padding: calc(10px + var(--st)) calc(16px + var(--sr)) calc(10px + var(--sb)) calc(16px + var(--sl)); gap: 8px; }
.mu-result.lose { background: radial-gradient(ellipse at 50% 30%, rgba(80,80,90,.25), transparent 60%), linear-gradient(180deg, #1c1c1d, #0e0e0f); }
.mu-rhead { text-align: center; flex: none; }
.mu-rhead h1 { margin: 0; font: 800 38px/1.1 var(--mincho); letter-spacing: .4em; padding-left: .4em; color: #ffd98a; text-shadow: 0 0 24px rgba(255,170,60,.45), 0 3px 10px #000; animation: mu-stamp .5s cubic-bezier(.2,1.6,.4,1) both; }
.mu-result.lose h1 { color: #cfc8bc; text-shadow: 0 3px 10px #000; }
.mu-rhead .q { font-size: 14px; color: var(--ink); letter-spacing: .12em; margin-top: 4px; display: flex; align-items: center; justify-content: center; gap: 10px; }
.mu-rhead .mu-stars { font-size: 22px; gap: 3px; padding: 2px 8px; border-radius: 14px; background: rgba(0,0,0,.35); }
.mu-rhead .mu-star:not(.on) { color: rgba(244,234,216,.4); }
@keyframes mu-stamp { from { transform: scale(1.6); opacity: 0; letter-spacing: .8em; } }
.mu-rbody { flex: 1; min-height: 0; width: 100%; max-width: 900px; display: flex; gap: 10px; }
.mu-rside { flex: 0 0 34%; display: flex; flex-direction: column; padding: 8px 12px; gap: 6px; }
.mu-rline { display: flex; justify-content: space-between; align-items: baseline; padding: 2px 0; border-bottom: 1px solid rgba(244,234,216,.08); font-size: 14px; }
.mu-rline b { font-size: 17px; font-variant-numeric: tabular-nums; }
.mu-rline.money b { color: var(--gold2); }
.mu-bonus { display: flex; align-items: center; gap: 6px; font-size: 13px; padding: 3px 8px; border-radius: 3px; background: rgba(231,176,74,.14); border: 1px solid rgba(231,176,74,.35); color: #ffe3a8; animation: mu-pop .3s both; }
.mu-rmain { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.mu-rgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; padding: 8px; align-content: start; }
.mu-ritem { display: flex; align-items: center; gap: 8px; padding: 4px 8px 4px 4px; min-height: 48px; border-radius: 3px; background: rgba(0,0,0,.28); border: 1px solid rgba(244,234,216,.1); opacity: 0; transform: translateY(8px) scale(.95); }
.mu-ritem.in { opacity: 1; transform: none; transition: opacity .25s, transform .3s cubic-bezier(.2,1.5,.4,1); }
.mu-ritem .mu-frame { width: 38px; height: 38px; }
.mu-ritem .nm { flex: 1; font-size: 13.5px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mu-ritem .n { font-weight: 700; font-variant-numeric: tabular-nums; }
.mu-ritem .src { font-size: 10.5px; color: var(--gold2); display: block; }
.mu-ritem.rare { border-color: rgba(255,150,80,.7); box-shadow: 0 0 14px rgba(255,120,50,.35); }
.mu-rfoot { flex: none; width: 100%; max-width: 900px; display: grid; grid-template-columns: 1fr auto 1fr; gap: 10px; align-items: center; min-height: 54px; }
.mu-rfoot .mu-btn { min-width: 240px; grid-column: 2; }
.mu-notes { grid-column: 1; grid-row: 1; display: flex; flex-direction: column; gap: 4px; align-items: flex-start; min-width: 0; }
.mu-notes .mu-newq { padding: 3px 8px; font-size: 12.5px; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.mu-skip { font-size: 12px; color: var(--ink3); }
.mu-newq { font-size: 13px; color: #ffe3a8; padding: 6px 10px; border-radius: 3px; border: 1px solid rgba(231,176,74,.5); background: rgba(231,176,74,.12); animation: mu-pop .3s both; }

/* ---------- title ---------- */
.mu-titlescr { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
  padding: calc(10px + var(--st)) calc(16px + var(--sr)) calc(10px + var(--sb)) calc(16px + var(--sl));
  background:
    radial-gradient(ellipse 50% 40% at 50% 38%, rgba(255,140,60,.22), transparent 70%),
    radial-gradient(ellipse 120% 60% at 50% 120%, rgba(0,0,0,.9), transparent 60%),
    linear-gradient(180deg, #2a2219 0%, #1a1712 55%, #0e0d0b 100%); }
.mu-titlescr .bg { position: absolute; inset: 0; pointer-events: none; opacity: .5; }
.mu-titlescr .emb { width: 92px; height: 92px; margin-bottom: -6px; filter: drop-shadow(0 0 18px rgba(255,150,60,.45)); position: relative; }
.mu-titlescr h1 { position: relative; margin: 0; font: 900 64px/1 var(--mincho); letter-spacing: .38em; padding-left: .38em; color: #f8e6c0;
  background: linear-gradient(180deg, #fff3d6 10%, #e7b04a 60%, #9a6420); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 3px 0 rgba(0,0,0,.6)) drop-shadow(0 0 22px rgba(255,160,60,.3)); }
.mu-titlescr .sub { position: relative; margin: 8px 0 18px; font: 700 15px var(--mincho); letter-spacing: .6em; padding-left: .6em; color: rgba(244,234,216,.8); display: flex; align-items: center; gap: 14px; }
.mu-titlescr .sub::before, .mu-titlescr .sub::after { content: ''; width: 46px; height: 1px; background: linear-gradient(90deg, transparent, var(--gold)); }
.mu-titlescr .sub::after { transform: scaleX(-1); }
.mu-tbtns { position: relative; display: flex; flex-direction: column; gap: 10px; width: min(300px, 80vw); }
.mu-tbtns .mu-btn { width: 100%; }
.mu-hint { position: relative; margin-top: 16px; display: flex; gap: 18px; font-size: 12.5px; color: var(--ink2); flex-wrap: wrap; justify-content: center; }
.mu-hint span b { color: var(--gold2); font-weight: 600; margin-right: 4px; }
.mu-ver { position: absolute; right: calc(12px + var(--sr)); bottom: calc(8px + var(--sb)); font-size: 11px; color: var(--ink3); letter-spacing: .1em; }
.mu-tap { animation: mu-pulse 1.8s ease-in-out infinite; }
.mu-install { position: absolute; left: calc(12px + var(--sl)); top: calc(8px + var(--st)); min-height: 44px; padding: 0 14px; border: 1px solid rgba(244,234,216,.32); border-radius: 3px; background: rgba(0,0,0,.28); font-size: 13px !important; }
@keyframes mu-pulse { 50% { box-shadow: 0 3px 10px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,230,170,.35), 0 0 22px rgba(255,190,90,.45); } }

/* ---------- compact phones (short landscape) ---------- */
@media (max-height: 430px) { .mu-ver { top: calc(10px + var(--st)); bottom: auto; } } /* low screens: keep clear of the control hints */
@media (max-height: 360px) {
  .mu-camp { grid-template-rows: 40px 1fr; gap: 6px; }
  .mu-head { height: 36px; } .mu-head.has-seg { height: 50px; }
  .mu-dbody { padding: 8px 10px; gap: 8px; }
  .mu-dtitle .mu-frame { width: 44px; height: 44px; } .mu-dtitle h3 { font-size: 16px; }
  .mu-stat .v { font-size: 16px; } .mu-stat { padding: 3px 6px; }
  .mu-foot { min-height: 60px; padding: 6px 8px; } .mu-btn { min-height: 48px; }
  .mu-rhead .mu-stars { font-size: 18px; }
  .mu-row { min-height: 52px; }
  .mu-titlescr h1 { font-size: 50px; } .mu-titlescr .emb { width: 70px; height: 70px; } .mu-titlescr .sub { margin: 4px 0 10px; }
  .mu-rhead h1 { font-size: 30px; }
}
/* ---------- desktop / tablets: roomier ---------- */
@media (min-height: 560px) and (min-width: 900px) {
  .mu-root { font-size: 15px; }
  .mu-camp { grid-template-columns: 96px 1fr; grid-template-rows: 58px 1fr; gap: 12px; padding: 22px 28px; max-width: 1240px; margin: 0 auto; }
  .mu-tabs { gap: 10px; } .mu-tab { max-height: 104px; } .mu-tab .k { font-size: 30px; } .mu-tab .l { font-size: 13px; }
  .mu-title b { font-size: 24px; } .mu-crest { width: 50px; height: 50px; }
  .mu-body { gap: 12px; }
  .mu-head { height: 48px; } .mu-head h2 { font-size: 18px; }
  .mu-row { min-height: 64px; } .mu-row .nm { font-size: 16px; } .mu-frame { width: 48px; height: 48px; }
  .mu-dbody { padding: 16px 18px; gap: 14px; } .mu-dtitle h3 { font-size: 22px; } .mu-dtitle .mu-frame { width: 64px; height: 64px; }
  .mu-desc { font-size: 14.5px; } .mu-stat .v { font-size: 22px; }
  .mu-foot { padding: 12px 14px; min-height: 78px; } .mu-btn { min-height: 54px; font-size: 20px; }
  .mu-grid { grid-template-columns: repeat(auto-fill, minmax(80px, 1fr)); gap: 8px; padding: 12px; }
  .mu-titlescr h1 { font-size: 96px; } .mu-titlescr .emb { width: 130px; height: 130px; } .mu-titlescr .sub { font-size: 19px; margin: 14px 0 34px; }
  .mu-hint { font-size: 14px; margin-top: 28px; }
  .mu-rhead h1 { font-size: 54px; } .mu-rhead .q { font-size: 16px; } .mu-rhead .mu-stars { font-size: 28px; }
  .mu-result { padding: 30px 40px; gap: 16px; justify-content: center; }
  .mu-rbody { flex: 0 1 auto; height: min(440px, 70vh); }
  .mu-rgrid { grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; padding: 12px; }
  .mu-ritem { min-height: 56px; } .mu-ritem .nm { font-size: 15px; }
}
@media (prefers-reduced-motion: reduce) { .mu-root *, .mu-root *::before, .mu-root *::after { animation-duration: .01s !important; transition-duration: .01s !important; } }
`;

export function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById('mu-style')) return;
  const s = document.createElement('style');
  s.id = 'mu-style';
  s.textContent = CSS;
  document.head.appendChild(s);
}

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function fmtNum(n) { return Math.floor(n).toLocaleString('ja-JP'); }

// Crest emblem (crossed blades over a ring) used on the title and camp header.
export const CREST = `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="mu-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe7b0"/><stop offset="1" stop-color="#b47a2a"/></linearGradient></defs>
<circle cx="32" cy="32" r="27" fill="rgba(20,16,10,.7)" stroke="url(#mu-g)" stroke-width="2.5"/><circle cx="32" cy="32" r="22" fill="none" stroke="#e7b04a" stroke-opacity=".35" stroke-width="1"/>
<path d="M17 47L42 14l4 1-1 4-25 31zM47 47L22 14l-4 1 1 4 25 31z" fill="url(#mu-g)"/><path d="M14 46l6 6M50 46l-6 6" stroke="#8a5a20" stroke-width="4" stroke-linecap="round"/>
<path d="M32 22c4 4 6 8 6 12a6 6 0 0 1-12 0c0-4 2-8 6-12z" fill="#ff7a3a" stroke="#ffd27a" stroke-width="1.2"/></svg>`;
