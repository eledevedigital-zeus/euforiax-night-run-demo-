/* VS_UI — pantallas, formulario, HUD, controles táctiles y popups de EFX Night Run (EuforiaX).
   Flujo: age (¿Sos mayor de 18?) → lead (datos) → rider (personaje) → brief (cómo se juega) → play → end. */
(function () {
  'use strict';

  var C = window.VS_CONFIG, I = window.VS_I18N, L = window.VS_Leads;
  var ui = null, cbs = {}, cur = '', initialized = false;
  var MENUS = ['age', 'lead', 'rider', 'brief', 'pause', 'end'];
  var secs = {};
  var hud = {};
  var isTouch = false;
  var copyTimer = null;
  var cache = {};

  var DEFAULT_HAIR = { style: 'short', color: '#2b1d14' };
  var HAIR_COLORS = ['#15100c', '#2b1d14', '#7a4a26', '#d9b45a', '#e0102a'];

  var S = {
    lang: 'es',
    lead: null,
    form: { name: '', email: '', age: '', consent: false, optin: false },
    errs: {},
    saving: false,
    editing: false,
    character: null,
    levelId: C.levelId || 'efx-night',
    runId: null,
    runPromise: null,
    end: null,
    lastScore: 0
  };

  /* ---------- utilidades ---------- */
  function t(key, vars) { return I.get(S.lang, key, vars); }
  function h(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function loc(obj) { return obj && typeof obj === 'object' ? (obj[S.lang] || obj.es || obj.en || '') : (obj || ''); }
  function $(sel, root) { return (root || ui).querySelector(sel); }
  function safe(fn) { try { return fn(); } catch (e) { return undefined; } }
  function fmt(n) { return Math.round(n).toLocaleString(S.lang === 'es' ? 'es-AR' : 'en-US'); }
  function money(n) { return '$' + Math.round(n).toLocaleString('es-AR'); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function store(k) { return safe(function () { return window.localStorage.getItem(k); }); }
  function storeSet(k, v) { safe(function () { window.localStorage.setItem(k, v); }); }

  /* celular acostado (alto <= 520): joystick a la izquierda, BAILAR/SALTAR a la derecha */
  var LAND_Q = '(orientation: landscape) and (max-height: 520px)';
  function isLand() { return safe(function () { return window.matchMedia(LAND_Q).matches; }) === true; }
  /* textos con respaldo: la clave de i18n manda si existe */
  var FALLBACK = {
    es: {
      'brief.touch.land': 'Deslizá el dedo a la izquierda para moverte. A la derecha: SALTAR y BAILAR 1, 2 y 3.',
      'tut.1.p.touch.land': 'Deslizá el dedo en la parte izquierda de la pantalla.'
    },
    en: {
      'brief.touch.land': 'Slide your thumb on the left to move. On the right: JUMP and DANCE 1, 2 and 3.',
      'tut.1.p.touch.land': 'Slide your thumb on the left side of the screen.'
    }
  };
  function tx(key) {
    var v = t(key);
    if (v && v !== key) return v;
    return (FALLBACK[S.lang] || FALLBACK.es)[key] || (FALLBACK.es)[key] || key;
  }
  function touchHelp() { return isTouch ? (isLand() ? tx('brief.touch.land') : t('brief.touch')) : t('brief.kb'); }

  function storedLang() {
    var l = store('efxnightrun.lang');
    if (l === 'es' || l === 'en') return l;
    return C.defaultLang || 'es';
  }
  function setLang(l) {
    S.lang = l === 'en' ? 'en' : 'es';
    I.lang = S.lang;
    storeSet('efxnightrun.lang', S.lang);
    safe(function () { document.documentElement.lang = S.lang; });
  }

  /* verificación de edad: vale para la sesión del navegador */
  function ageOk() { return safe(function () { return window.sessionStorage.getItem('efx.age18') === '1'; }) === true || memAge === true; }
  function ageBlocked() { return safe(function () { return window.sessionStorage.getItem('efx.under') === '1'; }) === true || memAge === false; }
  var memAge = null;
  function ageSet(ok) {
    memAge = ok;
    safe(function () {
      if (ok) { window.sessionStorage.setItem('efx.age18', '1'); window.sessionStorage.removeItem('efx.under'); }
      else { window.sessionStorage.setItem('efx.under', '1'); window.sessionStorage.removeItem('efx.age18'); }
    });
  }
  function ageClearBlock() { memAge = null; safe(function () { window.sessionStorage.removeItem('efx.under'); }); }

  /* ---------- personaje ---------- */
  function defaultChar() {
    return { body: 'curvy', skin: 2, style: 'fetish', accent: '#e0102a', hair: { style: DEFAULT_HAIR.style, color: DEFAULT_HAIR.color } };
  }
  function normChar(c) {
    var d = defaultChar(); c = c || {};
    var body = C.bodies.some(function (b) { return b.id === c.body; }) ? c.body : d.body;
    var style = C.styles.some(function (s) { return s.id === c.style; }) ? c.style : d.style;
    var skin = typeof c.skin === 'number' ? clamp(Math.round(c.skin), 0, C.skins.length - 1) : d.skin;
    var accent = typeof c.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.accent) ? c.accent.toLowerCase() : d.accent;
    var hair = c.hair && typeof c.hair === 'object' ? { style: c.hair.style || d.hair.style, color: c.hair.color || d.hair.color } : d.hair;
    return { body: body, skin: skin, style: style, accent: accent, hair: hair };
  }
  function ensureChar() {
    if (!S.character) {
      var saved = store('efxnightrun.char');
      var parsed = saved ? safe(function () { return JSON.parse(saved); }) : null;
      S.character = normChar(parsed || defaultChar());
    }
    return S.character;
  }
  function saveChar() { storeSet('efxnightrun.char', JSON.stringify(S.character)); }
  function charCopy() { var c = ensureChar(); return { body: c.body, skin: c.skin, style: c.style, accent: c.accent, hair: { style: c.hair.style, color: c.hair.color } }; }

  function randomChar() {
    var R = window.VS_Riders;
    var base = null;
    if (R && typeof R.randomCharacter === 'function') base = safe(function () { return R.randomCharacter(Math.floor(Math.random() * 4294967295) + 1); });
    var pick = function (a) { return a[Math.floor(Math.random() * a.length)]; };
    var c = {
      body: pick(C.bodies).id, skin: Math.floor(Math.random() * C.skins.length), style: pick(C.styles).id,
      accent: pick(C.accents).id, hair: { style: DEFAULT_HAIR.style, color: pick(HAIR_COLORS) }
    };
    if (base && typeof base === 'object' && base.hair && base.hair.style) c.hair.style = base.hair.style;
    S.character = normChar(c);
    saveChar();
  }

  /* lo que recibe onPlay: {lang, lead, levelId:'efx-night', character:{body,skin,style,accent,hair}} */
  function selection() {
    var c = ensureChar();
    return {
      lang: S.lang,
      lead: S.lead,
      levelId: S.levelId,
      character: { body: c.body, skin: c.skin, style: c.style, accent: c.accent, hair: { style: c.hair.style, color: c.hair.color } }
    };
  }

  /* servidor: la pasada se abre al apretar «¡A jugar!» y se cierra en showEnd */
  function startRun() {
    var API = window.VS_API;
    S.runId = null;
    if (API && typeof API.runStart === 'function') {
      var c = ensureChar();
      S.runPromise = Promise.resolve(API.runStart({ email: S.lead && S.lead.email, levelId: S.levelId, character: { body: c.body, skin: c.skin, style: c.style, accent: c.accent } }))
        .then(function (r) { S.runId = (r && r.runId) || null; return r; }, function () { return null; });
    } else S.runPromise = Promise.resolve(null);
  }

  /* ---------- marca ---------- */
  function wordmark(cls) { return '<span class="wm ' + (cls || '') + '"><img class="wm-img" src="assets/brand/logo-euforiax.png" alt="EuforiaX" decoding="async"></span>'; }
  function brandBar() { return '<div class="brandbar">' + wordmark() + '<span class="brand-by">' + h(t('app.title')) + '</span></div>'; }
  function extLead() { return C.leadMode === 'external'; }
  function registered() {
    var p = safe(function () { return new URLSearchParams(window.location.search).get(C.registerParam || 'via'); });
    if (p && p === (C.registerValue || 'efx')) storeSet('efx.registered', '1');
    return store('efx.registered') === '1';
  }
  function registerHtml() {
    return '<div class="card narrow center">' + brandBar() + '<h1 class="h1">' + h(t('reg.title')) + '</h1><p class="lead">' + h(t('reg.text')) + '</p>' +
      '<a class="btn primary" href="' + h(C.registerUrl) + '">' + h(t('reg.btn')) + '</a>' +
      '<button type="button" class="btn ghost" data-act="regDone">' + h(t('reg.done')) + '</button>' +
      '<p class="note">' + h(t('reg.note')) + '</p></div>';
  }
  function backBtn(to) { return '<button type="button" class="btn ghost small back" data-act="back" data-to="' + to + '">← ' + h(t('nav.back')) + '</button>'; }

  /* ---------- íconos de categoría (placeholders de producto) ---------- */
  var CAT_ICONS = {
    'lenceria-bdsm': '<circle cx="24" cy="12" r="6"/><path d="M8 20l16 10 16-10M8 34l16-10 16 10M24 30v12"/><circle cx="24" cy="42" r="2"/>',
    lenceria: '<path d="M8 14c0 12 6 14 10 14s6-4 6-8c0 4 2 8 6 8s10-2 10-14c-6 0-10 2-16 6-6-4-10-6-16-6Z"/><path d="M12 10l4 8M36 10l-4 8"/>',
    disfraces: '<path d="M6 20c4-4 10-6 18-6s14 2 18 6c0 8-4 12-10 12-4 0-6-4-8-4s-4 4-8 4c-6 0-10-4-10-12Z"/><ellipse cx="16" cy="23" rx="4" ry="2.5"/><ellipse cx="32" cy="23" rx="4" ry="2.5"/>',
    juguetes: '<rect x="17" y="6" width="14" height="36" rx="7" transform="rotate(25 24 24)"/><path d="M20 20l8 4"/>',
    lubricantes: '<path d="M18 8h12v6l4 6v20a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3V20l4-6Z"/><path d="M24 26c-3 4-4 6-4 8a4 4 0 0 0 8 0c0-2-1-4-4-8Z"/>',
    juegos: '<rect x="8" y="10" width="20" height="28" rx="3" transform="rotate(-12 18 24)"/><rect x="20" y="10" width="20" height="28" rx="3" transform="rotate(12 30 24)"/><path d="M30 20l2 4-2 4-2-4Z"/>',
    cuidado: '<path d="M18 22h12v20a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2ZM20 22v-8h8v8M24 14V8h8M10 10l-3-3M10 16H5M12 4V1"/>'
  };
  function catIcon(cat) {
    return '<svg class="ico" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (CAT_ICONS[cat] || CAT_ICONS.juguetes) + '</svg>';
  }

  /* ---------- personaje ilustrado (tarjeta de respaldo sin VS_Riders.preview) ---------- */
  var BODY_W = { curvy: [78, 54, 90], slim: [62, 48, 62], athletic: [94, 66, 72], broad: [102, 86, 96] };
  function figureSvg(ch) {
    var sk = C.skins[ch.skin] || C.skins[2], ac = ch.accent || '#e0102a', hc = (ch.hair && ch.hair.color) || '#2b1d14';
    var m = BODY_W[ch.body] || BODY_W.curvy, sh = m[0] / 2, wa = m[1] / 2, hp = m[2] / 2, cx = 100, st = ch.style;
    var torsoPath = 'M' + (cx - sh) + ' 108 Q' + cx + ' 98 ' + (cx + sh) + ' 108 L' + (cx + wa) + ' 154 Q' + (cx + hp + 5) + ' 174 ' + (cx + hp) + ' 198 L' + (cx - hp) + ' 198 Q' + (cx - hp - 5) + ' 174 ' + (cx - wa) + ' 154Z';
    var legW = Math.max(14, hp * 0.82);
    var o = '<svg class="figure" viewBox="0 0 200 320" role="img" aria-label="' + h(t('rider.preview')) + '">';
    o += '<defs><radialGradient id="fg-glow" cx="50%" cy="60%" r="55%"><stop offset="0" stop-color="' + ac + '" stop-opacity=".55"/><stop offset="1" stop-color="' + ac + '" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="fg-sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient></defs>';
    o += '<ellipse cx="100" cy="170" rx="96" ry="150" fill="url(#fg-glow)"/><ellipse cx="100" cy="300" rx="62" ry="9" fill="#000" opacity=".5"/>';
    var legFill = st === 'sado' || st === 'gatubela' ? '#0d0a14' : sk;
    o += '<rect x="' + (cx - hp + 1) + '" y="190" width="' + legW + '" height="96" rx="' + (legW / 2) + '" fill="' + legFill + '"/>' +
      '<rect x="' + (cx + hp - legW - 1) + '" y="190" width="' + legW + '" height="96" rx="' + (legW / 2) + '" fill="' + legFill + '"/>';
    var boot = st === 'drag' ? ac : '#120a1a', bh = st === 'drag' ? 18 : 12;
    o += '<rect x="' + (cx - hp - 3) + '" y="' + (288 - bh + 2) + '" width="' + (legW + 8) + '" height="' + bh + '" rx="5" fill="' + boot + '"/>' +
      '<rect x="' + (cx + hp - legW - 5) + '" y="' + (288 - bh + 2) + '" width="' + (legW + 8) + '" height="' + bh + '" rx="5" fill="' + boot + '"/>';
    var armFill = st === 'drag' ? ac : sk;
    o += '<path d="M' + (cx - sh + 3) + ' 112 Q' + (cx - sh - 12) + ' 150 ' + (cx - sh - 4) + ' 190" stroke="' + armFill + '" stroke-width="13" stroke-linecap="round" fill="none"/>' +
      '<path d="M' + (cx + sh - 3) + ' 112 Q' + (cx + sh + 12) + ' 150 ' + (cx + sh + 4) + ' 190" stroke="' + armFill + '" stroke-width="13" stroke-linecap="round" fill="none"/>';
    if (st === 'drag') o += '<path d="M' + (cx - sh - 4) + ' 190l0 6M' + (cx + sh + 4) + ' 190l0 6" stroke="' + sk + '" stroke-width="12" stroke-linecap="round"/>';
    if (st === 'sado') o += '<circle cx="' + (cx - sh - 4) + '" cy="186" r="7" fill="none" stroke="#c9ced6" stroke-width="3"/><circle cx="' + (cx + sh + 4) + '" cy="186" r="7" fill="none" stroke="#c9ced6" stroke-width="3"/>';
    var torso = { fetish: '#14091d', sado: '#0b0a10', gatubela: '#1b0f33', raso: '#b3122f', harness: sk, drag: ac }[st] || '#14091d';
    o += '<path d="' + torsoPath + '" fill="' + torso + '"/>';
    if (st === 'raso') o += '<path d="M' + (cx - sh + 6) + ' 112 Q' + (cx - 14) + ' 140 ' + (cx - 4) + ' 128 L' + (cx - 4) + ' 112Z M' + (cx + sh - 6) + ' 112 Q' + (cx + 14) + ' 140 ' + (cx + 4) + ' 128 L' + (cx + 4) + ' 112Z" fill="#7d0a1f" opacity=".7"/><path d="M' + (cx - hp) + ' 176q' + (hp / 2) + ' 12 ' + hp + ' 0t' + hp + ' 0" stroke="#ffd1f3" stroke-width="3" fill="none" stroke-dasharray="2 4"/>';
    if (st === 'fetish' || st === 'harness') {
      var hx = 'M' + (cx - sh + 6) + ' 112L' + (cx + wa - 2) + ' 168M' + (cx + sh - 6) + ' 112L' + (cx - wa + 2) + ' 168';
      o += '<path d="' + hx + '" stroke="' + ac + '" stroke-width="5" stroke-linecap="round"/><circle cx="' + cx + '" cy="140" r="6" fill="none" stroke="#c9ced6" stroke-width="3"/>';
      if (st === 'harness') o += '<rect x="' + (cx - hp) + '" y="172" width="' + (2 * hp) + '" height="26" rx="6" fill="#14091d"/><rect x="' + (cx - hp) + '" y="172" width="' + (2 * hp) + '" height="6" rx="3" fill="' + ac + '"/>';
    }
    if (st === 'sado') {
      o += '<path d="M' + (cx - wa - 2) + ' 160h' + (2 * wa + 4) + '" stroke="#c9ced6" stroke-width="6"/>';
      for (var i = 0; i < 7; i++) o += '<circle cx="' + (cx - wa + i * (2 * wa) / 6) + '" cy="160" r="2.4" fill="' + ac + '"/>';
    }
    if (st === 'drag') o += '<path d="M' + (cx - hp) + ' 198 L' + (cx - hp + 6) + ' 150 L' + (cx + hp - 6) + ' 150 L' + (cx + hp) + ' 198Z" fill="' + ac + '"/><g fill="#fff" opacity=".85"><circle cx="86" cy="130" r="2"/><circle cx="116" cy="146" r="2.4"/><circle cx="98" cy="176" r="1.8"/><circle cx="124" cy="120" r="1.6"/></g>';
    o += '<path d="' + torsoPath + '" fill="url(#fg-sheen)"/>';
    o += '<rect x="93" y="84" width="14" height="20" rx="6" fill="' + sk + '"/>';
    if (st === 'fetish') o += '<rect x="90" y="94" width="20" height="6" rx="3" fill="' + ac + '"/>';
    if (st === 'drag') o += '<ellipse cx="100" cy="58" rx="40" ry="46" fill="' + hc + '"/><ellipse cx="100" cy="30" rx="34" ry="20" fill="' + ac + '" opacity=".55"/>';
    if (st === 'gatubela') o += '<path d="M78 52L82 22 98 44ZM122 52L118 22 102 44Z" fill="' + hc + '"/>';
    o += '<circle cx="100" cy="64" r="24" fill="' + sk + '"/>';
    o += '<path d="M76 62 Q78 38 100 38 Q122 38 124 62 Q114 48 100 48 Q86 48 76 62Z" fill="' + hc + '"/>';
    if (st === 'fetish' || st === 'gatubela' || st === 'raso') {
      var mk = st === 'raso' ? '#b3122f' : (st === 'gatubela' ? '#0d0a14' : '#14091d');
      o += '<path d="M76 62 Q100 54 124 62 L122 74 Q112 68 100 72 Q88 68 78 74Z" fill="' + mk + '"/><ellipse cx="90" cy="66" rx="4" ry="2.4" fill="' + ac + '"/><ellipse cx="110" cy="66" rx="4" ry="2.4" fill="' + ac + '"/>';
    } else {
      o += '<circle cx="91" cy="66" r="2.2" fill="#1a0f1f"/><circle cx="109" cy="66" r="2.2" fill="#1a0f1f"/>';
    }
    o += '<path d="M93 77q7 5 14 0" stroke="#7a1d4d" stroke-width="2.2" fill="none" stroke-linecap="round"/>';
    return o + '</svg>';
  }

  var pv = null;
  function mountPreview() {
    var box = $('#pv-host');
    if (!box) return;
    disposePreview();
    var R = window.VS_Riders;
    if (R && typeof R.preview === 'function') {
      pv = safe(function () { return R.preview(box, charCopy()); }) || null;
      if (pv) { box.classList.add('pv-live'); return; }
    }
    box.classList.remove('pv-live');
    box.innerHTML = figureSvg(ensureChar());
  }
  function updatePreview() {
    var box = $('#pv-host');
    if (!box) return;
    if (pv && typeof pv.set === 'function') { safe(function () { pv.set(charCopy()); }); return; }
    box.innerHTML = figureSvg(ensureChar());
  }
  function disposePreview() {
    if (pv && typeof pv.dispose === 'function') safe(function () { pv.dispose(); });
    pv = null;
  }

  /* ---------- fueguitos ---------- */
  var FLAME = '<svg class="flame" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c1 3.4 5 5.6 5 10.3A5.3 5.3 0 0 1 12 18a5.3 5.3 0 0 1-5-5.2c0-2 .9-3.4 2-4.5.1 1.3.7 2.1 1.5 2.5C10 8 10.6 4.6 12 2z" fill="currentColor"/><path d="M12 22c-2.6 0-4.5-1.7-4.5-4 0-1.5.9-2.6 1.8-3.4.2 1 .8 1.6 1.4 1.8-.2-1.2.2-2.4 1.3-3.5.2 1.7 2.5 2.7 2.5 5.1 0 2.1-1.9 4-4.5 4z" fill="#ffb347"/></svg>';

  /* ---------- consejos de cuidado (VS_I18N.tips: sacados del blog de EuforiaX) ---------- */
  var tipSeen = {}, tipLast = -1, tipTimer = null, tipFlip = 0;
  function tipList() { return I.tips(S.lang); }
  /* elige un consejo: i = índice, 'E'|'F'|'X' = del tema de esa letra, nada = cualquiera distinto del último */
  function pickTip(sel) {
    var all = tipList(), n = all.length;
    if (!n) return null;
    if (typeof sel === 'number' && isFinite(sel)) { tipLast = ((Math.floor(sel) % n) + n) % n; return { i: tipLast, tip: all[tipLast] }; }
    var pool = [], i;
    for (i = 0; i < n; i++) if (typeof sel !== 'string' || all[i].th === sel) pool.push(i);
    if (!pool.length) for (i = 0; i < n; i++) pool.push(i);
    var fresh = pool.filter(function (k) { return !tipSeen[k] && k !== tipLast; });
    if (!fresh.length) { pool.forEach(function (k) { delete tipSeen[k]; }); fresh = pool.filter(function (k) { return k !== tipLast; }); if (!fresh.length) fresh = pool; }
    var k = fresh[Math.floor(Math.random() * fresh.length)];
    tipSeen[k] = 1; tipLast = k;
    return { i: k, tip: all[k] };
  }
  function tipBlock(cls, label) {
    var p = pickTip();
    if (!p) return '';
    return '<aside class="tipbox ' + cls + '"><span class="tipk">' + FLAME + h(label) + '</span><p>' + h(p.tip.text) + '</p></aside>';
  }
  function hideTip() {
    clearTimeout(tipTimer); tipTimer = null;
    if (hud['tip']) hud['tip'].classList.remove('show');
  }
  /* tarjeta no bloqueante durante el juego. opts: {bonus:true, ms} */
  function showTip(sel, opts) {
    if (!initialized || !hud['tip']) return;
    opts = opts || {};
    var p = pickTip(sel);
    if (!p) return;
    var el = hud['tip'];
    el.querySelector('.tip-text').textContent = p.tip.text;
    el.querySelector('.tip-bonus').hidden = !opts.bonus;
    el.querySelector('.tip-k').textContent = t('tip.title') + (typeof sel === 'string' && /^[EFX]$/.test(sel) ? ' · ' + sel : '');
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    dismissTut();
    clearTimeout(tipTimer);
    tipTimer = setTimeout(hideTip, opts.ms || 6000);
  }

  /* ---------- tutorial de 3 pasos (primera vez) ---------- */
  var tutTimer = null;
  function tutSeen() { return store('efx.tutorial') === '1'; }
  function dismissTut(remember) {
    clearTimeout(tutTimer); tutTimer = null;
    if (hud['tut'] && !hud['tut'].hidden) { hud['tut'].hidden = true; storeSet('efx.tutorial', '1'); }
  }
  function tutHtml() {
    var step = function (n, ti, pi) { return '<li><i>' + n + '</i><div><b>' + h(tx(ti)) + '</b><span>' + h(tx(pi)) + '</span></div></li>'; };
    return '<div class="tut-card"><div class="tut-head"><b>' + FLAME + h(t('tut.title')) + '</b></div><ol>' +
      step(1, 'tut.1.t', isTouch ? (isLand() ? 'tut.1.p.touch.land' : 'tut.1.p.touch') : 'tut.1.p.kb') + step(2, 'tut.2.t', 'tut.2.p') + step(3, 'tut.3.t', isTouch ? 'tut.3.p.touch' : 'tut.3.p.kb') +
      '</ol><button type="button" class="btn primary small" data-act="tutOk">' + h(t('tut.ok')) + '</button></div>';
  }
  function showTut() {
    if (!hud['tut'] || tutSeen()) return;
    hud['tut'].innerHTML = tutHtml();
    hud['tut'].hidden = false;
    clearTimeout(tutTimer);
    tutTimer = setTimeout(dismissTut, 14000);
  }

  /* ---------- pantallas ---------- */
  function screenHtml(name) {
    switch (name) {
      case 'age': return ageHtml();
      case 'lead': return leadHtml();
      case 'rider': return riderHtml();
      case 'brief': return briefHtml();
      case 'pause': return pauseHtml();
      case 'end': return endHtml();
    }
    return '';
  }

  function ageHtml() {
    if (ageBlocked()) {
      return '<div class="card gate"><div class="gate-l"><div class="gate-badge lock" aria-hidden="true">+18</div></div><div class="gate-r">' +
        '<h1 class="h1">' + h(t('age.blockedTitle')) + '</h1><p class="lead">' + h(t('age.blockedText')) + '</p>' +
        '<button type="button" class="btn ghost" data-act="ageReset">' + h(t('age.back')) + '</button></div></div>';
    }
    return '<div class="card gate"><div class="gate-l">' + wordmark('big') + '<p class="tagline">' + h(t('age.tagline')) + '</p>' +
      '<div class="gate-badge" aria-hidden="true">+18</div></div><div class="gate-r">' +
      '<h1 class="h1">' + h(t('age.title')) + '</h1><p class="lead">' + h(t('age.text')) + '</p>' +
      '<div class="gate-btns"><button type="button" class="btn primary" data-act="ageYes">' + h(t('age.yes')) + '</button>' +
      '<button type="button" class="btn ghost" data-act="ageNo">' + h(t('age.no')) + '</button></div>' +
      '<p class="fine">' + h(t('age.fine')) + '</p></div></div>';
  }

  function fieldHtml(id, type, label, ph, extra) {
    var err = S.errs[id];
    return '<label class="fld' + (err ? ' bad' : '') + '" for="f-' + id + '"><span>' + h(label) + '</span>' +
      '<input id="f-' + id + '" name="' + id + '" type="' + type + '" placeholder="' + h(ph) + '" value="' + h(S.form[id]) + '" ' + (extra || '') + (err ? ' aria-invalid="true" aria-describedby="e-' + id + '"' : '') + '>' +
      '<em class="err" id="e-' + id + '" role="alert">' + (err ? h(err) : '') + '</em></label>';
  }
  function leadHtml() {
    if (extLead()) return registerHtml();
    if (S.lead && !S.editing) {
      var first = String(S.lead.name || '').split(/\s+/)[0] || S.lead.name;
      return '<div class="card narrow">' + brandBar() + '<h1 class="h1">' + h(t('lead.welcomeBack', { name: first })) + '</h1><p class="lead">' + h(t('lead.welcomeSub')) + '</p>' +
        '<button type="button" class="btn primary" data-act="leadContinue">' + h(t('lead.continueAs', { name: first })) + '</button>' +
        '<button type="button" class="btn ghost" data-act="notYou">' + h(t('lead.notYou')) + '</button></div>';
    }
    var f = S.form;
    return '<div class="card narrow">' + brandBar() + '<h1 class="h1">' + h(t('lead.title')) + '</h1><p class="lead">' + h(t('lead.intro')) + '</p>' +
      '<form id="lead-form" novalidate autocomplete="on">' +
      fieldHtml('name', 'text', t('lead.name'), t('lead.name.ph'), 'autocomplete="name" maxlength="80"') +
      fieldHtml('email', 'email', t('lead.email'), t('lead.email.ph'), 'autocomplete="email" inputmode="email" maxlength="254"') +
      fieldHtml('age', 'text', t('lead.age'), t('lead.age.ph'), 'inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off"') +
      '<label class="chk' + (S.errs.consent ? ' bad' : '') + '"><input type="checkbox" id="f-consent" name="consent"' + (f.consent ? ' checked' : '') + '><i aria-hidden="true"></i><span>' +
      t('lead.consent', { terms: '<a href="' + h(C.termsUrl) + '" target="_blank" rel="noopener">' + h(t('lead.terms')) + '</a>', privacy: '<a href="' + h(C.privacyUrl) + '" target="_blank" rel="noopener">' + h(t('lead.privacy')) + '</a>' }) +
      '</span></label><em class="err" id="e-consent" role="alert">' + (S.errs.consent ? h(S.errs.consent) : '') + '</em>' +
      '<p class="note">' + h(t('lead.dataNote')) + '</p>' +
      (S.errs.form ? '<p class="err form-err" role="alert">' + h(S.errs.form) + '</p>' : '') +
      '<button type="submit" class="btn primary" id="lead-go"' + (S.saving ? ' disabled' : '') + '>' + h(S.saving ? t('lead.saving') : t('lead.submit')) + '</button></form></div>';
  }

  function bodyIcon(id) {
    var m = BODY_W[id] || BODY_W.curvy, sh = m[0] / 3.2, wa = m[1] / 3.2, hp = m[2] / 3.2, cx = 24;
    return '<svg viewBox="0 0 48 64" aria-hidden="true"><circle cx="24" cy="9" r="6" fill="currentColor"/><path d="M' + (cx - sh) + ' 20 Q24 16 ' + (cx + sh) + ' 20 L' + (cx + wa) + ' 36 Q' + (cx + hp + 1) + ' 42 ' + (cx + hp) + ' 48 L' + (cx - hp) + ' 48 Q' + (cx - hp - 1) + ' 42 ' + (cx - wa) + ' 36Z" fill="currentColor"/><rect x="' + (cx - hp + 1) + '" y="46" width="' + (hp - 1.5) + '" height="16" rx="3" fill="currentColor"/><rect x="' + (cx + 0.5) + '" y="46" width="' + (hp - 1.5) + '" height="16" rx="3" fill="currentColor"/></svg>';
  }
  function riderHtml() {
    var c = ensureChar();
    var bodies = C.bodies.map(function (b) {
      return '<button type="button" class="opt body' + (c.body === b.id ? ' on' : '') + '" data-act="body" data-v="' + b.id + '" aria-pressed="' + (c.body === b.id) + '"><i class="bi">' + bodyIcon(b.id) + '</i><span class="bn">' + h(loc(b.name)) + '</span>' + (b.hint ? '<small class="bh">' + h(loc(b.hint)) + '</small>' : '') + '</button>';
    }).join('');
    var skins = C.skins.map(function (col, i) {
      return '<button type="button" class="sw' + (c.skin === i ? ' on' : '') + '" data-act="skin" data-v="' + i + '" style="--c:' + col + '" aria-pressed="' + (c.skin === i) + '" aria-label="' + h(t('rider.skinN', { n: i + 1, total: C.skins.length })) + '"></button>';
    }).join('');
    var styles = C.styles.map(function (s) {
      return '<button type="button" class="opt style' + (c.style === s.id ? ' on' : '') + '" data-act="style" data-v="' + s.id + '" aria-pressed="' + (c.style === s.id) + '"><b>' + h(loc(s.name)) + '</b><small>' + h(loc(s.tag)) + '</small></button>';
    }).join('');
    var accents = C.accents.map(function (a) {
      return '<button type="button" class="sw' + (c.accent === a.id ? ' on' : '') + '" data-act="accent" data-v="' + a.id + '" style="--c:' + a.id + '" aria-pressed="' + (c.accent === a.id) + '" aria-label="' + h(loc(a.name)) + '"></button>';
    }).join('');
    var hairs = HAIR_COLORS.map(function (col) {
      return '<button type="button" class="sw' + (c.hair.color === col ? ' on' : '') + '" data-act="hair" data-v="' + col + '" style="--c:' + col + '" aria-pressed="' + (c.hair.color === col) + '" aria-label="' + h(t('rider.hair') + ' ' + col) + '"></button>';
    }).join('');
    return '<div class="card wide rider">' + backBtn(extLead() ? 'age' : 'lead') + brandBar() +
      '<h1 class="h1 rider-h">' + h(t('rider.title')) + '</h1><p class="lead rider-sub">' + h(t('rider.sub')) + '</p>' +
      '<div class="rider-grid"><div class="pv"><div id="pv-host" class="pv-host" style="--accent:' + h(c.accent) + '"></div>' +
      '<button type="button" class="btn ghost small" data-act="random">' + h(t('rider.random')) + '</button>' +
      '<button type="button" class="btn primary next-pv" data-act="riderNext">' + h(t('rider.next')) + '</button></div>' +
      '<div class="rider-ctl">' +
      '<div class="grp"><h2>' + h(t('rider.body')) + '</h2><div class="opts bodies">' + bodies + '</div></div>' +
      '<div class="grp"><h2>' + h(t('rider.skin')) + '</h2><div class="sws" id="g-skin">' + skins + '</div></div>' +
      '<div class="grp"><h2>' + h(t('rider.style')) + '</h2><div class="opts styles">' + styles + '</div></div>' +
      '<div class="grp two"><div><h2>' + h(t('rider.accent')) + '</h2><div class="sws">' + accents + '</div></div><div><h2>' + h(t('rider.hair')) + '</h2><div class="sws">' + hairs + '</div></div></div>' +
      '<button type="button" class="btn primary next-ctl" data-act="riderNext">' + h(t('rider.next')) + '</button></div></div></div>';
  }
  function syncRiderButtons() {
    var c = ensureChar(), sec = secs.rider;
    if (!sec) return;
    var set = function (act, val) {
      sec.querySelectorAll('[data-act="' + act + '"]').forEach(function (b) {
        var on = String(b.getAttribute('data-v')) === String(val);
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      });
    };
    set('body', c.body); set('skin', c.skin); set('style', c.style); set('accent', c.accent); set('hair', c.hair.color);
    var host = $('#pv-host', sec);
    if (host) host.style.setProperty('--accent', c.accent);
  }

  function briefHtml() {
    var cp = C.coupon;
    var step = function (n, ti, pi) { return '<li><i>' + n + '</i><div><b>' + h(t(ti)) + '</b><span>' + h(t(pi)) + '</span></div></li>'; };
    return '<div class="card narrow brief">' + backBtn('rider') + brandBar() +
      '<h1 class="h1">' + h(t('brief.title')) + '</h1><div class="brief-l">' +
      '<div class="mission"><div class="efx-big" aria-hidden="true"><b>E</b><b>F</b><b>X</b></div><div><h2>' + h(t('brief.mission')) + '</h2><p>' + h(t('brief.missionText')) + '</p></div></div>' +
      '<ol class="steps">' + step(1, 'brief.s1.t', 'brief.s1.p') + step(2, 'brief.s2.t', 'brief.s2.p') + step(3, 'brief.s3.t', 'brief.s3.p') + '</ol></div><div class="brief-r">' +
      '<p class="ctl" data-ctl>' + h(touchHelp()) + '</p>' + tipBlock('brief-tip', t('tip.brief')) +
      '<p class="prize">' + h(t('brief.prize', { discount: cp.discount, site: cp.site })) + '</p>' +
      '<button type="button" class="btn primary big" data-act="start">' + h(t('brief.start')) + '</button></div></div>';
  }

  function volGet() { var v = parseFloat(store('efx.vol')); return isFinite(v) ? clamp(v, 0, 1) : 0.85; }
  function volSet(v) { v = clamp(v, 0, 1); storeSet('efx.vol', String(v)); safe(function () { if (window.VS_Audio && VS_Audio.setVolume) VS_Audio.setVolume('master', v); }); }
  function pauseHtml() {
    return '<div class="card narrow center pz"><div class="pz-l"><div class="gate-badge" aria-hidden="true">II</div><h1 class="h1">' + h(t('pause.title')) + '</h1><p class="lead">' + h(t('pause.note')) + '</p>' +
      '<p class="ctl" data-ctl>' + h(touchHelp()) + '</p></div><div class="pz-r">' +
      '<div class="snd"><button type="button" class="btn ghost snd-btn" data-act="mutePause" aria-pressed="false"><span>' + h(t('pause.sound')) + '</span><b class="snd-state"></b></button>' +
      '<label class="vol"><span>' + h(t('pause.volume')) + '</span><input type="range" id="vol-range" min="0" max="100" step="5" value="' + Math.round(volGet() * 100) + '" aria-label="' + h(t('pause.volume')) + '"></label></div>' +
      '<button type="button" class="btn primary" data-act="resume">' + h(t('pause.resume')) + '</button>' +
      '<button type="button" class="btn ghost" data-act="quit">' + h(t('pause.quit')) + '</button></div></div>';
  }

  /* ---------- pantalla final ---------- */
  function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  /* duración legible: «47 s» o «1 min 5 s» */
  function fmtTimeD(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var m = Math.floor(sec / 60), r = sec % 60;
    return m ? m + ' min ' + r + ' s' : r + ' s';
  }
  function storeLink() { return C.storeUrl + (C.storeUrl.indexOf('?') >= 0 ? '&' : '?') + C.utm; }

  function ticketHtml() {
    var cp = C.coupon;
    return '<section class="ticket" aria-label="' + h(t('end.ticketTop')) + '"><div class="tk-main">' +
      '<div class="tk-top">' + wordmark('sm') + '<span>' + h(t('end.ticketTop')) + '</span></div>' +
      '<div class="tk-off"><b>' + h(cp.discount) + '</b><span>OFF</span></div><div class="tk-in">' + h(t('end.offIn')) + '</div>' +
      '<ul class="tk-rules"><li>' + h(t('end.min', { min: cp.minPurchase })) + '</li><li>' + h(t('end.valid', { date: cp.validUntil, site: cp.site })) + '</li></ul></div>' +
      '<div class="tk-cut" aria-hidden="true"></div>' +
      '<div class="tk-stub"><span class="tk-lbl">' + h(t('end.code')) + '</span><code id="cp-code">' + h(cp.code) + '</code>' +
      '<button type="button" class="btn primary" id="cp-copy" data-act="copy">' + h(t('end.copy')) + '</button><p class="tk-msg" id="cp-msg" role="status"></p>' +
      '<a class="btn ghost" href="' + h(storeLink()) + '" target="_blank" rel="noopener noreferrer">' + h(t('end.go', { site: cp.site })) + '</a></div></section>';
  }

  function productCardHtml(p, first) {
    var promo = p.price > 0 && p.promo != null && p.promo < p.price;
    var fallback = '<div class="ph" aria-hidden="true">' + catIcon(p.cat) + '<small>' + h(t('cat.' + p.cat)) + '</small></div>';
    var media = p.img ? '<img src="' + h(p.img) + '" alt="' + h(p.name) + '" loading="lazy" decoding="async" width="384" height="384">' : fallback;
    var hasPrice = p.price != null && isFinite(p.price) && p.price > 0;
    return '<li class="pcard' + (first ? ' mine' : '') + '" data-id="' + h(p.id) + '"><div class="pmedia">' + media + (first ? '<span class="pbadge">' + h(t('end.yourStyle')) + '</span>' : '') + (promo ? '<span class="pbadge sale">-' + Math.round((1 - p.promo / p.price) * 100) + '%</span>' : '') + '</div>' +
      '<div class="pbody"><h3>' + h(p.name) + '</h3><div class="pprice">' +
      (!hasPrice ? '' : promo ? '<s aria-label="' + h(t('end.oldPrice')) + '">' + money(p.price) + '</s><b>' + money(p.promo) + '</b>' : '<b>' + money(p.price) + '</b>') + '</div>' +
      '<a class="btn primary small" href="' + h(C.productLink(p)) + '" target="_blank" rel="noopener noreferrer">' + h(t('end.shop')) + '</a></div></li>';
  }
  function carouselHtml(styleId) {
    var list = C.productsFor(styleId), st = C.findStyle(styleId), firstId = st && st.productId;
    return '<section class="car" aria-label="' + h(t('end.car')) + '"><div class="car-head"><div><h2>' + h(t('end.car')) + '</h2><p>' + h(t('end.carSub')) + '</p></div>' +
      '<div class="car-arrows"><button type="button" class="car-btn" data-act="caPrev" aria-label="' + h(t('end.carPrev')) + '">‹</button><button type="button" class="car-btn" data-act="caNext" aria-label="' + h(t('end.carNext')) + '">›</button></div></div>' +
      '<ul class="car-list" id="ca-list" tabindex="0">' + list.map(function (p) { return productCardHtml(p, p.id === firstId); }).join('') + '</ul></section>';
  }

  function endHtml() {
    var e = S.end;
    if (!e) return '';
    var cp = C.coupon, win = e.completed && !e.rejected && !e.closed;
    var head = '<header class="end-head ' + (e.completed ? 'win' : 'lose') + '"><span class="kick">' + h(t(e.completed ? 'end.winKicker' : 'end.loseKicker')) + '</span>' +
      '<h1 class="h1">' + h(t(e.completed ? 'end.winTitle' : 'end.loseTitle')) + '</h1>' +
      '<p class="lead">' + h(e.completed ? t('end.winSub', { time: fmtTimeD(e.time) }) : t('end.loseSub')) + '</p>' +
      '<div class="stats"><div><b>' + fmt(e.score) + '</b><span>' + h(t('end.score')) + '</span></div><div><b>' + fmt(e.best) + '</b><span>' + h(t('end.best')) + '</span></div>' +
      (e.completed ? '<div><b>' + fmtTimeD(e.time) + '</b><span>' + h(t('end.time')) + '</span></div>' : '') + '</div></header>';
    var main;
    if (win) main = ticketHtml();
    else {
      var msg = e.rejected ? t('end.rejected') : (e.closed ? t('end.closed') : t('end.retryText'));
      main = '<section class="retry-box"><h2>' + h(e.rejected || e.closed ? t('end.loseTitle') : t('end.retryTitle', { discount: cp.discount })) + '</h2><p>' + h(msg) + '</p>' +
        '<button type="button" class="btn primary big" data-act="retry">' + h(t('end.retry')) + '</button></section>';
    }
    var acts = '<div class="end-acts">' + (win ? '<button type="button" class="btn ghost" data-act="retry">' + h(t('end.retry')) + '</button>' : '') +
      '<button type="button" class="btn ghost" data-act="change">' + h(t('end.change')) + '</button>' +
      '<button type="button" class="btn ghost" data-act="share">' + h(t('end.share')) + '</button></div>';
    return '<div class="end-wrap">' + brandBar() + head + main + acts + tipBlock('end-tip', t('tip.end')) + carouselHtml(e.style) +
      '<p class="legal">' + h(t('end.legal', { min: cp.minPurchase, date: cp.validUntil })) + '</p></div>';
  }

  /* carrusel: flechas (desktop) y swipe nativo con scroll-snap (celular) */
  function caMove(dir) {
    var list = $('#ca-list');
    if (!list) return;
    var card = list.querySelector('.pcard');
    var step = card ? card.getBoundingClientRect().width + 14 : list.clientWidth * 0.8;
    var reduce = safe(function () { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; });
    list.scrollBy({ left: dir * step, behavior: reduce ? 'auto' : 'smooth' });
  }
  function caArrows() {
    var list = $('#ca-list');
    if (!list || !secs.end) return;
    var max = list.scrollWidth - list.clientWidth - 2;
    var prev = secs.end.querySelector('[data-act="caPrev"]'), next = secs.end.querySelector('[data-act="caNext"]');
    if (prev) prev.disabled = list.scrollLeft <= 2;
    if (next) next.disabled = list.scrollLeft >= max;
  }

  function copyCode() {
    var code = C.coupon && C.coupon.code;
    if (!code) return;
    var done = function (ok) {
      var btn = $('#cp-copy'), msg = $('#cp-msg');
      if (btn) btn.textContent = ok ? t('end.copied') : t('end.copy');
      if (msg) msg.textContent = ok ? '' : t('end.copyFail');
      clearTimeout(copyTimer);
      copyTimer = setTimeout(function () { var b = $('#cp-copy'); if (b) b.textContent = t('end.copy'); }, 2200);
    };
    var fallback = function () {
      var ok = false;
      safe(function () {
        var ta = document.createElement('textarea');
        ta.value = code; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, code.length);
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      });
      if (!ok) {
        var el = $('#cp-code');
        if (el && window.getSelection) { var r = document.createRange(); r.selectNodeContents(el); var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
      }
      done(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(function () { done(true); }, fallback);
    else fallback();
  }

  function doShare() {
    var url = safe(function () { return window.location.href.split('#')[0].split('?')[0]; }) || C.storeUrl;
    if (!/^https?:/.test(url)) url = C.storeUrl;
    var text = t('end.shareText', { discount: C.coupon.discount });
    if (navigator.share) {
      navigator.share({ title: t('end.shareTitle'), text: text, url: url }).catch(function () { /* canceló */ });
      return;
    }
    var wa = 'https://wa.me/?text=' + encodeURIComponent(text + ' ' + url);
    var w = safe(function () { return window.open(wa, '_blank', 'noopener,noreferrer'); });
    if (!w) safe(function () { window.location.href = wa; });
  }

  /* ---------- pie legal (pantallas de menú) ---------- */
  function legalFooter() {
    var dev = '<a href="' + h(C.developerUrl) + '" target="_blank" rel="noopener">Eledeve Digital</a>';
    return '<footer class="legal"><p>' + t('legal.line', { dev: dev }) + '</p>' +
      '<p class="legal-links"><a href="' + h(C.termsUrl) + '" target="_blank" rel="noopener">' + h(t('legal.terms')) + '</a><span aria-hidden="true">·</span>' +
      '<a href="' + h(C.privacyUrl) + '" target="_blank" rel="noopener">' + h(t('legal.privacy')) + '</a></p></footer>';
  }

  /* ---------- render ---------- */
  function render(name, keepFocusSel) {
    var sec = secs[name];
    if (!sec) return;
    var scrollTop = sec.scrollTop;
    sec.innerHTML = screenHtml(name) + (name === 'pause' ? '' : legalFooter());
    applyStaticText();
    if (name === 'rider') mountPreview();
    if (name === 'end') caArrows();
    if (keepFocusSel) safe(function () { var el = $(keepFocusSel, sec); if (el && el.focus) el.focus({ preventScroll: true }); });
    sec.scrollTop = scrollTop;
  }

  /* ---------- formulario ---------- */
  function validateField(name) {
    var f = S.form, v;
    delete S.errs[name];
    if (name === 'name') { if (String(f.name).trim().split(/\s+/).filter(Boolean).length < 2) S.errs.name = t('lead.err.name'); }
    else if (name === 'email') { if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(f.email).trim())) S.errs.email = t('lead.err.email'); }
    else if (name === 'age') {
      v = parseInt(f.age, 10);
      if (!isFinite(v) || String(f.age).trim() !== String(v) || v < 1 || v > 120) S.errs.age = t('lead.err.age');
      else if (v < 18) S.errs.age = t('lead.underage');
    }
    else if (name === 'consent') { if (!f.consent) S.errs.consent = t('lead.err.consent'); }
    return !S.errs[name];
  }
  function setErr(name) {
    var el = document.getElementById('e-' + name), inp = document.getElementById('f-' + name);
    if (el) el.textContent = S.errs[name] || '';
    var wrap = inp && inp.closest ? inp.closest('.fld,.chk') : null;
    if (wrap) wrap.classList.toggle('bad', !!S.errs[name]);
    if (inp && name !== 'consent') { if (S.errs[name]) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid'); }
  }
  function submitLead() {
    if (S.saving) return;
    var order = ['name', 'email', 'age', 'consent'], first = null;
    S.errs.form = '';
    order.forEach(function (n) { if (!validateField(n) && !first) first = n; setErr(n); });
    if (first) { safe(function () { document.getElementById('f-' + first).focus(); }); return; }
    S.saving = true; render('lead');
    L.submit({ name: S.form.name, email: S.form.email, age: S.form.age, consent: S.form.consent, marketingOptIn: true, lang: S.lang }).then(function (lead) {
      S.saving = false; S.lead = lead; S.editing = false;
      api.screen('rider');
    }, function (err) {
      S.saving = false;
      var code = err && err.code;
      if (code === 'underage') { ageSet(false); S.form.age = ''; S.errs.age = t('lead.underage'); }
      else if (code === 'name' || code === 'email' || code === 'age' || code === 'consent') S.errs[code] = t('lead.err.' + code);
      else S.errs.form = t('lead.err.generic');
      render('lead');
      if (code === 'underage') api.screen('age');
    });
  }

  /* ---------- clicks ---------- */
  function onClick(e) {
    var b = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!b || !ui.contains(b)) return;
    var act = b.getAttribute('data-act'), v = b.getAttribute('data-v');
    switch (act) {
      case 'toggleLang': setLang(S.lang === 'es' ? 'en' : 'es'); updateLangTog(); if (MENUS.indexOf(cur) >= 0) render(cur); applyStaticText(); break;
      case 'ageYes': ageSet(true); api.screen('lead'); break;
      case 'ageNo': ageSet(false); render('age'); break;
      case 'ageReset': ageClearBlock(); render('age'); break;
      case 'back': api.screen(b.getAttribute('data-to')); break;
      case 'leadContinue': api.screen('rider'); break;
      case 'regDone': storeSet('efx.registered', '1'); api.screen('rider'); break;
      case 'notYou':
        L.forget(); S.lead = null; S.editing = true;
        S.form = { name: '', email: '', age: '', consent: false, optin: false }; S.errs = {};
        render('lead'); break;
      case 'body': ensureChar().body = v; saveChar(); syncRiderButtons(); updatePreview(); break;
      case 'skin': ensureChar().skin = parseInt(v, 10); saveChar(); syncRiderButtons(); updatePreview(); break;
      case 'style': ensureChar().style = v; saveChar(); syncRiderButtons(); updatePreview(); break;
      case 'accent': ensureChar().accent = v; saveChar(); syncRiderButtons(); updatePreview(); break;
      case 'hair': ensureChar().hair.color = v; saveChar(); syncRiderButtons(); updatePreview(); break;
      case 'random': randomChar(); syncRiderButtons(); updatePreview(); break;
      case 'riderNext': saveChar(); api.screen('brief'); break;
      case 'start':
        if (b.disabled) break;
        var sel = selection(); startRun();
        if (cbs.onPlay) cbs.onPlay(sel); break;
      case 'tipClose': hideTip(); break;
      case 'pause': api.screen('pause'); if (cbs.onPause) cbs.onPause(); break;
      case 'resume': api.screen('play'); if (cbs.onResume) cbs.onResume(); break;
      case 'retry': selection(); startRun(); api.screen('play'); if (cbs.onRetry) cbs.onRetry(); break;
      case 'quit': case 'change': api.screen('rider'); if (cbs.onQuit) cbs.onQuit(); break;
      case 'mutePause': safe(function () { if (window.VS_Audio && VS_Audio.toggle) VS_Audio.toggle(); }); updateMute(); break;
      case 'tutOk': dismissTut(); break;
      case 'copy': copyCode(); break;
      case 'share': doShare(); break;
      case 'mute': safe(function () { if (window.VS_Audio && VS_Audio.toggle) VS_Audio.toggle(); }); updateMute(); break;
      case 'caPrev': caMove(-1); break;
      case 'caNext': caMove(1); break;
    }
  }
  function onInput(e) {
    var el = e.target;
    if (el && el.id === 'vol-range') { volSet(el.value / 100); return; }
    if (!el || !el.name || cur !== 'lead') return;
    if (el.name === 'consent') { S.form.consent = el.checked; if (el.checked) { delete S.errs.consent; setErr('consent'); } return; }
    if (el.name === 'age') { var d = el.value.replace(/\D/g, '').slice(0, 3); if (d !== el.value) el.value = d; }
    if (S.form[el.name] === undefined) return;
    S.form[el.name] = el.value;
    if (S.errs[el.name]) { validateField(el.name); setErr(el.name); }
  }
  function onFocusOut(e) {
    var el = e.target;
    if (!el || !el.name || cur !== 'lead' || ['name', 'email', 'age'].indexOf(el.name) < 0) return;
    if (!String(S.form[el.name]).trim()) return;
    validateField(el.name); setErr(el.name);
  }

  /* ---------- HUD ---------- */
  function buildHud() {
    var touchHtml = '<div id="touch" class="touch" hidden>' +
      '<div class="tz" id="t-zone" aria-hidden="true"><div class="joy" id="t-joy"><i id="t-knob"></i></div></div>' +
      '<div class="tleft"><div class="tdance">' +
      [1, 2, 3].map(function (n) { return '<button type="button" class="tbtn td d' + n + '" id="t-t' + n + '" data-tl-n="' + n + '"><small data-t="touch.danceWord"></small><b>' + n + '</b><em>' + ['X', 'C', 'Z'][n - 1] + '</em></button>'; }).join('') +
      '</div><button type="button" class="tbtn jump" id="t-jump"><span class="tl" data-t="touch.jump"></span></button></div></div>';
    var hudHtml = '<div id="hud" class="hud" hidden>' +
      '<div class="hud-top">' +
      '<div class="hud-l"><div class="hud-box"><span class="lbl" data-t="hud.score"></span><b id="h-score">0</b></div><div id="h-combo" class="hud-combo" hidden><b id="h-mult"></b><span id="h-pend"></span></div></div>' +
      '<div class="hud-c"><div class="hud-box big" id="h-timebox"><span class="lbl" data-t="hud.time"></span><b id="h-time">1:00</b></div></div>' +
      '<div class="hud-r"><div class="hud-btns"><button type="button" class="pause-btn mute-btn" data-act="mute" aria-pressed="false"></button>' +
      '<button type="button" class="pause-btn" id="h-pause" data-act="pause" data-tl="hud.pause"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg></button></div></div>' +
      '</div>' +
      '<div class="hud-mid"><div class="slots letters" id="h-letters"><span>E</span><span>F</span><span>X</span></div>' +
      '<div class="next-box" id="h-nextbox" hidden><svg class="compass" id="h-arrow" viewBox="0 0 24 24" role="img" aria-label="" ><path d="M12 2l7 18-7-4-7 4z" fill="currentColor" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg><div class="next-lbl" id="h-next"></div></div><div class="club-tag" id="h-club" hidden data-t="hud.club"></div><div class="live" id="h-live" aria-hidden="true"></div></div>' +
      '<div class="pops" id="h-pops" aria-live="polite"></div>' +
      '<div class="tip" id="h-tip" data-act="tipClose" role="status"><div class="tip-row"><span class="tip-k"></span><span class="tip-bonus" hidden>+100</span></div><p class="tip-text"></p><span class="tip-x" aria-hidden="true">×</span></div>' +
      '<div class="tut" id="h-tut" hidden></div>' +
      '<div class="legend" id="h-legend" hidden aria-hidden="true"><span data-t="legend.move"></span><span data-t="legend.jump"></span><span data-t="legend.dance"></span><span data-t="legend.mute"></span></div>' +
      '</div>';
    return hudHtml + touchHtml + '<div id="flash" class="flash" aria-hidden="true"></div>';
  }
  function cacheHud() {
    ['h-score', 'h-time', 'h-timebox', 'h-combo', 'h-mult', 'h-pend', 'h-letters', 'h-next', 'h-club', 'h-live', 'h-pops', 'hud', 'touch', 'flash',
      'h-nextbox', 'h-arrow', 'tip', 'tut', 't-zone', 't-joy', 't-knob', 't-jump', 't-t1', 't-t2', 't-t3', 'h-pause', 'h-legend'].forEach(function (id) { hud[id] = document.getElementById(id) || document.getElementById('h-' + id); });
  }
  function applyStaticText() {
    ui.querySelectorAll('[data-t]').forEach(function (el) { el.textContent = t(el.getAttribute('data-t')); });
    ui.querySelectorAll('[data-tl]').forEach(function (el) { el.setAttribute('aria-label', t(el.getAttribute('data-tl'))); });
    ui.querySelectorAll('[data-tl-n]').forEach(function (el) { el.setAttribute('aria-label', t('touch.dance', { n: el.getAttribute('data-tl-n') })); });
    cache = {};
    updateMute();
  }

  function hudUpdate(st) {
    if (!initialized || !st) return;
    var score = Math.floor(st.score || 0);
    S.lastScore = score;
    if (cache.score !== score) {
      if (cache.score !== undefined && score > cache.score) { hud['h-score'].classList.remove('bump'); void hud['h-score'].offsetWidth; hud['h-score'].classList.add('bump'); }
      cache.score = score; hud['h-score'].textContent = fmt(score); hud['h-score'].classList.toggle('sm', hud['h-score'].textContent.length > 6);
    }
    var tl = fmtTime(st.timeLeft != null ? st.timeLeft : C.seconds);
    if (cache.time !== tl) {
      cache.time = tl; hud['h-time'].textContent = tl;
      hud['h-timebox'].classList.toggle('urgent', st.timeLeft <= 10);
    }
    var frozen = !!(st.dance && st.dance.kind === 'door');
    if (cache.frozen !== frozen) { cache.frozen = frozen; hud['h-timebox'].classList.toggle('frozen', frozen); hud.touch.classList.toggle('lock', frozen); }
    var cb = st.combo || {};
    var key = (cb.count || 0) + '|' + (cb.multiplier || 1) + '|' + Math.round(cb.pending || 0);
    if (cache.combo !== key) {
      cache.combo = key;
      var on = (cb.count || 0) > 0;
      hud['h-combo'].hidden = !on;
      if (on) { hud['h-mult'].textContent = '×' + (Math.round((cb.multiplier || 1) * 100) / 100); hud['h-pend'].textContent = '+' + fmt(cb.pending || 0); }
    }
    var letters = st.letters || '', nextL = (st.mission && st.mission.next) || '';
    var lkey = letters + '|' + nextL;
    if (cache.letters !== lkey) {
      cache.letters = lkey;
      var sp = hud['h-letters'].children;
      for (var i = 0; i < sp.length; i++) {
        var ch = sp[i].textContent;
        sp[i].classList.toggle('on', letters.indexOf(ch) >= 0);
        sp[i].classList.toggle('next', ch === nextL);
      }
      hud['h-letters'].setAttribute('aria-label', letters ? t('hud.letters', { letters: letters.split('').join(' ') }) : t('hud.lettersNone'));
      cache.nextL = null;
    }
    var tg = st.mission && st.mission.target;
    if (nextL && tg && isFinite(tg.dist)) {
      var dm = Math.max(0, Math.round(tg.dist)), dk = tg.letter + '|' + dm;
      if (cache.dist !== dk) { cache.dist = dk; hud['h-next'].textContent = t('hud.nextDist', { letter: tg.letter || nextL, dist: dm }); }
      if (isFinite(tg.angle) && isFinite(st.heading)) {
        var da = tg.angle - st.heading;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        var deg = Math.round(-da * 180 / Math.PI);
        if (cache.deg !== deg) { cache.deg = deg; hud['h-arrow'].style.transform = 'rotate(' + deg + 'deg)'; }
        hud['h-arrow'].style.display = '';
      } else hud['h-arrow'].style.display = 'none';
      hud['h-nextbox'].hidden = false;
    } else if (nextL) {
      if (cache.dist !== 'n' + nextL) { cache.dist = 'n' + nextL; hud['h-next'].textContent = t('hud.next', { letter: nextL }); }
      hud['h-arrow'].style.display = 'none'; hud['h-nextbox'].hidden = false;
    } else { cache.dist = null; hud['h-nextbox'].hidden = true; }
    var near = !!(st.nearClub && st.nearClub.dist < 12);
    if (cache.near !== near) { cache.near = near; hud['h-club'].hidden = !near; }
  }

  /* Cola de popups: de a uno por vez para que no se pisen. */
  var popQ = [], popBusy = false, popTimer = null;
  function popShow() {
    var box = hud['h-pops'];
    if (!box) return;
    if (!popQ.length) { popBusy = false; return; }
    popBusy = true;
    var it = popQ.shift();
    box.innerHTML = '';
    var d = document.createElement('div');
    d.className = 'pop ' + it.cls;
    d.style.animationDuration = it.dur + 'ms';
    d.innerHTML = '<b>' + h(it.main) + '</b>' + (it.sub ? '<span>' + h(it.sub) + '</span>' : '');
    box.appendChild(d);
    popTimer = setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); popShow(); }, it.dur);
  }
  function pop(cls, main, sub) {
    if (!hud['h-pops']) return;
    var dur = { letter: 1900, efx: 2400, combo: 1000, cheer: 800, time: 1800, next: 1200 }[cls] || 1100;
    var item = { cls: cls, main: main, sub: sub, dur: dur };
    if (cls === 'efx' || cls === 'time' || cls === 'letter') { popQ = [item]; clearTimeout(popTimer); popShow(); return; }
    popQ.push(item);
    while (popQ.length > 3) popQ.shift();
    if (!popBusy) popShow();
  }
  /* puntos flotantes de los pasos de baile (carril aparte, no pisan los popups) */
  function chip(text, cls) {
    var lane = hud['h-live'];
    if (!lane) return;
    var d = document.createElement('div');
    d.className = 'chip ' + (cls || '');
    d.textContent = text;
    lane.appendChild(d);
    while (lane.children.length > 3) lane.removeChild(lane.firstChild);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 900);
  }
  var cheerI = 0, cheerAt = 0;
  function cheerText() {
    var list = I.cheers(S.lang);
    cheerI = (cheerI + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    return list[cheerI];
  }

  function hudEvent(ev) {
    if (!initialized || !ev) return;
    switch (ev.type) {
      case 'pickup': pop('letter', t('ev.letter', { letter: ev.letter || '' }), t('ev.letterSub')); showTip(/^[EFX]$/.test(ev.letter || '') ? ev.letter : undefined, { ms: 6500 }); break;
      case 'storeVisit': showTip(undefined, { bonus: !!ev.first, ms: 6000 }); break;
      case 'letterNext': pop('next', t('ev.nextLetter', { letter: ev.letter || '' })); break;
      case 'efx': pop('efx', t('ev.efx'), t('ev.efxSub')); break;
      case 'danceMove':
        chip('+' + fmt(ev.points || 0) + ((ev.multiplier || 1) > 1 ? ' ×' + (Math.round(ev.multiplier * 100) / 100) : ''), 'dance');
        var now = Date.now();
        if (now - cheerAt > 2600) { cheerAt = now; pop('cheer', cheerText()); }
        break;
      case 'combo': pop('combo', t('ev.combo', { mult: Math.round((ev.multiplier || 1) * 100) / 100 }), ev.points ? '+' + fmt(ev.points) : ''); break;
      case 'timeUp':
        pop('time', t('ev.timeUp'));
        hud.flash.classList.remove('on'); void hud.flash.offsetWidth; hud.flash.classList.add('on');
        break;
    }
  }

  /* ---------- controles táctiles ---------- */
  var touch = { steer: 0, drive: 0, jumpHeld: false, trick1Held: false, trick2Held: false, trick3Held: false };
  var joyId = null, joyOx = 0, joyOy = 0, JOY_R = 56;

  function resetTouch() {
    touch.steer = 0; touch.drive = 0; touch.jumpHeld = false; touch.trick1Held = false; touch.trick2Held = false; touch.trick3Held = false;
    joyId = null;
    if (hud['t-knob']) hud['t-knob'].style.transform = '';
    if (hud['t-joy']) { hud['t-joy'].classList.remove('active'); hud['t-joy'].style.left = ''; hud['t-joy'].style.top = ''; }
    if (hud['t-jump']) hud['t-jump'].classList.remove('on');
    ['t-t1', 't-t2', 't-t3'].forEach(function (id) { if (hud[id]) hud[id].classList.remove('on'); });
  }
  function buzz() { safe(function () { if (navigator.vibrate) navigator.vibrate(8); }); }

  function bindHold(btn, prop) {
    var pid = null;
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (pid !== null) return;
      pid = e.pointerId; touch[prop] = true; btn.classList.add('on');
      safe(function () { btn.setPointerCapture(pid); });
      buzz();
    });
    var up = function (e) {
      if (e.pointerId !== pid) return;
      pid = null; touch[prop] = false; btn.classList.remove('on');
    };
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
  }

  function bindTouch() {
    var zone = hud['t-zone'], joy = hud['t-joy'], knob = hud['t-knob'];
    zone.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (joyId !== null) return;
      joyId = e.pointerId;
      var r = zone.getBoundingClientRect();
      joyOx = e.clientX; joyOy = e.clientY;
      JOY_R = clamp(Math.min(window.innerWidth, window.innerHeight) * 0.14, 44, 64);
      joy.style.left = (joyOx - r.left) + 'px'; joy.style.top = (joyOy - r.top) + 'px';
      joy.classList.add('active');
      safe(function () { zone.setPointerCapture(joyId); });
    });
    zone.addEventListener('pointermove', function (e) {
      if (e.pointerId !== joyId) return;
      var dx = e.clientX - joyOx, dy = e.clientY - joyOy;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d > JOY_R) { dx = dx / d * JOY_R; dy = dy / d * JOY_R; }
      knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
      var nx = dx / JOY_R, ny = dy / JOY_R, dz = 0.12;
      var dead = function (v) { var a = Math.abs(v); return a < dz ? 0 : Math.sign(v) * (a - dz) / (1 - dz); };
      touch.steer = clamp(-dead(nx), -1, 1);   // + = izquierda
      touch.drive = clamp(-dead(ny), -1, 1);   // + = adelante
    });
    var end = function (e) {
      if (e.pointerId !== joyId) return;
      joyId = null; touch.steer = 0; touch.drive = 0;
      knob.style.transform = ''; joy.classList.remove('active'); joy.style.left = ''; joy.style.top = '';
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);
    bindHold(hud['t-jump'], 'jumpHeld');
    bindHold(hud['t-t1'], 'trick1Held');
    bindHold(hud['t-t2'], 'trick2Held');
    bindHold(hud['t-t3'], 'trick3Held');
  }

  /* ---------- silencio e idioma ---------- */
  var ICON_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var ICON_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function audioMuted() { var A = window.VS_Audio; if (!A) return false; return typeof A.muted === 'function' ? !!A.muted() : !!A.muted; }
  function updateMute() {
    var A = window.VS_Audio, has = !!(A && typeof A.toggle === 'function'), muted = audioMuted();
    if (!ui) return;
    ui.querySelectorAll('[data-act="mute"]').forEach(function (b) {
      b.style.display = has ? '' : 'none';
      b.innerHTML = muted ? ICON_OFF : ICON_ON;
      b.setAttribute('aria-pressed', String(muted));
      b.setAttribute('aria-label', t(muted ? 'audio.unmute' : 'audio.mute'));
      b.title = t(muted ? 'audio.unmute' : 'audio.mute');
    });
    ui.querySelectorAll('.snd-state').forEach(function (b) { b.textContent = t(muted ? 'audio.unmute' : 'audio.mute'); });
    ui.querySelectorAll('.snd-btn').forEach(function (b) { b.setAttribute('aria-pressed', String(muted)); });
  }
  function updateLangTog() {
    var el = document.getElementById('langtog');
    if (!el) return;
    el.innerHTML = '<b class="' + (S.lang === 'es' ? 'on' : '') + '">ES</b><i>/</i><b class="' + (S.lang === 'en' ? 'on' : '') + '">EN</b>';
    el.setAttribute('aria-label', t('lang.toggle'));
  }

  /* ---------- API ---------- */
  var api = {
    init: function (callbacks) {
      cbs = callbacks || {};
      ui = document.getElementById('ui');
      setLang(storedLang());
      S.lead = L.current();
      if (S.lead && S.lead.lang && !store('efxnightrun.lang')) setLang(S.lead.lang);
      ensureChar();
      var coarse = safe(function () { return window.matchMedia('(pointer: coarse)').matches; });
      isTouch = !!coarse || (navigator.maxTouchPoints > 0 && !safe(function () { return window.matchMedia('(pointer: fine)').matches; }));

      ui.innerHTML = MENUS.map(function (n) {
        return '<section class="screen" data-screen="' + n + '" hidden></section>';
      }).join('') + buildHud() +
        '<div id="topfade" aria-hidden="true" hidden></div>' +
        '<button type="button" id="mutetog" class="langtog mutetog" data-act="mute" aria-pressed="false" hidden></button>' +
        '<button type="button" id="langtog" class="langtog" data-act="toggleLang" hidden></button>';
      MENUS.forEach(function (n) { secs[n] = ui.querySelector('[data-screen="' + n + '"]'); });
      cacheHud();
      applyStaticText();
      updateLangTog();
      bindTouch();

      ui.addEventListener('click', onClick);
      ui.addEventListener('input', onInput);
      ui.addEventListener('change', onInput);
      ui.addEventListener('focusout', onFocusOut);
      ui.addEventListener('submit', function (e) { e.preventDefault(); if (e.target && e.target.id === 'lead-form') submitLead(); });
      ui.addEventListener('contextmenu', function (e) { if (cur === 'play' || cur === 'pause') e.preventDefault(); });
      ui.addEventListener('touchmove', function (e) { if (cur === 'play') e.preventDefault(); }, { passive: false });
      document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
      document.addEventListener('dblclick', function (e) { if (cur === 'play') e.preventDefault(); });
      window.addEventListener('touchstart', function onFirstTouch() {
        window.removeEventListener('touchstart', onFirstTouch, true);
        if (!isTouch) { isTouch = true; if (cur === 'brief' || cur === 'pause') render(cur); if (cur === 'play') { hud.touch.hidden = false; hud['h-legend'].hidden = true; } }
      }, { capture: true, passive: true });
      window.addEventListener('blur', resetTouch);
      document.addEventListener('visibilitychange', function () { if (document.hidden) resetTouch(); });
      window.addEventListener('audiochange', updateMute);
      ui.addEventListener('scroll', function (ev) { if (ev.target && ev.target.id === 'ca-list') caArrows(); }, { capture: true, passive: true });
      /* foto de producto que no carga -> tarjeta ilustrada de respaldo */
      ui.addEventListener('error', function (ev) {
        var img = ev.target;
        if (!img || img.tagName !== 'IMG') return;
        var card = img.closest ? img.closest('.pcard') : null, media = img.parentNode;
        if (!card || !media) return;
        var id = card.getAttribute('data-id'), p = null;
        C.products.forEach(function (q) { if (q.id === id) p = q; });
        var d = document.createElement('div');
        d.className = 'ph'; d.setAttribute('aria-hidden', 'true');
        d.innerHTML = catIcon(p ? p.cat : 'juguetes') + '<small>' + h(t('cat.' + (p ? p.cat : 'juguetes'))) + '</small>';
        media.replaceChild(d, img);
      }, true);
      window.addEventListener('resize', caArrows);
      var mq = safe(function () { return window.matchMedia(LAND_Q); });
      var onOrient = function () {
        ui.querySelectorAll('[data-ctl]').forEach(function (el) { el.textContent = touchHelp(); });
        if (hud['tut'] && !hud['tut'].hidden) hud['tut'].innerHTML = tutHtml();
        if (cur === 'rider') updatePreview();
        caArrows();
      };
      if (mq && mq.addEventListener) mq.addEventListener('change', onOrient); else if (mq && mq.addListener) mq.addListener(onOrient);
      if (window.ResizeObserver) new ResizeObserver(caArrows).observe(secs.end);
      updateMute();
      initialized = true;
    },

    /* name: 'age' | 'lead' | 'rider' | 'brief' | 'play' | 'pause' | 'end'.
       'lang' (nombre viejo de la primera pantalla) abre la verificación de edad. */
    screen: function (name) {
      if (!initialized) return;
      if (name === 'lang' || name === 'country' || name === 'city') name = ageOk() ? 'lead' : 'age';
      if ((name === 'lead' || name === 'rider' || name === 'brief') && !ageOk()) name = 'age';
      if (extLead()) {                      /* registro externo: sin registro → pantalla «Registrate»; con registro → personaje */
        if (name === 'lead' && registered()) name = 'rider';
        else if ((name === 'rider' || name === 'brief') && !registered()) name = 'lead';
      }
      var prev = cur;
      cur = name;
      if (name !== 'rider') disposePreview();
      var menu = MENUS.indexOf(name) >= 0;
      MENUS.forEach(function (n) { secs[n].hidden = n !== name; });
      if (menu) render(name);
      var inGame = name === 'play' || name === 'pause';
      hud.hud.hidden = !inGame;
      hud.hud.classList.toggle('dim', name === 'pause');
      hud.touch.hidden = !(name === 'play' && isTouch);
      hud['h-legend'].hidden = isTouch;
      if (name !== 'play') resetTouch();
      if (name === 'play' && prev !== 'pause') {
        applyStaticText(); hud['h-pops'].innerHTML = ''; hud['h-live'].innerHTML = ''; popQ = []; popBusy = false; clearTimeout(popTimer); cache = {};
        hud['h-timebox'].classList.remove('urgent', 'frozen'); hud.touch.classList.remove('lock');
        hideTip(); showTut();
      }
      if (name !== 'play') hideTip();
      if (name !== 'play' && name !== 'pause') dismissTut();
      var tog = document.getElementById('langtog');
      tog.hidden = !(menu && name !== 'pause');
      document.getElementById('mutetog').hidden = !menu;
      document.getElementById('topfade').hidden = !menu;
      updateMute();
      if (name === 'end') safe(function () { secs.end.scrollTop = 0; });
      if (!menu && prev !== name) safe(function () { var a = document.activeElement; if (a && a.blur && ui.contains(a)) a.blur(); });
    },

    showTip: function (i) { showTip(i); },
    hud: hudUpdate,
    event: hudEvent,

    /* data = {score, best, completed, time, style, stats?}: el servidor valida la pasada; sin servidor se muestra el cupón de VS_CONFIG */
    showEnd: function (data) {
      data = data || {};
      var e = S.end = {
        score: data.score || 0, best: data.best || 0,
        time: data.time != null ? data.time : 0, completed: !!data.completed,
        style: data.style || ensureChar().style, rejected: false, closed: false
      };
      api.screen('end');
      var API = window.VS_API;
      (S.runPromise || Promise.resolve(null)).then(function () {
        if (API && typeof API.runEnd === 'function' && S.runId) {
          return Promise.resolve(API.runEnd({ runId: S.runId, score: e.score, time: e.time, completed: e.completed, stats: data.stats || {} })).catch(function () { return null; });
        }
        return null;
      }).then(function (res) {
        if (!res || res.demo || res.error) return;
        if (res.rejected) e.rejected = true;
        else if (e.completed && res.campaignActive === false) e.closed = true;
        if ((e.rejected || e.closed) && cur === 'end' && S.end === e) render('end');
      });
    },

    /* {steer:-1..1 (+izq), drive:-1..1, jumpHeld, trick1Held (X), trick2Held (C), trick3Held (Z)} */
    touchInput: function () {
      return { steer: touch.steer, drive: touch.drive, jumpHeld: touch.jumpHeld, trick1Held: touch.trick1Held, trick2Held: touch.trick2Held, trick3Held: touch.trick3Held, trickHeld: touch.trick1Held };
    },

    t: t,
    selection: selection,
    resetTouch: resetTouch,
    setLang: function (l) { setLang(l); updateLangTog(); applyStaticText(); if (MENUS.indexOf(cur) >= 0) render(cur); },
    get lang() { return S.lang; },
    get isTouch() { return isTouch; },
    get current() { return cur; }
  };

  window.VS_UI = api;
})();
