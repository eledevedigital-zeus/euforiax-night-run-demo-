/* VS_Ground — altura del piso, compartida por la física (sim.js) y el dibujo (world.js).
 * Veredas, plazas y pasto quedan a y = 0. La calle (asfalto y sendas) se hunde DEPTH metros.
 * Cordón = escalón entre las dos alturas. En los extremos de las sendas hay rebajes de cordón (rampita).
 * Al ras (sin cordón): rambla/tablones, bicisenda, arena y hormigón de Los Ángeles, y la salida del nivel al horizonte.
 * Sin DOM ni THREE: corre igual en node.
 */
(function (root) {
  'use strict';

  var DEPTH = 0.18;      // cuánto más abajo está la calle
  var CUT = 0.9;         // largo del rebaje de cordón (m)
  var FAR = 430;         // igual que world.js: hasta dónde se prolonga lo que toca el borde del nivel
  var LOW = { asphalt: 1, crosswalk: 1 };

  function norm4(r) { return { x1: Math.min(r.x1, r.x2), z1: Math.min(r.z1, r.z2), x2: Math.max(r.x1, r.x2), z2: Math.max(r.z1, r.z2) }; }

  function bounds(lv) {
    var bb = { x1: Infinity, z1: Infinity, x2: -Infinity, z2: -Infinity }, i, r;
    function eat(q) { bb.x1 = Math.min(bb.x1, q.x1); bb.z1 = Math.min(bb.z1, q.z1); bb.x2 = Math.max(bb.x2, q.x2); bb.z2 = Math.max(bb.z2, q.z2); }
    var bl = lv.blocks || [], pa = lv.playArea || [];
    for (i = 0; i < bl.length; i++) eat(norm4(bl[i]));
    if (!isFinite(bb.x1)) for (i = 0; i < pa.length; i++) eat(norm4(pa[i]));
    if (!isFinite(bb.x1)) { bb.x1 = bb.z1 = -100; bb.x2 = bb.z2 = 100; }
    return bb;
  }

  // Capas en orden de pintado (la última gana). Las que tocan el borde del nivel se prolongan al horizonte.
  function prep(lv) {
    if (lv.__vsG) return lv.__vsG;
    var bb = bounds(lv), L = [], sf = lv.surfaces || [], i;
    for (i = 0; i < sf.length; i++) {
      var s = sf[i];
      if (s.circle) { L.push({ type: s.type, c: { x: s.circle.x, z: s.circle.z, r: s.circle.r }, low: !!LOW[s.type] }); continue; }
      if (!s.rect) continue;
      var r = norm4(s.rect);
      L.push({ type: s.type, r: r, low: !!LOW[s.type], orig: true });
      if (r.z2 >= bb.z2 - 6) L.push({ type: s.type, ext: true, low: !!LOW[s.type], r: { x1: r.x1, x2: r.x2, z1: r.z2, z2: FAR } });
      if (r.z1 <= bb.z1 + 6) L.push({ type: s.type, ext: true, low: !!LOW[s.type], r: { x1: r.x1, x2: r.x2, z1: -FAR, z2: r.z1 } });
      if (r.x2 >= bb.x2 - 6) L.push({ type: s.type, ext: true, low: !!LOW[s.type], r: { x1: r.x2, x2: FAR, z1: r.z1, z2: r.z2 } });
      if (r.x1 <= bb.x1 + 6) L.push({ type: s.type, ext: true, low: !!LOW[s.type], r: { x1: -FAR, x2: r.x1, z1: r.z1, z2: r.z2 } });
    }
    var G = { layers: L, cuts: [] };
    Object.defineProperty(lv, '__vsG', { value: G, enumerable: false, configurable: true });
    // rebajes: extremo de senda que da a algo más alto (vereda/plaza)
    for (i = 0; i < L.length; i++) {
      var q = L[i];
      if (q.type !== 'crosswalk' || !q.r || q.ext) continue;
      var alongX = (q.r.x2 - q.r.x1) >= (q.r.z2 - q.r.z1), cx = (q.r.x1 + q.r.x2) / 2, cz = (q.r.z1 + q.r.z2) / 2;
      var cut = { r: q.r, alongX: alongX, lo: false, hi: false, idx: i };
      var pLo = alongX ? [q.r.x1 - 0.5, cz] : [cx, q.r.z1 - 0.5], pHi = alongX ? [q.r.x2 + 0.5, cz] : [cx, q.r.z2 + 0.5];
      cut.lo = base(G, pLo[0], pLo[1]).h > -DEPTH / 2;
      cut.hi = base(G, pHi[0], pHi[1]).h > -DEPTH / 2;
      if (cut.lo || cut.hi) G.cuts.push(cut);
      q.cut = cut;
    }
    return G;
  }

  function inside(q, x, z) {
    if (q.r) return x >= q.r.x1 && x <= q.r.x2 && z >= q.r.z1 && z <= q.r.z2;
    var dx = x - q.c.x, dz = z - q.c.z; return dx * dx + dz * dz <= q.c.r * q.c.r;
  }

  // altura sin rebajes + capa ganadora
  function base(G, x, z) {
    var L = G.layers, low = true, win = null;   // fuera de todo: calle (igual que surfaceAt de sim.js)
    for (var i = 0; i < L.length; i++) if (inside(L[i], x, z)) { low = L[i].low; win = L[i]; }
    return { h: low ? -DEPTH : 0, layer: win };
  }

  function height(lv, x, z) {
    var G = prep(lv), b = base(G, x, z), q = b.layer;
    if (q && q.cut) {
      var c = q.cut, r = c.r, d = 1e9;
      if (c.alongX) { if (c.lo) d = Math.min(d, x - r.x1); if (c.hi) d = Math.min(d, r.x2 - x); }
      else { if (c.lo) d = Math.min(d, z - r.z1); if (c.hi) d = Math.min(d, r.z2 - z); }
      if (d < CUT) return -DEPTH * (d <= 0 ? 0 : d / CUT);
    }
    return b.h;
  }

  // Cordones: segmentos [x1,z1]-[x2,z2] con la normal (nx,nz) apuntando al lado BAJO (la calle).
  // Se detectan comparando height() a ambos lados de cada borde de capa: física y dibujo no pueden discrepar.
  function curbs(lv) {
    if (lv.__vsC) return lv.__vsC;
    var G = prep(lv), L = G.layers, out = [], i, k, cell = 0.5, EPS = 0.06, map = {};
    function consider(axis, coord, a0, a1, outSign) {   // borde recto: axis 'x' = recorre x con z fija
      if (Math.abs(coord) > 260) return;
      a0 = Math.max(a0, -260); a1 = Math.min(a1, 260);
      var c0 = Math.floor(a0 / cell), c1 = Math.ceil(a1 / cell);
      for (var ci = c0; ci < c1; ci++) {
        var s0 = Math.max(a0, ci * cell), s1 = Math.min(a1, (ci + 1) * cell);
        if (s1 - s0 < 0.02) continue;
        var m = (s0 + s1) / 2, pin, pout;
        if (axis === 'x') { pin = [m, coord - outSign * EPS]; pout = [m, coord + outSign * EPS]; }
        else { pin = [coord - outSign * EPS, m]; pout = [coord + outSign * EPS, m]; }
        var hi = height(lv, pin[0], pin[1]), ho = height(lv, pout[0], pout[1]);
        if (Math.abs(hi - ho) < 0.05) continue;
        var lowSide = hi < ho ? -outSign : outSign;   // hacia dónde queda lo bajo, sobre el eje perpendicular
        var key = axis + ':' + coord.toFixed(2) + ':' + ci;
        var prev = map[key];
        if (prev && prev.s1 - prev.s0 >= s1 - s0) continue;
        map[key] = { axis: axis, coord: coord, s0: s0, s1: s1, low: lowSide };
      }
    }
    for (i = 0; i < L.length; i++) {
      var q = L[i];
      if (q.type === 'crosswalk') continue;
      if (q.r) {
        var r = q.r;
        consider('x', r.z1, r.x1, r.x2, -1); consider('x', r.z2, r.x1, r.x2, 1);
        consider('z', r.x1, r.z1, r.z2, -1); consider('z', r.x2, r.z1, r.z2, 1);
      } else {
        var n = Math.max(24, Math.ceil(2 * Math.PI * q.c.r / 1.6));
        for (k = 0; k < n; k++) {
          var a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2, am = (a0 + a1) / 2, cx = Math.cos(am), cz = Math.sin(am);
          var hi2 = height(lv, q.c.x + cx * (q.c.r - EPS), q.c.z + cz * (q.c.r - EPS)), ho2 = height(lv, q.c.x + cx * (q.c.r + EPS), q.c.z + cz * (q.c.r + EPS));
          if (Math.abs(hi2 - ho2) < 0.05) continue;
          var sg = hi2 < ho2 ? -1 : 1;
          out.push({ x1: q.c.x + Math.cos(a0) * q.c.r, z1: q.c.z + Math.sin(a0) * q.c.r, x2: q.c.x + Math.cos(a1) * q.c.r, z2: q.c.z + Math.sin(a1) * q.c.r, nx: sg * cx, nz: sg * cz, circle: true });
        }
      }
    }
    // unir tramos contiguos de cada borde recto
    var rows = {}, key2;
    for (key2 in map) { var e = map[key2], gk = e.axis + ':' + e.coord.toFixed(2) + ':' + e.low; (rows[gk] = rows[gk] || []).push(e); }
    for (var gk2 in rows) {
      var arr = rows[gk2].sort(function (p, q2) { return p.s0 - q2.s0; }), cur = null;
      for (i = 0; i < arr.length; i++) {
        var e2 = arr[i];
        if (cur && e2.s0 <= cur.s1 + 0.02) cur.s1 = Math.max(cur.s1, e2.s1);
        else { if (cur) push(cur); cur = { axis: e2.axis, coord: e2.coord, s0: e2.s0, s1: e2.s1, low: e2.low }; }
      }
      if (cur) push(cur);
    }
    function push(e3) {
      if (e3.axis === 'x') out.push({ x1: e3.s0, z1: e3.coord, x2: e3.s1, z2: e3.coord, nx: 0, nz: e3.low });
      else out.push({ x1: e3.coord, z1: e3.s0, x2: e3.coord, z2: e3.s1, nx: e3.low, nz: 0 });
    }
    // flancos de los rebajes: triángulo vertical en cada costado del tramo inclinado
    var wedges = [];
    for (i = 0; i < G.cuts.length; i++) {
      var c = G.cuts[i], r2 = c.r;
      [[c.lo, -1], [c.hi, 1]].forEach(function (en) {
        if (!en[0]) return;
        var dirIn = -en[1];                      // hacia adentro de la senda
        [-1, 1].forEach(function (side) {        // costado: -1 = lado de coordenada menor
          var e0 = c.alongX ? (en[1] < 0 ? r2.x1 : r2.x2) : (en[1] < 0 ? r2.z1 : r2.z2);
          var sc = c.alongX ? (side < 0 ? r2.z1 : r2.z2) : (side < 0 ? r2.x1 : r2.x2);
          wedges.push({ alongX: c.alongX, end: e0, dir: dirIn, side: sc, sn: side });
        });
      });
    }
    var res = { pieces: out, wedges: wedges, depth: DEPTH };
    Object.defineProperty(lv, '__vsC', { value: res, enumerable: false, configurable: true });
    return res;
  }

  // Perfil curvo de las rampas (0..1 -> 0..1): arranca suave y termina más parado. Lo usan la física y el dibujo.
  function rampK(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * (0.4 + 0.6 * t); }
  function rampD(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return 0.4 + 1.2 * t; }

  root.VS_Ground = {
    rampK: rampK, rampD: rampD,
    DEPTH: DEPTH, CUT: CUT, FAR: FAR,
    height: height,
    layers: function (lv) { return prep(lv).layers; },
    cuts: function (lv) { return prep(lv).cuts; },
    curbs: curbs
  };
})(typeof window !== 'undefined' ? window : this);
