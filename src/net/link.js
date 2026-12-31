// CoopLink: two browsers connected directly (WebRTC through PeerJS), found by a 4-digit room code.
//   const link = new CoopLink({ loadout, onStatus(status, detail), onReady(mateLoadout), onSnap(packet), onHit(m), onResult(m), onGone(reason) });
//   await link.host() | link.join('1234');  link.send(packet);  link.close();
// status: 'opening' | 'waiting' (detail = code) | 'joining' | 'ready' | 'error' (detail = message key)
// Everything that arrives is untrusted input: it is validated here or in remote.js before use.
import { WEAPON_MODULES } from '../player/weapons/index.js';

export const PROTO = 2; // raise when the packet format changes: both sides must run the same version
const PREFIX = `hunt-sabiryu-v1-`;
const JOIN_TIMEOUT = 20000, SILENCE = 15000;

let lib = null;
function loadPeer() {
  if (globalThis.Peer) return Promise.resolve();
  lib ||= new Promise((ok, ng) => {
    const s = document.createElement('script');
    s.src = new URL('../../lib/peerjs.min.js', import.meta.url).href;
    s.onload = ok;
    s.onerror = () => { lib = null; s.remove(); ng(new Error('load')); };
    document.head.append(s);
  });
  return lib;
}

function peerOptions() {
  // Local development only: ?peerport=9000 uses a PeerServer on this machine.
  const port = +new URLSearchParams(location.search).get('peerport');
  return port && location.hostname === 'localhost' ? { host: 'localhost', port, path: '/', secure: false } : {};
}

const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const color = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);

// Only looks matter for the partner; stats are not taken over.
function cleanLoadout(lo) {
  const type = Object.hasOwn(WEAPON_MODULES, lo?.weapon?.type) ? lo.weapon.type : 'greatsword';
  return {
    weapon: { id: 'mate', type, name: '', color: color(lo?.weapon?.color) },
    armor: { id: 'mate', name: '', tier: num(lo?.armor?.tier, 1, 3, 1), color: color(lo?.armor?.color) },
  };
}

export class CoopLink {
  constructor(opts) {
    this.o = opts;
    this.peer = null; this.conn = null; this.code = ''; this.isHost = false;
    this.ready = false; this.closed = false; this.ping = 0; this.lastRecv = 0; this.tries = 0;
    this._onVis = () => this._wake();
    this._onHide = () => this._bye();
    document.addEventListener('visibilitychange', this._onVis);
    addEventListener('pagehide', this._onHide);
    this.beat = setInterval(() => this._beat(), 1000);
    this.greet = setInterval(() => this._hello(), 400);
  }

  async host() {
    this.isHost = true;
    this._status('opening');
    if (!await this._load()) return;
    this._openRoom();
  }

  async join(code) {
    this.code = code;
    this._status('joining');
    this.joinTimer = setTimeout(() => { if (!this.ready) this._fail('timeout'); }, JOIN_TIMEOUT);
    if (!await this._load()) return;
    this._newPeer(undefined, () => this._attach(this.peer.connect(PREFIX + code, { reliable: false, serialization: 'json' })));
  }

  send(msg) {
    const c = this.conn;
    if (!c?.open || (c.dataChannel?.bufferedAmount || 0) > 32768) return false;
    try { c.send(msg); return true; } catch { return false; }
  }

  get silentFor() { return this.lastRecv ? performance.now() - this.lastRecv : 0; }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.beat); clearInterval(this.greet); clearTimeout(this.joinTimer);
    document.removeEventListener('visibilitychange', this._onVis);
    removeEventListener('pagehide', this._onHide);
    this._bye();
    const p = this.peer;
    setTimeout(() => p?.destroy(), 250); // let the goodbye leave first
  }

  // ---- internals
  _status(s, d) { if (!this.closed) this.o.onStatus?.(s, d); }
  _fail(key) { if (this.closed) return; this._status('error', key); this.close(); }
  _bye() { this.send({ t: 'bye' }); }

  async _load() {
    try { await loadPeer(); } catch { this._fail('load'); }
    return !this.closed;
  }

  _openRoom() {
    this.code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
    this._newPeer(PREFIX + this.code, () => { if (!this.ready) this._status('waiting', this.code); });
    this.peer.on('connection', (c) => {
      if (this.conn) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); }); return; }
      this._attach(c);
    });
  }

  _newPeer(id, onOpen) {
    const p = this.peer = id ? new globalThis.Peer(id, peerOptions()) : new globalThis.Peer(peerOptions());
    let opened = false;
    p.on('open', () => { if (this.closed) return; this.tries = 0; if (!opened || this.isHost) onOpen(); opened = true; });
    p.on('error', (e) => {
      if (this.closed || p !== this.peer) return;
      if (e.type === 'unavailable-id' && !opened && this.tries++ < 5) { p.destroy(); this._openRoom(); return; }
      if (e.type === 'peer-unavailable') { this._fail('noroom'); return; }
      if (this.ready) return; // the direct link does not need the server any more
      if (e.type === 'browser-incompatible') { this._fail('browser'); return; }
      if (e.type === 'webrtc' || e.type === 'negotiation-failed') { if (!this.isHost) this._fail('nat'); return; }
      if (!opened || !this.isHost) this._fail('server');
    });
    // The room must stay findable: go back online when the phone drops the server connection.
    p.on('disconnected', () => { if (!this.closed && this.isHost && opened && p === this.peer) setTimeout(() => this._reconnect(), Math.min(8000, 1000 * 2 ** this.tries++)); });
  }

  _reconnect() { const p = this.peer; if (!this.closed && p && !p.destroyed && p.disconnected) try { p.reconnect(); } catch { /* next try */ } }

  _wake() {
    if (document.visibilityState !== 'visible') { this.hiddenAt = performance.now(); return; }
    const away = performance.now() - (this.hiddenAt ?? performance.now());
    if (this.ready) this.lastRecv = Math.max(this.lastRecv, performance.now() - SILENCE + 5000); // give the partner a moment to answer
    // iOS freezes sockets in the background without closing them: start a fresh one.
    if (this.isHost && away > 2000 && this.peer?.open && !this.peer.disconnected) this.peer.disconnect();
  }

  // The first message on a fresh channel can get lost: repeat the greeting until it is confirmed.
  _hello() { if (this.conn && !this.greeted) this.send({ t: 'hello', v: PROTO, lo: this.o.loadout }); }

  _attach(c) {
    this.conn = c;
    this.helloed = this.greeted = false;
    const mine = (fn) => (...a) => { if (this.conn === c && !this.closed) fn(...a); };
    c.on('open', mine(() => { this.lastRecv = performance.now(); this._hello(); }));
    c.on('data', mine((m) => this._recv(m)));
    c.on('close', mine(() => this._drop('closed')));
    c.on('error', mine(() => { if (this.ready) this._drop('closed'); else if (!this.isHost) this._fail('nat'); else this._drop('closed'); }));
    if (this.isHost) setTimeout(mine(() => { if (!this.helloed) this._drop('closed'); }), JOIN_TIMEOUT); // half-open visitor: free the seat
  }

  _recv(m) {
    if (!m || typeof m !== 'object') return;
    this.lastRecv = performance.now();
    switch (m.t) {
      case 'hello':
        if (this.helloed) { this.send({ t: 'ok' }); return; }
        if (m.v !== PROTO) { this.send({ t: 'ver' }); if (this.isHost) setTimeout(() => this._drop('closed'), 300); else this._fail('version'); return; }
        this.send({ t: 'ok' });
        this.helloed = this.ready = true;
        clearTimeout(this.joinTimer);
        this._status('ready');
        this.o.onReady?.(cleanLoadout(m.lo));
        return;
      case 'ok': this.greeted = true; return;
      case 's': if (this.ready) this.o.onSnap?.(m); return;
      case 'h': if (this.ready) this.o.onHit?.(m); return;
      case 'r': if (this.ready) this.o.onResult?.(m); return;
      case 'p': if (Number.isFinite(m.c)) this.send({ t: 'q', c: m.c }); return;
      case 'q': if (Number.isFinite(m.c)) this.ping = num(performance.now() - m.c, 0, 9999, 0); return;
      case 'bye': this._drop('left'); return;
      case 'full': if (!this.isHost) this._fail('full'); return;
      case 'ver': if (!this.isHost) this._fail('version'); return;
      default:
    }
  }

  // The partner is gone. The host keeps the room open so that they can come back with the same code.
  _drop(reason) {
    const c = this.conn, was = this.ready;
    if (!c) return;
    this.conn = null; this.ready = false; this.lastRecv = 0;
    setTimeout(() => c.close(), 50);
    if (was) this.o.onGone?.(reason);
    if (!this.isHost) { if (was) this.close(); else this._fail('nat'); }
  }

  _beat() {
    if (!this.ready) return;
    this.send({ t: 'p', c: performance.now() });
    if (document.visibilityState === 'visible' && this.silentFor > SILENCE) this._drop('timeout');
  }
}
