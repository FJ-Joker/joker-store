'use strict';
const { db, setSetting, setting } = require('../lib/db');
if (!db.prepare('SELECT 1 FROM categories').get()) {
  const cat = db.prepare('INSERT INTO categories(name_ar,name_en,icon,color,sort) VALUES(?,?,?,?,?)');
  const prod = db.prepare('INSERT INTO products(category_id,name_ar,name_en,desc_ar,desc_en,price,cost,stock,fields,delivery,badge,sort) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  const F = JSON.stringify([{ key: 'player_id', label_ar: 'معرف اللاعب (ID)', label_en: 'Player ID', required: 1 }]);
  const pubg = Number(cat.run('شدات ببجي موبايل', 'PUBG Mobile UC', 'crosshair', 'orange', 1).lastInsertRowid);
  const ff = Number(cat.run('جواهر فري فاير', 'Free Fire Diamonds', 'diamond', 'cyan', 2).lastInsertRowid);
  const cod = Number(cat.run('كول أوف ديوتي', 'Call of Duty CP', 'target', 'green', 3).lastInsertRowid);
  const gc = Number(cat.run('بطاقات هدايا', 'Gift Cards', 'gift', 'pink', 4).lastInsertRowid);
  // DEMO products and prices: replace from the admin dashboard
  [[60, 'شدة', 'UC', 50, 44, ''], [325, 'شدة', 'UC', 250, 225, 'Hot'], [660, 'شدة', 'UC', 480, 440, ''], [1800, 'شدة', 'UC', 1200, 1100, 'Best']].forEach((x, i) =>
    prod.run(pubg, `${x[0]} ${x[1]} ببجي`, `${x[0]} PUBG ${x[2]}`, 'شحن فوري بالـ ID', 'Top-up by player ID', x[3], x[4], -1, F, 'id', x[5], i));
  [[100, 45, 40, ''], [310, 135, 120, 'Hot'], [520, 220, 200, ''], [1060, 440, 400, '']].forEach((x, i) =>
    prod.run(ff, `${x[0]} جوهرة فري فاير`, `${x[0]} Free Fire Diamonds`, 'شحن فوري بالـ ID', 'Top-up by player ID', x[1], x[2], -1, F, 'id', x[3], i));
  prod.run(cod, '80 نقطة COD (شحن بالحساب)', '80 COD Points (account login)', 'يتم التنفيذ عبر واتساب بكود الطلب', 'Completed via WhatsApp using your order code', 75, 65, -1, JSON.stringify([{ key: 'player_id', label_ar: 'معرف اللاعب', label_en: 'Player ID', required: 1 }]), 'account', '', 0);
  prod.run(gc, 'بطاقة Google Play 5$', 'Google Play $5 card', 'كود رقمي', 'Digital code', 260, 245, 10, '[]', 'id', 'New', 0);
}
// placeholder test numbers (editable in Admin > Settings)
if (!db.prepare("SELECT 1 FROM settings WHERE key='pay_vodafone'").get()) { setSetting('pay_vodafone', '01000000000'); setSetting('pay_instapay', 'joker@instapay'); setSetting('whatsapp', '201000000000'); }
if (!db.prepare("SELECT 1 FROM coupons WHERE code='WELCOME10'").get()) db.prepare("INSERT INTO coupons(code,type,value,min_total,max_uses,per_user_once,expires_at) VALUES('WELCOME10','percent',10,0,0,1,0)").run();
console.log('seed ok');
