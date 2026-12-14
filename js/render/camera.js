/* VS_Camera — cámara en tercera persona de EFX Night Run.  v4
 * VS_Camera.create(threeCamera) -> cam;  cam.reset(simState);  cam.update(simState, dt)
 * Detrás y arriba del personaje, con foco amortiguado (sin tirones) y un poco más lejos al correr o saltar.
 * Baile de puerta (dance.kind === 'door', 5 s): se filma con VARIAS cámaras que siguen las frases de la coreografía (CFG.doorShots, por dance.t):
 *   plano general con el cartel de neón detrás → perfil cerrado para las manos → contrapicado «héroe» para el hair flip → plano medio de frente para la pose final.
 *   Cortes secos entre planos y un travelling suave dentro de cada uno. Siempre del lado de la calle (|órbita| ≤ doorMaxOrbit): nunca se mete en la pared.
 * Baile libre (free1/2/3): en ~0,35 s pasa a un tres cuartos DE FRENTE y barre despacio por delante del personaje (de un tres cuartos al otro, ida y vuelta en freeOrbitT s),
 *   con un push-in suave; se queda del lado hacia donde mira el personaje (la calle). Al terminar vuelve atrás cuando el jugador se mueve (o tras freeHold s).
 * En pantallas verticales toma más distancia.
 */
(function (global) {
  'use strict';
  var T = global.THREE;
  if (!T) { if (global.console) console.error('[VS_Camera] THREE no está cargado'); return; }
  var PI = Math.PI, TAU = PI * 2;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function damp(cur, target, k, dt) { return cur + (target - cur) * (1 - Math.exp(-k * dt)); }
  function angDiff(a, b) { var d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; }
  // amortiguación crítica (posición + velocidad): arranca y frena suave
  function smooth(o, key, target, time, dt) {
    var w = 2 / Math.max(1e-4, time), x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    var ch = o[key] - target, vk = key + 'V', tmp = ((o[vk] || 0) + w * ch) * dt;
    o[vk] = ((o[vk] || 0) - w * tmp) * e;
    o[key] = target + (ch + tmp) * e;
  }

  var CFG = {
    back: 3.5, up: 1.95, ahead: 1.0, lookUp: 1.2,           // seguimiento
    runBack: 0.7, airBack: 0.4, airUp: 0.3,
    doorDist: 4.6, doorUp: 1.3, doorLook: 1.28, doorSweep: 0.62, doorSide: 1,         // baile de puerta: valores base (si no hay doorShots)
    doorDur: 5, doorMaxOrbit: 1.12, doorMinFront: 1.15,                                // duración de referencia; tope de órbita y distancia mínima a la pared
    // planos: t0 (s) · órbita o0→o1 (rad, 0 = de frente; se multiplica por el lado) · dist d0→d1 · altura up0→up1 · mira look · fov
    doorShots: [
      { t0: 0.0,  o0: 0.5,   o1: 0.3,   d0: 5.2, d1: 4.4, up0: 1.5,  up1: 1.35, look: 1.4,  fov: 46 },      // general: entrada con giro, neón detrás
      { t0: 1.5,  o0: -0.95, o1: -0.8,  d0: 2.95, d1: 2.75, up0: 1.5, up1: 1.5,  look: 1.38, fov: 40 },      // perfil cerrado: voguing de manos
      { t0: 2.3,  o0: 0.42,  o1: 0.2,   d0: 3.0, d1: 2.7, up0: 0.38, up1: 0.45, look: 1.2,  fov: 50 },      // contrapicado: hair flip y body roll
      { t0: 3.5,  o0: -0.24, o1: 0.0,   d0: 3.7, d1: 3.0, up0: 1.2,  up1: 1.3,  look: 1.14, fov: 42 }       // medio de frente: caída y pose final
    ],
    freeYaw: 0.7, freeDist: 3.3, freeUp: 1.45, freeIn: 0.35, freeOrbitT: 6, freeHold: 1.2, freePush: 0.45,         // baile libre: tres cuartos de frente (freeYaw = apartamiento del frente), barrido y push-in
    fovBase: 52, fovRun: 57, fovDoor: 44, maxSpeed: 6
  };

  function create(camera) {
    var S = { init: false, yaw: 0, yawV: 0, fx: 0, fy: 0, fz: 0, lx: 0, ly: 0, lz: 0, spdN: 0, air: 0, door: 0, free: 0, freeT: 0, orbit: 0, shot: -1, dDist: 4.6, dUp: 1.3, dLook: 1.28, dFov: 44, side: 1, fov: CFG.fovBase, pf: 1, t: 0, doorHd: 0, ang: 0, hold: false, wasDoor: false };
    var pos = new T.Vector3(), look = new T.Vector3();
    // FOV vertical según el formato de pantalla: en vertical se abre (más mundo a los costados), en apaisado muy ancho se cierra un poco (sin ojo de pez)
    function aspectFov() { var a = camera.aspect || 1; return a < 1 ? clamp((1 - a) * 22, 0, 11) : (a > 1.8 ? -clamp((a - 1.8) * 9, 0, 6) : 0); }
    function portraitFactor() { var a = camera.aspect || 1; return a < 1 ? clamp(1 + (1 - a) * 0.75, 1, 1.45) : 1; }

    function compute(st, dt, snap) {
      var x = st.x || 0, y = st.y || 0, z = st.z || 0, hd = st.heading || 0, dn = st.dance && st.dance.kind ? st.dance : null;
      var door = !!dn && dn.kind === 'door', free = !!dn && !door, air = st.grounded === false;
      S.t += dt;
      var spd = clamp(Math.abs(st.speed || 0) / CFG.maxSpeed, 0, 1);
      if (snap) { S.spdN = spd; S.air = air ? 1 : 0; S.door = door ? 1 : 0; S.free = 0; S.freeT = 0; S.freeHold = 0; S.freePh = 0; }
      else {
        S.spdN = damp(S.spdN, spd, 2.5, dt); S.air = damp(S.air, air ? 1 : 0, air ? 3.2 : 2.2, dt);
        S.door = damp(S.door, door ? 1 : 0, door ? 3.4 : 2.6, dt);
        S.freeT = free ? S.freeT + dt : 0;
        // baile libre: entra rápido al frente; al terminar se queda hasta que el jugador se mueve (o freeHold s)
        var mv = !!st.moving || Math.abs(st.speed || 0) > 0.5 || air;
        if (free) { S.freeHold = CFG.freeHold; if (S.free < 0.03) { S.freePh = 0; S.fSide = S.side; } S.freePh += dt; }
        else if (S.freeHold > 0) { S.freeHold = mv || door ? 0 : S.freeHold - dt; if (S.freeHold > 0) S.freePh += dt; }
        var fOn = free || S.freeHold > 0;
        S.free = damp(S.free, fOn ? 1 : 0, fOn ? 3 / CFG.freeIn : 3.6, dt);
      }
      // baile de puerta: recuerda el rumbo (mirando a la calle) y barre de un costado al otro
      if (door) {
        if (S.door < 0.02 || snap) { S.doorHd = hd; S.side = angDiff(dn.heading != null ? dn.heading : hd, S.yaw) >= 0 ? -1 : 1; }      // gira por el lado más corto
        if (dn.heading != null) S.doorHd = dn.heading;                                          // rumbo final (mirando a la calle) que fija el sim
        var u = dn.t != null ? clamp(dn.t, 0, 1) : clamp((dn.elapsed || 0) / (dn.dur || CFG.doorDur), 0, 1), tau = u * CFG.doorDur, SH = CFG.doorShots, cut = false;
        if (SH && SH.length) {
          var si = 0, k; for (k = 1; k < SH.length; k++) if (tau >= SH[k].t0) si = k;
          var sh = SH[si], t1 = si < SH.length - 1 ? SH[si + 1].t0 : CFG.doorDur, q = clamp((tau - sh.t0) / Math.max(0.1, t1 - sh.t0), 0, 1), e = q * (2 - q);      // travelling que frena
          if (si === SH.length - 1) e = sstep(0, 0.72, q);                                     // el último plano llega quieto a la pose final
          cut = si !== S.shot && S.shot >= 0; S.shot = si;
          S.orbit = clamp(S.side * lerp(sh.o0, sh.o1, e), -CFG.doorMaxOrbit, CFG.doorMaxOrbit);
          S.dDist = lerp(sh.d0, sh.d1, e); S.dUp = lerp(sh.up0, sh.up1, e); S.dLook = sh.look; S.dFov = sh.fov;
          // nunca detrás del plano de la puerta: distancia mínima hacia la calle
          var fr = S.dDist * Math.cos(S.orbit); if (fr < CFG.doorMinFront) S.dDist = CFG.doorMinFront / Math.max(0.2, Math.cos(S.orbit));
        } else {
          S.orbit = S.side * CFG.doorSweep * (0.55 - 1.25 * sstep(0.08, 0.95, u)); S.dDist = CFG.doorDist; S.dUp = CFG.doorUp; S.dLook = CFG.doorLook; S.dFov = CFG.fovDoor;
        }
        if (cut) { S.door = 1; S.cut = true; }
      } else S.shot = -1;
      // rumbo de la cámara: detrás del personaje (amortiguado); bailando no persigue el giro
      var target = hd;
      // fin del baile de puerta: la cámara queda de frente (no se mete en el local) hasta que el jugador se mueve
      if (S.wasDoor && !door && !snap) { S.yaw = S.ang; S.yawV = 0; S.hold = true; }
      S.wasDoor = door;
      if (snap || dn || st.moving || Math.abs(st.speed || 0) > 0.5 || air) S.hold = false;
      if (snap) { S.yaw = hd; S.yawV = 0; }
      else if (!dn && !S.hold) {
        var want = clamp(angDiff(S.yaw, target) * 4.2, -3.4, 3.4);
        S.yawV = damp(S.yawV, want, 10, dt); S.yaw += S.yawV * dt;
      } else S.yawV = damp(S.yawV, 0, 8, dt);

      // foco con retraso
      var lag = lerp(0.05, 0.09, S.spdN);
      if (snap) { S.fx = x; S.fy = y; S.fz = z; S.fxV = S.fyV = S.fzV = 0; }
      else { smooth(S, 'fx', x, lag, dt); smooth(S, 'fz', z, lag, dt); smooth(S, 'fy', y, air ? 0.3 : 0.16, dt); }

      S.pf = portraitFactor();
      var pf = S.pf, d = S.door, f = S.free * (1 - d);
      // ángulo desde el que mira: 0 = atrás; π = de frente
      var doorAng = door ? angDiff(S.yaw, S.doorHd + PI + S.orbit) : 0, freeAng = (S.fSide || 1) * (PI - CFG.freeYaw * Math.cos(TAU * (S.freePh || 0) / CFG.freeOrbitT)), ang = S.yaw + doorAng * d + freeAng * f;
      var push = S.freeHold > 0 ? CFG.freePush * (1 - Math.exp(-(S.freePh || 0) / 1.6)) : 0; S.push = snap ? 0 : damp(S.push || 0, push, 3, dt);
      var dist = lerp(lerp(CFG.back + CFG.runBack * S.spdN + CFG.airBack * S.air, CFG.freeDist - S.push, f), S.dDist, d) * lerp(pf, 1 + (pf - 1) * 0.45, d);
      var up = lerp(lerp(CFG.up + CFG.airUp * S.air + 0.15 * S.spdN, CFG.freeUp - 0.25 * S.push, f), S.dUp, d) * (1 + (pf - 1) * 0.5 * (1 - 0.6 * d));
      S.ang = ang;
      var sy = Math.sin(ang), cy = Math.cos(ang);
      pos.set(S.fx - sy * dist, S.fy + up, S.fz - cy * dist);
      var minY = lerp(0.5, 0.3, d); if (pos.y < S.fy + minY) pos.y = S.fy + minY;

      var ahead = (CFG.ahead + S.spdN * 1.6) * (1 - d) * (1 - f), hs = Math.sin(S.yaw), hc = Math.cos(S.yaw);
      var lookY = lerp(lerp(CFG.lookUp + 0.2 * S.air, 1.1, f), S.dLook, d);
      var tx = S.fx + hs * ahead, ty = S.fy + lookY, tz = S.fz + hc * ahead;
      if (snap || S.cut) { S.lx = tx; S.ly = ty; S.lz = tz; S.lxV = S.lyV = S.lzV = 0; }
      else { smooth(S, 'lx', tx, 0.12, dt); smooth(S, 'ly', ty, air ? 0.22 : 0.13, dt); smooth(S, 'lz', tz, 0.12, dt); }
      look.set(S.lx, S.ly, S.lz);
      camera.position.copy(pos); camera.lookAt(look);

      var fovT = lerp(lerp(CFG.fovBase + (CFG.fovRun - CFG.fovBase) * S.spdN, CFG.fovBase - 4, f), S.dFov, d) + aspectFov();
      S.fov = snap || S.cut ? fovT : damp(S.fov, fovT, 3, dt);
      S.cut = false;
      if (Math.abs(camera.fov - S.fov) > 0.02) { camera.fov = S.fov; camera.updateProjectionMatrix(); }
    }

    var cam = {
      camera: camera,
      reset: function (st) { if (!st) return; S.init = true; S.t = 0; S.side = 1; compute(st, 1 / 60, true); },
      update: function (st, dt) {
        if (!st) return;
        if (!S.init) { cam.reset(st); return; }
        dt = clamp(dt > 0 ? dt : 1 / 60, 1 / 240, 0.1);
        compute(st, dt, false);
      },
      heading: function () { return S.yaw; },
      config: CFG
    };
    return cam;
  }

  global.VS_Camera = { create: create, version: '4.1-efx' };
})(typeof window !== 'undefined' ? window : globalThis);
