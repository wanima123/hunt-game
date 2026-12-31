// Adaptive, fully synthesised, original music for the hunting game.
// Lookahead scheduler (setInterval 25ms, schedules ~120ms ahead on ctx.currentTime).
// States: camp | explore | battle | rage | victory | defeat  (internal: silent)
// 'camp' = Irish-jig style (6/8, D major/mixolydian, 32-bar AABB); others: D minor / dorian. All melodies are original.

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const LOOK = 0.12;      // seconds scheduled ahead
const TICK = 25;        // ms
const MAX_VOICES = 24;  // soft cap (drums get priority up to HARD_VOICES)
const HARD_VOICES = 30;

export function makeImpulse(ctx, secs = 2.4, decay = 2.6) {
  const sr = ctx.sampleRate, len = Math.floor(sr * secs);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      const a = 0.55 - 0.45 * k; // darker as the tail decays
      lp += ((Math.random() * 2 - 1) - lp) * a;
      d[i] = lp * Math.pow(1 - k, decay) * (i < 200 ? i / 200 : 1);
    }
  }
  return buf;
}

const BPM = { camp: 87 /* 16th-grid value: eighth = 0.172s = 116 dotted-quarter bpm */, explore: 76, battle: 136, rage: 156, victory: 104, defeat: 58, silent: 60 };

// per-layer target gains for each state
const MIX = {
  explore: { pad: 1, pluck: 1, bass: 0.7, str: 0, drum: 0, brass: 0, stab: 0, hat: 0 },
  battle:  { pad: 0.35, pluck: 0, bass: 1, str: 1, drum: 1, brass: 1, stab: 0, hat: 0.7 },
  rage:    { pad: 0.25, pluck: 0, bass: 1, str: 1, drum: 1, brass: 1, stab: 1, hat: 1 },
  victory: { pad: 1, pluck: 0, bass: 0.6, str: 0, drum: 0.8, brass: 1, stab: 0, hat: 0 },
  defeat:  { pad: 0.9, pluck: 0.7, bass: 0.8, str: 0.9, drum: 0.6, brass: 0, stab: 0, hat: 0 },
  silent:  { pad: 0, pluck: 0, bass: 0, str: 0, drum: 0, brass: 0, stab: 0, hat: 0 },
  camp:    { fid: 1.5, whs: 1.5, gtr: 1.1, bod: 0.8 },
};
// camp layers default to 0 in every other state (and vice versa)
for (const k in MIX) for (const l of ['pad', 'pluck', 'bass', 'str', 'drum', 'brass', 'stab', 'hat', 'fid', 'whs', 'gtr', 'bod']) if (MIX[k][l] === undefined) MIX[k][l] = 0;
// reverb send per layer
const SEND = { pad: 0.5, pluck: 0.7, bass: 0.03, str: 0.15, drum: 0.12, brass: 0.3, stab: 0.3, hat: 0.05, fid: 0.25, whs: 0.32, gtr: 0.18, bod: 0.1 };

// ---- composition data (midi note numbers) ----
// Explore: 8 bars, one chord per bar. [bass, [voicing]]
const EXPLORE = [
  [38, [53, 57, 60, 64]], // Dm9
  [34, [50, 53, 57, 62]], // Bbmaj7
  [41, [48, 52, 57, 60]], // Fmaj7
  [36, [52, 55, 59, 64]], // Cmaj7
  [38, [53, 57, 60, 64]], // Dm9
  [43, [50, 53, 58, 62]], // Gm
  [34, [50, 53, 57, 62]], // Bbmaj7
  [45, [52, 55, 61, 64]], // A7
];
// sparse pluck motif: bar -> [step, midi]
const PLUCK = [
  [[2, 69], [6, 74], [10, 76]],
  [[4, 77], [10, 74]],
  [[0, 72], [6, 69], [12, 72]],
  [[4, 76], [8, 74], [14, 67]],
  [[2, 69], [6, 74], [10, 77]],
  [[4, 79], [8, 77], [12, 74]],
  [[2, 77], [8, 74], [12, 70]],
  [[4, 73], [8, 76], [12, 81]],
];
// Battle: bass roots per bar and brass motif [step, midi, durSteps]
const BATTLE_ROOT = [38, 38, 34, 36, 38, 38, 43, 45];
const RAGE_ROOT = [38, 38, 39, 36, 38, 38, 43, 45]; // bar 3 borrows Eb (flat II colour)
const BRASS = [
  [[0, 62, 3], [4, 69, 3], [8, 74, 4]],
  [[0, 77, 6], [8, 76, 2], [10, 74, 4]],
  [[0, 74, 3], [4, 77, 3], [8, 81, 4]],
  [[0, 79, 6], [8, 76, 4], [12, 72, 4]],
  [[0, 74, 3], [4, 81, 3], [8, 84, 4], [12, 86, 4]],
  [[0, 84, 6], [8, 81, 4], [12, 77, 4]],
  [[0, 82, 4], [6, 79, 2], [8, 77, 4], [12, 74, 4]],
  [[0, 73, 4], [4, 76, 4], [8, 81, 6], [14, 80, 2]],
];
const FANFARE = [
  [[0, 62, 2], [3, 66, 2], [6, 69, 2], [8, 74, 8]],
  [[0, 73, 2], [2, 74, 2], [4, 78, 6], [10, 76, 2], [12, 81, 4]],
  [[0, 74, 12]],
];

// Camp: original 6/8 jig. Each bar = 12 eighth-note steps; notes as [midi, durInEighths].
const JIG = (bars) => bars.map((b) => { let s = 0; return b.map(([m, d]) => { const o = [s, m, d]; s += d; return o; }); });
const JIG_A = JIG([
  [[78,1],[81,1],[78,1],[74,1],[78,1],[81,1],[86,3],[85,1],[81,1],[78,1]],
  [[86,3],[81,1],[78,1],[81,1],[78,3],[74,3]],
  [[83,1],[79,1],[83,1],[86,1],[83,1],[79,1],[83,3],[79,3]],
  [[78,1],[81,1],[78,1],[76,1],[78,1],[76,1],[74,3],[69,3]],
  [[78,1],[81,1],[86,1],[85,1],[81,1],[78,1],[81,3],[78,3]],
  [[79,1],[83,1],[86,1],[83,1],[79,1],[83,1],[86,3],[83,3]],
  [[85,1],[81,1],[85,1],[88,1],[85,1],[81,1],[85,3],[81,3]],
  [[78,1],[81,1],[78,1],[76,1],[78,1],[76,1],[74,6]],
]);
const JIG_B = JIG([
  [[86,2],[83,1],[86,2],[83,1],[86,2],[88,1],[86,3]],
  [[88,2],[86,1],[83,2],[79,1],[83,3],[79,3]],
  [[85,2],[81,1],[85,2],[81,1],[85,2],[88,1],[86,3]],
  [[86,1],[85,1],[86,1],[81,1],[78,1],[81,1],[86,3],[78,3]],
  [[83,2],[79,1],[83,2],[79,1],[83,2],[76,1],[79,3]],
  [[84,2],[79,1],[84,2],[79,1],[84,2],[88,1],[88,3]],
  [[85,1],[88,1],[85,1],[81,1],[85,1],[88,1],[81,3],[85,3]],
  [[86,1],[85,1],[81,1],[78,1],[81,1],[78,1],[74,6]],
]);
// chord: [bass root, bass fifth, strum voicing]
const CD = { D: [38, 45, [62, 66, 69]], DA: [45, 50, [62, 66, 69]], G: [43, 50, [59, 62, 67]], A: [45, 52, [61, 64, 69]], Em: [40, 47, [59, 64, 67]], C: [36, 43, [60, 64, 67]] };
const JIG_AP = ['D', 'D', 'G', 'DA', 'D', 'G', 'A', 'D'].map((k) => CD[k]);
const JIG_BP = ['G', 'G', 'D', 'DA', 'Em', 'C', 'A', 'D'].map((k) => CD[k]);
const LILT = [0, 0.014, 0.006]; // seconds: long-short lilt inside each dotted-quarter group
const DEFEAT_PAD = [[50, 53, 57, 62], [46, 50, 53, 58], [43, 50, 55, 58]];
const DEFEAT_PLUCK = [[[4, 74], [8, 72], [12, 69]], [[0, 70], [8, 67]], []];

export class Music {
  constructor(ctx, out, opts = {}) {
    this.ctx = ctx;
    this.out = out;
    this.autoTimer = opts.autoTimer !== false;
    this.state = null;
    this.pending = null;
    this.timer = null;
    this.running = false;
    this.nextTime = 0;
    this.step = 0;
    this.bar = 0;
    this.bpm = 76;
    this.voices = [];
    this.vib = null;
    this.vibGain = null;

    const c = ctx;
    this.bus = c.createGain(); this.bus.gain.value = 0.7; this.bus.connect(out);
    this.conv = c.createConvolver(); this.conv.buffer = makeImpulse(c, 2.4, 2.6);
    this.wet = c.createGain(); this.wet.gain.value = 0.8;
    this.conv.connect(this.wet).connect(out);
    this.layers = {};
    for (const k in SEND) {
      const g = c.createGain(); g.gain.value = 0;
      const s = c.createGain(); s.gain.value = SEND[k];
      g.connect(this.bus); g.connect(s); s.connect(this.conv);
      this.layers[k] = g;
    }
    const len = c.sampleRate;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  setState(s) {
    try {
      if (!MIX[s] || s === 'silent') return;
      if (s === this.state && !this.pending) return;
      if (s === this.pending) return;
      this.pending = s;
      if (!this.running) this._start();
    } catch (e) { Music.errors.push('setState: ' + e.message); }
  }

  stop() {
    try {
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      this.running = false; this.pending = null; this.state = null;
      const t = this.ctx.currentTime;
      for (const k in this.layers) this.layers[k].gain.setTargetAtTime(0, t, 0.15);
      if (this.vib) { try { this.vib.stop(t + 0.5); } catch (e) {} this.vib = null; }
    } catch (e) { /* ignore */ }
  }

  _start() {
    const c = this.ctx;
    this.running = true;
    this.nextTime = c.currentTime + 0.05;
    this.step = 0; this.bar = 0;
    if (!this.vib) {
      this.vib = c.createOscillator(); this.vib.frequency.value = 5.4;
      this.vibGain = c.createGain(); this.vibGain.gain.value = 14; // cents
      this.vib.connect(this.vibGain); this.vib.start();
    }
    if (this.autoTimer && !this.timer) this.timer = setInterval(() => this._tick(), TICK);
    if (this.autoTimer) this._tick();
  }

  _tick() {
    try {
      const c = this.ctx;
      if (this.nextTime < c.currentTime - 0.3) this.nextTime = c.currentTime + 0.02; // resync after a stall
      this._pump(c.currentTime + LOOK);
    } catch (e) { Music.errors.push('tick: ' + e.message); }
  }

  // Schedule all steps whose start time is before `horizon`. (Also used by offline tests.)
  _pump(horizon) {
    let guard = 0;
    while (this.running && this.nextTime < horizon && guard++ < 64) {
      this._doStep(this.nextTime);
      this.nextTime += 15 / this.bpm; // 16th note
      if (++this.step >= (this.state === 'camp' ? 12 : 16)) { this.step = 0; this.bar++; }
    }
  }

  _apply(t, s) {
    const prev = this.state;
    this.pending = null;
    this.state = s;
    this.bpm = BPM[s];
    this.step = 0;
    this.bar = (prev === 'victory' && s === 'explore') ? 2 : 0;
    let tau = 0.25;
    if (s === 'camp') tau = 0.6;
    if (s === 'victory' || s === 'defeat') tau = 0.05;
    else if (prev === 'victory') tau = 1.0;
    else if (s === 'silent') tau = 0.9;
    else if (s === 'explore') tau = 0.7;
    const m = MIX[s];
    for (const k in this.layers) {
      const g = this.layers[k].gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(m[k], t, tau);
    }
    // entry stingers
    if (s === 'battle') { this._drum(t, 'low', 1.0, true); this._swell(t, 0.9, 0.18); }
    else if (s === 'rage') { this._drum(t, 'low', 1.0, true); this._drum(t + 0.02, 'mid', 0.8, true); this._swell(t, 0.7, 0.22); this._stab(t, RAGE_ROOT[0] + 12, 0.9); }
    else if (s === 'defeat') { this._drum(t, 'low', 0.9, true); }
  }

  _doStep(t) {
    // state switching (quantised to the next bar; victory/defeat are immediate stingers)
    if (this.pending && (this.step === 0 || this.pending === 'victory' || this.pending === 'defeat')) this._apply(t, this.pending);
    const st = this.state;
    if (!st) return;
    if (this.step === 0) {
      if (st === 'victory' && this.bar >= 3) this._apply(t, 'explore');
      else if (st === 'defeat' && this.bar >= 3) this._apply(t, 'silent');
      else if (st === 'silent' && this.bar >= 3) { // fully faded -> stop the scheduler
        if (this.timer) { clearInterval(this.timer); this.timer = null; }
        this.running = false;
        if (this.vib) { try { this.vib.stop(t); } catch (e) {} this.vib = null; }
        return;
      }
    }
    const s = this.step, b = this.bar % 8, cur = this.state;
    const stepDur = 15 / this.bpm, barDur = stepDur * (cur === 'camp' ? 12 : 16);
    switch (cur) {
      case 'camp': this._camp(t, s, this.bar % 32, stepDur); break;
      case 'explore': this._explore(t, s, b, barDur); break;
      case 'battle': this._fight(t, s, b, stepDur, barDur, false); break;
      case 'rage': this._fight(t, s, b, stepDur, barDur, true); break;
      case 'victory': this._victory(t, s, this.bar, stepDur, barDur); break;
      case 'defeat': this._defeat(t, s, this.bar, stepDur, barDur); break;
    }
  }

  // ---- state patterns ----
  // Camp jig. 32 bars: A (fiddle) / A (whistle, rolls) / B (fiddle, cuts) / B (fiddle + whistle).
  _camp(t, s, bar, sd) {
    const ph = bar >> 3, b = bar & 7;
    const mel = (ph < 2 ? JIG_A : JIG_B)[b], cd = (ph < 2 ? JIG_AP : JIG_BP)[b];
    const lt = t + LILT[s % 3];
    // melody
    for (let i = 0; i < mel.length; i++) {
      const n = mel[i];
      if (n[0] !== s) continue;
      const prevM = i > 0 ? mel[i - 1][1] : (b > 0 ? (ph < 2 ? JIG_A : JIG_B)[b - 1] : (ph < 2 ? JIG_A : JIG_B)[7]).slice(-1)[0][1];
      this._jigNote(lt, n[1], n[2] * sd, ph, prevM === n[1], n[2] >= 3);
    }
    // bouzouki / guitar: bass on 1,4 (root/fifth), up-strums on the off-eighths of each beat
    if (s % 3 === 0) {
      this._gtr(lt, s % 6 === 0 ? cd[0] : cd[1], 0.2, 0.5);
      if (s === 0 || s === 6) this._strum(lt + 0.004, cd[2], 0.06, true, 0.35);
    }
    if (s % 3 === 2) this._strum(lt, cd[2], 0.07, false, 0.28);
    if (s === 6 && ph >= 2) this._strum(lt + 0.01, cd[2], 0.05, true, 0.3);
    // bodhran: accents on 1 and 4, ghost notes between, triplet roll at phrase ends
    const fill = (b === 7 && s >= 6) || (b === 3 && ph === 3 && s >= 9);
    if (fill) {
      this._bod(lt, 0.45 + (s / 12) * 0.5, s % 2 ? 'tip' : 'dum');
      if (s >= 9) { this._bod(lt + sd / 3, 0.4, 'tip'); this._bod(lt + sd * 2 / 3, 0.5, 'dum'); }
    } else if (s === 0) this._bod(lt, 1, 'dum');
    else if (s === 6) this._bod(lt, 0.8, 'dum');
    else if (s % 3 === 2 && ph >= 1) this._bod(lt, 0.3, 'tip');
    else if (s === 4 || s === 10) this._bod(lt, 0.22, 'tip');
  }

  _jigNote(t, m, dur, ph, repeated, long) {
    const useF = ph !== 1, useW = ph === 1 || ph === 3;
    const fp = ph === 3 ? 0.07 : 0.095, wp = ph === 3 ? 0.07 : 0.1;
    const roll = long && (ph === 1 || ph === 3);
    const cut = repeated || (long && ph === 2) || (ph === 3 && long);
    let off = 0;
    if (roll) {
      // roll: note - upper - note - lower, then sustain
      const seq = [[m, 0.065], [m + 2, 0.04], [m, 0.04], [m - 2, 0.04]];
      let tt = t;
      for (const [mm, d] of seq) {
        if (useF) this._fiddle(tt, mm, d, fp * 0.8);
        if (useW) this._whistle(tt, mm, d, wp * 0.9);
        tt += d;
      }
      off = tt - t;
    } else if (cut) {
      if (useF) this._fiddle(t, m + 2, 0.03, fp * 0.7);
      if (useW) this._whistle(t, m + 2, 0.03, wp * 0.7);
      off = 0.03;
    }
    const d2 = Math.max(0.06, dur * 0.95 - off);
    if (useF) this._fiddle(t + off, m, d2, fp);
    if (useW) this._whistle(t + off, m, d2, wp);
  }

  _explore(t, s, b, barDur) {
    const ch = EXPLORE[b];
    if (s === 0) {
      this._pad(t, barDur * 1.15, ch[1], 0.05, 1.3);
      this._sub(t, ch[0], barDur * 1.05, 0.22);
    }
    for (const n of PLUCK[b]) {
      if (n[0] === s && Math.random() > 0.18) this._pluck(t, n[1], 0.2);
    }
  }

  _fight(t, s, b, sd, barDur, rage) {
    const roots = rage ? RAGE_ROOT : BATTLE_ROOT;
    const r = roots[b];
    if (s === 0) {
      this._pad(t, barDur * 1.02, [r + 12, r + 19, r + 24], 0.06, 0.25);
      this._sub(t, r - 12 < 24 ? r : r - 12, barDur, 0.25);
    }
    // low strings ostinato
    if (rage) {
      const n = (s === 11 || s === 13) ? r + 1 : (s % 4 === 3 ? r + 7 : r);
      this._str(t, n + 12 * (s % 8 === 6 ? 1 : 0), sd * 0.85, s % 4 === 0 ? 0.2 : 0.13);
    } else if (s % 2 === 0) {
      const n = (s === 6 || s === 14) ? r + 7 : r;
      this._str(t, n + (s === 10 ? 12 : 0), sd * 1.7, s === 0 ? 0.22 : 0.15);
    }
    // taiko drums
    const fill = rage ? (b % 2 === 1 && s >= 8) : ((b === 3 || b === 7) && s >= 12);
    if (fill) {
      this._drum(t, s % 2 ? 'high' : 'mid', 0.5 + (s / 16) * 0.5, false);
    } else if (rage) {
      if ([0, 3, 6, 8, 10, 12, 14].includes(s)) this._drum(t, 'low', s === 0 ? 1 : 0.7, s === 0);
      if ([2, 5, 9, 13].includes(s)) this._drum(t, 'high', 0.55, false);
    } else {
      if ([0, 6, 8, 14].includes(s)) this._drum(t, 'low', s === 0 ? 1 : 0.75, s === 0);
      if (s === 4 || s === 12) this._drum(t, 'high', 0.6, false);
      if (s === 10) this._drum(t, 'mid', 0.6, false);
    }
    // shaker / hat
    if (rage) this._hat(t, s % 4 === 0 ? 0.1 : 0.06);
    else if (s % 2 === 1) this._hat(t, 0.05);
    // heroic brass motif
    for (const n of BRASS[b]) if (n[0] === s) this._brass(t, n[1], n[2] * sd, rage ? 0.17 : 0.15);
    if (rage) {
      // dissonant stabs: minor second + tritone cluster
      if (b % 2 === 0 && (s === 0 || s === 6 || s === 10)) this._stab(t, r + 12, s === 0 ? 0.9 : 0.6);
      if (b % 4 === 3 && s === 14) this._stab(t, r + 13, 0.8);
    }
  }

  _victory(t, s, bar, sd, barDur) {
    if (bar < 3) {
      for (const n of FANFARE[bar]) if (n[0] === s) {
        this._brass(t, n[1], n[2] * sd, 0.18);
        this._brass(t, n[1] - 12 + (bar === 2 ? 0 : 7), n[2] * sd, 0.1); // fifth/octave doubling
      }
      if (bar === 2 && s === 0) this._brass(t, 66, 12 * sd, 0.12);
      if (bar === 0 && (s === 0 || s === 4 || s === 8)) this._drum(t, 'low', 0.9, s === 0);
      if (bar === 1 && s >= 8) this._drum(t, s % 2 ? 'high' : 'mid', 0.4 + (s - 8) * 0.07, false);
      if (bar === 2 && s === 0) { this._drum(t, 'low', 1, true); this._swell(t, 1.4, 0.1); }
    }
    if (s === 0 && bar < 3) {
      this._pad(t, barDur * 1.1, bar === 0 ? [50, 57, 62, 66] : bar === 1 ? [50, 55, 62, 67] : [50, 57, 62, 66], 0.05, 0.3);
      this._sub(t, 38, barDur, 0.22);
    }
  }

  _defeat(t, s, bar, sd, barDur) {
    if (bar >= 3) return;
    if (s === 0) {
      this._pad(t, barDur * 1.2, DEFEAT_PAD[bar], 0.06, 0.8);
      this._str(t, bar === 2 ? 38 : [38, 34][bar], barDur * 1.1, 0.2);
      if (bar === 2) this._drum(t, 'low', 0.8, false);
    }
    for (const n of DEFEAT_PLUCK[bar]) if (n[0] === s) this._pluck(t, n[1], 0.2);
  }

  // ---- voice allocation ----
  _alloc(t, dur, prio) {
    const v = this.voices;
    // prune finished
    if (v.length > 64) { let j = 0; for (let i = 0; i < v.length; i++) if (v[i][1] > t - 1) v[j++] = v[i]; v.length = j; }
    let active = 0;
    for (let i = 0; i < v.length; i++) if (v[i][0] <= t && v[i][1] > t) active++;
    if (active >= (prio ? HARD_VOICES : MAX_VOICES)) return false;
    v.push([t, t + dur + 0.1]);
    return true;
  }

  _osc(type, freq, t, end, detune, dest) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    o.connect(dest);
    o.start(t); o.stop(end);
    return o;
  }

  // ---- instruments ----
  _pad(t, dur, notes, peak, att) {
    if (!this._alloc(t, dur, false)) return;
    const c = this.ctx, end = t + dur + 0.05;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.5;
    f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1300, t + dur * 0.5); f.frequency.linearRampToValueAtTime(600, end);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + att);
    g.gain.setValueAtTime(peak, Math.max(t + att, t + dur - Math.max(0.5, att))); g.gain.linearRampToValueAtTime(0, t + dur);
    f.connect(g).connect(this.layers.pad);
    for (const m of notes) {
      const fr = mtof(m);
      this._osc('sawtooth', fr, t, end, 6, f);
      this._osc('triangle', fr, t, end, -6, f);
    }
  }

  _sub(t, m, dur, peak) {
    if (!this._alloc(t, dur, false)) return;
    const c = this.ctx, g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.08);
    g.gain.setValueAtTime(peak, t + dur * 0.7); g.gain.linearRampToValueAtTime(0, t + dur);
    g.connect(this.layers.bass);
    this._osc('sine', mtof(m), t, t + dur + 0.05, 0, g);
  }

  _pluck(t, m, peak) {
    if (!this._alloc(t, 1.3, false)) return;
    const c = this.ctx, g = c.createGain(), fr = mtof(m);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    g.connect(this.layers.pluck);
    this._osc('triangle', fr, t, t + 1.35, 0, g);
    const g2 = c.createGain(); g2.gain.value = 0.35; g2.connect(g);
    this._osc('sine', fr * 2, t, t + 1.35, 4, g2);
  }

  _str(t, m, dur, peak) {
    if (!this._alloc(t, dur, false)) return;
    const c = this.ctx, end = t + dur + 0.05;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(450, t); f.frequency.linearRampToValueAtTime(1100, t + Math.min(0.06, dur)); f.frequency.exponentialRampToValueAtTime(380, end);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.015);
    g.gain.setValueAtTime(peak * 0.85, t + dur * 0.6); g.gain.linearRampToValueAtTime(0, t + dur);
    f.connect(g).connect(this.layers.str);
    const fr = mtof(m);
    this._osc('sawtooth', fr, t, end, 9, f);
    this._osc('sawtooth', fr, t, end, -9, f);
  }

  // brass-like: two saws + octave square through a swelling lowpass, shared vibrato
  _brass(t, m, dur, peak) {
    dur = Math.max(dur, 0.15);
    if (!this._alloc(t, dur, false)) return;
    const c = this.ctx, end = t + dur + 0.08, fr = mtof(m);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(fr * 1.2, t); f.frequency.exponentialRampToValueAtTime(Math.min(fr * 7, 6000), t + 0.07);
    f.frequency.exponentialRampToValueAtTime(fr * 3.2, t + Math.max(0.12, dur * 0.7));
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.045);
    g.gain.setValueAtTime(peak * 0.9, t + Math.max(0.05, dur - 0.1)); g.gain.linearRampToValueAtTime(0, t + dur + 0.06);
    f.connect(g).connect(this.layers.brass);
    const a = this._osc('sawtooth', fr, t, end, 4, f);
    const b = this._osc('sawtooth', fr, t, end, -4, f);
    const sq = c.createGain(); sq.gain.value = 0.4; sq.connect(f);
    const q = this._osc('square', fr * 0.5, t, end, 0, sq);
    if (this.vibGain) { this.vibGain.connect(a.detune); this.vibGain.connect(b.detune); }
  }

  // ---- camp instruments ----
  // bowed fiddle: detuned saws + a little pulse, bow-attack, delayed vibrato, formant bump ~1.9k
  _fiddle(t, m, dur, peak) {
    if (!this._alloc(t, dur, false)) return;
    const c = this.ctx, end = t + dur + 0.06, fr = mtof(m);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(Math.min(fr * 3, 4000), t); lp.frequency.linearRampToValueAtTime(Math.min(fr * 5.5, 6500), t + 0.05);
    const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1900; pk.Q.value = 0.9; pk.gain.value = 7;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak * 1.15, t + 0.03); g.gain.linearRampToValueAtTime(peak * 0.85, t + 0.09);
    if (dur > 0.2) { g.gain.setValueAtTime(peak * 0.85, t + dur - 0.05); }
    g.gain.linearRampToValueAtTime(0, t + dur + 0.05);
    lp.connect(pk).connect(g).connect(this.layers.fid);
    const a = this._osc('sawtooth', fr, t, end, 7, lp);
    const b = this._osc('sawtooth', fr, t, end, -7, lp);
    const sq = c.createGain(); sq.gain.value = 0.3; sq.connect(lp);
    this._osc('square', fr, t, end, 0, sq);
    if (dur > 0.25) {
      const vo = c.createOscillator(); vo.frequency.value = 5.6;
      const vg = c.createGain();
      vg.gain.setValueAtTime(0, t); vg.gain.setValueAtTime(0, t + 0.12); vg.gain.linearRampToValueAtTime(11, t + 0.3);
      vo.connect(vg); vg.connect(a.detune); vg.connect(b.detune);
      vo.start(t); vo.stop(end);
      this._noiseHit(t, 0.05, this.layers.fid, 'bandpass', 3200, 2400, 1, peak * 0.1);
    }
  }

  // tin whistle: sine + soft 2nd harmonic + breath noise, chiff on attack
  _whistle(t, m, dur, peak) {
    if (!this._alloc(t, dur, false)) return;
    const c = this.ctx, end = t + dur + 0.06, fr = mtof(m);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak * 1.2, t + 0.02); g.gain.linearRampToValueAtTime(peak, t + 0.07);
    g.gain.setValueAtTime(peak, Math.max(t + 0.07, t + dur - 0.04)); g.gain.linearRampToValueAtTime(0, t + dur + 0.04);
    g.connect(this.layers.whs);
    this._osc('sine', fr, t, end, 0, g);
    const h = c.createGain(); h.gain.value = 0.14; h.connect(g);
    this._osc('triangle', fr * 2, t, end, 3, h);
    if (dur > 0.08) {
      const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = Math.min(fr * 2.2, 7000); f.Q.value = 4;
      const ng = c.createGain(); ng.gain.value = 0.3;
      src.connect(f).connect(ng).connect(g);
      src.start(t, Math.random() * 0.5); src.stop(end);
    }
  }

  _gtr(t, m, peak, dec) {
    if (!this._alloc(t, dec, false)) return;
    const c = this.ctx, fr = mtof(m), end = t + dec + 0.05;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(m < 50 ? 1400 : 3000, t); f.frequency.exponentialRampToValueAtTime(600, t + dec * 0.7);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
    f.connect(g).connect(this.layers.gtr);
    this._osc('sawtooth', fr, t, end, 0, f);
    this._osc('triangle', fr * 2, t, end, 5, f);
  }

  _strum(t, notes, peak, down, dec) {
    const n = notes.length;
    for (let i = 0; i < n; i++) this._gtr(t + (down ? i : n - 1 - i) * 0.011, notes[i], peak * (down ? 1 : 0.85), dec);
  }

  // bodhran: pitched-down skin thump + skin rattle; 'tip' = light stick tap
  _bod(t, vel, kind) {
    if (!this._alloc(t, 0.4, true)) return;
    const c = this.ctx, L = this.layers.bod, dum = kind === 'dum';
    const f0 = dum ? 150 : 230, f1 = dum ? 82 : 170, dur = dum ? 0.3 : 0.12;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f0 * (1 + (Math.random() - 0.5) * 0.03), t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime((dum ? 0.42 : 0.17) * vel, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(L); o.start(t); o.stop(t + dur + 0.03);
    this._noiseHit(t, dum ? 0.09 : 0.05, L, 'bandpass', dum ? 1200 : 2200, dum ? 700 : 1500, 1.1, (dum ? 0.12 : 0.07) * vel);
  }

  _stab(t, m, peak) {
    if (!this._alloc(t, 0.4, true)) return;
    const c = this.ctx, end = t + 0.4;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(500, end); f.Q.value = 3;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.11 * peak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, end);
    f.connect(g).connect(this.layers.stab);
    for (const off of [0, 1, 6]) this._osc('sawtooth', mtof(m + off), t, end + 0.03, off * 3, f);
  }

  _noiseHit(t, dur, layer, type, f0, f1, q, peak) {
    const c = this.ctx, src = c.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(layer);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.03);
  }

  _drum(t, kind, vel, prio) {
    if (!this._alloc(t, 0.6, true)) return;
    const c = this.ctx, L = this.layers.drum;
    const P = {
      low:  { f0: 125, f1: 46, dur: 0.55, gain: 0.55, click: 1600 },
      mid:  { f0: 175, f1: 80, dur: 0.35, gain: 0.35, click: 2000 },
      high: { f0: 250, f1: 140, dur: 0.22, gain: 0.28, click: 2800 },
    }[kind];
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(P.f0 * (1 + (Math.random() - 0.5) * 0.04), t);
    o.frequency.exponentialRampToValueAtTime(P.f1, t + P.dur * 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(P.gain * vel, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + P.dur);
    o.connect(g).connect(L); o.start(t); o.stop(t + P.dur + 0.03);
    this._noiseHit(t, 0.05, L, 'bandpass', P.click, P.click * 0.6, 1.2, 0.18 * vel);
    if (kind === 'low') this._noiseHit(t, 0.18, L, 'lowpass', 400, 80, 0.7, 0.18 * vel);
  }

  _hat(t, peak) {
    if (!this._alloc(t, 0.05, false)) return;
    this._noiseHit(t, 0.045, this.layers.hat, 'highpass', 7500, 6500, 0.7, peak);
  }

  _swell(t, dur, peak) {
    if (!this._alloc(t, dur, true)) return;
    const c = this.ctx, src = c.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9;
    f.frequency.setValueAtTime(1500, t); f.frequency.exponentialRampToValueAtTime(7000, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.3);
    src.connect(f).connect(g).connect(this.layers.drum);
    src.start(t); src.stop(t + dur * 1.3 + 0.05);
  }
}

Music.errors = []; // swallowed scheduler exceptions (for tests)
