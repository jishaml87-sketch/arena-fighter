(() => {
'use strict';

/* =====================================================================
 CHARACTER CONFIG
 image / targetH / facing / offsetY / footOffset / rowOffset / maxAspect as before.
 stripBars : leave OFF for the Knight (it turned title letters into fake sprites).
 anims     : exact crops per state. The "Sheets" tool writes these for you:
               idle:{ x,y,w,h,count,cols,fps,loop,anchorX,anchorY }
               idle:{ rects:[[x,y,w,h],...], fps, loop }
 Paste the text from "Copy" in the Sheets tool as  anims:{ ... },  in the character.
===================================================================== */
const CHARACTERS = {
  knight: {
    name:'Knight', image:'./assets/knight.png', color:'#4a8cff', targetH:84, offsetY:0, footOffset:0, facing:'right',
    rowOffset:0, maxAspect:1.5,
    hp:120, speed:150, jump:520, damage:12, special:30, reach:55, hitW:34, hitH:70
  },
  ninja: {
    name:'Ninja', image:'./assets/ninja.png', color:'#b05cff', targetH:80, offsetY:0, footOffset:0, facing:'right',
    hp:90, speed:210, jump:580, damage:9, special:26, reach:48, hitW:30, hitH:64
  },
  brawler: {
    name:'Brawler', image:'./assets/brawler.png', color:'#ff9a3c', targetH:88, offsetY:0, footOffset:0, facing:'right',
    hp:160, speed:120, jump:480, damage:16, special:36, reach:52, hitW:42, hitH:76
  }
};
const ENEMY = { name:'Grunt', image:'./assets/enemy.png', color:'#e04050', targetH:80, offsetY:0, footOffset:0, facing:'right', hitW:34, hitH:68 };
const ORDER = Object.keys(CHARACTERS);
ORDER.forEach(k => { CHARACTERS[k]._id = k; });
ENEMY._id = 'enemy';

const MIN_SPACING = 60;
const MAX_ASPECT = 1.5;
const MAX_DRAW = 240;
const MIN_DRAW = 24;
const MIN_OPAQUE = 0.03;
const ANIM_ORDER = ['idle','walk','run','jump','attack','block','hurt','dead'];
const SAFE_ROWS = { idle:0, walk:1, run:2 };
const ANIM_FPS = { idle:8, walk:10, run:12, jump:10, attack:14, special:14, block:6, hurt:10, dead:8 };
const ANIM_LOOP = { idle:true, walk:true, run:true, block:true };
const STATES = ['idle','walk','run','jump','attack','special','block','hurt','dead'];

let overrides = {};
try { overrides = JSON.parse(localStorage.getItem('af_overrides2') || '{}') || {}; } catch (_) { overrides = {}; }
const saveOverrides = () => { try { localStorage.setItem('af_overrides2', JSON.stringify(overrides)); } catch (_) {} };

/* ================= SLICER ================= */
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
        arr.splice(i, 1); i = 0; continue;
      }
    }
    i++;
  }
  return arr;
}
function slice(img, opts) {
  opts = opts || {};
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
  if (opts.stripBars) {
    for (let y = 0; y < h; y++) {
      let x0 = -1;
      for (let xx = 0; xx <= w; xx++) {
        const i = y * w + xx;
        const dark = xx < w && solid[i] && (p[i * 4] + p[i * 4 + 1] + p[i * 4 + 2]) < 70;
        if (dark) { if (x0 < 0) x0 = xx; }
        else if (x0 >= 0) {
          if (xx - x0 >= 28) for (let q = x0; q < xx; q++) { solid[y * w + q] = 0; p[(y * w + q) * 4 + 3] = 0; }
          x0 = -1;
        }
      }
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
    const out = [];
    for (const f of split) {
      let top = -1, bot = -1, cnt = 0;
      const xe = Math.min(w, f.x + f.w);
      for (let y = y0; y <= y1; y++) {
        let any = 0; const o = y * w;
        for (let xx = f.x; xx < xe; xx++) if (solid[o + xx]) { any = 1; cnt++; }
        if (any) { if (top < 0) top = y; bot = y; }
      }
      if (top < 0) continue;
      out.push({ x: f.x, w: f.w, top, bot, fill: cnt / (f.w * bh) });
    }
    if (out.length) bands.push({ y: y0, h: bh, frames: out, fill });
  }
  const hs = bands.map(b => b.h).sort((a, b) => a - b);
  const med = hs.length ? hs[Math.floor(hs.length / 2)] : 0;
  const valid = bands.filter(b => b.h >= med * 0.5 && b.fill < 0.55);
  const vh = valid.map(b => b.h).sort((a, b) => a - b);
  const refH = vh.length ? vh[Math.floor(vh.length / 2)] : (med || 100);
  return { canvas: c, bands, valid, refH, ok: w > 0 && h > 0, nw: w, nh: h };
}

/* ================= SETUP ================= */
const W = 800, H = 400, GROUND = 340, WORLD = 1600, GRAV = 1400;
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
ctx.imageSmoothingEnabled = false;
const $ = id => document.getElementById(id);
const platforms = [{ x:300, y:250, w:200 }, { x:750, y:220, w:220 }, { x:1150, y:260, w:200 }];

const images = {};
const animCache = new Map();
function loadImg(cfg) {
  if (!cfg.image || images[cfg.image] !== undefined) return;
  images[cfg.image] = null;
  const im = new Image();
  im.onload = () => {
    if (!im.complete || im.naturalWidth <= 0 || im.naturalHeight <= 0) { images[cfg.image] = null; return; }
    try { images[cfg.image] = slice(im, { stripBars: !!cfg.stripBars }); animCache.clear(); }
    catch (e) { console.error(e); images[cfg.image] = null; }
  };
  im.onerror = () => { images[cfg.image] = null; };
  im.src = cfg.image;
}
Object.values(CHARACTERS).forEach(loadImg); loadImg(ENEMY);

/* ---------- animation lookup ---------- */
function clampRect(sheet, r) {
  const W0 = sheet.canvas.width, H0 = sheet.canvas.height;
  if (![r.sx, r.sy, r.sw, r.sh].every(Number.isFinite)) return null;
  const sx = Math.max(0, Math.floor(r.sx)), sy = Math.max(0, Math.floor(r.sy));
  const sw = Math.min(Math.floor(r.sw), W0 - sx), sh = Math.min(Math.floor(r.sh), H0 - sy);
  if (!(sw >= 3 && sh >= 3)) return null;
  return { sx, sy, sw, sh, ax: r.ax, ay: r.ay, ty: r.ty || 0, fill: r.fill };
}
function frameLooksSane(sheet, fr) {
  if (fr.fill === undefined) return true;
  const R = sheet.refH;
  return fr.sh <= R * 1.7 && fr.sh >= R * 0.3 && fr.sw <= R * 2.4 && fr.sw >= R * 0.15 && fr.sw >= fr.sh * 0.2 && fr.fill < 0.6;
}
function opaqueRatio(sheet, fr) {
  if (fr._op === undefined) {
    try {
      const d = sheet.canvas.getContext('2d').getImageData(fr.sx, fr.sy, fr.sw, fr.sh).data;
      let c = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 20) c++;
      fr._op = c / (fr.sw * fr.sh);
    } catch (_) { fr._op = 1; }
  }
  return fr._op;
}
function buildAnim(cfg, sheet, k) {
  let raw = null, row = -1, fps, loop, scale;
  const ovr = overrides[cfg._id] && overrides[cfg._id][k];
  const man = (ovr && !Array.isArray(ovr)) ? ovr : (cfg.anims && cfg.anims[k]);
  if (man) {
    if (man.rects) raw = man.rects.map(r => ({ sx: r[0], sy: r[1], sw: r[2], sh: r[3], ax: man.anchorX, ay: man.anchorY }));
    else {
      const gx = man.x !== undefined ? man.x : man.sx, gy = man.y !== undefined ? man.y : man.sy;
      const fw = man.w !== undefined ? man.w : man.frameWidth, fh = man.h !== undefined ? man.h : man.frameHeight;
      const n = man.count || man.frames || 1, cols = man.cols || n;
      raw = [];
      for (let i = 0; i < n; i++) raw.push({
        sx: gx + (i % cols) * fw, sy: gy + Math.floor(i / cols) * fh, sw: fw, sh: fh, ax: man.anchorX, ay: man.anchorY });
    }
    fps = man.fps; loop = man.loop; scale = man.scale;
  } else {
    const off = cfg.rowOffset || 0;
    const m = Array.isArray(ovr) ? ovr : (cfg.map && cfg.map[k]);
    let idx = -1, from = 0, count = 99;
    if (m) { idx = m[0] + (Array.isArray(ovr) ? 0 : off); from = m[1] || 0; count = m[2] || 99; }
    else if (SAFE_ROWS[k] !== undefined) idx = SAFE_ROWS[k] + off;
    else if (cfg.autoAll && ANIM_ORDER.indexOf(k) >= 0) idx = ANIM_ORDER.indexOf(k) + off;
    const band = idx >= 0 ? sheet.valid[idx] : null;
    if (!band) return null;
    row = idx;
    raw = band.frames.slice(from, from + count).map(f => ({
      sx: f.x, sy: band.y, sw: f.w, sh: band.h, ax: f.w / 2, ay: f.bot - band.y + 1, ty: f.top - band.y, fill: f.fill }));
  }
  const frames = raw.map(r => clampRect(sheet, r)).filter(fr => fr && frameLooksSane(sheet, fr));
  if (!frames.length) return null;
  return { key: k, frames, row, sheet, scale,
    fps: fps || ANIM_FPS[k] || 10, loop: loop !== undefined ? loop : !!ANIM_LOOP[k] };
}
function getAnim(cfg, name) {
  const sheet = cfg.image ? images[cfg.image] : null;
  if (!sheet || !sheet.ok || sheet.canvas.width <= 0) return null;
  const list = name === 'special' ? ['special', 'attack'] : [name];
  for (const k of list) {
    const ck = cfg.image + '|' + k;
    let e = animCache.get(ck);
    if (!e || e.sheet !== sheet) { e = { sheet, anim: buildAnim(cfg, sheet, k) }; animCache.set(ck, e); }
    if (e.anim) return e.anim;
  }
  return null;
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

const insBtn = document.createElement('button');
insBtn.className = 'tb'; insBtn.id = 'btnInspect'; insBtn.textContent = 'Sheets';
$('topbar').appendChild(insBtn);
insBtn.addEventListener('pointerdown', e => { e.preventDefault(); setInspect(!inspect); });

/* ================= SHEETS TOOL (crop box + auto-detect) ================= */
let inspect = false, insIdx = 0, insMsg = '', insMode = 'auto', drag = null;
const view = { x: 0, y: 0, s: 1 };
let crop = { sx: 0, sy: 0, sw: 40, sh: 60, n: 1 };
let cropFrames = null;
const VIEW_W = 520;
const INS_LIST = () => ORDER.map(k => CHARACTERS[k]).concat([ENEMY]);
const insCfg = () => INS_LIST()[insIdx];
const insSheet = () => images[insCfg().image];

function setInspect(v) {
  inspect = v;
  insBtn.classList.toggle('on', v);
  ['pad-left', 'pad-right', 'hud'].forEach(id => { const el = $(id
