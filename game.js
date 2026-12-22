(() => {
'use strict';

/* =====================================================================
 CHARACTER CONFIG
 image / targetH / facing / offsetY / footOffset / stripBars / rowOffset as before.
 maxAspect : a frame wider than maxAspect x its height is NOT drawn
             (a clean placeholder fighter is drawn instead). Default 1.5.
 map       : { attack:[row], ... }  rows come from the "Sheets" inspector.
 The inspector also saves your row choices on this phone automatically.
===================================================================== */
const CHARACTERS = {
  knight: {
    name:'Knight', image:'./assets/knight.png', color:'#4a8cff', targetH:84, offsetY:0, footOffset:0, facing:'right',
    stripBars:true, rowOffset:0, maxAspect:1.5,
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

const MIN_SPACING = 60;     // minimum horizontal gap between enemies (px)
const MAX_ASPECT = 1.5;     // default max frame width / height
const MAX_DRAW = 240;       // hard max drawn size (px)
const ANIM_ORDER = ['idle','walk','run','jump','attack','block','hurt','dead'];
const SAFE_ROWS = { idle:0, walk:1, run:2 };
const ANIM_FPS = { idle:8, walk:10, run:12, jump:10, attack:14, special:14, block:6, hurt:10, dead:8 };
const ANIM_LOOP = { idle:true, walk:true, run:true, block:true };
const STATES = ['idle','walk','run','jump','attack','special','block','hurt','dead'];

let overrides = {};
try { overrides = JSON.parse(localStorage.getItem('af_overrides') || '{}') || {}; } catch (_) { overrides = {}; }
const saveOverrides = () => { try { localStorage.setItem('af_overrides', JSON.stringify(overrides)); } catch (_) {} };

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
  return { canvas: c, bands, valid, refH, ok: w > 0 && h > 0 };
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
  im.onload = () => {
    if (!im.complete || im.naturalWidth <= 0 || im.naturalHeight <= 0) { images[cfg.image] = null; return; }
    try { images[cfg.image] = slice(im, { stripBars: !!cfg.stripBars }); animCache.clear(); }
    catch (e) { console.error(e); images[cfg.image] = null; }
  };
  im.onerror = () => { images[cfg.image] = null; };
  im.src = cfg.image;
}
const animCache = new Map();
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
  return fr.sh <= R * 1.7 && fr.sh >= R * 0.3 && fr.sw <= R * 2.4 && fr.sw >= R * 0.12 && fr.fill < 0.6;
}
function buildAnim(cfg, sheet, k) {
  let raw = null, row = -1, fps, loop, scale;
  const man = cfg.anims && cfg.anims[k];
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
    const ov = overrides[cfg._id] && overrides[cfg._id][k];
    const m = cfg.map && cfg.map[k];
    let idx = -1, from = 0, count = 99;
    if (ov) { idx = ov[0]; from = ov[1] || 0; count = ov[2] || 99; }
    else if (m) { idx = m[0] + off; from = m[1] || 0; count = m[2] || 99; }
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
function effMap(cfg) {
  const m = {};
  if (cfg.map) for (const k in cfg.map) m[k] = cfg.map[k];
  const o = overrides[cfg._id];
  if (o) for (const k in o) m[k] = o[k];
  return m;
}
function mapText(cfg) {
  const m = effMap(cfg);
  const keysArr = Object.keys(m);
  return keysArr.length ? 'map:{ ' + keysArr.map(k => k + ':[' + m[k].join(',') + ']').join(', ') + ' },' : 'map:{ },';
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

let debug = false, browseRow = -1;
let inspect = false, insIdx = 0, insScroll = 0, selRow = -1, insMsg = '', drag = null;
function tap(id, fn) { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); fn(b); }); }
tap('btnSwap', () => { browseRow = -1; swapChar(); });
tap('btnRestart', () => restart());
tap('btnDebug', b => { debug = !debug; browseRow = -1; b.classList.toggle('on', debug); });
$('gameover').addEventListener('pointerdown', e => { e.preventDefault(); restart(); });

const insBtn = document.createElement('button');
insBtn.className = 'tb'; insBtn.id = 'btnInspect'; insBtn.textContent = 'Sheets';
$('topbar').appendChild(insBtn);
insBtn.addEventListener('pointerdown', e => { e.preventDefault(); setInspect(!inspect); });
function setInspect(v) {
  inspect = v;
  insBtn.classList.toggle('on', v);
  ['pad-left', 'pad-right', 'hud'].forEach(id => { const el = $(id); if (el) el.style.display = v ? 'none' : ''; });
  if (v) { insIdx = charIndex; insScroll = 0; selRow = -1; insMsg = ''; }
  for (const k of Object.keys(keys)) { touchMap.clear(); setKey(k, false); }
}

/* ---------- Sprite Sheet Inspector ---------- */
const INS_LIST = () => ORDER.map(k => CHARACTERS[k]).concat([ENEMY]);
const insScale = sh => Math.min(2.5, 500 / sh.canvas.width);
function insMaxScroll() {
  const sh = images[INS_LIST()[insIdx].image];
  if (!sh) return 0;
  return Math.max(0, sh.canvas.height * insScale(sh) - H);
}
function toLogical(e) {
  const r = cv.getBoundingClientRect();
  const s = Math.min(r.width / W, r.height / H);
  const ox = (r.width - W * s) / 2, oy = (r.height - H * s) / 2;
  return { x: (e.clientX - r.left - ox) / s, y: (e.clientY - r.top - oy) / s };
}
const chipRect = i => ({ x: 514 + (i % 3) * 92, y: 212 + Math.floor(i / 3) * 26, w: 88, h: 22 });
const BTN = { clear: { x: 514, y: 296, w: 84, h: 24 }, copy: { x: 604, y: 296, w: 84, h: 24 }, close: { x: 694, y: 296, w: 84, h: 24 } };
const hitR = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

function inspectorTap(x, y) {
  const list = INS_LIST(), cfg = list[insIdx], sh = images[cfg.image];
  if (x < 500) {
    if (!sh) return;
    const yy = (y + insScroll) / insScale(sh);
    const vi = sh.valid.findIndex(b => yy >= b.y && yy <= b.y + b.h);
    if (vi >= 0) selRow = vi;
    return;
  }
  if (y >= 50 && y <= 74) { insIdx = (insIdx + 1) % list.length; insScroll = 0; selRow = -1; return; }
  for (let i = 0; i < STATES.length; i++) {
    if (hitR(chipRect(i), x, y)) {
      if (selRow >= 0) {
        if (!overrides[cfg._id]) overrides[cfg._id] = {};
        overrides[cfg._id][STATES[i]] = [selRow];
        saveOverrides(); animCache.clear();
        insMsg = STATES[i] + ' = row ' + selRow;
      } else insMsg = 'tap a row first';
      return;
    }
  }
  if (hitR(BTN.clear, x, y)) { delete overrides[cfg._id]; saveOverrides(); animCache.clear(); insMsg = 'cleared'; }
  else if (hitR(BTN.copy, x, y)) {
    const t = mapText(cfg);
    try { navigator.clipboard.writeText(t); insMsg = 'copied'; } catch (_) { insMsg = 'copy not allowed'; }
  } else if (hitR(BTN.close, x, y)) setInspect(false);
}
cv.addEventListener('pointerdown', e => {
  const p = toLogical(e);
  if (inspect) {
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    drag = { x: p.x, y: p.y, scroll: insScroll, moved: false, inSheet: p.x < 500 };
    return;
  }
  if (!debug) return;
  if (p.x >= 5 && p.x <= 125 && p.y >= 67 && p.y <= 215) {
    const sh = images[player.cfg.image];
    const n = sh ? sh.valid.length : 0;
    browseRow = browseRow + 1 >= n ? -1 : browseRow + 1;
  }
});
cv.addEventListener('pointermove', e => {
  if (!inspect || !drag || !drag.inSheet) return;
  const p = toLogical(e), dy = p.y - drag.y;
  if (Math.abs(dy) > 6) drag.moved = true;
  if (drag.moved) insScroll = Math.max(0, Math.min(insMaxScroll(), drag.scroll - dy));
});
cv.addEventListener('pointerup', e => {
  if (!inspect || !drag) return;
  const p = toLogical(e), d = drag; drag = null;
  if (!d.moved) inspectorTap(p.x, p.y);
});
cv.addEventListener('pointercancel', () => { drag = null; });

function drawInspector() {
  const list = INS_LIST(), cfg = list[insIdx], sh = images[cfg.image];
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#111'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1a1a28'; ctx.fillRect(504, 0, W - 504, H);
  ctx.textAlign = 'left';
  if (!sh) {
    ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif';
    ctx.fillText('Sheet not loaded: ' + cfg.image, 20, 60);
  } else {
    const sc = insScale(sh);
    insScroll = Math.max(0, Math.min(insMaxScroll(), insScroll));
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, 500, H); ctx.clip();
    ctx.fillStyle = '#667'; ctx.fillRect(0, 0, 500, H);
    ctx.drawImage(sh.canvas, 0, 0, sh.canvas.width, sh.canvas.height, 0, -insScroll, sh.canvas.width * sc, sh.canvas.height * sc);
    ctx.lineWidth = 1;
    ctx.font = 'bold 13px sans-serif';
    for (const b of sh.bands) {
      const vi = sh.valid.indexOf(b), y = b.y * sc - insScroll, hh = b.h * sc;
      if (y + hh < 0 || y > H) continue;
      ctx.strokeStyle = vi < 0 ? '#999' : (vi === selRow ? '#0f0' : '#ff0');
      ctx.strokeRect(0.5, y, 499, hh);
      if (vi >= 0) {
        ctx.strokeStyle = 'rgba(0,255,255,.55)';
        for (const f of b.frames) ctx.strokeRect(f.x * sc, y, f.w * sc, hh);
      }
      ctx.fillStyle = vi < 0 ? '#444' : (vi === selRow ? '#0a0' : '#000');
      ctx.fillRect(0, y, vi < 0 ? 16 : 34, 18);
      ctx.fillStyle = '#fff';
      ctx.fillText(vi < 0 ? 'x' : '#' + vi, 3, y + 14);
    }
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif';
    ctx.fillText(cfg.name + ' sheet - tap to switch', 514, 66);
    ctx.fillStyle = '#9ab'; ctx.font = '11px sans-serif';
    ctx.fillText('Drag sheet = scroll. Tap row = preview.', 514, 84);
    ctx.fillStyle = '#556'; ctx.fillRect(514, 92, 150, 112);
    if (selRow >= 0 && sh.valid[selRow]) {
      const band = sh.valid[selRow];
      const idx = Math.floor(performance.now() / 120) % band.frames.length;
      const f = band.frames[idx];
      const maxW = Math.max.apply(null, band.frames.map(q => q.w));
      const k = Math.min(140 / maxW, 96 / band.h);
      const dw = f.w * k, dh = band.h * k;
      ctx.drawImage(sh.canvas, f.x, band.y, f.w, band.h, 514 + 75 - dw / 2, 92 + 106 - dh, dw, dh);
      ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif';
      ctx.fillText('row ' + selRow + '  f' + (idx + 1) + '/' + band.frames.length, 518, 104);
    } else { ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.fillText('no row selected', 520, 150); }
    const m = effMap(cfg);
    ctx.font = '11px sans-serif';
    STATES.forEach((s, i) => {
      const r = chipRect(i);
      const assigned = m[s] !== undefined;
      ctx.fillStyle = assigned ? '#2a6' : '#334';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.fillStyle = '#fff';
      ctx.fillText(s + (assigned ? ':' + m[s][0] : ''), r.x + 6, r.y + 15);
    });
    [['clear', 'Clear'], ['copy', 'Copy map'], ['close', 'Close']].forEach(([k, label]) => {
      const r = BTN[k];
      ctx.fillStyle = k === 'close' ? '#a33' : '#355'; ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.fillStyle = '#fff'; ctx.fillText(label, r.x + 8, r.y + 16);
    });
    ctx.fillStyle = '#ff0'; ctx.fillText(insMsg, 514, 336);
    ctx.fillStyle = '#9ab'; ctx.font = '10px monospace';
    const txt = mapText(cfg);
    for (let i = 0; i * 40 < txt.length && i < 4; i++) ctx.fillText(txt.slice(i * 40, i * 40 + 40), 514, 352 + i * 12);
  }
  ctx.restore();
}

/* ================= ENTITIES ================= */
let player, enemies, particles, wave, score, over, camX, waveBanner, shake;
let charIndex = 0;

function makeFighter(cfg, x, isEnemy) {
  return {
    cfg, isEnemy, x, y: GROUND, vx: 0, vy: 0, w: cfg.hitW, h: cfg.hitH,
    dir: 1, hp: cfg.hp || 40, maxHp: cfg.hp || 40, onGround: true,
    state: 'idle', t: 0, atkT: 0, atkKind: null, atkHit: false,
    hurtT: 0, flash: 0, dead: false, deadT: 0, blocking: false,
    spCd: 0, atkCd: 0, ai: 'patrol', patrolDir: Math.random() < .5 ? -1 : 1, aiT: 0,
    spriteTop: GROUND - cfg.hitH - 10, dbg: null, dbgRect: null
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
    atkT: 0, atkKind: null, state: 'idle', t: 0, flash: 0, hurtT: 0 });
}
function nextWave() {
  wave++;
  const n = Math.min(2 + wave, 9);
  for (let i = 0; i < n; i++) {
    const fromRight = i % 2 === 0;
    const e = makeFighter(ENEMY, fromRight ? WORLD - 80 - i * (MIN_SPACING + 10) : 80 + i * (MIN_SPACING + 10), true);
    const s = 1 + wave * 0.08;
    e.maxHp = e.hp = Math.round(40 * s);
    e.dmg = Math.round(6 + wave * 0.8);
    e.speed = 55 + Math.min(wave * 4, 40) + Math.random() * 20;
    e.reach = 40 + (i % 3) * 14; e.dir = fromRight ? -1 : 1;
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
  else { vic.hurtT = 0.3; vic.flash = 0.12; vic.atkT = 0; vic.atkKind = null; sparks(vic.x, vic.y - vic.h * .6, '#fff', 8); }
  vic.hp -= d;
  vic.vx = (att.x < vic.x ? 1 : -1) * k;
  if (k > 150 && vic.onGround) vic.vy = -180;
  shake = Math.min(6, shake + (d > 15 ? 5 : 2));
  particles.push({ x: vic.x, y: vic.spriteTop - 14, txt: String(d), life: .7, vy: -40 });
  if (vic.hp <= 0) {
    vic.hp = 0; vic.dead = true; vic.deadT = 0; vic.t = 0; vic.state = 'dead'; vic.flash = 0;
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
function separateEnemies() {
  const live = enemies.filter(e => !e.dead);
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      if (Math.abs(a.y - b.y) > 70) continue;
      let d = a.x - b.x;
      if (Math.abs(d) < MIN_SPACING) {
        if (Math.abs(d) < 0.01) d = Math.random() < .5 ? -0.01 : 0.01;
        const push = (MIN_SPACING - Math.abs(d)) / 2, sg = d > 0 ? 1 : -1;
        a.x = Math.max(a.w / 2, Math.min(WORLD - a.w / 2, a.x + sg * push));
        b.x = Math.max(b.w / 2, Math.min(WORLD - b.w / 2, b.x - sg * push));
      }
    }
  }
}
function update(dt) {
  if (waveBanner > 0) waveBanner -= dt;
  updatePlayer(dt);
  for (const e of enemies) updateEnemy(e, dt);
  separateEnemies();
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
const tmp = document.createElement('canvas');
const tctx = tmp.getContext('2d');

function drawFighter(f) {
  const cfg = f.cfg;
  const want = (f.state === 'attack' && f.atkKind === 'special') ? 'special' : f.state;
  let a = getAnim(cfg, want), fallback = false;
  if (!a) { a = (want === 'run' ? getAnim(cfg, 'walk') : null) || getAnim(cfg, 'idle'); fallback = true; }
  ctx.save();
  ctx.translate(Math.round(f.x), Math.round(f.y));
  if (f.dead && f.deadT > 1.2) ctx.globalAlpha = Math.max(0, 1 - (f.deadT - 1.2) / 0.8);
  const flip = (f.dir > 0) !== (cfg.facing !== 'left');
  ctx.scale(flip ? -1 : 1, 1);
  f.spriteTop = f.y - f.h - 12;
  f.dbgRect = null;
  let drawn = false;
  if (a) {
    if (fallback) {
      if (f.state === 'attack') { const p = Math.min(1, f.atkT / atkDur(f)); ctx.translate(Math.sin(p * Math.PI) * 10, 0); ctx.rotate(Math.sin(p * Math.PI) * 0.18); }
      else if (f.state === 'hurt') { ctx.translate(-4, 0); ctx.rotate(-0.12); }
      else if (f.state === 'dead') ctx.rotate(-Math.min(1.45, f.deadT * 5));
    }
    const n = a.frames.length;
    let i;
    if (f.state === 'attack' && f.atkKind && !fallback) i = Math.min(n - 1, Math.floor(f.atkT / atkDur(f) * n));
    else if (fallback && f.state === 'dead') i = 0;
    else { i = Math.floor(f.t * a.fps); i = a.loop ? i % n : Math.min(i, n - 1); }
    const fr = a.frames[i];
    const sheet = a.sheet;
    const base = cfg.scale || ((cfg.targetH || sheet.refH) / sheet.refH);
    const s = base * (a.scale || 1);
    const ax = fr.ax !== undefined ? fr.ax : fr.sw / 2;
    const ay = fr.ay !== undefined ? fr.ay : fr.sh;
    const dw = fr.sw * s, dh = fr.sh * s, dx = -ax * s;
    const dy = -ay * s + (cfg.offsetY || 0) + (f.onGround ? (cfg.footOffset || 0) : 0);
    const maxA = cfg.maxAspect || MAX_ASPECT;
    const okDraw = sheet.canvas.width > 0 && Number.isFinite(dw) && Number.isFinite(dh) && dw > 0 && dh > 0 &&
      fr.sw <= maxA * fr.sh && dw <= MAX_DRAW && dh <= MAX_DRAW &&
      fr.sx >= 0 && fr.sy >= 0 && fr.sx + fr.sw <= sheet.canvas.width && fr.sy + fr.sh <= sheet.canvas.height;
    if (okDraw) {
      ctx.drawImage(sheet.canvas, fr.sx, fr.sy, fr.sw, fr.sh, dx, dy, dw, dh);
      if (f.hurtT > 0 && f.flash > 0 && !f.dead) {
        tmp.width = fr.sw; tmp.height = fr.sh;
        tctx.imageSmoothingEnabled = false;
        tctx.drawImage(sheet.canvas, fr.sx, fr.sy, fr.sw, fr.sh, 0, 0, fr.sw, fr.sh);
        tctx.globalCompositeOperation = 'source-in';
        tctx.fillStyle = '#fff'; tctx.fillRect(0, 0, fr.sw, fr.sh);
        ctx.globalAlpha *= 0.85;
        ctx.drawImage(tmp, 0, 0, fr.sw, fr.sh, dx, dy, dw, dh);
      }
      if (fallback && f.state === 'block') { ctx.globalAlpha = 0.6; ctx.fillStyle = '#9cf'; ctx.fillRect(f.w / 2 - 2, -f.h * 0.8, 6, f.h * 0.6); }
      f.spriteTop = f.y + dy + (fr.ty || 0) * s;
      f.dbgRect = { x: flip ? f.x - dx - dw : f.x + dx, y: f.y + dy, w: dw, h: dh };
      if (f === player) f.dbg = { sheet, fr, key: a.key, row: a.row, idx: i, n, ax, ay, fallback, want };
      drawn = true;
    }
  }
  if (!drawn) { drawPlaceholder(f, cfg); if (f === player) f.dbg = null; }
  ctx.restore();
}
function drawPlaceholder(f, cfg) {
  const w = f.w, h = f.h, t = f.t, s = f.state;
  const col = (f.hurtT > 0 && f.flash > 0) ? '#fff' : cfg.color;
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
  const w = 34, hgt = 5, x = f.x - w / 2;
  const top = f.spriteTop;
  let y = Math.min(top - hgt - 3, top - 1);
  for (const p of platforms) {
    if (f.x + w / 2 > p.x && f.x - w / 2 < p.x + p.w && p.y < f.y - 4) {
      const ceiling = p.y + 10;
      if (y < ceiling + 2 && y + hgt > p.y - 2) y = ceiling + 2;
    }
  }
  y = Math.max(y, 2);
  ctx.fillStyle = '#000a'; ctx.fillRect(x, y, w, hgt);
  ctx.fillStyle = '#e44'; ctx.fillRect(x, y, w * f.hp / f.maxHp, hgt);
}
function drawDebugWorld() {
  ctx.lineWidth = 1;
  for (const f of [player, ...enemies]) {
    const b = box(f);
    ctx.strokeStyle = '#0f0'; ctx.strokeRect(b.x, b.y, b.w, b.h);
    if (f.dbgRect) { ctx.strokeStyle = '#0ff'; ctx.strokeRect(f.dbgRect.x, f.dbgRect.y, f.dbgRect.w, f.dbgRect.h); }
    if (f.atkKind) { const a = attackBox(f); ctx.strokeStyle = '#f00'; ctx.strokeRect(a.x, a.y, a.w, a.h); }
    ctx.strokeStyle = '#f0f'; ctx.fillStyle = '#f0f';
    ctx.beginPath(); ctx.moveTo(f.x - 8, f.y); ctx.lineTo(f.x + 8, f.y); ctx.moveTo(f.x, f.y - 8); ctx.lineTo(f.x, f.y + 8); ctx.stroke();
    ctx.beginPath(); ctx.arc(f.x, f.y, 3, 0, 7); ctx.fill();
  }
}
function drawDebugPreview() {
  const px = 8, py = 70, S = 110;
  const sheetAll = images[player.cfg.image];
  let d = player.dbg, label1 = '', label2 = '';
  if (browseRow >= 0 && sheetAll && sheetAll.valid[browseRow]) {
    const band = sheetAll.valid[browseRow];
    const idx = Math.floor(performance.now() / 150) % band.frames.length;
    const f = band.frames[idx];
    d = { sheet: sheetAll, fr: { sx: f.x, sy: band.y, sw: f.w, sh: band.h }, ax: f.w / 2, ay: f.bot - band.y + 1 };
    label1 = `BROWSE row ${browseRow} f${idx + 1}/${band.frames.length}`;
    label2 = `src ${f.x},${band.y} ${f.w}x${band.h}`;
  } else if (d) {
    label1 = `${d.want}${d.fallback ? '*fx' : ''} row ${d.row} f${d.idx + 1}/${d.n}`;
    label2 = `src ${d.fr.sx},${d.fr.sy} ${d.fr.sw}x${d.fr.sh}`;
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#000c'; ctx.fillRect(px - 3, py - 3, S + 6, S + 48);
  ctx.fillStyle = '#556'; ctx.fillRect(px, py, S, S);
  if (d) {
    const fr = d.fr, pad = 8, cw = d.sheet.canvas.width, ch = d.sheet.canvas.height;
    const rx = Math.max(0, fr.sx - pad), ry = Math.max(0, fr.sy - pad);
    const rw = Math.min(cw - rx, fr.sw + pad * 2), rh = Math.min(ch - ry, fr.sh + pad * 2);
    const k = Math.min(S / rw, S / rh);
    ctx.drawImage(d.sheet.canvas, rx, ry, rw, rh, px, py, rw * k, rh * k);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#ff0'; ctx.strokeRect(px + (fr.sx - rx) * k, py + (fr.sy - ry) * k, fr.sw * k, fr.sh * k);
    ctx.strokeStyle = '#f0f';
    const fy = py + (fr.sy - ry + d.ay) * k, fx = px + (fr.sx - rx + d.ax) * k;
    ctx.beginPath(); ctx.moveTo(px, fy); ctx.lineTo(px + S, fy); ctx.moveTo(fx, py); ctx.lineTo(fx, py + S); ctx.stroke();
  } else { ctx.fillStyle = '#fff'; ctx.font = '10px monospace'; ctx.fillText('placeholder', px + 4, py + 14); }
  ctx.fillStyle = '#fff'; ctx.font = '10px monospace'; ctx.textAlign = 'left';
  ctx.fillText(label1, px, py + S + 11);
  ctx.fillText(label2, px, py + S + 23);
  ctx.fillStyle = '#ff0'; ctx.fillText('tap panel = next row', px, py + S + 35);
  ctx.restore();
}
function render() {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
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
  if (debug) drawDebugWorld();
  enemies.forEach(drawBar);
  for (const p of particles) {
    if (p.txt) { ctx.fillStyle = '#ffd'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(p.txt, p.x, p.y); }
    else { ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, 3, 3); }
  }
  ctx.restore();
  if (debug) drawDebugPreview();
  if (waveBanner > 0) {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 36px sans-serif'; ctx.textAlign = 'center';
    ctx.globalAlpha = Math.min(1, waveBanner); ctx.fillText('WAVE ' + wave, W / 2, 120); ctx.globalAlpha = 1;
  }
}

/* ================= LOOP ================= */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  try {
    if (inspect) drawInspector();
    else { update(dt); render(); }
  } catch (err) { console.error(err); }
  requestAnimationFrame(frame);
}
restart();
requestAnimationFrame(frame);
})();
