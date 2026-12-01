// Checks the Web Push encryption and VAPID signing in supabase/functions/tally-push.
// Run: node --experimental-strip-types dev/push_crypto_test.mjs
import { encrypt, vapidAuth, b64u, unb64u } from '../supabase/functions/tally-push/index.ts';
import { decryptPush, verifyVapid } from './push_receiver.mjs';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  ${extra}` : ''}`); if (!ok) failed += 1; };

// 1. RFC 8291 Appendix A worked example.
const rfc = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  expected: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};
const out = await encrypt(new TextEncoder().encode(rfc.plaintext), rfc.uaPublic, rfc.auth, rfc);
check('RFC 8291 example matches byte for byte', b64u(out) === rfc.expected);
const back = await decryptPush(out, rfc.uaPrivate, rfc.uaPublic, rfc.auth);
check('RFC 8291 example decrypts', back === rfc.plaintext);

// 2. Random keys, round trip.
const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const uaPub = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey)));
const uaPriv = (await crypto.subtle.exportKey('jwk', ua.privateKey)).d;
const auth = b64u(crypto.getRandomValues(new Uint8Array(16)));
const msg = JSON.stringify({ title: '👋 Bryan bumped you', body: 'Time to log your day in Tally!' });
const enc = await encrypt(new TextEncoder().encode(msg), uaPub, auth);
check('Random keys round trip', (await decryptPush(enc, uaPriv, uaPub, auth)) === msg);

// 3. VAPID header verifies against the public key.
const v = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const vPub = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', v.publicKey)));
const vPriv = (await crypto.subtle.exportKey('jwk', v.privateKey)).d;
const header = await vapidAuth('https://web.push.apple.com/abc', vPub, vPriv, 'https://bryatr0n.github.io/tally/');
const res = await verifyVapid(header, 'https://web.push.apple.com');
check('VAPID signature and claims verify', res.ok, res.ok ? '' : res.reason);
check('VAPID key is a 65-byte P-256 point', unb64u(vPub).length === 65);

process.exitCode = failed ? 1 : 0;
