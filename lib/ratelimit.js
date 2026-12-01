'use strict';
// Shared rate limiter stored in the database (works across serverless instances).
const { P } = require('./db');
function limiter({ name, windowMs, limit, handler }) {
  return async (req, res, next) => {
    try {
      const b = Math.floor(Date.now() / windowMs);
      const k = name + ':' + (req.cip || 'x') + ':' + b;
      const r = await P('INSERT INTO rl(k,c,exp) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET c=c+1 RETURNING c').get(k, (b + 2) * windowMs);
      if (Math.random() < 0.02) P('DELETE FROM rl WHERE exp<?').run(Date.now()).catch(() => {});
      if (r && r.c > limit) {
        res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
        return handler ? handler(req, res) : res.status(429).type('text').send('Too many requests');
      }
      next();
    } catch (e) { next(e); }
  };
}
module.exports = { limiter };
