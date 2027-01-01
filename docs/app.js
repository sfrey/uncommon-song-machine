/* Uncommon: the page. Holds what you asked for, plays the audio the worker makes, draws the wheel. */
{
  'use strict';
  const C = Composer, $ = id => document.getElementById(id), clone = x => JSON.parse(JSON.stringify(x)), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const el = (tag, props, ...kids) => { const e = document.createElement(tag); for (const k in props) k === 'class' ? e.className = props[k] : k in e ? e[k] = props[k] : e.setAttribute(k, props[k]); e.append(...kids); return e; };
  const store = { get(k, d) { try { const v = localStorage.getItem('uncommon.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('uncommon.' + k, JSON.stringify(v)); } catch (e) { } } };
  const mmss = t => { t = Math.max(0, Math.round(t)); const h = t / 3600 | 0, m = (t / 60 | 0) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(t % 60).padStart(2, '0'); };
  const newSeed = Titles.seed;
  /* an older song shows its new title; the name it was saved under still finds it */
  const named = x => { const r = x.recipe || (x.take && x.take.recipe), name = C.nameOf(x.name, r && r.seed); return Object.assign({}, x, name === x.name ? {} : { name, was: x.was || x.name }); };
  const ROOTS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  let tt; const toast = (m, act, go) => { const hide = () => $('toast').hidden = true; $('toast').replaceChildren(m); if (act) $('toast').append(' ', el('button', { textContent: act, onclick: () => { hide(); go(); } })); $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(hide, act ? 8000 : Math.max(3800, m.length * 60)); };

  /* ---------- where this page is ---------- */
  /* 'web' outside Claude; on Claude, 'own' when Claude and saving files both answer, or 'guest' when they don't.
     A visitor's answer can take a minute to come, so after four seconds the page assumes a visitor, and corrects itself if that was wrong. */
  const WEB = 'https://sfrey.github.io/uncommon-song-machine/', root = document.documentElement, at = x => { root.dataset.at = x; $('files').querySelectorAll('#mp3,#wav,#mid,#mpe').forEach(b => b.classList.toggle('own', x === 'guest')); $('midhint').classList.toggle('own', x === 'guest'); if (song) fit(); };
  if (!window.claude) document.querySelectorAll('a[href^=http]').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; }); /* the music keeps playing */

  /* ---------- state ---------- */
  let want = store.get('want', { mins: 4, odd: {}, pin: {} }), recipe = null, song = null, take = null, hist = [], tab = 'ask', saved = store.get('songs', []).map(x => named(x)), missed = [];
  want.odd = want.odd || {}; want.pin = want.pin || {};
  const curDur = () => take ? take.dur : song.dur;

  /* ---------- sound ---------- */
  let ctx = null, out = null, worker = null, gen = 0, playing = false, nextT = 0, asked = 0, chunks = [], pos = 0, ended = false, recording = null, ready = null, padSrc = null;
  function boot() {
    if (ready) return ready;
    const AC = window.AudioContext || window.webkitAudioContext; ctx = new AC({ latencyHint: 'interactive' }); out = ctx.createGain(); out.connect(ctx.destination);
    ready = (async () => { worker = await spawn(); worker.onmessage = onWorker; worker.onerror = () => toast('The sound engine stopped. Reload the page to restart it.'); worker.postMessage({ cmd: 'init', sr: ctx.sampleRate }); await soon(lend(worker), 1500); })();
    return ready;
  }
  /* the recorded clarinet arrives in its own file, so the page opens without waiting for it; until then a simpler clarinet plays */
  const clar = new Promise(ok => { const go = n => { const s = document.createElement('script'); s.src = 'clarinet.js'; s.async = true; s.onload = () => ok(window.CLARINET || null); s.onerror = () => { s.remove(); if (n) setTimeout(go, 2000, n - 1); else ok(null); }; document.head.append(s); }; go(2); });
  const soon = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
  const lend = w => clar.then(d => { if (d) w.postMessage({ cmd: 'clarinet', data: d }); });
  async function spawn() {
      let w; try { w = new Worker('worker.js'); await new Promise((ok, no) => { w.onerror = no; w.onmessage = ok; w.postMessage({ cmd: 'ping' }); setTimeout(() => no(new Error('no answer')), 6000); }); } catch (e) { w = null; }
      if (!w) { /* some frames only allow workers made from a blob */
        const src = await Promise.all(['compose.js', 'synth.js', 'worker.js', 'lame.min.js', 'lore.js', 'titles.js'].map(f => fetch(f).then(r => r.text())));
        const lame = URL.createObjectURL(new Blob([src[3]], { type: 'text/javascript' })); w = new Worker(URL.createObjectURL(new Blob([src[4], '\n', src[5], '\n', src[0], '\n', src[1], '\n', src[2].replace(/importScripts\('lore.js', 'titles.js', 'compose.js', 'synth.js'\);/, '').replace("'lame.min.js'", JSON.stringify(lame))], { type: 'text/javascript' })));
      }
      return w;
  }
  let cushion = 0, epoch = 0; const ahead = () => document.hidden ? 5 : Math.max(.42, cushion);
  /* Every start gets its own bus. Moving to another place keeps the old sound going until the new one is ready,
     then blends the two, so there is never a hole in between. */
  let bus = null, held = [], leaving = null, from = 0; const LEN = () => 4096 / ctx.sampleRate;
  function pump() {
    if (!playing || !worker || ended) return; const len = LEN(), have = (bus ? nextT - ctx.currentTime : held.length * len) + asked * len; const n = Math.min(24, Math.ceil((ahead() - have) / len)); if (n > 0) { asked += n; worker.postMessage({ cmd: 'pull', n, gen }); }
  }
  const RISE = Float32Array.from({ length: 33 }, (_, i) => Math.sin(i / 32 * Math.PI / 2)), FALL = RISE.slice().reverse();
  function retire(l, t) { if (!l) return; l.bus.end.gain.setValueCurveAtTime(FALL, t, .06); setTimeout(() => { l.chunks.forEach(c => { try { c.s.stop(); } catch (e) { } }); l.bus.disconnect(); l.bus.end.disconnect(); }, (t - ctx.currentTime) * 1000 + 150); }
  function play(d) {
    const b = ctx.createBuffer(2, d.L.length, ctx.sampleRate); b.copyToChannel(d.L, 0); b.copyToChannel(d.R, 1); const s = ctx.createBufferSource(); s.buffer = b; s.connect(bus); if (nextT < ctx.currentTime + .01) nextT = ctx.currentTime + .06; s.start(nextT);
    chunks.push({ s, at: nextT, pos: d.pos, f0: d.f0 }); nextT += b.duration; while (chunks.length > 8 && chunks[1].at + .5 < ctx.currentTime) chunks.shift();
  }
  function begin2() { const t = ctx.currentTime + .03; bus = ctx.createGain(); bus.end = ctx.createGain(); /* rising and falling on separate gains, since quick moves can overlap them */ bus.connect(bus.end); bus.end.connect(out); if (leaving) { bus.gain.setValueCurveAtTime(RISE, t, .05); retire(leaving, t + .015); leaving = null; } nextT = t; held.forEach(play); held = []; }
  function swap() { gen++; asked = 0; ended = false; if (chunks.length) { retire(leaving, ctx.currentTime); leaving = { bus, chunks, end: nextT }; } chunks = []; held = []; bus = null; }
  setInterval(pump, 60); document.addEventListener('visibilitychange', () => { if (document.hidden) pump(); });
  function onWorker({ data: d }) {
    if (d.type === 'audio') {
      if (d.gen !== gen) return; asked = Math.max(0, asked - 1); if (!playing) return;
      if (bus) play(d); else { held.push(d); if (held.length > 2 || (leaving && leaving.end - ctx.currentTime < .12)) begin2(); }
      pump();
    } else if (d.type === 'end') { if (d.gen !== gen) return; if (!bus && held.length) begin2(); asked = 0; ended = true; setTimeout(finish, Math.max(0, (nextT - ctx.currentTime) * 1000)); }
    else if (d.type === 'take') gotTake(d);
    else if (d.type === 'progress') { $('prog').firstChild.style.width = d.p * 100 + '%'; }
    else if (d.type === 'file') gotFile(d);
    else if (d.type === 'error') { console.error(d.message); toast('Something went wrong making that sound. Try New song.'); }
  }
  const heard = () => { const t = ctx ? ctx.currentTime : 0; let c = null; for (const x of chunks) if (x.at <= t) c = x; return c; };
  const heardPos = () => { const c = playing && heard(); return c ? clamp(Math.max(from, c.pos + ctx.currentTime - c.at), 0, curDur()) : pos; };
  const heardFrame = () => { const c = heard(); return c ? Math.round(c.f0 + (ctx.currentTime - c.at) * ctx.sampleRate) : 0; };
  function flush() { gen++; asked = 0; const t = ctx.currentTime; out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(1, t); out.gain.linearRampToValueAtTime(0, t + .04); const old = chunks.concat(leaving ? leaving.chunks : []); chunks = []; held = []; leaving = null; bus = null; setTimeout(() => { old.forEach(c => { try { c.s.stop(); } catch (e) { } }); }, 45); out.gain.setValueAtTime(1, t + .07); nextT = t + .1; ended = false; }
  async function start(at, show) {
    await boot(); epoch++; if (ctx.state !== 'running') ctx.resume().catch(() => { }); if (playing && ctx.state === 'running' && (chunks.length || leaving)) swap(); else flush(); pos = at || 0; from = show === undefined ? 0 : show; if (show !== undefined) pos = show; playing = true; const pos0 = at || 0;
    if (take) worker.postMessage({ cmd: 'take', take, pos: pos0, gen }); else worker.postMessage({ cmd: 'load', recipe, mix: recipe.mix, pos: pos0, gen, fresh: 1 });
    pump(); showPlay();
  }
  function pause() { if (recording) stopRec(); pos = heardPos(); playing = false; if (ctx) flush(); showPlay(); }
  function finish() { if (!playing || !ended) return; if (recording) stopRec(); if ($('endless').checked && !take) { make(); return; } playing = false; pos = 0; chunks = []; showPlay(); }
  /* land on the nearest downbeat, starting a breath before it, so the new place comes in cleanly */
  function seek(t) {
    t = clamp(t, 0, curDur() - .5); let lead = 0;
    if (!take) { let b = song.bars[0]; for (const x of song.bars) if (Math.abs(x.t - t) < Math.abs(b.t - t)) b = x; if (Math.abs(b.t - t) < 1.5) { t = b.t; lead = Math.min(t, .06); } }
    if (!playing) { pos = t; return; } if (recording) { from = 0; worker.postMessage({ cmd: 'seek', pos: t }); } else start(t - lead, t);
  }
  /* ---------- opening with music ---------- */
  /* Browsers may hold sound back until the first tap or key press. The song is already queued, so that one touch starts it. */
  let waiting = false, woke = 0; const GEST = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
  function wake(e) { if (!waiting) return; ctx.resume().then(() => { if (!waiting || ctx.state !== 'running') return; waiting = false; woke = Date.now(); $('tap').hidden = true; GEST.forEach(n => removeEventListener(n, wake, true)); showPlay(); }).catch(() => { }); }
  async function autostart(at) {
    try { await start(at); } catch (e) { return; } for (let i = 0; i < 8 && ctx.state !== 'running'; i++) await new Promise(r => setTimeout(r, 50));
    if (ctx.state === 'running' || !playing) return; waiting = true; $('tap').hidden = false; GEST.forEach(n => addEventListener(n, wake, true)); showPlay();
  }

  /* ---------- making a song longer ---------- */
  let going = store.get('going', false), line = Promise.resolve();
  function extend(sec, quiet) {
    if (take) { toast('A recording can’t be extended. Pick a song first.'); return; }
    const tail = song.tail, t0 = performance.now(); recipe = clone(recipe); recipe.ext = (+recipe.ext || 0) + sec; song = C.compose(recipe); const cost = (performance.now() - t0) / 1000; store.set('last', recipe); bar = null; drawn = null; timeline(); fit(); note1(); codeLabel();
    if (!quiet) toast('The song now runs ' + mmss(song.dur) + '.');
    if (!playing) { if (pos >= tail) pos = tail; return; }
    if (ended) { start(tail); return; }
    /* composing a very long song takes the sound engine a moment, so queue enough audio to cover it */
    const e = epoch, r = recipe, need = Math.min(8, cost * 5); line = line.then(async () => {
      if (need > .3) { cushion = need + .5; pump(); for (let i = 0; i < 60 && e === epoch && nextT - ctx.currentTime < need; i++) await new Promise(f => setTimeout(f, 50)); cushion = 0; }
      if (e === epoch) worker.postMessage({ cmd: 'extend', recipe: r, tail });
    });
  }
  const stretch = () => Math.max(120, Math.round(song.dur / 600) * 60);
  function keepUp() { if (going && playing && !take && !waiting && song && song.tail - heardPos() < 30) extend(stretch(), true); }
  setInterval(keepUp, 1000);
  function sendMix() { if (playing && !take) worker.postMessage({ cmd: 'mix', mix: clone(recipe.mix) }); }
  const showPlay = () => { const playing = isOn(); $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); $('play').innerHTML = playing ? '<svg viewBox="0 0 20 20"><path d="M4 2h4v16H4zM12 2h4v16h-4z"/></svg>' : '<svg viewBox="0 0 20 20"><path d="M5 2l13 8-13 8z"/></svg>'; };

  function isOn() { return playing && !waiting; }

  /* ---------- songs ---------- */
  function setSong(r, o = {}) {
    if (!o.quiet && recipe) { hist.push({ recipe, take }); if (hist.length > 40) hist.shift(); }
    const live = playing, frac = song && !o.fresh ? heardPos() / curDur() : 0; take = o.take || null; recipe = r; song = C.compose(take ? longest(take) : r); epoch++; store.set('last', r); note1();
    if (live) { if (recording && !take) worker.postMessage({ cmd: 'load', recipe, mix: recipe.mix, pos: 0, keep: !o.fresh }); else start(frac * curDur()); } else pos = frac * curDur();
    render();
  }
  const make = () => setSong(C.randomRecipe(newSeed(), clone(want)), { fresh: 1 });
  /* one of the controls moved: keep the same song, change that side of it, and remember it for new songs */
  function change(path, v) {
    const r = clone(recipe), [a, b] = path.split('.');
    for (const o of [want, r]) { if (b) { o[a] = o[a] || {}; if (v === '' || v === undefined) delete o[a][b]; else o[a][b] = v; } else o[a] = v; }
    if (a === 'root') { if (C.drawn(r.seed).includes(v)) r.keyed = 1; else delete r.keyed; }
    if (a === 'mins') delete r.ext; if (path === 'pin.tuning' || path === 'odd.tuning') for (const o of [want, r]) delete o.pin.scale;
    if (a === 'odd') { const p = b; delete want.pin[p]; delete r.pin[p]; if (p === 'tuning') delete want.pool; }
    if (a === 'pin' && v) { const lv = { meter: () => C.getMeter(v).odd, tuning: () => C.getTuning(v).odd, poly: () => C.getDevice(v).odd }[b]; if (lv) { r.odd[b] = lv(); delete want.odd[b]; } }
    saveWant(); setSong(r, { quiet: take ? 0 : 1 });
  }
  const saveWant = () => { if (!want.pin.tuning) delete want.pin.scale; store.set('want', want); };

  /* ---------- wishes shown as chips ---------- */
  const word = (v, l) => l[Math.min(l.length - 1, Math.floor(v * l.length))];
  const ODDN = { meter: 'Time signatures', poly: 'Cross-rhythms', tuning: 'Tuning', inst: 'Sounds', fx: 'Effects' }, SH = {
    mins: ['Length', 1, 30, 1, v => v + ' min'], energy: ['Energy', 0, 1, .01, v => word(v, ['hushed', 'calm', 'easy', 'lively', 'driving'])], tempo: ['Tempo', 40, 200, 1, v => v + ' bpm'],
    evolve: ['How much it evolves', 0, 1, .01, v => word(v, ['hypnotic', 'slowly', 'steadily', 'a lot', 'constantly'])], surprise: ['Surprises', 0, 1, .01, v => word(v, ['almost none', 'rare', 'some', 'frequent', 'everywhere'])] };
  const oddWord = v => word(v, ['familiar', 'a little odd', 'odd', 'very odd', 'rarest']);
  /* forget every choice except the length */
  const letGo = () => { want = { mins: want.mins, odd: {}, pin: {} }; missed = []; note = ''; saveWant(); render(); };
  $('vary').onclick = () => { letGo(); toast('Everything can vary again from the next new song. Length stays as you set it.'); };
  function chips() {
    const l = [], add = (t, f) => l.push([t, f]);
    for (const k in SH) if (k !== 'mins' && want[k] !== undefined) add(SH[k][0] + ': ' + SH[k][4](want[k]), () => delete want[k]);
    if (want.root !== undefined) add('Key of ' + ROOTS[want.root], () => delete want.root);
    for (const k in want.odd) add(ODDN[k] + ': ' + oddWord(want.odd[k]), () => delete want.odd[k]);
    if (want.pool && !want.pin.tuning) add('Tuning: a different one each song', () => delete want.pool);
    const p = want.pin, nm = { scale: v => 'Scale: ' + (C.scalesOf(p.tuning).find(o => o.i === v) || { name: 'chosen' }).name, meter: v => v, tuning: v => C.getTuning(v).name, poly: v => C.getDevice(v).name, fx: v => (C.FX.find(f => f.k === v) || {}).name, tone: v => v === 'dark' ? 'Dark' : 'Bright', backwards: () => 'Backwards echo', even: v => v + ' even hits a bar', swing: v => v <= .505 ? 'No swing' : 'Swing ' + Math.round(v * 100) + '%', reverb: v => v < .1 ? 'No reverb' : 'Reverb ' + Math.round(v * 100) + '%', echo: v => v < .1 ? 'No echo' : 'Echo ' + Math.round(v * 100) + '%', wow: v => v < .1 ? 'No tape wobble' : 'Tape wobble', stutter: () => 'Stutters' };
    for (const k in p) add(nm[k] ? nm[k](p[k]) : C.NAMES[p[k]] || p[k], () => delete p[k]);
    if (want.a4 !== undefined) add('A = ' + want.a4 + ' Hz', () => delete want.a4); for (const k in want.parts || {}) { const p = want.parts[k]; add({ verse: 'Verse', hook: 'Hook', bridge: 'Bridge' }[k] + ' in ' + [p.meter, p.tuning && C.getTuning(p.tuning).name].filter(Boolean).join(', '), () => { delete want.parts[k]; if (!Object.keys(want.parts).length) delete want.parts; }); }
    for (const k of want.not || []) add('No ' + C.NAMES[k].toLowerCase(), () => { want.not = want.not.filter(x => x !== k); if (!want.not.length) delete want.not; });
    for (const k of want.off || []) add('No ' + C.TRACK_NAMES[k].toLowerCase(), () => { want.off = want.off.filter(x => x !== k); if (!want.off.length) delete want.off; });
    for (const k in want.vol || {}) add(C.TRACK_NAMES[k] + (want.vol[k] < 1 ? ' quieter' : ' louder'), () => { delete want.vol[k]; if (!Object.keys(want.vol).length) delete want.vol; });
    const box = $('wants'); box.replaceChildren(); if (note) box.append(el('p', { class: 'hint', textContent: note })); if (missed.length) box.append(el('p', { class: 'hint', textContent: 'I didn’t recognise: ' + missed.join(', ') + '.' }));
    if (l.length) { box.append(el('h2', { textContent: 'You asked for' })); const c = el('div', { class: 'chips' }); l.forEach(([t, f]) => c.append(el('button', { class: 'chip', title: 'Let this be random again', onclick: () => { f(); saveWant(); render(); } }, t, el('span', { textContent: '×', ariaLabel: 'remove' })))); c.append(el('button', { class: 'lite', textContent: 'Clear all', onclick: letGo })); box.append(c); }
    $('vary').hidden = !l.length;
  }
  /* A request goes to the built-in reader first. If every word was a plain setting it is used at once;
     otherwise Claude reads it, and the built-in reading is the fallback. */
  let sample = null, reading = null, note = ''; (async () => { try { sample = window.claude && window.claude.use ? await window.claude.use('sample') : null; } catch (e) { } })();
  const busy = on => { $('askgo').textContent = on ? 'Skip' : 'Make it'; $('asking').hidden = !on; };
  /* the example in the box: a different one each visit, and none comes back until all have been shown.
     Every one is fully understood by the built-in reader */
  const IDEAS = ['a carousel in 7/8', 'marimba in 9/8', 'calm bells in 5/4', 'a waltz with theremin', 'rainy, in 19-EDO', 'funk in 11/8', 'maqam with clarinet', 'drones, no drums', 'jazz in 13/8', 'a lullaby in 9/8', 'bossa nova with flute', 'gamelan with flute', 'harpsichord in 5/8', 'tuned birdsong in 5/8', 'robots in 13/16', 'happy song in 10/8', 'underwater music', 'prog rock in 17/16', 'thumb piano lullaby', 'outer space, slow', 'raga with glass bars', '5 against 4, upbeat', 'dreamy, lots of echo', 'choir in 7/4', 'typewriter and tuba', 'a forest in spring', 'like Steve Reich', '17/9 with a fiddle', 'rumba with bongos', 'warm and very slow', 'quarter tones, groovy', 'snow in 6/8', 'singing bowls in 5/4', 'cheerful accordion', 'video game in 15/8', 'a circus in 11/8'];
  { let left = store.get('ideas', []).filter(x => IDEAS.includes(x)); if (!left.length) left = IDEAS.slice(); const [idea] = left.splice(Math.floor(Math.random() * left.length), 1); store.set('ideas', left); $('ask').placeholder = idea; }
  $('askf').onsubmit = async e => {
    e.preventDefault(); if (reading) { reading.abort(); return; } const q = $('ask').value.trim(); if (!q) { make(); return; } $('ask').blur();
    if (recall(q)) { $('body').scrollTop = 0; return; }
    /* start audio during the tap: phones refuse it later */
    if (!playing) boot().then(() => { }); if (ctx && ctx.state !== 'running') ctx.resume();
    if (/^(play |make |give me )?(some ?thing |one |a song |another( one| song)? |more )(just )?(like|similar to) (this|it)( one| song)?[.!]?$/i.test(q)) { more1(); $('body').scrollTop = 0; return; }
    /* "extend it", "extend by 5 minutes", "keep going" */
    const x = !take && /^(please )?(extend|lengthen|keep|make) ?(it|this|the|song|this song|the song)?( going| playing| on)?( by| for)?( another)? ?(\d+)? ?(minutes?|mins?|m)?( longer| more)?( forever| indefinitely| endlessly)?[.!]?$/i.exec(q);
    if (x && (/extend|lengthen/i.test(x[2]) || x[4] || x[9])) { if (x[10] || x[4] && !x[7]) { if (!going) $('going').click(); } else extend(clamp(+x[7] || 2, 1, 60) * 60); if (!playing) start(pos); return; }
    const cur = take ? null : recipe; let a = Ask.parse(q, cur); note = '';
    if (!a.clear && sample) {
      const ctl = reading = new AbortController(); busy(true);
      try { const b = Ask.clean(await sample.json(Ask.prompt(q, cur), { signal: ctl.signal, effort: 'low' })); if (b && b.any) { a = b; note = b.note; } else if (b && b.note) note = b.note; }
      catch (x) { const c = x && x.code; if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(c)) sample = null; else if (c === 'rate_limited') note = 'Claude is busy or you have reached a usage limit, so I used the built-in reader.'; else if (c !== 'cancelled') note = 'Claude couldn’t read that just now, so I used the built-in reader.'; }
      reading = null; busy(false);
    }
    missed = a.missed; if (!a.any) { chips(); if (!note) toast('I couldn’t turn that into a song setting. Try a style, mood, sound, time signature, or length.'); return; }
    if (a.change && cur) { alter(a, q); if (!playing) start(pos >= curDur() - 1 ? 0 : pos); return; }
    const got = a.want; if (got.mins === undefined) got.mins = want.mins; want = got; saveWant(); make(); if (!playing) start(0);
  };
  /* change the song that is playing, keeping everything not mentioned */
  function alter(a, q) {
    const r = clone(recipe), g = a.want; delete r.name;
    /* "make it minor" keeps the tuning and only changes the scale, where the tuning has that scale */
    const mode = g.pin.tuning ? C.getTuning(g.pin.tuning).name : (/\b(major|minor)\b/i.exec(q) || [''])[0];
    if (mode && song) { const now = song.secs[0].tuning, bare = x => x.toLowerCase().replace(/^just |^natural /, ''), hit = C.scalesOf(now).find(o => bare(o.name) === bare(mode)); if (hit) { g.pin.tuning = now; g.pin.scale = hit.i; } }
    /* a list of tunings: this song takes one now, later songs take others */
    const pool = g.pool; delete g.pool; if (pool || g.pin.tuning || g.odd.tuning !== undefined) delete want.pool;
    for (const o of [want, r]) { for (const k in g) if (!['odd', 'pin', 'off', 'vol', 'parts', 'not'].includes(k)) o[k] = g[k]; o.odd = Object.assign(o.odd || {}, g.odd); o.pin = o.pin || {}; for (const k in g.odd) delete o.pin[k]; Object.assign(o.pin, g.pin); if (g.parts) o.parts = Object.assign({}, o.parts, g.parts); if (g.pin.meter || g.pin.tuning) for (const k in o.parts || {}) if (!g.parts || !g.parts[k]) { o.parts[k] = Object.assign({}, o.parts[k]); if (g.pin.meter) delete o.parts[k].meter; if (g.pin.tuning) delete o.parts[k].tuning; } if (g.not) o.not = [...new Set([...(o.not || []), ...g.not])]; if (g.off) o.off = [...new Set([...(o.off || []), ...g.off])]; const back = [...(a.on || []), ...Object.keys(g.pin)]; if (o.off) { o.off = o.off.filter(k => !back.includes(k)); if (!o.off.length) delete o.off; } }
    if (g.pin.tuning) for (const o of [want, r]) if (g.pin.scale === undefined) delete o.pin.scale;
    for (const k of ['meter', 'tuning', 'poly']) if (g.pin[k]) { r.odd[k] = ({ meter: C.getMeter, tuning: C.getTuning, poly: C.getDevice })[k](g.pin[k]).odd; delete want.odd[k]; }
    if (pool) { const l = pool.filter(t => t !== r.pin.tuning); r.pin.tuning = l[Math.floor(Math.random() * l.length)]; r.odd.tuning = C.getTuning(r.pin.tuning).odd; delete want.pin.tuning; delete want.odd.tuning; want.pool = pool; }
    if (g.vol) want.vol = Object.assign(want.vol || {}, g.vol); for (const k in g.vol || {}) r.mix[k] = Object.assign({}, r.mix[k], { vol: g.vol[k] }); for (const k in g.pin) if (r.mix[k]) delete r.mix[k].inst; for (const k of a.on || []) if (r.mix[k]) delete r.mix[k].mute;
    if (g.mins) delete r.ext; if (recipe.name) r.name = recipe.name; saveWant(); setSong(r);
  }
  $('ways').append(...C.PRESETS.map(p => el('button', { class: 'lite', onclick: () => { want = Object.assign({ mins: want.mins, odd: {}, pin: {} }, clone(p.set)); if (p.unison) want.unison = 1; missed = []; note = ''; saveWant(); make(); if (!playing) start(0); } }, el('b', { textContent: p.name }), el('small', { textContent: 'after ' + p.by }))));

  /* ---------- shape and strangeness ---------- */
  const slider = (id, label, min, max, step, fmt, get, set, free) => { const o = el('output'), i = el('input', { type: 'range', id, min, max, step }); i.oninput = () => o.textContent = fmt(+i.value); i.onchange = () => set(+i.value); const b = el('div', { class: 'ctl' }, el('label', { htmlFor: id, textContent: label }), o, i); if (free) b.append(el('button', { class: 'any', textContent: 'Any', ariaLabel: label + ': let it vary in new songs', onclick: () => { free(); saveWant(); render(); i.focus({ preventScroll: true }); toast(label + ' can vary again from the next new song.'); } })); b.sync = pinned => { i.value = get(); o.textContent = fmt(get()); b.classList.toggle('pin', !!pinned); }; return b; };
  const select = (id, label, opts, get, set) => { const s = el('select', { id }); opts.forEach(([v, t]) => s.append(el('option', { value: v, textContent: t }))); s.onchange = () => set(s.value); const b = el('div', {}, el('label', { htmlFor: id, textContent: label }), s); b.sync = () => { const v = get() || ''; if (![...s.options].some(o => o.value === v)) s.append(el('option', { value: v, textContent: id === 's-tuning' ? C.getTuning(v).name : id === 's-poly' ? C.getDevice(v).name : v })); s.value = v; }; return b; };
  const shapeC = Object.keys(SH).map(k => [k, slider('r-' + k, SH[k][0], ...SH[k].slice(1), () => recipe[k], v => change(k, v), k === 'mins' ? null : () => delete want[k])]);
  $('shape').append(...shapeC.map(x => x[1])); const any = ['', 'Any'];
  const more = [select('s-root', 'Key', [any, ...ROOTS.map((r, i) => ['k' + i, r])], () => want.root === undefined ? '' : 'k' + want.root, v => { if (v) change('root', +v.slice(1)); else { delete want.root; saveWant(); render(); } }), select('s-tone', 'Colour', [any, ['bright', 'Bright'], ['dark', 'Dark']], () => want.pin.tone, v => change('pin.tone', v))];
  $('shape').append(el('div', { class: 'pair' }, ...more));
  const oddC = Object.keys(ODDN).map(k => [k, slider('o-' + k, ODDN[k], 0, 1, .01, oddWord, () => recipe.odd[k], v => change('odd.' + k, v), () => { delete want.odd[k]; delete want.pin[k]; if (k === 'tuning') delete want.pool; })]);
  const PICK = { meter: ['Exact time signature', C.METERS.map(m => [m.id, m.id])], poly: ['Exact cross-rhythm', C.DEVICES.map(d => [d.id, d.name])], tuning: ['Exact tuning', C.TUNINGS.map(t => [t.id === 'ji5' ? 'just' : t.id, t.name + ': ' + t.blurb.toLowerCase()])], fx: ['Exact effect', C.FX.map(f => [f.k, f.name])] }, pickC = [];
  const typed = () => { const i = el('input', { id: 's-meter', class: 'txt', autocomplete: 'off', placeholder: 'Any, such as 17/9' }); i.setAttribute('list', 'meters'); const d = el('datalist', { id: 'meters' }); d.append(...PICK.meter[1].map(([v]) => el('option', { value: v }))); i.onchange = () => { const v = i.value.trim(); if (!v) { change('pin.meter', ''); return; } const m = Ask.parse(v).want.pin.meter; if (m) change('pin.meter', m); else { toast('That isn’t a time signature I can play. Try 17/9, 3+3+2/8 or 7/8 + 5/8.'); i.value = want.pin.meter || ''; } }; const b = el('div', {}, el('label', { htmlFor: 's-meter', textContent: PICK.meter[0] }), i, d); b.sync = () => { i.value = want.pin.meter || ''; }; return b; };
  /* the scale within the tuning that is pinned, or else the one playing now; choosing a scale holds on to that tuning too */
  const cap = x => x[0].toUpperCase() + x.slice(1), tunedTo = () => want.pin.tuning || recipe.pin.tuning || song.secs[0].tuning, scaleC = (() => {
    const s = el('select', { id: 's-scale' }), b = el('div', {}, el('label', { htmlFor: 's-scale', textContent: 'Scale' }), s);
    s.onchange = () => { const t = tunedTo(), v = s.value; if (v === '') { change('pin.scale', ''); return; } if (want.pin.tuning !== t) { want.pin.tuning = t; delete want.odd.tuning; recipe.pin.tuning = t; recipe.odd.tuning = C.getTuning(t).odd; } change('pin.scale', +v); };
    b.sync = () => { const l = C.scalesOf(tunedTo()); s.replaceChildren(el('option', { value: '', textContent: l.length > 1 ? 'Let it choose' : cap(l[0].name) }), ...(l.length > 1 ? l.map(o => el('option', { value: o.i, textContent: cap(o.name) })) : [])); s.disabled = l.length < 2; s.value = want.pin.scale === undefined || !l.some(o => o.i === want.pin.scale) ? '' : want.pin.scale; }; return b;
  })(); pickC.push(scaleC);
  oddC.forEach(([k, s]) => { $('odds').append(s); if (PICK[k]) { const p = k === 'meter' ? typed() : select('s-' + k, PICK[k][0], [['', 'Let it choose'], ...PICK[k][1]], () => want.pin[k], v => change('pin.' + k, v)); p.className = 'pair'; if (k === 'tuning') { const sel = p.querySelector('select'), gs = {}; for (const x of [...C.Lore.FAMILIES.filter(f => f.id !== 'just').map(f => Object.assign({ group: 'Whole traditions' }, f)), ...C.Lore.SCALES]) { if (!gs[x.group]) { gs[x.group] = document.createElement('optgroup'); gs[x.group].label = x.group; sel.append(gs[x.group]); } gs[x.group].append(el('option', { value: x.id, textContent: x.name })); } } p.style.marginBottom = '18px'; pickC.push(p); $('odds').append(p); if (k === 'tuning') { p.style.marginBottom = '8px'; scaleC.className = 'pair'; scaleC.style.marginBottom = '18px'; p.after(scaleC); } } });

  /* ---------- layers ---------- */
  const layC = C.TRACKS.map(k => {
    const mute = el('button', { class: 'mute', onclick: () => { const m = recipe.mix[k] = recipe.mix[k] || {}; m.mute = m.mute ? 0 : 1; sendMix(); layers(); codeLabel(); } }), vol = el('input', { type: 'range', min: 0, max: 1.6, step: .02, id: 'v-' + k, ariaLabel: C.TRACK_NAMES[k] + ' volume' }), sel = el('select', { id: 'i-' + k, ariaLabel: C.TRACK_NAMES[k] + ' sound' });
    vol.oninput = () => { (recipe.mix[k] = recipe.mix[k] || {}).vol = +vol.value; sendMix(); }; vol.onchange = codeLabel; sel.append(el('option', { value: '', textContent: 'As written' }), ...Object.keys(C.INST[k]).map(i => el('option', { value: i, textContent: C.NAMES[i] })));
    sel.onchange = () => { const m = recipe.mix[k] = recipe.mix[k] || {}; if (sel.value) m.inst = sel.value; else delete m.inst; sendMix(); layers(); info(true); fit(); codeLabel(); };
    $('layers').append(el('div', { class: 'lay' }, mute, el('div', {}, el('small', { textContent: C.TRACK_NAMES[k] }), vol), sel)); return { k, mute, vol, sel };
  });
  function layers() { layC.forEach(({ k, mute, vol, sel }) => { const m = recipe.mix[k] || {}; mute.textContent = m.mute ? 'Off' : 'On'; mute.setAttribute('aria-pressed', !!m.mute); mute.setAttribute('aria-label', 'Mute ' + C.TRACK_NAMES[k]); vol.value = m.vol === undefined ? 1 : m.vol; sel.value = m.inst || ''; }); }

  /* sliders under a finger: up or down scrolls, a tap does nothing, and a sideways drag moves the knob from where it is */
  const coarse = matchMedia('(hover:none) and (pointer:coarse)');
  document.querySelectorAll('#body input[type=range]').forEach(i => {
    const w = el('span', { class: 'rng' }); i.replaceWith(w); w.append(i); let d = null;
    const say = t => i.dispatchEvent(new Event(t, { bubbles: true }));
    w.onpointerdown = e => { if (coarse.matches && e.isPrimary) d = { id: e.pointerId, x: e.clientX, y: e.clientY, v: +i.value, on: 0 }; };
    w.onpointermove = e => {
      if (!d || e.pointerId !== d.id) return; const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.on) { if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { d = null; return; } if (Math.abs(dx) < 8 || Math.abs(dx) < 1.5 * Math.abs(dy)) return; d.on = 1; d.x = e.clientX; try { w.setPointerCapture(d.id); } catch (x) { } return; }
      i.value = d.v + dx / Math.max(60, i.clientWidth - 26) * (i.max - i.min); say('input');
    };
    w.onpointerup = () => { if (d && d.on && +i.value !== d.v) say('change'); d = null; };
    w.onpointercancel = () => { if (d && d.on) { i.value = d.v; say('input'); } d = null; };
  });

  /* ---------- play along ---------- */
  const PK = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';', 'q', 'w', 'e', 'r', 't']; let padF = [], padKey = '', cache = {};
  $('padinst').append(...['kalimba', 'epiano', 'guitar', 'koto', 'kora', 'marimba', 'metallo', 'glassbars', 'synthlead', 'clarinet', 'duduk', 'theremin', 'vox', 'jawharp', 'prepared', 'toy', 'bubbles', 'birds'].map(i => el('option', { value: i, textContent: C.NAMES[i] }))); $('padinst').onchange = () => { cache = {}; };
  function pads(sec) {
    const key = sec.tuning + sec.scale + sec.tonic; if (key === padKey) return; padKey = key; cache = {}; const T = C.getTuning(sec.tuning), sc = C.scaleNamed(sec.tuning, sec.scale), S = C.Scale(T, sc, sec.tonic), d0 = S.place(0, 262); padF = [];
    $('pads').replaceChildren(...Array.from({ length: 15 }, (_, i) => { const d = d0 + i, c = ((S.cents(d) % T.period) + T.period) % T.period; padF.push({ f: S.hz(d), tn: T.id }); const b = el('button', { class: Math.abs(c) < 1 ? 'root' : '', textContent: Math.abs(c) < 1 ? 'home' : Math.round(c), ariaLabel: 'Note ' + (i + 1) }); b.dataset.i = i; return b; }));
  }
  async function hit(i, v = .85) {
    const p = padF[i]; if (!p) return; await boot(); if (ctx.state !== 'running') ctx.resume(); const inst = $('padinst').value, k = inst + i, note = { i: inst, f: p.f, tn: p.tn, d: .5, v };
    if (inst === 'clarinet' && !cache[k]) { const d = await soon(clar, 1500); if (d) Synth.record(d); } if (!cache[k]) { const [L, R] = Synth.single(note, ctx.sampleRate, 1.8), b = ctx.createBuffer(2, L.length, ctx.sampleRate); b.copyToChannel(L, 0); b.copyToChannel(R, 1); cache[k] = b; }
    const s = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = .55; s.buffer = cache[k]; s.connect(g); g.connect(ctx.destination); s.start(); if (recording) worker.postMessage({ cmd: 'note', note, f: heardFrame() });
    const b = $('pads').children[i]; if (b) { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 140); }
  }
  { const on = {}; const at = e => { const t = document.elementFromPoint(e.clientX, e.clientY), b = t && t.closest('#pads button'); return b ? +b.dataset.i : -1; }; $('pads').addEventListener('pointerdown', e => { e.preventDefault(); const i = at(e); if (i >= 0) { on[e.pointerId] = i; hit(i); } }); addEventListener('pointermove', e => { if (on[e.pointerId] === undefined) return; const i = at(e); if (i >= 0 && i !== on[e.pointerId]) { on[e.pointerId] = i; hit(i, .7); } }); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => delete on[e.pointerId]); $('pads').addEventListener('click', e => { if (e.detail === 0) { const b = e.target.closest('button'); if (b) hit(+b.dataset.i); } }); }
  addEventListener('keydown', e => { if ($('help').open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox' || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); $('play').click(); return; } if (e.repeat) return; const i = PK.indexOf(e.key.toLowerCase()); if (i >= 0) hit(i); });

  /* ---------- record ---------- */
  async function toggleRec() {
    if (recording) { stopRec(); return; } if (take) { toast('This is already a recording. Pick a song first.'); return; }
    if (!playing) { await start(pos); await new Promise(r => { const t0 = Date.now(), iv = setInterval(() => { if (heard() || Date.now() - t0 > 4000) { clearInterval(iv); r(); } }, 20); }); }
    recording = { recipe: clone(recipe), pos: heardPos(), at: Date.now() }; worker.postMessage({ cmd: 'rec', f0: heardFrame() }); showRec(); toast('Recording. Changes, mutes, and pad notes are all captured.');
  }
  function stopRec() { worker.postMessage({ cmd: 'recstop', f1: heardFrame() }); recording.done = 1; pend = recording; recording = null; showRec(); } let pend = null;
  function gotTake(d) { if (!pend) return; const r = pend; pend = null; if (d.dur < 1) return; const it = { id: 'r' + Date.now().toString(36), name: C.songName(r.recipe.seed) + ' (take)', kind: 'take', at: Date.now(), dur: d.dur, take: { recipe: r.recipe, pos: r.pos, log: d.log.map(({ gen, fresh, f, ...x }) => x), dur: d.dur } }; keep(it); toast('Take saved in My songs.'); }
  const showRec = () => { $('rec').classList.toggle('on', !!recording); $('rec').setAttribute('aria-pressed', !!recording); $('rec').setAttribute('aria-label', recording ? 'Stop recording' : 'Record'); $('rect').textContent = 'Record'; };

  /* ---------- saved songs: in this browser, and in your Claude account when available ---------- */
  /* the last few songs played, kept without asking; the one playing now is not listed */
  let recent = store.get('recent', []).filter(x => x && x.recipe), lastPush = 0;
  function note1() {
    if (take) return; const old = recent.find(x => x.recipe.seed === recipe.seed), it = { name: song.name, at: Date.now(), dur: song.dur, recipe: clone(recipe), desc: descr(recipe) };
    recent = [it, ...recent.filter(x => x !== old)].slice(0, 6); store.set('recent', recent); recents(); clearTimeout(lastPush); lastPush = setTimeout(pushRecent, 4000);
  }
  function pushRecent() { if (col) col.doc('recent').set({ json: JSON.stringify({ recent }) }).catch(() => { }); }
  function recents() {
    const l = recent.filter(x => take || !recipe || x.recipe.seed !== recipe.seed).slice(0, 5);
    $('recent').replaceChildren(...(l.length ? l.map(it => { const k = el('button', { class: 'icon', ariaLabel: 'Save ' + it.name, title: 'Save song', onclick: () => saveSong(it.recipe, it.name, it.dur) }); k.innerHTML = IC.keep; return el('div', { class: 'row' }, el('button', { class: 't', onclick: () => open(it) }, el('b', { textContent: it.name }), el('span', { textContent: mmss(it.dur) + ', ' + it.desc })), k); }) : [el('p', { class: 'hint', textContent: 'The last five songs you hear are listed here.' })]));
  }
  let col = null; const descr = r => { const g = C.compose(r), s = g.secs.find(x => x.part === 'Hook') || g.secs[0]; return s.meter + ', ' + s.tuningName + ', ' + s.device.toLowerCase(); };
  function keep(it) { saved = [it, ...saved.filter(x => x.id !== it.id)]; store.set('songs', saved); if (col) push(it); list(); }
  let chain = Promise.resolve(); const push = it => { const c = col; chain = chain.then(() => c.doc(it.id).set({ json: JSON.stringify(it) })).catch(() => { col = null; shut = true; toast('Saved in this browser only.'); }); }; let shut = false;
  const drop = it => { saved = saved.filter(x => x.id !== it.id); store.set('songs', saved); if (col) { const c = col; chain = chain.then(() => c.doc(it.id).delete()).catch(() => { }); } list(); };
  function save() { if (take) { toast('This recording is already saved.'); return; } saveSong(recipe, song.name, song.dur); }
  function saveSong(r, name, dur) {
    const same = Object.assign({}, r); delete same.ext; const id = 's' + hashy(JSON.stringify(same)), had = saved.find(x => x.id === id);
    if (had && (+had.recipe.ext || 0) === (+r.ext || 0)) { toast('Already in My songs.'); return; }
    keep({ id, name: had ? had.name : name, kind: 'song', at: Date.now(), dur, recipe: clone(r), desc: descr(r) }); toast(had ? 'Updated in My songs, now ' + mmss(dur) + ' long.' : 'Saved in My songs.');
  }
  const hashy = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
  const open = it => { if (it.kind === 'take') setSong(clone(it.take.recipe), { take: it.take, fresh: 1 }); else setSong(Object.assign(clone(it.recipe), { name: it.name }), { fresh: 1 }); if (!playing) start(0); };
  let editing = null, sure = null;
  const IC = { keep: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-5-6 5z"/></svg>', pen: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4L16 5l3 3L8 19z"/></svg>', bin: '<svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/></svg>' };
  function list() {
    $('list').replaceChildren(...(saved.length ? saved.map(it => {
      if (editing === it.id) { const i = el('input', { value: it.name, maxLength: 80, ariaLabel: 'Song name' }), done = () => { if (editing !== it.id) return; editing = null; const n = i.value.trim(); if (n && n !== it.name) { it = Object.assign({}, it, { name: n }); saved = saved.map(x => x.id === it.id ? it : x); store.set('songs', saved); if (col) push(it); } list(); }; i.onblur = done; i.onkeydown = e => { if (e.key === 'Enter') done(); }; setTimeout(() => i.select()); return el('div', { class: 'row' }, i); }
      const b = el('div', { class: 'row' }, el('button', { class: 't', onclick: () => open(it) }, el('b', { textContent: it.name }), el('span', { textContent: mmss(it.dur) + (it.kind === 'take' ? ', recorded take' : ', ' + (it.desc || '')) })));
      if (sure === it.id) b.append(el('button', { class: 'go', textContent: 'Delete', onclick: () => { sure = null; drop(it); } }), el('button', { class: 'lite', textContent: 'Keep', onclick: () => { sure = null; list(); } }));
      else { const p = el('button', { class: 'icon', ariaLabel: 'Rename ' + it.name, onclick: () => { editing = it.id; list(); } }), x = el('button', { class: 'icon', ariaLabel: 'Delete ' + it.name, onclick: () => { sure = it.id; list(); } }); p.innerHTML = IC.pen; x.innerHTML = IC.bin; b.append(p, x); } return b;
    }) : [el('p', { class: 'hint', textContent: 'Nothing saved yet. Save a song you like, or press Record to capture a take with your own changes.' })]));
  }
  (async () => {
    const cl = window.claude; if (!cl || !cl.use) return; try {
      const [db, user] = await Promise.all([cl.use('db'), cl.use('user')]); if (!db || !user) return; const id = await user.id(); if (!id) return; const c = db.collection('data/users/' + id); let first = true;
      c.onSnapshot(s => { if (shut) return; const cached = s.metadata && s.metadata.fromCache, got = s.docs.map(d => { try { return JSON.parse(d.data().json); } catch (e) { return null; } }).filter(x => x && x.id && (x.recipe || x.take)).map(x => named(x)); if (cached && first) return; col = c;
        if (first) { const d = s.docs.find(d => d.id === 'recent'); try { const far = d ? JSON.parse(d.data().json).recent.filter(x => x && x.recipe) : []; const seeds = new Set(); recent = [...recent, ...far].sort((a, b) => b.at - a.at).filter(x => !seeds.has(x.recipe.seed) && seeds.add(x.recipe.seed)).slice(0, 6); store.set('recent', recent); recents(); pushRecent(); } catch (e) { } } const ids = new Set(got.map(x => x.id)); if (first) { const known = new Set(store.get('synced', [])); const local = saved.filter(x => !ids.has(x.id) && !known.has(x.id)); first = false; local.forEach(push); saved = got.concat(local); } else saved = got.concat(saved.filter(x => !ids.has(x.id) && Date.now() - x.at < 8000)); saved.sort((a, b) => b.at - a.at); store.set('songs', saved); store.set('synced', saved.map(x => x.id)); if (!editing) list(); }, () => { });
    } catch (e) { }
  })();

  /* ---------- files and codes ---------- */
  let file = null, dl = null; if (!window.claude) at('web'); else {
    const use = n => window.claude.use ? window.claude.use(n).catch(() => null) : Promise.resolve(null), late = setTimeout(() => at('guest'), 4000);
    Promise.all([use('downloads').then(x => dl = x), use('sample')]).then(([d, s]) => { clearTimeout(late); at(d && s ? 'own' : 'guest'); });
  }
  /* what a MIDI file can hold: notes only. MPE is offered when some note is off the piano keys. */
  function midiLabel() { const plain = Midi.onKeys(song, take); $('mpe').hidden = plain; $('midhint').textContent = (plain ? 'MIDI holds' : 'MIDI works almost everywhere. MPE keeps the tuning. Both hold') + ' the notes, not the sounds.'; }
  async function expMidi(mpe) {
    if (jobW) jobW.postMessage({ cmd: 'cancel' }); file = null; const name = fileName() + (mpe ? ' MPE' : ''), what = mpe ? 'MPE' : 'MIDI'; job = { name }; $('job').hidden = false; $('prog').firstChild.style.width = 0; $('jobx').textContent = 'Cancel'; $('jobt').textContent = 'Making the ' + what + ' file.'; $('job').scrollIntoView({ block: 'nearest' });
    try { const mine = job, b = Midi.write(song, { mpe, mix: recipe.mix, take, name: title() }), d = window.claude ? { blob: await Midi.zip(b, name + '.mid'), fmt: 'zip', inside: what + ' file' } : { blob: b, fmt: 'mid' }; if (job === mine) gotFile(d); } catch (e) { job = null; $('jobt').textContent = 'The ' + what + ' file could not be made. Try again.'; }
  }
  const fileName = () => title().replace(/[^\p{L}\p{N} ()-]/gu, '').trim() || 'Uncommon song';
  async function exp(fmt) { if (fmt === 'wav' && curDur() > 3600) { toast('Songs over an hour can only be exported as MP3.'); return; } file = null; const name = fileName(); job = { name }; const mine = job; $('job').hidden = false; $('jobt').textContent = 'Making the ' + (fmt === 'mp3' ? 'MP3' : 'WAV') + '. The music can keep playing.'; $('prog').firstChild.style.width = 0; $('jobx').textContent = 'Cancel'; $('job').scrollIntoView({ block: 'nearest' }); if (!jobW) { jobW = await spawn(); jobW.onmessage = onWorker; jobW.lent = lend(jobW); } await soon(jobW.lent, 15000); if (job !== mine) return; /* its own worker, so playback never waits for an export */ jobW.postMessage({ cmd: 'export', fmt, name, recipe: clone(recipe), take, raw: !window.claude }); } let job = null, jobW = null;
  function gotFile(d) { if (!job) return; file = { blob: d.blob, name: job.name + '.' + d.fmt, inside: d.fmt === 'zip' && (d.inside || 'WAV') }; $('prog').firstChild.style.width = '100%'; $('jobt').textContent = file.name + ' is ready, ' + (d.blob.size < 1e5 ? Math.ceil(d.blob.size / 1024) + ' KB' : (d.blob.size / 1048576).toFixed(1) + ' MB') + (d.fmt === 'zip' ? ' (the ' + (d.inside || 'WAV') + ' is inside)' : '') + '.'; $('jobx').textContent = 'Save file'; saveFile(); }
  async function saveFile() {
    if (!file) return; if (dl) { try { await dl.save({ filename: file.name, data: file.blob }); $('jobt').textContent = file.name + ' saved.' + (file.inside ? ' Open it to get the ' + file.inside + '.' : ''); } catch (e) { const c = e && e.code; $('jobt').textContent = c === 'declined' ? 'Not saved. Press Save file if you still want it.' : c === 'host_unavailable' || c === 'unavailable' ? 'This app can’t save files. Open this page in your phone’s browser, or use the GitHub version.' : c === 'too_large' ? 'That file is too large to save here. Try the MP3.' : 'The file is ready. Press Save file.'; } }
    else if (!window.claude) { const a = el('a', { href: URL.createObjectURL(file.blob), download: file.name }); a.click(); $('jobt').textContent = file.name + ' saved.'; } else $('jobt').textContent = 'Visitors can’t save files from Claude. The GitHub version can export this song.';
  }
  $('jobx').onclick = () => { if (file) saveFile(); else { if (jobW) jobW.postMessage({ cmd: 'cancel' }); job = null; $('job').hidden = true; } };
  $('mp3').onclick = () => exp('mp3'); $('wav').onclick = () => exp('wav'); $('mid').onclick = () => expMidi(false); $('mpe').onclick = () => expMidi(true);
  const b64 = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  /* a plain random song's code is its title; chosen settings add letters after it */
  const codeOf = () => Code.write(recipe) || 'UNC1.' + b64(JSON.stringify(recipe));
  function codeLabel() {
    midiLabel(); $('toweb').href = WEB + '#song=' + encodeURIComponent(codeOf()); const c = codeOf(), own = C.songName(recipe.seed), h = $('codehint');
    if (c === own) h.replaceChildren('Enter ', el('b', { textContent: own }), ' under Ask to hear this exact song again. It works for anyone.');
    else h.replaceChildren(...(c.length < 60 ? ['Enter ', el('b', { textContent: c }), ' under Ask to hear this exact song again. '] : ['Enter this song’s code under Ask to hear it again. ']), 'It works for anyone. The letters hold this song’s settings.');
  }
  $('code').onclick = async () => { const c = codeOf(); try { await navigator.clipboard.writeText(c); toast('Copied. Paste it under Ask on any device to get this exact song.'); } catch (e) { $('ask').value = c; showTab('ask'); $('ask').select(); toast('Copy the code from the box.'); } };
  function decode(q) {
    if (/^UNC1\./.test(q)) { try { const r = C.fresh(JSON.parse(decodeURIComponent(escape(atob(q.slice(5).replace(/-/g, '+').replace(/_/g, '/')))))); for (const k of ['mins', 'evolve', 'surprise', 'energy', 'tempo', 'root']) { r[k] = +r[k]; if (!isFinite(r[k])) return null; } r.mins = clamp(r.mins, .5, 60); if (r.ext !== undefined) r.ext = clamp(+r.ext || 0, 0, 36000); if (r.name) r.name = String(r.name).slice(0, 80); return r; } catch (e) { return null; } }
    const r = Code.read(q); return r && C.fresh(r);
  }
  /* the box also takes a song's title or code, or the name of a saved or recent song */
  function recall(q) {
    const go = r => { try { C.compose(r); } catch (e) { return false; } setSong(r, { fresh: 1 }); if (!playing) start(0); return true; }, hash = /#/.test(q) || /^UNC1\./.test(q);
    if (hash || /^(?=\S*\d)[a-z0-9]{7,9}(-[a-z0-9]+)?$/i.test(q)) { const r = decode(q); missed = []; note = ''; if (r && go(r)) return true; if (hash) toast('That code doesn’t match a song. Check it for a typo.'); return hash; }
    const bare = x => x.toLowerCase().replace(/\(take\)/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), k = bare(q.replace(/^(play|find|open)\s+/i, '')); if (!/ /.test(k) && k.length < 8) return false;
    const seen = new Set(), pool = [...saved, ...recent.filter(x => x.recipe.seed !== recipe.seed || take)].filter(x => { const i = x.kind === 'take' ? x.id : x.name + Code.write(x.recipe); return !seen.has(i) && seen.add(i); }), far = x => Math.min(Ask.distance(k, bare(x.name)), x.was ? Ask.distance(k, bare(x.was)) : 99);
    const have = l => { if (!l.length) return false; missed = []; note = l.length > 1 && far(l[1]) === 0 ? 'You have more than one song called ' + l[0].name + '. This is the latest; the others are in Songs.' : ''; open(l[0]); toast('Playing ' + l[0].name + (saved.includes(l[0]) ? ', from My songs.' : ', from Recent songs.')); return true; };
    const on = n => { if (take || far(song) > n) return false; toast(song.name + ' is the song that’s on now.'); if (!playing) start(pos); return true; };
    const titled = Titles.find(k, Ask.distance), byTitle = () => { missed = []; note = 'This is the song that title makes by itself. If yours had its own settings, enter its full code instead.'; return go(C.fresh(Code.read(titled.seed))); };
    if (have(pool.filter(x => far(x) === 0)) || on(0)) return true; if (titled && titled.exact) return byTitle();
    if (k.length > 8 && (have(pool.filter(x => far(x) <= 2).sort((a, b) => far(a) - far(b)).slice(0, 1)) || on(2))) return true; if (titled) return byTitle();
    if (C.isTitle(k)) { missed = []; note = 'That song isn’t in your saved or recent songs. Songs with two-word names need their code to come back.'; chips(); return true; }
    return false;
  }

  /* ---------- the stage ---------- */
  const title = () => { const it = saved.find(x => take ? x.take && x.take.dur === take.dur && x.take.pos === take.pos : false); return it ? it.name : song.name; };
  let lastSec = null;
  /* a take that was extended while recording shows the longer song */
  const longest = t => { let r = t.recipe; for (const c of t.log) { if (c.cmd === 'load') return t.recipe; if (c.cmd === 'extend') r = c.recipe; } return r; };
  const songPos = t => { if (!take) return t; /* where in the song a take is */ let p = take.pos, at = 0; for (const c of take.log) { if (c.t > t) break; if (c.cmd === 'seek') { p = c.pos; at = c.t; } else if (c.cmd === 'extend') { const q = p + c.t - at; if (q >= c.tail - .05) { p = c.tail; at = c.t; } } else if (c.cmd === 'load') return null; } return p + t - at; };
  /* the description of one section: a bold start, the rest of the first line, and the sounds */
  function words(s) {
    const g = s.groups.map(b => b.join('+')).join(' then '), names = s.layers.filter(l => !(recipe.mix[l] && recipe.mix[l].mute)).map(l => C.NAMES[(recipe.mix[l] && recipe.mix[l].inst) || s.inst[l]].toLowerCase()), fx = Object.keys(s.fx).filter(l => s.layers.includes(l)).map(l => s.fx[l].name.toLowerCase());
    const t = names.concat([...new Set(fx)]).join(', ');
    return [s.part + ': ' + s.meter, (s.den === 4 ? '' : ' as ' + g) + '. ' + s.tuningName + (s.scale && s.scale.toLowerCase() !== s.tuningName.toLowerCase() ? ', ' + s.scale : '') + '. ' + (s.layers.includes('counter') ? s.device + (s.swing ? ', ' + s.swing : '') + '.' : s.swing ? s.swing[0].toUpperCase() + s.swing.slice(1) + '.' : ''), t[0] ? t[0].toUpperCase() + t.slice(1) + '.' : ''];
  }
  const news = s => s.why.map((x, i) => i ? x : x[0].toUpperCase() + x.slice(1)).join(', ');
  function info(force) {
    const p = songPos(heardPos()); let s = song.secs[0]; if (p !== null) for (const x of song.secs) if (x.t <= p + .02) s = x; if (s === lastSec && !force) return s; lastSec = s;
    const [a, b, c] = words(s); $('l1').replaceChildren(el('b', { textContent: a }), b); $('l2').textContent = c; $('now').scrollTop = 0; pads(s); return s;
  }
  function timeline() {
    const d = curDur(), box = $('time'); box.replaceChildren(...(take ? [el('i', { textContent: 'Recorded take', style: 'flex:1'  })] : song.secs.map(s => { const i = el('i', { class: s.part === 'Hook' ? 'hook' : '', textContent: s.d / d > .085 || (innerWidth > 1100 && s.d / d > .05) ? s.part : '', title: s.part + ', ' + s.meter }); i.style.flex = s.d + ' 0 0'; return i; })), el('div', { id: 'head2' })); $('c2').textContent = mmss(d); box.style.gap = song.secs.length > 40 && !take ? 0 : ''; $('more').disabled = $('going').disabled = !!take;
  }
  { const go = e => { const r = $('time').getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * curDur(); }; let d = false; $('time').addEventListener('pointerdown', e => { d = true; $('time').setPointerCapture(e.pointerId); drag = go(e); }); $('time').addEventListener('pointermove', e => { if (d) drag = go(e); }); $('time').addEventListener('pointerup', () => { if (d) { d = false; const t = drag; drag = null; seek(t); } }); $('time').addEventListener('pointercancel', () => { d = false; drag = null; }); $('time').addEventListener('keydown', e => { const k = { ArrowRight: 5, ArrowLeft: -5 }[e.key]; if (k) { e.preventDefault(); seek(heardPos() + k); } }); } var drag = null;

  const cv = $('disc'), g2 = cv.getContext('2d'); let bi = 0, bar = null, dots = [], W = 0, H = 0; const RINGS = ['drone', 'bass', 'riff', 'counter', 'lead', 'perc', 'drums'];
  const sizer = new ResizeObserver(() => { const r = cv.getBoundingClientRect(), q = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; cv.width = W * q; cv.height = H * q; g2.setTransform(q, 0, 0, q, 0, 0); drawn = null; }); sizer.observe(cv); let drawn = null;
  function setBar(t) {
    const B = song.bars; if (bar && t >= bar.t - .001 && t < bar.t + bar.d) return; bi = 0; let lo = 0, hi = B.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (B[m].t <= t + .001) lo = m; else hi = m - 1; } bi = lo; bar = B[bi]; dots = [];
    const ev = song.events, a = bar.t - .02, b = bar.t + bar.d - .02; let l = 0, h = ev.length; while (l < h) { const m = (l + h) >> 1; if (ev[m].t < a) l = m + 1; else h = m; } for (; l < ev.length && ev[l].t < b; l++) { const e = ev[l]; if (!e.g && !(e.k === 'drums' && (e.p === 'ti' || e.p === 'oh'))) dots.push({ r: RINGS.indexOf(e.k), a: (e.t - bar.t) / bar.d, v: e.v, k: e.k, d: Math.min(.98, e.d / bar.d) }); }
    const mk = song.marks.find(m => m.t >= bar.t - .02 && m.t < bar.t + bar.d); const s = song.secs[bar.sec]; tell(mk ? mk.name[0].toUpperCase() + mk.name.slice(1) : s.why.length && bar.t < s.t + 9 ? news(s) : '');
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  function draw() {
    requestAnimationFrame(draw); if (!song || !W) return; const hp = drag !== null && drag !== undefined ? drag : heardPos(), p = songPos(hp), f = hp / curDur(); const hd = $('head2'); if (hd) hd.style.left = `calc(${f * 100}% - 2px)`; const c = mmss(hp); if ($('c1').textContent !== c) { $('c1').textContent = c; $('time').setAttribute('aria-valuenow', Math.round(f * 100)); $('time').setAttribute('aria-valuetext', c); }
    if (recording) $('rect').textContent = mmss((Date.now() - recording.at) / 1000);
    const q = p === null ? 0 : p; setBar(q); info(); if (!playing && drawn === q + '|' + song.recipe.seed + JSON.stringify(recipe.mix)) return; drawn = q + '|' + song.recipe.seed + JSON.stringify(recipe.mix);
    const g = g2, cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 3, x = clamp((q - bar.t) / bar.d, 0, 1), A = u => u * Math.PI * 2 - Math.PI / 2; g.clearRect(0, 0, W, H);
    g.fillStyle = '#140a0f'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    const r0 = R * .33, dr = (R * .93 - r0) / (RINGS.length - 1), tot = bar.g.reduce((a, b) => a + b, 0);
    /* the bar's groups as wedges */
    let at = 0; bar.g.forEach((n, i) => { const a0 = A(at / tot), a1 = A((at + n) / tot), cur = playing && x >= at / tot && x < (at + n) / tot; g.fillStyle = cur ? '#5a2236' : i % 2 ? '#24121b' : '#140a0f'; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a0, a1); g.fill(); at += n; });
    g.strokeStyle = 'rgba(255,159,189,.22)'; g.lineWidth = 1; RINGS.forEach((k, i) => { g.beginPath(); g.arc(cx, cy, r0 + dr * i, 0, 7); g.stroke(); });
    /* polygons for the layers that cross the beat */
    for (const k of ['counter', 'perc']) { const l = dots.filter(d => d.k === k); if (l.length < 3 || (recipe.mix[k] && recipe.mix[k].mute)) continue; g.strokeStyle = 'rgba(255,159,189,.6)'; g.lineWidth = 1.5; g.beginPath(); l.forEach((d, i) => { const rr = r0 + dr * d.r, X = cx + Math.cos(A(d.a)) * rr, Y = cy + Math.sin(A(d.a)) * rr; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); g.stroke(); }
    for (const d of dots) { const rr = r0 + dr * d.r, m = recipe.mix[d.k] && recipe.mix[d.k].mute, since = (x - d.a) * bar.d, on = !m && since >= 0 && since < Math.max(.16, Math.min(d.d * bar.d, 9)), pop = on && !still.matches ? Math.max(0, 1 - since / .16) : 0;
      if (d.d > .2 && d.k !== 'drums' && d.k !== 'perc') { g.strokeStyle = m ? 'rgba(255,255,255,.12)' : on ? '#f2361b' : 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(2, dr * .16); g.beginPath(); g.arc(cx, cy, rr, A(d.a), A(Math.min(1, d.a + d.d * .95))); g.stroke(); }
      g.fillStyle = m ? 'rgba(255,255,255,.18)' : on ? '#f2361b' : '#fff'; g.beginPath(); g.arc(cx + Math.cos(A(d.a)) * rr, cy + Math.sin(A(d.a)) * rr, dr * (.16 + .2 * d.v + .22 * pop), 0, 7); g.fill(); }
    g.strokeStyle = '#ff9fbd'; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx + Math.cos(A(x)) * r0 * .86, cy + Math.sin(A(x)) * r0 * .86); g.lineTo(cx + Math.cos(A(x)) * R * .98, cy + Math.sin(A(x)) * R * .98); g.stroke();
    const s = song.secs[bar.sec], lab = bar.lab || (s.meter.includes('+') ? s.meter.split(' ')[0].replace(/^[\d+]+(?=\/)/, x => x.split('+').reduce((a, b) => a + +b, 0)) : s.meter); g.fillStyle = '#ff9fbd'; g.beginPath(); g.arc(cx, cy, r0 * .8, 0, 7); g.fill(); g.fillStyle = '#17090f'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${r0 * (lab.length > 4 ? .42 : .54)}px "Dela Gothic One","Arial Black",sans-serif`; g.fillText(lab, cx, cy + r0 * .02);
  }

  /* ---------- wiring ---------- */
  const TABS = [['ask', 'Ask'], ['shape', 'Shape'], ['layers', 'Layers'], ['play', 'Play'], ['saved', 'Songs']];
  $('tabs').append(...TABS.map(([k, n]) => el('button', { role: 'tab', id: 'tab-' + k, textContent: n, onclick: () => showTab(k) })));
  function showTab(k) { tab = k; TABS.forEach(([x]) => { $('t-' + x).hidden = x !== k; $('tab-' + x).setAttribute('aria-selected', x === k); }); $('body').scrollTop = 0; }
  function render() {
    lastSec = null; bar = null; drawn = null; $('songname').textContent = title(); fitTitle(); timeline(); chips(); layers(); list(); recents(); codeLabel(); $('back').disabled = !hist.length;
    shapeC.forEach(([k, c]) => c.sync(k !== 'mins' && want[k] !== undefined)); more.forEach(c => c.sync()); oddC.forEach(([k, c]) => c.sync(want.odd[k] !== undefined || want.pin[k])); pickC.forEach(c => c.sync()); info(true); fit();
  }
  $('more').onclick = () => extend(120); $('going').setAttribute('aria-pressed', going); $('going').onclick = () => { going = !going; store.set('going', going); $('going').setAttribute('aria-pressed', going); toast(going ? 'This will keep going until you turn it off.' : 'The song will find its ending.'); keepUp(); };
  $('play').onclick = () => { if (waiting || Date.now() - woke < 700) return; playing ? pause() : start(pos >= curDur() - 1 ? 0 : pos); };
  /* a relative of the song playing. What it keeps belongs to that one song: nothing is added to the held settings */
  const list3 = l => l.length < 3 ? l.join(' and ') : l.slice(0, -1).join(', ') + ', and ' + l[l.length - 1];
  function more1() {
    const name = song.name, q = C.like(recipe, newSeed(), clone(want)); missed = []; note = ''; setSong(q.recipe, { fresh: 1 }); if (!playing) start(0);
    toast('Like ' + name + '. It keeps ' + list3([...new Set(q.kept)].map(x => /^[A-Z][a-z]/.test(x) && !/^(Bohlen|Raga|Maqam|Makam|Dastgah|Persian|Turkish|Japanese|Ethiopian|Pelog|Slendro)/.test(x) ? x[0].toLowerCase() + x.slice(1) : x)) + '.');
  }
  $('like').onclick = more1;
  /* the cheat sheet: a tap outside closes it, and its examples go through the Ask box */
  $('helpb').onclick = () => { $('help').showModal(); $('help').scrollTop = 0; }; $('helpx').onclick = () => $('help').close();
  $('help').onclick = e => { if (e.target === $('help')) { const r = $('help').getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('help').close(); } };
  $('try').onclick = e => { const b = e.target.closest('button'); if (!b) return; $('help').close(); showTab('ask'); $('ask').value = b.textContent; $('askf').requestSubmit(); };
  /* a tuning chosen earlier stays for every new song: say so now and then, with a way to let it go */
  let stuck = 0;
  $('new').onclick = () => {
    missed = []; note = ''; make(); if (!playing) start(0); stuck = want.pin.tuning ? stuck + 1 : 0;
    if (stuck % 5 === 2) toast('New songs are staying in ' + C.getTuning(want.pin.tuning).name.replace(/^Just/, 'just') + '.', 'Vary the tuning', () => { delete want.pin.tuning; delete want.odd.tuning; saveWant(); stuck = 0; render(); toast('The next new song can use any tuning.'); });
  };
  $('back').onclick = () => { const h = hist.pop(); if (h) setSong(h.recipe, { quiet: 1, fresh: 1, take: h.take }); };
  $('rec').onclick = toggleRec; $('save').onclick = $('save2').onclick = save; $('endless').checked = store.get('endless', false); $('endless').onchange = () => store.set('endless', $('endless').checked);
  /* phones on their side: little height, so the two extending buttons move down to the bar,
     and the description shrinks a little if that lets all of it show; past that, it scrolls */
  const flat = matchMedia('(orientation:landscape) and (max-height:520px) and (min-width:560px)');
  /* Room for the description is set once for the whole song, from its longest section, so nothing moves
     as the sections go by or while the slider is dragged. */
  const small = matchMedia('(max-width:559px)');
  function fit() {
    const n = $('now'), ghost = n.cloneNode(); ghost.removeAttribute('id'); ghost.className = 'ghost'; n.style.removeProperty('--fit'); n.style.height = '';
    const roomy = !flat.matches && !small.matches, all = new Set(); for (const s of song.secs) all.add(JSON.stringify(words(s).concat(roomy ? news(s) : '')));
    const list = [...all].sort((a, b) => b.length - a.length).slice(0, 14).map(JSON.parse); $('stage').append(ghost); const cs = getComputedStyle(n); ghost.style.cssText = `width:${n.clientWidth}px;line-height:1.35;font-family:${cs.fontFamily}`;
    ghost.append(...list.map(([a, b, c, w]) => el('div', {}, el('p', {}, el('b', { textContent: a }), b), el('p', { textContent: c }), el('p', {}, el('b', { textContent: w ? '\u2003' + w : '' })))));
    const tall = f => { ghost.style.fontSize = f + 'px'; return Math.ceil(Math.max(...[...ghost.children].map(x => x.getBoundingClientRect().height))); };
    let f = parseFloat(cs.fontSize), h = tall(f);
    if (flat.matches) { const t = $('txt'), room = t.clientHeight - parseFloat(getComputedStyle(t).paddingTop) * 3 - $('songname').offsetHeight; while (h > room && f > 13) h = tall(f = Math.max(13, f - .5)); n.style.setProperty('--fit', f + 'px'); h = Math.min(h, Math.floor(room)); }
    else if (small.matches) h = Math.min(h, Math.ceil(f * 1.35 * 9));
    ghost.remove(); n.style.height = h + 'px'; tell($('why').textContent);
  }
  /* on phones a passing remark shows only when the section leaves room for it */
  function tell(t) { const y = $('why'), n = $('now'); if (y.textContent === t && !y.hidden) return; y.textContent = t; y.hidden = false; if (t && (flat.matches || small.matches) && n.scrollHeight > n.clientHeight + 1) y.hidden = true; }
  /* a long word in a title must not run under the buttons beside it */
  /* titles have three words: two lines at most where the panel sits beside the wheel, up to three where they stack */
  const wide = matchMedia('(min-width:560px) and (min-aspect-ratio:6/5)');
  function fitTitle() { const h = $('songname'); h.style.fontSize = ''; const cs = getComputedStyle(h), s0 = parseFloat(cs.fontSize); for (let s = s0; s > s0 * (flat.matches ? .84 : .72) && (h.scrollWidth > h.clientWidth || wide.matches && h.clientHeight > s * 1.18 * 2.7); s -= 1) h.style.fontSize = s - 1 + 'px'; }
  const place = () => { flat.matches ? $('bar').append($('ext')) : $('c2').before($('ext')); if (song) { fitTitle(); fit(); } }; flat.addEventListener('change', place); place();
  addEventListener('resize', () => { if (song) { timeline(); fitTitle(); fit(); } });
  /* the title can wrap differently once its font arrives: draw it afresh then, so no part of a line is left unpainted */
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { const h = $('songname'); h.hidden = true; void h.offsetHeight; h.hidden = false; if (song) { fitTitle(); fit(); } });
  /* a link ending in #song= and a code opens that song; the ending is then dropped, so a reload doesn't bring the song back */
  function linked() { const m = /^#song=(.+)$/.exec(location.hash); if (!m || window.claude) return null; history.replaceState(null, '', location.pathname + location.search); try { const r = decode(decodeURIComponent(m[1])); if (r) { C.compose(r); return r; } } catch (e) { } toast('That link doesn’t match a song, so here is a new one.'); return null; }
  addEventListener('hashchange', () => { const r = linked(); if (r) { setSong(r, { fresh: 1 }); if (!playing) start(0); } });
  const hot = window.claude && window.claude.hot;
  const begin = d => { d = d || {}; if (d.want) want = d.want; showTab(d.tab || 'ask'); const last = store.get('last', null); if (!recent.length && last) { try { const g = C.compose(C.fresh(last)); recent = [{ name: g.name, at: Date.now(), dur: g.dur, recipe: C.fresh(last), desc: descr(last) }]; } catch (e) { } }
    const again = !!d.recipe, link = linked(); setSong(link || (again ? C.fresh(d.recipe) : C.randomRecipe(newSeed(), clone(want))), { fresh: 1, quiet: 1 }); if (d.pos) pos = d.pos; if (d.ask) $('ask').value = d.ask; if (!again || d.playing) autostart(pos); showPlay(); showRec(); requestAnimationFrame(draw); };
  if (hot && hot.snapshot) hot.snapshot(() => ({ playing: isOn(), want, recipe, tab, pos: heardPos(), ask: $('ask').value })); if (hot && hot.ready) hot.ready(begin); else begin(hot && hot.data);
}
