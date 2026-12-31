// 2D minimap drawn from world.mapShapes: areas with numbers, corridors,
// the hunter (arrow) and the monster (once spotted). North-up, whole map.
const INK = '#f4ead8', GOLD = '#e7b04a';

export class Minimap {
  constructor(root, world) {
    this.world = world;
    this.root = root;
    root.innerHTML = '<canvas></canvas><div class="mm-area"></div>';
    this.canvas = root.querySelector('canvas');
    this.label = root.querySelector('.mm-area');
    this.ctx = this.canvas.getContext('2d');
    this.size = 0;
    this.base = null;
    this._area = -1;
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const css = this.root.clientWidth || 130;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.size = css;
    this.canvas.width = this.canvas.height = Math.round(css * dpr);
    this.canvas.style.width = this.canvas.style.height = css + 'px';
    this.dpr = dpr;
    this._buildBase();
  }
  // World (x,z) → canvas px. +z is drawn upward so area 1 (south) sits at the bottom.
  _map(x, z) {
    const b = this.world.bounds;
    const w = b.maxX - b.minX, h = b.maxZ - b.minZ;
    const s = (this.canvas.width * 0.9) / Math.max(w, h);
    const ox = (this.canvas.width - w * s) / 2, oy = (this.canvas.height - h * s) / 2;
    return [ox + (x - b.minX) * s, this.canvas.height - (oy + (z - b.minZ) * s)];
  }
  _scale() {
    const b = this.world.bounds;
    return (this.canvas.width * 0.9) / Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
  }
  _buildBase() {
    const W = this.world;
    if (!W.mapShapes || !W.bounds) return;
    const c = document.createElement('canvas');
    c.width = c.height = this.canvas.width;
    const g = c.getContext('2d');
    const s = this._scale();
    g.lineJoin = g.lineCap = 'round';
    // corridors
    g.strokeStyle = 'rgba(214,196,150,0.55)';
    for (const cor of W.mapShapes.corridors || []) {
      g.lineWidth = Math.max(3, cor.width * s);
      g.beginPath();
      cor.points.forEach(([x, z], i) => { const [px, py] = this._map(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      g.stroke();
    }
    // areas
    for (const a of W.mapShapes.areas || []) {
      g.beginPath();
      if (a.poly && a.poly.length > 2) a.poly.forEach(([x, z], i) => { const [px, py] = this._map(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      else { const [px, py] = this._map(a.cx, a.cz); g.arc(px, py, a.r * s, 0, Math.PI * 2); }
      g.closePath();
      g.fillStyle = a.id === W.nestArea ? 'rgba(120,70,48,0.72)' : 'rgba(84,96,62,0.72)';
      g.fill();
      g.strokeStyle = 'rgba(244,234,216,0.55)';
      g.lineWidth = 1.2 * this.dpr;
      g.stroke();
      const [px, py] = this._map(a.cx, a.cz);
      g.fillStyle = 'rgba(244,234,216,0.85)';
      g.font = `700 ${Math.round(11 * this.dpr)}px system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(a.id), px, py);
    }
    this.base = c;
  }
  update(player, monster, showMonster, mate) {
    const g = this.ctx, W = this.world;
    if (!this.base || !player) return;
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.base, 0, 0);
    const d = this.dpr;
    if (monster && showMonster) {
      const [mx, my] = this._map(monster.pos.x, monster.pos.z);
      g.beginPath(); g.arc(mx, my, 5.5 * d, 0, Math.PI * 2);
      g.fillStyle = monster.dead ? '#8a8378' : monster.enraged > 0 ? '#ff5a3a' : '#d9773f';
      g.fill(); g.strokeStyle = '#1a1208'; g.lineWidth = 1.5 * d; g.stroke();
      if (monster.state === 'sleep') { g.fillStyle = INK; g.font = `700 ${Math.round(9 * d)}px system-ui`; g.fillText('z', mx + 7 * d, my - 6 * d); }
    }
    if (mate) {
      const [hx, hy] = this._map(mate.pos.x, mate.pos.z);
      g.beginPath(); g.arc(hx, hy, 4 * d, 0, Math.PI * 2);
      g.fillStyle = '#7fd3ea'; g.fill(); g.strokeStyle = '#1a1208'; g.lineWidth = 1.2 * d; g.stroke();
    }
    // Hunter arrow (yaw 0 = +z = up on the map)
    const [px, py] = this._map(player.pos.x, player.pos.z);
    g.save(); g.translate(px, py); g.rotate(Math.PI + player.yaw);
    g.beginPath(); g.moveTo(0, 6.5 * d); g.lineTo(4.5 * d, -4.5 * d); g.lineTo(0, -2 * d); g.lineTo(-4.5 * d, -4.5 * d); g.closePath();
    g.fillStyle = GOLD; g.fill(); g.strokeStyle = '#1a1208'; g.lineWidth = 1.2 * d; g.stroke();
    g.restore();
    // Area label
    const a = W.areaAt ? W.areaAt(player.pos.x, player.pos.z) : 0;
    if (a !== this._area) {
      this._area = a;
      const info = (W.areas || []).find((x) => x.id === a);
      this.label.textContent = info ? `エリア${info.id}　${info.name}` : '移動中';
    }
  }
}
