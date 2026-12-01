'use strict';
// Entry point: restore durable data (if configured), seed, bootstrap admin, start server.
(async () => {
  const persist = require('./lib/persist');
  try { await persist.restore(); } catch (e) { console.error('[boot] restore failed:', e.message); if (persist.on()) process.exit(1); }
  const { db, audit } = require('./lib/db');
  require('./scripts/seed.js');
  // first-run admin: only if no admin exists and ADMIN_EMAIL + ADMIN_PASSWORD are provided
  if (!db.prepare("SELECT 1 FROM users WHERE role='admin'").get() && process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const bcrypt = require('bcryptjs');
    if (process.env.ADMIN_PASSWORD.length >= 12) {
      db.prepare("INSERT OR REPLACE INTO users(email,name,pass_hash,role,created_at) VALUES(?,?,?,'admin',?)").run(process.env.ADMIN_EMAIL.toLowerCase().trim(), 'Admin', bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12), Date.now());
      audit(null, 'admin_bootstrap', process.env.ADMIN_EMAIL, '');
      console.log('[boot] admin account created');
      persist.markDirty(db);
    } else console.error('[boot] ADMIN_PASSWORD must be at least 12 characters');
  }
  const app = require('./server');
  const port = process.env.PORT || 3000;
  const srv = app.listen(port, () => console.log('Joker store listening on', port));
  const stop = async () => { try { await persist.flush(db); } catch {} srv.close(() => process.exit(0)); setTimeout(() => process.exit(0), 20000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
})();
