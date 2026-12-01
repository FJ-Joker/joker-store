'use strict';
// Durable storage on Turso for hosts with an ephemeral disk (e.g. Render free).
// The app keeps using fast local SQLite; this module restores it on boot and saves
// snapshots (debounced) and payment screenshots to Turso. Disabled unless TURSO_URL/TURSO_TOKEN are set.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const turso = require('./turso');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'joker.db');
const CHUNK = 256 * 1024;
const KEY = process.env.SNAPSHOT_KEY ? crypto.createHash('sha256').update(process.env.SNAPSHOT_KEY).digest() : null;
const seal = (b) => { if (!KEY) return b; const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv); const ct = Buffer.concat([c.update(b), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]); };
const open = (b) => { if (!KEY) return b; const d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]); };
const on = turso.enabled;
let dirty = false, timer = null, running = false, gen = 0;

async function init() {
  await turso.exec('CREATE TABLE IF NOT EXISTS snap_chunks(gen INTEGER, idx INTEGER, data BLOB, PRIMARY KEY(gen,idx))');
  await turso.exec('CREATE TABLE IF NOT EXISTS snap_meta(id INTEGER PRIMARY KEY CHECK(id=1), gen INTEGER, chunks INTEGER, bytes INTEGER, at INTEGER)');
  await turso.exec('CREATE TABLE IF NOT EXISTS files(name TEXT PRIMARY KEY, data BLOB, at INTEGER)');
}
async function restore() {
  if (!on()) return false;
  await init();
  fs.mkdirSync(path.join(DATA_DIR, 'proofs'), { recursive: true });
  const m = await turso.exec('SELECT gen, chunks FROM snap_meta WHERE id=1');
  if (!m.length) { console.log('[persist] no snapshot yet (fresh install)'); return false; }
  const [g, n] = m[0]; gen = g;
  const parts = [];
  for (let i = 0; i < n; i++) { const r = await turso.exec('SELECT data FROM snap_chunks WHERE gen=? AND idx=?', [g, i]); if (!r.length) throw new Error('snapshot chunk missing'); parts.push(open(r[0][0])); }
  for (const x of ['', '-wal', '-shm']) { try { fs.unlinkSync(DB_FILE + x); } catch {} }
  fs.writeFileSync(DB_FILE, Buffer.concat(parts));
  console.log('[persist] restored snapshot gen', g, 'chunks', n);
  return true;
}
async function snapshotNow(db) {
  if (!on() || running) { if (running) dirty = true; return; }
  running = true; dirty = false;
  try {
    const tmp = path.join(require('os').tmpdir(), 'snap-' + Date.now() + '.db');
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const buf = fs.readFileSync(tmp); fs.unlinkSync(tmp);
    const ng = Date.now(), n = Math.ceil(buf.length / CHUNK);
    for (let i = 0; i < n; i++) await turso.exec('INSERT INTO snap_chunks(gen,idx,data) VALUES(?,?,?)', [ng, i, seal(buf.subarray(i * CHUNK, (i + 1) * CHUNK))]);
    await turso.exec('INSERT INTO snap_meta(id,gen,chunks,bytes,at) VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET gen=excluded.gen, chunks=excluded.chunks, bytes=excluded.bytes, at=excluded.at', [ng, n, buf.length, Date.now()]);
    await turso.exec('DELETE FROM snap_chunks WHERE gen<>?', [ng]);
    gen = ng;
  } catch (e) { console.error('[persist] snapshot failed', e.message); dirty = true; }
  running = false;
  if (dirty) schedule(db, 30000);
}
function schedule(db, ms = 8000) { if (!on() || timer) return; timer = setTimeout(() => { timer = null; snapshotNow(db); }, ms); timer.unref && timer.unref(); }
function markDirty(db) { dirty = true; schedule(db); }
async function flush(db) { if (!on()) return; if (timer) { clearTimeout(timer); timer = null; } while (running) await new Promise((r) => setTimeout(r, 200)); if (dirty) await snapshotNow(db); }

const fileQueue = [];
async function putFile(name, buf) { if (!on()) return; try { await turso.exec('INSERT OR REPLACE INTO files(name,data,at) VALUES(?,?,?)', [name, seal(buf), Date.now()]); } catch (e) { console.error('[persist] file upload failed', name, e.message); setTimeout(() => putFile(name, buf), 30000).unref(); } }
async function getFile(name) { if (!on()) return null; try { const r = await turso.exec('SELECT data FROM files WHERE name=?', [name]); return r.length ? open(r[0][0]) : null; } catch { return null; } }
async function delFile(name) { if (!on()) return; try { await turso.exec('DELETE FROM files WHERE name=?', [name]); } catch {} }
module.exports = { on, restore, markDirty, flush, snapshotNow, putFile, getFile, delFile };
