'use strict';
/* Tally: daily goals, points and rewards for two. Data lives in window.Store (sync.js). */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString();

const DEFAULT_GOALS = [
  { id: 'sleep', icon: '😴', name: 'Sleep', type: 'number', target: 7, unit: 'hours', dir: 'min', quick: 0 },
  { id: 'gym', icon: '🏋️', name: 'Gym', type: 'check' },
  { id: 'bible', icon: '📖', name: 'Bible / time with God', type: 'check' },
  { id: 'steps', icon: '👟', name: 'Steps', type: 'number', target: 8000, unit: 'steps', dir: 'min', quick: 0 },
  { id: 'food', icon: '🥗', name: 'Food / meals / macros', type: 'check' },
  { id: 'water', icon: '💧', name: 'Water', type: 'number', target: 64, unit: 'oz', dir: 'min', quick: 8 },
];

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

/* ---------- Goals, entries, points ---------- */
const goalsFor = (uid) => (Store.item(`profile:${uid}`)?.data.goals) || DEFAULT_GOALS;
const entryId = (uid, day) => `entry:${uid}:${day}`;
const entryFor = (uid, day) => Store.item(entryId(uid, day));
const goalsOnDay = (uid, day) => entryFor(uid, day)?.data.goals || goalsFor(uid);

function isMet(goal, v) {
  if (goal.type === 'check') return v === true;
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return false;
  return goal.dir === 'max' ? Number(v) <= goal.target : Number(v) >= goal.target;
}

function dayPoints(uid, day) {
  const e = entryFor(uid, day);
  const goals = e ? e.data.goals : goalsFor(uid);
  const max = goals.length + (goals.length ? 1 : 0);
  if (!e) return { met: 0, points: 0, max, perfect: false };
  const met = goals.filter((g) => isMet(g, e.data.values?.[g.id])).length;
  const perfect = goals.length > 0 && met === goals.length;
  return { met, points: met + (perfect ? 1 : 0), max, perfect };
}

const entriesOf = (uid) => Store.all('entry').filter((e) => e.owner === uid).sort((a, b) => a.data.date.localeCompare(b.data.date));
const earned = (uid) => entriesOf(uid).reduce((sum, e) => sum + dayPoints(uid, e.data.date).points, 0);
function spent(uid) {
  return Store.all('claim').reduce((sum, c) => {
    if (c.data.shared) return sum + c.data.cost / 2;
    return c.owner === uid ? sum + c.data.cost : sum;
  }, 0);
}
const balance = (uid) => earned(uid) - spent(uid);

// The day a running total of points first reached `target` (uids: whose points count).
function reachedOn(uids, target) {
  const days = new Map();
  uids.forEach((uid) => entriesOf(uid).forEach((e) => {
    days.set(e.data.date, (days.get(e.data.date) || 0) + dayPoints(uid, e.data.date).points);
  }));
  let total = 0;
  for (const day of [...days.keys()].sort()) {
    total += days.get(day);
    if (total >= target) return day;
  }
  return null;
}

function setValue(uid, day, goalId, value) {
  const existing = entryFor(uid, day);
  const data = existing
    ? { ...existing.data, values: { ...existing.data.values } }
    : { date: day, values: {}, goals: goalsFor(uid), note: '' };
  if (day === today()) data.goals = goalsFor(uid); // today always follows the current goals
  if (goalId === '__note') data.note = value;
  else if (value === null || value === '') delete data.values[goalId];
  else data.values[goalId] = value;
  Store.put({ id: entryId(uid, day), kind: 'entry', owner: uid, data });
}

/* ---------- App state ---------- */
const state = { tab: 'today', day: today(), person: null };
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
  $$('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
  $$('.panel').forEach((p) => { p.hidden = p.id !== `tab-${state.tab}`; });
  if (state.tab === 'today') renderToday();
  if (state.tab === 'rewards') renderRewards();
  if (state.tab === 'history') renderHistory();
  if ($('#menuDialog').open) renderMenu();
}

function renderToday() {
  const uid = viewing();
  const day = state.day;
  const t = today();
  $('#dayLabel').innerHTML = `<strong>${esc(dayName(day))}</strong>${day === t || day === addDays(t, -1) ? `<small>${esc(shortDate(day))}</small>` : ''}`;
  $('#nextDay').disabled = day >= t;

  $('#people').innerHTML = people().map((id) => {
    const p = dayPoints(id, day);
    return `<button role="tab" data-person="${esc(id)}" aria-selected="${id === uid}">
      <span>${esc(nameOf(id))}${id === Store.me ? ' <small>(you)</small>' : ''}</span>
      <span class="pts">${p.points}<small>/${p.max}</small></span></button>`;
  }).join('');

  const p = dayPoints(uid, day);
  const goals = goalsOnDay(uid, day);
  $('#dayScore').innerHTML = `
    <div class="meter" role="img" aria-label="${p.points} of ${p.max} points">
      ${Array.from({ length: p.max }, (_, i) => `<span class="${i < p.points ? 'on' : ''}${i === p.max - 1 ? ' bonus' : ''}"></span>`).join('')}
    </div>
    <p>${p.perfect ? '🎉 Perfect day! +1 bonus point' : `${p.met} of ${goals.length} goals met${goals.length ? ` · meet all ${goals.length} for a bonus point` : ''}`}</p>`;

  // Don't rebuild the list while someone is typing in it. (A clicked button also holds focus on
  // desktop browsers, unlike iOS, so only text fields count; button focus is put back afterwards.)
  const list = $('#goals');
  const active = document.activeElement;
  const inList = list.contains(active);
  if (!(inList && active.matches('input'))) {
    const values = entryFor(uid, day)?.data.values || {};
    const edit = canEdit();
    const refocus = inList && active.matches('button[data-goal]')
      ? `button.${active.classList[0]}[data-goal="${CSS.escape(active.dataset.goal)}"]` : null;
    list.innerHTML = goals.map((g) => goalRow(g, values[g.id], edit)).join('')
      || '<li class="empty">No goals yet. Add some in ⋯ → My goals.</li>';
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
    const level = future || !wp.points ? 0 : wp.perfect ? 4 : Math.ceil((wp.points / wp.max) * 3);
    return `<button data-day="${d}" class="${d === day ? 'sel' : ''}" ${future ? 'disabled' : ''}
      aria-label="${esc(shortDate(d))}: ${wp.points} points">
      <small>${parseDay(d).toLocaleDateString(undefined, { weekday: 'narrow' })}</small>
      <span class="cell l${level}">${future ? '' : wp.points}</span></button>`;
  }).join('');
}

function targetText(g) {
  if (g.type === 'check') return 'Done / not done';
  return g.dir === 'max' ? `At most ${fmt(g.target)} ${esc(g.unit)}` : `${fmt(g.target)}+ ${esc(g.unit)}`;
}

function goalRow(g, v, edit) {
  const met = isMet(g, v);
  let control;
  if (g.type === 'check') {
    control = edit
      ? `<button class="check" data-goal="${esc(g.id)}" aria-pressed="${met}" aria-label="${esc(g.name)} done">✓</button>`
      : `<span class="check ro" aria-label="${met ? 'Done' : 'Not done'}">${met ? '✓' : ''}</span>`;
  } else if (edit) {
    control = `<div class="num">
        ${g.quick ? `<button class="quick" data-goal="${esc(g.id)}" data-add="${g.quick}" aria-label="Add ${g.quick} ${esc(g.unit)}">+${fmt(g.quick)}</button>` : ''}
        <input type="number" inputmode="decimal" step="any" min="0" data-goal="${esc(g.id)}" value="${v ?? ''}" placeholder="0" aria-label="${esc(g.name)} (${esc(g.unit)})">
      </div>`;
  } else {
    control = `<span class="num-ro">${v === undefined ? '—' : fmt(v)}</span>`;
  }
  return `<li class="goal ${met ? 'met' : ''}">
    <span class="g-icon" aria-hidden="true">${esc(g.icon || '•')}</span>
    <div class="g-main"><div class="g-name">${esc(g.name)}</div><div class="g-target">${targetText(g)}</div></div>
    ${control}</li>`;
}

function renderRewards() {
  const me = Store.me;
  const pa = partner();
  const tiles = [[nameOf(me) + ' (you)', balance(me), earned(me)]];
  if (pa) tiles.push([nameOf(pa), balance(pa), earned(pa)], ['Together', balance(me) + balance(pa), earned(me) + earned(pa)]);
  $('#balances').innerHTML = tiles.map(([label, bal, total]) => `
    <div class="tile"><small>${esc(label)}</small><strong>${fmt(bal)}</strong><span>to spend · ${fmt(total)} earned</span></div>`).join('');

  const rewards = Store.all('reward');
  const groups = [
    ['Shared', rewards.filter((r) => !r.owner)],
    ['Mine', rewards.filter((r) => r.owner === me)],
  ];
  if (pa) groups.push([`${nameOf(pa)}’s`, rewards.filter((r) => r.owner === pa)]);
  $('#rewardLists').innerHTML = groups.map(([title, list]) => `
    <h2 class="section-title">${esc(title)}</h2>
    ${list.length ? `<ul class="rewards">${list
      .sort((a, b) => (a.data.type === b.data.type ? a.data.points - b.data.points : a.data.type === 'reward' ? -1 : 1))
      .map(rewardCard).join('')}</ul>` : '<p class="hint left">Nothing here yet.</p>'}`).join('');

  const claims = Store.all('claim').sort((a, b) => b.data.at.localeCompare(a.data.at)).slice(0, 30);
  $('#claims').innerHTML = claims.map((c) => `
    <li><div><strong>${esc(c.data.title)}</strong>
      <small>${esc(nameOf(c.owner))}${c.data.shared ? ' · shared' : ''} · ${esc(shortDate(c.data.at.slice(0, 10)))}</small></div>
      <span class="cost">−${fmt(c.data.cost)}</span>
      ${c.owner === me ? `<button class="link" data-unclaim="${esc(c.id)}">Undo</button>` : ''}</li>`).join('')
    || '<li class="empty">Nothing claimed yet.</li>';
}

function rewardCard(r) {
  const me = Store.me;
  const pa = partner();
  const shared = !r.owner;
  const editable = shared || r.owner === me;
  const edit = editable ? `<button class="icon-btn small" data-edit-reward="${esc(r.id)}" aria-label="Edit ${esc(r.data.title)}">✎</button>` : '';
  const cost = r.data.points;

  if (r.data.type === 'milestone') {
    const uids = shared ? [me, pa].filter(Boolean) : [r.owner];
    const total = uids.reduce((s, u) => s + earned(u), 0);
    const reached = reachedOn(uids, cost);
    const pct = Math.min(100, (total / cost) * 100);
    return `<li class="reward milestone ${reached ? 'done' : ''}">
      <div class="r-main"><strong>${reached ? '🏆 ' : ''}${esc(r.data.title)}</strong>
        <small>${reached ? `Reached ${esc(shortDate(reached))}` : `${fmt(total)} of ${fmt(cost)} points${shared ? ' together' : ''}`}</small>
        <div class="bar"><span style="width:${pct}%"></span></div></div>${edit}</li>`;
  }

  let action;
  if (shared) {
    const half = cost / 2;
    const needs = [me, pa].filter(Boolean)
      .map((u) => [u, half - balance(u)])
      .filter(([, n]) => n > 0)
      .map(([u, n]) => `${u === me ? 'You need' : `${esc(nameOf(u))} needs`} ${fmt(n)}`);
    if (!pa) needs.push('Needs both of you');
    action = needs.length
      ? `<span class="need">${needs.join('<br>')}</span>`
      : `<button class="btn small primary" data-claim="${esc(r.id)}">Claim</button>`;
  } else if (r.owner === me) {
    const short = cost - balance(me);
    action = short > 0 ? `<span class="need">${fmt(short)} more</span>` : `<button class="btn small primary" data-claim="${esc(r.id)}">Claim</button>`;
  } else {
    const short = cost - balance(r.owner);
    action = `<span class="need">${short > 0 ? `${fmt(short)} more` : 'Ready'}</span>`;
  }
  return `<li class="reward">
    <div class="r-main"><strong>${esc(r.data.title)}</strong>
      <small>${fmt(cost)} points${shared ? ` · ${fmt(cost / 2)} each` : ''}</small></div>
    ${action}${edit}</li>`;
}

function renderHistory() {
  const t = today();
  const weeks = 12;
  const start = addDays(mondayOf(t), -7 * (weeks - 1));
  $('#history').innerHTML = people().map((uid) => {
    const entries = entriesOf(uid);
    const perfect = entries.filter((e) => dayPoints(uid, e.data.date).perfect).length;
    let streak = 0;
    for (let d = dayPoints(uid, t).points ? t : addDays(t, -1); dayPoints(uid, d).points > 0; d = addDays(d, -1)) streak += 1;

    let cells = '';
    for (let w = 0; w < weeks; w += 1) {
      cells += '<div class="hcol">';
      for (let i = 0; i < 7; i += 1) {
        const d = addDays(start, w * 7 + i);
        if (d > t) { cells += '<span class="cell empty"></span>'; continue; }
        const p = dayPoints(uid, d);
        const level = !p.points ? 0 : p.perfect ? 4 : Math.ceil((p.points / p.max) * 3);
        const label = `${shortDate(d)}: ${p.points} of ${p.max} points${p.perfect ? ', perfect day' : ''}`;
        cells += `<button class="cell l${level}" data-detail="${esc(label)}" title="${esc(label)}" aria-label="${esc(label)}"></button>`;
      }
      cells += '</div>';
    }

    const rows = goalsFor(uid).map((g) => {
      let hit = 0;
      for (let i = 0; i < 30; i += 1) {
        const d = addDays(t, -i);
        const e = entryFor(uid, d);
        const eg = e?.data.goals.find((x) => x.id === g.id);
        if (eg && isMet(eg, e.data.values?.[g.id])) hit += 1;
      }
      let gs = 0;
      const metOn = (d) => { const e = entryFor(uid, d); const eg = e?.data.goals.find((x) => x.id === g.id); return Boolean(eg && isMet(eg, e.data.values?.[g.id])); };
      for (let d = metOn(t) ? t : addDays(t, -1); metOn(d); d = addDays(d, -1)) gs += 1;
      return `<tr><th scope="row"><span aria-hidden="true">${esc(g.icon || '•')}</span> ${esc(g.name)}</th>
        <td><div class="bar"><span style="width:${(hit / 30) * 100}%"></span></div></td>
        <td class="n">${hit}/30</td><td class="n">${gs ? `${gs}🔥` : '–'}</td></tr>`;
    }).join('');

    return `<article class="card">
      <h2>${esc(nameOf(uid))}${uid === Store.me ? ' <small>(you)</small>' : ''}</h2>
      <div class="stats-row">
        <div><strong>${fmt(earned(uid))}</strong><small>points earned</small></div>
        <div><strong>${perfect}</strong><small>perfect days</small></div>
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
    <button class="menu-item" id="syncNowBtn">Sync now</button>
    <button class="menu-item" id="pwToggle">Change password</button>
    <form id="pwForm" class="pw" hidden>
      <label>New password<input name="pw" type="password" autocomplete="new-password" minlength="8" required></label>
      <button class="btn primary" type="submit">Save password</button>
    </form>
    <button class="menu-item danger" id="signOutBtn">Sign out</button>
    <p class="hint">Points: 1 per goal met, plus 1 bonus when every goal is met.</p>`;
}

/* ---------- Goals editor ---------- */
function goalEditorRow(g) {
  const num = g.type === 'number';
  return `<div class="goal-edit" data-id="${esc(g.id)}">
    <div class="ge-line">
      <input name="icon" value="${esc(g.icon || '')}" maxlength="4" aria-label="Icon" class="ge-icon">
      <input name="name" value="${esc(g.name)}" maxlength="40" required aria-label="Goal name" placeholder="Goal name">
      <button type="button" class="icon-btn small" data-move="-1" aria-label="Move up">↑</button>
      <button type="button" class="icon-btn small" data-remove aria-label="Remove goal">✕</button>
    </div>
    <div class="ge-detail">
      <select name="type" aria-label="Kind of goal">
        <option value="check" ${!num ? 'selected' : ''}>Done / not done</option>
        <option value="number" ${num ? 'selected' : ''}>Number</option>
      </select>
      <span class="ge-num" ${num ? '' : 'hidden'}>
        <select name="dir" aria-label="At least or at most">
          <option value="min" ${g.dir !== 'max' ? 'selected' : ''}>at least</option>
          <option value="max" ${g.dir === 'max' ? 'selected' : ''}>at most</option>
        </select>
        <input name="target" type="number" inputmode="decimal" step="any" min="0" value="${g.target ?? ''}" aria-label="Target" placeholder="Target">
        <input name="unit" value="${esc(g.unit || '')}" maxlength="12" aria-label="Unit" placeholder="unit">
        <label class="ge-quick">Quick add <input name="quick" type="number" inputmode="decimal" step="any" min="0" value="${g.quick || ''}" placeholder="none"></label>
      </span>
    </div>
  </div>`;
}

function openGoals() {
  $('#goalRows').innerHTML = goalsFor(Store.me).map(goalEditorRow).join('');
  openDialog($('#goalsDialog'));
}

function saveGoals() {
  const goals = [];
  for (const row of $$('#goalRows .goal-edit')) {
    const f = (n) => row.querySelector(`[name=${n}]`);
    const name = f('name').value.trim();
    if (!name) continue;
    const g = { id: row.dataset.id, icon: f('icon').value.trim(), name, type: f('type').value };
    if (g.type === 'number') {
      g.target = Number(f('target').value);
      if (!(g.target >= 0) || f('target').value === '') { f('target').focus(); toast(`Set a target for ${name}`); return false; }
      g.unit = f('unit').value.trim();
      g.dir = f('dir').value;
      g.quick = Number(f('quick').value) || 0;
    }
    goals.push(g);
  }
  const me = Store.me;
  Store.put({ id: `profile:${me}`, kind: 'profile', owner: me, data: { goals } });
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
    f.elements.title.value = r.data.title;
    f.elements.type.value = r.data.type;
    f.elements.who.value = r.owner ? 'me' : 'shared';
    f.elements.points.value = r.data.points;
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
  $('#pointsLabel').textContent = milestone ? 'Points to reach' : 'Cost in points';
  $('#rewardHint').textContent = milestone
    ? (shared ? 'Counts every point you both earn. Reaching it doesn’t spend anything.' : 'Counts every point you earn. Reaching it doesn’t spend anything.')
    : (shared ? 'Each of you pays half when it’s claimed.' : 'Comes out of your points when you claim it.');
}

function saveReward() {
  const f = $('#rewardForm');
  const data = {
    ...(editingReward?.data || { createdAt: new Date().toISOString(), createdBy: Store.me }),
    title: f.elements.title.value.trim(),
    type: f.elements.type.value,
    points: Math.max(1, Math.round(Number(f.elements.points.value))),
  };
  if (!data.title || !data.points) return false;
  const owner = editingReward ? editingReward.owner : (f.elements.who.value === 'shared' ? null : Store.me);
  Store.put({ id: editingReward?.id || `reward:${rid()}`, kind: 'reward', owner, data });
  toast(editingReward ? 'Saved' : 'Added');
  return true;
}

function claim(id) {
  const r = Store.item(id);
  if (!r) return;
  const shared = !r.owner;
  const msg = shared
    ? `Claim “${r.data.title}”? You each spend ${fmt(r.data.points / 2)} points.`
    : `Claim “${r.data.title}” for ${fmt(r.data.points)} points?`;
  if (!confirm(msg)) return;
  Store.put({
    id: `claim:${rid()}`, kind: 'claim', owner: Store.me,
    data: { rewardId: r.id, title: r.data.title, cost: r.data.points, shared, at: new Date().toISOString() },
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
  const t = e.target.closest('button');
  if (!t) return;
  if (t.matches('[data-close]')) { t.closest('dialog').close(); return; }
  if (t.dataset.tab) { state.tab = t.dataset.tab; render(); window.scrollTo(0, 0); return; }
  if (t.dataset.person) { state.person = t.dataset.person; render(); return; }
  if (t.dataset.day) { state.day = t.dataset.day; render(); return; }
  if (t.id === 'prevDay') { state.day = addDays(state.day, -1); render(); return; }
  if (t.id === 'nextDay') { if (state.day < today()) state.day = addDays(state.day, 1); render(); return; }
  if (t.id === 'dayLabel') { state.day = today(); render(); return; }
  if (t.id === 'menuBtn') { renderMenu(); openDialog($('#menuDialog')); return; }

  if (t.classList.contains('check') && t.dataset.goal && canEdit()) {
    setValue(Store.me, state.day, t.dataset.goal, t.getAttribute('aria-pressed') === 'true' ? null : true);
    return;
  }
  if (t.dataset.add && canEdit()) {
    const cur = Number(entryFor(Store.me, state.day)?.data.values?.[t.dataset.goal]) || 0;
    setValue(Store.me, state.day, t.dataset.goal, Math.round((cur + Number(t.dataset.add)) * 100) / 100);
    return;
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
  if (t.id === 'syncNowBtn') { Store.syncNow(); return; }
  if (t.id === 'pwToggle') { const f = $('#pwForm'); f.hidden = !f.hidden; if (!f.hidden) f.pw.focus(); return; }
  if (t.id === 'signOutBtn') {
    if (confirm('Sign out on this device?')) { Store.signOut(); $('#menuDialog').close(); }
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
    $('#goalRows').insertAdjacentHTML('beforeend', goalEditorRow({ id: `g${rid()}`, icon: '⭐', name: '', type: 'check' }));
    $('#goalRows .goal-edit:last-child [name=name]').focus();
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.matches('#goals input[type=number]') && canEdit()) {
    const v = el.value === '' ? null : Number(el.value);
    setValue(Store.me, state.day, el.dataset.goal, v);
    return;
  }
  if (el.matches('#goalRows select[name=type]')) {
    el.closest('.goal-edit').querySelector('.ge-num').hidden = el.value !== 'number';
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
