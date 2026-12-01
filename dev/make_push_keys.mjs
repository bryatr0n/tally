// Generates the VAPID key pair and cron secret for push notifications, and writes
// .secrets/push-keys.txt and .secrets/push-setup.sql (both gitignored).
// Run once: node dev/make_push_keys.mjs   (refuses to overwrite existing keys)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../.secrets/', import.meta.url);
if (existsSync(new URL('push-keys.txt', dir))) {
  console.log('.secrets/push-keys.txt already exists; not overwriting.');
  process.exit(0);
}
const b64u = (b) => Buffer.from(b).toString('base64url');
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const publicKey = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
const privateKey = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d;
const cronSecret = b64u(crypto.getRandomValues(new Uint8Array(24)));

mkdirSync(dir, { recursive: true });
writeFileSync(new URL('push-keys.txt', dir), [
  'Tally push notification secrets. Do not commit or share this file.',
  '',
  'Supabase -> Edge Functions -> Secrets: add these three.',
  `VAPID_PUBLIC_KEY=${publicKey}`,
  `VAPID_PRIVATE_KEY=${privateKey}`,
  `CRON_SECRET=${cronSecret}`,
  '',
  'The public key also goes in config.js as vapidPublicKey (it is public by design).',
  '',
].join('\n'));
const sql = readFileSync(new URL('../supabase/push.sql', import.meta.url), 'utf8').replace('REPLACE_WITH_CRON_SECRET', cronSecret);
writeFileSync(new URL('push-setup.sql', dir), sql);
console.log(`VAPID public key: ${publicKey}`);
console.log('Wrote .secrets/push-keys.txt and .secrets/push-setup.sql');
