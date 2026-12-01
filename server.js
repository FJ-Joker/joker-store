'use strict';
const express = require('express');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const { P, setting, loadSettings, tx, audit, init, resetInit } = require('./lib/db');
const { limiter } = require('./lib/ratelimit');
const files = require('./lib/files');
const S = require('./lib/security');
const { make: makeT } = require('./lib/i18n');
const { clean, toInt, toNum, money, validEmail } = S;

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
app.engine('ejs', require('ejs').__express); // explicit so the bundler includes it
app.set('view engine', 'ejs');
app.set('views', require('fs').existsSync(path.join(__dirname, 'views')) ? path.join(__dirname, 'views') : path.join(process.env.LAMBDA_TASK_ROOT || process.cwd(), 'views'));
// make async handlers safe (Express 4 does not catch rejected promises)
const aw = (f) => (typeof f === 'function' && f.length < 4 ? (req, res, next) => Promise.resolve(f(req, res, next)).catch(next) : f);
for (const m of ['get', 'post']) { const o = app[m].bind(app); app[m] = (p, ...h) => (h.length ? o(p, ...h.map(aw)) : o(p)); }
app.use((req, res, next) => { req.cip = String(req.headers['x-nf-client-connection-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '').slice(0, 64); next(); });

app.use(helmet({
  contentSecurityPolicy: { useDefaults: false, directives: {
    defaultSrc: ["'none'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'"],
    connectSrc: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"], baseUri: ["'none'"], objectSrc: ["'none'"],
    ...(S.IS_PROD ? { upgradeInsecureRequests: [] } : {}) } },
  hsts: S.IS_PROD ? { maxAge: 31536000, includeSubDomains: true } : false,
  referrerPolicy: { policy: 'same-origin' }, crossOriginEmbedderPolicy: false,
}));
app.use((req, res, next) => { res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()'); next(); });
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d', index: false, dotfiles: 'ignore' }));
app.use(express.urlencoded({ extended: false, limit: '20kb', parameterLimit: 100 }));
app.get('/healthz', async (req, res) => res.type('text').send('ok'));
app.use(async (req, res, next) => { try { try { await init(); req.st = await loadSettings(); } catch (e) { if (!/no such (table|column)/.test(e.message)) throw e; resetInit(); await init(); req.st = await loadSettings(true); } next(); } catch (e) { console.error('db unavailable', e.message); res.status(503).type('text').send('Service temporarily unavailable, please retry in a moment.'); } });
app.use(S.loadSession);

// language + locals
app.use((req, res, next) => {
  const m = /(?:^|;\s*)lang=(ar|en)/.exec(req.headers.cookie || '');
  const lang = m ? m[1] : 'ar';
  const st = req.st;
  req.lang = lang;
  Object.assign(res.locals, {
    lang, dir: lang === 'ar' ? 'rtl' : 'ltr', t: makeT(lang), user: req.user, csrf: req.session.csrf, site: st, path: req.path,
    L: (ar, en) => (lang === 'ar' ? ar : en), pick: (o, k) => (lang === 'ar' ? o[k + '_ar'] : o[k + '_en']) || o[k + '_ar'] || o[k + '_en'] || '',
    fmt: (n) => { const v = money(n); return Number.isInteger(v) ? String(v) : v.toFixed(2); },
    fdate: (ts) => new Date(ts).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }),
    ico: (n, c = '') => `<svg class="ico ${c}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><use href="#i-${/^[a-z-]{1,20}$/.test(n) ? n : 'gamepad'}"/></svg>`,
    flash: null,
  });
  next();
});
app.get('/lang/:l', async (req, res) => {
  const l = req.params.l === 'en' ? 'en' : 'ar';
  res.cookie('lang', l, { maxAge: 365 * 864e5, sameSite: 'lax', secure: S.IS_PROD, path: '/' });
  const back = req.get('referer');
  let dest = '/';
  try { if (back) { const u = new URL(back); if (u.host === req.headers.host) dest = u.pathname + u.search; } } catch {}
  res.redirect(dest);
});

// maintenance
app.use((req, res, next) => {
  if (setting('maintenance') === '1' && !(req.user && req.user.role === 'admin') && !/^\/(login|logout|lang)/.test(req.path)) {
    return res.status(503).render('maintenance');
  }
  next();
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1, fields: 20, fieldSize: 2000 } });
const authLimiter = limiter({ name: 'auth', windowMs: 15 * 60e3, limit: 20, handler: (req, res) => res.status(429).render('error', { code: 429, msg: 'Too many attempts. Try again later.' }) });
const writeLimiter = limiter({ name: 'write', windowMs: 60 * 60e3, limit: 30, handler: (req, res) => res.status(429).render('error', { code: 429, msg: 'Too many requests. Try again later.' }) });
const post = (p, ...h) => app.post(p, ...h.slice(0, -1), S.csrfCheck, h[h.length - 1]);
const render = (res, view, data = {}) => res.render(view, data);
const dummyHash = bcrypt.hashSync('dummy-password-for-timing', 12);

// ---------- public pages ----------
app.get('/', async (req, res) => {
  const [cats, feat] = await Promise.all([P('SELECT * FROM categories WHERE active=1 ORDER BY sort,id').all(), P('SELECT p.*, c.icon, c.color, c.name_ar cat_ar, c.name_en cat_en FROM products p JOIN categories c ON c.id=p.category_id WHERE p.active=1 AND c.active=1 ORDER BY p.sort,p.id LIMIT 8').all()]);
  render(res, 'home', { cats, feat });
});
app.get('/shop', async (req, res) => {
  const cats = await P('SELECT * FROM categories WHERE active=1 ORDER BY sort,id').all();
  const c = toInt(req.query.c, 0), q = clean(req.query.q, 60);
  let sql = 'SELECT p.*, c.icon, c.color, c.name_ar cat_ar, c.name_en cat_en FROM products p JOIN categories c ON c.id=p.category_id WHERE p.active=1 AND c.active=1';
  const args = [];
  if (c) { sql += ' AND p.category_id=?'; args.push(c); }
  if (q) { sql += " AND (p.name_ar LIKE ? ESCAPE '\\' OR p.name_en LIKE ? ESCAPE '\\')"; const l = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'; args.push(l, l); }
  sql += ' ORDER BY p.sort,p.id';
  render(res, 'shop', { cats, products: await P(sql).all(...args), c, q });
});
const getProduct = (id) => P('SELECT p.*, c.icon, c.color, c.name_ar cat_ar, c.name_en cat_en FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=? AND p.active=1 AND c.active=1').get(id);
app.get('/p/:id(\\d+)', async (req, res) => {
  const p = await getProduct(toInt(req.params.id));
  if (!p) return res.status(404).render('error', { code: 404, msg: 'Not found' });
  render(res, 'product', { p, fields: JSON.parse(p.fields) });
});

// ---------- auth ----------
app.get('/register', async (req, res) => req.user ? res.redirect('/account') : render(res, 'register', { err: null, v: {} }));
post('/register', authLimiter, async (req, res) => {
  const v = { name: clean(req.body.name, 60), email: clean(req.body.email, 254).toLowerCase(), phone: clean(req.body.phone, 20) };
  const pw = String(req.body.password || ''), pw2 = String(req.body.password2 || '');
  const fail = (m) => res.status(400).render('register', { err: m, v });
  if (setting('registration_open') !== '1') return fail(req.lang === 'ar' ? 'التسجيل مغلق حالياً' : 'Registration is closed');
  if (v.name.length < 2) return fail(req.lang === 'ar' ? 'اكتب اسمك' : 'Enter your name');
  if (!validEmail(v.email)) return fail(req.lang === 'ar' ? 'بريد غير صالح' : 'Invalid email');
  if (v.phone && !/^\+?[0-9]{8,15}$/.test(v.phone)) return fail(req.lang === 'ar' ? 'رقم موبايل غير صالح' : 'Invalid phone');
  if (pw.length < 8 || Buffer.byteLength(pw) > 72) return fail(req.lang === 'ar' ? 'كلمة المرور 8 حروف على الأقل (حتى 72)' : 'Password must be 8-72 characters');
  if (!/[a-zA-Z\u0600-\u06ff]/.test(pw) || !/[0-9]/.test(pw)) return fail(req.lang === 'ar' ? 'كلمة المرور لازم فيها حروف وأرقام' : 'Password needs letters and numbers');
  if (pw !== pw2) return fail(req.lang === 'ar' ? 'كلمتا المرور غير متطابقتين' : 'Passwords do not match');
  if (await P('SELECT 1 FROM users WHERE email=?').get(v.email)) return fail(req.lang === 'ar' ? 'البريد مستخدم بالفعل' : 'Email already registered');
  const r = await P('INSERT INTO users(email,name,phone,pass_hash,created_at) VALUES(?,?,?,?,?)').run(v.email, v.name, v.phone, bcrypt.hashSync(pw, 12), Date.now());
  S.createSession(res, Number(r.lastInsertRowid), 'user', 0);
  audit(Number(r.lastInsertRowid), 'register', v.email, req.cip);
  res.redirect('/account');
});
app.get('/login', async (req, res) => req.user ? res.redirect('/account') : render(res, 'login', { err: null, next: safeNext(req.query.next), email: '' }));
const safeNext = (n) => (typeof n === 'string' && /^\/[a-zA-Z0-9\/_\-]*$/.test(n) && !n.startsWith('//')) ? n : '/account';
post('/login', authLimiter, async (req, res) => {
  const email = clean(req.body.email, 254).toLowerCase(), pw = String(req.body.password || '').slice(0, 200);
  const next = safeNext(req.body.next);
  const bad = () => res.status(401).render('login', { err: req.lang === 'ar' ? 'بيانات الدخول غير صحيحة' : 'Invalid credentials', next, email });
  const u = await P('SELECT * FROM users WHERE email=?').get(email);
  if (!u) { bcrypt.compareSync(pw, dummyHash); return bad(); }
  if (u.locked_until > Date.now()) return res.status(429).render('login', { err: req.lang === 'ar' ? 'الحساب مقفول مؤقتاً، حاول بعد شوية' : 'Account temporarily locked, try again later', next, email });
  if (!bcrypt.compareSync(pw, u.pass_hash)) {
    const f = u.failed_logins + 1;
    await P('UPDATE users SET failed_logins=?, locked_until=? WHERE id=?').run(f >= 5 ? 0 : f, f >= 5 ? Date.now() + 15 * 60e3 : 0, u.id);
    audit(u.id, 'login_fail', '', req.cip);
    return bad();
  }
  if (u.banned) return bad();
  await P('UPDATE users SET failed_logins=0, locked_until=0 WHERE id=?').run(u.id);
  S.createSession(res, u.id, u.role, u.sess_ver);
  audit(u.id, 'login', '', req.cip);
  res.redirect(u.role === 'admin' && next === '/account' ? '/admin' : next);
});
post('/logout', async (req, res) => { if (req.user && req.user.role === 'admin') await S.revokeSessions(req.user.id); S.createSession(res, null); res.redirect('/'); });

// ---------- account ----------
app.get('/account', S.requireAuth, async (req, res) => {
  const orders = await P('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 100').all(req.user.id);
  render(res, 'account', { orders });
});
post('/account/password', S.requireAuth, authLimiter, async (req, res) => {
  const u = await P('SELECT * FROM users WHERE id=?').get(req.user.id);
  const cur = String(req.body.current || ''), pw = String(req.body.password || '');
  if (!bcrypt.compareSync(cur, u.pass_hash) || pw.length < 8 || Buffer.byteLength(pw) > 72 || !/[0-9]/.test(pw) || !/[a-zA-Z\u0600-\u06ff]/.test(pw)) return res.redirect('/account?pw=bad');
  await P('UPDATE users SET pass_hash=? WHERE id=?').run(bcrypt.hashSync(pw, 12), u.id);
  await S.revokeSessions(u.id);
  S.createSession(res, u.id, u.role, u.sess_ver + 1);
  audit(u.id, 'password_change', '', req.cip);
  res.redirect('/account?pw=ok');
});
app.get('/order/:code', S.requireAuth, async (req, res) => {
  const o = await P('SELECT * FROM orders WHERE code=? AND user_id=?').get(clean(req.params.code, 20), req.user.id);
  if (!o) return res.status(404).render('error', { code: 404, msg: 'Not found' });
  render(res, 'order', { o, fields: JSON.parse(o.fields), wa: waLink(o) });
});
function waLink(o) {
  const n = String(setting('whatsapp')).replace(/\D/g, '');
  if (!n) return '';
  const msg = `Order ${o.code}`;
  return `https://wa.me/${n}?text=${encodeURIComponent(msg)}`;
}
app.get('/proof/:id(\\d+)', S.requireAuth, async (req, res) => {
  const o = await P('SELECT proof_file,user_id FROM orders WHERE id=?').get(toInt(req.params.id));
  if (!o || (o.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).end();
  const ext = path.extname(o.proof_file).slice(1);
  const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[ext];
  if (!mime) return res.status(404).end();
  const b = await files.getProof(path.basename(o.proof_file));
  if (!b) return res.status(404).end();
  res.set({ 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  res.send(b);
});

// ---------- checkout ----------
async function calcOrder(user, p, body) {
  const qty = Math.min(Math.max(toInt(body.qty, 1), 1), 10);
  const subtotal = money(p.price * qty);
  let discount = 0, coupon = null, couponErr = null;
  const code = clean(body.coupon, 40).toUpperCase();
  if (code) {
    const c = await P('SELECT * FROM coupons WHERE code=? COLLATE NOCASE').get(code);
    if (!c || !c.active) couponErr = 'invalid';
    else if (c.expires_at && c.expires_at < Date.now()) couponErr = 'expired';
    else if (c.max_uses && c.used >= c.max_uses) couponErr = 'used_up';
    else if (subtotal < c.min_total) couponErr = 'min_total';
    else if (c.per_user_once && await P('SELECT 1 FROM coupon_uses WHERE coupon_id=? AND user_id=?').get(c.id, user.id)) couponErr = 'already_used';
    else { coupon = c; discount = c.type === 'percent' ? money(subtotal * Math.min(c.value, 100) / 100) : Math.min(money(c.value), subtotal); }
  }
  const afterCoupon = money(subtotal - discount);
  let pts = Math.max(toInt(body.points, 0), 0), pdisc = 0;
  const minR = toInt(setting('points_min_redeem'), 100), per100 = toNum(setting('points_value_per_100'), 5), maxPct = Math.min(Math.max(toNum(setting('points_max_pct'), 50), 0), 90);
  if (!body.use_points || pts < minR || pts > user.points) pts = 0;
  if (pts) {
    const cap = money(afterCoupon * maxPct / 100);
    let d = money(pts / 100 * per100);
    if (d > cap) { d = cap; pts = per100 > 0 ? Math.ceil(d / per100 * 100) : 0; d = money(Math.min(pts / 100 * per100, cap)); }
    pdisc = d;
    if (pts > user.points) { pts = 0; pdisc = 0; }
  }
  return { qty, subtotal, discount, coupon, couponErr, pts, pdisc, total: money(afterCoupon - pdisc) };
}
function parseFields(p, body) {
  const defs = JSON.parse(p.fields), out = {};
  for (const f of defs) {
    const v = clean(body['f_' + f.key], 100);
    if (f.required && !v) return { err: 'missing:' + f.key };
    out[f.key] = v;
  }
  return { out, defs };
}
app.get('/checkout/:id(\\d+)', S.requireAuth, async (req, res) => {
  const p = await getProduct(toInt(req.params.id));
  if (!p) return res.status(404).render('error', { code: 404, msg: 'Not found' });
  render(res, 'checkout', { p, fields: JSON.parse(p.fields), err: null, v: {}, calc: await calcOrder(req.user, p, { qty: 1 }) });
});
post('/checkout/:id(\\d+)', S.requireAuth, writeLimiter, upload.single('proof'), async (req, res) => {
  const p = await getProduct(toInt(req.params.id));
  if (!p) return res.status(404).render('error', { code: 404, msg: 'Not found' });
  const u = await P('SELECT id,points,banned FROM users WHERE id=?').get(req.user.id);
  const ar = req.lang === 'ar';
  const v = req.body || {};
  const defs = JSON.parse(p.fields);
  const re = async (m, st = 400) => res.status(st).render('checkout', { p, fields: defs, err: m, v, calc: await calcOrder(u, p, v) });
  const pf = parseFields(p, v);
  if (pf.err) return re(ar ? 'من فضلك املأ كل البيانات المطلوبة' : 'Please fill in all required details');
  const calc = await calcOrder(u, p, v);
  if (v.coupon && calc.couponErr) return re(ar ? 'كود الخصم غير صالح' : 'Coupon is not valid');
  if (calc.total <= 0) return re(ar ? 'الإجمالي غير صالح' : 'Invalid total');
  const method = v.pay_method === 'instapay' ? 'instapay' : v.pay_method === 'vodafone' ? 'vodafone' : null;
  if (!method) return re(ar ? 'اختار طريقة الدفع' : 'Choose a payment method');
  const sender = clean(v.sender_number, 40);
  if (!/^[0-9+@a-zA-Z._\-]{5,40}$/.test(sender)) return re(ar ? 'اكتب الرقم أو الحساب اللي حوّلت منه' : 'Enter the number/account you sent from');
  if (!req.file) return re(ar ? 'ارفع سكرين شوت التحويل' : 'Upload the transfer screenshot');
  const img = S.sniffImage(req.file.buffer);
  if (!img) return re(ar ? 'الملف لازم يكون صورة PNG أو JPG أو WEBP' : 'File must be a PNG, JPG or WEBP image');
  const hash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  if (await P('SELECT 1 FROM orders WHERE proof_hash=?').get(hash)) return re(ar ? 'الصورة دي اتستخدمت قبل كده في طلب تاني' : 'This screenshot was already used for another order');
  const fname = crypto.randomBytes(18).toString('hex') + '.' + img.ext;
  await files.putProof(fname, req.file.buffer);
  try {
    const code = 'JK-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const id = await tx(async () => {
      if (p.stock >= 0) { const r = await P('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?').run(calc.qty, p.id, calc.qty); if (!r.changes) throw new Error('stock'); }
      if (calc.pts) { const r = await P('UPDATE users SET points=points-? WHERE id=? AND points>=?').run(calc.pts, u.id, calc.pts); if (!r.changes) throw new Error('points'); }
      if (calc.coupon) {
        const r = await P('UPDATE coupons SET used=used+1 WHERE id=? AND active=1 AND (max_uses=0 OR used<max_uses)').run(calc.coupon.id);
        if (!r.changes) throw new Error('coupon');
      }
      const now = Date.now();
      const r = await P(`INSERT INTO orders(code,user_id,product_id,product_name_ar,product_name_en,delivery,qty,unit_price,unit_cost,subtotal,coupon_id,coupon_code,discount,points_used,points_discount,total,fields,pay_method,sender_number,proof_file,proof_hash,status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)`).run(code, u.id, p.id, p.name_ar, p.name_en, p.delivery, calc.qty, p.price, p.cost, calc.subtotal, calc.coupon ? calc.coupon.id : null, calc.coupon ? calc.coupon.code : null, calc.discount, calc.pts, calc.pdisc, calc.total, JSON.stringify(pf.out), method, sender, fname, hash, now, now);
      if (calc.coupon) await P('INSERT INTO coupon_uses(coupon_id,user_id,order_id) VALUES(?,?,?)').run(calc.coupon.id, u.id, Number(r.lastInsertRowid));
      return Number(r.lastInsertRowid);
    });
    audit(u.id, 'order', code, req.cip);
    res.redirect('/order/' + code + '?new=1');
  } catch (e) {
    try { await files.delProof(fname); } catch {}
    const m = e.message === 'stock' ? (ar ? 'الكمية غير متاحة' : 'Not enough stock') : e.message === 'coupon' ? (ar ? 'الكوبون انتهى' : 'Coupon no longer available') : e.message === 'points' ? (ar ? 'النقاط غير كافية' : 'Not enough points') : (ar ? 'تعذر إنشاء الطلب' : 'Could not create order');
    if (!['stock', 'coupon', 'points'].includes(e.message)) console.error(e);
    re(m, 409);
  }
});
// live price preview (no side effects)
post('/api/quote/:id(\\d+)', S.requireAuth, limiter({ name: 'quote', windowMs: 60e3, limit: 60 }), async (req, res) => {
  const p = await getProduct(toInt(req.params.id));
  if (!p) return res.status(404).json({});
  const c = await calcOrder(req.user, p, req.body);
  res.json({ subtotal: c.subtotal, discount: c.discount, pdisc: c.pdisc, pts: c.pts, total: c.total, couponErr: req.body.coupon ? c.couponErr : null });
});

// ---------- tickets ----------
app.get('/tickets', S.requireAuth, async (req, res) => render(res, 'tickets', { tickets: await P('SELECT * FROM tickets WHERE user_id=? ORDER BY updated_at DESC LIMIT 100').all(req.user.id), orders: await P('SELECT code FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 50').all(req.user.id) }));
post('/tickets', S.requireAuth, writeLimiter, async (req, res) => {
  const subject = clean(req.body.subject, 100), body = clean(req.body.message, 2000);
  if (subject.length < 3 || body.length < 3) return res.redirect('/tickets');
  let orderId = null;
  const oc = clean(req.body.order, 20);
  if (oc) { const o = await P('SELECT id FROM orders WHERE code=? AND user_id=?').get(oc, req.user.id); if (o) orderId = o.id; }
  const now = Date.now();
  const id = await tx(async () => {
    const r = await P('INSERT INTO tickets(user_id,order_id,subject,created_at,updated_at) VALUES(?,?,?,?,?)').run(req.user.id, orderId, subject, now, now);
    await P('INSERT INTO ticket_messages(ticket_id,user_id,is_admin,body,created_at) VALUES(?,?,0,?,?)').run(r.lastInsertRowid, req.user.id, body, now);
    return Number(r.lastInsertRowid);
  });
  res.redirect('/tickets/' + id);
});
app.get('/tickets/:id(\\d+)', S.requireAuth, async (req, res) => {
  const t = await P('SELECT * FROM tickets WHERE id=? AND user_id=?').get(toInt(req.params.id), req.user.id);
  if (!t) return res.status(404).render('error', { code: 404, msg: 'Not found' });
  render(res, 'ticket', { tk: t, msgs: await P('SELECT * FROM ticket_messages WHERE ticket_id=? ORDER BY id').all(t.id), adminView: false });
});
post('/tickets/:id(\\d+)', S.requireAuth, writeLimiter, async (req, res) => {
  const t = await P('SELECT * FROM tickets WHERE id=? AND user_id=?').get(toInt(req.params.id), req.user.id);
  if (!t) return res.status(404).render('error', { code: 404, msg: 'Not found' });
  const body = clean(req.body.message, 2000);
  if (body.length >= 1 && t.status === 'open') {
    const now = Date.now();
    await P('INSERT INTO ticket_messages(ticket_id,user_id,is_admin,body,created_at) VALUES(?,?,0,?,?)').run(t.id, req.user.id, body, now);
    await P('UPDATE tickets SET updated_at=? WHERE id=?').run(now, t.id);
  }
  res.redirect('/tickets/' + t.id);
});

require('./routes/admin')(app, { render, post, upload, writeLimiter });

app.use(async (req, res) => res.status(404).render('error', { code: 404, msg: 'Not found' }));
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).render('error', { code: 400, msg: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 3 MB)' : 'Upload error' });
  if (err && err.type === 'entity.too.large') return res.status(413).render('error', { code: 413, msg: 'Too large' });
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).render('error', { code: 500, msg: 'Server error' });
});

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log('Joker store listening on', port));
}
module.exports = app;
