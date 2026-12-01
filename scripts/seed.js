'use strict';
const { P, tx } = require('../lib/db');
module.exports = async function seed() {
  if (await P('SELECT 1 x FROM categories').get()) return;
  await tx(async () => {
    if (await P('SELECT 1 x FROM categories').get()) return;
    const cat = P('INSERT INTO categories(name_ar,name_en,icon,color,sort) VALUES(?,?,?,?,?)');
    const prod = P('INSERT INTO products(category_id,name_ar,name_en,desc_ar,desc_en,price,cost,stock,fields,delivery,badge,sort) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
    const F = JSON.stringify([{ key: 'player_id', label_ar: 'معرف اللاعب (ID)', label_en: 'Player ID', required: 1 }]);
    const pubg = Number((await cat.run('شدات ببجي موبايل', 'PUBG Mobile UC', 'crosshair', 'orange', 1)).lastInsertRowid);
    const ff = Number((await cat.run('جواهر فري فاير', 'Free Fire Diamonds', 'diamond', 'cyan', 2)).lastInsertRowid);
    const cod = Number((await cat.run('كول أوف ديوتي', 'Call of Duty CP', 'target', 'green', 3)).lastInsertRowid);
    const gc = Number((await cat.run('بطاقات هدايا', 'Gift Cards', 'gift', 'pink', 4)).lastInsertRowid);
    // DEMO products and prices: replace from the admin dashboard
    const a = [[60, 'شدة', 'UC', 50, 44, ''], [325, 'شدة', 'UC', 250, 225, 'Hot'], [660, 'شدة', 'UC', 480, 440, ''], [1800, 'شدة', 'UC', 1200, 1100, 'Best']];
    for (let i = 0; i < a.length; i++) { const x = a[i]; await prod.run(pubg, `${x[0]} ${x[1]} ببجي`, `${x[0]} PUBG ${x[2]}`, 'شحن فوري بالـ ID', 'Top-up by player ID', x[3], x[4], -1, F, 'id', x[5], i); }
    const b = [[100, 45, 40, ''], [310, 135, 120, 'Hot'], [520, 220, 200, ''], [1060, 440, 400, '']];
    for (let i = 0; i < b.length; i++) { const x = b[i]; await prod.run(ff, `${x[0]} جوهرة فري فاير`, `${x[0]} Free Fire Diamonds`, 'شحن فوري بالـ ID', 'Top-up by player ID', x[1], x[2], -1, F, 'id', x[3], i); }
    await prod.run(cod, '80 نقطة COD (شحن بالحساب)', '80 COD Points (account login)', 'يتم التنفيذ عبر واتساب بكود الطلب', 'Completed via WhatsApp using your order code', 75, 65, -1, F, 'account', '', 0);
    await prod.run(gc, 'بطاقة Google Play 5$', 'Google Play $5 card', 'كود رقمي', 'Digital code', 260, 245, 10, '[]', 'id', 'New', 0);
    // placeholder test numbers (editable in Admin > Settings)
    const S = P('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
    await S.run('pay_vodafone', '01000000000'); await S.run('pay_instapay', 'joker@instapay'); await S.run('whatsapp', '201000000000');
    await P("INSERT OR IGNORE INTO coupons(code,type,value,min_total,max_uses,per_user_once,expires_at) VALUES('WELCOME10','percent',10,0,0,1,0)").run();
  });
};
