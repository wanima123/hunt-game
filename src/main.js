// Entry point: wires world, actors, camera, combat, fx and the fixed-step loop.
import * as THREE from 'three';
import { createRenderer, createScene } from './render/scene.js';
import { createWorld } from './world/terrain.js';
import { Input } from './core/input.js';
import { Hunter } from './player/hunter.js';
import { Monster } from './monster/monster.js';
import { OctoMonster } from './monster/octo/octo.js';
import { ApeMonster } from './monster/ape/ape.js';
import { Combat } from './combat/combat.js';
import { Particles, Trail, DamageNumbers } from './render/fx.js';
import { Sfx } from './audio/sfx.js';
import { Hud } from './ui/hud.js';
import { createPost } from './render/post.js';
import { TouchControls, IS_TOUCH } from './ui/touch.js';
import { Minimap } from './ui/minimap.js';
import { clamp, damp, dampAngle, angleDiff, makeRng } from './core/mathx.js';
import { makeNoise2D } from './core/noise.js';
import { Profile, hasSave } from './meta/profile.js';
import { CampUI } from './meta/camp.js';
import { ResultUI, TitleUI } from './meta/result.js';
import { InstallGuide } from './meta/install.js';
import { CoopUI } from './meta/coop.js';
import { CoopLink } from './net/link.js';
import { Duel, OUT, DUEL_HP, DUEL_POTIONS } from './net/duel.js';
import { PoseSender, RemoteHunter, NoMonster } from './net/remote.js';
import { rollRewards } from './meta/rewards.js';
import { Carving } from './meta/carve.js';
import { getQuest, MONSTER_BASE_HP } from './data/quests.js';
import { ITEMS, MONSTER } from './data/items.js';

const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const TOUCH = IS_TOUCH || params.has('touch');
const quality = params.get('q') || (TEST || TOUCH ? 'low' : 'mid');
if (TOUCH) document.body.classList.add('touch');

const canvas = document.getElementById('c');
const renderer = createRenderer(canvas, quality);
const { scene, followSun, bakeEnv } = createScene(quality);
bakeEnv(renderer);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 1200);
const world = createWorld(scene, quality);
const post = createPost(renderer, scene, camera, quality);
const input = new Input(canvas);
const particles = new Particles(scene);
const trail = new Trail(scene);
// Everything in the scene now is permanent; actors added per hunt are removed afterwards.
const sceneBaseline = new Set(scene.children);
let player = null, monster = null, combat = new Combat();
let quest = null, pouch = null, carving = null;
const profile = Profile.load();
const minimap = new Minimap(document.getElementById('minimap'), world);
const hud = new Hud(document.getElementById('hud'));
const dmgNums = new DamageNumbers(document.getElementById('dmg'), camera);
const sfx = new Sfx();
const rng = makeRng(12345);
const touch = TOUCH ? new TouchControls(document.getElementById('touch'), input, { onPause: () => pause() }) : null;
const shakeNoise = makeNoise2D(99);

// ---- Camera rig ----
const cam = {
  yaw: 0, pitch: 0.22, dist: 5.4, target: new THREE.Vector3(), trauma: 0, fovKick: 0,
  locked: false, lockBlend: 0,
};
const _tgt = new THREE.Vector3(), _tgt2 = new THREE.Vector3(), _camPos = new THREE.Vector3(), _lockV = new THREE.Vector3();

const state = { phase: 'menu', hitstop: 0, slowmo: 0, time: 0, started: false, paused: false, ended: false, debug: false, tick: 0, faints: 0 };
const MAX_FAINTS = 3;

function addTrauma(x) { cam.trauma = Math.min(1, cam.trauma + x); }

function toggleLock() {
  if (coop && !coop.mate) { hud.showBanner('相手がいません', 1.2, 'small'); return; }
  const canLock = !monster.dead && (player.pos.distanceTo(monster.pos) < 70 || state.spotted);
  if (!cam.locked && !canLock && !monster.dead) hud.showBanner(`近くに${state.monsterName || '錆竜'}がいない`, 1.2, 'small');
  cam.locked = !cam.locked && canLock;
  if (cam.locked) cam.lastManual = -1e9; // snap toward the monster right away
}

function updateCamera(dt) {
  const [lx, ly] = input.takeLook();
  if (lx || ly) cam.lastManual = state.time;
  const sinceManual = state.time - (cam.lastManual ?? -1e9);
  if (monster.dead) cam.locked = false;
  cam.lockBlend = damp(cam.lockBlend, cam.locked ? 1 : 0, 5, dt);
  cam.yaw -= lx;
  cam.pitch = clamp(cam.pitch + ly, -0.3, 1.0);
  const lockPt = monster.lockPoint;
  const flat = Math.hypot(lockPt.x - player.pos.x, lockPt.z - player.pos.z);
  if (cam.locked) {
    // Keep the monster framed; a manual drag briefly loosens the hold.
    const want = Math.atan2(lockPt.x - player.pos.x, lockPt.z - player.pos.z);
    const k = sinceManual < 0.9 ? 1.2 : 7;
    cam.yaw = dampAngle(cam.yaw, want, k, dt);
    const dy = lockPt.y - (player.pos.y + 1.5);
    const wantPitch = clamp(0.24 - Math.atan2(dy, Math.max(flat, 2)) * 0.6, -0.05, 0.55);
    if (sinceManual > 0.9) cam.pitch = damp(cam.pitch, wantPitch, 3, dt);
  } else if (touch && dt > 0) {
    // Touch: drift behind the hunter while moving, and ease the pitch back to neutral.
    if (player.state === 'move' && player.speed > 1.5 && sinceManual > 1.2) cam.yaw = dampAngle(cam.yaw, player.yaw, 1.1, dt);
    if (sinceManual > 1.5) cam.pitch = damp(cam.pitch, 0.24, 0.8, dt);
  }
  // Pull back when the (large) monster is close so it stays readable.
  const close = clamp((10 - flat) / 7, 0, 1);
  cam.distCur = damp(cam.distCur ?? cam.dist, cam.dist + cam.lockBlend * 0.9 + close * (0.6 + cam.lockBlend * 1.0), 3, dt);
  // Follow target with slight lag; lean toward the monster when locked.
  const tgt = _tgt.set(player.pos.x, player.pos.y + 1.55, player.pos.z);
  if (cam.lockBlend > 0.01) tgt.lerp(_tgt2.set(lockPt.x, Math.min(lockPt.y, tgt.y + 1.2), lockPt.z), 0.18 * cam.lockBlend);
  cam.target.x = damp(cam.target.x, tgt.x, 14, dt);
  cam.target.z = damp(cam.target.z, tgt.z, 14, dt);
  cam.target.y = damp(cam.target.y, tgt.y, 8, dt);
  const dist = cam.distCur;
  const cp = Math.cos(cam.pitch);
  const pos = _camPos.set(
    cam.target.x - Math.sin(cam.yaw) * cp * dist,
    cam.target.y + Math.sin(cam.pitch) * dist,
    cam.target.z - Math.cos(cam.yaw) * cp * dist,
  );
  // Pull in when terrain (canyon walls) blocks the view from the target.
  let occl = 1;
  for (let i = 1; i <= 6; i++) {
    const t = i / 6;
    const x = cam.target.x + (pos.x - cam.target.x) * t, z = cam.target.z + (pos.z - cam.target.z) * t;
    const y = cam.target.y + (pos.y - cam.target.y) * t;
    if (world.heightAt(x, z) + 0.3 > y) { occl = Math.max(0.25, (i - 1) / 6); break; }
  }
  cam.occl = damp(cam.occl ?? 1, occl, occl < (cam.occl ?? 1) ? 20 : 3, dt || 0.016);
  if (cam.occl < 0.999) pos.lerpVectors(cam.target, pos, cam.occl);
  const ground = world.heightAt(pos.x, pos.z) + 0.35;
  if (pos.y < ground) pos.y = ground;
  camera.position.copy(pos);
  camera.lookAt(cam.target);
  // Trauma-based shake (position + roll).
  cam.trauma = Math.max(0, cam.trauma - dt * 1.8);
  const s = cam.trauma * cam.trauma;
  if (s > 0) {
    const t = state.time * 28;
    camera.position.x += shakeNoise(t, 1) * 0.35 * s;
    camera.position.y += shakeNoise(t, 7) * 0.35 * s;
    camera.rotation.z += shakeNoise(t, 13) * 0.05 * s;
  }
  cam.fovKick = damp(cam.fovKick, 0, 6, dt);
  camera.fov = 55 - cam.fovKick * 6;
  camera.updateProjectionMatrix();
}

// ---- Feedback from gameplay events ----
const COL = {
  spark: new THREE.Color('#ffd28a'), sparkHot: new THREE.Color('#ffeedd'), blood: new THREE.Color('#ff4a2a'),
  dust: new THREE.Color('#6b5a44'), fire: new THREE.Color('#ff8a2a'), heal: new THREE.Color('#7dff9a'), charge: new THREE.Color('#ffb347'),
};

function handleEvents() {
  for (const e of player.events) {
    if (e.type === 'chargeLevel') {
      sfx.charge(e.level);
      const p = player.bladeWorld[4];
      particles.burst(p, 10 + e.level * 6, { color: COL.charge, speed: 4, size: 0.18, life: 0.35, grav: 0 });
    }
    if (e.type === 'release') sfx.swing(1.3 + e.level * 0.1);
    if (e.type === 'swing') sfx.swing(1.5 + (e.strength || 0) * 0.3);
    if (e.type === 'arrowShot') sfx.swing(0.45);
    if (e.type === 'chargeMax') { sfx.charge(3); particles.burst(player.bladeWorld[2] || player.pos, 10, { color: COL.charge, speed: 3, size: 0.16, life: 0.3, grav: 0 }); }
    if (e.type === 'perfectDodge') { sfx.shakin(); hud.showBanner('回避成功！ 次の射撃強化', 1.4, 'small'); }
    if (e.type === 'perfectDodge') { state.slowmo = Math.max(state.slowmo, 0.25); const pc = new THREE.Vector3(player.pos.x, player.pos.y + 1, player.pos.z);
      particles.burst(pc, 40, { color: new THREE.Color('#9fd8ff'), speed: 6, size: 0.28, life: 0.5, grav: 0 });
      particles.burst(pc, 16, { color: new THREE.Color('#e6f6ff'), speed: 2.5, size: 0.45, life: 0.3, grav: 0 });
      particles.burst(new THREE.Vector3(player.pos.x, player.pos.y + 0.1, player.pos.z), 24, { color: new THREE.Color('#5fb8ff'), speed: 3, size: 0.22, life: 0.9, grav: -2.5, up: 1 });
      const fl = document.getElementById('pd-flash'); if (fl) { fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on'); } }
    if (e.type === 'roll') { sfx.roll(); particles.burst(new THREE.Vector3(player.pos.x, player.pos.y + 0.1, player.pos.z), 10, { color: COL.dust, speed: 2, size: 0.35, life: 0.6, grav: -0.5, up: 1 }); }
    if (e.type === 'heal') { sfx.heal(); particles.burst(new THREE.Vector3(player.pos.x, player.pos.y + 1, player.pos.z), 24, { color: COL.heal, speed: 2, size: 0.15, life: 0.9, grav: -2 }); }
  }
  for (const e of monster.events) {
    if (e.type === 'roar') {
      sfx.roar(mDist()); addTrauma(0.7);
      if (player.pos.distanceTo(monster.pos) < 16 && player.iframes === 0 && !player.dead) {
        player.takeHit(0, monster.pos.x, monster.pos.z, 'flinch');
        player.f = -40; // longer ear-cover stagger
      }
      if (monster.enraged > 0 && !monster._rageShown) { monster._rageShown = true; hud.showBanner('怒り状態！', 2, 'rage'); }
    }
    if (e.type === 'calm') monster._rageShown = false;
    if (e.type === 'stomp') { sfx.stomp(e.strength, mDist()); if (mDist() < 22) addTrauma(0.12); dust(monster.pos, 6); }
    if (e.type === 'tell') sfx.tell(mDist());
    if (e.type === 'step') { sfx.stomp(0.15 + 0.25 * e.strength, mDist()); if (mDist() < 12) addTrauma(0.04 * e.strength); }
    if (e.type === 'explode') {
      sfx.explode(player.pos.distanceTo(e.pos)); addTrauma(player.pos.distanceTo(e.pos) < 15 ? 0.45 : 0.15); dust(e.pos, 12);
      particles.burst(e.pos, 30, { color: COL.fire, speed: 7, size: 0.5, life: 0.5, grav: -2 });
      particles.burst(e.pos, 14, { color: COL.sparkHot, speed: 3, size: 1.1, life: 0.18, grav: 0 });
    }
    if (e.type === 'fire') sfx.swing(1.6);
    if (e.type === 'land') { sfx.land(1, mDist()); addTrauma(mDist() < 18 ? 0.6 : 0.2); dust(e.pos, 16); }
    if (e.type === 'break') { sfx.partBreak(); hud.showBanner(e.part === 'tail' ? '尻尾切断！' : '部位破壊！', 2.2); }
    if (e.type === 'limp') hud.showBanner('足を引きずっている！', 2);
    if (e.type === 'areaChange') {
      const a = (world.areas || []).find((x) => x.id === e.to);
      if (state.spotted) hud.showBanner(`${state.monsterName || '錆竜'}がエリア${e.to}${a ? '（' + a.name + '）' : ''}へ移動した`, 2.2, 'small');
    }
    if (e.type === 'sleep') hud.showBanner(`${state.monsterName || '錆竜'}が眠っている…`, 2, 'small');
    if (e.type === 'lost') hud.showBanner(`${state.monsterName || '錆竜'}を見失った`, 2, 'small');
  }
}

function mDist() { return player.pos.distanceTo(monster.pos); }

function dust(p, n) {
  particles.burst(new THREE.Vector3(p.x, p.y + 0.2, p.z), n, { color: COL.dust, speed: 3, size: 0.6, life: 0.9, grav: -0.3, up: 1 });
}

function onKill() {
  if (carving || state.ended) return;
  state.slowmo = 1.2; cam.locked = false;
  hud.showBanner('狩猟完了！', 3, 'win');
  carving = new Carving(quest, rng, { tailCut: !!monster.broken.tail });
  setTimeout(() => { if (!state.ended) hud.showBanner(TOUCH ? '近づいて「剥」で剥ぎ取り' : '近づいて R で剥ぎ取り', 2.5, 'small'); }, 3200);
}

function handleCombat(evts) {
  for (const e of evts) {
    if (e.type === 'playerHit') {
      state.hitstop = e.hitstop;
      addTrauma(e.shake);
      if (e.level >= 3) { state.slowmo = 0.28; cam.fovKick = 1; }
      sfx.hit(e.strength, e.weak);
      const n = Math.round(12 + e.strength * 14);
      particles.burst(e.pos, n, { color: COL.spark, speed: 9 + e.strength * 4, size: 0.1, life: 0.3, grav: 6 });
      particles.burst(e.pos, Math.round(n * 0.6), { color: COL.blood, speed: 5, size: 0.16, life: 0.45, grav: 12 });
      particles.burst(e.pos, 3, { color: COL.sparkHot, speed: 1, size: 0.9 + e.strength * 0.4, life: 0.12, grav: 0 });
      dmgNums.add(e.pos, e.info?.sleepBonus ? e.dmg * 2 : e.dmg, { weak: e.weak || e.info?.sleepBonus, big: e.level >= 2 || e.info?.sleepBonus });
      if (e.info?.killed) onKill();
    }
    if (e.type === 'monsterHit') {
      sfx.hurt(); addTrauma(e.kind === 'down' ? 0.55 : 0.3);
      state.hitstop = Math.max(state.hitstop, e.kind === 'down' ? 6 : 4);
      particles.burst(e.pos, 14, { color: COL.blood, speed: 4, size: 0.14, life: 0.4 });
      if (player.dead) faint();
    }
    if (e.type === 'arrowHit') {
      state.hitstop = Math.max(state.hitstop, e.hitstop || 0);
      sfx.hit(0.35 + (e.crit ? 0.3 : 0), e.weak);
      particles.burst(e.pos, e.crit ? 12 : 6, { color: e.crit ? COL.sparkHot : COL.spark, speed: 5, size: 0.08, life: 0.22, grav: 4 });
      dmgNums.add(e.pos, e.info?.sleepBonus ? e.dmg * 2 : e.dmg, { weak: e.weak || e.crit, big: false });
      if (e.info?.killed) onKill();
    }
    if (e.type === 'treeCrush') {
      addTrauma(0.7); sfx.land(1.4, mDist()); dust(e.pos, 20);
      dmgNums.add(e.pos, e.dmg, { weak: true, big: true });
      hud.showBanner('倒木が直撃！', 1.6, 'small');
      if (e.info?.killed) onKill();
    }
    if (e.type === 'objectHit') {
      state.hitstop = Math.max(state.hitstop, e.hitstop || 0);
      sfx.stomp(0.25); addTrauma(0.08);
    }
    if (e.type === 'guard') {
      sfx.hit(0.4 + e.strength * 0.3, false); state.hitstop = Math.max(state.hitstop, 3 + Math.round(e.strength * 2)); addTrauma(0.12 + e.strength * 0.12);
      particles.burst(e.pos, 14, { color: COL.sparkHot, speed: 7, size: 0.09, life: 0.25, grav: 5 });
    }
    if (e.type === 'guardBreak') { sfx.hurt(); addTrauma(0.4); state.hitstop = Math.max(state.hitstop, 6); hud.showBanner('ガードブレイク！', 1.2, 'rage'); }
    if (e.type === 'duelTouch') { // my blade or arrow reached the opponent; the damage follows with their answer
      state.hitstop = Math.max(state.hitstop, e.hitstop); addTrauma(e.shake); sfx.hit(e.strength * 0.7, false);
      particles.burst(e.pos, 10 + Math.round(e.strength * 8), { color: COL.spark, speed: 8, size: 0.1, life: 0.28, grav: 6 });
    }
    if (e.type === 'dodge') particles.burst(e.pos, 8, { color: new THREE.Color('#9fd8ff'), speed: 2, size: 0.2, life: 0.3, grav: 0 });
  }
}

// ---- Fixed-step simulation ----
const STEP = 1 / 60;
let acc = 0, last = performance.now();
let lastStepSound = 0;
const fpsHist = [];

function simTick() {
  state.tick++;
  input.update(state.hitstop > 0);
  if (input.pressed('lock', 3)) { input.consume('lock'); toggleLock(); }
  if (input.pressed('debug')) { input.consume('debug'); state.debug = !state.debug; }
  if (state.phase !== 'hunt') return;
  if (state.hitstop > 0) { state.hitstop--; return; }
  // Carving after the kill (context action on the item button).
  let carvingBusy = false;
  if (carving) {
    const pr = carving.update(player.pos, monster.pos, monster.severed?.mesh?.position);
    touch?.setContext(pr.show || carving.busy > 0 ? 'carve' : null, pr.progress);
    hud.setPrompt(!TOUCH && pr.show ? `[R] ${pr.label}` : '');
    if (pr.show && input.pressed('item', 6)) { input.consume('item'); carving.start(); }
    for (const id of carving.takeNew()) hud.showBanner(`${ITEMS[id]?.name ?? id} を剥ぎ取った`, 1.4, 'small');
    carvingBusy = carving.busy > 0;
    if (carving.done && !state.ended) finish(true, 'clear');
  }
  if (!carvingBusy) player.update({ input, camYaw: cam.yaw, lockTarget: cam.locked ? monster.lockPoint : null });
  else player.carvePose?.(1 - carving.busy / 54);
  monster.update(player);
  const evts = coop ? coop.duel?.step() || [] : combat.step(player, monster, rng, world);
  player.root.position.copy(player.pos);
  handleEvents();
  handleCombat(evts);
  coop?.sender.tick();
  // Footstep sounds (by locomotion phase)
  if (player.state === 'move' && player.speed > 1) {
    const ph = Math.floor(player.phase / Math.PI);
    if (ph !== lastStepSound) { lastStepSound = ph; sfx.step(player.sprinting ? 0.1 : 0.06); }
  }
  // Music follows the hunt state.
  const want = state.ended && !monster.dead ? 'defeat' : monster.dead ? 'victory' : monster.enraged > 0 ? 'rage' : monster.aware ? 'battle' : 'explore';
  if (want !== state.music) { state.music = want; sfx.musicState(want); }
  // Time limit
  if (!state.ended && quest && !monster.dead && state.huntTime > quest.timeLimitSec) finish(false, 'time');
  state.huntTime += STEP;
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fpsHist.push(dt); if (fpsHist.length > 60) fpsHist.shift();
  const running = state.started && !state.paused;
  if (running) {
    if (coop) state.slowmo = 0; // both sides must run at the same speed
    const scale = state.slowmo > 0 ? 0.35 : 1;
    if (state.slowmo > 0) state.slowmo -= dt;
    acc += dt * scale;
    let n = 0;
    while (acc >= STEP && n < 5) { simTick(); acc -= STEP; n++; }
    if (n === 5) acc = 0;
    state.time += dt;
  }
  // Visual-rate updates
  if (state.phase !== 'hunt') { menuCamera(now); post.render(); return; }
  updateCamera(running ? dt : 0);
  const sw = player.activeSwing();
  const charging = player.state === 'attack' && player.chargeHeld > 0;
  trail.push(player.bladeWorld[0], player.bladeWorld[4], !!sw && state.hitstop === 0, sw && sw.level >= 2 ? '#ffd08a' : '#fff4e0');
  particles.update(running ? dt * (state.hitstop > 0 ? 0.25 : 1) : 0);
  dmgNums.update(dt);
  world.update(state.time, { x: player.pos.x, z: player.pos.z, r: 1.1, w: 1 }, { x: monster.pos.x, z: monster.pos.z, r: coop ? 1.1 : 3.2, w: 1 });
  if (world.events?.length) {
    for (const e of world.events) {
      const d = player.pos.distanceTo(e.pos);
      if (e.type === 'objectFall') { sfx.swing(0.8); hud.showBanner(e.kind === 'pillar' ? '石柱が倒れる！' : '木が倒れる！', 1.2, 'small'); }
      if (e.type === 'objectLand') { sfx.land(1.1, d); addTrauma(d < 18 ? 0.45 : 0.12); dust(e.pos, 14); }
    }
    world.events.length = 0;
  }
  followSun(player.pos);
  if (coop) { updateMate(dt); monster.follow(coop.mate, world.areaAt(player.pos.x, player.pos.z)); }
  // Lock-on reticle (screen space)
  let lockScreen = null;
  if (cam.locked) {
    const v = _lockV.copy(monster.lockPoint).project(camera);
    if (v.z < 1) lockScreen = { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  }
  player.areaId = world.areaAt(player.pos.x, player.pos.z);
  hud.update(player, monster, lockScreen, dt, state.debug);
  touch?.update(player, cam.locked);
  if (monster.aware) state.spotted = true;
  minimap.update(player, monster, state.spotted && !coop, coop?.mate?.visible ? coop.mate : null);
  if (state.debug) {
    const fps = 1 / (fpsHist.reduce((a, b) => a + b, 0) / fpsHist.length);
    hud.setDebug(`FPS ${fps.toFixed(0)} | draw ${renderer.info.render.calls} | tris ${(renderer.info.render.triangles / 1000).toFixed(0)}k\n` +
      `P ${player.state} f${player.f} hp ${player.hp.toFixed(0)} st ${player.stamina.toFixed(0)} if${player.iframes}\n` +
      `M ${monster.state}${monster.attackName ? ':' + monster.attackName : ''} f${monster.f} hp ${monster.hp.toFixed(0)} rage ${monster.enraged > 0 ? 'Y' : 'N'}\n` +
      `parts ${JSON.stringify(Object.fromEntries(Object.entries(monster.partDmg).map(([k, v]) => [k, Math.round(v)])))}`);
  }
  post.render();
}

// Size to the *visible* viewport (iOS landscape bars make innerHeight unreliable).
function fitViewport() {
  const vv = window.visualViewport;
  const w = Math.round(vv ? vv.width : innerWidth), h = Math.round(vv ? vv.height : innerHeight);
  window.scrollTo(0, 0);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  post.setSize(w, h);
  particles.resize();
}
addEventListener('resize', fitViewport);
addEventListener('orientationchange', () => setTimeout(fitViewport, 250));
window.visualViewport?.addEventListener('resize', fitViewport);
setTimeout(fitViewport, 0);
// Keep the page pinned: iOS can scroll the document (or offset the visual viewport) and hide the top edge.
const unscroll = () => { const vv = window.visualViewport; if (window.scrollX || window.scrollY || (vv && (vv.offsetTop || vv.pageTop))) window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; };
addEventListener('scroll', unscroll, { passive: true });
window.visualViewport?.addEventListener('scroll', unscroll);
setInterval(() => { unscroll(); const vv = window.visualViewport; if (vv && Math.abs(vv.height - renderer.domElement.clientHeight) > 2) fitViewport(); }, 500);

// ---- Hunt lifecycle ----
const overlay = document.getElementById('overlay');
const SPAWN = new THREE.Vector3(0, 0, -30);

function disposeActor(c) {
  scene.remove(c);
  c.traverse((o) => {
    o.geometry?.dispose?.();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) m.dispose?.();
  });
}

function clearActors() {
  for (const c of [...scene.children]) {
    if (sceneBaseline.has(c)) continue;
    disposeActor(c);
  }
  player = monster = null; carving = null;
}

// ---- Multiplayer field (prototype): two hunters spar; no monster, no rewards, nothing is saved. ----
const COOP_FIELD = { id: 'coop', name: '手合わせの広場', monsterTitle: '', timeLimitSec: Infinity };
const MATE_SOUND = { roll: (d) => sfx.roll(d), swing: (d) => sfx.swing(1.4, d), release: (d) => sfx.swing(1.5, d), arrowShot: (d) => sfx.swing(0.45, d) };
const mateTag = document.getElementById('mate-tag');
let coop = null, link = null; // coop: { sender, mate, duel, losses, wins, timer } while in the field

function openLink(start) {
  link?.close();
  const l = link = new CoopLink({
    loadout: profile.getLoadout(),
    onStatus: (s, d) => { if (l === link) coopUI.status(s, d); },
    onReady: (lo) => { if (l === link) mateJoined(lo, l.isHost); },
    onSnap: (m) => { if (l === link) coop?.mate?.push(m); },
    onHit: (m) => { if (l === link) coop?.duel?.onHit(m); },
    onResult: (m) => { if (l === link) duelResult(coop?.duel?.onResult(m)); },
    onGone: (why) => {
      if (l !== link || !coop) return;
      removeMate();
      hud.showBanner(why === 'left' ? '相手が広場を出ました' : '相手との通信が切れました', 3, 'small');
    },
  });
  start(l);
}

function mateJoined(lo, isHost) {
  if (!coop) {
    coopUI.hide(); camp.hide();
    startHunt('coop');
    player.maxHp = DUEL_HP; // equal terms: see duel.js
    coop = { sender: new PoseSender(player), mate: null, duel: null, isHost, losses: 0, wins: 0, timer: setInterval(() => { if (link?.ready) link.send(coop.sender.packet(state.paused, coop.losses)); }, 50) };
  } else removeMate();
  coop.losses = coop.wins = 0;
  duelReady();
  coop.mate = new RemoteHunter(scene, world, lo);
  coop.duel = new Duel(player, coop.mate, (m) => link?.send(m));
  showScore();
  hud.showBanner(TOUCH ? '手合わせ開始！' : '手合わせ開始！（クリックで操作）', 2.4, 'small');
}

// Full health at this hunter's end of the field, facing the other end.
function duelReady() {
  const yaw = world.spawn?.yaw || 0, ahead = coop.isHost ? 0 : 9;
  player.pos.set(SPAWN.x + Math.sin(yaw) * ahead, 0, SPAWN.z + Math.cos(yaw) * ahead);
  player.yaw = coop.isHost ? yaw : yaw + Math.PI;
  cam.yaw = player.yaw; cam.locked = false;
  player.hp = player.redHp = player.maxHp; player.stamina = player.maxStamina; player.potions = DUEL_POTIONS;
  player.dead = false; player.setState('move', 1); player.iframes = 120;
}

function showScore() { document.querySelector('#hud .boss .name').textContent = `相手　${coop.wins}勝 ${coop.losses}敗`; }

function duelFaint() {
  const c = coop;
  c.losses++; showScore();
  cam.locked = false;
  hud.showBanner('倒された…', 2.2, 'lose');
  setTimeout(() => { if (coop === c && player?.dead) duelReady(); }, 2600);
}

function duelResult(r) {
  if (!r) return;
  if (r.outcome === OUT.hit) {
    particles.burst(r.pos, 12, { color: COL.blood, speed: 5, size: 0.14, life: 0.4, grav: 12 });
    dmgNums.add(r.pos, r.dmg, { weak: r.big, big: r.big });
  } else dmgNums.add(r.pos, r.outcome === OUT.dodge ? '回避' : r.outcome === OUT.broke ? 'ガード崩し' : 'ガード', {});
}

function removeMate() {
  const m = coop?.mate;
  if (!m) return;
  coop.mate = coop.duel = null; mateTag.hidden = true; cam.locked = false; player.aimHints = null;
  for (const o of [m.h.root, m.trail.mesh, m.h.arrows?.group]) if (o) disposeActor(o);
}

function leaveCoop() {
  if (coop) { clearInterval(coop.timer); coop = null; }
  mateTag.hidden = true;
  link?.close(); link = null;
}

const _tagV = new THREE.Vector3();
function updateMate(dt) {
  const m = coop.mate;
  if (!m) return;
  m.update(dt);
  if (m.losses > coop.wins) { coop.wins = m.losses; showScore(); cam.locked = false; hud.showBanner('相手を倒した！', 2.4, 'win'); }
  const d = player.pos.distanceTo(m.pos);
  for (const e of m.events.splice(0)) {
    MATE_SOUND[e]?.(d);
    if (e === 'roll') dust(m.pos, 4);
    if (e === 'heal') particles.burst(_tagV.set(m.pos.x, m.pos.y + 1, m.pos.z), 24, { color: COL.heal, speed: 2, size: 0.15, life: 0.9, grav: -2 });
  }
  const v = _tagV.set(m.pos.x, m.pos.y + 2.25, m.pos.z).project(camera);
  const show = m.visible && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
  mateTag.hidden = !show;
  if (!show) return;
  mateTag.style.transform = `translate(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px) translate(-50%, -100%)`;
  const text = link?.silentFor > 2500 ? '相手　通信待ち' : m.paused ? '相手　一時停止中' : `相手　${Math.round(d)}m・${Math.round(link?.ping || 0)}ms`;
  if (mateTag.textContent !== text) mateTag.textContent = text;
}

function startHunt(qid, testMode = false) {
  clearActors();
  const field = qid === COOP_FIELD.id;
  quest = field ? COOP_FIELD : getQuest(qid) || getQuest('q2') || { id: 'test', timeLimitSec: 3000, monster: { hpMul: 1, dmgMul: 1 } };
  // Not saved here: if the page dies mid-hunt the last save still owns the items.
  pouch = testMode || field ? { potion: 5 } : profile.packPouch();
  player = testMode ? new Hunter(scene, world) : new Hunter(scene, world, profile.getLoadout());
  player.potions = pouch.potion ?? 0;
  const sp = world.spawn || { x: SPAWN.x, z: SPAWN.z, yaw: 0 };
  SPAWN.set(sp.x, 0, sp.z);
  player.pos.copy(SPAWN); player.yaw = sp.yaw || 0;
  monster = field ? new NoMonster() : quest.monsterType === 'octo' ? new OctoMonster(scene, world) : quest.monsterType === 'ape' ? new ApeMonster(scene, world) : new Monster(scene, world);
  const m = quest.monster || {};
  if (!field) monster.maxHp = monster.hp = Math.round(MONSTER_BASE_HP * (m.hpMul ?? 1));
  monster.dmgMul = m.dmgMul ?? 1;
  if (m.startEnraged) { monster.aware = true; monster.enraged = 60 * 45; }
  combat = new Combat();
  world.resetDestructibles?.(); if (world.events) world.events.length = 0;
  Object.assign(state, { phase: 'hunt', hitstop: 0, slowmo: 0, time: 0, huntTime: 0, started: true, paused: false, ended: false, faints: 0, music: null });
  cam.yaw = player.yaw; cam.pitch = 0.24; cam.locked = false; state.spotted = false; cam.target.set(SPAWN.x, SPAWN.y + 1.5, SPAWN.z);
  document.getElementById('hud').hidden = false; document.getElementById('minimap').hidden = false;
  minimap.resize();
  document.body.dataset.weapon = player.weaponType;
  touch?.show(true); touch?.setWeapon(player.weaponType); touch?.setContext(null, 0);
  hud.setPrompt('');
  document.querySelector('#hud .boss .name').textContent = quest.monsterTitle || MONSTER.title;
  state.monsterName = field ? '相手' : (quest.monsterTitle || MONSTER.title).replace(/^.*?(錆竜|沼蛸|豪猿).*$/, '$1');
  if (!TOUCH && !TEST && !field) input.requestLock(); // the co-op field opens without a click, which the browser requires
  hud.showBanner(quest.name || '狩猟開始', 2.2, 'small');
}

function faint() {
  if (coop) { duelFaint(); return; }
  state.faints++;
  if (state.faints >= MAX_FAINTS) { finish(false, 'dead'); return; }
  hud.showBanner(`力尽きました…（残り ${MAX_FAINTS - state.faints} 回）`, 2.4, 'lose');
  setTimeout(() => {
    if (state.ended || !player) return;
    player.hp = player.redHp = player.maxHp;
    player.stamina = player.maxStamina;
    player.dead = false;
    player.pos.copy(SPAWN);
    player.setState('move', 1);
    player.iframes = 120;
    cam.locked = false;
  }, 2600);
}

function finish(win, reason) {
  if (state.ended) return;
  if (coop) { if (!TOUCH && document.pointerLockElement) document.exitPointerLock(); toCamp(); return; }
  state.ended = true;
  if (!win) hud.showBanner(reason === 'time' ? '時間切れ…' : reason === 'retire' ? 'リタイアしました' : 'クエスト失敗…', 2.4, 'lose');
  const result = { win, reason, timeSec: state.huntTime, broken: { ...monster.broken, tail: !!(monster.broken.tail || monster.broken.arm) }, carves: carving?.carved || [] };
  const rewards = rollRewards(quest, result, rng);
  let info = {};
  if (!TEST) {
    profile.unpackPouch({ ...pouch, potion: player.potions });
    info = profile.applyHuntResult(quest, result, rewards);
    profile.save();
  }
  setTimeout(() => {
    state.phase = 'result';
    touch?.show(false);
    document.getElementById('hud').hidden = true; document.getElementById('minimap').hidden = true;
    if (!TOUCH && document.pointerLockElement) document.exitPointerLock();
    resultUI.show({ quest, result, rewards, ...info });
  }, win ? 1200 : 2600);
}

function toCamp() {
  leaveCoop();
  resultUI.hide(); titleUI.hide();
  clearActors();
  state.phase = 'camp'; state.started = false; state.ended = false;
  document.getElementById('hud').hidden = true; document.getElementById('minimap').hidden = true;
  touch?.show(false);
  sfx.musicState('camp'); state.music = 'camp';
  camp.show();
}

function audioOn() {
  const first = !sfx.ok;
  sfx.init();
  if (first) { sfx.ambient(true); sfx.musicState(state.phase === 'hunt' ? 'explore' : 'camp'); }
}

// Slow orbit over the hunting ground behind the menus.
function menuCamera(now) {
  const t = now * 0.00004;
  camera.position.set(Math.cos(t) * 34, 13, Math.sin(t) * 34);
  camera.lookAt(0, 2, 0);
  camera.fov = 55; camera.updateProjectionMatrix();
  followSun(camera.position);
  world.update(now / 1000, null, null);
}

const sound = (k) => { audioOn(); if (k === 'craft') sfx.partBreak?.(); };
let invited = params.get('room'); // opened from a friend's link: ?room=1234
const coopUI = new CoopUI(document.getElementById('meta-coop'), { onHost: () => { audioOn(); openLink((l) => l.host()); }, onJoin: (code) => { audioOn(); openLink((l) => l.join(code)); }, onCancel: () => { link?.close(); link = null; }, onSound: sound });
const installGuide = new InstallGuide({ onSound: sound });
const titleUI = new TitleUI(document.getElementById('meta-title'), { onInstall: installGuide.available ? () => installGuide.show() : null, hasSave: () => hasSave(), onStart: ({ continue: cont }) => { audioOn(); if (!cont) { profile.reset(); profile.save(); } titleUI.hide(); toCamp(); if (invited) { coopUI.show(invited); invited = null; } }, onSound: sound });
const camp = new CampUI(document.getElementById('meta-camp'), profile, { onDepart: (qid) => { audioOn(); camp.hide(); startHunt(qid); }, onSound: sound, onCoop: () => coopUI.show(), onTitle: () => { camp.hide(); state.phase = 'menu'; titleUI.show(); } });
const resultUI = new ResultUI(document.getElementById('meta-result'), { onBack: () => toCamp(), onSound: sound });

const resumeBtn = overlay.querySelector('.pbtn.resume'), retireBtn = overlay.querySelector('.pbtn.retire');
let retireArmed = false;
function setRetireLabel() {
  const won = monster?.dead;
  retireBtn.textContent = coop ? '拠点へ帰還' : won ? '拠点へ帰還' : retireArmed ? '本当にリタイア？' : 'リタイア';
  retireBtn.classList.toggle('warn', retireArmed && !won);
}
retireBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (state.phase !== 'hunt' || state.ended) return;
  if (monster?.dead) { overlay.classList.add('hidden'); state.paused = false; carving?.finish(); finish(true, 'return'); return; }
  if (!coop && !retireArmed) { retireArmed = true; setRetireLabel(); return; }
  retireArmed = false; overlay.classList.add('hidden'); state.paused = false; finish(false, 'retire');
});
resumeBtn.addEventListener('click', (e) => { e.stopPropagation(); resume(); });
function resume() {
  retireArmed = false;
  audioOn();
  if (!TOUCH) input.requestLock();
  state.paused = false;
  overlay.classList.add('hidden');
}
function pause() {
  if (state.phase !== 'hunt' || state.ended) return;
  state.paused = true;
  overlay.classList.remove('hidden');
  overlay.querySelector('h1').textContent = '一時停止';
  overlay.querySelector('.sub').textContent = quest?.name || '';
  retireArmed = false; setRetireLabel();
}
canvas.addEventListener('click', () => { if (!TOUCH && state.phase === 'hunt' && !state.ended && !input.locked && !TEST) resume(); });
document.addEventListener('pointerlockchange', () => {
  if (TEST) return;
  if (!TOUCH && !input.locked) pause();
});
overlay.classList.add('hidden');
document.getElementById('hud').hidden = true; document.getElementById('minimap').hidden = true;
touch?.show(false);
addEventListener('keydown', (e) => { if (e.code === 'KeyH') document.getElementById('help').classList.toggle('show'); });

if (TEST) startHunt(params.get('quest') || 'q2', true);
else { titleUI.show(); installGuide.showFirstTime(); }

requestAnimationFrame(frame);
document.getElementById('loading')?.remove();

// Test / debug handle (getters: actors are recreated per hunt).
window.__game = {
  post, touch, THREE, input, state, cam, camera, renderer, scene, hud, world, simTick, profile, startHunt, toCamp, finish,
  get player() { return player; }, get coop() { return coop; }, get link() { return link; }, get monster() { return monster; }, get combat() { return combat; }, get carving() { return carving; },
};
