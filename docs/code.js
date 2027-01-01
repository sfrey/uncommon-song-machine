/* Uncommon: short song codes.
   A song is its seed plus whatever differs from what that seed gives by itself. The seed is the title, so the
   code of a plain random song is just its title. Settings follow it, packed: Patient Velvet Orchard #K35P22.
   Songs from before three-word titles have the seed in letters instead: #K7F3QM2 or #K7F3QM2-35P22.
   The lists below are read by position: add to the end of METERS, TUNINGS, DEVICES, INST, FX, NAMES and the
   Lore lists, never in the middle, or old codes will bring back other songs. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./compose.js'), require('./titles.js')); else root.Code = make(Composer, root.Titles); })(typeof self !== 'undefined' ? self : this, function (C, Titles) {
  'use strict';
  const AB = '23456789bcdfghjkmnpqrstvwxyz', N = 28n; /* no vowels, so no words; nothing that looks like something else */
  const ODD = ['meter', 'poly', 'tuning', 'inst', 'fx'], TR = C.TRACKS, L = C.Lore, NM = Object.keys(C.NAMES), clone = x => JSON.parse(JSON.stringify(x));
  const ids = l => l.map(x => x.id), M = ids(C.METERS), T = ids(C.TUNINGS), P = ids(C.DEVICES), S = ids(L.SCALES), F = ids(L.FAMILIES), X = C.FX.map(f => f.k), I = {}; TR.forEach(t => I[t] = Object.keys(C.INST[t]));
  const FLAT = [['energy', 7, 100], ['mins', 7, 2], ['evolve', 7, 100], ['surprise', 7, 100], ['tempo', 8, 1], ['root', 4, 1], ['unison', 1, 1]];

  /* the remaining pins, each as a number of hundredths (or as is, for the ones that count) */
  const SMALL = ['swing', 'reverb', 'echo', 'wow', 'even', 'stutter', 'backwards', 'bright', 'dark', 'scale'], ONES = ['scale', 'even', 'stutter', 'backwards'];

  /* a recipe without its name and without settings that do nothing */
  function tidy(r) {
    r = clone(C.fresh(r)); delete r.name; if (!r.ext) delete r.ext;
    for (const k in r.mix) { const m = r.mix[k]; if (!m.mute) delete m.mute; else m.mute = 1; if (m.vol === 1 || m.vol === undefined) delete m.vol; if (!m.inst) delete m.inst; if (!Object.keys(m).length) delete r.mix[k]; }
    for (const k of ['off', 'not']) if (r[k] && !r[k].length) delete r[k]; if (r.off) r.off = TR.filter(t => r.off.includes(t)); if (r.not) r.not = NM.filter(t => r.not.includes(t)); if (r.parts && !Object.keys(r.parts).length) delete r.parts;
    return r;
  }
  const flat = o => o && typeof o === 'object' && !Array.isArray(o) ? '{' + Object.keys(o).sort().map(k => k + ':' + flat(o[k])).join() + '}' : JSON.stringify(o);
  const same = (a, b) => flat(tidy(a)) === flat(tidy(b));
  /* what the seed gives, once the asked-for energy and the pins are in place */
  function base(seed, energy, pin) { const w = { pin }; if (energy !== undefined) w.energy = energy; return tidy(C.randomRecipe(seed, w)); }

  const check = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 100003; return AB[h % 28]; };
  function pack(seed, fields) {
    let b = 1n; const put = (v, n) => { b = b << BigInt(n) | BigInt(v); }, text = s => { const u = unescape(encodeURIComponent(s)); put(u.length, 11); for (const c of u) put(c.charCodeAt(0), 8); };
    for (const f of fields) { put(f[0], 5); for (let i = 1; i < f.length; i++) typeof f[i] === 'string' ? text(f[i]) : put(f[i][0], f[i][1]); }
    let s = ''; if (fields.length) for (; b; b /= N) s = AB[Number(b % N)] + s; const own = Titles.title(seed); if (own) return s ? own + ' #' + (check(seed + s) + s).toUpperCase() : own; return '#' + (seed + check(seed + s) + (s && '-' + s)).toUpperCase();
  }
  function write(recipe) {
    const r = tidy(recipe), seed = String(r.seed), out = [], raw = (path, v) => out.push([31, JSON.stringify([path, v === undefined ? null : v])]); if (!/^[a-z0-9]{1,12}$/.test(seed) && !Titles.title(seed)) return null;
    let b = base(seed, undefined, r.pin); if (b.energy !== r.energy) b = base(seed, r.energy, r.pin); const plain = base(seed, undefined, r.pin);
    FLAT.forEach(([k, n, q], i) => { if (r[k] === (k === 'energy' ? plain : b)[k]) return; const v = Math.round(r[k] * q); v >= 0 && v < 2 ** n && v / q === r[k] ? out.push([i + 1, [v, n]]) : raw([k], r[k]); });
    ODD.forEach((k, i) => { if (r.odd[k] === b.odd[k]) return; const v = Math.round(r.odd[k] * 100); v / 100 === r.odd[k] && v >= 0 && v < 128 ? out.push([8 + i, [v, 7]]) : raw(['odd', k], r.odd[k]); });
    if (r.ext) r.ext % 60 === 0 && r.ext / 60 < 1024 ? out.push([13, [r.ext / 60, 10]]) : raw(['ext'], r.ext);
    for (const k in r.pin) {
      const v = r.pin[k], at = l => l.indexOf(v); let m;
      if (k === 'meter' && at(M) >= 0) out.push([15, [at(M), 6]]); else if (k === 'meter' && (m = /^(\d{1,2})\/(\d{1,2})$/.exec(v))) out.push([16, [+m[1], 7], [+m[2], 7]]); else if (k === 'meter') out.push([17, String(v)]);
      else if (k === 'tuning' && at(T) >= 0) out.push([18, [at(T), 6]]); else if (k === 'tuning' && at(S) >= 0) out.push([19, [at(S), 8]]); else if (k === 'tuning' && at(F) >= 0) out.push([20, [at(F), 4]]); else if (k === 'tuning') out.push([21, String(v)]);
      else if (k === 'poly' && at(P) >= 0) out.push([22, [at(P), 5]]); else if (k === 'poly' && (m = /^p(\d{1,2})-(\d{1,2})$/.exec(v))) out.push([23, [+m[1], 7], [+m[2], 7]]); else if (k === 'fx' && at(X) >= 0) out.push([25, [at(X), 4]]);
      else if (I[k] && at(I[k]) >= 0) out.push([24, [TR.indexOf(k), 3], [at(I[k]), 6]]); else if (k === 'tone' && SMALL.includes(v)) out.push([14, [SMALL.indexOf(v), 4], [1, 7]]);
      else { const i = SMALL.indexOf(k), q = ONES.includes(k) ? 1 : 100, n = Math.round(v * q); i >= 0 && (i < 7 || k === 'scale') && typeof v === 'number' && n >= 0 && n < 128 && n / q === v ? out.push([14, [i, 4], [n, 7]]) : raw(['pin', k], v); }
    }
    for (const k in r.mix) { const m = r.mix[k], t = TR.indexOf(k); if (t < 0) { raw(['mix', k], m); continue; } if (m.mute) out.push([26, [t, 3]]); if (m.vol !== undefined) { const v = Math.round(m.vol * 50); v / 50 === m.vol && v < 128 ? out.push([27, [t, 3], [v, 7]]) : raw(['mix', k, 'vol'], m.vol); } if (m.inst) out.push([28, [t, 3], [I[k].indexOf(m.inst), 6]]); }
    if (r.off) out.push([29, [r.off.reduce((a, t) => a | 1 << TR.indexOf(t), 0), 7]]); if (r.not) r.not.forEach(t => out.push([30, [NM.indexOf(t), 7]]));
    const known = ['v', 'seed', 'odd', 'pin', 'mix', 'off', 'not', 'ext', ...FLAT.map(f => f[0])]; for (const k in r) if (!known.includes(k)) raw([k], r[k]);
    try { const c = pack(seed, out); return same(read(c), r) ? c : null; } catch (e) { return null; }
  }
  function read(code) {
    let seed, s; const w = /^([a-z][a-z\s-]+?)(?:\s*#\s*([a-z0-9]{2,}))?$/.exec(code.trim().toLowerCase()), slug = w && w[1].trim().replace(/[\s-]+/g, '-');
    if (w && Titles.title(slug)) { seed = Titles.real(slug); s = (w[2] || '').slice(1); if (s && check(seed + s) !== w[2][0]) return null; }
    else { const m = /^#?([a-z0-9]{2,13})(?:-([a-z0-9]+))?$/.exec(code.trim().toLowerCase().replace(/\s+/g, '')); if (!m) return null; seed = m[1].slice(0, -1); s = m[2] || ''; if (check(seed + s) !== m[1].slice(-1)) return null; }
    if (!s) return base(seed, undefined, {});
    let b = 0n; for (const c of s) { const i = AB.indexOf(c); if (i < 0) return null; b = b * N + BigInt(i); }
    const bits = b.toString(2).slice(1); let p = 0; const get = n => { if (p + n > bits.length) throw new Error('short'); const v = parseInt(bits.slice(p, p + n), 2); p += n; return v; }, text = () => { let u = ''; for (let n = get(11); n--;) u += String.fromCharCode(get(8)); return decodeURIComponent(escape(u)); };
    const set = [], pin = {}; let energy; const need = v => { if (v === undefined) throw new Error('unknown'); return v; };
    try {
      while (p < bits.length) {
        const t = get(5); if (t >= 1 && t <= 7) { const [k, n, q] = FLAT[t - 1], v = get(n) / q; if (k === 'energy') energy = v; else set.push([[k], v]); }
        else if (t >= 8 && t <= 12) set.push([['odd', ODD[t - 8]], get(7) / 100]); else if (t === 13) set.push([['ext'], get(10) * 60]);
        else if (t === 14) { const k = need(SMALL[get(4)]), n = get(7); if (k === 'bright' || k === 'dark') pin.tone = k; else pin[k] = ONES.includes(k) ? n : n / 100; }
        else if (t === 15) pin.meter = need(M[get(6)]); else if (t === 16) pin.meter = get(7) + '/' + get(7); else if (t === 17) pin.meter = text();
        else if (t === 18) pin.tuning = need(T[get(6)]); else if (t === 19) pin.tuning = need(S[get(8)]); else if (t === 20) pin.tuning = need(F[get(4)]); else if (t === 21) pin.tuning = text();
        else if (t === 22) pin.poly = need(P[get(5)]); else if (t === 23) pin.poly = 'p' + get(7) + '-' + get(7); else if (t === 25) pin.fx = need(X[get(4)]); else if (t === 24) { const k = need(TR[get(3)]); pin[k] = need(I[k][get(6)]); }
        else if (t === 26) set.push([['mix', need(TR[get(3)]), 'mute'], 1]); else if (t === 27) set.push([['mix', need(TR[get(3)]), 'vol'], get(7) / 50]); else if (t === 28) { const k = need(TR[get(3)]); set.push([['mix', k, 'inst'], need(I[k][get(6)])]); }
        else if (t === 29) { const n = get(7); set.push([['off'], TR.filter((_, i) => n >> i & 1)]); } else if (t === 30) set.push([['not', '+'], need(NM[get(7)])]);
        else if (t === 31) { const [path, v] = JSON.parse(text()); if (!Array.isArray(path) || path.some(k => !/^[a-z0-9]{1,12}$/i.test(k))) return null; path[0] === 'pin' ? pin[path[1]] = v : path[0] === 'energy' ? energy = v : set.push([path, v]); } else return null;
      }
      const r = base(seed, energy, pin); for (const [path, v] of set) { let o = r; if (path[1] === '+') { (r[path[0]] = r[path[0]] || []).push(v); continue; } for (const k of path.slice(0, -1)) o = o[k] = o[k] || {}; o[path[path.length - 1]] = v; }
      for (const [k, lo, hi] of [['mins', .5, 60], ['tempo', 20, 300], ['energy', 0, 1], ['evolve', 0, 1], ['surprise', 0, 1], ['root', 0, 11]]) if (!(r[k] >= lo && r[k] <= hi)) return null;
      return tidy(r);
    } catch (e) { return null; }
  }
  return { write, read, same };
});
