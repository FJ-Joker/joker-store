'use strict';
// Minimal client for Turso's documented SQL-over-HTTP API (POST /v2/pipeline). No dependencies.
const url = () => (process.env.TURSO_URL || '').replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
const enabled = () => !!(process.env.TURSO_URL && process.env.TURSO_TOKEN);
const enc = (v) => v === null || v === undefined ? { type: 'null' }
  : Buffer.isBuffer(v) ? { type: 'blob', base64: v.toString('base64') }
  : typeof v === 'number' && Number.isInteger(v) ? { type: 'integer', value: String(v) }
  : typeof v === 'number' ? { type: 'float', value: v }
  : { type: 'text', value: String(v) };
const dec = (c) => c.type === 'null' ? null : c.type === 'integer' ? Number(c.value) : c.type === 'float' ? Number(c.value) : c.type === 'blob' ? Buffer.from(c.base64, 'base64') : c.value;

async function exec(sql, args = [], tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url() + '/v2/pipeline', {
        method: 'POST', headers: { Authorization: 'Bearer ' + process.env.TURSO_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql, args: args.map(enc) } }, { type: 'close' }] }),
        signal: AbortSignal.timeout(30000),
      });
      const j = await r.json();
      if (!r.ok) throw new Error('turso http ' + r.status + ' ' + JSON.stringify(j).slice(0, 200));
      const res = j.results && j.results[0];
      if (!res || res.type !== 'ok') throw new Error('turso error ' + JSON.stringify(res).slice(0, 300));
      const out = res.response.result;
      return out.rows.map((row) => row.map(dec));
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 500 * (i + 1))); }
  }
  throw last;
}
module.exports = { exec, enabled };
