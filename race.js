'use strict';
/*
 * Characters and the weekly race. Loaded after app.js and uses its helpers
 * (Store, dayPoints, goalsFor, people, nameOf, today, addDays, mondayOf, parseDay, $, $$, esc, fmt, state, render, toast, openDialog).
 *
 * - A character lives in the person's profile item as data.avatar:
 *     { kind: 'char', color, ears, face, hat }  or  { kind: 'photo', src: <256px JPEG data URL> }
 * - The race is this week's regular points (Mon–Sun). The finish line is a perfect week:
 *   7 × the most goals either of you has.
 * - The map is generated from the week (same for both of you) and themed by the real season.
 */

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

/* ---------- Seeded randomness (so a week's map is the same on both phones) ---------- */
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, list) => list[Math.floor(r() * list.length)];

/* ---------- Characters ---------- */
const CHAR_COLORS = ['#f2a65a', '#e8737f', '#b08ce0', '#5fa8e8', '#4cc3a6', '#8ccf5e', '#f5cd4b', '#a5806a'];
const CHAR_EARS = [['none', 'None'], ['bear', 'Bear'], ['cat', 'Cat'], ['bunny', 'Bunny'], ['antenna', 'Antennae']];
const CHAR_FACES = [['happy', 'Happy'], ['grin', 'Grin'], ['cool', 'Cool'], ['sleepy', 'Sleepy'], ['wink', 'Wink']];
const CHAR_HATS = [['none', 'None'], ['beanie', 'Beanie'], ['cap', 'Cap'], ['band', 'Sweatband'], ['crown', 'Crown'], ['bow', 'Bow']];

function defaultAvatar(uid) {
  const r = rng(hashStr(uid || 'x'));
  return { kind: 'char', color: pick(r, CHAR_COLORS), ears: 'none', face: 'happy', hat: 'none' };
}
const avatarOf = (uid) => Store.item(`profile:${uid}`)?.data.avatar || defaultAvatar(uid);

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v + amt)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function charSVG(a, size) {
  const col = CHAR_COLORS.includes(a.color) ? a.color : CHAR_COLORS[0];
  const dark = shade(col, -45);
  const ears = {
    bear: `<circle cx="27" cy="27" r="12" fill="${col}"/><circle cx="73" cy="27" r="12" fill="${col}"/><circle cx="27" cy="27" r="6" fill="${dark}" opacity=".5"/><circle cx="73" cy="27" r="6" fill="${dark}" opacity=".5"/>`,
    cat: `<path d="M20 44 L26 10 L46 28 Z" fill="${col}"/><path d="M80 44 L74 10 L54 28 Z" fill="${col}"/><path d="M26 34 L28 18 L38 28 Z" fill="${dark}" opacity=".45"/><path d="M74 34 L72 18 L62 28 Z" fill="${dark}" opacity=".45"/>`,
    bunny: `<ellipse cx="37" cy="16" rx="8" ry="20" fill="${col}"/><ellipse cx="63" cy="16" rx="8" ry="20" fill="${col}"/><ellipse cx="37" cy="17" rx="4" ry="13" fill="#f7b6c2"/><ellipse cx="63" cy="17" rx="4" ry="13" fill="#f7b6c2"/>`,
    antenna: `<path d="M40 26 L33 8 M60 26 L67 8" stroke="${dark}" stroke-width="3" stroke-linecap="round"/><circle cx="33" cy="8" r="5" fill="#f5cd4b"/><circle cx="67" cy="8" r="5" fill="#f5cd4b"/>`,
  }[a.ears] || '';
  const eye = (x) => `<circle cx="${x}" cy="52" r="4.6" fill="#232323"/><circle cx="${x + 1.5}" cy="50.5" r="1.5" fill="#fff"/>`;
  const faces = {
    happy: `${eye(39)}${eye(61)}<path d="M41 63 Q50 71 59 63" stroke="#232323" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    grin: `${eye(39)}${eye(61)}<path d="M39 61 Q50 61 61 61 Q59 75 50 75 Q41 75 39 61 Z" fill="#232323"/><path d="M43 69 Q50 74 57 69 Q55 74 50 74 Q45 74 43 69 Z" fill="#f08a99"/>`,
    cool: `<rect x="29" y="45" width="18" height="11" rx="4" fill="#232323"/><rect x="53" y="45" width="18" height="11" rx="4" fill="#232323"/><path d="M47 49 H53" stroke="#232323" stroke-width="3"/><path d="M43 65 Q52 70 59 63" stroke="#232323" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    sleepy: `<path d="M34 53 Q39 57 44 53 M56 53 Q61 57 66 53" stroke="#232323" stroke-width="3" fill="none" stroke-linecap="round"/><ellipse cx="50" cy="66" rx="4" ry="3.5" fill="#232323"/>`,
    wink: `${eye(39)}<path d="M56 53 Q61 49 66 53" stroke="#232323" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M41 63 Q50 71 59 63" stroke="#232323" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  }[a.face] || '';
  const hats = {
    beanie: `<path d="M20 40 Q22 12 50 12 Q78 12 80 40 Z" fill="#e8737f"/><rect x="18" y="35" width="64" height="9" rx="4.5" fill="#c4505d"/><circle cx="50" cy="10" r="6" fill="#fff"/>`,
    cap: `<path d="M22 38 Q24 14 50 14 Q76 14 78 38 Z" fill="#3e6fd8"/><path d="M50 36 H92 Q90 42 78 42 H50 Z" fill="#2a54ad"/><circle cx="50" cy="15" r="3" fill="#2a54ad"/>`,
    band: `<rect x="17" y="34" width="66" height="9" rx="4.5" fill="#fff"/><rect x="17" y="37" width="66" height="3" fill="#e8737f"/>`,
    crown: `<path d="M28 34 L30 14 L40 24 L50 10 L60 24 L70 14 L72 34 Z" fill="#f5cd4b" stroke="#d6a821" stroke-width="2" stroke-linejoin="round"/><circle cx="50" cy="26" r="3" fill="#e8737f"/>`,
    bow: `<path d="M64 24 L52 16 L52 32 Z M64 24 L76 16 L76 32 Z" fill="#e8737f"/><circle cx="64" cy="24" r="4" fill="#c4505d"/>`,
  }[a.hat] || '';
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true" class="char-svg">
    ${ears}
    <circle cx="50" cy="57" r="35" fill="${col}"/>
    <ellipse cx="50" cy="74" rx="20" ry="12" fill="#fff" opacity=".22"/>
    <circle cx="31" cy="62" r="5" fill="#f08a99" opacity=".55"/><circle cx="69" cy="62" r="5" fill="#f08a99" opacity=".55"/>
    ${faces}${hats}</svg>`;
}

function avatarFromData(a, size, label = '') {
  if (a.kind === 'photo' && typeof a.src === 'string' && a.src.startsWith('data:image/')) {
    return `<img class="avatar photo" src="${esc(a.src)}" width="${size}" height="${size}" alt="${esc(label)}">`;
  }
  return `<span class="avatar" style="width:${size}px;height:${size}px" ${label ? `role="img" aria-label="${esc(label)}"` : ''}>${charSVG(a, size)}</span>`;
}
function avatarHTML(uid, size) { return avatarFromData(avatarOf(uid), size); }

/* ---------- Character maker ---------- */
let draft = null;
let charTab = 'make';

function openChar() {
  draft = { ...avatarOf(Store.me) };
  charTab = draft.kind === 'photo' ? 'photo' : 'make';
  if (draft.kind !== 'char') draft = { ...defaultAvatar(Store.me), photo: draft.src };
  renderChar();
  openDialog($('#charDialog'));
}

function renderChar() {
  const chips = (key, list) => `<div class="char-row" role="group" aria-label="${key}">${list.map(([v, label]) =>
    `<button class="chip-btn" data-char="${key}" data-val="${v}" aria-pressed="${draft[key] === v}">${label}</button>`).join('')}</div>`;
  const showPhoto = charTab === 'photo' && draft.photo;
  $('#charBody').innerHTML = `
    <div class="char-preview">${showPhoto ? avatarFromData({ kind: 'photo', src: draft.photo }, 120) : avatarFromData(draft, 120)}</div>
    <div class="char-tabs" role="tablist">
      <button role="tab" data-char-tab="make" aria-selected="${charTab === 'make'}">Make one</button>
      <button role="tab" data-char-tab="photo" aria-selected="${charTab === 'photo'}">Use a photo</button>
    </div>
    ${charTab === 'make' ? `
      <h3 class="char-h">Color</h3>
      <div class="char-row swatches">${CHAR_COLORS.map((c) => `<button class="swatch" data-char="color" data-val="${c}" aria-pressed="${draft.color === c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}</div>
      <h3 class="char-h">Ears</h3>${chips('ears', CHAR_EARS)}
      <h3 class="char-h">Face</h3>${chips('face', CHAR_FACES)}
      <h3 class="char-h">Hat</h3>${chips('hat', CHAR_HATS)}
      <button class="btn wide" id="charRandom">🎲 Surprise me</button>`
    : `
      <label class="btn wide file-btn">📷 ${draft.photo ? 'Choose a different photo' : 'Choose a photo'}
        <input type="file" accept="image/*" id="charFile" hidden></label>
      <p class="hint left">Any photo works. It’s cropped to a circle around the middle and shrunk to 256 × 256 so it syncs quickly.</p>`}
    <div class="sheet-foot">
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="charSave">Save</button>
    </div>`;
}

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const S = 256;
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = S; c.height = S;
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, S, S);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Couldn’t read that photo')); };
    img.src = url;
  });
}

function saveChar() {
  const me = Store.me;
  let avatar;
  if (charTab === 'photo') {
    if (!draft.photo) { toast('Choose a photo first'); return; }
    avatar = { kind: 'photo', src: draft.photo };
  } else {
    avatar = { kind: 'char', color: draft.color, ears: draft.ears, face: draft.face, hat: draft.hat };
  }
  const prev = Store.item(`profile:${me}`)?.data || {};
  Store.put({ id: `profile:${me}`, kind: 'profile', owner: me, data: { ...prev, avatar } });
  $('#charDialog').close();
  toast('Character saved');
}

/* ---------- Race math ---------- */
const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
function weekScore(uid, mon) {
  const t = today();
  const days = [];
  let pts = 0, perfect = 0, exceed = 0;
  for (let i = 0; i < 7; i += 1) {
    const d = addDays(mon, i);
    if (d > t) { days.push(null); continue; }
    const p = dayPoints(uid, d);
    pts += p.pts; perfect += p.perfect; exceed += p.exceed;
    days.push(p.voided ? 'void' : p.logged ? p.pts : 0);
  }
  return { uid, pts, perfect, exceed, days };
}
const finishLine = () => 7 * Math.max(1, ...people().map((u) => goalsFor(u).length));
const progressOf = (pts, finish) => Math.max(0, Math.min(1, pts / finish));
function leaderOf(scores) {
  if (scores.length < 2) return null;
  const sorted = [...scores].sort((a, b) => b.pts - a.pts);
  return sorted[0].pts > sorted[1].pts ? sorted[0].uid : null; // null = tied
}

/* ---------- Seasons and courses ---------- */
function seasonOf(mon) {
  const m = parseDay(addDays(mon, 3)).getMonth(); // the week's Thursday decides
  return m === 11 || m <= 1 ? 'winter' : m <= 4 ? 'spring' : m <= 7 ? 'summer' : 'fall';
}
const SEASONS = {
  winter: { label: 'Winter', emoji: '❄️', names: ['Frosty Pines Pass', 'Snowdrift Summit', 'Icicle Ridge Run', 'Cocoa Cabin Trail', 'Polar Peak Dash'] },
  spring: { label: 'Spring', emoji: '🌷', names: ['Blossom Meadow Loop', 'Tulip Valley Trail', 'Rainy Day Ramble', 'Butterfly Bend', 'Daisy Hill Dash'] },
  summer: { label: 'Summer', emoji: '☀️', names: ['Sandy Shore Sprint', 'Palm Cove Run', 'Seashell Strand', 'Sunset Boardwalk', 'Tidepool Trail'] },
  fall: { label: 'Fall', emoji: '🍂', names: ['Maple Lane Marathon', 'Pumpkin Patch Path', 'Cider Mill Circuit', 'Harvest Hollow', 'Golden Leaf Loop'] },
};
const W = 360, H = 560;

function smoothPath(pts) {
  // Catmull-Rom through the points, as cubic Béziers.
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

function courseFor(mon) {
  const season = seasonOf(mon);
  const r = rng(hashStr(`tally-race-${mon}`));
  const name = pick(r, SEASONS[season].names);
  const turns = 4 + Math.floor(r() * 2);
  const startLeft = r() < 0.5;
  const pts = [[W / 2, H - 34]];
  for (let i = 1; i <= turns; i += 1) {
    const y = H - 34 - (i * (H - 120)) / (turns + 1);
    const left = (i % 2 === 1) === startLeft;
    pts.push([left ? 62 + r() * 46 : W - 62 - r() * 46, y + (r() - 0.5) * 22]);
  }
  pts.push([W / 2 + (r() - 0.5) * 60, 70]);
  const path = smoothPath(pts);

  // Scenery placed away from the trail (checked against the corner points and their midpoints).
  const near = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    for (let k = 0; k <= 6; k += 1) near.push([pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * k) / 6, pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * k) / 6]);
  }
  const items = [];
  for (let tries = 0; tries < 400 && items.length < 30; tries += 1) {
    const x = 16 + r() * (W - 32), y = 110 + r() * (H - 130);
    if (near.some(([px, py]) => Math.hypot(px - x, py - y) < 40)) continue;
    if (items.some((it) => Math.hypot(it.x - x, it.y - y) < 30)) continue;
    items.push({ x, y, s: 0.8 + r() * 0.5, v: r() });
  }
  items.sort((a, b) => a.y - b.y); // draw back to front
  return { season, name, path, start: pts[0], end: pts[pts.length - 1], items, seed: r() };
}

/* ---------- Map drawing ---------- */
function sceneryItem(season, it) {
  const t = `translate(${it.x.toFixed(1)} ${it.y.toFixed(1)}) scale(${it.s.toFixed(2)})`;
  if (season === 'winter') {
    return it.v < 0.78
      ? `<g transform="${t}"><rect x="-2" y="6" width="4" height="7" fill="#7a5a43"/><path d="M0 -20 L13 8 H-13 Z" fill="#2f6f57"/><path d="M0 -20 L6 -7 Q0 -4 -6 -7 Z" fill="#fff"/><path d="M-9 0 Q0 4 9 0 L11 5 H-11 Z" fill="#fff" opacity=".85"/></g>`
      : `<g transform="${t}"><circle cy="4" r="9" fill="#fff" stroke="#cfe0ee"/><circle cy="-8" r="6" fill="#fff" stroke="#cfe0ee"/><circle cx="-2" cy="-9" r="1" fill="#333"/><circle cx="2" cy="-9" r="1" fill="#333"/><path d="M0 -7 L5 -6 L0 -5 Z" fill="#f2a65a"/></g>`;
  }
  if (season === 'spring') {
    if (it.v < 0.45) return `<g transform="${t}"><rect x="-2" y="2" width="4" height="10" fill="#7a5a43"/><circle cy="-6" r="12" fill="#7cc46a"/><circle cx="-5" cy="-9" r="3" fill="#f7b6c2"/><circle cx="5" cy="-4" r="3" fill="#f7b6c2"/><circle cx="2" cy="-12" r="3" fill="#f7b6c2"/></g>`;
    const petal = it.v < 0.75 ? '#e8737f' : '#f5cd4b';
    return `<g transform="${t}"><path d="M0 10 V0" stroke="#4f9a4a" stroke-width="2"/>${[0, 72, 144, 216, 288].map((a) => `<circle cx="${(4 * Math.cos((a * Math.PI) / 180)).toFixed(1)}" cy="${(4 * Math.sin((a * Math.PI) / 180) - 2).toFixed(1)}" r="3.4" fill="${petal}"/>`).join('')}<circle cy="-2" r="2.4" fill="#fff6c9"/></g>`;
  }
  if (season === 'summer') {
    if (it.v < 0.5) return `<g transform="${t}"><path d="M0 12 Q2 -2 -1 -12" stroke="#8a6a4a" stroke-width="3" fill="none"/><path d="M-1 -12 Q-14 -16 -18 -6 M-1 -12 Q10 -18 17 -8 M-1 -12 Q-6 -24 -14 -22 M-1 -12 Q6 -24 13 -21" stroke="#3f9a5a" stroke-width="4" fill="none" stroke-linecap="round"/></g>`;
    if (it.v < 0.75) return `<g transform="${t}"><path d="M0 12 V-6" stroke="#666" stroke-width="1.5"/><path d="M-14 -4 Q0 -18 14 -4 Z" fill="${it.v < 0.62 ? '#e8737f' : '#5fa8e8'}"/><path d="M-5 -4 Q0 -16 5 -4" fill="#fff" opacity=".6"/></g>`;
    return `<g transform="${t}"><path d="M-6 4 Q0 -8 6 4 Z" fill="#f7c9a5"/><path d="M-4 3 L0 -5 L4 3" stroke="#e8a27a" fill="none"/></g>`;
  }
  // fall
  if (it.v < 0.7) {
    const leaf = ['#e07b39', '#d1493f', '#e8b23a'][Math.floor(it.v * 10) % 3];
    return `<g transform="${t}"><rect x="-2" y="2" width="4" height="10" fill="#6b4a33"/><circle cy="-6" r="12" fill="${leaf}"/><circle cx="-6" cy="-2" r="7" fill="${leaf}"/><circle cx="6" cy="-3" r="7" fill="${shade(leaf.length === 7 ? leaf : '#e07b39', -20)}"/></g>`;
  }
  return `<g transform="${t}"><ellipse cy="2" rx="9" ry="7" fill="#e8892f"/><path d="M-4 -4 Q0 2 -3 8 M4 -4 Q0 2 3 8" stroke="#c96d1d" fill="none"/><rect x="-1.5" y="-8" width="3" height="5" fill="#5a7a3a"/></g>`;
}

function backdrop(c) {
  const r = rng(hashStr(`bg-${c.name}`));
  if (c.season === 'winter') {
    return `<defs><linearGradient id="bgw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe6f7"/><stop offset=".3" stop-color="#eef6fc"/><stop offset="1" stop-color="#fbfdff"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#bgw)"/>
      <path d="M0 110 L50 46 L92 92 L150 24 L214 98 L262 52 L312 96 L360 60 V130 H0 Z" fill="#a9c5dc"/>
      <path d="M150 24 L168 46 L160 50 L150 42 L140 52 L132 46 Z M50 46 L62 62 L50 58 L40 64 Z M262 52 L274 66 L262 62 L252 68 Z" fill="#fff"/>
      <path d="M0 126 Q90 104 180 120 T360 116 V140 H0 Z" fill="#fbfdff"/>`;
  }
  if (c.season === 'spring') {
    return `<defs><linearGradient id="bgs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe6f5"/><stop offset=".22" stop-color="#e3f4d2"/><stop offset="1" stop-color="#b9e09a"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#bgs)"/>
      <path d="M0 120 Q80 70 170 112 Q260 150 360 96 V150 H0 Z" fill="#9fd37f"/>
      <ellipse cx="${60 + r() * 240}" cy="${300 + r() * 120}" rx="40" ry="16" fill="#8fcbe6" opacity=".85"/>
      <g class="cloud"><ellipse cx="70" cy="44" rx="26" ry="10" fill="#fff"/><ellipse cx="88" cy="38" rx="16" ry="10" fill="#fff"/></g>
      <g class="cloud slow"><ellipse cx="270" cy="62" rx="30" ry="11" fill="#fff"/><ellipse cx="250" cy="56" rx="16" ry="10" fill="#fff"/></g>`;
  }
  if (c.season === 'summer') {
    return `<defs><linearGradient id="bgu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc8ef"/><stop offset=".2" stop-color="#4aa9df"/><stop offset=".21" stop-color="#f6e2b3"/><stop offset="1" stop-color="#f1d49a"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#bgu)"/>
      <g class="sun"><circle cx="300" cy="44" r="20" fill="#ffd54a"/>${Array.from({ length: 8 }, (_, i) => `<path d="M300 44 m0 -30 v-8" stroke="#ffd54a" stroke-width="3" stroke-linecap="round" transform="rotate(${i * 45} 300 44)"/>`).join('')}</g>
      <path class="wave" d="M0 112 Q15 104 30 112 T60 112 T90 112 T120 112 T150 112 T180 112 T210 112 T240 112 T270 112 T300 112 T330 112 T360 112 T390 112" stroke="#fff" stroke-width="3" fill="none" opacity=".8"/>`;
  }
  return `<defs><linearGradient id="bgf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6d9a8"/><stop offset=".24" stop-color="#f2e2c4"/><stop offset="1" stop-color="#e3c48e"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#bgf)"/>
    <path d="M0 118 Q70 70 150 104 Q230 136 360 84 V150 H0 Z" fill="#d9a35b"/>
    <path d="M0 132 Q110 106 210 128 T360 120 V160 H0 Z" fill="#e7c07a"/>`;
}

function weather(c) {
  if (reduceMotion()) return '';
  const r = rng(hashStr(`wx-${c.name}`));
  const n = 16;
  const make = (fn) => Array.from({ length: n }, (_, i) => fn(i, 10 + r() * (W - 20), (r() * 6).toFixed(2), (5 + r() * 5).toFixed(2))).join('');
  if (c.season === 'winter') return make((i, x, d, dur) => `<circle class="fall" cx="${x.toFixed(0)}" cy="-10" r="${(1.5 + (i % 3)).toFixed(1)}" fill="#fff" style="animation-delay:-${d}s;animation-duration:${dur}s"/>`);
  if (c.season === 'fall') return make((i, x, d, dur) => `<path class="fall spin" d="M0 -5 Q5 0 0 5 Q-5 0 0 -5 Z" transform="translate(${x.toFixed(0)} -10)" fill="${['#e07b39', '#d1493f', '#e8b23a'][i % 3]}" style="animation-delay:-${d}s;animation-duration:${dur}s"/>`);
  if (c.season === 'spring') return make((i, x, d, dur) => `<ellipse class="fall spin" cx="${x.toFixed(0)}" cy="-10" rx="3" ry="2" fill="#f7b6c2" style="animation-delay:-${d}s;animation-duration:${(Number(dur) + 3).toFixed(2)}s"/>`);
  return ''; // summer: the sun spins and the waves roll instead
}

function mapSVG(c, finish) {
  const flags = [0.25, 0.5, 0.75].map((f) => `<g class="checkpoint" data-at="${f}"><path d="M0 0 V-18" stroke="#555" stroke-width="2"/><path d="M0 -18 L12 -14 L0 -10 Z" fill="#e8737f"/><text x="4" y="12" font-size="10" fill="#333" font-weight="700">${Math.round(finish * f)}</text></g>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="race-map" role="img" aria-label="${esc(c.name)}, ${SEASONS[c.season].label.toLowerCase()} race map">
    ${backdrop(c)}
    <g class="weather">${weather(c)}</g>
    ${c.items.map((it) => sceneryItem(c.season, it)).join('')}
    <path d="${c.path}" fill="none" stroke="rgba(0,0,0,.12)" stroke-width="22" stroke-linecap="round" transform="translate(0 3)"/>
    <path d="${c.path}" fill="none" stroke="${c.season === 'winter' ? '#e6eef5' : c.season === 'summer' ? '#fbefd2' : '#f3e5c4'}" stroke-width="20" stroke-linecap="round" id="trail"/>
    <path d="${c.path}" fill="none" stroke="${c.season === 'winter' ? '#b9cddd' : '#d2b98a'}" stroke-width="2" stroke-dasharray="6 8" stroke-linecap="round"/>
    ${flags}
    <g transform="translate(${c.start[0]} ${c.start[1] + 4})"><rect x="-22" y="-5" width="44" height="10" fill="#fff" stroke="#333" stroke-width="1.5"/><text y="3.5" text-anchor="middle" font-size="8" font-weight="800" fill="#333" letter-spacing="1">START</text></g>
    <g transform="translate(${c.end[0]} ${c.end[1]})" class="finish">
      <path d="M-26 0 V-34 M26 0 V-34" stroke="#555" stroke-width="3"/>
      <rect x="-28" y="-44" width="56" height="14" rx="3" fill="#232323"/>
      <text y="-34" text-anchor="middle" font-size="9" font-weight="800" fill="#fff" letter-spacing="1.5">FINISH</text>
      ${Array.from({ length: 8 }, (_, i) => `<rect x="${-26 + i * 6.5}" y="-4" width="6.5" height="4" fill="${i % 2 ? '#232323' : '#fff'}"/><rect x="${-26 + i * 6.5}" y="0" width="6.5" height="4" fill="${i % 2 ? '#fff' : '#232323'}"/>`).join('')}
    </g>
    <g id="runners"></g>
  </svg>`;
}

/* ---------- The strip at the bottom of Today ---------- */
const STRIP_KEY = 'tally.race.strip';
function renderRaceStrip() {
  const el = $('#raceStrip');
  if (!el || !Store.session) return;
  const mon = mondayOf(today());
  const finish = finishLine();
  const scores = people().map((u) => weekScore(u, mon));
  const leader = leaderOf(scores);
  // Redraw when the runners, their characters or names change; otherwise just move them.
  const ids = JSON.stringify(scores.map((s) => [s.uid, nameOf(s.uid), avatarOf(s.uid)]));
  const seen = lsGet(STRIP_KEY, {});
  const sunday = addDays(mon, 6);
  const daysLeft = Math.round((parseDay(sunday) - parseDay(today())) / 86400000);

  if (el.dataset.ids !== ids || el.dataset.week !== mon) {
    el.dataset.ids = ids;
    el.dataset.week = mon;
    el.innerHTML = `
      <div class="rs-head"><h2 class="section-title">Weekly race 🏁</h2>
        <span class="rs-sub">${daysLeft === 0 ? 'Ends tonight' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`} · see the map ›</span></div>
      <div class="rs-banner" hidden></div>
      <div class="rs-track">${scores.map((s) => `
        <div class="rs-lane" data-uid="${esc(s.uid)}">
          <div class="rs-runner" style="--p:${seen.week === mon ? progressOf(seen.pts?.[s.uid] || 0, finish) : 0}">
            ${avatarHTML(s.uid, 34)}<span class="rs-crown" aria-hidden="true">👑</span>
          </div>
        </div>`).join('')}
        <span class="rs-flag" aria-hidden="true">🏁</span>
      </div>
      <div class="rs-board">${scores.map((s) => `<div class="rs-row" data-uid="${esc(s.uid)}"><span class="rs-name">${esc(nameOf(s.uid))}</span><strong class="rs-pts"></strong></div>`).join('')}</div>`;
  }

  // Move runners (CSS transitions do the sliding) and update the numbers.
  // Two frames, so a freshly drawn strip paints its old positions first and then slides.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    scores.forEach((s) => {
      const lane = el.querySelector(`.rs-lane[data-uid="${CSS.escape(s.uid)}"]`);
      lane.querySelector('.rs-runner').style.setProperty('--p', progressOf(s.pts, finish));
      lane.classList.toggle('lead', s.uid === leader);
      el.querySelector(`.rs-row[data-uid="${CSS.escape(s.uid)}"] .rs-pts`).textContent = `${fmt(s.pts)} pts`;
    });
  }));

  // Lead change since this phone last looked: celebrate once.
  if (leader && seen.week === mon && seen.leader && seen.leader !== leader) {
    const b = el.querySelector('.rs-banner');
    b.textContent = `👑 ${nameOf(leader)} ${leader === Store.me ? '(you!) ' : ''}took the lead!`;
    b.hidden = false;
    b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    setTimeout(() => { b.hidden = true; }, 5000);
    if (!reduceMotion()) {
      // The new leader leaps and spins (after sliding into place), and confetti pops out of the strip.
      const lane = el.querySelector(`.rs-lane[data-uid="${CSS.escape(leader)}"]`);
      setTimeout(() => {
        lane.classList.remove('champ'); void lane.offsetWidth; lane.classList.add('champ');
        setTimeout(() => lane.classList.remove('champ'), 2000);
      }, 900);
      let box = el.querySelector('.rs-confetti');
      if (!box) { box = document.createElement('div'); box.className = 'rs-confetti'; el.appendChild(box); }
      setTimeout(() => confettiCannons(box, 50), 900);
    }
  }
  lsSet(STRIP_KEY, { week: mon, leader: leader || seen.leader || null, pts: Object.fromEntries(scores.map((s) => [s.uid, s.pts])) });
}

/* ---------- The race map screen ---------- */
const SEEN_KEY_RACE = 'tally.race.map';

function wins() {
  const all = people();
  const firstDays = all.map((u) => entriesOf(u)[0]?.data.date).filter(Boolean).sort();
  const res = { by: {}, ties: 0, last: null };
  if (!firstDays.length || all.length < 2) return res;
  const thisMon = mondayOf(today());
  for (let mon = mondayOf(firstDays[0]); mon < thisMon; mon = addDays(mon, 7)) {
    const scores = all.map((u) => weekScore(u, mon));
    if (scores.every((s) => s.days.every((d) => !d || d === 'void'))) continue; // nobody logged (or it was all voided)
    const lead = leaderOf(scores);
    if (lead) res.by[lead] = (res.by[lead] || 0) + 1; else res.ties += 1;
    res.last = { mon, lead, scores };
  }
  return res;
}

function renderRace() {
  const panel = $('#tab-race');
  const mon = mondayOf(today());
  const c = courseFor(mon);
  const finish = finishLine();
  const scores = people().map((u) => weekScore(u, mon)).sort((a, b) => b.pts - a.pts);
  const leader = leaderOf(scores);
  const S = SEASONS[c.season];
  const w = wins();
  const range = (m) => `${parseDay(m).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}–${parseDay(addDays(m, 6)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;

  // Background syncs redraw the app often; only redraw the map when something on it changed.
  const sig = JSON.stringify([mon, finish, scores, people().map((u) => [nameOf(u), avatarOf(u)]), w.by, w.ties]);
  if (panel.dataset.sig === sig && panel.childElementCount) return;
  panel.dataset.sig = sig;

  panel.innerHTML = `
    <div class="race-head">
      <button class="icon-btn" data-tab="today" aria-label="Back to Today">‹</button>
      <div><h2>${esc(c.name)}</h2><small>${S.emoji} ${S.label} course · ${esc(range(mon))}</small></div>
    </div>
    <div class="map-wrap">
      ${mapSVG(c, finish)}
      <div class="map-banner" hidden></div>
      <div class="confetti" aria-hidden="true"></div>
    </div>
    <p class="hint left">The trail is a perfect week: ${finish} points. A new course every Monday.</p>

    <h2 class="section-title">Standings</h2>
    <ol class="standings">${scores.map((s, i) => {
      const gap = scores[0].pts - s.pts;
      return `<li class="${s.uid === leader ? 'lead' : ''}">
        <span class="medal" aria-hidden="true">${leader ? (i === 0 ? '🥇' : '🥈') : '🤝'}</span>
        ${avatarHTML(s.uid, 40)}
        <div class="st-main"><strong>${esc(nameOf(s.uid))}${s.uid === Store.me ? ' <small>(you)</small>' : ''}</strong>
          <small>${s.pts >= finish ? 'Finished the course! 🎉' : `${fmt(finish - Math.max(0, s.pts))} to the finish`}${i > 0 && gap > 0 ? ` · ${fmt(gap)} behind` : ''}</small></div>
        <div class="st-pts"><strong>${fmt(s.pts)}</strong><small>pts</small>
          <span class="st-extra"><span class="k-perfect">★</span>${s.perfect} <span class="k-exceed">▲</span>${s.exceed}</span></div>
      </li>`;
    }).join('')}</ol>

    <h2 class="section-title">Day by day</h2>
    <table class="race-days"><thead><tr><th scope="col"><span class="sr">Person</span></th>${DAYS.map((d) => `<th scope="col">${d}</th>`).join('')}<th scope="col">Total</th></tr></thead>
      <tbody>${scores.map((s) => `<tr><th scope="row">${avatarHTML(s.uid, 22)}<span class="sr">${esc(nameOf(s.uid))}</span></th>
        ${s.days.map((d) => `<td>${d === null ? '<span class="muted">·</span>' : d === 'void' ? '<span class="muted" title="Voided">⊘</span>' : fmt(d)}</td>`).join('')}<td><strong>${fmt(s.pts)}</strong></td></tr>`).join('')}</tbody></table>

    <h2 class="section-title">Weekly wins</h2>
    <p class="wins">${people().map((u) => `${avatarHTML(u, 22)} <strong>${esc(nameOf(u))}</strong> ${w.by[u] || 0}`).join(' &nbsp;·&nbsp; ')}${w.ties ? ` &nbsp;·&nbsp; 🤝 ${w.ties} tie${w.ties === 1 ? '' : 's'}` : ''}</p>
    ${w.last ? `<p class="hint left">Last week (${esc(range(w.last.mon))}): ${w.last.lead
      ? `${esc(nameOf(w.last.lead))} won, ${w.last.scores.map((s) => fmt(s.pts)).sort((a, b) => b - a).join(' to ')}.`
      : `a tie at ${fmt(w.last.scores[0].pts)}.`}</p>` : '<p class="hint left">The first winner is crowned when this week ends.</p>'}`;

  placeCheckpoints(c);
  runRunners(mon, scores, leader, finish);
}

function trailPoint(path, len, p, lane, lanes) {
  const at = Math.max(0.001, Math.min(len - 0.001, len * p));
  const a = path.getPointAtLength(Math.max(0, at - 1));
  const b = path.getPointAtLength(Math.min(len, at + 1));
  const m = path.getPointAtLength(at);
  const nx = -(b.y - a.y), ny = b.x - a.x;
  const nl = Math.hypot(nx, ny) || 1;
  const off = lanes > 1 ? (lane - (lanes - 1) / 2) * 16 : 0;
  return { x: m.x + (nx / nl) * off, y: m.y + (ny / nl) * off };
}

function placeCheckpoints() {
  const path = $('#trail');
  if (!path) return;
  const len = path.getTotalLength();
  $$('.checkpoint').forEach((g) => {
    const pt = trailPoint(path, len, Number(g.dataset.at), 0, 1);
    g.setAttribute('transform', `translate(${(pt.x + 14).toFixed(1)} ${pt.y.toFixed(1)})`);
  });
}

let raceAnim = 0;
function runRunners(mon, scores, leader, finish) {
  const path = $('#trail');
  const layer = $('#runners');
  if (!path || !layer) return;
  const len = path.getTotalLength();
  const seen = lsGet(SEEN_KEY_RACE, {});
  const from = Object.fromEntries(scores.map((s) => [s.uid, seen.week === mon ? (seen.pts?.[s.uid] ?? 0) : 0]));
  const order = people(); // lanes stay put even when the standings change

  layer.innerHTML = order.map((u) => {
    const a = avatarOf(u);
    const inner = a.kind === 'photo'
      ? `<clipPath id="clip-${esc(u)}"><circle r="15"/></clipPath><image href="${esc(a.src)}" x="-15" y="-15" width="30" height="30" clip-path="url(#clip-${esc(u)})"/>`
      : `<g transform="translate(-17 -17)">${charSVG(a, 34).replace('<svg ', '<svg x="0" y="0" ')}</g>`;
    return `<g class="runner ${u === leader ? 'lead' : ''}" data-uid="${esc(u)}">
      <g class="bob"><circle r="19" fill="#fff" stroke="${u === leader ? '#f5b70a' : '#333'}" stroke-width="2.5" filter="drop-shadow(0 2px 2px rgba(0,0,0,.25))"/>${inner}
      ${u === leader ? '<text class="crown" y="-20" text-anchor="middle" font-size="14">👑</text>' : ''}</g>
      <text class="runner-name" y="32" text-anchor="middle">${esc(nameOf(u))}</text>
      <text class="gain" y="-30" text-anchor="middle"></text>
    </g>`;
  }).join('');

  const nodes = order.map((u, lane) => ({ u, lane, el: layer.querySelector(`[data-uid="${CSS.escape(u)}"]`) }));
  const to = Object.fromEntries(scores.map((s) => [s.uid, s.pts]));
  const place = (u, lane, pts) => {
    const pt = trailPoint(path, len, progressOf(pts, finish), lane, order.length);
    nodes[lane].el.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
  };
  nodes.forEach(({ u, lane }) => place(u, lane, from[u]));

  const save = () => lsSet(SEEN_KEY_RACE, { week: mon, pts: to, leader: leader || seen.leader || null });
  const moved = nodes.some(({ u }) => to[u] !== from[u]);
  cancelAnimationFrame(raceAnim);
  if (!moved || reduceMotion()) {
    nodes.forEach(({ u, lane }) => place(u, lane, to[u]));
    save();
    celebrate(seen, mon, leader);
    return;
  }

  // Gains float above the runners while they run.
  nodes.forEach(({ u, el }) => {
    const d = to[u] - from[u];
    if (!d) return;
    const g = el.querySelector('.gain');
    g.textContent = `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}`;
    g.classList.add(d > 0 ? 'up' : 'down', 'show');
    el.classList.add('running');
  });
  const t0 = performance.now();
  const dur = 1600;
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
  const step = (now) => {
    const k = ease(Math.min(1, (now - t0) / dur));
    nodes.forEach(({ u, lane }) => place(u, lane, from[u] + (to[u] - from[u]) * k));
    if (k < 1) { raceAnim = requestAnimationFrame(step); return; }
    nodes.forEach(({ el }) => el.classList.remove('running'));
    save();
    celebrate(seen, mon, leader);
  };
  raceAnim = requestAnimationFrame(step);
}

/* ---------- Lead-change celebrations ---------- */
const PARTY = ['#e8737f', '#f5cd4b', '#5fa8e8', '#4cc3a6', '#b08ce0', '#f2a65a', '#ffffff'];

// Two confetti cannons fire up from the bottom corners, then everything flutters down.
function confettiCannons(box, count) {
  const w = box.clientWidth || 340;
  const h = box.clientHeight || 400;
  const r = Math.random;
  box.innerHTML = Array.from({ length: count }, (_, i) => {
    const left = i % 2 === 0;
    const up = h * (0.45 + r() * 0.5);
    const out = (w * (0.15 + r() * 0.55)) * (left ? 1 : -1);
    const shape = ['', 'round', 'long'][i % 3];
    return `<i class="${shape}" style="${left ? 'left' : 'right'}:-6px;background:${PARTY[i % PARTY.length]};
      --dx:${out.toFixed(0)}px;--dy:${(-up).toFixed(0)}px;--dx2:${(out * 1.25 + (r() - 0.5) * 80).toFixed(0)}px;--dy2:${(h * 0.15 + r() * 40).toFixed(0)}px;
      --r:${Math.round(r() * 900 - 450)}deg;animation-delay:${(r() * 0.35).toFixed(2)}s;animation-duration:${(2.4 + r() * 1.2).toFixed(2)}s"></i>`;
  }).join('');
  setTimeout(() => { box.innerHTML = ''; }, 4200);
}

// A burst of rings and stars around a runner on the map.
function sparkleBurst(runner) {
  const stars = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return `<path class="spark" d="M0 -5 L1.4 -1.4 L5 0 L1.4 1.4 L0 5 L-1.4 1.4 L-5 0 L-1.4 -1.4 Z" fill="${PARTY[i % 6]}"
      style="--tx:${(Math.cos(a) * 46).toFixed(1)}px;--ty:${(Math.sin(a) * 46).toFixed(1)}px;animation-delay:${(i % 3) * 0.08}s"/>`;
  }).join('');
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'burst');
  g.innerHTML = `<circle class="ring" r="20" fill="none" stroke="#f5b70a" stroke-width="4"/>
    <circle class="ring r2" r="20" fill="none" stroke="#fff" stroke-width="3"/>${stars}`;
  runner.insertBefore(g, runner.firstChild);
  setTimeout(() => g.remove(), 2600);
}

function celebrate(seen, mon, leader) {
  if (!leader || seen.week !== mon || !seen.leader || seen.leader === leader) return;
  const wrap = $('.map-wrap');
  if (!wrap) return;
  const mine = leader === Store.me;
  const b = $('.map-banner');
  b.innerHTML = `${avatarHTML(leader, 28)} <span>${esc(nameOf(leader))} ${mine ? '(you!) ' : ''}takes the lead!</span>`;
  b.hidden = false;
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  setTimeout(() => { b.hidden = true; }, 6000);
  if (reduceMotion()) return;

  // 1. Big splash: spinning sunburst, the new leader bouncing in, a crown dropping on.
  const title = 'NEW LEADER!';
  const splash = document.createElement('div');
  splash.className = 'lead-splash';
  splash.setAttribute('aria-hidden', 'true');
  splash.innerHTML = `
    <div class="ls-rays"></div>
    <div class="ls-hero">${avatarHTML(leader, 96)}<span class="ls-crown">👑</span></div>
    <div class="ls-title">${[...title].map((ch, i) => `<span style="animation-delay:${0.35 + i * 0.05}s">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')}</div>
    <div class="ls-name">${esc(nameOf(leader))} ${mine ? '— that’s you! 🎉' : 'takes the lead'}</div>`;
  wrap.appendChild(splash);
  setTimeout(() => splash.classList.add('out'), 2600);
  setTimeout(() => splash.remove(), 3200);

  // 2. A little camera shake, confetti cannons, and a burst around the runner.
  wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
  confettiCannons($('.confetti'), 110);
  const runner = $(`.runner[data-uid="${CSS.escape(leader)}"]`);
  if (runner) {
    sparkleBurst(runner);
    runner.classList.add('champ');
    setTimeout(() => runner.classList.remove('champ'), 2400);
  }
}

/* ---------- Events ---------- */
document.addEventListener('click', (e) => {
  if (e.target.closest('#raceStrip')) { state.tab = 'race'; render(); window.scrollTo(0, 0); return; }
  const t = e.target.closest('button');
  if (!t) return;
  if (t.id === 'openChar') { $('#menuDialog').close(); openChar(); return; }
  if (t.dataset.charTab) { charTab = t.dataset.charTab; renderChar(); return; }
  if (t.dataset.char) { draft[t.dataset.char] = t.dataset.val; renderChar(); return; }
  if (t.id === 'charRandom') {
    const r = rng((Math.random() * 2 ** 32) >>> 0);
    Object.assign(draft, { color: pick(r, CHAR_COLORS), ears: pick(r, CHAR_EARS)[0], face: pick(r, CHAR_FACES)[0], hat: pick(r, CHAR_HATS)[0] });
    renderChar();
    return;
  }
  if (t.id === 'charSave') saveChar();
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.id === 'raceStrip') { e.preventDefault(); state.tab = 'race'; render(); }
});
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'charFile' || !e.target.files[0]) return;
  try {
    draft.photo = await readPhoto(e.target.files[0]);
    renderChar();
  } catch (err) {
    toast(err.message);
  }
});

render(); // app.js rendered before this file loaded; draw again with characters and the race
