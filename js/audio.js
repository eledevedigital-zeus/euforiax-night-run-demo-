/* audio.js — VS_Audio de EFX Night Run: todo el sonido sintetizado con Web Audio (sin archivos externos).
   Música ORIGINAL y procedural (techno / house / disco-house / deep house), 126 BPM, un único reloj para todos los boliches.
   API: init() · menu() · play(level) · pause(on) · update(simState, dt, cameraHeading) · event(ev)
        setMuted(b) · toggle() · muted · setVolume(bus, v) · ui(name) · beat(clubId) -> 0..1
   Buses: music, sfx, amb, crowd -> saturación suave -> EQ (recorte 2,5–5 kHz) -> compresor -> limitador -> salida.
   Lejos de los boliches NO hay música: sólo ambiente de ciudad suave (viento, murmullo, autos lejanos). Cada boliche (level.clubs)
   tiene su propia "instancia" de música que sólo existe mientras se oye (< 30 m):
   voces persistentes (bajo, pads, teclas) + programación con lookahead => poca CPU en celular. */
(function () {
  'use strict';

  var AC = window.AudioContext || window.webkitAudioContext;
  var LS_KEY = 'efx_night_muted', LS_VOL = 'efx_night_vol';
  var BPM = 126, BEAT = 60 / BPM, STEP = BEAT / 4, BAR = BEAT * 4;
  var AMB_BED = 0.17, AMB_WIND = 0.1, AMB_MUR = 0.014;
  var MAX_SFX = 26, MAX_PRIO = 40;
  var HEAR = 30, LOUNGE = 8, DOOR_DANCE = 5;                                        // metros: más allá no se oye el boliche

  var DEFAULT_VOL = { master: 0.85, music: 0.8, sfx: 0.48, amb: 0.4, crowd: 0.45 };
  var vol = { master: DEFAULT_VOL.master, music: DEFAULT_VOL.music, sfx: DEFAULT_VOL.sfx, amb: DEFAULT_VOL.amb, crowd: DEFAULT_VOL.crowd };
  var BUS_ALIAS = { ambience: 'amb', ambient: 'amb' };
  try { var sv = JSON.parse(localStorage.getItem(LS_VOL) || 'null'); if (sv) for (var vk in vol) if (typeof sv[vk] === 'number') vol[vk] = Math.max(0, Math.min(1.5, sv[vk])); } catch (e) { /* nada */ }

  var ctx = null, A = {}, built = false, failed = false, gestured = false;
  var muted = false, paused = false, mode = null, want = null;
  var T0 = 0, nextN = 0, timer = 0, sfxVoices = 0;
  var clubsList = [], CS = {}, ALL = [], menuI = null, storeWin = null, storeS = null, doorT = 0, doorClub = null;
  var uAcc = 0, DBG = {}, lastSim = null, stepTimer = 0, stepSide = 1, carTimer = 6, danceCount = 0, lastMaxAud = 0;
  try { muted = localStorage.getItem(LS_KEY) === '1'; } catch (e) { /* nada */ }

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function mtof(n) { return 440 * Math.pow(2, (n - 69) / 12); }
  function now() { return ctx.currentTime; }
  function sstep(a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
  function hv(n) { var x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); }
  function G(v) { var g = ctx.createGain(); g.gain.value = v == null ? 1 : v; return g; }
  function F(type, f, q) { var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q == null ? 0.7 : q; return b; }
  function curve(k) {                                   // tanh normalizada: saturación suave
    var n = 2048, c = new Float32Array(n), th = Math.tanh(k);
    for (var i = 0; i < n; i++) { var x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / th; }
    return c;
  }
  function shaper(k) { var s = ctx.createWaveShaper(); s.curve = curve(k); s.oversample = '2x'; return s; }
  function dispatchChange() { try { window.dispatchEvent(new Event('audiochange')); } catch (e) { /* nada */ } }

  /* ============================== construcción del grafo maestro ============================== */
  function makeNoise(sr, secs, brown) {
    var len = Math.floor(sr * secs), b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0), i, last = 0;
    if (!brown) { for (i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; }
    else {
      for (i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
      var fade = Math.floor(sr * 0.05);                  // empalme del loop
      for (i = 0; i < fade; i++) { var k = i / fade; d[len - fade + i] = d[len - fade + i] * (1 - k) + d[i] * k; }
    }
    return b;
  }
  function makeIR(sr) {                                  // reverb: ruido con decaimiento exponencial, cada vez más oscuro
    var len = Math.floor(sr * 1.9), pre = Math.floor(sr * 0.014), ir = ctx.createBuffer(2, len, sr);
    for (var ch = 0; ch < 2; ch++) {
      var d = ir.getChannelData(ch), lp = 0;
      for (var i = pre; i < len; i++) {
        var t = (i - pre) / sr, e = Math.exp(-t * 3.4), k = clamp(0.5 * Math.exp(-t * 2.4) + 0.06, 0.06, 0.5);
        lp += ((Math.random() * 2 - 1) * e - lp) * k;
        d[i] = lp * (t < 0.04 ? t / 0.04 : 1);
      }
    }
    return ir;
  }

  function build() {
    if (built) return true;
    try {
      var sr = ctx.sampleRate;
      A.noise = makeNoise(sr, 2.5, 0); A.brown = makeNoise(sr, 4, 1);
      A.music = G(vol.music); A.sfx = G(vol.sfx); A.amb = G(vol.amb); A.crowd = G(vol.crowd);
      A.musicDuck = G(1); A.musicLP = F('lowpass', 20000, 0.5);
      A.music.connect(A.musicDuck); A.musicDuck.connect(A.musicLP);
      A.pre = G(1);
      A.musicLP.connect(A.pre); A.sfx.connect(A.pre); A.amb.connect(A.pre); A.crowd.connect(A.pre);
      // reverb
      A.revIn = G(0.9);
      var rhp = F('highpass', 220, 0.6), conv = ctx.createConvolver(), rlp = F('lowpass', 4200, 0.5);
      conv.buffer = makeIR(sr);
      A.revOut = G(0.55);
      A.revIn.connect(rhp); rhp.connect(conv); conv.connect(rlp); rlp.connect(A.revOut); A.revOut.connect(A.pre);
      // saturación suave + EQ de master + glue + limitador
      var sat = shaper(1.25);
      var hp = F('highpass', 26, 0.6);
      var mud = F('peaking', 280, 0.8); mud.gain.value = -1.5;
      var cut = F('peaking', 3600, 0.55); cut.gain.value = -5;                // recorte 2,5–5 kHz
      var air = F('highshelf', 8000, 0.7); air.gain.value = -3.5;
      var lp = F('lowpass', 15000, 0.5);
      var glue = ctx.createDynamicsCompressor();
      glue.threshold.value = -16; glue.knee.value = 14; glue.ratio.value = 2.6; glue.attack.value = 0.012; glue.release.value = 0.22;
      A.master = G(vol.master);
      var lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -2.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.08;
      A.pre.connect(sat); sat.connect(hp); hp.connect(mud); mud.connect(cut); cut.connect(air); air.connect(lp);
      lp.connect(glue); glue.connect(A.master); A.master.connect(lim); lim.connect(ctx.destination);
      A.out = lim; A.softCurve = curve(1.6); A.kickCurve = curve(2.2);
      // ambiente nocturno: ruido marrón filtrado, siempre listo (apagado en menú)
      var bed = ctx.createBufferSource(); bed.buffer = A.brown; bed.loop = true;
      var bedLP = F('lowpass', 380, 0.5); A.bedG = G(0);
      var bedHP = F('highpass', 60, 0.6); bed.connect(bedHP); bedHP.connect(bedLP); bedLP.connect(A.bedG); A.bedG.connect(A.amb); bed.start();
      var bedLfo = ctx.createOscillator(), bedLfoG = G(0.03); bedLfo.frequency.value = 0.07;
      bedLfo.connect(bedLfoG); bedLfoG.connect(A.bedG.gain); bedLfo.start();
      // viento suave de ciudad: ruido marrón en banda angosta, respira muy lento (nunca agudo)
      var wnd = ctx.createBufferSource(); wnd.buffer = A.brown; wnd.loop = true;
      var wBP = F('bandpass', 260, 0.45), wLP = F('lowpass', 700, 0.5); A.windG = G(0);
      wnd.connect(wBP); wBP.connect(wLP); wLP.connect(A.windG); A.windG.connect(A.amb); wnd.start(0, 1.3);
      var wLfo = ctx.createOscillator(), wLfoG = G(110); wLfo.frequency.value = 0.045; wLfo.connect(wLfoG); wLfoG.connect(wBP.frequency); wLfo.start();
      var wLfo2 = ctx.createOscillator(), wLfoG2 = G(0.02); wLfo2.frequency.value = 0.09; wLfo2.connect(wLfoG2); wLfoG2.connect(A.windG.gain); wLfo2.start();
      // murmullo lejano / de la cola (cerca de un boliche)
      var mur = ctx.createBufferSource(); mur.buffer = A.noise; mur.loop = true;
      var mBP = F('bandpass', 620, 0.6), mLP = F('lowpass', 1400, 0.5); A.murG = G(0);
      mur.connect(mBP); mBP.connect(mLP); mLP.connect(A.murG); A.murG.connect(A.crowd); mur.start(0, 0.7);
      var mLfo = ctx.createOscillator(), mLfoG = G(180); mLfo.frequency.value = 0.31; mLfo.connect(mLfoG); mLfoG.connect(mBP.frequency); mLfo.start();
      built = true;
      return true;
    } catch (e) { failed = true; return false; }
  }

  function ensure() {
    if (built) return true;
    if (failed || !AC) return false;
    try {
      if (!ctx) ctx = new AC({ latencyHint: 'interactive' });
    } catch (e) { try { ctx = new AC(); } catch (e2) { failed = true; return false; } }
    if (!build()) return false;
    T0 = now() + 0.05; nextN = 0;
    startTimer();
    if (want) startMode(want);
    return true;
  }
  function resumeCtx() { try { if (ctx && ctx.state !== 'running' && ctx.resume) ctx.resume(); } catch (e) { /* nada */ } }
  function startTimer() { if (timer) clearInterval(timer); timer = setInterval(tick, 30); }

  /* ============================== armonía y estructura ============================== */
  var CH = {                                            // todo en La menor / Do mayor: los boliches armonizan si se mezclan
    Am7: { n: [57, 60, 64, 67], r: 45 }, Dm7: { n: [57, 60, 62, 65], r: 50 }, Fm7: { n: [53, 57, 60, 64], r: 41 },
    G7: { n: [55, 59, 62, 65], r: 43 }, C7: { n: [55, 60, 64, 71], r: 48 }, Em7: { n: [55, 59, 62, 64], r: 40 }, E7: { n: [56, 59, 62, 64], r: 40 }
  };
  var PROG = {
    techno: [['Am7', 'Am7', 'Am7', 'G7'], ['Am7', 'Am7', 'Fm7', 'G7']],
    house: [['Am7', 'Dm7', 'G7', 'C7'], ['Fm7', 'G7', 'Am7', 'Am7']],
    disco: [['Am7', 'Fm7', 'C7', 'G7'], ['Dm7', 'G7', 'C7', 'E7']],
    deep: [['Am7', 'Fm7', 'Dm7', 'Em7'], ['Fm7', 'C7', 'Dm7', 'E7']],
    menu: [['Fm7', 'C7', 'Dm7', 'Am7'], ['Am7', 'Fm7', 'G7', 'Em7']],
    lounge: [['Fm7', 'C7', 'Dm7', 'Am7'], ['Am7', 'Fm7', 'G7', 'Em7']]
  };
  function section(bar) {                               // ciclo de 16 compases: intro -> filtros abren -> aire -> break de 1 compás
    var b = bar % 16;
    return { b: b, v: (bar >> 3) & 1, alt: (bar >> 4) & 1, brk: b === 15, fill: b === 7, hat: b >= 1, keys: (b >= 4 && b < 8) || (b >= 10 && b < 15) };
  }
  function cutMul(bar, s) {                             // apertura de filtro (0.3..1)
    var b = bar % 16 + s / 16;
    if (b >= 15) return 1 - 0.7 * Math.sin(Math.PI * (b - 15));
    return 0.52 + 0.48 * sstep(0, 9, b);
  }

  /* Estilos. kick: barrido de tono; bass: saw+sub por pasa-bajos; pad: sierras desafinadas; keys: acordes cortos. */
  var STY = {
    techno: {
      trim: 0.95, duck: 0.3, swing: 0, riser: 0.5,
      kick: { f0: 190, f1: 46, pd: 0.055, dec: 0.3, g: 0.285, click: 0.22 },
      bass: { type: 'sawtooth', cut: [520, 150], env: 0.09, g: 0.084, sub: 0.1258, rel: 0.02, gl: 0.002, sat: 1.8, oct: -12 },
      pad: { type: 'sawtooth', cut: 520, g: 0.07, att: 0.5, det: 9, oct: -12 },
      keys: { type: 'sawtooth', cut: [1500, 700], g: 0.1875, dec: 0.1, rel: 0.09, oct: 0, delay: 0.3 },
      hat: { o: 0.21, c: 0.112 }, clap: 0.7,
      bassPat: function (sec) { var p = [], s, off; for (s = 1; s < 16; s++) { if (s % 4 === 0) continue; off = 0; if (sec.v && (s === 7 || s === 15)) off = 12; else if (sec.v && s === 11) off = 7; p.push([s, off, 0.7, 0.9]); } return p; },
      keysPat: function (sec) { return sec.v ? [[3, 0.9], [7, 0.9], [10, 0.9], [14, 0.6]] : [[3, 0.9], [6, 0.9], [11, 0.9]]; },
      hats: function (s, sec, n) { if (!sec.hat) return null; if (s % 4 === 2) return { o: 1 }; if (s & 1) return { c: 0.7 + 0.6 * hv(n) }; return null; },
      claps: function (s, sec) { return s === 12 || (s === 4 && sec.v) ? 1 : 0; }
    },
    house: {
      trim: 0.95, duck: 0.38, swing: 0.07, riser: 0.45,
      kick: { f0: 150, f1: 49, pd: 0.065, dec: 0.27, g: 0.3015, click: 0.15 },
      bass: { type: 'sawtooth', cut: [700, 190], env: 0.12, g: 0.0997, sub: 0.1396, rel: 0.03, gl: 0.012, sat: 1.7, oct: -12 },
      pad: { type: 'sawtooth', cut: 620, g: 0.0765, att: 0.4, det: 8, oct: 0 },
      keys: { type: 'sawtooth', cut: [2300, 900], g: 0.152, dec: 0.13, rel: 0.12, oct: 12, delay: 0.26 },
      hat: { o: 0.195, c: 0.09 }, clap: 0.7,
      bassPat: function (sec) { return sec.v ? [[2, 0, 0.9, 1], [3, 12, 0.8, 0.7], [6, 0, 0.9, 0.9], [7, 7, 1.6, 0.8], [10, 0, 0.9, 1], [11, 12, 0.8, 0.7], [14, 7, 0.9, 0.9], [15, 0, 0.8, 0.7]] : [[2, 0, 1.8, 1], [6, 0, 0.9, 0.9], [7, 7, 0.8, 0.7], [10, 0, 1.8, 1], [13, 12, 0.8, 0.7], [14, 0, 0.9, 0.9]]; },
      keysPat: function (sec) { return sec.v ? [[2, 1.2], [6, 0.8], [7, 1.2], [10, 1.2], [13, 0.9]] : [[2, 1.2], [5, 1.4], [7, 1.4], [10, 1.2], [13, 0.9]]; },
      hats: function (s, sec, n) { if (!sec.hat) return null; if (s % 4 === 2) return { o: 1 }; if (s & 1) return { c: 0.6 + 0.8 * hv(n) }; return null; },
      claps: function (s) { return s === 4 || s === 12 ? 1 : 0; }
    },
    disco: {
      trim: 0.9, duck: 0.45, swing: 0.05, riser: 0.4,
      kick: { f0: 145, f1: 52, pd: 0.05, dec: 0.22, g: 0.3485, click: 0.18 },
      bass: { type: 'sawtooth', cut: [900, 320], env: 0.1, g: 0.0809, sub: 0.1062, rel: 0.02, gl: 0.004, sat: 1.5, oct: -12 },
      pad: { type: 'sawtooth', cut: 1100, g: 0.08, att: 0.45, det: 12, oct: 0, vib: 5.2 },
      keys: { type: 'square', cut: [2000, 1000], g: 0.112, dec: 0.08, rel: 0.07, oct: 0, delay: 0.2 },
      hat: { o: 0.21, c: 0.105 }, clap: 0.72,
      bassPat: function (sec) { var p = [], s; for (s = 0; s < 16; s += 2) { var up = (s / 2) % 2; var off = up ? 12 : 0; if (s === 14 && sec.v) off = 7; p.push([s, off, 1.6, up ? 0.8 : 1]); } return p; },
      keysPat: function (sec) { return sec.v ? [[2, 0.8], [3, 0.8], [10, 0.8], [11, 0.8]] : [[2, 0.8], [3, 0.8], [6, 0.8], [7, 0.8], [10, 0.8], [11, 0.8], [14, 0.8], [15, 0.8]]; },
      hats: function (s, sec, n) { if (!sec.hat) return null; if (s % 4 === 2) return { o: 1 }; if (s & 1) return { c: 0.6 + 0.6 * hv(n) }; return null; },
      claps: function (s) { return s === 4 || s === 12 ? 1 : 0; }
    },
    deep: {
      trim: 1.0, duck: 0.5, swing: 0.1, riser: 0.35,
      kick: { f0: 125, f1: 51, pd: 0.07, dec: 0.26, g: 0.2975, click: 0.08 },
      bass: { type: 'sawtooth', cut: [420, 160], env: 0.16, g: 0.0948, sub: 0.168, rel: 0.05, gl: 0.012, sat: 1.4, oct: -12 },
      pad: { type: 'sawtooth', cut: 780, g: 0.0715, att: 0.7, det: 10, oct: 0 },
      keys: { type: 'sawtooth', cut: [1900, 750], g: 0.13, dec: 0.4, rel: 0.4, oct: 0, delay: 0.34 },
      hat: { o: 0.16, c: 0.08 }, clap: 0.525,
      bassPat: function (sec) { return sec.v ? [[3, 0, 1.8, 1], [7, 7, 1.0, 0.8], [10, 0, 2.2, 1], [14, 12, 0.9, 0.7]] : [[2, 0, 2.2, 1], [6, 0, 1.2, 0.9], [9, 7, 1.0, 0.7], [12, 0, 2.2, 1]]; },
      keysPat: function (sec) { return sec.v ? [[0, 5.5], [8, 6]] : [[0, 5.5], [6, 3.6], [10, 4.6]]; },
      hats: function (s, sec, n) { if (!sec.hat) return null; if (s % 4 === 2) return { o: 1 }; if (s & 1) return { c: 0.5 + 0.7 * hv(n) }; return null; },
      claps: function (s) { return s === 4 || s === 12 ? 1 : 0; }
    }
  };
  STY.menu = {                                          // loop house tranquilo para el menú
    trim: 0.9, duck: 0.55, swing: 0.1, riser: 0, noBreak: true,
    kick: { f0: 118, f1: 50, pd: 0.07, dec: 0.22, g: 0.275, click: 0.04 },
    bass: { type: 'sawtooth', cut: [380, 150], env: 0.16, g: 0.088, sub: 0.176, rel: 0.05, gl: 0.012, sat: 1.3, oct: -12 },
    pad: { type: 'sawtooth', cut: 700, g: 0.075, att: 0.8, det: 10, oct: 0 },
    keys: { type: 'sawtooth', cut: [1900, 800], g: 0.11, dec: 0.45, rel: 0.45, oct: 0, delay: 0.36 },
    hat: { o: 0.2, c: 0.1 }, clap: 0.8,
    bassPat: STY.deep.bassPat, keysPat: STY.deep.keysPat,
    hats: function (s, sec, n) { if (s % 4 === 2) return { o: 1 }; if ((s & 1) && hv(n) > 0.4) return { c: 0.6 }; return null; },
    claps: function (s) { return s === 12 ? 1 : 0; }
  };
  STY.lounge = {                                        // pad + teclas muy suaves para la vidriera de la tienda (sin bombo ni bajo)
    trim: 0.5, duck: 1, swing: 0, riser: 0, noBreak: true, noKick: true,
    kick: { f0: 100, f1: 50, pd: 0.07, dec: 0.2, g: 0, click: 0 },
    bass: STY.deep.bass,
    pad: { type: 'sawtooth', cut: 560, g: 0.06, att: 1.0, det: 9, oct: 0 },
    keys: { type: 'triangle', cut: [1300, 650], g: 0.1, dec: 0.5, rel: 0.5, oct: 0, delay: 0.4 },
    hat: { o: 0, c: 0 }, clap: 0,
    bassPat: function () { return []; }, keysPat: STY.deep.keysPat,
    hats: function () { return null; }, claps: function () { return 0; }
  };

  /* ============================== instancia de boliche (persistente) ============================== */
  function startInst(style, id) {
    var S = STY[style] || STY.house, c = { S: S, style: STY[style] ? style : 'house', id: id, dead: false, lite: false, layers: true };
    c.mix = G(0); c.lp = F('lowpass', 500, 0.6); c.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    c.mix.connect(c.lp);
    if (c.pan) { c.lp.connect(c.pan); c.pan.connect(A.music); } else c.lp.connect(A.music);
    c.rev = G(0.15); c.lp.connect(c.rev); c.rev.connect(A.revIn);
    c.drum = G(1); c.drum.connect(c.mix);
    c.mel = G(1); c.sc = G(1); c.mel.connect(c.sc); c.sc.connect(c.mix);
    // kick: un osc por golpe (fase siempre igual) -> saturador propio
    c.kBus = G(1); c.kSat = ctx.createWaveShaper(); c.kSat.curve = A.kickCurve; c.kBus.connect(c.kSat); c.kSat.connect(c.drum);
    // ruido persistente: click del bombo, hats, claps, riser
    c.nz = ctx.createBufferSource(); c.nz.buffer = A.noise; c.nz.loop = true;
    c.clG = G(0); var clLP = F('lowpass', 3200, 0.5); c.nz.connect(clLP); clLP.connect(c.clG); c.clG.connect(c.drum);
    if (c.layers) {
      c.hG = G(0); var hBP = F('bandpass', 8800, 0.45); c.nz.connect(hBP); hBP.connect(c.hG); c.hG.connect(c.drum);
      c.cG = G(0); var cBP = F('bandpass', 1500, 0.8); c.nz.connect(cBP); cBP.connect(c.cG); c.cG.connect(c.drum);
      c.cRev = G(0.5); c.cG.connect(c.cRev); c.cRev.connect(A.revIn);
      if (S.riser) {
        c.rG = G(0); c.rBP = F('bandpass', 350, 0.7); c.nz.connect(c.rBP); c.rBP.connect(c.rG); c.rG.connect(c.mel);
      }
    }
    c.nz.start(0, Math.random() * 1.5);
    // bajo: saw + sub -> pasa-bajos -> saturación
    var B = S.bass;
    c.b1 = ctx.createOscillator(); c.b1.type = B.type; c.b2 = ctx.createOscillator(); c.b2.type = 'sine';
    c.b1.frequency.value = c.b2.frequency.value = 55;
    var b1g = G(B.g), b2g = G(B.sub * 0.55);
    c.bLP = F('lowpass', B.cut[1], 1.0); c.bG = G(0); c.bSat = shaper(B.sat);
    c.b1.connect(b1g); c.b2.connect(b2g); b1g.connect(c.bLP); b2g.connect(c.bG); c.bLP.connect(c.bG); c.bG.connect(c.bSat); c.bSat.connect(c.mel);
    c.b1.start(); c.b2.start();
    c.bcm = 1; c.kcm = 1;
    if (c.layers) {
      var P = S.pad, i;
      c.pLv = G(1); c.pLP = F('lowpass', P.cut, 0.6); c.pG = G(0); c.pOsc = [];
      c.pLP.connect(c.pG); c.pG.connect(c.pLv); c.pLv.connect(c.mel);
      var lg = null;
      if (P.vib) { c.lfo = ctx.createOscillator(); c.lfo.frequency.value = P.vib; lg = G(7); c.lfo.connect(lg); c.lfo.start(); }
      for (i = 0; i < 8; i++) {
        var o = ctx.createOscillator(); o.type = P.type; o.frequency.value = 220; o.detune.value = (i & 1 ? 1 : -1) * P.det * (1 + 0.25 * (i >> 1));
        if (lg) lg.connect(o.detune);
        var og = G(0.5); o.connect(og); og.connect(c.pLP); o.start(); c.pOsc.push(o);
      }
      var K = S.keys;
      c.kLv = G(1); c.kLP = F('lowpass', K.cut[1], 0.8); c.kG = G(0); c.kOsc = [];
      c.kLP.connect(c.kG); c.kG.connect(c.kLv); c.kLv.connect(c.mel);
      c.kRev = G(K.delay * 0.5); c.kG.connect(c.kRev); c.kRev.connect(A.revIn);
      for (var j = 0; j < 4; j++) { var ko = ctx.createOscillator(); ko.type = K.type; ko.frequency.value = 330; ko.detune.value = (j - 1.5) * 3; ko.connect(c.kLP); ko.start(); c.kOsc.push(ko); }
    }
    ALL.push(c);
    return c;
  }
  function killInst(c) {                                // fade + liberar nodos
    if (c.dead) return;
    c.dead = true;
    var t = now(); c.mix.gain.cancelScheduledValues(t); c.mix.gain.setTargetAtTime(0, t, 0.08);
    setTimeout(function () {
      var i = ALL.indexOf(c); if (i >= 0) ALL.splice(i, 1);
      var all = [c.nz, c.b1, c.b2, c.lfo].concat(c.pOsc || [], c.kOsc || []);
      for (var k = 0; k < all.length; k++) if (all[k]) { try { all[k].stop(); } catch (e) { /* nada */ } }
      try { c.mix.disconnect(); c.lp.disconnect(); c.rev.disconnect(); if (c.pan) c.pan.disconnect(); } catch (e2) { /* nada */ }
    }, 700);
  }
  function setInst(c, level, cutoff, pan, rev, lite, immediate) {
    var t = now(), tc = 0.12;
    if (immediate) {
      c.mix.gain.setValueAtTime(level, t); c.lp.frequency.setValueAtTime(cutoff, t); if (c.pan) c.pan.pan.setValueAtTime(pan, t); c.rev.gain.setValueAtTime(rev, t);
    } else {
      c.mix.gain.setTargetAtTime(level, t, tc); c.lp.frequency.setTargetAtTime(cutoff, t, tc);
      if (c.pan) c.pan.pan.setTargetAtTime(pan, t, 0.1); c.rev.gain.setTargetAtTime(rev, t, 0.2);
    }
    if (c.layers && (lite !== c.lite || immediate)) {
      c.lite = lite; var v = lite ? 0 : 1;
      if (immediate) { c.pLv.gain.setValueAtTime(v, t); c.kLv.gain.setValueAtTime(v, t); }
      else { c.pLv.gain.setTargetAtTime(v, t, 0.4); c.kLv.gain.setTargetAtTime(v, t, 0.4); }
    }
  }

  /* ---- voces de una instancia ---- */
  function kickHit(c, t, vel) {
    var k = c.S.kick, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(k.f0, t); o.frequency.exponentialRampToValueAtTime(k.f1, t + k.pd);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(k.g * vel, t + 0.002);
    g.gain.setTargetAtTime(0, t + 0.004, k.dec / 3.4);
    o.connect(g); g.connect(c.kBus); o.start(t); o.stop(t + k.dec + 0.25);
    if (k.click) { var cg = c.clG.gain; cg.setTargetAtTime(k.click * vel, t, 0.0008); cg.setTargetAtTime(0, t + 0.004, 0.003); }
    // sidechain: baja bajo/pads/teclas y los deja volver
    var s = c.sc.gain; s.setValueAtTime(c.S.duck, t); s.linearRampToValueAtTime(1, t + 0.26);
  }
  function bassNote(c, t, midi, dur, vel) {
    var B = c.S.bass, f = mtof(midi), tcg = B.gl;
    c.b1.frequency.setTargetAtTime(f, t, tcg); c.b2.frequency.setTargetAtTime(f, t, tcg);
    var g = c.bG.gain; g.setTargetAtTime(vel, t, 0.006); g.setTargetAtTime(0, t + dur, B.rel);
    var fr = c.bLP.frequency; fr.setTargetAtTime(B.cut[0] * c.bcm, t, 0.004); fr.setTargetAtTime(B.cut[1] * c.bcm, t + 0.025, B.env);
  }
  function hatHit(c, t, open, g) {
    var p = c.hG.gain; p.setTargetAtTime(g, t, 0.0008); p.setTargetAtTime(0, t + (open ? 0.03 : 0.006), open ? 0.05 : 0.011);
  }
  function clapHit(c, t, g) {
    var p = c.cG.gain, off = [0, 0.011, 0.023], i;
    for (i = 0; i < 3; i++) { p.setTargetAtTime(g * (i === 2 ? 1 : 0.65), t + off[i], 0.0012); if (i < 2) p.setTargetAtTime(0, t + off[i] + 0.004, 0.005); }
    p.setTargetAtTime(0, t + 0.029, 0.065);
  }
  function chordPad(c, ch, t, bar, sec) {
    var P = c.S.pad, i, f;
    var lvl = P.g * (sec.brk ? 1.5 : 1);
    for (i = 0; i < 8; i++) {
      f = mtof(ch.n[i >> 1] + (P.oct || 0));
      c.pOsc[i].frequency.setTargetAtTime(f, t, 0.06);
    }
    var g = c.pG.gain; g.setTargetAtTime(lvl, t, P.att / 3);
    g.setTargetAtTime(lvl * 0.5, t + BAR - 0.5, 0.18);          // respira antes del próximo acorde
    c.pLP.frequency.setTargetAtTime(P.cut * (0.45 + 0.55 * cutMul(bar, 0)) * (sec.brk ? 1.4 : 1), t, 0.25);
  }
  function keysHit(c, t, ch, vel) {
    var K = c.S.keys, i;
    for (i = 0; i < 4; i++) c.kOsc[i].frequency.setValueAtTime(mtof(ch.n[i] + (K.oct || 0)), t);
    var g = c.kG.gain; g.setTargetAtTime(K.g * vel, t, 0.003);
    g.setTargetAtTime(0, t + 0.012, K.dec);
    var fr = c.kLP.frequency, cm = c.kcm || 1;
    fr.setTargetAtTime(K.cut[0] * cm, t, 0.003); fr.setTargetAtTime(K.cut[1] * cm, t + 0.015, K.dec * 0.7);
  }
  function instStep(c, n, t) {
    var S = c.S, s = n & 15, bar = n >> 4, sec = section(bar), i;
    if (S.noBreak) { sec.brk = false; sec.fill = false; sec.hat = true; sec.keys = bar % 8 >= 2; }
    var ch = CH[PROG[c.style][sec.alt][bar % 4]], ts = (S.swing && (s & 1)) ? t + S.swing * STEP : t;
    // automatización de filtros cada negra
    if (s % 4 === 0 && c.pLP) {
      var cm = cutMul(bar, s);
      c.kcm = 0.55 + 0.45 * cm; c.bcm = 0.7 + 0.3 * cm;
      if (s !== 0) c.pLP.frequency.setTargetAtTime(S.pad.cut * (0.45 + 0.55 * cm) * (sec.brk ? 1.4 : 1), t, 0.25);
    }
    if (s === 0 && c.pOsc && !DBG.pad) chordPad(c, ch, t, bar, sec);
    // bombo
    var kickOn = !sec.brk && (s & 3) === 0 && !(sec.fill && s === 12);
    if (kickOn && !S.noKick && !DBG.kick) kickHit(c, t, s === 0 && bar % 16 === 0 && bar ? 1.12 : 1);
    // bajo
    if (!sec.brk && !DBG.bass) {
      var pat = S.bassPat(sec);
      for (i = 0; i < pat.length; i++) if (pat[i][0] === s) bassNote(c, ts, ch.r + S.bass.oct + pat[i][1], pat[i][2] * STEP, pat[i][3]);
    }
    if (c.lite || !c.layers) return;
    // hats
    var h = S.hats(s, sec, n);
    if (h && !DBG.hats) { if (h.o) hatHit(c, ts, true, S.hat.o); else hatHit(c, ts, false, S.hat.c * h.c); }
    // claps (+ redoble en el break)
    var cl = S.claps(s, sec);
    if (sec.brk && S.riser) { if (s >= 8 && (s % 2 === 0 || s >= 12)) clapHit(c, t, S.clap * (0.25 + 0.75 * (s - 8) / 7)); }
    else if (sec.fill && s >= 12 && S.riser) clapHit(c, t, S.clap * (0.5 + 0.12 * (s - 12)));
    else if (cl && !DBG.clap) clapHit(c, t, S.clap * cl);
    // riser del break
    if (sec.brk && s === 0 && c.rG) {
      c.rBP.frequency.setValueAtTime(350, t); c.rBP.frequency.exponentialRampToValueAtTime(3000, t + BAR);
      c.rG.gain.setTargetAtTime(S.riser * 0.35, t, 0.7); c.rG.gain.setTargetAtTime(0, t + BAR - 0.01, 0.04);
    }
    // teclas
    if (c.kOsc && sec.keys && !DBG.keys) {
      var kp = S.keysPat(sec);
      for (i = 0; i < kp.length; i++) if (kp[i][0] === s) keysHit(c, ts, ch, 1);
    }
  }

  /* ============================== reloj / scheduler ============================== */
  function scheduleUntil(horizon) {
    var guard = 0;
    while (T0 + nextN * STEP < horizon && guard++ < 64) {
      var t = T0 + nextN * STEP;
      for (var i = 0; i < ALL.length; i++) if (!ALL[i].dead) instStep(ALL[i], nextN, t);
      nextN++;
    }
  }
  function tick() {
    if (!built || !ctx || ctx.state !== 'running') return;
    var t = now();
    if (T0 + nextN * STEP < t - 0.25) nextN = Math.ceil((t - T0) / STEP) + 1;   // nos atrasamos (pestaña dormida): saltar
    if (!ALL.length) { nextN = Math.max(nextN, Math.ceil((t - T0) / STEP)); return; }   // sin boliches a la vista: no programar voces
    scheduleUntil(t + 0.2);
  }
  function stepPhase() {                                // posición en pasos (float) del reloj musical
    var real = ctx && built;
    return ((real ? now() : performance.now() / 1000) - (real ? T0 : 0)) / STEP;
  }

  /* ============================== modos ============================== */
  function startMode(m) {
    mode = m;
    if (!built) return;
    var t = now(), k;
    if (m === 'menu') {
      for (k in CS) if (CS[k].inst) { killInst(CS[k].inst); CS[k].inst = null; }
      if (storeS && storeS.inst) { killInst(storeS.inst); storeS.inst = null; }
      A.bedG.gain.setTargetAtTime(0, t, 0.3); A.murG.gain.setTargetAtTime(0, t, 0.3); A.windG.gain.setTargetAtTime(0, t, 0.3);
      if (!menuI || menuI.dead) { menuI = startInst('menu', 'menu'); setInst(menuI, 0, 6500, 0, 0.22, false, true); }
      menuI.mix.gain.setTargetAtTime(STY.menu.trim, t, 0.4);
    } else if (m === 'play') {
      if (menuI) { killInst(menuI); menuI = null; }
      setAmbience(0, true);
    }
  }

  /* ============================== update por frame ============================== */
  function update(sim, dt, camH) {
    if (!sim || !isFinite(sim.x) || !isFinite(sim.z)) return;
    lastSim = sim; dt = dt || 0;
    uAcc += dt;
    if (doorT > 0) doorT -= dt;                          // baile de puerta: 5 s de "el boliche sube"
    if (dt > 0 && uAcc < 0.05) { if (built && mode === 'play') ambient(sim, dt); return; }   // parámetros de audio a ~20 Hz
    var dtA = uAcc || dt; uAcc = 0;
    var i, c, maxAud = 0;
    var fx = Math.sin(camH || 0), fz = Math.cos(camH || 0), rx = -fz, rz = fx;      // derecha de la cámara en (x,z)
    for (i = 0; i < clubsList.length; i++) {
      c = clubsList[i];
      var st = CS[c.id] || (CS[c.id] = { id: c.id, aud: 0, focus: 0, inst: null, quiet: 0, fresh: true });
      var door = c.door || c, dx = door.x - sim.x, dz = door.z - sim.z, d = Math.sqrt(dx * dx + dz * dz);
      var aud = Math.pow(1 - clamp((d - 2.5) / (HEAR - 2.5), 0, 1), 2);
      var dn = (sim.dance && sim.dance.kind === 'door' && sim.dance.clubId === c.id) || (doorT > 0 && doorClub === c.id) ? 1 : 0;
      st.focus += (dn - st.focus) * (dtA > 0 ? 1 - Math.exp(-dtA * 3) : 1);
      st.aud = aud; st.d = d; maxAud = Math.max(maxAud, aud * (1 - 0.3 * st.focus));
      if (!built || mode !== 'play') continue;
      if (!st.inst && aud > 0.012) { st.inst = startInst(c.music || 'house', c.id); st.fresh = true; st.quiet = 0; }
      if (st.inst) {
        var lev = clamp(aud * (1 + 0.4 * st.focus), 0, 1.4) * STY[st.inst.style].trim;
        var cut = clamp(430 * Math.pow(22, Math.pow(aud, 0.6)) * (1 + 0.8 * st.focus), 400, 16000);
        var pan = d > 0.5 ? clamp((dx * rx + dz * rz) / d * Math.min(1, d / 6) * 0.9, -0.9, 0.9) : 0;
        setInst(st.inst, lev, cut, pan, 0.07 + 0.3 * (1 - aud), aud < 0.14, st.fresh);
        st.fresh = false;
        if (aud < 0.006) { st.quiet += dtA; if (st.quiet > 2) { killInst(st.inst); st.inst = null; } } else st.quiet = 0;
      }
    }
    // lounge de la tienda (opcional): sólo a < 8 m de la vidriera
    var sAud = 0;
    if (storeWin) {
      var sdx = storeWin.x - sim.x, sdz = storeWin.z - sim.z, sd = Math.sqrt(sdx * sdx + sdz * sdz);
      sAud = sd < LOUNGE ? Math.pow(1 - clamp((sd - 1) / (LOUNGE - 1), 0, 1), 2) : 0;
      if (!storeS) storeS = { inst: null, quiet: 0, fresh: true };
      storeS.aud = sAud;
      if (built && mode === 'play') {
        if (!storeS.inst && sAud > 0.02) { storeS.inst = startInst('lounge', 'store'); storeS.fresh = true; storeS.quiet = 0; }
        if (storeS.inst) {
          setInst(storeS.inst, sAud * STY.lounge.trim, 700 + 1900 * Math.sqrt(sAud), 0, 0.2 + 0.3 * (1 - sAud), false, storeS.fresh);
          storeS.fresh = false;
          if (sAud < 0.01) { storeS.quiet += dtA; if (storeS.quiet > 2) { killInst(storeS.inst); storeS.inst = null; } } else storeS.quiet = 0;
        }
      }
    }
    lastMaxAud = maxAud;
    if (!built || mode !== 'play') return;
    setAmbience(Math.max(maxAud, 0.5 * sAud), false);
    ambient(sim, dt);
  }
  /* ambiente de ciudad: siempre presente y bajo (~ -30 dBFS); cede un poco cuando suena un boliche */
  function setAmbience(near, immediate) {
    if (!built || paused) return;
    var t = now(), tc = immediate ? 0.8 : 0.5;
    A.bedG.gain.setTargetAtTime(AMB_BED * (1 - 0.5 * near), t, tc);
    A.windG.gain.setTargetAtTime(AMB_WIND * (1 - 0.6 * near), t, tc);
    A.murG.gain.setTargetAtTime(AMB_MUR + 0.05 * Math.pow(near, 1.5), t, tc);
  }
  function ambient(sim, dt) {
    if (paused || dt <= 0) return;
    // pasos suaves
    if (sim.grounded && sim.moving && sim.speed > 0.6 && !sim.dance) {
      stepTimer -= dt;
      if (stepTimer <= 0) { footstep(sim.speed); stepTimer = clamp(0.66 - sim.speed * 0.075, 0.24, 0.6); }
    } else if (stepTimer > 0.1) stepTimer = 0.1;
    // autos lejanos de vez en cuando
    carTimer -= dt;
    if (carTimer <= 0) { carTimer = rnd(7, 16); carPass(); }
  }

  /* ============================== efectos ============================== */
  function canSfx(prio) { return sfxVoices < (prio ? MAX_PRIO : MAX_SFX); }
  function trackSfx(node) { sfxVoices++; node.onended = function () { sfxVoices--; }; }
  function route(node, pan, send, bus) {
    var tail = node;
    if (pan && ctx.createStereoPanner) { var p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); tail.connect(p); tail = p; }
    tail.connect(bus || A.sfx);
    if (send) { var r = G(send); tail.connect(r); r.connect(A.revIn); }
  }
  function tone(t, o) {                                 // oscilador de un golpe: sine/triangle/saw con pasa-bajos y envolvente suave
    if (!canSfx(o.prio)) return;
    var s = ctx.createOscillator(), g = ctx.createGain(), a = Math.max(o.a || 0, 0.006), tail = s;
    s.type = o.type || 'sine'; s.frequency.setValueAtTime(o.f, t);
    if (o.f2) s.frequency.exponentialRampToValueAtTime(o.f2, t + (o.fd || o.d));
    if (o.det) s.detune.value = o.det;
    if (o.lp) { var l = F('lowpass', o.lp, 0.6); tail.connect(l); tail = l; }
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.g, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.d);
    tail.connect(g); route(g, o.pan, o.send, o.bus);
    s.start(t); s.stop(t + a + o.d + 0.05); trackSfx(s);
  }
  function noise(t, o) {                                // golpe de ruido filtrado
    if (!canSfx(o.prio)) return;
    var s = ctx.createBufferSource(); s.buffer = A.noise;
    var f = F(o.type || 'bandpass', o.f, o.q || 0.8), g = ctx.createGain(), a = Math.max(o.a || 0, 0.006), dur = a + o.d + 0.05;
    f.frequency.setValueAtTime(o.f, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.fd || o.d));
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.g, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.d);
    s.connect(f); f.connect(g); route(g, o.pan, o.send, o.bus);
    s.start(t, rnd(0, Math.max(0, A.noise.duration - dur - 0.1))); s.stop(t + dur); trackSfx(s);
  }
  function duckMusic(depth, hold, rel) {
    var t = now(), g = A.musicDuck.gain;
    g.cancelScheduledValues(t); g.setTargetAtTime(depth, t, 0.04); g.setTargetAtTime(1, t + hold, rel || 0.35);
  }
  function nextGrid(tmin) { var k = Math.ceil((tmin - T0) / STEP); return T0 + k * STEP; }

  function footstep(speed) {
    var t = now() + 0.004; stepSide = -stepSide;
    var g = 0.05 + 0.012 * Math.min(speed, 6);
    noise(t, { f: 650, f2: 380, q: 0.6, g: g * 1.4, d: 0.07, type: 'lowpass', pan: stepSide * 0.12 });
    tone(t, { f: 130, f2: 68, g: g * 1.1, d: 0.09, pan: stepSide * 0.1 });
  }
  function carPass() {
    var t = now() + 0.05, dir = Math.random() < 0.5 ? -1 : 1, dur = rnd(2.4, 3.6);
    if (!canSfx(false)) return;
    var s = ctx.createBufferSource(); s.buffer = A.brown; s.loop = true;
    var f = F('lowpass', 160, 0.6), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    f.frequency.setValueAtTime(140, t); f.frequency.linearRampToValueAtTime(520, t + dur * 0.5); f.frequency.linearRampToValueAtTime(130, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.032 * (1 - 0.6 * lastMaxAud), t + dur * 0.5); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g);
    if (p) { p.pan.setValueAtTime(-0.8 * dir, t); p.pan.linearRampToValueAtTime(0.8 * dir, t + dur); g.connect(p); p.connect(A.amb); } else g.connect(A.amb);
    s.start(t, rnd(0, 1)); s.stop(t + dur + 0.1); trackSfx(s);
  }
  function chime(t, midi, g, d, pan, send) {            // campanita cálida: seno + triángulo, sin armónicos agudos
    tone(t, { type: 'sine', f: mtof(midi), g: g, d: d, a: 0.006, pan: pan, send: send, prio: true });
    tone(t, { type: 'triangle', f: mtof(midi) * 2, g: g * 0.25, d: d * 0.5, a: 0.006, lp: 4200, pan: pan, send: send * 0.7, prio: true });
  }
  var LETTER = { E: 72, F: 76, X: 79 };
  function evPickup(ev) {
    var t = now() + 0.01, m = LETTER[ev.letter] || 74;
    duckMusic(0.55, 0.25, 0.4);
    chime(t, m, 0.2, 0.55, 0, 0.35); chime(t + 0.075, m + 7, 0.16, 0.6, 0.1, 0.4); chime(t + 0.15, m + 12, 0.13, 0.9, -0.1, 0.5);
    noise(t, { type: 'bandpass', f: 1800, f2: 3000, q: 0.5, g: 0.035, d: 0.35, a: 0.01, send: 0.4, prio: true });
  }
  function evEfx() {
    var t = now() + 0.02, tb = nextGrid(t + 1.1), rise = tb - t, i;
    duckMusic(0.5, rise + 1.2, 0.5);
    noise(t, { type: 'bandpass', f: 300, f2: 3200, q: 0.6, g: 0.16, d: rise, a: rise * 0.8, send: 0.3, prio: true });
    tone(t, { type: 'triangle', f: 160, f2: 640, g: 0.1, d: rise, a: rise * 0.7, lp: 2000, prio: true, send: 0.3 });
    for (i = 0; i < 4; i++) tone(tb - 0.25 + i * 0.06, { type: 'sine', f: mtof(76 + i * 3), g: 0.05, d: 0.2, a: 0.02, prio: true });
    tone(tb, { f: 120, f2: 40, g: 0.5, d: 0.55, fd: 0.2, prio: true });
    var chord = [57, 64, 69, 72, 76, 83], pans = [-0.4, 0.3, -0.2, 0.2, -0.3, 0.4];
    for (i = 0; i < chord.length; i++) {
      tone(tb, { type: 'sawtooth', f: mtof(chord[i]), det: i % 2 ? 8 : -8, g: 0.045, d: 2.1, a: 0.02, lp: 1700, pan: pans[i], send: 0.5, prio: true });
      chime(tb + 0.1 + i * 0.07, chord[i] + 12, 0.1, 1.1, pans[i] * 0.8, 0.5);
    }
  }
  function evDanceStart(ev) {
    var t = now() + 0.01;
    if (ev && ev.kind === 'door') {
      doorT = DOOR_DANCE; doorClub = ev.clubId || null;
      if (!doorClub) { var bd = 0, k; for (k in CS) if (CS[k].aud > bd) { bd = CS[k].aud; doorClub = k; } }
      tone(t, { f: 90, f2: 48, g: 0.3, d: 0.4, fd: 0.15, prio: true });
      noise(t, { type: 'lowpass', f: 400, f2: 1800, q: 0.5, g: 0.1, d: 0.5, a: 0.2, send: 0.4, prio: true });
      tone(t + 4.4, { f: 120, f2: 46, g: 0.22, d: 0.5, fd: 0.18, prio: true });   // golpe de cierre de la pose final
    } else {
      tone(t, { f: 100, f2: 55, g: 0.15, d: 0.2, fd: 0.08 });
    }
  }
  var PENTA = [69, 72, 74, 76, 79, 81, 84, 86];
  function evDanceMove(ev) {
    var t = nextGrid(now() + 0.02), m = ev && ev.multiplier ? ev.multiplier : 1;
    var idx = (danceCount++ % 5) + Math.min(3, Math.floor((m - 1) * 1.5)), p = PENTA[idx], side = (danceCount & 1) ? -0.3 : 0.3;
    tone(t, { type: 'triangle', f: mtof(p), g: 0.15, d: 0.28, a: 0.005, lp: 3200, pan: side, send: 0.3 });
    tone(t, { type: 'sine', f: mtof(p - 12), g: 0.1, d: 0.2, a: 0.005, pan: side });
    noise(t, { type: 'bandpass', f: 1300, q: 0.9, g: 0.07, d: 0.07, pan: -side });
  }
  function evCombo(ev) {
    var t = now() + 0.01, m = ev && ev.multiplier ? ev.multiplier : 1, base = 72 + Math.min(8, Math.round((m - 1) * 2.5));
    chime(t, base, 0.14, 0.4, -0.15, 0.3); chime(t + 0.08, base + 4, 0.14, 0.4, 0.15, 0.3); chime(t + 0.16, base + 7, 0.14, 0.7, 0, 0.4);
  }
  function evJump() {
    var t = now() + 0.003;
    noise(t, { type: 'lowpass', f: 380, f2: 800, q: 0.5, g: 0.09, d: 0.14, a: 0.02 });
    tone(t, { f: 150, f2: 230, g: 0.07, d: 0.12 });
  }
  function evLand() {
    var t = now() + 0.003;
    noise(t, { type: 'lowpass', f: 520, f2: 260, q: 0.5, g: 0.16, d: 0.1 });
    tone(t, { f: 105, f2: 52, g: 0.2, d: 0.14 });
  }
  function evTimeUp() {
    var t = now() + 0.02, i, n = [76, 72, 67, 64];
    duckMusic(0.35, 1.8, 0.8);
    for (i = 0; i < n.length; i++) chime(t + i * 0.16, n[i], 0.16, 0.9, (i - 1.5) * 0.2, 0.5);
    tone(t + 0.4, { f: 220, f2: 50, g: 0.3, d: 1.0, fd: 0.9, prio: true });
    tone(t, { type: 'sawtooth', f: mtof(45), g: 0.05, d: 1.6, a: 0.05, lp: 700, send: 0.5, prio: true });
  }
  function event(ev) {
    if (!built || muted || !ctx || !ev || paused) return;
    switch (ev.type) {
      case 'pickup': evPickup(ev); break;
      case 'letterNext': chime(now() + 0.01, LETTER[ev.letter] ? LETTER[ev.letter] + 12 : 84, 0.07, 0.35, 0, 0.3); break;
      case 'efx': evEfx(); break;
      case 'danceStart': evDanceStart(ev); break;
      case 'danceMove': evDanceMove(ev); break;
      case 'combo': evCombo(ev); break;
      case 'jump': evJump(); break;
      case 'land': evLand(); break;
      case 'timeUp': evTimeUp(); break;
    }
  }
  function uiSound(name) {
    if (!built || muted || !ctx) return;
    var t = now() + 0.003;
    if (name === 'confirm') { tone(t, { f: mtof(72), g: 0.1, d: 0.12, a: 0.008, lp: 3000 }); tone(t + 0.07, { f: mtof(79), g: 0.1, d: 0.2, a: 0.008, lp: 3000, send: 0.3 }); }
    else if (name === 'back') tone(t, { f: mtof(70), f2: mtof(63), g: 0.09, d: 0.12, a: 0.008, lp: 2600 });
    else tone(t, { f: mtof(76), f2: mtof(74), g: 0.07, d: 0.07, a: 0.006, lp: 3000 });
  }

  /* ============================== beat para el mundo ============================== */
  function beat(clubId) {
    var st = CS[clubId];
    if (!st) return 0;
    var p = stepPhase(), n = Math.floor(p), sec = section(n >> 4);
    var sinceKick = (((p % 4) + 4) % 4) * STEP;         // segundos desde el último bombo (cada 4 pasos)
    var env = Math.exp(-sinceKick / 0.16);
    if (sec.brk) env *= 0.15;
    if (sec.fill && (n & 15) >= 12) env *= 0.3;
    var str = 0.25 + 0.75 * clamp(st.aud * 1.8, 0, 1);
    return clamp(env * str * (1 + 0.15 * (st.focus || 0)), 0, 1);
  }

  /* ============================== mute / API ============================== */
  function applyVols() {
    if (!built) return;
    var t = now();
    A.music.gain.setTargetAtTime(muted ? 0 : vol.music, t, 0.05); A.sfx.gain.setTargetAtTime(muted ? 0 : vol.sfx, t, 0.05);
    A.amb.gain.setTargetAtTime(muted ? 0 : vol.amb, t, 0.05); A.crowd.gain.setTargetAtTime(muted ? 0 : vol.crowd, t, 0.05);
    A.master.gain.setTargetAtTime(vol.master, t, 0.05);
  }
  function setMuted(m) {
    m = !!m; if (m === muted) return;
    muted = m;
    try { localStorage.setItem(LS_KEY, m ? '1' : '0'); } catch (e) { /* nada */ }
    if (!built) { if (!m && gestured) { ensure(); resumeCtx(); } }
    else if (m) {
      applyVols();
      setTimeout(function () { if (muted && ctx && ctx.state === 'running' && ctx.suspend) { try { ctx.suspend(); } catch (e) { /* nada */ } } }, 300);
    } else { resumeCtx(); applyVols(); if (want && mode !== want) startMode(want); }
    dispatchChange();
  }

  var API = {
    init: function () {
      gestured = true;
      if (muted) return false;
      if (!ensure()) return false;
      resumeCtx();
      return ctx.state === 'running';
    },
    menu: function () {
      want = 'menu'; paused = false;
      if (built && !muted) startMode('menu'); else if (built) mode = 'menu';
    },
    play: function (level) {
      want = 'play'; paused = false;
      clubsList = (level && level.clubs) || [];
      for (var k in CS) if (CS[k].inst) killInst(CS[k].inst);
      if (storeS && storeS.inst) killInst(storeS.inst);
      CS = {}; storeS = null; doorT = 0; doorClub = null;
      var sw = level && level.store && level.store.window;
      storeWin = sw && isFinite(sw.x) && isFinite(sw.z) ? sw : null;
      if (built && !muted) startMode('play'); else if (built) mode = 'play';
    },
    pause: function (on) {
      paused = !!on;
      if (!built) return;
      var t = now();
      A.musicLP.frequency.setTargetAtTime(paused ? 520 : 20000, t, paused ? 0.12 : 0.2);
      A.musicDuck.gain.setTargetAtTime(paused ? 0.6 : 1, t, 0.15);
      if (paused) { A.bedG.gain.setTargetAtTime(0.03, t, 0.2); A.windG.gain.setTargetAtTime(0.01, t, 0.2); A.murG.gain.setTargetAtTime(0, t, 0.2); }
      else if (mode === 'play') setAmbience(lastMaxAud, false);
    },
    update: update,
    event: event,
    ui: uiSound,
    beat: beat,
    setMuted: setMuted,
    toggle: function () { setMuted(!muted); return muted; },
    setVolume: function (bus, v) {
      bus = BUS_ALIAS[bus] || bus;
      if (vol[bus] == null) return;
      vol[bus] = clamp(+v, 0, 1.5);
      try { localStorage.setItem(LS_VOL, JSON.stringify(vol)); } catch (e) { /* nada */ }
      applyVols();
    },
    getVolume: function (bus) { bus = BUS_ALIAS[bus] || bus; return vol[bus]; },
    preset: function (name) {
      var P = name === 'normal' ? { master: 0.95, music: 0.9, sfx: 0.95, amb: 0.5, crowd: 0.6 } : DEFAULT_VOL;
      for (var k in P) vol[k] = P[k];
      try { localStorage.setItem(LS_VOL, JSON.stringify(vol)); } catch (e) { /* nada */ }
      applyVols();
    },
    get muted() { return muted; },
    get ready() { return !!(built && ctx && ctx.state === 'running'); },
    get voices() { return sfxVoices + ALL.length; },
    bpm: BPM,
    /* Sólo para pruebas offline (dev/): arma todo sobre un OfflineAudioContext y programa `dur` segundos. */
    __offline: function (octx, cfg) {
      ctx = octx; built = false; failed = false; ALL = []; CS = {}; menuI = null; storeS = null; doorT = 0; doorClub = null; muted = false; paused = false;
      build();
      nextN = Math.round((cfg.startBar || 0) * 16); T0 = -nextN * STEP;
      DBG = cfg.mute || {}; for (var vv in DEFAULT_VOL) vol[vv] = DEFAULT_VOL[vv];
      if (cfg.vol) for (var k in cfg.vol) vol[k] = cfg.vol[k];
      applyVols();
      if (cfg.menu) { want = 'menu'; startMode('menu'); setInst(menuI, STY.menu.trim, 6500, 0, 0.22, false, true); }
      else {
        want = 'play'; clubsList = cfg.level.clubs; storeWin = cfg.level.store ? cfg.level.store.window : null; mode = 'play'; startMode('play');
        update(cfg.sim, 0, cfg.heading || 0);
      }
      scheduleUntil(cfg.dur + 0.5);
      var ev = cfg.events || [], real = now;
      for (var i = 0; i < ev.length; i++) { (function (e) { now = function () { return e.at; }; })(ev[i]); try { event(ev[i].ev); } finally { now = real; } }
      var info = { instances: ALL.length, clubs: {} };
      for (var id in CS) info.clubs[id] = { aud: +CS[id].aud.toFixed(3), d: +CS[id].d.toFixed(1), on: !!CS[id].inst };
      return info;
    }
  };
  window.VS_Audio = API;

  // M = mute (salvo escribiendo en un campo)
  window.addEventListener('keydown', function (e) {
    if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    var tg = e.target, tag = tg && tg.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tg && tg.isContentEditable)) return;
    gestured = true; API.toggle();
  });
  // ahorrar batería: al ocultar la pestaña se suspende el contexto
  document.addEventListener('visibilitychange', function () {
    if (!ctx || !built) return;
    if (document.hidden) { try { ctx.suspend(); } catch (e) { /* nada */ } }
    else if (!muted) resumeCtx();
  });
})();
