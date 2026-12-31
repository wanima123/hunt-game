// Unified input: keyboard + mouse (pointer lock) + gamepad.
// Produces per-tick action state with press buffering.
const KEYMAP = {
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint',
  Space: 'roll', KeyQ: 'lock', KeyR: 'item', KeyF: 'wide',
  KeyH: 'help', Backquote: 'debug',
};
const ACTIONS = ['up', 'down', 'left', 'right', 'sprint', 'roll', 'lock', 'item', 'attack', 'wide', 'help', 'debug'];

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.held = {};
    this.pressedAt = {}; // action -> tick when pressed
    this.releasedAt = {};
    this.tick = 0;
    this.lookDX = 0;
    this.lookDY = 0;
    this.locked = false;
    this.gpPrev = {};
    this.usingPad = false;
    this.virtual = null; // test harness override
    for (const a of ACTIONS) { this.held[a] = false; this.pressedAt[a] = -999; this.releasedAt[a] = -999; }

    addEventListener('keydown', (e) => {
      const a = KEYMAP[e.code];
      if (!a) return;
      e.preventDefault();
      if (!e.repeat) this._down(a);
    });
    addEventListener('keyup', (e) => { const a = KEYMAP[e.code]; if (a) this._up(a); });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this._down('attack');
      if (e.button === 2) this._down('wide');
      if (e.button === 1) { e.preventDefault(); this._down('lock'); }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this._up('attack');
      if (e.button === 2) this._up('wide');
      if (e.button === 1) this._up('lock');
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.lookDX += e.movementX;
      this.lookDY += e.movementY;
      this.usingPad = false;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) for (const a of ACTIONS) if (this.held[a]) this._up(a);
    });
  }
  requestLock() {
    try { this.canvas.requestPointerLock(); } catch (_) { /* ignore */ }
  }
  _down(a) {
    if (this.held[a]) return;
    this.held[a] = true;
    this.pressedAt[a] = this.tick;
  }
  _up(a) {
    if (!this.held[a]) return;
    this.held[a] = false;
    this.releasedAt[a] = this.tick;
  }
  // Was action pressed within the last `buf` ticks (and not yet consumed)?
  pressed(a, buf = 0) { return this.tick - this.pressedAt[a] <= buf; }
  released(a, buf = 0) { return this.tick - this.releasedAt[a] <= buf; }
  consume(a) { this.pressedAt[a] = -999; }
  heldFor(a) { return this.held[a] ? this.tick - this.pressedAt[a] : 0; }

  // Called once per fixed tick, before game logic.
  // frozen: hitstop — don't advance the buffer clock so presses aren't lost.
  update(frozen = false) {
    if (!frozen) this.tick++;
    this._pollPad();
    if (this.virtual) this.virtual(this);
  }

  moveVector() {
    let x = (this.held.right ? 1 : 0) - (this.held.left ? 1 : 0);
    let y = (this.held.up ? 1 : 0) - (this.held.down ? 1 : 0);
    if (this.padMove) { x += this.padMove[0]; y += this.padMove[1]; }
    if (this.virtualMove) { x += this.virtualMove[0]; y += this.virtualMove[1]; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return [x, y];
  }
  takeLook() {
    let dx = this.lookDX * 0.0022, dy = this.lookDY * 0.0022;
    this.lookDX = this.lookDY = 0;
    if (this.padLook) { dx += this.padLook[0] * 0.05; dy += this.padLook[1] * 0.035; }
    return [dx, dy];
  }

  _pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && [...pads].find((p) => p && p.connected);
    this.padMove = null; this.padLook = null;
    if (!gp) return;
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0);
    const rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
    if (lx || ly) { this.padMove = [lx, -ly]; this.usingPad = true; }
    if (rx || ry) { this.padLook = [rx, ry]; this.usingPad = true; }
    const map = { 0: 'roll', 1: 'wide', 2: 'item', 3: 'attack', 4: 'lock', 5: 'sprint', 7: 'attack' };
    for (const idx in map) {
      const b = gp.buttons[idx];
      const v = !!(b && b.pressed);
      const key = 'b' + idx;
      if (v && !this.gpPrev[key]) { this._down(map[idx]); this.usingPad = true; }
      if (!v && this.gpPrev[key]) this._up(map[idx]);
      this.gpPrev[key] = v;
    }
  }
}
