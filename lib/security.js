'use strict';
const crypto = require('crypto');
const { P } = require('./db');

const IS_PROD = process.env.NODE_ENV === 'production' || !!process.env.NETLIFY || !!process.env.AWS_LAMBDA_FUNCTION_NAME;
const COOKIE = IS_PROD ? '__Host-sid' : 'sid';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const rnd = (n = 32) => crypto.randomBytes(n).toString('base64url');

function parseCookies(h) {
  const o = {};
  for (const p of String(h || '').split(';')) {
    const i = p.indexOf('=');
    if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  }
  return o;
}

const TTL_USER = 7 * 864e5, TTL_ADMIN = 4 * 36e5, TTL_GUEST = 864e5;
const SECRET = () => { const k = process.env.SESSION_SECRET; if (!k || k.length < 32) { if (IS_PROD) throw new Error('SESSION_SECRET (32+ chars) is required'); return 'dev-only-secret-dev-only-secret-0000'; } return k; };
const mac = (b) => crypto.createHmac('sha256', SECRET()).update(b).digest('base64url');
// Stateless signed session cookie: {u: userId|0, c: csrf, v: user session version, e: expiry}
function sign(o) { const b = Buffer.from(JSON.stringify(o)).toString('base64url'); return b + '.' + mac(b); }
function verify(tok) {
  if (!tok || tok.length > 400) return null;
  const i = tok.indexOf('.'); if (i < 1) return null;
  const b = tok.slice(0, i), m = tok.slice(i + 1), want = mac(b);
  if (m.length !== want.length || !crypto.timingSafeEqual(Buffer.from(m), Buffer.from(want))) return null;
  try { const o = JSON.parse(Buffer.from(b, 'base64url').toString()); return o && o.e > Date.now() ? o : null; } catch { return null; }
}
function createSession(res, userId, role, ver) {
  const ttl = !userId ? TTL_GUEST : role === 'admin' ? TTL_ADMIN : TTL_USER;
  const s = { u: userId || 0, c: rnd(24), v: ver || 0, e: Date.now() + ttl };
  res.cookie(COOKIE, sign(s), { httpOnly: true, secure: IS_PROD, sameSite: 'lax', path: '/', maxAge: ttl });
  return { user_id: s.u, csrf: s.c, ver: s.v };
}
const destroySession = () => {};

async function loadSession(req, res, next) {
  try {
    const o = verify(parseCookies(req.headers.cookie)[COOKIE]);
    let s = o ? { user_id: o.u || null, csrf: o.c, ver: o.v } : null;
    req.user = null;
    if (s && s.user_id) {
      const u = await P('SELECT id,email,name,phone,role,points,banned,sess_ver FROM users WHERE id=?').get(s.user_id);
      if (u && !u.banned && u.sess_ver === s.ver) req.user = u; else s = null;
    }
    if (!s) s = createSession(res, null);
    req.session = s;
    next();
  } catch (e) { next(e); }
}
// revoke all sessions of a user (password change, ban, admin logout)
const revokeSessions = (userId) => P('UPDATE users SET sess_ver=sess_ver+1 WHERE id=?').run(userId);

function csrfCheck(req, res, next) {
  const tok = (req.body && req.body._csrf) || req.headers['x-csrf-token'] || '';
  const a = Buffer.from(String(tok)), b = Buffer.from(req.session.csrf);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(403).render('error', { code: 403, msg: 'Invalid or expired form token. Reload the page and try again.' });
  const origin = req.headers.origin;
  if (origin && origin !== 'null') {
    try { if (new URL(origin).host !== req.headers.host) return res.status(403).render('error', { code: 403, msg: 'Bad origin' }); } catch { return res.status(403).render('error', { code: 403, msg: 'Bad origin' }); }
  }
  next();
}
const requireAuth = (req, res, next) => req.user ? next() : res.redirect('/login?next=' + encodeURIComponent(req.originalUrl.split('?')[0]));
const requireAdmin = (req, res, next) => (req.user && req.user.role === 'admin') ? next() : res.status(404).render('error', { code: 404, msg: 'Not found' });

// image validation by magic bytes (never trust client mime or filename)
function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.slice(1, 4).toString() === 'PNG' && buf.slice(4, 8).toString('hex') === '0d0a1a0a') return { ext: 'png', mime: 'image/png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max);
const toInt = (v, d = 0) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
const toNum = (v, d = 0) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : d; };
const money = (n) => (Math.round((Number(n) + Number.EPSILON) * 100) / 100);
const validEmail = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e) && e.length <= 254;

module.exports = { loadSession, createSession, destroySession, revokeSessions, sign, verify, csrfCheck, requireAuth, requireAdmin, sniffImage, clean, toInt, toNum, money, validEmail, sha, rnd, IS_PROD, COOKIE };
