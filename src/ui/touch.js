// On-screen touch controls for phones (landscape).
// Left half: floating virtual stick (push to the rim to sprint).
// Right half: drag to rotate the camera. Buttons bottom-right.
export const IS_TOUCH = (() => {
  try { return matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window || navigator.maxTouchPoints > 0; }
  catch (_) { return false; }
})();

const STICK_R = 56; // px radius of full deflection

export class TouchControls {
  constructor(root, input, { onPause } = {}) {
    this.input = input;
    this.lookActive = false;
    this.lastLookTime = -1e9;
    root.innerHTML = `
      <div class="tz tz-left"></div>
      <div class="tz tz-right"></div>
      <div class="stick"><div class="knob"></div></div>
      <div class="tbtns">
        <button class="tb tb-attack" data-a="attack" aria-label="縦斬り（長押しで溜め）"><span>斬</span><small>長押し溜め</small></button>
        <button class="tb tb-wide" data-a="wide" aria-label="なぎ払い"><span>薙</span></button>
        <button class="tb tb-roll" data-a="roll" aria-label="回避"><span>避</span></button>
        <button class="tb tb-item" data-a="item" aria-label="回復薬"><span>薬</span><b class="tb-count">5</b></button>
        <button class="tb tb-lock" data-a="lock" aria-label="ロックオン"><span>◎</span></button>
      </div>
      <button class="tb-pause" aria-label="一時停止">Ⅱ</button>`;
    this.root = root;
    root.hidden = false;
    this.stick = root.querySelector('.stick');
    this.knob = root.querySelector('.knob');
    this.countEl = root.querySelector('.tb-count');
    this.lockBtn = root.querySelector('.tb-lock');

    // --- Stick ---
    const left = root.querySelector('.tz-left');
    let stickId = null, cx = 0, cy = 0;
    const setStick = (dx, dy) => {
      const d = Math.hypot(dx, dy);
      const lim = Math.min(d, STICK_R);
      const k = d > 0 ? lim / d : 0;
      this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      const m = Math.min(1, d / STICK_R);
      const nx = d > 0 ? dx / d : 0, ny = d > 0 ? dy / d : 0;
      input.virtualMove = m < 0.12 ? null : [nx * m, -ny * m];
      // Pushing past the rim = sprint.
      const sprint = d > STICK_R * 1.25;
      if (sprint && !input.held.sprint) input._down('sprint');
      if (!sprint && input.held.sprint && this._stickSprint) input._up('sprint');
      this._stickSprint = sprint;
      this.stick.classList.toggle('sprint', sprint);
    };
    left.addEventListener('pointerdown', (e) => {
      if (stickId !== null) return;
      e.preventDefault();
      stickId = e.pointerId;
      try { left.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ }
      cx = e.clientX; cy = e.clientY;
      this.stick.style.left = cx + 'px';
      this.stick.style.top = cy + 'px';
      this.stick.classList.add('on');
      setStick(0, 0);
    });
    left.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) setStick(e.clientX - cx, e.clientY - cy); });
    const endStick = (e) => {
      if (e.pointerId !== stickId) return;
      stickId = null;
      this.stick.classList.remove('on', 'sprint');
      this.knob.style.transform = '';
      input.virtualMove = null;
      if (this._stickSprint) input._up('sprint');
      this._stickSprint = false;
    };
    left.addEventListener('pointerup', endStick);
    left.addEventListener('pointercancel', endStick);

    // --- Camera drag ---
    const right = root.querySelector('.tz-right');
    let lookId = null, lx = 0, ly = 0;
    right.addEventListener('pointerdown', (e) => {
      if (lookId !== null) return;
      e.preventDefault();
      lookId = e.pointerId; lx = e.clientX; ly = e.clientY;
      try { right.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ }
    });
    right.addEventListener('pointermove', (e) => {
      if (e.pointerId !== lookId) return;
      // Scale touch pixels to mouse-equivalent units (Input multiplies by 0.0022).
      input.lookDX += (e.clientX - lx) * 2.6;
      input.lookDY += (e.clientY - ly) * 1.2;
      lx = e.clientX; ly = e.clientY;
      this.lastLookTime = performance.now();
    });
    const endLook = (e) => { if (e.pointerId === lookId) lookId = null; };
    right.addEventListener('pointerup', endLook);
    right.addEventListener('pointercancel', endLook);

    // --- Buttons ---
    root.querySelectorAll('.tb').forEach((b) => {
      const a = b.dataset.a;
      const down = (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ } b.classList.add('down'); input._down(a); };
      const up = (e) => { e.preventDefault(); b.classList.remove('down'); input._up(a); };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    root.querySelector('.tb-pause').addEventListener('pointerdown', (e) => { e.preventDefault(); onPause?.(); });
    // Block page gestures (scroll / pinch / double-tap zoom).
    root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  }
  // Button labels per weapon type.
  setWeapon(type) {
    const atk = this.root.querySelector('.tb-attack'), wide = this.root.querySelector('.tb-wide');
    if (type === 'bow') {
      atk.innerHTML = '<span>射</span><small>長押し溜め</small>'; atk.setAttribute('aria-label', '射撃（長押しで溜め）');
      wide.innerHTML = '<span>躱</span><small>流し斬り</small>'; wide.setAttribute('aria-label', '流し斬り（回避成功で次の射撃強化）');
    } else if (type === 'swordshield') {
      atk.innerHTML = '<span>斬</span><small>長押し跳斬</small>'; atk.setAttribute('aria-label', '連続斬り（長押しでジャンプ斬り）');
      wide.innerHTML = '<span>盾</span><small>長押し防御</small>'; wide.setAttribute('aria-label', '盾攻撃（長押しでガード）');
    } else {
      atk.innerHTML = '<span>斬</span><small>長押し溜め</small>'; atk.setAttribute('aria-label', '縦斬り（長押しで溜め）');
      wide.innerHTML = '<span>薙</span>'; wide.setAttribute('aria-label', 'なぎ払い');
    }
  }
  // Context action on the item button ('carve' after the kill).
  setContext(mode, progress = 0) {
    const b = this.root.querySelector('.tb-item');
    if (mode !== this._ctx) {
      this._ctx = mode;
      b.classList.toggle('ctx', mode === 'carve');
      b.querySelector('span').textContent = mode === 'carve' ? '剥' : '薬';
      b.setAttribute('aria-label', mode === 'carve' ? '剥ぎ取り' : '回復薬');
    }
    b.style.setProperty('--prog', String(progress || 0));
  }
  update(player, locked) {
    if (this._pc !== player.potions) { this._pc = player.potions; this.countEl.textContent = player.potions; }
    this.countEl.hidden = this._ctx === 'carve';
    this.lockBtn.classList.toggle('active', !!locked);
  }
  // True if the player dragged the camera recently.
  recentlyLooked(ms = 1200) { return performance.now() - this.lastLookTime < ms; }
  show(v) { this.root.hidden = !v; }
}
