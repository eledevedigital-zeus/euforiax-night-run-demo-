/* VS_Tex — texturas de canvas de EFX Night Run (v2: hora rosa, negro + rojo fuego + fueguitos, fucsia solo de acento): fachadas con ventanas encendidas, locales, carteles de neón,
 * billboards con el wordmark EUFORIAX, bandera del orgullo, mural y calcos de brillo. Las usa js/render/world.js.
 * Todo procedural (sin imágenes externas). Las texturas con texto se repintan solas cuando cargan las fuentes.
 */
(function (root) {
  'use strict';
  const T = root.THREE, VT = root.VS_Tex = {};
  if (!T) return;
  const DISPLAY = "'Unbounded','Archivo Black','Arial Black',Impact,sans-serif";
  const BODY = "'Inter','Archivo Black',system-ui,sans-serif";
  VT.font = DISPLAY;
  const live = [];

  function rng(a) { a = a >>> 0 || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function tex(c, o = {}) {
    const t = new T.CanvasTexture(c);
    if ('colorSpace' in t) t.colorSpace = o.linear ? (T.NoColorSpace || '') : T.SRGBColorSpace; else t.encoding = o.linear ? T.LinearEncoding : T.sRGBEncoding;
    if (o.repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = o.aniso || 4;
    return t;
  }
  function textTex(w, h, draw, o) {
    const c = canvas(w, h), g = c.getContext('2d'); draw(g, w, h);
    const t = tex(c, o); live.push(() => { g.clearRect(0, 0, w, h); draw(g, w, h); t.needsUpdate = true; });
    return t;
  }
  VT.redrawAll = () => live.forEach(f => { try { f(); } catch (e) { /* nada */ } });
  if (root.document && document.fonts && document.fonts.ready) document.fonts.ready.then(() => VT.redrawAll()).catch(() => {});

  function fit(g, text, size, maxW, face = DISPLAY, weight = '900 ') {
    let s = size; for (; s > 8; s -= 2) { g.font = `${weight}${s}px ${face}`; if (g.measureText(text).width <= maxW) break; } return s;
  }
  function noise(g, w, h, n, r, a) { for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * a})` : `rgba(255,255,255,${r() * a * 0.6})`; const s = 1 + r() * 3; g.fillRect(r() * w, r() * h, s, s); } }
  function shade(c, k) { const n = parseInt(c.slice(1), 16), R = (n >> 16) & 255, G = (n >> 8) & 255, B = n & 255; return `rgb(${R * k | 0},${G * k | 0},${B * k | 0})`; }

  // ---------------------------------------------------------------- fachada nocturna (repetible)
  // 512x512 = 4 columnas x 4 pisos de ventanas. Tamaño en mundo: 12 m x 12.8 m (pisos de 3.2 m).
  VT.facade = function () {
    const S = 512, a = canvas(S, S), e = canvas(S, S), g = a.getContext('2d'), h = e.getContext('2d'), r = rng(9127);
    g.fillStyle = '#8c8794'; g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 8) for (let x = (y / 8) % 2 ? 0 : 12; x < S; x += 24) { g.fillStyle = `rgba(${r() < 0.5 ? '40,30,50' : '255,250,255'},${r() * 0.06})`; g.fillRect(x, y, 23, 7); }
    noise(g, S, S, 4000, r, 0.12);
    h.fillStyle = '#1e1a2a'; h.fillRect(0, 0, S, S);   // la pared apenas se ve contra el cielo
    const lit = [['#ffc477', 0.42], ['#ffe2b8', 0.26], ['#ff9a5c', 0.14], ['#ffd8a8', 0.1], ['#ff8aa8', 0.08]];
    for (let fy = 0; fy < 4; fy++) {
      g.fillStyle = 'rgba(30,22,40,.55)'; g.fillRect(0, fy * 128 + 120, S, 8);
      for (let fx = 0; fx < 4; fx++) {
        const X = fx * 128 + 30, Y = fy * 128 + 26, W = 68, H = 80;
        g.fillStyle = '#3a3542'; g.fillRect(X - 5, Y - 5, W + 10, H + 12);
        g.fillStyle = '#16141f'; g.fillRect(X, Y, W, H);
        const gr = g.createLinearGradient(X, Y, X + W, Y + H); gr.addColorStop(0, 'rgba(120,110,190,.25)'); gr.addColorStop(0.6, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(X, Y, W, H);
        g.fillStyle = '#3a3542'; g.fillRect(X + W / 2 - 2, Y, 4, H);
        if (r() < 0.58) {
          let u = r(), c = lit[0][0]; for (const [cc, p] of lit) { if (u < p) { c = cc; break; } u -= p; }
          const k = 0.55 + r() * 0.45;
          const gl = h.createLinearGradient(X, Y, X, Y + H); gl.addColorStop(0, c); gl.addColorStop(1, shade(c, 0.55));
          h.globalAlpha = k; h.fillStyle = gl; h.fillRect(X, Y, W, H); h.globalAlpha = 1;
          if (r() < 0.6) { const cw = W * (0.2 + r() * 0.3); h.fillStyle = 'rgba(0,0,0,.55)'; h.fillRect(X, Y, cw, H); h.fillRect(X + W - cw * 0.7, Y, cw * 0.7, H); }
          if (r() < 0.25) { h.fillStyle = 'rgba(0,0,0,.8)'; h.fillRect(X + 8 + r() * 30, Y + 30, 14, 50); }
          h.fillStyle = '#000'; h.fillRect(X + W / 2 - 2, Y, 4, H);
          g.fillStyle = c; g.globalAlpha = 0.35; g.fillRect(X, Y, W, H); g.globalAlpha = 1;
        } else if (r() < 0.12) { h.fillStyle = 'rgba(70,110,255,.35)'; h.fillRect(X + 6, Y + 10, W - 12, H - 20); }
        if ((fx + fy) % 3 === 0) { g.fillStyle = '#22202a'; g.fillRect(X - 10, Y + H + 2, W + 20, 6); for (let k = 0; k < 9; k++) g.fillRect(X - 8 + k * 10, Y + H - 18, 2, 20); g.fillRect(X - 10, Y + H - 20, W + 20, 3); }
      }
    }
    return { map: tex(a, { repeat: true }), emissive: tex(e, { repeat: true }) };
  };

  // ---------------------------------------------------------------- locales de planta baja (atlas 4x2, celda 256x160 ≈ 6 x 3.75 m)
  VT.SHOPS = 8;
  VT.shopUV = (i) => { const cx = i % 4, cy = Math.floor(i / 4); return [cx / 4, 1 - (cy + 1) / 2, (cx + 1) / 4, 1 - cy / 2]; };
  function lightbox(g, h, X, Y) {
    g.fillStyle = '#0a0607'; g.fillRect(X + 4, Y + 4, 248, 40); g.strokeStyle = '#d8d4dc'; g.lineWidth = 2; g.strokeRect(X + 5, Y + 5, 246, 38);
    h.fillStyle = '#000'; h.fillRect(X + 4, Y + 4, 248, 40);
    if (logoOK()) { drawLogo(g, X + 82, Y + 24, 140, 30, 4); drawLogo(h, X + 82, Y + 24, 140, 30, 10); }
    else { g.save(); g.textBaseline = 'middle'; wordmark(g, X + 82, Y + 26, 130, 24); g.restore(); h.save(); h.textBaseline = 'middle'; wordmark(h, X + 82, Y + 26, 130, 24); h.restore(); }
    for (const q of [g, h]) { q.fillStyle = '#e0102a'; q.fillRect(X + 160, Y + 12, 2, 24); fit(q, 'bienestar sexual', 16, 78, BODY, '600 '); q.textAlign = 'left'; q.textBaseline = 'middle'; q.fillStyle = '#fff2ea'; q.fillText('bienestar sexual', X + 168, Y + 25); q.textAlign = 'center'; }
  }
  VT.shops = function () {
    const W = 1024, H = 320, a = canvas(W, H), e = canvas(W, H), g = a.getContext('2d'), h = e.getContext('2d'), r = rng(4242);
    const storeCells = [];
    h.fillStyle = '#000'; h.fillRect(0, 0, W, H);
    const cells = [
      { kind: 'shutter', tag: '#e0102a', text: 'EUFORIAX' }, { kind: 'shop', name: 'KIOSCO 24H', bg: '#2a2f3a', glow: '#fff1c2', sign: '#ffe14d' },
      { kind: 'bar', name: 'BAR', glow: '#ffb35c', sign: '#ff7a3d' }, { kind: 'shutter', tag: '#ff8a1e', text: 'AMOR ES AMOR' },
      { kind: 'shop', name: 'PIZZA', bg: '#3a1e1a', glow: '#ffd08a', sign: '#ff3b3b' }, { kind: 'store', name: 'EUFORIAX', bg: '#f4ece2', glow: '#fff0dc', sign: '#ff2236' },
      { kind: 'shop', name: 'TATTOO', bg: '#12121a', glow: '#99ffff', sign: '#2ee6ff' }, { kind: 'shop', name: 'FARMACIA', bg: '#e9f2ea', glow: '#e9fff0', sign: '#24d36a' },
    ];
    cells.forEach((c, i) => {
      const X = (i % 4) * 256, Y = Math.floor(i / 4) * 160;
      g.save(); g.beginPath(); g.rect(X, Y, 256, 160); g.clip(); h.save(); h.beginPath(); h.rect(X, Y, 256, 160); h.clip();
      g.fillStyle = '#2b2733'; g.fillRect(X, Y, 256, 160);
      if (c.kind === 'shutter') {
        for (let y = Y + 22; y < Y + 160; y += 6) { g.fillStyle = (y / 6) % 2 ? '#6d6c74' : '#5c5b63'; g.fillRect(X + 10, y, 236, 6); }
        g.fillStyle = '#3b3a42'; g.fillRect(X + 10, Y + 12, 236, 12);
        if (!(c.text === 'EUFORIAX' && logoOK())) { g.lineWidth = 7; g.lineCap = 'round'; g.strokeStyle = c.tag; g.beginPath();
        for (let k = 0; k < 5; k++) { const sx = X + 40 + k * 38, sy = Y + 90 + (r() - 0.5) * 30; g.moveTo(sx, sy); g.quadraticCurveTo(sx + 20, sy - 40 * r(), sx + 30, sy + 20 * (r() - 0.5)); }
        g.stroke(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); }
        if (c.text === 'EUFORIAX' && logoOK()) {   // logo oficial como esténcil pintado sobre la persiana
          g.save(); g.translate(X + 128, Y + 92); g.rotate(-0.05); stencilLogo(g, 0, 0, 220, 70, '#ff2a3a'); g.restore();
          storeCells.push([X, Y, 'stencil']);
        } else if (c.text) {   // graffiti con letras gordas
          g.save(); g.translate(X + 128, Y + 92); g.rotate(-0.08); fit(g, c.text, 54, 220); g.textAlign = 'center'; g.textBaseline = 'middle';
          g.lineJoin = 'round'; g.lineWidth = 10; g.strokeStyle = '#140608'; g.strokeText(c.text, 0, 0); g.fillStyle = c.tag; g.fillText(c.text, 0, 0);
          g.lineWidth = 2; g.strokeStyle = '#fff4e8'; g.strokeText(c.text, 0, 0); g.restore();
          flameIcon(g, X + 222, Y + 52, 30, c.tag, 8);
        }
      } else {
        g.fillStyle = '#1b1922'; g.fillRect(X + 6, Y + 6, 244, 34);
        fit(g, c.name, 26, 220); g.textAlign = 'center'; g.textBaseline = 'middle';
        if (c.kind === 'store') storeCells.push([X, Y]);
        if (c.kind === 'store') {   // caja de luz retroiluminada: logo oficial + «bienestar sexual»
          lightbox(g, h, X, Y);
        } else {
        g.fillStyle = c.sign; g.fillText(c.name, X + 128, Y + 24);
        h.font = g.font; h.textAlign = 'center'; h.textBaseline = 'middle'; h.shadowColor = c.sign; h.shadowBlur = 12; h.fillStyle = c.sign; h.fillText(c.name, X + 128, Y + 24); h.shadowBlur = 0;
        }
        const gx = X + 14, gy = Y + 48, gw = 228, gh = 106;
        g.fillStyle = c.bg || '#2a2030'; g.fillRect(gx, gy, gw, gh);
        const gl = h.createLinearGradient(0, gy, 0, gy + gh); gl.addColorStop(0, c.glow); gl.addColorStop(1, shade(c.glow, 0.4));
        h.globalAlpha = c.kind === 'store' ? 0.9 : 0.62; h.fillStyle = gl; h.fillRect(gx, gy, gw, gh); h.globalAlpha = 1;
        for (let k = 0; k < 6; k++) { const sx = gx + 8 + k * 37; g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(sx, gy + 60 + (k % 2) * 8, 26, 40); h.fillStyle = 'rgba(0,0,0,.5)'; h.fillRect(sx, gy + 60 + (k % 2) * 8, 26, 40); }
        if (c.kind === 'store') { flameIcon(h, gx + 40, gy + 50, 34, '#ff4a2a', 14); flameIcon(h, gx + gw - 40, gy + 50, 34, '#ff4a2a', 14); g.fillStyle = '#e0102a'; g.fillRect(gx, gy, gw, 4); }
        if (c.kind === 'bar') { for (let k = 0; k < 4; k++) { h.fillStyle = '#ffcf7a'; h.beginPath(); h.arc(gx + 30 + k * 56, gy + 14, 6, 0, 7); h.fill(); } }
        if (c.name === 'FARMACIA') { h.fillStyle = '#24d36a'; h.fillRect(gx + gw - 40, gy + 10, 24, 8); h.fillRect(gx + gw - 32, gy + 2, 8, 24); }
        g.fillStyle = '#4b4654'; g.fillRect(gx + gw / 2 - 2, gy, 4, gh); h.fillStyle = '#000'; h.fillRect(gx + gw / 2 - 2, gy, 4, gh);
      }
      g.restore(); h.restore();
    });
    noise(g, W, H, 3000, r, 0.1);
    const ta = tex(a), te = tex(e);
    if (!logoOK()) live.push(() => {          // el logo llegó después: caja de luz y esténcil con el logo oficial
      if (!logoOK()) return;
      storeCells.forEach(([X, Y, k]) => {
        if (k === 'stencil') { for (let y = Y + 22; y < Y + 160; y += 6) { g.fillStyle = (y / 6) % 2 ? '#6d6c74' : '#5c5b63'; g.fillRect(X + 10, y, 236, 6); } g.save(); g.translate(X + 128, Y + 92); g.rotate(-0.05); stencilLogo(g, 0, 0, 220, 70, '#ff2a3a'); g.restore(); }
        else lightbox(g, h, X, Y);
      });
      ta.needsUpdate = true; te.needsUpdate = true;
    });
    return { map: ta, emissive: te };
  };

  // ---------------------------------------------------------------- cartel de neón de cada boliche (atlas: fila de 1024x256 por boliche)
  // UV de la fila i (de n): [0, 1-(i+1)/n, 1, 1-i/n]
  VT.clubSigns = function (clubs) {
    const n = Math.max(1, clubs.length), W = 1024, RH = 256;
    return textTex(W, RH * n, (g) => {
      clubs.forEach((c, i) => {
        const pal = c.palette || {}, neon = pal.neon || '#ff2bd6', alt = pal.alt || '#7b2cff', name = c.name || c.id;
        g.save(); g.translate(0, i * RH);
        const s = fit(g, name, 150, W - 140);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        g.shadowColor = neon; g.shadowBlur = 30; g.strokeStyle = neon; g.lineWidth = Math.max(6, s * 0.09); g.strokeText(name, W / 2, RH / 2 - 4);
        g.shadowBlur = 10; g.lineWidth = Math.max(3, s * 0.04); g.strokeStyle = '#fff0fc'; g.strokeText(name, W / 2, RH / 2 - 4);
        const tw = g.measureText(name).width;
        g.shadowColor = alt; g.shadowBlur = 22; g.strokeStyle = alt; g.lineWidth = 8; g.lineCap = 'round';
        g.beginPath(); g.moveTo(W / 2 - tw / 2, RH - 30); g.lineTo(W / 2 + tw / 2, RH - 30); g.stroke();
        if (c.id === 'club-efx' && logoOK()) drawLogo(g, W - 150, RH - 34, 200, 40, 12);
        if (c.id !== 'pride-room' && tw < W - 200) { flameIcon(g, W / 2 - tw / 2 - 60, RH / 2 + 30, 70, alt, 24); flameIcon(g, W / 2 + tw / 2 + 60, RH / 2 + 30, 70, alt, 24); }
        g.restore();
      });
    }, { aniso: 8 });
  };

  // ---------------------------------------------------------------- billboards (atlas: fila de 1024x384 por texto). 'EUFORIAX' = wordmark.
  VT.billboards = function (texts) {
    const n = Math.max(1, texts.length), W = 1024, RH = 384;
    return textTex(W, RH * n, (g) => {
      texts.forEach((txt, i) => {
        g.save(); g.translate(0, i * RH);
        const bg = g.createLinearGradient(0, 0, W, RH); bg.addColorStop(0, '#080305'); bg.addColorStop(1, '#2a0408'); g.fillStyle = bg; g.fillRect(0, 0, W, RH);
        fireGlow(g, W, RH);
        g.strokeStyle = '#e0102a'; g.lineWidth = 8; g.shadowColor = '#ff2236'; g.shadowBlur = 18; g.strokeRect(14, 14, W - 28, RH - 28); g.shadowBlur = 0;
        g.fillStyle = '#ff2bd6'; g.fillRect(W - 120, RH - 26, 80, 5);
        g.textBaseline = 'middle';
        if (/^EUFORIA\s*X$/i.test(txt)) wordmark(g, W / 2, RH / 2 - 14, W - 140, 170);
        else { fit(g, txt, 140, W - 220); g.textAlign = 'center'; g.shadowColor = '#ff2236'; g.shadowBlur = 24; g.fillStyle = '#fff0e6'; g.fillText(txt, W / 2, RH / 2 - 18); g.shadowBlur = 0; flameIcon(g, 80, RH / 2, 80, '#ff5a1e', 22); flameIcon(g, W - 80, RH / 2, 80, '#ff5a1e', 22); }
        g.font = `600 30px ${BODY}`; g.textAlign = 'center'; g.fillStyle = 'rgba(255,226,214,.9)'; g.fillText('euforiax.com.ar', W / 2, RH - 54);
        g.restore();
      });
    }, { aniso: 8 });
  };
  // logo oficial EuforiaX (assets/brand/logo-euforiax.png); mientras carga se usa el wordmark tipográfico
  const LOGO = (root.Image ? new Image() : null);
  if (LOGO) { LOGO.onload = () => VT.redrawAll(); LOGO.src = 'assets/brand/logo-euforiax.png'; }
  const logoOK = () => LOGO && LOGO.complete && LOGO.naturalWidth > 0;
  function drawLogo(g, cx, cy, maxW, hgt, glow = 22) {
    const r = LOGO.naturalWidth / LOGO.naturalHeight; let w = Math.min(maxW, hgt * r), hh = w / r;
    g.save(); g.shadowColor = '#ff4a1e'; g.shadowBlur = glow; g.drawImage(LOGO, cx - w / 2, cy - hh / 2, w, hh); g.shadowBlur = 0; g.drawImage(LOGO, cx - w / 2, cy - hh / 2, w, hh); g.restore();
  }
  // logo como esténcil pintado con aerosol: silueta del logo en un solo color, con bordes rociados
  function stencilLogo(g, cx, cy, maxW, hgt, color) {
    const r = LOGO.naturalWidth / LOGO.naturalHeight, w = Math.min(maxW, hgt * r), hh = w / r;
    const c = canvas(Math.ceil(w) + 8, Math.ceil(hh) + 8), q = c.getContext('2d');
    q.drawImage(LOGO, 4, 4, w, hh); q.globalCompositeOperation = 'source-in'; q.fillStyle = color; q.fillRect(0, 0, c.width, c.height);
    g.save(); g.globalAlpha = 0.35; g.shadowColor = color; g.shadowBlur = 6; g.drawImage(c, cx - c.width / 2 + 2, cy - c.height / 2 + 2); g.restore();
    g.save(); g.globalAlpha = 0.92; g.drawImage(c, cx - c.width / 2, cy - c.height / 2); g.restore();
  }
  function wordmark(g, cx, cy, maxW, size) {
    if (logoOK()) { drawLogo(g, cx, cy - size * 0.05, maxW, size * 1.15); return; }
    let s = size; for (; s > 20; s -= 4) { g.font = `900 ${s}px ${DISPLAY}`; if (g.measureText('EUFORIAX').width <= maxW) break; }
    const wa = g.measureText('EUFORIA').width, wx = g.measureText('X').width, x0 = cx - (wa + wx) / 2;
    g.textAlign = 'left'; g.shadowColor = '#ff3a2a'; g.shadowBlur = 18; g.fillStyle = '#fff6ee'; g.fillText('EUFORIA', x0, cy);
    g.shadowColor = '#ff2bd6'; g.shadowBlur = 40; g.fillStyle = '#ff1a34'; g.fillText('X', x0 + wa, cy);
    g.shadowColor = '#ff5a1e'; g.shadowBlur = 16; g.fillText('X', x0 + wa, cy); g.shadowBlur = 0;
    flameIcon(g, x0 + wa + wx * 0.5, cy - s * 0.52, s * 0.42, '#ff6a1e', s * 0.12);
  }
  // fueguito de neón (icono de llama): trazo con resplandor, centro (x,y) de la base, alto s
  function flameIcon(g, x, y, s, color, blur = 12) {
    g.save(); g.translate(x, y); g.lineJoin = 'round'; g.lineCap = 'round';
    const path = () => { g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-s * 0.42, -s * 0.02, -s * 0.46, -s * 0.42, -s * 0.18, -s * 0.66);
      g.bezierCurveTo(-s * 0.16, -s * 0.46, -s * 0.06, -s * 0.4, -s * 0.02, -s * 0.36); g.bezierCurveTo(-s * 0.1, -s * 0.66, s * 0.06, -s * 0.86, s * 0.1, -s);
      g.bezierCurveTo(s * 0.16, -s * 0.74, s * 0.48, -s * 0.56, s * 0.4, -s * 0.24); g.bezierCurveTo(s * 0.36, -s * 0.06, s * 0.2, 0, 0, 0); g.closePath(); };
    path(); g.shadowColor = color; g.shadowBlur = blur; g.fillStyle = color; g.globalAlpha = 0.35; g.fill(); g.globalAlpha = 1;
    g.lineWidth = Math.max(2, s * 0.07); g.strokeStyle = color; g.stroke(); g.shadowBlur = blur * 0.4; g.lineWidth = Math.max(1, s * 0.03); g.strokeStyle = '#fff1d8'; g.stroke();
    g.beginPath(); g.moveTo(0, -s * 0.08); g.bezierCurveTo(-s * 0.16, -s * 0.12, -s * 0.12, -s * 0.34, 0, -s * 0.46); g.bezierCurveTo(s * 0.12, -s * 0.3, s * 0.14, -s * 0.12, 0, -s * 0.08);
    g.fillStyle = '#ffd36a'; g.shadowColor = '#ffb020'; g.shadowBlur = blur * 0.6; g.fill();
    g.restore();
  }
  VT.flameIcon = flameIcon;
  // resplandor de fuego al pie del cartel
  function fireGlow(g, W, H) {
    const q = g.createLinearGradient(0, H, 0, H * 0.45); q.addColorStop(0, 'rgba(255,70,20,.35)'); q.addColorStop(1, 'rgba(255,70,20,0)');
    g.fillStyle = q; g.fillRect(0, H * 0.45, W, H * 0.55);
  }
  VT.wordmark = wordmark;

  // ---------------------------------------------------------------- bandera del orgullo (progress) 256x160
  VT.RAINBOW = ['#e40303', '#ff8c00', '#ffed00', '#008026', '#24408e', '#732982'];
  VT.prideFlag = function () {
    const c = canvas(256, 160), g = c.getContext('2d');
    VT.RAINBOW.forEach((k, i) => { g.fillStyle = k; g.fillRect(0, i * 160 / 6, 256, 160 / 6 + 1); });
    [['#000000', 64], ['#784f17', 54], ['#5bcefa', 44], ['#f5a9b8', 34], ['#ffffff', 24]].forEach(([k, w]) => { g.fillStyle = k; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(w + 56, 80); g.lineTo(w, 160); g.lineTo(0, 160); g.closePath(); g.fill(); });
    return tex(c);
  };

  // ---------------------------------------------------------------- mural LGBT+ (1024 x 384)
  VT.mural = function (lang) {
    return textTex(1024, 384, (g, W, H) => {
      const r = rng(77);
      const bg = g.createLinearGradient(0, 0, W, 0); VT.RAINBOW.forEach((k, i) => bg.addColorStop(i / 5, k)); g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(20,6,30,.35)'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 26; i++) { const x = r() * W, y = r() * H, s = 18 + r() * 50; g.fillStyle = ['#ff2bd6', '#ffd1f3', '#7b2cff', '#2ee6ff', '#ffffff'][i % 5]; g.globalAlpha = 0.55 + r() * 0.4; heart(g, x, y, s); }
      g.globalAlpha = 1;
      g.fillStyle = '#12061d'; profile(g, 200, 200, 1); profile(g, W - 200, 200, -1);
      const t = /^en/i.test(lang || '') ? 'LOVE IS LOVE' : 'AMOR ES AMOR';
      fit(g, t, 92, 540); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 12; g.lineJoin = 'round'; g.strokeStyle = '#12061d'; g.strokeText(t, W / 2, H / 2 - 10); g.fillStyle = '#fff'; g.fillText(t, W / 2, H / 2 - 10);
      if (logoOK()) drawLogo(g, W / 2, H - 50, 260, 50, 8);
      else { g.font = `900 34px ${DISPLAY}`; g.fillStyle = '#ffd1f3'; g.fillText('EUFORIAX', W / 2, H - 50); }
    }, { aniso: 8 });
  };
  function heart(g, x, y, s) { g.beginPath(); g.moveTo(x, y + s * 0.3); g.bezierCurveTo(x, y, x - s / 2, y, x - s / 2, y + s * 0.3); g.bezierCurveTo(x - s / 2, y + s * 0.6, x, y + s * 0.8, x, y + s); g.bezierCurveTo(x, y + s * 0.8, x + s / 2, y + s * 0.6, x + s / 2, y + s * 0.3); g.bezierCurveTo(x + s / 2, y, x, y, x, y + s * 0.3); g.fill(); }
  function profile(g, x, y, d) {
    g.beginPath(); g.moveTo(x - d * 120, y + 190); g.lineTo(x - d * 120, y - 60);
    g.bezierCurveTo(x - d * 110, y - 160, x + d * 20, y - 170, x + d * 40, y - 90);
    g.lineTo(x + d * 70, y - 40); g.lineTo(x + d * 46, y - 26); g.lineTo(x + d * 52, y); g.lineTo(x + d * 44, y + 20); g.lineTo(x + d * 40, y + 50);
    g.bezierCurveTo(x + d * 10, y + 70, x - d * 10, y + 80, x - d * 20, y + 190); g.closePath(); g.fill();
  }

  // ---------------------------------------------------------------- brillos (escala de grises: se tiñen por vértice o material)
  VT.radial = function () {
    const c = canvas(128, 128), g = c.getContext('2d'), q = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.12, 'rgba(255,255,255,.85)'); q.addColorStop(0.35, 'rgba(255,255,255,.28)'); q.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = q; g.fillRect(0, 0, 128, 128);
    return tex(c, { linear: true, aniso: 1 });
  };
  // atlas de calcos aditivos 256x256 (UV [u0,v0,u1,v1]); fondo negro = no suma nada
  VT.DECAL = { pool: [0, 0, 0.5, 0.5], streak: [0.5, 0, 1, 0.5], ring: [0, 0.5, 0.5, 1], beam: [0.5, 0.5, 1, 1] };
  VT.decals = function () {
    const c = canvas(256, 256), g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
    // canvas y=0 arriba = v=1. pool: abajo-izq (canvas x 0..128, y 128..256)
    let q = g.createRadialGradient(64, 192, 0, 64, 192, 62); q.addColorStop(0, '#fff'); q.addColorStop(0.45, 'rgba(255,255,255,.4)'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 128, 128, 128);
    // streak: abajo-der; fuerte en v=0.5 (canvas y=128, junto a la fuente) y se apaga hacia v=0
    for (let x = 0; x < 128; x++) { const k = Math.exp(-Math.pow((x - 64) / 20, 2)); const gl = g.createLinearGradient(0, 128, 0, 256); gl.addColorStop(0, `rgba(255,255,255,${k})`); gl.addColorStop(0.45, `rgba(255,255,255,${k * 0.35})`); gl.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gl; g.fillRect(128 + x, 128, 1, 128); }
    // ring: arriba-izq
    g.strokeStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 12; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 46, 0, Math.PI * 2); g.stroke(); g.shadowBlur = 0;
    // beam: arriba-der; fuerte abajo (v=0.5) y se apaga hacia arriba
    for (let x = 0; x < 128; x++) { const k = Math.exp(-Math.pow((x - 64) / 26, 2)); const gl = g.createLinearGradient(0, 128, 0, 0); gl.addColorStop(0, `rgba(255,255,255,${k})`); gl.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gl; g.fillRect(128 + x, 0, 1, 128); }
    return tex(c, { linear: true, aniso: 4 });
  };
  // degradé fucsia → violeta (caras de las letras E F X)
  VT.letterFace = function () {
    const c = canvas(16, 256), g = c.getContext('2d'), q = g.createLinearGradient(0, 0, 0, 256);
    q.addColorStop(0, '#ffe2a8'); q.addColorStop(0.2, '#ff8a2a'); q.addColorStop(0.55, '#ff2236'); q.addColorStop(0.88, '#c0001c'); q.addColorStop(1, '#ff2bd6');
    g.fillStyle = q; g.fillRect(0, 0, 16, 256);
    return tex(c, { aniso: 1 });
  };
  // reflejo para el cromo (equirectangular falso: cielo violeta, horizonte con neones, piso oscuro)
  VT.chromeEnv = function () {
    const c = canvas(512, 256), g = c.getContext('2d'), q = g.createLinearGradient(0, 0, 0, 256);
    q.addColorStop(0, '#3d2470'); q.addColorStop(0.3, '#b23a5a'); q.addColorStop(0.45, '#ff9a6a'); q.addColorStop(0.5, '#fff1e0'); q.addColorStop(0.54, '#ff4a2a'); q.addColorStop(0.62, '#3a2030'); q.addColorStop(1, '#120a10');
    g.fillStyle = q; g.fillRect(0, 0, 512, 256);
    const r = rng(5); for (let i = 0; i < 40; i++) { g.fillStyle = ['#ff2236', '#ff8a2a', '#ff2bd6', '#fff1e0'][i % 4]; g.fillRect(r() * 512, 104 + r() * 30, 6 + r() * 30, 3 + r() * 8); }
    const t = tex(c); t.mapping = T.EquirectangularReflectionMapping; return t;
  };

  // ================================================================ v2
  // llama para los fueguitos (Points): gris = intensidad; el núcleo blanco sale de a^2 en el shader
  VT.flame = function () {
    const c = canvas(128, 128), g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
    g.shadowColor = '#fff'; g.shadowBlur = 18;
    const q = g.createRadialGradient(64, 92, 2, 64, 80, 60); q.addColorStop(0, '#fff'); q.addColorStop(0.35, 'rgba(255,255,255,.75)'); q.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = q; g.beginPath(); g.moveTo(64, 8); g.bezierCurveTo(78, 40, 100, 60, 96, 88); g.bezierCurveTo(92, 112, 36, 112, 32, 88); g.bezierCurveTo(28, 60, 50, 40, 64, 8); g.fill();
    // convertir luminancia en alfa
    const d = g.getImageData(0, 0, 128, 128), a = d.data; for (let i = 0; i < a.length; i += 4) { const l = a[i]; a[i] = a[i + 1] = a[i + 2] = 255; a[i + 3] = l; }
    g.putImageData(d, 0, 0);
    return tex(c, { linear: true, aniso: 1 });
  };

  // cartel de neón «EUFORIAX» (transparente, 1024x256) para techos y la marquesina de la tienda
  VT.neonWordmark = function () {
    return textTex(1024, 256, (g, W, H) => {
      g.clearRect(0, 0, W, H); g.textBaseline = 'middle';
      wordmark(g, W / 2 + 10, H / 2 + 18, W - 220, 190);
      flameIcon(g, 70, H / 2 + 70, 120, '#ff5a1e', 26); flameIcon(g, W - 70, H / 2 + 70, 120, '#ff5a1e', 26);
    }, { aniso: 8 });
  };

  // logo pintado en el asfalto (transparente 1024x256)
  VT.logoDecal = function () {
    return textTex(1024, 256, (g, W, H) => {
      g.clearRect(0, 0, W, H); g.textBaseline = 'middle';
      if (logoOK()) { g.globalAlpha = 0.85; drawLogo(g, W / 2, H / 2, W - 120, H - 40, 0); g.globalAlpha = 1; return; }
      let s = 180; for (; s > 20; s -= 4) { g.font = `900 ${s}px ${DISPLAY}`; if (g.measureText('EUFORIAX').width <= W - 120) break; }
      const wa = g.measureText('EUFORIA').width, wx = g.measureText('X').width, x0 = W / 2 - (wa + wx) / 2;
      g.textAlign = 'left'; g.globalAlpha = 0.85; g.fillStyle = '#f4ece6'; g.fillText('EUFORIA', x0, H / 2 + 10); g.fillStyle = '#e0102a'; g.fillText('X', x0 + wa, H / 2 + 10);
      g.globalAlpha = 1; flameIcon(g, x0 + wa + wx / 2, H / 2 - s * 0.42, s * 0.36, '#ff6a1e', 0);
    }, { aniso: 8 });
  };

  // banners verticales (4 de 128x512) + 2 afiches de parada (256x512). Atlas 1024x512.
  VT.BANNER_UV = (i) => i < 4 ? [i * 128 / 1024, 0, (i + 1) * 128 / 1024, 1] : [(512 + (i - 4) * 256) / 1024, 0, (512 + (i - 3) * 256) / 1024, 1];
  VT.banners = function () {
    return textTex(1024, 512, (g, W, H) => {
      const vert = (X, txt, bg, fg, flame) => {
        g.save(); g.beginPath(); g.rect(X, 0, 128, 512); g.clip();
        const q = g.createLinearGradient(0, 0, 0, 512); q.addColorStop(0, bg[0]); q.addColorStop(1, bg[1]); g.fillStyle = q; g.fillRect(X, 0, 128, 512);
        g.fillStyle = '#ff2bd6'; g.fillRect(X + 10, 496, 108, 4);
        g.translate(X + 64, 300); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle';
        if (txt === 'EUFORIAX') { g.save(); wordmark(g, 0, 0, 360, 84); g.restore(); }
        else { fit(g, txt, 70, 360); g.fillStyle = fg; g.shadowColor = '#ff3a2a'; g.shadowBlur = 10; g.fillText(txt, 0, 0); g.shadowBlur = 0; }
        g.restore();
        if (flame) flameIcon(g, X + 64, 118, 76, '#ff6a1e', 14);
      };
      vert(0, 'EUFORIAX', ['#0a0406', '#2a0408'], '#fff', true);
      vert(128, 'EFX15', ['#c0001c', '#5a0010'], '#fff2e6', true);
      vert(256, 'SENTÍ LA LIBERTAD', ['#140608', '#3a0a10'], '#ffe6d6', false);
      vert(384, 'EUFORIAX', ['#e0102a', '#7a0012'], '#fff', true);
      const poster = (X, big, small) => {
        g.save(); g.beginPath(); g.rect(X, 0, 256, 512); g.clip();
        const q = g.createLinearGradient(0, 0, 0, 512); q.addColorStop(0, '#120406'); q.addColorStop(0.6, '#3a0610'); q.addColorStop(1, '#c0001c'); g.fillStyle = q; g.fillRect(X, 0, 256, 512);
        fireGlow(g, W, 512);
        flameIcon(g, X + 128, 250, 150, '#ff6a1e', 30);
        g.textBaseline = 'middle'; wordmark(g, X + 128, 64, 220, 46);
        g.textAlign = 'center'; fit(g, big, 64, 220); g.fillStyle = '#fff6ee'; g.shadowColor = '#ff2236'; g.shadowBlur = 16; g.fillText(big, X + 128, 330); g.shadowBlur = 0;
        g.font = `700 22px ${BODY}`; g.fillStyle = '#ffd9c8'; g.fillText(small, X + 128, 380);
        g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(X, 440, 256, 52); fit(g, 'euforiax.com.ar', 34, 236, BODY, '800 '); g.fillStyle = '#ffffff'; g.fillText('euforiax.com.ar', X + 128, 467);
        g.fillStyle = '#ff2bd6'; g.fillRect(X + 88, 492, 80, 4);
        g.restore();
      };
      poster(512, 'EFX15', '15% OFF en tu compra');
      poster(768, 'SENTÍ LA', 'LIBERTAD · +18');
    }, { aniso: 8 });
  };

  // pantallas LED animadas: atlas de 2 filas (512x256 c/u); update(t) repinta ~10 fps
  VT.ledScreens = function () {
    const W = 512, RH = 256, c = canvas(W, RH * 2), g = c.getContext('2d'), t = tex(c, { aniso: 4 });
    const dots = canvas(W, RH), dg = dots.getContext('2d');
    dg.fillStyle = 'rgba(0,0,0,.42)'; for (let y = 0; y < RH; y += 4) dg.fillRect(0, y + 3, W, 1); for (let x = 0; x < W; x += 4) dg.fillRect(x + 3, 0, 1, RH);
    const MSG = [
      [{ k: 'big', a: 'EFX15', b: '15% OFF' }, { k: 'url' }, { k: 'mark' }],
      [{ k: 'big', a: 'SENTÍ LA', b: 'LIBERTAD' }, { k: 'mark' }, { k: 'big', a: '15% OFF', b: 'CÓDIGO EFX15' }],
    ];
    function frame(row, time) {
      const list = MSG[row], dur = 3.2, idx = Math.floor((time + row * 1.6) / dur) % list.length, ph = ((time + row * 1.6) % dur) / dur, m = list[idx];
      g.save(); g.translate(0, row * RH); g.beginPath(); g.rect(0, 0, W, RH); g.clip();
      const q = g.createLinearGradient(0, 0, W, RH); q.addColorStop(0, '#120306'); q.addColorStop(1, idx % 2 ? '#3a0610' : '#24040a'); g.fillStyle = q; g.fillRect(0, 0, W, RH);
      // barrido de luz y llamas que suben
      for (let k = 0; k < 7; k++) { const x = ((k * 83 + time * 60) % (W + 80)) - 40, hgt = 40 + 30 * Math.sin(time * 3 + k); flameIcon(g, x, RH + 6, hgt, k % 3 ? '#ff4a1e' : '#ff2236', 10); }
      const inK = Math.min(1, ph * 6), slide = (1 - inK) * W * 0.6;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      if (m.k === 'big') {
        fit(g, m.a, 110, W - 60); g.fillStyle = '#fff4ec'; g.shadowColor = '#ff2236'; g.shadowBlur = 18; g.fillText(m.a, W / 2 + slide, 92);
        fit(g, m.b, 64, W - 80); g.fillStyle = Math.floor(time * 4) % 2 ? '#ff3a2a' : '#ff6a2a'; g.fillText(m.b, W / 2 - slide, 178); g.shadowBlur = 0;
      } else if (m.k === 'url') {
        fit(g, 'euforiax.com.ar', 70, W - 50, BODY, '800 '); g.fillStyle = '#ffffff'; g.shadowColor = '#ff2236'; g.shadowBlur = 16; g.fillText('euforiax.com.ar', W / 2 + slide, RH / 2 - 10);
        g.font = `700 30px ${BODY}`; g.fillStyle = '#ff9a7a'; g.shadowBlur = 0; g.fillText('bienestar sexual · +18', W / 2, RH / 2 + 56);
      } else { g.globalAlpha = inK; wordmark(g, W / 2, RH / 2 + 10, W - 60, 96); g.globalAlpha = 1; }
      g.fillStyle = '#ff2bd6'; g.fillRect(W * ph, RH - 6, 40, 4);
      g.drawImage(dots, 0, 0);
      g.restore();
    }
    function update(time) { frame(0, time); frame(1, time); t.needsUpdate = true; }
    update(0);
    return { map: t, update };
  };

  // atlas de la tienda (1024x1024): 8 tarjetas de producto con la foto real (4x2 de 256), cartel «NUEVO», banda y pared
  VT.STORE_PRODUCTS = [
    { id: '257622980', name: 'Succionador Amouva' }, { id: '264931874', name: 'Rabbit Stellar' },
    { id: '248942806', name: 'Multifunción USB' }, { id: '253373506', name: 'Lubricante neutro' },
    { id: '253373310', name: 'Toy cleaner' }, { id: '384068145', name: 'Arnés eco cuero' },
    { id: '384070679', name: 'Antifaz de raso' }, { id: '249013611', name: 'Cartas Kamasutra' },
  ];
  VT.STORE_UV = {
    prod: (i) => { const cx = i % 4, cy = Math.floor(i / 4); return [cx / 4, 1 - (cy + 1) / 4, (cx + 1) / 4, 1 - cy / 4]; },
    photo: (i) => { const cx = i % 4, cy = Math.floor(i / 4); return [(cx * 256 + 18) / 1024, 1 - (cy * 256 + 214) / 1024, (cx * 256 + 238) / 1024, 1 - (cy * 256 + 14) / 1024]; },
    sign: [0, 1 - 640 / 1024, 1, 1 - 512 / 1024],
    band: [0, 1 - 768 / 1024, 1, 1 - 640 / 1024],
    wall: [0, 0, 1, 1 - 768 / 1024],
  };
  VT.storeAtlas = function (base) {
    base = base || 'assets/productos/';
    const S = 1024, c = canvas(S, S), g = c.getContext('2d'), t = tex(c, { aniso: 8 }), imgs = [];
    function card(i) {
      const p = VT.STORE_PRODUCTS[i], X = (i % 4) * 256, Y = Math.floor(i / 4) * 256;
      g.save(); g.beginPath(); g.rect(X, Y, 256, 256); g.clip();
      g.fillStyle = '#ffffff'; g.fillRect(X, Y, 256, 256);
      const im = imgs[i];
      if (im && im.complete && im.naturalWidth) { try { g.drawImage(im, X + 18, Y + 14, 220, 200); } catch (e) { /* nada */ } }
      else { g.fillStyle = '#f3e6ea'; g.fillRect(X + 18, Y + 14, 220, 200); flameIcon(g, X + 128, Y + 150, 90, '#e0102a', 0); }
      g.fillStyle = '#0c0608'; g.fillRect(X, Y + 218, 256, 38);
      fit(g, p.name, 22, 230, BODY, '800 '); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(p.name, X + 128, Y + 237);
      g.fillStyle = '#e0102a'; g.fillRect(X, Y + 216, 256, 3);
      g.restore();
    }
    function paint() {
      for (let i = 0; i < 8; i++) card(i);
      // cartel NUEVO (1024x128)
      g.fillStyle = '#0a0406'; g.fillRect(0, 512, S, 128);
      g.strokeStyle = '#e0102a'; g.lineWidth = 6; g.strokeRect(6, 518, S - 12, 116);
      g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = `900 64px ${DISPLAY}`;
      g.fillStyle = '#ff2236'; g.fillText('NUEVO', 70, 578); const nw = g.measureText('NUEVO').width;
      g.fillStyle = '#ff2bd6'; g.fillText('·', 90 + nw, 578);
      fit(g, 'MÁQUINA DEL PLACER', 64, S - nw - 200); g.fillStyle = '#fff4ec'; g.fillText('MÁQUINA DEL PLACER', 130 + nw, 578);
      flameIcon(g, 36, 610, 56, '#ff6a1e', 8); flameIcon(g, S - 36, 610, 56, '#ff6a1e', 8);
      // banda
      const q = g.createLinearGradient(0, 0, S, 0); q.addColorStop(0, '#1a0206'); q.addColorStop(0.5, '#e0102a'); q.addColorStop(1, '#1a0206'); g.fillStyle = q; g.fillRect(0, 640, S, 128);
      g.textAlign = 'center'; fit(g, 'BIENESTAR SEXUAL · JUGUETES · LENCERÍA · +18', 46, S - 80, BODY, '800 '); g.fillStyle = '#fff'; g.fillText('BIENESTAR SEXUAL · JUGUETES · LENCERÍA · +18', S / 2, 704);
      // pared del fondo: rosa claro con logo y fueguitos
      const w = g.createLinearGradient(0, 768, 0, S); w.addColorStop(0, '#fbf5ee'); w.addColorStop(1, '#efe2d4'); g.fillStyle = w; g.fillRect(0, 768, S, 256);
      g.globalAlpha = 0.18; for (let k = 0; k < 14; k++) flameIcon(g, 40 + k * 72, 1010 - (k % 2) * 30, 60, '#e0102a', 0); g.globalAlpha = 1;
      g.textBaseline = 'middle'; g.save(); g.shadowBlur = 0; wordmark(g, S / 2, 880, 560, 96); g.restore();
      g.fillStyle = '#3a0a10'; g.font = `700 26px ${BODY}`; g.textAlign = 'center'; g.fillText('euforiax.com.ar', S / 2, 960);
      t.needsUpdate = true;
    }
    VT.STORE_PRODUCTS.forEach((p, i) => { const im = new Image(); im.onload = () => { card(i); t.needsUpdate = true; }; im.onerror = () => {}; im.src = base + p.id + '.webp'; imgs[i] = im; });
    paint();
    live.push(paint);
    return t;
  };

  // dirección web y carteles chicos (atlas 1024x2048, filas de 128 px; fondo transparente salvo placas y mural):
  // vinilo, neón, placa, cabecera y cartelito del kiosco, caja de luz «bienestar sexual», mural pintado 1024x384
  const U2 = (y0, y1) => [0, 1 - y1 / 2048, 1, 1 - y0 / 2048];
  VT.URL_UV = { vinyl: U2(0, 128), neon: U2(128, 256), plaque: U2(256, 384), kiosk: U2(384, 512), kiosk2: U2(512, 640), lightbox: U2(640, 768), mural: U2(768, 1152) };
  VT.urlAtlas = function () {
    const URL = 'euforiax.com.ar';
    return textTex(1024, 2048, (g, W) => {
      g.clearRect(0, 0, W, 2048); g.textBaseline = 'middle'; g.textAlign = 'center';
      // vinilo: url + bienestar sexual, blanco, un fueguito rojo
      g.font = `800 64px ${BODY}`; const uw = g.measureText(URL).width;
      g.font = `500 40px ${BODY}`; const bw = g.measureText('  ·  bienestar sexual').width;
      const x0 = W / 2 - (uw + bw) / 2 + 20;
      g.textAlign = 'left'; g.font = `800 64px ${BODY}`; g.fillStyle = '#ffffff'; g.fillText(URL, x0, 66);
      g.font = `500 40px ${BODY}`; g.fillStyle = 'rgba(255,255,255,.92)'; g.fillText('  ·  bienestar sexual', x0 + uw, 70);
      flameIcon(g, x0 - 40, 100, 66, '#e0102a', 0);
      g.textAlign = 'center';
      // neón
      fit(g, URL, 96, W - 120, BODY, '800 ');
      g.shadowColor = '#ff2236'; g.shadowBlur = 30; g.fillStyle = '#ff3a3a'; g.fillText(URL, W / 2, 192); g.fillText(URL, W / 2, 192);
      g.shadowBlur = 8; g.fillStyle = '#fff1ea'; g.fillText(URL, W / 2, 192); g.shadowBlur = 0;
      // placa negra con borde de cromo
      const plate = (Y, draw) => { g.fillStyle = '#080506'; g.fillRect(4, Y + 4, W - 8, 120); g.strokeStyle = '#c8c4cc'; g.lineWidth = 5; g.strokeRect(8, Y + 8, W - 16, 112); g.fillStyle = '#e0102a'; g.fillRect(8, Y + 110, W - 16, 6); draw(Y + 62); };
      plate(256, (cy) => { fit(g, URL, 80, W - 260, BODY, '800 '); g.fillStyle = '#ffffff'; g.fillText(URL, W / 2 + 30, cy); flameIcon(g, 110, cy + 38, 84, '#ff4a1e', 14); });
      // kiosco: logo + PRESERVATIVOS · LUBRICANTES
      plate(384, (cy) => {
        if (logoOK()) drawLogo(g, 190, cy - 2, 300, 84, 10); else wordmark(g, 190, cy, 300, 60);
        g.fillStyle = '#e0102a'; g.fillRect(352, cy - 36, 4, 72);
        fit(g, 'PRESERVATIVOS · LUBRICANTES', 52, W - 420, DISPLAY); g.textAlign = 'left'; g.fillStyle = '#fff4ec'; g.fillText('PRESERVATIVOS · LUBRICANTES', 380, cy + 2); g.textAlign = 'center';
      });
      // kiosco: Cuidate, disfrutá · url (fondo rojo)
      g.fillStyle = '#c0001c'; g.fillRect(4, 516, W - 8, 120);
      g.font = `900 56px ${DISPLAY}`; g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.fillText('Cuidate, disfrutá', 40, 576);
      g.font = `800 40px ${BODY}`; g.textAlign = 'right'; g.fillStyle = '#ffe4d8'; g.fillText(URL, W - 40, 580); g.textAlign = 'center';
      // caja de luz de la tienda: fondo negro satinado, logo grande, «bienestar sexual»
      { const Y = 640, q = g.createLinearGradient(0, Y, 0, Y + 128); q.addColorStop(0, '#16090c'); q.addColorStop(1, '#050304'); g.fillStyle = q; g.fillRect(0, Y, W, 128);
        g.strokeStyle = '#d8d4dc'; g.lineWidth = 6; g.strokeRect(5, Y + 5, W - 10, 118);
        if (logoOK()) drawLogo(g, 330, Y + 62, 560, 96, 14); else wordmark(g, 330, Y + 66, 520, 80);
        g.fillStyle = '#e0102a'; g.fillRect(640, Y + 30, 4, 68);
        fit(g, 'bienestar sexual', 46, W - 700, BODY, '600 '); g.textAlign = 'left'; g.fillStyle = '#fff2ea'; g.fillText('bienestar sexual', 668, Y + 66); g.textAlign = 'center'; }
      // mural pintado (opaco)
      g.save(); g.translate(0, 768);
      const H = 384, q = g.createLinearGradient(0, 0, 0, H); q.addColorStop(0, '#120708'); q.addColorStop(1, '#2a070c'); g.fillStyle = q; g.fillRect(0, 0, W, H);
      for (let y = 0; y < H; y += 16) for (let x = (y / 16) % 2 ? 0 : 24; x < W; x += 48) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x, y + 14, 46, 2); g.fillRect(x + 46, y, 2, 16); }
      const fg = g.createLinearGradient(0, H, 0, H * 0.35); fg.addColorStop(0, 'rgba(255,70,20,.6)'); fg.addColorStop(1, 'rgba(255,70,20,0)'); g.fillStyle = fg; g.fillRect(0, H * 0.35, W, H * 0.65);
      for (let k = 0; k < 15; k++) flameIcon(g, 20 + k * 70, H + 8, 50 + 30 * Math.abs(Math.sin(k * 2.3)), k % 3 ? '#ff4a14' : '#e0102a', 6);
      wordmark(g, W / 2, 86, 560, 100);
      fit(g, URL, 140, W - 90, BODY, '900 '); g.lineJoin = 'round';
      g.fillStyle = '#e0102a'; g.fillText(URL, W / 2 + 8, 228 + 8);
      g.lineWidth = 16; g.strokeStyle = '#0a0405'; g.strokeText(URL, W / 2, 228);
      g.fillStyle = '#fff3e4'; g.fillText(URL, W / 2, 228);
      g.font = `900 34px ${DISPLAY}`; g.lineWidth = 6; g.strokeStyle = '#0a0405'; g.strokeText('SENTÍ LA LIBERTAD  ·  ENVÍOS DISCRETOS', W / 2, 306); g.fillStyle = '#ffd2c0'; g.fillText('SENTÍ LA LIBERTAD  ·  ENVÍOS DISCRETOS', W / 2, 306);
      g.restore();
    }, { aniso: 16 });
  };
  // cinta LED corrida (2048x128, repetible en u): texto en puntos rojos/ámbar
  VT.ticker = function () {
    const W = 2048, H = 128;
    const t = textTex(W, H, (g) => {
      g.fillStyle = '#060203'; g.fillRect(0, 0, W, H);
      const items = ['euforiax.com.ar', '·', 'EFX15 · 15% OFF', '·', 'euforiax.com.ar', '·', 'SENTÍ LA LIBERTAD', '·'];
      g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = `900 78px ${BODY}`;
      const ws = items.map(s => g.measureText(s).width + 50), tot = ws.reduce((a, b) => a + b, 0), k = W / tot;
      let x = 25;
      items.forEach((s, i) => {
        g.save(); g.translate(x, 0); g.scale(k, 1);
        g.shadowColor = '#ff2a1e'; g.shadowBlur = 14; g.fillStyle = /euforiax/.test(s) ? '#ffffff' : i % 4 === 2 ? '#ff8a2a' : '#ff3a2a';
        g.fillText(s, 0, H / 2 + 4); g.restore(); x += ws[i] * k;
      });
      g.shadowBlur = 0; g.fillStyle = 'rgba(0,0,0,.55)';
      for (let y = 0; y < H; y += 6) g.fillRect(0, y + 4, W, 2);
      for (let xx = 0; xx < W; xx += 6) g.fillRect(xx + 4, 0, 2, H);
    }, { repeat: true, aniso: 8 });
    return t;
  };

  // vehículos (1024x512): ploteo lateral de la camioneta EuforiaX, puerta trasera, patentes Mercosur y cartel de taxi
  VT.CAR_UV = {
    wrap: [0, 0.5, 1, 1], rear: [0, 0, 0.5, 0.5],
    plate: (i) => [0.5, 1 - (256 + (i + 1) * 64) / 512, 0.75, 1 - (256 + i * 64) / 512],
    taxi: [0.75, 1 - 320 / 512, 1, 1 - 256 / 512], libre: [0.75, 1 - 384 / 512, 1, 1 - 320 / 512],
  };
  VT.carAtlas = function () {
    return textTex(1024, 512, (g) => {
      // lateral
      g.save(); g.beginPath(); g.rect(0, 0, 1024, 256); g.clip();
      let q = g.createLinearGradient(0, 0, 1024, 0); q.addColorStop(0, '#0a0607'); q.addColorStop(0.55, '#14070a'); q.addColorStop(1, '#b0001c'); g.fillStyle = q; g.fillRect(0, 0, 1024, 256);
      q = g.createLinearGradient(0, 256, 0, 120); q.addColorStop(0, 'rgba(255,80,20,.55)'); q.addColorStop(1, 'rgba(255,80,20,0)'); g.fillStyle = q; g.fillRect(0, 120, 1024, 136);
      for (let k = 0; k < 16; k++) flameIcon(g, 30 + k * 66, 262, 70 + 50 * Math.abs(Math.sin(k * 1.7)), k % 3 ? '#ff4a14' : '#e0102a', 10);
      g.textBaseline = 'middle'; wordmark(g, 420, 92, 640, 110);
      g.textAlign = 'left'; g.font = `800 34px ${BODY}`; g.fillStyle = '#ffffff'; g.fillText('euforiax.com.ar', 110, 176);
      g.font = `900 30px ${DISPLAY}`; g.fillStyle = '#ffd9c8'; g.textAlign = 'right'; g.fillText('SENTÍ LA LIBERTAD', 1000, 176);
      g.fillStyle = '#ff2bd6'; g.fillRect(110, 202, 90, 5);
      g.restore();
      // puertas traseras
      g.save(); g.beginPath(); g.rect(0, 256, 512, 256); g.clip();
      g.fillStyle = '#0c0608'; g.fillRect(0, 256, 512, 256);
      q = g.createLinearGradient(0, 512, 0, 380); q.addColorStop(0, 'rgba(255,60,20,.6)'); q.addColorStop(1, 'rgba(255,60,20,0)'); g.fillStyle = q; g.fillRect(0, 380, 512, 132);
      for (let k = 0; k < 8; k++) flameIcon(g, 30 + k * 64, 518, 60 + 30 * Math.abs(Math.sin(k)), '#ff4a14', 8);
      g.textBaseline = 'middle'; wordmark(g, 256, 340, 400, 64);
      g.textAlign = 'center'; g.font = `900 46px ${DISPLAY}`; g.fillStyle = '#fff'; g.fillText('EFX15 · 15% OFF', 256, 420);
      g.fillStyle = '#000'; g.fillRect(254, 256, 4, 256);
      g.restore();
      // patentes (fondo blanco, franja azul Mercosur)
      ['AE 015 FX', 'EF 069 XX'].forEach((t, i) => {
        const X = 512, Y = 256 + i * 64;
        g.fillStyle = '#f4f4f0'; g.fillRect(X, Y, 256, 64); g.fillStyle = '#123a8c'; g.fillRect(X, Y, 256, 14);
        g.fillStyle = '#fff'; g.font = `700 10px ${BODY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('REPÚBLICA ARGENTINA', X + 128, Y + 7);
        g.fillStyle = '#111'; g.font = `900 38px ${BODY}`; g.fillText(t, X + 128, Y + 40);
        g.strokeStyle = '#111'; g.lineWidth = 3; g.strokeRect(X + 2, Y + 2, 252, 60);
      });
      // cartel de techo del taxi + «LIBRE»
      g.fillStyle = '#f6c71a'; g.fillRect(768, 256, 256, 64); g.fillStyle = '#111'; g.font = `900 44px ${DISPLAY}`; g.textAlign = 'center'; g.fillText('TAXI', 896, 290);
      g.fillStyle = '#1a0406'; g.fillRect(768, 320, 256, 64); g.fillStyle = '#ff2a2a'; g.shadowColor = '#ff2a2a'; g.shadowBlur = 12; g.font = `900 40px ${DISPLAY}`; g.fillText('LIBRE', 896, 354); g.shadowBlur = 0;
    }, { aniso: 8 });
  };
})(typeof window !== 'undefined' ? window : globalThis);
