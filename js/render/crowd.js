/* VS_Crowd — gente de la noche (colas de los boliches, patovicas, grupitos que bailan). Paleta nocturna; p.bouncer = todo de negro.
 * Público de afuera: un solo cuerpo continuo por persona (torso, hombros, mangas, brazos, manos), piernas, cabeza y pelo,
 * deformado en el vertex shader (huesos por persona en una textura). Global: window.VS_Crowd. THREE core r160 (WebGL2), sin build.
 *   const c = VS_Crowd.create({ T, people, low, signMaterial, signUV, seed, groundY });
 *   c.group   c.step(dt, time, cheerLevel)   c.setFocus(x, z)   c.people (en `low` ≤180)   c.stats   c.dispose()
 *   VS_Crowd.bannerBearers({x, z, rot, bw, r}) → 2 personas (kind 3) que agarran los dos palos del cartel con nombre (r = radio del palo).
 * Cerca = malla detallada con cinco dedos; lejos = la misma construcción en baja (≤250 triángulos) con la misma pose y los mismos colores.
 * Todas las formas (manos, peinados, prendas, posturas) se calculan al cargar y quedan en una textura; cada persona elige la suya.
 */
(function (global) {
  'use strict';
  const T = global.THREE;
  if (!T) { if (global.console) console.error('[VS_Crowd] THREE no está cargado'); return; }
  const PI = Math.PI, TAU = PI * 2, GSC = 0.95;
  const { sin, cos, abs, sqrt, max, min, hypot } = Math;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
  const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const gau = (x, s) => Math.exp(-x * x / (s * s));
  function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
  const smax = (a, b, k) => -smin(-a, -b, k);
  function tab(tb, x, j) {           // tabla interpolada suave (Catmull-Rom)
    const n = tb.length; if (x <= tb[0][0]) return tb[0][j]; if (x >= tb[n - 1][0]) return tb[n - 1][j];
    let i = 0; while (x > tb[i + 1][0]) i++;
    const p1 = tb[i], p2 = tb[i + 1], p0 = tb[max(0, i - 1)], p3 = tb[min(n - 1, i + 2)], h = p2[0] - p1[0], t = (x - p1[0]) / h;
    const m1 = (p2[j] - p0[j]) / (p2[0] - p0[0] || 1) * h, m2 = (p3[j] - p1[j]) / (p3[0] - p1[0] || 1) * h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[j] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[j] + (t3 - t2) * m2;
  }
  const ellD = (x, y, z, cx, cy, cz, rx, ry, rz) => { x -= cx; y -= cy; z -= cz; const k0 = hypot(x / rx, y / ry, z / rz), k1 = hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz)); return k1 < 1e-9 ? -min(rx, ry, rz) : k0 * (k0 - 1) / k1; };
  const capD = (x, y, z, a, b, r0, r1) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], t = clamp(((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / (bx * bx + by * by + bz * bz), 0, 1); return hypot(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t) - lerp(r0, r1, t); };
  function grad(f, x, y, z, e) { const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = hypot(gx, gy, gz) || 1; return [gx / l, gy / l, gz / l]; }
  function proj(f, p, off, it) { for (let i = 0; i < (it || 6); i++) { const g = grad(f, p[0], p[1], p[2], 0.003), d = clamp(f(p[0], p[1], p[2]) - off, -0.04, 0.04); p[0] -= g[0] * d; p[1] -= g[1] * d; p[2] -= g[2] * d; } return p; }

  // ------------------------------------------------------------ esqueleto en reposo (brazos en A)
  const AA = 0.92, AX = sin(AA), AY = -cos(AA), L1 = 0.295, L2 = 0.255, SY = 1.398, SZ = -0.012, SXS = [0.168, 0.146], HY = 1.668, NECK = [0, 1.505, -0.02], WAIST = [0, 0.98, 0];
  // regiones de color
  const R = { SHIRT: 0, PANTS: 1, SKIN: 2, HAIR: 3, SHOE: 4, DARKCLOTH: 5, SOLE: 6, SOCK: 7, BLACK: 8, HEAD: 9, RIB: 10, INNER: 11, CAP: 12, LEGCLOTH: 1 };

  // ------------------------------------------------------------ cuerpo: campo de distancia
  const TOR = [
    [[0.80, 0.160, 0.112, -0.012], [0.90, 0.168, 0.118, -0.012], [0.99, 0.152, 0.104, 0.0], [1.08, 0.146, 0.100, 0.005], [1.18, 0.156, 0.108, 0.007], [1.28, 0.166, 0.116, 0.004], [1.36, 0.162, 0.107, -0.004], [1.42, 0.118, 0.088, -0.014], [1.465, 0.074, 0.066, -0.02], [1.50, 0.054, 0.056, -0.02], [1.55, 0.048, 0.053, -0.012], [1.65, 0.047, 0.051, -0.004]],
    [[0.80, 0.166, 0.118, -0.016], [0.90, 0.170, 0.122, -0.014], [0.99, 0.146, 0.104, 0.0], [1.08, 0.124, 0.090, 0.004], [1.18, 0.131, 0.096, 0.004], [1.28, 0.142, 0.102, 0.0], [1.36, 0.139, 0.093, -0.006], [1.42, 0.100, 0.076, -0.014], [1.465, 0.060, 0.056, -0.02], [1.50, 0.043, 0.046, -0.02], [1.55, 0.038, 0.043, -0.012], [1.65, 0.037, 0.042, -0.004]]];
  const ARMR = [[[-0.05, 0.062], [0.0, 0.0625], [0.05, 0.058], [0.11, 0.0515], [0.18, 0.048], [0.26, 0.0415], [0.31, 0.041], [0.36, 0.0435], [0.44, 0.0375], [0.51, 0.030], [0.55, 0.0275]], [[-0.05, 0.05], [0.0, 0.051], [0.05, 0.048], [0.11, 0.0425], [0.18, 0.039], [0.26, 0.0345], [0.31, 0.034], [0.36, 0.0365], [0.44, 0.032], [0.51, 0.026], [0.55, 0.0245]]];
  function bodySDF(sex, top) {
    const tt = TOR[sex], ar = ARMR[sex], sx = SXS[sex], loose = top === 1 ? 1.5 : top === 2 ? 1.3 : top === 3 ? 0.5 : 1;
    return (x, y, z) => {
      const X = abs(x), a0 = tab(tt, y, 1), b0 = tab(tt, y, 2), c0 = tab(tt, y, 3), h = loose * gau(y - 1.06, 0.15), a = a0 + 0.016 * h, b = b0 + 0.014 * h;
      const zz = z - c0, k0 = hypot(X / a, zz / b), k1 = hypot(X / (a * a), zz / (b * b)); let d = k1 < 1e-9 ? -b : k0 * (k0 - 1) / k1;
      if (sex) d = smin(d, ellD(X, y, z, 0.064, 1.262, 0.066, 0.062, 0.062, 0.046), 0.06);
      else { d = smin(d, ellD(X, y, z, 0.075, 1.30, 0.05, 0.08, 0.06, 0.058), 0.05); }
      // trapecio y deltoides
      d = smin(d, capD(X, y, z, [0.026, 1.468, -0.032], [sx - 0.02, SY + 0.008, SZ - 0.006], 0.026, 0.044), 0.05);
      const dx = X - sx, dy = y - SY, dz = z - SZ, t = dx * AX + dy * AY, tc = clamp(t, -0.02, 0.56), r = tab(ar, tc, 1);
      const px = dx - AX * tc, py = dy - AY * tc; d = smin(d, hypot(px, py, dz + (tc > 0.3 ? -0.004 : 0)) - r, 0.062);
      if (top === 1) { const hz = ellD(x, y, z, 0, 1.475, -0.092, 0.088, 0.05, 0.05); if (hz < 0.12) d = smin(d, hz, 0.05); }
      return d;
    };
  }

  // ------------------------------------------------------------ mallas por grupo con variantes
  class Grp { constructor() { this.p = []; this.n = null; this.reg = []; this.sk = []; this.idx = []; this.rest = null; this.fix = null; }
    v(p, reg, j, w, c) { this.p.push(p); this.reg.push(reg); this.sk.push([j || 0, w == null ? 0 : w, c || 0]); return this.p.length - 1; }
    tri(a, b, c, f) { if (f) this.idx.push(a, c, b); else this.idx.push(a, b, c); }
    strip(r0, r1, f, open) { const n = r0.length; for (let k = 0; k < n - (open ? 1 : 0); k++) { const a = r0[k], b = r0[(k + 1) % n], c = r1[k], d = r1[(k + 1) % n]; this.tri(a, c, b, f); this.tri(b, c, d, f); } }
    fan(r, c, f) { for (let k = 0; k < r.length; k++) this.tri(r[k], c, r[(k + 1) % r.length], f); }
    normals() { const P = this.p, N = P.map(() => [0, 0, 0]); for (let i = 0; i < this.idx.length; i += 3) { const a = P[this.idx[i]], b = P[this.idx[i + 1]], c = P[this.idx[i + 2]], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; for (let q = 0; q < 3; q++) { const o = N[this.idx[i + q]]; o[0] += n[0]; o[1] += n[1]; o[2] += n[2]; } }
      N.forEach((n, i) => { const l = hypot(n[0], n[1], n[2]); if (l < 1e-12) { n[0] = 0; n[1] = 1; n[2] = 0; } else { n[0] /= l; n[1] /= l; n[2] /= l; } if (this.fix && this.fix[i]) { n[0] = this.fix[i][0]; n[1] = this.fix[i][1]; n[2] = this.fix[i][2]; } }); this.n = N; return this; } }

  // calidad: 2 cerca, 1 cerca en celular, 0 lejos, -1 lejos en celular
  const QS = {
    '2': { cols: 16, pc: 4, pr: 2, rows: [0.93, 1.0, 1.07, 1.135, 1.195], arm: [1.255, 1.325, 1.395], at: [0.045, 0.10, 0.165, 'H', 0.235, 0.295, 0.35, 0.44, 0.515, 'C'], neck: 2, hs: 6, hr: 2, hc: 26, hrw: 17, hh: 28, hhr: 9, leg: [0.74, 0.62, 'S', 0.49, 0.36, 0.2, 'A'], shoe: 1, ear: 1, skirt: 3 },
    '1': { cols: 12, pc: 2, pr: 2, rows: [0.96, 1.07, 1.18], arm: [1.25, 1.33, 1.40], at: [0.05, 0.15, 'H', 0.25, 0.30, 0.36, 0.5, 'C'], neck: 1, hs: 4, hr: 1, hc: 16, hrw: 9, hh: 14, hhr: 6, leg: [0.70, 'S', 0.49, 0.33, 'A'], shoe: 1, ear: 1, skirt: 2 },
    '0': { cols: 8, pc: 2, pr: 1, rows: [1.06], arm: [1.22, 1.405], at: [0.28], neck: 0, hs: 0, hc: 5, hrw: 3, hh: 6, hhr: 3, leg: [0.5], shoe: 0, far: 1 },
    '-1': { cols: 4, pc: 0, pr: 0, rows: [], arm: [1.38], at: [0.0, 0.28], neck: 0, hs: 0, hc: 4, hrw: 3, hh: 6, hhr: 3, leg: [0.5], shoe: 0, far: 2 } };

  // --- torso + mangas + brazos (una sola malla)
  function buildTorso(q, sex, top) {
    const g = new Grp(), f = bodySDF(sex, top), sx = SXS[sex], N = q.cols, C2 = N / 2, far = q.far;
    const off0 = [0.008, 0.017, 0.013, 0.005][top], long = top !== 0, hemY = [0.865, 0.875, 0.90, 0.88][top];
    const fold = (p) => far ? 0 : (top === 3 ? 0.4 : top === 1 ? 1.2 : 1) * (0.0035 * sin(p[1] * 46 + p[0] * 21 + sin(p[2] * 24) * 1.4) * gau(p[1] - 1.03, 0.11) + 0.003 * sin(p[1] * 34 - abs(p[0]) * 40) * gau(p[1] - 1.22, 0.06) * ss(0.06, 0.14, abs(p[0])));
    const skin = (p) => { const s = p[0] >= 0 ? 1 : -1, X = abs(p[0]); if (p[1] > 1.485 && X < 0.085) return [2, ss(1.49, 1.60, p[1]), 0];
      if (p[1] > 1.17 && X > 0.03) { const t = (X - sx) * AX + (p[1] - SY) * AY; const pd = hypot(X - sx - AX * t, p[1] - SY - AY * t, (p[2] - SZ) * 0.5); return [s > 0 ? 3 : 4, ss(-0.095, 0.085, t) * ss(0.145, 0.06, pd), ss(0.03, 0.15, X) * ss(1.15, 1.38, p[1])]; }
      return [1, ss(0.90, 1.14, p[1]), 0]; };
    const ringAt = (y, off, reg, o) => { o = o || {}; const r = []; for (let k = 0; k < N; k++) { const a = k / N * TAU, front = max(0, sin(a)), p = [cos(a) * (o.r || tab(TOR[sex], y, 1) + 0.03), y - (o.dip || 0) * front * front + (o.sideUp || 0) * abs(cos(a)), sin(a) * (o.r ? o.r * 1.02 : tab(TOR[sex], y, 2) + 0.03) + (o.z || 0)]; if (!o.raw) { const y0 = p[1]; proj(f, p, off, 5); if (o.keepY) p[1] = y0; } const s = skin(p); r.push(g.v(p, reg, s[0], s[1], s[2])); } return r; };
    const rings = [], relax = [];
    if (!far) rings.push(ringAt(hemY + 0.02, -0.012, R.DARKCLOTH, { keepY: 1 }));
    rings.push(ringAt(hemY, off0 + (top === 1 ? 0.004 : 0.012), top === 1 ? R.RIB : R.SHIRT, { keepY: 1 }));
    if (!far && top === 1) { /* elástico del buzo: lo marca el sombreado */ }
    for (const y of q.rows) { const r = ringAt(y, off0 + 0.010 * ss(1.03, 0.92, y), R.SHIRT, { keepY: 1 }); r.forEach(i => { const p = g.p[i], fo = fold(p), gg = grad(f, p[0], p[1], p[2], 0.004); for (let c = 0; c < 3; c++) p[c] += gg[c] * fo; }); rings.push(r); }
    const ay = q.arm, first = rings.length, pc = q.pc, pr = q.pr, hp = pc / 2, arings = [];
    for (let i = 0; i < ay.length; i++) { const r = ringAt(ay[i], off0, R.SHIRT); arings.push(r); rings.push(r); }
    // boca de manga: mueve los vértices del borde a un círculo alrededor del brazo
    const loops = [];
    if (pc) for (const s of [1, -1]) {
      const at = (k) => ((s > 0 ? k : C2 - k) % N + N) % N, loop = [];
      for (let k = hp; k >= -hp; k--) loop.push(arings[0][at(k)]);
      for (let r = 1; r < pr; r++) loop.push(arings[r][at(-hp)]);
      for (let k = -hp; k <= hp; k++) loop.push(arings[pr][at(k)]);
      for (let r = pr - 1; r > 0; r--) loop.push(arings[r][at(hp)]);
      const n = loop.length; loop.forEach((vi, i) => { const ps = PI - hp * TAU / n + i * TAU / n, rr = sex ? 0.062 : 0.074, c = cos(ps), z = sin(ps), t0 = -0.006 - 0.056 * c, X = sx + AX * t0 + (-AY) * c * rr, Y = SY + AY * t0 + AX * c * rr, p = [s * X, Y, SZ + z * rr]; proj(f, p, off0); g.p[vi] = p; const sk = skin([s * max(0.05, abs(p[0])), p[1], p[2]]); g.sk[vi] = sk; });
      // interior del parche: descartado (queda dentro del brazo)
      loops.push({ s, loop, at });
    }
    if (!far) rings.push(ringAt(1.462, off0, R.SHIRT));
    const high = top === 1 ? 0.012 : top === 2 ? 0.02 : 0;
    const neckR = sex ? 0.056 : 0.065; if (far > 1) { g.p.forEach((p, i) => { if (i >= g.p.length - N) p[0] *= 1.05; }); }
    const col = ringAt((far ? 1.485 : 1.496) + high, 0, top === 2 || top === 1 ? R.RIB : R.RIB, { raw: 1, r: neckR, dip: sex ? 0.04 : 0.03, z: -0.02 }); rings.push(col);
    if (!far) rings.push(ringAt(1.486 + high, 0, R.SKIN, { raw: 1, r: neckR - 0.011, dip: sex ? 0.034 : 0.024, z: -0.02 }));
    for (let i = 0; i < q.neck; i++) rings.push(ringAt([1.528, 1.57][i], i ? -0.001 : -0.007, R.SKIN, {}));
    rings.push(ringAt(far > 1 ? 1.58 : 1.64, far ? 0.002 : 0, R.SKIN, {}));
    // caras del torso
    const gone = (j, k) => { if (!pc || j < first || j >= first + pr) return false; const kk = ((k % N) + N) % N; const d1 = kk < C2 ? kk : kk - N, d2 = kk - C2; return (d1 >= -hp && d1 < hp) || (d2 >= -hp && d2 < hp); };
    for (let j = 0; j < rings.length - 1; j++) for (let k = 0; k < N; k++) { if (gone(j, k)) continue; const a = rings[j][k], b = rings[j][(k + 1) % N], c = rings[j + 1][k], d = rings[j + 1][(k + 1) % N]; g.tri(a, c, b); g.tri(b, c, d); }
    // relajación de la zona del hombro
    const armStart = [];
    const n = 2 * (pc + pr) || 4;
    const Adj = {}; const link = (a, b) => { (Adj[a] = Adj[a] || []).push(b); (Adj[b] = Adj[b] || []).push(a); };
    for (const sd of (pc ? loops : [{ s: 1 }, { s: -1 }])) {
      const s = sd.s; let prev = sd.loop || null; const flip = s > 0;
      let hemDone = false;
      for (const tk of q.at.concat(['W'])) {
        const t = tk === 'H' ? 0.172 : tk === 'C' ? 0.532 : tk === 'W' ? 0.55 : tk, mk = (t, off, reg, raw) => { const r = []; for (let i = 0; i < n; i++) { const ps = PI - (pc ? hp * TAU / n : PI / 4) + i * TAU / n, c = cos(ps), z = sin(ps), rr = tab(ARMR[sex], t, 1) + off; const w = ss(0.42, 0.55, t), el = [1, 1 - 0.2 * w]; const tw = t - 0.038 * c * ss(0.15, 0.04, t);
            const p = [s * (sx + AX * tw + (-AY) * c * rr * (1 + 0.06 * w)), SY + AY * tw + AX * c * rr * (1 + 0.06 * w), SZ + z * rr * el[1] + (t > 0.3 ? 0.004 : 0)];
            if (t < 0.13 && !raw) proj(f, p, off, 5);
            let j, wt; if (t < 0.15) { j = s > 0 ? 3 : 4; wt = ss(-0.095, 0.085, tw); } else if (t < 0.44) { j = s > 0 ? 5 : 6; wt = ss(L1 - 0.065, L1 + 0.065, t); } else { j = s > 0 ? 7 : 8; wt = 0.5 * ss(0.49, 0.55, t); }
            r.push(g.v(p, reg, j, wt, 2)); } return r; };
        const join = (r) => { if (prev) g.strip(prev, r, flip); else if (far < 2) { const c = g.v([s * (sx - 0.03), SY, SZ], R.SHIRT, s > 0 ? 3 : 4, 0.3, 1); g.fan(r, c, flip ? 0 : 1); } else { const c = g.v([s * (sx - 0.12), SY + 0.035, SZ - 0.01], R.SHIRT, s > 0 ? 3 : 4, 0, 1); g.fan(r, c, flip ? 0 : 1); } prev = r; return r; };
        const wr = (t) => top === 1 ? 0.014 + 0.006 * sin(t * 60) : top === 2 ? 0.012 + 0.003 * sin(t * 48) : 0.006 + 0.0015 * sin(t * 52);
        if (tk === 'H') { if (long) { join(mk(0.17, wr(0.17), R.SHIRT)); join(mk(0.18, wr(0.18), R.SHIRT)); } else { join(mk(0.172, 0.019, R.SHIRT)); join(mk(0.163, 0.001, R.DARKCLOTH + 100)); hemDone = true; } }
        else if (tk === 'C') { if (long) { join(mk(0.530, top === 3 ? 0.005 : 0.008, R.RIB)); join(mk(0.524, 0.0005, R.DARKCLOTH)); } else { join(mk(0.526, 0, R.SKIN)); join(mk(0.538, 0, R.SKIN)); } }
        else if (tk === 'W') { if (far) { const j = s > 0 ? 7 : 8, h2 = mk(0.668, 0.009, R.SKIN, 1); h2.forEach(i => { g.sk[i] = [j, 1, 2]; }); h2.forEach(i => { g.p[i][2] = SZ + 0.012 + (g.p[i][2] - SZ) * 0.8; }); join(h2); const c = g.v([s * (sx + AX * 0.692), SY + AY * 0.692, SZ + 0.016], R.SKIN, j, 1, 2); g.fan(h2, c, flip ? 1 : 0); } else join(mk(t, 0, R.SKIN, 1)); }
        else { const before = !hemDone; join(mk(t, long ? (t > 0.11 ? wr(t) : off0) : before ? (t > 0.14 ? 0.017 : lerp(off0, 0.016, ss(0.03, 0.16, t))) : far ? 0.004 : 0, long || (before && (!far || t < 0.2)) ? R.SHIRT : R.SKIN)); }
      }
    }
    // suavizado tangencial: hombros y sisa
    if (!far && pc) {
      for (let i = 0; i < g.idx.length; i += 3) { link(g.idx[i], g.idx[i + 1]); link(g.idx[i + 1], g.idx[i + 2]); link(g.idx[i + 2], g.idx[i]); }
      const act = []; for (let i = 0; i < g.p.length; i++) { const p = g.p[i]; if (Adj[i] && g.reg[i] === R.SHIRT && p[1] > 1.2 && p[1] < 1.485) { const X = abs(p[0]), t = (X - sx) * AX + (p[1] - SY) * AY; if (t < 0.10) act.push(i); } }
      for (let it = 0; it < 6; it++) { const np = act.map(i => { const c = [0, 0, 0]; const A = Adj[i]; A.forEach(j => { c[0] += g.p[j][0]; c[1] += g.p[j][1]; c[2] += g.p[j][2]; }); return [lerp(g.p[i][0], c[0] / A.length, 0.45), lerp(g.p[i][1], c[1] / A.length, 0.45), lerp(g.p[i][2], c[2] / A.length, 0.45)]; }); act.forEach((i, n2) => { g.p[i] = proj(f, np[n2], off0 + 0.001, 4); }); }
      act.forEach(i => { const p = g.p[i], X = abs(p[0]); const t = (X - sx) * AX + (p[1] - SY) * AY; if (g.sk[i][0] === 3 || g.sk[i][0] === 4) { const k = skin([p[0] >= 0 ? max(0.04, p[0]) : min(-0.04, p[0]), p[1], p[2]]); g.sk[i][1] = g.sk[i][2] > 1.5 ? max(k[1], ss(-0.095, 0.085, t) * 0.5 + k[1] * 0.5) : k[1]; } });
      if (top === 0 || top === 3) { /* remeras: caída natural */ }
    }
    return g.normals();
  }

  // --- piernas + zapatillas: largo (slim), ancho, short, descubiertas (pollera)
  const LEGR = [[0.05, 0.037, -0.022], [0.10, 0.037, -0.02], [0.20, 0.043, -0.022], [0.34, 0.056, -0.022], [0.42, 0.051, -0.012], [0.49, 0.053, 0.004], [0.56, 0.058, 0.006], [0.66, 0.070, 0.004], [0.78, 0.083, 0.0], [0.86, 0.09, -0.004]];
  const legX = (y) => lerp(0.102, 0.088, ss(0.05, 0.88, y));
  function buildLegs(q, sex, kind, stance) {
    const g = new Grp(), N = q.cols, far = q.far, slim = sex ? 0.93 : 1, tt = TOR[sex];
    const f = (x, y, z) => { const X = abs(x), a = tab(tt, y, 1) - 0.004, b = tab(tt, y, 2) - 0.006, zz = z - tab(tt, y, 3), k0 = hypot(X / a, zz / b), k1 = hypot(X / (a * a), zz / (b * b)); let dt = k1 < 1e-9 ? -b : k0 * (k0 - 1) / k1; dt = smax(dt, 0.85 - y, 0.04); if (z < 0) dt = smin(dt, ellD(X, y, z, 0.075, 0.87, -0.058, 0.07, 0.085, 0.06), 0.05);
      const yc = clamp(y, 0.05, 0.86); let dl = hypot(X - legX(yc), y - yc, z - tab(LEGR, yc, 2)) - tab(LEGR, yc, 1) * slim; return smin(dt, dl, 0.05); };
    const offs = (y) => kind === 0 ? 0.007 + 0.010 * ss(0.5, 0.1, y) + (far ? 0 : 0.002 * sin(y * 70) * gau(y - 0.16, 0.1) + 0.002 * sin(y * 60) * gau(y - 0.5, 0.06)) : kind === 1 ? 0.013 + 0.034 * ss(0.8, 0.12, y) - 0.0 + (far ? 0 : 0.003 * sin(y * 48) * gau(y - 0.2, 0.14)) : kind === 2 ? 0.008 + 0.024 * ss(0.85, 0.55, y) : 0.0;
    const cloth = (y) => kind < 2 ? 1 : kind === 2 ? (y > 0.53 ? 1 : 0) : (y > 0.80 ? 1 : 0);
    const ring = (y, off, reg) => { const r = []; for (let k = 0; k < N; k++) { const a = k / N * TAU, p = [cos(a) * tab(tt, y, 1), y, sin(a) * tab(tt, y, 2)]; proj(f, p, off); p[1] = y; r.push(g.v(p, reg, 0, 0, 0)); } return r; };
    const r0 = ring(0.99, -0.004, R.PANTS), r1 = ring(0.885, -0.004, R.PANTS); r0.forEach(i => { g.sk[i] = [1, ss(0.9, 1.14, 0.99), 0]; }); if (!far) g.strip(r0, r1, true);
    const CT = 0.80, n2 = N / 2 + 2; const crotch = g.v([0, CT + 0.012, -0.004], R.PANTS, 0, 0, 0);
    const sides = [1, -1];
    for (const s of sides) {
      const at = (k) => ((s > 0 ? k : N / 2 - k) % N + N) % N, up = []; for (let k = -N / 4; k <= N / 4; k++) up.push(r1[at(k)]); up.push(crotch);   // del centro de atrás al de adelante por afuera
      const flip = s > 0; let prev = up;
      const mk = (y, off, reg) => { const r = [], cx = legX(y), cz = tab(LEGR, y, 2), rr = tab(LEGR, y, 1) * slim + off; for (let i = 0; i < n2; i++) { const a = i < n2 - 1 ? -PI * 0.62 + (i / (n2 - 2)) * PI * 1.24 : PI, p = [cx + cos(a) * rr, y, cz + sin(a) * rr]; if (y > 0.6) { proj(f, p, off); p[0] = max(0.003, p[0]); p[1] = y; } p[0] *= s; r.push(g.v(p, reg, 0, 0, 0)); } return r; };
      const join = (r) => { g.strip(prev, r, flip); prev = r; };
      for (const tk of q.leg) {
        if (tk === 'S') { if (kind === 2) { join(mk(0.548, offs(0.55), R.PANTS)); join(mk(0.562, 0.002, R.DARKCLOTH)); } else { const c = cloth(0.55); join(mk(0.56, c ? offs(0.56) : 0, c ? R.PANTS : R.SKIN)); join(mk(0.54, c ? offs(0.54) : 0, c ? R.PANTS : R.SKIN)); } }
        else if (tk === 'A') { if (kind < 2) { join(mk(0.065 - (kind === 1 ? 0.02 : 0), offs(0.07), R.PANTS)); join(mk(0.085, 0.0, R.DARKCLOTH)); join(mk(0.06, 0, R.SOCK)); } else { join(mk(0.17, 0, R.SKIN)); join(mk(0.165, 0.004, R.SOCK)); join(mk(0.06, 0.002, R.SOCK)); } }
        else { const c = cloth(tk); join(mk(tk, c ? offs(tk) : 0, c ? R.PANTS : R.SKIN)); }
      }
      if (far) { join(mk(0.07, cloth(0.1) ? (kind === 1 ? 0.03 : 0.013) : 0, cloth(0.1) ? R.PANTS : R.SKIN)); const sec = (z, w, h, cx) => [[-1, 0], [-0.8, 1], [0.8, 1], [1, 0]].map(a => g.v([s * (cx + a[0] * w), a[1] * h, z], R.SHOE, 0, 0, 0)), A = sec(-0.095, 0.034, 0.082, 0.104), C = sec(0.165, 0.038, 0.036, 0.114); const qd = (a, b, c, d) => { g.tri(a, b, c, s > 0); g.tri(a, c, d, s > 0); }; [[A, C]].forEach(e => { for (let i = 0; i < 3; i++) qd(e[0][i], e[0][i + 1], e[1][i + 1], e[1][i]); }); qd(C[0], C[1], C[2], C[3]); qd(A[3], A[2], A[1], A[0]); }
      else {
        // zapatilla: secciones de talón a punta
        const SEC = q.hc > 20 ? [[-0.096, 0.026, 0.07], [-0.075, 0.037, 0.086], [-0.02, 0.041, 0.088], [0.04, 0.043, 0.082], [0.09, 0.0455, 0.062], [0.118, 0.0455, 0.054], [0.128, 0.045, 0.053], [0.155, 0.039, 0.047], [0.172, 0.028, 0.040]] : [[-0.092, 0.032, 0.075], [-0.02, 0.041, 0.088], [0.07, 0.044, 0.068], [0.14, 0.043, 0.05], [0.172, 0.032, 0.042]];
        let pr = null; const ez = -0.0, cx0 = (z) => 0.104 + 0.012 * ss(-0.05, 0.16, z);
        const PT = [[-1.04, 0.0, 6], [-1.05, 0.027, 6], [-1.0, 0.0275, 4], [-0.82, 0.62, 4], [0, 1, 4], [0.82, 0.62, 4], [1.0, 0.0275, 4], [1.05, 0.027, 6], [1.04, 0, 6]];
        SEC.forEach((sc, si) => { const r = PT.map(pt => { const toe = sc[0] > 0.12; return g.v([s * (cx0(sc[0]) + pt[0] * sc[1]), pt[1] < 0.1 ? pt[1] + (pt[1] > 0.001 && toe ? 0.004 : 0) : pt[1] * sc[2], sc[0] + ez], pt[2] === 6 || (sc[0] > 0.125) ? R.SOLE : R.SHOE, 0, 0, 0); }); if (pr) g.strip(pr, r, s < 0, true); else { const c = g.v([s * cx0(sc[0]), 0.035, sc[0] - 0.012], R.SOLE, 0, 0, 0); for (let i = 0; i < r.length; i++) g.tri(r[i], r[(i + 1) % r.length], c, s < 0); } pr = r; if (si === SEC.length - 1) { const c = g.v([s * cx0(sc[0]), 0.02, sc[0] + 0.02], R.SOLE, 0, 0, 0); for (let i = 0; i < r.length; i++) g.tri(r[i], r[(i + 1) % r.length], c, s > 0); } });
      }
    }
    // posturas: 0 pareja, 1 peso en la izquierda, 2 peso en la derecha, 3 salto
    const st = { '0': [[0.02, 0.07, 0.03], [0.0, 0.05, 0.03]], '1': [[0, 0.02, -0.03], [0.20, 0.36, 0.11]], '2': [[0.20, 0.36, 0.11], [0, 0.02, -0.03]], '3': [[0.16, 0.42, 0.04], [0.10, 0.36, 0.05]] }[stance];
    for (let i = 0; i < g.p.length; i++) {
      const p = g.p[i], s = p[0] >= 0 ? 1 : -1, [fw, kn, ab] = st[s > 0 ? 0 : 1], cen = ss(0, 0.03, abs(p[0])), wh = ss(0.90, 0.72, p[1]) * (p[1] > 0.7 ? cen : 1), wk = ss(0.56, 0.42, p[1]), wa = ss(0.13, 0.075, p[1]), y0 = p[1];
      const rotX = (p, a, cy, cz) => { const y = p[1] - cy, z = p[2] - cz; p[1] = cy + y * cos(a) + z * sin(a); p[2] = cz - y * sin(a) + z * cos(a); };
      const ftilt = stance === 3 ? -0.35 : 0;
      rotX(p, (-(kn - fw) * -1 + fw) * 0 + (kn - fw + (ftilt ? 0.5 : 0)) * wa, 0.085, -0.02); rotX(p, -kn * wk, 0.49, 0.0); rotX(p, fw * wh, 0.87, 0);
      { const a = ab * wh * s, x = p[0] - s * 0.09, y = p[1] - 0.87; p[0] = s * 0.09 + x * cos(a) - y * sin(a); p[1] = 0.87 + x * sin(a) + y * cos(a); }
      const lift = stance === 3 ? 0 : 0.87 * (1 - cos(ab)) + 0.38 * (1 - cos(fw)) + 0.405 * (1 - cos(kn - fw)); p[1] -= lift * ss(0.9, 0.12, y0);
      if (s < 0 ? st[1][0] > 0.15 : st[0][0] > 0.15) { const yw = 0.22 * wa * s * (stance === 3 ? 0 : 1), x = p[0] - s * 0.15, z = p[2] - 0.0; if (wa > 0) { p[0] = s * 0.15 + x * cos(yw) + z * sin(yw); p[2] = z * cos(yw) - x * sin(yw); } }
    }
    return g.normals();
  }
  function buildSkirt(q, sex, on) {
    const g = new Grp(), N = q.cols; let prev = null; const rows = [[0.955, 0.168, 0.122], [0.86, 0.186, 0.142], [0.70, 0.212, 0.176], [0.56, 0.232, 0.198]].slice(0, q.skirt + 1);
    rows.concat([[rows[q.skirt][0] + 0.01, rows[q.skirt][1] - 0.02, rows[q.skirt][2] - 0.02]]).forEach((r, j) => { const last = j === rows.length, rr = []; for (let k = 0; k < N; k++) { const a = k / N * TAU, w = 1 + 0.035 * cos(a * N / 2) * ss(0.9, 0.6, r[0]); rr.push(g.v(on ? [cos(a) * r[1] * w, r[0], sin(a) * r[2] * w - 0.008] : [0, 0.9, 0], last ? R.DARKCLOTH : R.PANTS, 0, 0, 0)); } if (prev) g.strip(prev, rr, true); prev = rr; });
    return g.normals();
  }

  // --- cabeza
  function headSDF(v) {          // v: 0 hombre, 1 mujer, 2 hombre ancho, 3 mujer redonda
    const w = v & 1, jw = [1, 0.93, 1.07, 0.98][v], ns = [1, 0.84, 1.14, 0.9][v], bz = [1, 0.5, 1, 0.45][v];
    return (x, y, z) => {
      const X = abs(x); let d = ellD(x, y, z, 0, 0.033, -0.014, 0.0745, 0.084, 0.094);
      d = smin(d, ellD(X, y, z, 0, -0.03, 0.022, 0.0605 * jw, 0.084, 0.067), 0.035);
      d = smin(d, capD(X, y, z, [0.046 * jw, -0.052, -0.002], [0.012, -0.096, 0.052], 0.017, 0.0165), 0.045);
      d = smin(d, ellD(X, y, z, 0, -0.1, 0.06, 0.02 * jw, 0.014, 0.018), 0.025);
      d = smin(d, ellD(X, y, z, 0.041, -0.02, 0.06, 0.018, 0.016, 0.014), 0.025);
      d = smin(d, ellD(X, y, z, 0.02, 0.027, 0.079, 0.028, 0.0085, 0.0085 * (0.6 + 0.4 * bz)), 0.018);
      d = smax(d, -(hypot(X - 0.0315, (y - 0.003) * 1.5, z - 0.1) - 0.0165), 0.016);
      d = smin(d, hypot(X - 0.031, y - 0.001, z - 0.0705) - 0.0135, 0.003);
      d = smin(d, capD(x, y, z, [0, 0.012, 0.083], [0, -0.034, 0.098], 0.0055, 0.0095 * ns), 0.012);
      d = smin(d, hypot(X - 0.0095 * ns, y + 0.0385, z - 0.092) - 0.0068 * ns, 0.008);
      d = smin(d, ellD(X, y, z, 0, -0.0655, 0.08, 0.021, 0.0055, 0.0115), 0.007);
      d = smin(d, ellD(X, y, z, 0, -0.0745, 0.079, 0.018, 0.006, 0.0125), 0.007);
      return d;
    };
  }
  const dirHit = (f, dx, dy, dz) => { let a = 0.01, b = 0.22; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (f(dx * m, dy * m, dz * m) < 0) a = m; else b = m; } return (a + b) / 2; };
  function buildHead(q, v) {
    const g = new Grp(), f = headSDF(v); g.fix = []; const C = q.hc, RW = q.hrw; let prev = null;
    const add = (p) => { const i = g.v([p[0], p[1] + HY, p[2]], R.HEAD, 2, 1, 0); g.fix[i] = grad(f, p[0], p[1], p[2], 0.0035); return i; };
    const t = add([0, dirHit(f, 0, 1, 0), 0]);
    for (let j = 1; j < RW; j++) { const u = j / RW; let th = PI * u; if (!q.far) th += -0.16 * sin(2 * PI * u) * -1 * 0.55; const r = []; for (let k = 0; k < C; k++) { let a = (k + (q.far ? 0.5 : 0)) / C * TAU; a = q.far ? a : a - 0.62 * sin(a) * 0.85; const sn = sin(th), d = [sn * sin(a), cos(th), sn * cos(a)], h = dirHit(f, d[0], d[1], d[2]); r.push(add([d[0] * h, d[1] * h, d[2] * h])); } if (prev) g.strip(prev, r, false); else g.fan(r, t, 1); prev = r; }
    const bt = add([0, -dirHit(f, 0, -1, 0), 0]); g.fan(prev, bt, 0);
    if (g.idx.length) { /* orientación: ver normales */ const a = g.p[g.idx[0]], b = g.p[g.idx[1]], c = g.p[g.idx[2]]; const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (nx * (a[0] + b[0] + c[0]) + ny * (a[1] + b[1] + c[1] - 3 * HY) + nz * (a[2] + b[2] + c[2]) < 0) for (let i = 0; i < g.idx.length; i += 3) { const x = g.idx[i + 1]; g.idx[i + 1] = g.idx[i + 2]; g.idx[i + 2] = x; } }
    if (q.ear) for (const s of [1, -1]) {   // oreja: óvalo con borde y concha
      const ex = (v === 2 ? 0.0735 : 0.072), n = C > 20 ? 8 : 6, o = [], m = []; const P = (a, r, x) => { const y = sin(a) * 0.030 * r, z = cos(a) * 0.0175 * r * (1 - 0.18 * sin(a) * -1); return [s * (ex + x), y + HY - 0.004, z - 0.012 + y * -0.22]; };
      const b = []; for (let k = 0; k < n; k++) { const a = k / n * TAU; b.push(g.v(P(a, 0.72, -0.006), R.SKIN, 2, 1, 0)); } for (let k = 0; k < n; k++) { const a = k / n * TAU; o.push(g.v(P(a, 1, 0.009 + 0.004 * max(0, -cos(a)) + 0.002 * sin(a)), R.SKIN, 2, 1, 0)); } for (let k = 0; k < n; k++) { const a = k / n * TAU; m.push(g.v(P(a, 0.62, 0.008), R.SKIN, 2, 1, 0)); } const c = g.v(P(0, 0, 0.003), R.DARKCLOTH + 100, 2, 1, 0);
      g.strip(b, o, s < 0); g.strip(o, m, s < 0); g.fan(m, c, s < 0);
    }
    return g.normals();
  }

  // --- pelo: cáscara desde la línea del pelo hasta la nuca. 0 corto, 1 largo, 2 rodete, 3 rulos, 4 rapado, 5 carré, 6 jopo, 7 gorra, 8 cola
  const NHAIR = 9;
  const noise = (x, y, z) => sin(x * 57 + 1.7 * sin(y * 61)) * sin(y * 53 + 1.3 * sin(z * 47)) * sin(z * 59 + 1.9 * sin(x * 43));
  function buildHair(q, st) {
    const g = new Grp(), f = headSDF(0), C = q.hh, RW = q.hhr, rings = [], capd = st === 7;
    // polar alrededor del eje de la cara; φ=0 arriba, θ0 = línea del pelo
    const HL = (ph) => { const c = cos(ph), up = [0.98, 0.95, 0.93, 0.95, 1.0, 0.86, 0.95, 0.44, 0.93][st], side = [1.33, 1.16, 1.34, 1.30, 1.36, 1.12, 1.34, 1.34, 1.34][st], low = [1.80, 1.85, 1.85, 1.82, 1.85, 1.82, 1.8, 1.72, 1.85][st];
      if (c > 0) return lerp(side, up, Math.pow(c, 0.7)); return lerp(side, low, Math.pow(-c, 0.55)); };
    const place = (ph, th, thick) => { const sT = sin(th), d = [sT * sin(ph), sT * cos(ph), cos(th)], cx = 0, cy = 0.012, cz = -0.004; let a = 0.02, b = 0.2; for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (f(d[0] * m, d[1] * m + cy, d[2] * m + cz) < 0) a = m; else b = m; } const r = a + thick; return [cx + d[0] * r, cy + d[1] * r, cz + d[2] * r]; };
    for (let j = 0; j <= RW; j++) {
      const r = [], u = j / RW; if (j === RW) { let p = place(0, PI - 0.02, 0.012); rings.push([p]); break; }
      for (let k = 0; k < C; k++) {
        const ph = (k + (q.far ? 0.5 : 0)) / C * TAU, th0 = HL(ph), v = j === 0 ? 0 : (j - 1) / (RW - 1), th = lerp(th0, PI, Math.pow(v, 0.9)) + (j === 0 ? -0.03 : 0), c = cos(ph), s = sin(ph), ed = j === 0 ? 0 : ss(0, 0.28, v + 0.06);
        let tk = -0.006;
        if (j > 0) {
          const upness = max(0, sin(th) * c);
          if (st === 0) tk = 0.006 + ed * (0.009 + 0.013 * upness) + 0.004 * noise(s, c, th) * upness;
          else if (st === 1) tk = 0.008 + ed * 0.016;
          else if (st === 2 || st === 8) tk = 0.004 + ed * 0.009;
          else if (st === 3) tk = 0.016 + ed * (0.03 + 0.016 * upness) + 0.009 * noise(s * 0.5 + th * 0.31, c * 0.5, th * 0.6);
          else if (st === 4) tk = 0.0015 + ed * 0.003;
          else if (st === 5) tk = 0.008 + ed * 0.018;
          else if (st === 6) tk = 0.005 + ed * 0.006 + 0.034 * ss(0.2, 1, c) * gau(v - 0.12, 0.33) + 0.016 * upness * ss(0.2, 0.9, c);
          else tk = 0.008 + ed * 0.012;
        }
        if (j > 0 && st !== 1 && st !== 5 && st !== 3) { const q0 = place(ph, th, 0), e = gau(hypot(q0[1] + 0.004, q0[2] + 0.012), 0.032) * ss(0.4, 0.8, abs(s)); tk = lerp(tk, 0.0005, e); } let p = place(ph, th, tk);
        if (st === 1 || st === 5) {        // melena que cae
          const L = st === 1 ? 0.19 : 0.052, y0 = -0.012; if (p[1] < y0 || (abs(s) > 0.75 && c < 0.35 && p[2] < 0.07)) { const dn = max(0, y0 - p[1] + 0.02 * ss(0.35, -0.2, c)), k2 = ss(0, 0.085, dn); p[1] -= L * k2 * (0.9 + 0.1 * cos(ph * 5)); const wv = 0.006 * sin(p[1] * 60 + ph * 2) * k2; p[0] += (p[0] >= 0 ? 1 : -1) * (0.012 + wv) * k2 * ss(0, 0.04, abs(p[0])); p[2] = lerp(p[2], min(p[2], 0.016) - (st === 1 ? 0.03 : 0.004), k2 * (abs(s) > 0.5 ? 0.55 : 0.9)); if (j === 0) { p[0] *= 0.9; p[2] -= 0.01; } if (st === 1) p[2] = min(p[2], lerp(0.2, -0.018, ss(-0.10, -0.16, p[1]) * ss(0.09, 0.03, abs(p[0])))); }
        }
        if (capd && j > 0) { const top = ss(-0.01, 0.06, p[1]); p = lerpP(p, place(ph, th, 0.013 + 0.010 * top), 1); if (p[1] < 0.028 && abs(c) < 0.9 && j < 2) { } }
        r.push(p);
      }
      rings.push(r);
    }
    const ids = rings.map((r, j) => r.map(p => g.v([p[0], p[1] + HY, p[2]], capd && p[1] > 0.012 ? R.CAP : R.HAIR, 2, 1, 0)));
    for (let j = 0; j < RW - 1; j++) g.strip(ids[j], ids[j + 1], true);
    const last = ids[RW - 1]; g.fan(last, ids[RW][0], 1);
    if (!q.far) { const on = st === 2 || st === 8, n = q.hc > 20 ? 10 : 6, m = q.hc > 20 ? 6 : 4; let pv = null; const C = st === 8 ? [0, 0.0, -0.118] : [0, 0.082, -0.094], E = st === 8 ? [0.024, 0.098, 0.027] : [0.040, 0.037, 0.034], V = (a, b) => { const y = sin(a), c = cos(a), tp = st === 8 ? 0.62 + 0.5 * (y + 1) * (1.5 - 0.5 * y) * 0.6 : 1; return g.v(on ? [C[0] + E[0] * c * cos(b) * tp, C[1] + E[1] * y + HY - (st === 8 ? 0.0 : 0), C[2] + E[2] * c * sin(b) * tp + (st === 8 ? 0.028 * (y - 0.6) * (y - 0.6) * (y < 0.6 ? 0.6 : 2.4) : 0)] : [0, HY, 0], R.HAIR, 2, 1, 0); }; const b0 = V(-PI / 2, 0); for (let j = 1; j < m; j++) { const r = []; for (let k = 0; k < n; k++) r.push(V(-PI / 2 + PI * j / m, k / n * TAU)); if (pv) g.strip(pv, r, false); else g.fan(r, b0, 1); pv = r; } g.fan(pv, V(PI / 2, 0), 0); }
    // visera (colapsada en los demás estilos)
    if (!q.far) { const n = q.hc > 20 ? 8 : 5, a0 = [], b0 = [], a1 = [], b1 = []; for (let k = 0; k <= n; k++) { const u = k / n * 2 - 1, an = u * 1.12, x = sin(an) * 0.079, z = cos(an) * 0.082 - 0.002, y = 0.052 - 0.010 * u * u, e = sqrt(max(0, 1 - u * u)), X = u * 0.071, Z = z + 0.074 * e, Y = y - 0.020 * e - 0.004 * u * u; const V = (p) => g.v(capd ? [p[0], p[1] + HY, p[2]] : [0, HY, 0], R.CAP, 2, 1, 0); a0.push(V([x, y + 0.003, z])); b0.push(V([X, Y + 0.003, Z])); a1.push(V([x, y - 0.004, z])); b1.push(V([X, Y - 0.002, Z])); } for (let k = 0; k < n; k++) { const A = a0[k], B = a0[k + 1], Cc = b0[k], D = b0[k + 1]; g.tri(A, Cc, B); g.tri(B, Cc, D); const E = a1[k], F = a1[k + 1], G = b1[k], H = b1[k + 1]; g.tri(E, F, G); g.tri(F, H, G); g.tri(Cc, G, D); g.tri(D, G, H); } }
    return g.normals();
  }
  function lerpP(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

  // ------------------------------------------------------------ manos (izquierda: pulgar +X, palma +Z, dedos -Y, origen en la muñeca)
  const FG = [{ K: [0.0275, -0.087, 0.002], L: [0.043, 0.026, 0.020], r: 0.0092 }, { K: [0.0092, -0.091, 0.003], L: [0.047, 0.030, 0.021], r: 0.0095 }, { K: [-0.0095, -0.088, 0.002], L: [0.044, 0.028, 0.021], r: 0.0091 }, { K: [-0.0265, -0.080, 0.0], L: [0.034, 0.021, 0.018], r: 0.0079 }];
  const PALM_Z = 0.0135;
  function wrapAng(fg, rad) {       // ángulos para envolver un palo de radio `rad` a lo ancho de la palma
    const ay = -0.079 - rad * 0.35, az = PALM_Z + rad + 0.001; let y = fg.K[1], z = fg.K[2], a = 0; const out = [];
    for (let s = 0; s < 3; s++) { let best = a, be = 1e9; const rr = rad + fg.r * (1 - 0.08 * s) + 0.0008; for (let d = 0; d < 2.1; d += 0.02) { const aa = a + d; let mn = 1e9; for (let t = 0.2; t <= 1.001; t += 0.1) mn = min(mn, hypot(y - cos(aa) * fg.L[s] * t - ay, z + sin(aa) * fg.L[s] * t - az)); const e = abs(mn - rr) + (mn < rr ? (rr - mn) * 3 : 0); if (e < be - 1e-5) { be = e; best = aa; } } y -= cos(best) * fg.L[s]; z += sin(best) * fg.L[s]; out.push(best - a); a = best; }
    return out;
  }
  const GRIP_AX = (rad) => [-0.079 - rad * 0.35, PALM_Z + rad + 0.001];
  const STICK_R = 0.0115, POLE_R = 0.03;
  const HANDS = [
    { n: 'relax', a: [[0.28, 0.42, 0.25], [0.36, 0.5, 0.3], [0.42, 0.56, 0.32], [0.48, 0.58, 0.34]], sp: [0.05, 0.01, -0.03, -0.08], th: [[0.040, -0.052, 0.020], [0.041, -0.084, 0.031], [0.035, -0.108, 0.037]] },
    { n: 'open', a: [[0.03, 0.08, 0.05], [0.0, 0.06, 0.05], [0.04, 0.09, 0.06], [0.08, 0.12, 0.08]], sp: [0.20, 0.035, -0.13, -0.32], th: [[0.050, -0.048, 0.012], [0.073, -0.072, 0.014], [0.087, -0.095, 0.012]] },
    { n: 'grip', a: FG.map(f => wrapAng(f, STICK_R)), sp: [0.02, 0.0, -0.02, -0.05], th: [[0.041, -0.050, 0.026], [0.038, -0.076, 0.048], [0.018, -0.090, 0.0535]] },
    { n: 'edge', a: [[-0.03, 0.02, 0.0], [-0.04, 0.02, 0.0], [-0.03, 0.02, 0.0], [0.0, 0.02, 0.0]], sp: [0.09, 0.02, -0.06, -0.15], th: [[0.040, -0.050, 0.031], [0.034, -0.082, 0.0405], [0.027, -0.108, 0.0385]] },
    { n: 'clap', a: [[0.06, 0.10, 0.06], [0.06, 0.10, 0.06], [0.07, 0.11, 0.06], [0.09, 0.12, 0.06]], sp: [0.05, 0.01, -0.03, -0.08], th: [[0.044, -0.050, 0.010], [0.052, -0.080, 0.013], [0.055, -0.106, 0.013]] },
    { n: 'phone', a: [[0.10, 0.10, 0.06], [0.13, 1.25, 0.75], [0.14, 1.3, 0.8], [0.22, 1.35, 0.8]], sp: [0.06, 0.0, -0.04, -0.08], th: [[0.045, -0.047, 0.018], [0.0605, -0.077, 0.0245], [0.0545, -0.103, 0.034]] },
    { n: 'fist', a: FG.map(f => wrapAng(f, 0.004)), sp: [0, 0, 0, 0], th: [[0.041, -0.051, 0.022], [0.036, -0.077, 0.040], [0.013, -0.087, 0.0445]] },
    { n: 'pole', a: FG.map(f => wrapAng(f, POLE_R)), sp: [0.0, 0.0, -0.02, -0.04], th: [[0.043, -0.046, 0.028], [0.041, -0.056, 0.061], [0.030, -0.066, 0.083]] }];
  HANDS.forEach(h => { let p = [0.019, -0.020, 0.007]; h.tj = [p]; const L = [0.045, 0.033, 0.026]; h.th.forEach((t, i) => { const d = [t[0] - p[0], t[1] - p[1], t[2] - p[2]], l = hypot(d[0], d[1], d[2]); p = [p[0] + d[0] / l * L[i], p[1] + d[1] / l * L[i], p[2] + d[2] / l * L[i]]; h.tj.push(p); }); });
  function buildHand(q, hi, s, sex) {
    const g = new Grp(); g.fix = []; const h = HANDS[hi], n = 2 * (q.pc + q.pr), hd = q.hr === 2, sx = SXS[sex], hs = sex ? 0.9 : 1;
    // huesos de cada dedo
    const fj = FG.map((f, i) => { const S = h.sp[i], D = [sin(S), -cos(S), 0]; let p = f.K.slice(), a = 0; const J = [p]; for (let k = 0; k < 3; k++) { a += h.a[i][k]; p = [p[0] + D[0] * cos(a) * f.L[k], p[1] + D[1] * cos(a) * f.L[k], p[2] + sin(a) * f.L[k]]; J.push(p); } return { J, r: f.r }; });
    fj.push({ J: h.tj, r: 0.0112, th: 1 });
    const PT = [[0, 0.0275, 0.0205, 0, 0], [0.018, 0.0285, 0.019, 0.001, 0.001], [0.038, 0.036, 0.0185, 0.001, 0.001], [0.06, 0.0395, 0.0165, 0.0, 0.001], [0.08, 0.0375, 0.0132, -0.0005, 0.001], [0.092, 0.0345, 0.0088, 0, 0.002], [0.101, 0.030, 0.005, 0, 0.002]];
    const f = (x, y, z) => { const t = -y, a = tab(PT, t, 1), b = tab(PT, t, 2), X = x - tab(PT, t, 3), Z = z - tab(PT, t, 4), k0 = Math.pow(Math.pow(abs(X / a), 2.6) + Math.pow(abs(Z / b), 2.6), 1 / 2.6); let d = (k0 - 1) * b; d = max(d, t - 0.098); d = smin(d, capD(x, y, z, h.tj[0], h.tj[1], 0.0145, 0.0115), 0.02); d = smin(d, capD(x, y, z, h.tj[1], h.tj[2], 0.0112, 0.010), 0.008); for (let i = 0; i < 4; i++) d = smin(d, capD(x, y, z, fj[i].J[0], fj[i].J[1], fj[i].r * 1.04, fj[i].r), 0.007); return d; };
    const bx = [-AY, AX, 0], by = [-AX, -AY, 0];   // ejes de la mano en reposo
    const W = [sx + AX * 0.55, SY + AY * 0.55, SZ + 0.004];
    const put = (p, nm, w) => { const M = (v, o) => [s * (o[0] + bx[0] * v[0] + by[0] * v[1]), o[1] + bx[1] * v[0] + by[1] * v[1], o[2] + v[2]], pp = [p[0] * hs, p[1] * hs, p[2] * hs], i = g.v(M(pp, W), R.SKIN, s > 0 ? 7 : 8, w == null ? 1 : w, 1); g.fix[i] = M(nm, [0, 0, 0]); return i; };
    // palma: los primeros vértices repiten el anillo de la muñeca (continuidad con el brazo)
    const rowsY = hd ? [0, 0.018, 0.038, 0.06, 0.08, 0.098] : [0, 0.03, 0.065, 0.092]; let prev = null;
    rowsY.forEach((t, ri) => { const r = []; for (let i = 0; i < n; i++) { const ps = PI - q.pc / 2 * TAU / n + i * TAU / n; let p, nm; if (ri === 0) { const rr = tab(ARMR[sex], 0.55, 1) / hs; p = [cos(ps) * rr * 1.06, 0, sin(ps) * rr * 0.8]; nm = [cos(ps), 0, sin(ps)]; } else { { const cx = cos(ps), kn = ss(0.05, 0.09, t); p = [tab(PT, t, 3) + cx * tab(PT, t, 1), -t + kn * (cx * cx * (cx < 0 ? 0.015 : 0.006)), tab(PT, t, 4) + sin(ps) * tab(PT, t, 2)]; } const y0 = p[1]; proj(f, p, 0, 5); p[1] = lerp(p[1], y0, 0.7); nm = grad(f, p[0], p[1], p[2], 0.002); } r.push(put(p, nm, ri === 0 ? 0.5 : ri === 1 ? 0.85 : 1)); } if (prev) g.strip(prev, r, s > 0); prev = r; });
    { const c = put([0, -0.099, 0.003], [0, -1, 0]); g.fan(prev, c, s > 0); }
    const SN = q.hs;
    fj.forEach((fg) => {
      const J = fg.J, ref = fg.th ? [0.75, 0.2, -0.62] : [1, 0, 0], dir = (a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = hypot(d[0], d[1], d[2]) || 1; return [d[0] / l, d[1] / l, d[2] / l]; };
      const d0 = dir(J[0], J[1]), d1 = dir(J[1], J[2]), d2 = dir(J[2], J[3]), mid = (a, b) => { const v = [a[0] + b[0], a[1] + b[1], a[2] + b[2]], l = hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, al = (a, b, t) => lerpP(a, b, t), r = fg.r;
      const K = fg.th ? [1.5, 1.14, 1.0, 0.95, 0.96, 0.68] : [1.2, 1.04, 1.02, 0.93, 0.88, 0.64];
      const secs = hd ? [[al(J[0], J[1], fg.th ? 0.12 : -0.12), d0, K[0]], [al(J[0], J[1], 0.62), d0, K[1]], [J[1], mid(d0, d1), K[2] * 1.03], [J[2], mid(d1, d2), K[3]], [al(J[2], J[3], 0.72), d2, K[4]], [al(J[2], J[3], 1.0), d2, K[5]]] : [[al(J[0], J[1], fg.th ? 0.35 : 0), d0, K[0]], [J[1], mid(d0, d1), K[2]], [J[2], mid(d1, d2), K[3]], [al(J[2], J[3], 0.85), d2, K[5] + 0.25]];
      let pv = null; secs.forEach((sc) => { const d = sc[1]; let u = [ref[1] * d[2] - ref[2] * d[1], ref[2] * d[0] - ref[0] * d[2], ref[0] * d[1] - ref[1] * d[0]], l = hypot(u[0], u[1], u[2]) || 1; u = [u[0] / l, u[1] / l, u[2] / l]; const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], ring = []; for (let k = 0; k < SN; k++) { const a = (k + 0.5) / SN * TAU, c = cos(a), e = sin(a), nm = [u[0] * c + w[0] * e, u[1] * c + w[1] * e, u[2] * c + w[2] * e], rr = r * sc[2]; const p = [sc[0][0] + nm[0] * rr, sc[0][1] + nm[1] * rr, sc[0][2] + nm[2] * rr]; ring.push(put(p, sc[2] < 0.8 && hd ? mid(nm, d) : sc === secs[0] ? grad(f, p[0], p[1], p[2], 0.003) : nm)); } if (pv) g.strip(pv, ring, s > 0); pv = ring; });
      const c = put([J[3][0] + d2[0] * r * 0.38, J[3][1] + d2[1] * r * 0.38, J[3][2] + d2[2] * r * 0.38], d2); g.fan(pv, c, s > 0);
    });
    return g.normals();
  }
  // celular en la mano (posición en espacio de la mano)
  function buildPhone(q, s, sex, on) {
    const g = new Grp(), an = 0.66, c = [0.008, -0.092, PALM_Z + 0.0105], hx = 0.036, hy = 0.074, hz = 0.0045, hs = sex ? 0.9 : 1, W = [SXS[sex] + AX * 0.55, SY + AY * 0.55, SZ + 0.004];
    const P = (x, y, z) => { const X = (c[0] + x * cos(an) - y * sin(an)), Y = (c[1] + x * sin(an) + y * cos(an)), Z = c[2] + z, A = X * hs, B = Y * hs; return on ? [s * (W[0] - AY * A - AX * B), W[1] + AX * A - AY * B, W[2] + Z * hs] : [0, 1.2, 0]; };
    const out = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]], cut = 0.009, pts = []; out.forEach(([x, y]) => { const sx = x < 0 ? -1 : 1, sy = y < 0 ? -1 : 1; if (sx * sy > 0) { pts.push([x, y - sy * cut], [x - sx * cut, y]); } else { pts.push([x - sx * cut, y], [x, y - sy * cut]); } });
    const ring = (z, ins, reg) => pts.map(p => g.v(P(p[0] - Math.sign(p[0]) * ins, p[1] - Math.sign(p[1]) * ins, z), reg, s > 0 ? 7 : 8, 1, 0));
    const a = ring(-hz, 0, R.BLACK), b = ring(hz, 0, R.BLACK), a2 = ring(-hz, 0, R.BLACK), b2 = ring(hz, 0.0, R.BLACK), scr = ring(hz + 0.0004, 0.004, R.BLACK + 100); g.strip(a, b, s > 0); const ca = g.v(P(0, 0, -hz), R.BLACK, s > 0 ? 7 : 8, 1, 0), cs = g.v(P(0, 0, hz + 0.0004), R.BLACK + 100, s > 0 ? 7 : 8, 1, 0); g.fan(a2, ca, s < 0); g.strip(b2, scr, s > 0); g.fan(scr, cs, s > 0); return g.normals();
  }

  // ------------------------------------------------------------ ensamblado: geometría + textura de variantes
  const TW = 1024;
  function assemble(q) {
    const st = { pos: [], nrm: [], reg: [] }, A = { off: [], str: [], sk: [], grp: [] }, I = []; let nv = 0, tex = 0; const info = {};
    function grp(id, nVar, mk) {
      let base = tex, first = null; for (let v = 0; v < nVar; v++) { const g = mk(v); if (!first) first = g; else if (g.p.length !== first.p.length || g.idx.length !== first.idx.length) throw new Error('VS_Crowd: variante ' + id + '/' + v + ' ' + g.p.length + '≠' + first.p.length); for (let i = 0; i < g.p.length; i++) { st.pos.push(g.p[i][0], g.p[i][1], g.p[i][2], g.reg[i]); st.nrm.push(g.n[i][0], g.n[i][1], g.n[i][2], 0); } tex += g.p.length; }
      const n = first.p.length; for (let i = 0; i < n; i++) { A.off.push(base + i); A.str.push(n); A.sk.push(first.sk[i][0], first.sk[i][1], first.sk[i][2], id); } for (const k of first.idx) I.push(nv + k); nv += n; info[id] = first.idx.length / 3;
    }
    grp(1, 8, v => buildTorso(q, v & 1, v >> 1));
    grp(2, 32, v => buildLegs(q, v & 1, (v >> 1) & 3, v >> 3));
    grp(3, 4, v => buildHead(q, v));
    grp(4, NHAIR, v => buildHair(q, v));
    if (!q.far) { grp(5, 16, v => buildHand(q, v >> 1, 1, v & 1)); grp(6, 16, v => buildHand(q, v >> 1, -1, v & 1)); grp(7, 4, v => buildSkirt(q, v & 1, v >> 1)); grp(8, 4, v => buildPhone(q, 1, v & 1, v >> 1)); grp(9, 4, v => buildPhone(q, -1, v & 1, v >> 1)); }
    const H = Math.ceil(tex * 2 / TW), D = new Float32Array(TW * H * 4); for (let i = 0; i < tex; i++) { D.set(st.pos.slice(i * 4, i * 4 + 4), i * 8); D.set(st.nrm.slice(i * 4, i * 4 + 4), i * 8 + 4); }
    const tx = new T.DataTexture(D, TW, H, T.RGBAFormat, T.FloatType); tx.needsUpdate = true;
    const geo = new T.InstancedBufferGeometry(); const P = new Float32Array(nv * 3); geo.setAttribute('position', new T.BufferAttribute(P, 3)); geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(nv * 3), 3));
    const av = new Float32Array(nv * 2); for (let i = 0; i < nv; i++) { av[i * 2] = A.off[i]; av[i * 2 + 1] = A.str[i]; } geo.setAttribute('aVar', new T.BufferAttribute(av, 2)); geo.setAttribute('aSk', new T.BufferAttribute(new Float32Array(A.sk), 4)); geo.setIndex(I); geo.instanceCount = 0;
    geo.userData = { tris: I.length / 3, tex: tx, info, verts: nv }; geo.boundingSphere = new T.Sphere(new T.Vector3(), 1e6); return geo;
  }

  // ------------------------------------------------------------ shader
  const ND = 11, NC = 7;
  const SSF = 'float vsS(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0.0, 1.0); return t*t*(3.0 - 2.0*t); }';
  const VARY = 'varying vec3 vsR; varying vec3 vsC; varying vec4 vsM; flat varying vec3 vsSkin; flat varying vec3 vsHair; flat varying vec3 vsAcc; flat varying vec3 vsInn; flat varying vec4 vsF; flat varying vec4 vsG;\n';
  const VPARS = `attribute vec4 aSk; attribute vec2 aVar; attribute float iP; uniform highp sampler2D tV; uniform highp sampler2D tD; uniform highp sampler2D tC;
vec4 gD(int c){ return texelFetch(tD, ivec2(c, int(iP+0.5)), 0); } vec4 gC(int c){ return texelFetch(tC, ivec2(c, int(iP+0.5)), 0); }
vec3 qr(vec4 q, vec3 v){ return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); } vec4 ql(vec4 a, vec4 b, float w){ if (dot(a,b) < 0.0) b = -b; return normalize(mix(a,b,w)); }
` + VARY;
  const VMAIN = `
vec4 c0 = gC(0), c1 = gC(1), c2 = gC(2), c3 = gC(3), c4 = gC(4), c5 = gC(5), c6 = gC(6); float sex = c0.w; float gp = aSk.w; float fl = c5.z;
float var = 0.0; bool phone = mod(floor(fl/2.0), 2.0) > 0.5; float ps = mod(floor(fl/4.0), 2.0);
if (gp < 1.5) var = sex + 2.0*c3.w; else if (gp < 2.5) var = c1.w; else if (gp < 3.5) var = mod(floor(fl/16.0), 4.0); else if (gp < 4.5) var = c2.w; else if (gp < 5.5) var = sex + 2.0*c5.x; else if (gp < 6.5) var = sex + 2.0*c5.y;
else if (gp < 7.5) var = sex + 2.0*mod(fl, 2.0); else if (gp < 8.5) var = sex + ((phone && ps > 0.5) ? 2.0 : 0.0); else var = sex + ((phone && ps < 0.5) ? 2.0 : 0.0);
int ti = int(aVar.x + var*aVar.y + 0.5)*2; vec4 tp = texelFetch(tV, ivec2(ti % ${TW}, ti / ${TW}), 0); vec4 tn = texelFetch(tV, ivec2((ti+1) % ${TW}, ti / ${TW}), 0);
vec3 p = tp.xyz, n = tn.xyz; float reg = tp.w; bool dk = reg > 50.0; if (dk) reg -= 100.0;
if (gp < 2.5) { float ta = (abs(p.x) - (sex > 0.5 ? ${SXS[1]} : ${SXS[0]}))*${AX.toFixed(5)} + (p.y - ${SY})*(${AY.toFixed(5)}); p += n*c5.w*(reg < 1.5 || reg > 4.5 ? 1.0 : 0.6)*vsS(1.56,1.40,p.y)*vsS(0.10,0.45,p.y)*(aSk.z > 1.5 ? vsS(0.45,0.2,ta) : 1.0); }
vec4 d0 = gD(0), qc = gD(1), qh = gD(2), sl = gD(9), sr = gD(10); float J = aSk.x, w = aSk.y; vec4 q; vec3 Jr, Jp; vec3 WA = vec3(0.0,0.98,0.0);
vec4 I4 = vec4(0.0,0.0,0.0,1.0); float sx = sex > 0.5 ? ${SXS[1].toFixed(4)} : ${SXS[0].toFixed(4)};
if (J < 0.5) { q = I4; Jr = vec3(0.0); Jp = vec3(0.0); }
else if (J < 1.5) { q = ql(I4, qc, w); Jr = WA; Jp = WA; }
else if (J < 2.5) { q = ql(qc, qh, w); Jr = vec3(0.0,${NECK[1]},${NECK[2]}); Jp = WA + qr(qc, Jr - WA); }
else { bool R = mod(J, 2.0) < 0.5; float s = R ? -1.0 : 1.0; vec3 A = vec3(s*${AX.toFixed(5)}, ${AY.toFixed(5)}, 0.0); vec3 S0 = vec3(s*sx, ${SY}, ${SZ}); vec3 S = R ? sr.xyz : sl.xyz; vec4 qu = gD(R ? 4 : 3), qf = gD(R ? 6 : 5);
  vec3 E = S + qr(qu, A*${L1});
  if (J < 4.5) { q = ql(qc, qu, w); Jr = S0; vec3 b = WA + qr(qc, S0 - WA); Jp = mix(b, S, min(aSk.z, 1.0)); }
  else if (J < 6.5) { q = ql(qu, qf, w); Jr = S0 + A*${L1}; Jp = E; }
  else { q = ql(qf, gD(R ? 8 : 7), w); Jr = S0 + A*${(L1 + L2)}; Jp = E + qr(qf, A*${L2}); } }
vec3 vsP = Jp + qr(q, p - Jr); vec3 objectNormal = qr(q, n);
{ float cy = cos(d0.w), sy = sin(d0.w); vsP *= sl.w; vsP = vec3(vsP.x*cy + vsP.z*sy, vsP.y, vsP.z*cy - vsP.x*sy) + d0.xyz; objectNormal = vec3(objectNormal.x*cy + objectNormal.z*sy, objectNormal.y, objectNormal.z*cy - objectNormal.x*sy); }
vec3 col; vsM = vec4(0.0); vsR = p;
if (reg < 0.5) { col = c0.rgb; vsM.y = 1.0; } else if (reg < 1.5) { col = c1.rgb; vsM.y = 0.45; } else if (reg < 2.5) col = c2.rgb; else if (reg < 3.5) { col = c3.rgb; vsM.z = 1.0; }
else if (reg < 4.5) col = c4.rgb; else if (reg < 5.5) col = (gp < 1.5 && dk) ? c2.rgb*0.55 : gp < 1.5 ? c0.rgb*0.5 : (gp < 2.8 || gp > 6.5 ? c1.rgb*0.45 : c2.rgb*0.72); else if (reg < 6.5) col = vec3(0.80,0.78,0.73); else if (reg < 7.5) col = vec3(0.72,0.71,0.68); else if (reg < 8.5) col = dk ? vec3(0.06,0.09,0.14) : vec3(0.012,0.013,0.018);
else if (reg < 9.5) { col = c2.rgb; vsM.x = 1.0; vsR = p - vec3(0.0,${HY},0.0); } else if (reg < 10.5) { bool jk = c3.w > 1.5 && c3.w < 2.5; col = jk ? c0.rgb*0.9 : c0.rgb*0.84; vsM.y = jk ? 1.0 : 0.3; } else if (reg < 11.5) col = c6.rgb; else { col = c4.rgb; vsM.y = 0.3; }
if (reg > 2.5 && reg < 3.5) vsR = p - vec3(0.0,${HY},0.0);
vsM.w = aSk.z > 1.5 && gp < 1.5 ? (abs(p.x) - sx)*${AX.toFixed(5)} + (p.y - ${SY})*${AY.toFixed(5)} : -0.1;
#ifdef VS_FAR
if (gp < 1.5) { col = c0.rgb; vsM.y = 1.0; } else if (gp < 2.5 && reg < 3.5) { col = c1.rgb; vsM.y = 0.45; }
#endif
vsC = col; vsSkin = c2.rgb; vsHair = c3.rgb; vsAcc = c6.rgb; vsInn = c4.rgb; vsF = vec4(c4.w, c3.w, sex, c2.w); vsG = vec4(c6.w, mod(floor(fl/8.0), 2.0), gp > 1.5 && gp < 2.5 ? mod(floor(c1.w/2.0), 4.0) : mod(floor(fl/64.0), 4.0), gp);
`;
  const FPARS = VARY + `
float aa(float d){ float w = max(fwidth(d), 1e-5); return clamp(0.5 - d/w, 0.0, 1.0); }
float vsn(vec3 p){ return sin(p.x*1.0 + 1.7*sin(p.y*1.1))*sin(p.y*0.9 + 1.3*sin(p.z*1.2))*sin(p.z*1.05 + 1.9*sin(p.x*0.8)); }
float vsWr(vec3 p, float t){ float k = t > 0.0 ? 1.0 : 0.0; float a = sin(p.y*52.0 + 2.6*sin(p.x*19.0 + p.z*15.0))*0.5 + 0.5*sin(p.x*38.0 - p.y*31.0 + 2.0*sin(p.z*23.0)); float e = exp(-pow((t-0.295)/0.07,2.0)) + 0.5*exp(-pow((t-0.06)/0.06,2.0)); float b = p.y < 0.9 ? 0.35 + exp(-pow((p.y-0.5)/0.08,2.0)) + exp(-pow((p.y-0.14)/0.10,2.0)) : 0.35 + 0.9*exp(-pow((p.y-1.02)/0.10,2.0)); return a*mix(b, 0.35 + e, k); }
`;
  const FCOL = `
vec3 cc = vsC; float vsEyeW = 0.0; vec3 R0 = vsR;
if (vsM.y > 0.6 && vsG.w < 1.5) {                                   // remera / buzo / campera
  float pt = vsF.x, tp = vsF.y, t = vsM.w; vec3 ac = vsAcc; float fr = step(0.0, R0.z);
  float yy = t > 0.02 ? 1.40 - t : R0.y;
  if (tp < 0.5 || tp > 2.5 ) {
    if (pt > 0.5 && pt < 1.5) { float s = abs(fract(yy*13.0) - 0.5); cc = mix(cc, ac, aa((0.17 - s)/13.0*-1.0 + 0.0)*0.0 + aa((s - 0.17)/13.0)); }
    else if (pt > 1.5 && pt < 2.5) cc = mix(cc, ac, aa(abs(yy - 1.27) - 0.045));
    else if (pt > 2.5 && pt < 3.5) { vec2 k = floor(vec2(R0.x*34.0 + 100.0, R0.y*34.0)); float ch = mod(k.x + k.y, 2.0); float b = fr*aa(abs(R0.y - 1.265) - 0.044)*aa(abs(R0.x) - 0.118)*step(t, -0.02); cc = mix(cc, mix(vec3(0.015), vec3(0.82), ch), b); }
    else if (pt > 3.5 && pt < 4.5) cc = mix(cc, ac, aa(-(t + 0.055 - 0.25*max(0.0, 1.40 - R0.y)*0.0)) * step(-0.5, t));
    else if (pt > 4.5 && pt < 5.5) { vec2 u = vec2(R0.x, R0.y - 1.265); float b = aa(length(u) - 0.052); vec3 k = mix(ac, cc, aa(abs(u.y + 0.012 + 0.010*sin(u.x*70.0)) - 0.006)); cc = mix(cc, k, b*fr*step(t, 0.0)); }
    else if (pt > 5.5 && pt < 6.5) cc = mix(cc, ac, aa(yy - 1.16));
  }
  if (tp > 0.5 && tp < 1.5) { float pk = fr*aa(abs(R0.x) - 0.105 + 0.28*max(0.0, R0.y - 1.03))*aa(abs(R0.y - 1.03) - 0.075)*step(t, -0.1); float ed = fr*step(t,-0.05)*aa(abs(abs(R0.x) - 0.105 + 0.28*max(0.0, R0.y - 1.03)) - 0.0022)*aa(abs(R0.y-1.03)-0.075); ed = max(ed, fr*step(t,-0.05)*aa(abs(R0.y - 1.105) - 0.0022)*aa(abs(R0.x) - 0.085)); cc *= 1.0 - 0.10*pk - 0.28*ed; float co = fr*aa(abs(abs(R0.x) - 0.028 - 0.004*sin(R0.y*40.0)) - 0.0028)*aa(abs(R0.y - 1.375) - 0.068); cc = mix(cc, vec3(0.75,0.72,0.66), co); }
  if (tp > 1.5 && tp < 2.5) { float wd = 0.030 + 0.12*max(0.0, R0.y - 1.02)*0.35; float op = fr*aa(abs(R0.x) - wd); float bd = fr*aa(abs(abs(R0.x) - wd - 0.006) - 0.006); cc = mix(cc, ac, op); cc *= 1.0 - 0.28*bd*(1.0-op) - 0.35*op*aa(abs(abs(R0.x) - wd + 0.004) - 0.004); float pk = fr*step(t,-0.05)*aa(abs(R0.x*0.35*sign(R0.x) - R0.y + 1.035) - 0.0025)*aa(abs(abs(R0.x) - 0.092) - 0.034); cc *= 1.0 - 0.4*pk; }
  if (t > 0.0 && tp < 0.5) cc *= 1.0 - 0.14*aa(abs(t - 0.155) - 0.0016); if (t < 0.0) cc *= 1.0 - 0.12*aa(abs(R0.y - (tp < 0.5 ? 0.885 : 0.925)) - 0.0018);
}
if (vsM.y > 0.2 && vsM.y < 0.6 && vsG.w < 2.5 && vsG.w > 1.5) {       // pantalón: costuras, bolsillos, cierre
  float X = abs(R0.x); float seam = aa(abs(R0.z + 0.004) - 0.0018)*step(0.11, X)*step(R0.y, 0.9); float pk = aa(abs(R0.y - 0.875 + 0.0 - (X - 0.10)*-0.6) - 0.0022)*step(0.0, R0.z)*step(0.075, X)*step(X, 0.165); cc *= 1.0 - 0.18*seam - 0.22*pk; cc *= 0.97 + 0.05*sin(R0.y*9.0 + X*14.0);
}
if (vsM.z > 0.5) { float st = 1.5*vsn(R0*vec3(170.0, 46.0, 90.0) + 2.0*vsn(R0*30.0)); if (vsF.w > 2.5 && vsF.w < 3.5) st = 1.3*vsn(R0*150.0); cc *= 1.0 + 0.09*st + 0.10*vsn(R0*60.0); }
if (vsM.x > 0.5) {
  vec3 p = R0; float X = abs(p.x), fz = vsS(0.015, 0.045, p.z), sx2 = vsF.z; float lum = dot(vsSkin, vec3(0.3,0.6,0.1)); float sd = vsG.x;
  cc *= 1.0 - 0.10*fz*exp(-pow(length(vec2(X - 0.031, (p.y - 0.004)*1.5))/0.021, 2.0));
  cc = mix(cc, cc*vec3(1.10,0.80,0.74), 0.38*fz*exp(-pow(length(vec2(X - 0.042, p.y + 0.027))/0.021, 2.0)));
  cc = mix(cc, cc*vec3(1.06,0.84,0.80), 0.4*fz*exp(-pow(length(vec2(p.x, p.y + 0.034))/0.013, 2.0)));
  // barba
  if (vsG.z > 0.5) { float bd = vsS(-0.034, -0.054, p.y - 0.95*max(0.0, X - 0.036))*vsS(-0.045, 0.015, p.z); float ms = exp(-pow((p.y + 0.0545)/0.0055, 2.0)) * vsS(0.034, 0.024, X)*fz; float um = fz*vsS(0.012,0.02,length(vec2(X*0.9, (p.y+0.069)*1.6))); bd = max(bd*um, ms); cc = mix(cc, vsHair*(0.9 + 0.25*vsn(p*260.0)), clamp(bd,0.0,1.0)*(vsG.z > 1.5 ? 0.85 : 0.36)); }
  // boca
  { float smi = 0.004 + 0.004*fract(sd*7.3); vec2 m = vec2(X, p.y + 0.0700 - smi*pow(X/0.022, 2.0) + smi*0.45); float hw = 0.0235; float k = clamp(1.0 - pow(m.x/hw, 2.0), 0.0, 1.0); float op = vsG.y; float o = op*0.0062*k;
    float up = 0.0062*k*(1.0 - 0.22*exp(-pow(m.x/0.0035, 2.0))), lo = 0.0078*pow(k, 0.8) + o; float lips = fz*aa(max(m.y - up, -m.y - lo))*step(m.x, hw); vec3 lc = mix(cc*vec3(0.80,0.58,0.56), vec3(0.50,0.16,0.15)*(0.45 + 0.75*lum), sx2 > 0.5 ? 0.55 : 0.25); cc = mix(cc, lc, lips*0.9);
    if (op > 0.5) { float mo = fz*aa(max(m.y - 0.0012*k, -m.y - o - 0.001))*step(m.x, hw*0.88); vec3 ic = mix(vec3(0.10,0.02,0.02), vec3(0.78,0.75,0.70), aa(-(m.y + o*0.62))); cc = mix(cc, ic, mo); }
    else cc = mix(cc, cc*0.36, fz*aa(abs(m.y) - 0.0009 - 0.0004*k)*step(m.x, hw)); }
  cc = mix(cc, cc*0.30, 0.8*fz*aa(length(vec2((X - 0.0078)*0.8, p.y + 0.0445)) - 0.0031)*step(0.07, p.z));
  // ojos
  { vec2 e = vec2((X - 0.0315)/0.0158, p.y - 0.0005 - 0.07*(X - 0.0315)); float k = 1.0 - e.x*e.x; float ul = 0.0078*k, ll = 0.0060*k; float in_ = fz*aa(max(e.y - ul, -e.y - ll))*step(abs(e.x), 1.0);
    vec2 g = vec2(p.x - sign(p.x)*0.0312 - (fract(sd*3.7) - 0.5)*0.004, p.y - 0.0012); float r = length(g); vec3 ir = fract(sd*11.0) > 0.78 && lum > 0.34 ? (fract(sd*23.0) > 0.5 ? vec3(0.10,0.22,0.30) : vec3(0.13,0.21,0.10)) : mix(vec3(0.085,0.038,0.016), vec3(0.028,0.013,0.008), clamp(1.2 - lum*2.0, 0.0, 1.0)); ir *= 0.75 + 0.7*vsS(0.0025, 0.0055, r);
    vec3 ey = vec3(0.74,0.72,0.69)*(0.66 + 0.34*vsS(ul, ul - 0.006, e.y)); ey = mix(ey, ir, aa(r - 0.0066)); ey = mix(ey, vec3(0.006), aa(r - 0.0030)); ey += vec3(0.75)*aa(length(g - vec2(0.0022, 0.0026)) - 0.0011); cc = mix(cc, ey, in_); vsEyeW = in_;
    float lid = fz*aa(abs(e.y - ul - 0.0006) - (0.0009 + (sx2 > 0.5 ? 0.0010 : 0.0003)*vsS(-0.8, 0.9, e.x)))*step(abs(e.x), 1.07); cc = mix(cc, vec3(0.018,0.011,0.009), lid*0.92); float cr = fz*aa(abs(e.y - ul - 0.0048) - 0.0007)*step(abs(e.x), 0.95); cc *= 1.0 - 0.26*cr; cc = mix(cc, cc*0.62, 0.7*fz*aa(abs(e.y + ll + 0.0002) - 0.0006)*step(abs(e.x), 0.95)); }
  // cejas
  { float u = clamp((X - 0.0135)/0.036, 0.0, 1.0); float yc = 0.0225 + 0.0055*sin(u*2.5) - 0.0035*u + 0.002*(fract(sd*5.1) - 0.5); float th = (sx2 > 0.5 ? 0.0026 : 0.0038)*(1.0 - 0.72*u*u); float b = fz*aa(abs(p.y - yc) - th)*step(0.0135, X)*step(X, 0.0495); cc = mix(cc, vsHair*0.72 + vsSkin*0.06, b*0.86); }
  // línea del pelo difuminada
  if (vsF.w < 8.5) { float hy = 0.077 - 1.05*max(0.0, X - 0.036) + 0.003*sin(p.x*190.0); float h = vsS(-0.007, 0.009, p.y - hy); h = max(h, vsS(0.012, -0.012, p.z - 0.028)*vsS(-0.040, -0.012, p.y - 0.3*max(0.0, -p.z-0.02)*-1.0)*vsS(0.052, 0.064, X)); h = max(h, vsS(-0.012,-0.03,p.z)*vsS(-0.065,-0.045,p.y)); cc = mix(cc, vsHair*(0.95 + 0.15*vsn(p*170.0)), h*(vsF.w > 6.5 && vsF.w < 7.5 ? 0.9 : 0.97)); }
  cc *= 1.0 - 0.22*vsS(-0.085, -0.118, p.y)*vsS(0.06, 0.02, p.z);
  // lentes de sol
  if (vsG.z < -0.5) {}
}
if (vsG.w < 1.5 && vsM.y < 0.2 && R0.y > 1.5 && abs(R0.x) < 0.07) cc *= 1.0 - 0.24*vsS(1.53, 1.60, R0.y);
#ifdef VS_FAR
if (vsG.w < 1.5) { float sk = vsM.w > 0.0 ? aa((vsF.y < 0.5 ? 0.17 : 0.54) - vsM.w) : aa(1.482 - R0.y); cc = mix(cc, vsSkin, sk); }
else if (vsG.w < 2.5 && vsM.y > 0.2 && vsG.z > 1.5) { cc = mix(cc, vsSkin, aa(R0.y - (vsG.z < 2.5 ? 0.54 : 0.60))); cc = mix(cc, vec3(0.7), aa(R0.y - 0.14)); }
#endif
diffuseColor.rgb = cc;
`;
  const FNORM = `
#ifdef VS_HI
{ float m = vsM.y > 0.25 ? min(vsM.y*1.3, 1.0) : 0.0; float m2 = vsM.z; if (m + m2 > 0.05) { float h = m*vsWr(vsR, vsM.w)*0.0021 + m2*vsn(vsR*vec3(150.0, 42.0, 80.0))*0.0009; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); vec3 gr = sign(det)*(dFdx(h)*r1 + dFdy(h)*r2); vec3 nn = normalize(abs(det)*normal - gr); normal = normalize(mix(normal, nn, 0.75*vsS(0.012, 0.002, fwidth(vsR.y)))); } }
#endif
`;
  let matId = 0;
  function mkMat(tV, tD, tC, hi, far) {
    const m = new T.MeshLambertMaterial(); const key = 'vscrowd2' + (hi ? 'h' : far ? 'f' : 'l') + (matId++); m.customProgramCacheKey = () => key;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.tV = { value: tV }; sh.uniforms.tD = { value: tD }; sh.uniforms.tC = { value: tC };
      sh.vertexShader = (far ? '#define VS_FAR\n' : '') + sh.vertexShader.replace('#include <common>', '#include <common>\n' + SSF + VPARS).replace('#include <beginnormal_vertex>', VMAIN).replace('#include <begin_vertex>', 'vec3 transformed = vsP;');
      sh.fragmentShader = (far ? '#define VS_FAR\n' : '') + (hi ? '#define VS_HI\n' : '') + sh.fragmentShader.replace('#include <common>', '#include <common>\n' + SSF + FPARS).replace('#include <color_fragment>', FCOL).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FNORM);
    };
    return m;
  }

  // ------------------------------------------------------------ apariencia
  // ropa de noche (EFX Night Run): negro, cuero, látex, brillos, fucsia y violeta, algo de blanco y rojo
  const SHIRTS = ['#0e0e12', '#16161c', '#1c1420', '#ff2bd6', '#7b2cff', '#c01a4a', '#e8e4ee', '#2a1a3a', '#b8b4c8', '#5a1a6a', '#0e0e12', '#3a0a1a', '#ff5fb8', '#1a1a24', '#d4af37', '#2ee6ff', '#101018', '#8a1a8a'];
  const PANTS = ['#0c0c10', '#141418', '#1a1420', '#2a1a2a', '#0c0c10', '#3a0a14', '#22222a', '#101016', '#4a1a5a', '#1c1c24'];
  const HAIRS = ['#1c1511', '#2b1d14', '#3b2819', '#573821', '#86623a', '#b0905a', '#9c9a96', '#14100e', '#4a2c1c'];
  const SKINS = ['#eebf9d', '#e0ae88', '#d09a73', '#bf8159', '#a2683f', '#85552f', '#6a4228', '#553420'];
  const SHOES = ['#0a0a0c', '#141416', '#ff2bd6', '#c8c4d4', '#3a0a14', '#0a0a0c', '#7b2cff', '#1a1a1e'];
  const INNERS = ['#0e0e12', '#ff2bd6', '#e8e4ee', '#7b2cff', '#c01a4a', '#16161c', '#ffd1f3', '#2a1a3a'];
  const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
  const lumOf = (c) => c.r * 0.3 + c.g * 0.6 + c.b * 0.1;

  function bannerBearers(o) {
    const out = [], rot = o.rot || 0, cr = cos(rot), sr = sin(rot), bw = o.bw || 5, off = o.offset == null ? 0.56 : o.offset;
    const W = (lx, lz) => [o.x + lx * cr + lz * sr, o.z - lx * sr + lz * cr];
    for (const sb of [-1, 1]) { const [px, pz] = W(sb * bw / 2, 0), [x, z] = W(sb * (bw / 2 + off), -0.22), yaw = rot - sb * 0.1, dx = px - x, dz = pz - z, c = cos(yaw), s = sin(yaw); out.push({ x, z, yaw, ph: sb > 0 ? 1.3 : 3.1, sc: 1, kind: 3, pole: { x: dx * c - dz * s, z: dx * s + dz * c, y: 1.40 + (sb > 0 ? 0 : 0.05) } }); }
    return out;
  }
  const geoCache = {};

  function create(opt) {
    opt = opt || {}; const low = !!opt.low, group = new T.Group(); group.name = 'VS_Crowd';
    let all = (opt.people || []).slice(); const maxP = low ? 130 : 4000;
    if (all.length > maxP) { const keep = all.filter(p => p.kind === 3), rest = all.filter(p => p.kind !== 3), m = maxP - keep.length, tmp = []; for (let i = 0; i < m; i++) tmp.push(rest[Math.floor(i * rest.length / m)]); all = tmp.concat(keep); }
    const people = all, N = people.length, gy = typeof opt.groundY === 'function' ? opt.groundY : null, owned = [], own = (x) => { owned.push(x); return x; };
    const t00 = performance.now(), gN = own(assemble(QS[low ? '1' : '2'])), gF = own(assemble(QS[low ? '-1' : '0'])); own(gN.userData.tex); own(gF.userData.tex); const buildMs = performance.now() - t00;
    const H = max(1, N), DD = new Float32Array(ND * H * 4), CD = new Float32Array(NC * H * 4);
    const tD = own(new T.DataTexture(DD, ND, H, T.RGBAFormat, T.FloatType)), tC = own(new T.DataTexture(CD, NC, H, T.RGBAFormat, T.FloatType));
    const mN = own(mkMat(gN.userData.tex, tD, tC, !low)), mF = own(mkMat(gF.userData.tex, tD, tC, false, true));
    const nearTris = gN.userData.tris, farTris = gF.userData.tris, holders = []; people.forEach((p, i) => { if (p.kind === 1) holders.push(i); });
    const budget = (low ? 36000 : 140000) - holders.length * 34 - 200; let K = Math.floor((budget - N * farTris) / max(1, nearTris - farTris)); K = min(clamp(K, low ? 8 : 6, low ? 9 : 24), N);
    const inst = (g, n) => { const a = new T.InstancedBufferAttribute(new Float32Array(max(1, n)), 1); a.setUsage(T.DynamicDrawUsage); g.setAttribute('iP', a); return a; };
    const aN = inst(gN, K), aF = inst(gF, N), meshN = new T.Mesh(gN, mN), meshF = new T.Mesh(gF, mF); [meshN, meshF].forEach(m => { m.frustumCulled = false; group.add(m); });
    // carteles
    const hm = []; let mSF = null, mSB = null, mST = null; const signIdx = new Int16Array(N).fill(-1); holders.forEach((pi, k) => { signIdx[pi] = k; });
    const SW = 0.5, SH = 0.44, BT = 0.010;
    if (holders.length) {
      const box = own(new T.BoxGeometry(SW * 2, SH, BT)); box.translate(0, SH / 2, -BT / 2 - 0.0006); const stick = own(new T.CylinderGeometry(STICK_R, STICK_R, 1.3, 8, 1)); stick.translate(0, 0.4 - 0.65, -BT - STICK_R - 0.001);
      const mk = (g, m) => { const x = new T.InstancedMesh(g, m, holders.length); x.frustumCulled = false; x.instanceMatrix.setUsage(T.DynamicDrawUsage); group.add(x); hm.push(x); return x; };
      mSB = mk(box, own(new T.MeshLambertMaterial({ color: '#b08d5c' }))); mST = mk(stick, own(new T.MeshLambertMaterial({ color: '#9a7242' })));
      if (opt.signMaterial) { const sg = own(new T.BufferGeometry()), uv = opt.signUV || [[0, 0], [1, 0], [1, 1], [0, 1]], w = SW, h = SH; sg.setAttribute('position', new T.BufferAttribute(new Float32Array([-w, h, 0.0006, w, h, 0.0006, -w, 0, 0.0006, w, 0, 0.0006]), 3)); sg.setAttribute('normal', new T.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3)); sg.setAttribute('color', new T.BufferAttribute(new Float32Array(12).fill(1), 3)); sg.setAttribute('uv', new T.BufferAttribute(new Float32Array([uv[3][0], uv[3][1], uv[2][0], uv[2][1], uv[0][0], uv[0][1], uv[1][0], uv[1][1]]), 2)); sg.setIndex([0, 2, 1, 1, 2, 3]); mSF = mk(sg, opt.signMaterial); }
    }
    // ---------- cada persona
    const Pp = people.map((p, i) => {
      const r = rng(((opt.seed | 0) * 7919 + i * 104729 + 17) >>> 0), woman = p.woman != null ? p.woman : r() < 0.48 ? 1 : 0, kind = p.kind || 0, o = { i, woman, near: -1, sp: lerp(0.82, 1.2, r()), rr: r(), rr2: r(), rr3: r(), ws: r() < 0.5 ? -1 : 1, hm: woman ? lerp(0.90, 0.99, r()) : lerp(0.96, 1.05, r()), baseY: gy ? gy(p.x, p.z) : 0 };
      const hp = woman ? [1, 1, 2, 5, 8, 3, 8, 1, 5, 7] : [0, 0, 6, 4, 7, 3, 0, 6, 4, 2]; o.hair = p.hair != null ? p.hair : hp[Math.floor(r() * hp.length)];
      o.top = p.top != null ? p.top : [0, 0, 0, 1, 1, 2, 2, 3][Math.floor(r() * 8)]; const lg = p.leg != null ? p.leg : woman ? [0, 0, 1, 2, 3, 3][Math.floor(r() * 6)] : [0, 0, 1, 1, 2][Math.floor(r() * 5)];
      let act = p.act != null ? p.act : kind === 3 ? 6 : kind === 1 ? (r() < 0.5 ? 4 : 5) : kind === 2 ? 3 : (() => { const u = r(); return u < 0.45 ? 0 : u < 0.63 ? 1 : u < 0.86 ? 2 : 7; })(); o.act = act; o.fist = r() < 0.4; o.pn = p.pole || null;
      const stance = act === 3 ? 3 : act === 6 ? 0 : 1 + Math.floor(r() * 2); o.stance = stance;
      const skI = Math.floor(r() * SKINS.length), skin = new T.Color(p.skin != null ? SKINS[p.skin] : SKINS[skI]), sI = p.skin != null ? p.skin : skI, hairc = new T.Color(sI > 4 ? pick(r, [HAIRS[0], HAIRS[1], HAIRS[7]]) : pick(r, HAIRS)), shirt = new T.Color(p.bouncer ? '#0a0a0c' : pick(r, SHIRTS)), pants = new T.Color(p.bouncer ? '#0c0c0e' : pick(r, PANTS)), shoe = new T.Color(p.bouncer ? '#050505' : pick(r, SHOES)); if (abs(lumOf(shirt) - lumOf(pants)) < 0.04) pants.multiplyScalar(0.55); let inner = new T.Color(pick(r, INNERS)); if (abs(lumOf(inner) - lumOf(shirt)) < 0.12) inner = new T.Color(lumOf(shirt) > 0.3 ? '#2e3a55' : '#e9e2d2');
      const pat = p.pat != null ? p.pat : [0, 1, 2, 4, 4, 5, 6, 0, 1, 5][Math.floor(r() * 10)], mouth = r() < (act === 3 || act === 2 ? 0.75 : 0.35) ? 1 : 0, beard = !woman && r() < 0.42 ? (r() < 0.5 ? 1 : 2) : 0, face = woman + 2 * Math.floor(r() * 2), phone = act === 1 ? 1 : 0, girth = lerp(-0.004, woman ? 0.007 : 0.011, r());
      const ps = o.ws > 0 ? 1 : 0; let hl = 0, hr = 0; const W = (s, h) => { if (s > 0) hl = h; else hr = h; };
      if (act === 0 || act === 7) { W(o.ws, 1); W(-o.ws, 0); if (act === 7) W(o.ws, 0); } else if (act === 1) { W(o.ws, 5); } else if (act === 2) { hl = hr = 4; } else if (act === 3) { hl = hr = o.fist ? 6 : 1; } else if (act === 4) { hl = hr = 3; } else if (act === 5) { hl = hr = 2; } else if (act === 6) { const s = o.pn && o.pn.x < 0 ? -1 : 1; W(s, 7); W(-s, 1); }
      if (o.act === 0 && o.rr > 0.75) W(-o.ws, 6);
      const b = i * NC * 4, st = (c, col, w) => { CD[b + c * 4] = col.r; CD[b + c * 4 + 1] = col.g; CD[b + c * 4 + 2] = col.b; CD[b + c * 4 + 3] = w; };
      st(0, shirt, woman); st(1, pants, woman + 2 * lg + 8 * stance); st(2, skin, o.hair); st(3, hairc, o.top); st(4, shoe, pat); CD.set([hl, hr, (lg === 3 ? 1 : 0) + phone * 2 + ps * 4 + mouth * 8 + face * 16 + beard * 64, girth], b + 20); st(6, inner, r());
      o.sx = SXS[woman]; o.hs = woman ? 0.9 : 1; return o;
    });
    tC.needsUpdate = true;
    // ---------- cerca / lejos con histéresis
    const ord = people.map((_, i) => i), d2 = new Float32Array(N); let fx = 0, fz = 0, dirty = true, lodT = 0, nN = 0, nF = 0; const HYS = 0.8;
    function updateLOD() { for (let i = 0; i < N; i++) { const p = people[i], d = hypot(p.x - fx, p.z - fz); d2[i] = d - (Pp[i].near >= 0 ? HYS : 0); } ord.sort((a, b) => d2[a] - d2[b]); nN = nF = 0; for (let k = 0; k < N; k++) { const i = ord[k]; if (k < K) { Pp[i].near = nN; aN.array[nN++] = i; } else { Pp[i].near = -1; aF.array[nF++] = i; } } aN.needsUpdate = aF.needsUpdate = true; gN.instanceCount = nN; gF.instanceCount = nF; dirty = false; }

    // ---------- pose (todo en espacio local de la persona, sin escala)
    const mkH = () => ({ W: [0, 0, 0], fd: [0, -1, 0], pn: [-1, 0, 0], pl: [0, 0, -1] }), HL = mkH(), HR = mkH(), sg = { has: 0, x: 0, y: 0, z: 0, roll: 0, pitch: 0 }, WLs = new Float32Array(N * 6);
    const qc = [0, 0, 0, 1], qh = [0, 0, 0, 1], qu = [0, 0, 0, 1], qf = [0, 0, 0, 1], qa = [0, 0, 0, 1], qt = [0, 0, 0, 1], v1 = [0, 0, 0], v2 = [0, 0, 0], v3 = [0, 0, 0], S = [0, 0, 0];
    const qEul = (o, x, y, z) => { const cx = cos(x / 2), sx = sin(x / 2), cy = cos(y / 2), sy = sin(y / 2), cz = cos(z / 2), sz = sin(z / 2); o[0] = sx * cy * cz + cx * sy * sz; o[1] = cx * sy * cz - sx * cy * sz; o[2] = cx * cy * sz - sx * sy * cz; o[3] = cx * cy * cz + sx * sy * sz; };
    const qRot = (q, v, o) => { const x = v[0], y = v[1], z = v[2], tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x); o[0] = x + q[3] * tx + q[1] * tz - q[2] * ty; o[1] = y + q[3] * ty + q[2] * tx - q[0] * tz; o[2] = z + q[3] * tz + q[0] * ty - q[1] * tx; };
    const qMul = (a, b, o) => { const x = a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], y = a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], z = a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], w = a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]; o[0] = x; o[1] = y; o[2] = z; o[3] = w; };
    const qArc = (a, b, o) => { const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; let x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0], w = 1 + d; if (w < 1e-4) { x = 0; y = 0; z = 1; w = 0; } const l = 1 / sqrt(x * x + y * y + z * z + w * w); o[0] = x * l; o[1] = y * l; o[2] = z * l; o[3] = w * l; };
    const set = (h, x, y, z, fx, fy, fz, px, py, pz, lx, ly, lz) => { h.W[0] = x; h.W[1] = y; h.W[2] = z; const l = 1 / (hypot(fx, fy, fz) || 1); h.fd[0] = fx * l; h.fd[1] = fy * l; h.fd[2] = fz * l; h.pn[0] = px; h.pn[1] = py; h.pn[2] = pz; h.pl[0] = lx; h.pl[1] = ly; h.pl[2] = lz; };
    const hang = (h, s, P, t) => set(h, s * (P.sx + 0.105), 0.878 + 0.004 * sin(t * 1.1 + s), 0.045 + 0.012 * sin(t * 0.8 + s), s * 0.02, -1, 0.16, -s, 0, 0.22, s * 0.35, 0, -1);
    function grip(h, s, P, x, y, z, ux, uz, rad) { const l = hypot(ux, uz) || 1; ux /= l; uz /= l; let fX = -uz, fZ = ux; if ((-fZ * ux + fX * uz) * 1 * (s < 0 ? -1 : 1) < 0) { } const thumbY = (fX * uz - fZ * ux) * -1; // (Y×Z).y con Y=-fd, Z=u
      const ty = (-fZ) * ux - (-fX) * uz; if (ty * s < 0) { fX = -fX; fZ = -fZ; } const g = GRIP_AX(rad), d = -g[0] * P.hs, e = g[1] * P.hs + rad * (1 - P.hs); set(h, x - fX * d - ux * e, y, z - fZ * d - uz * e, fX, 0, fZ, ux, 0, uz, s * 0.6, -0.8, -0.35); }
    const mixH = (h, x, y, z, fX, fY, fZ, pX, pY, pZ, k) => { h.W[0] = lerp(h.W[0], x, k); h.W[1] = lerp(h.W[1], y, k); h.W[2] = lerp(h.W[2], z, k); let a = lerp(h.fd[0], fX, k), b = lerp(h.fd[1], fY, k), c = lerp(h.fd[2], fZ, k), l = 1 / (hypot(a, b, c) || 1); h.fd[0] = a * l; h.fd[1] = b * l; h.fd[2] = c * l; h.pn[0] = lerp(h.pn[0], pX, k); h.pn[1] = lerp(h.pn[1], pY, k); h.pn[2] = lerp(h.pn[2], pZ, k); };
    function pose(P, t, c, sc) {
      P.hop = c > 0.5 ? max(0, sin(t * (3.2 + c * 2))) * 0.09 * (c - 0.45) : 0; let lean = sin(t * 1.1) * 0.018, hy = sin(t * 0.5) * 0.3, nod = 0.02 * sin(t * 0.9), tilt = 0, twist = sin(t * 0.7) * 0.05, bow = 0.0; sg.has = 0;
      if (P.stance === 1) { lean += 0.035; tilt = -0.05; } else if (P.stance === 2) { lean -= 0.035; tilt = 0.05; }
      switch (P.act) {
        case 0: case 7: { const s = P.ws, h = s > 0 ? HL : HR, o = s > 0 ? HR : HL, up = P.act === 7 ? 0 : ss(0.12, 0.62, clamp(0.66 + 0.6 * sin(t * 0.55) + c * 0.6, 0, 1)), os = sin(t * (3.4 + 2.4 * c)); hang(h, s, P, t); hang(o, -s, P, t); mixH(h, s * (P.sx + 0.16 * (1 - 0.6 * P.rr3)) + os * 0.07, 1.80 + 0.05 * P.rr3, 0.12, os * 0.4 + s * 0.06, 1, 0.1, 0, 0.1, 1, up); if (up > 0) { h.pl[0] = s; h.pl[1] = -0.5; h.pl[2] = -0.25; if (up > 0.02 && up < 0.98) { h.W[0] += s * 0.17 * sin(up * PI); h.W[2] += 0.1 * sin(up * PI); } }
          if (P.act === 0 && P.rr > 0.75) { const b = 0.5 + 0.5 * sin(t * 2.1); set(o, -s * (P.sx + 0.10), 1.22 + 0.07 * b, 0.24, s * 0.15, 0.9, 0.35, s, 0, 0.25, -s * 0.6, -0.8, -0.3); } break; }
        case 1: { const s = P.ws, h = s > 0 ? HL : HR, o = s > 0 ? HR : HL; set(h, s * 0.185, 1.425 + 0.006 * sin(t * 0.8), 0.345, -s * 0.60, 0.78, 0.0, 0, 0.0, -1, s * 0.75, -0.75, -0.1); hang(o, -s, P, t); if (P.rr > 0.5) { set(o, -s * 0.16, 1.16, 0.15, s * 0.95, 0.22, 0.12, 0, 0.1, -1, -s * 0.8, -0.5, -0.4); } hy = 0.06 * sin(t * 0.4); nod = 0.03; break; }
        case 2: { const ph = Math.pow(max(0, sin(t * (3.4 + 2 * c))), 2), gap = 0.0165 + 0.12 * ph; for (let q = 0; q < 2; q++) { const s = q ? -1 : 1, h = q ? HR : HL; set(h, s * gap * 1, 1.21 + (q ? -0.012 : 0), 0.30, s * 0.0, 0.80, 0.60, -s, 0.0, 0.0, s * 0.8, -0.75, -0.25); if (P.rr2 > 0.5) { h.W[1] += 0.06; } } break; }
        case 3: { const sj = sin(t * 5.5); P.hop = max(0, sj) * (0.1 + 0.26 * (0.3 + c)); lean = sin(t * 2.1) * 0.04; for (let q = 0; q < 2; q++) { const s = q ? -1 : 1, h = q ? HR : HL, pm = sin(t * 5.5 + s * 0.6); set(h, s * (P.sx + 0.11 + 0.03 * pm), 1.87 + 0.05 * pm, 0.06, s * 0.14, 1, 0.12, -s * 0.15, 0, 1, s, -0.35, -0.1); } nod = -0.1 - 0.06 * sj; break; }
        case 4: { const roll = sin(t * 1.5) * 0.04 * (1 + c * 0.5), yb = 1.892 + sin(t * 1.6) * 0.014 * (1 + c), zb = 0.10; lean = 0; twist = 0; sg.has = 1; sg.x = 0; sg.y = yb; sg.z = zb; sg.roll = roll; sg.pitch = -0.05; const isc = 1 / sc, cr = cos(roll), sr = sin(roll), zt = -(BT + 0.0006) * isc - (PALM_Z + 0.0035) * P.hs; for (let q = 0; q < 2; q++) { const s = q ? -1 : 1, h = q ? HR : HL, lx = s * 0.275, ly = -0.071 * P.hs; set(h, lx * cr - ly * sr, yb + lx * sr + ly * cr, zb + zt + 0.003, -sr, cr, -0.05, 0, 0.05, 1, s * 0.95, -0.4, 0.15); } nod = -0.02; break; }
        case 5: { const roll = sin(t * 1.5) * 0.045 * (1 + c * 0.5), xs = (P.rr2 < 0.5 ? -1 : 1) * 0.05, zb = 0.33, yb = 1.86 + sin(t * 1.6) * 0.02; lean = 0; twist = 0; sg.has = 1; sg.x = xs; sg.y = yb; sg.z = zb; sg.roll = roll; sg.pitch = 0; const isc = 1 / sc, zs = zb - (BT + STICK_R + 0.001) * isc, a = 1.36, b = 1.235, X = (y) => xs - (y - yb) * Math.tan(roll); const hi = P.ws > 0 ? HL : HR, lo = P.ws > 0 ? HR : HL; grip(hi, P.ws, P, X(a), a, zs, -P.ws, 0, STICK_R * isc); grip(lo, -P.ws, P, X(b), b, zs, P.ws, 0, STICK_R * isc); break; }
        case 6: { const pl = P.pn || { x: 0.6, y: 1.4, z: 0.2 }, isc = 1 / sc, s = pl.x < 0 ? -1 : 1, h = s > 0 ? HL : HR, o = s > 0 ? HR : HL, os = sin(t * (3.2 + 2 * c)); grip(h, s, P, pl.x * isc, pl.y, pl.z * isc, 0, 1, POLE_R * isc); set(o, -s * (P.sx + 0.15) + os * 0.06, 1.78, 0.12, os * 0.4 - s * 0.05, 1, 0.1, 0, 0.1, 1, -s, -0.5, -0.25); lean = 0; twist = 0; break; }
      }
      qEul(qc, bow, twist, lean); qEul(qt, nod, hy, tilt - lean); qMul(qc, qt, qh);
    }
    function arm(h, s, P, b, kU, kF, kH, kS, wi) {
      // hombro: sube y entra al levantar el brazo
      v1[0] = s * P.sx; v1[1] = SY - 0.98; v1[2] = SZ; qRot(qc, v1, S); S[1] += 0.98; let dx = h.W[0] - S[0], dy = h.W[1] - S[1], dz = h.W[2] - S[2], l = hypot(dx, dy, dz) || 1; const el = ss(-0.25, 0.95, dy / l), fo = ss(0.2, 0.9, dz / l); S[1] += 0.048 * el; S[0] -= s * (0.030 * el + 0.012 * fo); S[2] += 0.02 * fo;
      dx = h.W[0] - S[0]; dy = h.W[1] - S[1]; dz = h.W[2] - S[2]; l = hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; const L = clamp(l, 0.07, (L1 + L2) * 0.997), ca = clamp((L1 * L1 + L * L - L2 * L2) / (2 * L1 * L), -1, 1), sa = sqrt(1 - ca * ca); let px = h.pl[0], py = h.pl[1], pz = h.pl[2], d = px * dx + py * dy + pz * dz; px -= d * dx; py -= d * dy; pz -= d * dz; let pl = hypot(px, py, pz); if (pl < 1e-4) { px = 0; py = 0; pz = -1; pl = 1; } px /= pl; py /= pl; pz /= pl;
      v1[0] = dx * ca + px * sa; v1[1] = dy * ca + py * sa; v1[2] = dz * ca + pz * sa; const ex = S[0] + v1[0] * L1, ey = S[1] + v1[1] * L1, ez = S[2] + v1[2] * L1, wx = S[0] + dx * L, wy = S[1] + dy * L, wz = S[2] + dz * L; v2[0] = (wx - ex) / L2; v2[1] = (wy - ey) / L2; v2[2] = (wz - ez) / L2; const vl = 1 / (hypot(v2[0], v2[1], v2[2]) || 1); v2[0] *= vl; v2[1] *= vl; v2[2] *= vl;
      // brazo: arco más corto desde el reposo (en el marco del pecho), antebrazo y mano
      v3[0] = s * AX; v3[1] = AY; v3[2] = 0; qRot(qc, v3, v3); qArc(v3, v1, qt); qMul(qt, qc, qu); qArc(v1, v2, qt); qMul(qt, qu, qf);
      // mano: Y=-fd, Z=pn, X=Y×Z; reposo Y0=(-sAX,-AY,0) Z0=+z
      const f = h.fd; let nx = h.pn[0], ny = h.pn[1], nz = h.pn[2], nd = nx * f[0] + ny * f[1] + nz * f[2]; nx -= nd * f[0]; ny -= nd * f[1]; nz -= nd * f[2]; let nl = hypot(nx, ny, nz); if (nl < 1e-4) { nx = 0; ny = 0; nz = 1; nl = 1; } nx /= nl; ny /= nl; nz /= nl; v3[0] = s * AX; v3[1] = AY; v3[2] = 0; qArc(v3, f, qt); v1[0] = 0; v1[1] = 0; v1[2] = 1; qRot(qt, v1, v1); let cs = v1[0] * nx + v1[1] * ny + v1[2] * nz, sn = (v1[1] * nz - v1[2] * ny) * f[0] + (v1[2] * nx - v1[0] * nz) * f[1] + (v1[0] * ny - v1[1] * nx) * f[2], an = Math.atan2(sn, cs), sh = sin(an / 2); qa[0] = f[0] * sh; qa[1] = f[1] * sh; qa[2] = f[2] * sh; qa[3] = cos(an / 2); qMul(qa, qt, qa);
      // mitad del giro de la mano pasa al antebrazo
      v3[0] = s * AX; v3[1] = AY; v3[2] = 0; qt[0] = -qf[0]; qt[1] = -qf[1]; qt[2] = -qf[2]; qt[3] = qf[3]; qMul(qt, qa, qt); let tw = 2 * Math.atan2(qt[0] * v3[0] + qt[1] * v3[1], qt[3]); if (tw > PI) tw -= TAU; if (tw < -PI) tw += TAU; sh = sin(tw * 0.3); qt[0] = v3[0] * sh; qt[1] = v3[1] * sh; qt[2] = 0; qt[3] = cos(tw * 0.3); qMul(qf, qt, qf);
      DD[b + kU] = qu[0]; DD[b + kU + 1] = qu[1]; DD[b + kU + 2] = qu[2]; DD[b + kU + 3] = qu[3]; DD[b + kF] = qf[0]; DD[b + kF + 1] = qf[1]; DD[b + kF + 2] = qf[2]; DD[b + kF + 3] = qf[3]; DD[b + kH] = qa[0]; DD[b + kH + 1] = qa[1]; DD[b + kH + 2] = qa[2]; DD[b + kH + 3] = qa[3]; DD[b + kS] = S[0]; DD[b + kS + 1] = S[1]; DD[b + kS + 2] = S[2]; WLs[wi] = wx; WLs[wi + 1] = wy; WLs[wi + 2] = wz; P.err = max(P.err || 0, abs(l - L));
    }
    const Mw = new T.Matrix4(), Ms = new T.Matrix4(), Ev = new T.Euler(), Qv = new T.Quaternion(), Pv = new T.Vector3(), Sv = new T.Vector3(), ZERO = new T.Matrix4().makeScale(0, 0, 0);
    let ema = 0, first = true, fr = 0; const stats = { draws: 2 + hm.length, tris: 0, near: 0, far: N, people: N, ms: 0, nearTrisPerPerson: nearTris, farTrisPerPerson: farTris, K, buildMs, nearInfo: gN.userData.info, farInfo: gF.userData.info };
    function step(dt, time, cheer) {
      const t0 = performance.now(); cheer = cheer || 0; lodT -= dt || 0; if (dirty || lodT <= 0) { updateLOD(); lodT = 0.25; } fr++; const full = first || !dt;
      for (let i = 0; i < N; i++) {
        const P = Pp[i]; if (!full && P.near < 0 && ((i + fr) & 1)) continue; const p = people[i], sc = (p.sc || 1) * GSC * P.hm, t = time * P.sp + (p.ph || 0), b = i * ND * 4; P.sc = sc; P.err = 0;
        pose(P, t, cheer, sc); DD[b] = p.x; DD[b + 1] = P.baseY + P.hop; DD[b + 2] = p.z; DD[b + 3] = p.yaw || 0; for (let q = 0; q < 4; q++) { DD[b + 4 + q] = qc[q]; DD[b + 8 + q] = qh[q]; }
        arm(HL, 1, P, b, 12, 20, 28, 36, i * 6 + 3); arm(HR, -1, P, b, 16, 24, 32, 40, i * 6); DD[b + 39] = sc;
        const si = signIdx[i]; if (si >= 0) { if (sg.has) { Ev.set(0, p.yaw || 0, 0, 'YXZ'); Qv.setFromEuler(Ev); Mw.compose(Pv.set(p.x, P.baseY + P.hop, p.z), Qv, Sv.setScalar(sc)); Ev.set(sg.pitch, 0, sg.roll, 'ZXY'); Qv.setFromEuler(Ev); Ms.compose(Pv.set(sg.x, sg.y, sg.z), Qv, Sv.setScalar(1 / sc)); Mw.multiply(Ms); mSB.setMatrixAt(si, Mw); if (mSF) mSF.setMatrixAt(si, Mw); mST.setMatrixAt(si, P.act === 5 ? Mw : ZERO); } else { mSB.setMatrixAt(si, ZERO); mST.setMatrixAt(si, ZERO); if (mSF) mSF.setMatrixAt(si, ZERO); } }
      }
      tD.needsUpdate = true; for (const m of hm) m.instanceMatrix.needsUpdate = true;
      stats.near = nN; stats.far = nF; stats.tris = nN * nearTris + nF * farTris + holders.length * (12 + 32 + 2); const e = performance.now() - t0; ema = first ? e : ema * 0.9 + e * 0.1; first = false; stats.ms = ema;
    }
    return { group, people, stats, step, setFocus(x, z) { if (abs(x - fx) + abs(z - fz) > 0.6) { fx = x; fz = z; dirty = true; } }, dispose() { if (group.parent) group.parent.remove(group); hm.forEach(m => m.dispose()); owned.forEach(o => o.dispose && o.dispose()); },
      debug: { P: Pp, wrist(i, side, out) { const P = Pp[i], p = people[i], k = i * 6 + (side > 0 ? 3 : 0), c = cos(p.yaw || 0), s = sin(p.yaw || 0), x = WLs[k] * P.sc, y = WLs[k + 1] * P.sc, z = WLs[k + 2] * P.sc; return (out || new T.Vector3()).set(x * c + z * s + p.x, y + P.baseY + P.hop, z * c - x * s + p.z); } } };
  }
  global.VS_Crowd = { create, bannerBearers, version: 2, POLE_R, _b: { QS, assemble, buildTorso, buildLegs, buildHead, buildHair, buildHand, HANDS } };
})(typeof window !== 'undefined' ? window : globalThis);
