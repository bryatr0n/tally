// Runs the real push function (supabase/functions/tally-push) locally against the mock database,
// plus a fake push service standing in for Apple/Google: it checks each notification's VAPID
// signature, decrypts it like a phone would, and keeps it in an inbox you can read.
//
// Run (with dev/mock_server.py already running):
//   node --experimental-strip-types dev/push_dev_server.mjs        -> http://localhost:5175
// In the browser console on localhost:5180 also set:
//   localStorage.setItem('tally.devFn', 'http://localhost:5175')
//
// Test-only endpoints:
//   POST /_dev/device            -> a fake device's subscription { endpoint, keys } to register
//   GET  /_dev/inbox             -> notifications the fake devices received
//   POST /_dev/remind {now}      -> run the hourly reminder job as if it were `now`
import http from 'node:http';
import { decryptPush, verifyVapid } from './push_receiver.mjs';

const PORT = 5175;
const ORIGIN = `http://localhost:${PORT}`;
const b64u = (b) => Buffer.from(b).toString('base64url');

// Fresh test keys every run; never the real ones.
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
Object.assign(process.env, {
  SUPABASE_URL: 'http://localhost:5174',
  TALLY_SERVICE_KEY: 'service',
  VAPID_PUBLIC_KEY: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', vapid.publicKey))),
  VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', vapid.privateKey)).d,
  CRON_SECRET: 'dev-cron-secret',
  ALLOW_TEST_NOW: '1',
});
const { handle } = await import('../supabase/functions/tally-push/index.ts');

const devices = new Map(); // id -> { priv, pub, auth }
const inbox = [];

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}
function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(body));
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, ORIGIN);
    const body = await readBody(req);

    if (url.pathname.startsWith('/functions/v1/tally-push')) {
      const r = await handle(new Request(url, { method: req.method, headers: req.headers, body: req.method === 'POST' ? body : undefined }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }

    if (url.pathname === '/_dev/device' && req.method === 'POST') {
      const id = crypto.randomUUID();
      const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      const dev = {
        pub: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
        priv: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d,
        auth: b64u(crypto.getRandomValues(new Uint8Array(16))),
        label: JSON.parse(body.toString() || '{}').label || id.slice(0, 8),
      };
      devices.set(id, dev);
      return sendJson(res, 200, { endpoint: `${ORIGIN}/fake-push/${id}`, keys: { p256dh: dev.pub, auth: dev.auth } });
    }
    if (url.pathname === '/_dev/inbox') return sendJson(res, 200, inbox);
    if (url.pathname === '/_dev/remind') {
      const { now } = JSON.parse(body.toString() || '{}');
      const r = await handle(new Request(`${ORIGIN}/functions/v1/tally-push`, {
        method: 'POST', headers: { 'x-cron-secret': 'dev-cron-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remind', now }),
      }));
      return sendJson(res, r.status, await r.json());
    }

    // The fake push service.
    const m = /^\/fake-push\/(.+)$/.exec(url.pathname);
    if (m && req.method === 'POST') {
      const dev = devices.get(m[1]);
      if (!dev) { res.writeHead(410); res.end(); return; } // unknown/expired subscription
      const v = await verifyVapid(req.headers.authorization, ORIGIN);
      if (!v.ok) { res.writeHead(403); res.end(`bad VAPID: ${v.reason}`); return; }
      if (req.headers['content-encoding'] !== 'aes128gcm') { res.writeHead(400); res.end('encoding'); return; }
      const text = await decryptPush(body, dev.priv, dev.pub, dev.auth);
      inbox.push({ device: dev.label, ttl: req.headers.ttl, ...JSON.parse(text) });
      res.writeHead(201); res.end();
      return;
    }
    if (m && req.method === 'DELETE') { devices.delete(m[1]); res.writeHead(204); res.end(); return; }

    sendJson(res, 404, { error: 'not found' });
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: String(err) });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Push dev server on ${ORIGIN}`));
