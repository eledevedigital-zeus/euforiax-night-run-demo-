/* VS_API — puente con el servidor de EFX Night Run (/api del mismo dominio).
   Todas las funciones devuelven Promesas que NUNCA fallan:
   - servidor OK            → el JSON de la respuesta
   - servidor con error     → {error:'codigo', message, status}
   - sin servidor (estático) → {demo:true}
   Guarda solo, por email, el token de dispositivo que entrega /api/lead y lo manda en cada pedido. */
(function () {
  'use strict';
  var BASE = '/api';
  var TIMEOUT = 8000;
  var KEY_TOKENS = 'efxnightrun.api.tokens.v1';
  var mem = {};
  var runEmail = {};

  function readTokens() {
    try { var raw = window.localStorage.getItem(KEY_TOKENS); if (raw) return JSON.parse(raw) || {}; } catch (e) { /* modo privado */ }
    return mem[KEY_TOKENS] || {};
  }
  function saveToken(email, token) {
    var all = readTokens();
    all[String(email).trim().toLowerCase()] = token;
    mem[KEY_TOKENS] = all;
    try { window.localStorage.setItem(KEY_TOKENS, JSON.stringify(all)); } catch (e) { /* nada */ }
  }
  function tokenFor(email) {
    if (!email) return '';
    return readTokens()[String(email).trim().toLowerCase()] || '';
  }
  function currentLead() {
    try { return (window.VS_Leads && window.VS_Leads.current && window.VS_Leads.current()) || null; } catch (e) { return null; }
  }

  function request(method, path, body, email) {
    if (typeof fetch !== 'function' || window.location.protocol === 'file:') return Promise.resolve({ demo: true });
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT) : null;
    var headers = { 'Accept': 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    var tok = tokenFor(email);
    if (tok) headers['X-VS-Lead'] = tok;
    return fetch(BASE + path, {
      method: method,
      headers: headers,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.indexOf('application/json') < 0) return { demo: true }; // hosting estático: no hay API
      return res.json().then(function (data) {
        data = data || {};
        if (!res.ok) return { error: data.error || ('http_' + res.status), message: data.message || '', status: res.status, retryAfter: data.retryAfter };
        return data;
      }, function () { return { demo: true }; });
    }).catch(function () {
      if (timer) clearTimeout(timer);
      return { demo: true };
    });
  }

  function trackingNow() {
    try { return (window.VS_Leads && window.VS_Leads.tracking && window.VS_Leads.tracking()) || {}; } catch (e) { return {}; }
  }

  /* data = {name,email,age,lang,consent,marketingOptIn,track?}. El servidor valida de nuevo edad ≥ 18. */
  function lead(data) {
    data = data || {};
    var body = {
      name: data.name, email: data.email, age: data.age, lang: data.lang, consent: data.consent === true,
      marketingOptIn: !!data.marketingOptIn, track: data.track || trackingNow()
    };
    return request('POST', '/lead', body).then(function (res) {
      if (res && res.leadToken && data.email) saveToken(data.email, res.leadToken);
      if (res && res.leadToken) { res = Object.assign({}, res); delete res.leadToken; }
      return res;
    });
  }

  function config() {
    return request('GET', '/config');
  }

  /* data = {email,levelId,character:{body,skin,style,accent}} → {runId, serverTime} */
  function runStart(data) {
    data = data || {};
    var email = data.email || (currentLead() && currentLead().email);
    if (!email) return Promise.resolve({ demo: true, error: 'no_lead' });
    var ch = data.character || {};
    var body = { email: email, levelId: data.levelId || 'efx-night', character: { body: ch.body, skin: ch.skin, style: ch.style, accent: ch.accent } };
    var go = function () {
      return request('POST', '/run/start', body, email).then(function (res) {
        if (res && res.runId) runEmail[res.runId] = email;
        return res;
      });
    };
    var relead = function () {
      var l = currentLead();
      if (!l || String(l.email).toLowerCase() !== String(email).toLowerCase()) return Promise.resolve(null);
      return lead({ name: l.name, email: l.email, age: l.age, lang: l.lang, consent: l.consent === true, marketingOptIn: l.marketingOptIn, track: l.track });
    };
    var first = tokenFor(email) ? Promise.resolve(null) : relead();
    return first.then(go).then(function (res) {
      if (res && (res.error === 'lead_not_found' || res.error === 'lead_token_invalid')) return relead().then(go);
      return res;
    });
  }

  /* data = {runId,score,time,completed,stats} → {ok, rejected, reason, completed, campaignActive, coupon|null} */
  function runEnd(data) {
    data = data || {};
    if (!data.runId) return Promise.resolve({ demo: true });
    var email = runEmail[data.runId] || (currentLead() && currentLead().email);
    return request('POST', '/run/end', { runId: data.runId, score: data.score, time: data.time, completed: !!data.completed, stats: data.stats || {} }, email);
  }

  window.VS_API = { config: config, lead: lead, runStart: runStart, runEnd: runEnd };
})();
