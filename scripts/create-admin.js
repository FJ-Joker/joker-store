'use strict';
// usage: ADMIN_EMAIL=you@example.com node scripts/create-admin.js   (prints a random password once; or set ADMIN_PASSWORD)
const bcrypt = require('bcryptjs'); const crypto = require('crypto');
const { db } = require('../lib/db');
const email = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
if (!email) { console.error('ADMIN_EMAIL required'); process.exit(1); }
const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(15).toString('base64url');
if (pw.length < 12) { console.error('password too short'); process.exit(1); }
const h = bcrypt.hashSync(pw, 12);
const u = db.prepare('SELECT id FROM users WHERE email=?').get(email);
if (u) db.prepare("UPDATE users SET pass_hash=?, role='admin', banned=0, failed_logins=0, locked_until=0 WHERE id=?").run(h, u.id);
else db.prepare("INSERT INTO users(email,name,pass_hash,role,created_at) VALUES(?,?,?,'admin',?)").run(email, 'Admin', h, Date.now());
if (!process.env.ADMIN_PASSWORD) console.log('ADMIN_PASSWORD=' + pw);
console.log('admin ready:', email);
