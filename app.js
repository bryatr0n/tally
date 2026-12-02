'use strict';
/* Tally: daily goals, points and rewards for two. Data lives in window.Store (sync.js). */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString();
const has = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));

/*
 * Three kinds of points:
 *   pts     — 1 per goal met (main goals and extras), minus penalties
 *   perfect — ★ 1 per perfect day (every main goal met; a gym rest day counts as met)
 *   exceed  — ▲ 1 per stretch target reached
 */
const KINDS = [
  { key: 'pts', sym: '', word: 'pts', label: 'Points' },
  { key: 'perfect', sym: '★', word: 'perfect', label: '★ Perfect days' },
  { key: 'exceed', sym: '▲', word: 'exceed', label: '▲ Exceed' },
];
const zero = () => ({ pts: 0, perfect: 0, exceed: 0 });

const FOOD_DEFAULT = {
  subs: [
    { id: 'cal', name: 'Calories', unit: 'kcal', dir: 'max', target: 2000 },
    { id: 'protein', name: 'Protein', unit: 'g', dir: 'min', target: 100 },
    { id: 'sugar', name: 'Sugar', unit: 'g', dir: 'max', target: 50 },
    { id: 'fiber', name: 'Fiber', unit: 'g', dir: 'min', target: 25 },
  ],
  groups: ['Fruit', 'Vegetables', 'Whole grains', 'Protein', 'Dairy'],
  groupsNeeded: 4, // Food is complete with this many groups; macros are optional and earn ▲ when all are hit
};

const DEFAULT_GOALS = [
  { id: 'sleep', icon: '😴', name: 'Sleep', type: 'number', target: 7, unit: 'hours', dir: 'min', quick: 0, floor: 5, stretch: 8 },
  { id: 'gym', icon: '🏋️', name: 'Gym', type: 'check', penalty: 'skip', rest: 2 },
  { id: 'bible', icon: '📖', name: 'Bible / time with God', type: 'check', penalty: 'streak', rest: 0 },
  { id: 'steps', icon: '👟', name: 'Steps', type: 'number', target: 8000, unit: 'steps', dir: 'min', quick: 0, floor: 5000, stretch: 10000 },
  { id: 'food', icon: '🥗', name: 'Food / meals / macros', type: 'food', penalty: 'unlogged', food: FOOD_DEFAULT },
  { id: 'water', icon: '💧', name: 'Water', type: 'number', target: 64, unit: 'oz', dir: 'min', quick: 8, floor: null, floorPct: 75, stretch: null },
];

// Goals saved before points v2 get the new settings filled in (without overriding anything they set).
function upgradeGoals(goals) {
  return goals.map((g) => {
    const d = DEFAULT_GOALS.find((x) => x.id === g.id);
    if (!d) return g;
    const out = { ...g };
    if (g.id === 'food' && g.type === 'check') { out.type = 'food'; out.food = FOOD_DEFAULT; }
    ['floor', 'floorPct', 'stretch', 'penalty', 'rest'].forEach((k) => { if (out[k] === undefined && d[k] !== undefined) out[k] = d[k]; });
    if (out.type === 'food' && out.penalty === 'streak') out.penalty = 'unlogged'; // v4: Food only penalizes logging nothing
    if (out.type === 'food' && out.food && out.food.groupsNeeded === undefined && out.food.groups?.length) {
      out.food = { ...out.food, groupsNeeded: Math.min(4, out.food.groups.length) }; // v5: groups make Food complete
    }
    return out;
  });
}

/* ---------- Dates (local time, YYYY-MM-DD) ---------- */
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());
const mondayOf = (s) => { const d = parseDay(s); return addDays(s, -((d.getDay() + 6) % 7)); };
const shortDate = (s) => parseDay(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
function dayName(s) {
  const t = today();
  if (s === t) return 'Today';
  if (s === addDays(t, -1)) return 'Yesterday';
  return shortDate(s);
}

/* ---------- People ---------- */
function people() {
  const me = Store.me;
  const list = Store.members.map((m) => m.user_id);
  if (me && !list.includes(me)) list.unshift(me);
  return [me, ...list.filter((id) => id !== me)].filter(Boolean);
}
const partner = () => people().find((id) => id !== Store.me) || null;
function nameOf(uid) {
  const m = Store.members.find((x) => x.user_id === uid);
  if (m) return m.name;
  if (uid === Store.me && Store.session) return Store.session.user.email.split('@')[0];
  return 'Partner';
}

/* ---------- Goals and entries ---------- */
function goalsFor(uid) {
  const p = Store.item(`profile:${uid}`);
  if (!p || !Array.isArray(p.data.goals)) return DEFAULT_GOALS; // a profile may hold only a character
  return p.data.v >= 5 ? p.data.goals : upgradeGoals(p.data.goals); // v3 floorPct, v4 Food 'unlogged', v5 Food groups
}
const entryId = (uid, day) => `entry:${uid}:${day}`;
const entryFor = (uid, day) => Store.item(entryId(uid, day));
// Today always follows the current goals; past days keep the goals they were logged with.
const goalsOnDay = (uid, day) => (day >= today() ? goalsFor(uid) : entryFor(uid, day)?.data.goals || goalsFor(uid));

const numMet = (dir, target, v) => has(v) && has(target) && (dir === 'max' ? Number(v) <= Number(target) : Number(v) >= Number(target));
const foodSubs = (g) => (g.food?.subs || []).filter((s) => has(s.target));

// Food: complete with `groupsNeeded` food groups checked. Macros are optional; hitting every macro target set earns ▲.
// (Days logged before groups counted have no groupsNeeded in their saved goals, so they keep the old macro rule.)
const groupsRule = (g) => has(g.food?.groupsNeeded) && (g.food?.groups || []).length > 0;
const groupsNeeded = (g) => Math.min(Number(g.food.groupsNeeded), g.food.groups.length);
const groupsChecked = (g, v) => (v && typeof v === 'object' ? (g.food?.groups || []).filter((n) => v.groups?.[n]).length : 0);
const macrosMet = (g, v) => {
  const subs = foodSubs(g);
  return Boolean(subs.length > 0 && v && typeof v === 'object' && subs.every((s) => numMet(s.dir, s.target, v[s.id])));
};

function isMet(g, v) {
  if (g.type === 'check') return v === true;
  if (g.type === 'food') {
    if (v === true) return true; // logged before the breakdown existed
    return groupsRule(g) ? groupsChecked(g, v) >= groupsNeeded(g) : macrosMet(g, v);
  }
  return numMet(g.dir, g.target, v);
}
const isRest = (g, v) => g.type === 'check' && g.rest > 0 && v === 'rest';
const isExceed = (g, v) => (g.type === 'number' && has(g.stretch) && numMet(g.dir, g.stretch, v))
  || (g.type === 'food' && groupsRule(g) && macrosMet(g, v));
// A penalty floor is either a number ("−1 at 5 hours or less") or a percent of the goal ("−1 under 75%").
function belowFloor(g, v) {
  if (g.type !== 'number' || !has(v)) return false;
  if (has(g.floor)) return g.dir === 'max' ? Number(v) >= Number(g.floor) : Number(v) <= Number(g.floor);
  if (has(g.floorPct) && has(g.target)) {
    const pct = Number(g.floorPct) / 100;
    return g.dir === 'max' ? Number(v) > Number(g.target) * (2 - pct) : Number(v) < Number(g.target) * pct;
  }
  return false;
}

/* ---------- Void days ----------
 * Each person's vote is their own item, void:<date>:<uid> (so two phones never overwrite each other).
 * When every member has voted, the day is void for everyone: no points gained, none lost,
 * and it doesn't count toward a "missed 2 days in a row" penalty the next day. */
const voidId = (day, uid) => `void:${day}:${uid}`;
const votedVoid = (uid, day) => Boolean(Store.item(voidId(day, uid)));
function isVoided(day) {
  const ps = people();
  return ps.length >= 2 && ps.every((u) => votedVoid(u, day));
}
function setVoidVote(day, on) {
  if (day !== today()) return; // only the current day can be voided
  const id = voidId(day, Store.me);
  if (on) Store.put({ id, kind: 'void', owner: Store.me, data: { date: day, at: new Date().toISOString() } });
  else Store.remove(id);
}

// Did this main goal go unmet on that day? (Only days with something logged count.)
function missedOn(uid, day, goalId) {
  if (isVoided(day)) return false;
  const e = entryFor(uid, day);
  if (!e) return false;
  const g = e.data.goals.find((x) => x.id === goalId);
  if (!g || g.minor) return false;
  const v = e.data.values?.[goalId];
  return !isMet(g, v) && !isRest(g, v);
}

// Was anything at all logged for a food goal? (Any macro number or food group counts, met or not.)
function foodLogged(v) {
  if (v === true) return true;
  if (!v || typeof v !== 'object') return false;
  return Object.entries(v).some(([k, x]) => (k === 'groups' ? Object.values(x || {}).some(Boolean) : has(x)));
}
// Was this goal left completely blank on that day? (Only days with something logged count.)
function unloggedOn(uid, day, goalId) {
  if (isVoided(day)) return false;
  const e = entryFor(uid, day);
  if (!e) return false;
  const g = e.data.goals.find((x) => x.id === goalId);
  if (!g || g.minor) return false;
  return !foodLogged(e.data.values?.[goalId]);
}

// Penalty for one main goal on one day (0 or 1).
function penaltyFor(uid, day, g, v) {
  if (g.minor) return 0;
  if (g.type === 'number') return belowFloor(g, v) ? 1 : 0;
  if (g.penalty === 'unlogged') return !foodLogged(v) && unloggedOn(uid, addDays(day, -1), g.id) ? 1 : 0;
  if (isMet(g, v) || isRest(g, v)) return 0;
  if (g.penalty === 'skip') return 1;
  if (g.penalty === 'streak') return missedOn(uid, addDays(day, -1), g.id) ? 1 : 0;
  return 0;
}

const restUsedInWeek = (uid, day, goalId) => {
  const mon = mondayOf(day);
  let n = 0;
  for (let i = 0; i < 7; i += 1) {
    const d = addDays(mon, i);
    if (d !== day && entryFor(uid, d)?.data.values?.[goalId] === 'rest') n += 1;
  }
  return n;
};

/* ---------- Points ---------- */
function dayPoints(uid, day) {
  const e = entryFor(uid, day);
  const goals = goalsOnDay(uid, day);
  const main = goals.filter((g) => !g.minor);
  const minor = goals.filter((g) => g.minor);
  const res = { ...zero(), mainMet: 0, mainTotal: main.length, minorMet: 0, rests: 0, penalties: 0, pending: 0, isPerfect: false, logged: Boolean(e), voided: false, goal: {} };
  if (!e) return { ...res, voided: isVoided(day) };
  const settled = day < today(); // penalties only count once the day is over
  for (const g of goals) {
    const v = e.data.values?.[g.id];
    const met = isMet(g, v);
    const rest = isRest(g, v);
    const exceed = isExceed(g, v);
    const pen = penaltyFor(uid, day, g, v);
    res.goal[g.id] = { met, rest, exceed, pen, settled };
    if (met) { res.pts += 1; if (g.minor) res.minorMet += 1; else res.mainMet += 1; }
    if (rest) res.rests += 1;
    if (exceed) res.exceed += 1;
    if (pen) { if (settled) { res.penalties += 1; res.pts -= 1; } else res.pending += 1; }
  }
  res.isPerfect = main.length > 0 && res.mainMet + res.rests === main.length;
  res.perfect = res.isPerfect ? 1 : 0;
  if (isVoided(day)) {
    // Keep what was logged (to show it, grayed out) but nothing counts.
    Object.values(res.goal).forEach((st) => { st.pen = 0; st.exceed = false; });
    return { ...res, ...zero(), penalties: 0, pending: 0, isPerfect: false, voided: true };
  }
  return res;
}

const entriesOf = (uid) => Store.all('entry').filter((e) => e.owner === uid).sort((a, b) => a.data.date.localeCompare(b.data.date));
function earned(uid) {
  const t = zero();
  for (const e of entriesOf(uid)) {
    const p = dayPoints(uid, e.data.date);
    KINDS.forEach(({ key }) => { t[key] += p[key]; });
  }
  return t;
}

// What a claim cost this person. Old claims stored one number of points; old shared ones were split in half.
function claimCost(c, uid) {
  const d = c.data;
  if (!d.costs) {
    if (d.shared) return { ...zero(), pts: d.cost / 2 };
    return c.owner === uid ? { ...zero(), pts: d.cost } : zero();
  }
  return d.shared || c.owner === uid ? { ...zero(), ...d.costs } : zero();
}
function spent(uid) {
  const t = zero();
  Store.all('claim').forEach((c) => { const k = claimCost(c, uid); KINDS.forEach(({ key }) => { t[key] += k[key] || 0; }); });
  return t;
}
function balance(uid) {
  const e = earned(uid);
  const s = spent(uid);
  return { pts: e.pts - s.pts, perfect: e.perfect - s.perfect, exceed: e.exceed - s.exceed };
}
const costOf = (r) => (r.data.cost ? { ...zero(), ...r.data.cost } : { ...zero(), pts: r.data.points || 0 });
const shortfall = (cost, bal) => {
  const s = zero();
  KINDS.forEach(({ key }) => { s[key] = Math.max(0, (cost[key] || 0) - bal[key]); });
  return s;
};
const isZero = (c) => KINDS.every(({ key }) => !c[key]);

function costText(c, { sign = '' } = {}) {
  const parts = KINDS.filter(({ key }) => c[key]).map(({ key, sym, word }) => (key === 'pts'
    ? `${sign}${fmt(c[key])} pts` : `${sign}${fmt(c[key])}<span class="k-${key}">${sym}</span> ${word}`));
  return parts.join(' · ') || '0 pts';
}

// The day running totals first covered every part of `target` (uids: whose points count).
function reachedOn(uids, target) {
  const days = new Map();
  uids.forEach((uid) => entriesOf(uid).forEach((e) => {
    const p = dayPoints(uid, e.data.date);
    const cur = days.get(e.data.date) || zero();
    KINDS.forEach(({ key }) => { cur[key] += p[key]; });
    days.set(e.data.date, cur);
  }));
  const total = zero();
  for (const day of [...days.keys()].sort()) {
    KINDS.forEach(({ key }) => { total[key] += days.get(day)[key]; });
    if (KINDS.every(({ key }) => total[key] >= (target[key] || 0))) return day;
  }
  return null;
}

/* ---------- Editing a day ---------- */
function editEntry(uid, day, fn) {
  const existing = entryFor(uid, day);
  const data = existing
    ? { ...existing.data, values: { ...existing.data.values } }
    : { date: day, values: {}, goals: goalsFor(uid), note: '' };
  if (day === today()) data.goals = goalsFor(uid); // today always follows the current goals
  fn(data);
  Store.put({ id: entryId(uid, day), kind: 'entry', owner: uid, data });
}
function setValue(uid, day, goalId, value) {
  editEntry(uid, day, (data) => {
    if (goalId === '__note') data.note = value;
    else if (value === null || value === '') delete data.values[goalId];
    else data.values[goalId] = value;
  });
}
function setFood(uid, day, goalId, key, value) {
  editEntry(uid, day, (data) => {
    const cur = data.values[goalId];
    const v = cur && typeof cur === 'object' ? { ...cur, groups: { ...(cur.groups || {}) } } : { groups: {} };
    if (key.startsWith('group:')) {
      const name = key.slice(6);
      if (value) v.groups[name] = true; else delete v.groups[name];
    } else if (value === null || value === '') delete v[key];
    else v[key] = value;
    data.values[goalId] = v;
  });
}

/* ---------- App state ---------- */
const state = { tab: 'today', day: today(), person: null, open: {}, info: {} };
const viewing = () => state.person || Store.me;
const canEdit = () => viewing() === Store.me;

/* ---------- Rendering ---------- */
function render() {
  const signedIn = Boolean(Store.session);
  $('#signin').hidden = signedIn;
  $('#app').hidden = !signedIn;
  if (!signedIn) return;
  if (!people().includes(state.person)) state.person = Store.me;
  $('#notMember').hidden = !(Store.status.state === 'ok' && !Store.members.some((m) => m.user_id === Store.me));
  $('#menuBtn').classList.toggle('new', hasUnseenUpdate());
  $$('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
  $$('.panel').forEach((p) => { p.hidden = p.id !== `tab-${state.tab}`; });
  if (state.tab === 'today') renderToday();
  if (state.tab === 'rewards') renderRewards();
  if (state.tab === 'history') renderHistory();
  if (state.tab === 'race' && typeof renderRace === 'function') renderRace();
  if (state.tab === 'today' && typeof renderRaceStrip === 'function') renderRaceStrip();
  if ($('#menuDialog').open) renderMenu();
}

const heatLevel = (p) => (p.voided ? 'void' : !p.logged || (!p.mainMet && !p.rests && p.pts <= 0) ? 0
  : p.isPerfect ? 4 : Math.max(1, Math.ceil(((p.mainMet + p.rests) / Math.max(1, p.mainTotal)) * 3)));

function renderToday() {
  const uid = viewing();
  const day = state.day;
  const t = today();
  $('#dayLabel').innerHTML = `<strong>${esc(dayName(day))}</strong>${day === t || day === addDays(t, -1) ? `<small>${esc(shortDate(day))}</small>` : ''}`;
  $('#nextDay').disabled = day >= t;

  $('#people').innerHTML = people().map((id) => {
    const p = dayPoints(id, day);
    return `<button role="tab" data-person="${esc(id)}" aria-selected="${id === uid}">
      <span class="who-name">${typeof avatarHTML === 'function' ? avatarHTML(id, 26) : ''}<span>${esc(nameOf(id))}${id === Store.me ? ' <small class="you">(you)</small>' : ''}</span></span>
      <span class="pts">${p.voided ? '<span class="void-tag">Void</span>' : `${p.isPerfect ? '<span class="k-perfect" aria-label="Perfect day">★</span> ' : ''}${fmt(p.pts)}<small> pts</small>`}</span></button>`;
  }).join('');

  const bump = $('#bumpRow');
  bump.hidden = canEdit() || day !== t;
  if (!bump.hidden) {
    bump.innerHTML = `<button class="btn small" id="bumpBtn">👋 Bump ${esc(nameOf(uid))}</button>
      <span class="hint left">Sends ${esc(nameOf(uid))} a notification to log their day.</span>`;
  }

  const p = dayPoints(uid, day);
  const goals = goalsOnDay(uid, day);
  const main = goals.filter((g) => !g.minor);
  const segs = main.map((g) => {
    const s = p.goal[g.id] || {};
    return `<span class="${s.met ? 'on' : s.rest ? 'rest' : ''}"></span>`;
  }).join('');
  const chips = [];
  if (p.pts || p.logged) chips.push(`<span class="chip">${p.pts >= 0 ? '+' : '−'}${fmt(Math.abs(p.pts))} pts</span>`);
  if (p.perfect) chips.push('<span class="chip"><span class="k-perfect">★</span>+1 perfect</span>');
  if (p.exceed) chips.push(`<span class="chip"><span class="k-exceed">▲</span>+${p.exceed} exceed</span>`);
  if (p.penalties) chips.push(`<span class="chip neg">includes −${p.penalties} penalt${p.penalties === 1 ? 'y' : 'ies'}</span>`);
  if (p.pending) chips.push(`<span class="chip warn">⚠ −${p.pending} if the day ended now</span>`);
  $('#tab-today').classList.toggle('voided', p.voided);
  $('#dayScore').innerHTML = p.voided
    ? `<div class="void-banner" role="status"><strong>🚫 Voided day</strong><span>You both agreed: no points gained or lost.</span></div>`
    : `<div class="meter ${p.isPerfect ? 'perfect' : ''}" role="img" aria-label="${p.mainMet} of ${main.length} main goals met">${segs}</div>
    <p>${p.isPerfect ? '🎉 Perfect day!' : `${p.mainMet}${p.rests ? ` + ${p.rests} rest` : ''} of ${main.length} goals met${main.length ? ' · meet them all for a ★' : ''}`}</p>
    <div class="chips">${chips.join('')}</div>`;
  renderVoidBox(day, p.voided);

  // Don't rebuild the list while someone is typing in it. (A clicked button also holds focus on
  // desktop browsers, unlike iOS, so only text fields count; button focus is put back afterwards.)
  const list = $('#goals');
  const active = document.activeElement;
  const inList = list.contains(active);
  if (!(inList && active.matches('input'))) {
    const values = entryFor(uid, day)?.data.values || {};
    const edit = canEdit();
    const refocus = inList && active.matches('button[data-goal]')
      ? `button.${active.classList[0]}[data-goal="${CSS.escape(active.dataset.goal)}"]${active.dataset.key ? `[data-key="${CSS.escape(active.dataset.key)}"]` : ''}` : null;
    const minor = goals.filter((g) => g.minor);
    list.innerHTML = (main.map((g) => goalRow(g, values[g.id], edit, p.goal[g.id] || {}, uid, day)).join('')
      || '<li class="empty">No goals yet. Add some in ⋯ → My goals.</li>')
      + (minor.length ? `<li class="group-head">Extras <small>bonus points only, never count against you</small></li>
        ${minor.map((g) => goalRow(g, values[g.id], edit, p.goal[g.id] || {}, uid, day)).join('')}` : '');
    if (refocus) list.querySelector(refocus)?.focus();
  }

  const note = $('#dayNote');
  if (document.activeElement !== note) note.value = entryFor(uid, day)?.data.note || '';
  note.readOnly = !canEdit();
  note.placeholder = canEdit() ? 'How did today go?' : 'No note';

  const mon = mondayOf(day);
  $('#week').innerHTML = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(mon, i);
    const wp = dayPoints(uid, d);
    const future = d > t;
    return `<button data-day="${d}" class="${d === day ? 'sel' : ''}" ${future ? 'disabled' : ''}
      aria-label="${esc(shortDate(d))}: ${fmt(wp.pts)} points${wp.isPerfect ? ', perfect day' : ''}">
      <small>${parseDay(d).toLocaleDateString(undefined, { weekday: 'narrow' })}</small>
      <span class="cell l${future ? 0 : heatLevel(wp)}">${future ? '' : wp.voided ? '⊘' : !wp.logged ? '' : fmt(wp.pts)}</span></button>`;
  }).join('');
}

// The one line under a goal's name: its target, or whether it's done.
function mainLine(g, s) {
  if (g.type === 'number') return g.dir === 'max' ? `At most ${fmt(g.target)} ${esc(g.unit)}` : `${fmt(g.target)}+ ${esc(g.unit)}`;
  if (s.rest) return '<span class="state rest">Rest day</span>';
  if (s.met) return '<span class="state done">Complete</span>';
  if (g.type === 'food' && !state.open[g.id]) return 'Incomplete · tap to log';
  return 'Incomplete';
}

// Everything else about a goal, shown under the ⓘ button.
function infoLines(g) {
  const lines = [];
  const u = esc(g.unit || '');
  if (g.type === 'number') {
    if (has(g.stretch)) lines.push(`<span class="k-exceed">▲</span> Exceed point at ${g.dir === 'max' ? `${fmt(g.stretch)} ${u} or less` : `${fmt(g.stretch)}+ ${u}`}`);
    if (has(g.floor) && !g.minor) lines.push(`−1 at ${g.dir === 'max' ? `${fmt(g.floor)}+ ${u}` : `${fmt(g.floor)} ${u} or less`}`);
    else if (has(g.floorPct) && !g.minor) {
      const pct = Number(g.floorPct);
      lines.push(g.dir === 'max'
        ? `−1 over ${fmt(200 - pct)}% of the goal (more than ${fmt(g.target * (2 - pct / 100))} ${u})`
        : `−1 under ${fmt(pct)}% of the goal (less than ${fmt(g.target * pct / 100)} ${u})`);
    }
  }
  if (g.type === 'food') {
    const subs = foodSubs(g);
    const list = subs.map((x) => `${esc(x.name)} ${x.dir === 'max' ? '≤' : '≥'} ${fmt(x.target)} ${esc(x.unit)}`).join(', ');
    if (groupsRule(g)) {
      lines.push(`Complete when ${groupsNeeded(g)} of ${g.food.groups.length} food groups are checked.`);
      if (subs.length) lines.push(`Macros are optional. <span class="k-exceed">▲</span> Exceed point for hitting all of them: ${list}.`);
    } else if (subs.length) {
      lines.push(`Complete when every target is met: ${list}`);
    }
  }
  if (g.type === 'check' && g.rest > 0 && !g.minor) {
    lines.push(`${g.rest} rest day${g.rest === 1 ? '' : 's'} a week. A rest day keeps your perfect day but doesn’t earn the point.`);
  }
  if (!g.minor && g.type !== 'number') {
    if (g.penalty === 'skip') lines.push(`−1 if skipped${g.rest > 0 ? ' without a rest day' : ''}.`);
    if (g.penalty === 'streak') lines.push('−1 for each missed day after the first one in a row.');
    if (g.penalty === 'unlogged') lines.push('−1 only if you log nothing here 2+ days in a row. Missing your targets never costs a point; just track something.');
  }
  if (g.minor) lines.push('Extra: earns a bonus point, never costs one, and doesn’t affect a perfect day.');
  return lines;
}

function statusTags(g, s) {
  const tags = [];
  if (s.exceed) tags.push('<span class="tag"><span class="k-exceed">▲</span> exceeded</span>');
  if (s.pen && s.settled) tags.push('<span class="tag neg">−1</span>');
  if (s.pen && !s.settled) {
    tags.push(`<span class="tag warn">⚠ ${g.type === 'number' ? 'below the floor' : g.penalty === 'unlogged' ? 'nothing logged yet' : 'not done yet'}</span>`);
  }
  return tags.length ? `<div class="tags">${tags.join('')}</div>` : '';
}

function goalRow(g, v, edit, s, uid, day) {
  const met = s.met;
  const id = esc(g.id);
  let control = '';
  let extra = '';
  if (g.type === 'check') {
    let rest = '';
    if (g.rest > 0 && !g.minor) {
      const used = restUsedInWeek(uid, day, g.id);
      const left = g.rest - used;
      rest = edit
        ? `<button class="rest-btn" data-goal="${id}" data-rest aria-pressed="${v === 'rest'}" ${left <= 0 && v !== 'rest' ? 'disabled' : ''}
            title="${left > 0 ? `${left} rest day${left === 1 ? '' : 's'} left this week` : 'No rest days left this week'}">Rest<small>${Math.max(0, left - (v === 'rest' ? 1 : 0))} left</small></button>`
        : '';
    }
    control = edit
      ? `${rest}<button class="check" data-goal="${id}" aria-pressed="${met}" aria-label="${esc(g.name)} done">✓</button>`
      : `<span class="check ro ${v === 'rest' ? 'rest' : ''}" aria-label="${met ? 'Done' : v === 'rest' ? 'Rest day' : 'Not done'}">${met ? '✓' : v === 'rest' ? 'R' : ''}</span>`;
  } else if (g.type === 'food') {
    const subs = foodSubs(g);
    const val = v && typeof v === 'object' ? v : {};
    const byGroups = groupsRule(g);
    const count = byGroups ? `${groupsChecked(g, v)}/${groupsNeeded(g)}` : `${subs.filter((x) => numMet(x.dir, x.target, val[x.id])).length}/${subs.length}`;
    const open = Boolean(state.open[g.id]);
    control = `<button class="expand" data-goal="${id}" data-expand aria-expanded="${open}">
      ${v === true ? 'Done' : count}<span aria-hidden="true">${open ? '▴' : '▾'}</span></button>`;
    if (open) {
      const groups = g.food?.groups || [];
      const groupChips = groups.length ? `<div class="groups" role="group" aria-label="Food groups">${groups.map((name) => {
        const on = Boolean(val.groups?.[name]);
        return edit ? `<button class="chip-btn" data-goal="${id}" data-key="group:${esc(name)}" aria-pressed="${on}">${esc(name)}</button>`
          : `<span class="chip-btn ro" aria-pressed="${on}">${esc(name)}</span>`;
      }).join('')}</div>` : '';
      const macroRows = subs.map((x) => `<label class="food-sub ${numMet(x.dir, x.target, val[x.id]) ? 'ok' : ''}">
          <span>${esc(x.name)} <small>${x.dir === 'max' ? '≤' : '≥'} ${fmt(x.target)} ${esc(x.unit)}</small></span>
          ${edit ? `<input type="number" inputmode="decimal" step="any" min="0" data-goal="${id}" data-key="${esc(x.id)}" value="${val[x.id] ?? ''}" placeholder="0">`
            : `<strong>${has(val[x.id]) ? fmt(val[x.id]) : '—'}</strong>`}
        </label>`).join('');
      extra = byGroups
        ? `<div class="food">
            <div class="food-h">Food groups <small>${groupsChecked(g, v)} of ${groupsNeeded(g)} needed</small></div>
            ${groupChips}
            ${subs.length ? `<div class="food-h">Macros <small>optional · hit them all for <span class="k-exceed">▲</span></small></div>${macroRows}` : ''}
          </div>`
        : `<div class="food">${macroRows}${groupChips}</div>`;
    }
  } else if (edit) {
    control = `<div class="num">
        ${g.quick ? `<button class="quick" data-goal="${id}" data-add="${g.quick}" aria-label="Add ${g.quick} ${esc(g.unit)}">+${fmt(g.quick)}</button>` : ''}
        <input type="number" inputmode="decimal" step="any" min="0" data-goal="${id}" value="${v ?? ''}" placeholder="0" aria-label="${esc(g.name)} (${esc(g.unit)})">
      </div>`;
  } else {
    control = `<span class="num-ro">${has(v) ? fmt(v) : '—'}</span>`;
  }
  const info = infoLines(g);
  const infoOpen = info.length && state.info[g.id];
  const infoBtn = info.length
    ? `<button class="info-btn" data-info="${id}" data-goal="${id}" aria-expanded="${Boolean(infoOpen)}" aria-label="More about ${esc(g.name)}">i</button>` : '';
  return `<li class="goal ${met ? 'met' : ''} ${s.rest ? 'rested' : ''} ${g.minor ? 'minor' : ''} ${g.type === 'food' ? 'expandable' : ''}">
    <div class="g-row" ${g.type === 'food' ? `data-expand-row="${id}"` : ''}>
      <span class="g-icon" aria-hidden="true">${esc(g.icon || '•')}</span>
      <div class="g-main"><div class="g-name">${esc(g.name)}${infoBtn}</div><div class="g-target">${mainLine(g, s)}</div>${statusTags(g, s)}</div>
      ${control}
    </div>${infoOpen ? `<ul class="g-info">${info.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}${extra}</li>`;
}

function renderRewards() {
  const me = Store.me;
  const pa = partner();
  $('#balances').innerHTML = [me, pa].filter(Boolean).map((u) => {
    const b = balance(u);
    return `<div class="tile"><small>${esc(nameOf(u))}${u === me ? ' (you)' : ''}</small>
      <strong>${fmt(b.pts)}<em> pts</em></strong>
      <span class="sub"><span class="k-perfect">★</span> ${fmt(b.perfect)} perfect · <span class="k-exceed">▲</span> ${fmt(b.exceed)} exceed</span></div>`;
  }).join('');

  const rewards = Store.all('reward');
  const groups = [
    ['Shared', rewards.filter((r) => !r.owner)],
    ['Mine', rewards.filter((r) => r.owner === me)],
  ];
  if (pa) groups.push([`${nameOf(pa)}’s`, rewards.filter((r) => r.owner === pa)]);
  const weight = (r) => { const c = costOf(r); return c.pts + c.perfect * 10 + c.exceed * 3; };
  $('#rewardLists').innerHTML = groups.map(([title, list]) => `
    <h2 class="section-title">${esc(title)}</h2>
    ${list.length ? `<ul class="rewards">${list
      .sort((a, b) => (a.data.type === b.data.type ? weight(a) - weight(b) : a.data.type === 'reward' ? -1 : 1))
      .map(rewardCard).join('')}</ul>` : '<p class="hint left">Nothing here yet.</p>'}`).join('');

  const claims = Store.all('claim').sort((a, b) => b.data.at.localeCompare(a.data.at)).slice(0, 30);
  $('#claims').innerHTML = claims.map((c) => {
    const each = c.data.costs ? c.data.costs : { ...zero(), pts: c.data.shared ? c.data.cost / 2 : c.data.cost };
    return `<li><div><strong>${esc(c.data.title)}</strong>
      <small>${esc(nameOf(c.owner))}${c.data.shared ? ' · shared, each paid' : ''} · ${esc(shortDate(c.data.at.slice(0, 10)))}</small></div>
      <span class="cost">${costText(each, { sign: '−' })}</span>
      ${c.owner === me ? `<button class="link" data-unclaim="${esc(c.id)}">Undo</button>` : ''}</li>`;
  }).join('') || '<li class="empty">Nothing claimed yet.</li>';
}

function rewardCard(r) {
  const me = Store.me;
  const pa = partner();
  const shared = !r.owner;
  const editable = shared || r.owner === me;
  const edit = editable ? `<button class="icon-btn small" data-edit-reward="${esc(r.id)}" aria-label="Edit ${esc(r.data.title)}">✎</button>` : '';
  const cost = costOf(r);

  if (r.data.type === 'milestone') {
    const uids = shared ? [me, pa].filter(Boolean) : [r.owner];
    const total = zero();
    uids.forEach((u) => { const e = earned(u); KINDS.forEach(({ key }) => { total[key] += e[key]; }); });
    const reached = reachedOn(uids, cost);
    const parts = KINDS.filter(({ key }) => cost[key]);
    const pct = parts.length ? (parts.reduce((s, { key }) => s + Math.min(1, Math.max(0, total[key]) / cost[key]), 0) / parts.length) * 100 : 0;
    const progress = parts.map(({ key, sym, word }) => `${sym ? `<span class="k-${key}">${sym}</span>` : ''}${fmt(Math.max(0, total[key]))}/${fmt(cost[key])} ${word}`).join(' · ');
    return `<li class="reward milestone ${reached ? 'done' : ''}">
      <div class="r-main"><strong>${reached ? '🏆 ' : ''}${esc(r.data.title)}</strong>
        <small>${reached ? `Reached ${esc(shortDate(reached))}` : `${progress}${shared ? ' together' : ''}`}</small>
        <div class="bar"><span style="width:${reached ? 100 : pct}%"></span></div></div>${edit}</li>`;
  }

  // Everyone pays from their own points: a shared reward needs each of you to cover the full cost.
  const payers = shared ? [me, pa].filter(Boolean) : [r.owner];
  const needs = payers
    .map((u) => [u, shortfall(cost, balance(u))])
    .filter(([, s]) => !isZero(s))
    .map(([u, s]) => `${u === me ? 'You need' : `${esc(nameOf(u))} needs`} ${costText(s)}`);
  if (shared && !pa) needs.push('Needs both of you');
  const mine = shared || r.owner === me;
  const action = needs.length
    ? `<span class="need">${needs.join('<br>')}</span>`
    : mine ? `<button class="btn small primary" data-claim="${esc(r.id)}">Claim</button>` : '<span class="need">Ready</span>';
  return `<li class="reward">
    <div class="r-main"><strong>${esc(r.data.title)}</strong>
      <small>${shared ? 'Each pays ' : ''}${costText(cost)}</small></div>
    ${action}${edit}</li>`;
}

function renderHistory() {
  const t = today();
  const weeks = 12;
  const start = addDays(mondayOf(t), -7 * (weeks - 1));
  $('#history').innerHTML = people().map((uid) => {
    const tot = earned(uid);
    let streak = 0;
    for (let d = dayPoints(uid, t).pts > 0 ? t : addDays(t, -1); dayPoints(uid, d).pts > 0; d = addDays(d, -1)) streak += 1;

    let cells = '';
    for (let w = 0; w < weeks; w += 1) {
      cells += '<div class="hcol">';
      for (let i = 0; i < 7; i += 1) {
        const d = addDays(start, w * 7 + i);
        if (d > t) { cells += '<span class="cell empty"></span>'; continue; }
        const p = dayPoints(uid, d);
        const bits = [`${fmt(p.pts)} pts`];
        if (p.perfect) bits.push('★ perfect day');
        if (p.exceed) bits.push(`▲ ${p.exceed} exceed`);
        if (p.penalties) bits.push(`${p.penalties} penalt${p.penalties === 1 ? 'y' : 'ies'}`);
        const label = `${shortDate(d)}: ${p.voided ? 'voided (didn’t count)' : p.logged ? bits.join(', ') : 'nothing logged'}`;
        cells += `<button class="cell l${heatLevel(p)}" data-detail="${esc(label)}" title="${esc(label)}" aria-label="${esc(label)}"></button>`;
      }
      cells += '</div>';
    }

    const metOn = (d, id) => { const e = entryFor(uid, d); const eg = e?.data.goals.find((x) => x.id === id); return Boolean(eg && isMet(eg, e.data.values?.[id])); };
    const rows = goalsFor(uid).map((g) => {
      let hit = 0;
      for (let i = 0; i < 30; i += 1) if (metOn(addDays(t, -i), g.id)) hit += 1;
      let gs = 0;
      for (let d = metOn(t, g.id) ? t : addDays(t, -1); metOn(d, g.id); d = addDays(d, -1)) gs += 1;
      return `<tr><th scope="row"><span aria-hidden="true">${esc(g.icon || '•')}</span> ${esc(g.name)}${g.minor ? ' <small>extra</small>' : ''}</th>
        <td><div class="bar"><span style="width:${(hit / 30) * 100}%"></span></div></td>
        <td class="n">${hit}/30</td><td class="n">${gs ? `${gs}🔥` : '–'}</td></tr>`;
    }).join('');

    return `<article class="card">
      <h2>${esc(nameOf(uid))}${uid === Store.me ? ' <small>(you)</small>' : ''}</h2>
      <div class="stats-row four">
        <div><strong>${fmt(tot.pts)}</strong><small>points earned</small></div>
        <div><strong><span class="k-perfect">★</span>${fmt(tot.perfect)}</strong><small>perfect days</small></div>
        <div><strong><span class="k-exceed">▲</span>${fmt(tot.exceed)}</strong><small>exceeds</small></div>
        <div><strong>${streak}</strong><small>day streak</small></div>
      </div>
      <h3>Last ${weeks} weeks</h3>
      <div class="heat-wrap"><div class="heat-days" aria-hidden="true"><span>M</span><span></span><span>W</span><span></span><span>F</span><span></span><span>S</span></div>
        <div class="heat">${cells}</div></div>
      <div class="heat-foot"><p class="detail hint left" aria-live="polite">Tap a day for its points.</p>
        <span class="legend" aria-hidden="true">Less <i class="cell l0"></i><i class="cell l1"></i><i class="cell l2"></i><i class="cell l3"></i><i class="cell l4"></i> Perfect</span></div>
      <h3>Last 30 days</h3>
      <table class="goal-table"><thead><tr><th scope="col">Goal</th><th scope="col"><span class="sr">Hit rate</span></th><th scope="col" class="n">Met</th><th scope="col" class="n">Streak</th></tr></thead>
        <tbody>${rows}</tbody></table>
    </article>`;
  }).join('');
}

function renderMenu() {
  const s = Store.status;
  const ago = (iso) => {
    if (!iso) return 'never';
    const sec = Math.round((Date.now() - Date.parse(iso)) / 1000);
    if (sec < 45) return 'just now';
    if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
    return new Date(iso).toLocaleString();
  };
  const line = { syncing: 'Syncing…', offline: 'Offline. Changes will sync when you reconnect.', error: `Sync problem: ${esc(s.message)}` }[s.state]
    || `Synced ${ago(Store.lastSync)}${Store.pending ? ` · ${Store.pending} change${Store.pending === 1 ? '' : 's'} waiting` : ''}.`;
  $('#menuBody').innerHTML = `
    <p class="who">Signed in as <strong>${esc(Store.session.user.email)}</strong>${Store.isDev ? ' <span class="badge">test server</span>' : ''}<br>
      <span class="${s.state === 'error' ? 'err' : 'muted'}">${line}</span></p>
    <button class="menu-item" id="openGoals">My goals</button>
    <button class="menu-item" id="openChar">My character</button>
    <button class="menu-item" id="openLog">Update log <span class="ver">v${esc(APP_VERSION)}</span>${hasUnseenUpdate() ? '<span class="dot" aria-label="New"></span>' : ''}</button>
    <button class="menu-item" id="syncNowBtn">Sync now</button>
    <button class="menu-item" id="pwToggle">Change password</button>
    <form id="pwForm" class="pw" hidden>
      <label>New password<input name="pw" type="password" autocomplete="new-password" minlength="8" required></label>
      <button class="btn primary" type="submit">Save password</button>
    </form>
    <button class="menu-item danger" id="signOutBtn">Sign out</button>
    <details class="how"><summary>How points work</summary>
      <ul>
        <li><strong>Points:</strong> 1 for each goal or extra you meet.</li>
        <li><strong><span class="k-perfect">★</span> Perfect day:</strong> every main goal met. A gym rest day counts as met but earns no point.</li>
        <li><strong><span class="k-exceed">▲</span> Exceed:</strong> 1 for each stretch target you reach.</li>
        <li><strong>Penalties (−1):</strong> landing on or past a floor (or under a set % of the goal), skipping a goal marked “−1 if skipped”, or missing one marked “2+ days in a row” for a second day running. They settle when the day ends, and days with nothing logged never cost anything.</li>
        <li><strong>Rewards</strong> can cost any mix of the three. For shared rewards, each of you pays the full cost from your own points.</li>
      </ul></details>`;
}

/* ---------- Void card (on Today) ---------- */
function renderVoidBox(day, voided) {
  const box = $('#voidBox');
  const t = today();
  const ps = people();
  if (day !== t) {
    // Past days: only show that it was voided (it can't change any more).
    box.hidden = !voided;
    box.innerHTML = voided ? '<p class="void-past">🚫 This day was voided by both of you, so it didn’t count.</p>' : '';
    return;
  }
  box.hidden = ps.length < 2;
  if (box.hidden) return;
  const mine = votedVoid(Store.me, day);
  const other = ps.find((u) => u !== Store.me);
  const theirs = votedVoid(other, day);
  const open = state.voidOpen || mine || theirs;
  box.classList.toggle('asking', theirs && !mine);
  box.classList.toggle('is-void', voided);
  box.innerHTML = `
    <button class="void-head" id="voidHead" aria-expanded="${Boolean(open)}">
      <span>🚫 ${voided ? 'Today is voided' : theirs && !mine ? `${esc(nameOf(other))} wants to void today` : mine ? 'You asked to void today' : 'Void today?'}</span>
      <span aria-hidden="true">${open ? '▴' : '▾'}</span>
    </button>
    ${open ? `<div class="void-body">
      <p class="hint left">${voided
        ? 'Neither of you gains or loses any points today. Either of you can uncheck to bring the day back, until midnight.'
        : 'For sick days, travel or holidays. If you <strong>both</strong> check this today, today won’t earn or cost any points for either of you.'}</p>
      <div class="void-votes">
        <label class="void-vote"><input type="checkbox" id="voidMine" ${mine ? 'checked' : ''}> ${esc(nameOf(Store.me))} <small>(you)</small></label>
        <span class="void-vote ro ${theirs ? 'on' : ''}">${theirs ? '☑' : '☐'} ${esc(nameOf(other))} <small>${theirs ? 'agreed' : 'not yet'}</small></span>
      </div>
    </div>` : ''}`;
}

/* ---------- Push notifications ---------- */
const VAPID = (window.TALLY_CONFIG || {}).vapidPublicKey || '';
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => Boolean(VAPID) && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const REMIND_KEY = 'tally.remindHour';
function remindHour() {
  try { const v = localStorage.getItem(REMIND_KEY); return v === null ? 20 : Number(v); } catch { return 20; }
}
const hourLabel = (h) => (h < 0 ? 'Off' : new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' }));

async function currentSub() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

async function saveSub(sub) {
  const j = sub.toJSON();
  await Store.api('POST', 'tally_push_subs?on_conflict=endpoint', [{
    endpoint: j.endpoint,
    user_id: Store.me,
    keys: j.keys,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago',
    remind_hour: remindHour(),
    updated_at: new Date().toISOString(),
  }], 'resolution=merge-duplicates,return=minimal');
}

async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Notifications weren’t allowed'); return; }
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) });
  await saveSub(sub);
  toast('Notifications are on');
}

async function disablePush() {
  const sub = await currentSub();
  if (!sub) return;
  try { await Store.api('DELETE', `tally_push_subs?endpoint=eq.${encodeURIComponent(sub.endpoint)}`); } catch { /* still unsubscribe below */ }
  await sub.unsubscribe();
}

async function renderPushBox() {
  const box = $('#pushBox');
  const pa = partner();
  if (!pushSupported()) {
    box.innerHTML = `<p class="hint left">${isIOS && !isStandalone()
      ? 'On iPhone, notifications only work in the Home Screen app. In Safari, tap Share → Add to Home Screen, then open Tally from there.'
      : 'This browser can’t receive notifications.'}</p>`;
    return;
  }
  if (Notification.permission === 'denied') {
    box.innerHTML = '<p class="hint left">Notifications are blocked for Tally. Allow them in your phone’s Settings → Notifications (or this browser’s site settings), then come back here.</p>';
    return;
  }
  let sub = null;
  try { sub = await currentSub(); } catch { /* treat as off */ }
  if (!sub) {
    box.innerHTML = `<button class="btn primary wide" id="pushOn">Turn on notifications</button>
      <p class="hint left">Get a reminder at ${esc(hourLabel(remindHour()))} if you haven’t finished your goals${pa ? `, and bumps from ${esc(nameOf(pa))}` : ''}. Turn it on for each phone or computer you use.</p>`;
    return;
  }
  const h = remindHour();
  const hours = [-1, 17, 18, 19, 20, 21, 22, 23];
  box.innerHTML = `<p class="hint left">On for this device.</p>
    <label class="push-row">Daily reminder
      <select id="remindSel">${hours.map((x) => `<option value="${x}" ${x === h ? 'selected' : ''}>${esc(hourLabel(x))}</option>`).join('')}</select>
    </label>
    <p class="hint left">Only sent if you haven’t logged yet or still have main goals left.</p>
    <div class="row">
      <button class="btn small" id="pushTest">Send a test</button>
      <button class="btn small" id="pushOff">Turn off</button>
    </div>`;
}

async function pushAction(fnBody, okText) {
  try {
    const r = await Store.fn('tally-push', fnBody);
    toast(r.ok ? okText(r.data) : (r.data.error || 'Couldn’t send that. Try again later.'));
  } catch {
    toast('Couldn’t reach the notification service.');
  }
}

/* ---------- Update log ---------- */
const LOG = window.TALLY_CHANGELOG || [];
const APP_VERSION = LOG[0]?.version || '';
const SEEN_KEY = 'tally.seenVersion';
function hasUnseenUpdate() {
  try { return Boolean(APP_VERSION) && localStorage.getItem(SEEN_KEY) !== APP_VERSION; } catch { return false; }
}
function openLog() {
  const fresh = hasUnseenUpdate();
  let seen = null;
  try { seen = localStorage.getItem(SEEN_KEY); localStorage.setItem(SEEN_KEY, APP_VERSION); } catch { /* ignore */ }
  const seenIdx = LOG.findIndex((x) => x.version === seen);
  $('#logBody').innerHTML = LOG.map((x, i) => `
    <section class="log-entry">
      <h3>${esc(x.title)} ${fresh && (seenIdx === -1 ? i === 0 : i < seenIdx) ? '<span class="badge new">New</span>' : ''}</h3>
      <p class="log-meta">Version ${esc(x.version)} · ${esc(parseDay(x.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }))}</p>
      <ul>${x.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    </section>`).join('');
  $('#menuBtn').classList.remove('new');
  openDialog($('#logDialog'));
}

/* ---------- Goals editor ---------- */
const sel = (a, b) => (a === b ? 'selected' : '');
function penaltySelect(g, food = false) {
  if (food && g.type !== 'food') g = { ...g, penalty: 'unlogged' }; // a goal just switched to Food
  return `<label class="ge-field ge-pen">Penalty
    <select name="penalty">
      <option value="none" ${sel(g.penalty || 'none', 'none')}>None</option>
      <option value="skip" ${sel(g.penalty, 'skip')}>−1 if skipped</option>
      <option value="streak" ${sel(g.penalty, 'streak')}>−1 if missed 2+ days in a row</option>
      ${food ? `<option value="unlogged" ${sel(g.penalty, 'unlogged')}>−1 if nothing logged 2+ days in a row</option>` : ''}
    </select></label>`;
}

function goalEditorRow(g) {
  const type = g.type || 'check';
  const food = g.food || FOOD_DEFAULT;
  return `<div class="goal-edit ${g.minor ? 'minor' : ''}" data-id="${esc(g.id)}" data-type="${type}">
    <div class="ge-line">
      <input name="icon" value="${esc(g.icon || '')}" maxlength="4" aria-label="Icon" class="ge-icon">
      <input name="name" value="${esc(g.name)}" maxlength="40" required aria-label="Goal name" placeholder="Goal name">
      <button type="button" class="icon-btn small" data-move="-1" aria-label="Move up">↑</button>
      <button type="button" class="icon-btn small" data-remove aria-label="Remove goal">✕</button>
    </div>
    <div class="ge-line">
      <select name="type" aria-label="Kind of goal">
        <option value="check" ${sel(type, 'check')}>Done / not done</option>
        <option value="number" ${sel(type, 'number')}>Number</option>
        <option value="food" ${sel(type, 'food')}>Food breakdown</option>
      </select>
      <label class="ge-minor"><input type="checkbox" name="minor" ${g.minor ? 'checked' : ''}> Extra <small>(bonus only)</small></label>
    </div>

    <div class="ge-block" data-for="number">
      <div class="ge-num">
        <select name="dir" aria-label="At least or at most">
          <option value="min" ${g.dir !== 'max' ? 'selected' : ''}>at least</option>
          <option value="max" ${g.dir === 'max' ? 'selected' : ''}>at most</option>
        </select>
        <input name="target" type="number" inputmode="decimal" step="any" min="0" value="${g.target ?? ''}" aria-label="Target" placeholder="Target">
        <input name="unit" value="${esc(g.unit || '')}" maxlength="12" aria-label="Unit" placeholder="unit">
      </div>
      <div class="ge-grid">
        <label class="ge-field"><span><span class="k-exceed">▲</span> Exceed at</span><input name="stretch" type="number" inputmode="decimal" step="any" min="0" value="${g.stretch ?? ''}" placeholder="none"></label>
        <div class="ge-field ge-pen ge-wide"><span>−1 penalty</span>
          <div class="ge-floor">
            <input name="floor" type="number" inputmode="decimal" step="any" min="0" aria-label="Penalty threshold" placeholder="none"
              value="${has(g.floor) ? g.floor : has(g.floorPct) ? g.floorPct : ''}">
            <select name="floorMode" aria-label="Penalty threshold type">
              <option value="abs" ${!has(g.floor) && has(g.floorPct) ? '' : 'selected'}>at or past this number</option>
              <option value="pct" ${!has(g.floor) && has(g.floorPct) ? 'selected' : ''}>% of the goal (under it)</option>
            </select>
          </div></div>
        <label class="ge-field"><span>Quick add</span><input name="quick" type="number" inputmode="decimal" step="any" min="0" value="${g.quick || ''}" placeholder="none"></label>
      </div>
    </div>

    <div class="ge-block" data-for="check">
      <div class="ge-grid">
        ${penaltySelect(g)}
        <label class="ge-field ge-pen"><span>Rest days / week</span><input name="rest" type="number" inputmode="numeric" step="1" min="0" max="7" value="${g.rest || ''}" placeholder="0"></label>
      </div>
    </div>

    <div class="ge-block" data-for="food">
      <label class="ge-field ge-need">Complete when this many food groups are checked
        <input name="groupsNeeded" type="number" inputmode="numeric" min="1" max="12" step="1" value="${food.groupsNeeded ?? 4}"></label>
      <label class="ge-field">Food groups <small>(comma separated)</small>
        <input name="groups" value="${esc((food.groups || []).join(', '))}"></label>
      <p class="hint left">Macros are optional. Hitting every target you fill in earns a <span class="k-exceed">▲</span> exceed point; leave one blank to stop tracking it.</p>
      ${food.subs.map((x) => `<div class="ge-sub" data-sub="${esc(x.id)}">
        <span>${esc(x.name)}</span>
        <select name="sdir" aria-label="${esc(x.name)}: at least or at most">
          <option value="min" ${x.dir !== 'max' ? 'selected' : ''}>at least</option>
          <option value="max" ${x.dir === 'max' ? 'selected' : ''}>at most</option>
        </select>
        <input name="starget" type="number" inputmode="decimal" step="any" min="0" value="${x.target ?? ''}" placeholder="—" aria-label="${esc(x.name)} target">
        <small>${esc(x.unit)}</small>
      </div>`).join('')}
      <div class="ge-grid">${penaltySelect(g, true)}</div>
    </div>
  </div>`;
}

function openGoals() {
  $('#goalRows').innerHTML = goalsFor(Store.me).map(goalEditorRow).join('');
  openDialog($('#goalsDialog'));
}

function saveGoals() {
  const goals = [];
  const num = (el) => (el.value === '' ? null : Number(el.value));
  for (const row of $$('#goalRows .goal-edit')) {
    const f = (n) => row.querySelector(`.ge-line [name=${n}], .ge-block[data-for="${row.dataset.type}"] [name=${n}]`);
    const name = f('name').value.trim();
    if (!name) continue;
    const g = { id: row.dataset.id, icon: f('icon').value.trim(), name, type: f('type').value, minor: f('minor').checked };
    if (g.type === 'number') {
      g.target = num(f('target'));
      if (g.target === null || !(g.target >= 0)) { f('target').focus(); toast(`Set a target for ${name}`); return false; }
      g.unit = f('unit').value.trim();
      g.dir = f('dir').value;
      g.quick = Number(f('quick').value) || 0;
      g.stretch = num(f('stretch'));
      const fl = g.minor ? null : num(f('floor'));
      const pctMode = f('floorMode').value === 'pct';
      if (pctMode && fl !== null && !(fl > 0 && fl <= 100)) { f('floor').focus(); toast(`The penalty for ${name} should be 1–100%`); return false; }
      g.floor = pctMode ? null : fl;
      g.floorPct = pctMode ? fl : null;
    } else if (g.type === 'check') {
      g.penalty = g.minor ? 'none' : f('penalty').value;
      g.rest = g.minor ? 0 : Math.max(0, Math.min(7, Math.round(Number(f('rest').value) || 0)));
    } else {
      const subs = $$('.ge-sub', row).map((s) => {
        const base = FOOD_DEFAULT.subs.find((x) => x.id === s.dataset.sub) || {};
        return { ...base, dir: $('[name=sdir]', s).value, target: num($('[name=starget]', s)) };
      });
      const groups = f('groups').value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12);
      const need = Math.round(Number(f('groupsNeeded').value));
      if (!groups.length) { f('groups').focus(); toast(`Give ${name} at least one food group`); return false; }
      if (!(need >= 1 && need <= groups.length)) { f('groupsNeeded').focus(); toast(`${name}: groups needed should be 1–${groups.length}`); return false; }
      g.food = { subs, groups, groupsNeeded: need };
      g.penalty = g.minor ? 'none' : f('penalty').value;
    }
    goals.push(g);
  }
  const me = Store.me;
  const prev = Store.item(`profile:${me}`)?.data || {};
  Store.put({ id: `profile:${me}`, kind: 'profile', owner: me, data: { ...prev, v: 5, goals } }); // keeps the character
  const e = entryFor(me, today());
  if (e) Store.put({ ...e, data: { ...e.data, goals } });
  toast('Goals saved');
  return true;
}

/* ---------- Reward editor ---------- */
let editingReward = null;
function openReward(r) {
  editingReward = r || null;
  const f = $('#rewardForm');
  f.reset();
  $('#rewardTitle').textContent = r ? 'Edit' : 'New reward';
  $('#deleteReward').hidden = !r;
  if (r) {
    const c = costOf(r);
    f.elements.title.value = r.data.title;
    f.elements.type.value = r.data.type;
    f.elements.who.value = r.owner ? 'me' : 'shared';
    KINDS.forEach(({ key }) => { f.elements[`c_${key}`].value = c[key] || ''; });
  }
  // Can't move a reward between "mine" and "shared" after it's made (it would change who may edit it).
  $$('input[name=who]', f).forEach((i) => { i.disabled = Boolean(r); });
  updateRewardHint();
  openDialog($('#rewardDialog'));
}

function updateRewardHint() {
  const f = $('#rewardForm');
  const milestone = f.elements.type.value === 'milestone';
  const shared = f.elements.who.value === 'shared';
  $('#costLegend').textContent = milestone ? (shared ? 'Reach, together' : 'Reach') : (shared ? 'Cost for each of you' : 'Cost');
  $('#rewardHint').textContent = milestone
    ? (shared ? 'Counts every point you both earn. Reaching it doesn’t spend anything.' : 'Counts every point you earn. Reaching it doesn’t spend anything.')
    : (shared ? 'Each of you pays this from your own points, so one of you can’t cover for the other.' : 'Comes out of your points when you claim it.');
}

function saveReward() {
  const f = $('#rewardForm');
  const cost = zero();
  KINDS.forEach(({ key }) => { cost[key] = Math.max(0, Math.round(Number(f.elements[`c_${key}`].value) || 0)); });
  if (isZero(cost)) { toast('Set at least one cost'); return false; }
  const { points, ...rest } = editingReward?.data || { createdAt: new Date().toISOString(), createdBy: Store.me };
  const data = { ...rest, title: f.elements.title.value.trim(), type: f.elements.type.value, cost };
  if (!data.title) return false;
  const owner = editingReward ? editingReward.owner : (f.elements.who.value === 'shared' ? null : Store.me);
  Store.put({ id: editingReward?.id || `reward:${rid()}`, kind: 'reward', owner, data });
  toast(editingReward ? 'Saved' : 'Added');
  return true;
}

function claim(id) {
  const r = Store.item(id);
  if (!r) return;
  const shared = !r.owner;
  const cost = costOf(r);
  const plain = costText(cost).replace(/<[^>]+>/g, '');
  if (!confirm(shared ? `Claim “${r.data.title}”? You each spend ${plain}.` : `Claim “${r.data.title}” for ${plain}?`)) return;
  Store.put({
    id: `claim:${rid()}`, kind: 'claim', owner: Store.me,
    data: { rewardId: r.id, title: r.data.title, costs: cost, shared, at: new Date().toISOString() },
  });
  toast('🎁 Enjoy!');
}

/* ---------- Dialogs & toast ---------- */
function openDialog(d) {
  d.showModal();
  d.scrollTop = 0;
}

// Tapping the backdrop closes a dialog, except while typing: then the first tap only hides the keyboard.
document.addEventListener('pointerdown', (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDialogElement) || !d.open) return;
  const r = d.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  if (inside) return;
  const typing = d.contains(document.activeElement) && document.activeElement.matches('input, textarea, select');
  if (typing) document.activeElement.blur(); else d.close();
});

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

/* ---------- Events ---------- */
document.addEventListener('click', (e) => {
  // Tapping anywhere on the Food row (not just its button) opens or closes the breakdown.
  const row = e.target.closest('[data-expand-row]');
  if (row && !e.target.closest('button, input')) {
    state.open[row.dataset.expandRow] = !state.open[row.dataset.expandRow];
    render();
    return;
  }
  const t = e.target.closest('button');
  if (!t) return;
  if (t.matches('[data-close]')) { t.closest('dialog').close(); return; }
  if (t.dataset.tab) { state.tab = t.dataset.tab; render(); window.scrollTo(0, 0); return; }
  if (t.dataset.person) { state.person = t.dataset.person; render(); return; }
  if (t.dataset.day) { state.day = t.dataset.day; render(); return; }
  if (t.id === 'prevDay') { state.day = addDays(state.day, -1); render(); return; }
  if (t.id === 'nextDay') { if (state.day < today()) state.day = addDays(state.day, 1); render(); return; }
  if (t.id === 'dayLabel') { state.day = today(); render(); return; }
  if (t.id === 'menuBtn') { renderMenu(); renderPushBox(); openDialog($('#menuDialog')); return; }

  // Notifications
  if (t.id === 'pushOn' || t.id === 'pushOff') {
    t.disabled = true;
    (t.id === 'pushOn' ? enablePush() : disablePush().then(() => toast('Notifications are off')))
      .catch(() => toast('Couldn’t change notifications. Try again.'))
      .finally(renderPushBox);
    return;
  }
  if (t.id === 'pushTest') { pushAction({ action: 'test' }, (d) => (d.sent ? 'Test sent' : 'No devices to send to')); return; }
  if (t.id === 'bumpBtn') {
    t.disabled = true;
    pushAction({ action: 'bump' }, (d) => `Bumped ${d.to} 👋`).finally(() => { t.disabled = false; });
    return;
  }

  if (t.dataset.info) { state.info[t.dataset.info] = !state.info[t.dataset.info]; render(); return; }
  if (t.id === 'voidHead') { state.voidOpen = !(t.getAttribute('aria-expanded') === 'true'); render(); return; }
  if (t.matches('[data-expand]')) { state.open[t.dataset.goal] = !state.open[t.dataset.goal]; render(); return; }
  if (t.closest('#goals') && canEdit()) {
    const cur = entryFor(Store.me, state.day)?.data.values?.[t.dataset.goal];
    if (t.classList.contains('check')) { setValue(Store.me, state.day, t.dataset.goal, cur === true ? null : true); return; }
    if (t.matches('[data-rest]')) { setValue(Store.me, state.day, t.dataset.goal, cur === 'rest' ? null : 'rest'); return; }
    if (t.dataset.add) {
      setValue(Store.me, state.day, t.dataset.goal, Math.round(((Number(cur) || 0) + Number(t.dataset.add)) * 100) / 100);
      return;
    }
    if (t.dataset.key?.startsWith('group:')) {
      setFood(Store.me, state.day, t.dataset.goal, t.dataset.key, t.getAttribute('aria-pressed') !== 'true');
      return;
    }
  }

  if (t.id === 'addReward') { openReward(null); return; }
  if (t.dataset.editReward) { openReward(Store.item(t.dataset.editReward)); return; }
  if (t.dataset.claim) { claim(t.dataset.claim); return; }
  if (t.dataset.unclaim) {
    const c = Store.item(t.dataset.unclaim);
    if (c && confirm(`Undo claiming “${c.data.title}”? The points go back.`)) Store.remove(c.id);
    return;
  }
  if (t.id === 'deleteReward' && editingReward) {
    if (confirm(`Delete “${editingReward.data.title}”? Past claims stay in the history.`)) {
      Store.remove(editingReward.id);
      $('#rewardDialog').close();
    }
    return;
  }

  if (t.dataset.detail) {
    const card = t.closest('.card');
    $$('.cell.sel', card).forEach((c) => c.classList.remove('sel'));
    t.classList.add('sel');
    $('.detail', card).textContent = t.dataset.detail;
    return;
  }

  // Menu
  if (t.id === 'openGoals') { $('#menuDialog').close(); openGoals(); return; }
  if (t.id === 'openLog') { $('#menuDialog').close(); openLog(); return; }
  if (t.id === 'syncNowBtn') { Store.syncNow(); return; }
  if (t.id === 'pwToggle') { const f = $('#pwForm'); f.hidden = !f.hidden; if (!f.hidden) f.pw.focus(); return; }
  if (t.id === 'signOutBtn') {
    if (confirm('Sign out on this device? It will also stop getting notifications.')) {
      // Stop this device's notifications first, while still signed in.
      disablePush().catch(() => {}).finally(() => { Store.signOut(); $('#menuDialog').close(); });
    }
    return;
  }

  // Goals editor
  if (t.matches('[data-remove]')) { t.closest('.goal-edit').remove(); return; }
  if (t.dataset.move) {
    const row = t.closest('.goal-edit');
    if (row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
    return;
  }
  if (t.id === 'addGoal') {
    $('#goalRows').insertAdjacentHTML('beforeend', goalEditorRow({ id: `g${rid()}`, icon: '⭐', name: '', type: 'check', minor: true }));
    $('#goalRows .goal-edit:last-child [name=name]').focus();
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.matches('#goals input[type=number]') && canEdit()) {
    const v = el.value === '' ? null : Number(el.value);
    if (el.dataset.key) setFood(Store.me, state.day, el.dataset.goal, el.dataset.key, v);
    else setValue(Store.me, state.day, el.dataset.goal, v);
    return;
  }
  if (el.matches('#goalRows [name=type]')) { el.closest('.goal-edit').dataset.type = el.value; return; }
  if (el.matches('#goalRows [name=minor]')) { el.closest('.goal-edit').classList.toggle('minor', el.checked); return; }
  if (el.id === 'voidMine') {
    const day = state.day;
    if (day !== today()) { render(); return; }
    setVoidVote(day, el.checked);
    if (el.checked) {
      state.voidOpen = true;
      toast(isVoided(day) ? '🚫 Today is voided' : 'Asked to void today');
      // Let the other person know (best effort; works once the vote has synced).
      Store.syncNow().then(() => Store.fn('tally-push', { action: 'void', day })).catch(() => {});
    } else {
      toast('Void request withdrawn');
    }
    return;
  }
  if (el.id === 'remindSel') {
    const h = Number(el.value);
    try { localStorage.setItem(REMIND_KEY, String(h)); } catch { /* ignore */ }
    Store.api('PATCH', `tally_push_subs?user_id=eq.${Store.me}`, { remind_hour: h, updated_at: new Date().toISOString() })
      .then(() => toast(h < 0 ? 'Daily reminder off' : `Reminder set for ${hourLabel(h)}`))
      .catch(() => toast('Couldn’t save the reminder time'));
    return;
  }
  if (el.form && el.form.id === 'rewardForm') updateRewardHint();
});

// Enter in a number field saves it and closes the keyboard.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('#goals input')) e.target.blur();
});
document.addEventListener('focusout', (e) => {
  if (e.target.closest && e.target.closest('#goals')) setTimeout(render, 0); // refresh the list once typing ends
});

let noteTimer;
$('#dayNote').addEventListener('input', (e) => {
  if (!canEdit()) return;
  clearTimeout(noteTimer);
  const day = state.day;
  const value = e.target.value;
  noteTimer = setTimeout(() => setValue(Store.me, day, '__note', value), 600);
});

document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (f.id === 'signinForm') {
    e.preventDefault();
    const msg = $('#signinMsg');
    const btn = f.querySelector('button');
    btn.disabled = true;
    msg.classList.remove('err');
    msg.textContent = 'Signing in…';
    try {
      await Store.signIn(f.email.value.trim(), f.password.value);
      f.reset();
      msg.textContent = '';
      state.tab = 'today'; state.day = today(); state.person = null;
      render();
    } catch (err) {
      msg.classList.add('err');
      msg.textContent = err.status ? err.message : 'Couldn’t reach the server. Check your connection.';
    } finally {
      btn.disabled = false;
    }
  }
  if (f.id === 'goalsForm') { e.preventDefault(); if (saveGoals()) $('#goalsDialog').close(); }
  if (f.id === 'rewardForm') { e.preventDefault(); if (saveReward()) $('#rewardDialog').close(); }
  if (f.id === 'pwForm') {
    e.preventDefault();
    try { await Store.changePassword(f.pw.value); toast('Password changed'); f.reset(); f.hidden = true; } catch (err) { toast(err.message); }
  }
});

// Follow the calendar: if you were on "today" and the date rolls over, move to the new today.
let lastToday = today();
function rollover() {
  const t = today();
  if (t !== lastToday) { if (state.day === lastToday) state.day = t; lastToday = t; render(); }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rollover(); });
setInterval(rollover, 60_000);

// Hide focus rings after taps; keep them for keyboard use.
document.addEventListener('pointerdown', () => document.documentElement.classList.add('pointer'));
document.addEventListener('keydown', (e) => { if (e.key === 'Tab') document.documentElement.classList.remove('pointer'); });

Store.subscribe((what) => {
  if (what !== 'status') { render(); return; }
  // Sync status only changes the banner and the menu; don't redraw the page every minute.
  $('#notMember').hidden = !(Store.session && Store.status.state === 'ok' && !Store.members.some((m) => m.user_id === Store.me));
  $('#menuBtn').classList.toggle('alert', Store.status.state === 'error');
  if ($('#menuDialog').open) renderMenu();
});
render();
Store.syncNow();

// Keep this device's notification record current (time zone, renewed subscriptions).
if (Store.session) currentSub().then((sub) => sub && saveSub(sub)).catch(() => {});
