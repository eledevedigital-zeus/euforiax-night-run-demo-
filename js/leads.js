/* VS_Leads — guarda el lead (nombre, mail, edad ≥ 18, consentimiento) y los mejores puntajes de EFX Night Run */
(function () {
  'use strict';
  var C = window.VS_CONFIG || {};
  var KEY_LEAD = 'efxnightrun.lead.v1';
  var KEY_BEST = 'efxnightrun.best.v1';
    var mem = {};

  function read(key) {
    try {
      var raw = window.localStorage.getItem(key);
      if (raw) { var v = JSON.parse(raw); mem[key] = v; return v; }
      return null;
    } catch (e) { return mem[key] || null; }
  }
  function write(key, value) {
    mem[key] = value;
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* modo privado o sin espacio */ }
  }
  function remove(key) {
    delete mem[key];
    try { window.localStorage.removeItem(key); } catch (e) { /* nada */ }
  }

  function randomChars(n) {
    var alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var out = '';
    var buf = null;
    try {
      buf = new Uint8Array(n);
      (window.crypto || window.msCrypto).getRandomValues(buf);
    } catch (e) { buf = null; }
    for (var i = 0; i < n; i++) {
      var r = buf ? buf[i] : Math.floor(Math.random() * 256);
      out += alphabet.charAt(r % alphabet.length);
    }
    return out;
  }

  function post(url, body) {
    if (!url || typeof fetch !== 'function') return Promise.resolve(null);
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 8000) : null;
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
      keepalive: true
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) throw new Error('http ' + res.status);
      return res.json().catch(function () { return {}; });
    }).catch(function () {
      if (timer) clearTimeout(timer);
      return null;
    });
  }

  /* ---------- origen de la visita (UTM, QR de sucursal, link compartido) ---------- */
  var KEY_TRACK = 'efxnightrun.track.v1';
  var TRACK_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'src', 'sucursal', 'ref'];

  function captureTracking() {
    var found = {};
    try {
      var qs = new URLSearchParams(window.location.search);
      TRACK_KEYS.forEach(function (k) {
        var v = qs.get(k);
        if (v) found[k] = String(v).trim().slice(0, 80);
      });
    } catch (e) { /* navegador viejo */ }
    var saved = {};
    try { saved = JSON.parse(window.sessionStorage.getItem(KEY_TRACK) || '{}') || {}; } catch (e) { saved = mem[KEY_TRACK] || {}; }
    var merged = {};
    var k;
    for (k in saved) if (Object.prototype.hasOwnProperty.call(saved, k)) merged[k] = saved[k];
    for (k in found) if (Object.prototype.hasOwnProperty.call(found, k)) merged[k] = found[k];
    mem[KEY_TRACK] = merged;
    try { window.sessionStorage.setItem(KEY_TRACK, JSON.stringify(merged)); } catch (e) { /* nada */ }
    return merged;
  }
  var track = captureTracking();
  function tracking() {
    var o = {};
    for (var k in track) if (Object.prototype.hasOwnProperty.call(track, k)) o[k] = track[k];
    return o;
  }

  function current() { return read(KEY_LEAD); }

  /* Valida acá (18+, consentimiento) y confirma con el servidor, que vuelve a validar la edad.
     Sin servidor (hosting estático) sigue en modo local. Rechaza con Error.code: name | email | age | underage | consent | generic */
  function submit(data) {
    data = data || {};
    var name = String(data.name || '').trim();
    var email = String(data.email || '').trim();
    var age = parseInt(data.age, 10);
    var minAge = Math.max(18, C.minAge || 18);
    var fail = function (code) { var e = new Error(code); e.code = code; return Promise.reject(e); };

    if (name.split(/\s+/).filter(Boolean).length < 2) return fail('name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail('email');
    if (!isFinite(age) || age < 1 || age > 120 || String(data.age).trim() !== String(age)) return fail('age');
    if (age < minAge) return fail('underage');
    if (!data.consent) return fail('consent');

    var now = new Date().toISOString();
    var prev = current();
    var lead = {
      id: (prev && prev.email === email && prev.id) ? prev.id : 'ld_' + randomChars(10),
      name: name,
      email: email,
      age: age,
      lang: data.lang || 'es',
      consent: true,
      consentAt: now,
      marketingOptIn: !!data.marketingOptIn,
      createdAt: (prev && prev.email === email && prev.createdAt) || now,
      source: 'efx-night-run',
      track: tracking(),
      synced: false
    };

    var save = function (synced) { lead.synced = !!synced; write(KEY_LEAD, lead); return lead; };
    if (window.VS_API && typeof window.VS_API.lead === 'function') {
      return Promise.resolve(window.VS_API.lead(lead)).then(function (res) {
        if (res && res.error) {
          var map = { underage: 'underage', invalid_age: 'age', invalid_email: 'email', invalid_name: 'name', consent_required: 'consent' };
          if (map[res.error]) return fail(map[res.error]);
          return save(false); // error del servidor que no es del dato (límite, caída): se juega igual y se reintenta al empezar la partida
        }
        return save(res && !res.demo);
      }, function () { return save(false); });
    }
    if (C.leadsEndpoint) {
      save(false);
      post(C.leadsEndpoint, lead).then(function (res) { if (res) { var saved = current(); if (saved && saved.id === lead.id) { saved.synced = true; write(KEY_LEAD, saved); } } });
      return Promise.resolve(lead);
    }
    return Promise.resolve(save(false));
  }

  function update(patch) {
    var lead = current();
    if (!lead) return null;
    for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) lead[k] = patch[k];
    write(KEY_LEAD, lead);
    return lead;
  }

  function forget() { remove(KEY_LEAD); }

  function bestKey(levelId, vehicle) { return (levelId || 'efx-night') + ':' + (vehicle || 'foot'); }
  function best(levelId, vehicle) {
    var all = read(KEY_BEST) || {};
    return all[bestKey(levelId, vehicle)] || 0;
  }
  function saveBest(levelId, vehicle, score) {
    var all = read(KEY_BEST) || {};
    var k = bestKey(levelId, vehicle);
    if (!(score > (all[k] || 0))) return all[k] || 0;
    all[k] = Math.round(score);
    write(KEY_BEST, all);
    return all[k];
  }

  window.VS_Leads = {
    current: current,
    submit: submit,
    update: update,
    forget: forget,
    tracking: tracking,
    best: best,
    saveBest: saveBest
  };
})();
