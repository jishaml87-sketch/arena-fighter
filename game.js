(() => {
'use strict';

/* ================= CHARACTERS =================
 image   : path to your sheet
 targetH : height of the character on screen
 facing  : "right" or "left" = direction the art faces
 offsetY : positive moves sprite down
 map     : OPTIONAL manual rows, e.g. map:{ idle:[0], walk:[1], attack:[4,0,3] }
           format [row, firstFrame, frameCount]. Leave out to auto-detect.
 Auto mode uses sprite rows top to bottom as:
 idle, walk, run, jump, attack, block, hurt, dead */
const CHARACTERS = {
  knight:  { name:'Knight',  image:'./assets/knight.png',  color:'#4a8cff', targetH:84, offsetY:0, facing:'right',
             hp:120, speed:150, jump:520, damage:12, special:30, reach:55, hitW:34, hitH:70 },
  ninja:   { name:'Ninja',   image:'./assets/ninja.png',   color:'#b05cff', targetH:80, offsetY:0, facing:'right',
             hp:90,  speed:210, jump:580, damage:9,  special:26, reach:48, hitW:30, hitH:64 },
  brawler: { name:'Brawler', image:'./assets/brawler.png', color:'#ff9a3c', targetH:88, offsetY:0, facing:'right',
             hp:160, speed:120, jump:480, damage:16, special:36, reach:52, hitW:42, hitH:76 }
};
const ENEMY = { name:'Grunt', image:'./assets/enemy.png', color:'#e04050', targetH:80, offsetY:0, facing:'right', hitW:34, hitH:68 };
const ORDER = Object.keys(CHARACTERS);
const ANIM_ORDER = ['idle','walk','run','jump','attack','block','hurt','dead'];
const ANIM_FPS = { idle:8, walk:10, run:12, jump:10, attack:14, block:6, hurt:10, dead:8 };
const ANIM_LOOP = { idle:true, walk:true, run:true, block:true };

/* ================= SLICER (cuts irregular sheets) ================= */
function mergeThin(fr, minW, maxGap) {
  const arr = fr.slice();
  let i = 0;
  while (i < arr.length && arr.length > 1) {
    if (arr[i].w < minW) {
      const l = arr[i - 1], r = arr[i + 1];
      const dl = l ? arr[i].x - (l.x + l.w) : 1e9;
      const dr = r ? r.x - (arr[i].x + arr[i].w) : 1e9;
      if (Math.min(dl, dr) <= maxGap) {
        const j = dl <= dr ? i - 1 : i + 1;
        const a = Math.min(arr[i].x, arr[j].x), b = Math.max(arr[i].x + arr[i].w, arr[j].x + arr[j].w);
        arr[j] = { x: a, w: b - a };
        arr.splice(i, 1);
        i = 0;
        continue;
      }
    }
    i++;
  }
  return arr;
}

function slice(img) {
  const tol = 60, gapY = 3, gapX = 4;
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, w, h), p = id.data;
  const hasAlpha = p[3] < 250, r0 = p[0], g0 = p[1], b0 = p[2];
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const k = i * 4;
    if (hasAlpha) { if (p[k + 3] > 20) solid[i] = 1; }
    else {
      const d = Math.abs(p[k] - r0) + Math.abs(p[k + 1] - g0) + Math.abs(p[k + 2] - b0);
      if (d > tol) solid[i] = 1; else p[k + 3] = 0;
    }
  }
  x.putImageData(id, 0, 0);
  const rowOn = new Uint8Array(h), rowCnt = new Uint32Array(h);
  for (let y = 0; y < h; y++) {
    let n = 0; const o = y * w;
    for (let i = 0; i < w; i++) n += solid[o + i];
    rowCnt[y] = n; rowOn[y] = n >= 2 ? 1 : 0;
  }
  const spans = (arr, len, gap) => {
    const out = []; let s = -1, last = -1;
    for (let i = 0; i < len; i++) {
      if (arr[i]) { if (s < 0) s = i; last = i; }
      else if (s >= 0 && i - last > gap) { out.push([s, last]); s = -1; }
    }
    if (s >= 0) out.push([s, last]);
    return out;
  };
  const bands = [];
  for (const [y0, y1] of spans(rowOn, h, gapY)) {
    if (y1 - y0 + 1 < 10) continue;
    const colOn = new Uint8Array(w);
    let total = 0;
    for (let y = y0; y <= y1; y++) {
      total += rowCnt[y];
      const o = y * w;
      for (let i = 0; i < w; i++) if (solid[o + i]) colOn[i] = 1;
    }
    let frames = spans(colOn, w, gapX).filter(s => s[1] - s[0] + 1 >= 4).map(s => ({ x: s[0], w: s[1] - s[0] + 1 }));
    if (!frames.length) continue;
    const bh = y1 - y0 + 1;
    frames = mergeThin(frames, bh * 0.35, bh * 0.9);
    const extent = frames[frames.length - 1].x + frames[frames.length - 1].w - frames[0].x;
    const fill = total / (extent * bh);
    const split = [];
    for (const f of frames) {
      const n = f.w > bh * 2.2 ? Math.max(2, Math.round(f.w / (bh * 0.6))) : 1;
      for (let j = 0; j < n; j++) split.push({ x: f.x + Math.round(j * f.w / n), w: Math.round(f.w / n) });
    }
    bands.push({ y: y0, h: bh, frames: split, fill });
  }
  const hs = bands.map(b => b.h).sort((a, b) => a - b);
  const med = hs.length ? hs[Math.floor(hs.length / 2)] : 0;
  const valid = bands.filter(b => b.h >= med * 0.5 && b.fill < 0.55);
  const vh = valid.map(b => b.h).sort((a, b) => a - b);
  const refH = vh.length ? vh[Math.floor(vh.length / 2)] : (med || 100);
  return { canvas: c, bands, valid, refH };
}

/* ================= SETUP ================= */
const W = 800, H = 400, GROUND = 340, WORLD = 1600, GRAV = 1400;
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
ctx.imageSmoothingEnabled = false;
const $ = id => document.getElementById(id);
const platforms = [{ x:300, y:250, w:200 }, { x:750, y:220, w:220 }, { x:1150, y:260, w:200 }];

const images = {};
function loadImg(cfg) {
  if (!cfg.image || images[cfg.image] !== undefined) return;
  images[cfg.image] = null;
  const im = new Image();
  im.onload = () => { try { images[cfg.image] = slice(im); } catch (e) { console.error(e); } };
  im.onerror = () => { images[cfg.image] = null; };
  im.src = cfg.image;
}
Object.values(CHARACTERS).forEach(loadImg); loadImg(ENEMY);

function getAnim(cfg, name) {
  const sh = cfg.image ? images[cfg.image] : null;
  if (!sh) return null;
  const key = name === 'special' ? 'attack' : name;
  const tryKey = k => {
    const m = cfg.map && cfg.map[k];
    let band, from = 0, count = 99;
    if (m) { band = sh.bands[m[0]]; from = m[1] || 0; count = m[2] || 99; }
    else band = sh.valid[ANIM_ORDER.indexOf(k)];
    if (!band) return null;
    const frames = band.frames.slice(from, from + count);
    return frames.length ? { band, frames } : null;
  };
  const a = tryKey(key) || (key === 'run' ? tryKey('walk') : null) || tryKey('idle');
  return a ? { sh, band: a.band, frames: a.frames, key } : null;
}

/* ================= INPUT ================= */
const keys = { left:false, right:false, jump:false, attack:false, special:false, block:false };
const pressed = {};
const touchMap = new Map();
const kbKeys = new Set();
function setKey(k, v) {
  if (v && !keys[k]) pressed[k] = true;
  keys[k] = v;
  document.querySelectorAll(`[data-key="${k}"]`).forEach(b => b.classList.toggle('down', v));
}
function recompute() {
  const active = new Set(touchMap.values());
  for (const k of ['left','right','jump','attack','special','block']) if (!kbKeys.has(k)) setKey(k, active.has(k));
}
document.querySelectorAll('[data-key]').forEach(b => {
  const k = b.dataset.key;
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch (_) {}
    touchMap.set(e.pointerId, k); recompute();
  });
  const up = e => { touchMap.delete(e.pointerId); recompute(); };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('lostpointercapture', up);
  b.addEventListener('contextmenu', e => e.preventDefault());
});
const KEYMAP = { ArrowLeft:'left', a:'left', ArrowRight:'right', d:'right', ArrowUp:'jump', w:'jump', ' ':'jump',
  j:'attack', z:'attack', k:'special', x:'special', l:'block', c:'block' };
addEventListener('keydown', e => {
  const k = KEYMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (k) { e.preventDefault(); kbKeys.add(k); setKey(k, true); }
  if (e.key === 'q') swapChar();
  if (e.key === 'r') restart();
});
addEventListener('keyup', e => {
  const k = KEYMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (k) { kbKeys.delete(k); setKey(k, false); recompute(); }
});
['touchmove','gesturestart','dblclick'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive:false }));

let debug = false;
function tap(id, fn) { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); fn(b); }); }
tap('btnSwap', () => swapChar());
tap('btnRestart', () => restart());
tap('btnDebug', b => { debug = !debug; b.classList.toggle('on', debug); });
$('gameover').addEventListener('pointerdown', e => { e.preventDefault(); restart(); });

/* ================= ENTITIES ================= */
let player, enemies, particles, wave, score, over, camX, waveBanner, shake;
let charIndex = 0;

function makeFighter(cfg, x, isEnemy) {
  return {
    cfg, isEnemy, x, y: GROUND, vx: 0, vy: 0, w: cfg.hitW, h: cfg.hitH,
    dir: 1, hp: cfg.hp || 40, maxHp: cfg.hp || 40, onGround: true,
    state: 'idle', t: 0, atkT: 0, atkKind: null, atkHit: false,
    hurtT: 0, flash: 0, dead: false, deadT: 0, blocking: false,
    spCd: 0, atkCd: 0, ai: 'patrol', patrolDir: Math.random() < .5 ? -1 : 1, aiT: 0
  };
}
function restart() {
  player = makeFighter(CHARACTERS[ORDER[charIndex]], 200, false);
  enemies = []; particles = []; wave = 0; score = 0; over = false; camX = 0; shake = 0; waveBanner = 0;
  $('gameover').hidden = true;
  nextWave();
}
function swapChar() {
  if (over) return;
  charIndex = (charIndex + 1) % ORDER.length;
  const cfg = CHARACTERS[ORDER[charIndex]], ratio = player.hp / player.maxHp;
  Object.assign(player, { cfg, w: cfg.hitW, h: cfg.hitH, maxHp: cfg.hp, hp: Math.max(1, Math.round(cfg.hp * ratio)),
    atkT: 0, atkKind: null, state: 'idle', t: 0 });
}
function nextWave() {
  wave++;
  const n = Math.min(2 + wave, 9);
  for (let i = 0; i < n; i++) {
    const fromRight = i % 2 === 0;
    const e = makeFighter(ENEMY, fromRight ? WORLD - 80 - i * 40 : 80 + i * 40, true);
    const s = 1 + wave * 0.08;
    e.maxHp = e.hp = Math.round(40 * s);
    e.dmg = Math.round(6 + wave * 0.8);
    e.speed = 55 + Math.min(wave * 4, 40) + Math.random() * 20;
    e.reach = 46; e.dir = fromRight ? -1 : 1;
    enemies.push(e);
  }
  waveBanner = 2;
}

/* ================= PHYSICS & COMBAT ================= */
function physics(f, dt) {
  f.vy += GRAV * dt;
  const prevBottom = f.y;
  f.x += f.vx * dt; f.y += f.vy * dt;
  f.x = Math.max(f.w / 2, Math.min(WORLD - f.w / 2, f.x));
  f.onGround = false;
  if (f.y >= GROUND) { f.y = GROUND; f.vy = 0; f.onGround = true; }
  else if (f.vy >= 0) {
    for (const p of platforms) {
      if (f.x + f.w / 2 > p.x && f.x - f.w / 2 < p.x + p.w && prevBottom <= p.y + 1 && f.y >= p.y) {
        f.y = p.y; f.vy = 0; f.onGround = true; break;
      }
    }
  }
}
const box = f => ({ x: f.x - f.w / 2, y: f.y - f.h, w: f.w, h: f.h });
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function attackBox(f) {
  const reach = f.cfg.reach || f.reach || 46;
  const big = f.atkKind === 'special';
  const w = big ? reach * 1.7 : reach, h = big ? f.h : f.h * 0.6;
  const x = f.dir > 0 ? f.x + f.w / 2 - 6 : f.x - f.w / 2 + 6 - w;
  return { x, y: f.y - f.h + (big ? 0 : f.h * 0.15), w, h };
}
function hit(att, vic, dmg, kb) {
  if (vic.dead) return;
  let d = dmg, k = kb;
  const facingAtt = (att.x < vic.x) === (vic.dir < 0);
  if (vic.blocking && facingAtt) { d = Math.ceil(d * 0.15); k *= 0.3; sparks(vic.x + vic.dir * 14, vic.y - vic.h * .5, '#9cf', 6); }
  else { vic.hurtT = 0.3; vic.flash = 0.15; vic.atkT = 0; vic.atkKind = null; sparks(vic.x, vic.y - vic.h * .6, '#fff', 8); }
  vic.hp -= d;
  vic.vx = (att.x < vic.x ? 1 : -1) * k;
  if (k > 150 && vic.onGround) vic.vy = -180;
  shake = Math.min(6, shake + (d > 15 ? 5 : 2));
  particles.push({ x: vic.x, y: vic.y - vic.h - 6, txt: String(d), life: .7, vy: -40 });
  if (vic.hp <= 0) {
    vic.hp = 0; vic.dead = true; vic.deadT = 0; vic.t = 0; vic.state = 'dead';
    if (vic.isEnemy) score += 100 + wave * 10; else endGame();
  }
}
function sparks(x, y, c, n) {
  for (let i = 0; i < n; i++) particles.push({ x, y, vx: (Math.random() - .5) * 240, vy: -Math.random() * 200, c, life: .35 });
}
function endGame() {
  over = true;
  $('goText').textContent = `Score ${score} · Reached wave ${wave}`;
  setTimeout(() => { $('gameover').hidden = false; }, 900);
}
function startAttack(f, kind) { f.atkKind = kind; f.atkT = 0; f.atkHit = false; }
const atkDur = f => f.atkKind === 'special' ? 0.5 : 0.35;
function setState(f, s) { if (f.state !== s) { f.state = s; f.t = 0; } }

/* ================= UPDATE ================= */
function updatePlayer(dt) {
  const p = player, c = p.cfg;
  p.spCd = Math.max(0, p.spCd - dt); p.flash = Math.max(0, p.flash - dt); p.hurtT = Math.max(0, p.hurtT - dt);
  if (p.dead) { p.deadT += dt; p.vx *= 0.9; physics(p, dt); return; }
  p.blocking = keys.block && p.onGround && !p.atkKind;
  const busy = p.hurtT > 0 || p.atkKind;
  const mv = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (p.hurtT <= 0) {
    if (!busy && !p.blocking) { p.vx = mv * c.speed; if (mv) p.dir = mv; }
    else if (p.blocking) p.vx = 0;
    else if (p.atkKind && p.onGround) p.vx *= 0.8;
  } else p.vx *= 0.92;
  if (pressed.jump && p.onGround && !busy && !p.blocking) { p.vy = -c.jump; p.onGround = false; }
  if (!busy && !p.blocking) {
    if (pressed.attack) startAttack(p, 'attack');
    else if (pressed.special && p.spCd <= 0) { startAttack(p, 'special'); p.spCd = 4; }
  }
  if (p.atkKind) {
    p.atkT += dt;
    const dur = atkDur(p);
    if (!p.atkHit && p.atkT > dur * 0.3 && p.atkT < dur * 0.8) {
      const ab = attackBox(p), sp = p.atkKind === 'special';
      for (const e of enemies) if (!e.dead && overlap(ab, box(e))) {
        hit(p, e, sp ? c.special : c.damage, sp ? 380 : 200);
        if (!sp) p.atkHit = true;
      }
      if (sp) p.atkHit = true;
    }
    if (p.atkT >= dur) p.atkKind = null;
  }
  physics(p, dt);
  let s = 'idle';
  if (p.hurtT > 0) s = 'hurt';
  else if (p.atkKind) s = 'attack';
  else if (!p.onGround) s = 'jump';
  else if (p.blocking) s = 'block';
  else if (Math.abs(p.vx) > 1) s = c.speed > 180 ? 'run' : 'walk';
  setState(p, s);
}
function updateEnemy(e, dt) {
  e.flash = Math.max(0, e.flash - dt); e.hurtT = Math.max(0, e.hurtT - dt);
  e.atkCd = Math.max(0, e.atkCd - dt);
  if (e.dead) { e.deadT += dt; e.vx *= 0.9; physics(e, dt); return; }
  const dx = player.x - e.x, adx = Math.abs(dx), dy = Math.abs(player.y - e.y);
  e.aiT -= dt;
  if (e.hurtT > 0) e.vx *= 0.92;
  else if (e.atkKind) {
    e.vx = 0; e.atkT += dt;
    if (!e.atkHit && e.atkT > 0.25 && e.atkT < 0.4) {
      if (!player.dead && overlap(attackBox(e), box(player))) hit(e, player, e.dmg, 220);
      e.atkHit = true;
    }
    if (e.atkT >= 0.55) { e.atkKind = null; e.atkCd = 0.9 + Math.random() * 0.8; }
  } else {
    if (!player.dead && adx < 380 && dy < 120) e.ai = 'chase'; else if (adx > 520 || player.dead) e.ai = 'patrol';
    if (e.ai === 'chase') {
      e.dir = dx > 0 ? 1 : -1;
      if (adx > e.reach - 8) e.vx = e.dir * e.speed * 1.3;
      else { e.vx = 0; if (e.atkCd <= 0 && dy < 60) { startAttack(e, 'attack'); e.ai = 'attack'; } }
    } else {
      if (e.aiT <= 0) { e.patrolDir = Math.random() < .5 ? -1 : 1; e.aiT = 1 + Math.random() * 2; }
      e.dir = e.patrolDir; e.vx = e.dir * e.speed * 0.5;
      if (e.x < 60) e.patrolDir = 1;
      if (e.x > WORLD - 60) e.patrolDir = -1;
    }
  }
  physics(e, dt);
  setState(e, e.hurtT > 0 ? 'hurt' : e.atkKind ? 'attack' : Math.abs(e.vx) > 1 ? 'walk' : 'idle');
}
function update(dt) {
  if (waveBanner > 0) waveBanner -= dt;
  updatePlayer(dt);
  for (const e of enemies) updateEnemy(e, dt);
  for (const a of enemies) for (const b of enemies) if (a !== b && !a.dead && !b.dead) {
    const d = a.x - b.x; if (Math.abs(d) < 24) a.x += (d >= 0 ? 1 : -1) * 40 * dt;
  }
  enemies = enemies.filter(e => !(e.dead && e.deadT > 2));
  if (!over && enemies.length === 0) nextWave();
  for (const f of [player, ...enemies]) f.t += dt;
  particles.forEach(p => { p.life -= dt; p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt; if (p.c) p.vy += 600 * dt; });
  particles = particles.filter(p => p.life > 0);
  shake = Math.max(0, shake - 20 * dt);
  const target = Math.max(0, Math.min(WORLD - W, player.x - W / 2));
  camX += (target - camX) * Math.min(1, dt * 6);
  for (const k in pressed) pressed[k] = false;
  $('hpFill').style.width = (player.hp / player.maxHp * 100) + '%';
  $('spFill').style.width = ((1 - player.spCd / 4) * 100) + '%';
  $('hudName').textContent = player.cfg.name;
  $('hudInfo').textContent = `Wave ${wave} · Score ${score}`;
}

/* ================= RENDER ================= */
function drawFighter(f) {
  const cfg = f.cfg;
  const key = (f.state === 'attack' && f.atkKind === 'special') ? 'special' : f.state;
  const a = getAnim(cfg, key);
  ctx.save();
  ctx.translate(Math.round(f.x), Math.round(f.y));
  if (f.dead && f.deadT > 1.2) ctx.globalAlpha = Math.max(0, 1 - (f.deadT - 1.2) / 0.8);
  const flip = (f.dir > 0) !== (cfg.facing !== 'left');
  ctx.scale(flip ? -1 : 1, 1);
  if (a) {
    const n = a.frames.length, loop = !!ANIM_LOOP[a.key === 'special' ? 'attack' : a.key];
    let i;
    if (f.state === 'attack' && f.atkKind) i = Math.min(n - 1, Math.floor(f.atkT / atkDur(f) * n));
    else {
      i = Math.floor(f.t * (ANIM_FPS[a.key] || 10));
      i = loop ? i % n : Math.min(i, n - 1);
    }
    const fr = a.frames[i];
    const s = (cfg.targetH || a.sh.refH) / a.sh.refH;
    const dw = fr.w * s, dh = a.band.h * s, dx = -dw / 2, dy = -dh + (cfg.offsetY || 0);
    ctx.drawImage(a.sh.canvas, fr.x, a.band.y, fr.w, a.band.h, dx, dy, dw, dh);
    if (f.flash > 0) {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = .7;
      ctx.drawImage(a.sh.canvas, fr.x, a.band.y, fr.w, a.band.h, dx, dy, dw, dh);
    }
  } else drawPlaceholder(f, cfg);
  ctx.restore();
}
function drawPlaceholder(f, cfg) {
  const w = f.w, h = f.h, t = f.t, s = f.state;
  const col = f.flash > 0 ? '#fff' : cfg.color;
  const bob = s === 'idle' ? Math.sin(t * 5) * 1.5 : 0;
  const lean = s === 'walk' || s === 'run' ? 4 : 0;
  const dy = s === 'jump' ? -2 : 0;
  const rot = s === 'dead' ? Math.min(1.5, f.deadT * 4) : 0;
  ctx.save();
  ctx.rotate(rot);
  ctx.fillStyle = col;
  ctx.fillRect(-w / 2 + lean, -h + bob + dy + 16, w, h - 16);
  ctx.beginPath(); ctx.arc(lean, -h + bob + dy + 8, 12, 0, 7); ctx.fill();
  ctx.fillStyle = '#111'; ctx.fillRect(lean + 3, -h + bob + dy + 4, 6, 4);
  if (s === 'walk' || s === 'run') {
    const sw = Math.sin(t * (s === 'run' ? 18 : 12)) * 8;
    ctx.fillStyle = '#0006'; ctx.fillRect(-6 + sw, -10, 8, 10); ctx.fillRect(2 - sw, -10, 8, 10);
  }
  if (s === 'block') { ctx.fillStyle = '#9cf8'; ctx.fillRect(w / 2 - 2, -h + 14, 8, h - 30); }
  if (s === 'attack') {
    const p = Math.min(1, f.atkT / atkDur(f));
    ctx.strokeStyle = f.atkKind === 'special' ? '#ff0' : '#fff'; ctx.lineWidth = f.atkKind === 'special' ? 8 : 4;
    ctx.beginPath(); ctx.arc(w / 2, -h * .55, (cfg.reach || f.reach || 46) * (f.atkKind === 'special' ? 1.2 : .8), -1.2 + p * 0.5, 1.0 + p * 0.5); ctx.stroke();
  }
  ctx.restore();
}
function drawBar(f) {
  if (f.dead || !f.isEnemy) return;
  const w = 34, x = f.x - w / 2, y = f.y - f.h - 14;
  ctx.fillStyle = '#000a'; ctx.fillRect(x, y, w, 5);
  ctx.fillStyle = '#e44'; ctx.fillRect(x, y, w * f.hp / f.maxHp, 5);
}
function render() {
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1b1b3a'); g.addColorStop(1, '#3a2a4a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#2a2a50';
  for (let i = 0; i < 12; i++) { const x = i * 220 - camX * 0.3 % 220 - 100; ctx.fillRect(x, 200 - (i % 3) * 30, 90, 140 + (i % 3) * 30); }
  if (shake > 0) ctx.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake);
  ctx.translate(-Math.round(camX), 0);
  ctx.fillStyle = '#2b2b3b'; ctx.fillRect(0, GROUND, WORLD, H - GROUND);
  ctx.fillStyle = '#4a8a4a'; ctx.fillRect(0, GROUND, WORLD, 4);
  ctx.fillStyle = '#665a77';
  platforms.forEach(p => ctx.fillRect(p.x, p.y, p.w, 10));
  [player, ...enemies].sort((a, b) => a.y - b.y).forEach(drawFighter);
  if (debug) {
    ctx.lineWidth = 1;
    for (const f of [player, ...enemies]) {
      const b = box(f); ctx.strokeStyle = '#0f0'; ctx.strokeRect(b.x, b.y, b.w, b.h);
      if (f.atkKind) { const a = attackBox(f); ctx.strokeStyle = '#f00'; ctx.strokeRect(a.x, a.y, a.w, a.h); }
    }
  }
  enemies.forEach(drawBar);
  for (const p of particles) {
    if (p.txt) { ctx.fillStyle = '#ffd'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(p.txt, p.x, p.y); }
    else { ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, 3, 3); }
  }
  ctx.restore();
  if (waveBanner > 0) {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 36px sans-serif'; ctx.textAlign = 'center';
    ctx.globalAlpha = Math.min(1, waveBanner); ctx.fillText('WAVE ' + wave, W / 2, 120); ctx.globalAlpha = 1;
  }
}

/* ================= LOOP ================= */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  try { update(dt); render(); } catch (err) { console.error(err); }
  requestAnimationFrame(frame);
}
restart();
requestAnimationFrame(frame);
})();
