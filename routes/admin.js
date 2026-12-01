'use strict';
const fs = require('fs');
const path = require('path');
const { db, DATA_DIR, DB_FILE, setting, allSettings, setSetting, DEFAULTS, tx, audit } = require('../lib/db');
const S = require('../lib/security');
const { clean, toInt, toNum, money } = S;

const ICONS = ['gamepad', 'crosshair', 'diamond', 'target', 'gift', 'crown', 'coin', 'sword', 'bolt', 'star', 'shield', 'wallet'];
module.exports = function (app, { render, post, writeLimiter }) {
  const A = S.requireAdmin;
  const adminRender = (res, view, data = {}) => render(res, 'admin/' + view, { ...data, section: view.split('_')[0] });
  const get = (p, h) => app.get('/admin' + p, A, h);
  const act = (p, h) => post('/admin' + p, A, h);
  const nocache = (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };
  app.use('/admin', nocache);

  // ---- dashboard ----
  get('', (req, res) => {
    const one = (sql, ...a) => db.prepare(sql).get(...a);
    const done = one("SELECT COALESCE(SUM(total),0) rev, COALESCE(SUM(unit_cost*qty),0) cost, COUNT(*) n FROM orders WHERE status='completed'");
    const stats = {
      revenue: money(done.rev), cost: money(done.cost), profit: money(done.rev - done.cost), completed: done.n,
      margin: done.rev > 0 ? money((done.rev - done.cost) / done.rev * 100) : 0,
      pending: one("SELECT COUNT(*) n FROM orders WHERE status='pending'").n,
      processing: one("SELECT COUNT(*) n FROM orders WHERE status='processing'").n,
      users: one("SELECT COUNT(*) n FROM users").n,
      openTickets: one("SELECT COUNT(*) n FROM tickets WHERE status='open'").n,
      products: one("SELECT COUNT(*) n FROM products WHERE active=1").n,
    };
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d0 = new Date(Date.now() - i * 864e5); d0.setHours(0, 0, 0, 0);
      const r = one("SELECT COALESCE(SUM(total),0) rev FROM orders WHERE status='completed' AND updated_at>=? AND updated_at<?", d0.getTime(), d0.getTime() + 864e5);
      days.push({ label: d0.toISOString().slice(5, 10), rev: money(r.rev) });
    }
    const top = db.prepare("SELECT product_name_ar a, product_name_en e, SUM(qty) q, SUM(total) rev FROM orders WHERE status='completed' GROUP BY product_id ORDER BY q DESC LIMIT 5").all();
    const recent = db.prepare('SELECT o.*, u.email FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT 8').all();
    adminRender(res, 'dashboard', { stats, days, top, recent });
  });

  // ---- orders ----
  get('/orders', (req, res) => {
    const st = ['pending', 'processing', 'completed', 'rejected'].includes(req.query.status) ? req.query.status : '';
    const q = clean(req.query.q, 40);
    let sql = 'SELECT o.*, u.email FROM orders o JOIN users u ON u.id=o.user_id WHERE 1=1'; const a = [];
    if (st) { sql += ' AND o.status=?'; a.push(st); }
    if (q) { sql += " AND (o.code LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')"; const l = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'; a.push(l, l); }
    adminRender(res, 'orders', { orders: db.prepare(sql + ' ORDER BY o.id DESC LIMIT 200').all(...a), st, q });
  });
  get('/orders/:id(\\d+)', (req, res) => {
    const o = db.prepare('SELECT o.*, u.email, u.name uname, u.phone uphone FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=?').get(toInt(req.params.id));
    if (!o) return res.status(404).render('error', { code: 404, msg: 'Not found' });
    adminRender(res, 'order', { o, fields: JSON.parse(o.fields) });
  });
  act('/orders/:id(\\d+)', (req, res) => {
    const id = toInt(req.params.id), to = req.body.status, note = clean(req.body.admin_note, 500);
    if (!['processing', 'completed', 'rejected', 'pending'].includes(to)) return res.redirect('/admin/orders/' + id);
    tx(() => {
      const o = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
      if (!o || o.status === to || ['completed', 'rejected'].includes(o.status)) { db.prepare('UPDATE orders SET admin_note=?, updated_at=? WHERE id=?').run(note, Date.now(), id); return; }
      const now = Date.now();
      if (to === 'rejected') {
        if (o.points_used) db.prepare('UPDATE users SET points=points+? WHERE id=?').run(o.points_used, o.user_id);
        if (o.coupon_id) { db.prepare('UPDATE coupons SET used=MAX(used-1,0) WHERE id=?').run(o.coupon_id); db.prepare('DELETE FROM coupon_uses WHERE order_id=?').run(o.id); }
        db.prepare('UPDATE products SET stock=stock+? WHERE id=? AND stock>=0').run(o.qty, o.product_id);
      }
      let award = 0;
      if (to === 'completed' && !o.points_awarded) {
        award = Math.floor(o.total / 100 * Math.max(toNum(setting('points_earn_per_100'), 0), 0));
        if (award) db.prepare('UPDATE users SET points=points+? WHERE id=?').run(award, o.user_id);
      }
      db.prepare('UPDATE orders SET status=?, admin_note=?, points_awarded=?, updated_at=? WHERE id=?').run(to, note, award, now, id);
      audit(req.user.id, 'order_' + to, o.code, req.ip);
    });
    res.redirect('/admin/orders/' + id);
  });

  // ---- categories ----
  get('/categories', (req, res) => adminRender(res, 'categories', { cats: db.prepare('SELECT * FROM categories ORDER BY sort,id').all(), edit: req.query.edit ? db.prepare('SELECT * FROM categories WHERE id=?').get(toInt(req.query.edit)) : null }));
  act('/categories', (req, res) => {
    const b = req.body, id = toInt(b.id);
    const d = [clean(b.name_ar, 60), clean(b.name_en, 60), ICONS.includes(b.icon) ? b.icon : 'gamepad', ['purple','pink','blue','orange','green','red','cyan','gold'].includes(b.color) ? b.color : 'purple', toInt(b.sort), b.active ? 1 : 0];
    if (!d[0] || !d[1]) return res.redirect('/admin/categories');
    if (id) db.prepare('UPDATE categories SET name_ar=?,name_en=?,icon=?,color=?,sort=?,active=? WHERE id=?').run(...d, id);
    else db.prepare('INSERT INTO categories(name_ar,name_en,icon,color,sort,active) VALUES(?,?,?,?,?,?)').run(...d);
    audit(req.user.id, 'category_save', d[1], req.ip);
    res.redirect('/admin/categories');
  });
  act('/categories/:id(\\d+)/delete', (req, res) => {
    const id = toInt(req.params.id);
    if (!db.prepare('SELECT 1 FROM products WHERE category_id=?').get(id)) db.prepare('DELETE FROM categories WHERE id=?').run(id);
    res.redirect('/admin/categories');
  });

  // ---- products ----
  const BAD_FIELD = /pass|pwd|secret|otp|pin\b|باسورد|كلمة\s*(السر|المرور)|رمز/i;
  function parseFieldLines(txt) {
    const out = [];
    for (const line of String(txt || '').split('\n').slice(0, 8)) {
      const [key, ar, en, req] = line.split('|').map((s) => clean(s, 60));
      if (!key) continue;
      if (!/^[a-z][a-z0-9_]{0,29}$/.test(key)) return { err: 'Field key must be lowercase letters/numbers/_' };
      if (BAD_FIELD.test(key + ar + en)) return { err: 'Password/secret fields are not allowed (never collect game passwords)' };
      out.push({ key, label_ar: ar || key, label_en: en || key, required: req === '0' ? 0 : 1 });
    }
    return { out };
  }
  get('/products', (req, res) => adminRender(res, 'products', { products: db.prepare('SELECT p.*, c.name_en cat FROM products p JOIN categories c ON c.id=p.category_id ORDER BY p.category_id,p.sort,p.id').all() }));
  const prodForm = (req, res, p, err) => {
    const fields = p && p.fields ? JSON.parse(p.fields).map((f) => [f.key, f.label_ar, f.label_en, f.required ? 1 : 0].join('|')).join('\n') : 'player_id|معرف اللاعب|Player ID|1';
    adminRender(res, 'product_form', { p, err, fieldsTxt: fields, cats: db.prepare('SELECT * FROM categories ORDER BY sort,id').all() });
  };
  get('/products/new', (req, res) => prodForm(req, res, null, null));
  get('/products/:id(\\d+)', (req, res) => { const p = db.prepare('SELECT * FROM products WHERE id=?').get(toInt(req.params.id)); p ? prodForm(req, res, p, null) : res.redirect('/admin/products'); });
  act('/products', (req, res) => {
    const b = req.body, id = toInt(b.id);
    const cost = Math.max(money(toNum(b.cost)), 0);
    let price = money(toNum(b.price));
    if (!(price > 0) && toNum(b.margin) > 0) price = money(cost * (1 + toNum(b.margin) / 100));
    const pf = parseFieldLines(b.fields);
    const row = { category_id: toInt(b.category_id), name_ar: clean(b.name_ar, 100), name_en: clean(b.name_en, 100), desc_ar: clean(b.desc_ar, 500), desc_en: clean(b.desc_en, 500), price, cost, stock: Math.max(toInt(b.stock, -1), -1), fields: JSON.stringify(pf.out || []), delivery: b.delivery === 'account' ? 'account' : 'id', badge: clean(b.badge, 20), sort: toInt(b.sort), active: b.active ? 1 : 0 };
    const err = pf.err || (!row.name_ar || !row.name_en ? 'Names (AR+EN) required' : !(price > 0) ? 'Price must be above 0' : !db.prepare('SELECT 1 FROM categories WHERE id=?').get(row.category_id) ? 'Choose a category' : null);
    if (err) return prodForm(req, res, { ...row, id, fields: row.fields }, err);
    const v = Object.values(row);
    if (id) db.prepare('UPDATE products SET category_id=?,name_ar=?,name_en=?,desc_ar=?,desc_en=?,price=?,cost=?,stock=?,fields=?,delivery=?,badge=?,sort=?,active=? WHERE id=?').run(...v, id);
    else db.prepare('INSERT INTO products(category_id,name_ar,name_en,desc_ar,desc_en,price,cost,stock,fields,delivery,badge,sort,active) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...v);
    audit(req.user.id, 'product_save', row.name_en + ' ' + price, req.ip);
    res.redirect('/admin/products');
  });
  act('/products/:id(\\d+)/delete', (req, res) => {
    const id = toInt(req.params.id);
    if (db.prepare('SELECT 1 FROM orders WHERE product_id=?').get(id)) db.prepare('UPDATE products SET active=0 WHERE id=?').run(id);
    else db.prepare('DELETE FROM products WHERE id=?').run(id);
    res.redirect('/admin/products');
  });

  // ---- coupons ----
  get('/coupons', (req, res) => adminRender(res, 'coupons', { coupons: db.prepare('SELECT * FROM coupons ORDER BY id DESC').all(), err: req.query.err }));
  act('/coupons', (req, res) => {
    const b = req.body, code = clean(b.code, 40).toUpperCase().replace(/[^A-Z0-9_\-]/g, '');
    const type = b.type === 'fixed' ? 'fixed' : 'percent', value = toNum(b.value);
    if (!code || !(value > 0) || (type === 'percent' && value > 100)) return res.redirect('/admin/coupons?err=1');
    const exp = b.expires ? Date.parse(b.expires + 'T23:59:59+02:00') || 0 : 0;
    try {
      db.prepare('INSERT INTO coupons(code,type,value,min_total,max_uses,per_user_once,expires_at,active) VALUES(?,?,?,?,?,?,?,1)').run(code, type, value, Math.max(toNum(b.min_total), 0), Math.max(toInt(b.max_uses), 0), b.per_user_once ? 1 : 0, exp);
    } catch { return res.redirect('/admin/coupons?err=1'); }
    res.redirect('/admin/coupons');
  });
  act('/coupons/:id(\\d+)/toggle', (req, res) => { db.prepare('UPDATE coupons SET active=1-active WHERE id=?').run(toInt(req.params.id)); res.redirect('/admin/coupons'); });
  act('/coupons/:id(\\d+)/delete', (req, res) => { db.prepare('DELETE FROM coupons WHERE id=?').run(toInt(req.params.id)); res.redirect('/admin/coupons'); });

  // ---- tickets ----
  get('/tickets', (req, res) => adminRender(res, 'tickets', { tickets: db.prepare('SELECT t.*, u.email FROM tickets t JOIN users u ON u.id=t.user_id ORDER BY (t.status=\'open\') DESC, t.updated_at DESC LIMIT 200').all() }));
  get('/tickets/:id(\\d+)', (req, res) => {
    const t = db.prepare('SELECT t.*, u.email FROM tickets t JOIN users u ON u.id=t.user_id WHERE t.id=?').get(toInt(req.params.id));
    if (!t) return res.redirect('/admin/tickets');
    adminRender(res, 'ticket', { tk: t, msgs: db.prepare('SELECT * FROM ticket_messages WHERE ticket_id=? ORDER BY id').all(t.id) });
  });
  act('/tickets/:id(\\d+)', (req, res) => {
    const id = toInt(req.params.id), body = clean(req.body.message, 2000), now = Date.now();
    if (body) { db.prepare('INSERT INTO ticket_messages(ticket_id,user_id,is_admin,body,created_at) VALUES(?,?,1,?,?)').run(id, req.user.id, body, now); }
    const st = req.body.close ? 'closed' : req.body.reopen ? 'open' : null;
    if (st) db.prepare('UPDATE tickets SET status=? WHERE id=?').run(st, id);
    db.prepare('UPDATE tickets SET updated_at=? WHERE id=?').run(now, id);
    res.redirect('/admin/tickets/' + id);
  });

  // ---- users ----
  get('/users', (req, res) => {
    const q = clean(req.query.q, 60); const l = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
    adminRender(res, 'users', { users: db.prepare("SELECT u.*, (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id) orders FROM users u WHERE (? = '' OR email LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\') ORDER BY id DESC LIMIT 200").all(q, l, l), q });
  });
  act('/users/:id(\\d+)', (req, res) => {
    const id = toInt(req.params.id), u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    if (u && u.id !== req.user.id && u.role !== 'admin') {
      if (req.body.action === 'ban') { db.prepare('UPDATE users SET banned=1 WHERE id=?').run(id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(id); }
      if (req.body.action === 'unban') db.prepare('UPDATE users SET banned=0 WHERE id=?').run(id);
    }
    if (u && req.body.action === 'points') { db.prepare('UPDATE users SET points=MAX(points+?,0) WHERE id=?').run(Math.max(Math.min(toInt(req.body.delta), 100000), -100000), id); audit(req.user.id, 'points_adjust', id + ':' + req.body.delta, req.ip); }
    res.redirect('/admin/users');
  });

  // ---- settings ----
  get('/settings', (req, res) => adminRender(res, 'settings', { s: allSettings(), saved: req.query.saved }));
  act('/settings', (req, res) => {
    const b = req.body, f = (k, max = 200) => setSetting(k, clean(b[k], max));
    ['site_name', 'maintenance_msg_ar', 'maintenance_msg_en', 'announcement_ar', 'announcement_en'].forEach((k) => f(k));
    if (!clean(b.site_name, 40)) setSetting('site_name', 'Joker');
    setSetting('maintenance', b.maintenance ? '1' : '0');
    setSetting('registration_open', b.registration_open ? '1' : '0');
    setSetting('pay_vodafone', clean(b.pay_vodafone, 20).replace(/[^0-9+]/g, ''));
    setSetting('pay_instapay', clean(b.pay_instapay, 60).replace(/[^0-9A-Za-z@._\-]/g, ''));
    setSetting('whatsapp', clean(b.whatsapp, 20).replace(/\D/g, ''));
    setSetting('points_earn_per_100', Math.max(toNum(b.points_earn_per_100), 0));
    setSetting('points_value_per_100', Math.max(toNum(b.points_value_per_100), 0));
    setSetting('points_max_pct', Math.min(Math.max(toNum(b.points_max_pct), 0), 90));
    setSetting('points_min_redeem', Math.max(toInt(b.points_min_redeem), 1));
    audit(req.user.id, 'settings_save', '', req.ip);
    res.redirect('/admin/settings?saved=1');
  });

  // ---- database ----
  const dirSize = (d) => { try { return fs.readdirSync(d).reduce((a, f) => a + fs.statSync(path.join(d, f)).size, 0); } catch { return 0; } };
  const fsize = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
  get('/database', (req, res) => {
    const tables = ['users', 'sessions', 'categories', 'products', 'orders', 'coupons', 'coupon_uses', 'tickets', 'ticket_messages', 'audit_log'].map((t) => ({ t, n: db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n }));
    const dbBytes = fsize(DB_FILE) + fsize(DB_FILE + '-wal') + fsize(DB_FILE + '-shm');
    const proofBytes = dirSize(path.join(DATA_DIR, 'proofs'));
    const quota = toNum(process.env.STORAGE_QUOTA_MB, 512) * 1048576;
    adminRender(res, 'database', { tables, dbBytes, proofBytes, quota, done: req.query.done, proofCount: fs.readdirSync(path.join(DATA_DIR, 'proofs')).length });
  });
  act('/database/vacuum', (req, res) => { db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM;'); audit(req.user.id, 'db_vacuum', '', req.ip); res.redirect('/admin/database?done=vacuum'); });
  act('/database/cleanup', (req, res) => {
    const days = Math.min(Math.max(toInt(req.body.days, 30), 1), 3650), cut = Date.now() - days * 864e5;
    db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
    db.prepare('DELETE FROM audit_log WHERE ts<?').run(cut);
    db.prepare("DELETE FROM tickets WHERE status='closed' AND updated_at<?").run(cut);
    audit(req.user.id, 'db_cleanup', String(days), req.ip);
    res.redirect('/admin/database?done=cleanup');
  });
  act('/database/purge-proofs', (req, res) => {
    // delete screenshots of finished orders older than N days (keeps order rows)
    const days = Math.min(Math.max(toInt(req.body.days, 60), 7), 3650), cut = Date.now() - days * 864e5;
    const rows = db.prepare("SELECT id, proof_file FROM orders WHERE status IN ('completed','rejected') AND updated_at<? AND proof_file<>'purged'").all(cut);
    for (const r of rows) { try { fs.unlinkSync(path.join(DATA_DIR, 'proofs', path.basename(r.proof_file))); } catch {} require('../lib/persist').delFile(path.basename(r.proof_file)); db.prepare("UPDATE orders SET proof_file='purged' WHERE id=?").run(r.id); }
    audit(req.user.id, 'proof_purge', String(rows.length), req.ip);
    res.redirect('/admin/database?done=purge');
  });
  act('/database/backup', (req, res) => {
    const tmp = path.join(require('os').tmpdir(), 'joker-backup-' + Date.now() + '.db');
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    audit(req.user.id, 'db_backup', '', req.ip);
    res.download(tmp, 'joker-backup.db', () => { try { fs.unlinkSync(tmp); } catch {} });
  });
  get('/audit', (req, res) => adminRender(res, 'audit', { rows: db.prepare('SELECT a.*, u.email FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 200').all() }));
};
