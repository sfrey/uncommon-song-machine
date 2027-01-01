/* Uncommon: writes a song, or a recorded take, as a standard MIDI file.
   Plain: every note on the nearest piano key, no pitch bends. MPE: one channel per sounding note, each with its own exact bend. */
(function (root, make) { const m = make(typeof module === 'object' ? require('./compose.js') : Composer); if (typeof module === 'object') module.exports = m; else root.Midi = m; })(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const PPQ = 960, STEP = PPQ / 4, BEND = 48, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  /* nearest General MIDI sound, only as a starting point */
  const GM = { guitar: 29, epiano: 4, clav: 7, organ: 16, marimba: 12, koto: 107, kora: 46, duduk: 68, kalimba: 108, reeds: 20, toy: 8, voxstab: 53, metallo: 14, prepared: 3, glassbars: 9, bowls: 88, birds: 78, bubbles: 98,
    ebass: 33, synthbass: 38, fmbass: 39, tuba: 58, gongbass: 47, jawharp: 39, synthlead: 81, fuzzlead: 30, flute: 73, clarinet: 71, fiddle: 110, vox: 52, theremin: 79, saw: 79, glass: 92,
    pad: 89, strings: 48, organpad: 19, harmonium: 20, choir: 52, hurdy: 21, glassdrone: 92, bowldrone: 92, wind: 75, hum: 95, woodblocks: 115, metalpipes: 14, drops: 98, frogs: 115 };
  const HIT = { lo: 36, hi: 38, gh: 38, ti: 42, oh: 46, to: 45, cr: 49 }, PERC = { shaker: { a: 70, b: 70 }, conga: { a: 64, b: 63 }, clave: { a: 75, b: 75 }, kashaka: { a: 76, b: 76, s: 70 } };
  const LAYERS = [...C.TRACKS, 'pad'], PLAIN = { bass: 1, riff: 0, counter: 2, lead: 3, drone: 4, perc: 5, pad: 6 }, unpitched = e => e.k === 'drums' || e.k === 'perc' && !!PERC[e.i];
  const keyOf = f => 69 + 12 * Math.log2(f / 440), near = x => Math.ceil(x - .5 - 1e-6) /* exact halves always go the same way */;
  const lenOf = g => g.reduce((a, b) => a + b, 0);

  /* ---------- what sounds when: songs are read directly, takes are followed through every change made ---------- */
  function barsOf(song) {
    const l = song.bars.map(b => ({ t: b.t, d: b.d, L: lenOf(b.g), den: song.secs[b.sec].den, sec: b.sec })), z = l[l.length - 1], y = l[l.length - 2];
    if (y) { z.L = y.L; z.d = y.d; } /* the last chord rings on in the same time */ return l;
  }
  const secText = s => s.part + ': ' + s.meter + ', ' + s.tuningName;
  function flat(song, mix, take) {
    /* kashakas add their shakes, wherever they are what is heard */
    const heard = (s, all) => all || s.secs.some(x => x.inst.perc === 'kashaka') ? s.events.concat(C.shakes(s).filter(e => all || e.i === 'kashaka').map(e => Object.assign({}, e, { t: e.at }))).sort((a, b) => a.t - b.t) : s.events;
    if (!take) return { ev: heard(song, ((mix || {}).perc || {}).inst === 'kashaka').map(e => [e.t, e.d, e, mix || {}, song]), bars: barsOf(song), marks: song.secs.map(s => [s.t, secText(s)]) };
    const made = new Map(), get = r => { const k = JSON.stringify(Object.assign({}, r, { mix: 0 })); if (!made.has(k)) made.set(k, C.compose(r)); return made.get(k); };
    const segs = [], mixes = [[0, take.recipe.mix || {}]], played = []; let recipe = take.recipe, cur = { at: 0, p: take.pos, song: get(recipe) }; segs.push(cur);
    const jump = (at, p) => { cur.end = at; cur = { at, p, song: get(recipe) }; segs.push(cur); };
    for (const c of take.log.slice().sort((a, b) => a.t - b.t)) {
      if (c.t >= take.dur) break; const p = cur.p + c.t - cur.at;
      if (c.cmd === 'load') { const was = cur.song.dur; recipe = c.recipe; mixes.push([c.t, c.mix || recipe.mix || {}]); jump(c.t, c.keep ? p / was * get(recipe).dur : c.pos || 0); }
      else if (c.cmd === 'extend') { recipe = c.recipe; if (p < c.tail - .05) cur.song = get(recipe); else jump(c.t, c.tail); }
      else if (c.cmd === 'seek') jump(c.t, c.pos); else if (c.cmd === 'mix') mixes.push([c.t, c.mix || {}]);
      else if (c.cmd === 'note' && c.note) played.push([c.t, c.note.d, Object.assign({}, c.note, { k: 'pad' })]);
    }
    cur.end = take.dur; const ev = [], bars = [], marks = [];
    for (const s of segs) {
      const p1 = s.p + s.end - s.at, sh = s.at - s.p; if (p1 - s.p < .02) continue;
      for (const e of heard(s.song, mixes.some(q => (q[1].perc || {}).inst === 'kashaka'))) { if (e.t >= p1) break; let t = e.t, d = e.d; if (t < s.p) { if (e.k !== 'drone' || t + d < s.p + .4) continue; d -= s.p - t; t = s.p; } ev.push([t + sh, Math.min(d, p1 - t), e, s.song]); }
      for (const b of barsOf(s.song)) { const a = Math.max(b.t, s.p), z = Math.min(b.t + b.d, p1); if (z - a > .02) bars.push(Object.assign({}, b, { t: a + sh, d: z - a, step: b.d / b.L })); }
      s.song.secs.forEach(q => { if (q.t < p1 && q.t + q.d > s.p) marks.push([Math.max(q.t, s.p) + sh, secText(q)]); });
    }
    if (!bars.length) bars.push({ t: 0, d: 2, L: 16, den: 4, step: .125 }); bars[0].t = 0;
    bars.forEach((b, i) => { b.d = (bars[i + 1] ? bars[i + 1].t : Math.max(b.t + b.d, take.dur)) - b.t; b.L = Math.max(1, Math.round(b.d / b.step)); });
    const at = t => { let m = mixes[0][1]; for (const q of mixes) if (q[0] <= t + 1e-6) m = q[1]; return m; };
    return { ev: ev.concat(played).map(q => [q[0], q[1], q[2], at(q[0]), q[3]]).sort((a, b) => a[0] - b[0]), bars, marks };
  }
  /* true when every note already sits on a piano key, so there is no tuning to keep */
  const onKeys = (song, take) => flat(song, {}, take).ev.every(([, , e]) => e.k === 'drums' || !e.f || Math.abs(keyOf(e.f) - Math.round(keyOf(e.f))) < .02);

  /* ---------- bytes ---------- */
  const vlq = n => { const o = [n & 127]; while (n >>= 7) o.unshift(n & 127 | 128); return o; }, ascii = s => [...String(s).normalize('NFD').replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\x7e]/g, '')].map(c => c.charCodeAt(0));
  const meta = (k, b) => [255, k, ...vlq(b.length), ...b];
  /* events are [tick, order, bytes]; at one moment notes end first, then settings change, then notes begin */
  function chunk(list) {
    list.sort((a, b) => a[0] - b[0] || a[1] - b[1]); let n = 0, last = 0; const parts = list.map(([t, , b]) => { const h = vlq(t - last); last = t; n += h.length + b.length; return [h, b]; }), out = new Uint8Array(n + 12);
    out.set([77, 84, 114, 107, (n + 4) >>> 24, (n + 4) >> 16 & 255, (n + 4) >> 8 & 255, (n + 4) & 255]); let o = 8; for (const [h, b] of parts) { out.set(h, o); o += h.length; out.set(b, o); o += b.length; } out.set([0, 255, 47, 0], o); return out;
  }

  function write(song, o) {
    const mpe = !!o.mpe, F = flat(song, o.mix, o.take), bars = F.bars;
    /* Bars stay exact: a step is always a sixteenth and the tempo carries the true speed, so a 17/9 bar is written as a 17/8 bar played faster */
    let tk = 0; for (const b of bars) { b.k = tk; tk += b.L * STEP; }
    const tick = t => { let lo = 0, hi = bars.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bars[m].t <= t) lo = m; else hi = m - 1; } const b = bars[lo]; return Math.max(0, Math.round(b.k + (t - b.t) / b.d * b.L * STEP)); };
    const head = [[0, 0, meta(3, ascii(o.name || song.name))]]; let sig = '', us = 0;
    for (const b of bars) {
      let den = b.den <= 1 ? 1 : b.den <= 2 ? 2 : b.den < 6 ? 4 : b.den < 12 ? 8 : 16; while (den < 16 && b.L * den % 16) den *= 2; const num = b.L * den / 16, s = num + '/' + den, u = Math.round(b.d / b.L * 4e6);
      if (s !== sig && num < 256) { sig = s; head.push([b.k, 1, meta(88, [num, Math.log2(den), 24, 8])]); }
      if (Math.abs(u - us) > 1) { us = u; head.push([b.k, 1, meta(81, [u >> 16 & 255, u >> 8 & 255, u & 255])]); }
    }
    F.marks.forEach(([t, s]) => head.push([tick(t), 2, meta(6, ascii(s))]));

    const by = {}; LAYERS.forEach(k => by[k] = []);
    for (const [t, d, e, mix, from] of F.ev) {
      const m = e.k === 'pad' ? {} : mix[e.k] || {}, q = m.inst ? C.swap(from || song, e, m.inst) : e; if (e.p === 's' && q.i !== 'kashaka') continue; const vol = m.vol === undefined ? 1 : m.vol; if (m.mute || !vol) continue; const on = tick(t), off = Math.max(on + 30, tick(t + d)); let v = 120 * Math.pow(Math.max(0, e.v), .6);
      if (unpitched(q)) { by[e.k].push({ on, off, drum: 1, i: q.i, key: e.k === 'drums' ? HIT[e.p] || 42 : PERC[q.i][e.p] || PERC[q.i].a, v: clamp(Math.round(v * Math.sqrt(vol)), 1, 127) }); continue; }
      const x = keyOf(e.f), key = clamp(near(x), 0, 127); by[e.k].push({ on, off, key, bend: clamp(8192 + Math.round((x - key) / BEND * 8192), 0, 16383), i: q.i, vol: clamp(Math.round((e.k === 'drone' ? 72 : 100) * Math.sqrt(vol)), 0, 127), v: clamp(Math.round(v), 1, 127) });
    }
    const chans = mpe ? share(by) : null, tracks = [chunk(head)];
    for (const k of LAYERS) {
      const notes = by[k]; if (!notes.length) continue; notes.sort((a, b) => a.on - b.on || b.v - a.v);
      const out = [], names = [...new Set(notes.map(n => C.NAMES[n.i]).filter(Boolean))], tuned = notes.some(n => !n.drum), S = {}, kept = [], live = {}, cs = mpe ? (chans[k] || []).map(c => ({ c, off: -1, n: null })) : null;
      out.push([0, 0, meta(3, ascii((C.TRACK_NAMES[k] || 'Played along') + ': ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ', and more' : '')))]);
      if (mpe && tuned) {
        const rpn = (c, n, v) => [[101, 0], [100, n], [6, v], [38, 0], [101, 127], [100, 127]].forEach(([a, b]) => out.push([0, 1, [176 | c, a, b]]));
        rpn(0, 6, 15); chans[k].forEach(c => rpn(c, 0, BEND));
      }
      for (const n of notes) {
        if (n.drum) n.c = 9;
        else if (!mpe) n.c = PLAIN[k];
        else { /* the channel that has rested longest; if none is free, the note nearest its end gives way */
          let s = null; for (const q of cs) if (q.off <= n.on && (!s || q.off < s.off)) s = q; if (!s) { for (const q of cs) if (q.n.on < n.on && (!s || q.off < s.off)) s = q; if (!s) continue; s.n.off = n.on; }
          s.n = n; s.off = n.off; n.c = s.c;
        }
        const id = n.c * 128 + n.key, was = live[id]; if (was && was.off > n.on) { if (was.on === n.on) { was.off = Math.max(was.off, n.off); continue; } was.off = n.on; } live[id] = n; kept.push(n);
      }
      for (const n of kept) {
        const s = S[n.c] || (S[n.c] = {});
        if (!n.drum) { const p = GM[n.i] || 0; if (s.p !== p) { s.p = p; out.push([n.on, 1, [192 | n.c, p]]); } if (s.vol !== n.vol) { s.vol = n.vol; out.push([n.on, 1, [176 | n.c, 7, n.vol]]); } if (mpe && s.bend !== n.bend) { s.bend = n.bend; out.push([n.on, 1, [224 | n.c, n.bend & 127, n.bend >> 7]]); } }
        out.push([n.on, 2, [144 | n.c, n.key, n.v]], [n.off, 0, [128 | n.c, n.key, 0]]);
      }
      tracks.push(chunk(out));
    }
    return new Blob([new Uint8Array([77, 84, 104, 100, 0, 0, 0, 6, 0, 1, tracks.length >> 8, tracks.length & 255, PPQ >> 8, PPQ & 255]), ...tracks], { type: 'audio/midi' });
  }

  /* MPE: layers never share a channel, so the file is right whether a program splits it by track or plays it all through one sound.
     14 channels (1 speaks for all of them, 10 is drums) go round by how many notes each layer holds at once. */
  function share(by) {
    const ks = LAYERS.filter(k => by[k].some(n => !n.drum)), need = {}, floor = {};
    for (const k of ks) {
      const l = by[k].filter(n => !n.drum).sort((a, b) => a.on - b.on); let act = [], same = 0, on = -1; need[k] = floor[k] = 1;
      for (const n of l) { act = act.filter(x => x.off > n.on); act.push(n); same = n.on === on ? same + 1 : 1; on = n.on; need[k] = Math.max(need[k], act.length); floor[k] = Math.max(floor[k], same); }
    }
    const sum = () => ks.reduce((a, k) => a + need[k], 0);
    while (sum() > 14) { const k = ['drone', 'bass', 'perc', 'pad', 'counter', 'lead', 'riff'].find(k => need[k] > floor[k]); if (!k) break; need[k]--; }
    if (sum() > 14) { const all = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15]; return Object.fromEntries(ks.map(k => [k, all])); }
    const order = ['riff', 'counter', 'lead', 'drone', 'perc', 'bass', 'pad'].filter(k => ks.includes(k)); for (let i = 0; ks.length && sum() < 14; i++) need[order[i % order.length]]++;
    let c = 1; return Object.fromEntries(ks.map(k => [k, Array.from({ length: need[k] }, () => { const q = c++; if (c === 9) c = 10; return q; })]));
  }
  /* claude.ai saves only certain kinds of file, and .mid is not one, so there it goes inside a plain, uncompressed zip */
  async function zip(blob, file) {
    const u = new Uint8Array(await blob.arrayBuffer()), name = new TextEncoder().encode(file), n = u.length; let z = -1; for (const x of u) { z ^= x; for (let k = 0; k < 8; k++) z = z & 1 ? 0xEDB88320 ^ z >>> 1 : z >>> 1; } z = ~z >>> 0;
    const le = (...a) => new Uint8Array(a.flatMap(([v, w]) => Array.from({ length: w }, (_, i) => Math.floor(v / 256 ** i) & 255))), same = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [z, 4], [n, 4], [n, 4], [name.length, 2], [0, 2]];
    const a = le([0x04034b50, 4], ...same), b = le([0x02014b50, 4], [20, 2], ...same, [0, 2], [0, 2], [0, 2], [0, 4], [0, 4]);
    return new Blob([a, name, u, b, name, le([0x06054b50, 4], [0, 2], [0, 2], [1, 2], [1, 2], [b.length + name.length, 4], [a.length + name.length + n, 4], [0, 2])], { type: 'application/zip' });
  }
  return { write, onKeys, flat, zip };
});
