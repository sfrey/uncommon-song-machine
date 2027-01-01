/* Uncommon: background renderer. Makes audio ahead of the playhead, replays recorded takes, writes files. */
importScripts('lore.js', 'titles.js', 'compose.js', 'synth.js');
const BL = Synth.B;

/* composing takes a moment, so the last few songs are kept: moving around in one never waits for it */
const made = new Map();
function song(recipe) {
  const k = JSON.stringify(Object.assign({}, recipe, { mix: 0 })); let s = made.get(k); if (s) made.delete(k); else s = Composer.compose(recipe);
  made.set(k, s); if (made.size > 3) made.delete(made.keys().next().value); return s;
}
/* A deck plays one song and cross-fades into the next */
class Deck {
  constructor(sr) { this.sr = sr; this.cur = null; this.old = []; this.fade = 0; this.a = new Float32Array(BL); this.b = new Float32Array(BL); }
  load(recipe, pos, mix, keepFraction) {
    const next = song(recipe), was = this.cur; let t = pos || 0; if (keepFraction && was) t = was.pos / this.sr / was.song.dur * next.dur;
    if (this.cur) { this.cur.hush(.7); this.old.push(this.cur); if (this.old.length > 2) this.old.shift(); }
    this.cur = new Synth.Player(next, this.sr, mix || recipe.mix); if (was) this.level(was); if (t > .01) this.cur.seek(t); this.fade = t > .01 ? 0 : 1;
  }
  /* same loudness as before the jump */
  level(p) { if (p.song.recipe.seed === this.cur.song.recipe.seed) { this.cur.avg = p.avg; this.cur.agc = p.agc; } }
  seek(t) { const c = this.cur; if (!c) return; this.load(c.song.recipe, t, c.mix); }
  /* before the ending the music simply carries on; during the ending it moves over to the added part */
  extend(recipe) { const c = this.cur; if (!c) return; const at = c.song.tail; if (this.pos < at - .05) c.extend(song(recipe)); else this.load(recipe, at, c.mix); }
  apply(c) { if (c.cmd === 'extend') this.extend(c.recipe); else if (c.cmd === 'load') this.load(c.recipe, c.pos, c.mix, c.keep); else if (c.cmd === 'seek') this.seek(c.pos); else if (c.cmd === 'mix') this.cur && this.cur.setMix(c.mix); else if (c.cmd === 'note') this.cur && this.cur.note(Object.assign({ k: 'pad' }, c.note)); }
  get pos() { return this.cur ? this.cur.pos / this.sr : 0; }
  get ended() { return !this.cur || this.pos >= this.cur.song.dur; }
  block(L, R, o) {
    this.cur.block(L, R, o); if (this.fade < 1) for (let i = 0; i < BL; i++) { this.fade = Math.min(1, this.fade + 1 / (this.sr * .05)); L[o + i] *= this.fade; R[o + i] *= this.fade; }
    for (const p of this.old) { p.block(this.a, this.b, 0); for (let i = 0; i < BL; i++) { L[o + i] += this.a[i]; R[o + i] += this.b[i]; } } if (this.old.length) this.old = this.old.filter(p => p.mg > .002);
  }
}
/* A take: a starting point plus every change made while recording */
class Take {
  constructor(take, sr) { this.take = take; this.sr = sr; this.log = take.log.slice().sort((a, b) => a.t - b.t); this.reset(0); }
  reset(t) {
    this.deck = new Deck(this.sr); let recipe = this.take.recipe, mix = recipe.mix, pos = this.take.pos, at = 0, i = 0;
    for (; i < this.log.length && this.log[i].t <= t; i++) { const c = this.log[i]; pos += c.t - at; at = c.t; if (c.cmd === 'load') { const was = song(recipe).dur; recipe = c.recipe; mix = c.mix || recipe.mix; pos = c.keep ? pos / was * song(recipe).dur : c.pos || 0; } else if (c.cmd === 'extend') { pos = pos < c.tail - .05 ? pos : c.tail; recipe = c.recipe; } else if (c.cmd === 'seek') pos = c.pos; else if (c.cmd === 'mix') mix = c.mix; }
    this.deck.load(recipe, pos + t - at, mix); this.i = i; this.n = Math.round(t * this.sr);
  }
  seek(t) { this.reset(t); } apply(c) { if (c.cmd === 'seek') this.seek(c.pos); }
  get pos() { return this.n / this.sr; } get ended() { return this.pos >= this.take.dur; }
  block(L, R, o) { while (this.i < this.log.length && this.log[this.i].t <= this.pos) this.deck.apply(this.log[this.i++]); this.deck.block(L, R, o); const left = (this.take.dur - this.pos) * this.sr; if (left < this.sr * .4) for (let i = 0; i < BL; i++) { const g = Math.max(0, Math.min(1, (left - i) / (this.sr * .4))); L[o + i] *= g; R[o + i] *= g; } this.n += BL; }
}

let src = null, sr = 44100, frame = 0, rec = null, gen = 0, job = 0;
const chunk = 4096;
onmessage = ({ data: c }) => {
  try {
    if (c.cmd === 'init') sr = c.sr;
    else if (c.cmd === 'clarinet') Synth.record(c.data);
    else if (c.cmd === 'ping') postMessage({ type: 'pong' });
    else if (c.cmd === 'pull') {
      if (!src || c.gen !== gen) return;
      for (let j = 0; j < c.n; j++) {
        if (src.ended) { postMessage({ type: 'end', gen }); return; }
        const L = new Float32Array(chunk), R = new Float32Array(chunk), pos = src.pos, f0 = frame; for (let i = 0; i < chunk; i += BL) src.block(L, R, i); frame += chunk;
        postMessage({ type: 'audio', gen, L, R, pos, f0 }, [L.buffer, R.buffer]);
      }
    }
    else if (c.cmd === 'rec') rec = { f0: c.f0, log: [] };
    else if (c.cmd === 'recstop') { if (rec) postMessage({ type: 'take', log: rec.log.filter(x => x.t <= (c.f1 - rec.f0) / sr), dur: (c.f1 - rec.f0) / sr }); rec = null; }
    else if (c.cmd === 'take') { gen = c.gen; src = new Take(c.take, sr); if (c.pos) src.seek(c.pos); }
    else if (c.cmd === 'export') exportFile(c);
    else if (c.cmd === 'cancel') job++;
    else {
      if (c.gen !== undefined) gen = c.gen;
      if (c.cmd === 'load' && !(src instanceof Deck)) src = new Deck(sr);
      const from = c.cmd === 'load' && c.fresh && src instanceof Deck && src.cur; if (from) src = new Deck(sr);
      if (rec) rec.log.push(Object.assign({}, c, { t: Math.max(0, ((c.f !== undefined ? c.f : frame) - rec.f0) / sr) }));
      if (c.cmd === 'note') return; /* heard at once through the page; kept here for the recording */
      if (src) src.apply(c); if (from) src.level(from);
    }
  } catch (e) { postMessage({ type: 'error', message: String(e && e.message || e) }); }
};

const crcT = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT[i] = c >>> 0; }
async function exportFile(c) {
  const id = ++job, R0 = 44100, s = c.take ? new Take(c.take, R0) : new Deck(R0); if (!c.take) s.load(c.recipe, 0, c.recipe.mix);
  const dur = c.take ? c.take.dur : s.cur.song.dur, total = Math.ceil(dur * R0 / BL) * BL, parts = [], N = 1152 * 8; let enc = null;
  if (c.fmt === 'mp3') { if (typeof lamejs === 'undefined' || !lamejs.Mp3Encoder) importScripts('lame.min.js'); enc = new lamejs.Mp3Encoder(2, R0, 192); }
  let crc = 0xFFFFFFFF; const put = u => { parts.push(u); if (!enc) for (let i = 0; i < u.length; i++) crc = crcT[(crc ^ u[i]) & 255] ^ (crc >>> 8); };
  if (!enc) { const h = new DataView(new ArrayBuffer(44)), w = (o, t) => { for (let i = 0; i < t.length; i++) h.setUint8(o + i, t.charCodeAt(i)); }; w(0, 'RIFF'); h.setUint32(4, 36 + total * 4, true); w(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 2, true); h.setUint32(24, R0, true); h.setUint32(28, R0 * 4, true); h.setUint16(32, 4, true); h.setUint16(34, 16, true); w(36, 'data'); h.setUint32(40, total * 4, true); put(new Uint8Array(h.buffer)); }
  const L = new Float32Array(N), R = new Float32Array(N); let last = 0;
  for (let n = 0; n < total; n += N) {
    if (id !== job) return; const m = Math.min(N, total - n); for (let i = 0; i < m; i += BL) s.block(L, R, i);
    const q = x => Math.max(-32767, Math.min(32767, Math.round(x * 32767)));
    if (enc) { const a = new Int16Array(m), b = new Int16Array(m); for (let i = 0; i < m; i++) { a[i] = q(L[i]); b[i] = q(R[i]); } const o = enc.encodeBuffer(a, b); if (o.length) put(new Uint8Array(o)); }
    else { const a = new Int16Array(m * 2); for (let i = 0; i < m; i++) { a[2 * i] = q(L[i]); a[2 * i + 1] = q(R[i]); } put(new Uint8Array(a.buffer)); }
    if (n - last > R0 * 4) { last = n; postMessage({ type: 'progress', p: n / total }); await new Promise(r => setTimeout(r)); }
  }
  if (enc) { const o = enc.flush(); if (o.length) put(new Uint8Array(o)); postMessage({ type: 'file', blob: new Blob(parts, { type: 'audio/mpeg' }), fmt: 'mp3' }); return; }
  if (c.raw) { postMessage({ type: 'file', blob: new Blob(parts, { type: 'audio/wav' }), fmt: 'wav' }); return; }
  /* wrap the WAV in a plain, uncompressed zip */
  const size = 44 + total * 4, name = new TextEncoder().encode(c.name + '.wav'), z = (crc ^ 0xFFFFFFFF) >>> 0;
  const lh = new DataView(new ArrayBuffer(30)), ch = new DataView(new ArrayBuffer(46)), eh = new DataView(new ArrayBuffer(22));
  lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x800, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, z, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, name.length, true);
  ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x800, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, z, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, name.length, true);
  eh.setUint32(0, 0x06054b50, true); eh.setUint16(8, 1, true); eh.setUint16(10, 1, true); eh.setUint32(12, 46 + name.length, true); eh.setUint32(16, 30 + name.length + size, true);
  postMessage({ type: 'file', blob: new Blob([lh, name, ...parts, ch, name, eh], { type: 'application/zip' }), fmt: 'zip' });
}
