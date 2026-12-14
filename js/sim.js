/* VS_Sim — EFX Night Run: personaje a pie (caminar, correr, saltar, bailar) y misión E → F → X.
 * Contrato: docs/SPEC-EFX.md. Sin DOM ni THREE: corre igual en node (tests en dev/).
 *   VS_Sim.create(level, { character }) -> state
 *   VS_Sim.step(state, input, dt)   input = { steer:-1..1 (+izq), drive:-1..1, jumpHeld, trick1Held, trick2Held, trick3Held }
 * Paso fijo 1/60 s. Rumbo: adelante = (sin h, 0, cos h); steer +1 = izquierda (aumenta el rumbo).
 */
(function (root) {
  'use strict';

  var C = {
    walk: 2.2, run: 6.0, back: 1.3,
    accel: 7.5, decel: 12, brake: 16,
    turnIdle: 3.6, turnWalk: 3.2, turnRun: 2.3,
    gravity: 15, jumpV: 5.0, stepUp: 0.32,
    radius: 0.34,
    pickR: 1.35,
    doorDance: 5.0,           // v2: baile de puerta de 5 s (reloj pausado)
    moveDur: 1.0,             // un paso de baile libre (loop ~1 s)
    danceMaxSpeed: 3.0,       // por encima de esto no se puede bailar (corriendo)
    danceCrawl: 1.0,          // bailando se avanza a lo sumo esto
    chainGap: 1.2,            // encadenar pasos dentro de esta ventana sube el multiplicador
    movePts: 60, nearClubBonus: 2, nearDance: 12, nearHear: 30,
    multStep: 0.25, multMax: 4,
    letterPts: 500, efxPts: 1500, secPts: 25,
    storeR: 5, storeRearm: 8, storePts: 100, storeHear: 30,
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function wrap(a) { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; }
  function groundAt(lv, x, z) { var G = root.VS_Ground; return G ? G.height(lv, x, z) : 0; }

  function surfaceAt(lv, x, z) {
    var sf = lv.surfaces || [], type = 'asphalt';
    for (var i = 0; i < sf.length; i++) {
      var s = sf[i];
      if (s.rect) { var r = s.rect; if (x >= Math.min(r.x1, r.x2) && x <= Math.max(r.x1, r.x2) && z >= Math.min(r.z1, r.z2) && z <= Math.max(r.z1, r.z2)) type = s.type; }
      else if (s.circle) { var dx = x - s.circle.x, dz = z - s.circle.z; if (dx * dx + dz * dz <= s.circle.r * s.circle.r) type = s.type; }
    }
    return type;
  }

  // Sólidos normalizados: cajas orientadas {cx,cz,hw,hd,c,s,h} y círculos {x,z,r,h}
  function buildSolids(lv) {
    var boxes = [], circles = [], i;
    var bl = lv.blocks || [];
    for (i = 0; i < bl.length; i++) {
      var b = bl[i], x1 = Math.min(b.x1, b.x2), x2 = Math.max(b.x1, b.x2), z1 = Math.min(b.z1, b.z2), z2 = Math.max(b.z1, b.z2);
      boxes.push({ cx: (x1 + x2) / 2, cz: (z1 + z2) / 2, hw: (x2 - x1) / 2, hd: (z2 - z1) / 2, c: 1, s: 0, h: b.h || 20 });
    }
    var cl = lv.clubs || [];
    for (i = 0; i < cl.length; i++) {
      var k = cl[i];   // w a lo ancho de la fachada (eje local x), d hacia adentro (eje local z; la puerta mira a +z local)
      boxes.push({ cx: k.x, cz: k.z, hw: k.w / 2, hd: k.d / 2, c: Math.cos(k.rot || 0), s: Math.sin(k.rot || 0), h: k.h || 10 });
    }
    if (lv.store) { var sv = lv.store; boxes.push({ cx: sv.x, cz: sv.z, hw: sv.w / 2, hd: sv.d / 2, c: Math.cos(sv.rot || 0), s: Math.sin(sv.rot || 0), h: sv.h || 9 }); }
    var co = lv.colliders || [];
    for (i = 0; i < co.length; i++) {
      var o = co[i];
      if (o.kind === 'circle') circles.push({ x: o.x, z: o.z, r: o.r, h: o.h == null ? 3 : o.h });
      else boxes.push({ cx: o.x, cz: o.z, hw: o.w / 2, hd: o.d / 2, c: Math.cos(o.rot || 0), s: Math.sin(o.rot || 0), h: o.h == null ? 3 : o.h });
    }
    var d = lv.decor || {};
    (d.trees || []).forEach(function (t) { circles.push({ x: t.x, z: t.z, r: 0.4, h: 6 }); });
    (d.lamps || []).forEach(function (l) { circles.push({ x: l.x, z: l.z, r: 0.16, h: 6 }); });
    return { boxes: boxes, circles: circles };
  }

  // empuja el círculo del personaje fuera de los sólidos más altos que sus pies (y = altura sobre el piso)
  function collide(st, solids, y) {
    var r = C.radius, i, k;
    for (k = 0; k < 2; k++) {
      for (i = 0; i < solids.boxes.length; i++) {
        var b = solids.boxes[i];
        if (y >= b.h - 0.05) continue;
        var dx = st.x - b.cx, dz = st.z - b.cz, ext = b.hw + b.hd + r;
        if (dx > ext || dx < -ext || dz > ext || dz < -ext) continue;
        // a local: eje x local = (cos rot, 0, -sin rot), eje z local = (sin rot, 0, cos rot)
        var lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
        var px = clamp(lx, -b.hw, b.hw), pz = clamp(lz, -b.hd, b.hd);
        var ex = lx - px, ez = lz - pz, d2 = ex * ex + ez * ez;
        if (d2 >= r * r) continue;
        var nx, nz, pen;
        if (d2 > 1e-8) { var d = Math.sqrt(d2); nx = ex / d; nz = ez / d; pen = r - d; }
        else {           // centro adentro: salir por la cara más cercana
          var ox = b.hw - Math.abs(lx), oz = b.hd - Math.abs(lz);
          if (ox < oz) { nx = lx < 0 ? -1 : 1; nz = 0; pen = ox + r; } else { nx = 0; nz = lz < 0 ? -1 : 1; pen = oz + r; }
        }
        var wx = nx * b.c + nz * b.s, wz = -nx * b.s + nz * b.c;
        st.x += wx * pen; st.z += wz * pen;
        var vx = Math.sin(st.heading), vz = Math.cos(st.heading), vn = (vx * wx + vz * wz) * (st.speed >= 0 ? 1 : -1);
        if (vn < 0) st._wallHit = Math.max(st._wallHit, -vn);
      }
      for (i = 0; i < solids.circles.length; i++) {
        var c = solids.circles[i];
        if (y >= c.h - 0.05) continue;
        var cx = st.x - c.x, cz = st.z - c.z, rr = c.r + r, e2 = cx * cx + cz * cz;
        if (e2 >= rr * rr) continue;
        var e = Math.sqrt(e2), ux = e > 1e-4 ? cx / e : 1, uz = e > 1e-4 ? cz / e : 0;
        st.x = c.x + ux * rr; st.z = c.z + uz * rr;
      }
    }
  }

  function insideRect(r, x, z) { return x >= Math.min(r.x1, r.x2) && x <= Math.max(r.x1, r.x2) && z >= Math.min(r.z1, r.z2) && z <= Math.max(r.z1, r.z2); }
  function keepInPlay(st, lv) {
    var pa = lv.playArea || [], i;
    if (!pa.length) return;
    for (i = 0; i < pa.length; i++) if (insideRect(pa[i], st.x, st.z)) return;
    var best = null, bd = Infinity;
    for (i = 0; i < pa.length; i++) {
      var r = pa[i], px = clamp(st.x, Math.min(r.x1, r.x2), Math.max(r.x1, r.x2)), pz = clamp(st.z, Math.min(r.z1, r.z2), Math.max(r.z1, r.z2));
      var d = (px - st.x) * (px - st.x) + (pz - st.z) * (pz - st.z);
      if (d < bd) { bd = d; best = [px, pz]; }
    }
    if (best) { st.x = best[0]; st.z = best[1]; st._wallHit = Math.max(st._wallHit, 0.5); }
  }

  function clubById(st, id) { for (var i = 0; i < st._clubs.length; i++) if (st._clubs[i].id === id) return st._clubs[i]; return null; }

  function create(level, opts) {
    opts = opts || {};
    var lv = level || {}, sp = lv.spawn || { x: 0, z: 0, heading: 0 };
    var seconds = (lv.session && lv.session.seconds) || 60;
    var picks = (lv.pickups || []).slice().sort(function (a, b) { return 'EFX'.indexOf(a.letter) - 'EFX'.indexOf(b.letter); });
    var st0 = {
      level: lv, levelId: lv.id, character: opts.character || null, vehicle: 'foot',
      x: sp.x, y: groundAt(lv, sp.x, sp.z), z: sp.z, heading: sp.heading || 0,
      speed: 0, vy: 0, grounded: true, moving: false, running: false, surface: surfaceAt(lv, sp.x, sp.z),
      dance: null,
      score: 0, combo: { count: 0, multiplier: 1, pending: 0 },
      seconds: seconds, timeLeft: seconds, done: false, completed: false,
      letters: '', mission: { next: picks.length ? picks[0].letter : null, elapsed: 0, time: 0, completed: false, target: null },
      nearClub: null,
      nearStore: null,       // { id, dist, inside } si la vidriera está a < 30 m (inside = dist < 5)
      storeVisits: 0,
      events: [],
      stats: { moves: 0, maxCombo: 0, jumps: 0, distance: 0, letters: 0, danceTime: 0 },
      // compatibilidad con módulos heredados de Vans (siempre neutros)
      pitch: 0, lean: 0, spin: 0, bail: 0, trick: null, grinding: null, manual: false,
      time: 0,
      _prev: {}, _solids: buildSolids(lv), _clubs: lv.clubs || [], _picks: picks,
      _sinceMove: 99, _nextKind: null, _wallHit: 0, _runT: 0, _airT: 0, _storeArmed: true,
    };
    updateTarget(st0);
    return st0;
  }

  // flecha/brújula: hacia la letra activa. angle con la misma convención que heading (adelante = (sin a, 0, cos a))
  function updateTarget(st) {
    var nx = st.mission.next, p = null;
    if (nx) for (var i = 0; i < st._picks.length; i++) if (st._picks[i].letter === nx) { p = st._picks[i]; break; }
    if (!p) { st.mission.target = null; return; }
    var dx = p.x - st.x, dz = p.z - st.z, t = st.mission.target;
    if (!t || t.letter !== nx) t = st.mission.target = { letter: nx, x: p.x, z: p.z, dist: 0, angle: 0 };
    t.dist = Math.sqrt(dx * dx + dz * dz); t.angle = Math.atan2(dx, dz);
  }

  // tienda: entrar a < 5 m de la vidriera emite storeVisit (first:true una vez por partida, +100). Se rearma al alejarse > 8 m.
  function updateStore(st) {
    var sv = st.level.store, w = sv && (sv.window || sv.door || sv);
    if (!w) { st.nearStore = null; return; }
    var d = Math.hypot(st.x - w.x, st.z - w.z);
    if (d > C.storeHear) st.nearStore = null;
    else { if (!st.nearStore) st.nearStore = { id: sv.id || 'efx-store', dist: d, inside: false }; st.nearStore.dist = d; st.nearStore.inside = d < C.storeR; }
    if (st._storeArmed && d < C.storeR) {
      st._storeArmed = false;
      var first = st.storeVisits === 0;
      st.storeVisits++;
      if (first) st.score += C.storePts;
      emit(st, { type: 'storeVisit', first: first, points: first ? C.storePts : 0, storeId: sv.id || 'efx-store' });
    } else if (!st._storeArmed && d > C.storeRearm) st._storeArmed = true;
  }

  function emit(st, ev) { st.events.push(ev); }

  function closeCombo(st) {
    var c = st.combo;
    if (c.count >= 2) emit(st, { type: 'combo', points: Math.round(c.pending), multiplier: c.multiplier, count: c.count });
    c.count = 0; c.multiplier = 1; c.pending = 0;
  }

  function startFree(st, kind) {
    st.dance = { kind: kind, t: 0, elapsed: 0, clubId: st.nearClub && st.nearClub.dist < C.nearDance ? st.nearClub.id : null, dur: C.moveDur };
    emit(st, { type: 'danceStart', kind: kind });
  }

  function finishMove(st) {
    var c = st.combo, near = !!(st.nearClub && st.nearClub.dist < C.nearDance);
    if (st._sinceMove <= C.chainGap && c.count > 0) c.count++; else { if (c.count) closeCombo(st); c.count = 1; }
    c.multiplier = Math.min(C.multMax, 1 + C.multStep * (c.count - 1));
    var pts = Math.round(C.movePts * (near ? C.nearClubBonus : 1) * c.multiplier);
    st.score += pts; c.pending += pts; st.stats.moves++; st.stats.maxCombo = Math.max(st.stats.maxCombo, c.count);
    emit(st, { type: 'danceMove', kind: st.dance.kind, points: pts, multiplier: c.multiplier, near: near });
    st._sinceMove = 0;
  }

  function nearestClub(st) {
    var best = null, bd = Infinity, cl = st._clubs;
    for (var i = 0; i < cl.length; i++) {
      var d0 = cl[i].door || cl[i], d = Math.hypot(st.x - d0.x, st.z - d0.z);
      if (d < bd) { bd = d; best = cl[i]; }
    }
    if (!best || bd > C.nearHear) { st.nearClub = null; return; }
    if (st.nearClub && st.nearClub.id === best.id) st.nearClub.dist = bd;
    else st.nearClub = { id: best.id, dist: bd, music: best.music, name: best.name };
  }

  function step(st, input, dt) {
    if (!st) return st;
    st.events.length = 0;
    dt = dt || 1 / 60;
    input = input || {};
    var lv = st.level, prev = st._prev;
    var jumpP = !!input.jumpHeld && !prev.jumpHeld;
    var t1 = !!(input.trick1Held || input.trickHeld), t2 = !!input.trick2Held, t3 = !!input.trick3Held;
    var p1 = t1 && !prev.t1, p2 = t2 && !prev.t2, p3 = t3 && !prev.t3;
    prev.jumpHeld = !!input.jumpHeld; prev.t1 = t1; prev.t2 = t2; prev.t3 = t3;
    st.time += dt;

    if (st.done) { st.speed = 0; st.moving = false; return st; }

    var dance = st.dance;

    // ---------- baile de puerta: input bloqueado, reloj quieto
    if (dance && dance.kind === 'door') {
      dance.elapsed += dt; dance.t = Math.min(1, dance.elapsed / dance.dur);
      var k = Math.min(1, dt * 8);
      st.x += (dance.x - st.x) * k; st.z += (dance.z - st.z) * k;
      st.heading = wrap(st.heading + wrap(dance.heading - st.heading) * k);
      st.speed = 0; st.moving = false; st.running = false; st.vy = 0;
      st.y = groundAt(lv, st.x, st.z); st.grounded = true;
      st.stats.danceTime += dt;
      nearestClub(st);
      updateTarget(st);
      if (dance.t >= 1) {
        st.dance = null;
        if (st.mission.completed) { st.done = true; st.completed = true; }
      }
      return st;
    }

    // ---------- reloj
    st.mission.elapsed += dt;
    st.timeLeft = Math.max(0, st.seconds - st.mission.elapsed);
    if (st.timeLeft <= 0) {
      st.dance = null;
      closeCombo(st);
      st.done = true; st.speed = 0; st.moving = false;
      emit(st, { type: 'timeUp' });
      return st;
    }

    var steer = clamp(+input.steer || 0, -1, 1), drive = clamp(+input.drive || 0, -1, 1);

    // ---------- baile libre
    st._sinceMove += dt;
    var want = p1 ? 'free1' : p2 ? 'free2' : p3 ? 'free3' : null;
    var held = { free1: t1, free2: t2, free3: t3 };
    if (dance) {
      if (want && want !== dance.kind) st._nextKind = want;
      if (!st.grounded || st.speed > C.danceMaxSpeed + 0.2 || jumpP) { st.dance = null; dance = null; st._nextKind = null; }
    }
    if (dance) {
      dance.elapsed += dt; dance.t = Math.min(1, dance.elapsed / dance.dur);
      st.stats.danceTime += dt;
      if (dance.t >= 1) {
        finishMove(st);
        var nk = st._nextKind || (held[dance.kind] ? dance.kind : null);
        st._nextKind = null;
        if (nk) startFree(st, nk); else st.dance = null;
        dance = st.dance;
      }
    } else if (want && st.grounded && st.speed <= C.danceMaxSpeed) {
      startFree(st, want); dance = st.dance;
    }
    if (!dance && st.combo.count && st._sinceMove > C.chainGap) closeCombo(st);

    // ---------- giro y velocidad
    var sp = st.speed, a = Math.abs(sp);
    var turn = a < 0.4 ? C.turnIdle : a < C.walk + 0.5 ? C.turnWalk : C.turnRun + (C.turnWalk - C.turnRun) * clamp((C.run - a) / (C.run - C.walk), 0, 1);
    if (!st.grounded) turn *= 0.55;
    st.heading = wrap(st.heading + steer * turn * dt);

    var target;
    if (drive > 0.05) {
      if (drive >= 0.9) { st._runT = Math.min(1, st._runT + dt / 0.55); target = C.walk + (C.run - C.walk) * st._runT; }
      else { st._runT = 0; target = drive * C.run * 0.85; }
    } else if (drive < -0.05) { st._runT = 0; target = drive * C.back; }
    else { st._runT = 0; target = 0; }
    if (dance) target = clamp(target, -C.danceCrawl, C.danceCrawl);
    if (!st.grounded) target = sp;   // en el aire se conserva la velocidad
    var rate = (target === 0 || (sp > 0 && target < 0) || (sp < 0 && target > 0)) ? C.brake : (Math.abs(target) > a ? C.accel : C.decel);
    if (sp < target) sp = Math.min(target, sp + rate * dt); else if (sp > target) sp = Math.max(target, sp - rate * dt);
    st.speed = sp;

    // ---------- salto
    if (jumpP && st.grounded) {
      st.vy = C.jumpV; st.grounded = false; st._airT = 0; st.stats.jumps++;
      if (st.dance) { st.dance = null; st._nextKind = null; }
      emit(st, { type: 'jump' });
    }

    // ---------- integrar
    var ox = st.x, oz = st.z;
    st.x += Math.sin(st.heading) * sp * dt;
    st.z += Math.cos(st.heading) * sp * dt;
    st._wallHit = 0;
    collide(st, st._solids, st.y - groundAt(lv, st.x, st.z));
    keepInPlay(st, lv);
    if (st._wallHit > 0.6 && Math.abs(st.speed) > 1.5) st.speed *= 0.86;
    st.stats.distance += Math.hypot(st.x - ox, st.z - oz);

    var gh = groundAt(lv, st.x, st.z);
    if (st.grounded) {
      if (gh > st.y + C.stepUp) { st.x = ox; st.z = oz; gh = groundAt(lv, ox, oz); }   // escalón muy alto: no pasa
      if (gh < st.y - 0.25) { st.grounded = false; st.vy = 0; st._airT = 0; }        // baja de un borde alto
      else st.y = gh;
    }
    if (!st.grounded) {
      st._airT += dt;
      st.vy -= C.gravity * dt;
      st.y += st.vy * dt;
      if (st.y <= gh && st.vy <= 0) {
        st.y = gh; st.vy = 0; st.grounded = true;
        emit(st, { type: 'land', air: st._airT });
      }
    }
    st.moving = Math.abs(st.speed) > 0.3;
    st.running = st.speed > C.walk + 0.8;
    st.surface = surfaceAt(lv, st.x, st.z);
    nearestClub(st);
    updateStore(st);

    // ---------- letras (en orden: sólo la activa se puede juntar)
    var nx = st.mission.next;
    if (nx) {
      for (var i = 0; i < st._picks.length; i++) {
        var p = st._picks[i];
        if (p.letter !== nx) continue;
        var dxp = st.x - p.x, dzp = st.z - p.z, dyp = (st.y + 0.9) - (p.y || 1);
        if (dxp * dxp + dzp * dzp < C.pickR * C.pickR && Math.abs(dyp) < 2) pickup(st, p);
        break;
      }
    }
    updateTarget(st);
    return st;
  }

  function pickup(st, p) {
    st.letters += p.letter; st.stats.letters++;
    st.score += C.letterPts;
    st._nextKind = null;
    closeCombo(st);
    emit(st, { type: 'pickup', letter: p.letter, clubId: p.clubId || null, points: C.letterPts });
    var rest = st._picks.filter(function (q) { return st.letters.indexOf(q.letter) < 0; });
    st.mission.next = rest.length ? rest[0].letter : null;
    if (st.mission.next) emit(st, { type: 'letterNext', letter: st.mission.next });
    var club = clubById(st, p.clubId), door = (club && club.door) || { x: p.x, z: p.z };
    var head = club ? (club.rot || 0) : st.heading;   // de espaldas a la puerta, mirando a la calle
    st.dance = { kind: 'door', t: 0, elapsed: 0, dur: C.doorDance, clubId: p.clubId || null, x: door.x, z: door.z, heading: head, letter: p.letter };
    st.speed = 0; st.vy = 0;
    emit(st, { type: 'danceStart', kind: 'door', clubId: p.clubId || null, letter: p.letter });
    if (!st.mission.next) {
      st.mission.completed = true; st.mission.time = st.mission.elapsed;
      var bonus = C.efxPts + Math.round(st.timeLeft) * C.secPts;
      st.score += bonus;
      emit(st, { type: 'efx', points: bonus, time: st.mission.time, timeLeft: st.timeLeft });
    }
  }

  root.VS_Sim = { create: create, step: step, C: C, surfaceAt: surfaceAt };
})(typeof window !== 'undefined' ? window : this);
