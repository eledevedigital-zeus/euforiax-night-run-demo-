/* VS_Riders — personajes a pie de EFX Night Run (EuforiaX).  v4
 * Contrato: docs/SPEC-EFX.md. Todo procedural (THREE core), un solo global: window.VS_Riders.
 *
 *   VS_Riders.create(scene, { character }) -> rider { root, update(simState, dt), dispose() }
 *   VS_Riders.preview(container, character) -> { set(character), dispose() }     // canvas propio, baile suave girando
 *   VS_Riders.randomCharacter(seed) -> character
 *   character = { body:'curvy'|'slim'|'athletic'|'broad', skin:0..4, style:'fetish'|'sado'|'gatubela'|'raso'|'harness'|'drag',
 *                 accent:'#hex', hair:{ style, color } }     (opcionales: face:'f'|'m', beard, seed)
 *
 * Cuerpo: UNA malla con piel (SkinnedMesh, 17 huesos) que lleva piel + ropa + calzado fusionados (1 draw call),
 * más cabeza, cara (morphs), accesorios de cabeza y dos manos (morph puño). Piernas y brazos por IK de 2 huesos.
 * Ropa provocativa pero sin desnudos: la pelvis y el pecho siempre van cubiertos (bóxer, lencería, pezoneras, catsuit).
 * El material (piel con dispersión, telas, látex, metal por vértice) y la cabeza vienen del motor de Vans Spot.
 * v4: cuerpos con alturas y proporciones bien distintas, hombros redondeados, ojos grandes con maquillaje por estilo, pelo con volumen (melena que se hamaca),
 *     materiales diferenciados en el shader (látex/charol con barniz, raso con brillo rasante, lentejuelas con destellos, cuero satinado, puntilla calada teñida),
 *     detalles por estilo (hombreras con púas, gorra de cuero, plataformas, látigo, volado y moño, candado, corona) y baile de puerta de 5 s.
 */
(function (global) {
  'use strict';
  var T = global.THREE;
  if (!T) { if (global.console) console.error('[VS_Riders] THREE no está cargado'); return; }

  var PI = Math.PI, TAU = PI * 2;
  var RED = '#D3202F';

  /* ───────────────────────── utilidades ───────────────────────── */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function eio(t) { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function eo(t) { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t); }
  function damp(cur, target, k, dt) { return cur + (target - cur) * (1 - Math.exp(-k * dt)); }
  function angDiff(a, b) { var d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; }
  function env(t, a, b, c, d) { return sstep(a, b, t) - sstep(c, d, t); }      // trapecio suave
  function bump(t, a, b) { return t <= a || t >= b ? 0 : Math.sin(PI * (t - a) / (b - a)); }
  function gauss(d2) { return Math.exp(-d2); }
  // curva por claves [u0,v0,u1,v1,...] con spline de Catmull-Rom (fluida, sin frenar en cada clave)
  function trk(u, k) {
    var n = k.length >> 1, i;
    if (u <= k[0]) return k[1];
    if (u >= k[2 * n - 2]) return k[2 * n - 1];
    for (i = 1; i < n; i++) if (u < k[2 * i]) break;
    var u0 = k[2 * i - 2], u1 = k[2 * i], p1 = k[2 * i - 1], p2 = k[2 * i + 1];
    var p0 = i > 1 ? k[2 * i - 3] : p1, p3 = i < n - 1 ? k[2 * i + 3] : p2;
    var um = i > 1 ? k[2 * i - 4] : u0 - (u1 - u0), up = i < n - 1 ? k[2 * i + 2] : u1 + (u1 - u0);
    var h = u1 - u0, s = (u - u0) / h;
    var m1 = (p2 - p0) / (u1 - um) * h, m2 = (p3 - p1) / (up - u0) * h;
    var s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * p1 + (s3 - 2 * s2 + s) * m1 + (-2 * s3 + 3 * s2) * p2 + (s3 - s2) * m2;
  }
  // ruido suave determinístico (suma de senos) para micro-correcciones de equilibrio
  function wob(t, seed) { return 0.55 * Math.sin(t * 2.3 + seed) + 0.3 * Math.sin(t * 5.1 + seed * 2.7) + 0.15 * Math.sin(t * 9.7 + seed * 5.3); }

  function rng(seed) {
    var a = (seed | 0) ^ 0x9e3779b9;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(r, arr) { return arr[Math.floor(r() * arr.length) % arr.length]; }
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h | 0; }

  var _c1 = new T.Color(), _c2 = new T.Color();
  function col(hex) { return hex instanceof T.Color ? hex.clone() : new T.Color(hex); }
  function shade(hex, f) { var c = col(hex); c.r *= f; c.g *= f; c.b *= f; return c; }
  function mixc(a, b, t) { return col(a).lerp(col(b), t); }
  // las telas muy oscuras se aclaran apenas para que los pliegues y el volumen se lean
  function cloth(hex) { var c = col(hex), l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; if (l < 0.03) c.lerp(_c2.setRGB(0.036, 0.036, 0.042), 1 - l / 0.03); return c; }
  // color natural para barba y cejas: nada de azul/rosa, ni colorado sobre piel oscura
  function naturalHair(hc, skin) {
    var h = {}, c = col(hc), sl = lum(skin); c.getHSL(h);
    if ((h.h > 0.2 && h.s > 0.3) || (h.h < 0.09 && h.s > 0.45 && sl < 0.4) || (sl < 0.2 && h.l > 0.45)) c.set('#1c1410');
    if (lum(c) > sl * 0.55) c.multiplyScalar(clamp(sl * 0.55 / Math.max(1e-3, lum(c)), 0.25, 1));
    if (sl < 0.16) c.set('#0e0b09');
    return c;
  }
  function lum(hex) { var c = col(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }

  /* ───────────────────────── atlas de texturas (un solo canvas) ───────────────────────── */
  // Arriba (1024×1024): puntilla, red, lentejuelas y marca. Abajo (1024×512): piel de la cara, hebras de pelo e iris.
  var FONT = "'Unbounded','Archivo Black',Impact,'Arial Black',sans-serif";
  var AW = 1024, AH = 1536, ATLAS = null, ATLAS_G = null;
  function rect(x, y, w, h, pad) { pad = pad || 0; return [(x + pad) / AW, 1 - (y + h - pad) / AH, (x + w - pad) / AW, 1 - (y + pad) / AH]; }
  var R_BLANK = [6 / AW, 1 - 10 / AH, 10 / AW, 1 - 6 / AH];
  var R_LACE = rect(32, 32, 384, 384, 0);         // puntilla negra (alfa: agujeros reales con DECALF)
  var R_NET = rect(480, 32, 224, 224, 0);         // red de medias
  var R_GLIT = rect(768, 32, 224, 224, 0);        // lentejuelas (aclara y oscurece el color del vértice)
  var R_EFX = rect(32, 480, 512, 80, 0);          // EUFORIAX (elástico del bóxer)
  var R_STV = rect(40, 600, 64, 256, 0), R_STH = rect(140, 600, 256, 64, 0);        // pespunte de las correas (a lo largo en v / en u)
  var R_LEO = rect(480, 320, 224, 224, 0);        // animal print (forro de la capa drag)
  var R_FABRIC = R_BLANK, R_CHECK = R_BLANK, R_VANSW = R_BLANK, R_VANSK = R_BLANK, R_VANSR = R_BLANK, R_MLOGO = R_BLANK, R_TATTOO = R_BLANK;   // (rutas del motor original que acá no se usan)
  var R_FACE = [0, 1, 2, 3, 4].map(function (k) { return rect((k % 4) * 256, 1024 + (k >> 2) * 256, 256, 256, 2); });   // piel y vello facial
  var R_STRAND = rect(256, 1280, 256, 256, 3), R_CURL = rect(512, 1280, 256, 256, 3), R_IRIS = rect(768, 1280, 128, 128, 0);   // hebras, rulo corto, iris
  function drawAtlas(g) {
    var r = rng(77), i, j, x, y, k;
    g.clearRect(0, 0, AW, 1024);
    // ── puntilla: tul hexagonal + flores + ondas (con sangrado alrededor) ──
    g.save(); g.beginPath(); g.rect(20, 20, 408, 408); g.clip();
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1.9; g.lineCap = 'round';
    for (j = -1; j < 30; j++) for (i = -1; i < 30; i++) {
      x = 20 + i * 14 + (j & 1) * 7; y = 20 + j * 12;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 7, y + 4); g.lineTo(x + 7, y + 12); g.moveTo(x + 7, y + 4); g.lineTo(x + 14, y); g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.42)';
    for (j = 0; j < 4; j++) for (i = 0; i < 4; i++) {
      x = 32 + 48 + i * 96 + ((j & 1) ? 48 : 0); y = 32 + 48 + j * 96; if (x > 420) x -= 384;
      for (k = 0; k < 6; k++) { var an = k * TAU / 6 + 0.3; g.beginPath(); g.ellipse(x + Math.cos(an) * 15, y + Math.sin(an) * 15, 12, 6.5, an, 0, TAU); g.fill(); }
      g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill();
      g.lineWidth = 3; g.beginPath(); g.arc(x, y, 31, 0, TAU); g.stroke();
      g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(x, y, 2.6, 0, TAU); g.fill();
      for (k = 0; k < 6; k++) { an = k * TAU / 6 + 0.3; g.beginPath(); g.ellipse(x + Math.cos(an) * 16, y + Math.sin(an) * 16, 5, 1.6, an, 0, TAU); g.fill(); }
      g.restore();
    }
    g.restore();
    // ── red (rombos) ──
    g.save(); g.beginPath(); g.rect(470, 22, 244, 244); g.clip(); g.strokeStyle = 'rgba(8,8,10,0.95)'; g.lineWidth = 3.2;
    for (i = -12; i < 24; i++) { g.beginPath(); g.moveTo(470 + i * 28, 22); g.lineTo(470 + i * 28 + 244, 266); g.stroke(); g.beginPath(); g.moveTo(470 + i * 28 + 244, 22); g.lineTo(470 + i * 28, 266); g.stroke(); }
    g.restore();
    // ── lentejuelas ──
    g.save(); g.beginPath(); g.rect(758, 22, 244, 244); g.clip();
    for (j = 0; j < 31; j++) for (i = 0; i < 31; i++) {
      x = 758 + i * 8 + (j & 1) * 4; y = 22 + j * 8; k = r();
      g.fillStyle = k < 0.3 ? 'rgba(255,255,255,' + (0.25 + r() * 0.55).toFixed(2) + ')' : (k < 0.62 ? 'rgba(0,0,0,' + (0.1 + r() * 0.3).toFixed(2) + ')' : 'rgba(255,255,255,0.06)');
      g.beginPath(); g.arc(x, y, 3.7, 0, TAU); g.fill();
    }
    g.restore();
    // ── pespuntes: dos hileras de puntadas cerca de los cantos ──
    g.fillStyle = 'rgba(176,166,154,0.62)';
    for (i = 0; i < 13; i++) { g.fillRect(40 + 24, 600 + 4 + i * 20, 2, 11); g.fillRect(40 + 38, 600 + 4 + i * 20, 2, 11); g.fillRect(140 + 4 + i * 20, 600 + 6, 11, 2); g.fillRect(140 + 4 + i * 20, 600 + 56, 11, 2); }
    // ── animal print ──
    g.save(); g.beginPath(); g.rect(470, 310, 244, 244); g.clip();
    for (i = 0; i < 90; i++) {
      x = 470 + r() * 244; y = 310 + r() * 244; k = 5 + r() * 7;
      g.fillStyle = 'rgba(120,60,10,0.55)'; g.beginPath(); g.ellipse(x, y, k, k * 0.7, r() * PI, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(8,6,6,0.95)'; g.lineWidth = 3.4; g.beginPath(); g.ellipse(x, y, k + 2, k * 0.7 + 2, r() * PI, r() * 2, r() * 2 + 3.6); g.stroke();
    }
    g.restore();
    // ── marca en el elástico ──
    g.save(); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = "44px " + FONT;
    var txt = 'EUFORIAX', mw = g.measureText(txt + '   ').width, sc = Math.min(1, 250 / mw);
    g.translate(32, 520); g.scale(sc, 1);
    g.fillText(txt, 128 / sc, 0); g.fillText(txt, 384 / sc, 0);
    g.restore();
  }
  function atlas() {
    if (ATLAS) return ATLAS;
    var c = document.createElement('canvas'); c.width = AW; c.height = AH;
    var g = c.getContext('2d');
    drawAtlas(g); drawFaceAtlas(g);
    var tex = new T.CanvasTexture(c);
    if ('colorSpace' in tex && T.SRGBColorSpace !== undefined) tex.colorSpace = T.SRGBColorSpace;
    else if (T.sRGBEncoding !== undefined) tex.encoding = T.sRGBEncoding;
    tex.premultiplyAlpha = true;
    tex.anisotropy = 8;
    ATLAS = tex; ATLAS_G = g;
    try {          // si la tipografía de marca todavía no cargó, redibujar cuando esté
      var d = global.document;
      if (d && d.fonts && d.fonts.load && !d.fonts.check("40px 'Archivo Black'")) {
        d.fonts.load("40px 'Archivo Black'").then(function (f) { if (f && f.length) { drawAtlas(g); tex.needsUpdate = true; } }, function () {});
      }
    } catch (e) { /* sin API de fuentes */ }
    return tex;
  }

  /* ───────────────────────── material único ───────────────────────── */
  // aPbr = (rugosidad, metal) por vértice. El atlas se compone por alfa sobre el color del vértice
  // (alfa 0 = color liso; alfa 1 = textura), así un mismo material sirve para tela, piel, goma, metal y logos.
  var FAB = [0.92, 0], SKIN = [0.6, -1], RUB = [0.74, 0], HAIR = [0.46, 0], GLOSS = [0.26, 0.06], METAL = [0.3, 0.42], PAINT = [0.3, 0.2], SUEDE = [0.98, 0], EYE = [0.08, 0], DECAL = [0.26, 2.06], DECALF = [0.92, 2];
  var MAT = null, RIM = { value: new T.Color('#ffe2b8') }, RIMK = { value: 0.55 }, RIMHD = { value: 0.3 }, FILL = { value: 0.2 };
  function material() {
    if (MAT) return MAT;
    var m = new T.MeshStandardMaterial({ map: atlas(), vertexColors: true, roughness: 1, metalness: 0 });
    m.onBeforeCompile = function (sh) {
      var hd = !!(global.VS_FX && global.VS_FX.on); sh.uniforms.uRim = RIM; sh.uniforms.uRimK = hd ? RIMHD : RIMK; sh.uniforms.uFill = FILL;
      sh.vertexShader = 'attribute vec2 aPbr;\nvarying vec2 vPbr;\nvarying vec3 vBP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPbr = aPbr; vBP = position;');
      var f = 'varying vec2 vPbr;\nvarying vec3 vBP;\nuniform vec3 uRim;\nuniform float uRimK;\nuniform float uFill;\n' + sh.fragmentShader;
      var uvName = (T.ShaderChunk && T.ShaderChunk.map_fragment && T.ShaderChunk.map_fragment.indexOf('vMapUv') >= 0) ? 'vMapUv' : 'vUv';
      f = f.replace('#include <map_fragment>', '');
      f = f.replace('#include <color_fragment>', '#include <color_fragment>\n#ifdef USE_MAP\n vec4 txl = texture2D( map, ' + uvName + ' );\n if ( vPbr.y > 1.5 && txl.a < 0.12 ) discard; diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - txl.a ) + txl.rgb;\n#endif');
      f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp( vPbr.x, 0.04, 1.0 );');
      f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = max( vPbr.y > 1.5 ? vPbr.y - 2.0 : vPbr.y, 0.0 );');
      var line = 'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;';
      if (f.indexOf(line) >= 0) {
        f = f.replace(line, line + '\n float rimF = 1.0 - clamp( dot( normalize( vViewPosition ), normal ), 0.0, 1.0 );\n rimF = rimF * rimF * rimF * ( 0.35 + 0.65 * clamp( normal.y * 0.5 + 0.5, 0.0, 1.0 ) );\n outgoingLight += uRim * ( 0.3 + 0.7 * diffuseColor.rgb ) * rimF * uRimK;\n outgoingLight += ( diffuseColor.rgb + vec3( 0.02 ) ) * uFill * ( 0.55 + 0.45 * clamp( normal.y * 0.5 + 0.5, 0.0, 1.0 ) + 0.5 * rimF );\n float skF = step( vPbr.y, -0.5 );\n outgoingLight += skF * diffuseColor.rgb * vec3( 0.235, 0.078, 0.042 ) * ( 0.75 + 0.6 * ( 1.0 - clamp( dot( normalize( vViewPosition ), normal ), 0.0, 1.0 ) ) );' + ['',' vec3 mV = normalize( vViewPosition ); vec3 mR = reflect( -mV, normal ); float mNV = clamp( dot( mV, normal ), 0.0, 1.0 ); float mFr = pow( 1.0 - mNV, 5.0 );',' float isLx = step( vPbr.x, 0.2 ) * step( 0.08, vPbr.y ) * step( vPbr.y, 0.14 );',' float isSat = step( abs( vPbr.x - 0.36 ), 0.012 ) * step( abs( vPbr.y - 0.16 ), 0.012 );',' float isSeq = step( abs( vPbr.x - 0.3 ), 0.012 ) * step( abs( vPbr.y - 0.5 ), 0.012 );',' float isLe = step( abs( vPbr.x - 0.52 ), 0.012 ) * step( abs( vPbr.y - 0.04 ), 0.012 );',' float h1 = pow( max( dot( mR, vec3( -0.42, 0.68, 0.6 ) ), 0.0 ), 110.0 ); float h2 = pow( max( dot( mR, vec3( 0.72, 0.3, 0.63 ) ), 0.0 ), 36.0 ); float h3 = smoothstep( 0.72, 0.97, mR.y );',' outgoingLight += isLx * ( vec3( 1.5 ) * h1 + ( vec3( 0.35 ) + 0.65 * uRim ) * h2 * 0.8 + vec3( 0.16 ) * h3 + ( vec3( 0.3 ) + 0.5 * uRim ) * ( 0.04 + 0.96 * mFr ) * 0.75 );',' outgoingLight += isSat * ( diffuseColor.rgb + vec3( 0.05 ) ) * ( 1.1 * pow( 1.0 - mNV, 2.2 ) + 0.55 * pow( max( dot( mR, vec3( -0.42, 0.68, 0.6 ) ), 0.0 ), 7.0 ) );',' outgoingLight += isLe * ( vec3( 0.05 ) + 0.2 * uRim ) * pow( 1.0 - mNV, 3.0 ) + isLe * vec3( 0.1 ) * pow( max( dot( mR, vec3( -0.42, 0.68, 0.6 ) ), 0.0 ), 14.0 );',' vec3 sq = floor( vBP * 190.0 ); float sh1 = fract( sin( dot( sq, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );',' float gl = pow( max( 0.0, sin( sh1 * 40.0 + dot( mR, vec3( 9.0, 7.0, 5.0 ) ) * ( 1.0 + sh1 ) ) ), 24.0 );',' outgoingLight += isSeq * gl * ( vec3( 0.9 ) + 1.4 * diffuseColor.rgb );'].join('\n'));
      }
      if (hd) {          // calidad alta: trama y arrugas en la tela, poros y rubor en la piel, mechones en el pelo
        sh.vertexShader = sh.vertexShader.replace('attribute vec2 aPbr;', 'attribute vec2 aPbr;\nvarying vec3 vPO;').replace(' vPbr = aPbr;', ' vPbr = aPbr; vPO = position;');
        f = f.replace('void main() {', ['varying vec3 vPO;',
          'float rh(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}',
          'float rn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(rh(i),rh(i+vec3(1,0,0)),f.x),mix(rh(i+vec3(0,1,0)),rh(i+vec3(1,1,0)),f.x),f.y),mix(mix(rh(i+vec3(0,0,1)),rh(i+vec3(1,0,1)),f.x),mix(rh(i+vec3(0,1,1)),rh(i+vec3(1,1,1)),f.x),f.y),f.z);}',
          'float wr(vec3 p){float a=rn(p*vec3(15.,21.,15.)+rn(p*7.)*2.2);float b=rn(p*vec3(40.,52.,40.)+a*2.);return abs(a-.5)*1.5+b*.28;}',
          'vec3 pert(vec3 n,float h){vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);vec3 r1=cross(dy,n),r2=cross(n,dx);float det=dot(dx,r1);vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);return normalize(abs(det)*n-g);}', 'void main() {'].join('\n'));
        f = f.replace('#include <normal_fragment_maps>', ['#include <normal_fragment_maps>',
          'float isSk=step(vPbr.y,-.5);float isCl=(1.-isSk)*step(.86,vPbr.x)*step(vPbr.y,1.5);float isHa=(1.-isSk)*step(abs(vPbr.x-.46),.02);float isDen=isCl*step(abs(vPbr.x-.9),.008);',
          '{float w=wr(vPO);vec3 pd=vec3(vPO.x*8.+vPO.y*3.5,vPO.y*5.-abs(vPO.x)*9.,vPO.z*8.);float dr=rn(pd)+.45*rn(pd*2.3+4.);float weave=isDen>.5?sin((vPO.x+vPO.y*1.6+vPO.z)*1500.)*.5+.5:(sin(vPO.x*1300.)*sin(vPO.y*1300.)+sin(vPO.z*1300.)*sin(vPO.y*1300.+1.))*.5;',
          ' float lod=1.-smoothstep(.25,1.,fwidth(vPO.y)*520.);normal=pert(normal,isCl*(mix(dr*.0095,w*.0105,isDen)+weave*.00045*lod)+isSk*rn(vPO*330.)*.00055*lod+isHa*(rn(vec3(vPO.x*300.,vPO.y*10.,vPO.z*300.))*.003));',
          ' float fz=1.-clamp(dot(normalize(vViewPosition),normal),0.,1.);diffuseColor.rgb*=1.-isCl*mix(smoothstep(.55,.15,dr)*.10,smoothstep(.42,.05,w)*.16,isDen)+isCl*weave*.05*lod;',
          ' diffuseColor.rgb+=isCl*diffuseColor.rgb*pow(fz,3.)*.35;',
          ' float bl=rn(vPO*26.)-.5;diffuseColor.rgb*=1.+isSk*vec3(.10,-.03,-.06)*bl*1.6+isSk*(rn(vPO*210.)-.5)*.07;diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.93,1.,1.16),isSk);',
          ' diffuseColor.rgb*=1.+isHa*(rn(vec3(vPO.x*260.,vPO.y*7.,vPO.z*260.))-.5)*.7;roughnessFactor=mix(roughnessFactor,.52+rn(vPO*120.)*.14,isSk);}'].join('\n'));
        f = f.replace('outgoingLight += skF * diffuseColor.rgb * vec3( 0.235, 0.078, 0.042 )', 'outgoingLight += skF * diffuseColor.rgb * vec3( 0.085, 0.026, 0.014 )');
      }
      sh.fragmentShader = f;
    };
    m.envMapIntensity = 0.55;
    m.customProgramCacheKey = function () { return 'vs-rider-v5'; };
    MAT = m;
    return m;
  }
  /* ───────────────────────── geometría: constructor con fusión ───────────────────────── */
  var _m4 = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _v = new T.Vector3(), _s = new T.Vector3(), _c = new T.Color();
  var UPV = new T.Vector3(0, 1, 0);

  function Builder() { this.P = []; this.N = []; this.C = []; this.U = []; this.B = []; this.I = []; this.n = 0; }
  // o: {c: color | function(v3, outColor), p:[x,y,z], r:[x,y,z], s:n|[x,y,z], m:Matrix4, pbr:[rug,metal], uv:rect, uvFn:function(v3,out2)}
  Builder.prototype.add = function (g, o) {
    o = o || {};
    if (o.p || o.r || o.s != null) {
      var p = o.p || [0, 0, 0], r = o.r || [0, 0, 0], s = o.s == null ? 1 : o.s;
      if (typeof s === 'number') s = [s, s, s];
      _e.set(r[0], r[1], r[2], 'XYZ'); _q.setFromEuler(_e);
      _m4.compose(_v.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
      g.applyMatrix4(_m4);
    }
    if (o.m) g.applyMatrix4(o.m);
    var pa = g.attributes.position.array, na = g.attributes.normal.array, ua = g.attributes.uv ? g.attributes.uv.array : null;
    var n = pa.length / 3, k, base = this.n, pbr = o.pbr || FAB, uv = o.uv, fn = typeof o.c === 'function' ? o.c : null;
    if (o.raw) {          // geometría ya armada por otro Builder: copiar atributos tal cual
      var ca = g.attributes.color.array, ba = g.attributes.aPbr.array;
      for (k = 0; k < n; k++) {
        this.P.push(pa[k * 3], pa[k * 3 + 1], pa[k * 3 + 2]); this.N.push(na[k * 3], na[k * 3 + 1], na[k * 3 + 2]);
        this.C.push(ca[k * 3], ca[k * 3 + 1], ca[k * 3 + 2]); this.U.push(ua[k * 2], ua[k * 2 + 1]); this.B.push(ba[k * 2], ba[k * 2 + 1]);
      }
      var ir = g.index.array; for (k = 0; k < ir.length; k++) this.I.push(base + ir[k]);
      this.n += n; g.dispose(); return this;
    }
    var cr = 1, cg = 1, cb = 1;
    if (!fn) { var cc = o.c instanceof T.Color ? o.c : _c.set(o.c || '#ffffff'); cr = cc.r; cg = cc.g; cb = cc.b; }
    var bu = (R_BLANK[0] + R_BLANK[2]) / 2, bv = (R_BLANK[1] + R_BLANK[3]) / 2;
    for (k = 0; k < n; k++) {
      var x = pa[k * 3], y = pa[k * 3 + 1], z = pa[k * 3 + 2];
      this.P.push(x, y, z); this.N.push(na[k * 3], na[k * 3 + 1], na[k * 3 + 2]);
      if (fn) { _c.setRGB(1, 1, 1); fn(_v.set(x, y, z), _c, ua ? ua[k * 2] : 0, ua ? ua[k * 2 + 1] : 0); this.C.push(_c.r, _c.g, _c.b); }
      else this.C.push(cr, cg, cb);
      if (uv) {
        var uu = ua ? ua[k * 2] : 0, vv = ua ? ua[k * 2 + 1] : 0;
        if (o.uvFn) { var t2 = o.uvFn(_v.set(x, y, z)); uu = t2[0]; vv = t2[1]; }
        this.U.push(uv[0] + (uv[2] - uv[0]) * uu, uv[1] + (uv[3] - uv[1]) * vv);
      } else this.U.push(bu, bv);
      this.B.push(pbr[0], pbr[1]);
    }
    if (g.index) { var ia = g.index.array; for (k = 0; k < ia.length; k++) this.I.push(base + ia[k]); }
    else for (k = 0; k < n; k++) this.I.push(base + k);
    this.n += n;
    g.dispose();
    return this;
  };
  Builder.prototype.build = function () {
    var out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(this.P, 3));
    out.setAttribute('normal', new T.Float32BufferAttribute(this.N, 3));
    out.setAttribute('color', new T.Float32BufferAttribute(this.C, 3));
    out.setAttribute('uv', new T.Float32BufferAttribute(this.U, 2));
    out.setAttribute('aPbr', new T.Float32BufferAttribute(this.B, 2));
    out.setIndex(this.n > 65535 ? new T.Uint32BufferAttribute(this.I, 1) : new T.Uint16BufferAttribute(this.I, 1));
    out.computeBoundingSphere();
    return out;
  };
  Builder.prototype.mesh = function (name) { var m = new T.Mesh(this.build(), material()); m.castShadow = true; m.receiveShadow = false; if (name) m.name = name; return m; };

  // normales suaves soldando vértices coincidentes (costuras de lathe/esfera, polos)
  function smooth(g) {
    g.computeVertexNormals();
    var p = g.attributes.position, n = g.attributes.normal, map = {}, i, key, a, q = 20000;
    for (i = 0; i < p.count; i++) {
      key = Math.round(p.getX(i) * q) + '_' + Math.round(p.getY(i) * q) + '_' + Math.round(p.getZ(i) * q);
      a = map[key]; if (!a) a = map[key] = [0, 0, 0, []];
      a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); a[3].push(i);
    }
    for (key in map) {
      a = map[key];
      var l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1;
      for (i = 0; i < a[3].length; i++) n.setXYZ(a[3][i], a[0] / l, a[1] / l, a[2] / l);
    }
    return g;
  }
  // esculpir: fn(v3, u, v) modifica el vértice; después recalcula normales suaves
  function sculpt(g, fn) {
    var p = g.attributes.position, uv = g.attributes.uv, i;
    for (i = 0; i < p.count; i++) {
      _v.set(p.getX(i), p.getY(i), p.getZ(i));
      fn(_v, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      p.setXYZ(i, _v.x, _v.y, _v.z);
    }
    return smooth(g);
  }
  function sph(r, ws, hs) { return new T.SphereGeometry(r, ws || 16, hs || 12); }
  function ell(rx, ry, rz, ws, hs) { var g = new T.SphereGeometry(1, ws || 14, hs || 10); g.scale(rx, ry, rz); return g; }
  function cyl(rt, rb, h, s, open) { return new T.CylinderGeometry(rt, rb, h, s || 14, 1, !!open); }
  function tor(r, t, rs, ts, arc) { return new T.TorusGeometry(r, t, rs || 8, ts || 20, arc || TAU); }
  // perfil [[y, r], ...] -> puntos densos (spline) para LatheGeometry
  function prof(pts, rows) {
    var cv = new T.SplineCurve(pts.map(function (p) { return new T.Vector2(p[1], p[0]); }));
    var out = cv.getPoints(rows || 16), i;
    for (i = 0; i < out.length; i++) if (out[i].x < 1e-4) out[i].x = 1e-4;
    out[0].x = pts[0][1] < 1e-3 ? 1e-4 : out[0].x; out[out.length - 1].x = pts[pts.length - 1][1] < 1e-3 ? 1e-4 : out[out.length - 1].x;
    return out;
  }
  function lathe(pts, radial, rows, phi0, phiLen) { return new T.LatheGeometry(prof(pts, rows), radial || 16, phi0 || 0, phiLen == null ? TAU : phiLen); }
  // cápsula a lo largo de +Y desde 0 hasta len, radios r0 (abajo) y r1 (arriba)
  function capsule(len, r0, r1, radial, mid) {
    var pts = [[-r0, 0], [-r0 * 0.72, r0 * 0.70], [0, r0]];
    if (mid) for (var i = 0; i < mid.length; i++) pts.push([len * mid[i][0], mid[i][1]]);
    pts.push([len, r1], [len + r1 * 0.72, r1 * 0.70], [len + r1, 0]);
    return lathe(pts, radial || 14, 14 + (mid ? mid.length * 3 : 0));
  }
  // tubo suave por una lista de puntos; radio fijo o función de t (0..1); con tapas esféricas
  function tubeGeo(points, radius, radial, segs) {
    var cv = new T.CatmullRomCurve3(points.map(function (p) { return p.isVector3 ? p : new T.Vector3(p[0], p[1], p[2]); }), false, 'centripetal');
    segs = segs || points.length * 4; radial = radial || 8;
    var g = new T.TubeGeometry(cv, segs, 1, radial, false);
    var p = g.attributes.position, n = g.attributes.normal, i, j, rf = typeof radius === 'function' ? radius : null;
    var c = new T.Vector3();
    for (i = 0; i <= segs; i++) {
      cv.getPointAt(i / segs, c);
      var rr = rf ? rf(i / segs) : radius;
      for (j = 0; j <= radial; j++) {
        var k = i * (radial + 1) + j;
        p.setXYZ(k, c.x + n.getX(k) * rr, c.y + n.getY(k) * rr, c.z + n.getZ(k) * rr);
      }
    }
    return g;
  }
  function tube(b, points, radius, o, radial, segs, caps) {
    var pts = points.map(function (p) { return p.isVector3 ? p : new T.Vector3(p[0], p[1], p[2]); });
    b.add(tubeGeo(pts, radius, radial, segs), o);
    if (caps !== false) {
      var r0 = typeof radius === 'function' ? radius(0) : radius, r1 = typeof radius === 'function' ? radius(1) : radius;
      var oo = { c: o.c, pbr: o.pbr };
      b.add(sph(r0, Math.min(8, radial || 8), 4), { c: oo.c, pbr: oo.pbr, p: [pts[0].x, pts[0].y, pts[0].z] });
      b.add(sph(r1, Math.min(8, radial || 8), 4), { c: oo.c, pbr: oo.pbr, p: [pts[pts.length - 1].x, pts[pts.length - 1].y, pts[pts.length - 1].z] });
    }
  }
  // tubo recto entre dos puntos (cuadro de la bici, rayos)
  function rod(b, a, c, r, o, radial, r2) {
    var d = new T.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]), l = d.length(); d.normalize();
    var q = new T.Quaternion().setFromUnitVectors(UPV, d), g = new T.CylinderGeometry(r2 == null ? r : r2, r, l, radial || 12, 1, true);
    var m = new T.Matrix4().compose(new T.Vector3((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2), q, new T.Vector3(1, 1, 1));
    b.add(g, { c: o.c, pbr: o.pbr, m: m, uv: o.uv });
  }
  // caja redondeada (esquinas suaves, normales analíticas)
  function rbox(w, h, d, r, seg) {
    seg = seg || 3;
    var g = new T.BoxGeometry(w, h, d, seg, seg, seg), p = g.attributes.position, n = g.attributes.normal, i;
    var hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
    for (i = 0; i < p.count; i++) {
      var x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      var cx = clamp(x, -hx, hx), cy = clamp(y, -hy, hy), cz = clamp(z, -hz, hz);
      var dx = x - cx, dy = y - cy, dz = z - cz, l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      p.setXYZ(i, cx + dx / l * r, cy + dy / l * r, cz + dz / l * r); n.setXYZ(i, dx / l, dy / l, dz / l);
    }
    return g;
  }
  // parche curvo sobre una superficie de revolución esculpida (para logos): reutiliza perfil + deformación
  function patch(pts, rows, radial, phi0, phiLen, fn, off) {
    var g = new T.LatheGeometry(pts, radial, phi0, phiLen);
    if (fn) sculpt(g, fn);
    var p = g.attributes.position, n = g.attributes.normal, i;
    for (i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * off, p.getY(i) + n.getY(i) * off, p.getZ(i) + n.getZ(i) * off);
    return g;
  }
  // tramo de un perfil denso entre dos alturas, remuestreado (para parches de logos)
  function bandOf(pf, y0, y1, n) {
    var out = [], i, j;
    for (i = 0; i <= n; i++) {
      var y = y0 + (y1 - y0) * i / n, r = null;
      for (j = 0; j < pf.length - 1; j++) { var a = pf[j], b = pf[j + 1]; if (b.y > a.y && a.y <= y && b.y >= y) r = a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y); }
      out.push(new T.Vector2(r == null ? pf[0].x : r, y));
    }
    return out;
  }
  function flipFaces(g) { var ix = g.index.array, k, t; for (k = 0; k < ix.length; k += 3) { t = ix[k]; ix[k] = ix[k + 1]; ix[k + 1] = t; } g.index.needsUpdate = true; g.computeVertexNormals(); return g; }
  // asegura caras hacia afuera respecto de un centro
  function outward(g, cx, cy, cz) {
    g.computeVertexNormals();
    var p = g.attributes.position, n = g.attributes.normal, s = 0, i;
    for (i = 0; i < p.count; i++) s += n.getX(i) * (p.getX(i) - cx) + n.getY(i) * (p.getY(i) - cy) + n.getZ(i) * (p.getZ(i) - cz);
    if (s < 0) flipFaces(g);
    return g;
  }
  /* ───────────────────────── cabeza ───────────────────────── */
  var HR = 0.124, HCY = 0.143, HCZ = 0.014;       // radio y centro del cráneo (origen = base del cuello)
  var ES = 1.3, EYE_Y = -0.003, EYE_X = 0.0335, MOUTH_Y = -0.0815;       // medidas de la cara en metros, desde HCY
  var WID_M = [-1, 0.8, -0.95, 0.75, -0.85, 0.67, -0.65, 0.615, -0.4, 0.635, -0.1, 0.66, 0.2, 0.685, 0.5, 0.7, 1, 0.68];
  var WID_F = [-1, 0.68, -0.95, 0.63, -0.85, 0.565, -0.65, 0.565, -0.4, 0.61, -0.1, 0.642, 0.2, 0.655, 0.5, 0.672, 1, 0.665];
  var NOSE_H = [-0.07, 0, -0.0655, 0.0005, -0.0605, 0.005, -0.0555, 0.0165, -0.049, 0.0212, -0.042, 0.0222, -0.03, 0.0178, -0.015, 0.0118, 0, 0.0068, 0.012, 0.003, 0.026, 0];
  var NOSE_W = [-0.07, 0.009, -0.058, 0.0105, -0.048, 0.0112, -0.038, 0.0098, -0.02, 0.0078, 0, 0.0062, 0.026, 0.007];
  // variaciones de cara (se fijan al armar cada cabeza): ancho de mandíbula, nariz, pómulos
  var FV = { jaw: 0, nw: 1, nh: 1, ck: 1, brow: 1 };
  function g2(a, sa, b, sb) { return Math.exp(-(a * a) / (sa * sa) - (b * b) / (sb * sb)); }
  // superficie de la cabeza para una dirección unitaria; k = factor de radio extra (pelo, gorros)
  function headPoint(nx, ny, nz, fem, out, k) {
    k = k == null ? 1 : k;
    var sg = nx < 0 ? -1 : 1, front = nz > 0 ? nz : 0, low = sstep(0.05, -0.95, ny);
    var sx = trk(ny, fem ? WID_F : WID_M) * (1 + FV.jaw * sstep(-0.2, -0.6, ny)) * (nz < 0 ? 1 - 0.16 * low * Math.min(1, -nz * 1.6) : 1 - 0.05 * sstep(0.35, 0.9, nz) * sstep(-0.7, -0.2, ny));
    var x = nx * HR * sx, y = ny * HR * (ny < 0 ? (fem ? 0.995 : 1.06) : 0.97), z;
    if (nz < 0) z = nz * HR * (0.95 - 0.36 * low);
    else z = HR * 0.8 * Math.pow(nz, lerp(0.8, 0.62, low)) + HR * 0.12 * low * front;
    y += HR * 0.3 * sstep(-0.6, -0.95, ny) * sstep(0.42, -0.35, nz);                                   // la mandíbula sube hacia la oreja
    if (nz > 0.1) {
      var w = sstep(0.1, 0.4, nz), ax = Math.abs(x), yy = y, d = 0;
      d -= (fem ? 0.0085 : 0.0095) * g2(ax - EYE_X, 0.0215, yy - 0.0, 0.0155);                         // cuenca del ojo
      d -= 0.0045 * g2(ax - 0.0155, 0.007, yy - 0.002, 0.011);                                         // rincón junto a la nariz
      d += (fem ? 0.0022 : 0.0058 * FV.brow) * Math.exp(-Math.pow((yy - 0.021 - 0.004 * sstep(0.01, 0.04, ax)) / 0.0085, 2)) * sstep(0.062, 0.035, ax) * (1 - 0.35 * g2(x, 0.011, 0, 1));
      d += 0.0045 * FV.ck * g2(ax - 0.046, 0.017, yy + 0.034, 0.016);                                  // pómulo
      x += sg * (fem ? 0.0022 : 0.0032) * FV.ck * g2(ax - 0.064, 0.02, yy + 0.026, 0.018);
      d -= (fem ? 0.0022 : 0.0038) * g2(ax - 0.044, 0.014, yy + 0.07, 0.018);                          // hueco de la mejilla
      var nh = yy < -0.07 || yy > 0.026 ? 0 : trk(yy, NOSE_H) * (fem ? 0.86 : 1) * FV.nh, nw = trk(clamp(yy, -0.07, 0.026), NOSE_W) * (fem ? 0.86 : 1) * FV.nw;
      if (nh > 0) d += nh * Math.exp(-Math.pow(ax / nw, 2.5));
      d += (fem ? 0.0072 : 0.0088) * g2(ax - (fem ? 0.0112 : 0.0132) * FV.nw, 0.0048, yy + 0.0515, 0.0068);   // aletas
      d -= 0.0012 * g2(ax - (fem ? 0.0185 : 0.021), 0.004, yy + 0.058, 0.012);                                 // surco nasolabial
      d += 0.0062 * g2(x, 0.026, yy + 0.083, 0.02);                                                    // boca
      d -= 0.0016 * g2(x, 0.003, yy + 0.07, 0.004);                                                    // filtrum
      d -= 0.0026 * g2(x, 0.02, yy - MOUTH_Y, 0.004);
      d -= 0.0048 * g2(x, 0.02, yy + 0.1015, 0.0065);                                                  // surco bajo el labio
      d += (fem ? 0.0052 : 0.0082) * g2(x, 0.021, yy + 0.119, 0.013);                                  // mentón
      z += d * w;
    }
    out.set(x * k, HCY + y * k, HCZ + z * k);
    return out;
  }
  function faceDir(yaw, el, out) { var ce = Math.cos(el); return out.set(Math.sin(yaw) * ce, Math.sin(el), Math.cos(yaw) * ce); }
  var _hd = new T.Vector3(), _hp = new T.Vector3();
  function facePt(yaw, el, fem, k) { faceDir(yaw, el, _hd); return headPoint(_hd.x, _hd.y, _hd.z, fem, new T.Vector3(), k); }
  // punto de la cara a partir de x,y en metros (frente)
  function faceAt(x, y, fem, dz) {
    var nx = clamp(x / (HR * 0.64), -0.95, 0.95), ny = clamp(y / HR, -0.98, 0.98), o = new T.Vector3(), i, l;
    for (i = 0; i < 9; i++) {
      l = nx * nx + ny * ny; if (l > 0.985) { l = Math.sqrt(0.985 / l); nx *= l; ny *= l; }
      headPoint(nx, ny, Math.sqrt(1 - nx * nx - ny * ny), fem, o, 1);
      nx += (x - o.x) / (HR * 0.66); ny += (y - (o.y - HCY)) / HR;
    }
    o.x = x; o.y = HCY + y; o.z += dz || 0; return o;
  }
  // línea de nacimiento del pelo (altura de la dirección según el ángulo: 0 = frente, PI = nuca)
  var HLINE = [0, 0.64, 0.3, 0.665, 0.55, 0.7, 0.8, 0.58, 1.0, 0.38, 1.12, 0.2, 1.25, 0.02, 1.36, -0.06, 1.5, 0.2, 1.85, 0.24, 2.05, -0.05, 2.25, -0.38, 2.7, -0.55, PI, -0.6];
  function hairline(az, hs) { az = Math.min(PI, Math.abs(az)); return Math.max(trk(az, HLINE), (hs === 'ponytail' || hs === 'bun' || hs === 'braids') ? lerp(-1, 0.2, sstep(1.95, 1.8, az)) : -1) + 0.012 * Math.sin(az * 31) + 0.008 * Math.sin(az * 57 + 1) - (hs === 'bob' ? 0.04 * sstep(0.8, 0.2, az) : 0); }

  // cáscara de pelo pegada al cráneo: base sobre la que van los mechones
  function hairShell(hs, fem, covered, fade) {
    var afro = hs === 'afro', curly = hs === 'curly', g = sph(1, 56, 38), M = [], Z = [];
    var thick = { buzz: 0.0025, short: 0.009, curly: 0.02, afro: 0.052, long: 0.009, bob: 0.011, ponytail: 0.006, braids: 0.006, bun: 0.006 }[hs] || 0.008;
    if (covered) thick = Math.min(thick, afro || curly ? 0.014 : 0.006);
    var p = g.attributes.position, uvA = g.attributes.uv, i, ix = g.index.array, keep = [];
    for (i = 0; i < p.count; i++) {
      var nx = p.getX(i), ny = p.getY(i), nz = p.getZ(i), az = Math.atan2(nx, nz), yT = hairline(az, hs), m = sstep(yT - 0.05, yT + 0.05, ny), t = thick;
      if (afro || curly) { t *= lerp(0.45, 1, sstep(yT, yT + 0.5, ny)) * (1 + 0.12 * Math.sin(nx * 19 + 3 * ny) * Math.sin(ny * 17 + nz * 4) * Math.sin(nz * 18)); if (!covered) t += (afro ? 0.016 : 0.01) * sstep(0.2, 0.9, ny); }
      else if (hs === 'short') t *= fade ? lerp(0.22, 1.1, sstep(0.0, 0.62, ny)) : lerp(0.6, 1.1, sstep(0, 0.6, ny));
      else if (hs !== 'buzz') t += 0.0012 * Math.sin(Math.atan2(nx, nz) * 28) * sstep(0.95, 0.6, ny);
      if (covered) t = lerp(t, 0.004, sstep(0.18, 0.42, ny));
      headPoint(nx, ny, nz, fem, _v, 0.975 + m * (0.028 + t / HR));
      p.setXYZ(i, _v.x, _v.y, _v.z); M.push(m); Z.push(ny - yT);
      var fu = (az + PI) / TAU * 14; fu -= 2 * Math.floor(fu / 2); if (fu > 1) fu = 2 - fu;
      uvA.setXY(i, fu, clamp((ny + 1) / 2, 0, 1));
    }
    for (i = 0; i < ix.length; i += 3) if (Math.max(M[ix[i]], M[ix[i + 1]], M[ix[i + 2]]) > 0.004) keep.push(ix[i], ix[i + 1], ix[i + 2]);
    g.setIndex(keep); smooth(g); g.userData.z = Z; return g;
  }
  // masa de pelo con volumen (melena, carré): esfera esculpida arriba y cortina cilíndrica hacia abajo, con hueco para la cara
  function hairMass(b, hc, o) {
    var hi = mixc(hc, '#ffffff', 0.22), lo = shade(hc, 0.5), cy = HCY + 0.018, cz = HCZ - 0.012, g = sph(1, 44, 30), uv = g.attributes.uv, i;
    for (i = 0; i < uv.count; i++) uv.setXY(i, fold(uv.getX(i) * 12), clamp(uv.getY(i) * 1.1, 0, 1));
    sculpt(g, function (v) {
      var az = Math.atan2(v.x, v.z), el = Math.asin(clamp(v.y, -1, 1)), aa = Math.abs(az), back = sstep(0.75, 1.7, aa);
      var face = sstep(o.fa1, o.fa0, aa) * sstep(0.7, 0.46, el + 0.08 * Math.cos(az * 1.5));
      var R = o.base + o.top * sstep(0.1, 0.95, el) + o.side * back * sstep(0.7, -0.2, el);
      R += o.wave * Math.sin(az * 7 + el * 5) * Math.sin(el * 8 - az * 2) + o.wave * 0.4 * Math.sin(az * 23 + 1) * sstep(0.9, 0.3, el);
      if (el >= 0) { R = lerp(R, 0.08, face); v.multiplyScalar(R); }
      else {
        var k = clamp(-el / (PI / 2), 0, 1), L = o.len * lerp(o.front, 1, back) * (1 + 0.07 * Math.sin(az * 9)), rh = R * (1 + o.flare * Math.sin(PI * Math.min(1, k * 1.15))) * (k < 0.8 ? 1 : Math.sqrt(Math.max(0, 1 - Math.pow((k - 0.8) / 0.2, 2))));
        rh += o.wave * 1.6 * Math.sin(az * 11 + k * 9) * k;
        rh = lerp(rh, 0.03, face); L = lerp(L, 0.02, face);
        v.set(Math.sin(az) * rh, -L * Math.pow(k / 0.8 > 1 ? 1 : k / 0.8, 0.85) - (k > 0.8 ? 0.012 * (k - 0.8) / 0.2 : 0), Math.cos(az) * rh - o.sweep * k);
      }
      v.x *= o.sx || 0.9; v.y += cy; v.z += cz;
    });
    b.add(g, { pbr: [0.5, 0], uv: R_STRAND, c: function (v, c) { var az = Math.atan2(v.x, v.z - cz), n = Math.sin(az * 9 + v.y * 14) * 0.6 + 0.4 * Math.sin(az * 31 + v.y * 5); c.copy(hc).lerp(n > 0 ? hi : lo, Math.abs(n) * 0.42); c.multiplyScalar(0.72 + 0.4 * sstep(-0.12, 0.26, v.y)); } });
  }
  // mechón: cinta gruesa con punta fina; pts = recorrido, normal de afuera desde o.cen
  var _t1 = new T.Vector3(), _t2 = new T.Vector3();
  function lock(b, pts, wd, th, o, segs, rad, u0) {
    var cv = new T.CatmullRomCurve3(pts, false, 'centripetal'), P = [], U = [], I = [], i, j, c = new T.Vector3(), cen = o.cen || new T.Vector3(0, HCY, HCZ);
    rad = rad || 5; segs = segs || 5;
    for (i = 0; i <= segs; i++) {
      var t = i / segs; cv.getPoint(t, c); cv.getTangent(t, _t1);
      _t2.copy(c).sub(cen); _t2.addScaledVector(_t1, -_t2.dot(_t1)).normalize(); _t1.cross(_t2).normalize();
      var w = wd * (o.prof ? o.prof(t) : (0.55 + 0.45 * Math.sin(PI * Math.min(1, t * 1.2 + 0.1))) * (1 - 0.92 * Math.pow(t, 3.2))), h = th * (1 - 0.85 * Math.pow(t, 2.5));
      for (j = 0; j < rad; j++) { var a = j / (rad - 1) * PI, cx = Math.cos(a) * w, sy = Math.sin(a) * h - h * 0.25; P.push(c.x + _t1.x * cx + _t2.x * sy, c.y + _t1.y * cx + _t2.y * sy, c.z + _t1.z * cx + _t2.z * sy); U.push((u0 || 0) + 0.3 * j / (rad - 1), 1 - t); }
    }
    for (i = 0; i < segs; i++) for (j = 0; j < rad - 1; j++) { var q = i * rad + j; I.push(q, q + 1, q + rad, q + 1, q + rad + 1, q + rad); }
    var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
    var n = g.attributes.normal, k = (segs >> 1) * rad + (rad >> 1); cv.getPoint((segs >> 1) / segs, c); c.sub(cen);
    if (n.getX(k) * c.x + n.getY(k) * c.y + n.getZ(k) * c.z < 0) flipFaces(g);          // mirar hacia afuera
    b.add(g, { c: o.c, pbr: o.pbr, uv: R_STRAND });
  }
  // punto sobre el cráneo en polares alrededor de la coronilla: th (0 = arriba), az (0 = frente), alt = altura sobre la piel
  function scalp(th, az, fem, alt) { var s = Math.sin(th); return headPoint(s * Math.sin(az), Math.cos(th), s * Math.cos(az), fem, new T.Vector3(), 1 + alt / HR); }

  // máscara de vello facial: a = ángulo alrededor de la cara, y = altura en metros
  function facialMask(kind, a, y) {
    var sa = Math.sin(a), ca = Math.cos(a), x = Math.abs(sa) / Math.sqrt(sa * sa / 0.0067 + ca * ca / 0.0132); a = Math.abs(a);
    var mo = Math.exp(-Math.pow((y + 0.0675 + 0.06 * Math.max(0, x - 0.012)) / 0.0052, 2)) * sstep(0.034, 0.022, x) * (1 - 0.5 * g2(x, 0.0025, 0, 1)) * sstep(1.2, 0.8, a);
    var free = sstep(0.85, 1.25, x * x / 0.00075 + (y + 0.083) * (y + 0.083) / 0.00017);
    var corner = g2(x - 0.0285, 0.0062, y + 0.088, 0.016), soul = g2(x, 0.006, y + 0.1, 0.006), chin = sstep(-0.1, -0.11, y);
    var cheek = sstep(0.008, -0.01, y - lerp(-0.1, -0.052, sstep(0.45, 1.05, a))) * sstep(0.3, 0.5, a), burn = sstep(1.1, 1.18, a) * sstep(1.5, 1.4, a) * sstep(0.012, -0.004, y);
    var lim = sstep(1.62, 1.45, a);
    if (kind === 'beard') return Math.max(Math.max(chin, cheek, burn) * free * lim, mo, corner * 0.95, soul);
    if (kind === 'goatee') return Math.max(chin * sstep(0.62, 0.42, a) * free, mo, corner * 0.9, soul);
    if (kind === 'moustache') return Math.max(mo, corner * 0.35 * sstep(-0.1, -0.085, y));
    if (kind === 'stubble') return Math.max(Math.max(sstep(-0.094, -0.106, y), cheek, burn) * free * lim * 0.75, mo * 0.8, corner * 0.6, soul * 0.6);
    return 0;
  }
  var FACE_A = PI * 0.56, FACE_Y0 = -0.15, FACE_YH = 0.23;
  function faceUV(x, y, z) { return [clamp(0.5 + Math.atan2(x, z + 0.012) / (2 * FACE_A), 0.01, 0.99), clamp((y - FACE_Y0) / FACE_YH, 0.01, 0.99)]; }
  // dibujo de vello, pelo e iris en la franja de abajo del atlas
  function drawFaceAtlas(g) {
    var kinds = ['none', 'stubble', 'beard', 'goatee', 'moustache'], r = rng(91), i, k;
    g.save(); g.clearRect(0, 1024, 1024, 512); g.lineCap = 'round';
    for (k = 0; k < 5; k++) {
      var X = (k % 4) * 256, Y = 1024 + (k >> 2) * 256; g.save(); g.beginPath(); g.rect(X + 2, Y + 2, 252, 252); g.clip();
      for (i = 0; i < 900; i++) { g.fillStyle = r() < 0.5 ? 'rgba(120,40,24,0.05)' : 'rgba(255,226,200,0.05)'; g.fillRect(X + 8 + r() * 240, Y + 8 + r() * 240, 1 + r() * 2.5, 1 + r() * 2); }
      var n = k === 0 ? 0 : 11000;
      for (i = 0; i < n; i++) {
        var u = r(), v = r(), a = (u - 0.5) * 2 * FACE_A, y = FACE_Y0 + v * FACE_YH, m = facialMask(kinds[k], a, y); if (r() > m * 0.95 - 0.04) continue;
        var px = X + u * 256, py = Y + (1 - v) * 256, dx = Math.sin(a) * 1.4 + (y > -0.08 && Math.abs(a) < 0.5 ? (a < 0 ? -1.8 : 1.8) : 0) + (r() - 0.5) * 1.4;
        if (k === 1) { g.fillStyle = 'rgba(28,18,14,' + (0.12 + 0.22 * r()) + ')'; g.fillRect(px, py, 1, 1.1); }
        else { g.strokeStyle = r() < 0.16 ? 'rgba(150,110,84,0.22)' : 'rgba(14,9,7,' + (0.2 + 0.35 * r()) + ')'; g.lineWidth = 0.6 + r() * 0.5; g.beginPath(); g.moveTo(px, py); g.lineTo(px + dx, py + 2.4 + r() * 3); g.stroke(); }
      }
      g.restore();
    }
    // hebras (verticales): oscuras y claras
    g.save(); g.beginPath(); g.rect(256, 1280, 256, 256); g.clip();
    for (i = 0; i < 300; i++) { var sx = 256 + r() * 256, dk = r() < 0.64; g.strokeStyle = dk ? 'rgba(8,5,4,' + (0.12 + 0.3 * r()) + ')' : 'rgba(255,226,190,' + (0.03 + 0.11 * r()) + ')'; g.lineWidth = 0.6 + r() * 1.6; g.beginPath(); g.moveTo(sx, 1280 + (r() < 0.6 ? 0 : r() * 200)); g.bezierCurveTo(sx + (r() - 0.5) * 8, 1360, sx + (r() - 0.5) * 8, 1440, sx + (r() - 0.5) * 10, 1280 + 150 + r() * 120); g.stroke(); }
    g.restore();
    // grano de pelo muy corto / rulo cerrado
    g.save(); g.beginPath(); g.rect(512, 1280, 256, 256); g.clip();
    for (i = 0; i < 5200; i++) { g.strokeStyle = r() < 0.75 ? 'rgba(6,4,3,' + (0.12 + 0.28 * r()) + ')' : 'rgba(255,220,180,' + (0.04 + 0.09 * r()) + ')'; g.lineWidth = 0.9; var ca = r() * 6; g.beginPath(); g.arc(512 + r() * 256, 1280 + r() * 256, 0.8 + r() * 2.2, ca, ca + 2.4); g.stroke(); }
    g.restore();
    // iris: fibras, aro oscuro, pupila y brillo
    var cx = 832, cy = 1344, R = 62, gr = g.createRadialGradient(cx, cy, R * 0.3, cx, cy, R); gr.addColorStop(0, 'rgba(0,0,0,0.25)'); gr.addColorStop(0.35, 'rgba(0,0,0,0.0)'); gr.addColorStop(0.72, 'rgba(0,0,0,0.12)'); gr.addColorStop(0.9, 'rgba(8,5,4,0.8)'); gr.addColorStop(1, 'rgba(8,5,4,0.9)');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 64, 0, TAU); g.fill();
    for (i = 0; i < 130; i++) { var an = r() * TAU, r0 = R * (0.34 + 0.1 * r()), r1 = R * (0.55 + 0.35 * r()); g.strokeStyle = r() < 0.5 ? 'rgba(255,240,215,0.2)' : 'rgba(0,0,0,0.22)'; g.lineWidth = 1 + r() * 1.5; g.beginPath(); g.moveTo(cx + Math.cos(an) * r0, cy + Math.sin(an) * r0); g.lineTo(cx + Math.cos(an) * r1, cy + Math.sin(an) * r1); g.stroke(); }
    g.fillStyle = 'rgba(0,0,0,0.42)'; g.fillRect(cx - 64, cy - 64, 128, 40);
    g.fillStyle = '#060404'; g.beginPath(); g.arc(cx, cy, R * 0.4, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(cx + 15, cy - 17, 7.5, 7, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.1)'; g.beginPath(); g.ellipse(cx - 18, cy + 24, 13, 7, 0.6, 0, TAU); g.fill();
    g.restore();
  }

  // ojo: globo alargado; ballZ = z del frente del globo en (dx,dy) desde el centro del ojo
  function eyeInfo(sx, fem) {
    var c = faceAt(sx * EYE_X, EYE_Y, fem, 0), rz = 0.0128;
    return { x: c.x, y: c.y, z: c.z + 0.0052 - rz, rx: (fem ? 0.0182 : 0.0178) * ES, ry: 0.0134 * ES, rz: rz, w: (fem ? 0.0162 : 0.0155) * ES, up: (fem ? 0.0068 : 0.0056) * ES, lo: (fem ? 0.0046 : 0.0042) * ES, tilt: fem ? 0.0024 : 0.0008 };
  }
  function ballZ(E, dx, dy, ex) { var q = 1 - Math.pow(dx / (E.rx + ex), 2) - Math.pow(dy / (E.ry + ex), 2); return E.z + (E.rz + ex) * Math.sqrt(Math.max(0, q)); }

  function buildHead(ch, dim) {
    var b = new Builder(), fem = ch.gender === 'female', skin = col(ch.skin), hc = col(ch.hair || '#2b1d14'), hat = ch.hat || 'none';
    var hs = ch.hairStyle || 'short', sway = [], i, j, sx, rr = rng(hashStr(String(ch.id || ch.name || 'h') + hs));
    var vr = rng(hashStr(String(ch.id || ch.name || 'f'))), mal = ch.logo === 'M';
    FV = { jaw: mal ? 0.03 : (vr() - 0.5) * 0.1, nw: mal ? 1.08 : 0.9 + vr() * 0.3, nh: mal ? 1.02 : 0.86 + vr() * 0.26, ck: 0.6 + vr() * 0.8, brow: mal ? 1.25 : 0.7 + vr() * 0.5, mw: mal ? 1 : 0.86 + vr() * 0.3, lu: mal ? 1 : 0.7 + vr() * 0.75, ll: mal ? 1 : 0.72 + vr() * 0.6 };
    var fac = ch.facial || 'none', facC = naturalHair(hc, skin), beard = ch.beard || 0, skinL = lum(skin);
    var blush = mixc(skin, '#c8503f', (fem ? 0.3 : 0.22) * clamp(skinL * 2.2, 0.4, 1)), aoC = mixc(skin, '#3a1410', 0.5), bagC = mixc(skin, '#5a3040', 0.35), hiC = mixc(skin, '#ffe6c8', 0.18);
    var lipC = mixc(skin, skinL < 0.18 ? '#5a2226' : (fem ? '#b04a52' : '#a35a50'), fem ? 0.62 : 0.5), dark = mixc(skin, '#2a0f0c', 0.72);
    if (ch.lip) lipC = col(ch.lip);
    var browC = hs === 'none' ? shade(skin, 0.4) : naturalHair(hc, skin), covered = hat !== 'none' && hat !== 'helmet', hasHair = hs !== 'none', fade = hs === 'buzz' || (hs === 'short' && (hashStr(String(ch.id)) & 1) === 0);
    var buzzC = mixc(skin, hc, 0.72), rootC = shade(hc, 0.62);
    // cráneo + cara: malla concentrada al frente (nariz, órbitas, boca y mentón esculpidos en la misma piel)
    var hg = new T.SphereGeometry(1, 64, 56), hp = hg.attributes.position, hN = [];
    for (i = 0; i < hp.count; i++) {
      var s0 = hg.attributes.uv.getX(i) * 2 - 1, th0 = 1 - hg.attributes.uv.getY(i), az = PI * (0.14 * s0 + 0.14 * s0 * Math.abs(s0) + 0.72 * s0 * s0 * s0);
      var ph = PI * trk(th0, [0, 0, 0.14, 0.22, 0.3, 0.4, 0.46, 0.5, 0.66, 0.6, 0.82, 0.72, 0.92, 0.84, 1, 1]), sp = Math.sin(ph), ny = Math.cos(ph);
      hN.push(az, ny); headPoint(Math.sin(az) * sp, ny, Math.cos(az) * sp, fem, _v, 1); hp.setXYZ(i, _v.x, _v.y, _v.z);
    }
    smooth(hg);
    var vi = 0, kindIx = { none: 0, stubble: 1, beard: 2, goatee: 3, moustache: 4 }, fk = kindIx[fac] != null ? fac : 'none'; if (fk === 'none' && beard) fk = 'stubble';
    var stubC = mixc(skin, facC, 0.45);
    b.add(hg, {
      pbr: SKIN, uv: R_FACE[kindIx[fk]], uvFn: function (v) { return faceUV(v.x, v.y - HCY, v.z); },
      c: function (v, c) {
        var az = hN[vi * 2], ny = hN[vi * 2 + 1], x = v.x, ax = Math.abs(x), y = v.y - HCY, z = v.z - HCZ; vi++;
        c.copy(skin);
        if (z > 0.02) {
          c.lerp(hiC, 0.5 * g2(x, 0.03, y - 0.055, 0.03) + 0.45 * g2(x, 0.005, y + 0.025, 0.025));
          c.lerp(blush, 0.6 * g2(ax - 0.045, 0.02, y + 0.042, 0.016) + 0.5 * g2(x, 0.014, y + 0.046, 0.011));
          c.lerp(aoC, 0.42 * g2(ax - 0.02, 0.011, y - 0.004, 0.011));                                   // rincón del ojo
          c.lerp(aoC, (fem ? 0.26 : 0.2) * g2(ax - 0.064, 0.015, y + 0.07, 0.016));                     // contorno bajo el pómulo
          c.lerp(hiC, 0.34 * g2(ax - 0.052, 0.014, y + 0.024, 0.008));                                  // luz del pómulo
          c.lerp(aoC, 0.16 * g2(ax - 0.0125, 0.004, y + 0.022, 0.022));                                 // laterales de la nariz
          c.lerp(aoC, 0.24 * sstep(-0.1, -0.128, y) * sstep(0.02, 0.06, ax + 0.03));                    // sombra de la mandíbula
          c.lerp(bagC, 0.28 * g2(ax - 0.03, 0.013, y + 0.018, 0.006));                                  // ojera
          c.lerp(aoC, 0.3 * g2(ax - 0.0185, 0.004, y + 0.05, 0.009));                                   // borde de la aleta
          c.lerp(aoC, 0.62 * g2(x, 0.015, y + 0.0625, 0.0035));                                         // bajo la nariz
          c.lerp(aoC, 0.2 * g2(ax - 0.024 - 0.16 * Math.max(0, -0.058 - y), 0.004, y + 0.07, 0.013));    // surco nasolabial
          c.lerp(aoC, 0.38 * g2(x, 0.02, y + 0.1015, 0.005));                                           // bajo el labio
          c.lerp(aoC, 0.35 * g2(ax - 0.026, 0.004, y - MOUTH_Y, 0.005));                                // comisuras
        }
        c.lerp(aoC, 0.4 * sstep(-0.118, -0.135, y) * sstep(0.09, 0.04, z));
        c.lerp(aoC, 0.3 * g2(Math.abs(az) - 1.36, 0.13, y + 0.02, 0.05));                                // delante de la oreja
        var fm = facialMask(fk, Math.atan2(x, v.z + 0.012), y); if (z > -0.02 && fm > 0) c.lerp(fk === 'stubble' ? stubC : facC, fm * (fk === 'stubble' ? 0.6 : 0.82));
        // raíces: la piel se oscurece hacia el pelo, sin borde de plástico
        if (hasHair && hat !== 'helmet') { var hl = hairline(az, hs); c.lerp(buzzC, 0.75 * sstep(hl - 0.1, hl + 0.02, ny)); }
      }
    });
    // cuello: se ensancha hacia los hombros y se oscurece bajo la mandíbula
    b.add(lathe([[-0.035, dim.neck * 0.96], [-0.015, dim.neck * 0.99], [0.01, dim.neck], [0.06, dim.neck * 1.0], [0.1, dim.neck * 0.9]], 18, 8), { c: function (v, c) { c.copy(skin).lerp(aoC, 0.5 * sstep(0.0, 0.07, v.y) * sstep(-0.05, 0.03, v.z)); }, pbr: SKIN, p: [0, 0, -0.008], s: [1, 1, 0.94] });
    // fosas nasales
    for (i = 0; i < 2; i++) { sx = i ? -1 : 1; var nq = faceAt(sx * (fem ? 0.0058 : 0.0068) * FV.nw, -0.0582, fem, 0.0005); b.add(ell(0.0032 * FV.nw, 0.0016, 0.0034, 8, 4), { c: mixc(skin, '#1a0705', 0.85), pbr: [0.9, 0], p: [nq.x, nq.y, nq.z], r: [0.75, 0, sx * 0.35] }); }
    // orejas: pabellón con hélix, antihélix, concha y lóbulo
    var earP = [];
    [1, -1].forEach(function (sx) {
      var ep = facePt(sx * 1.6, -0.1, fem, 1), es = fem ? 0.92 : 1;
      var EM = new T.Matrix4().makeTranslation(ep.x - sx * 0.001, HCY - 0.016, ep.z - 0.004).multiply(new T.Matrix4().makeRotationY(sx * (PI / 2 - 0.42))).multiply(new T.Matrix4().makeRotationZ(sx * 0.16));
      [0, 1].forEach(function (bk) {
        b.add(gridSurf(16, bk ? 2 : 6, function (u, r, o) {
          var a = u * TAU, c = Math.cos(a), s = Math.sin(a), w = 0.0182 * (1 + 0.16 * s) * (s < -0.5 ? 1 - 0.25 * (-s - 0.5) : 1);
          var rim = Math.exp(-Math.pow((r - 0.88) / 0.1, 2)) * sstep(-0.95, -0.3, s + 0.2 * c), anti = Math.exp(-Math.pow((r - 0.56) / 0.12, 2)) * sstep(0.6, -0.4, c), con = Math.exp(-Math.pow(r / 0.36, 2));
          var h = bk ? -0.006 * (1 - r * r) - 0.001 : 0.0032 + 0.0042 * rim + 0.0026 * anti - 0.0062 * con - 0.002 * sstep(0.9, 1, r);
          o.set(-sx * c * w * r * es, s * 0.0315 * r * es, h + 0.0035 * (1 - c) * r);
        }, [0, 0, bk ? -1 : 1]), { m: EM, pbr: SKIN, c: function (v, c, u, r) { c.copy(skin).lerp(blush, 0.4); if (!bk) c.lerp(aoC, 0.85 * Math.exp(-Math.pow(r / 0.36, 2)) + 0.4 * Math.exp(-Math.pow((r - 0.73) / 0.07, 2))); } });
      });
      earP.push([ep.x + sx * 0.006, HCY - 0.044, ep.z + 0.002]);
    });
    // ojos: globo e iris con textura (fibras, aro, pupila, brillo)
    var eyeC = col(ch.eyes || '#3b2616');
    [1, -1].forEach(function (sx) {
      var E = eyeInfo(sx, fem);
      b.add(gridSurf(12, 8, function (u, v, o) { var dx = (u * 2 - 1) * E.w * 1.12, dy = (v * 2 - 1) * 0.0105 * ES; o.set(E.x + dx, E.y + dy, ballZ(E, dx, dy, 0)); }, [0, 0, 1]), { pbr: [0.22, 0], c: function (v, c) { var dx = Math.abs(v.x - E.x) / E.w, dy = (v.y - E.y); c.set('#e6e0d8'); c.lerp(_c2.set('#c29a90'), 0.55 * sstep(0.6, 1, dx)); c.multiplyScalar(1 - 0.42 * sstep(-0.001, 0.0062 * ES, dy)); c.lerp(_c2.copy(skin).multiplyScalar(0.62), Math.max(sstep(0.8, 0.98, dx), sstep(0.0072 * ES, 0.0098 * ES, Math.abs(dy)))); } });          // el borde se funde con la piel: no asoma blanco por fuera de los párpados
      var ix0 = -sx * 0.0008, iy0 = 0.0006, dg = new T.CircleGeometry(0.0066 * ES * 1.04, 18), dp = dg.attributes.position, j;
      for (j = 0; j < dp.count; j++) { var qx = dp.getX(j) + ix0, qy = dp.getY(j) + iy0; dp.setXYZ(j, E.x + qx, E.y + qy, ballZ(E, qx, qy, 0) + 0.00025); }
      dg.computeVertexNormals();
      b.add(dg, { c: eyeC.clone().multiplyScalar(1.15), pbr: [0.12, 0], uv: R_IRIS });
    });
    if (ch.freckles && fac !== 'beard') { var fr = rng(hashStr(String(ch.id || 'f'))); for (i = 0; i < 34; i++) { var fa = (fr() + fr() - 1) * 0.05, fp = faceAt(fa, -0.04 + (fr() + fr() - 1) * 0.017, fem, 0.0003); b.add(new T.CircleGeometry(0.0005 + fr() * 0.0007, 5), { c: mixc(skin, '#8a4a28', 0.25 + 0.25 * fr()), pbr: SKIN, p: [fp.x, fp.y, fp.z], r: [0, fa * 12, 0] }); } }
    if (ch.earrings) for (i = 0; i < 2; i++) { sx = i ? -1 : 1; b.add(tor(0.0062, 0.0011, 5, 14), { c: '#d9dde2', pbr: METAL, p: [earP[i][0] + sx * 0.001, earP[i][1] - 0.006, earP[i][2]], r: [0, sx * 0.9, 0] }); }
    // bigote y barba con relieve: mechoncitos cortos pegados a la piel
    if (fac === 'beard' || fac === 'goatee' || fac === 'moustache') {
      var tuft = function (x, y, dx, dy, w, l) { var p0 = faceAt(x, y, fem, 0.0002), p1 = faceAt(x + dx * l * 0.5, Math.max(-0.118, y + dy * l * 0.5), fem, 0.0019), p2 = faceAt(x + dx * l, Math.max(-0.1195, y + dy * l), fem, 0.0007); lock(b, [p0, p1, p2], w, w * 0.6, { c: facC.clone().lerp(skin, 0.1 * rr()).multiplyScalar(0.8 + 0.7 * rr()), pbr: [0.85, 0] }, 2, 3, rr() * 0.7); };
      for (i = 0; i < 2; i++) { sx = i ? -1 : 1; for (j = 0; j < 24; j++) { var mt = (j % 12) / 11; tuft(sx * (0.002 + 0.022 * mt + 0.001 * rr()), -0.0642 - 0.0025 * mt * mt - (j > 11 ? 0.0032 : 0) + (rr() - 0.5) * 0.0015, sx * (0.6 + 0.2 * rr()), -0.6 + 0.2 * rr(), mal ? 0.0024 : 0.0019, mal ? 0.0092 : 0.0075); } if (fac !== 'moustache') for (j = 0; j < 14; j++) tuft(sx * (0.0268 + 0.005 * rr()), -0.074 - j * 0.0026, sx * (0.25 - 0.06 * j + 0.3 * (rr() - 0.5)), -1, 0.0015, 0.006); }
      if (fac !== 'moustache') { for (i = 0; i < 44; i++) { var tx = (rr() * 2 - 1) * (fac === 'goatee' ? 0.02 : 0.023); tuft(tx, -0.104 - rr() * 0.012, tx * 8, -1, 0.0019, 0.005 + 0.003 * rr()); } for (i = 0; i < 5; i++) tuft((i - 2) * 0.0016, -0.0965, 0, -1, 0.0012, 0.0045); }
    }
    // ── pelo ──
    var HP = [0.62, 0], b2 = b, tieC = RED, tint = function (a) { var f = 0.86 + 0.3 * rr(); return function (v, c, u, t) { c.copy(hc).multiplyScalar(f * lerp(a == null ? 0.62 : a, 1.12, sstep(0, 0.55, 1 - t))); }; };
    var L = function (pts, w, h, seg, rad, o) { o = o || {}; lock(b2, pts, w, h, { c: o.c || tint(o.root), pbr: HP, prof: o.prof, cen: o.cen }, seg, rad, rr() * 0.7); };
    // rulo: mechoncito enroscado en coma, apoyado sobre el volumen
    var curlLock = function (th, az, alt, R, wd, seg, f, drop) {
      var q = rr() * TAU, s = rr() < 0.5 ? -1 : 1, c0 = scalp(th, az, fem, alt), up = c0.clone().sub(new T.Vector3(0, HCY, HCZ)).normalize(), tx = new T.Vector3(0, 1, 0).cross(up), ty; if (tx.lengthSq() < 1e-4) tx.set(1, 0, 0); tx.normalize(); ty = up.clone().cross(tx); if (drop) c0.add(drop);
      var P = [0, 1.5, 3, 4.4].map(function (a, k) { return c0.clone().addScaledVector(tx, Math.cos(q + s * a) * R * (1 - 0.14 * k)).addScaledVector(ty, Math.sin(q + s * a) * R * (1 - 0.14 * k)).addScaledVector(up, (k === 1 ? 0.5 : k === 2 ? 0.7 : k === 3 ? 0.1 : -0.5) * R); });
      lock(b, P, wd, wd * 0.75, { c: function (v, c, u, t) { c.copy(hc).multiplyScalar(f * (0.55 + 0.6 * Math.sin(PI * (1 - t)))); }, pbr: [0.78, 0], prof: function (t) { return (0.55 + 0.45 * Math.sin(PI * t)) * (1 - 0.6 * t * t * t); } }, seg, 4, rr() * 0.7);
    };
    var n, a0, th, f, g0 = [];
    if (hasHair && hat !== 'helmet') {
      var sh = hairShell(hs, fem, covered, fade), shZ = sh.userData.z, si = 0, curl = hs === 'curly' || hs === 'afro', skinHair = mixc(skin, hc, 0.35);
      b.add(sh, { pbr: [hs === 'buzz' || hs === 'afro' ? 0.9 : 0.66, 0], uv: hs === 'buzz' || curl || fade ? R_CURL : R_STRAND, c: function (v, c) {
        var zz = shZ[si++];
        if (hs === 'buzz') c.copy(buzzC).lerp(skin, 0.62 * sstep(0.45, -0.02, zz) * (v.z < HCZ + 0.04 ? 1 : 0.25));
        else if (fade) c.copy(hc).multiplyScalar(0.8).lerp(skinHair, sstep(0.55, 0.0, zz) * sstep(HCY + 0.085, HCY + 0.02, v.y));
        else c.copy(hc).multiplyScalar(lerp(0.6, 0.85, sstep(0, 0.4, zz))).lerp(buzzC, 0.35 * sstep(0.1, -0.03, zz));
      } });
      if (curl) {
        var big = hs === 'curly'; n = covered ? 190 : (big ? 330 : 520);
        for (i = 0; i < n; i++) {
          var cy0 = covered ? lerp(0.3, -0.6, (i + 0.5) / n) : lerp(0.99, -0.62, (i + 0.5) / n), ca = i * 2.39996 + rr() * 0.2; ca = Math.atan2(Math.sin(ca), Math.cos(ca));
          var chl = hairline(ca, hs); if (cy0 < chl + (Math.abs(ca) > 1.9 ? 0.06 : -0.01)) continue;
          var edge = sstep(chl, chl + 0.5, cy0), topK = sstep(0.2, 0.9, cy0), alt = covered ? 0.013 : (big ? lerp(0.011, 0.024, edge) + 0.01 * topK : lerp(0.02, 0.055, edge) + 0.016 * topK);
          curlLock(Math.acos(clamp(cy0, -1, 1)), ca, alt + (rr() - 0.4) * 0.005, (big ? 0.0105 : 0.0062) * (0.75 + 0.5 * rr()), big ? 0.0062 : 0.0052, big ? 5 : 3, (0.75 + 0.4 * rr()) * lerp(0.8, 1.12, topK));
        }
        if (fem && !covered && big) for (i = 0; i < 120; i++) { a0 = (0.42 + 0.58 * rr()) * PI * (i & 1 ? -1 : 1); var dn = rr(); curlLock(1.5, a0, 0.018 + 0.012 * rr(), 0.012 * (0.8 + 0.5 * rr()), 0.007, 5, 0.65 + 0.4 * rr(), new T.Vector3(0, -0.01 - 0.12 * dn, -0.02 * dn)); }
      } else if (hs === 'short') {
        if (!covered) for (i = 0; i < 74; i++) {           // arriba: mechones peinados hacia adelante y al costado
          a0 = i * 2.39996; a0 = Math.atan2(Math.sin(a0), Math.cos(a0)); th = 0.1 + 0.74 * Math.sqrt((i + 0.5) / 74);
          var fr1 = Math.max(0, Math.cos(a0)) * sstep(0.45, 0.8, th), dz = 0.15 + 0.2 * rr(), X0 = Math.sin(a0) * th, Z0 = Math.cos(a0) * th, sw = 0.13 + (rr() - 0.5) * 0.22, li = 0.013 + 0.009 * rr() + 0.008 * fr1;
          var pol = function (x, z, al) { return scalp(Math.max(0.02, Math.sqrt(x * x + z * z)), Math.atan2(x, z), fem, al); };
          if (fr1 > 0.2 && Z0 + dz > 0.86) dz = 0.86 - Z0 + 0.05 * rr();
          L([pol(X0 - sw * 0.3, Z0 - 0.12, 0.006), pol(X0 + sw * 0.35, Z0 + dz * 0.45, li), pol(X0 + sw, Z0 + dz, li * (0.75 + 0.35 * rr()))], 0.0105 + 0.004 * rr(), 0.0065, 4, 5);
        }
        n = fade ? 22 : 58;
        for (i = 0; i < n; i++) {      // costados y nuca: cortitos y pegados
          var sd0 = i & 1 ? 1 : -1; a0 = (0.28 + 0.72 * (i + rr()) / n) * PI * sd0; var hl1 = Math.acos(clamp(hairline(a0, hs), -1, 1)), st1 = lerp(Math.max(covered ? 1.2 : 0.82, hl1 - 0.75), hl1 - 0.2, fade ? 0.1 * rr() : rr()); if (hl1 - st1 < 0.1) continue;
          L([scalp(st1, a0, fem, 0.003), scalp(st1 + 0.14, a0 + 0.03 * sd0, fem, 0.0075), scalp(st1 + 0.27, a0 + 0.06 * sd0, fem, 0.0025)], 0.0078, 0.003, 3, 4);
        }
      } else if (hs === 'long' || hs === 'bob') {
        var bob = hs === 'bob', yE = bob ? -0.12 : -0.3, VOL = covered ? 0 : 0.026, mp = new T.Vector3(0, HCY + 0.1, HCZ - 0.02);
        if (!covered) { b2 = new Builder(); hairMass(b2, hc, bob ? { base: 0.126, top: -0.008, side: 0.012, len: 0.145, front: 0.94, flare: 0.05, wave: 0.0025, sweep: -0.014, fa0: 0.8, fa1: 1.22 } : { base: 0.126, top: -0.008, side: 0.014, len: 0.33, front: 0.8, flare: 0.05, wave: 0.007, sweep: 0.03, fa0: 0.82, fa1: 1.25 }); }
        for (var ly = 0; ly < 2; ly++) for (i = 0; i < 2; i++) {
          sx = i ? -1 : 1; n = ly ? 15 : 17;
          for (j = 0; j < n; j++) {
            f = clamp((j + (ly ? 0.5 : 0) + 0.3 * (rr() - 0.5)) / (n - 1), 0, 1);
            var psi = lerp(bob ? 0.92 : 1.0, PI, f), thr = lerp(0.74, 0.04, sstep(0, 0.75, f)), az0 = 0.16 * (1 - f) + sx * 0.05, alt1 = (ly ? 0.017 : 0.011) + 0.004 * rr(), pts = [];
            if (covered) pts.push(scalp(1.2, sx * psi, fem, 0.004)); else pts.push(scalp(thr, az0, fem, 0.004), scalp(lerp(thr, 1.5, 0.3), lerp(az0, sx * psi, 0.5), fem, alt1 + 0.004 + VOL * 0.6), scalp(lerp(thr, 1.5, 0.66), lerp(az0, sx * psi, 0.88), fem, alt1 + 0.001 + VOL));
            var q0 = scalp(1.55, sx * psi, fem, alt1 + VOL * 1.15 + (psi > 1.2 && psi < 2 ? 0.007 : 0)), back1 = sstep(1.5, 2.6, psi), yEnd = HCY + lerp(bob ? -0.11 : -0.23, yE, back1) + (rr() - 0.5) * 0.03;
            pts.push(q0, new T.Vector3(q0.x * lerp(1.0, 1.02, back1), lerp(q0.y, yEnd, 0.5), q0.z - 0.004 - (bob ? 0 : 0.008 * back1)), new T.Vector3(q0.x * (bob ? 0.86 : lerp(0.98, 0.88, back1)), yEnd, q0.z + (bob ? 0.012 * back1 - 0.004 : -0.006 - 0.012 * (1 - back1))));
            L(pts, lerp(0.016, 0.023, back1) * (0.85 + 0.35 * rr()), 0.009, covered ? 5 : 8, 5, { root: 0.7, prof: function (t) { return (0.5 + 0.5 * sstep(0, 0.3, t)) * (1 - 0.8 * Math.pow(t, 5)); } });
          }
        }
        if (bob && !covered) for (i = 0; i < 17; i++) { f = (i / 16 - 0.5) * 2; a0 = f * 0.72 + (rr() - 0.5) * 0.06; L([scalp(0.3, a0 * 0.7, fem, 0.011), scalp(0.68, a0, fem, 0.021), scalp(0.98, a0 * 1.04, fem, 0.0125), scalp(1.19 + 0.08 * Math.abs(f) + rr() * 0.04, a0 * 1.06, fem, 0.0085)], 0.0105, 0.0055, 6, 4, { root: 0.8 }); }
        // cortina interior, para que no se vea el hueco
        if (covered) b.add(gridSurf(14, 4, function (u, v, o) { var a = lerp(1.55, TAU - 1.55, u), q = scalp(1.5, a, fem, 0.006), bk = -Math.cos(a); o.set(q.x * (1 - 0.1 * v), lerp(q.y, HCY + (bob ? -0.085 : -0.15 - 0.06 * Math.max(0, bk)), v), q.z - 0.004 * v); }, [0, 0, 1]), { c: shade(hc, 0.5), pbr: [0.8, 0], uv: R_STRAND });
        if (!covered) { var mm = b2.mesh('mane'), mg = new T.Group(); mm.geometry.translate(-mp.x, -mp.y, -mp.z); mg.position.copy(mp); mg.add(mm); b2 = b; g0.push(mg); sway.push({ o: mg, len: 0.2, k: bob ? 1.5 : 0.95, lim: bob ? 0.16 : 0.3 }); }
      } else if (hs === 'ponytail' || hs === 'bun' || hs === 'braids') {
        var br = hs === 'braids', tT = covered ? 1.5 : (hs === 'bun' ? 0.62 : 1.05);
        for (i = 0; i < 58; i++) {           // pelo tirante desde la frente y los costados hasta la atadura
          var sd = i & 1 ? 1 : -1, w2 = (i >> 1) / 28; a0 = sd * (0.05 + w2 * (PI - 0.35)); th = Math.acos(clamp(hairline(a0, hs) + 0.015, -1, 1)); if (covered && th < 1.25) continue; if (th > 1.2 && Math.abs(a0) < 2.25 && Math.abs(a0) > (br ? 0.8 : 1.02)) continue;
          var eP = br ? [1.85, sd * 2.15] : [tT, sd * PI], k1 = function (s, al) { var d = scalp(th, a0, fem, al).lerp(scalp(eP[0], eP[1], fem, al), s).sub(new T.Vector3(0, HCY, HCZ)).normalize(); return headPoint(d.x, d.y, d.z, fem, d, 1 + al / HR); };
          if (br && w2 < 0.3 && !covered) { var bz = 0.9 - w2 * 3.4; L([scalp(Math.abs(bz), bz > 0 ? sd * 0.05 : PI - sd * 0.05, fem, 0.0075), scalp(0.8, sd * 1.5, fem, 0.0115), scalp(1.28, sd * 1.95, fem, 0.012), scalp(1.82, sd * 2.15, fem, 0.009)], 0.011, 0.005, 5, 4); continue; }
          L([k1(0, 0.001), k1(0.12, 0.0065), k1(0.45, 0.0095 + 0.003 * rr()), k1(0.8, 0.01), k1(1, 0.008)], 0.0095 + 0.003 * rr(), 0.0042, 5, 4, { prof: function (t) { return 0.12 + 0.88 * sstep(0, 0.3, t) * (1 - 0.5 * sstep(0.6, 1, t)); } });
        }
        if (!br && !covered) for (i = 0; i < 10; i++) { var s3 = i & 1 ? 1 : -1; a0 = s3 * (0.15 + 0.12 * i); th = Math.acos(hairline(a0, hs)); L([scalp(th, a0, fem, 0.001), scalp(th + 0.03, a0 + 0.1 * s3, fem, 0.004), scalp(th + 0.1 , a0 + 0.12 * s3, fem, 0.0015)], 0.002, 0.0012, 3, 3); }   // pelitos sueltos
        if (hs === 'bun') {
          var bT = covered ? 1.85 : 0.62, bRX = covered ? -PI / 2 : -0.62, bn = scalp(bT, PI, fem, covered ? 0.02 : 0.03), Rn = covered ? 0.03 : 0.039, bx = new T.Matrix4().makeTranslation(bn.x, bn.y, bn.z).multiply(new T.Matrix4().makeRotationX(bRX));
          b.add(ell(Rn * 0.8, Rn * 0.6, Rn * 0.8, 12, 8), { c: rootC, pbr: HP, m: bx, uv: R_STRAND });
          for (i = 0; i < 16; i++) { var pr1 = []; for (j = 0; j < 5; j++) { var ba = i * 0.7 + j * 0.62, bh = (rr() - 0.5) * 0.008 + Rn * 0.42 * Math.sin(j * 0.5 + i), brd = Rn * (0.5 + 0.5 * Math.sin(PI * j / 4)) * Math.sqrt(Math.max(0.12, 1 - Math.pow(bh / (Rn * 0.85), 2))); pr1.push(new T.Vector3(Math.cos(ba) * brd, bh, Math.sin(ba) * brd).applyMatrix4(bx)); } L(pr1, 0.0105, 0.006, 6, 4, { cen: bn, prof: function (t) { return 0.35 + 0.65 * Math.sin(PI * t); } }); }
          var tp = scalp(bT, PI, fem, 0.008); b.add(tor(Rn * 0.62, 0.005, 5, 14), { c: tieC, pbr: FAB, p: [tp.x, tp.y, tp.z], r: [PI / 2 + bRX, 0, 0] });
        } else if (hs === 'ponytail') {
          var pb = scalp(tT, PI, fem, 0.012), pg = new T.Group(); pg.position.copy(pb); b2 = new Builder();
          b2.add(tor(0.016, 0.0065, 6, 14), { c: tieC, pbr: FAB, r: [0.5, 0, 0] });
          tube(b2, [[0, 0, 0], [0, -0.02, -0.05], [0, -0.1, -0.076], [0, -0.2, -0.066]], function (t) { return 0.019 + 0.026 * Math.sin(PI * Math.pow(t, 0.7)) * (1 - 0.4 * t); }, { c: rootC, pbr: HP }, 7, 8);
          for (i = 0; i < 26; i++) { var pa = i * 2.4, pr0 = 0.026 + 0.02 * rr(), pl = 0.8 + 0.3 * rr(); L([[0.2, 0, 0.006], [0.75, -0.018, -0.05], [1, -0.1 * pl, -0.078], [0.75, -0.2 * pl, -0.07], [0.35, -0.29 * pl, -0.046]].map(function (q) { return new T.Vector3(Math.cos(pa) * pr0 * q[0], q[1], q[2] + Math.sin(pa) * pr0 * q[0]); }), 0.0125, 0.007, 7, 4, { cen: new T.Vector3(0, -0.11, -0.05), prof: function (t) { return (0.5 + 0.5 * Math.sin(PI * Math.min(1, t + 0.1))) * (1 - 0.6 * t * t); } }); }
          pg.add(b2.mesh('pony')); b2 = b; g0.push(pg); sway.push({ o: pg, len: 0.24, k: 1 });
        } else for (i = 0; i < 2; i++) {           // trenza: tres cabos que se cruzan
          sx = i ? -1 : 1; var bb = scalp(1.85, sx * 2.12, fem, 0.014), bg = new T.Group(), nb1 = 11; bg.position.copy(bb); b2 = new Builder();
          for (j = 0; j < nb1; j++) [-1, 1].forEach(function (s2) {
            var tt = j / (nb1 - 1), rb = 0.0175 * (1 - 0.35 * tt), M = new T.Matrix4().makeRotationZ(s2 * 0.72), fq = 0.88 + 0.22 * rr(); M.setPosition(s2 * rb * 0.42, -0.004 - (j + (s2 > 0 ? 0.5 : 0)) * 0.0245, -0.016 * tt);
            b2.add(ell(rb * 0.62, rb * 1.3, rb * 0.66, 8, 6), { c: function (v, c, u, t) { c.copy(hc).multiplyScalar(fq * (0.72 + 0.4 * Math.sin(PI * t))); }, pbr: HP, uv: R_STRAND, m: M });
          });
          var yT1 = -0.012 - nb1 * 0.0245; b2.add(tor(0.0095, 0.004, 6, 10), { c: tieC, pbr: FAB, p: [0, yT1, -0.016], r: [PI / 2, 0, 0] });
          for (j = 0; j < 6; j++) L([new T.Vector3(0, yT1, -0.016), new T.Vector3((rr() - 0.5) * 0.018, yT1 - 0.02, -0.016 + (rr() - 0.5) * 0.016), new T.Vector3((rr() - 0.5) * 0.014, yT1 - 0.04, -0.016)], 0.006, 0.004, 3, 4, { cen: new T.Vector3(0, -0.3, -0.05) });
          bg.add(b2.mesh('braid')); b2 = b; g0.push(bg); sway.push({ o: bg, len: 0.3, k: 0.8 });
        }
      }
    } else if (hasHair) {
      // con casco: pelo que asoma en la nuca
      b.add(hairShell('buzz', fem, true, true), { c: buzzC, pbr: HP, uv: R_CURL });
      for (i = 0; i < 22; i++) { a0 = lerp(-1, 1, i / 21) * 0.9 + PI; L([scalp(1.6, a0, fem, 0.003), scalp(1.85, a0, fem, 0.008), scalp(2.12 + 0.06 * rr(), a0, fem, 0.0045)], 0.0085, 0.004, 3, 4); }
    }

    // ── gorros ──
    var hcol = col(ch.hatColor || '#111111');
    if (hat === 'cap') {
      var Rc = HR * 1.085, y0 = HCY + 0.05, bk = !!ch.capBack, cm = new T.Matrix4().makeRotationY(bk ? PI : 0);
      var cb = new Builder();
      cb.add(sculpt(lathe([[-0.012, Rc * 0.985], [0.0, Rc], [0.045, Rc * 0.985], [0.076, Rc * 0.84], [0.101, Rc * 0.55], [0.112, Rc * 0.2], [0.114, 0]], 28, 14), function (v) {
        var a = Math.atan2(v.x, v.z); v.x *= 0.78; v.z *= 0.93; v.z -= 0.004;
        var seam = 1 - 0.012 * Math.pow(Math.abs(Math.sin(a * 3)), 12) * sstep(0.12, 0.02, v.y); v.x *= seam; v.z *= seam;   // gajos
        if (v.z > 0) v.y += 0.012 * sstep(0, 0.1, v.z) * sstep(0.12, 0.0, v.y);                                              // frente más alto
      }), { c: hcol, pbr: FAB, uv: R_FABRIC });
      // visera
      var rin = Rc * 0.9, rout = Rc + 0.082;
      cb.add(sculpt(lathe([[-0.002, rin], [-0.0015, (rin + rout) / 2], [-0.001, rout - 0.003], [0.002, rout], [0.005, rout - 0.003], [0.0065, (rin + rout) / 2], [0.006, rin]], 22, 14, -1.2, 2.4), function (v) {
        var a = Math.atan2(v.x, v.z), rad = Math.sqrt(v.x * v.x + v.z * v.z), t = clamp((rad - rin) / (rout - rin), 0, 1);
        var ro = rin + (rout - rin) * Math.pow(Math.max(0, Math.cos(a * 1.22)), 0.8), nr = rin + t * (ro - rin);
        v.x = Math.sin(a) * nr * 0.8; v.z = Math.cos(a) * nr * 0.96;
        v.y += -0.03 * t * t - 0.045 * Math.sin(a) * Math.sin(a) * t;
      }), { c: shade(hcol, 0.9), pbr: FAB, p: [0, 0.004, 0] });
      cb.add(ell(0.011, 0.005, 0.011, 10, 6), { c: hcol, pbr: FAB, p: [0, 0.114, -0.003] });
      var lightCap = lum(hcol) > 0.35;
      var redCap = hcol.r > 0.5 && hcol.g < 0.12;
      cb.add(patch(prof([[0.022, Rc * 0.995], [0.045, Rc * 0.985], [0.068, Rc * 0.93]], 4), 4, 6, -0.4, 0.8, function (v) { v.x *= 0.78; v.z *= 0.93; v.z -= 0.004; if (v.z > 0) v.y += 0.012 * sstep(0, 0.1, v.z) * sstep(0.12, 0.0, v.y); }, 0.002),
        { c: hcol, pbr: FAB, uv: ch.logo === 'M' ? R_MLOGO : (redCap ? R_VANSW : (lightCap ? R_VANSK : R_VANSR)) });
      if (ch.logo === 'M') cb.add(patch(prof([[0.012, Rc * 0.998], [0.03, Rc * 0.992], [0.048, Rc * 0.98]], 4), 4, 5, 1.32, 0.42, function (v) { v.x *= 0.78; v.z *= 0.93; v.z -= 0.004; }, 0.002), { c: hcol, pbr: FAB, uv: R_GEAR });
      var cg = cb.build(); cg.applyMatrix4(cm); cg.translate(0, y0, HCZ);
      b.add(cg, { raw: true });
    } else if (hat === 'beanie') {
      var Rb2 = HR * 1.1;
      b.add(sculpt(lathe([[-0.006, Rb2 * 0.8], [-0.02, Rb2 * 0.92], [-0.018, Rb2 * 1.0], [0.0, Rb2 * 1.02], [0.026, Rb2 * 1.015], [0.034, Rb2 * 0.97], [0.066, Rb2 * 0.93], [0.1, Rb2 * 0.7], [0.121, Rb2 * 0.34], [0.127, 0]], 30, 18), function (v) {
        var a = Math.atan2(v.x, v.z), rib = v.y < 0.032 ? 0.011 * Math.sin(a * 34) : 0.004 * Math.sin(a * 34) * sstep(0.15, 0.04, v.y);
        var k = 1 + rib; v.x *= 0.74 * k; v.z *= 0.9 * k;
        v.z -= 0.02 * sstep(0.05, 0.127, v.y); v.y -= 0.01 * sstep(0.05, 0.127, v.y);                                     // caída hacia atrás
        v.y += 0.02 * sstep(-0.05, 0.12, v.z) * sstep(0.06, -0.02, v.y);                                                 // deja ver la frente
      }), { c: function (v, c) { c.copy(hcol); if (v.y < HCY + 0.052 + 0.034) c.multiplyScalar(0.9); }, pbr: FAB, uv: R_FABRIC, p: [0, HCY + 0.052, HCZ - 0.004] });
      b.add(rbox(0.03, 0.016, 0.003, 0.0014, 1), { c: RED, pbr: FAB, p: [Rb2 * 1.02 * 0.74 * Math.sin(0.5), HCY + 0.087, HCZ - 0.004 + Rb2 * 1.02 * 0.9 * Math.cos(0.5) + 0.0015], r: [0, 0.42, 0] });
    } else if (hat === 'bucket') {
      var hb = new Builder(), pr = prof([[-0.012, 0.134], [-0.02, 0.155], [-0.04, 0.19], [-0.038, 0.196], [-0.032, 0.188], [-0.008, 0.148], [0.004, 0.137], [0.025, 0.134], [0.05, 0.129], [0.066, 0.114], [0.073, 0.074], [0.075, 0.0]], 20), sI;
      for (sI = 0; sI < 3; sI++) hb.add(new T.LatheGeometry(pr, 12, sI * TAU / 3, TAU / 3), { c: '#8c8b88', pbr: FAB, uv: R_CHECK });
      hb.add(tor(0.1355, 0.0045, 6, 28), { c: '#141414', pbr: FAB, p: [0, 0.006, 0], r: [PI / 2, 0, 0] });
      hb.add(rbox(0.026, 0.014, 0.003, 0.0012, 1), { c: RED, pbr: FAB, p: [0.134 * Math.sin(0.5), 0.03, 0.134 * Math.cos(0.5)], r: [0, 0.5, 0] });
      var hg = hb.build(); hg.scale(0.8, 1, 0.94); hg.rotateX(-0.12); hg.translate(0, HCY + 0.072, HCZ - 0.006);
      b.add(hg, { raw: true });
    } else if (hat === 'helmet') {
      var Rh = HR * 1.19;
      b.add(sculpt(lathe([[-0.072, Rh * 0.93], [-0.078, Rh * 0.985], [-0.066, Rh * 1.02], [-0.02, Rh * 1.03], [0.04, Rh * 0.985], [0.09, Rh * 0.82], [0.125, Rh * 0.5], [0.139, Rh * 0.2], [0.141, 0]], 32, 20), function (v) {
        v.x *= 0.8; v.z *= 0.95;
        if (v.y < 0.05) { var yMin = lerp(-0.078, 0.034, sstep(-0.03, 0.095, v.z)); v.y = yMin + (v.y + 0.078) / 0.128 * (0.05 - yMin); }
      }), { c: hcol, pbr: GLOSS, p: [0, HCY + 0.012, HCZ - 0.006] });
      // acolchado interior: llena el hueco entre la cabeza y el casco
      b.add(gridSurf(20, 3, function (u, v, o) { var a = u * TAU, s = Math.sin(a), c = Math.cos(a), y = lerp(-0.052, 0.046, sstep(-0.1, 0.6, c)); o.set(s * lerp(Rh * 0.8, HR * 0.69, v), HCY + y + 0.02 * v, HCZ - 0.006 + c * lerp(Rh * 0.94, HR * 0.84, v)); }, [0, -1, 0]), { c: '#17171a', pbr: FAB });
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1;
        for (var vI = 0; vI < 3; vI++) b.add(ell(0.008, 0.004, 0.019, 8, 6), { c: '#0b0b0c', pbr: RUB, p: [sx * (0.036 + vI * 0.002), HCY + 0.012 + 0.131 - vI * 0.003 - Math.abs(vI - 1) * 0.004, HCZ - 0.05 + vI * 0.052], r: [0.0, 0, sx * -0.3] });
        // correas
        var s1 = [sx * Rh * 0.74, HCY - 0.03, HCZ + 0.03], s2 = [sx * Rh * 0.72, HCY - 0.035, HCZ - 0.05], ch0 = facePt(sx * 0.5, -1.05, fem, 1.03);
        tube(b, [s1, [sx * HR * 0.65, HCY - 0.08, HCZ + 0.02], [ch0.x, ch0.y, ch0.z]], 0.0042, { c: '#141414', pbr: FAB }, 5, 8, false);
        tube(b, [s2, [sx * HR * 0.68, HCY - 0.08, HCZ + 0.0], [ch0.x, ch0.y, ch0.z]], 0.0042, { c: '#141414', pbr: FAB }, 5, 8, false);
        b.add(patch(prof([[-0.035, Rh * 1.028], [-0.005, Rh * 1.026], [0.02, Rh * 1.0]], 4), 4, 6, sx * PI / 2 - 0.42 + 0.25 * sx, 0.84, function (v) { v.x *= 0.8; v.z *= 0.95; }, 0.0018),
          { c: hcol, pbr: DECAL, uv: lum(hcol) > 0.35 ? R_VANSK : R_VANSW, p: [0, HCY + 0.012, HCZ - 0.006] });
      }
      b.add(patch(prof([[0.055, Rh * 0.95], [0.08, Rh * 0.87], [0.105, Rh * 0.7]], 4), 4, 6, 0.12, 0.74, function (v) { v.x *= 0.8; v.z *= 0.95; }, 0.002), { c: hcol, pbr: DECAL, uv: lum(hcol) > 0.35 ? R_VANSK : R_VANSW, p: [0, HCY + 0.012, HCZ - 0.006] });
      b.add(patch(prof([[-0.03, Rh * 1.03], [0.01, Rh * 1.02], [0.045, Rh * 0.975]], 4), 4, 6, PI - 0.27, 0.54, function (v) { v.x *= 0.8; v.z *= 0.95; }, 0.002), { c: hcol, pbr: DECAL, uv: R_MLOGO, p: [0, HCY + 0.012, HCZ - 0.006] });
      var cq = facePt(0, -1.12, fem, 1.03);
      tube(b, [facePt(0.5, -1.05, fem, 1.03), cq, facePt(-0.5, -1.05, fem, 1.03)], 0.0045, { c: '#141414', pbr: FAB }, 5, 8, false);
      b.add(rbox(0.02, 0.012, 0.01, 0.003, 1), { c: '#2a2a2e', pbr: GLOSS, p: [cq.x + 0.03, cq.y + 0.004, cq.z - 0.012] });
    }
    var g = new T.Group(); g.name = 'head';
    g.add(b.mesh('headMesh'));
    var face = buildFace(ch, fem, { skin: skin, lip: lipC, dark: dark, brow: browC, ao: aoC, blush: blush });
    g.add(face); for (i = 0; i < g0.length; i++) g.add(g0[i]);
    return { group: g, sway: sway, face: face };
  }

  /* ───────────────────────── cara animable: párpados, cejas y boca con morphs ───────────────────────── */
  // X: {blink, up, down, open, smile}  → misma topología para cada expresión
  var FACE_KEYS = ['blink', 'up', 'down', 'open', 'smile'];
  function faceBuilder(ch, fem, C, X) {
    var b = new Builder(), style = ch.brow || 'soft', br = rng(hashStr(String(ch.id || 'b'))), MK = ch.makeup || { shadow: null, k: 0, liner: fem ? 0.4 : 0, lash: 1 }, linerC = new T.Color('#0b0707');
    var bw = (fem ? 0.0031 : 0.004) * (style === 'thick' ? 1.3 : 1), arch = style === 'arched' ? 0.0065 : (style === 'straight' ? 0.0012 : (fem ? 0.0048 : 0.0032));
    [1, -1].forEach(function (sx) {
      var j, E = eyeInfo(sx, fem), sq = Math.max(0.5 * X.smile, 0.35 * X.down), loE = -E.lo * (1 - 0.5 * sq), upE = lerp(E.up * (1 + 0.18 * X.up - 0.16 * X.down - 0.1 * X.smile), loE + 0.0006, X.blink);
      var cur = function (t, h, up) { return h * Math.pow(Math.max(0, 1 - t * t), 0.72) * (1 + (up ? -0.14 : 0.2) * t) + E.tilt * t; };
      var lid = function (up) {           // del borde (pestañas) hacia la órbita
        var out = (up ? 0.0118 : 0.0096) * ES, eN = up ? [0, 0.085, 0.22, 0.45, 0.6, 0.8, 1] : [0, 0.05, 0.25, 0.55, 1], nv = eN.length - 1;
        b.add(gridSurf(12, nv, function (u, v, o) {
          var t = u * 2 - 1, k = eN[Math.round(v * nv)], y0 = cur(t, up ? upE : loE, up), y1 = (up ? 1 : -1) * out * (0.3 + 0.7 * Math.sqrt(1 - t * t * 0.95)) + E.tilt * t, y = lerp(y0, y1, k), dx = sx * t * E.w * lerp(1, 1.22, k);
          var zs = faceAt(E.x + dx, E.y + y - HCY, fem, 0).z, z;
          if (k === 0) z = ballZ(E, dx, y, 0.0003); else { z = lerp(Math.max(ballZ(E, dx, y, 0.0014), zs + 0.0003), zs + 0.0001, sstep(up ? 0.35 : 0.3, 1, k)); if (up && k === 0.6) z -= 0.0011 * (1 - t * t); }
          o.set(E.x + dx, E.y + y, z);
        }, [0, 0, 1]), { pbr: SKIN, c: function (v, c, u, vv) { var k = eN[Math.round(vv * nv)], e = Math.pow(Math.abs(u * 2 - 1), 3); c.copy(C.skin); if (up) { c.lerp(C.ao, k < 0.5 ? 0.26 : (k === 0.6 ? 0.55 : 0.3 * (1 - k))); if (MK.shadow && k < 0.9) c.lerp(MK.shadow, MK.k * (k < 0.7 ? 1 : 0.55) * (0.6 + 0.4 * u)); if (k < (MK.liner > 0.5 ? 0.24 : 0.1)) c.set(MK.liner > 0.2 ? '#0b0707' : (fem ? '#140c0a' : '#2a1812')); } else { c.lerp(C.blush, 0.4 * (1 - k)); if (k < 0.1) c.lerp(MK.liner > 0.5 ? linerC : _c2.set('#7a3c34'), MK.liner > 0.5 ? 0.85 * sstep(0.2, 0.7, u) : (fem ? 0.55 : 0.4)); else c.lerp(MK.shadow && MK.k > 0.6 ? MK.shadow : C.ao, 0.22 * (1 - k)); } c.lerp(C.ao, 0.3 * e * (1 - k)); } });
      };
      lid(true); lid(false);
      // pestañas
      var nl = fem || MK.lash > 1 ? 15 : 9, lP = [], lI = [], lN = [];
      for (j = 0; j < nl; j++) { var t = lerp(-0.75, 0.97, j / (nl - 1)), y = cur(t, upE, true), dx = sx * t * E.w, z = ballZ(E, dx, y, 0.0014), ln = (fem ? 0.0048 : 0.003) * (MK.lash || 1) * (0.7 + 0.5 * (t + 0.75) / 1.7), dn = lerp(1, -0.5, X.blink), w = 0.0011, q = lP.length / 3; lP.push(E.x + dx - w, E.y + y, z, E.x + dx + w, E.y + y, z, E.x + dx + sx * t * ln * 0.75, E.y + y + ln * 0.62 * dn, z + ln * 0.72); lN.push(0, 0.5, 0.86, 0, 0.5, 0.86, 0, 0.5, 0.86); lI.push(q, q + 1, q + 2, q + 1, q, q + 2); }
      if (MK.liner > 0.5) { var wy0 = cur(0.72, upE, true), wy1 = cur(1, upE, true), wq = lP.length / 3, wz = ballZ(E, sx * 0.72 * E.w, wy0, 0.0018), wl = 0.0075 * MK.liner; lP.push(E.x + sx * 0.72 * E.w, E.y + wy0 + 0.0006, wz, E.x + sx * E.w * 1.02, E.y + wy1 - 0.0012, wz - 0.0012, E.x + sx * (E.w * 1.05 + wl), E.y + wy1 + wl * 0.62 * lerp(1, 0.3, X.blink), wz - 0.0042); lN.push(0, 0.3, 0.95, 0, 0.3, 0.95, 0, 0.3, 0.95); lI.push(wq, wq + 1, wq + 2, wq + 1, wq, wq + 2); }
      var lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(lP, 3)); lg.setAttribute('normal', new T.Float32BufferAttribute(lN, 3)); lg.setIndex(lI);
      b.add(lg, { c: '#120a08', pbr: [0.9, 0] });
      // ceja: base difusa sobre la piel + pelos cortos peinados hacia afuera
      var bY = function (t) { return 0.0222 + arch * Math.sin(PI * Math.pow(t, 1.25)) + (fem ? 0.0015 : 0.0008) * t - 0.0025 * t * t * t + 0.007 * X.up * (1 - 0.25 * t) - X.down * (0.0062 * (1 - t) - 0.001 * t); };
      var bX = function (t) { return lerp(0.0125, 0.0515, t) - 0.0015 * X.down * (1 - t); }, bW = function (t) { return bw * (0.75 + 0.35 * Math.sin(PI * Math.min(1, t + 0.22))) * (1 - 0.72 * Math.pow(t, 2.2)); };
      b.add(gridSurf(10, 4, function (u, v, o) { var f = v * 2 - 1; o.copy(faceAt(sx * bX(u), bY(u) + f * bW(u) * 1.9, fem, 0.0009 * (1 - f * f) - 0.0003)); }, [0, 0, 1]), { pbr: [0.85, 0], c: function (v, c, u, vv) { var f = 1 - Math.abs(vv * 2 - 1); c.copy(C.skin).lerp(C.brow, (fem ? 0.82 : 0.8) * sstep(0, 0.9, f) * sstep(-0.02, 0.16, u) * sstep(1.05, 0.8, u)); } });
      var hP = [], hN = [], hI = [], nh = fem ? 34 : 46;
      for (j = 0; j < nh; j++) {
        var ht = j / nh * 0.97, f1 = (br() * 2 - 1) * 0.9, an = lerp(1.15, -0.25, Math.pow(ht, 0.6)) - f1 * 0.35, hl = (0.0052 + 0.0022 * br()) * (1 - 0.25 * ht), hx = bX(ht), hy = bY(ht) + f1 * bW(ht), p0 = faceAt(sx * hx, hy, fem, 0.0007), p1 = faceAt(sx * (hx + Math.cos(an) * hl), hy + Math.sin(an) * hl, fem, 0.0015), wx = -Math.sin(an) * 0.00055, wy = Math.cos(an) * 0.00055, hq = hP.length / 3;
        hP.push(p0.x + sx * wx, p0.y + wy, p0.z, p0.x - sx * wx, p0.y - wy, p0.z, p1.x, p1.y, p1.z); hN.push(sx * 0.2, 0.1, 0.97, sx * 0.2, 0.1, 0.97, sx * 0.2, 0.1, 0.97); hI.push(hq, sx > 0 ? hq + 1 : hq + 2, sx > 0 ? hq + 2 : hq + 1);
      }
      var hg = new T.BufferGeometry(); hg.setAttribute('position', new T.Float32BufferAttribute(hP, 3)); hg.setAttribute('normal', new T.Float32BufferAttribute(hN, 3)); hg.setIndex(hI);
      b.add(hg, { c: shade(C.brow, 0.8), pbr: [0.85, 0] });
    });
    // boca: dos labios con volumen, interior y dientes
    var W = (fem ? 0.0222 : 0.0243) * (FV.mw || 1) + 0.0045 * X.smile - 0.003 * X.open, hU = (fem ? 0.0082 : 0.0062) * (FV.lu || 1), hL = (fem ? 0.0102 : 0.0088) * (FV.ll || 1), cy = MOUTH_Y + 0.0036 + 0.0062 * X.smile - 0.003 * X.down;
    var seam = function (t) { var q = 1 - t * t; return lerp(cy, MOUTH_Y - 0.0015 * X.smile, q) - 0.0007 * Math.cos(t * 7) * q; }, bell = function (t) { return Math.pow(Math.max(0, 1 - t * t), 0.75); };
    [1, 0].forEach(function (up) {
      b.add(gridSurf(16, 6, function (u, v, o) {
        var t = u * 2 - 1, q = bell(t), s0 = seam(t) + (up ? 0.0012 * X.open : -0.0155 * X.open - 0.0005 * X.smile) * q, bow = up ? 1 - 0.16 * Math.exp(-t * t / 0.012) + 0.1 * Math.exp(-Math.pow(Math.abs(t) - 0.24, 2) / 0.02) : 1 - 0.12 * Math.pow(Math.abs(t), 1.5);
        var h = (up ? hU * (1 - 0.18 * X.smile) * Math.max(0, 1 - Math.pow(Math.abs(t), 1.25)) : -hL * (1 - 0.15 * X.smile) * q) * bow;
        var pr = (up ? 0.0027 : 0.0042) * Math.pow(Math.max(0, Math.sin(PI * Math.pow(v, up ? 0.75 : 0.62))), 0.8) * (0.25 + 0.75 * q) + (v < 0.01 ? -0.0012 * q : 0);
        o.copy(faceAt(t * W, s0 + h * v + (up ? 0.0002 : -0.0002), fem, pr + (v > 0.99 ? -0.0004 : 0.0005) - (Math.abs(t) > 0.99 ? 0.0006 : 0)));
      }, [0, 0, 1]), { pbr: [fem ? 0.5 : 0.66, 0], c: function (v, c, u, vv) { var e = sstep(0.78, 1, vv), t = Math.abs(u * 2 - 1); c.copy(C.lip); if (up) c.multiplyScalar(0.86); else c.lerp(_c2.set('#ffd9cc'), 0.07 * Math.sin(PI * vv)); c.lerp(C.skin, e * 0.8); c.lerp(C.dark, 0.85 * sstep(0.3, 0, vv) + 0.3 * sstep(0.85, 1, t) * (1 - e)); } });
    });
    var inner = function (f0, f1, dz, c, pbr) { b.add(gridSurf(8, 1, function (u, v, o) { var t = (u * 2 - 1) * 0.9, q = bell(t); o.copy(faceAt(t * W, lerp(seam(t) + 0.0016 * X.open * q, seam(t) - 0.0165 * X.open * q - 0.0003, lerp(f0, f1, v)), fem, dz)); }, [0, 0, 1]), { c: c, pbr: pbr }); };
    inner(0, 1, 0.0001, '#260b0a', [0.7, 0]); inner(0, 0.42, 0.0005, '#e9e3d6', [0.35, 0]);
    return b.build();
  }
  function buildFace(ch, fem, C) {
    var zero = { blink: 0, up: 0, down: 0, open: 0, smile: 0 }, base = faceBuilder(ch, fem, C, zero), P = [], Nn = [], i;
    for (i = 0; i < FACE_KEYS.length; i++) {
      var E = { blink: 0, up: 0, down: 0, open: 0, smile: 0 }; E[FACE_KEYS[i]] = 1;
      var g = faceBuilder(ch, fem, C, E);
      P.push(new T.Float32BufferAttribute(g.attributes.position.array.slice(), 3)); Nn.push(new T.Float32BufferAttribute(g.attributes.normal.array.slice(), 3));
      g.dispose();
    }
    base.morphAttributes.position = P; base.morphAttributes.normal = Nn;
    var m = new T.Mesh(base, material()); m.castShadow = false; m.name = 'face';
    return m;
  }

  /* ───────────────────────── manos (morph abierto → puño, con normales) ───────────────────────── */
  function chainGeo(pts, radii, ref, radial) {
    radial = radial || 7;
    var n = pts.length, P = [], I = [], i, j, d = new T.Vector3(), xa = new T.Vector3(), ya = new T.Vector3(), rings = [];
    for (i = 0; i < n; i++) {
      if (i === 0) d.subVectors(pts[1], pts[0]); else if (i === n - 1) d.subVectors(pts[n - 1], pts[n - 2]); else d.subVectors(pts[i + 1], pts[i - 1]);
      d.normalize();
      rings.push({ c: pts[i].clone(), d: d.clone(), r: radii[i] });
    }
    var last = rings[n - 1], r = last.r;
    rings.push({ c: last.c.clone().addScaledVector(last.d, r * 0.55), d: last.d, r: r * 0.84 });
    rings.push({ c: last.c.clone().addScaledVector(last.d, r * 0.9), d: last.d, r: r * 0.45 });
    for (i = 0; i < rings.length; i++) {
      var R = rings[i];
      xa.copy(ref).addScaledVector(R.d, -ref.dot(R.d)).normalize(); ya.crossVectors(R.d, xa);
      for (j = 0; j < radial; j++) { var a = j / radial * TAU, ca = Math.cos(a) * R.r, sa = Math.sin(a) * R.r; P.push(R.c.x + xa.x * ca + ya.x * sa, R.c.y + xa.y * ca + ya.y * sa, R.c.z + xa.z * ca + ya.z * sa); }
    }
    var tip = last.c.clone().addScaledVector(last.d, r * 1.02); P.push(tip.x, tip.y, tip.z);
    var base = rings[0].c.clone().addScaledVector(rings[0].d, -rings[0].r * 0.5); P.push(base.x, base.y, base.z);
    var nr = rings.length;
    for (i = 0; i < nr - 1; i++) for (j = 0; j < radial; j++) { var a0 = i * radial + j, a1 = i * radial + (j + 1) % radial, b0 = a0 + radial, b1 = a1 + radial; I.push(a0, a1, b0, a1, b1, b0); }
    for (j = 0; j < radial; j++) { I.push((nr - 1) * radial + j, (nr - 1) * radial + (j + 1) % radial, nr * radial); I.push((j + 1) % radial, j, nr * radial + 1); }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(I);
    var cc = rings[Math.floor(n / 2)].c;
    return outward(g, cc.x, cc.y, cc.z);
  }
  var NAIL = null;          // {c, len}: esmalte de la mano que se está armando (null = guante)
  function handBuilder(side, curl, color, S) {
    var b = new Builder(), o = { c: color, pbr: HPBR }, f, V = function (x, y, z) { return new T.Vector3(x, y, z); };
    b.add(sculpt(sph(1, 14, 10), function (v) { var y = v.y; v.x *= 0.041 * (1 - 0.16 * (y < 0 ? -y : 0)); v.y = 0.05 + y * 0.052; v.z = v.z * (0.0185 + 0.004 * (y < 0 ? -y : 0)) + (curl ? 0.004 * (1 - y * y) : 0); }), o);
    var lens = [0.064, 0.073, 0.068, 0.054], rad = [0.0108, 0.0112, 0.0106, 0.0094];
    var ref = V(1, 0, 0);
    for (f = 0; f < 4; f++) {
      var bx = (f - 1.5) * 0.0222, sp = curl ? (f - 1.5) * 0.02 : (f - 1.5) * 0.11;
      var a1 = curl ? 1.38 : 0.14 + 0.05 * f, a2 = curl ? 1.5 : 0.2, a3 = curl ? 0.95 : 0.14, L = lens[f];
      var p0 = V(bx, 0.086 - Math.abs(f - 1.4) * 0.004, 0.002), th = a1, pts = [p0.clone().add(V(0, -0.016, 0)), p0], p = p0.clone();
      var segs = [0.46, 0.3, 0.24], angs = [a1, a2, a3], k;
      for (k = 0; k < 3; k++) { if (k) th += angs[k]; p = p.clone().add(V(Math.sin(sp) * Math.cos(th), Math.cos(th), Math.sin(th)).multiplyScalar(L * segs[k])); pts.push(p); }
      b.add(chainGeo(pts, [rad[f] * 1.05, rad[f], rad[f] * 0.94, rad[f] * 0.86, rad[f] * 0.78], ref, 5), o);
      if (NAIL) {          // uña: plaquita sobre el dorso de la última falange
        var nl = NAIL.len, dy = Math.cos(th), dz = Math.sin(th), nr = rad[f] * 0.8;
        b.add(ell(nr * 0.82, nr * (0.9 + nl), 0.0034, 8, 5), { c: NAIL.c, pbr: PATENT, p: [p.x, p.y - dy * nr * (0.75 - nl) + dz * nr * 0.62, p.z - dz * nr * (0.75 - nl) - dy * nr * 0.62], r: [th, 0, 0] });
      }
    }
    var tx = -side, t0 = V(tx * 0.03, 0.028, 0.006);
    var t1 = curl ? V(tx * 0.03, 0.05, 0.03) : V(tx * 0.054, 0.05, 0.016);
    var t2 = curl ? V(tx * 0.012, 0.066, 0.046) : V(tx * 0.068, 0.076, 0.022);
    var t3 = curl ? V(-tx * 0.008, 0.07, 0.05) : V(tx * 0.074, 0.098, 0.025);
    b.add(chainGeo([t0, t1, t2, t3], [0.0155, 0.0135, 0.012, 0.0105], V(0, -0.6, 0.8), 7), o);
    b.add(ell(0.02, 0.026, 0.014, 8, 6), { c: color, pbr: HPBR, p: [tx * 0.026, 0.036, 0.006], r: [0, 0, tx * -0.5] });   // base del pulgar
    b.add(ell(0.03, 0.018, 0.023, 10, 6), { c: color, pbr: HPBR, p: [0, 0.004, 0] });                                    // muñeca
    return b;
  }
  function buildHand(side, color, scale) {
    var open = handBuilder(side, 0, color).build(), fist = handBuilder(side, 1, color).build();
    open.morphAttributes.position = [new T.Float32BufferAttribute(fist.attributes.position.array.slice(), 3)];
    open.morphAttributes.normal = [new T.Float32BufferAttribute(fist.attributes.normal.array.slice(), 3)];
    fist.dispose();
    var m = new T.Mesh(open, material()); m.castShadow = true; m.name = 'hand';
    m.scale.setScalar(scale || 1);
    return m;
  }

  /* ───────────────────────── zapatillas Vans ───────────────────────── */
  // crudo: origen en el tobillo, punta hacia +Z, suela entre y = -0.051 - espesor  y  y = -0.051
  var SOLE_Y = -0.051, ZH = -0.1095, ZT = 0.1895, ZL = ZT - ZH;
  // perfil lateral del borde superior (alto normalizado a la altura total, 40 muestras de talón a punta) medido sobre las fotos de producto
  var SIL_OLD = [0.38, 0.67, 0.74, 0.72, 0.68, 0.65, 0.63, 0.62, 0.62, 0.63, 0.65, 0.68, 0.75, 0.81, 0.89, 0.98, 0.99, 0.96, 0.92, 0.87, 0.83, 0.78, 0.74, 0.71, 0.68, 0.64, 0.61, 0.57, 0.55, 0.50, 0.47, 0.45, 0.44, 0.42, 0.41, 0.39, 0.38, 0.37, 0.35, 0.31];
  var SIL_SLIP = [0.51, 0.79, 0.88, 0.83, 0.80, 0.75, 0.72, 0.69, 0.67, 0.69, 0.68, 0.68, 0.68, 0.69, 0.71, 0.72, 0.93, 1.04, 0.95, 0.87, 0.84, 0.81, 0.76, 0.72, 0.69, 0.67, 0.64, 0.62, 0.60, 0.57, 0.56, 0.54, 0.53, 0.52, 0.51, 0.49, 0.48, 0.47, 0.46, 0.37];
  var SIL_SK8 = [0.32, 0.91, 0.93, 0.92, 0.91, 0.91, 0.91, 0.91, 0.90, 0.91, 0.91, 0.93, 0.98, 0.99, 0.93, 0.86, 0.81, 0.76, 0.71, 0.67, 0.64, 0.60, 0.58, 0.54, 0.52, 0.50, 0.48, 0.47, 0.45, 0.42, 0.39, 0.37, 0.36, 0.35, 0.35, 0.35, 0.34, 0.31, 0.31, 0.27];
  var SIL_KNU = [0.29, 0.84, 0.73, 0.74, 0.75, 0.71, 0.63, 0.60, 0.57, 0.59, 0.61, 0.63, 0.67, 0.74, 0.78, 0.99, 0.98, 0.97, 0.95, 0.91, 0.90, 0.81, 0.72, 0.72, 0.66, 0.64, 0.59, 0.56, 0.52, 0.49, 0.47, 0.46, 0.45, 0.44, 0.43, 0.42, 0.42, 0.42, 0.41, 0.37];
  // ts: grosor de suela bajo SOLE_Y · H/ts0/S: altura total y perfil de la foto · ball: medio ancho en el antepié · zo0/zo1: boca del cuello · rim: radio del borde del cuello
  // path: recorrido de la Sidestripe [z, alto sobre SOLE_Y, ...] trazado sobre la foto lateral
  function curveY(tab) {          // interpolación cúbica monótona de [[y, valor], ...]
    var n = tab.length, d = [], m = [], i;
    for (i = 0; i < n - 1; i++) d.push((tab[i + 1][1] - tab[i][1]) / (tab[i + 1][0] - tab[i][0]));
    for (i = 0; i < n; i++) m.push(i === 0 ? d[0] : (i === n - 1 ? d[n - 2] : (d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]))));
    return function (y) {
      if (y <= tab[0][0]) return tab[0][1]; if (y >= tab[n - 1][0]) return tab[n - 1][1];
      var j = 0; while (y > tab[j + 1][0]) j++;
      var h = tab[j + 1][0] - tab[j][0], t = (y - tab[j][0]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * tab[j][1] + (t3 - 2 * t2 + t) * h * m[j] + (3 * t2 - 2 * t3) * tab[j + 1][1] + (t3 - t2) * h * m[j + 1];
    };
  }
  function spow(v, e) { return v < 0 ? -Math.pow(-v, e) : Math.pow(v, e); }
  function gridSurf(nu, nv, fn, want) {
    var P = [], U = [], I = [], i, j, o = new T.Vector3();
    for (j = 0; j <= nv; j++) for (i = 0; i <= nu; i++) { fn(i / nu, j / nv, o); P.push(o.x, o.y, o.z); U.push(i / nu, j / nv); }
    for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) {
      var a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      I.push(a, c, b, b, c, d);
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
    if (want) {          // orientar las caras hacia `want`
      var n = g.attributes.normal, sum = 0;
      for (i = 0; i < n.count; i++) sum += n.getX(i) * want[0] + n.getY(i) * want[1] + n.getZ(i) * want[2];
      if (sum < 0) flipFaces(g);
    }
    return g;
  }
  /* ───────────────────────── IK de 2 huesos ───────────────────────── */
  var _ikd = new T.Vector3(), _ikp = new T.Vector3(), _pb = new T.Vector3(), _px = new T.Vector3(), _pz = new T.Vector3(), _pm = new T.Matrix4();
  function ik(J, F, a, b, pole, K, E) {
    _ikd.subVectors(F, J);
    var L = _ikd.length();
    if (L < 1e-6) { _ikd.set(0, -1, 0); L = 0; } else _ikd.multiplyScalar(1 / L);
    var maxL = a + b - 0.004, minL = Math.abs(a - b) + 0.03;
    var Lc = L > maxL ? maxL : (L < minL ? minL : L);
    E.copy(J).addScaledVector(_ikd, Lc);
    var x = (a * a - b * b + Lc * Lc) / (2 * Lc);
    var h = Math.sqrt(Math.max(0, a * a - x * x));
    _ikp.copy(pole).addScaledVector(_ikd, -pole.dot(_ikd));
    if (_ikp.lengthSq() < 1e-8) { _ikp.set(1, 0, 0).addScaledVector(_ikd, -_ikd.x); if (_ikp.lengthSq() < 1e-8) _ikp.set(0, 0, 1); }
    _ikp.normalize();
    K.copy(J).addScaledVector(_ikd, x).addScaledVector(_ikp, h);
  }
  // hueso de A a B (+Y local), con el +Z local orientado hacia `ref` (evita que el miembro gire sobre su eje)
  function placeBone(m, A, B, ref) {
    m.position.copy(A); _pb.subVectors(B, A);
    var l = _pb.length(); if (l < 1e-6) return;
    _pb.multiplyScalar(1 / l);
    _pz.copy(ref).addScaledVector(_pb, -ref.dot(_pb));
    if (_pz.lengthSq() < 1e-8) { _pz.set(0, 0, 1).addScaledVector(_pb, -_pb.z); if (_pz.lengthSq() < 1e-8) _pz.set(1, 0, 0); }
    _pz.normalize(); _px.crossVectors(_pb, _pz);
    _pm.makeBasis(_px, _pb, _pz); m.quaternion.setFromRotationMatrix(_pm);
  }
  function chainMatrix(obj, top, out) {
    out.copy(obj.matrix);
    var p = obj.parent;
    while (p && p !== top) { out.premultiply(p.matrix); p = p.parent; }
    return out;
  }

  /* ───────────────────────── sombra de contacto + chispas ───────────────────────── */
  var BLOB = null;
  function blobTex() {
    if (BLOB) return BLOB;
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.7)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.32)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    BLOB = new T.CanvasTexture(c);
    return BLOB;
  }
  function makeBlob(scene) {
    var geo = new T.PlaneGeometry(1, 1); geo.rotateX(-PI / 2);
    var mat = new T.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    var m = new T.Mesh(geo, mat); m.renderOrder = 2; m.frustumCulled = false; scene.add(m);
    return m;
  }

  /* ═════════════════════════ EFX Night Run: cuerpos, ropa y baile ═════════════════════════ */
  var V3 = T.Vector3, HPBR = SKIN;
  var LEATHER = [0.52, 0.04], LATEX = [0.17, 0.12], SATIN = [0.36, 0.16], CHROME = [0.2, 0.62], GOLD = [0.26, 0.7], SEQ = [0.3, 0.5], SHEER = [0.4, 0.02], PATENT = [0.12, 0.1];
  var SKIN_TONES = ['#f3cfb0', '#e2b089', '#c98d5c', '#8f5a32', '#5c3822'];
  var HAIR_STYLES = ['long', 'bob', 'curly', 'ponytail', 'bun', 'braids', 'afro', 'short', 'buzz', 'none', 'diva'];
  var HAIR_COLORS = ['#17110e', '#3a2416', '#7a5230', '#d9bd72', '#a83a1e', '#e8e2d6', '#c8102e', '#ff2bd6', '#7b2cff', '#2bd6ff'];
  var ACCENTS = ['#d3122f', '#8f0f1f', '#141417', '#ff5a1f', '#f5b921', '#c9ced6', '#ff2bd6', '#7b2cff'];      // rojos, negro, fuego y cromo primero; queda un rosa
  // medidas (m): hombro, pecho, cintura, cadera (medio ancho / fondo), busto, glúteo, muslo, gemelo, brazo, cuello
  var BODIES = {
    curvy:    { fem: 1, h: 0.975, sh: 0.158, chW: 0.132, chD: 0.092, waW: 0.094, waD: 0.079, hipW: 0.180, hipD: 0.114, bust: 0.054, pec: 0, glute: 0.044, belly: 0.004, thigh: 0.090, calf: 0.053, arm: 0.038, neck: 0.041, head: 1.17 },
    slim:     { fem: 1, h: 1.075, sh: 0.150, chW: 0.122, chD: 0.082, waW: 0.091, waD: 0.072, hipW: 0.138, hipD: 0.090, bust: 0.026, pec: 0, glute: 0.020, belly: 0, thigh: 0.064, calf: 0.043, arm: 0.031, neck: 0.039, head: 1.11 },
    athletic: { fem: 0, h: 1.10, sh: 0.212, chW: 0.172, chD: 0.110, waW: 0.122, waD: 0.088, hipW: 0.146, hipD: 0.098, bust: 0, pec: 0.022, glute: 0.026, belly: 0, thigh: 0.084, calf: 0.058, arm: 0.051, neck: 0.058, head: 1.1 },
    broad:    { fem: 0, h: 1.13, sh: 0.232, chW: 0.204, chD: 0.136, waW: 0.190, waD: 0.142, hipW: 0.188, hipD: 0.128, bust: 0, pec: 0.016, glute: 0.032, belly: 0.046, thigh: 0.104, calf: 0.066, arm: 0.062, neck: 0.068, head: 1.1 }
  };
  var SHOES = {
    stiletto: { heel: 0.095, plat: 0.012, toe: 0, post: 0, w: 1 },
    platform: { heel: 0.165, plat: 0.08, toe: 1, post: 1, w: 1.08 },
    combat:   { heel: 0.03, plat: 0.022, toe: 1, post: 2, w: 1.14, flat: true },
    stomper:  { heel: 0.045, plat: 0.05, toe: 1, post: 2, w: 1.18, flat: true }
  };
  var STYLES = {
    fetish:   { name: 'Fetish', accent: '#c8102e', shoe: 'stiletto' },
    sado:     { name: 'Sado', accent: '#ff5a1f', shoe: 'stomper' },
    gatubela: { name: 'Gatúbela', accent: '#cfd4dc', shoe: 'stiletto' },
    raso:     { name: 'Raso & puntilla', accent: '#b80f2a', shoe: 'stiletto' },
    harness:  { name: 'Bóxer + arnés', accent: '#ff8a00', shoe: 'combat' },
    drag:     { name: 'Drag Diva', accent: '#e0162b', shoe: 'platform', pad: true }
  };
  var BONE = { hips: 0, spine: 1, chest: 2, head: 3, thigh: [4, 7], shin: [5, 8], foot: [6, 9], upper: [10, 13], fore: [11, 14], hand: [12, 15], tail: 16 };

  function normCharacter(ch) {
    ch = ch || {};
    var o = {}, hair = ch.hair || {};
    o.body = BODIES[ch.body] ? ch.body : 'curvy';
    o.style = STYLES[ch.style] ? ch.style : 'fetish';
    o.skin = typeof ch.skin === 'string' && ch.skin.charAt(0) === '#' ? ch.skin : SKIN_TONES[clamp(Math.round(+ch.skin || 0), 0, SKIN_TONES.length - 1)];
    o.accent = typeof ch.accent === 'string' && /^#[0-9a-f]{3,8}$/i.test(ch.accent) ? ch.accent : STYLES[o.style].accent;
    o.hairStyle = typeof hair === 'string' ? hair : (hair.style || (BODIES[o.body].fem ? 'long' : 'short'));
    if (HAIR_STYLES.indexOf(o.hairStyle) < 0) o.hairStyle = 'short';
    o.hairColor = hair.color || '#17110e';
    o.fem = ch.face ? ch.face === 'f' : !!BODIES[o.body].fem;
    o.beard = ch.beard || 'none';
    o.seed = String(ch.seed != null ? ch.seed : hashStr(o.body + o.style + o.skin + o.hairStyle + o.hairColor));
    return o;
  }
  function randomCharacter(seed) {
    var r = rng(seed == null ? Math.floor(Math.random() * 1e9) : (typeof seed === 'number' ? seed : hashStr(String(seed))));
    var body = pick(r, ['curvy', 'slim', 'athletic', 'broad']), style = pick(r, ['fetish', 'sado', 'gatubela', 'raso', 'harness', 'drag']), fem = !!BODIES[body].fem;
    return {
      body: body, skin: Math.floor(r() * 5) % 5, style: style, accent: r() < 0.5 ? STYLES[style].accent : pick(r, ACCENTS),
      hair: { style: pick(r, fem ? ['long', 'bob', 'curly', 'ponytail', 'bun', 'braids', 'afro'] : ['short', 'buzz', 'curly', 'afro', 'long', 'short', 'none']), color: pick(r, HAIR_COLORS) },
      beard: !fem && r() < 0.4 ? pick(r, ['stubble', 'beard', 'moustache', 'goatee']) : 'none', seed: Math.floor(r() * 1e6)
    };
  }

  /* ───────────────────────── constructor con piel (índices y pesos de hueso) ───────────────────────── */
  function SkinB() { Builder.call(this); this.SI = []; this.SW = []; }
  SkinB.prototype = Object.create(Builder.prototype);
  var _w4 = [0, 0, 1, 0];
  // w: índice de hueso (rígido) o function(x, y, z, out[i0, i1, w0, w1]).  o.paint(v3, color) -> pbr | undefined
  SkinB.prototype.put = function (g, o, w) {
    var n0 = this.n, k, paint = o && o.paint;
    if (paint) { o = { c: function (v, c) { c.setRGB(1, 1, 1); }, pbr: o.pbr, uv: o.uv, p: o.p, r: o.r, s: o.s, m: o.m }; }
    this.add(g, o);
    for (k = n0; k < this.n; k++) {
      if (typeof w === 'number') this.SI.push(w, 0, 0, 0), this.SW.push(1, 0, 0, 0);
      else { w(this.P[k * 3], this.P[k * 3 + 1], this.P[k * 3 + 2], _w4); this.SI.push(_w4[0], _w4[1], 0, 0); this.SW.push(_w4[2], _w4[3], 0, 0); }
      if (paint) {
        _c.setRGB(1, 1, 1); var pb = paint(_v.set(this.P[k * 3], this.P[k * 3 + 1], this.P[k * 3 + 2]), _c, k - n0);
        this.C[k * 3] = _c.r; this.C[k * 3 + 1] = _c.g; this.C[k * 3 + 2] = _c.b;
        if (pb) { this.B[k * 2] = pb[0]; this.B[k * 2 + 1] = pb[1]; }
      }
    }
    return this;
  };
  SkinB.prototype.buildSkinned = function () {
    var g = this.build();
    g.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.SI, 4));
    g.setAttribute('skinWeight', new T.Float32BufferAttribute(this.SW, 4));
    return g;
  };

  function fold(x) { x = ((x % 2) + 2) % 2; return x > 1 ? 2 - x : x; }
  function gs(x) { return Math.exp(-x * x); }
  // orienta las caras hacia afuera de un eje vertical (cx, cz)
  function faceOut(g, ctr) {
    g.computeVertexNormals();
    var p = g.attributes.position, n = g.attributes.normal, s = 0, i, c = new V3();
    for (i = 0; i < p.count; i++) { ctr(_v.set(p.getX(i), p.getY(i), p.getZ(i)), c); s += n.getX(i) * (_v.x - c.x) + n.getY(i) * (_v.y - c.y) + n.getZ(i) * (_v.z - c.z); }
    if (s < 0) flipFaces(g);
    return g;
  }
  // superficie paramétrica (u, v) con corrimiento a lo largo de la normal real (prendas ajustadas al cuerpo)
  function Surf(f0, sgn, du, dv, w, ctr) {
    var a = new V3(), b = new V3(), c = new V3(), d = new V3(), self = this;
    this.w = w; this.ctr = ctr; this.f0 = f0;
    this.n = function (u, v, o) { f0(u + du, v, a); f0(u - du, v, b); f0(u, v + dv, c); f0(u, v - dv, d); a.sub(b); c.sub(d); return o.crossVectors(a, c).normalize().multiplyScalar(sgn); };
    this.f = function (u, v, off, o) { if (!off) return f0(u, v, o); self.n(u, v, d); var nx = d.x, ny = d.y, nz = d.z; f0(u, v, o); o.x += nx * off; o.y += ny * off; o.z += nz * off; return o; };
    this.du = du; this.dv = dv;
  }
  // matriz de apoyo en un punto de la superficie: X = a lo largo de u, Z = normal
  Surf.prototype.frame = function (u, v, off, out) {
    var p = new V3(), n = new V3(), x = new V3(), y = new V3(), q = new V3();
    this.f(u, v, off, p); this.n(u, v, n); this.f0(u + this.du, v, x); this.f0(u - this.du, v, q); x.sub(q); x.addScaledVector(n, -x.dot(n)).normalize(); y.crossVectors(n, x);
    return (out || new T.Matrix4()).makeBasis(x, y, n).setPosition(p);
  };
  // prenda: malla sobre la superficie.  o: {u0,u1 (si faltan: vuelta entera), v0, v1 (número o fn(u)), nu, nv, off (número o fn(u,t)), rep:[ru,rv]}
  function shell(S, o) {
    var wrap = o.u0 == null, u0 = wrap ? -PI : o.u0, u1 = wrap ? PI : o.u1, nu = o.nu || 32, nv = o.nv || 6, cols = wrap ? nu : nu + 1;
    var P = [], U = [], I = [], i, j, p = new V3(), rep = o.rep || [2, 2];
    for (j = 0; j <= nv; j++) for (i = 0; i < cols; i++) {
      var u = u0 + (u1 - u0) * i / nu, t = j / nv, a = typeof o.v0 === 'function' ? o.v0(u) : o.v0, b = typeof o.v1 === 'function' ? o.v1(u) : o.v1;
      S.f(u, a + (b - a) * t, typeof o.off === 'function' ? o.off(u, t) : (o.off || 0), p);
      P.push(p.x, p.y, p.z); U.push(fold(i / nu * rep[0]), fold(t * rep[1]));
    }
    for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) {
      var i1 = wrap ? (i + 1) % nu : i + 1, A = j * cols + i, B = j * cols + i1, C = (j + 1) * cols + i, D2 = (j + 1) * cols + i1;
      I.push(A, B, C, B, D2, C);
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I);
    return faceOut(g, S.ctr);
  }
  // parche polar alrededor de (u0, v0): radio rf(θ) en metros sobre la superficie (copas, pezoneras, parches)
  function disc(S, u0, v0, rf, off, nt, nr, mu) {
    var P = [], U = [], I = [], i, j, p = new V3(), pa = new V3(), pb = new V3();
    S.f0(u0 + S.du, v0, pa); S.f0(u0 - S.du, v0, pb); var ku = 2 * S.du / Math.max(1e-5, pa.distanceTo(pb));        // radianes por metro
    S.f0(u0, v0 + S.dv, pa); S.f0(u0, v0 - S.dv, pb); var kv = 2 * S.dv / Math.max(1e-5, pa.distanceTo(pb));
    nt = nt || 16; nr = nr || 3;
    for (j = 0; j <= nr; j++) for (i = 0; i < nt; i++) {
      var th = i / nt * TAU, r = (typeof rf === 'function' ? rf(th) : rf) * j / nr, e = typeof off === 'function' ? off(j / nr, th) : off;
      S.f(u0 + Math.cos(th) * r * ku * (mu || 1), v0 + Math.sin(th) * r * kv, e, p); P.push(p.x, p.y, p.z); U.push(0.5 + 0.5 * Math.cos(th) * j / nr, 0.5 + 0.5 * Math.sin(th) * j / nr);
    }
    for (j = 0; j < nr; j++) for (i = 0; i < nt; i++) { var i1 = (i + 1) % nt, A = j * nt + i, B = j * nt + i1, C = (j + 1) * nt + i, D2 = (j + 1) * nt + i1; I.push(A, B, C, B, D2, C); }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I);
    return faceOut(g, S.ctr);
  }
  // correa: cinta de ancho w (m) por una poligonal [[u, v], ...] sobre la superficie, con cantos biselados
  function strap(S, pts, w, off, n, closed) {
    var cv = new T.SplineCurve(pts.map(function (q) { return new T.Vector2(q[0], q[1]); })), P = [], U = [], I = [], k, j;
    n = n || Math.max(6, pts.length * 5);
    var p0 = new V3(), p1 = new V3(), tn = new V3(), nn = new V3(), sd = new V3(), pa = new V3(), pv = new V3(), q0 = new T.Vector2(), q1 = new T.Vector2(), p = new V3(), e = 0.004;
    for (k = 0; k <= n; k++) {
      var t = k / n; cv.getPoint(clamp(t - e, 0, 1), q0); cv.getPoint(clamp(t + e, 0, 1), q1);
      S.f0(q0.x, q0.y, p0); S.f0(q1.x, q1.y, p1); tn.subVectors(p1, p0).normalize();
      var u = (q0.x + q1.x) / 2, v = (q0.y + q1.y) / 2;
      S.n(u, v, nn); sd.crossVectors(nn, tn).normalize();
      S.f0(u + S.du, v, pa); S.f0(u - S.du, v, p0); pa.sub(p0).multiplyScalar(0.5 / S.du);
      S.f0(u, v + S.dv, pv); S.f0(u, v - S.dv, p0); pv.sub(p0).multiplyScalar(0.5 / S.dv);
      var a11 = pa.dot(pa), a12 = pa.dot(pv), a22 = pv.dot(pv), b1 = pa.dot(sd) * w / 2, b2 = pv.dot(sd) * w / 2, det = a11 * a22 - a12 * a12 || 1e-9;
      var du = (b1 * a22 - b2 * a12) / det, dv = (a11 * b2 - a12 * b1) / det;
      var X = [-1, -0.72, 0.72, 1], O = [0.2, 1, 1, 0.2];
      for (j = 0; j < 4; j++) { S.f(u + du * X[j], v + dv * X[j], off * O[j], p); P.push(p.x, p.y, p.z); U.push(j / 3, fold(t * 8)); }
    }
    for (k = 0; k < n; k++) for (j = 0; j < 3; j++) { var A = k * 4 + j, B = A + 1, C = A + 4, D2 = C + 1; I.push(A, B, C, B, D2, C); }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I);
    return faceOut(g, S.ctr);
  }

  /* ───────────────────────── cuerpo: medidas, superficies y esqueleto ───────────────────────── */
  function bodyDims(ch) {
    var d0 = BODIES[ch.body], st = STYLES[ch.style], D = {}, k;
    for (k in d0) D[k] = d0[k];
    if (st.pad) { D.bust = Math.max(D.bust, 0.042); D.hipW += 0.008; D.glute += 0.008; D.pec = 0; if (!D.fem) D.waW -= 0.008; }      // drag: relleno de busto y cadera
    var fem = !!D.fem;
    D.shY = fem ? 0.375 : 0.408; D.nkY = D.shY + 0.085; D.waY = fem ? 0.152 : 0.14; D.buY = D.shY - 0.105;
    D.AU = fem ? 0.262 : 0.285; D.AF = fem ? 0.24 : 0.262; D.TH = 0.445; D.SN = 0.43; D.LL = D.TH + D.SN;
    D.hjx = D.hipW * 0.5; D.shoe = SHOES[st.shoe]; D.ankH = D.shoe.plat + D.shoe.heel + 0.064; D.HY = D.ankH + D.LL;
    D.bx = D.chW * (D.bust > 0 ? 0.5 : 0.47); D.by = D.buY - (D.bust > 0 ? 0.012 : -0.008);
    return D;
  }
  function bodySurfaces(D) {
    var hw = D.hipW, hd = D.hipD, ww = D.waW, wd = D.waD, cw = D.chW, cd = D.chD, nk = D.neck, sw = D.sh - D.arm * 0.5;
    var sA = D.sh - D.arm * 0.62, sB = D.sh - D.arm * 0.86, sC = lerp(D.sh - D.arm * 1.2, nk, 0.3), sD = lerp(D.sh - D.arm * 1.2, nk, 0.72);
    var tW = curveY([[-0.114, 0.006], [-0.1, hw * 0.3], [-0.075, hw * 0.66], [-0.04, hw * 0.955], [0, hw], [0.05, lerp(hw, ww, 0.34)], [D.waY, ww], [D.waY + 0.09, lerp(ww, cw, 0.66)], [D.buY, cw], [D.shY - 0.03, Math.max(cw, sA)], [D.shY + 0.008, sB], [D.shY + 0.04, sC], [D.shY + 0.066, sD], [D.nkY, nk * 1.16], [D.nkY + 0.03, nk], [D.nkY + 0.1, nk * 0.96]]);
    var tF = curveY([[-0.114, 0.006], [-0.1, hd * 0.42], [-0.075, hd * 0.7], [-0.04, hd * 0.9], [0, hd * 0.93], [0.05, lerp(hd, wd, 0.3) * 0.96], [D.waY, wd], [D.waY + 0.09, lerp(wd, cd, 0.6)], [D.buY, cd], [D.shY - 0.03, cd * 0.86], [D.shY + 0.015, cd * 0.68], [D.shY + 0.046, cd * 0.5], [D.shY + 0.07, nk * 1.2], [D.nkY, nk * 1.06], [D.nkY + 0.03, nk], [D.nkY + 0.1, nk]]);
    var tB = curveY([[-0.114, 0.006], [-0.1, hd * 0.5], [-0.075, hd * 0.86], [-0.04, hd], [0, hd], [0.05, lerp(hd, wd, 0.4) * 0.95], [D.waY, wd * 0.84], [D.waY + 0.09, lerp(wd, cd, 0.6) * 0.92], [D.buY, cd * 0.97], [D.shY - 0.03, cd * 0.93], [D.shY + 0.015, cd * 0.78], [D.shY + 0.046, cd * 0.6], [D.shY + 0.07, nk * 1.36], [D.nkY, nk * 1.12], [D.nkY + 0.03, nk], [D.nkY + 0.1, nk]]);
    var tZ = curveY([[-0.1, 0], [0, 0], [D.waY, 0.012], [D.buY, 0.004], [D.shY, -0.008], [D.nkY, -0.004], [D.nkY + 0.09, 0.006]]);
    var bx = D.bx, by = D.by, gx = hw * 0.43, bsx = 0.034 + D.bust * 0.46;
    function torso0(a, y, o) {
      var sa = Math.sin(a), ca = Math.cos(a), W = tW(y), Dp = ca >= 0 ? tF(y) : tB(y);
      var x = W * sa, z = Dp * ca, fr = sstep(0, 0.4, ca), bk = sstep(0, 0.4, -ca), sx = x >= 0 ? 1 : -1, dx, dy, g;
      if (D.bust > 0) {
        dx = (Math.abs(x) - bx) / bsx; dy = y - by; dy /= dy < 0 ? (0.03 + D.bust * 0.32) : (0.046 + D.bust * 0.8);
        g = Math.exp(-(dx * dx + dy * dy)); z += D.bust * g * fr; x += sx * D.bust * 0.22 * g * fr * sstep(-0.6, 0.8, dx);
      }
      if (D.pec > 0) { dx = (Math.abs(x) - bx) / 0.078; dy = y - (by + 0.004); dy /= dy < 0 ? 0.036 : 0.075; g = Math.exp(-(dx * dx + dy * dy)); z += D.pec * g * fr; }
      if (D.belly) { dy = (y - 0.1) / 0.09; z += D.belly * Math.exp(-(x * x) / 0.011 - dy * dy) * fr; }
      dx = (Math.abs(x) - gx) / 0.066; dy = y + 0.035; dy /= dy < 0 ? 0.05 : 0.085; z -= D.glute * Math.exp(-(dx * dx + dy * dy)) * bk;
      z += 0.007 * Math.exp(-(x * x) / 0.0005) * bk * sstep(0.03, 0.14, y) * sstep(D.shY, D.shY - 0.1, y);
      return o.set(x, D.HY + y, z + tZ(y));
    }
    var th = D.thigh, cf = D.calf, kn = th * 0.24 + cf * 0.5;
    var lR = curveY([[-0.1, 0.004], [-0.075, th * 0.5], [-0.03, th * 0.84], [0.03, th * 0.985], [0.09, th], [0.25, th * 0.82], [0.37, th * 0.61], [0.43, kn * 1.03], [0.455, kn], [0.495, cf * 0.86], [0.585, cf * 1.03], [0.7, cf * 0.72], [0.8, 0.033], [0.845, 0.0315], [0.875, 0.0335], [0.92, 0.03]]);
    function leg0(i) {
      var sx = i ? -1 : 1;
      return function (a, s, o) {
        var r = lR(s), sa = Math.sin(a), ca = Math.cos(a), k = (s - 0.6) / 0.1, kk = (s - 0.44) / 0.045;
        var zc = 0.006 - 0.012 * Math.exp(-k * k) + 0.008 * Math.exp(-kk * kk);
        var x = sx * D.hjx + r * 0.96 * sa, z = zc + r * ca * (ca < 0 ? 1 + 0.2 * Math.exp(-k * k) : 1 + 0.05 * Math.exp(-kk * kk));
        if (sx * x < 0.003) x = sx * 0.003;
        return o.set(x, D.HY - s, z);
      };
    }
    var ar = D.arm, AL = D.AU + D.AF;
    var aR = curveY([[-0.04, 0.0008], [-0.035, ar * 0.52], [-0.022, ar * 0.88], [-0.002, ar * 1.08], [0.03, ar * 1.16], [0.07, ar * 1.12], [0.13, ar * 1.0], [D.AU - 0.03, ar * 0.8], [D.AU, ar * 0.78], [D.AU + 0.055, ar * 0.87], [AL - 0.05, ar * 0.56], [AL, ar * 0.5], [AL + 0.03, ar * 0.46]]);
    function arm0(i) {
      var sx = i ? -1 : 1, z0 = tZ(D.shY);
      return function (a, s, o) { var r = aR(s); return o.set(sx * D.sh + r * Math.sin(a), D.HY + D.shY - s, z0 + r * Math.cos(a) * 0.96); };
    }
    function wT(x, y, z, o) {
      var yy = y - D.HY, a = sstep(0.03, 0.14, yy), b = sstep(0.19, 0.3, yy), c = sstep(D.nkY + 0.005, D.nkY + 0.06, yy);
      if (c > 0) { o[0] = 2; o[1] = 3; o[2] = 1 - c; o[3] = c; } else if (b > 0) { o[0] = 1; o[1] = 2; o[2] = 1 - b; o[3] = b; } else { o[0] = 0; o[1] = 1; o[2] = 1 - a; o[3] = a; }
    }
    function wL(i) { return function (x, y, z, o) { var k = sstep(D.TH - 0.055, D.TH + 0.055, D.HY - y); o[0] = 4 + 3 * i; o[1] = 5 + 3 * i; o[2] = 1 - k; o[3] = k; }; }
    function wA(i) { return function (x, y, z, o) { var k = sstep(D.AU - 0.045, D.AU + 0.045, D.HY + D.shY - y); o[0] = 10 + 3 * i; o[1] = 11 + 3 * i; o[2] = 1 - k; o[3] = k; }; }
    var B = { tZ: tZ, tW: tW, lR: lR, aR: aR };
    B.T = new Surf(torso0, 1, 0.02, 0.004, wT, function (p, c) { c.set(0, p.y, 0); }); B.T.nu = 48; B.T.row = 0.011;
    B.L = [0, 1].map(function (i) { var sx = i ? -1 : 1; return new Surf(leg0(i), -1, 0.03, 0.004, wL(i), function (p, c) { c.set(sx * D.hjx, p.y, 0); }); }); B.L[0].nu = B.L[1].nu = 18; B.L[0].row = B.L[1].row = 0.024;
    B.A = [0, 1].map(function (i) { var sx = i ? -1 : 1; return new Surf(arm0(i), -1, 0.04, 0.004, wA(i), function (p, c) { c.set(sx * D.sh, p.y, tZ(D.shY)); }); }); B.A[0].nu = B.A[1].nu = 14; B.A[0].row = B.A[1].row = 0.02;
    return B;
  }

  // calzado: horma por secciones de talón a punta, en coordenadas del tobillo.  C: {up, sole, pbr, cut: fn(s)->alto | null, leg, legPbr}
  function shoeGeo(D, C) {
    var sh = D.shoe, yg = -D.ankH, Lp = 0.252 - sh.heel * 0.42, z0 = -0.06, N = 18, R = 14, P = [], U = [], I = [], i, k;
    var wS = curveY([[0, 0.027], [0.15, 0.033], [0.6, 0.047], [0.85, sh.toe ? 0.042 : 0.03], [1, sh.toe ? 0.03 : 0.012]]);
    var toeH = sh.toe ? (sh.flat ? 0.05 : 0.04) : 0.026;
    function yb(s) { return yg + sh.plat + sh.heel * (1 - sstep(0.1, 0.66, s)) + 0.006 * sstep(0.85, 1, s); }
    function ys(s) { return sh.flat ? yg + 0.012 * Math.pow(sstep(0.82, 1, s), 2) : lerp(yb(s) - 0.007, yg + 0.01 * Math.pow(sstep(0.84, 1, s), 2), sstep(0.36, 0.56, s)); }
    for (i = 0; i <= N; i++) {
      var s = i / N, cap = Math.pow(Math.sin(PI / 2 * Math.min(1, s / 0.08)), 0.55) * Math.pow(Math.sin(PI / 2 * Math.min(1, (1 - s) / 0.06)), 0.5);
      var w = wS(s) * sh.w * cap, b0 = yb(s), hu = lerp(0.034 - b0, lerp(0.06, toeH, sstep(0.45, 0.9, s)), sstep(0.2, 0.52, s)) * lerp(1, cap, sstep(0.5, 0.9, s)), sb = ys(s);
      if (s < 0.08) { hu *= 0.55 + 0.45 * cap; }
      for (k = 0; k < R; k++) {
        var th = k / R * TAU, cs = Math.cos(th), sn = Math.sin(th), x, y;
        if (sn >= 0) { x = w * cs * (1 - 0.25 * sn * sstep(0.3, 0.1, s)); y = b0 + hu * Math.pow(sn, 0.85); }
        else { x = w * (sh.flat ? 1.07 : 1) * (cs < 0 ? -1 : 1) * Math.pow(Math.abs(cs), 0.45); y = b0 - (b0 - sb) * (s < 0.05 || s > 0.97 ? cap : 1) * Math.pow(-sn, 0.4); }
        P.push(x, y, z0 + Lp * s); U.push(s, sn >= 0 ? (y - b0) : -1);
      }
    }
    for (i = 0; i < N; i++) for (k = 0; k < R; k++) { var k1 = (k + 1) % R, A = i * R + k, B = i * R + k1, Cc = (i + 1) * R + k, D2 = (i + 1) * R + k1; I.push(A, Cc, B, B, Cc, D2); }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I);
    outward(g, 0, yg + 0.05, 0.04); smooth(g);
    var uv = g.attributes.uv;
    g.userData = { yb: yb, yg: yg, z0: z0, Lp: Lp,
      paint: function (v, c, ix) {
        var s2 = uv.getX(ix), hh = uv.getY(ix);
        if (hh < 0.002) { c.copy(C.sole); return C.solePbr || RUB; }
        if (C.cut && hh > C.cut(s2)) { c.copy(C.leg); return C.legPbr || SKIN; }
        c.copy(C.up); return C.pbr || PATENT;
      } };
    return g;
  }

  /* ───────────────────────── personaje completo: piel + estilo ───────────────────────── */
  function buildCharacter(chIn) {
    var ch = normCharacter(chIn), D = bodyDims(ch), B = bodySurfaces(D), b = new SkinB(), st = ch.style, fem = !!D.fem;
    var TS = B.T, LS = B.L, AS = B.A, AL = D.AU + D.AF, i, sx, k;
    var skin = col(ch.skin), acc = col(ch.accent), accD = shade(acc, 0.62), skinL = lum(skin);
    var black = col('#141417'), latex = col('#0a0a0d'), chrome = col('#dfe3ea'), gold = col('#f0c75e'), white = col('#f4f0ea');
    var accLight = lum(acc) > 0.45, contrast = accLight ? col('#131316') : col('#fff3fb');
    var bust = D.bust > 0, by = D.by, bx = D.bx, au = Math.asin(clamp(bx / B.tW(by), -1, 1));        // ángulo del ápice del pecho
    var P_T = null, P_L = null, P_A = null;        // pintura de prendas ceñidas: fn(y|s, a, x) -> {c, pbr} | null
    var handC = skin, handPbr = SKIN, lip = null, shoeC = { up: black, sole: black, pbr: PATENT };
    var acB = new Builder(), headOpt = { mask: null, ears: false, hoops: 0, mk: null, cap: false, tiara: false };

    /* ── ayudas para vestir ── */
    function M(c, pbr, uv, rep) { return { c: c, pbr: pbr || FAB, uv: uv, rep: rep }; }
    var mLeather = M(black, LEATHER), mLatex = M(latex, LATEX), mChrome = M(chrome, CHROME), mAcc = M(acc, LEATHER), mSatin = M(acc, SATIN);
    var mLace = M(mixc(acc, '#fff0f0', lum(acc) < 0.04 ? 0.0 : 0.12).multiplyScalar(lum(acc) < 0.04 ? 3.2 : 1.5), DECALF, R_LACE), mNet = M(skin, DECALF, R_NET);
    function sh(S, o, m) {
      if (m.rep && !o.rep) o.rep = m.rep;
      if (o.u0 == null) o.nu = S.nu;                                   // misma malla que la piel de abajo: no asoma en las curvas
      var rg = 0, q; for (q = 0; q < 8; q++) { var uu = -PI + q * TAU / 8; rg = Math.max(rg, Math.abs((typeof o.v1 === 'function' ? o.v1(uu) : o.v1) - (typeof o.v0 === 'function' ? o.v0(uu) : o.v0))); }
      o.nv = Math.max(o.nv || 1, Math.ceil(rg / S.row * 0.9));
      if (o.rep) { o.rep = [o.rep[0], o.rep[1]]; while (o.nu % o.rep[0]) o.rep[0]--; while (o.nv % o.rep[1]) o.nv++; }
      b.put(shell(S, o), m, S.w);
    }
    function band(S, v0, v1, off, m, nu, nv, rep) {
      if (m.pbr === LEATHER && !m.uv && !rep && Math.abs(v1 - v0) >= 0.018) { sh(S, { v0: v0, v1: v1, off: off, nv: 1, rep: [S.nu / 2, 1] }, { c: m.c, pbr: m.pbr, uv: R_STH }); return; }      // cuero: con pespunte
      sh(S, { v0: v0, v1: v1, off: off, nu: nu || 24, nv: nv || 2, rep: rep }, m);
    }
    function st3(S, pts, w, off, m, n) { b.put(strap(S, pts, w, off, n), m.pbr === LEATHER && !m.uv && w >= 0.012 ? { c: m.c, pbr: m.pbr, uv: R_STV } : m, S.w); }
    var _fm = new T.Matrix4(), _rx = new T.Matrix4().makeRotationX(PI / 2);
    function ring(S, u, v, off, r, tb, m, stand) { var g = tor(r, tb, 6, 18); if (stand) g.rotateX(PI / 2); S.frame(u, v, off + (stand ? r * 0.9 : tb), _fm); b.put(g, { c: m.c, pbr: m.pbr, m: _fm }, S.w); }
    function stud(S, u, v, off, r, m, spike) { var g = spike ? new T.ConeGeometry(r, r * 2.4, 6) : new T.ConeGeometry(r, r * 1.1, 4); g.translate(0, r * (spike ? 1.2 : 0.55), 0); g.applyMatrix4(_rx); S.frame(u, v, off, _fm); b.put(g, { c: m.c, pbr: m.pbr, m: _fm }, S.w); }
    function studs(S, v, n, off, r, m, spike, u0, u1) { for (var q = 0; q < n; q++) stud(S, (u0 == null ? -PI : u0) + ((u1 == null ? PI : u1) - (u0 == null ? -PI : u0)) * (q + 0.5) / n, v, off, r, m, spike); }
    function buckle(S, u, v, off, w, h, m) { S.frame(u, v, off + 0.003, _fm); b.put(rbox(w, h, 0.006, 0.0025, 1), { c: m.c, pbr: m.pbr, m: _fm }, S.w); }
    // líneas de corte de la bombacha / body: escote de pierna y cintura según el ángulo
    function legCut(hi, lo, back) { return function (a) { var f = Math.abs(Math.sin(a)), bk = Math.cos(a) < 0 ? (back == null ? 1 : back) : 1; return lerp(lo == null ? -0.114 : lo, hi, sstep(0.16 * bk, 0.5 + 0.3 * bk, f)); }; }
    function pasty(sx2, r, m, heart) {
      b.put(disc(TS, sx2 * au, by + 0.002, heart ? function (t) { var s = Math.sin(t), c = Math.abs(Math.cos(t)); return r * (0.72 + 0.34 * c + (s > 0 ? 0.12 * c : -0.28 * s * (1 - c))); } : r, function (t) { return 0.0035 * (1 - 0.6 * t * t); }, 18, 3), m, TS.w);
    }
    function xTape(sx2, m) { var e = 0.026, dv = e, du = e * 2 * TS.du / 0.04; st3(TS, [[sx2 * au - 0.3, by + 0.002 + dv], [sx2 * au, by + 0.002], [sx2 * au + 0.3, by + 0.002 - dv]], 0.013, 0.003, m, 6); st3(TS, [[sx2 * au - 0.3, by + 0.002 - dv], [sx2 * au, by + 0.002], [sx2 * au + 0.3, by + 0.002 + dv]], 0.013, 0.0036, m, 6); }
    function cup(sx2, m, off) {          // copa triangular
      b.put(disc(TS, sx2 * au, by - 0.004, function (t) { var s = Math.sin(t); return (0.04 + D.bust * 0.55) * (1 + 0.42 * Math.pow(Math.max(0, s), 3) - 0.1 * Math.max(0, -s)); }, off || 0.0035, 20, 4, 1.05), m, TS.w);
    }
    // ribete: cordón grueso que sigue una línea de corte (da espesor al canto de la prenda)
    function piping(S, vf, off, m, w, o2) { var f0 = typeof vf === 'function' ? vf : function () { return vf; }, hw2 = (w || 0.006) / 2, o = o2 || {}; o.v0 = function (a) { return f0(a) - hw2; }; o.v1 = function (a) { return f0(a) + hw2; }; o.off = off; o.nv = 1; if (o.u0 == null) o.nu = 40; sh(S, o, m); }
    function bootZip(i2, s0, s1, sx2) { st3(LS[i2], [[-sx2 * 1.45, s0], [-sx2 * 1.45, (s0 + s1) / 2], [-sx2 * 1.45, s1]], 0.007, 0.0075, mChrome, 10); S_pull(LS[i2], -sx2 * 1.45, s0 + 0.012); }
    function S_pull(S, u, v) { S.frame(u, v, 0.011, _fm); b.put(rbox(0.007, 0.02, 0.003, 0.0012, 1), { c: chrome, pbr: CHROME, m: _fm }, S.w); }
    function choker(w, m, off) { band(TS, D.nkY + 0.026, D.nkY + 0.026 + w, off || 0.003, m, 18, 1); }
    function cuff(i2, w, m, off) { band(AS[i2], AL - 0.028 - w, AL - 0.028, off || 0.0045, m, 12, 1); }
    function bootShaft(i2, s0, m, off, rim) {
      sh(LS[i2], { v0: s0, v1: D.LL + 0.012, off: function (u, t) { return (off || 0.005) * (1 - 0.4 * sstep(0.9, 1, t)); }, nu: 16, nv: 14 }, m);
      if (rim) band(LS[i2], s0 - 0.004, s0 + 0.014, (off || 0.005) + 0.004, rim, 16, 1);
    }

    /* ── estilos ── */
    if (st === 'raso') {
      var sheer = mixc(skin, '#09090b', 0.74);
      P_L = function (s) { return s > 0.178 ? { c: sheer, pbr: SHEER } : null; };
      P_A = function (s) { return s > D.AU + 0.035 ? { c: acc, pbr: SATIN } : null; };
      handC = acc; handPbr = SATIN; shoeC = { up: acc, sole: black, pbr: SATIN, cut: function (s) { return lerp(0.05, 0.028, sstep(0.2, 0.8, s)); }, leg: sheer, legPbr: SHEER };
      var topL = function (a) { return 0.05 - 0.03 * gs(a / 0.55) - 0.012 * gs((Math.abs(a) - PI) / 0.5); };
      sh(TS, { v0: legCut(0.036, null, 1.25), v1: topL, off: 0.003, nu: 40, nv: 8 }, mSatin);                              // bombacha de raso
      piping(TS, topL, 0.0042, M(accD, SATIN), 0.006); piping(TS, legCut(0.036, null, 1.25), 0.0042, M(accD, SATIN), 0.005); ring(TS, 0, 0.028, 0.004, 0.008, 0.002, M(gold, GOLD));
      sh(TS, { v0: function (a) { return topL(a) - 0.004; }, v1: function (a) { return topL(a) + 0.02; }, off: 0.004, nu: 40, nv: 2, rep: [10, 1] }, mLace);   // puntilla de la cintura
      sh(TS, { v0: 0.092, v1: 0.132, off: 0.003, nu: 40, nv: 2, rep: [10, 1] }, mLace);                                       // portaligas
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1;
        sh(LS[i], { v0: 0.148, v1: 0.2, off: 0.0025, nu: 18, nv: 2, rep: [6, 1] }, mLace);                                    // puño de puntilla de la media
        band(LS[i], 0.196, 0.203, 0.003, mSatin, 18, 1);
        [0.42, 2.55].forEach(function (a0) {
          st3(TS, [[sx * a0, 0.094], [sx * a0, 0.05], [sx * (a0 < 1 ? 0.62 : 2.45), 0.0]], 0.008, 0.0035, mSatin, 8);
          st3(LS[i], [[sx * (a0 < 1 ? 0.35 : 2.6), 0.0], [sx * (a0 < 1 ? 0.3 : 2.7), 0.08], [sx * (a0 < 1 ? 0.3 : 2.7), 0.155]], 0.008, 0.0035, mSatin, 8);
          buckle(LS[i], sx * (a0 < 1 ? 0.3 : 2.7), 0.152, 0.003, 0.012, 0.012, mChrome);
        });
        pasty(sx, 0.026, mSatin, true);                                                                                     // pezoneras de raso (corazón)
        if (bust) {                                                                                                         // corpiño abierto de puntilla
          st3(TS, [[sx * 0.08, by - 0.05 - D.bust * 0.3], [sx * (au - 0.15), by + 0.03 + D.bust * 0.55], [sx * au * 1.02, by + 0.075 + D.bust * 0.5], [sx * 1.0, D.shY + 0.03], [sx * 1.55, D.shY + 0.045], [sx * 2.3, D.shY - 0.02], [sx * 2.75, by - 0.055]], 0.009, 0.0035, mSatin, 40);
          st3(TS, [[sx * 1.35, by - 0.05 - D.bust * 0.3], [sx * (au + 0.42), by + 0.01], [sx * au * 1.02, by + 0.075 + D.bust * 0.5]], 0.009, 0.0035, mSatin, 14);
        }
      }
      if (bust) sh(TS, { v0: by - 0.07 - D.bust * 0.3, v1: by - 0.038 - D.bust * 0.3, off: 0.003, nu: 40, nv: 2, rep: [10, 1] }, mLace);
      choker(0.016, mSatin);
      var bw = TS.frame(0, D.nkY + 0.034, 0.006);
      [-1, 1].forEach(function (q) { b.put(ell(0.016, 0.009, 0.005, 8, 6), { c: acc, pbr: SATIN, m: bw.clone().multiply(new T.Matrix4().makeTranslation(q * 0.016, 0, 0)) }, TS.w); });
      b.put(sph(0.005, 8, 6), { c: accD, pbr: SATIN, m: bw }, TS.w);
      if (!bust) {                                                                                                          // sin busto: bralette de puntilla con ribete de raso
        sh(TS, { v0: by - 0.05, v1: by + 0.042, off: 0.003, nu: 40, nv: 4, rep: [10, 2] }, mLace);
        band(TS, by - 0.056, by - 0.046, 0.0038, mSatin, 40, 1); band(TS, by + 0.038, by + 0.047, 0.0038, mSatin, 40, 1);
        for (i = 0; i < 2; i++) { sx = i ? -1 : 1; st3(TS, [[sx * 0.55, by + 0.04], [sx * 0.95, D.shY + 0.028], [sx * 1.57, D.shY + 0.046], [sx * 2.4, D.shY - 0.02], [sx * 2.7, by + 0.04]], 0.01, 0.0038, mSatin, 26); }
      }
      // volado de puntilla en la cadera y moño grande de raso atrás
      sh(TS, { v0: -0.03, v1: function (a) { return topL(a) + 0.004; }, off: function (u, t) { return 0.004 + 0.04 * Math.pow(1 - t, 1.6) * (1 + 0.16 * Math.sin(u * 14)); }, nu: 40, nv: 6, rep: [10, 2] }, mLace);
      var bwB = TS.frame(PI, topL(PI) + 0.012, 0.012);
      [-1, 1].forEach(function (q) {
        b.put(ell(0.046, 0.026, 0.012, 10, 6), { c: acc, pbr: SATIN, m: bwB.clone().multiply(new T.Matrix4().makeTranslation(q * 0.046, 0.004, 0).multiply(new T.Matrix4().makeRotationZ(q * 0.22))) }, TS.w);
        b.put(ell(0.013, 0.05, 0.008, 8, 6), { c: accD, pbr: SATIN, m: bwB.clone().multiply(new T.Matrix4().makeTranslation(q * 0.02, -0.05, 0.004).multiply(new T.Matrix4().makeRotationZ(q * 0.28))) }, TS.w);
      });
      b.put(sph(0.014, 8, 6), { c: accD, pbr: SATIN, m: bwB }, TS.w);
      headOpt.mask = { c: acc, pbr: SATIN, lace: true }; lip = mixc(acc, '#7a0a1c', 0.3); headOpt.mk = { shadow: mixc(acc, '#2a0810', 0.45), k: 0.6, liner: 0.9, lash: 1.3 };
    } else if (st === 'fetish') {
      shoeC = { up: black, sole: acc, pbr: PATENT };
      sh(TS, { v0: legCut(0.045, null, 1.2), v1: function (a) { return 0.075 - 0.02 * gs(a / 0.5); }, off: 0.0032, nu: 40, nv: 9 }, mLeather);       // bombacha de cuero tiro alto
      piping(TS, legCut(0.045, null, 1.2), 0.0048, mAcc, 0.007);                                                     // ribete del escote de pierna
      band(TS, 0.07, 0.092, 0.0045, mLeather, 40, 1); studs(TS, 0.081, 26, 0.005, 0.0038, mChrome); ring(TS, 0, 0.081, 0.004, 0.015, 0.003, mChrome);
      // arnés choker de pecho
      choker(0.022, mLeather, 0.0035); ring(TS, 0, D.nkY + 0.022, 0.004, 0.013, 0.0028, mChrome, true);
      var ub = by - 0.05 - D.bust * 0.32, ry = by + 0.062 + D.bust * 0.3;
      st3(TS, [[0, D.nkY + 0.02], [0, ry + 0.02], [0, ry]], 0.014, 0.004, mLeather, 6);
      ring(TS, 0, ry - 0.012, 0.004, 0.016, 0.0032, mChrome);
      st3(TS, [[0, ry - 0.026], [0, (ry + ub) / 2], [0, ub + 0.008]], 0.014, 0.004, mLeather, 8);
      band(TS, ub - 0.011, ub + 0.011, 0.004, mLeather, 40, 1);
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1;
        st3(TS, [[sx * 0.1, ry - 0.016], [sx * au * 0.9, by + 0.05 + D.bust * 0.75], [sx * (au + 0.5), by + 0.03 + D.bust * 0.2], [sx * 1.45, ub + 0.005]], 0.012, 0.004, mAcc, 18);     // diagonales
        st3(TS, [[sx * au * 0.95, by + 0.052 + D.bust * 0.75], [sx * 0.95, D.shY + 0.028], [sx * 1.57, D.shY + 0.047], [sx * 2.4, D.shY - 0.01], [sx * 2.95, by + 0.02], [PI * sx, ub + 0.005]], 0.012, 0.004, mLeather, 30);
        if (bust) cup(sx, mLeather);
        ring(TS, sx * 1.45, ub, 0.004, 0.011, 0.0026, mChrome);
        // portaligas de pierna
        band(LS[i], 0.115, 0.137, 0.004, mLeather, 18, 1); ring(LS[i], sx * 1.2, 0.126, 0.004, 0.011, 0.0026, mChrome); buckle(LS[i], sx * 0.1, 0.126, 0.004, 0.02, 0.016, mChrome);
        st3(TS, [[sx * 1.2, 0.072], [sx * 1.25, 0.03], [sx * 1.3, -0.005]], 0.011, 0.004, mAcc, 6);
        st3(LS[i], [[sx * 1.2, 0.0], [sx * 1.2, 0.06], [sx * 1.2, 0.116]], 0.011, 0.004, mAcc, 6);
        bootShaft(i, 0.225, M(black, PATENT), 0.0045, M(black, PATENT)); band(LS[i], 0.243, 0.25, 0.0065, mAcc, 16, 1); bootZip(i, 0.25, 0.8, sx);
        ring(LS[i], sx * 1.2, 0.108, 0.004, 0.009, 0.0022, mChrome); buckle(LS[i], sx * 1.2, 0.05, 0.005, 0.016, 0.014, mChrome);
        cuff(i, 0.03, mLeather); ring(AS[i], sx * 1.5, AL - 0.043, 0.005, 0.009, 0.0022, mChrome, true);
        band(AS[i], 0.115, 0.133, 0.004, mAcc, 12, 1);
      }
      // hombreras de cuero con púas y ribete
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1; var pu0 = sx > 0 ? 0.1 : -PI + 0.1, pu1 = sx > 0 ? PI - 0.1 : -0.1;
        sh(AS[i], { u0: pu0, u1: pu1, v0: -0.036, v1: 0.085, off: function (u, t) { return 0.007 + 0.006 * Math.sin(PI * t); }, nu: 10, nv: 6 }, mLeather);
        sh(AS[i], { u0: pu0, u1: pu1, v0: 0.08, v1: 0.094, off: 0.011, nu: 10, nv: 1 }, mAcc);
        for (k = 0; k < 4; k++) { stud(AS[i], sx * (0.5 + k * 0.7), 0.045, 0.011, 0.0062, mChrome, true); if (k < 3) stud(AS[i], sx * (0.85 + k * 0.7), 0.008, 0.012, 0.0055, mChrome, true); }
      }
      // cadena del collar a la argolla del pecho
      for (k = 0; k < 7; k++) { var cg0 = tor(0.0052, 0.0013, 5, 10); if (k & 1) cg0.rotateY(PI / 2); TS.frame((k - 3) * 0.085, D.nkY + 0.004 - 0.05 * (1 - Math.pow((k - 3) / 3, 2)), 0.007, _fm); b.put(cg0, { c: chrome, pbr: CHROME, m: _fm }, TS.w); }
      headOpt.mask = { c: black, pbr: LEATHER, lace: true }; lip = col('#8a1030'); headOpt.mk = { shadow: col('#150d12'), k: 0.8, liner: 1.1, lash: 1.3 };
    } else if (st === 'sado') {
      // conjunto de látex entero: body de manga larga y cuello alto + calzas; nada de piel del cuello para abajo
      var corsC = mixc(latex, acc, 0.42), mCors = M(corsC, PATENT);
      P_T = function (y) { return y < D.nkY + 0.018 ? { c: latex, pbr: LATEX } : null; };
      P_L = function () { return { c: latex, pbr: LATEX }; };
      P_A = function () { return { c: latex, pbr: LATEX }; };
      handC = latex; handPbr = LATEX; shoeC = { up: black, sole: col('#0c0c0e'), pbr: LEATHER };
      band(TS, 0.058, 0.094, 0.005, mLeather, 40, 1); studs(TS, 0.076, 30, 0.0055, 0.0048, mChrome); buckle(TS, 0, 0.076, 0.005, 0.034, 0.03, mChrome);          // cinturón de tachas
      // esposas colgando de la cadera
      var hk = TS.frame(1.25, 0.05, 0.012), hm4 = new T.Matrix4();
      [[0, -0.012, 0.0045, 0.0016], [0, -0.024, 0.0045, 0.0016], [0.0, -0.058, 0.03, 0.0038], [0.012, -0.11, 0.03, 0.0038], [0.006, -0.085, 0.0045, 0.0016]].forEach(function (q, n) {
        var g = tor(q[2], q[3], 6, 18); if (n === 1 || n === 4) g.rotateY(PI / 2); if (n === 3) g.rotateY(0.5);
        b.put(g, { c: chrome, pbr: CHROME, m: hm4.copy(hk).multiply(new T.Matrix4().makeTranslation(q[0], q[1], 0.004)) }, BONE.hips);
      });
      choker(0.026, mLeather, 0.004); studs(TS, D.nkY + 0.039, 12, 0.004, 0.0042, mChrome, true); ring(TS, 0, D.nkY + 0.022, 0.005, 0.012, 0.0026, mChrome, true);
      if (bust) {
        sh(TS, { v0: D.waY - 0.035, v1: function (a) { var f = Math.cos(a) > 0 ? 1 : 0, d = (Math.abs(a) - au) / 0.42; return f ? by + 0.012 + (0.022 + D.bust * 0.35) * gs(d) - 0.012 * gs(a / 0.16) : by - 0.02 - 0.03 * sstep(1.6, 2.6, Math.abs(a)); }, off: 0.0035, nu: 40, nv: 12 }, mCors);       // corset de charol sobre el body
        piping(TS, D.waY - 0.035, 0.0055, mLeather, 0.008);
        for (k = 0; k < 6; k++) st3(TS, [[-0.12, D.waY - 0.02 + k * 0.024], [0, D.waY - 0.012 + k * 0.024], [0.12, D.waY - 0.02 + k * 0.024]], 0.004, 0.0045, mAcc, 4);          // cordones
        st3(TS, [[au, by + 0.03 + D.bust * 0.3], [1.0, D.shY + 0.03], [1.57, D.shY + 0.046], [2.4, D.shY - 0.02], [2.7, by - 0.03]], 0.012, 0.004, mLatex, 22);
        st3(TS, [[-au, by + 0.03 + D.bust * 0.3], [-1.0, D.shY + 0.03], [-1.57, D.shY + 0.046], [-2.4, D.shY - 0.02], [-2.7, by - 0.03]], 0.012, 0.004, mLatex, 22);
      } else {
        sh(TS, { v0: D.waY - 0.04, v1: function (a) { return by - 0.075 + 0.012 * gs(a / 0.5); }, off: 0.0035, nu: 40, nv: 6 }, mCors);          // faja-corset de charol
        piping(TS, D.waY - 0.04, 0.0055, mLeather, 0.008); piping(TS, function (a) { return by - 0.075 + 0.012 * gs(a / 0.5); }, 0.0055, mLeather, 0.008);
        for (k = 0; k < 4; k++) st3(TS, [[-0.12, D.waY - 0.026 + k * 0.022], [0, D.waY - 0.018 + k * 0.022], [0.12, D.waY - 0.026 + k * 0.022]], 0.004, 0.0045, mAcc, 4);
        // arnés en X con tachas y argolla al centro
        var cy = by - 0.02;
        ring(TS, 0, cy, 0.004, 0.02, 0.0036, mChrome);
        for (i = 0; i < 2; i++) {
          sx = i ? -1 : 1;
          st3(TS, [[sx * 0.12, cy + 0.016], [sx * 0.6, by + 0.07], [sx * 1.0, D.shY + 0.03], [sx * 1.57, D.shY + 0.047], [sx * 2.4, D.shY - 0.02], [sx * 2.95, cy + 0.02], [sx * PI, cy]], 0.022, 0.0042, mLeather, 32);
          st3(TS, [[sx * 0.12, cy - 0.016], [sx * 0.75, cy - 0.07], [sx * 1.57, cy - 0.1], [sx * 2.5, cy - 0.06], [sx * PI, cy - 0.01]], 0.022, 0.0042, mLeather, 26);
          for (k = 0; k < 5; k++) { stud(TS, sx * (0.25 + k * 0.1), cy + 0.03 + k * 0.022 * (1 - k * 0.07), 0.0045, 0.0042, mChrome); stud(TS, sx * (0.28 + k * 0.2), cy - 0.036 - k * 0.013, 0.0045, 0.0042, mChrome); }
        }
      }
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1;
        band(LS[i], 0.2, 0.222, 0.004, mLeather, 18, 1); buckle(LS[i], sx * 1.35, 0.211, 0.004, 0.02, 0.026, mChrome); studs(LS[i], 0.211, 6, 0.0055, 0.004, mChrome);      // liga de cuero con tachas sobre la calza
        bootShaft(i, 0.585, mLeather, 0.007, mLeather);
        for (k = 0; k < 6; k++) st3(LS[i], [[-0.5, 0.62 + k * 0.04], [0, 0.615 + k * 0.04], [0.5, 0.62 + k * 0.04]], 0.006, 0.0085, mAcc, 4);       // cordones
        band(LS[i], 0.66, 0.682, 0.009, mLeather, 16, 1); buckle(LS[i], sx * 1.35, 0.671, 0.009, 0.022, 0.026, mChrome);
        band(AS[i], AL - 0.07, AL - 0.03, 0.005, mLeather, 12, 1); studs(AS[i], AL - 0.05, 8, 0.0055, 0.004, mChrome, true);
        band(AS[i], 0.09, 0.112, 0.004, mLeather, 12, 1); studs(AS[i], 0.101, 6, 0.0055, 0.0036, mChrome);                 // brazalete sobre la manga
      }
      lip = col('#3d0a18'); headOpt.cap = true; headOpt.mk = { shadow: col('#3d0810'), k: 0.75, liner: 1, lash: 1.1 };
    } else if (st === 'gatubela') {
      var v0y = by - (bust ? 0.02 : 0.045), vTop = D.nkY + 0.012, vw = function (y) { return 0.004 + 0.052 * clamp((y - v0y) / (vTop - v0y), 0, 1); };
      P_T = function (y, a, x) { if (y > vTop + 0.012) return null; if (Math.cos(a) > 0 && y > v0y && Math.abs(x) < vw(y)) return null; return { c: latex, pbr: LATEX }; };
      P_L = function () { return { c: latex, pbr: LATEX }; };
      P_A = function () { return { c: latex, pbr: LATEX }; };
      handC = latex; handPbr = LATEX; shoeC = { up: latex, sole: acc, pbr: PATENT };
      var aOf = function (x, y) { return Math.asin(clamp(x / B.tW(y), -1, 1)); };
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1;
        st3(TS, [[sx * aOf(vw(v0y), v0y), v0y], [sx * aOf(vw((v0y + vTop) / 2), (v0y + vTop) / 2), (v0y + vTop) / 2], [sx * aOf(vw(vTop), vTop), vTop], [sx * aOf(0.062, vTop + 0.02), vTop + 0.022]], 0.006, 0.003, mChrome, 14);      // cierre
        st3(TS, [[sx * aOf(vw(v0y) + 0.012, v0y - 0.012), v0y - 0.012], [sx * aOf(vw((v0y + vTop) / 2) + 0.011, (v0y + vTop) / 2), (v0y + vTop) / 2], [sx * aOf(vw(vTop) + 0.011, vTop), vTop], [sx * aOf(0.07, vTop + 0.02), vTop + 0.02]], 0.024, 0.0026, mLatex, 16);      // solapas: tapan el borde del escote
        st3(TS, [[sx * 0.62, by - 0.05], [sx * 0.5, D.waY], [sx * 0.6, 0.06], [sx * 0.45, -0.02]], 0.004, 0.0022, mAcc, 16);                           // costuras
        st3(LS[i], [[sx * 1.57, 0.02], [sx * 1.57, 0.3], [sx * 1.57, 0.5]], 0.004, 0.0022, mAcc, 10);
        bootShaft(i, 0.5, M(latex, PATENT), 0.004, M(latex, PATENT)); band(LS[i], 0.5, 0.508, 0.0085, mAcc, 16, 1); bootZip(i, 0.52, 0.82, sx);
        band(AS[i], D.AU + 0.07, D.AU + 0.078, 0.004, mAcc, 12, 1);
      }
      band(LS[0], 0.19, 0.212, 0.004, mLeather, 18, 1); buckle(LS[0], 0.9, 0.201, 0.004, 0.02, 0.026, mChrome); band(LS[0], 0.228, 0.25, 0.004, mLeather, 18, 1); buckle(LS[0], 0.9, 0.239, 0.004, 0.02, 0.026, mChrome);      // correas de muslo
      st3(TS, [[0, v0y], [0, D.waY], [0, 0.03]], 0.006, 0.003, mChrome, 10); ring(TS, 0, v0y - 0.014, 0.003, 0.011, 0.0024, mChrome, true);
      band(TS, vTop + 0.008, vTop + 0.03, 0.004, mLatex, 18, 1);
      sh(TS, { v0: function (a) { return 0.035 + 0.022 * Math.sin(a - 0.5); }, v1: function (a) { return 0.06 + 0.022 * Math.sin(a - 0.5); }, off: 0.0045, nu: 40, nv: 1 }, mAcc);     // cinturón caído
      ring(TS, 0.5, 0.047, 0.005, 0.02, 0.0036, mChrome);
      // cola
      var tailP = [[0, D.HY - 0.03, -D.hipD * 0.9], [0, D.HY - 0.1, -D.hipD - 0.07], [0, D.HY - 0.26, -D.hipD - 0.14], [0, D.HY - 0.4, -D.hipD - 0.16], [0, D.HY - 0.5, -D.hipD - 0.24], [0, D.HY - 0.47, -D.hipD - 0.33]];
      var tg = tubeGeo(tailP, function (t) { return 0.017 * (1 - 0.35 * t); }, 8, 22);
      b.put(tg, { c: latex, pbr: LATEX }, function (x, y, z, o) { var kk = sstep(D.HY - 0.06, D.HY - 0.2, y); o[0] = BONE.hips; o[1] = BONE.tail; o[2] = 1 - kk; o[3] = kk; });
      b.put(sph(0.0125, 8, 6), { c: acc, pbr: LATEX, p: tailP[5] }, BONE.tail);
      // látigo enrollado en la cadera
      var wk = TS.frame(-1.35, 0.03, 0.016);
      for (k = 0; k < 3; k++) b.put(tor(0.034 - k * 0.006, 0.0048, 6, 18), { c: '#1a1210', pbr: LEATHER, m: wk.clone().multiply(new T.Matrix4().makeTranslation(0, -0.04, k * 0.006)) }, BONE.hips);
      b.put(cyl(0.007, 0.0085, 0.07, 8), { c: '#1a1210', pbr: LEATHER, m: wk.clone().multiply(new T.Matrix4().makeTranslation(0.012, -0.012, 0.02).multiply(new T.Matrix4().makeRotationZ(0.3))) }, BONE.hips);
      b.put(sph(0.0095, 8, 6), { c: chrome, pbr: CHROME, m: wk.clone().multiply(new T.Matrix4().makeTranslation(0.0, 0.024, 0.02)) }, BONE.hips);
      headOpt.mask = { c: latex, pbr: PATENT, cat: true }; headOpt.ears = true; lip = col('#8a0f24'); headOpt.mk = { shadow: col('#120e16'), k: 0.5, liner: 1.4, lash: 1.3 };
    } else if (st === 'harness') {
      var bxc = col('#17171b'), wb = 0.064;
      P_T = function (y) { return y < wb ? { c: bxc, pbr: FAB } : null; };
      shoeC = { up: black, sole: col('#0c0c0e'), pbr: LEATHER };
      band(TS, wb - 0.004, wb + 0.03, 0.0035, M(acc, FAB), 40, 2);                                                               // elástico
      sh(TS, { u0: -0.62, u1: 0.62, v0: wb + 0.001, v1: wb + 0.025, off: 0.0048, nu: 12, nv: 1, rep: [1, 1] }, M(acc, DECALF, R_EFX));
      st3(TS, [[-0.2, 0.05], [-0.25, -0.01], [-0.12, -0.07]], 0.004, 0.0015, M(shade(bxc, 1.9), FAB), 8); st3(TS, [[0.2, 0.05], [0.25, -0.01], [0.12, -0.07]], 0.004, 0.0015, M(shade(bxc, 1.9), FAB), 8);
      // arnés bulldog: argolla al centro del pecho, tiras a los hombros y por debajo de los brazos
      var cy2 = by + (bust ? 0.07 + D.bust * 0.35 : 0.03);
      ring(TS, 0, cy2, 0.0045, 0.021, 0.0038, mChrome);
      ring(TS, PI, cy2 + 0.02, 0.0045, 0.021, 0.0038, mChrome);
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1;
        st3(TS, [[sx * 0.12, cy2 + 0.012], [sx * 0.6, cy2 + 0.05 + (bust ? 0 : 0.02)], [sx * 1.0, D.shY + 0.03], [sx * 1.57, D.shY + 0.047], [sx * 2.35, D.shY - 0.005], [sx * (PI - 0.14), cy2 + 0.034]], 0.026, 0.0042, mLeather, 30);
        st3(TS, [[sx * 0.14, cy2 - 0.006], [sx * 0.7, cy2 - 0.014 + (bust ? 0.012 : 0)], [sx * 1.57, cy2 - 0.05], [sx * 2.5, cy2 - 0.01], [sx * (PI - 0.14), cy2 + 0.012]], 0.026, 0.0042, mLeather, 26);
        st3(TS, [[sx * 0.14, cy2 - 0.006], [sx * 0.7, cy2 - 0.014 + (bust ? 0.012 : 0)], [sx * 1.57, cy2 - 0.05]], 0.006, 0.0052, mAcc, 14);
        buckle(TS, sx * 1.0, cy2 - 0.028 + (bust ? 0.012 : 0), 0.0045, 0.03, 0.022, mChrome);
        if (bust) xTape(sx, mAcc);
        sh(LS[i], { v0: -0.03, v1: 0.105, off: 0.003, nu: 18, nv: 6 }, M(bxc, FAB)); band(LS[i], 0.098, 0.108, 0.0038, M(shade(bxc, 1.9), FAB), 18, 1);       // pierna del bóxer
        bootShaft(i, 0.64, mLeather, 0.007, mLeather);
        for (k = 0; k < 5; k++) st3(LS[i], [[-0.5, 0.675 + k * 0.038], [0, 0.67 + k * 0.038], [0.5, 0.675 + k * 0.038]], 0.006, 0.0085, mAcc, 4);
        band(LS[i], 0.575, 0.645, 0.0045, M(white, FAB), 16, 2); band(LS[i], 0.588, 0.598, 0.0052, mAcc, 16, 1); band(LS[i], 0.606, 0.616, 0.0052, mAcc, 16, 1);     // media deportiva
        cuff(i, 0.034, mLeather); buckle(AS[i], sx * 1.5, AL - 0.045, 0.0045, 0.016, 0.02, mChrome);
        if (i === 0) { band(AS[i], 0.11, 0.134, 0.004, mLeather, 12, 1); stud(AS[i], 1.5, 0.122, 0.0045, 0.005, mChrome); }
      }
      st3(TS, [[-PI, D.nkY + 0.02], [-1.6, D.nkY + 0.012], [-0.5, D.nkY - 0.02], [0, D.nkY - 0.04], [0.5, D.nkY - 0.02], [1.6, D.nkY + 0.012], [PI, D.nkY + 0.02]], 0.005, 0.004, mChrome, 36);     // cadena
      choker(0.03, mLeather, 0.004); studs(TS, D.nkY + 0.041, 10, 0.0045, 0.0042, mChrome);                                    // collar ancho con candado
      var pl = TS.frame(0, D.nkY + 0.014, 0.008); b.put(rbox(0.022, 0.02, 0.008, 0.003, 1), { c: chrome, pbr: CHROME, m: pl }, TS.w); b.put(tor(0.008, 0.002, 5, 12, PI), { c: chrome, pbr: CHROME, m: pl.clone().multiply(new T.Matrix4().makeTranslation(0, 0.01, 0)) }, TS.w);
      // cola de zorro arcoíris: accesorio de disfraz abrochado con mosquetón a una presilla del elástico del bóxer (espalda baja)
      var fy0 = D.HY + wb + 0.012, fz0 = TS.f(PI, wb + 0.012, 0.004, new V3()).z, RB = ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787'].map(col), fw = col('#fff6ea');
      b.put(rbox(0.03, 0.036, 0.008, 0.003, 1), { c: black, pbr: LEATHER, p: [0, fy0, fz0 - 0.004] }, BONE.hips);                 // presilla de cuero
      b.put(tor(0.011, 0.0028, 6, 16), { c: chrome, pbr: CHROME, p: [0, fy0 - 0.016, fz0 - 0.012], r: [PI / 2, 0, 0] }, BONE.hips);      // argolla
      var foxP = [[0, fy0 - 0.02, fz0 - 0.016], [0, fy0 - 0.05, fz0 - 0.05], [0.008, fy0 - 0.135, fz0 - 0.115], [0.022, fy0 - 0.24, fz0 - 0.16], [0.034, fy0 - 0.34, fz0 - 0.17], [0.036, fy0 - 0.42, fz0 - 0.14]];
      var foxG = tubeGeo(foxP, function (t) { return 0.004 + 0.056 * Math.pow(Math.sin(PI * Math.pow(clamp(t, 0, 1), 0.72)), 0.8) * (1 - 0.25 * t); }, 12, 40);
      (function () {      // mechones: ondula el contorno para que se lea peludo
        var pp = foxG.attributes.position, n3 = foxG.attributes.normal, q, a2, t2, f2;
        for (q = 0; q < pp.count; q++) { t2 = Math.floor(q / 13) / 40; a2 = (q % 13) / 12 * TAU; f2 = 0.006 * sstep(0.03, 0.2, t2) * (Math.sin(a2 * 5 + t2 * 44) * 0.6 + Math.sin(a2 * 3 - t2 * 71) * 0.4); pp.setXYZ(q, pp.getX(q) + n3.getX(q) * f2, pp.getY(q) + n3.getY(q) * f2, pp.getZ(q) + n3.getZ(q) * f2); }
        foxG.computeVertexNormals();
      })();
      b.put(foxG, { pbr: [0.97, 0], paint: function (v, c, q) {
        var t2 = Math.floor(q / 13) / 40, a2 = (q % 13) / 12 * TAU, tt = clamp((t2 - 0.03) / 0.85 + 0.012 * Math.sin(a2 * 5 + t2 * 44), 0, 0.999);
        if (t2 > 0.89 + 0.012 * Math.sin(a2 * 5)) c.copy(fw); else c.copy(RB[Math.floor(tt * 6)]);
        c.multiplyScalar(0.86 + 0.14 * Math.sin(a2 * 5 + t2 * 44));
      } }, function (x, y, z, o) { var kk = sstep(fy0 - 0.03, fy0 - 0.16, y); o[0] = BONE.hips; o[1] = BONE.tail; o[2] = 1 - kk; o[3] = kk; });
      headOpt.mk = { shadow: null, k: 0, liner: 0.45, lash: 1 };
    } else {      // drag
      var glove = accLight ? col('#16161a') : col('#fff3fb'), tights = accLight ? col('#fff3fb') : col('#131316'), seqD = shade(acc, 0.86), mSeq = M(acc, SEQ, R_GLIT, [10, 8]);
      // todo cubierto: medias opacas, body de lentejuelas de cuello alto y manga larga, guantes y bucaneras
      P_L = function () { return { c: tights, pbr: [0.34, 0.04] }; };
      P_T = function (y) { return y < 0.06 ? { c: tights, pbr: [0.34, 0.04] } : (y < D.nkY + 0.018 ? { c: seqD, pbr: SEQ } : null); };
      P_A = function (s) { return s > D.AU - 0.085 ? { c: glove, pbr: SATIN } : { c: seqD, pbr: SEQ }; };
      handC = glove; handPbr = SATIN; shoeC = { up: glove, sole: acc, pbr: PATENT, solePbr: PATENT };
      sh(TS, { v0: legCut(0.055, null, 1.15), v1: function (a) { var f = Math.cos(a) > 0 ? 1 : 0, d = (Math.abs(a) - au) / 0.44; return f ? by + 0.01 + (0.024 + D.bust * 0.38) * gs(d) - 0.016 * gs(a / 0.15) : by - 0.03 - 0.05 * sstep(1.6, 2.7, Math.abs(a)); }, off: 0.0035, nu: 40, nv: 20 }, mSeq);     // body de lentejuelas
      sh(TS, { v0: D.waY - 0.03, v1: D.waY + 0.022, off: 0.006, nu: 40, nv: 2 }, M(gold, GOLD)); buckle(TS, 0, D.waY - 0.004, 0.006, 0.05, 0.062, M(gold, GOLD)); buckle(TS, 0, D.waY - 0.004, 0.009, 0.026, 0.034, M(acc, PATENT));
      sh(TS, { v0: -0.05, v1: D.waY - 0.02, off: function (u, t) { return 0.005 + 0.07 * Math.pow(1 - t, 1.5) * (1 + 0.14 * Math.sin(u * 11)); }, nv: 8, rep: [12, 4] }, mSeq);       // falda corta con vuelo
      choker(0.03, M(chrome, CHROME), 0.004); studs(TS, D.nkY + 0.041, 16, 0.005, 0.0045, M(white, [0.1, 0.3]));
      // boa de plumas sobre los hombros
      var boa = [[2.6, D.shY - 0.03], [2.0, D.shY + 0.03], [1.57, D.shY + 0.05], [1.05, D.shY + 0.02], [0.95, by + 0.02], [1.1, by - 0.07], [1.25, D.waY + 0.02]], bc = new T.SplineCurve(boa.map(function (q) { return new T.Vector2(q[0], q[1]); })), bp = new V3(), q2 = new T.Vector2(), rr = rng(5);
      for (i = 0; i < 2; i++) for (k = 0; k <= 15; k++) {
        bc.getPoint(k / 15, q2); TS.f((i ? -1 : 1) * q2.x, q2.y, 0.03, bp);
        var rs = 0.04 + 0.014 * rr(), cc2 = mixc(glove, acc, 0.25 + 0.5 * rr());
        b.put(sculpt(sph(rs, 9, 7), function (v) { var n2 = 1 + 0.22 * Math.sin(v.x * 190 + k) * Math.sin(v.y * 170) * Math.sin(v.z * 210 + i); v.multiplyScalar(n2); }), { c: cc2, pbr: [0.96, 0], p: [bp.x, bp.y, bp.z] }, TS.w);
      }
      for (i = 0; i < 2; i++) {
        bootShaft(i, 0.3, M(glove, PATENT), 0.006, M(acc, PATENT)); bootZip(i, 0.33, 0.8, sx = i ? -1 : 1);
        band(AS[i], D.AU - 0.09, D.AU - 0.08, 0.0035, M(acc, SATIN), 12, 1);
        band(AS[i], AL - 0.06, AL - 0.045, 0.006, M(gold, GOLD), 12, 1); band(AS[i], AL - 0.085, AL - 0.075, 0.0055, M(gold, GOLD), 12, 1);
      }
      headOpt.hoops = 0.03; headOpt.wig = true; headOpt.tiara = true; lip = mixc(acc, '#c0103a', 0.35); headOpt.mk = { shadow: mixc(acc, '#ffffff', 0.12), k: 0.92, liner: 1.5, lash: 1.9, drag: true };
    }

    /* ── piel (y prendas pintadas) ── */
    var shC = mixc(skin, '#32100c', 0.55), _pt = {};
    function skinT(v, c) {
      var y = v.y - D.HY, x = v.x, ax = Math.abs(x), z = v.z - B.tZ(y), a = Math.atan2(x, z), g = P_T ? P_T(y, a, x) : null, kk = 1, d;
      if (g) { c.copy(g.c); return g.pbr; }
      if (z > 0) {
        if (bust) { d = (y - (by - 0.034 - D.bust * 0.36)) / 0.016; kk -= 0.2 * gs(d) * gs((ax - bx) / (0.05 + D.bust * 0.5)); kk -= 0.08 * gs(x / 0.014) * gs((y - by) / 0.04); }
        if (D.pec > 0) { kk -= 0.13 * gs((y - (by - 0.036)) / 0.014) * sstep(0.015, 0.05, ax) * sstep(D.chW, D.chW * 0.62, ax); kk -= 0.07 * gs(x / 0.01) * sstep(by - 0.05, by, y) * sstep(by + 0.08, by + 0.04, y); }
        if (!fem && !D.belly) { for (d = 0; d < 3; d++) kk -= 0.055 * gs((y - (0.07 + d * 0.05)) / 0.008) * sstep(0.07, 0.045, ax); kk -= 0.075 * gs(x / 0.008) * sstep(0.03, 0.07, y) * sstep(0.26, 0.2, y); }
        else kk -= 0.045 * gs(x / 0.01) * sstep(0.04, 0.09, y) * sstep(0.25, 0.17, y);
        kk -= 0.07 * gs((ax - D.hipW * 0.62) / 0.02) * sstep(0.07, 0.03, y) * sstep(-0.06, -0.02, y);             // ingle
        kk += 0.06 * gs((y - (D.shY + 0.022 - ax * 0.1)) / 0.009) * sstep(0.02, 0.045, ax) * sstep(D.sh * 0.85, D.sh * 0.6, ax);     // clavículas
      } else {
        kk -= 0.14 * gs(x / 0.012) * sstep(0.03, -0.02, y) * sstep(-0.115, -0.08, y);
        kk -= 0.1 * gs((y + 0.088) / 0.014) * sstep(0.015, 0.05, ax);
        kk -= 0.05 * gs(x / 0.012) * sstep(0.03, 0.1, y) * sstep(D.shY, D.shY - 0.08, y);
      }
      c.copy(skin).lerp(shC, clamp(1 - kk, 0, 1) * 1.6); if (kk > 1) c.multiplyScalar(kk);
    }
    b.put(shell(TS, { v0: -0.114, v1: D.nkY + 0.04, nu: 48, nv: Math.round((D.nkY + 0.154) / 0.011) }), { pbr: SKIN, paint: skinT }, TS.w);
    b.put(ell(0.0075, 0.0095, 0.004, 8, 6), { c: shC, pbr: SKIN, m: TS.frame(0, 0.088, -0.0015) }, TS.w);            // ombligo
    for (i = 0; i < 2; i++) {
      (function (i2) {
        var sx2 = i2 ? -1 : 1;
        b.put(shell(LS[i2], { v0: -0.1, v1: D.LL + 0.012, nu: 18, nv: 41 }), { pbr: SKIN, paint: function (v, c) {
          var s = D.HY - v.y, g = P_L ? P_L(s, Math.atan2(v.x - sx2 * D.hjx, v.z)) : null; if (g) { c.copy(g.c); return g.pbr; }
          var kk = 1 - 0.1 * gs((s - 0.445) / 0.03) * (v.z > 0.01 ? 1 : 0.4) - 0.1 * sstep(D.hjx * 0.45, 0.0, sx2 * v.x) * sstep(0.2, 0.0, s);
          c.copy(skin).lerp(shC, clamp(1 - kk, 0, 1) * 1.6);
        } }, LS[i2].w);
        var armPaint = function (v, c) {
          var s = D.HY + D.shY - v.y, g = P_A ? P_A(s) : null; if (g) { c.copy(g.c); return g.pbr; }
          c.copy(skin).lerp(shC, 0.14 * gs((s - D.AU) / 0.025));
        };
        b.put(shell(AS[i2], { v0: -0.04, v1: 0.03, nu: 14, nv: 9 }), { pbr: SKIN, paint: armPaint }, AS[i2].w);          // bola del hombro (malla fina)
        b.put(shell(AS[i2], { v0: 0.03, v1: AL + 0.014, nu: 14, nv: 27 }), { pbr: SKIN, paint: armPaint }, AS[i2].w);
        // calzado
        var sg = shoeGeo(D, shoeC), ud = sg.userData;
        b.put(sg, { pbr: PATENT, paint: ud.paint, p: [sx2 * D.hjx, D.ankH, 0.006] }, BONE.foot[i2]);
        var sh0 = D.shoe;
        if (!sh0.flat) {
          var hy0 = ud.yb(0.1) - 0.004 + D.ankH, hz = 0.006 + ud.z0 + (sh0.post ? 0.04 : 0.03), pg = sh0.post ? cyl(0.03, 0.026, hy0, 8) : cyl(0.0155, 0.0055, hy0, 8);
          if (sh0.post) pg.scale(0.95, 1, 1.15);
          b.put(pg, { c: shoeC.sole, pbr: shoeC.solePbr || PATENT, p: [sx2 * D.hjx, hy0 / 2, hz] }, BONE.foot[i2]);
        }
      })(i);
    }

    /* ── esqueleto ── */
    var BP = [], par = [-1, 0, 1, 2, 0, 4, 5, 0, 7, 8, 2, 10, 11, 2, 13, 14, 0], bones = [], zs = B.tZ(D.shY);
    BP[0] = [0, D.HY, 0]; BP[1] = [0, D.HY + 0.085, B.tZ(0.085)]; BP[2] = [0, D.HY + 0.245, B.tZ(0.245)]; BP[3] = [0, D.HY + D.nkY + 0.02, B.tZ(D.nkY)];
    for (i = 0; i < 2; i++) {
      sx = i ? -1 : 1;
      BP[4 + 3 * i] = [sx * D.hjx, D.HY, 0.006]; BP[5 + 3 * i] = [sx * D.hjx, D.HY - D.TH, 0.006]; BP[6 + 3 * i] = [sx * D.hjx, D.ankH, 0.006];
      BP[10 + 3 * i] = [sx * D.sh, D.HY + D.shY, zs]; BP[11 + 3 * i] = [sx * D.sh, D.HY + D.shY - D.AU, zs]; BP[12 + 3 * i] = [sx * D.sh, D.HY + D.shY - AL, zs];
    }
    BP[16] = [0, D.HY - 0.05, -D.hipD];
    for (i = 0; i < 17; i++) { var bn = new T.Bone(); bn.name = 'b' + i; var pp = par[i] < 0 ? [0, 0, 0] : BP[par[i]]; bn.position.set(BP[i][0] - pp[0], BP[i][1] - pp[1], BP[i][2] - pp[2]); bones.push(bn); if (par[i] >= 0) bones[par[i]].add(bn); }
    var rig = new T.Group(); rig.name = 'rig'; rig.add(bones[0]); rig.updateMatrixWorld(true);
    var mesh = new T.SkinnedMesh(b.buildSkinned(), material()); mesh.name = 'body'; mesh.castShadow = true; mesh.frustumCulled = false;
    rig.add(mesh); mesh.bind(new T.Skeleton(bones));

    /* ── cabeza ── */
    var wig = !!headOpt.wig || ch.hairStyle === 'diva';
    var hch = { id: ch.seed, gender: ch.fem ? 'female' : 'male', skin: ch.skin, hair: ch.hairColor, hairStyle: wig ? 'buzz' : ch.hairStyle, hat: headOpt.cap ? 'muir' : 'none', facial: ch.beard, beard: ch.beard !== 'none' ? 0.5 : 0, earrings: !headOpt.hoops, lip: lip };
    var mk = headOpt.mk || { shadow: null, k: 0, liner: ch.fem ? 0.5 : 0, lash: 1 };
    if (!ch.fem && !mk.drag) { mk.k *= 0.7; mk.liner = Math.min(mk.liner, 0.5); mk.lash = Math.min(mk.lash, 1.05); }
    hch.makeup = mk;
    var hs = D.head, hd = buildHead(hch, { neck: D.neck * 1.02 / hs });
    hd.group.scale.setScalar(hs); hd.group.position.set(0, -0.02, 0); bones[3].add(hd.group);
    headAccessories(acB, ch, hch, headOpt, wig, acc, contrast);
    var accMesh = null; if (acB.n) { accMesh = acB.mesh('headAcc'); hd.group.add(accMesh); }
    /* ── manos ── */
    var hands = [], hb = new T.Matrix4();
    for (i = 0; i < 2; i++) {
      HPBR = handPbr; NAIL = handC === skin ? (st === 'fetish' ? { c: lum(acc) < 0.05 ? col('#b80f2a') : acc, len: fem ? 0.55 : 0.2 } : { c: st === 'harness' ? col('#17171b') : mixc(skin, '#ffd9d0', 0.45), len: 0.12 }) : null;
      var hmesh = buildHand(i ? -1 : 1, handC, fem ? 0.97 : 1.12); HPBR = SKIN; NAIL = null;
      if (i === 0) hb.makeBasis(new V3(0, 0, -1), new V3(0, -1, 0), new V3(-1, 0, 0)); else hb.makeBasis(new V3(0, 0, 1), new V3(0, -1, 0), new V3(1, 0, 0));
      hmesh.quaternion.setFromRotationMatrix(hb); hmesh.position.set(0, 0.012, 0); bones[12 + 3 * i].add(hmesh); hands.push(hmesh);
    }
    return { ch: ch, D: D, rig: rig, bones: bones, BP: BP, mesh: mesh, head: hd.group, face: hd.face, hands: hands, sway: hd.sway, acc: accMesh };
  }

  // accesorios de cabeza (una sola malla): antifaz, orejas de gata, aros, peluca drag
  function headAccessories(b, ch, hch, O, wig, acc, contrast) {
    var fem = hch.gender === 'female', i, j, sx, p = new V3();
    if (O.mask) {
      var Mk = O.mask;
      var nt = 26, nr = 3, P = [], I = [], C = [];
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1; var base = P.length / 3;
        for (j = 0; j <= nr; j++) for (var q = 0; q < nt; q++) {
          var th = q / nt * TAU, cs = Math.cos(th), sn = Math.sin(th), d0 = th - 0.62; if (d0 > PI) d0 -= TAU;
          var Ro = 0.37 * (1 + (Mk.cat ? 0.62 : 0.36) * gs(d0 / 0.34)) * (sn < 0 ? (cs < 0 ? 0.7 : 0.88) : 1), t = j / nr;
          var yaw = 0.27 + cs * lerp(0.105, Ro, t), el = -0.03 + sn * lerp(0.05, Ro * 0.62, t);
          if (yaw < 0) yaw = 0;
          p.copy(facePt(sx * yaw, el, fem, 1.075 + 0.008 * Math.sin(PI * t)));
          P.push(p.x, p.y, p.z); C.push(t);
        }
        for (j = 0; j < nr; j++) for (q = 0; q < nt; q++) { var q1 = (q + 1) % nt, A = base + j * nt + q, B2 = base + j * nt + q1, Cc = base + (j + 1) * nt + q, D2 = base + (j + 1) * nt + q1; if (i) I.push(A, Cc, B2, B2, Cc, D2); else I.push(A, B2, Cc, B2, D2, Cc); }
      }
      var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(I);
      outward(g, 0, HCY, HCZ); smooth(g);
      var edge = Mk.lace ? shade(Mk.c, 0.55) : shade(Mk.c, 1), ci = 0;
      b.add(g, { pbr: Mk.pbr, c: function (v, c) { var t2 = C[ci++]; c.copy(Mk.c); if (t2 > 0.9 || t2 < 0.1) c.lerp(edge, 0.8); } });
      // cinta hacia atrás
      for (i = 0; i < 2; i++) { sx = i ? -1 : 1; var pts = []; for (j = 0; j <= 8; j++) pts.push(facePt(sx * lerp(0.62, PI, j / 8), lerp(-0.01, 0.1, j / 8), fem, 1.045 + (j > 1 ? 0.03 : 0)).clone()); tube(b, pts, 0.0035, { c: shade(Mk.c, 0.8), pbr: FAB }, 4, 12, false); }
    }
    if (O.ears) {
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1; var ep = facePt(sx * 0.62, 0.92, fem, 1.1);
        b.add(sculpt(new T.ConeGeometry(0.044, 0.1, 12, 3), function (v) { v.z *= 0.5; v.x *= 1 + 0.25 * (0.05 - v.y) / 0.1; }), { c: '#0a0a0d', pbr: PATENT, p: [ep.x, ep.y + 0.034, ep.z - 0.004], r: [-0.12, sx * 0.3, -sx * 0.32] });
        b.add(sculpt(new T.ConeGeometry(0.027, 0.066, 10, 2), function (v) { v.z *= 0.3; }), { c: acc, pbr: SATIN, p: [ep.x - sx * 0.001, ep.y + 0.026, ep.z + 0.009], r: [-0.12, sx * 0.3, -sx * 0.32] });
      }
      var hb2 = []; for (j = 0; j <= 10; j++) hb2.push(facePt(lerp(-1.45, 1.45, j / 10), 0.9 - 0.75 * Math.pow(Math.abs(j / 5 - 1), 1.6), fem, 1.13).clone());
      tube(b, hb2, 0.005, { c: '#0a0a0d', pbr: PATENT }, 5, 20, false);
    }
    if (O.hoops) for (i = 0; i < 2; i++) { sx = i ? -1 : 1; var lp = facePt(sx * 1.5, -0.38, fem, 1.0); b.add(tor(O.hoops, 0.0028, 6, 20), { c: '#f0c75e', pbr: GOLD, p: [lp.x + sx * 0.004, lp.y - O.hoops - 0.012, lp.z + 0.004], r: [0, sx * 0.5, 0] }); }
    if (O.cap) {          // gorra de cuero con visera de charol, cadena y escudo cromado
      var Rc = HR * 1.1, cb = new Builder(), lc = '#0e0e11';
      cb.add(sculpt(lathe([[-0.014, Rc * 0.985], [0.0, Rc], [0.026, Rc * 1.0], [0.036, Rc * 1.04], [0.06, Rc * 1.3], [0.074, Rc * 1.37], [0.084, Rc * 1.24], [0.09, Rc * 0.7], [0.092, 0]], 28, 18), function (v) {
        var fr = sstep(-0.1, 0.12, v.z), top = sstep(0.03, 0.08, v.y);
        v.x *= 0.82; v.z *= 0.95; v.y += top * (0.034 * fr - 0.012 * (1 - fr)); v.z += top * 0.014;
      }), { c: lc, pbr: LEATHER });
      cb.add(sculpt(lathe([[0.002, Rc * 1.012], [0.026, Rc * 1.014]], 28, 2), function (v) { v.x *= 0.82; v.z *= 0.95; }), { c: '#050506', pbr: PATENT });
      var rin = Rc * 0.9, rout = Rc + 0.07;
      cb.add(sculpt(lathe([[-0.002, rin], [-0.0015, (rin + rout) / 2], [-0.001, rout - 0.003], [0.002, rout], [0.005, rout - 0.003], [0.0065, (rin + rout) / 2], [0.006, rin]], 22, 14, -1.1, 2.2), function (v) {
        var a = Math.atan2(v.x, v.z), rad = Math.sqrt(v.x * v.x + v.z * v.z), t = clamp((rad - rin) / (rout - rin), 0, 1);
        var ro = rin + (rout - rin) * Math.pow(Math.max(0, Math.cos(a * 1.3)), 0.8), nr = rin + t * (ro - rin);
        v.x = Math.sin(a) * nr * 0.84; v.z = Math.cos(a) * nr * 0.96; v.y += -0.04 * t * t - 0.03 * Math.sin(a) * Math.sin(a) * t;
      }), { c: '#050506', pbr: PATENT, p: [0, 0.002, 0] });
      for (i = 0; i <= 8; i++) { var ca = lerp(-0.85, 0.85, i / 8), cg = tor(0.006, 0.0016, 5, 10); if (i & 1) cg.rotateX(PI / 2); cb.add(cg, { c: '#dfe3ea', pbr: CHROME, p: [Math.sin(ca) * Rc * 1.03 * 0.82, 0.014 - 0.006 * Math.cos(ca * 1.8), Math.cos(ca) * Rc * 1.03 * 0.95 + 0.002], r: [0, ca, 0] }); }
      cb.add(sculpt(sph(0.017, 10, 8), function (v) { v.z *= 0.35; v.y *= 1.15; }), { c: '#dfe3ea', pbr: CHROME, p: [0, 0.066, Rc * 1.2 * 0.95 + 0.012], r: [-0.25, 0, 0] });
      var cg2 = cb.build(); cg2.rotateX(-0.06); cg2.translate(0, HCY + 0.052, HCZ - 0.002);
      b.add(cg2, { raw: true });
    }
    if (O.tiara) {         // corona dorada sobre la peluca
      var gd = '#f0c75e', tc = [0, HCY + 0.018, HCZ - 0.014];
      for (i = -4; i <= 4; i++) {
        var ta = i * 0.15, te = 0.8 - 0.035 * Math.abs(i), tR = 0.214, dx3 = Math.sin(ta) * Math.cos(te), dy3 = Math.sin(te), dz3 = Math.cos(ta) * Math.cos(te), hh = (i % 2 === 0 ? 0.06 : 0.036) * (1 - 0.1 * Math.abs(i));
        var tq = new T.Quaternion().setFromUnitVectors(UPV, new T.Vector3(dx3 * 0.35, dy3 + 0.5, dz3 * 0.9).normalize()), tm = new T.Matrix4().compose(new T.Vector3(tc[0] + dx3 * tR * 0.96, tc[1] + dy3 * tR, tc[2] + dz3 * tR), tq, new T.Vector3(1, 1, 1));
        var cn = new T.ConeGeometry(0.014, hh, 6); cn.translate(0, hh / 2, 0); b.add(cn, { c: gd, pbr: GOLD, m: tm });
        b.add(sph(i % 2 === 0 ? 0.008 : 0.0055, 8, 6), { c: i === 0 ? acc : '#fdf6ff', pbr: [0.1, 0.3], m: tm.clone().multiply(new T.Matrix4().makeTranslation(0, i % 2 === 0 ? hh : 0.004, i % 2 === 0 ? 0 : 0.011)) });
        b.add(rbox(0.036, 0.014, 0.008, 0.003, 1), { c: gd, pbr: GOLD, m: tm });
      }
    }
    if (wig) {
      var hc = col(hch.hair), hi = mixc(hc, '#ffffff', 0.35), lo = shade(hc, 0.55), cx = 0, cy = HCY + 0.018, cz = HCZ - 0.014;
      var wg = sculpt(sph(1, 48, 34), function (v) {
        var az = Math.atan2(v.x, v.z), el = Math.asin(clamp(v.y, -1, 1)), aa = Math.abs(az);
        var face = sstep(1.2, 0.78, aa) * sstep(0.66, 0.42, el + 0.1 * Math.cos(az * 1.5));
        var R = 0.172 + 0.04 * sstep(0.1, 0.95, el) + 0.018 * sstep(0.9, 1.7, aa) * sstep(0.6, -0.2, el);
        R *= 1 + 0.62 * sstep(-0.05, -1.0, el) * (0.55 + 0.45 * sstep(0.7, 1.5, aa));
        R += 0.012 * Math.sin(az * 5 + el * 3) * Math.sin(el * 5 - az) + 0.004 * Math.sin(az * 16 + 1) * sstep(0.9, 0.2, el);
        R = lerp(R, 0.085, face);
        v.multiplyScalar(R); v.x *= 0.96; v.x += cx; v.y += cy; v.z += cz;
      });
      b.add(wg, { pbr: HAIR, c: function (v, c) { var az = Math.atan2(v.x, v.z - cz), n = Math.sin(az * 5 + v.y * 20) * 0.6 + 0.4 * Math.sin(az * 27 + v.y * 8); c.copy(hc).lerp(n > 0 ? hi : lo, Math.abs(n) * 0.36); c.multiplyScalar(0.8 + 0.3 * sstep(-0.1, 0.25, v.y)); } });
    }
  }

  /* ───────────────────────── poses ───────────────────────── */
  // cadera (hx..hrz), columna (s1), pecho (s2), cabeza (n), brazos por IK (l/r: ax,ay,az = mano respecto del hombro; el = codo afuera; sp = 1: sigue a la cadera),
  // muñeca (hx,hy,hz), puño (c), pies por IK (fx,fy,fz respecto del apoyo; fw = punta afuera; fp = talón arriba; ko = rodilla afuera)
  var PK = ['hx', 'hy', 'hz', 'hrx', 'hry', 'hrz', 's1x', 's1y', 's1z', 's2x', 's2y', 's2z', 'nx', 'ny', 'nz',
    'lax', 'lay', 'laz', 'lel', 'lsp', 'lhx', 'lhy', 'lhz', 'lc', 'rax', 'ray', 'raz', 'rel', 'rsp', 'rhx', 'rhy', 'rhz', 'rc',
    'lfx', 'lfy', 'lfz', 'lfw', 'lfp', 'lko', 'rfx', 'rfy', 'rfz', 'rfw', 'rfp', 'rko', 'ry', 'smile', 'open', 'brow', 'tail'];
  function newPose() { var o = {}; for (var i = 0; i < PK.length; i++) o[PK[i]] = 0; return o; }
  function restPose(P, D) {
    for (var i = 0; i < PK.length; i++) P[PK[i]] = 0;
    P.lax = P.rax = 0.055; P.lay = P.ray = -(D.AU + D.AF) * 0.972; P.laz = P.raz = 0.045; P.lfw = P.rfw = 0.14; P.lc = P.rc = 0.3; P.smile = 0.25;
    return P;
  }
  function mixPose(o, a, b, k) { for (var i = 0; i < PK.length; i++) { var n = PK[i]; o[n] = a[n] + (b[n] - a[n]) * k; } return o; }
  function addPose(o, a, k) { for (var i = 0; i < PK.length; i++) { var n = PK[i]; o[n] += a[n] * k; } return o; }
  function arm(P, s, x, y, z, el, sp, k) {
    k = k == null ? 1 : k;
    P[s + 'ax'] = lerp(P[s + 'ax'], x, k); P[s + 'ay'] = lerp(P[s + 'ay'], y, k); P[s + 'az'] = lerp(P[s + 'az'], z, k);
    P[s + 'el'] = lerp(P[s + 'el'], el || 0, k); P[s + 'sp'] = lerp(P[s + 'sp'], sp || 0, k);
  }
  function hipHand(P, s, D, k) { arm(P, s, D.hipW + 0.02 - D.sh, -(D.shY - 0.075), 0.03, 0.95, 1, k); P[s + 'hz'] = lerp(P[s + 'hz'], 0.5, k == null ? 1 : k); P[s + 'c'] = lerp(P[s + 'c'], 0.45, k == null ? 1 : k); }
  function armSwing(P, s, th, bend, out, D) {
    var e = bend * 1.7;
    P[s + 'ax'] = out; P[s + 'ay'] = -(D.AU * Math.cos(th) + D.AF * Math.cos(th + e)) * 0.985; P[s + 'az'] = D.AU * Math.sin(th) + D.AF * Math.sin(th + e) + 0.02;
  }
  function snap(f) { f = clamp(f / 0.6, 0, 1); return 1 - (1 - f) * (1 - f) * (1 - f); }
  function frac(x) { return x - Math.floor(x); }

  /* ── bailes ── */
  // balanceo suave (pantalla de selección), ciclo de 2 s
  function danceGroove(P, u, D) {
    var p = u * TAU, s = Math.sin(p), c = Math.cos(p);
    P.hx = 0.045 * s; P.hrz = 0.1 * s; P.hy = -0.03 - 0.018 * Math.cos(2 * p); P.hry = 0.1 * c;
    P.s1z = -0.04 * s; P.s2z = -0.07 * s; P.s2y = -0.12 * c; P.nz = 0.06 * s; P.ny = 0.1 * c; P.nx = -0.04;
    P.lfx = P.rfx = 0.035; P.lfw = P.rfw = 0.22; P.lfp = 0.45 * Math.max(0, -s); P.rfp = 0.45 * Math.max(0, s); P.lfz = 0.02 * Math.max(0, -s); P.rfz = 0.02 * Math.max(0, s);
    hipHand(P, 'l', D, 1);
    arm(P, 'r', 0.13 + 0.03 * c, -0.27 + 0.04 * Math.sin(2 * p), 0.16 + 0.05 * s, 0.25, 0); P.rhx = 0.3 * s; P.rc = 0.2;
    P.smile = 0.55;
  }
  // free1: body roll (la onda sube de la cadera a la cabeza) con círculo de cadera; una mano peina el pelo y la otra baja por el muslo, alternando el peso
  function danceRoll(P, u, D) {
    var p = u * TAU, s = Math.sin(p), c = Math.cos(p);
    P.lfx = P.rfx = 0.06; P.lfw = P.rfw = 0.34; P.lko = P.rko = 0.22;
    P.hz = 0.07 * s; P.hy = -0.08 - 0.05 * Math.cos(p - 0.5); P.hx = 0.05 * c; P.hrz = 0.1 * c;
    P.hrx = 0.3 * Math.sin(p - 1.1); P.s1x = 0.24 * Math.sin(p - 2.1); P.s2x = 0.32 * Math.sin(p - 3.0); P.nx = 0.3 * Math.sin(p - 3.9);
    P.s2z = -0.08 * c; P.nz = 0.08 * c; P.ny = 0.2 * s; P.s2y = 0.1 * s;
    arm(P, 'l', -0.09 + 0.03 * c, 0.2 + 0.03 * s, -0.07, 1, 0); P.lc = 0.15; P.lhx = 0.3 + 0.3 * s;
    arm(P, 'r', D.hipW - D.sh + 0.01, -(D.shY + 0.07) + 0.09 * Math.sin(p - 0.5), 0.1, 0.35, 1); P.rc = 0.1;
    P.lfp = 0.2 + 0.25 * Math.max(0, c); P.rfp = 0.2 + 0.25 * Math.max(0, -c); P.smile = 0.55; P.open = 0.2 + 0.15 * s; P.brow = 0.3; P.tail = 0.7 * s;
  }
  // free2: voguing de manos, cuatro poses marcadas por compás (marco de cara, caja, marco al otro lado, brazos arriba)
  var VG = [
    { l: [0.46, 0.03, 0.05, 0.3], r: [0.0, 0.3, 0.1, 0.9], hx: -0.075, hrz: -0.15, ny: 0.45, nz: -0.08, hy: -0.03, lw: -0.5, rw: 0.6 },
    { l: [-0.1, 0.23, 0.17, 0.95], r: [-0.11, 0.06, 0.2, 0.95], hx: 0, hrz: 0, ny: 0, nz: 0, hy: -0.13, lw: 0.7, rw: -0.4 },
    { l: [0.0, 0.3, 0.1, 0.9], r: [0.46, 0.03, 0.05, 0.3], hx: 0.075, hrz: 0.15, ny: -0.45, nz: 0.08, hy: -0.03, lw: 0.6, rw: -0.5 },
    { l: [-0.14, 0.47, 0.02, 0.65], r: [-0.14, 0.45, 0.06, 0.65], hx: 0, hrz: 0, ny: 0, nz: 0, hy: 0.0, lw: -0.7, rw: -0.7 }];
  function danceVogue(P, u, D) {
    var q = Math.floor(u * 4) % 4, f = snap(frac(u * 4)), A = VG[(q + 3) % 4], B = VG[q], g = function (n) { return lerp(A[n], B[n], f); }, i;
    var la = [], ra = []; for (i = 0; i < 4; i++) { la.push(lerp(A.l[i], B.l[i], f)); ra.push(lerp(A.r[i], B.r[i], f)); }
    arm(P, 'l', la[0], la[1], la[2], la[3], 0); arm(P, 'r', ra[0], ra[1], ra[2], ra[3], 0);
    P.lhx = g('lw'); P.rhx = g('rw'); P.lc = P.rc = 0.02; P.lhz = 0.4 * g('lw'); P.rhz = 0.4 * g('rw'); P.lhy = 0.5 * Math.sin(PI * f) ; P.rhy = -0.5 * Math.sin(PI * f);
    var hx = g('hx'), bob = Math.sin(PI * frac(u * 4));
    P.hx = hx; P.hrz = g('hrz'); P.hy = g('hy') - 0.035 * (1 - bob); P.ny = g('ny'); P.nz = g('nz'); P.s2z = -0.8 * g('hrz'); P.s2y = -0.3 * g('ny'); P.hry = 0.25 * g('ny');
    P.s2x = q === 3 ? -0.14 * f : -0.14 * (1 - f) * (q === 0 ? 1 : 0); P.nx = P.s2x;
    P.lfx = P.rfx = 0.045; P.lfw = P.rfw = 0.28; P.lko = P.rko = 0.2 * (q === 1 ? f : (q === 2 ? 1 - f : 0));
    P.lfp = 0.6 * sstep(0, -0.05, hx); P.lfz = 0.05 * sstep(0, -0.05, hx); P.rfp = 0.6 * sstep(0, 0.05, hx); P.rfz = 0.05 * sstep(0, 0.05, hx);
    P.smile = 0.45; P.brow = 0.5; P.open = q === 3 ? 0.3 * f : 0; P.tail = hx * 8;
  }
  // free3: salto con giro completo en el aire y los brazos arriba; devuelve el giro del cuerpo
  function danceJump(P, u, D) {
    var cr = env(u, 0, 0.16, 0.2, 0.3) + env(u, 0.68, 0.76, 0.82, 1.0) * 0.8, air = env(u, 0.2, 0.3, 0.64, 0.74), h = u > 0.22 && u < 0.72 ? Math.sin(PI * (u - 0.22) / 0.5) : 0;
    P.hy = -0.19 * cr; P.ry = 0.34 * h; P.hrx = 0.14 * cr; P.s1x = 0.18 * cr - 0.08 * air; P.s2x = -0.16 * air; P.nx = -0.2 * air + 0.1 * cr;
    P.lfx = 0.03 + 0.05 * h; P.rfx = 0.03 + 0.02 * h; P.lfw = P.rfw = 0.2 + 0.2 * h; P.lfy = 0.05 * h; P.rfy = 0.2 * h; P.rfz = 0.06 * h; P.rko = 0.5 * h; P.lfp = P.rfp = 0.85 * air; P.lko = 0.25 * cr; P.rko += 0.25 * cr;
    var up = sstep(0.14, 0.34, u) * sstep(0.97, 0.74, u);
    arm(P, 'l', lerp(0.12, 0.16, up), lerp(-0.36, 0.5, up), lerp(-0.14, 0.0, up), 0.4, 0); arm(P, 'r', lerp(0.12, 0.3, up), lerp(-0.36, 0.3, up), lerp(-0.14, 0.04, up), 0.45, 0);
    P.lc = P.rc = 0.05; P.lhx = P.rhx = -0.4 * up; P.s2y = -0.25 * Math.sin(u * TAU);
    P.smile = 0.9; P.open = 0.55 * air; P.brow = 0.7 * air; P.tail = -1.2 * h;
    return TAU * eio(clamp((u - 0.2) / 0.54, 0, 1));
  }
  // baile de puerta (5 s): entrada con giro → golpe de cadera → voguing de manos → hair flip + body roll → caída y subida → pose final (últimos 0,4 s quieta)
  var DA = null, DB = null, DOOR_T = 5;
  function dHit(P, D, sd) {
    var a = sd > 0 ? 'l' : 'r', o = sd > 0 ? 'r' : 'l';
    P.hx = 0.065 * sd; P.hrz = 0.14 * sd; P.hy = -0.02; P.s1z = -0.05 * sd; P.s2z = -0.1 * sd; P.nz = 0.09 * sd; P.ny = -0.3 * sd; P.s2x = -0.06; P.nx = -0.08;
    hipHand(P, a, D, 1); arm(P, o, 0.1, 0.5, 0.0, 0.4, 0); P[o + 'c'] = 0.05; P[o + 'hx'] = -0.5;
    P[o + 'fz'] = 0.07; P[o + 'fp'] = 0.65; P[o + 'fx'] = 0.02; P[o + 'fw'] = 0.3; P.smile = 0.8;
  }
  function dSpin(P, D, k) {
    var up = sstep(0.3, 0.85, k), pa = Math.sin(PI * clamp(k * 1.1, 0, 1));
    P.hx = 0.04 * pa; P.hy = 0.012 * pa; P.lfp = 0.3 * pa; P.rfy = 0.3 * pa; P.rfx = -0.05 * pa; P.rfz = 0.1 * pa; P.rfp = 0.95 * pa; P.rko = 0.9 * pa; P.rfw = 0.14 + 0.5 * pa;
    arm(P, 'l', lerp(0.3, 0.2, up), lerp(-0.05, 0.47, up), lerp(0.1, 0.0, up), 0.4, 0); arm(P, 'r', lerp(0.3, 0.2, up), lerp(-0.05, 0.47, up), lerp(0.1, 0.0, up), 0.4, 0);
    P.lc = P.rc = 0.1; P.lhx = P.rhx = -0.4 * up; P.ny = -0.45 * Math.sin(TAU * k); P.s2x = -0.06 - 0.08 * up; P.nx = -0.1 * up; P.smile = 0.7; P.open = 0.3 * up; P.tail = 1.4 * pa;
  }
  // hair flip: se dobla hacia adelante (el pelo cae), latigazo hacia atrás peinándose con las manos, y onda de cuerpo
  function dFlip(P, D, k) {
    var down = env(k, 0.0, 0.24, 0.34, 0.48), back = sstep(0.36, 0.54, k), roll = sstep(0.58, 0.72, k), p = (k - 0.58) / 0.42 * TAU;
    P.lfx = P.rfx = 0.075; P.lfw = P.rfw = 0.3; P.lko = P.rko = 0.15;
    P.hz = -0.07 * down + 0.03 * back; P.hy = -0.03 - 0.09 * down;
    P.hrx = 0.42 * down - 0.1 * back * (1 - roll); P.s1x = 0.5 * down - 0.14 * back; P.s2x = 0.42 * down - 0.24 * back; P.nx = 0.55 * down - 0.5 * back * (1 - 0.6 * roll);
    var ax = lerp(0.02, -0.07, back), ay = lerp(-0.42, 0.22, back), az = lerp(0.3, -0.05, back);
    arm(P, 'l', ax, ay, az, 0.1 + 0.9 * back, 0); arm(P, 'r', ax, ay - 0.02, az, 0.1 + 0.9 * back, 0);
    P.lc = P.rc = 0.1; P.lhx = P.rhx = 0.3 * back;
    if (roll > 0) {
      P.hrx += roll * 0.24 * Math.sin(p - 1.1); P.s1x += roll * 0.2 * Math.sin(p - 2.1); P.s2x += roll * 0.26 * Math.sin(p - 3.0); P.nx += roll * 0.2 * Math.sin(p - 3.9); P.hz += roll * 0.055 * Math.sin(p); P.hy -= 0.045 * roll; P.hx = 0.03 * roll * Math.cos(p);
      arm(P, 'r', D.hipW - D.sh + 0.01, -(D.shY + 0.05) + 0.06 * Math.sin(p), 0.1, 0.35, 1, roll); P.lfp = P.rfp = 0.2 * roll;
    }
    P.smile = 0.5; P.open = 0.35 * back; P.brow = 0.5 * back; P.tail = 1.2 * down - back;
  }
  // caída: sentadilla profunda con las rodillas afuera, manos de las rodillas al aire, y subida con meneo de cadera
  function dDip(P, D, k) {
    var dp = Math.pow(Math.sin(PI * clamp(k, 0, 1)), 0.7), sw = sstep(0.45, 0.95, k);
    P.hy = -0.4 * dp; P.hx = 0.05 * Math.sin(k * TAU * 1.5) * dp; P.hrz = 0.1 * Math.sin(k * TAU * 1.5) * dp; P.lfx = P.rfx = 0.11; P.lfw = P.rfw = 0.6; P.lko = P.rko = 0.55; P.lfp = P.rfp = 0.6 * dp; P.hrx = 0.1 * dp; P.s1x = 0.16 * dp; P.s2x = -0.12 * dp; P.nx = -0.12;
    arm(P, 'l', lerp(0.02, 0.3, sw), lerp(-0.2, 0.26, sw), lerp(0.24, 0.1, sw), 0.9, 0); arm(P, 'r', lerp(0.02, 0.3, sw), lerp(-0.2, 0.26, sw), lerp(0.24, 0.1, sw), 0.9, 0);
    P.lhx = 0.6 - 1.1 * sw; P.rhx = 0.6 - 1.1 * sw; P.lc = P.rc = 0.05; P.ny = 0.3 * Math.sin(k * 7); P.smile = 0.6; P.brow = 0.5; P.open = 0.2 * dp; P.tail = -dp;
  }
  function dFinal(P, D) {
    dHit(P, D, -1);
    P.hx = -0.075; P.hrz = -0.18; P.s2z = 0.13; P.s2x = -0.15; P.nx = -0.2; P.ny = 0.25; P.nz = -0.1; P.hry = 0.14; P.s2y = -0.12;
    arm(P, 'l', 0.07, 0.525, -0.03, 0.15, 0); P.lc = 0; P.lhx = -0.6; P.lhz = 0.35;
    P.lfz = 0.11; P.lfp = 0.8; P.lfw = 0.42; P.lko = 0.3;
    P.smile = 1; P.open = 0.35; P.brow = 0.6; P.tail = -0.8;
  }
  var DSEG = [0, 0.95, 1.32, 2.42, 3.5, 4.36];          // inicio de cada tramo (s)
  function danceDoor(P, tau, D) {
    if (!DA) { DA = newPose(); DB = newPose(); }
    var W = [], i, sum = 0, n = DSEG.length, f = 0.09;
    for (i = 0; i < n; i++) { W[i] = env(tau, i ? DSEG[i] - f : -1, i ? DSEG[i] + f : -0.5, i < n - 1 ? DSEG[i + 1] - f : 9, i < n - 1 ? DSEG[i + 1] + f : 10); sum += W[i]; }
    for (i = 0; i < PK.length; i++) DB[PK[i]] = 0;
    for (i = 0; i < n; i++) {
      if (W[i] < 1e-4) continue;
      restPose(DA, D);
      if (i === 0) dSpin(DA, D, clamp(tau / 0.95, 0, 1));
      else if (i === 1) { dHit(DA, D, 1); DA.hy -= 0.02 * Math.sin((tau - 0.95) * 17); }
      else if (i === 2) danceVogue(DA, clamp((tau - 1.32) / 1.1, 0, 0.999), D);
      else if (i === 3) dFlip(DA, D, clamp((tau - 2.42) / 1.08, 0, 1));
      else if (i === 4) dDip(DA, D, clamp((tau - 3.5) / 0.86, 0, 1));
      else dFinal(DA, D);
      addPose(DB, DA, W[i] / sum);
    }
    for (i = 0; i < PK.length; i++) P[PK[i]] = DB[PK[i]];
    return TAU * eio(clamp((tau - 0.04) / 0.9, 0, 1));          // giro completo en la entrada
  }

  /* ───────────────────────── animador ───────────────────────── */
  var _J = new V3(), _F = new V3(), _K = new V3(), _E = new V3(), _pl = new V3(), _b1 = new V3(), _b2 = new V3(), _ax = new V3(), _ay = new V3(), _az = new V3();
  var _mH = new T.Matrix4(), _mC = new T.Matrix4(), _mb = new T.Matrix4(), _qH = new T.Quaternion(), _qC = new T.Quaternion(), _q1 = new T.Quaternion(), _q2 = new T.Quaternion(), _q3 = new T.Quaternion(), _qi = new T.Quaternion(), _eu = new T.Euler();
  function aimQ(q, dir, ref) {          // -Y del hueso a lo largo de dir, +Z hacia ref
    _ay.copy(dir).normalize().negate(); _az.copy(ref).addScaledVector(_ay, -ref.dot(_ay));
    if (_az.lengthSq() < 1e-8) { _az.set(0, 0, 1).addScaledVector(_ay, -_ay.z); if (_az.lengthSq() < 1e-8) _az.set(1, 0, 0); }
    _az.normalize(); _ax.crossVectors(_ay, _az); _mb.makeBasis(_ax, _ay, _az); return q.setFromRotationMatrix(_mb);
  }
  function makeAnimator(M) {
    var D = M.D, bn = M.bones, BP = M.BP, AL = D.AU + D.AF;
    var A = { time: 0, phase: 0, speed: 0, air: 0, sq: 0, sqV: 0, wasAir: false, vyPrev: 0, key: '', fade: 1, yaw: 0, init: false, blinkT: 2, blinkP: 0, idleK: 1, rnd: rng(hashStr(M.ch.seed)), tailX: 0, tailV: 0, hyPrev: 0 };
    var Pt = newPose(), Pf = newPose(), Pc = newPose(), Pa = newPose();
    var swayS = M.sway.map(function () { return { x: 0, vx: 0, z: 0, vz: 0 }; });
    var FXf = { up: 0, open: 0, smile: 0.2 };

    function loco(P, dt) {
      restPose(P, D);
      var sp = Math.abs(A.speed), w = sstep(0.05, 0.9, sp), run = sstep(2.8, 5.0, sp), dir = A.speed < 0 ? -1 : 1, t = A.time;
      var Tc = lerp(lerp(0.98, 0.64, sstep(0.3, 2.4, sp)), 0.5, run);
      if (sp > 0.05) A.phase = frac(A.phase + dir * dt / Tc + 1);
      var d = lerp(0.62, 0.36, run), Amp = Math.min(lerp(0.3, 0.36, run), sp * Tc * d / 2), lift = lerp(0.05, 0.17, run) * w, toe = lerp(0.5, 0.9, run), i;
      for (i = 0; i < 2; i++) {
        var u = frac(A.phase + (i ? 0.5 : 0)), z, y, p, s = i ? 'r' : 'l';
        if (u < d) { var k = u / d; z = Amp * (1 - 2 * k); y = 0; p = -0.3 * sstep(0.18, 0, k) + toe * sstep(0.6, 1, k); }
        else { var q = (u - d) / (1 - d); z = -Amp + 2 * Amp * (q * q * (3 - 2 * q)); y = lift * Math.sin(PI * Math.pow(q, 0.8)); p = toe * (1 - q) * (1 - q) - 0.3 * sstep(0.7, 1, q); }
        P[s + 'fz'] = z; P[s + 'fy'] = y; P[s + 'fp'] = p * w; P[s + 'fx'] = -0.03 * w * (1 - run); P[s + 'fw'] = 0.14 - 0.06 * w;
      }
      var ph = A.phase * TAU, drop = D.LL - Math.sqrt(Math.max(0.01, D.LL * D.LL - Amp * Amp)), sw = Math.sin(ph - 0.3), cw = Math.cos(ph);
      P.hy = -(0.006 + drop * 0.62) * (0.5 + 0.5 * Math.cos(2 * ph)) * w - 0.035 * run + 0.03 * run * Math.sin(2 * ph + 1);
      P.hx = 0.03 * w * (1 - run) * sw; P.hrz = 0.1 * w * (1 - 0.6 * run) * sw; P.hry = -0.15 * w * cw; P.hrx = 0.06 * run;
      P.s1z = -0.04 * w * sw; P.s2z = -0.06 * w * (1 - 0.6 * run) * sw; P.s2y = 0.19 * w * (1 + 0.6 * run) * cw; P.s1x = 0.025 * w + 0.15 * run; P.nx = -0.02 * w - 0.1 * run; P.ny = -0.04 * w * cw;
      var swA = lerp(0.42, 0.95, run) * w, bend = lerp(0.07, 0.78, run) * w + 0.04;
      armSwing(P, 'l', -swA * cw, bend, 0.055 + 0.03 * run, D); armSwing(P, 'r', swA * cw, bend, 0.055 + 0.03 * run, D);
      P.lc = P.rc = 0.3 + 0.5 * run; P.tail = -0.5 * w + 0.4 * w * sw;
      // quieto: respiración, peso sobre una pierna, mano en la cadera, mirada que pasea
      var ik2 = 1 - w, br = Math.sin(t * 1.7);
      A.idleK = damp(A.idleK, sp < 0.05 ? 1 : 0, sp < 0.05 ? 2.2 : 9, dt); var hk = A.idleK * ik2;
      P.s2x += -0.022 * br; P.s1x += 0.008 * br; P.lay += 0.004 * br * ik2; P.ray += 0.004 * br * ik2;
      P.hx += (0.03 + 0.008 * Math.sin(t * 0.6)) * ik2; P.hrz += 0.075 * ik2; P.hy += -0.012 * ik2; P.s1z += -0.03 * ik2; P.s2z += -0.05 * ik2; P.nz += 0.035 * ik2;
      P.rfx += 0.035 * ik2; P.rfz += 0.055 * ik2; P.rfp += 0.4 * ik2; P.rfw += 0.22 * ik2;
      P.ny += 0.14 * Math.sin(t * 0.37) * ik2; P.nx += 0.03 * Math.sin(t * 0.53) * ik2;
      hipHand(P, 'l', D, hk);
    }
    function airPose(P) {
      var up = clamp(A.vy / 5, -1, 1), r = 0.5 + 0.5 * up;
      P.lfy = 0.17; P.lfz = 0.13; P.lfp = 0.5; P.rfy = 0.07; P.rfz = -0.15; P.rfp = 0.85; P.lfx = P.rfx = 0.01; P.hy = 0;
      arm(P, 'l', lerp(0.36, 0.2, r), lerp(0.03, 0.36, r), 0.08, 0.5, 0); arm(P, 'r', lerp(0.36, 0.2, r), lerp(0.03, 0.36, r), 0.08, 0.5, 0);
      P.lc = P.rc = 0.1; P.s1x = -0.04; P.s2x = -0.08 * r; P.nx = -0.1 * r + 0.12 * (1 - r); P.open = 0.35; P.brow = 0.6; P.smile = 0.5; P.tail = -1.5 * up;
    }

    function apply(P) {
      var i, sx, s;
      var hips = bn[0], spine = bn[1], chest = bn[2], head = bn[3];
      hips.position.set(P.hx, D.HY + P.hy, P.hz); hips.rotation.set(P.hrx, P.hry, P.hrz, 'YXZ');
      spine.rotation.set(P.s1x, P.s1y, P.s1z, 'YXZ'); chest.rotation.set(P.s2x, P.s2y, P.s2z, 'YXZ'); head.rotation.set(P.nx, P.ny, P.nz, 'YXZ');
      hips.updateMatrix(); spine.updateMatrix(); chest.updateMatrix();
      _mH.copy(hips.matrix); _mC.multiplyMatrices(_mH, spine.matrix).multiply(chest.matrix);
      _qH.copy(hips.quaternion); _qC.copy(_qH).multiply(spine.quaternion).multiply(chest.quaternion);
      for (i = 0; i < 2; i++) {
        sx = i ? -1 : 1; s = i ? 'r' : 'l';
        // pierna
        var yw = sx * P[s + 'fw'], pt = P[s + 'fp'];
        _J.set(sx * D.hjx, 0, 0.006).applyMatrix4(_mH);
        _eu.set(pt, yw, 0, 'YXZ'); _q3.setFromEuler(_eu);                                   // orientación del pie
        _b1.set(0, -D.ankH, 0.115); _b2.copy(_b1).applyQuaternion(_q3); _eu.set(0, yw, 0, 'YXZ'); _q1.setFromEuler(_eu); _b1.applyQuaternion(_q1);
        _F.set(sx * (D.hjx + P[s + 'fx']), D.ankH + P[s + 'fy'], 0.006 + P[s + 'fz']).add(_b1).sub(_b2);      // el talón sube girando sobre la punta
        var ka = sx * (P[s + 'fw'] * 0.6 + P[s + 'ko']);
        _pl.set(Math.sin(ka), 0.1, Math.cos(ka));
        ik(_J, _F, D.TH, D.SN, _pl, _K, _E);
        _b1.subVectors(_K, _J); aimQ(_q1, _b1, _pl); _b1.subVectors(_E, _K); aimQ(_q2, _b1, _pl);
        bn[4 + 3 * i].quaternion.copy(_qi.copy(_qH).invert()).multiply(_q1);
        bn[5 + 3 * i].quaternion.copy(_qi.copy(_q1).invert()).multiply(_q2);
        bn[6 + 3 * i].quaternion.copy(_qi.copy(_q2).invert()).multiply(_q3);
        // brazo
        var jb = BP[10 + 3 * i], sp = clamp(P[s + 'sp'], 0, 1), el = P[s + 'el'];
        _J.set(jb[0] - BP[2][0], jb[1] - BP[2][1], jb[2] - BP[2][2]).applyMatrix4(_mC);
        _b1.set(jb[0] + sx * P[s + 'ax'] - BP[2][0], jb[1] + P[s + 'ay'] - BP[2][1], jb[2] + P[s + 'az'] - BP[2][2]).applyMatrix4(_mC);
        if (sp > 0) { _b2.set(jb[0] + sx * P[s + 'ax'], jb[1] + P[s + 'ay'] - BP[0][1], jb[2] + P[s + 'az']).applyMatrix4(_mH); _b1.lerp(_b2, sp); }
        _pl.set(sx * (0.3 + 0.95 * el), -(1 - 1.6 * el), -0.6 - 0.1 * el).normalize().applyQuaternion(_qC);
        ik(_J, _b1, D.AU, D.AF, _pl, _K, _E);
        _pl.negate();
        _b2.subVectors(_K, _J); aimQ(_q1, _b2, _pl); _b2.subVectors(_E, _K); aimQ(_q2, _b2, _pl);
        bn[10 + 3 * i].quaternion.copy(_qi.copy(_qC).invert()).multiply(_q1);
        bn[11 + 3 * i].quaternion.copy(_qi.copy(_q1).invert()).multiply(_q2);
        bn[12 + 3 * i].rotation.set(P[s + 'hx'], sx * P[s + 'hy'], sx * P[s + 'hz']);
        var hm = M.hands[i]; if (hm.morphTargetInfluences) hm.morphTargetInfluences[0] = clamp(P[s + 'c'], 0, 1);
      }
      M.rig.position.y = P.ry * D.h; M.rig.rotation.y = A.yaw;
    }

    function update(st, dt) {
      dt = dt > 0 ? Math.min(dt, 0.05) : 1 / 60;
      A.time += dt;
      var grounded = st.grounded !== false, dn = st.dance && st.dance.kind ? st.dance : null, first = !A.init;
      A.speed = first ? (st.speed || 0) : damp(A.speed, st.speed || 0, 14, dt); A.vy = st.vy || 0;
      var key = dn ? dn.kind : (grounded ? 'loco' : 'air'), yaw = 0;
      if (key !== A.key) { if (!first) { mixPose(Pf, Pc, Pc, 0); A.fade = 0; A.fadeT = (dn && dn.kind === 'door') || A.key === 'door' ? 0.28 : (key === 'air' || A.key === 'air' ? 0.14 : 0.2); } A.key = key; }
      if (dn) {
        restPose(Pt, D);
        var el = dn.elapsed != null ? dn.elapsed : 0, t = dn.t != null ? dn.t : null;
        if (dn.kind === 'door') yaw = danceDoor(Pt, t != null ? t * DOOR_T : el, D);
        else if (dn.kind === 'free1') danceRoll(Pt, t != null ? t : frac(el / 1.3), D);
        else if (dn.kind === 'free2') danceVogue(Pt, t != null ? t : frac(el / 1.3), D);
        else if (dn.kind === 'free3') yaw = danceJump(Pt, t != null ? t : frac(el / 1.3), D);
        else danceGroove(Pt, t != null ? t : frac(el / 2), D);
        var br = Math.sin(A.time * 1.7); Pt.s2x += -0.015 * br;
      } else {
        loco(Pt, dt);
        if (!grounded) { restPose(Pa, D); airPose(Pa); mixPose(Pt, Pt, Pa, 1); }
      }
      // aterrizaje: la cadera baja y vuelve (resorte)
      if (A.wasAir && grounded && !first) A.sqV = -clamp(-A.vyPrev * 0.16, 0.25, 1.1);
      A.wasAir = !grounded; if (!grounded) A.vyPrev = A.vy;
      A.sqV += (-140 * A.sq - 15 * A.sqV) * dt; A.sq += A.sqV * dt;
      if (A.fade < 1) { A.fade = Math.min(1, A.fade + dt / (A.fadeT || 0.2)); mixPose(Pc, Pf, Pt, eio(A.fade)); } else mixPose(Pc, Pt, Pt, 0);
      var hy0 = Pc.hy; Pc.hy += A.sq; if (A.sq < 0) { Pc.lko += -A.sq * 2; Pc.rko += -A.sq * 2; }
      A.yaw = yaw > TAU - 1e-4 ? 0 : yaw;
      apply(Pc); Pc.hy = hy0;
      // cola (gatúbela), pelo y cara
      var hv = first ? 0 : (hy0 + Pc.ry - A.hyPrev) / dt; A.hyPrev = hy0 + Pc.ry;
      var tt = clamp(-0.1 * A.speed - hv * 0.25, -0.9, 0.7); A.tailV += (60 * (tt - A.tailX) - 9 * A.tailV) * dt; A.tailX += A.tailV * dt;
      bn[16].rotation.set(A.tailX + 0.12 * Math.sin(A.time * 1.3), 0, 0.3 * Pc.tail + 0.16 * Math.sin(A.time * 2.1));
      for (var i = 0; i < M.sway.length; i++) {
        var s = M.sway[i], q = swayS[i], kk = 70 * s.k, cc = 2 * 0.22 * Math.sqrt(kk), tx = clamp(-A.speed * 0.07 - hv * 0.3 - Pc.nx * 0.5 - Pc.s2x * 0.5, -1.2, 1.2), tz = clamp(-(Pc.nz + Pc.s2z + Pc.hrz) * 0.8, -1, 1);
        q.vx += (kk * (tx - q.x) - cc * q.vx) * dt; q.x += q.vx * dt; q.vz += (kk * (tz - q.z) - cc * q.vz) * dt; q.z += q.vz * dt;
        if (first) { q.x = tx; q.z = tz; q.vx = q.vz = 0; }
        var lm = s.lim; s.o.rotation.set(lm ? clamp(q.x, -lm, lm * 0.45) : (s.fwdOnly ? clamp(q.x, -0.9, 0.03) : clamp(q.x, -1.3, 1.3)), 0, lm ? clamp(q.z, -lm, lm) : clamp(q.z, -1.1, 1.1));
      }
      var f = M.face;
      if (f && f.morphTargetInfluences) {
        A.blinkT -= dt; if (A.blinkT <= 0) { A.blinkT = 1.6 + A.rnd() * 3.4; A.blinkP = 0.15; }
        var bl = 0; if (A.blinkP > 0) { A.blinkP -= dt; bl = Math.sin(PI * clamp(1 - A.blinkP / 0.15, 0, 1)); }
        var kf = first ? 1 : 1 - Math.exp(-12 * dt);
        FXf.up += (Pc.brow - FXf.up) * kf; FXf.open += (Pc.open - FXf.open) * kf; FXf.smile += (Pc.smile - FXf.smile) * kf;
        var m = f.morphTargetInfluences; m[0] = bl; m[1] = clamp(FXf.up, 0, 1); m[2] = 0; m[3] = clamp(FXf.open, 0, 1); m[4] = clamp(FXf.smile, 0, 1);
      }
      A.init = true;
    }
    return { update: update, state: A, pose: Pc };
  }

  /* ───────────────────────── API ───────────────────────── */
  function disposeModel(M) {
    M.rig.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
    if (M.mesh.skeleton) M.mesh.skeleton.dispose();
  }
  function create(scene, o) {
    o = o || {};
    var M = buildCharacter(o.character), root = new T.Group(); root.name = 'rider';
    M.rig.scale.setScalar(M.D.h); root.add(M.rig);
    var blob = o.blob === false || !scene ? null : makeBlob(scene), anim = makeAnimator(M), gone = false;
    if (scene) scene.add(root);
    var rider = {
      root: root, character: M.ch, height: (M.D.HY + M.D.nkY + 0.27) * M.D.h, model: M,
      update: function (st, dt) {
        if (gone || !st) return;
        root.position.set(st.x || 0, st.y || 0, st.z || 0); root.rotation.y = st.heading || 0;
        anim.update(st, dt);
        if (blob) {
          var air = st.grounded === false ? 1 : 0, hop = anim.pose.ry;
          blob.position.set(root.position.x, root.position.y + 0.012 - (air ? 0 : 0), root.position.z); blob.rotation.y = root.rotation.y;
          blob.scale.set(0.95 - 0.3 * hop, 1, 0.75 - 0.25 * hop); blob.material.opacity = (0.7 - 0.5 * hop) * (air ? 0.45 : 1);
        }
      },
      dispose: function () {
        if (gone) return; gone = true;
        if (root.parent) root.parent.remove(root);
        if (blob) { if (blob.parent) blob.parent.remove(blob); blob.geometry.dispose(); blob.material.dispose(); }
        disposeModel(M);
      }
    };
    return rider;
  }

  // escenario propio (render aparte del juego): luces de neón, entorno para los brillos y piso con halo
  function makeStage(canvas, opt) {
    opt = opt || {};
    var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!opt.keep, powerPreference: 'low-power' });
    if ('outputColorSpace' in renderer && T.SRGBColorSpace !== undefined) renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15; renderer.setClearColor(0x000000, 0);
    var scene = new T.Scene(), camera = new T.PerspectiveCamera(opt.fov || 26, 1, 0.1, 40);
    scene.add(new T.HemisphereLight('#fff0ea', '#2a1018', 1.25));
    var key = new T.DirectionalLight('#fff4f0', 2.3); key.position.set(1.6, 3.2, 3.4); scene.add(key);
    if (opt.shadows !== false) {             // sombra de contacto real (suave) para que el personaje "pise" el piso
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
      key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
      var sc = key.shadow.camera; sc.left = -1.2; sc.right = 1.2; sc.top = 2.4; sc.bottom = -0.4; sc.near = 0.5; sc.far = 9; sc.updateProjectionMatrix();
      var sf = new T.Mesh(new T.PlaneGeometry(6, 6), new T.ShadowMaterial({ opacity: 0.45 })); sf.rotation.x = -PI / 2; sf.receiveShadow = true; scene.add(sf);
    }
    var r1 = new T.DirectionalLight('#ff2a3c', 3.0); r1.position.set(-3, 2.2, -2.6); scene.add(r1);
    var r2 = new T.DirectionalLight('#ff8a2a', 2.6); r2.position.set(3, 1.6, -2.8); scene.add(r2);
    var fill = new T.DirectionalLight('#ffe2d0', 0.7); fill.position.set(-2.5, 0.6, 2.5); scene.add(fill);
    var envRT = null;
    try {
      var es = new T.Scene(), eg = new T.SphereGeometry(8, 24, 16), ec = [], ep = eg.attributes.position, i, c = new T.Color(), c1 = new T.Color('#140608'), c2 = new T.Color('#ff3a48'), c3 = new T.Color('#ff9a3a'), c4 = new T.Color('#fff6f0');
      for (i = 0; i < ep.count; i++) {
        var x = ep.getX(i) / 8, y = ep.getY(i) / 8, z = ep.getZ(i) / 8;
        c.copy(c1).lerp(c2, 0.9 * Math.exp(-((x + 0.7) * (x + 0.7) + (y - 0.3) * (y - 0.3)) / 0.12)).lerp(c3, 0.9 * Math.exp(-((x - 0.7) * (x - 0.7) + (y - 0.1) * (y - 0.1)) / 0.12)).lerp(c4, Math.exp(-((z - 0.75) * (z - 0.75) + (y - 0.55) * (y - 0.55)) / 0.07));
        ec.push(c.r * 2.2, c.g * 2.2, c.b * 2.2);
      }
      eg.setAttribute('color', new T.Float32BufferAttribute(ec, 3));
      es.add(new T.Mesh(eg, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
      var pm = new T.PMREMGenerator(renderer); envRT = pm.fromScene(es, 0.04); scene.environment = envRT.texture; pm.dispose(); eg.dispose();
    } catch (e) { /* sin PMREM: quedan las luces */ }
    var floor = null;
    if (opt.floor !== false) {
      var fc = document.createElement('canvas'); fc.width = fc.height = 128; var g = fc.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,58,40,0.55)'); gr.addColorStop(0.45, 'rgba(200,16,46,0.28)'); gr.addColorStop(1, 'rgba(120,10,30,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      var ft = new T.CanvasTexture(fc); if ('colorSpace' in ft) ft.colorSpace = T.SRGBColorSpace;
      floor = new T.Mesh(new T.CircleGeometry(1.25, 40), new T.MeshBasicMaterial({ map: ft, transparent: true, depthWrite: false })); floor.rotation.x = -PI / 2; floor.position.y = 0.002; scene.add(floor);
    }
    function frame(h, aspect) {          // encuadra un personaje de alto h (m)
      camera.aspect = aspect; var vf = camera.fov * PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * aspect), need = Math.max((h * 1.2) / (2 * Math.tan(vf / 2)), 1.5 / (2 * Math.tan(hf / 2)));
      camera.position.set(0, h * 0.56, need); camera.lookAt(0, h * 0.5, 0); camera.updateProjectionMatrix();
    }
    return { renderer: renderer, scene: scene, camera: camera, frame: frame, dispose: function () { if (envRT) envRT.dispose(); if (floor) { floor.geometry.dispose(); floor.material.map.dispose(); floor.material.dispose(); } renderer.dispose(); if (renderer.forceContextLoss) try { renderer.forceContextLoss(); } catch (e) { /* */ } } };
  }

  // personaje bailando suave y girando en un canvas propio (pantalla de selección)
  function preview(container, character, opt) {
    opt = opt || {};
    var canvas = document.createElement('canvas'); canvas.style.cssText = 'display:block;width:100%;height:100%';
    container.appendChild(canvas);
    var stage = makeStage(canvas, opt), rider = create(stage.scene, { character: character, blob: false }), dead = false, raf = 0, last = 0, t = 0, W = 0, H = 0;
    function castAll() { if (rider && rider.root) rider.root.traverse(function (o) { if (o.isMesh) o.castShadow = true; }); }
    castAll();
    var st = { x: 0, y: 0, z: 0, heading: 0.35, speed: 0, vy: 0, grounded: true, dance: { kind: opt.dance || 'groove', t: 0, elapsed: 0 } };
    function size() {
      var w = Math.max(1, container.clientWidth | 0), h = Math.max(1, container.clientHeight | 0); if (w === W && h === H) return;
      W = w; H = h; stage.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2)); stage.renderer.setSize(w, h, false); stage.frame(rider.height, w / h);
    }
    function tick(now) {
      if (dead) return; raf = global.requestAnimationFrame(tick);
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now; t += dt;
      size();
      st.heading = 0.35 + (opt.spin === false ? 0 : t * 0.55); st.dance.elapsed = t; st.dance.t = st.dance.kind === 'groove' ? frac(t / 2) : (st.dance.kind === 'door' ? frac(t / DOOR_T) : frac(t / 1.3));
      rider.update(st, dt); stage.renderer.render(stage.scene, stage.camera);
    }
    var ro = null; try { if (global.ResizeObserver) { ro = new global.ResizeObserver(size); ro.observe(container); } } catch (e) { /* */ }
    raf = global.requestAnimationFrame(tick);
    return {
      canvas: canvas,
      set: function (ch) { if (dead) return; rider.dispose(); rider = create(stage.scene, { character: ch, blob: false }); castAll(); W = 0; size(); },
      setDance: function (kind) { st.dance.kind = kind || 'groove'; },
      dispose: function () { if (dead) return; dead = true; global.cancelAnimationFrame(raf); if (ro) ro.disconnect(); rider.dispose(); stage.dispose(); if (canvas.parentNode) canvas.parentNode.removeChild(canvas); }
    };
  }

  // foto fija de un personaje (tarjetas de estilo): devuelve un <canvas> 2D
  var SNAP = null;
  function snapshot(character, opt) {
    opt = opt || {};
    var w = opt.width || 240, h = opt.height || 360, out = document.createElement('canvas'); out.width = w; out.height = h;
    try {
      if (!SNAP) { var c = document.createElement('canvas'); SNAP = makeStage(c, { keep: true }); SNAP.canvas = c; }
      SNAP.renderer.setPixelRatio(1); SNAP.renderer.setSize(w, h, false);
      var rider = create(SNAP.scene, { character: character, blob: false }); SNAP.frame(rider.height, w / h);
      var st = { x: 0, y: 0, z: 0, heading: opt.heading == null ? 0.3 : opt.heading, speed: 0, vy: 0, grounded: true, dance: opt.dance ? { kind: opt.dance, t: opt.t == null ? 0.3 : opt.t, elapsed: 0 } : null };
      rider.update(st, 1 / 60); if (!opt.dance) for (var i = 0; i < 90; i++) rider.update(st, 1 / 30);
      SNAP.renderer.render(SNAP.scene, SNAP.camera);
      out.getContext('2d').drawImage(SNAP.canvas, 0, 0, w, h);
      rider.dispose();
    } catch (e) { if (global.console) console.warn('[VS_Riders] snapshot', e); }
    return out;
  }

  var API = {
    create: create, preview: preview, snapshot: snapshot, randomCharacter: randomCharacter, normalize: normCharacter,
    BODIES: ['curvy', 'slim', 'athletic', 'broad'], STYLES: ['fetish', 'sado', 'gatubela', 'raso', 'harness', 'drag'], STYLE_INFO: STYLES,
    SKINS: SKIN_TONES, HAIR_STYLES: HAIR_STYLES, HAIR_COLORS: HAIR_COLORS, ACCENTS: ACCENTS,
    rim: function (color, k) { if (color) RIM.value.set(color); if (k != null) { RIMK.value = k; RIMHD.value = k * 0.6; } },
    fill: function (k) { FILL.value = k; },   // luz propia del personaje (0..0.5) para que se lea de noche
    focus: { x: 0, y: 0, z: 0, ox: 0, oy: 0, oz: 0 }, _stage: makeStage,
    version: '4.0-efx'
  };
  RIM.value.set('#ffb49a'); RIMK.value = 0.5;
  global.VS_Riders = API;
})(typeof window !== 'undefined' ? window : globalThis);
