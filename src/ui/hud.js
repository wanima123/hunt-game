// HUD overlay (DOM).
export class Hud {
  constructor(root) {
    this.root = root;
    root.innerHTML = `
      <div class="bars">
        <div class="bar hp"><div class="red"></div><div class="fill"></div></div>
        <div class="bar st"><div class="fill"></div></div>
      </div>
      <div class="charge"><span></span><span></span><span></span></div>
      <div class="items"><div class="slot"><div class="potion"></div><b class="pc">5</b></div><small>R / Ⓧ</small></div>
      <div class="lock"></div>
      <div class="boss"><div class="name">Rathgore <small>(仮)</small></div><div class="bar mhp"><div class="fill"></div></div></div>
      <div class="banner"></div>
      <div class="debug"></div>
      <div class="prompt"></div>`;
    this.$ = (s) => root.querySelector(s);
    this.hpFill = this.$('.hp .fill'); this.hpRed = this.$('.hp .red'); this.stFill = this.$('.st .fill');
    this.chargePips = root.querySelectorAll('.charge span');
    this.pc = this.$('.pc');
    this.lockEl = this.$('.lock');
    this.mhp = this.$('.mhp .fill');
    this.banner = this.$('.banner');
    this.debugEl = this.$('.debug');
    this.promptEl = this.$('.prompt');
    this._prompt = null;
    this.bannerT = 0;
    this._compact = matchMedia('(max-height: 430px)');
  }
  update(player, monster, lockScreen, dt, debug) {
    const k = this._compact.matches ? 1.0 : 1.8; // short landscape phones: narrower bars so they clear the boss bar
    this.$('.hp').style.width = player.maxHp * k + 'px';
    this.$('.st').style.width = player.maxStamina * k + 'px';
    this.hpFill.style.width = (player.hp / player.maxHp) * 100 + '%';
    this.hpRed.style.width = (player.redHp / player.maxHp) * 100 + '%';
    this.stFill.style.width = Math.max(0, player.stamina / player.maxStamina) * 100 + '%';
    this.stFill.classList.toggle('low', player.stamina < 25);
    const lv = player.state === 'attack' && player.chargeHeld > 0 ? player.chargeLevel : 0;
    this.chargePips.forEach((p, i) => p.classList.toggle('on', i < lv));
    this.$('.charge').classList.toggle('show', player.chargeHeld > 0);
    this.pc.textContent = player.potions;
    if (lockScreen) {
      this.lockEl.style.display = 'block';
      this.lockEl.style.transform = `translate(${lockScreen.x}px, ${lockScreen.y}px) translate(-50%,-50%)`;
    } else this.lockEl.style.display = 'none';
    // Boss bar only after the monster has spotted the hunter and while both share an area.
    const showBoss = !!monster.aware && monster.area === player.areaId;
    if (showBoss !== this._bossShown) { this._bossShown = showBoss; this.$('.boss').style.visibility = showBoss ? 'visible' : 'hidden'; }
    this.mhp.style.width = (monster.hp / monster.maxHp) * 100 + '%';
    this.$('.boss').classList.toggle('rage', monster.enraged > 0);
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.banner.classList.remove('show'); }
    this.debugEl.style.display = debug ? 'block' : 'none';
  }
  showBanner(text, t = 2.5, cls = '') {
    this.banner.textContent = text;
    this.banner.className = 'banner show ' + cls;
    this.bannerT = t;
  }
  setPrompt(text) {
    if (text === this._prompt) return;
    this._prompt = text;
    this.promptEl.textContent = text;
    this.promptEl.hidden = !text;
  }
  setDebug(text) { this.debugEl.textContent = text; }
}
