/* Uncommon: composer. Turns a small recipe (seed + settings) into a full list of timed notes.
   Pure and deterministic: no audio, no DOM. The same recipe always gives the same song. */
const Composer = (() => {
  'use strict';
  const NAMER = typeof Titles !== 'undefined' ? Titles : typeof require === 'function' ? require('./titles.js') : null;
  const VERSION = 1, L0re = typeof Lore !== 'undefined' ? Lore : require('./lore.js');

  /* ---------- random ---------- */
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  function Rng(key) {
    let a = hash(String(key));
    const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    f(); f();
    f.range = (lo, hi) => lo + (hi - lo) * f();
    f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
    f.pick = l => l[Math.floor(f() * l.length)];
    f.chance = p => f() < p;
    f.weighted = (l, w) => { const ws = l.map(w), sum = ws.reduce((x, y) => x + y, 0); let r = f() * sum; for (let i = 0; i < l.length; i++) { r -= ws[i]; if (r <= 0) return l[i]; } return l[l.length - 1]; };
    f.shuffle = l => { l = l.slice(); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
    return f;
  }
  const lerp = (a, b, x) => a + (b - a) * x, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const near = (odd, level, w = .17) => Math.exp(-(((odd - level) / w) ** 2)) + 1e-5;

  /* ---------- meters: groups are written in eighths (x2 = sixteenth steps), or sixteenths for /16 ---------- */
  const M = (id, odd, ...bars) => {
    const den = +id.split('/')[1].match(/\d+/)[0], k = den === 16 ? 1 : 2;
    return { id, odd, bars: bars.map(b => b.map(g => g * k)), raw: bars, den };
  };
  const METERS = [
    M('4/4', 0, [2, 2, 2, 2]), M('3/4', .1, [2, 2, 2]), M('6/8', .1, [3, 3]), M('12/8', .15, [3, 3, 3, 3]),
    M('5/4', .33, [3, 3, 2, 2]), M('8/8', .3, [3, 3, 2]), M('7/8', .42, [2, 2, 3]), M('6/4', .35, [2, 2, 2, 3, 3]), M('5/8', .5, [3, 2]),
    M('9/8', .55, [2, 2, 2, 3]), M('7/4', .55, [2, 2, 3, 2, 2, 3]), M('10/8', .55, [3, 2, 2, 3]), M('11/8', .68, [3, 3, 3, 2]), M('10/4', .7, [3, 3, 2, 2, 3, 3, 2, 2]),
    M('13/8', .78, [3, 3, 3, 2, 2]), M('15/8', .8, [2, 2, 3, 2, 2, 2, 2]), M('7/8 + 9/8', .85, [2, 2, 3], [2, 2, 2, 3]),
    M('17/8', .92, [3, 2, 2, 3, 2, 2, 3]), M('17/4', 1, [2, 2, 2, 2, 2, 2, 2, 3, 2, 2, 2, 2, 2, 2, 2, 3]), M('19/16', .97, [3, 3, 3, 3, 3, 4]), M('23/16', 1, [4, 4, 4, 4, 4, 3]),
    M('5/8 + 5/8 + 7/8', .95, [3, 2], [3, 2], [2, 2, 3])
  ];

  /* Any meter someone asks for: "n/d", or a grouping such as "3+2+2/8" */
  const splitBeats = n => { const out = []; if (n <= 3) return [n]; const threes = n % 2 ? (n > 10 ? 3 : 1) : n > 9 && n % 3 ? 2 : 0; let rest = n - threes * 3; if (!threes && n % 3 === 0 && n > 5) return Array(n / 3).fill(3); while (rest > 0) { out.push(2); rest -= 2; } for (let i = 0; i < threes; i++) out.splice(Math.round((i + 1) * out.length / threes) + 0, 0, 3); return out; };
  /* Any numerator over any denominator. A 17/9 bar has seventeen beats, each a ninth of a whole note:
     the player keeps the familiar grid and shortens every beat to 8/9 of an eighth. */
  const madeM = {};
  function getMeter(id) {
    const hit = METERS.find(m => m.id === id); if (hit) return hit; if (madeM[id]) return madeM[id];
    const bars = [], raw = [], labs = [], dens = []; let scale = 1, first = 0;
    for (const p of String(id || '').split(/\s\+\s/).slice(0, 8)) {
      const q = /^(\d{1,3}(?:\+\d{1,2})*)\/(\d{1,2})$/.exec(p.trim()); if (!q) return METERS[0]; const parts = q[1].split('+').map(Number).filter(x => x > 0), den = +q[2], n = parts.reduce((a, b) => a + b, 0); if (n < 1 || n > 99 || den < 1 || den > 64) return METERS[0];
      const base = den <= 1 ? 1 : den <= 2 ? 2 : den < 6 ? 4 : den < 12 ? 8 : 16, k = 16 / base; if (!first) { first = 1; scale = clamp(base / den, .66, 1.5); }
      let g; if (k >= 4) g = (parts.length > 1 ? parts : [n]).flatMap(x => Array(x).fill(k === 4 ? 2 : k / 2)); else g = parts.flatMap(x => x > 4 || parts.length === 1 ? splitBeats(x) : [x]);
      const u = k >= 4 ? 2 : k; bars.push(g.map(x => x * (k >= 8 ? 2 : u))); raw.push(k >= 4 && parts.length === 1 ? Array(n).fill(1) : parts.length > 1 ? parts : g); labs.push(n + '/' + den); dens.push(den);
    }
    if (!bars.length) return METERS[0]; const n = parseInt(labs[0]), pow = dens.every(d => [1, 2, 4, 8, 16, 32].includes(d));
    const odd = clamp((bars.length > 1 ? .8 : [2, 4, 8, 3, 6, 12].includes(n) ? .1 : .35 + n / 40 + (n % 2 ? .15 : 0)) + (pow ? 0 : .4), .1, 1);
    return madeM[id] = { id, odd, bars, raw, labs, den: dens[0], scale };
  }

  /* ---------- tunings ---------- */
  const edo = (n, ...steps) => steps.map(s => s * 1200 / n);
  const T = (id, odd, name, blurb, o) => Object.assign({ id, odd, name, blurb, period: 1200, step: 0, partials: 'harm' }, o);
  const TUNINGS = [
    T('12', 0, '12 equal', 'The piano’s tuning', { step: 100, scales: [['minor pentatonic', [0, 300, 500, 700, 1000]], ['dorian', [0, 200, 300, 500, 700, 900, 1000]], ['mixolydian', [0, 200, 400, 500, 700, 900, 1000]], ['lydian', [0, 200, 400, 600, 700, 900, 1100]], ['minor', [0, 200, 300, 500, 700, 800, 1000]]] }),
    T('12x', .28, '12 equal, rarer modes', 'Piano notes in less travelled scales', { step: 100, scales: [['phrygian dominant', [0, 100, 400, 500, 700, 800, 1000]], ['hungarian minor', [0, 200, 300, 600, 700, 800, 1100]], ['lydian dominant', [0, 200, 400, 600, 700, 900, 1000]], ['in scale', [0, 100, 500, 700, 800]]] }),
    T('ji5', .32, 'Just intonation', 'Pure whole-number ratios, no beating', { scales: [['just major', [0, 203.9, 386.3, 498, 702, 884.4, 1088.3]], ['just minor', [0, 203.9, 315.6, 498, 702, 813.7, 1017.6]]] }),
    T('19', .48, '19 equal', '19 steps to the octave, soft thirds', { step: 1200 / 19, scales: [['major', edo(19, 0, 3, 6, 8, 11, 14, 17)], ['minor', edo(19, 0, 3, 5, 8, 11, 13, 16)], ['dorian', edo(19, 0, 3, 5, 8, 11, 14, 16)]] }),
    T('24', .62, 'Quarter tones', '24 steps to the octave, twice a guitar’s frets', { step: 50, scales: [['neutral thirds', [0, 150, 350, 500, 700, 850, 1050]], ['rast colour', [0, 200, 350, 500, 700, 900, 1050]], ['bayati colour', [0, 150, 300, 500, 700, 800, 1000]], ['quarter-tone blues', [0, 300, 500, 550, 700, 1000]]] }),
    T('31', .6, '31 equal', 'Near-pure thirds and sevenths', { step: 1200 / 31, scales: [['septimal minor', edo(31, 0, 5, 7, 13, 18, 20, 25)], ['neutral', edo(31, 0, 5, 9, 13, 18, 22, 27)], ['harmonic lydian', edo(31, 0, 5, 10, 14, 18, 23, 25)]] }),
    T('17', .68, '17 equal', 'Bright fifths, in-between thirds', { step: 1200 / 17, scales: [['neutral', edo(17, 0, 2, 5, 7, 10, 12, 15)], ['wide minor', edo(17, 0, 3, 4, 7, 10, 11, 14)]] }),
    T('22', .74, '22 equal', 'Seven almost-even steps', { step: 1200 / 22, scales: [['porcupine', edo(22, 0, 3, 6, 9, 13, 16, 19)], ['wide pentatonic', edo(22, 0, 5, 9, 13, 18)]] }),
    T('ji7', .7, 'Septimal just', 'Ratios of 7: bluer than blue', { scales: [['septimal minor', [0, 203.9, 266.9, 498, 702, 764.9, 968.8]], ['septimal pentatonic', [0, 266.9, 498, 702, 968.8]]] }),
    T('harm', .8, 'Harmonic series', 'Overtones 8 to 14 of one low note', { scales: [['overtones', [0, 203.9, 386.3, 551.3, 702, 968.8]], ['full overtones', [0, 203.9, 386.3, 551.3, 702, 840.5, 968.8]]] }),
    T('slendro', .82, 'Slendro-like', 'Five nearly equal steps, after Javanese gamelan', { partials: 'map', scales: [['five-tone', [0, 231, 474, 717, 955]]] }),
    T('pelog', .86, 'Pelog-like', 'Uneven small and large steps, after gamelan', { partials: 'map', scales: [['five-tone', [0, 120, 270, 675, 790]], ['seven-tone', [0, 120, 270, 540, 675, 790, 950]]] }),
    T('7', .9, '7 equal', 'Seven identical steps, neither major nor minor', { step: 1200 / 7, partials: 'map', scales: [['even seven', edo(7, 0, 1, 2, 3, 4, 5, 6)], ['five of seven', edo(7, 0, 1, 2, 4, 5)]] }),
    T('10', .95, '10 equal', 'Wide 120-cent steps', { step: 120, partials: 'map', scales: [['bright five', edo(10, 0, 2, 3, 6, 8)], ['floating six', edo(10, 0, 2, 3, 4, 6, 8)]] }),
    T('bp', 1, 'Bohlen–Pierce', 'No octaves: repeats at 3 to 1 instead', { period: 1901.955, step: 1901.955 / 13, partials: 'odd', scales: [['lambda', [0, 2, 3, 4, 6, 7, 9, 10, 12].map(s => s * 1901.955 / 13)]] })
  ];

  /* Every other tuning someone can ask for: a named scale or tradition, any equal division ("edo41", or "ed13:1902"
     for 13 steps to a 1902-cent period), a stretch of the harmonic series ("h8-16"), or a list of cents
     ("c|Name|1200|0,150,350,..."). */
  const made = {};
  function getTuning(id) {
    id = String(id || ''); const hit = TUNINGS.find(t => t.id === id); if (hit) return hit; if (made[id]) return made[id]; const keep = t => made[id] = t;
    const sc = L0re.SCALES.find(x => x.id === id); if (sc) return keep(T(id, sc.odd, sc.name, sc.group, { step: sc.step, period: sc.period || 1200, partials: sc.partials || 'harm', scales: [[sc.name.toLowerCase(), sc.cents]] }));
    const fm = L0re.FAMILIES.find(x => x.id === id); if (fm) return keep(T(id, fm.odd, fm.name, 'Moves between several of its scales', { step: fm.step, scales: fm.of.map(k => { const x = L0re.SCALES.find(y => y.id === k); return [x.name.replace(/^(Maqam|Makam|Dastgah|Raga|Just) /, ''), x.cents]; }) }));
    let q = /^h(\d{1,3})-(\d{1,3})$/.exec(id); if (q && +q[2] > +q[1] + 1 && +q[1] > 0) { const a = +q[1], b = Math.min(+q[2], a * 2), all = []; for (let i = a; i < Math.max(b, a + 3) && i < a * 2; i++) all.push(1200 * Math.log2(i / a)); const n = all.length, few = n > 9 ? all.filter((_, i) => i === 0 || Math.floor(i * 8 / n) !== Math.floor((i - 1) * 8 / n)) : all; if (few.length >= 3) return keep(T(id, .85, 'Harmonics ' + a + ' to ' + b, 'A stretch of the overtone series', { scales: [['overtones', few]] })); }
    q = /^c\|([^|]{0,40})\|([\d.]+)\|([\d.,]+)$/.exec(id); if (q) { const per = clamp(+q[2] || 1200, 500, 3000), c = [...new Set(q[3].split(',').map(Number).filter(x => x >= 0 && x < per - 5))].sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > 4).slice(0, 24); if (c.length >= 3) { if (c[0] > 0) c.unshift(0); return keep(T(id, .7, q[1] || 'Your own scale', c.length + ' notes you asked for', { period: per, scales: [['as asked', c]] })); } }
    q = /^ed(?:o)?(\d{1,3})(?::(\d+(?:\.\d+)?))?$/.exec(id); const n = q ? +q[1] : 0, per = q && q[2] ? clamp(+q[2], 500, 3000) : 1200; if (n < 3 || n > 400) return TUNINGS[0];
    const st = per / n, near = l => [...new Set(l.map(c => Math.round(c / st)))].filter(x => x < n).map(x => x * st), err = Math.abs(Math.round(702 / st) * st - 702), some = l => { const x = near(l); return x.length >= 3 ? x : Array.from({ length: n }, (_, i) => i * st); };
    if (per !== 1200) { const m = Math.min(9, n); return keep(T(id, 1, n + ' equal steps to ' + (2 ** (per / 1200)).toFixed(2).replace(/\.?0+$/, '') + ':1', 'A period that isn’t an octave', { period: per, step: st, partials: 'map', scales: [['even', [...new Set(Array.from({ length: m }, (_, i) => Math.round(i * n / m)))].map(x => x * st)]] })); }
    return keep(T(id, clamp(.4 + err / 60 + (n < 12 ? .2 : 0), .4, 1), n + ' equal', n + ' equal steps to the octave', { step: st, partials: err > 14 ? 'map' : 'harm', scales: [['neutral', some([0, 200, 350, 500, 700, 850, 1050])], ['major-like', some([0, 200, 386, 498, 702, 884, 1088])], ['minor-like', some([0, 200, 316, 498, 702, 800, 1000])]] }));
  }

  /* Partials that fit the tuning: this is why an odd tuning can still ring sweetly. */
  function partialsFor(tun, ratios) {
    if (tun.partials === 'odd') return ratios.map((r, i) => i * 2 + 1);
    if (tun.partials !== 'map') return ratios.slice();
    const sc = tun.scales[tun.scales.length - 1][1], pool = [];
    for (let o = 0; o < 5; o++) for (const c of sc) pool.push(c + o * tun.period);
    return ratios.map(r => { const c = 1200 * Math.log2(r); let b = pool[0]; for (const p of pool) if (Math.abs(p - c) < Math.abs(b - c)) b = p; return 2 ** (b / 1200); });
  }

  /* Sensory roughness of two tones (Plomp-Levelt, after Sethares), as a table by interval. */
  const roughCache = {};
  function roughTable(tun) {
    if (roughCache[tun.id]) return roughCache[tun.id];
    const ps = partialsFor(tun, [1, 2, 3, 4, 5, 6]), out = new Float32Array(361), f0 = 262;
    for (let i = 0; i <= 360; i++) {
      const k = 2 ** (i / 120); let d = 0;
      ps.forEach((p, a) => ps.forEach((q, b) => {
        const f1 = f0 * p, f2 = f0 * k * q, lo = Math.min(f1, f2), x = Math.abs(f1 - f2) * .24 / (.021 * lo + 19);
        d += .75 ** (a + b) * (Math.exp(-3.5 * x) - Math.exp(-5.75 * x));
      }));
      out[i] = d;
    }
    return roughCache[tun.id] = out;
  }
  const rough = (tun, cents) => { const t = roughTable(tun); return t[clamp(Math.round(Math.abs(cents) / 10), 0, 360)]; };

  /* ---------- instruments (names shared with the synth) ---------- */
  const INST = {
    riff: { guitar: 0, epiano: 0, clav: .1, organ: .1, marimba: .32, koto: .38, kalimba: .45, reeds: .45, toy: .55, voxstab: .68, metallo: .66, prepared: .78, glassbars: .82, birds: .97, bowls: .92, kora: .42 },
    counter: { epiano: 0, guitar: .05, clav: .1, marimba: .3, koto: .4, kalimba: .45, toy: .55, metallo: .65, glassbars: .8, prepared: .78, bowls: .92, birds: .97, bubbles: .88, kora: .42 },
    bass: { ebass: 0, synthbass: .1, fmbass: .35, tuba: .5, gongbass: .78, jawharp: .88 },
    lead: { synthlead: 0, fuzzlead: .12, flute: .2, clarinet: .4, fiddle: .48, vox: .6, theremin: .72, saw: .85, glass: .85, duduk: .52 },
    drone: { pad: 0, strings: .08, organpad: .15, harmonium: .42, choir: .4, hurdy: .65, glassdrone: .7, bowldrone: .9, wind: .82, hum: .97 },
    drums: { kit: 0, machine: .1, brushes: .2, clay: .52, junk: .8, water: .95, typewriter: .9 },
    perc: { shaker: 0, conga: .1, clave: .25, woodblocks: .4, metalpipes: .68, drops: .85, frogs: .97, kashaka: .3 }
  };
  /* Sounds and effects added after titles became songs, each with its batch of title words (MORE in titles.js). A title
     must always bring back the same music, so these are picked at random only when the title has a word from their batch
     or a later one. Asked for, or chosen in Layers, they play in any song. */
  const LATER = { kashaka: 1, kora: 1, duduk: 1, swell: 1 };
  const NAMES = {
    guitar: 'Overdriven guitar', epiano: 'Electric piano', clav: 'Clavinet', organ: 'Organ', marimba: 'Marimba', koto: 'Zither', kalimba: 'Thumb piano', reeds: 'Reed organ', toy: 'Toy keyboard', voxstab: 'Sung syllables', metallo: 'Bronze bars', prepared: 'Prepared piano', glassbars: 'Glass bars', bowls: 'Cloud bowls', birds: 'Tuned birdsong', bubbles: 'Tuned bubbles', wind: 'Tuned wind', hum: 'Machine hum', typewriter: 'Typewriter and doors', frogs: 'Tuned frogs',
    ebass: 'Bass guitar', synthbass: 'Synth bass', fmbass: 'FM bass', tuba: 'Low brass', gongbass: 'Gongs', jawharp: 'Jaw harp', synthlead: 'Synth lead', fuzzlead: 'Fuzz lead', flute: 'Flute', clarinet: 'Clarinet', fiddle: 'Fiddle', vox: 'Voice', theremin: 'Theremin', saw: 'Musical saw', glass: 'Glass harmonica',
    pad: 'Warm pad', strings: 'Strings', organpad: 'Soft organ', harmonium: 'Harmonium', choir: 'Choir', hurdy: 'Hurdy-gurdy', glassdrone: 'Rubbed glass', bowldrone: 'Singing bowls',
    kit: 'Drum kit', machine: 'Drum machine', brushes: 'Brushes', clay: 'Clay pots', junk: 'Scrap metal', water: 'Water drums', shaker: 'Shaker', conga: 'Hand drums', clave: 'Clave', woodblocks: 'Wood blocks', metalpipes: 'Metal pipes', drops: 'Droplets', kashaka: 'Kashakas', kora: 'Kora', duduk: 'Duduk'
  };
  const TRACKS = ['drums', 'perc', 'bass', 'riff', 'counter', 'lead', 'drone'];
  const TRACK_NAMES = { drums: 'Drums', perc: 'Percussion', bass: 'Bass', riff: 'Riff', counter: 'Second riff', lead: 'Melody', drone: 'Drone' };

  /* ---------- rhythm devices for the second riff ---------- */
  const DEVICES = [
    { id: 'arp', odd: 0, name: 'Arpeggio' }, { id: 'p32', odd: .28, name: '3 against 2', n: 3, m: 2 }, { id: 'hocket', odd: .4, name: 'Interlocking halves' },
    { id: 'p43', odd: .5, name: '4 against 3', n: 4, m: 3 }, { id: 'meter', odd: .62, name: 'Loops of different lengths' }, { id: 'p54', odd: .72, name: '5 against 4', n: 5, m: 4 },
    { id: 'phase', odd: .8, name: 'Phasing copy' }, { id: 'p74', odd: .9, name: '7 against 4', n: 7, m: 4 }, { id: 'canon', odd: 1, name: 'Tempo canon' }
  ];
  const getDevice = id => { const d = DEVICES.find(x => x.id === id); if (d) return d; const q = /^p(\d+)-(\d+)$/.exec(id || ''); return q ? { id, odd: .8, name: q[1] + ' against ' + q[2], n: +q[1], m: +q[2] } : DEVICES[0]; };
  const SWINGS = [{ odd: 0, r: .5, name: '' }, { odd: .3, r: .62, name: 'swung' }, { odd: .6, r: .6, name: 'quintuplet swing' }, { odd: .9, r: .571, name: 'septuplet swing' }];

  /* ---------- effects ---------- */
  const FX = [
    { k: 'chorus', odd: 0, name: 'Chorus' }, { k: 'drive', odd: .1, name: 'Drive' }, { k: 'trem', odd: .35, name: 'Cross-rhythm tremolo' }, { k: 'phaser', odd: .3, name: 'Phaser' },
    { k: 'wah', odd: .5, name: 'Rhythmic filter' }, { k: 'ring', odd: .8, name: 'Ring modulator, tuned to the key' }, { k: 'crush', odd: .75, name: 'Bit crusher' },
    { k: 'swell', odd: .55, name: 'Reverse echo' }
  ];

  /* ---------- presets ---------- */
  const PRESETS = [
    { id: 'loops', name: 'Quarter-tone loops', by: 'Angine de Poitrine, King Gizzard', set: { energy: .85, evolve: .3, surprise: .45, tempo: 128, odd: { meter: .7, poly: .4, tuning: .62, inst: .1, fx: .45 }, pin: { tuning: '24' }, unison: 1 } },
    { id: 'gamelan', name: 'Interlocking bronze', by: 'Balinese and Javanese gamelan', set: { energy: .55, evolve: .4, surprise: .4, tempo: 112, odd: { meter: .1, poly: .45, tuning: .84, inst: .7, fx: .1 }, pin: { tuning: 'pelog', poly: 'hocket', riff: 'metallo', bass: 'gongbass' } } },
    { id: 'partch', name: 'Home-made orchestra', by: 'Harry Partch', set: { energy: .5, evolve: .6, surprise: .5, tempo: 104, odd: { meter: .6, poly: .45, tuning: .8, inst: .9, fx: .15 }, pin: { tuning: 'harm' } } },
    { id: 'phase', name: 'Slow phasing', by: 'Steve Reich', set: { energy: .5, evolve: .2, surprise: .05, tempo: 132, odd: { meter: .15, poly: .8, tuning: .05, inst: .3, fx: .1 }, pin: { meter: '12/8', poly: 'phase', riff: 'marimba' } } },
    { id: 'aksak', name: 'Uneven dance', by: 'Balkan dance music, Bartók, Brubeck', set: { energy: .75, evolve: .5, surprise: .35, tempo: 138, odd: { meter: .65, poly: .2, tuning: .28, inst: .35, fx: .1 }, pin: {} } },
    { id: 'canon', name: 'Impossible ratios', by: 'Conlon Nancarrow', set: { energy: .65, evolve: .6, surprise: .6, tempo: 120, odd: { meter: .35, poly: 1, tuning: .3, inst: .65, fx: .2 }, pin: { poly: 'canon' } } },
    { id: 'bp', name: 'No octaves', by: 'Bohlen, Mathews and Pierce', set: { energy: .4, evolve: .5, surprise: .3, tempo: 96, odd: { meter: .4, poly: .4, tuning: 1, inst: .5, fx: .4 }, pin: { tuning: 'bp', lead: 'clarinet' } } },
    { id: 'drone', name: 'Pure drones', by: 'La Monte Young, Éliane Radigue', set: { energy: .1, evolve: .25, surprise: .05, tempo: 66, odd: { meter: .4, poly: .3, tuning: .75, inst: .75, fx: .35 }, pin: { tuning: 'ji7' } } },
    { id: 'prog', name: 'Knotty prog', by: 'King Crimson, Frank Zappa', set: { energy: .85, evolve: .85, surprise: .75, tempo: 126, odd: { meter: .85, poly: .62, tuning: .15, inst: .2, fx: .4 }, pin: {} } },
    { id: 'broken', name: 'Broken machines', by: 'Aphex Twin, Autechre', set: { energy: .7, evolve: .7, surprise: .85, tempo: 142, odd: { meter: .5, poly: .7, tuning: .5, inst: .6, fx: .95 }, pin: {} } }
  ];

  /* the scales someone can choose within a tuning. Its own come first, numbered from 0; familiar ones fitted to its
     steps are numbered from 64. Recipes and song codes keep the number, so only ever add at the end of a list */
  const MODES = [['major', [0, 204, 386, 498, 702, 884, 1088]], ['minor', [0, 204, 316, 498, 702, 814, 1018]], ['dorian', [0, 204, 316, 498, 702, 884, 1018]], ['phrygian', [0, 112, 316, 498, 702, 814, 1018]], ['lydian', [0, 204, 386, 590, 702, 884, 1088]], ['mixolydian', [0, 204, 386, 498, 702, 884, 1018]], ['harmonic minor', [0, 204, 316, 498, 702, 814, 1088]], ['major pentatonic', [0, 204, 386, 702, 884]], ['minor pentatonic', [0, 316, 498, 702, 1018]]];
  function scalesOf(id) {
    const t = getTuning(id), own = t.scales.map((s, i) => ({ i, name: s[0], s })), n = 1200 / t.step;
    if (t.id === 'ji5') return [...own, ...MODES.slice(2).map((s, i) => ({ i: 66 + i, name: s[0], s }))];
    if (t.period !== 1200 || !t.step || t.partials === 'map' || Math.abs(n - Math.round(n)) > .01 || L0re.SCALES.some(x => x.id === t.id) || L0re.FAMILIES.some(x => x.id === t.id)) return own;
    const has = new Set(own.map(o => o.name)); return [...own, ...MODES.map(([name, c], i) => ({ i: 64 + i, name, s: [name, c.map(x => Math.round(x / t.step) * t.step)] })).filter(o => !has.has(o.name) && new Set(o.s[1]).size === o.s[1].length)];
  }
  const scaleNamed = (id, name) => (scalesOf(id).find(o => o.name === name) || { s: getTuning(id).scales[0] }).s;

  /* the keys a title can draw by itself (asking for an energy changes the draw). A recipe in any other key was asked for;
     when the key asked for happens to be one of these, the recipe says so with `keyed`. */
  const drawn = seed => [randomRecipe(seed).root, randomRecipe(seed, { energy: .5 }).root];

  /* A random recipe. Usually one or two sides of the music are odd, sometimes all.
     `want` holds whatever the listener asked for; everything else stays random. */
  /* want.pool: tunings that suit a request which named none; each new song takes one of them */
  function randomRecipe(seed, want = {}) {
    const r = Rng(seed + ':recipe'), dims = r.shuffle(['meter', 'poly', 'tuning', 'inst', 'fx']);
    const count = r.weighted([1, 2, 3, 4, 5], n => [0, .18, .32, .24, .15, .11][n]);
    const odd = {}; dims.forEach((d, i) => odd[d] = +(i < count ? r.range(.45, 1) : r.range(0, .22)).toFixed(2));
    const energy = want.energy !== undefined ? want.energy : +r.range(.15, .95).toFixed(2);
    const out = { v: VERSION, seed, mins: 4, evolve: +r.range(.15, .9).toFixed(2), surprise: +r.range(.1, .75).toFixed(2), energy, tempo: Math.round(lerp(70, 132, energy) + r.range(-14, 18)), root: r.int(0, 11), unison: r.chance(.3) ? 1 : 0 };
    for (const k in want) if (k !== 'odd' && k !== 'pin' && k !== 'pool' && want[k] !== undefined) out[k] = want[k];
    out.odd = Object.assign(odd, want.odd); out.pin = Object.assign({}, want.pin); if (want.pool && want.pool.length && !out.pin.tuning) out.pin.tuning = Rng(seed + ':pool').pick(want.pool); out.mix = {}; delete out.vol; for (const k in want.vol || {}) out.mix[k] = { vol: want.vol[k] };
    if (want.root !== undefined && drawn(seed).includes(want.root)) out.keyed = 1;
    if (out.pin.meter) out.odd.meter = getMeter(out.pin.meter).odd; if (out.pin.tuning) out.odd.tuning = getTuning(out.pin.tuning).odd; if (out.pin.poly) out.odd.poly = getDevice(out.pin.poly).odd;
    return out;
  }

  /* ---------- scale helper ---------- */
  function Scale(tun, scale, tonic) {
    const c = scale[1], k = c.length;
    const o = {
      tun, name: scale[0], k, tonic,
      cents: d => c[((d % k) + k) % k] + tun.period * Math.floor(d / k),
      hz: (d, off = 0) => tonic * 2 ** ((o.cents(d) + (off || 0)) / 1200),
      nearCents: x => { let b = 0, e = 1e9; const m = Math.floor(x / tun.period) * k; for (let d = m - 1; d <= m + k + 1; d++) { const q = Math.abs(o.cents(d) - x); if (q < e) { e = q; b = d; } } return b; },
      /* the same pitch class, moved by whole periods to sit closest to hz */
      place: (d, hz) => { const x = 1200 * Math.log2(hz / tonic); return d + k * Math.round((x - o.cents(d)) / tun.period); }
    };
    o.chords = []; // best three-note chord on each degree
    for (let d = 0; d < k; d++) {
      let best = [];
      for (let a = 1; a < k * 2; a++) for (let b = a + 1; b < k * 2; b++) {
        const x = o.cents(d + a) - o.cents(d), y = o.cents(d + b) - o.cents(d);
        if (x < 230 || y - x < 190 || y > tun.period - 130) continue;
        const s = rough(tun, x) + rough(tun, y) + rough(tun, y - x) + (Math.abs(y - 702) < 30 || Math.abs(x - 702) < 30 || tun.partials !== 'harm' ? 0 : .25);
        best.push([s, [d, d + a, d + b]]);
      }
      best.sort((p, q) => p[0] - q[0]);
      o.chords.push(best.length ? { s: best[0][0], alt: best.slice(0, 3).filter(z => z[0] < best[0][0] + .35).map(z => z[1]) } : { s: 9, alt: [[d]] });
    }
    /* how rough degree d is against a chord, octave-free */
    o.clash = (d, chord) => { let s = 0; for (const c2 of chord) { let x = Math.abs(o.cents(d) - o.cents(c2)) % tun.period; if (tun.period === 1200) x = Math.min(x, 1200 - x) || 0; s = Math.max(s, x < 8 ? 0 : rough(tun, x)); } return s; };
    o.fit = (d, chord) => { let b = d, e = 1e9; for (let i = -2; i <= 2; i++) { const s = o.clash(d + i, chord) * 2 + Math.abs(i) * .22; if (s < e) { e = s; b = d + i; } } return b; };
    return o;
  }

  /* ---------- theme: a set of loops that belong together ---------- */
  const euclid = (k, n, rot = 0) => { const a = []; for (let i = 0; i < n; i++) a.push(((i + rot) * k) % n < k ? 1 : 0); return a; };
  const lenOf = g => g.reduce((a, b) => a + b, 0);

  function rhythmCell(size, density, r) {
    const on = [0];
    for (let i = 1; i < size; i++) if (r.chance(i % 2 ? density * .38 : density * .95)) on.push(i);
    if (on.length === 1 && size > 3 && r.chance(density + .3)) on.push(size === 6 ? r.pick([3, 4]) : 2);
    return on;
  }
  function barRhythm(groups, density, r, cells) {
    const out = []; let at = 0;
    groups.forEach((g, i) => {
      if (!cells[g] || r.chance(.16)) cells[g] = rhythmCell(g, density, r);
      cells[g].forEach(s => { if (s || i === 0 || r.chance(.9)) out.push({ s: at + s, strong: s === 0 }); });
      at += g;
    });
    return out;
  }
  function walk(rh, len, sc, chord, centre, r, o) {
    let d = o.start !== undefined ? o.start : sc.fit(centre + r.pick([0, 0, 2]), chord), dir = r.chance(.5) ? 1 : -1;
    return rh.map((n, i) => {
      const next = i + 1 < rh.length ? rh[i + 1].s : len, dur = next - n.s;
      if (i) { const x = r(); if (x < .22) { /* repeat */ } else if (x < .8) d += dir; else d += dir * 2; if (r.chance(.3)) dir = -dir; }
      if (d > centre + o.span) { d = centre + o.span - 1; dir = -1; } if (d < centre - o.span) { d = centre - o.span + 1; dir = 1; }
      if (n.strong || dur > 3) d = sc.fit(d, chord);
      let off = 0;
      /* approach the next strong note from one small step away */
      if (sc.tun.step && !n.strong && dur <= 2 && next < len && rh[i + 1].strong && r.chance(o.approach)) off = -sc.tun.step * (sc.tun.step < 45 ? 2 : 1);
      return { s: n.s, d: Math.max(.6, dur * r.pick(o.gate)), deg: d, off, v: n.strong ? 1 : r.range(.62, .82), strong: n.strong };
    });
  }
  /* four-bar sentences: same, same, same, turn-around */
  const FORMS = [['A', 'A', 'A', 'B'], ['A', 'B', 'A', 'C'], ['A', 'A', 'B', 'A'], ['A', 'B', 'A', 'B']];

  function makeTheme(R, key, meter, tun, scale, tonic, R0) {
    const r = Rng(R.seed + ':theme:' + key), sc = Scale(tun, scale, tonic), bars = [];
    const one = meter.bars.reduce((a, b) => a + lenOf(b), 0), reps = one <= 12 ? 8 : one >= 40 ? 2 : 4, vast = one > 90;
    const nb = vast ? Math.max(2, meter.bars.length) : Math.max(reps, meter.bars.length * 2);
    for (let i = 0; i < nb; i++) bars.push(meter.bars[i % meter.bars.length]);
    /* harmony: some songs sit on one chord, some move between the smoothest ones */
    const good = sc.chords.map((c, d) => [c.s, d]).filter(x => x[1]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 3);
    const still = r.chance(tun.odd > .5 ? .5 : .28) || R.energy < .2, roots = [0];
    while (roots.length < 4) roots.push(still ? 0 : r.pick([0, ...good, ...good]));
    if (!still && roots.every(x => !x)) roots[2] = good[0] || 0;
    const voicing = {}, chordOf = d => voicing[d] || (voicing[d] = r.pick(sc.chords[d].alt.slice(0, d ? 1 : 2)));
    const chords = bars.map((_, i) => chordOf(roots[Math.floor(i * 4 / nb)]));
    const form = r.pick(FORMS), dens = lerp(.25, .72, R.energy) * r.range(.8, 1.15);
    const reg = sc.place(0, 262);
    /* riff */
    const cells = {}, cache = {}, centre = reg + r.int(-1, 2), approach = tun.id === '24' ? .6 : tun.odd > .4 ? .3 : .12, gate = r.pick([[.9], [.5, .9], [.45], [1.1]]);
    const riff = bars.map((g, i) => {
      const lab = form[i % 4] + (i % meter.bars.length) + (form[i % 4] === 'A' ? '' : i >> 2), L = lenOf(g);
      if (cache[lab]) return cache[lab];
      const base = form[i % 4] !== 'A' && cache['A' + (i % meter.bars.length)];
      let pat;
      if (base && r.chance(.75)) { /* a turn-around: keep the opening, change the ending */
        const cut = L * r.pick([.5, .6]), head = base.filter(n => n.s < cut), last = head.length ? head[head.length - 1].deg : centre;
        pat = head.concat(walk(barRhythm(g, dens * 1.15, r, Object.assign({}, cells)).filter(n => n.s >= cut), L, sc, chords[i], centre, r, { span: 4, approach, gate, start: last }));
      } else pat = walk(barRhythm(g, dens, r, cells), L, sc, chords[i], centre, r, { span: 4, approach, gate });
      return cache[lab] = pat;
    });
    /* bass */
    const bassUnison = R.unison && R.energy > .4, bcells = {};
    const bass = bars.map((g, i) => {
      const L = lenOf(g), ch = chords[i];
      if (bassUnison) return riff[i].filter(n => n.strong || n.d > 1).map(n => ({ s: n.s, d: n.d, deg: n.deg, off: n.off, v: n.v, uni: 1 }));
      const rh = barRhythm(g, dens * .5, r, bcells), alt = ch.find((c, j) => j && Math.abs(sc.cents(c) - sc.cents(ch[0]) - 702) < 45) || ch[ch.length - 1];
      return rh.map((n, j) => ({ s: n.s, d: ((j + 1 < rh.length ? rh[j + 1].s : L) - n.s) * .92, deg: n.s === 0 ? ch[0] : n.strong ? r.pick([ch[0], ch[0], alt]) : r.pick([ch[0], alt]), off: 0, v: n.s === 0 ? 1 : n.strong ? .85 : .65 }));
    });
    /* second riff */
    const dev = R.pin.poly ? getDevice(R.pin.poly) : r.weighted(DEVICES, d => near(d.odd, clamp(R.odd.poly + r.range(-.12, .12), 0, 1)));
    const hi = sc.place(0, 415), counter = { dev };
    if (dev.id === 'arp') counter.bars = bars.map((g, i) => { const ch = chords[i], out = [], L = lenOf(g); for (let s = 0, j = 0; s < L; s += 2, j++) out.push({ s, d: 1.8, deg: sc.place(ch[[0, 1, 2, 1][j % 4] % ch.length], 440) + 0, off: 0, v: j ? .7 : .95 }); return out; });
    else if (dev.id === 'hocket') counter.bars = bars.map((g, i) => { const used = new Set(riff[i].map(n => n.s)), out = [], L = lenOf(g); let d = hi; for (let s = 0; s < L; s++) if (!used.has(s) && (s % 2 || r.chance(.6)) && r.chance(.45 + dens * .5)) { d = sc.fit(clamp(d + r.pick([-1, 1, 1, -1, 2]), hi - 3, hi + 4), chords[i]); out.push({ s, d: 1.4, deg: d, off: 0, v: .78 }); } return out; });
    else if (dev.n) counter.poly = { n: dev.n, m: dev.m, order: r.pick([[0, 1, 2], [0, 2, 1], [2, 1, 0], [0, 1, 2, 1]]) };
    else if (dev.id === 'meter') { const L0 = lenOf(bars[0]), L = r.pick([5, 7, 9, 10, 11, 13].filter(x => L0 % x)), rh = barRhythm(L > 7 ? [3, 3, L - 6] : [3, L - 3], .5, r, {}); counter.loop = { len: L, notes: walk(rh, L, sc, chords[0], hi, r, { span: 3, approach: 0, gate: [.9] }) }; }
    else counter.follow = dev.id; // phase, canon: a copy of the riff
    if (dev.id === 'canon') counter.ratio = r.pick([[4, 3], [5, 4], [3, 2]]);
    /* melody: longer, singable, breathes in the last bar */
    const mel = R0.motif || (R0.motif = [r.pick([1, 2, -1]), r.pick([1, -1, -2]), r.pick([-1, 1, 2])]), lreg = sc.place(0, 587);
    let ld = sc.fit(lreg + r.int(0, 2), chords[0]);
    const lead = bars.map((g, i) => {
      const out = [], L = lenOf(g); let at = 0, q = i % 4;
      const starts = []; g.forEach((x, j) => { if (j === 0 || r.chance(lerp(.35, .7, R.energy))) starts.push(at); if (x >= 4 && r.chance(.25 + .2 * R.energy)) starts.push(at + 2 + 2 * (x > 5 && r.chance(.5))); at += x; });
      starts.sort((a, b) => a - b);
      if (q === 3) starts.splice(Math.ceil(starts.length / 2));
      starts.forEach((s, j) => {
        ld += j < 3 && q !== 1 ? mel[j] : r.pick([-1, 1, -1, 1, 0, 2, -2]);
        ld = clamp(ld, lreg - 3, lreg + 5);
        const nx = j + 1 < starts.length ? starts[j + 1] : q === 3 ? s + 8 : L, d = nx - s;
        if (d > 2 || j === 0) ld = sc.fit(ld, chords[i]);
        out.push({ s, d: d * .97, deg: ld, off: 0, v: j ? .8 : .95, grace: r.chance(.22) ? r.pick([-1, 1]) : 0 });
      });
      return out;
    });
    /* drums: alternate low and high hits over the groups, so any meter gets a backbeat */
    const straight = R.odd.poly > .55 && meter.odd > .3 && r.chance(.4); // drums keep 4/4 under an odd riff
    const dcells = {}, dr = bars.map((g, i) => {
      const out = [], L = lenOf(g); let at = 0;
      if (straight) return null;
      const calm = R.energy < .35;
      g.forEach((x, j) => {
        const back = j % 2 === 1 || (g.length === 1);
        const lastOdd = g.length % 2 && j === g.length - 1 && g.length > 1;
        if (!back) out.push({ s: at, p: 'lo', v: j ? .85 : 1 }); else out.push({ s: at, p: 'hi', v: .92 });
        if (lastOdd && x > 3) out.push({ s: at + (x === 6 ? 4 : 2), p: 'hi', v: .8 });
        if (!dcells[x]) dcells[x] = [r.chance(dens * .55), r.chance(dens * .5), r.int(1, Math.max(1, x - 1))];
        if (dcells[x][0] && x > 3) out.push({ s: at + x - 2 + (x === 6 ? -1 : 0), p: 'lo', v: .6 });
        if (dcells[x][1]) out.push({ s: at + dcells[x][2], p: 'gh', v: .35 });
        for (let s = 0; s < x; s += calm ? 4 : 2) out.push({ s: at + s, p: 'ti', v: s ? .5 : .75 });
        if (R.energy > .75 && x > 3) out.push({ s: at + x - 1, p: 'ti', v: .32 });
        at += x;
      });
      return out;
    });
    const beat44 = [[0, 'lo', 1], [4, 'hi', .95], [8, 'lo', .9], [10, 'lo', .6], [12, 'hi', .95], ...[0, 2, 4, 6, 8, 10, 12, 14].map(s => [s, 'ti', s % 4 ? .45 : .7])];
    /* percussion */
    const L0 = lenOf(bars[0]), pc = {};
    if (R.odd.poly > .45 && r.chance(.6)) { const n = r.pick(R.odd.poly > .75 ? [5, 7, 3, 4] : [3, 4, 5]); pc.even = n; }
    else { const n = R.odd.poly > .55 && r.chance(.5) ? r.pick([7, 9, 11, 13].filter(x => x !== L0)) : L0; pc.euc = euclid(clamp(Math.round(n * r.range(.28, .5)), 2, 11), n, r.int(0, 3)); }
    if (R.pin.even) { delete pc.euc; pc.even = R.pin.even; }
    return { key, meter, sc, bars, chords, riff, bass, counter, lead, dr, beat44: straight ? beat44 : null, pc, still };
  }

  function mutate(pat, r, amt, sc, chord) {
    return pat.map(n => {
      if (!r.chance(amt)) return n;
      const m = Object.assign({}, n), x = r();
      if (x < .5) m.deg = sc.fit(n.deg + r.pick([-1, 1, 2, -2]), chord); else if (x < .7 && !n.strong) m.v = 0; else if (x < .85) m.d = n.d * .5; else m.v = Math.min(1, n.v * 1.2);
      return m;
    }).filter(n => n.v > 0);
  }

  /* ---------- the song ---------- */
  /* Titles pair any first word with any second, so every pair has to read kindly:
     no body parts, no creatures, nothing that suggests harm, illness, darkness or insult. */
  const W1 = ['Zigzag', 'Borrowed', 'Polite', 'Winding', 'Velvet', 'Mellow', 'Left-Handed', 'Inside-Out', 'Patient', 'Magnetic', 'Spare', 'Curious', 'Folding', 'Elastic', 'Misplaced', 'Tidal', 'Woollen', 'Sideways', 'Provisional', 'Eleventh', 'Buttered', 'Second-Hand', 'Moonlit', 'Generous'];
  const W2 = ['Kettle', 'Staircase', 'Spoons', 'Parade', 'Umbrella', 'Clockwork', 'Orchard', 'Telephone', 'Teapot', 'Carousel', 'Harbour', 'Accordion', 'Pinwheel', 'Compass', 'Bicycle', 'Lantern', 'Lighthouse', 'Satellite', 'Ladder', 'Mirror', 'Windmill', 'Weather', 'Cathedral', 'Postcard'];
  /* new songs carry their title as their seed; older ones still get their two-word name */
  const songName = seed => { const own = NAMER && NAMER.title(seed); if (own) return own; const r = Rng(seed + ':name'); return r.pick(W1) + ' ' + r.pick(W2); };
  /* Older versions could make unsettling titles. Songs saved under one get a new title;
     only exact generated pairs match, so a name someone typed is left alone. */
  const RETIRED = { Lopsided: 'Zigzag', Crooked: 'Winding', Hollow: 'Mellow', 'Upside-Down': 'Inside-Out', Nervous: 'Curious', Unlit: 'Moonlit', Moth: 'Teapot', Teeth: 'Pinwheel', Elbow: 'Windmill', Pudding: 'Lighthouse' };
  const kindName = n => { const q = /^(\S+) (Teeth|Elbow|Moth)( \(take\))?$/.exec(n || ''); if (!q) return n; const a = RETIRED[q[1]] || q[1]; return W1.includes(a) ? a + ' ' + RETIRED[q[2]] + (q[3] || '') : n; };

  /* does this look like a title made here? (typos in one word are fine) */
  /* the name to show for a stored song: one still carrying its old generated name takes the seed's new title */
  const nameOf = (n, seed) => { const k = kindName(n); if (!k) return k; const r = Rng(seed + ':name'), was = r.pick(W1) + ' ' + r.pick(W2), t = / \(take\)$/.test(k) ? ' (take)' : ''; return k === was + t ? songName(seed) + t : k; };
  const isTitle = n => { const s = n.toLowerCase().replace(/-/g, ' '); return W1.some(a => { a = a.toLowerCase().replace(/-/g, ' '); return s.startsWith(a + ' ') && !/ /.test(s.slice(a.length + 1)) && W2.some(b => { b = b.toLowerCase(); const t = s.slice(a.length + 1); return t === b || (t.length > 3 && t.slice(0, 3) === b.slice(0, 3) && Math.abs(t.length - b.length) < 3); }); }); };
  const fresh = r => Object.assign({ v: VERSION, seed: 1, mins: 4, evolve: .5, surprise: .4, energy: .6, tempo: 112, root: 0, unison: 0 }, r, { odd: Object.assign({ meter: .5, poly: .4, tuning: .5, inst: .4, fx: .3 }, r.odd), pin: Object.assign({}, r.pin), mix: Object.assign({}, r.mix) });

  function compose(recipe) {
    const R = fresh(recipe), S = R.seed, R0 = {}; let r = Rng(S + ':form');
    const total = clamp(R.mins, .5, 60) * 60, ev = [], bars = [], secs = [], marks = [];
    const tonic0 = 110 * 2 ** (((R.root + 3) % 12 - 3) / 12) * clamp(+R.a4 || 440, 380, 500) / 440;

    /* choose the palette */
    let rm = Rng(S + ':meter'), rt = Rng(S + ':tuning');
    const pickMeter = not => R.pin.meter ? getMeter(R.pin.meter)
      : rm.weighted(METERS.filter(m => m !== not), m => near(m.odd, clamp(R.odd.meter + rm.range(-.1, .1), 0, 1), .15));
    const tun0 = R.pin.tuning ? getTuning(R.pin.tuning) : rt.weighted(TUNINGS, t => near(t.odd, R.odd.tuning, .13));
    /* bright or dark, judged by the size of the third */
    const third = z => z[1].find(c => c > 240 && c < 470) || 0, fixed = R.pin.tuning && R.pin.scale !== undefined ? scalesOf(R.pin.tuning).find(o => o.i === R.pin.scale) : null, tone = t => { if (fixed && t.id === R.pin.tuning) return [fixed.s]; if (!R.pin.tone) return t.scales; const l = t.scales.filter(z => R.pin.tone === 'bright' ? third(z) >= 370 : third(z) < 330); return l.length ? l : t.scales; };
    const scale0 = rt.pick(tone(tun0));
    let ri = Rng(S + ':inst'); const needsMap = tun0.partials !== 'harm';
    const batch = NAMER ? NAMER.gen(String(S)) : 0, open = n => !(LATER[n] > batch), lift = n => LATER[n] && LATER[n] === batch ? 2.5 : 1;
    const pickInst = (role, not) => {
      if (R.pin[role] && INST[role][R.pin[role]] !== undefined) return R.pin[role];
      const names = Object.keys(INST[role]).filter(n => n !== not && open(n) && !(role === 'counter' && n === inst.riff) && !(R.not || []).includes(n)); if (!names.length) return Object.keys(INST[role])[0];
      return ri.weighted(names, n => near(INST[role][n], clamp(R.odd.inst + ri.range(-.18, .18), 0, 1), .16) * (needsMap && /metallo|bowl|glass|marimba|kalimba|reeds|harmonium|clarinet|organ|gong|theremin|saw|flute|duduk/.test(n) ? 3 : 1) * lift(n));
    };
    const inst = {}; for (const t of TRACKS) inst[t] = pickInst(t);
    /* a song a duduk leads is in a lower key, where a real one is at home, unless the listener asked for a key. Every note moves together, at the end. */
    const deep = inst.lead === 'duduk' && !(R.off || []).includes('lead') && !R.keyed && drawn(R.seed).includes(R.root) ? DEEP : 1, topD = DEEP / deep;

    /* themes */
    const nThemes = clamp(Math.round(1 + R.evolve * 3.2 + Math.log2(Math.max(1, R.mins / 4)) * R.evolve), 1, Math.max(1, Math.floor(total / 32))), needT = R.parts ? (R.parts.bridge ? 3 : R.parts.hook ? 2 : 1) : 1;
    const themes = []; let prev = null;
    const newTheme = i => {
      let m = i && rm.chance(.75) ? pickMeter(prev) : i ? prev : pickMeter(); prev = m; const ask = R.parts && R.parts[['verse', 'hook'][i] || 'bridge']; if (ask && ask.meter) m = getMeter(ask.meter);
      let tun = tun0, sc = scale0, tonic = tonic0;
      if (i && rt.chance(.3 + R.evolve * .5)) { sc = rt.pick(tone(tun0)); }
      if (i && !R.pin.tuning && R.odd.tuning > .4 && rt.chance(R.evolve * .4)) { tun = rt.weighted(TUNINGS, t => near(t.odd, R.odd.tuning, .16)); sc = rt.pick(tone(tun)); }
      if (i && rt.chance(.35)) { const base = Scale(tun0, scale0, tonic0), ch = base.chords[0].alt[0]; tonic = base.hz(base.place(rt.pick(ch.slice(1)), tonic0)); }
      if (ask && ask.tuning) { tun = getTuning(ask.tuning); sc = rt.pick(tone(tun)); }
      return makeTheme(R, i, m, tun, sc, tonic, R0);
    };
    for (let i = 0; i < Math.max(nThemes, needT); i++) themes.push(newTheme(i));

    /* energy across the song */
    const shape = r.pick(['arch', 'climb', 'waves', 'plateau']), curve = x => ({ arch: Math.sin(Math.PI * clamp(x * .94 + .06, 0, 1)) ** .7, climb: x < .88 ? .25 + .85 * x : .55, waves: .6 + .4 * Math.sin(x * Math.PI * 5 - 1.2), plateau: x < .1 ? .35 : x > .92 ? .4 : .85 })[shape];
    let swing = Rng(S + ':swing').weighted(SWINGS, s => near(s.odd, R.odd.poly * .9, .22)); if (R.pin.swing !== undefined) { const v = clamp(+R.pin.swing || .5, .5, .75); swing = { r: v, name: v <= .505 ? '' : Math.abs(v - .6) < .006 ? 'quintuplet swing' : Math.abs(v - .571) < .006 ? 'septuplet swing' : v > .69 ? 'hard swing' : 'swung' }; }
    let rf = Rng(S + ':fx');
    const wet = lerp(.25, .6, R.odd.fx), fxFor = () => {
      const map = {}, n = R.odd.fx < .12 ? 1 : 1 + Math.round(R.odd.fx * 3);
      rf.shuffle(['riff', 'counter', 'lead', 'drone', 'bass', 'perc']).slice(0, n).forEach(t => {
        const f = rf.weighted(FX.filter(f => open(f.k) && !(f.k === 'swell' && !/riff|counter|lead/.test(t)) && !(t === 'bass' && /ring|crush|trem/.test(f.k)) && !(t === 'drone' && f.k === 'crush')), f => near(f.odd, clamp(R.odd.fx + rf.range(-.2, .2), 0, 1), .2) * lift(f.k));
        map[t] = { k: f.k, name: f.name, amt: +rf.range(.35, .8).toFixed(2), rate: rf.pick(R.odd.fx > .4 ? [3, 5, 6, 7, 2.5] : [2, 4, 8]), harm: rf.pick([1, 1.5, 2, 3]) };
      });
      if (R.pin.fx) { const f = FX.find(z => z.k === R.pin.fx); if (f) for (const t of f.k === 'drive' ? ['riff', 'bass'] : ['riff', 'lead', 'counter']) map[t] = { k: f.k, name: f.name, amt: +rf.range(.5, .8).toFixed(2), rate: rf.pick([3, 5, 6, 2.5]), harm: rf.pick([1, 1.5, 2]) }; }
      return map;
    };
    const space = { del: rf.pick(R.odd.fx > .35 ? [3, 5, 7, 6, 4.5] : [3, 4, 6]), fb: rf.range(.25, .5), wet, rev: R.pin.backwards || (R.odd.fx > .5 && rf.chance(.6)) ? 1 : 0, size: lerp(.55, .92, clamp(1 - R.energy + R.odd.fx * .3, 0, 1)), wow: R.odd.fx > .55 && rf.chance(.6) ? rf.range(.3, .8) : 0 };
    if (R.pin.wow !== undefined) space.wow = R.pin.wow; if (R.pin.reverb !== undefined) { space.rv = .15 + 2.6 * R.pin.reverb; space.size = lerp(.4, .97, R.pin.reverb); } if (R.pin.echo !== undefined) { space.dl = .05 + 3 * R.pin.echo; space.fb = lerp(.2, .62, R.pin.echo); }
    let fx = fxFor();

    /* sections */
    let pulse = 60 / clamp(R.tempo, 40, 200) / 4, step = pulse, t = .15, cur = 0, seen = new Set([0]), si = 0, tonicShift = 1, scOver = {};
    const secLen = lerp(46, 17, R.evolve) * (1 + Math.min(R.mins, 20) / 26); let rs = Rng(S + ':surprise');
    const pri = r.shuffle(['riff', 'bass', 'counter', 'perc', 'lead']); if (R.energy < .35) pri.unshift('drone'); else pri.splice(r.int(2, 4), 0, 'drone');
    if (R.energy > .22) pri.splice(R.energy > .6 ? 1 : 3, 0, 'drums');
    if (pri.indexOf('riff') > 2) { pri.splice(pri.indexOf('riff'), 1); pri.splice(1, 0, 'riff'); }
    if (pri.indexOf('bass') > 3) { pri.splice(pri.indexOf('bass'), 1); pri.splice(3, 0, 'bass'); }
    const off = new Set(R.off || []); for (let i = pri.length - 1; i >= 0; i--) if (off.has(pri[i])) pri.splice(i, 1);
    /* a requested sound must be heard early */
    TRACKS.forEach(k => { if (R.pin[k] && !off.has(k)) { const i = pri.indexOf(k); if (i < 0) pri.splice(2, 0, k); else if (i > 2) { pri.splice(i, 1); pri.splice(2, 0, k); } } });
    if (!pri.length) pri.push('riff');
    let rh = Rng(S + ':human');
    /* Melodies are walked in scale steps, so in a scale of few, wide steps they can climb more than an octave too far.
       A theme whose upper notes pass the limit is sung lower by whole octaves (or whatever the tuning repeats at), all of
       it together, so the tune is the same. A duduk has a low voice, so its limit is lower. */
    const lower = (trk, sc, deg) => {
      const low = trk === 'lead' && inst.lead === 'duduk'; if (trk !== 'lead' && trk !== 'counter') return deg;
      if (trk === 'lead') { const th = themes[cur], w = low ? 'lowD' : 'low'; if (th[w] === undefined) th[w] = octavesOver(th.lead.flatMap(l => l.map(n => [th.sc.hz(n.deg), n.d])), th.sc.tun.period, low ? TOPS.duduk * topD : TOPS.lead); deg -= th[w] * sc.k; }
      while (sc.hz(deg) * tonicShift > (low ? 900 * topD : 1400)) deg -= sc.k; return deg;
    };
    let feel = null; /* small unevenness of a player; notes kept through a pause have their own, so that the rest of the song stays as it was */
    const put = (trk, time, dur, sc, deg, off, v, extra) => {
      deg = lower(trk, sc, deg);
      const name = extra && extra.inst || inst[trk], f = sc.hz(deg, off) * tonicShift;
      ev.push(Object.assign({ t: Math.max(0, time + (feel || rh).range(-.003, .004)), d: dur, k: trk, i: name, f, v: v * (feel || rh).range(.92, 1.04), tn: sc.tun.id }, extra));
    };
    const reg = (sc, deg, hz) => sc.place(deg, hz / tonicShift);

    /* The shape of a song: intro, verses, a hook that always comes back, bridges, an ending. */
    const nSec = Math.max(R.parts && R.parts.bridge ? 7 : 4, Math.round(total / (secLen * .92))), plan = ['intro'], body = nSec - 2, unit = ['verse', 'hook', 'verse', 'hook', 'bridge', 'hook'];
    for (let i = 0; i < body; i++) plan.push(unit[i % 6]); if (plan[plan.length - 1] !== 'hook') plan[plan.length - 1] = 'hook'; plan.push('outro');
    for (let i = 1; i < plan.length; i++) if (plan[i] === 'hook' && plan[i - 1] === 'hook') plan[i - 1] = 'bridge';
    const hookT = Math.min(1, themes.length - 1); let bridges = 0, verses = 0, fresh1 = -1;
    const LABEL = { intro: 'Intro', verse: 'Verse', hook: 'Hook', bridge: 'Bridge', outro: 'Ending' };

    /* Extending: the added sections go where the ending was, and the ending moves back. Everything before
       that point, `tail`, stays note for note the same, however often the song is extended. For that to hold,
       each added section has its own random streams and never looks at how much song is left. */
    const more = clamp(+R.ext || 0, 0, 1e6), ADD = ['bridge', 'verse', 'hook', 'verse', 'bridge', 'hook']; let end = total, tail = -1, goal = 0, xi = -1, last0 = '', skip = 0;
    for (;;) {
      if (xi < 0 && !(si < plan.length && t < total - 4)) { if (!more) break; xi = 0; }
      const first = si === 0; let part = xi < 0 ? plan[si] : '', x = Math.min(1, si / (plan.length - 1));
      if (xi < 0 && end - t < secLen * .8 && !first) { part = 'outro'; si = plan.length - 1; }
      if (part === 'outro' && more) xi = 0;
      if (xi >= 0) {
        if (part || !goal) { goal = t + more; tail = -1; si = plan.length - 1; skip = last0 === 'hook' ? 0 : 1; } else if (last0 === 'outro') break;
        const z = S + ':more:' + xi + ':'; r = Rng(z + 'form'); rm = Rng(z + 'meter'); rt = Rng(z + 'tuning'); ri = Rng(z + 'inst'); rf = Rng(z + 'fx'); rs = Rng(z + 'surprise'); rh = Rng(z + 'human');
        part = t < goal ? ADD[(xi + skip) % 6] : 'outro'; end = part === 'outro' ? t + secLen * .72 : Infinity; x = .35 + .6 * (xi % 6) / 6; xi++;
        /* a long stay needs new material now and then */
        if (part === 'bridge' && themes.length < 40 && r.chance(.25 + .6 * R.evolve)) { bridges = 0; themes.push(newTheme(themes.length)); fresh1 = themes.length - 1; }
      }
      last0 = part; if (part === 'outro') tail = t;
      const left = end - t;
      const why = []; let enter = null;
      if (part === 'hook') { cur = hookT; if (seen.has('h')) why.push('the hook returns'); seen.add('h'); }
      else if (part === 'bridge') { cur = fresh1 >= 0 ? fresh1 : themes.length > 2 ? 2 + bridges++ % (themes.length - 2) : r.int(0, themes.length - 1); fresh1 = -1; if (!seen.has(cur)) why.push('new theme'); seen.add(cur); }
      else if (part === 'verse') { verses++; cur = verses > 3 && themes.length > 3 && r.chance(R.evolve * .6) ? 2 + r.int(0, themes.length - 3) : 0; }
      else cur = 0;
      if (part === 'outro' || part === 'hook') tonicShift = 1;
      if (!first && part !== 'outro') {
        if (r.chance(R.evolve * (part === 'hook' ? .25 : .55))) { const role = r.pick(['riff', 'counter', 'drone', 'bass', 'perc', 'lead']); if (!R.pin[role] && !off.has(role)) { inst[role] = pickInst(role, inst[role]); enter = role; } }
        if (r.chance(R.evolve * .5 + R.odd.fx * .2)) fx = fxFor();
      }
      const th = themes[cur];
      let sc = scOver[cur] || th.sc;
      /* a bigger surprise at the joint, always keeping something in common with what came before */
      if (!first && part !== 'outro' && rs.chance(R.surprise * (part === 'hook' ? .3 : .6))) {
        const kinds = part === 'hook' ? ['metric'] : ['shift', 'halftime', 'metric', 'swap', 'bare']; if (th.sc.tun.scales.length > 1 && !fixed) kinds.push('retune', 'retune');
        const kind = rs.pick(kinds);
        if (kind === 'retune') { const alt = rs.pick(th.sc.tun.scales.filter(z => z[0] !== sc.name && z[1].length === sc.k)); if (alt) { sc = scOver[cur] = Scale(th.sc.tun, alt, th.sc.tonic); why.push('same tune, notes bent to ' + alt[0]); } }
        if (kind === 'shift') { const st = sc.tun.step || 0, c = rs.pick(st && st !== 100 ? [st, -st, 2 * st] : [200, -200, 300]); tonicShift = clamp(tonicShift * 2 ** (c / 1200), .8, 1.25); why.push('key slides ' + Math.abs(Math.round(c)) + ' cents ' + (c > 0 ? 'up' : 'down')); }
        if (kind === 'metric') { const q = rs.pick([[3, 2], [4, 3], [3, 4], [2, 3], [5, 4], [4, 5]]), ns = pulse * q[1] / q[0], bpm = 15 / ns; if (bpm > R.tempo * .72 && bpm < R.tempo * 1.36 && bpm < 190) { pulse = ns; why.push('tempo pivots ' + q[0] + ':' + q[1]); } }
        if (kind === 'swap') { const a = inst.riff; if (!R.pin.riff && !R.pin.counter && INST.riff[inst.counter] !== undefined && INST.counter[a] !== undefined) { inst.riff = inst.counter; inst.counter = a; why.push('riffs trade instruments'); } }
        if (kind === 'halftime') why.push('drums drop to half speed'); if (kind === 'bare') why.push('sudden hush');
      }
      step = pulse * (th.meter.scale || 1);
      const half = why.includes('drums drop to half speed'), bare = why.includes('sudden hush');
      const e = clamp(lerp(.6, 1.05, R.energy) * ({ intro: .4, verse: .55 + .2 * x, hook: .85 + .15 * x, bridge: bridges % 2 ? .4 : .75, outro: .4 }[part]) * lerp(.85, 1.05, curve(x)), .12, 1) * (bare ? .5 : 1);
      const phrase = th.bars.reduce((a, b) => a + lenOf(b), 0) * step;
      let reps = Math.max(1, Math.round(secLen * r.range(.8, 1.15) * (part === 'intro' || part === 'outro' ? .6 : 1) / phrase)); if (reps > 1 && phrase < 6) reps += reps % 2;
      if (part === 'outro' || left - reps * phrase < 0) reps = Math.max(1, Math.round((left - 3) / phrase));
      let nLayers = clamp(Math.round(2.4 + e * 4.8), 2, 7); if (R.odd.meter + R.odd.poly + R.odd.tuning > 1.9) nLayers = Math.min(nLayers, 6);
      /* the melody is the hook's; verses leave room for it to come back */
      let full = pri.slice(0, nLayers); if (part === 'hook' && !off.has('lead') && !full.includes('lead')) { if (full.length > 4) full.pop(); full.push('lead'); }
      if (part !== 'hook' && full.length > 3 && !(part === 'bridge' && r.chance(.4)) && !R.pin.lead) full = full.filter(l => l !== 'lead');
      if (enter && full.includes(enter)) why.push(NAMES[inst[enter]].toLowerCase() + ' enters');
      let start = first ? full.slice(0, Math.max(1, Math.min(2, full.length - 1))) : part === 'outro' || part === 'hook' || reps < 2 ? full : full.slice(0, -1);
      const sec = { t, i: si, part: LABEL[part], theme: cur, meter: th.meter.id, groups: th.meter.raw, den: th.meter.den, tuning: sc.tun.id, tuningName: sc.tun.name, scale: sc.name, device: th.counter.dev.name, energy: e, why, layers: full, inst: Object.assign({}, inst), fx, bpm: 15 / pulse, step, space, swing: swing.name, tonic: sc.tonic * tonicShift, straight: !!th.beat44 };
      secs.push(sec);
      /* music that cuts out just before a new passage sounds like someone switched it off, so it is kept very rare */
      const cutOK = Rng(S + ':cut:' + si).chance(.07);
      const t0 = t, rv = Rng(S + ':var:' + si); let live = { riff: th.riff, bass: th.bass, lead: th.lead }, gs = 0;
      const act = {}; start.forEach(l => act[l] = 1);
      const at = (bt, s) => bt + s * step + (Math.floor(s) % 2 === 1 && s % 1 === 0 ? (swing.r - .5) * 2 * step : 0);
      for (let rep = 0; rep < reps; rep++) {
        /* loops join one by one */
        const want = Math.ceil(lerp(start.length, full.length, Math.min(1, reps > 1 ? (rep / (reps - 1)) * 1.6 : 1))); full.slice(0, want).forEach(l => act[l] = 1);
        if (part === 'outro' && rep && rep >= reps - 2) { const drop = pri.slice().reverse().find(l => act[l] && l !== 'riff' && l !== 'drone'); if (drop && rep % 2) act[drop] = 0; }
        if (rep && R.evolve > .08) live = { riff: live.riff.map((p, i) => p && mutate(p, rv, R.evolve * .13, sc, th.chords[i])), bass: live.bass.map((p, i) => mutate(p, rv, R.evolve * .05, sc, th.chords[i])), lead: part === 'hook' ? th.lead : live.lead.map((p, i) => mutate(p, rv, R.evolve * .2, sc, th.chords[i])) };
        for (let b = 0; b < th.bars.length; b++) {
          const g0 = th.bars[b], full0 = lenOf(g0), lastBar = b === th.bars.length - 1, ch = th.chords[b];
          let g = g0, odd = '';
          if (rs.chance(R.surprise * .05) && !lastBar && g0.length > 2 && !(si === 0 && rep === 0)) {
            if (rs.chance(.5)) { g = g0.slice(0, -1); odd = 'dropped beat'; } else { g = g0.concat(g0[g0.length - 1]); odd = 'extra beat'; }
          }
          const L = lenOf(g), bt = t, joint = lastBar && rep === reps - 1, hush = rs.chance(R.surprise * (lastBar ? .14 : .012)) && !(si === 0 && rep === 0) && e > .35 && (!joint || cutOK), cut = hush ? L - lenOf(g.slice(-Math.max(1, g.length >> 1))) : 1e9;
          bars.push({ t: bt, d: L * step, g, sec: secs.length - 1, odd, lab: odd ? (th.meter.scale ? '' : th.meter.den === 4 ? (L % 4 ? L / 2 + '/8' : L / 4 + '/4') : L / (th.meter.den === 16 ? 1 : 2) + '/' + th.meter.den) : (th.meter.labs || [])[b % th.meter.bars.length] || '' });
          if (odd) marks.push({ t: bt, name: odd }); if (hush) marks.push({ t: at(bt, cut), name: 'breath' });
          const vol = lerp(.72, 1, e);
          const fore = act.lead && (part === 'hook' || rep % 2 === (reps > 1 ? 1 : 0)) ? { riff: .74, counter: .55, lead: 1.08 } : { riff: 1, counter: act.riff ? .72 : 1, lead: 1 };
          /* in a pause the last notes ring on, over a held drone if there is one. Without a drone, a pause too long for that has the riff and the bass going on by themselves, softer */
          const under = hush && (L - cut) * step > 2.2 && !(act.drone && inst.drone !== 'bowldrone');
          const own = under && Rng(S + ':under:' + bars.length), alone = f => { feel = own; f(); feel = null; };
          const emit = (l, notes, hz) => notes.forEach(n => {
            const reps2 = L > full0 && n.s >= full0 - g0[g0.length - 1] ? [n.s, n.s + g0[g0.length - 1]] : [n.s];
            reps2.forEach(s => { if (s >= L) return; if (s >= cut) { if (under && l === 'riff') alone(() => put(l, at(bt, s), Math.min(n.d, L - s + 1) * step, sc, hz ? reg(sc, n.deg, hz) : n.deg, n.off, n.v * vol * .62)); return; }
              let deg = n.deg; if (hz) deg = reg(sc, deg, hz);
              const d = Math.min(n.d, L - s + 1) * step;
              if (n.grace) put(l, at(bt, s), .07 + step * .3, sc, deg + n.grace, 0, n.v * vol * .6 * fore[l], { g: 1 });
              put(l, at(bt, s) + (n.grace ? .06 + step * .25 : 0), d, sc, deg, n.off, n.v * vol * fore[l]); });
          });
          if (act.riff) emit('riff', live.riff[b]);
          if (act.bass) live.bass[b].forEach(n => { const play = (soft = 1) => put('bass', at(bt, n.s), Math.min(n.d, L - n.s) * step, sc, reg(sc, n.deg, n.uni ? 74 : 65), n.off, n.v * vol * soft); if (n.s < L) { if (n.s < cut) play(); else if (under) alone(() => play(.62)); } });
          const sing = act.lead && (part === 'hook' || rep % 2 === (reps > 1 ? 1 : 0)); if (sing) emit('lead', live.lead[b]);
          if (act.counter) {
            const c = th.counter;
            if (c.bars) emit('counter', c.bars[b]);
            else if (c.poly) { /* n even hits in the time of m beats */
              const beats = g.length, spanSteps = beats % c.poly.m === 0 ? L * c.poly.m / beats : L, dt = spanSteps / c.poly.n, top = [sc.place(ch[0], 440), sc.place(ch[1 % ch.length], 480), sc.place(ch[2 % ch.length], 560)];
              for (let j = 0, s = 0; s < L - .01; j++, s = j * dt) if (s < cut) put('counter', bt + s * step, dt * step * .9, sc, top[c.poly.order[j % c.poly.order.length]], 0, (j % c.poly.n ? .7 : .95) * vol * fore.counter);
            } else if (c.loop) { for (let s = 0; s < L; s++) { const q = (gs + s) % c.loop.len; c.loop.notes.forEach(n => { if (n.s === q && s < cut) put('counter', at(bt, s), n.d * step, sc, sc.fit(n.deg, ch), 0, n.v * .85 * vol * fore.counter); }); } }
            else if (c.follow === 'phase') { const sh = (Math.floor(rep / Math.max(1, Math.round(reps / 5)))) % L; live.riff[b].forEach(n => { const s = (n.s + sh) % L; if (s < cut) put('counter', at(bt, s), n.d * step, sc, n.deg + (sh ? 0 : 0), n.off, n.v * .85 * vol * fore.counter); }); }
            else if (c.follow === 'canon') { const q = c.ratio[1] / c.ratio[0]; for (let o = 0; o < L; o += full0 * q) live.riff[b].forEach(n => { const s = o + n.s * q; if (s < L && s < cut) put('counter', bt + s * step, n.d * q * step, sc, sc.fit(reg(sc, n.deg, sc.hz(n.deg) * tonicShift * 2), ch), 0, n.v * .8 * vol * fore.counter); }); }
          }
          if (act.drone && (b === 0 || th.chords[b] !== th.chords[b - 1])) {
            let len = 0; for (let j = b; j < th.bars.length && th.chords[j] === ch; j++) len += lenOf(th.bars[j]);
            const root = reg(sc, ch[0], 165), notes = [root, ...ch.slice(1).map((c, j) => reg(sc, c, j ? 330 : 247))];
            notes.forEach((d, j) => put('drone', bt, len * step + .25, sc, d, 0, (j ? .7 : .9) * vol, { p: [0, -.5, .5][j] || 0 }));
          }
          if (act.drums) {
            const list = th.beat44 ? null : th.dr[b], openAt = part === 'hook' && b % 2 ? L - 2 : -1, hit = (s, p, v, tt) => { if (p === 'ti' && inst.drums === 'kit' && s === openAt) p = 'oh'; ev.push({ t: Math.max(0, tt + rh.range(-.002, .004)), d: .2, k: 'drums', i: inst.drums, p, f: 0, v: v * vol * rh.range(.9, 1.05) }); };
            if (list) list.forEach(n => { if (n.s >= L || n.s >= cut) return; if (half && n.p !== 'ti') { if (n.p === 'gh' || (b % 2 === 0 && n.p === 'hi') || (b % 2 === 1 && n.p === 'lo')) return; } hit(n.s, n.p, n.v, at(bt, n.s)); });
            else for (let s = 0; s < L; s++) { const q = (gs + s) % 16; th.beat44.forEach(z => { if (z[0] === q && s < cut) hit(s, z[1], z[2], at(bt, s)); }); }
            if (lastBar && rep % 2 && !hush && e > .4) for (let s = Math.max(0, L - 6); s < L; s++) if (rv.chance(.55)) hit(s, rv.pick(['gh', 'hi', 'to', 'to']), lerp(.4, .8, (s - L + 6) / 6), at(bt, s));
            if (b === 0 && rep === 0 && !first && !bare) hit(0, 'cr', .8, bt);
          }
          if (act.perc) {
            const pt = (time, a, j) => ev.push({ t: time, d: .2, k: 'perc', i: inst.perc, p: a ? 'a' : 'b', f: sc.hz(reg(sc, ch[j % ch.length], 700)) * tonicShift, v: (a ? .85 : .55) * vol * rh.range(.88, 1.05), tn: sc.tun.id });
            if (th.pc.even) { for (let j = 0; j < th.pc.even; j++) { const s = j * L / th.pc.even; if (s < cut) pt(bt + s * step, j === 0, j); } }
            else for (let s = 0; s < L; s++) if (th.pc.euc[(gs + s) % th.pc.euc.length] && s < cut) pt(at(bt, s), (gs + s) % th.pc.euc.length === 0, s);
          }
          /* effect gestures */
          if (lastBar && rep === reps - 1 && t + L * step < end - 8 && rs.chance(R.pin.stutter ? .9 : R.surprise * R.odd.fx * .9)) {
            /* stutters come only when asked for. The draws also used to choose surprise stutters and tape stops; they still have to happen, or later choices in the song would change */
            if (rs.chance(.6)) { const gl = g[g.length - 1] * step, len = step * rs.pick([1, 1.5, 2]); if (R.pin.stutter) marks.push({ t: bt + L * step - gl, d: gl, name: 'stutter', x: 'stutter', len }); }
          }
          gs += L; t += L * step;
        }
      }
      sec.d = t - t0; si++;
      if (xi < 0 && si > 400) break;
    }
    /* land on the home chord and let it ring */
    const last = secs[secs.length - 1], th = themes[last.theme], sc = scOver[last.theme] || th.sc, ch = th.chords[0];
    if (!off.has('bass')) put('bass', t, 3.2, sc, reg(sc, ch[0], 65), 0, .95);
    ch.forEach((d, j) => { if (!off.has('riff')) put('riff', t + j * .03, 2.4, sc, reg(sc, d, 262 + j * 60), 0, .8); if (!off.has('drone')) put('drone', t, 3.6, sc, reg(sc, d, 165 + j * 82), 0, .7, { p: [0, -.5, .5][j] || 0 }); });
    if (last.layers.includes('drums')) { ev.push({ t, d: .2, k: 'drums', i: inst.drums, p: 'lo', f: 0, v: 1 }); ev.push({ t, d: .2, k: 'drums', i: inst.drums, p: 'cr', f: 0, v: .8 }); }
    bars.push({ t, d: 6, g: [16], sec: secs.length - 1, odd: 'last chord' }); last.d += 6;
    if (deep !== 1) { for (const e of ev) if (e.f) e.f *= deep; for (const s of secs) s.tonic *= deep; }
    ev.sort((a, b) => a.t - b.t); marks.sort((a, b) => a.t - b.t);
    return { name: nameOf(R.name, S) || songName(S), recipe: R, dur: t + 6.5, events: ev, bars, secs, marks, space, tail: tail < 0 ? t : tail };
  }

  /* how many octaves a tune has to come down for nine tenths of it to lie under the top; notes are [hz, length] */
  const TOPS = { lead: 1050, duduk: 650 }, DEEP = 2 ** (-4 / 12);
  function octavesOver(notes, period, top) {
    const l = notes.slice().sort((a, b) => a[0] - b[0]), all = l.reduce((a, n) => a + n[1], 0); let s = 0, hz = 0; for (const n of l) { s += n[1]; hz = n[0]; if (s >= all * .9) break; }
    return hz > top ? Math.ceil(1200 * Math.log2(hz / top) / period - 1e-9) : 0;
  }
  const shrill = song => { const by = {}; for (const e of song.events) if (e.k === 'lead' && !e.g && e.i !== 'duduk') { let i = song.secs.length - 1; while (i && song.secs[i].t > e.t + .01) i--; (by[song.secs[i].theme] = by[song.secs[i].theme] || []).push([e.f, e.d]); } return Object.values(by).some(l => octavesOver(l, 1200, TOPS.lead * 1.05) > 0); };
  /* the same for a melody written for something else and handed to a duduk in Layers: one amount for the whole song, judged by the first sections that sing */
  const handed = new WeakMap();
  function dudukHz(song, e) {
    let o = handed.get(song); if (o === undefined) { const ss = song.secs.filter(s => s.layers.includes('lead')).slice(0, 3), l = song.events.filter(q => q.k === 'lead' && !q.g && ss.some(s => q.t >= s.t - .01 && q.t < s.t + s.d)); o = l.length ? octavesOver(l.map(q => [q.f, q.d]), getTuning(l[0].tn).period, TOPS.duduk * DEEP) : 0; handed.set(song, o); }
    const p = 2 ** (getTuning(e.tn).period / 1200); let f = e.f / p ** o; while (f > 900 * DEEP) f /= p; return f;
  }

  /* a note played by the instrument picked in Layers */
  const swap = (song, e, i) => Object.assign({}, e, { i }, i === 'duduk' && e.i !== i && e.k === 'lead' ? { f: dudukHz(song, e) } : 0);

  /* Kashakas are shaken between knocks. This finds where: on the song's own grid, in gaps long enough to leave clear air
     around every clack. The notes of the song stay as they are; the player and the MIDI writer both ask here. */
  const shaken = new WeakMap();
  function shakes(song) {
    if (shaken.has(song)) return shaken.get(song); const out = [], hits = song.events.filter(e => e.k === 'perc'), hand = out.hand = new Map(); let w = 1;
    /* the two gourds take turns, and the strong one starts each round of the pattern */
    for (const e of hits) { w = e.p === 'a' ? 0 : 1 - w; hand.set(e.t, w); }
    /* one swish leads into each clack, about a sixteenth ahead of it; in a long gap there is also one a beat.
       When the clacks come fast, a swish before every one runs together into a buzz, so there it comes only every other time or so, and softer */
    for (let i = 0, s = 0, was = -9; i + 1 < hits.length; i++) {
      const e = hits[i], a = e.t, z = hits[i + 1].t; if (z - a < .24 || z - a > 2.2) continue; while (s + 1 < song.secs.length && song.secs[s + 1].t <= z + .01) s++;
      const step = song.secs[s].step, lead = Math.min(clamp(step, .11, .18), (z - a) / 2), l = []; for (let at = z - lead; at >= a + .11; at -= Math.max(.42, 4 * step)) l.unshift(at);
      if (z - a < .36 && l[l.length - 1] - was < .45) continue; if (l.length) was = l[l.length - 1]; const soft = clamp((z - a - .16) / .26, .4, 1);
      for (const at of l) out.push({ t: at - .04, at, d: .08, k: 'perc', i: e.i, p: 's', f: e.f, v: Math.min(1, .5 + .3 * e.v) * soft, tn: e.tn, h: 1 - hand.get(a) });
    }
    shaken.set(song, out); return out;
  }

  /* "More like this": a new song that keeps the feel, two or three of the sounds, and what is most telling of tuning, meter,
     cross-rhythm and effect. The rest is new, apart from what the listener holds for every song (`held`).
     Everything kept is written into the new recipe alone. */
  function like(from, seed, held = {}) {
    const r = fresh(from), old = compose(Object.assign({}, r, { ext: 0 })), g = Rng(seed + ':like'), s0 = old.secs[0], hp = held.pin || {}, near = (v, d) => +clamp(v + g.range(-d, d), 0, 1).toFixed(2);
    const fxs = {}; for (const s of old.secs) for (const k in s.fx) { const f = s.fx[k].k; fxs[f] = (fxs[f] || 0) + 1; } const topFx = Object.keys(fxs).sort((a, b) => fxs[b] - fxs[a])[0], dev = DEVICES.find(d => d.name === s0.device) || (r.pin.poly && getDevice(r.pin.poly));
    const side = [['tuning', s0.tuning, getTuning(s0.tuning).name], ['meter', s0.meter, s0.meter]]; if (dev) side.push(['poly', dev.id, dev.name]); if (topFx && r.odd.fx > .4) side.push(['fx', topFx, FX.find(f => f.k === topFx).name.split(',')[0]]);
    const rank = side.map(x => [r.odd[x[0]] + (r.pin[x[0]] ? .4 : 0) + g.range(0, .35), x]).sort((a, b) => b[0] - a[0]).map(x => x[1]), keep = rank.slice(0, side.length > 3 && g.chance(.4) ? 3 : 2);
    const pin = {}, kept = keep.map(x => x[2]); for (const k of ['tone', 'swing', 'reverb', 'echo', 'wow', 'even', 'stutter', 'backwards']) if (r.pin[k] !== undefined) pin[k] = r.pin[k];
    for (const [k, v] of keep) pin[k] = v; if (pin.tuning && r.pin.tuning === pin.tuning && r.pin.scale !== undefined) pin.scale = r.pin.scale;
    /* the sounds actually heard, the tune and the main riff first */
    const heard = TRACKS.filter(t => !(r.mix[t] || {}).mute && old.secs.some(s => s.layers.includes(t))), tuned = g.shuffle(['lead', 'riff'].filter(t => heard.includes(t))).concat(g.shuffle(heard.filter(t => !['lead', 'riff'].includes(t)))), n = heard.length > 5 ? 3 : heard.length > 2 ? 2 : 1;
    for (const t of tuned.slice(0, 1).concat(g.shuffle(tuned.slice(1)).slice(0, n - 1))) { pin[t] = (r.mix[t] || {}).inst || s0.inst[t]; kept.push(NAMES[pin[t]]); }
    for (const k in hp) if (pin[k] === undefined && (k !== 'scale' || pin.tuning === hp.tuning)) pin[k] = hp[k];
    const w = { pin, odd: { inst: r.odd.inst }, mins: r.mins, energy: near(r.energy, .07), evolve: near(r.evolve, .1), surprise: near(r.surprise, .1), tempo: clamp(Math.round(r.tempo * g.range(.95, 1.05)), 40, 200), unison: r.unison };
    for (const k in held.odd || {}) if (!pin[k]) w.odd[k] = held.odd[k]; for (const k of ['off', 'not', 'a4']) if (r[k] !== undefined) w[k] = r[k];
    const out = randomRecipe(seed, w); for (const t in r.mix) { const { vol, mute } = r.mix[t], m = {}; if (vol !== undefined) m.vol = vol; if (mute) m.mute = 1; if (Object.keys(m).length) out.mix[t] = m; }
    return { recipe: out, kept };
  }
  return { VERSION, like, compose, shakes, swap, shrill, randomRecipe, drawn, songName, kindName, nameOf, isTitle, METERS, TUNINGS, DEVICES, PRESETS, INST, NAMES, TRACKS, TRACK_NAMES, FX, Rng, Scale, rough, partialsFor, fresh, getMeter, getTuning, scalesOf, scaleNamed, getDevice, Lore: L0re };
})();
if (typeof module !== 'undefined') module.exports = Composer;
