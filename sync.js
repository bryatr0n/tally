'use strict';
/*
 * Data store + sync with Supabase (Auth + REST), no client library needed.
 *
 * Local-first: the app reads and writes `Store.items` (kept in localStorage). Every change
 * queues the item id as "dirty"; dirty items are pushed by upsert, then everyone's changes
 * are pulled with a server-side `modified_at` cursor. The newest `updatedAt` wins.
 * Deletions are kept as tombstones (`deleted: true`) so they sync like any other edit.
 *
 * Testing: on localhost only, `localStorage['tally.devApi'] = 'http://localhost:5174'` points
 * the app at the mock server in dev/mock_server.py instead of the real database.
 */
(() => {
  const CFG = window.TALLY_CONFIG || {};
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const devApi = isLocal ? localStorage.getItem('tally.devApi') : null;
  const BASE = String(devApi || CFG.supabaseUrl || '').replace(/\/+$/, '');
  // Edge functions; on localhost `tally.devFn` can point at dev/push_dev_server.mjs.
  const FN_BASE = String((isLocal && localStorage.getItem('tally.devFn')) || BASE).replace(/\/+$/, '');
  const KEY = devApi ? 'dev' : String(CFG.supabaseKey || '');

  const K = {
    session: 'tally.session',
    items: 'tally.items.v1',
    members: 'tally.members',
    dirty: 'tally.sync.dirty',
    since: 'tally.sync.since',
    last: 'tally.sync.last',
  };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage full or blocked */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };
  const getJSON = (k, d) => { try { return JSON.parse(store.get(k)) ?? d; } catch { return d; } };
  const setJSON = (k, v) => store.set(k, JSON.stringify(v));

  let session = getJSON(K.session, null);
  let items = getJSON(K.items, {});
  let members = getJSON(K.members, []);
  let status = { state: 'idle', message: '' };
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => fn());

  /* ---------- Auth ---------- */
  class HttpError extends Error { constructor(msg, code) { super(msg); this.status = code; } }

  async function authFetch(path, body, bearer, method = 'POST') {
    const headers = { apikey: KEY, 'Content-Type': 'application/json' };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    const res = await fetch(`${BASE}/auth/v1/${path}`, { method, headers, body: JSON.stringify(body || {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new HttpError(data.error_description || data.msg || data.message || `Error ${res.status}`, res.status);
    return data;
  }

  function saveSession(d) {
    session = {
      access_token: d.access_token,
      refresh_token: d.refresh_token,
      expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
      user: { id: d.user.id, email: d.user.email },
    };
    setJSON(K.session, session);
  }

  function clearLocal() {
    session = null;
    items = {};
    members = [];
    Object.values(K).forEach((k) => store.del(k));
  }

  async function accessToken() {
    if (!session) throw new HttpError('Signed out', 401);
    if (session.expires_at * 1000 - 60_000 < Date.now()) {
      try {
        saveSession(await authFetch('token?grant_type=refresh_token', { refresh_token: session.refresh_token }));
      } catch (err) {
        if (err.status === 400 || err.status === 401) { clearLocal(); setStatus('idle'); emit(); }
        throw err;
      }
    }
    return session.access_token;
  }

  async function signIn(email, password) {
    clearLocal();
    saveSession(await authFetch('token?grant_type=password', { email, password }));
    emit();
    await syncNow();
  }

  async function signOut() {
    const token = session && session.access_token;
    clearLocal();
    setStatus('idle');
    emit();
    if (token) authFetch('logout', {}, token).catch(() => {});
  }

  async function changePassword(password) {
    await authFetch('user', { password }, await accessToken(), 'PUT');
  }

  /* ---------- REST ---------- */
  async function rest(method, path, body, prefer) {
    const headers = { apikey: KEY, Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(`${BASE}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new HttpError(data.message || `Sync error ${res.status}`, res.status);
    }
    return method === 'GET' ? res.json() : null;
  }

  // Call an edge function as the signed-in person. Resolves to { ok, status, data }.
  async function fn(name, body) {
    const res = await fetch(`${FN_BASE}/functions/v1/${name}`, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  /* ---------- Local edits (called by app.js) ---------- */
  function put(item) {
    const it = { deleted: false, ...item, updatedAt: new Date().toISOString() };
    items[it.id] = it;
    setJSON(K.items, items);
    const dirty = new Set(getJSON(K.dirty, []));
    dirty.add(it.id);
    setJSON(K.dirty, [...dirty]);
    emit();
    schedule();
    return it;
  }

  function remove(id) {
    const it = items[id];
    if (it) put({ ...it, data: {}, deleted: true });
  }

  let timer;
  function schedule(ms = 1200) {
    if (!session) return;
    clearTimeout(timer);
    timer = setTimeout(syncNow, ms);
  }

  /* ---------- Sync ---------- */
  function mergeRow(r) {
    const local = items[r.id];
    const remoteT = Date.parse(r.updated_at) || 0;
    const localT = local ? Date.parse(local.updatedAt) || 0 : 0;
    if (local && localT >= remoteT) return false; // ours is the same or newer
    items[r.id] = { id: r.id, kind: r.kind, owner: r.owner, data: r.data || {}, deleted: r.deleted, updatedAt: r.updated_at };
    return true;
  }

  let running = false;
  let again = false;

  async function syncNow() {
    session = getJSON(K.session, null); // another tab may have signed in or out
    if (!BASE || !session) return;
    if (!navigator.onLine) { setStatus('offline'); return; }
    if (running) { again = true; return; }
    running = true;
    setStatus('syncing');
    try {
      // 1. Push local changes.
      const dirtyIds = getJSON(K.dirty, []);
      const sent = new Map();
      const rows = [];
      for (const id of dirtyIds) {
        const it = items[id];
        if (!it) continue;
        if (it.owner && it.owner !== session.user.id) {
          // The server would refuse this (it's the other person's). Drop the local copy and re-download it.
          delete items[id];
          store.set(K.since, '');
          continue;
        }
        rows.push({ id, kind: it.kind, owner: it.owner ?? null, data: it.data, deleted: Boolean(it.deleted), updated_at: it.updatedAt });
        sent.set(id, it.updatedAt);
      }
      for (let i = 0; i < rows.length; i += 200) {
        await rest('POST', 'tally_items?on_conflict=id', rows.slice(i, i + 200), 'resolution=merge-duplicates,return=minimal');
      }
      // Clear what was pushed, unless it was edited again while we were pushing.
      setJSON(K.dirty, getJSON(K.dirty, []).filter((id) => items[id] && items[id].updatedAt !== sent.get(id)));

      // 2. Pull the member list and everyone's changes.
      const m = await rest('GET', 'tally_members?select=user_id,name&order=name.asc');
      const membersChanged = JSON.stringify(m) !== JSON.stringify(members);
      members = m;
      setJSON(K.members, members);

      let since = store.get(K.since) || '1970-01-01T00:00:00Z';
      let first = true;
      let changedAny = membersChanged;
      for (;;) {
        // Small overlap on the first page guards against clock/commit-order edge cases.
        const from = first ? new Date(Date.parse(since) - 5000).toISOString() : since;
        first = false;
        const page = await rest('GET',
          `tally_items?select=id,kind,owner,data,deleted,updated_at,modified_at&modified_at=gt.${encodeURIComponent(from)}&order=modified_at.asc&limit=1000`);
        for (const r of page) changedAny = mergeRow(r) || changedAny;
        if (page.length) since = page[page.length - 1].modified_at;
        if (page.length < 1000) break;
      }
      store.set(K.since, since);
      store.set(K.last, new Date().toISOString());
      setJSON(K.items, items);
      setStatus('ok');
      if (changedAny) emit();
    } catch (err) {
      console.warn('Sync failed', err);
      setStatus(navigator.onLine ? 'error' : 'offline', err.message);
    } finally {
      running = false;
      if (again) { again = false; syncNow(); }
    }
  }

  function setStatus(state, message = '') {
    status = { state, message };
    listeners.forEach((fn) => fn('status'));
  }

  // Sync when the app opens, comes back to the foreground, or reconnects,
  // and every minute while open so each of you sees the other's updates.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  window.addEventListener('online', () => syncNow());
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60_000);

  window.Store = {
    get session() { return session; },
    get me() { return session ? session.user.id : null; },
    get members() { return members; },
    get status() { return status; },
    get lastSync() { return store.get(K.last); },
    get pending() { return getJSON(K.dirty, []).length; },
    get isDev() { return Boolean(devApi); },
    item: (id) => (items[id] && !items[id].deleted ? items[id] : null),
    all: (kind) => Object.values(items).filter((it) => !it.deleted && (!kind || it.kind === kind)),
    put, remove, signIn, signOut, changePassword, syncNow, fn,
    api: (method, path, body, prefer) => rest(method, path, body, prefer),
    subscribe: (fn) => listeners.add(fn),
  };
})();
