// Tally push notifications: a Supabase Edge Function with no dependencies.
//
//   POST { action: "remind" }  (hourly, from pg_cron; needs the x-cron-secret header)
//        At each person's reminder hour (8 pm by default, their own time zone), notify anyone who
//        hasn't logged today or hasn't met all their main goals yet. At most once a day.
//   POST { action: "bump" }    (from the app, signed in) Notify the other person. Once an hour.
//   POST { action: "test" }    (from the app, signed in) Notify your own devices.
//   POST { action: "void", day } (from the app) Tell the other person you asked to void today, once a day.
//
// Secrets (Edge Functions -> Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, CRON_SECRET.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
// Web Push encryption (RFC 8291, aes128gcm) and VAPID (RFC 8292) are done with WebCrypto.

type Json = Record<string, unknown>;
type PushSub = { endpoint: string; keys: { p256dh: string; auth: string }; user_id?: string; tz?: string; remind_hour?: number };
type Message = { title: string; body: string; tag?: string; url?: string };

const env = (k: string): string => {
  const g = globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } }; process?: { env: Record<string, string | undefined> } };
  return (g.Deno ? g.Deno.env.get(k) : g.process?.env[k]) ?? '';
};
const BASE = () => env('SUPABASE_URL').replace(/\/+$/, '');
const SERVICE_KEY = () => env('TALLY_SERVICE_KEY') || env('SUPABASE_SERVICE_ROLE_KEY');
const BUMP_EVERY_MIN = 60;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: Json) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/* ---------- base64url ---------- */
export function b64u(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};
const utf8 = (s: string) => new TextEncoder().encode(s);

/* ---------- Web Push payload encryption (RFC 8291) ---------- */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}
const pubJwk = (raw: Uint8Array) => ({ kty: 'EC', crv: 'P-256', x: b64u(raw.slice(1, 33)), y: b64u(raw.slice(33, 65)) });

// `fixed` is only for tests (known keys and salt from RFC 8291's worked example).
export async function encrypt(payload: Uint8Array, p256dh: string, auth: string, fixed?: { asPrivate: string; asPublic: string; salt: string }): Promise<Uint8Array> {
  const uaPublic = unb64u(p256dh);
  const authSecret = unb64u(auth);
  let asPrivate: CryptoKey;
  let asPublic: Uint8Array;
  if (fixed) {
    asPublic = unb64u(fixed.asPublic);
    asPrivate = await crypto.subtle.importKey('jwk', { ...pubJwk(asPublic), d: fixed.asPrivate }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  } else {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
    asPrivate = pair.privateKey;
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivate, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(utf8('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = fixed ? unb64u(fixed.salt) : crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(payload, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

/* ---------- VAPID (RFC 8292) ---------- */
export async function vapidAuth(endpoint: string, publicKey: string, privateKey: string, subject: string): Promise<string> {
  const key = await crypto.subtle.importKey('jwk', { ...pubJwk(unb64u(publicKey)), d: privateKey }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(utf8(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(`${head}.${claims}`)));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${publicKey}`;
}

export async function sendPush(sub: PushSub, msg: Message, ttl = 3600): Promise<number> {
  const body = await encrypt(utf8(JSON.stringify(msg)), sub.keys.p256dh, sub.keys.auth);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: 'high',
      Authorization: await vapidAuth(sub.endpoint, env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'), env('VAPID_SUBJECT') || 'https://bryatr0n.github.io/tally/'),
    },
    body,
  });
  await res.body?.cancel();
  return res.status;
}

/* ---------- Database (service role, through the REST API) ---------- */
async function db(method: string, path: string, body?: unknown, prefer?: string): Promise<any> {
  const key = SERVICE_KEY();
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`; // legacy JWT keys; new sb_secret_ keys go in apikey only
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${BASE()}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(`Database ${method} ${path.split('?')[0]}: ${res.status} ${await res.text()}`);
  return method === 'GET' ? res.json() : null;
}

async function sendToUser(uid: string, msg: Message, ttl: number): Promise<number> {
  const subs: PushSub[] = await db('GET', `tally_push_subs?select=endpoint,keys&user_id=eq.${uid}`);
  let sent = 0;
  for (const s of subs) {
    try {
      const status = await sendPush(s, msg, ttl);
      if (status === 404 || status === 410) await db('DELETE', `tally_push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`); // device unsubscribed
      else if (status >= 200 && status < 300) sent += 1;
      else console.warn('Push refused', status, new URL(s.endpoint).host);
    } catch (err) {
      console.warn('Push failed', String(err));
    }
  }
  return sent;
}

/* ---------- Goals (same rules as app.js) ---------- */
const has = (v: unknown) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
const numMet = (dir: string, target: unknown, v: unknown) => has(v) && has(target) && (dir === 'max' ? Number(v) <= Number(target) : Number(v) >= Number(target));
function doneOrRested(g: any, v: any): boolean {
  if (g.type === 'check') return v === true || (g.rest > 0 && v === 'rest');
  if (g.type === 'food') {
    if (v === true) return true;
    const groups: string[] = g.food?.groups || [];
    if (has(g.food?.groupsNeeded) && groups.length) {
      // Complete with enough food groups checked; macros are optional.
      const checked = v && typeof v === 'object' ? groups.filter((n) => v.groups?.[n]).length : 0;
      return checked >= Math.min(Number(g.food.groupsNeeded), groups.length);
    }
    const subs = (g.food?.subs || []).filter((s: any) => has(s.target));
    return Boolean(subs.length > 0 && v && typeof v === 'object' && subs.every((s: any) => numMet(s.dir, s.target, v[s.id])));
  }
  return numMet(g.dir, g.target, v);
}

export async function dayStatus(uid: string, day: string) {
  const rows = await db('GET', `tally_items?select=data&deleted=is.false&id=eq.${encodeURIComponent(`entry:${uid}:${day}`)}`);
  if (!rows.length) return { logged: false, met: 0, total: 0 };
  const data = rows[0].data || {};
  const main = (data.goals || []).filter((g: any) => !g.minor);
  const met = main.filter((g: any) => doneOrRested(g, data.values?.[g.id])).length;
  return { logged: true, met, total: main.length };
}

function localParts(now: Date, tz: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  } catch {
    return localParts(now, 'America/Chicago');
  }
  const p = (t: string) => parts.find((x) => x.type === t)?.value || '';
  return { day: `${p('year')}-${p('month')}-${p('day')}`, hour: Number(p('hour')) };
}

/* ---------- Void days (both people voted: the day doesn't count) ---------- */
async function voteExists(uid: string, day: string): Promise<boolean> {
  const rows = await db('GET', `tally_items?select=id&deleted=is.false&id=eq.${encodeURIComponent(`void:${day}:${uid}`)}`);
  return rows.length > 0;
}
async function isVoided(day: string, members: { user_id: string }[]): Promise<boolean> {
  if (members.length < 2) return false;
  for (const m of members) if (!(await voteExists(m.user_id, day))) return false;
  return true;
}

/* ---------- Actions ---------- */
export async function remindAll(now = new Date()) {
  const members: { user_id: string }[] = await db('GET', 'tally_members?select=user_id');
  const subs: PushSub[] = await db('GET', 'tally_push_subs?select=user_id,tz,remind_hour&order=updated_at.desc');
  const seen = new Set<string>();
  const results: Json[] = [];
  for (const s of subs) {
    const uid = s.user_id as string;
    if (seen.has(uid)) continue; // the most recently updated device sets the time zone and hour
    seen.add(uid);
    if (s.remind_hour === null || s.remind_hour === undefined || s.remind_hour < 0) continue; // reminders off
    const { day, hour } = localParts(now, s.tz || 'America/Chicago');
    if (hour !== s.remind_hour) continue;
    const done = await db('GET', `tally_push_log?select=id&kind=eq.remind&to_user=eq.${uid}&day=eq.${day}&limit=1`);
    if (done.length) continue;
    if (await isVoided(day, members)) { results.push({ uid, skipped: 'day voided' }); continue; }
    const st = await dayStatus(uid, day);
    if (st.logged && st.total > 0 && st.met >= st.total) { results.push({ uid, skipped: 'all goals met' }); continue; }
    const body = !st.logged
      ? 'You haven’t logged anything today yet. Take a minute before bed!'
      : `${st.met} of ${st.total} goals done today. There’s still time to finish strong!`;
    const sent = await sendToUser(uid, { title: 'Tally reminder', body, tag: 'remind', url: './' }, 4 * 3600);
    await db('POST', 'tally_push_log', [{ kind: 'remind', to_user: uid, day }], 'return=minimal');
    results.push({ uid, sent });
  }
  return { ok: true, results };
}

async function signedInUser(req: Request): Promise<{ id: string } | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const res = await fetch(`${BASE()}/auth/v1/user`, { headers: { apikey: SERVICE_KEY(), Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = await res.json();
  return u && u.id ? { id: u.id } : null;
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });
  try {
    const body = await req.json().catch(() => ({}));
    const action = body.action;

    if (action === 'remind') {
      if (!env('CRON_SECRET') || req.headers.get('x-cron-secret') !== env('CRON_SECRET')) return reply(401, { error: 'Not allowed' });
      const now = env('ALLOW_TEST_NOW') === '1' && body.now ? new Date(body.now) : new Date();
      return reply(200, await remindAll(now));
    }

    const user = await signedInUser(req);
    if (!user) return reply(401, { error: 'Please sign in again.' });
    const members: { user_id: string; name: string }[] = await db('GET', 'tally_members?select=user_id,name');
    const me = members.find((m) => m.user_id === user.id);
    if (!me) return reply(403, { error: 'This account isn’t a Tally member.' });

    if (action === 'test') {
      const sent = await sendToUser(me.user_id, { title: 'Tally', body: 'Notifications are working ✅', tag: 'test', url: './' }, 600);
      return reply(200, { sent });
    }

    if (action === 'bump') {
      const other = members.find((m) => m.user_id !== me.user_id);
      if (!other) return reply(400, { error: 'There’s nobody to bump yet.' });
      const last = await db('GET', `tally_push_log?select=at&kind=eq.bump&from_user=eq.${me.user_id}&to_user=eq.${other.user_id}&order=at.desc&limit=1`);
      if (last.length) {
        const mins = Math.ceil(BUMP_EVERY_MIN - (Date.now() - Date.parse(last[0].at)) / 60000);
        if (mins > 0) return reply(429, { error: `You can bump ${other.name} again in ${mins} min.` });
      }
      const sent = await sendToUser(other.user_id, { title: `👋 ${me.name} bumped you`, body: 'Time to log your day in Tally!', tag: 'bump', url: './' }, 3600);
      if (!sent) return reply(409, { error: `${other.name} hasn’t turned on notifications yet.` });
      await db('POST', 'tally_push_log', [{ kind: 'bump', from_user: me.user_id, to_user: other.user_id }], 'return=minimal');
      return reply(200, { sent, to: other.name });
    }

    if (action === 'void') {
      // Sent by the app right after someone checks "Void today". Tell the other person once per day.
      const day = String(body.day || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return reply(400, { error: 'Bad day' });
      const other = members.find((m) => m.user_id !== me.user_id);
      if (!other || !(await voteExists(me.user_id, day))) return reply(200, { sent: 0 });
      const already = await db('GET', `tally_push_log?select=id&kind=eq.void&from_user=eq.${me.user_id}&to_user=eq.${other.user_id}&day=eq.${day}&limit=1`);
      if (already.length) return reply(200, { sent: 0, note: 'already told' });
      const both = await voteExists(other.user_id, day);
      const msg = both
        ? { title: '🚫 Today is voided', body: `${me.name} agreed too. Today won’t earn or cost any points.`, tag: 'void', url: './' }
        : { title: `🚫 ${me.name} wants to void today`, body: 'Open Tally and check “Void today” if you agree.', tag: 'void', url: './' };
      const sent = await sendToUser(other.user_id, msg, 6 * 3600);
      await db('POST', 'tally_push_log', [{ kind: 'void', from_user: me.user_id, to_user: other.user_id, day }], 'return=minimal');
      return reply(200, { sent });
    }

    return reply(400, { error: 'Unknown action' });
  } catch (err) {
    console.error(err);
    return reply(500, { error: 'Something went wrong sending the notification.' });
  }
}

const D = (globalThis as unknown as { Deno?: { serve(h: (r: Request) => Promise<Response>): void } }).Deno;
if (D) D.serve(handle);
