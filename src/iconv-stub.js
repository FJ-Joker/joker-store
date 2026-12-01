// Minimal iconv-lite replacement (UTF-8 only) for the Workers runtime.
const ok = (e) => /^(utf-?8|us-ascii|ascii)$/i.test(String(e || 'utf-8'));
module.exports = {
  encodingExists: ok,
  decode: (buf, enc) => { if (!ok(enc)) throw new Error('unsupported charset'); return new TextDecoder('utf-8').decode(buf); },
  getDecoder: (enc) => { if (!ok(enc)) throw new Error('unsupported charset'); const d = new TextDecoder('utf-8'); return { write: (b) => d.decode(b, { stream: true }), end: () => d.decode() }; },
  encode: (s) => Buffer.from(String(s), 'utf8'),
};
