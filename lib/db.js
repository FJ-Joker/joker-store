'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA_DIR, 'proofs'), { recursive: true });
const DB_FILE = path.join(DATA_DIR, 'joker.db');
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, phone TEXT DEFAULT '',
  pass_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', points INTEGER NOT NULL DEFAULT 0,
  banned INTEGER NOT NULL DEFAULT 0, failed_logins INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY, user_id INTEGER, csrf TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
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
`);

const DEFAULTS = {
  site_name: 'Joker', maintenance: '0', maintenance_msg_ar: 'الموقع تحت الصيانة، نعود قريباً', maintenance_msg_en: 'We are under maintenance, back soon',
  pay_vodafone: '', pay_instapay: '', whatsapp: '', announcement_ar: '', announcement_en: '',
  points_earn_per_100: '10',      // points earned per 100 EGP paid
  points_value_per_100: '5',      // EGP discount per 100 points
  points_max_pct: '50',           // max % of subtotal payable with points
  points_min_redeem: '100', currency: 'EGP', registration_open: '1',
};
const getS = db.prepare('SELECT value FROM settings WHERE key=?');
const setS = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
function setting(k) { const r = getS.get(k); return r ? r.value : (DEFAULTS[k] ?? ''); }
function allSettings() { const o = { ...DEFAULTS }; for (const r of db.prepare('SELECT * FROM settings').all()) o[r.key] = r.value; return o; }
function setSetting(k, v) { if (!(k in DEFAULTS)) return; setS.run(k, String(v)); }

function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
}
function audit(userId, action, detail, ip) {
  db.prepare('INSERT INTO audit_log(user_id,action,detail,ip,ts) VALUES(?,?,?,?,?)').run(userId || null, action, String(detail || '').slice(0, 500), ip || '', Date.now());
}
module.exports = { db, DATA_DIR, DB_FILE, setting, allSettings, setSetting, DEFAULTS, tx, audit };
