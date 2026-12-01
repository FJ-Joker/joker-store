'use strict';
// Payment screenshots stored encrypted (AES-256-GCM) in Turso, in chunks.
const crypto = require('crypto');
const { P } = require('./db');
const CHUNK = 512 * 1024;
const key = () => crypto.createHash('sha256').update('proofs:' + (process.env.SESSION_SECRET || 'dev')).digest();
const seal = (b) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv); const ct = Buffer.concat([c.update(b), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]); };
const open = (b) => { const d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]); };
async function putProof(name, buf) {
  const sealed = seal(buf), n = Math.ceil(sealed.length / CHUNK);
  const st = P('INSERT INTO proof_chunks(name,idx,data) VALUES(?,?,?)');
  for (let i = 0; i < n; i++) await st.run(name, i, sealed.subarray(i * CHUNK, (i + 1) * CHUNK));
}
async function getProof(name) {
  const rows = await P('SELECT data FROM proof_chunks WHERE name=? ORDER BY idx').all(name);
  if (!rows.length) return null;
  return open(Buffer.concat(rows.map((r) => r.data)));
}
const delProof = (name) => P('DELETE FROM proof_chunks WHERE name=?').run(name);
module.exports = { putProof, getProof, delProof };
