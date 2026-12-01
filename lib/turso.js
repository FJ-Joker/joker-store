'use strict';
// Minimal client for Turso's SQL-over-HTTP API (POST /v2/pipeline) with interactive transaction support (baton).
const baseUrl = () => (process.env.TURSO_URL || '').replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
const enc = (v) => v === null || v === undefined ? { type: 'null' }
  : Buffer.isBuffer(v) ? { type: 'blob', base64: v.toString('base64') }
  : typeof v === 'boolean' ? { type: 'integer', value: v ? '1' : '0' }
  : typeof v === 'number' && Number.isInteger(v) ? { type: 'integer', value: String(v) }
  : typeof v === 'number' ? { type: 'float', value: v }
  : typeof v === 'bigint' ? { type: 'integer', value: String(v) }
  : { type: 'text', value: String(v) };
const dec = (c) => c.type === 'null' ? null : c.type === 'integer' ? Number(c.value) : c.type === 'float' ? Number(c.value) : c.type === 'blob' ? Buffer.from(c.base64, 'base64') : c.value;

async function pipeline(requests, conn, tries) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch((conn && conn.base) || baseUrl() + '/v2/pipeline', {
        method: 'POST', headers: { Authorization: 'Bearer ' + process.env.TURSO_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ baton: conn && conn.baton || undefined, requests }),
        signal: AbortSignal.timeout(25000),
      });
      const j = await r.json();
      if (!r.ok) throw Object.assign(new Error('turso http ' + r.status + ' ' + JSON.stringify(j).slice(0, 200)), { http: r.status });
      if (conn) { conn.baton = j.baton || null; if (j.base_url) conn.base = j.base_url.replace(/\/$/, '') + '/v2/pipeline'; }
      return j.results;
    } catch (e) { last = e; if (conn || (e.http && e.http < 500)) throw e; await new Promise((r) => setTimeout(r, 300 * (i + 1))); }
  }
  throw last;
}
function shape(res) {
  if (!res || res.type !== 'ok') { const m = res && res.error && res.error.message || JSON.stringify(res).slice(0, 300); const e = new Error('turso: ' + m); e.code = res && res.error && res.error.code; throw e; }
  const r = res.response.result;
  const cols = r.cols.map((c) => c.name);
  const rows = r.rows.map((row) => { const o = {}; row.forEach((c, i) => { o[cols[i]] = dec(c); }); return o; });
  return { rows, changes: r.affected_row_count || 0, lastId: r.last_insert_rowid ? Number(r.last_insert_rowid) : null };
}
// reads can be retried safely; writes are retried only on network/5xx before the request was accepted (idempotent enough for our statements)
async function exec(sql, args = [], conn = null) {
  const res = await pipeline([{ type: 'execute', stmt: { sql, args: args.map(enc) } }], conn, conn ? 1 : 2);
  return shape(res[0]);
}
async function batch(stmts) { // [{sql,args}] executed in order in one HTTP call, atomically as a transaction
  const reqs = [{ type: 'execute', stmt: { sql: 'BEGIN' } }, ...stmts.map((s) => ({ type: 'execute', stmt: { sql: s.sql, args: (s.args || []).map(enc) } })), { type: 'execute', stmt: { sql: 'COMMIT' } }, { type: 'close' }];
  const res = await pipeline(reqs, null, 1);
  const out = res.slice(1, 1 + stmts.length).map(shape);
  const c = res[1 + stmts.length]; if (!c || c.type !== 'ok') throw new Error('turso batch failed');
  return out;
}
async function begin() {
  const conn = { baton: null, base: null };
  await exec('BEGIN IMMEDIATE', [], conn);
  return conn;
}
async function end(conn, commit) {
  try { await pipeline([{ type: 'execute', stmt: { sql: commit ? 'COMMIT' : 'ROLLBACK' } }, { type: 'close' }], conn, 1); } catch (e) { if (commit) throw e; }
}
module.exports = { exec, batch, begin, end, enabled: () => !!(process.env.TURSO_URL && process.env.TURSO_TOKEN) };
