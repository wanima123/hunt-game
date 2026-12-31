// Synthesised sound effects + ambient bed (Web Audio, no assets).
// Graph: sources -> sfxBus -> master -> compressor -> destination
//        music (music.js) -> musicBus -> master
//        reverbIn -> convolver(generated IR) -> reverbOut -> sfxBus
// All public methods are safe no-ops before init() and never throw.
import { Music, makeImpulse } from './music.js';

const rnd = (a, b) => a + Math.random() * (b - a);

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.reverbIn = null;
    this.noiseBuf = null;
    this.music = null;
    this.vol = { master: 0.55, music: 0.6, sfx: 1 };
    this._live = 0;
    this._amb = null;
    this._wantAmbient = false;
    this._wantMusic = null;
    this._stepFlip = 1;
  }

  init() {
    try {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const c = new AC();
      this.ctx = c;
      this.master = c.createGain();
      this.master.gain.value = this.vol.master;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      this.comp = comp;
      // soft clipper as a last-resort limiter (output can never exceed ~0.95)
      const clip = c.createWaveShaper();
      const cv = new Float32Array(2048);
      for (let i = 0; i < 2048; i++) cv[i] = Math.tanh((i / 1023.5 - 1) * 1.2) * 0.95 / Math.tanh(1.2) * 0.99;
      clip.curve = cv;
      this.master.connect(comp).connect(clip).connect(c.destination);
      this.clip = clip;
      this.sfxBus = c.createGain(); this.sfxBus.gain.value = this.vol.sfx; this.sfxBus.connect(this.master);
      this.musicBus = c.createGain(); this.musicBus.gain.value = this.vol.music; this.musicBus.connect(this.master);
      // reverb
      this.reverbIn = c.createGain();
      const conv = c.createConvolver(); conv.buffer = makeImpulse(c, 2.8, 2.4);
      const rOut = c.createGain(); rOut.gain.value = 0.6;
      this.reverbIn.connect(conv).connect(rOut).connect(this.sfxBus);
      // noise buffer (2s, looped)
      const len = c.sampleRate * 2;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.music = new Music(c, this.musicBus);
      if (c.state === 'suspended') c.resume();
      if (this._wantMusic) this.music.setState(this._wantMusic);
      if (this._wantAmbient) this.ambient(true);
    } catch (e) { /* audio unavailable */ }
  }

  get ok() { return !!this.ctx && !!this.noiseBuf; }

  setVolumes(v = {}) {
    if (typeof v.master === 'number') this.vol.master = v.master;
    if (typeof v.music === 'number') this.vol.music = v.music;
    if (typeof v.sfx === 'number') this.vol.sfx = v.sfx;
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.03);
    this.musicBus.gain.setTargetAtTime(this.vol.music, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(this.vol.sfx, t, 0.03);
  }

  // Convenience: set music state, remembered until init().
  musicState(s) { this._wantMusic = s; if (this.music) this.music.setState(s); }
  victoryJingle() { this.musicState('victory'); }

  // ---- helpers ----
  _att(dist) {
    if (!(dist > 0)) return 1;
    return Math.max(0.05, 1 / (1 + dist * 0.11));
  }
  _wet(node, rev) {
    if (rev > 0 && this.reverbIn) { const s = this.ctx.createGain(); s.gain.value = rev; node.connect(s).connect(this.reverbIn); }
  }
  _noise(t, dur, { type = 'lowpass', f0 = 2000, f1 = 300, q = 1, gain = 0.5, attack = 0.005, pan = 0, dist = 0, rev = 0, rate = 0 } = {}) {
    if (this._live > 70) return;
    const g0 = gain * this._att(dist);
    if (g0 < 0.002) return;
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    src.playbackRate.value = rate || rnd(0.8, 1.2);
    const flt = c.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(Math.max(20, f0), t); flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(g0, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = src.connect(flt).connect(g);
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    node.connect(this.sfxBus);
    this._wet(node, rev * this._att(dist));
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
    this._live++; src.onended = () => { this._live--; };
  }
  _tone(t, dur, { type = 'sine', f0 = 100, f1 = 40, gain = 0.5, attack = 0.003, dist = 0, rev = 0, pan = 0 } = {}) {
    if (this._live > 70) return;
    const g0 = gain * this._att(dist);
    if (g0 < 0.002) return;
    const c = this.ctx;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(g0, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o.connect(g);
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    node.connect(this.sfxBus);
    this._wet(node, rev * this._att(dist));
    o.start(t); o.stop(t + dur + 0.05);
    this._live++; o.onended = () => { this._live--; };
  }

  // ---- combat ----
  swing(heavy = 1, dist = 0) {
    if (!this.ok) return; const t = this.ctx.currentTime;
    const r = rnd(0.85, 1.2), d = 0.24 * heavy;
    const pan = rnd(-0.2, 0.2);
    this._noise(t, d, { type: 'bandpass', f0: 450 * r, f1: 2600 * r, q: 1.6, gain: 0.22, attack: d * 0.35, pan, dist });
    // metallic ring of the blade edge
    this._noise(t + d * 0.1, d * 0.9, { type: 'bandpass', f0: 3200 * r, f1: 5600 * r, q: 14, gain: 0.07, attack: d * 0.4, pan, dist });
    this._tone(t, d, { type: 'triangle', f0: 1500 * r, f1: 2900 * r, gain: 0.015, attack: d * 0.4, dist });
  }
  // Crisp metallic "shakin" for a perfect evade: fast bright swish + two high blade rings.
  shakin() {
    if (!this.ok) return; const t = this.ctx.currentTime;
    this._noise(t, 0.12, { type: 'highpass', f0: 3000, f1: 7500, q: 0.8, gain: 0.8, attack: 0.004 });
    this._noise(t, 0.08, { type: 'bandpass', f0: 1800, f1: 4200, q: 1.2, gain: 0.45, attack: 0.003 });
    this._tone(t + 0.01, 0.5, { type: 'sine', f0: 3900, f1: 3700, gain: 0.32, attack: 0.002, rev: 0.35 });
    this._tone(t + 0.03, 0.6, { type: 'sine', f0: 5850, f1: 5600, gain: 0.18, attack: 0.002, rev: 0.35 });
    this._tone(t, 0.15, { type: 'triangle', f0: 2400, f1: 5200, gain: 0.16, attack: 0.003 });
  }
  hit(strength = 1, weak = false, dist = 0) {
    if (!this.ok) return; const t = this.ctx.currentTime;
    const s = Math.min(2.2, Math.max(0.2, strength)), r = rnd(0.88, 1.15), pan = rnd(-0.15, 0.15);
    this._tone(t, 0.22 + s * 0.1, { f0: (150 + s * 12) * r, f1: 38 * r, gain: 0.7 * Math.min(1, 0.6 + s * 0.3), dist, pan });
    this._noise(t, 0.16 + s * 0.07, { type: 'lowpass', f0: (weak ? 5200 : 3000) * rnd(0.8, 1.3), f1: 260, gain: 0.5, dist, pan });
    this._noise(t, 0.07, { type: 'highpass', f0: 3000 * r, f1: 2000, gain: weak ? 0.3 : 0.16, dist, pan });
    if (s > 1.2) this._tone(t, 0.5, { type: 'triangle', f0: 75 * r, f1: 28, gain: 0.4, dist });
    if (s >= 1.5) {
      this._tone(t, 0.7, { type: 'sine', f0: 62 * r, f1: 24, gain: 0.55, dist, rev: 0.08 });
      for (let i = 0; i < 3; i++) // crunch: rapid crackle bursts
        this._noise(t + 0.008 + i * rnd(0.018, 0.03), 0.05, { type: 'bandpass', f0: rnd(1400, 3200), f1: 700, q: 2.5, gain: 0.22, dist, pan });
    }
    if (weak) { // weak-point sparkle
      const base = rnd(1900, 2300);
      [1, 1.5, 2, 2.67].forEach((k, i) => this._tone(t + 0.015 + i * 0.03, 0.3, { f0: base * k, f1: base * k * 1.01, gain: 0.07, attack: 0.002, dist, rev: 0.35, pan }));
    }
  }
  roll(dist = 0) { if (!this.ok) return; const t = this.ctx.currentTime; this._noise(t, 0.35, { type: 'lowpass', f0: rnd(700, 1100), f1: 150, gain: 0.22, attack: 0.04, dist, pan: rnd(-0.1, 0.1) }); }
  step(gain = 0.08, dist = 0) {
    if (!this.ok) return; const t = this.ctx.currentTime;
    this._stepFlip = -this._stepFlip;
    this._noise(t, rnd(0.07, 0.11), { type: 'lowpass', f0: rnd(550, 950), f1: 110, gain, dist, pan: this._stepFlip * 0.08 });
  }
  stomp(s = 1, dist = 0) {
    if (!this.ok) return; const t = this.ctx.currentTime, r = rnd(0.9, 1.12);
    this._tone(t, 0.4, { f0: 72 * r, f1: 25, gain: 0.5 * s, dist });
    this._noise(t, 0.3, { type: 'lowpass', f0: rnd(400, 650), f1: 80, gain: 0.35 * s, dist });
    if (s > 0.6) this._noise(t, 0.12, { type: 'bandpass', f0: 1500, f1: 600, q: 1.5, gain: 0.1 * s, dist });
  }
  land(strength = 1, dist = 0) {
    if (!this.ok) return; const t = this.ctx.currentTime, s = Math.min(2, Math.max(0.2, strength)), r = rnd(0.9, 1.1);
    this._tone(t, 0.55, { f0: 85 * r, f1: 26, gain: 0.6 * Math.min(1, s), dist, rev: 0.1 });
    this._tone(t, 0.9, { type: 'triangle', f0: 52 * r, f1: 22, gain: 0.35 * s, dist });
    this._noise(t, 0.45, { type: 'lowpass', f0: rnd(800, 1200), f1: 60, gain: 0.4 * Math.min(1.3, s), dist, rev: 0.12 });
    this._noise(t + 0.02, 0.25, { type: 'bandpass', f0: 1800, f1: 500, q: 1, gain: 0.12 * s, dist }); // gravel / dust
  }
  explode(dist = 0) {
    if (!this.ok) return; const t = this.ctx.currentTime, r = rnd(0.9, 1.1);
    this._noise(t, 1.5, { type: 'lowpass', f0: 7000 * r, f1: 110, gain: 0.75, attack: 0.008, dist, rev: 0.45, rate: 0.8 });
    this._tone(t, 0.9, { f0: 95 * r, f1: 26, gain: 0.8, dist, rev: 0.15 });
    this._tone(t, 1.3, { type: 'triangle', f0: 55, f1: 20, gain: 0.45, dist });
    this._noise(t + 0.08, 2.2, { type: 'lowpass', f0: 320, f1: 50, gain: 0.4, attack: 0.15, dist, rev: 0.3, rate: 0.6 }); // rumble
    for (let i = 0; i < 5; i++) // debris crackle
      this._noise(t + 0.15 + i * rnd(0.05, 0.14), 0.07, { type: 'bandpass', f0: rnd(1200, 3600), f1: 600, q: 2, gain: 0.14, dist, pan: rnd(-0.5, 0.5) });
  }
  partBreak(dist = 0) {
    if (!this.ok) return; const t = this.ctx.currentTime, r = rnd(0.9, 1.12);
    for (let i = 0; i < 4; i++)
      this._noise(t + i * rnd(0.012, 0.03), 0.07, { type: 'bandpass', f0: rnd(1200, 2800), f1: 500, q: 3, gain: 0.35, dist });
    this._tone(t, 0.3, { type: 'triangle', f0: 190 * r, f1: 60, gain: 0.45, dist });
    this._noise(t, 0.3, { type: 'lowpass', f0: 2500, f1: 200, gain: 0.35, dist });
    [1568, 2349].forEach((f, i) => this._tone(t + 0.05 + i * 0.06, 0.5, { f0: f * r, f1: f * r, gain: 0.09, attack: 0.002, dist, rev: 0.5 }));
  }

  // ---- UI / player ----
  charge(level, dist = 0) {
    if (!this.ok) return; const t = this.ctx.currentTime;
    const f = [0, 520, 660, 880][level] || 880;
    this._tone(t, 0.35, { type: 'triangle', f0: f, f1: f * 1.01, gain: 0.25, dist });
    this._tone(t + 0.04, 0.3, { f0: f * 2, f1: f * 2, gain: 0.08, dist, rev: 0.2 });
  }
  heal() {
    if (!this.ok) return; const t = this.ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => this._tone(t + i * 0.07, 0.45, { f0: f, f1: f, gain: 0.13, rev: 0.3 }));
  }
  hurt(dist = 0) {
    if (!this.ok) return; const t = this.ctx.currentTime, r = rnd(0.9, 1.15);
    this._tone(t, 0.2, { type: 'square', f0: 220 * r, f1: 90, gain: 0.12, dist });
    this._noise(t, 0.2, { f0: 2000 * r, f1: 200, gain: 0.4, dist });
    this._tone(t, 0.3, { f0: 110, f1: 40, gain: 0.35, dist });
  }
  tell(dist = 0) { if (!this.ok) return; const t = this.ctx.currentTime; this._tone(t, 0.5, { type: 'sawtooth', f0: 90, f1: 60, gain: 0.08, attack: 0.1, dist, rev: 0.1 }); }

  roar(dist = 0) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime, dur = 2.3, att = this._att(dist);
    if (att < 0.03 || this._live > 60) return;
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 5); }
    shaper.curve = curve;
    const lfo = c.createOscillator(); lfo.frequency.value = rnd(21, 27);
    const lg = c.createGain(); lg.gain.value = 14; lfo.connect(lg);
    const base = rnd(0.92, 1.08);
    const oscs = [];
    for (const det of [0, 5, -9]) {
      const o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(105 * base + det, t);
      o.frequency.linearRampToValueAtTime(155 * base + det, t + 0.35);
      o.frequency.linearRampToValueAtTime(78 * base + det, t + dur);
      lg.connect(o.frequency); o.connect(shaper); o.start(t); o.stop(t + dur + 0.05); oscs.push(o);
    }
    // formant sweep: two parallel bandpasses ("aah" -> "ooh")
    const mix = c.createGain();
    const mk = (f0, f1, f2, q, gv) => {
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(f0, t); bp.frequency.linearRampToValueAtTime(f1, t + 0.5); bp.frequency.linearRampToValueAtTime(f2, t + dur);
      const g = c.createGain(); g.gain.value = gv;
      shaper.connect(bp).connect(g).connect(mix);
    };
    mk(380, 850, 450, 4, 1.0); mk(1000, 1700, 800, 5, 0.7); mk(2400, 2800, 1800, 6, 0.25);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.5 * att, t + 0.14);
    env.gain.setValueAtTime(0.5 * att, t + dur * 0.55); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // amplitude tremble
    const trem = c.createGain(); trem.gain.value = 0.85;
    const tl = c.createOscillator(); tl.frequency.value = 9; const tlg = c.createGain(); tlg.gain.value = 0.15; tl.connect(tlg).connect(trem.gain);
    tl.start(t); tl.stop(t + dur + 0.05);
    mix.connect(trem).connect(env).connect(this.sfxBus);
    this._wet(env, 0.7);
    lfo.start(t); lfo.stop(t + dur + 0.05);
    this._live += 5; oscs[0].onended = () => { this._live -= 5; };
    // sub layer + breath + tail
    this._tone(t, dur * 0.9, { f0: 52 * base, f1: 33, gain: 0.5, attack: 0.1, dist, rev: 0.2 });
    this._noise(t, dur, { type: 'bandpass', f0: 1400, f1: 500, q: 0.8, gain: 0.28, attack: 0.18, dist, rev: 0.4 });
  }

  // ---- ambient bed ----
  ambient(on) {
    try {
      this._wantAmbient = !!on;
      if (!this.ok) return;
      if (on && !this._amb) this._ambStart();
      else if (!on && this._amb) this._ambStop();
    } catch (e) { /* ignore */ }
  }
  _ambStart() {
    const c = this.ctx, t = c.currentTime;
    const out = c.createGain(); out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(1, t + 2.5); out.connect(this.sfxBus);
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = 0.7;
    const lp = c.createBiquadFilter(); lp.type = 'bandpass'; lp.Q.value = 0.6; lp.frequency.value = 520;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = c.createGain(); lfoG.gain.value = 260; lfo.connect(lfoG).connect(lp.frequency);
    const g = c.createGain(); g.gain.value = 0.05;
    const lfo2 = c.createOscillator(); lfo2.frequency.value = 0.13;
    const lfo2G = c.createGain(); lfo2G.gain.value = 0.025; lfo2.connect(lfo2G).connect(g.gain);
    src.connect(lp).connect(g).connect(out);
    src.start(t); lfo.start(t); lfo2.start(t);
    const amb = { out, src, lfo, lfo2, timer: null, alive: true };
    const next = () => {
      if (!amb.alive) return;
      try { this._critter(); } catch (e) {}
      amb.timer = setTimeout(next, rnd(2500, 8000));
    };
    amb.timer = setTimeout(next, rnd(1500, 4000));
    this._amb = amb;
  }
  _ambStop() {
    const a = this._amb; this._amb = null;
    a.alive = false; clearTimeout(a.timer);
    const c = this.ctx, t = c.currentTime;
    a.out.gain.cancelScheduledValues(t); a.out.gain.setTargetAtTime(0, t, 0.3);
    const end = t + 1.6;
    try { a.src.stop(end); a.lfo.stop(end); a.lfo2.stop(end); } catch (e) {}
  }
  _critter() {
    if (!this.ok || this._live > 50) return;
    const c = this.ctx, t = c.currentTime + 0.02, pan = rnd(-0.8, 0.8);
    if (Math.random() < 0.7) { // bird: a few short falling/rising chirps
      const n = 2 + Math.floor(Math.random() * 4), base = rnd(2200, 4200), up = Math.random() < 0.5;
      for (let i = 0; i < n; i++) {
        const tt = t + i * rnd(0.09, 0.15), f = base * rnd(0.92, 1.1);
        this._tone(tt, 0.07, { f0: up ? f : f * 1.35, f1: up ? f * 1.35 : f, gain: 0.018, attack: 0.012, pan, rev: 0.25 });
      }
    } else { // insect: amplitude-pulsed high sine
      const f = rnd(4000, 5200), n = 6 + Math.floor(Math.random() * 6);
      for (let i = 0; i < n; i++) this._tone(t + i * 0.055, 0.035, { f0: f, f1: f * 0.99, gain: 0.008, attack: 0.008, pan });
    }
  }
}

Sfx.errors = []; // swallowed exceptions (inspected by tests/audio_test.mjs)
// Safety net: no public method may ever throw.
for (const name of ['init', 'setVolumes', 'musicState', 'victoryJingle', 'swing', 'hit', 'roll', 'step', 'stomp', 'land', 'explode', 'partBreak', 'charge', 'heal', 'hurt', 'tell', 'roar', 'shakin']) {
  const orig = Sfx.prototype[name];
  Sfx.prototype[name] = function (...a) { try { return orig.apply(this, a); } catch (e) { Sfx.errors.push(name + ': ' + (e && e.message)); return undefined; } };
}
