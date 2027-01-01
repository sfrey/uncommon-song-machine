/* Uncommon: synthesizer. Plays a composed song sample by sample, with no browser audio nodes,
   so the same code runs live, exports files, and could be ported to other hardware. */
const Synth = (() => {
  'use strict';
  const C = typeof Composer !== 'undefined' ? Composer : require('./compose.js');
  const TAU = Math.PI * 2, B = 128, SN = 4096, SIN = new Float32Array(SN + 1);
  for (let i = 0; i <= SN; i++) SIN[i] = Math.sin(TAU * i / SN);
  const sn = p => { p -= Math.floor(p); const x = p * SN, i = x | 0; return SIN[i] + (SIN[i + 1] - SIN[i]) * (x - i); };
  let ns = 22222; const noise = () => { ns = (Math.imul(ns, 1664525) + 1013904223) | 0; return ns / 2147483648; };
  const blep = (p, dp) => { if (p < dp) { p /= dp; return p + p - p * p - 1; } if (p > 1 - dp) { p = (p - 1) / dp; return p * p + p + p + 1; } return 0; };
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

  /* ---------- voices: each has run(L, R, from, to) -> still sounding? ---------- */
  const pan = (v, p) => { v.gl = Math.cos((p + 1) * Math.PI / 4) * 1.2; v.gr = Math.sin((p + 1) * Math.PI / 4) * 1.2; };

  /* Struck things: a sum of ringing partials [ratio, level, decay seconds] */
  class Modal {
    constructor(e, sr, o) {
      this.p = []; const v = e.v, ratios = o.fixed ? o.parts.map(p => p[0]) : C.partialsFor(e.tun, o.parts.map(p => p[0]));
      const long = o.damp ? Math.min(1, .25 + e.d / o.damp) : 1, low = Math.min(1.6, Math.max(.35, Math.sqrt(300 / e.f)));
      o.parts.forEach((q, i) => {
        const f = e.f * ratios[i]; if (f > sr * .42) return;
        const n = o.beat ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const w = TAU * (f + (k ? o.beat * (1 + i * .3) : 0)) / sr, dec = Math.exp(-6.9 / (q[2] * low * long * sr)), a = q[1] * v * Math.pow(v, i * .5) / n;
          this.p.push({ c: 2 * dec * Math.cos(w), d: dec * dec, y1: 0, y2: -a * Math.sin(w) / dec, s: k ? .75 : 1, z: k ? 1 : .75 });
        }
      });
      this.n = Math.round(sr * Math.max(...o.parts.map(q => q[2])) * low * long * 1.05); this.t = 0;
      this.nz = (o.click || 0) * v; this.nd = Math.exp(-1 / (sr * (o.clickT || .004))); this.lp = 0; this.buzz = o.buzz || 0; this.at = o.soft ? 1 / (o.soft * sr) : 1; this.env = 0;
    }
    run(L, R, a, b) {
      const gl = this.gl, gr = this.gr, tmp = Modal.t, bz = this.buzz;
      tmp.fill(0, a, b); const tmp2 = Modal.t2; tmp2.fill(0, a, b);
      for (const p of this.p) { let y1 = p.y1, y2 = p.y2; const c = p.c, d = p.d, s = p.s, z = p.z; for (let i = a; i < b; i++) { const y = c * y1 - d * y2; y2 = y1; y1 = y; tmp[i] += y * s; tmp2[i] += y * z; } p.y1 = y1; p.y2 = y2; }
      for (let i = a; i < b; i++) {
        this.nz *= this.nd; this.lp += .4 * (noise() * this.nz - this.lp); if (this.env < 1) this.env = Math.min(1, this.env + this.at);
        let x = tmp[i], y = tmp2[i]; if (bz) { const q = Math.max(0, x - .12) * bz; x += q * noise(); y += q * noise(); }
        L[i] += (x * this.env + this.lp) * gl; R[i] += (y * this.env + this.lp) * gr;
      }
      this.t += b - a; return this.t < this.n;
    }
  }
  Modal.t = new Float32Array(B); Modal.t2 = new Float32Array(B);

  /* Plucked string */
  class Pluck {
    constructor(e, sr, o) {
      const f = Math.min(e.f, sr / 8), per = sr / f, damp = o.damp, d = per - damp; let N = Math.floor(d - .1); const fr = d - N; this.ap = (1 - fr) / (1 + fr);
      this.N = N; this.buf = new Float32Array(N); this.g = Math.pow(10, -3 / (f * o.t60 * Math.min(1.5, Math.sqrt(220 / f) + .25))); this.g2 = Math.pow(10, -3 / (f * (o.rel || .09))); this.dm = damp;
      const br = clamp(o.bright * (.45 + .55 * e.v), .02, 1), pk = Math.max(1, Math.round(N * (o.pick || .18))); let lp = 0, m = 0;
      if (o.keys) { /* a hammer hits every string alike, so the overtones fall away evenly, with a trace of difference from note to note */ for (let i = -N; i < N; i++) { lp += br * (1 - 2 * ((i + N) % N) / N + .12 * noise() - lp); if (i >= 0) { this.buf[i] = lp; m += lp; } } }
      else for (let i = 0; i < N; i++) { lp += br * (noise() - lp); this.buf[i] = lp; m += lp; }
      m /= N; const src = this.buf.slice(); let mx = 0; for (let i = 0; i < N; i++) { this.buf[i] = src[i] - src[(i - pk + N) % N] * .85 - m * .15; mx = Math.max(mx, Math.abs(this.buf[i])); }
      for (let i = 0; i < N; i++) this.buf[i] *= e.v / (mx || 1);
      this.i = 0; this.x1 = 0; this.a1 = 0; this.ay = 0; this.off = Math.round(e.d * sr); this.n = Math.round(Math.min(e.d + (o.rel || .09) * 1.5, o.t60 * 1.2) * sr); this.t = 0; this.rat = o.rattle || 0; this.drv = o.drive || 0; this.bl = 0;
      this.wah = o.wah; if (o.wah) { this.sr = sr; this.up = 1.5 * (1 + clamp(e.v, 0, 1)); this.w1 = this.w2 = this.wg = 0; }
      /* a soft finger on a thick string: a filter that starts at the first pitch and closes to the second as the note rings */
      this.rd = o.round; if (this.rd) { const [hi, lo, s] = this.rd; this.fc = hi * (.6 + .4 * e.v); this.fl = lo; this.fk = Math.exp(-1 / (s * sr)); this.w = 2 * Math.PI / sr; this.q1 = this.q2 = 0; }
    }
    run(L, R, a, b) {
      const { buf, N, dm, ap, gl, gr } = this; let { i: k, x1, a1, ay } = this;
      for (let i = a; i < b; i++) {
        const g = this.t++ > this.off ? this.g2 : this.g, x = buf[k]; let y = g * ((1 - dm) * x + dm * x1); x1 = x;
        if (this.rat && Math.abs(y) > .18) y -= (y - Math.sign(y) * .18) * this.rat;
        const o = ap * y + a1 - ap * ay; a1 = y; ay = o; buf[k] = o; if (++k >= N) k = 0;
        let z = x; if (this.drv) { z = Math.tanh(z * this.drv) * .7; this.bl += .35 * (z - this.bl); z = this.bl; }
        if (this.rd) { this.fc = this.fl + (this.fc - this.fl) * this.fk; const c = Math.min(.95, this.w * this.fc); this.q1 += c * (z - this.q1); this.q2 += c * (this.q1 - this.q2); z = this.q2; }
        if (this.wah) { /* touch wah: a resonant filter that opens with the strike, further for harder notes, then closes, all the way once the key is let go. The first moments fade in, so the strike itself doesn't knock */
          const T = this.t / this.sr; if ((this.t & 15) === 1) { const over = this.t - this.off; this.wg = Math.PI * 420 * Math.pow(2, this.up * ((1 - Math.exp(-T / .018)) * Math.exp(-T / .26) - (over > 0 ? .5 * (1 - Math.exp(-over / this.sr / .04)) : 0))) / this.sr; }
          const G = this.wg, v3 = z - this.w2, v1 = (this.w1 + G * v3) / (1 + G * (G + .42)), v2 = this.w2 + G * v1; this.w1 = 2 * v1 - this.w1; this.w2 = 2 * v2 - this.w2; z = (v1 * .8 + v2 * .45 + z * .05) * this.wah; if (T < .05) z *= 1 - Math.exp(-T / .007); }
        L[i] += z * gl; R[i] += z * gr;
      }
      this.i = k; this.x1 = x1; this.a1 = a1; this.ay = ay; return this.t < this.n;
    }
  }

  /* Simple envelope: attack, decay to sustain, release */
  class Env { constructor(a, d, s, r, dur, sr) { this.a = 1 / Math.max(1, a * sr); this.d = Math.exp(-3 / (d * sr)); this.s = s; this.r = Math.exp(-5 / (r * sr)); this.off = Math.round(dur * sr); this.end = this.off + Math.round(r * sr); this.t = 0; this.v = 0; this.up = 1; }
    next() { if (this.t++ >= this.off) return this.v *= this.r; if (this.up) { this.v += this.a; if (this.v >= 1) { this.v = 1; this.up = 0; } } else this.v = this.s + (this.v - this.s) * this.d; return this.v; } get done() { return this.t >= this.end; } }

  /* Low brass: overtones that open and close with the breath. The low ones speak first and the high ones follow; long notes swell a little and are never quite steady */
  class Brass {
    constructor(e, sr) {
      let h = Math.imul(Math.round((e.t || 0) * 1000) + 7919, 2654435761) >>> 0; const u = () => { h = Math.imul(h ^ h >>> 15, 2246822519) + 1013904223 >>> 0; return ((h ^ h >>> 13) >>> 0) / 4294967296; }; u();
      this.sr = sr; this.f = e.f; this.v = clamp(e.v, .1, 1.1); this.d = Math.max(.06, e.d); this.p = u(); this.t = 0; this.k = 0; this.br = 0; this.op = 0; this.am = 0; this.sc = e.g ? 0 : -.35 - .25 * u(); this.pk = .35 + .3 * u(); this.at = .03 + .02 * u(); this.w1 = u(); this.w2 = u(); this.dr = 0; this.K = Math.max(2, Math.min(18, Math.floor(2600 / e.f))); this.a = new Float64Array(this.K); this.o = new Float64Array(this.K); this.dp = e.f / sr;
    }
    move() {
      const dt = 32 / this.sr, t = this.t += dt, x = Math.min(1, t / this.d), over = t - this.d;
      const long = clamp((this.d - .3) / .9, 0, 1), arch = 1 - long * (x < this.pk ? .22 * (1 - x / this.pk) : .3 * Math.pow((x - this.pk) / (1 - this.pk), 1.5)), tongue = 1 + .18 * Math.exp(-t / .05), wave = 1 + .03 * sn(this.w1 += dt * 3.1) + .025 * sn(this.w2 += dt * 1.27);
      const want = over > 0 ? 0 : arch * tongue * wave; this.br += (want - this.br) * Math.min(1, dt / (over > 0 ? .035 : this.at)); this.op += (this.br - this.op) * Math.min(1, dt / (over > 0 ? .02 : .045));
      const press = clamp(this.op * (.45 + .6 * this.v), 0, 1.15), roll = 1.1 - .68 * press; let n = 0;
      for (let k = 0; k < this.K; k++) { const q = (k + 1) * this.f, form = 1 + .9 * Math.exp(-(((q - 280) / 170) ** 2)), a = Math.exp(-roll * k) * form * Math.min(1, Math.max(0, (2800 - q) / 900)); this.a[k] = a; n += a * a; } n = this.br * (.4 + .6 * this.v) / Math.sqrt(n); for (let k = 0; k < this.K; k++) this.a[k] *= n;
      this.dp = this.f / this.sr * Math.pow(2, (this.sc * Math.exp(-t / .03) + .035 * sn(this.w2 * 1.9) + .02 * sn(this.w1 * .73)) / 12);
    }
    run(L, R, a, b) {
      const { K, a: A, o } = this; for (let i = a; i < b; i++) { if (this.k-- <= 0) { this.move(); this.k = 31; } this.p += this.dp; if (this.p > 1) this.p -= 1; let x = 0; for (let k = 0; k < K; k++) { o[k] += .012 * (A[k] - o[k]); x += o[k] * sn((k + 1) * this.p + .21 * k * k); } L[i] += x * this.gl; R[i] += x * this.gr; }
      return this.t < this.d + .25;
    }
  }

  /* Two-pair FM: ratios, depths and their decays */
  class Fm {
    constructor(e, sr, o) {
      this.o = o; this.dp = e.f / sr; const br = .4 + .6 * e.v; this.v = e.v; this.E = new Env(o.a || .003, o.d || 1, o.s || 0, o.r || .12, o.free ? Math.max(e.d, o.d) : e.d, sr);
      const top = clamp(2200 / e.f, .3, 1); this.i1 = o.i1 * br * top; this.i2 = (o.i2 || 0) * br * top; this.k1 = Math.exp(-3 / ((o.id1 || .5) * sr)); this.k2 = Math.exp(-3 / ((o.id2 || .1) * sr)); this.p = 0; this.q = 0; this.u = 0; this.w = 0; this.vb = o.vib || 0; this.vp = 0; this.vd = 5.2 / sr; this.hold = this.i1 * (o.is1 || 0);
      this.sld = e.g ? 0 : o.slide || 0; this.sk = Math.exp(-1 / (.03 * sr));
    }
    run(L, R, a, b) {
      const o = this.o, gl = this.gl * this.v, gr = this.gr * this.v, dp0 = this.dp, i10 = this.hold;
      for (let i = a; i < b; i++) {
        const en = this.E.next(); let dp = dp0; if (this.vb) { this.vp += this.vd; dp *= 1 + this.vb * sn(this.vp) * Math.min(1, this.E.t * this.vd * .5); } if (this.sld) { dp *= 1 - this.sld; this.sld *= this.sk; }
        this.p += dp; this.q += dp * o.r1; this.i1 = i10 + (this.i1 - i10) * this.k1; this.i2 *= this.k2;
        let x = sn(this.p + this.i1 * sn(this.q));
        if (o.i2) { this.u += dp * (o.c2 || 1); this.w += dp * o.r2; x = x * (1 - o.m2) + o.m2 * sn(this.u + this.i2 * sn(this.w)); }
        x *= en; L[i] += x * gl; R[i] += x * gr;
      }
      return !this.E.done;
    }
  }

  /* Saw / pulse pair through a resonant low-pass, with glide and vibrato */
  class Sub {
    constructor(e, sr, o) {
      this.o = o; this.sr = sr; this.dp = e.f / sr; this.v = e.v; this.E = new Env(o.a, o.d, o.s, o.r, e.d, sr); this.p1 = Math.abs(noise()); this.p2 = Math.abs(noise()); this.p3 = Math.abs(noise()); this.z1 = 0; this.z2 = 0; this.y1 = 0; this.y2 = 0; this.fe = 1; this.fk = Math.exp(-3 / ((o.fd || .3) * sr)); this.vp = 0; this.gd = e.from ? e.from / e.f - 1 : 0; this.gk = Math.exp(-1 / ((o.glide || .03) * sr)); this.f = e.f; this.c = 0;
      this.nl = 0;
    }
    run(L, R, a, b) {
      const o = this.o, dt = o.det || 0, k = 1 / (o.q || .8), pw = o.pw || 0;
      const g0 = () => { const fc = clamp(o.fc + this.f * (o.trk || 0) + o.fe * this.fe * (.4 + .6 * this.v), 40, this.sr * .4); return Math.tan(Math.PI * fc / this.sr); };
      let g = g0(), a1 = 1 / (1 + g * (g + k));
      for (let i = a; i < b; i++) {
        if ((i & 31) === 0) { g = g0(); a1 = 1 / (1 + g * (g + k)); }
        this.fe *= this.fk; const en = this.E.next(); let dp = this.dp; if (o.vib) { this.vp += (o.vr || 5.4) / this.sr; dp *= 1 + o.vib * sn(this.vp) * Math.min(1, this.E.t / (.35 * this.sr)); } if (this.gd) { dp *= 1 + this.gd; this.gd *= this.gk; }
        const d2 = dp * (1 + dt), d3 = dp * (1 - dt * .8); let p = this.p1 += dp; if (p >= 1) p = this.p1 -= 1; let q = this.p2 += d2; if (q >= 1) q = this.p2 -= 1;
        let s1, s2; if (pw) { let h = p + pw; if (h >= 1) h--; s1 = (p < 1 - pw ? 1 : -1) * .7 + (blep(p, dp) - blep(h, dp)) * .7; s2 = s1; } else { s1 = 2 * p - 1 - blep(p, dp); s2 = 2 * q - 1 - blep(q, d2); }
        let l, r; if (dt > .002) { let w = this.p3 += d3; if (w >= 1) w = this.p3 -= 1; const s3 = 2 * w - 1 - blep(w, d3); l = (s1 * .7 + s2) * .55; r = (s1 * .7 + s3) * .55; } else l = r = (s1 + s2) * .5;
        if (o.air) { const n = this.an = (this.an || 0) + .15 * (noise() * o.air * .6 - (this.an || 0)); l += n; r += n; } if (o.sub) { const z = sn(p * 1) * o.sub; l += z; r += z; }
        let v3 = l - this.z2, v1 = a1 * (this.z1 + g * v3), v2 = this.z2 + g * v1; this.z1 = 2 * v1 - this.z1; this.z2 = 2 * v2 - this.z2; l = v2;
        if (dt > .002) { v3 = r - this.y2; v1 = a1 * (this.y1 + g * v3); v2 = this.y2 + g * v1; this.y1 = 2 * v1 - this.y1; this.y2 = 2 * v2 - this.y2; r = v2; } else r = l;
        if (o.drive) { l = Math.tanh(l * o.drive); r = dt > .002 ? Math.tanh(r * o.drive) : l; }
        const m = en * this.v; L[i] += l * m * this.gl; R[i] += r * m * this.gr;
      }
      return !this.E.done;
    }
  }

  /* Held tones built from partials: organs, reeds, glass, clarinet, tuned wind */
  class Add {
    constructor(e, sr, o) {
      this.o = o; this.sr = sr; this.v = e.v; this.E = new Env(o.a, 1, 1, o.r, e.d, sr); const rt = C.partialsFor(e.tun, o.amps.map((_, i) => (o.odd ? 2 * i + 1 : i + 1)));
      this.q = []; o.amps.forEach((a, i) => { const f = e.f * rt[i]; if (f < Math.min(9000, sr * .42)) this.q.push({ p: Math.abs(noise()), dp: f / sr, a: a * (o.dark ? Math.min(1, 1200 / f) : 1), w: Math.abs(noise()), wr: (.1 + Math.abs(noise()) * .5) / sr }); }); this.vp = Math.abs(noise()); this.gd = e.from && o.glide ? e.from / e.f - 1 : 0; this.gk = Math.exp(-1 / ((o.glide || .05) * sr)); this.n1 = 0; this.n2 = 0; this.pf = 1; this.pk = Math.exp(-1 / (.06 * sr));
    }
    run(L, R, a, b) {
      const o = this.o, tr = o.trem || 0, vb = o.vib || 0; let fm = 1;
      for (let i = a; i < b; i++) {
        const en = this.E.next() * this.v; this.vp += (o.vr || 4.6) / this.sr; const vs = vb || tr ? sn(this.vp) * Math.min(1, this.E.t / (.4 * this.sr)) : 0; fm = 1 + vb * vs + this.gd; if (this.gd) this.gd *= this.gk;
        let l = 0, r = 0; for (const q of this.q) { q.p += q.dp * fm; if (q.p >= 1) q.p -= 1; const x = q.p * SN; const s = SIN[x | 0] * q.a; if (o.move) { q.w += q.wr; const m = sn(q.w) * o.move; l += s * (1 + m); r += s * (1 - m); } else { l += s; r += s; } }
        if (o.breath) { /* a puff as the note speaks, then next to nothing: steady breath is heard as hiss */ this.n1 += .25 * (noise() - this.n1); this.n2 += .12 * (this.n1 - this.n2); const n = this.n2 * o.breath * (.1 + .7 * (this.pf *= this.pk)); l += n; r += n; }
        const m = en * (1 + tr * vs); L[i] += l * m * this.gl; R[i] += r * m * this.gr;
      }
      return !this.E.done;
    }
  }

  /* Duduk, as a working model: breath pushes a big soft reed, the reed lets puffs of air into a cylindrical pipe, and
     the pipe's echo moves the reed. The reed's slowness (480 Hz, heavily damped by the lips, as measured by researchers
     in 2024) is what makes the real one so dark. On top of that comes a little of an oboe's color and a hint of breath,
     both driven by the pipe's own swing so that they are one sound.
     One player plays a whole phrase: joined notes change the length of the same sounding pipe. */
  const SHORT = [[190, .056], [238, .0571], [277, .0756], [323, .1191], [377, .1985], [440, .2394], [600, .2437], [1300, .26]];
  const shorten = f => { let i = 0; while (i < SHORT.length - 2 && f > SHORT[i + 1][0]) i++; const [a, x] = SHORT[i], [b, y] = SHORT[i + 1]; return x + (y - x) * clamp((f - a) / (b - a), 0, 1); };
  class Duduk {
    constructor(e, sr) {
      this.sr = sr; this.buf = new Float32Array(4096); this.w = 0; this.x = 0; this.xv = 0; this.lp = 0; this.dc = 0; this.o1 = 0; this.gam = 0; this.room = new Float32Array(2048); this.rw = 0; this.rl = 0;
      this.D = 0; this.K = 0; this.k = 0; this.t = 0; this.pt = 0; this.fix = 0; this.cz = -1; this.cl = 0; this.cn = 0; this.vp = 0; this.vw = 0; this.dr = 0; this.dz = 0; this.fl = 0; this.fz = 0; this.vib = 0; this.puff = 0; this.nz = 0; this.nz2 = 0; this.gate = 0; this.out = 0; this.heard = []; this.queue = null; this.quiet = 0;
      this.oh = new Float64Array(26); this.ot = new Float64Array(26); this.okk = 0; this.of = e.f; this.s1 = 0; this.s2 = 0; this.sd = 48271; this.a1 = 0; this.a2 = 0; this.al = 0; this.am = 0; this.ag = Math.tan(Math.PI * 1500 / sr);
      this.aim(e, null);
    }
    /* small choices that differ from note to note but are the same every time the song plays */
    aim(e, was) {
      let h = Math.imul(Math.round((e.t || 0) * 1000) + 104729, 2654435761) >>> 0; const u = () => { h = Math.imul(h ^ h >>> 15, 2246822519) + 1013904223 >>> 0; return ((h ^ h >>> 13) >>> 0) / 4294967296; }; u();
      const f = e.f, st = was ? 12 * Math.log2(f / was) : 0; this.f0 = was ? this.fnow || was : f * Math.pow(2, -(.35 + .4 * u()) / 12); this.f = f; this.v = clamp(e.v, .1, 1.1); this.t = 0; this.d = Math.max(.05, e.d); this.done = false;
      this.g = was ? (Math.abs(st) < 3.2 && this.d > .3 && u() < .35 ? .10 + .05 * u() : .028 + .02 * u()) : .06 + .04 * u(); this.vd = .3 + .3 * u(); this.vr = 4.7 + .9 * u(); this.vdep = this.d > .45 ? .16 + .14 * u() : .06;
      /* the longer the note, the more its pitch and its loudness waver: least up to .4 s, most from 1.5 s */
      const long = clamp((this.d - .4) / 1.1, 0, 1); this.vdep *= 1.35 + .75 * long; this.trem = .08 + .16 * long; this.pk = .4 + .3 * u(); this.at = was ? .02 : .035 + .025 * u(); if (!was) { this.puff = .5 + .5 * u(); this.pt = 0; }
      /* an ornament: a flick up to a note of the tune just heard, on the way in. A repeated note always needs one, or the breath, to part it from the last. */
      this.flick = 0; const near = this.heard.filter(x => x > f * 1.03 && x < f * 1.2).sort((a, b) => a - b)[0], same = was && Math.abs(st) < .2; this.dip = same ? 1 : 0; if (near && was && !e.g && this.d > .2 && (same ? u() < .6 : st < 0 && u() < .3)) { this.flick = near; this.fe = .055 + .025 * u(); this.dip = 0; }
      if (!this.heard.some(x => Math.abs(x / f - 1) < .01)) { this.heard.push(f); if (this.heard.length > 9) this.heard.shift(); }
    }
    /* how strong each overtone of the oboe's color is at this pitch: most around 1 kHz, a little around 3 kHz */
    color() {
      const ot = this.ot; let n = 0; for (let k = 1; k < 26; k++) { const q = (k + 1) * this.of, a = q > 6000 ? 0 : (.42 * Math.exp(-(((q - 450) / 520) ** 2)) + Math.exp(-(((q - 1080) / 330) ** 2)) + .12 * Math.exp(-(((q - 2900) / 520) ** 2)) + .1 * Math.exp(-q / 2500)) * Math.min(1, (6000 - q) / 1500); ot[k] = a; n += a * a; }
      n = 1 / Math.sqrt(n || 1); for (let k = 1; k < 26; k++) ot[k] *= n;
    }
    /* can the next note join this one? */
    joins() { return !this.queue && this.out < .5 && this.t < this.d + .1; }
    next(e, off) { this.queue = [e, off]; }
    move() {
      const dt = 32 / this.sr, t = this.t += dt; this.pt += dt; const x = Math.min(1, t / this.d), slow = dt / .22; this.vw += (noise() - this.vw) * slow; this.dz += (noise() - this.dz) * slow; this.dr += (this.dz - this.dr) * slow; this.fz += (noise() - this.fz) * .05; this.fl += (this.fz - this.fl) * .05;
      let to = this.f, from = this.f0, s = clamp(t / this.g, 0, 1); if (this.flick) { if (t < this.fe) to = this.flick; else { from = this.flick; s = clamp((t - this.fe) / .03, 0, 1); } } s = s * s * (3 - 2 * s);
      this.vp += dt * this.vr * (1 + 1.5 * this.vw); const on = clamp((t - this.vd) / .7, 0, 1); this.vib = sn(this.vp) * on * on * (3 - 2 * on) * (1 + 2 * this.vw);
      const over = t - this.d, end = clamp(over / .13, 0, 1), semis = this.vib * this.vdep + this.dr * 1.1 + this.fl * .25 - end * .35, f = this.fnow = from * Math.pow(to / from, s), fq = f * Math.pow(2, semis / 12);
      /* breath: swells into long notes, arches over the phrase, leans with the lips, and is never quite steady */
      const swell = this.d > .35 ? (x < this.pk ? .8 + .2 * sn(.25 * x / this.pk) : 1 - .17 * Math.pow((x - this.pk) / (1 - this.pk), 1.5)) : .94, arch = .95 + .07 * sn(Math.min(.5, this.pt / 7)); let G = (.4 + .22 * this.v) * swell * arch * (1 + .06 * this.vib + .5 * this.dr + .25 * this.fl) + .02; if (this.dip) G *= 1 - .55 * Math.exp(-Math.pow((t - .025) / .02, 2)); if (s < 1 && !this.dip) G *= 1 - .07 * sn(.5 * s); if (over > 0) G *= 1 - end;
      const D = this.sr / (2 * fq) * (1 - shorten(fq)) * Math.pow(2, -this.fix / 1200); if (!this.D) this.D = D; this.dD = (D - this.D) / 32; this.dG = (G - this.gam) * Math.min(1, dt / (this.pt < .1 ? this.at * .4 : .012)) / 32;
      const fr = clamp(480, 0, 2.55 * fq), wr = 2 * Math.PI * Math.max(fr, 1.18 * fq) / this.sr; this.w2 = wr * wr; this.wq = wr / 3.3; this.want = fq; const lv = over > 0 ? 1 - end : 1; this.dg = (lv * (.55 + .45 * this.v) * (1 + this.trem * this.vib) - this.gate) / 32 * Math.min(1, dt / .006); this.out = end;
      this.lpk = clamp(.55 * 44100 / this.sr, .2, .8);
    }
    run(L, R, a, b) {
      const { buf, room } = this, N = 4095, sr = this.sr, ms = sr / 1000;
      for (let i = a; i < b; i++) {
        if (this.queue && this.queue[1]-- <= 0) { const e = this.queue[0]; this.queue = null; this.aim(e, this.f); this.k = 0; }
        if (this.k-- <= 0) { this.move(); this.k = 31; } this.D += this.dD; this.gam += this.dG; this.gate += this.dg;
        /* a trace of roughness in the breath, all of it below the hiss */
        this.nz += .06 * (noise() - this.nz); this.puff *= .99985; const G = this.gam * (1 + this.nz * (.012 + .16 * this.puff));
        const r = this.w - this.D + 8192, j = r | 0, q = r - j, d = buf[j & N] * (1 - q) + buf[(j + 1) & N] * q; this.lp += this.lpk * (d - this.lp); const back = -.94 * this.lp;
        const W = .52 * Math.max(0, 1 + this.x), V = G - 2 * back, u = (V < 0 ? -.5 : .5) * (W * Math.sqrt(W * W + 4 * Math.abs(V)) - W * W), p = 2 * back + u;
        this.xv += this.w2 * (p - G - this.x) - this.wq * this.xv; this.x += this.xv; if (this.x < -1.3) { this.x = -1.3; this.xv = 0; } buf[this.w] = back + u; this.w = (this.w + 1) & N;
        /* what leaves the pipe: no steady pressure, and the overtones a little more easily than the fundamental */
        this.dc += .004 * (p - this.dc); const y0 = p - this.dc; let y = y0 + .9 * (y0 - this.o1); this.o1 += .16 * (y0 - this.o1);
        /* the oboe's color: a filter picks out the fundamental and its quarter-turn twin, which give the exact place in the swing and its strength.
           Every overtone is a multiple of that, so it starts, bends, and stops with the note; there is no second voice to hear. */
        { this.of += .004 * (this.want - this.of); const G = Math.PI * this.of / sr, v3 = y0 - this.s2, v1 = (this.s1 + G * v3) / (1 + G * (G + .5)), v2 = this.s2 + G * v1; this.s1 = 2 * v1 - this.s1; this.s2 = 2 * v2 - this.s2;
          const m = Math.sqrt(v1 * v1 + v2 * v2) + 1e-6, c = v1 / m, d = v2 / m, A = m * .5, oh = this.oh, ot = this.ot; if (this.okk-- <= 0) { this.okk = 63; this.color(); }
          let x = c, z = d, o = 0; for (let k = 1; k < 26; k++) { const t = x * c - z * d; z = x * d + z * c; x = t; oh[k] += .002 * (ot[k] - oh[k]); o += oh[k] * (k & 1 ? z : x); } y -= .55 * A * Math.min(1.6, .5 + A) * o; }
        /* breath: soft air around the note, in puffs with the reed's swing. It swells with the player's breath, a little more at the start of a phrase, and stops with the note. */
        { this.sd = Math.imul(this.sd, 1664525) + 1013904223 | 0; const G = this.ag, v3 = this.sd / 2147483648 - this.a2, v1 = (this.a1 + G * v3) / (1 + G * (G + 1.5)), v2 = this.a2 + G * v1; this.a1 = 2 * v1 - this.a1; this.a2 = 2 * v2 - this.a2; this.al += .4 * (v1 * 1.5 - this.al);
          this.am += .02 * (Math.max(0, 1 + this.x) - this.am); y += .22 * this.al * this.gam * (.45 + .55 * this.am) * (1 + .8 * this.puff); }
        /* the player listens and corrects the lip, so odd tunings come out true */
        this.cl += .1 * (y0 - this.cl); this.cn++; if (this.cz < 0 && this.cl >= 0) { const at = this.cn - this.cl / (this.cl - this.cz + 1e-12), T = at - (this.last || 0); this.last = at; if (this.t > this.g + .05 && (!this.flick || this.t > .14) && this.t < this.d && T > 10) { const c = 1200 * Math.log2(sr / T / this.want); if (Math.abs(c) < 90) this.fix = clamp(this.fix - c * Math.min(.2, T / sr / .05), -70, 70); } } this.cz = this.cl;
        y *= this.gate; /* a few near walls, so it stands in a room and not inside a wire */
        this.rl += .3 * (y - this.rl); room[this.rw] = this.rl; const w = this.rw, e = m => room[(w - Math.round(m * ms) + 4096) & 2047]; this.rw = (w + 1) & 2047; L[i] += (y + .2 * e(9.1) + .15 * e(17.3) + .11 * e(26.9)) * this.gl; R[i] += (y + .19 * e(11.7) + .16 * e(20.9) + .1 * e(31.3)) * this.gr;
        if (this.out >= 1) this.quiet++;
      }
      return this.quiet < sr * .06;
    }
  }

  /* One player for a whole phrase, on a bowed string: joined notes change the length of the same sounding string. The model runs at twice the sample rate. Everything that differs from note to note is chosen from the note's own time, so
     a song repeats exactly. */
  class Phrase {
    constructor(e, sr, o) {
      this.o = o; this.sr = sr; this.S = 2 * sr; this.sd = Math.imul(Math.round((e.t || 0) * 1000) + 31, 2654435761) | 0; this.k = 0; this.t = 0; this.pt = 0; this.queue = null; this.quiet = 0; this.out = 0; this.gate = 0; this.dg = 0; this.vp = 0; this.w1 = 0; this.w2 = .4; this.dr = 0; this.fl = 0; this.D = 0; this.dD = 0; this.h1 = 0; this.h2 = 0; this.room = new Float32Array(2048); this.rw = 0; this.rl = 0; this.init(); this.aim(e, null);
    }
    rnd() { this.sd = Math.imul(this.sd, 1664525) + 1013904223 | 0; return this.sd / 2147483648; }
    aim(e, was) {
      let h = Math.imul(Math.round((e.t || 0) * 1000) + 104729, 2654435761) >>> 0; const u = () => { h = Math.imul(h ^ h >>> 15, 2246822519) + 1013904223 >>> 0; return ((h ^ h >>> 13) >>> 0) / 4294967296; }; u(); const o = this.o;
      this.f = e.f; this.f0 = was ? this.fnow || was : e.f * Math.pow(2, -(o.scoop || 0) * u() / 12); this.v = clamp(e.v, .1, 1.1); this.d = Math.max(.05, e.d); this.t = 0; if (!was) this.pt = 0;
      const st = was ? Math.abs(12 * Math.log2(e.f / was)) : 0; this.long = clamp((this.d - .3) / .9, 0, 1); this.g = was ? o.slide * (.7 + .6 * u()) * (this.d > .5 && st > 1.5 && st < 5.5 && u() < (o.port || 0) ? 3.2 : 1) : .05;
      this.turn = was && (st < .2 || u() < o.turns * (this.d > .2 ? 1 : .5)) ? (st < .2 ? .75 : .5) : 0; this.pk = .4 + .25 * u(); this.vr = o.vr + .7 * (u() - .5); this.vd = .1 + .12 * u(); this.dep = o.vib * (.8 + .4 * u()) * (.25 + .75 * this.long); this.at = was ? .012 : o.at * (.8 + .4 * u()); this.tune(e.f);
    }
    joins() { return !this.queue && this.out < .5 && this.t < this.d + .1; }
    next(e, off) { this.queue = [e, off]; }
    move() {
      const o = this.o, dt = 32 / this.sr, t = this.t += dt, x = Math.min(1, t / this.d); this.pt += dt; this.dr += (this.rnd() - this.dr) * dt / .25; this.fl += (this.rnd() - this.fl) * dt / .05;
      let s = clamp(t / this.g, 0, 1); s = s * s * (3 - 2 * s); const c = x < this.pk ? 1 - x / this.pk : (x - this.pk) / (1 - this.pk), sw = 1 - o.swell * this.long * c * c * (3 - 2 * c), on = clamp((t - this.vd) / .35, 0, 1);
      this.vp += dt * this.vr * (1 + 1.2 * this.dr); const vb = sn(this.vp) * on * on * (3 - 2 * on), f = this.fnow = this.f0 * Math.pow(this.f / this.f0, s); this.fq = f * Math.pow(2, (vb * this.dep + this.dr * .5 + this.fl * .12) / 12);
      const over = t - this.d, end = clamp(over / o.rel, 0, 1); this.out = end; let dyn = (.5 + .5 * this.v) * sw * (1 + .5 * this.dr + .25 * this.fl + (o.trem || 0) * vb); if (this.turn) dyn *= 1 - this.turn * Math.exp(-Math.pow((t - .014) / .016, 2)); this.dyn = dyn;
      const D = this.len(this.fq); if (!this.D) this.D = D; this.dD = (D - this.D) / 64; const e2 = 1 - end; this.dg = (dyn * e2 * e2 - this.gate) * Math.min(1, dt / this.at) / 32; this.set(dyn);
    }
    run(L, R, a, b) {
      const room = this.room, ms = this.sr / 1000;
      for (let i = a; i < b; i++) {
        if (this.queue && this.queue[1]-- <= 0) { const e = this.queue[0]; this.queue = null; this.aim(e, this.f); this.k = 0; }
        if (this.k-- <= 0) { this.move(); this.k = 31; } this.gate += this.dg;
        /* two steps of the model for each sample, smoothed before every second one is dropped */
        this.D += this.dD; const y1 = this.step(); this.D += this.dD; const y2 = this.step(); const y0 = .25 * this.h1 + .5 * y1 + .25 * y2; this.h1 = y2;
        const y = this.color(y0) * this.gate; this.rl += .3 * (y - this.rl); room[this.rw] = this.rl; const w = this.rw, e = m => room[(w - Math.round(m * ms) + 4096) & 2047]; this.rw = (w + 1) & 2047;
        L[i] += (y + .2 * e(9.1) + .15 * e(17.3) + .11 * e(26.9)) * this.gl; R[i] += (y + .19 * e(11.7) + .16 * e(20.9) + .1 * e(31.3)) * this.gr; if (this.out >= 1) this.quiet++;
      }
      return this.quiet < this.sr * .06;
    }
  }
  /* Bowed string: the bow drags the string until it slips back, once in every swing. Losses at the bridge, then the wooden body, whose
     resonances (the air inside near 278 Hz, the two main plate modes near 460 and 550, a broad hill around 2.5 kHz) make each note of the
     scale a little different and let the vibrato shimmer. */
  const BODY = [[278, 12, .55], [405, 14, -.25], [462, 14, .8], [552, 14, -.9], [705, 12, .45], [835, 12, -.45], [1010, 11, .62], [1190, 11, -.58], [1450, 10, .55], [1760, 9, -.45], [2120, 7, .55], [2540, 6, -.6], [3050, 6, .45], [3700, 6, -.28], [4600, 5, .14]];
  class Bowed extends Phrase {
    init() { this.nk = new Float64Array(4096); this.br = new Float64Array(4096); this.w = 0; this.lp = 0; this.slip = 0; this.n1 = 0; this.top = 0; this.nz = 0; const sr = this.sr; this.bd = BODY.filter(q => q[0] < sr * .4).map(([f, q, g]) => { const G = Math.tan(Math.PI * f / sr); return { f, q, G, a: 1 / (1 + G * (G + 1 / q)), g: g / q, amp: g, z1: 0, z2: 0 }; }); this.lv = 0; }
    /* keeps strong and weak notes of the body closer together than on a real violin */
    tune(f) { let n = 0; for (let k = 1; k < 12; k++) { let re = this.o.dry, im = 0; for (const q of this.bd) { const r = k * f / q.f, d = q.q * (r - 1 / r), m = q.amp / (1 + d * d); re += m; im -= m * d; } n += (re * re + im * im) / (k * k); } const to = Math.pow(n, -.35); this.lt = to; if (!this.lv) { this.lv = to; } if (!this.warm) { this.warm = 1; this.fq = f; this.D = this.len(f); this.set(.8); for (let i = 0, n = this.S * .12; i < n; i++) this.step(); } }
    len(f) { return this.S / f; }
    set(dyn) { this.V = (this.fq < 330 ? .1 : .125) * (.85 + .3 * dyn); this.tk = 1 - Math.exp(-2 * Math.PI * Math.min(this.o.top * (.55 + .6 * dyn), this.sr * .4) / this.sr); }
    step() {
      const { nk, br, w } = this, T = this.D, Db = T * .127, Dn = T - Db - .8; let r = w - Db + 8192, j = r | 0, q = r - j; const b = br[j & 4095] * (1 - q) + br[(j + 1) & 4095] * q; r = w - Dn + 8192; j = r | 0; q = r - j; const k = nk[j & 4095] * (1 - q) + nk[(j + 1) & 4095] * q;
      this.lp += .5 * (b - this.lp); const B = -.96 * this.lp, K = -.997 * k, d = this.V - B - K, z = Math.abs(d * 1.3) + .75; let g = 1 / (z * z * z * z); if (g > 1) g = 1; this.slip += .2 * ((g < .9 ? 1 : 0) - this.slip); const n = d * g; nk[w] = B + n; br[w] = K + n; this.w = (w + 1) & 4095; return b;
    }
    color(x) {
      this.lv += .001 * (this.lt - this.lv); this.nz += .35 * (this.rnd() - this.nz); x = (x + this.nz * this.o.hair * (.25 + this.slip)) * 6; this.n1 += .012 * (x - this.n1); x -= this.n1;
      let y = x * this.o.dry; for (const q of this.bd) { const v3 = x - q.z2, v1 = q.a * (q.z1 + q.G * v3), v2 = q.z2 + q.G * v1; q.z1 = 2 * v1 - q.z1; q.z2 = 2 * v2 - q.z2; y += v1 * q.g; } this.top += this.tk * (y - this.top); this.h2 += this.tk * (this.top - this.h2); return this.h2 * this.lv;
    }
  }
  /* The same string, played the way a hand does it. A finger comes down and the string has its new length at once, without a slide.
     A new bow stroke, or a move to the next string, starts a fresh swing that swells in under the bow, darker at first, while the last one rings out.
     A sharp start that then fades is heard as plucked. */
  class Fiddler extends Bowed {
    init() { super.init(); this.xf = 1; this.xr = 1 / (.005 * this.S); this.Do = 0; this.old = null; this.og = 0; this.ok = 0; this.sg = 1; this.sr2 = 0; this.bite = 0; this.err = 0; this.lean = 1; }
    aim(e, was) {
      const o = this.o, held = this.D; super.aim(e, was); this.turn = 0; if (!was) return;
      const u = () => .5 + .5 * this.rnd(), st = Math.abs(12 * Math.log2(e.f / was)), quick = this.d < .34; this.quick = quick; this.lean = 1 + (u() - .5) * .3; this.err = (u() - .5) * (quick ? .14 : .06);
      if (st > 1.4 && st < 5.5 && this.d > .5 && u() < o.port) { this.g = .07 + .05 * u(); this.at = .012; return; }
      this.g = .001; this.f0 = this.f; const cross = st > 5.6 || st > 3.6 && u() < .4, stroke = st < .2 || u() < (quick ? o.strokes : .55);
      if (cross || stroke) {
        this.old = { nk: this.nk, br: this.br, w: this.w, lp: this.lp, D: held }; this.og = this.sg; this.ok = Math.exp(-1 / ((stroke ? o.ring : .05) * this.S)); this.nk = new Float64Array(4096); this.br = new Float64Array(4096); this.w = 0; this.lp = 0; this.xf = 1;
        const keep = this.old; this.old = null; this.sg = 1; this.fq = e.f; this.D = this.len(e.f); this.dD = 0; this.set(.8); for (let i = 0, n = this.S * .1; i < n; i++) this.step(); this.old = keep; this.sg = 0; this.sr2 = 1 / (o.on * this.S); this.bite = stroke ? 1 : .35;
      } else { this.Do = held; this.D = this.len(e.f); this.xf = 0; this.bite = .18; }
    }
    next(e, off) { super.next(e, off + (e.d < .34 ? Math.round((.5 + .5 * this.rnd()) * .009 * this.sr) : 0)); }
    set(dyn) {
      super.set(dyn); if (!this.lean) return; this.tk *= 1 - this.o.open * this.bite * Math.exp(-this.t / .04);  this.err *= .985;
      this.dg = (this.dyn === undefined ? 0 : this.dyn * this.lean * (1 + this.o.accent * this.bite * Math.exp(-this.t / .045)) * (1 - this.out) * (1 - this.out) - this.gate) * Math.min(1, 32 / this.sr / this.at) / 32;
    }
    len(f) { return this.S / (f * (1 + (this.err || 0) * .0578)); }
    step() {
      const rd = (b, w, D) => { const r = w - D + 8192, j = r | 0, q = r - j; return b[j & 4095] * (1 - q) + b[(j + 1) & 4095] * q; };
      const { nk, br, w } = this, T = this.D; let b = rd(br, w, T * .127), k = rd(nk, w, T * .873 - .8); if (this.xf < 1) { const O = this.Do, m = this.xf += this.xr; b = b * m + (1 - m) * rd(br, w, O * .127); k = k * m + (1 - m) * rd(nk, w, O * .873 - .8); if (m >= 1) this.xf = 1; }
      this.lp += .5 * (b - this.lp); const B = -.96 * this.lp, K = -.997 * k, d = this.V - B - K, z = Math.abs(d * 1.3) + .75; let g = 1 / (z * z * z * z); if (g > 1) g = 1; this.slip += .2 * ((g < .9 ? 1 : 0) - this.slip); const n = d * g; nk[w] = B + n; br[w] = K + n; this.w = (w + 1) & 4095;
      let y = b * this.sg * this.sg * (3 - 2 * this.sg); if (this.sg < 1) this.sg = Math.min(1, this.sg + this.sr2);
      const q = this.old; if (q) { const b = rd(q.br, q.w, q.D * .127), k = rd(q.nk, q.w, q.D * .873 - .8); q.lp += .5 * (b - q.lp); q.nk[q.w] = -.96 * q.lp; q.br[q.w] = -.997 * k; q.w = (q.w + 1) & 4095; y += b * this.og; this.og *= this.ok; if (this.og < .0005) this.old = null; }
      return y;
    }
    color(x) { this.bite *= .99955; return super.color(x + this.nz * this.o.hair * this.o.scrub * this.bite); }
  }

  /* Recorded clarinet notes (VSCO 2 Community Edition, public domain), played like an instrument. Each recording was warped beforehand so
     that its swings are perfectly even, so the soft, medium, and loud takes of a note line up and can be blended while it sounds: playing
     harder makes it brighter, as it does on the real one. A joined note picks up exactly where the last one is in its swing. */
  const BANK = { x: null, z: [] };
  /* unpacks clarinet.js: every sample is stored as its difference from the swing before it; then doubled to 44.1 kHz */
  function record(J) {
    if (!J || BANK.x) return; const s = atob(J.d), N = J.m.reduce((a, q) => a + q.n * 2 + 8, 0), X = new Float32Array(N), z = [], T = 12, W = []; let c = 0, acc = 0, nb = 0, at = 4;
    for (let k = 0; k < T; k++) { const x = k + .5; W.push(Math.sin(Math.PI * x) / (Math.PI * x) * Math.pow(Math.cos(Math.PI * x / (2 * T + 1)), 2)); }
    for (const q of J.m) {
      const y = new Float32Array(q.n + 2 * T), H = 1 << (q.b - 1), M = 2 * H - 1, up = Float32Array.from({ length: H }, (_, i) => .86 + 1.35 * Math.pow((i + .5) / H, 2.2)), least = 4 / H * .00003; let st = .0005;
      for (let i = 0; i < q.n; i++) { while (nb < q.b) { acc |= s.charCodeAt(c++) << nb; nb += 8; } const v = acc & M, n = v & (H - 1); acc >>>= q.b; nb -= q.b; y[T + i] = (i >= q.g ? .97 * y[T + i - q.g] : 0) + (v & H ? -1 : 1) * (n + .5) * st; st = Math.max(least, Math.min(.2, st * up[n])); }
      for (let i = 0; i < q.n; i++) { let h = 0; for (let k = 0; k < T; k++) h += W[k] * (y[T + i - k] + y[T + i + 1 + k]); X[at + 2 * i] = y[T + i]; X[at + 2 * i + 1] = h; }
      z.push({ f: q.f, at, L: q.L * 2, e: q.e * 2, k: q.k, r: q.r, w: q.w }); at += q.n * 2 + 8;
    }
    for (let i = 0; i < z.length; i += 3) BANK.z.push(z.slice(i, i + 3)); BANK.x = X;
  }
  class Taped extends Phrase {
    init() { this.heads = []; this.n1 = this.n2 = 0; this.mix = .8; this.mt = .8; }
    len() { return 1; }
    tune() {}
    set(dyn) { this.mt = clamp((dyn - this.o.soft) * this.o.range, 0, 2); }
    aim(e, was) {
      super.aim(e, was); const same = was && Math.abs(12 * Math.log2(e.f / was)) < .2, u = .5 + .5 * this.rnd(), tongue = !was || same || u < this.o.tongue; this.turn = 0; if (!was) this.at = .006;
      const sf = e.f; let z = BANK.z[0]; for (const q of BANK.z) if (Math.abs(Math.log(q[0].f / sf)) < Math.abs(Math.log(z[0].f / sf))) z = q; const old = this.heads[this.heads.length - 1], per = 44100 / z[0].f, at = tongue ? (old ? .045 : .012) : .24; let ph = 0; if (old) ph = old.p / old.per % 1;
      for (const h of this.heads) h.to = 0; this.heads.push({ wb: 1, z, per, p: (Math.ceil(at * z[0].f) + ph) * per, g: old ? 0 : 1, to: 1, r: 1 / ((tongue ? .014 : this.o.join) * this.sr) }); if (old) old.r = 1 / ((tongue ? .04 : this.o.join) * this.sr);
      if (!was) this.mix = clamp((.5 + .5 * this.v - this.o.soft) * this.o.range, 0, 2);
    }
    run(L, R, a, b) {
      const X = BANK.x, room = this.room, ms = this.sr / 1000, k1 = 1 - Math.exp(-2 * Math.PI * this.o.top / this.sr);
      for (let i = a; i < b; i++) {
        if (this.queue && this.queue[1]-- <= 0) { const e = this.queue[0]; this.queue = null; this.aim(e, this.f); this.k = 0; }
        if (this.k-- <= 0) { this.move(); this.k = 31; this.rate = this.fq / this.sr; if (this.o.live) for (const h of this.heads) { const W = h.z[1].w, x = h.p / 441, j = Math.floor(x), u = x - j; h.wb = 1 + ((W[j % W.length] * (1 - u) + W[(j + 1) % W.length] * u) * this.o.live * .000578 || 0); } if (this.heads.length > 1) this.heads = this.heads.filter(h => h.to || h.g > 0); } this.gate += this.dg; this.mix += .0008 * (this.mt - this.mix);
        const m = this.mix, lo = m < 1 ? 0 : 1, w = m - lo; let y = 0;
        for (const h of this.heads) {
          if (h.g < h.to) h.g = Math.min(1, h.g + h.r); else if (h.g > h.to) h.g = Math.max(0, h.g - h.r); if (h.g <= 0) { if (!h.to) continue; }
          const g = h.g * h.g * (3 - 2 * h.g), A = h.z[lo], C = h.z[lo + 1], rd = q => { let p = h.p; if (p >= q.e) p -= q.L * Math.ceil((p - q.e + 1e-6) / q.L); const j = p | 0, u = p - j, n = q.at + j, a0 = X[j ? n - 1 : n], a1 = X[n], a2 = X[n + 1], a3 = X[n + 2]; return a1 + .5 * u * (a2 - a0 + u * (2 * a0 - 5 * a1 + 4 * a2 - a3 + u * (3 * (a1 - a2) + a3 - a0))); };
          y += g * A.k * ((1 - w) * rd(A) + w * rd(C)) / Math.sqrt((1 - w) * (1 - w) + w * w + 2 * w * (1 - w) * A.r); h.p += this.rate * h.per * (this.o.live ? h.wb : 1);
        }
        if (this.o.breath) { this.n1 += .22 * (this.rnd() - this.n1); this.n2 += .06 * (this.n1 - this.n2); y += (this.n1 - this.n2) * this.o.breath; } y *= this.gate; this.h1 += k1 * (y - this.h1); y = this.h1; this.rl += .3 * (y - this.rl); room[this.rw] = this.rl; const c = this.rw, e = q => room[(c - Math.round(q * ms) + 4096) & 2047], rm = this.o.room; this.rw = (c + 1) & 2047;
        L[i] += (y + rm * (.2 * e(9.1) + .15 * e(17.3) + .11 * e(26.9))) * this.gl; R[i] += (y + rm * (.19 * e(11.7) + .16 * e(20.9) + .1 * e(31.3))) * this.gr; if (this.out >= 1) this.quiet++;
      }
      return this.quiet < this.sr * .06;
    }
  }

  /* Voice-like: a buzzing source through three moving formants. Also jaw harp and hum. */
  const VOW = { a: [760, 1180, 2600], o: [450, 800, 2620], e: [420, 1950, 2550], i: [290, 2200, 3000], u: [330, 760, 2300] };
  class Vox {
    constructor(e, sr, o) {
      this.o = o; this.sr = sr; this.v = e.v; this.f = e.f; this.dp = e.f / sr; this.E = new Env(o.a, .6, o.s === undefined ? 1 : o.s, o.r, e.d, sr); this.p = Math.abs(noise()); this.p2 = Math.abs(noise()); this.vp = Math.abs(noise()); this.gd = e.from ? e.from / e.f - 1 : 0; this.gk = Math.exp(-1 / (.045 * sr));
      const vs = 'aoeiu', h = Math.floor(Math.abs(noise()) * 5) % 5; this.A = VOW[vs[h]]; this.B = VOW[vs[(h + 1 + (e.f | 0) % 3) % 5]]; this.s = [[0, 0], [0, 0], [0, 0]]; this.k = Math.max(1, e.d * sr); this.sw = Math.abs(noise());
    }
    run(L, R, a, b) {
      const o = this.o, sr = this.sr, g = [0, 0, 0], am = o.fa || [1, .55, .25]; let ks = o.fq || .12;
      const set = () => { const u = Math.min(1, this.E.t / this.k), m = o.jaw ? .5 - .5 * Math.cos(TAU * (u * o.jaw + this.sw)) : u; for (let j = 0; j < 3; j++) { let f; if (o.jaw) { const h = Math.round(3 + m * 11) * (j + 1); f = Math.min(this.f * h, 5200 + j); } else if (o.res) f = this.f * o.res[j]; else f = Math.max(this.A[j] + (this.B[j] - this.A[j]) * m, j ? 0 : this.f); g[j] = Math.tan(Math.PI * Math.min(f, sr * .4) / sr); } };
      set();
      for (let i = a; i < b; i++) {
        if ((i & 63) === 0) set(); const en = this.E.next() * this.v; this.vp += 5 / sr; let dp = this.dp * (1 + (o.vib || 0) * sn(this.vp) * Math.min(1, this.E.t / (.3 * sr)) + this.gd); if (this.gd) this.gd *= this.gk;
        let x; if (o.noise) x = noise() * o.noise; else { let p = this.p += dp; if (p >= 1) p = this.p -= 1; let q = this.p2 += dp * 1.004; if (q >= 1) q = this.p2 -= 1; x = (2 * p - 1 - blep(p, dp)) * .6 + (o.det ? 2 * q - 1 - blep(q, dp) : 0) * .5 + noise() * .008; }
        let y = 0; for (let j = 0; j < 3; j++) { const s = this.s[j], G = g[j], a1 = 1 / (1 + G * (G + ks)), v3 = x - s[1], v1 = a1 * (s[0] + G * v3), v2 = s[1] + G * v1; s[0] = 2 * v1 - s[0]; s[1] = 2 * v2 - s[1]; y += v1 * ks * am[j] * 2.4; if (o.dry && !j) y += v2 * o.dry; }
        y *= en; L[i] += y * this.gl; R[i] += y * this.gr;
      }
      return !this.E.done;
    }
  }

  /* Chirps: birds, bubbles, frogs, drops. A sine whose pitch moves quickly and lands on the note. */
  /* Tuned wind: soft whistling tones that swell and drift like gusts. It used to be filtered noise, which left a hiss
     under the whole song; now only a trace of breath remains, filtered twice so that it stays close to the note. */
  class Wind {
    constructor(e, sr, o) { this.o = o; this.sr = sr; this.v = e.v; this.f = e.f; this.E = new Env(o.a, .6, 1, o.r, e.d, sr); this.q = o.res.map((m, i) => ({ m, a: o.fa[i], p: Math.abs(noise()), w: .7, s: .7, t: .7, d: 0 })).filter(q => e.f * q.m < sr * .4); this.n = 0; this.b = [0, 0, 0, 0]; this.G = Math.tan(Math.PI * Math.min(e.f, sr * .4) / sr); }
    run(L, R, a, b) {
      const sr = this.sr, c = 1 - Math.exp(-1 / (.22 * sr)), G = this.G, K = .03, a1 = 1 / (1 + G * (G + K)), Z = this.b;
      for (let i = a; i < b; i++) {
        if (this.n-- <= 0) { this.n = Math.round(sr * .19); for (const q of this.q) q.t = .7 + .3 * noise(); } const en = this.E.next() * this.v; let y = 0;
        for (const q of this.q) { q.s += (q.t - q.s) * c; q.w += (q.s - q.w) * c; q.p += this.f * q.m * (1 + (q.w - .7) * .012) / sr; if (q.p >= 1) q.p -= 1; y += sn(q.p) * q.a * q.w; }
        let x = noise(); for (let j = 0; j < 4; j += 2) { const v3 = x - Z[j + 1], v1 = a1 * (Z[j] + G * v3), v2 = Z[j + 1] + G * v1; Z[j] = 2 * v1 - Z[j]; Z[j + 1] = 2 * v2 - Z[j + 1]; x = v1 * K; }
        y = (y + x * this.o.air) * en; L[i] += y * this.gl; R[i] += y * this.gr;
      }
      return !this.E.done;
    }
  }
  class Chirp {
    constructor(e, sr, o) { this.sr = sr; this.o = o; this.v = e.v; this.f = e.f; this.t = 0; const d = o.len || Math.min(.34, Math.max(.09, e.d)); this.n = Math.round(d * sr); this.p = 0; this.am = 0; }
    run(L, R, a, b) { const o = this.o, sr = this.sr; for (let i = a; i < b && this.t < this.n; i++) { const u = this.t++ / this.n; let f = this.f * (1 + o.up * Math.exp(-u * o.k)); if (o.warb) f *= 1 + o.warb * sn(u * o.wn) * (1 - u); this.p += f / sr; let en = Math.min(1, u * (o.at || 30)) * (o.dec ? Math.exp(-u * o.dec) : 1) * Math.min(1, (1 - u) * 12); if (o.pulse) { this.am += o.pulse / sr; en *= .5 + .5 * sn(this.am); } const x = (sn(this.p) + (o.h2 || 0) * sn(this.p * 2)) * en * this.v; L[i] += x * this.gl; R[i] += x * this.gr; } return this.t < this.n; }
  }

  /* Drums: a falling tone + shaped noise + optional ringing modes */
  class Drum {
    constructor(e, sr, o) { this.o = o; this.sr = sr; this.v = e.v; this.t = 0; this.p = 0; this.f = o.f1 || 0; this.fk = Math.exp(-1 / ((o.ft || .03) * sr)); this.ta = o.ta || 0; this.tk = Math.exp(-6.9 / ((o.td || .2) * sr)); this.na = o.na || 0; this.nk = Math.exp(-6.9 / ((o.nd || .1) * sr)); this.G = Math.tan(Math.PI * Math.min((o.nf || 3000), sr * .4) / sr); this.k = 1 / (o.nq || .7); this.s1 = 0; this.s2 = 0; this.n = Math.round(Math.max(o.ta ? o.td : 0, o.na ? o.nd : 0, .02) * 1.1 * sr); this.m = (o.modes || []).map(q => { const w = TAU * q[0] / sr, d = Math.exp(-6.9 / (q[2] * sr)); if (q[2] * 1.1 * sr > this.n) this.n = Math.round(q[2] * 1.1 * sr); return { c: 2 * d * Math.cos(w), d: d * d, y1: 0, y2: -q[1] * Math.sin(w) / d }; }); this.cl = o.clap ? 1 : 0; this.at = 1 / ((o.at || .0006) * sr); this.en = 0; }
    run(L, R, a, b) {
      const o = this.o, G = this.G, k = this.k, a1 = 1 / (1 + G * (G + k)), f0 = o.f0 || 0;
      for (let i = a; i < b; i++) {
        let x = 0; if (this.ta) { this.f = f0 + (this.f - f0) * this.fk; this.p += this.f / this.sr; this.ta *= this.tk; x = sn(this.p) * this.ta; }
        if (this.na) { let n = noise(); const v3 = n - this.s2, v1 = a1 * (this.s1 + G * v3), v2 = this.s2 + G * v1; this.s1 = 2 * v1 - this.s1; this.s2 = 2 * v2 - this.s2; this.na *= this.nk; let g = this.na; if (this.cl) { const u = this.t / this.sr; g *= u < .024 ? 1 - ((u / .008) % 1) * .9 : 1; } x += (o.hp ? n - k * v1 - v2 : v1 * k) * g; }
        for (const m of this.m) { const y = m.c * m.y1 - m.d * m.y2; m.y2 = m.y1; m.y1 = y; x += y; }
        if (this.en < 1) this.en = Math.min(1, this.en + this.at);
        x *= this.v * this.en; L[i] += x * this.gl; R[i] += x * this.gr; this.t++;
      }
      return this.t < this.n;
    }
  }

  /* Acoustic drum kit. Heads are a few ringing modes that sag in pitch, snare wires and beaters are shaped
     noise, cymbals are dense clusters. Harder hits are brighter and longer, and no two hits are identical. */
  const METAL = [1, 1.342, 1.523, 1.817, 2.094, 2.468, 2.903, 3.391];
  class Kit {
    constructor(e, sr, o) {
      const v = Math.min(1, e.v), h = Math.max(0, v - .3) / .7, j = () => 1 + noise() * .012; this.sr = sr; this.t = 0; this.cut = 1; this.ck = 1; this.o = o; this.g = v * (o.g || 1); this.sat = o.sat || 0;
      const base = o.tom ? 172 - 88 * clamp((v - .35) / .5, 0, 1) : 1, len = o.soft ? .55 : .75 + .35 * h;
      this.m = (o.modes || []).map(q => ({ p: 0, f: q[0] * base * j() / sr, a: q[1] * (q[3] ? .4 + .6 * h : 1), k: Math.exp(-6.9 / (q[2] * len * sr)) }));
      this.b = o.bend || 0; this.bk = Math.exp(-1 / ((o.bt || .02) * sr)); this.c = o.snap || 0; this.ck2 = Math.exp(-1 / (.0045 * sr));
      const nz = q => { const f = q[0] * (.8 + .3 * h) * j(), G = Math.tan(Math.PI * Math.min(f, sr * .42) / sr), k = 1 / q[1]; return { G, k, a1: 1 / (1 + G * (G + k)), hp: q[2], a: q[3] * (.55 + .45 * h), d: Math.exp(-6.9 / (q[4] * len * sr)), at: 1 / ((q[5] || .0005) * sr), e: 0, s1: 0, s2: 0 }; };
      this.n = (o.noise || []).map(nz); this.x = o.metal ? METAL.map(r => ({ p: Math.abs(noise()), d: o.metal * r * j() / sr })) : null; if (this.x) { this.xf = nz(o.mf); this.xf.a *= 1; }
      this.end = Math.round(sr * Math.max(...(o.modes || []).map(q => q[2]), ...(o.noise || []).map(q => q[4]), o.mf ? o.mf[4] : 0) * len * 1.05);
    }
    choke() { this.ck = Math.exp(-1 / (.012 * this.sr)); }
    run(L, R, a, b) {
      const { m, n, x } = this, svf = (q, i) => { const v3 = i - q.s2, v1 = q.a1 * (q.s1 + q.G * v3), v2 = q.s2 + q.G * v1; q.s1 = 2 * v1 - q.s1; q.s2 = 2 * v2 - q.s2; if (q.e < 1) q.e = Math.min(1, q.e + q.at); q.a *= q.d; return (q.hp ? i - q.k * v1 - v2 : v1 * q.k) * q.a * q.e; };
      for (let i = a; i < b; i++) {
        this.b *= this.bk; this.c *= this.ck2; const w = 1 + this.b + this.c; let y = 0;
        for (const q of m) { q.p += q.f * w; q.a *= q.k; y += sn(q.p) * q.a; }
        if (n.length) { const z = noise(); for (const q of n) y += svf(q, z); }
        if (x) { let z = 0; for (const q of x) { q.p += q.d; if (q.p >= 1) q.p -= 1; z += sn(q.p + .35 * sn(q.p * 2.76)) > 0 ? .16 : -.16; } y += svf(this.xf, z + noise() * .35); }
        if (this.sat) y = Math.tanh(y * this.sat) / this.sat; this.cut *= this.ck; y *= this.g * this.cut * Math.min(1, (this.t + 1) / 12);
        L[i] += y * this.gl; R[i] += y * this.gr; this.t++;
      }
      return this.t < this.end && this.cut > .001;
    }
  }

  /* Kashakas: two small hard gourds on a cord, knocked together. The picture to keep in mind: billiard balls striking, with a bit
     of a clap, a little hollow. So each hit is
     - the push two hard balls give the air while they touch, about a quarter of a millisecond (that is nearly all of a billiard ball's click),
     - a very short dense knock (KNOCK: hz, level, seconds to fall 60 dB), whose last, lowest part is the hollow of the shell,
     - a light clap: one smooth burst of air, gone in a few thousandths of a second.
     Nothing rattles in it, and nothing in it repeats: grains, however few, were heard as scraping, water, or a typewriter. */
  const KNOCK = [[1950, .5, .015], [2982, .42, .012], [4423, .25, .008], [6407, .12, .005], [1145, .85, .032]];
  class Gourds {
    constructor(e, sr, o) {
      /* no two hits alike, yet the same song always gets the same ones: the choices come from the moment of the hit */
      let h = Math.imul(Math.round((e.t || 0) * 1000) + 7919, 2654435761) >>> 0; const u = this.u = () => { h = Math.imul(h ^ h >>> 15, 2246822519) + 1013904223 >>> 0; return ((h ^ h >>> 13) >>> 0) / 4294967296; }, r = (a, b) => a + (b - a) * u(); u();
      const c = u(), other = e.h === undefined ? c < .45 : e.h === 1, size = (other ? .84 : 1) * r(.98, 1.02), ring = r(.88, 1.15), edge = r(.6, 1.15) * (o.edge || 1), band = (f, q, a) => { const G = Math.tan(Math.PI * f / sr), K = 1 / q; return { G, K, a, d: 1 / (1 + G * (G + K)), p: 0, q: 0 }; };
      this.t = 0; this.g = .484 * Math.min(1, e.v) * r(o.soft, 1.08) * (e.h === 1 ? .84 : 1); this.pl = other ? 1.12 : .9; this.pr = other ? .88 : 1.1;
      this.w = e.k === 'perc' ? Math.round(sr * (r(0, .0024) + (other ? .0012 : 0))) : 0; // hands are never exactly on the grid
      this.m = KNOCK.map(([f, a, d], n) => ({ p: 0, f: f * size * r(.985, 1.015) / sr, a: a * (n > 1 ? edge : 1) * r(.85, 1.15), k: Math.exp(-6.9 / (d * ring * sr)) }));
      this.tn = .00026 * sr * r(.9, 1.15) * (1.15 - .25 * Math.min(1, e.v)); this.push = [band(2155 * size, .8, 1), band(2435 * size, .8, .8)]; // harder hits touch for less time and sound brighter
      const d = .0045 * r(.85, 1.2); this.c = .8 * r(.85, 1.15); this.ck = Math.exp(-1 / (d * sr)); this.clap = [band(1500 * size * r(.93, 1.07), .9, 1), band(2900 * size * r(.93, 1.07), .9, .6)]; this.end = Math.round(sr * Math.max(.03, d * 7));
    }
    run(L, R, a, b) {
      if (this.w) { const n = Math.min(this.w, b - a); this.w -= n; a += n; }
      const through = (l, x) => { let y = 0; for (const f of l) { const v3 = x - f.q, v1 = f.d * (f.p + f.G * v3), v2 = f.q + f.G * v1; f.p = 2 * v1 - f.p; f.q = 2 * v2 - f.q; y += v1 * f.K * f.a; } return y; };
      for (let i = a; i < b; i++) {
        let y = 0; for (const q of this.m) { q.p += q.f; q.a *= q.k; y += sn(q.p) * q.a; }
        y += through(this.push, this.t < this.tn ? 3.2 * Math.sin(Math.PI * (this.t + .5) / this.tn) : 0) + through(this.clap, (this.u() * 2 - 1) * this.c * Math.min(1, this.t / 12)); this.c *= this.ck;
        y *= this.g * Math.max(0, Math.min(1, (this.end - this.t) / 200)); L[i] += y * this.gl * this.pl; R[i] += y * this.gr * this.pr; this.t++;
      }
      return this.t < this.end;
    }
  }
  /* The shake: the beans swishing over as the free gourd swings. One short, soft rise and fall, smooth all the way through:
     beans heard one by one sounded sticky. It is loudest .04 s after it starts (`shakes` in compose.js counts on that). */
  class Beans {
    constructor(e, sr) {
      let h = Math.imul(Math.round((e.t || 0) * 1000) + 3571, 2654435761) >>> 0; const u = this.u = () => { h = Math.imul(h ^ h >>> 15, 2246822519) + 1013904223 >>> 0; return ((h ^ h >>> 13) >>> 0) / 4294967296; }, r = (a, b) => a + (b - a) * u(); u(); u();
      const other = e.h === 1; this.pl = other ? 1.12 : .9; this.pr = other ? .88 : 1.1; this.n = Math.round(.09 * sr); this.top = r(.42, .5); this.t = 0; this.g = Math.min(1, e.v) * r(.8, 1.1) * .092;
      this.f = [[2600, .5], [5200, 1]].map(([f, a]) => { const G = Math.tan(Math.PI * f * (other ? .9 : 1) * r(.96, 1.05) / sr), K = 1.25; return { G, K, a, d: 1 / (1 + G * (G + K)), p: 0, q: 0 }; });
    }
    run(L, R, a, b) {
      for (let i = a; i < b; i++) {
        const w = this.t / this.n; if (w >= 1) return false; const s = w < this.top ? Math.sin(Math.PI / 2 * w / this.top) : Math.cos(Math.PI / 2 * (w - this.top) / (1 - this.top)), x = this.u() * 2 - 1; let y = 0;
        for (const f of this.f) { const v3 = x - f.q, v1 = f.d * (f.p + f.G * v3), v2 = f.q + f.G * v1; f.p = 2 * v1 - f.p; f.q = 2 * v2 - f.q; y += v1 * f.K * f.a; }
        y *= this.g * s * s; L[i] += y * this.gl * this.pl; R[i] += y * this.gr * this.pr; this.t++;
      }
      return true;
    }
  }

  /* ---------- instrument table: [class, settings, level] ---------- */
  const I = {
    guitar: [Pluck, { damp: .32, t60: 3.4, bright: .75, pick: .15, drive: 3.2, rel: .06 }], kora: [Pluck, { damp: .2, t60: 3.2, bright: .55, pick: .3, rel: .7 }], koto: [Pluck, { damp: .12, t60: 2.6, bright: .8, pick: .09, rel: .5 }], ebass: [Pluck, { damp: .5, t60: 3.5, bright: .1, pick: .22, drive: 1.6, rel: .07, round: [650, 280, .18] }], prepared: [Pluck, { damp: .2, t60: 1.3, bright: .9, pick: .31, rattle: .9, rel: .3 }],
    epiano: [Fm, { r1: 1, i1: .22, id1: .9, r2: 14, i2: .09, id2: .12, c2: 1, m2: .3, d: 1.6, r: .15 }], clav: [Pluck, { keys: 1, damp: .14, t60: 2.8, bright: .95, pick: .11, drive: 1.5, rel: .16, round: [7500, 3400, .6], wah: .88 }], toy: [Fm, { r1: 2, i1: .16, is1: .5, id1: .2, d: .5, s: .35, r: .06, vib: .003 }], fmbass: [Fm, { r1: 1, i1: .45, id1: .25, is1: .4, r2: 2, i2: .25, id2: .1, m2: .35, d: .9, s: .4, r: .07 }], tuba: [Brass, {}],
    organ: [Add, { a: .008, r: .06, amps: [.8, .6, .4, .3, 0, .15, 0, .12], dark: 1 }], reeds: [Add, { a: .03, r: .09, amps: [.7, .5, .45, .3, .22, .16, .1, .07], dark: 1, trem: .08 }], duduk: [Duduk, {}], clarinet: [Taped, { live: 2.5, breath: .014, slide: .008, turns: 0, vr: 4.9, vib: .05, at: .02, rel: .09, swell: .4, trem: .03, scoop: .05, soft: .1, range: 2.4, tongue: .3, join: .022, top: 9000, room: .7 }], reedpipe: [Add, { a: .035, r: .09, odd: 1, amps: [1, .42, .24, .14, .07], vib: .0025, breath: .05, glide: .03 }], flute: [Add, { a: .05, r: .1, amps: [1, .28, .1, .04], vib: .004, breath: .22, trem: .1, glide: .02 }], glass: [Add, { a: .14, r: .4, amps: [1, .07, .1, .02], vib: .002, trem: .2, move: .2 }], theremin: [Add, { a: .07, r: .18, amps: [1, .3, .09, .03], vib: .009, vr: 5.6, glide: .11 }], saw: [Add, { a: .1, r: .35, amps: [1, .05, .03], vib: .013, vr: 5.2, trem: .15, glide: .08 }],
    organpad: [Add, { a: .3, r: .7, amps: [.8, .4, .25, .15, .08], dark: 1, move: .25 }], harmonium: [Add, { a: .22, r: .4, amps: [.6, .55, .45, .35, .2, .15, .1], dark: 1, move: .3, trem: .06 }], glassdrone: [Add, { a: .9, r: 1.4, amps: [1, .2, .22, .06, .08], move: .7 }],
    marimba: [Modal, { parts: [[1, 1, .9], [3.93, .28, .22], [9.6, .1, .08]], fixed: 1, click: .25 }], kalimba: [Modal, { parts: [[1, 1, 1.3], [2, .1, .6], [5.4, .16, .14], [8.3, .06, .06]], fixed: 1, click: .15 }], metallo: [Modal, { parts: [[1, 1, 2.2], [2, .35, 1.4], [3, .3, 1], [5, .16, .5], [7, .08, .25]], beat: 4.6, click: .22, damp: .9 }], glassbars: [Modal, { parts: [[1, 1, 1.8], [2, .2, 1], [4, .16, .5], [6, .06, .2]], click: .1 }], bowls: [Modal, { parts: [[1, 1, 3], [2, .3, 2.2], [3, .28, 1.5], [4, .14, 1], [6, .08, .6]], beat: 1.6, soft: .004, click: .06 }], gongbass: [Modal, { parts: [[1, 1, 3], [2, .5, 2.2], [3, .3, 1.5], [4, .16, .9], [5, .1, .6]], beat: 1.7, soft: .012, damp: 1.6 }], bowldrone: [Modal, { parts: [[1, 1, 7], [2, .35, 6], [3, .28, 4.5], [4, .12, 3]], beat: .8, soft: .35 }],
    pad: [Sub, { a: .5, d: 1, s: 1, r: .9, det: .006, fc: 500, fe: 500, fd: 1.4, trk: 1.6, q: .7 }], strings: [Sub, { a: .28, d: 1, s: 1, r: .5, det: .008, fc: 1100, fe: 0, trk: 2, q: .6, vib: .002 }], hurdy: [Sub, { a: .08, d: 1, s: 1, r: .25, det: .003, fc: 900, fe: 300, trk: 2.4, q: 1.6, air: .05 }], synthbass: [Sub, { a: .004, d: .4, s: .6, r: .06, fc: 130, fe: 1100, fd: .25, trk: 2, q: 1.6, sub: .6 }], synthlead: [Sub, { a: .012, d: .4, s: .75, r: .12, det: .0025, fc: 900, fe: 1600, fd: .4, trk: 1.8, q: 1.2, vib: .004, glide: .03 }], fuzzlead: [Sub, { a: .008, d: .6, s: .85, r: .1, fc: 900, fe: 700, trk: 1.6, q: 1.1, vib: .006, glide: .04, drive: 2.6 }], fiddle: [Fiddler, { strokes: .45, accent: -.4, on: .045, ring: .026, scrub: .8, open: .6, slide: .034, port: .35, turns: .3, vr: 5.5, vib: .3, at: .055, rel: .17, swell: .5, trem: .06, scoop: .3, top: 3000, dry: .3, hair: .012 }],
    voxstab: [Vox, { a: .012, s: .7, r: .07, det: 1 }], vox: [Vox, { a: .06, r: .14, vib: .008, det: 1 }], choir: [Vox, { a: .5, r: .8, vib: .004, det: 1, fq: .18 }], jawharp: [Vox, { a: .003, s: .25, r: .12, jaw: 1, fq: .05, fa: [1.6, .3, .1], dry: .5 }], wind: [Wind, { a: .8, r: 1.1, res: [1, 2, 3], fa: [1, .35, .15], air: 1.2 }], hum: [Vox, { a: .25, r: .5, res: [2, 3, 5], fq: .1, fa: [.8, .4, .2], dry: .7, det: 1 }],
    birds: [Chirp, { up: .5, k: 9, warb: .05, wn: 4, at: 25, dec: 1.2, h2: .06 }], bubbles: [Chirp, { up: -.45, k: 7, at: 40, dec: 3.5, len: .16 }], frogs: [Chirp, { up: -.2, k: 6, at: 20, pulse: 42, len: .2, h2: .5 }], drops: [Chirp, { up: -.35, k: 12, at: 60, dec: 5, len: .14 }]
  };
  const k = (f0, f1, ft, td, ta, x) => [Drum, Object.assign({ f0, f1, ft, td, ta }, x)], z = (nf, nd, na, x) => [Drum, Object.assign({ nf, nd, na }, x)];
  const D = {
    /* modes: [Hz, level, seconds, only when hit hard]; noise: [Hz, width, high-pass?, level, seconds, attack] */
    kit: {
      lo: [Kit, { g: /*lo*/1.173, sat: 1.3, bend: .55, bt: .022, snap: 1.6, modes: [[53, 1, .34], [88, .36, .13], [152, .16, .06, 1]], noise: [[2600, .6, 0, 1, .02], [420, .8, 0, .7, .035]] }],
      hi: [Kit, { g: /*hi*/0.756, sat: 1.1, bend: .1, bt: .02, modes: [[186, .5, .14], [283, .26, .1], [334, .16, .08, 1], [459, .1, .06, 1]], noise: [[4800, .7, 1, .62, .2, .003], [2100, .55, 0, 1.15, .16, .0015], [3600, .5, 0, 1.3, .014]] }],
      gh: [Kit, { g: /*gh*/1.039, soft: 1, modes: [[189, .35, .07], [286, .14, .05]], noise: [[4800, .6, 1, .42, .11, .003], [2000, .6, 0, .95, .09, .002]] }],
      ti: [Kit, { g: /*ti*/0.548, metal: 1420, mf: [7600, .7, 1, 1, .075], noise: [[4300, 1, 0, .16, .012]] }],
      oh: [Kit, { g: /*oh*/0.375, metal: 1420, mf: [6700, .7, 1, 1, .42, .002], noise: [[4300, 1, 0, .1, .015]], open: 1 }],
      to: [Kit, { g: /*to*/0.874, tom: 1, sat: 1.1, bend: .22, bt: .05, modes: [[1, 1, .4], [1.51, .3, .2], [1.99, .16, .13, 1], [2.44, .08, .08, 1]], noise: [[1900, .6, 0, .6, .02]] }],
      cr: [Kit, { g: /*cr*/0.485, metal: 980, mf: [4600, .6, 1, 1, 1.7, .004], modes: [[487, .05, 1.1], [733, .05, .9], [1187, .04, .8]], noise: [[6800, .5, 1, .22, .8, .002]] }]
    },
    machine: { lo: k(46, 210, .03, .5, 1), hi: z(1500, .22, 1.2, { clap: 1, nq: 1.2 }), gh: k(400, 520, .008, .05, .5), ti: z(10000, .045, .5, { hp: 1 }), to: k(120, 240, .06, .3, .8), cr: z(7000, .8, .4, { hp: 1 }) },
    brushes: { lo: k(62, 110, .02, .2, .7), hi: z(3200, .22, .5, { at: .012, nq: .5 }), gh: z(3800, .12, .3, { at: .02 }), ti: z(7000, .09, .28, { at: .006, hp: 1 }), to: k(120, 150, .04, .2, .5), cr: z(6000, 1.2, .3, { hp: 1, at: .02 }) },
    clay: { lo: k(74, 150, .05, .38, 1), hi: k(330, 420, .012, .13, .7, { na: .2, nf: 2200, nd: .04 }), gh: k(410, 480, .01, .07, .5), ti: z(5200, .05, .4, { nq: 1.5 }), to: k(150, 105, .08, .3, .9), cr: [Drum, { na: .3, nf: 4200, nd: .7, nq: .8 }] },
    junk: { lo: k(70, 130, .02, .25, .9, { modes: [[211, .22, .3], [347, .14, .25]] }), hi: [Drum, { na: .3, nf: 3400, nd: .07, modes: [[623, .3, .22], [1187, .2, .2], [1931, .14, .14]] }], gh: [Drum, { modes: [[887, .2, .1], [1540, .12, .07]] }], ti: [Drum, { na: .2, nf: 7500, nd: .03, modes: [[3170, .1, .06], [4630, .07, .05]] }], to: [Drum, { modes: [[164, .6, .45], [263, .3, .35], [391, .2, .25]] }], cr: [Drum, { na: .3, nf: 4800, nd: 1, modes: [[531, .1, 1.3], [1203, .08, 1.1], [2217, .06, .9]] }] },
    water: { lo: k(88, 52, .07, .34, 1), hi: k(620, 240, .035, .16, .6, { na: .25, nf: 1300, nd: .12 }), gh: k(900, 500, .02, .06, .4), ti: k(1900, 1200, .012, .035, .22, { na: .1, nf: 6000, nd: .03 }), to: k(300, 130, .06, .24, .7), cr: z(2600, 1.1, .5, { at: .05, nq: .5 }) },
    typewriter: { lo: k(58, 95, .03, .22, 1, { na: .5, nf: 420, nd: .09, nq: 1.4 }), hi: [Drum, { na: .8, nf: 2100, nd: .045, modes: [[1450, .22, .05], [2900, .1, .04]] }], gh: z(3100, .02, .7, { nq: 2 }), ti: z(4600, .014, .8, { nq: 2.5 }), to: k(140, 180, .02, .12, .6, { na: .4, nf: 800, nd: .06 }), cr: [Drum, { modes: [[2093, .22, 1.2], [4190, .1, .8], [5500, .05, .5]] }] }
  };
  const P = {
    shaker: { a: z(6200, .07, .7, { at: .008, nq: 1.2 }), b: z(6800, .05, .6, { at: .01, nq: 1.2 }) }, conga: { a: k(205, 250, .02, .2, .8, { na: .12, nf: 1800, nd: .03 }), b: k(310, 350, .012, .1, .7, { na: .1, nf: 2600, nd: .02 }) }, clave: { a: k(2100, 2100, .01, .06, .45), b: k(1700, 1700, .01, .05, .4) },
    kashaka: { a: [Gourds, { soft: .85 }], b: [Gourds, { soft: .55, edge: .8 }], s: [Beans, {}] },
    woodblocks: 'pitch', metalpipes: 'pitch', drops: I.drops, frogs: I.frogs
  };
  const PW = { woodblocks: [Modal, { parts: [[1, 1, .13], [2.57, .4, .07], [4.9, .15, .04]], fixed: 1, click: .3 }], metalpipes: [Modal, { parts: [[1, 1, .8], [2, .4, .5], [3, .25, .35], [5, .12, .2]], click: .2 }] };

  /* Filled in by test/calibrate.js so every instrument sits at the same loudness */
  const LEVEL = /*LEVELS*/{"kit":1.196,"machine":0.943,"brushes":2.264,"clay":1.044,"junk":1.424,"water":1.413,"typewriter":1.559,"shaker":6.764,"conga":1.363,"clave":3.295,"woodblocks":1.679,"metalpipes":0.662,"drops":1.058,"frogs":0.39,"kashaka":0.55,"kora":1,"duduk":0.3,"ebass":1.515,"synthbass":0.734,"fmbass":0.575,"tuba":0.391,"gongbass":0.756,"jawharp":0.8,"guitar":0.799,"epiano":0.45,"clav":0.896,"organ":0.258,"marimba":0.729,"koto":0.987,"kalimba":0.616,"reeds":0.285,"toy":0.379,"voxstab":0.485,"metallo":0.798,"prepared":2.187,"glassbars":0.536,"birds":0.506,"bowls":0.552,"bubbles":1.194,"synthlead":0.617,"fuzzlead":0.313,"flute":0.278,"clarinet":1.0658,"reedpipe":0.245,"fiddle":0.1613,"vox":0.328,"theremin":0.287,"saw":0.317,"glass":0.318,"pad":0.505,"strings":0.487,"organpad":0.253,"harmonium":0.218,"choir":0.298,"hurdy":0.426,"glassdrone":0.319,"bowldrone":0.635,"wind":0.37,"hum":0.101}/*END*/;
  const TRK = { drums: { g: .62, p: 0, rev: .1, del: .02 }, perc: { g: .52, p: .38, rev: .2, del: .16 }, bass: { g: .5, p: 0, rev: .03, del: 0 }, riff: { g: .5, p: -.3, rev: .16, del: .14 }, counter: { g: .5, p: .34, rev: .24, del: .26 }, lead: { g: .5, p: .06, rev: .3, del: .3 }, drone: { g: .27, p: 0, rev: .4, del: .06 }, pad: { g: .45, p: 0, rev: .28, del: .25 } };
  const KEYS = Object.keys(TRK);
  const TUN = {}; C.TUNINGS.forEach(t => TUN[t.id] = t);

  function voice(e, sr) {
    let def, lv = 1;
    if (e.k === 'drums') { const d = D[e.i] || D.kit; def = d[e.p] || d.ti; lv = LEVEL[e.i] || 1; }
    else if (e.k === 'perc') { const q = P[e.i] || P.shaker; def = q === 'pitch' ? PW[e.i] : Array.isArray(q) ? q : q[e.p]; lv = LEVEL[e.i] || 1; }
    else { const i = e.i === 'clarinet' && !BANK.x ? 'reedpipe' : e.i; /* until the recordings have loaded */ def = I[i] || I.epiano; lv = LEVEL[i] || 1; }
    e.tun = TUN[e.tn] || (TUN[e.tn] = C.getTuning(e.tn)); const v = new def[0](e, sr, def[1]);
    const spread = e.k === 'drums' ? ({ ti: .3, oh: .3, to: -.3, cr: .25, gh: -.12 }[e.p] || 0) : 0;
    pan(v, clamp(TRK[e.k].p + spread + (e.p && e.k === 'drone' ? e.p : 0), -1, 1));
    /* tame very high notes a little; ears are sensitive there */
    if (e.f > 700) lv *= Math.pow(700 / e.f, .45);
    v.gl *= lv; v.gr *= lv; return v;
  }

  /* Reverse echo: the note's own ring, turned around, so it swells up and stops just as the note lands */
  class Swell {
    constructor(e, sr, len, skip, wait, g) {
      const n = Math.ceil(len * sr / B) * B, v = voice(Object.assign({}, e, { d: len, from: 0 }), sr), l = new Float32Array(n), r = new Float32Array(n); for (let i = 0, on = 1; i < n && on; i += B) on = v.run(l.subarray(i, i + B), r.subarray(i, i + B), 0, B);
      /* even out the fading ring first, or short sounds would only swell at the very last moment */
      let top = 0, c = 0; const w = Math.round(sr * .012), lv = []; for (let i = 0; i < n; i += w) { let s = 0; for (let j = i; j < Math.min(n, i + w); j++) s += l[j] * l[j] + r[j] * r[j]; lv.push(Math.sqrt(s / w)); top = Math.max(top, lv[lv.length - 1]); }
      const lift = lv.map(x => Math.min(5, top * .8 / (x + top * .02))), end = Math.round(sr * .012); let y = lift[0], z0 = 0, z1 = 0;
      for (let i = 0; i < n; i++) { y += (lift[Math.min(lift.length - 1, i / w | 0)] - y) * .002; const u = 1 - i / n, s = g * u * u * y * Math.min(1, i / end); z0 += .3 * (l[i] * s - z0); z1 += .3 * (r[i] * s - z1); l[i] = z0; r[i] = z1; }
      this.l = l; this.r = r; this.i = n - 1 - skip; this.wait = wait;
    }
    run(L, R) { for (let i = this.wait < B ? this.wait : B; i < B && this.i >= 0; i++) { L[i] += this.l[this.i]; R[i] += this.r[this.i--]; } this.wait = Math.max(0, this.wait - B); return this.i >= 0; }
  }

  /* ---------- per-track effects ---------- */
  class Insert {
    constructor(sr) { this.sr = sr; this.dl = new Float32Array(4096); this.dr = new Float32Array(4096); this.w = 0; this.p = 0; this.ph = 0; this.z = new Float64Array(16); this.mix = 0; this.k = null; }
    run(L, R, n, fx, sec) {
      const want = fx ? fx.amt : 0; if (fx && fx.k !== this.k) { if (this.mix < .01) this.k = fx.k; } const goal = fx && fx.k === this.k ? want : 0; if (!this.k || (this.mix < .001 && goal === 0)) { this.mix = goal ? .001 : 0; return; }
      if (fx && fx.k === this.k) this.fx = fx; const o = this.fx, sr = this.sr, Z = this.z; const ck = 1 - Math.exp(-1 / (.08 * sr)), hz = 1 / (sec.step * (o.rate || 4));
      /* a ring below about 200 Hz is heard as rasp on a held sound, not as a tone of its own, so it moves up by octaves and stays in key. Percussion has no held sound to rasp. */
      let ring = sec.tonic * (o.harm || 1); if (!this.hits) while (ring < 200) ring *= 2;
      for (let i = 0; i < n; i++) {
        this.mix += (goal - this.mix) * ck; const m = this.mix, x = L[i], y = R[i]; let a = x, b = y;
        switch (this.k) {
          case 'drive': { const g = 2 + 9 * m; a = Math.tanh(x * g) / (1 + g * .28); b = Math.tanh(y * g) / (1 + g * .28); Z[0] += .42 * (a - Z[0]); Z[1] += .42 * (b - Z[1]); a = Z[0]; b = Z[1]; break; }
          case 'trem': { this.p += hz / sr; const s = .5 + .5 * sn(this.p), q = s * s * (3 - 2 * s); a = x * (.15 + 1.1 * q); b = y * (1.25 - 1.1 * q); break; }
          case 'ring': { this.p += ring / sr; const s = sn(this.p) * 1.3; if (this.hits) { a = x * (.5 + .6 * s); b = y * (.5 + .6 * s); break; } /* a held sound rings softly: only its lower overtones */ Z[0] += .16 * (x - Z[0]); Z[1] += .16 * (y - Z[1]); a = x * .66 + Z[0] * s * .36; b = y * .66 + Z[1] * s * .36; break; }
          case 'crush': { /* the steps follow the loudness, so a soft or fading sound is crushed no more than a loud one; each step has a rounded edge, and nothing is held back in time, so all the crunch is overtones of the note itself */ const t = Math.max(Math.abs(x), Math.abs(y)); Z[2] += (t > Z[2] ? .02 : .00015) * (t - Z[2]); const st = Math.max(1e-5, Z[2] * (.2 + .4 * m)), q = v => { const r = Math.round(v / st); return st * (r + .5 * Math.tanh(5 * (v / st - r)) / Math.tanh(2.5)); }; Z[0] += .3 * (q(x) - Z[0]); Z[1] += .3 * (q(y) - Z[1]); a = Z[0]; b = Z[1]; break; }
          case 'chorus': { const w = this.w = (this.w + 1) & 4095; this.dl[w] = x; this.dr[w] = y; this.p += .7 / sr; const d1 = sr * (.009 + .003 * sn(this.p)), d2 = sr * (.011 + .003 * sn(this.p + .25)); const r1 = w - d1 + 4096, i1 = r1 | 0, f1 = r1 - i1, r2 = w - d2 + 4096, i2 = r2 | 0, f2 = r2 - i2; a = x * .7 + .7 * (this.dl[i1 & 4095] * (1 - f1) + this.dl[(i1 + 1) & 4095] * f1); b = y * .7 + .7 * (this.dr[i2 & 4095] * (1 - f2) + this.dr[(i2 + 1) & 4095] * f2); break; }
          case 'phaser': { this.p += .25 / sr; const g = .25 + .6 * (.5 + .5 * sn(this.p)); let u = x + Z[8] * .35, v = y + Z[9] * .35; for (let j = 0; j < 4; j++) { const o1 = -g * u + Z[j]; Z[j] = u + g * o1; u = o1; const o2 = -g * v + Z[j + 4]; Z[j + 4] = v + g * o2; v = o2; } Z[8] = u; Z[9] = v; a = (x + u) * .75; b = (y + v) * .75; break; }
          case 'wah': { this.p += hz / sr; const f = 260 * Math.pow(2, 3.1 * (.5 + .5 * sn(this.p))), G = Math.PI * f / sr * 1.02, K = .45, a1 = 1 / (1 + G * (G + K)); let v3 = x - Z[1], v1 = a1 * (Z[0] + G * v3), v2 = Z[1] + G * v1; Z[0] = 2 * v1 - Z[0]; Z[1] = 2 * v2 - Z[1]; a = v2 * 1.1 + v1 * .5; v3 = y - Z[3]; v1 = a1 * (Z[2] + G * v3); v2 = Z[3] + G * v1; Z[2] = 2 * v1 - Z[2]; Z[3] = 2 * v2 - Z[3]; b = v2 * 1.1 + v1 * .5; break; }
        }
        const q = Math.min(1, m * 1.25); L[i] = x + (a - x) * q; R[i] = y + (b - y) * q;
      }
    }
  }

  class Reverb {
    constructor(sr) { const l = [1433, 1601, 1867, 2053, 2251, 2399, 2617, 2797].map(x => Math.round(x * sr / 44100)); this.l = l; this.b = l.map(x => new Float32Array(x)); this.i = new Int32Array(8); this.z = new Float32Array(8); this.pre = new Float32Array(Math.round(sr * .018)); this.pi = 0; this.hp = 0; this.o = new Float32Array(8); }
    run(X, L, R, n, size) {
      const g = .62 + .33 * size, { b, i: ix, z, o, l } = this;
      for (let s = 0; s < n; s++) {
        const x = this.pre[this.pi]; this.pre[this.pi] = X[s]; if (++this.pi >= this.pre.length) this.pi = 0; this.hp += .02 * (x - this.hp); const q = (x - this.hp) * .35; let sum = 0;
        for (let j = 0; j < 8; j++) { const v = b[j][ix[j]]; z[j] += .45 * (v - z[j]); o[j] = z[j]; sum += z[j]; } sum *= .25;
        for (let j = 0; j < 8; j++) { b[j][ix[j]] = (o[j] - sum) * g + (j & 1 ? q : -q); if (++ix[j] >= l[j]) ix[j] = 0; }
        L[s] += o[0] - o[2] + o[4] - o[6]; R[s] += o[1] - o[3] + o[5] - o[7];
      }
    }
  }

  /* ---------- the player ---------- */
  class Player {
    constructor(song, sr, mix) {
      this.sr = sr; this.n = 0; this.buf = {}; this.ins = {}; this.g = {}; KEYS.forEach(q => { this.buf[q] = [new Float32Array(B), new Float32Array(B)]; this.ins[q] = new Insert(sr); this.g[q] = 1; }); this.ins.perc.hits = true;
      this.voices = {}; KEYS.forEach(q => this.voices[q] = []); this.rv = new Reverb(sr); this.rs = new Float32Array(B); this.dsL = new Float32Array(B); this.dsR = new Float32Array(B);
      this.dn = 1; while (this.dn < sr * 3) this.dn <<= 1; this.dl = new Float32Array(this.dn); this.dr = new Float32Array(this.dn); this.dw = 0; this.dt = 0; this.dz = [0, 0, 0, 0]; this.rph = 0;
      this.hn = 1; while (this.hn < sr * 4) this.hn <<= 1; this.hl = new Float32Array(this.hn); this.hr = new Float32Array(this.hn); this.hw = 0; this.wp = 0; this.wm = 0; this.lim = 1; this.dc = [0, 0]; this.queue = []; this.mg = 1; this.rm = new Float32Array(4096); this.rw = 0; this.rz = 0; this.avg = .03; this.agc = 1;
      this.sw = {}; this.setMix(mix); this.load(song, 0);
    }
    setMix(m) { this.mix = m || {}; }
    load(song, t) { this.song = song; this.seek(t); }
    /* the same song with more of it: everything up to the playhead is identical, so just carry on */
    extend(song) { this.song = song; const ev = song.events, s = this.pos / this.sr; let lo = 0, hi = ev.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ev[m].t < s) lo = m + 1; else hi = m; } this.ei = lo; this.si = 0; this.mi = 0; this.wi = lo; this.wt = this.hz || 0; }
    seek(t) {
      this.pos = Math.max(0, Math.round(t * this.sr / B) * B); const s = this.pos / this.sr, ev = this.song.events; this.last = {}; this.sw = {}; this.wt = s; this.hz = s; this.swells = this.song.secs.some(x => Object.values(x.fx).some(f => f.k === 'swell')); this.wx = {}; this.st = undefined;
      let lo = 0, hi = ev.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ev[m].t < s) lo = m + 1; else hi = m; } this.ei = this.wi = lo; this.si = 0; this.mi = 0;
      for (let i = lo - 1; i >= 0 && ev[i].t > s - 40; i--) if (ev[i].k === 'drone' && ev[i].t + ev[i].d > s + .4) this.start(Object.assign({}, ev[i], { d: ev[i].t + ev[i].d - s }), 0);
    }
    hush(sec) { this.dying = true; this.mgk = Math.exp(-1 / (sec / 5 * this.sr)); }
    start(e, off) { const l = this.voices[e.k]; if (e.k === 'lead' && (e.i === 'duduk' || e.i === 'fiddle' || e.i === 'clarinet')) { const w = l[l.length - 1]; if (w && w.joins && w.who === e.i && w.joins()) { w.next(e, off); return; } } if (e.k === 'drums' && (e.p === 'ti' || e.p === 'oh')) for (const w of l) if (w.o && w.o.open && w.choke) w.choke(); if (e.k === 'lead' && !e.g) { if (this.last.lead && e.t - this.last.leadEnd < .12) e = Object.assign({}, e, { from: this.last.lead }); this.last.lead = e.f; this.last.leadEnd = e.t + e.d; } if (l.length > (e.k === 'drone' ? 9 : 14)) l.shift(); const v = voice(Object.assign({}, e), this.sr); v.off0 = off; v.who = e.i; l.push(v); }
    note(e) { this.queue.push(e); }
    /* Kashakas are short and bright, so with little else playing nothing covers them and they jump out. They step back by up
       to 6 dB in thin passages, by how much of the other layers can be heard; a bass covers them least. */
    seat(sec, B) {
      let n = 0; for (const k of sec.layers) if (k !== 'perc') { const m = this.mix[k] || {}; n += m.mute ? 0 : Math.min(1, m.vol === undefined ? 1 : m.vol) * (k === 'bass' ? .5 : 1); }
      const to = Math.pow(10, -.3 * clamp((4 - n) / 2.5, 0, 1)); return this.st = this.st === undefined ? to : this.st + (to - this.st) * B / this.sr / .4;
    }
    /* the beans between the clacks, whether the song was written for kashakas or someone swapped them in */
    shake(t, t1) {
      const m = this.mix.perc || {}; if (m.mute || (m.inst ? m.inst !== 'kashaka' : !this.song.secs.some(s => s.inst.perc === 'kashaka'))) return; const l = C.shakes(this.song); let i = this.ki || 0; if (this.ks !== l || i && l[i - 1].t >= t) { this.ks = l; i = 0; } while (i < l.length && l[i].t < t) i++;
      for (; i < l.length && l[i].t < t1; i++) if ((m.inst || l[i].i) === 'kashaka') this.start(Object.assign({}, l[i], { i: 'kashaka' }), Math.max(0, Math.round((l[i].t - t) * this.sr))); this.ki = i;
    }
    /* look ahead for notes that a reverse echo should lead into: about one a beat, chords together */
    ahead(t) {
      const ev = this.song.events, secs = this.song.secs, sr = this.sr; let e;
      for (; (e = ev[this.wi]) && e.t < t + 1; this.wi++) {
        if (e.t < this.wt || e.t < t + .1 || !/riff|counter|lead/.test(e.k) || e.g) continue; let s = this.si; while (s + 1 < secs.length && secs[s + 1].t <= e.t + .01) s++; const fx = secs[s].fx[e.k]; if (!fx || fx.k !== 'swell') continue;
        const x = this.wx[e.k] || (this.wx[e.k] = { t: -9 }), len = clamp(secs[s].step * 4, .35, .9), m = this.mix[e.k]; if (e.t - x.t > .004 && e.t - x.t < len * .95 || m && m.mute) continue; x.t = e.t;
        const at = Math.round((e.t - len - t) * sr); (this.sw[e.k] = this.sw[e.k] || []).push(new Swell(m && m.inst ? C.swap(this.song, e, m.inst) : e, sr, len, Math.max(0, -at), Math.max(0, at), .35 + .55 * fx.amt));
      }
      this.hz = t + 1;
    }
    /* render one block of 128 samples into outL/outR at o */
    block(oL, oR, o) {
      const song = this.song, sr = this.sr, t = this.pos / sr, t1 = (this.pos + B) / sr, secs = song.secs;
      while (this.si + 1 < secs.length && secs[this.si + 1].t <= t + .01) this.si++; const sec = secs[this.si], sp = song.space;
      if (!this.dying) this.shake(t, t1);
      if (!this.dying) { const ev = song.events; while (this.ei < ev.length && ev[this.ei].t < t1) { const e = ev[this.ei++], m = this.mix[e.k]; if (m && m.mute) continue; const q = m && m.inst ? C.swap(song, e, m.inst) : e; this.start(q.i === 'kashaka' ? Object.assign({}, q, { h: C.shakes(song).hand.get(e.t) }) : q, Math.max(0, Math.round((e.t - t) * sr))); } while (this.queue.length) this.start(this.queue.shift(), 0); if (this.swells) this.ahead(t); }
      const rs = this.rs, dL = this.dsL, dR = this.dsR; rs.fill(0); dL.fill(0); dR.fill(0); const mL = oL, mR = oR; for (let i = 0; i < B; i++) { mL[o + i] = 0; mR[o + i] = 0; }
      for (const q of KEYS) {
        const vs = this.voices[q], T = TRK[q], [L, R] = this.buf[q], ins = this.ins[q], mx = this.mix[q], goal = mx ? (mx.mute ? 0 : mx.vol === undefined ? 1 : mx.vol) : 1;
        const sw = this.sw[q]; const ka = q === 'perc' && ((mx && mx.inst) || sec.inst.perc) === 'kashaka'; if (!vs.length && !(sw && sw.length) && ins.mix < .001 && this.g[q] === goal) { const fx0 = sec.fx[q]; if (!fx0) continue; } L.fill(0); R.fill(0); let w = 0;
        for (let j = 0; j < vs.length; j++) { const v = vs[j], a = Math.min(v.off0 || 0, B - 1); v.off0 = 0; if (v.run(L, R, a, B)) vs[w++] = v; } vs.length = w; if (sw && sw.length) this.sw[q] = sw.filter(v => v.run(L, R));
        if (q === 'drums' && sec.inst.drums === 'kit') { const m = this.rm, k = sr / 1000; for (let i = 0; i < B; i++) { const w = this.rw = (this.rw + 1) & 4095, at = d => m[(w - Math.round(d * k) + 8192) & 4095]; this.rz += .3 * ((L[i] + R[i]) * .5 - this.rz); m[w] = this.rz; L[i] += .13 * at(11.3) + .1 * at(23.9) + .07 * at(37.1); R[i] += .13 * at(14.7) + .1 * at(19.3) + .07 * at(33.7); } }
        /* no reverb or echo on kashakas: a clack that short comes back as a buzz or a second click */
        if (ka) { const s = this.seat(sec, B); for (let i = 0; i < B; i++) { L[i] *= s; R[i] *= s; } }
        ins.run(L, R, B, sec.fx[q], sec); const wet = .5 + sp.wet, r = ka ? 0 : T.rev * wet * (sp.rv === undefined ? 1 : sp.rv), d = ka ? 0 : T.del * wet * (sp.dl === undefined ? 1 : sp.dl); let g = this.g[q]; const gs = (goal - g) / B * .12;
        for (let i = 0; i < B; i++) { g += gs; const x = L[i] * g * T.g, y = R[i] * g * T.g; mL[o + i] += x; mR[o + i] += y; rs[i] += (x + y) * r; dL[i] += x * d; dR[i] += y * d; } this.g[q] = Math.abs(goal - g) < 1e-4 ? goal : g;
      }
      /* echo, in the song's own beat; sometimes backwards */
      const dn = this.dn - 1, goal = Math.min(sp.del * sec.step, 2.4) * sr, z = this.dz; if (!this.dt) this.dt = goal; const fb = sp.fb, bl = this.dl, br = this.dr;
      for (let i = 0; i < B; i++) {
        this.dt += (goal - this.dt) * .00006; const w = this.dw = (this.dw + 1) & dn, r0 = w - this.dt + this.dn, i0 = r0 | 0, f = r0 - i0; let x = bl[i0 & dn] * (1 - f) + bl[(i0 + 1) & dn] * f, y = br[i0 & dn] * (1 - f) + br[(i0 + 1) & dn] * f; z[0] += .3 * (x - z[0]); z[1] += .3 * (y - z[1]); z[2] += .02 * (z[0] - z[2]); z[3] += .02 * (z[1] - z[3]); x = z[0] - z[2]; y = z[1] - z[3];
        bl[w] = dL[i] + y * fb; br[w] = dR[i] + x * fb; let ex = x, ey = y;
        if (sp.rev) { const S = this.dt; this.rph += 1 / S; if (this.rph >= 1) this.rph -= 1; ex = ey = 0; for (let h = 0; h < 2; h++) { let u = this.rph + h * .5; if (u >= 1) u -= 1; const win = .5 - .5 * SIN[((u + .25) % 1 * SN) | 0], rd = (w - Math.round(u * S * 2) + 2 * this.dn) & dn; ex += bl[rd] * win; ey += br[rd] * win; } }
        mL[o + i] += ex * 1.1; mR[o + i] += ey * 1.1; rs[i] += (ex + ey) * .12;
      }
      const rL = this.buf.pad[0], rR = this.buf.pad[1]; rL.fill(0); rR.fill(0); this.rv.run(rs, rL, rR, B, sp.size);
      /* tape: wobble, stutter */
      const hn = this.hn - 1, mk = song.marks; while (this.mi < mk.length && mk[this.mi].t + (mk[this.mi].d || 0) < t) this.mi++; let fxm = null; for (let j = this.mi; j < mk.length && mk[j].t < t1; j++) if (mk[j].x) fxm = mk[j];
      const hl = this.hl, hr = this.hr;
      /* ride the overall level slowly, so quiet and dense songs sit at a similar loudness */
      let pw = 0; for (let i = 0; i < B; i += 2) pw += mL[o + i] * mL[o + i] + mR[o + i] * mR[o + i]; pw /= B; if (pw > 1e-5) { this.avg += (pw - this.avg) * B / sr / 7; const w = clamp(Math.pow(.026 / this.avg, .3), .75, 1.7); this.agc += (w - this.agc) * B / sr / 2; } const ag = this.agc;
      for (let i = 0; i < B; i++) {
        let x = (mL[o + i] + rL[i] * .8) * ag, y = (mR[o + i] + rR[i] * .8) * ag; const w = this.hw = (this.hw + 1) & hn; hl[w] = x; hr[w] = y;
        const now = (this.pos + i) / sr; let u;
        if (fxm && (u = now - fxm.t) >= 0 && u < fxm.d) { const ln = fxm.len, q = u % ln, back = u - q, gn = back > 0 ? Math.min(1, q / .003, (ln - q) / .003) : 1; const r0 = w - back * sr + this.hn * 2, i0 = Math.floor(r0), f = r0 - i0; x = (hl[i0 & hn] * (1 - f) + hl[(i0 + 1) & hn] * f) * gn; y = (hr[i0 & hn] * (1 - f) + hr[(i0 + 1) & hn] * f) * gn; if (back < 1 / sr) { x = hl[w] * gn; y = hr[w] * gn; } }
        else if (sp.wow) { this.wp += .55 / sr; const dd = sr * (.004 + .0022 * sp.wow * sn(this.wp) + .0005 * sp.wow * sn(this.wp * 7.3)), r0 = w - dd + this.hn, i0 = r0 | 0, f = r0 - i0; x = hl[i0 & hn] * (1 - f) + hl[(i0 + 1) & hn] * f; y = hr[i0 & hn] * (1 - f) + hr[(i0 + 1) & hn] * f; }
        /* glue: soft limiting so nothing jumps out */
        this.dc[0] += .0008 * (x - this.dc[0]); this.dc[1] += .0008 * (y - this.dc[1]); x -= this.dc[0]; y -= this.dc[1];
        const pk = Math.max(Math.abs(x), Math.abs(y)) * 1.15, tg = pk > .62 ? .62 / pk : 1; this.lim += (tg - this.lim) * (tg < this.lim ? .02 : .00006); const g = this.lim * 1.25 * this.mg; if (this.dying) this.mg *= this.mgk;
        x *= g; y *= g; mL[o + i] = x > .7 || x < -.7 ? Math.sign(x) * (.7 + .28 * Math.tanh((Math.abs(x) - .7) / .28)) : x; mR[o + i] = y > .7 || y < -.7 ? Math.sign(y) * (.7 + .28 * Math.tanh((Math.abs(y) - .7) / .28)) : y;
      }
      this.pos += B;
    }
  }

  /* one note on its own, for the play-along pads */
  function single(e, sr, secs) { const n = Math.ceil(sr * secs / B) * B, L = new Float32Array(n), R = new Float32Array(n), v = voice(Object.assign({ k: 'pad' }, e), sr); const l = new Float32Array(B), r = new Float32Array(B); for (let i = 0; i < n; i += B) { l.fill(0); r.fill(0); const go = v.run(l, r, 0, B); L.set(l, i); R.set(r, i); if (!go) break; } for (let i = 0; i < 2000; i++) { L[n - 1 - i] *= i / 2000; R[n - 1 - i] *= i / 2000; } return [L, R]; }

  return { record, Player, single, voice, B, TRK, I, D, P, PW, LEVEL };
})();
if (typeof module !== 'undefined') module.exports = Synth;
