'use strict';
// Password hashing with the platform's native PBKDF2 (Web Crypto). Format: pbkdf2$<iters>$<salt b64url>$<hash b64url>
const ITER = 100000; // Cloudflare Workers caps PBKDF2 at 100k iterations
const enc = new TextEncoder();
const b64 = (u8) => Buffer.from(u8).toString('base64url');
async function derive(pw, salt, iters) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iters }, key, 256));
}
async function hash(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return ['pbkdf2', ITER, b64(salt), b64(await derive(String(pw), salt, ITER))].join('$');
}
async function verify(pw, stored) {
  const p = String(stored || '').split('$');
  if (p.length !== 4 || p[0] !== 'pbkdf2') { await derive(String(pw), new Uint8Array(16), ITER); return false; }
  const iters = parseInt(p[1], 10);
  if (!(iters >= 1000 && iters <= 100000)) return false;
  const got = await derive(String(pw), new Uint8Array(Buffer.from(p[2], 'base64url')), iters);
  const want = Buffer.from(p[3], 'base64url');
  return want.length === got.length && require('crypto').timingSafeEqual(Buffer.from(got), want);
}
module.exports = { hash, verify };
