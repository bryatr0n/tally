// The receiving side of Web Push, written independently of the sender, for tests:
// decrypts an aes128gcm payload (RFC 8291) and verifies a VAPID header (RFC 8292).
const b64u = (bytes) => Buffer.from(bytes).toString('base64url');
const unb64u = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const te = new TextEncoder();

async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

export async function decryptPush(body, uaPrivateD, uaPublicB64, authB64) {
  const buf = new Uint8Array(body);
  const salt = buf.slice(0, 16);
  const rs = new DataView(buf.buffer, buf.byteOffset).getUint32(16);
  const idlen = buf[20];
  const asPublic = buf.slice(21, 21 + idlen);
  const cipher = buf.slice(21 + idlen);
  if (rs < 18 || idlen !== 65) throw new Error('bad header');
  const uaPublic = unb64u(uaPublicB64);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(uaPublic.slice(1, 33)), y: b64u(uaPublic.slice(33, 65)), d: uaPrivateD };
  const priv = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const pub = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256));
  const keyInfo = new Uint8Array([...te.encode('WebPush: info'), 0, ...uaPublic, ...asPublic]);
  const ikm = await hkdf(unb64u(authB64), secret, keyInfo, 32);
  const cek = await hkdf(salt, ikm, new Uint8Array([...te.encode('Content-Encoding: aes128gcm'), 0]), 16);
  const nonce = await hkdf(salt, ikm, new Uint8Array([...te.encode('Content-Encoding: nonce'), 0]), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher));
  let end = plain.length - 1;
  while (end >= 0 && plain[end] === 0) end -= 1; // strip padding
  if (plain[end] !== 2) throw new Error('missing last-record delimiter');
  return new TextDecoder().decode(plain.slice(0, end));
}

export async function verifyVapid(header, expectedAud) {
  const m = /^vapid t=([^,]+),\s*k=(.+)$/.exec(header || '');
  if (!m) return { ok: false, reason: 'header format' };
  const [h, c, s] = m[1].split('.');
  const pubRaw = unb64u(m[2]);
  const key = await crypto.subtle.importKey('raw', pubRaw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64u(s), te.encode(`${h}.${c}`));
  if (!ok) return { ok: false, reason: 'signature' };
  const head = JSON.parse(Buffer.from(h, 'base64url').toString());
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  if (head.alg !== 'ES256') return { ok: false, reason: 'alg' };
  if (claims.aud !== expectedAud) return { ok: false, reason: `aud ${claims.aud}` };
  const now = Date.now() / 1000;
  if (!(claims.exp > now && claims.exp <= now + 24 * 3600)) return { ok: false, reason: 'exp' };
  if (!/^(mailto:|https:)/.test(claims.sub || '')) return { ok: false, reason: 'sub' };
  return { ok: true, claims };
}
