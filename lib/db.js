'use strict';
// Async data layer on Turso (SQL over HTTP). API mirrors the old sync one: P(sql).get/all/run(...args)
const { AsyncLocalStorage } = require('async_hooks');
const turso = require('./turso');
const als = new AsyncLocalStorage();

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, phone TEXT DEFAULT '',
  pass_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', points INTEGER NOT NULL DEFAULT 0,
  banned INTEGER NOT NULL DEFAULT 0, failed_logins INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
  sess_ver INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS categories(
  id INTEGER PRIMARY KEY, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, icon TEXT DEFAULT 'gamepad',
  color TEXT DEFAULT 'purple', sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL, name_ar TEXT NOT NULL, name_en TEXT NOT NULL,
  desc_ar TEXT DEFAULT '', desc_en TEXT DEFAULT '', price REAL NOT NULL, cost REAL NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT -1, fields TEXT NOT NULL DEFAULT '[]', delivery TEXT NOT NULL DEFAULT 'id',
  badge TEXT DEFAULT '', sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
  FOREIGN KEY(category_id) REFERENCES categories(id));
CREATE TABLE IF NOT EXISTS coupons(
  id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, type TEXT NOT NULL, value REAL NOT NULL,
  min_total REAL DEFAULT 0, max_uses INTEGER DEFAULT 0, used INTEGER DEFAULT 0, per_user_once INTEGER DEFAULT 1,
  expires_at INTEGER DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, user_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
  product_name_ar TEXT, product_name_en TEXT, delivery TEXT, qty INTEGER NOT NULL, unit_price REAL NOT NULL, unit_cost REAL NOT NULL,
  subtotal REAL NOT NULL, coupon_id INTEGER, coupon_code TEXT, discount REAL NOT NULL DEFAULT 0,
  points_used INTEGER NOT NULL DEFAULT 0, points_discount REAL NOT NULL DEFAULT 0, total REAL NOT NULL,
  fields TEXT NOT NULL DEFAULT '{}', pay_method TEXT NOT NULL, sender_number TEXT NOT NULL,
  proof_file TEXT NOT NULL, proof_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT DEFAULT '', points_awarded INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(product_id) REFERENCES products(id));
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_proof ON orders(proof_hash);
CREATE TABLE IF NOT EXISTS coupon_uses(coupon_id INTEGER, user_id INTEGER, order_id INTEGER);
CREATE TABLE IF NOT EXISTS tickets(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, order_id INTEGER, subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS ticket_messages(
  id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL, user_id INTEGER NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL, created_at INTEGER NOT NULL, FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT, detail TEXT, ip TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS rl(k TEXT PRIMARY KEY, c INTEGER NOT NULL, exp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS proof_chunks(name TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(name, idx));
`.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);

const DEFAULTS = {
  site_name: 'Joker', maintenance: '0', maintenance_msg_ar: 'الموقع تحت الصيانة، نعود قريباً', maintenance_msg_en: 'We are under maintenance, back soon',
  pay_vodafone: '', pay_instapay: '', whatsapp: '', announcement_ar: '', announcement_en: '',
  points_earn_per_100: '10', points_value_per_100: '5', points_max_pct: '50', points_min_redeem: '100', currency: 'EGP', registration_open: '1',
};

async function run(sql, args) { const c = als.getStore(); return turso.exec(sql, args, c || null); }
function P(sql) {
  return {
    get: async (...a) => (await run(sql, a.flat())).rows[0],
    all: async (...a) => (await run(sql, a.flat())).rows,
    run: async (...a) => { const r = await run(sql, a.flat()); return { changes: r.changes, lastInsertRowid: r.lastId }; },
  };
}
async function tx(fn) {
  if (als.getStore()) return fn(); // already inside
  const conn = await turso.begin();
  try { const r = await als.run(conn, fn); await turso.end(conn, true); return r; } catch (e) { await turso.end(conn, false); throw e; }
}
async function audit(userId, action, detail, ip) {
  try { await P('INSERT INTO audit_log(user_id,action,detail,ip,ts) VALUES(?,?,?,?,?)').run(userId || null, action, String(detail || '').slice(0, 500), ip || '', Date.now()); } catch (e) { console.error('audit failed', e.message); }
}

// settings cache (per warm instance, refreshed every few seconds; local writes update it immediately)
let cache = { ...DEFAULTS }, cacheAt = 0;
const setting = (k) => (k in cache ? cache[k] : (DEFAULTS[k] ?? ''));
async function loadSettings(force) {
  if (!force && Date.now() - cacheAt < 8000) return cache;
  const o = { ...DEFAULTS };
  for (const r of await P('SELECT key,value FROM settings').all()) o[r.key] = r.value;
  cache = o; cacheAt = Date.now(); return o;
}
const allSettings = () => loadSettings(true);
async function setSetting(k, v) {
  if (!(k in DEFAULTS)) return;
  await P('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
  cache[k] = String(v);
}

async function saveSettings(obj) {
  const ks = Object.keys(obj).filter((k) => k in DEFAULTS);
  if (!ks.length) return;
  await require('./turso').batch(ks.map((k) => ({ sql: 'INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', args: [k, String(obj[k])] })));
  for (const k of ks) cache[k] = String(obj[k]);
}

let ready = null;
function init() {
  if (!ready) ready = (async () => {
    await turso.batch(SCHEMA.map((sql) => ({ sql })));
    // migration for databases created before stateless sessions
    try { await P('ALTER TABLE users ADD COLUMN sess_ver INTEGER NOT NULL DEFAULT 0').run(); } catch {}
    await require('../scripts/seed.js')();
    const pw_ = require('./passwords');
    if (!(await P("SELECT 1 x FROM users WHERE role='admin'").get()) && process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
      if (process.env.ADMIN_PASSWORD.length >= 12) {
        await P("INSERT INTO users(email,name,pass_hash,role,created_at) VALUES(?,?,?,'admin',?) ON CONFLICT(email) DO UPDATE SET role='admin', pass_hash=excluded.pass_hash").run(process.env.ADMIN_EMAIL.toLowerCase().trim(), 'Admin', await pw_.hash(process.env.ADMIN_PASSWORD), Date.now());
        await audit(null, 'admin_bootstrap', process.env.ADMIN_EMAIL, '');
        console.log('[boot] admin account created');
      } else console.error('[boot] ADMIN_PASSWORD must be at least 12 characters');
    }
    if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length >= 12) {
      const a = await P("SELECT id,pass_hash FROM users WHERE role='admin' AND email=?").get(process.env.ADMIN_EMAIL.toLowerCase().trim());
      if (a && !String(a.pass_hash).startsWith('pbkdf2$')) await P('UPDATE users SET pass_hash=?, sess_ver=sess_ver+1 WHERE id=?').run(await pw_.hash(process.env.ADMIN_PASSWORD), a.id);
    }
    await loadSettings(true);
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
const resetInit = () => { ready = null; };
module.exports = { resetInit, P, tx, audit, setting, loadSettings, allSettings, setSetting, saveSettings, DEFAULTS, init };
