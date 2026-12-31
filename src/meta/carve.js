// In-hunt carving logic (pure, 60 Hz ticks). The PMO renders the 「剥ぎ取り」 button.
//
//   const cv = new Carving(quest, rng, { tailCut: monster.broken.tail });
//   each simTick after the kill:
//     const p = cv.update(player.pos, monster.pos, monster.severed?.mesh.position);
//     touchUi.showCarve(p.show, p.label, p.progress);   // button visible / progress 0..1
//     if (carve button pressed && p.show) cv.start();     // player should be locked in place while cv.busy
//     for (const id of cv.takeNew()) hud.toast(`${ITEMS[id].name} を手に入れた`);
//     if (cv.done) → go to result with cv.carved
import { carve } from './rewards.js';

export const CARVE = {
  bodyCarves: 3,
  tailCarves: 1,
  bodyRadius: 4.6,   // m from monster.pos (flat). The hunter is pushed out of the torso, so this must be generous.
  tailRadius: 2.4,   // m from the severed tail
  durationTicks: 54, // 0.9 s per carve
  windowSec: 60,     // time after the kill before the hunt auto-ends
};

export class Carving {
  constructor(quest, rng = Math.random, { tailCut = false, windowSec = CARVE.windowSec } = {}) {
    this.quest = quest;
    this.rng = rng;
    this.left = { body: CARVE.bodyCarves, tail: tailCut ? CARVE.tailCarves : 0 };
    this._tailSet = !!tailCut;
    this.carved = [];
    this._new = [];
    this.busy = 0;          // ticks remaining of the current carve
    this.target = null;     // 'body' | 'tail' while busy
    this.ticksLeft = Math.round(windowSec * 60);
    this.done = false;
    this.prompt = { show: false, target: null, label: '剥ぎ取り', progress: 0, left: 0, timeLeft: windowSec };
  }

  /** Tail cut after the Carving was created (e.g. created at kill time but cut earlier) */
  setTailCut(cut) { if (cut && !this._tailSet) { this._tailSet = true; this.left.tail = CARVE.tailCarves; } }

  get remaining() { return this.left.body + this.left.tail; }

  /** Which target is in range, or null. Positions: {x,z} (Vector3 fine). */
  inRange(playerPos, corpsePos, tailPos) {
    if (this.left.tail > 0 && tailPos && Math.hypot(playerPos.x - tailPos.x, playerPos.z - tailPos.z) < CARVE.tailRadius) return 'tail';
    if (this.left.body > 0 && corpsePos && Math.hypot(playerPos.x - corpsePos.x, playerPos.z - corpsePos.z) < CARVE.bodyRadius) return 'body';
    return null;
  }

  /** Call once per sim tick. Returns the prompt state. */
  update(playerPos, corpsePos, tailPos) {
    const p = this.prompt;
    if (this.done) { p.show = false; return p; }
    if (this.ticksLeft > 0) this.ticksLeft--;
    if (this.busy > 0) {
      this.busy--;
      if (this.busy === 0) {
        const id = carve(this.quest, this.rng, this.target);
        this.left[this.target]--;
        this.carved.push(id);
        this._new.push(id);
        this.target = null;
      }
    }
    const tgt = this.busy > 0 ? this.target : this.inRange(playerPos, corpsePos, tailPos);
    p.target = tgt;
    p.show = !!tgt && this.busy === 0;
    p.progress = this.busy > 0 ? 1 - this.busy / CARVE.durationTicks : 0;
    p.left = this.remaining;
    p.label = tgt === 'tail' ? (this.quest?.monsterType === 'octo' ? '触腕を剥ぎ取る' : '尻尾を剥ぎ取る') : '剥ぎ取り';
    p.timeLeft = Math.ceil(this.ticksLeft / 60);
    if ((this.remaining === 0 && this.busy === 0) || (this.ticksLeft === 0 && this.busy === 0)) { this.done = true; p.show = false; }
    return p;
  }

  /** Start a carve on whatever is in range. Returns true if started. */
  start() {
    if (this.done || this.busy > 0 || !this.prompt.target) return false;
    this.target = this.prompt.target;
    this.busy = CARVE.durationTicks;
    this.prompt.show = false;
    return true;
  }

  /** Item ids obtained since the last call (for "XXを手に入れた" toasts). */
  takeNew() { const n = this._new; this._new = []; return n; }

  /** Player gives up the remaining carves (e.g. a 「帰還」 button). */
  finish() { if (this.busy === 0) this.done = true; }
}
