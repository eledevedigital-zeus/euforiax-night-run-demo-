/* main.js — EFX Night Run: arranque, loop fijo a 1/60, input, eventos y fin de pasada.
 * Teclado: flechas/WASD mover, Espacio saltar, X/C/Z bailar 1/2/3, Esc/P pausa. Táctil: VS_UI.touchInput(). */
(function () {
  'use strict';

  var STEP = 1 / 60;
  var DEFAULT_LEVEL = 'efx-night';

  var mode = 'boot';        // 'boot' | 'menu' | 'play' | 'ended'
  var paused = false;
  var worldOK = false;
  var sim = null, rider = null, cam = null, level = null, lastSel = null;
  var acc = 0, lastT = 0, showT = 0, endShown = false, runId = null;
  // interpolación de render: snapshots de la sim a 60 Hz (objetos reutilizados, sin basura)
  var snapPrev = { x: 0, y: 0, z: 0, heading: 0, speed: 0, vy: 0 };
  var snapCur = { x: 0, y: 0, z: 0, heading: 0, speed: 0, vy: 0 };
  var view = {};
  var MAX_STEPS = 5;

  function snap(o, s) {
    o.x = s.x; o.y = s.y; o.z = s.z; o.heading = s.heading; o.speed = s.speed; o.vy = s.vy;
  }
  function wrapAng(a) { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; }
  // estado de render: copia (por referencia) el estado de la sim e interpola lo continuo entre el paso anterior y el actual
  function makeView(alpha) {
    for (var k in sim) view[k] = sim[k];
    var a = snapPrev, b = snapCur;
    var dx = b.x - a.x, dz = b.z - a.z;
    if (dx * dx + dz * dz > 6.25 || !(alpha > 0)) alpha = alpha > 0 ? 1 : 0; // teletransporte (relocate): sin interpolar
    if (alpha >= 1) { snap(view, snapCur); view.heading = b.heading; return view; }
    view.x = a.x + dx * alpha;
    view.y = a.y + (b.y - a.y) * alpha;
    view.z = a.z + dz * alpha;
    view.heading = a.heading + wrapAng(b.heading - a.heading) * alpha;
    view.speed = a.speed + (b.speed - a.speed) * alpha;
    view.vy = a.vy + (b.vy - a.vy) * alpha;
    return view;
  }

  /* ---------- input de teclado ---------- */
  var keys = {};
  var GAME_KEYS = {
    ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, KeyA: 1, KeyD: 1, KeyW: 1, KeyS: 1,
    Space: 1, KeyX: 1, KeyC: 1, KeyZ: 1, KeyJ: 1, KeyK: 1, KeyL: 1
  };

  function down(a) { for (var i = 0; i < a.length; i++) if (keys[a[i]]) return true; return false; }

  function readInput() {
    var steer = (down(['ArrowLeft', 'KeyA']) ? 1 : 0) - (down(['ArrowRight', 'KeyD']) ? 1 : 0);
    var drive = (down(['ArrowUp', 'KeyW']) ? 1 : 0) - (down(['ArrowDown', 'KeyS']) ? 1 : 0);
    var jump = down(['Space']);
    var k1 = down(['KeyX', 'KeyJ']), k2 = down(['KeyC', 'KeyK']), k3 = down(['KeyZ', 'KeyL']);
    var t = (window.VS_UI && VS_UI.touchInput && VS_UI.touchInput()) || {};
    var m = (typeof Motion !== 'undefined' && Motion && Motion.active) ? Motion.input() : null;
    var assist = !!m && !steer && !t.steer;   // manejando con la inclinación
    if (!steer) steer = t.steer || (m && m.steer) || 0;
    if (!drive) drive = t.drive || (m && m.drive) || 0;
    var t1 = k1 || !!t.trick1Held || !!t.trickHeld;
    if (assist && (t.jumpHeld || t.trick1Held || t.trick2Held || t.trick3Held) && Motion.touching) Motion.touching();
    return { steer: steer, drive: drive, assist: assist, jumpHeld: jump || !!t.jumpHeld, trickHeld: t1, trick1Held: t1, trick2Held: k2 || !!t.trick2Held, trick3Held: k3 || !!t.trick3Held };
  }

  window.addEventListener('keydown', function (e) {
    if (mode !== 'play') return;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (e.repeat) return;
      e.preventDefault();
      if (paused) { if (window.VS_UI) VS_UI.screen('play'); resume(); } else { if (window.VS_UI) VS_UI.screen('pause'); pause(); }
      return;
    }
    if (paused) return;
    if (GAME_KEYS[e.code]) { keys[e.code] = true; e.preventDefault(); }
  });
  window.addEventListener('keyup', function (e) { if (GAME_KEYS[e.code]) keys[e.code] = false; });
  window.addEventListener('blur', function () { keys = {}; if (mode === 'play' && !paused) autoPause(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { keys = {}; if (mode === 'play' && !paused) autoPause(); } });

  function autoPause() { if (window.VS_UI) VS_UI.screen('pause'); pause(); }
  function pause() { paused = true; keys = {}; if (window.VS_Audio) VS_Audio.pause(true); }
  function resume() {
    if (window.VS_Audio) VS_Audio.pause(false);
    paused = false; acc = 0; lastT = 0; keys = {};
    if (typeof Motion !== 'undefined' && Motion && Motion.active && Motion.recenter) Motion.recenter();
  }

  /* ---------- helpers ---------- */
  function getLevel(id) {
    var L = window.VS_LEVELS || {};
    return L[id] || L[DEFAULT_LEVEL] || null;
  }

  function showFatal(msg) {
    var done = false;
    ['fatal', 'error', 'showError', 'message'].forEach(function (k) {
      if (!done && window.VS_UI && typeof VS_UI[k] === 'function') { try { VS_UI[k](msg); done = true; } catch (e) { /* sigue */ } }
    });
    if (done) return;
    var host = document.getElementById('ui') || document.body;
    var d = document.createElement('div');
    d.setAttribute('role', 'alert');
    d.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;background:#111;color:#fff;font:600 18px/1.4 system-ui,sans-serif;z-index:99';
    d.textContent = msg;
    host.appendChild(d);
  }
  function i18nMsg(key, fb_es, fb_en) {
    var lang = (window.VS_UI && VS_UI.lang) || (window.VS_I18N && VS_I18N.lang) || 'es';
    var r = window.VS_I18N && VS_I18N.t ? VS_I18N.t(key) : null;
    if (r && r !== key) return r;
    return lang === 'en' ? fb_en : fb_es;
  }

  /* ---------- sesión de juego ---------- */
  function disposeRider() {
    if (rider && rider.dispose) { try { rider.dispose(); } catch (e) { /* nada */ } }
    rider = null; cam = null;
  }

  // Cámara de respaldo (si VS_Camera no está): tercera persona simple; en el baile de puerta orbita al frente.
  function fallbackCamera(camera) {
    var p = { x: 0, y: 3, z: 0 }, orbit = 0;
    function goal(s, dt) {
      var d = s.dance && s.dance.kind === 'door';
      if (d) { orbit += dt * 0.5; var a = s.heading + Math.sin(orbit) * 0.7; return { x: s.x + Math.sin(a) * 4.6, y: s.y + 1.9, z: s.z + Math.cos(a) * 4.6, k: 3 }; }
      orbit = 0;
      var back = 4.8 + Math.min(1.5, Math.abs(s.speed) * 0.2);
      return { x: s.x - Math.sin(s.heading) * back, y: s.y + 2.5, z: s.z - Math.cos(s.heading) * back, k: 5 };
    }
    return {
      reset: function (s) { var g = goal(s, 0); p.x = g.x; p.y = g.y; p.z = g.z; camera.position.set(p.x, p.y, p.z); camera.lookAt(s.x, s.y + 1.3, s.z); },
      update: function (s, dt) {
        var g = goal(s, dt), k = 1 - Math.exp(-g.k * (dt || 0.016));
        p.x += (g.x - p.x) * k; p.y += (g.y - p.y) * k; p.z += (g.z - p.z) * k;
        camera.position.set(p.x, p.y, p.z); camera.lookAt(s.x, s.y + 1.25, s.z);
      }
    };
  }

  function startPlay(sel) {
    lastSel = sel || lastSel || {};
    level = getLevel(lastSel.levelId);
    if (!level) { showFatal(i18nMsg('error.level', 'No se pudo cargar el nivel.', 'The level could not be loaded.')); return; }
    var character = lastSel.character || (window.VS_Riders && VS_Riders.randomCharacter ? VS_Riders.randomCharacter(Date.now() & 0xffff) : null);
    lastSel.character = character;
    disposeRider();
    if (worldOK && window.VS_World) {
      try { VS_World.load(level); } catch (e) { console.error('VS_World.load', e); }
      if (window.VS_Riders && VS_World.scene) {
        try { rider = VS_Riders.create(VS_World.scene, { character: character }); } catch (e) { console.error('VS_Riders.create', e); rider = null; }
      }
      if (window.VS_Camera && VS_World.camera) {
        try { cam = VS_Camera.create(VS_World.camera); } catch (e) { console.error('VS_Camera.create', e); cam = null; }
      }
      if (!cam && VS_World.camera) cam = fallbackCamera(VS_World.camera);
    }
    sim = VS_Sim.create(level, { character: character });
    if (cam && cam.reset) { try { cam.reset(sim); } catch (e) { console.error('cam.reset', e); } }
    snap(snapPrev, sim); snap(snapCur, sim);
    if (rider && rider.update) { try { rider.update(sim, 0); } catch (e) { console.error('rider.update', e); } }
    keys = {}; paused = false; acc = 0; lastT = 0; endShown = false;
    if (window.VS_UI && VS_UI.resetTouch) VS_UI.resetTouch();
    if (window.VS_UI && VS_UI.current !== 'play') VS_UI.screen('play');
    try { if (worldOK && window.VS_World && VS_World.setPlayer) VS_World.setPlayer(rider, { name: ((window.VS_Leads && VS_Leads.current && VS_Leads.current()) || {}).name, character: character, lang: (window.VS_UI && VS_UI.lang) || 'es' }); } catch (e) { console.error('VS_World.setPlayer', e); }
    mode = 'play';
    if (window.VS_Audio) VS_Audio.play(level);
  }

  function toMenu() {
    disposeRider();
    sim = null; mode = 'menu'; paused = false; keys = {};
    if (window.VS_Audio) VS_Audio.menu();
    if (worldOK && window.VS_World) {
      if (VS_World.setPlayer) { try { VS_World.setPlayer(null); } catch (e) { /* nada */ } }
      var lv = level || getLevel(DEFAULT_LEVEL);
      if (lv) { try { VS_World.load(lv); } catch (e) { console.error('VS_World.load', e); } }
    }
  }

  function finishRun() {
    if (endShown) return;
    endShown = true; mode = 'ended';
    keys = {};
    if (window.VS_Audio) VS_Audio.menu();
    var score = Math.round(sim.score), lid = (level && level.id) || lastSel.levelId || DEFAULT_LEVEL;
    var prev = 0, L = window.VS_Leads;
    try { prev = (L && L.best && L.best(lid)) || 0; if (prev && typeof prev === 'object') prev = prev.score || 0; } catch (e) { prev = 0; }
    try { if (L && L.saveBest) L.saveBest(lid, 'foot', score); } catch (e) { /* nada */ }
    var best = Math.max(prev, score);
    var m = sim.mission || {};
    var style = (lastSel.character && lastSel.character.style) || null;
    var time = m.completed ? m.time : m.elapsed;
    if (window.VS_UI) VS_UI.showEnd({ score: score, best: best, completed: !!sim.completed, time: Math.round((time || 0) * 10) / 10, style: style });
  }

  /* ---------- audio ---------- */
  var _camDir = null;
  function camHeading() {
    try {
      var c = window.VS_World && VS_World.camera;
      if (!c || !window.THREE) return sim ? sim.heading : 0;
      if (!_camDir) _camDir = new THREE.Vector3();
      c.getWorldDirection(_camDir);
      return Math.atan2(_camDir.x, _camDir.z);
    } catch (e) { return sim ? sim.heading : 0; }
  }
  // los navegadores bloquean el audio hasta el primer gesto: se activa al primer toque / tecla
  function unlockAudio() { if (window.VS_Audio) VS_Audio.init(); }
  ['pointerdown', 'touchend', 'keydown', 'click'].forEach(function (n) { window.addEventListener(n, unlockAudio, { passive: true }); });

  /* ---------- loop ---------- */
  function frame(now) {
    requestAnimationFrame(frame);
    now = performance.now();
    var dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0;
    lastT = now;
    var W = worldOK ? window.VS_World : null;

    if (mode === 'play' && sim) {
      if (!paused) {
        acc += dt;
        var guard = 0;
        while (acc >= STEP && guard++ < MAX_STEPS) {
          snap(snapPrev, sim);
          VS_Sim.step(sim, readInput(), STEP);
          snap(snapCur, sim);
          for (var i = 0; i < sim.events.length; i++) {
            var ev = sim.events[i];
            if (window.VS_UI) VS_UI.event(ev);
            if (window.VS_Audio) VS_Audio.event(ev);
            if (W && W.cheer) {
              if (ev.type === 'pickup') W.cheer(0.8, ev.clubId);
              else if (ev.type === 'efx' || (ev.type === 'combo' && (ev.points || 0) >= 600)) W.cheer(1);
            }
          }
          acc -= STEP;
          if (sim.done) break;
        }
        if (acc >= STEP) acc = 0; // se atrasó demasiado: no acumular pasos
        var rs = sim.done ? makeView(1) : makeView(acc / STEP);
        if (rider && rider.update) rider.update(rs, dt);
        if (cam && cam.update) cam.update(rs, dt);
        if (window.VS_Audio) VS_Audio.update(sim, dt, camHeading());   // antes de world: VS_Audio.beat() queda al día
        if (W && W.update) W.update(dt, rs);
        if (window.VS_UI) VS_UI.hud(sim, {});
        if (sim.done) finishRun();
      }
    } else if (mode === 'ended' && sim) {
      if (rider && rider.update) rider.update(sim, dt);
      if (cam && cam.update) cam.update(sim, dt);
      if (W && W.update) W.update(dt, sim);
    } else if (mode === 'menu') {
      showT += dt;
      if (W && W.update) W.update(dt, null);
      if (W && W.showcase) W.showcase(showT);
    }
    if (W && W.render) W.render();
  }

  /* ---------- arranque ---------- */
  function boot() {
    var canvas = document.getElementById('scene');
    var info = null;
    try { info = window.VS_World && VS_World.init ? VS_World.init(canvas) : null; } catch (e) { console.error('VS_World.init', e); }
    worldOK = !!(info && info.available);

    if (window.VS_UI) {
      VS_UI.init({
        onPlay: function (sel) { startPlay(sel); },
        onPause: function () { pause(); },
        onResume: function () { resume(); },
        onQuit: function () { toMenu(); },
        onRetry: function () { startPlay(lastSel); }
      });
    }

    if (!worldOK) {
      showFatal(i18nMsg('error.webgl', 'Tu navegador no puede mostrar el juego en 3D. Probá con otro navegador o actualizalo.',
        'Your browser cannot show the 3D game. Try another browser or update it.'));
      return;
    }

    level = getLevel(DEFAULT_LEVEL);
    if (level) { try { VS_World.load(level); } catch (e) { console.error('VS_World.load', e); } }
    mode = 'menu';
    if (window.VS_Audio) VS_Audio.menu();
    if (window.VS_UI) VS_UI.screen('age');
    requestAnimationFrame(frame);
  }

  window.VS_Main = { get sim() { return sim; }, get mode() { return mode; }, get paused() { return paused; } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
