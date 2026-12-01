'use strict';
// Runtime for precompiled views (no eval, works on Cloudflare Workers).
const path = require('path');
const V = require('./views.gen.js');
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&#34;', "'": '&#39;' };
const esc = (v) => (v == null ? '' : String(v).replace(/[&<>"']/g, (c) => MAP[c]));
function run(name, locals) {
  const fn = V[name];
  if (!fn) throw new Error('View not found: ' + name);
  const dir = path.posix.dirname(name);
  const include = (p, data) => {
    let n = path.posix.normalize(path.posix.join(dir === '.' ? '' : dir, p));
    if (!V[n] && V[p]) n = p;
    return run(n, data ? Object.assign({}, locals, data) : locals);
  };
  return fn(locals, include, esc);
}
function install(app) {
  app.use((req, res, next) => {
    res.render = (view, data, cb) => {
      let html;
      try { html = run(String(view), Object.assign({}, res.locals, data || {})); } catch (e) { return cb ? cb(e) : next(e); }
      if (cb) return cb(null, html);
      res.type('html').send(html);
    };
    next();
  });
}
module.exports = { install, run, esc };
