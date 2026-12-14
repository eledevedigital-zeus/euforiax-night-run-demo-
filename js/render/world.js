// EFX Night Run · VS_World — renderer, escena de «hora rosa» (v2), ciudad procedural, boliches, tienda EuforiaX, letras E/F/X,
// guía (flecha + haz), mobiliario urbano, carteles y pantallas EuforiaX, fueguitos y decoración LGBT+.
// Three.js r15x global (solo core). Todo procedural: geometrías fusionadas por material, Points para los brillos,
// calcos aditivos para los reflejos de neón en el piso mojado. Contrato: docs/SPEC-EFX.md.
//   VS_World.init(canvas) -> {available}     VS_World.load(level)      VS_World.update(dt, simState|null)
//   VS_World.render()     VS_World.showcase(t)   VS_World.setPlayer(rider|null)   VS_World.cheer(n, clubId)
//   VS_World.scene / camera / renderer / stats {drawCalls, triangles} / beat(clubId) -> 0..1 (lo que usa el mundo)
// Pulso de luces: VS_Audio.beat(clubId) si existe; si no, 126 BPM con un desfase por boliche.
window.VS_World = (() => {
  'use strict';
  const T = window.THREE;
  const W = { available: false, scene: null, camera: null, renderer: null, stats: { drawCalls: 0, triangles: 0 } };
  if (!T) { W.init = () => ({ available: false }); W.load = W.update = W.render = W.showcase = W.setPlayer = W.cheer = () => {}; return W; }

  // ---------------------------------------------------------------- utilidades
  const V3 = (x, y, z) => new T.Vector3(x, y, z);
  const _q = new T.Quaternion(), _e = new T.Euler(), _s = new T.Vector3(), _p = new T.Vector3(), UP = V3(0, 1, 0);
  const colorCache = new Map();
  function col(c) { if (c && c.isColor) return c; if (!colorCache.has(c)) colorCache.set(c, new T.Color(c)); return colorCache.get(c); }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isTouch = () => (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
  const GFX = (() => { try { return new URLSearchParams(location.search).get('graficos') || ''; } catch (e) { return ''; } })();
  function place(M, x, y, z, w, h, d, ry = 0, rx = 0, rz = 0) {
    _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z); _s.set(w, h, d);
    const m = new T.Matrix4().compose(_p, _q, _s);
    return M ? new T.Matrix4().multiplyMatrices(M, m) : m;
  }
  function frameAt(x, z, rot, y = 0) { return new T.Matrix4().makeRotationY(rot || 0).setPosition(x, y, z); }
  function local(F, x, y, z) { return V3(x, y, z).applyMatrix4(F); }

  // ---------------------------------------------------------------- Builder (geometría fusionada con color y fase por vértice)
  class Builder {
    constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; this.ph = []; this.phase = -1; this.n = 0; }
    addGeo(geo, M, color, uvMap) {
      const p = geo.attributes.position, nm = geo.attributes.normal, uv = geo.attributes.uv;
      const N = new T.Matrix3().getNormalMatrix(M), c = col(color == null ? '#ffffff' : color), v = new T.Vector3(), base = this.n;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(M); this.pos.push(v.x, v.y, v.z);
        if (nm) { v.fromBufferAttribute(nm, i).applyMatrix3(N).normalize(); this.nor.push(v.x, v.y, v.z); } else this.nor.push(0, 1, 0);
        if (uv) { const u0 = uv.getX(i), v0 = uv.getY(i); this.uv.push(uvMap ? lerp(uvMap[0], uvMap[2], u0) : u0, uvMap ? lerp(uvMap[1], uvMap[3], v0) : v0); } else this.uv.push(0, 0);
        this.col.push(c.r, c.g, c.b); this.ph.push(this.phase);
      }
      if (geo.index) { const ix = geo.index.array; for (let i = 0; i < ix.length; i++) this.idx.push(ix[i] + base); }
      else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
      this.n += p.count;
    }
    // a abajo-izq, b abajo-der, c arriba-der, d arriba-izq (antihorario visto de frente)
    quad(a, b, c, d, color, uvs, colors) {
      const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z, bx = d.x - a.x, by = d.y - a.y, bz = d.z - a.z;
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const base = this.n, pts = [a, b, c, d], u = uvs || [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (let i = 0; i < 4; i++) {
        this.pos.push(pts[i].x, pts[i].y, pts[i].z); this.nor.push(nx, ny, nz); this.uv.push(u[i][0], u[i][1]);
        const cc = col(colors ? colors[i] : color); this.col.push(cc.r, cc.g, cc.b); this.ph.push(this.phase);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3); this.n += 4;
    }
    tri(a, b, c, color) {
      const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z, bx = c.x - a.x, by = c.y - a.y, bz = c.z - a.z;
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1;
      const base = this.n, cc = col(color);
      [a, b, c].forEach((p) => { this.pos.push(p.x, p.y, p.z); this.nor.push(nx / l, ny / l, nz / l); this.uv.push(0, 0); this.col.push(cc.r, cc.g, cc.b); this.ph.push(this.phase); });
      this.idx.push(base, base + 1, base + 2); this.n += 3;
    }
    // rectángulo horizontal (UV en metros / tile)
    floor(x1, z1, x2, z2, y, color, tile = 1) {
      this.quad(V3(x1, y, z2), V3(x2, y, z2), V3(x2, y, z1), V3(x1, y, z1), color, [[x1 / tile, z2 / tile], [x2 / tile, z2 / tile], [x2 / tile, z1 / tile], [x1 / tile, z1 / tile]]);
    }
    // pared vertical de (x1,z1) a (x2,z2), normal hacia la derecha del recorrido ((dz, -dx)); UV en metros / tile
    wall(x1, z1, x2, z2, y0, y1, color, tw = 1, th = 1, u0 = 0, v0 = 0) {
      const L = Math.hypot(x2 - x1, z2 - z1), u1 = u0 + L / tw;
      this.quad(V3(x2, y0, z2), V3(x1, y0, z1), V3(x1, y1, z1), V3(x2, y1, z2), color, [[u1, v0 + y0 / th], [u0, v0 + y0 / th], [u0, v0 + y1 / th], [u1, v0 + y1 / th]]);
    }
    // quad casi horizontal: lo da vuelta si quedó mirando para abajo
    hq(a, b, c, d, color, uvs, colors) {
      const ny = (b.z - a.z) * (d.x - a.x) - (b.x - a.x) * (d.z - a.z);
      if (ny >= 0) this.quad(a, b, c, d, color, uvs, colors);
      else this.quad(a, d, c, b, color, uvs && [uvs[0], uvs[3], uvs[2], uvs[1]], colors && [colors[0], colors[3], colors[2], colors[1]]);
    }
    build(material, opts = {}) {
      if (!this.n) return null;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(this.nor, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
      g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3));
      g.setAttribute('phase', new T.Float32BufferAttribute(this.ph, 1));
      g.setIndex(this.n > 65535 ? new T.Uint32BufferAttribute(this.idx, 1) : new T.Uint16BufferAttribute(this.idx, 1));
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, material);
      if (opts.renderOrder != null) mesh.renderOrder = opts.renderOrder;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      return mesh;
    }
  }
  const G = {
    box: new T.BoxGeometry(1, 1, 1),
    cyl: new T.CylinderGeometry(0.5, 0.5, 1, 10, 1),
    cyl6: new T.CylinderGeometry(0.5, 0.5, 1, 6, 1),
    cone: new T.ConeGeometry(0.5, 1, 8, 1),
    sphere: new T.SphereGeometry(0.5, 10, 7),
    torus: new T.TorusGeometry(0.5, 0.18, 6, 14),
  };
  function box(b, M, x, y, z, w, h, d, color, ry = 0, rx = 0, rz = 0) { b.addGeo(G.box, place(M, x, y, z, w, h, d, ry, rx, rz), color); }
  function cyl(b, M, x, y, z, r, h, color, geo = G.cyl) { b.addGeo(geo, place(M, x, y, z, r * 2, h, r * 2), color); }
  function rod(b, M, a, c, r, color, geo = G.cyl6) {
    const A = V3(a[0], a[1], a[2]), C = V3(c[0], c[1], c[2]), d = C.clone().sub(A), L = d.length();
    if (L < 1e-4) return;
    const q = new T.Quaternion().setFromUnitVectors(UP, d.normalize());
    const m = new T.Matrix4().compose(A.add(C).multiplyScalar(0.5), q, V3(r * 2, L, r * 2));
    b.addGeo(geo, M ? new T.Matrix4().multiplyMatrices(M, m) : m, color);
  }

  // ---------------------------------------------------------------- estado global
  let renderer = null, scene = null, camera = null, canvas = null, sky = null, hemi = null, moon = null, amb = null;
  let lastW = 0, lastH = 0, lastDpr = 0, level = null, root = null, disposables = [], ctx = null;
  let time = 0, lastUpdateAt = 0, skipNextRender = false, lastShowT = null, player = null, cheerLv = 0;
  const uTime = { value: 0 }, uBeat = { value: new T.Vector4(0, 0, 0, 0) }, uPx = { value: 400 };
  const moonDir = V3(-0.62, 0.16, 0.77).normalize();   // v2: sol bajo de atardecer (oeste-norte)
  const clubIndex = {};

  // ---------------------------------------------------------------- cielo nocturno
  function makeSky() {
    const mat = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { horizon: { value: new T.Color('#ffb27a') }, mid: { value: new T.Color('#e0483e') }, zenith: { value: new T.Color('#3d2470') }, fogC: { value: new T.Color('#c27a86') }, glow: { value: new T.Color('#ff6a3a') }, moonDir: { value: moonDir }, uTime },
      vertexShader: 'varying vec3 vP;void main(){vP=position;vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=p.xyww;}',
      fragmentShader: [
        'uniform vec3 horizon,mid,zenith,fogC,glow,moonDir;uniform float uTime;varying vec3 vP;',
        'float hs(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}',
        'void main(){vec3 p=normalize(vP);float h=p.y;',
        // degradé de atardecer: durazno (horizonte) -> rojo fuego -> violeta (cenit)
        'float u=clamp(h,0.,1.);vec3 c=mix(horizon,mid,smoothstep(0.0,0.2,u));c=mix(c,zenith,smoothstep(0.16,0.75,u));',
        'float d=max(dot(p,normalize(moonDir)),0.);',
        'c+=glow*(pow(d,6.)*0.35+pow(d,60.)*0.5)*(1.-smoothstep(0.,0.5,u));',     // resplandor del sol bajo
        'c=mix(c,vec3(2.2,1.7,1.2),smoothstep(0.9986,0.9992,d));',
        // nubes finas estiradas, iluminadas desde abajo
        'float n=sin(p.x*9.+sin(p.z*7.)*1.3)*sin(p.z*11.+p.x*3.)*0.5+0.5;float cl=smoothstep(0.62,0.9,n)*smoothstep(0.05,0.18,u)*(1.-smoothstep(0.35,0.6,u));',
        'c=mix(c,vec3(1.,0.62,0.55),cl*0.35);',
        'vec3 q=floor(p*220.);float s=hs(q);float tw=0.6+0.4*sin(uTime*2.+s*40.);',
        'c+=vec3(1.,0.95,1.)*step(0.998,s)*smoothstep(0.5,0.85,u)*tw*0.7;',
        'c=mix(fogC,c,smoothstep(-0.04,0.06,h));',
        'gl_FragColor=vec4(c,1.);',
        '#include <tonemapping_fragment>',
        '#include <colorspace_fragment>',
        '}',
      ].join('\n'),
    });
    const m = new T.Mesh(new T.SphereGeometry(900, 32, 16), mat);
    m.renderOrder = -1000; m.frustumCulled = false;
    return m;
  }

  function resize(force) {
    if (!renderer) return;
    const w = (canvas && canvas.clientWidth) || window.innerWidth, h = (canvas && canvas.clientHeight) || window.innerHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, isTouch() ? 1.5 : 2, Q.dprCap);
    if (!force && w === lastW && h === lastH && dpr === lastDpr) return;
    lastW = w; lastH = h; lastDpr = dpr;
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
    uPx.value = h * dpr * 0.5 / Math.tan(camera.fov * Math.PI / 360);
  }
  W.resize = () => resize(true);

  W.init = function (canvasEl) {
    if (renderer) return { available: true };
    canvas = canvasEl || document.getElementById('scene');
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: !isTouch() || (window.devicePixelRatio || 1) < 2, alpha: false, powerPreference: 'high-performance', stencil: false });
    } catch (err) { console.warn('[VS_World] WebGL no disponible', err); renderer = null; return { available: false }; }
    if ('useLegacyLights' in renderer) renderer.useLegacyLights = false;
    if ('outputColorSpace' in renderer) renderer.outputColorSpace = T.SRGBColorSpace; else renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = false;   // de noche las sombras las hacen los calcos (charcos de luz y sombra de contacto)
    scene = new T.Scene();
    scene.background = new T.Color('#c27a86');
    scene.fog = new T.FogExp2('#c27a86', 0.0055);
    camera = new T.PerspectiveCamera(60, 1, 0.2, isTouch() ? 420 : 700);
    camera.position.set(0, 4, -40); camera.lookAt(0, 3, 0);
    // hora rosa: cielo cálido arriba, rebote rosado abajo, sol bajo durazno y un piso de ambiente para que nada quede negro
    hemi = new T.HemisphereLight('#ffd0dc', '#7a4a66', 2.7); scene.add(hemi);
    amb = new T.AmbientLight('#ffe2e8', 0.4); scene.add(amb);
    moon = new T.DirectionalLight('#ffb48a', 1.6); moon.position.copy(moonDir).multiplyScalar(100); scene.add(moon);
    sky = makeSky(); scene.add(sky);
    W.scene = scene; W.camera = camera; W.renderer = renderer; W.available = true;
    if (window.VS_FX) VS_FX.init(renderer, scene, camera, { touch: isTouch(), gfx: GFX });
    resize(true);
    window.addEventListener('resize', () => resize());
    window.addEventListener('orientationchange', () => setTimeout(() => resize(true), 250));
    return { available: true };
  };
  W.tune = function (o = {}) {
    if (!renderer) return;
    if (o.exposure != null) renderer.toneMappingExposure = o.exposure;
    if (o.hemi != null) hemi.intensity = o.hemi;
    if (o.moon != null) moon.intensity = o.moon;
    if (o.ambient != null) amb.intensity = o.ambient;
    if (o.fog != null) scene.fog.density = o.fog;
    if (o.bloom != null && window.VS_FX) VS_FX.bloom = o.bloom;
    if (o.lights != null && ctx) ctx.lightK = o.lights;
  };

  // ---------------------------------------------------------------- materiales
  // Fase por vértice: -1 fija, -2 parpadeo de neón viejo, 0..3 late con el boliche i, 4 baliza (titila lento).
  function pulseify(m, key, gain = 1) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uBeat = uBeat; sh.uniforms.uTime = uTime; sh.uniforms.uGain = { value: gain };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float phase;\nvarying float vPh;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPh = phase;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', [
        '#include <common>', 'uniform vec4 uBeat;uniform float uTime;uniform float uGain;varying float vPh;',
        'float vsPulse(float p){',
        ' if(p<-1.5){float n=fract(sin(floor(uTime*9.0)+p*3.1)*43758.5453);return n>0.94?0.3:1.0;}',
        ' if(p<-0.5) return 1.0;',
        ' if(p>3.5) return mix(0.15,1.6,step(0.7,fract(uTime*0.6+p)));',
        ' float b=p<0.5?uBeat.x:p<1.5?uBeat.y:p<2.5?uBeat.z:uBeat.w;',
        ' return mix(0.55,1.5,b);}',
      ].join('\n')).replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vsPulse(vPh) * uGain;');
    };
    m.customProgramCacheKey = () => 'efx-pulse-' + key;
    return m;
  }
  function pointsMaterial(map) {
    return new T.ShaderMaterial({
      uniforms: { map: { value: map }, uBeat, uTime, uPx },
      vertexShader: [
        'attribute float size;attribute float phase;attribute vec3 color;uniform vec4 uBeat;uniform float uTime;uniform float uPx;varying vec3 vC;',
        'void main(){float b=phase<-0.5?1.0:phase<0.5?uBeat.x:phase<1.5?uBeat.y:phase<2.5?uBeat.z:phase<3.5?uBeat.w:step(0.7,fract(uTime*0.6+phase));',
        'float k=phase<-0.5?1.0:mix(0.45,1.35,b);vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;',
        'float d=-mv.z;gl_PointSize=clamp(size*uPx/max(d,0.5),0.,512.);vC=color*k*(1.0-smoothstep(120.,320.,d));}',
      ].join('\n'),
      fragmentShader: 'uniform sampler2D map;varying vec3 vC;void main(){float a=texture2D(map,gl_PointCoord).a;a*=a;gl_FragColor=vec4(vC*a,1.);}',
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, toneMapped: false,
    });
  }
  function loadTex(url, repeat, srgb, onload) {
    const t = new T.Texture(); t.wrapS = t.wrapT = repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (srgb) { if ('colorSpace' in t) t.colorSpace = T.SRGBColorSpace; else t.encoding = T.sRGBEncoding; }
    const img = new Image(); img.onload = () => { t.image = img; t.needsUpdate = true; if (onload) onload(); }; img.src = url;
    return t;
  }

  function makeMaterials(lv) {
    const tr = (m) => { disposables.push(m); return m; }, tx = (t) => { disposables.push(t); return t; };
    const VT = window.VS_Tex, M = {};
    M.solid = tr(new T.MeshLambertMaterial({ vertexColors: true }));
    M.metal = tr(new T.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: new T.Color('#7a7690') }));
    M.asphalt = tr(new T.MeshPhongMaterial({ color: '#7a7690', shininess: 70, specular: new T.Color('#6e6a88'), vertexColors: true }));
    M.asphalt.map = tx(loadTex('assets/tex/asfalto.jpg', true, true)); M.asphalt.normalMap = tx(loadTex('assets/tex/asfalto_n.jpg', true, false)); M.asphalt.normalScale = new T.Vector2(0.9, 0.9);
    M.sidewalk = tr(new T.MeshPhongMaterial({ color: '#7d7888', shininess: 30, specular: new T.Color('#2c2a38'), vertexColors: true }));
    M.sidewalk.map = tx(loadTex('assets/tex/vereda.jpg', true, true)); M.sidewalk.normalMap = tx(loadTex('assets/tex/vereda_n.jpg', true, false));
    M.paint = tr(new T.MeshLambertMaterial({ vertexColors: true, emissive: new T.Color('#140a18'), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    M.glow = tr(pulseify(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), 'glow', 1.0));
    M.add = tr(pulseify(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }), 'add', 1.0));
    M.chrome = tr(new T.MeshStandardMaterial({ color: '#ffffff', metalness: 1, roughness: 0.16, envMapIntensity: 1.35 }));
    if (VT) {
      const env = tx(VT.chromeEnv()); M.chrome.envMap = env;
      const fac = VT.facade(); tx(fac.map); tx(fac.emissive);
      M.facade = tr(new T.MeshLambertMaterial({ vertexColors: true, map: fac.map, emissiveMap: fac.emissive, emissive: new T.Color('#ffffff'), emissiveIntensity: 1.25 }));
      const sh = VT.shops(); tx(sh.map); tx(sh.emissive);
      M.shops = tr(new T.MeshLambertMaterial({ map: sh.map, emissiveMap: sh.emissive, emissive: new T.Color('#ffffff'), emissiveIntensity: 1.5 }));
      const dec = tx(VT.decals()); M.add.map = dec;
      M.signs = tr(pulseify(new T.MeshBasicMaterial({ map: tx(VT.clubSigns(lv.clubs || [])), transparent: true, depthWrite: false, toneMapped: false, color: new T.Color(1.9, 1.9, 1.9) }), 'signs', 1.0));
      const bbTexts = uniq(((lv.decor || {}).billboards || []).map(b => b.text || 'EUFORIAX'));
      ctx.bbTexts = bbTexts.length ? bbTexts : ['EUFORIAX'];
      M.billboards = tr(new T.MeshBasicMaterial({ map: tx(VT.billboards(ctx.bbTexts)), toneMapped: false, color: new T.Color(1.35, 1.35, 1.35) }));
      M.flag = tr(waveMat(new T.MeshLambertMaterial({ map: tx(VT.prideFlag()), side: T.DoubleSide, emissive: new T.Color('#ffffff'), emissiveIntensity: 0.32 })));
      M.flag.emissiveMap = M.flag.map;
      const mt = tx(VT.mural((window.VS_UI && VS_UI.lang) || 'es'));
      M.mural = tr(new T.MeshLambertMaterial({ map: mt, emissiveMap: mt, emissive: new T.Color('#ffffff'), emissiveIntensity: 0.55 }));
      M.points = tr(pointsMaterial(tx(VT.radial())));
      M.radial = M.points.uniforms.map.value;
      M.letterFace = tx(VT.letterFace());
      // v2: tienda, cartel de neón de techo, pantallas LED, banners, charcos, logo pintado y fueguitos
      if (VT.storeAtlas) {
        M.store = tr(new T.MeshBasicMaterial({ map: tx(VT.storeAtlas('assets/productos/')), color: new T.Color(0.95, 0.95, 0.95) }));
        M.roof = tr(pulseify(new T.MeshBasicMaterial({ map: tx(VT.neonWordmark()), transparent: true, depthWrite: false, toneMapped: false, color: new T.Color(1.8, 1.8, 1.8) }), 'roof', 1.0));
        const led = VT.ledScreens(); tx(led.map); ctx.led = led;
        M.screens = tr(new T.MeshBasicMaterial({ map: led.map, toneMapped: false, color: new T.Color(1.35, 1.35, 1.35) }));
        const bn = tx(VT.banners());
        M.banners = tr(new T.MeshLambertMaterial({ map: bn, emissiveMap: bn, emissive: new T.Color('#ffffff'), emissiveIntensity: 0.55, side: T.DoubleSide }));
        M.puddle = tr(new T.MeshPhongMaterial({ color: '#16121a', specular: new T.Color('#ffd8c8'), shininess: 140, envMap: env, reflectivity: 0.28, combine: T.MixOperation, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
        M.logo = tr(new T.MeshLambertMaterial({ map: tx(VT.logoDecal()), transparent: true, depthWrite: false, emissive: new T.Color('#2a1010'), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
        M.flames = tr(flameMaterial(tx(VT.flame())));
      }
    } else {
      M.facade = M.solid; M.shops = M.solid; M.signs = M.glow; M.billboards = M.glow; M.flag = M.solid; M.mural = M.solid;
      M.points = null;
    }
    M.store = M.store || M.glow; M.roof = M.roof || M.glow; M.screens = M.screens || M.glow; M.banners = M.banners || M.solid; M.puddle = M.puddle || M.metal; M.logo = M.logo || M.paint;
    return M;
  }
  function uniq(a) { return a.filter((x, i) => a.indexOf(x) === i); }
  // fueguitos: Points aditivos que titilan y se mecen (una sola llamada para todas las llamas)
  function flameMaterial(map) {
    return new T.ShaderMaterial({
      uniforms: { map: { value: map }, uTime, uPx },
      vertexShader: [
        'attribute float size;attribute float phase;attribute vec3 color;uniform float uTime;uniform float uPx;varying vec3 vC;varying float vPh;',
        'void main(){float f=0.86+0.1*sin(uTime*9.+phase*7.)+0.06*sin(uTime*23.+phase*3.);vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;',
        'float d=-mv.z;gl_PointSize=clamp(size*f*uPx/max(d,0.5),0.,400.);vC=color*(1.0-smoothstep(150.,360.,d));vPh=phase;}',
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D map;uniform float uTime;varying vec3 vC;varying float vPh;',
        'void main(){vec2 uv=gl_PointCoord;float up=1.-uv.y;uv.x+=sin(uTime*6.+vPh*5.+up*6.)*0.07*up+sin(uTime*13.+vPh)*0.02*up;',
        'uv.y+=sin(uTime*8.+vPh*2.)*0.03*up;float a=texture2D(map,uv).a;vec3 c=mix(vC,vec3(1.,0.92,0.62),a*a*0.85);gl_FragColor=vec4(c*a,1.);}',
      ].join('\n'),
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, toneMapped: false,
    });
  }
  function waveMat(m) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat fw=uv.x;transformed.z+=sin(uTime*3.2+uv.x*6.0+position.y*0.8)*0.12*fw;transformed.y+=sin(uTime*2.3+uv.x*4.0)*0.04*fw;');
    };
    m.customProgramCacheKey = () => 'efx-wave';
    return m;
  }

  // ---------------------------------------------------------------- contexto de construcción por nivel
  const BUILDERS = {
    solid: 'solid', metal: 'metal', asphalt: 'asphalt', sidewalk: 'sidewalk', paint: 'paint', glow: 'glow', add: 'add',
    facade: 'facade', shops: 'shops', signs: 'signs', billboards: 'billboards', chrome: 'chrome', flag: 'flag', mural: 'mural',
    store: 'store', roof: 'roof', screens: 'screens', banners: 'banners', puddle: 'puddle', logo: 'logo',
  };
  function makeContext(lv) {
    ctx = { level: lv, rnd: rng(hash(lv.id || 'efx')), builders: {}, points: { pos: [], col: [], size: [], ph: [] }, flames: { pos: [], col: [], size: [], ph: [] }, updaters: [], lights: [], letters: [], beams: [], lightK: 1 };
    ctx.M = makeMaterials(lv);
    ctx.b = (k) => ctx.builders[k] || (ctx.builders[k] = new Builder());
    ctx.halo = (x, y, z, color, size, phase = -1) => { const c = col(color); ctx.points.pos.push(x, y, z); ctx.points.col.push(c.r, c.g, c.b); ctx.points.size.push(size); ctx.points.ph.push(phase); };
    ctx.flame = (x, y, z, size, color = '#ff5a1e', phase) => { const c = col(color), F = ctx.flames; F.pos.push(x, y, z); F.col.push(c.r, c.g, c.b); F.size.push(size); F.ph.push(phase == null ? (x * 1.7 + z * 0.9) % 6.28 : phase); };
    ctx.add = (o) => { root.add(o); return o; };
    ctx.track = (d) => { disposables.push(d); return d; };
    return ctx;
  }
  function flush() {
    const order = { asphalt: 0, sidewalk: 1, paint: 2, solid: 3, metal: 4, facade: 5, shops: 6, chrome: 7, flag: 8, mural: 9, glow: 10, signs: 11, billboards: 12, add: 13 };
    Object.keys(ctx.builders).forEach((k) => {
      const mat = ctx.M[BUILDERS[k] || k]; if (!mat) return;
      const mesh = ctx.builders[k].build(mat, { renderOrder: k === 'add' ? 5 : k === 'signs' || k === 'roof' ? 6 : k === 'logo' || k === 'puddle' ? 1 : undefined });
      if (!mesh) return;
      mesh.name = 'efx-' + k; mesh.userData.order = order[k];
      disposables.push(mesh.geometry); root.add(mesh);
    });
    const P = ctx.points;
    if (ctx.M.points && P.size.length) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(P.pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(P.col, 3));
      g.setAttribute('size', new T.Float32BufferAttribute(P.size, 1));
      g.setAttribute('phase', new T.Float32BufferAttribute(P.ph, 1));
      const pts = new T.Points(g, ctx.M.points); pts.frustumCulled = false; pts.renderOrder = 7; pts.name = 'efx-halos';
      disposables.push(g); root.add(pts);
    }
    const FL = ctx.flames;
    if (ctx.M.flames && FL.size.length) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(FL.pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(FL.col, 3));
      g.setAttribute('size', new T.Float32BufferAttribute(FL.size, 1));
      g.setAttribute('phase', new T.Float32BufferAttribute(FL.ph, 1));
      const pts = new T.Points(g, ctx.M.flames); pts.frustumCulled = false; pts.renderOrder = 8; pts.name = 'efx-flames';
      disposables.push(g); root.add(pts);
    }
  }

  function disposeLevel() {
    if (ctx && ctx.crowd) { try { ctx.crowd.dispose(); } catch (e) { /* nada */ } }
    if (root) { scene.remove(root); root.traverse((o) => { if (o.isInstancedMesh) o.dispose(); }); }
    for (const d of disposables) { try { d.dispose(); } catch (e) { /* nada */ } }
    disposables = []; root = null; ctx = null;
    for (const k in clubIndex) delete clubIndex[k];
  }

  // ---------------------------------------------------------------- piso: asfalto mojado, veredas, sendas (arcoíris), cordones
  const GRD = () => window.VS_Ground || null;
  function gh(lv, x, z) { const g = GRD(); return g ? g.height(lv, x, z) : 0; }
  function norm4(r) { return { x1: Math.min(r.x1, r.x2), z1: Math.min(r.z1, r.z2), x2: Math.max(r.x1, r.x2), z2: Math.max(r.z1, r.z2) }; }
  function clipFar(r, F) { return { x1: Math.max(r.x1, -F), z1: Math.max(r.z1, -F), x2: Math.min(r.x2, F), z2: Math.min(r.z2, F) }; }
  // resta de rectángulos: r - huecos -> lista de rectángulos
  function subtract(r, holes) {
    let out = [r];
    for (const h of holes) {
      const next = [];
      for (const a of out) {
        if (h.x1 >= a.x2 || h.x2 <= a.x1 || h.z1 >= a.z2 || h.z2 <= a.z1) { next.push(a); continue; }
        if (h.z1 > a.z1) next.push({ x1: a.x1, z1: a.z1, x2: a.x2, z2: h.z1 });
        if (h.z2 < a.z2) next.push({ x1: a.x1, z1: h.z2, x2: a.x2, z2: a.z2 });
        const z1 = Math.max(a.z1, h.z1), z2 = Math.min(a.z2, h.z2);
        if (h.x1 > a.x1) next.push({ x1: a.x1, z1, x2: h.x1, z2 });
        if (h.x2 < a.x2) next.push({ x1: h.x2, z1, x2: a.x2, z2 });
      }
      out = next;
    }
    return out.filter(q => q.x2 - q.x1 > 0.01 && q.z2 - q.z1 > 0.01);
  }
  function buildGround(lv) {
    const g = GRD(), D = g ? g.DEPTH : 0, FAR = 240;
    const layers = g ? g.layers(lv) : (lv.surfaces || []).map(s => ({ type: s.type, r: s.rect && norm4(s.rect), low: /asphalt|crosswalk/.test(s.type) }));
    // base: asfalto bajo todo (lejos), para que nunca se vea el vacío
    ctx.b('asphalt').floor(-FAR, -FAR, FAR, FAR, -D - 0.02, '#3a3846', 4);
    layers.forEach((q, i) => {
      if (!q.r) return;
      const r = clipFar(q.r, FAR); if (r.x2 <= r.x1 || r.z2 <= r.z1) return;
      if (q.low) { if (q.type !== 'crosswalk') ctx.b('asphalt').floor(r.x1, r.z1, r.x2, r.z2, -D, '#ffffff', 4); return; }
      const holes = []; for (let k = i + 1; k < layers.length; k++) if (layers[k].low && layers[k].r) holes.push(clipFar(layers[k].r, FAR));
      for (const p of subtract(r, holes)) ctx.b('sidewalk').floor(p.x1, p.z1, p.x2, p.z2, 0, '#ffffff', 3);
    });
    (lv.surfaces || []).forEach((s) => { if (s.type === 'crosswalk' && s.rect) crosswalk(lv, norm4(s.rect), !!s.rainbow); });
    // cordones (vertical + borde de piedra) a partir de VS_Ground.curbs: física y dibujo coinciden
    if (g) {
      const C = g.curbs(lv), cb = ctx.b('solid');
      for (const p of C.pieces) {
        const len = Math.hypot(p.x2 - p.x1, p.z2 - p.z1); if (len < 0.05 || Math.abs(p.x1) > FAR || Math.abs(p.z1) > FAR) continue;
        // normal (nx,nz) apunta al lado bajo: la cara vertical mira hacia ahí
        let a = V3(p.x1, 0, p.z1), b = V3(p.x2, 0, p.z2);
        const dx = b.x - a.x, dz = b.z - a.z; if (dz * p.nx - dx * p.nz < 0) { const t = a; a = b; b = t; }
        cb.quad(V3(a.x, -D, a.z), V3(b.x, -D, b.z), V3(b.x, 0.012, b.z), V3(a.x, 0.012, a.z), '#8a8594');
        const ox = -p.nx * 0.16, oz = -p.nz * 0.16;
        cb.quad(V3(a.x, 0.012, a.z), V3(b.x, 0.012, b.z), V3(b.x + ox, 0.012, b.z + oz), V3(a.x + ox, 0.012, a.z + oz), '#a29cae');
      }
      for (const w of C.wedges) {
        const e0 = w.end, e1 = w.end + w.dir * g.CUT, s = w.side;
        const P = (al, y) => w.alongX ? V3(al, y, s) : V3(s, y, al);
        const A = P(e0, 0), B = P(e0, -D), Cc = P(e1, -D);
        const n = new T.Vector3().crossVectors(B.clone().sub(A), Cc.clone().sub(A)), out = w.alongX ? V3(0, 0, w.sn) : V3(w.sn, 0, 0);
        if (n.dot(out) < 0) cb.tri(A, Cc, B, '#8a8594'); else cb.tri(A, B, Cc, '#8a8594');
      }
    }
  }
  // senda peatonal con rebajes (sigue VS_Ground.height) y franjas blancas o arcoíris
  function crosswalk(lv, r, rainbow) {
    const alongX = (r.x2 - r.x1) >= (r.z2 - r.z1), L0 = alongX ? r.x1 : r.z1, L1 = alongX ? r.x2 : r.z2, W0 = alongX ? r.z1 : r.x1, W1 = alongX ? r.z2 : r.x2;
    const P = (al, wd, dy) => { const x = alongX ? al : wd, z = alongX ? wd : al; return V3(x, gh(lv, x, z) + dy, z); };
    const step = 0.3, n = Math.max(2, Math.ceil((L1 - L0) / step)), ab = ctx.b('asphalt');
    for (let i = 0; i < n; i++) {
      const a0 = L0 + (L1 - L0) * i / n, a1 = L0 + (L1 - L0) * (i + 1) / n;
      const q = [P(a0, W1, 0), P(a1, W1, 0), P(a1, W0, 0), P(a0, W0, 0)];
      if (alongX) ab.hq(q[3], q[2], q[1], q[0], '#ffffff', [[a0 / 4, W0 / 4], [a1 / 4, W0 / 4], [a1 / 4, W1 / 4], [a0 / 4, W1 / 4]]);
      else ab.hq(q[0], q[1], q[2], q[3], '#ffffff', [[W1 / 4, a0 / 4], [W1 / 4, a1 / 4], [W0 / 4, a1 / 4], [W0 / 4, a0 / 4]]);
    }
    // franjas a lo largo de la dirección de cruce (barras), repartidas a lo ancho de la calle
    const bw = 0.55, gap = 0.45, pb = ctx.b('paint'), RB = (window.VS_Tex && VS_Tex.RAINBOW) || ['#e40303', '#ff8c00', '#ffed00', '#008026', '#24408e', '#732982'];
    let k = 0;
    for (let a = L0 + 0.35; a + bw <= L1 - 0.2; a += bw + gap, k++) {
      const c = rainbow ? RB[k % RB.length] : '#e8e4ee';
      const segs = 3;
      for (let s = 0; s < segs; s++) {
        const w0 = W0 + 0.25 + (W1 - W0 - 0.5) * s / segs, w1 = W0 + 0.25 + (W1 - W0 - 0.5) * (s + 1) / segs;
        const q = [P(a, w0, 0.012), P(a + bw, w0, 0.012), P(a + bw, w1, 0.012), P(a, w1, 0.012)];
        pb.hq(q[0], q[1], q[2], q[3], c);
      }
      if (rainbow) addDecal(alongX ? a + bw / 2 : (W0 + W1) / 2, alongX ? (W0 + W1) / 2 : a + bw / 2, alongX ? bw * 1.6 : (W1 - W0), alongX ? (W1 - W0) : bw * 1.6, 0, c, 0.10, 'pool', -1);
    }
  }
  // calco aditivo horizontal que sigue la altura del piso. kind: pool | streak | ring. (x,z) centro, w a lo ancho, d a lo largo (eje local z rotado rot)
  function addDecal(x, z, w, d, rot, color, k, kind = 'pool', phase = -1, segs = 6) {
    const D = (window.VS_Tex && VS_Tex.DECAL[kind]) || [0, 0, 1, 1], lv = ctx.level, b = ctx.b('add'), c = col(color).clone().multiplyScalar(k);
    const cr = Math.cos(rot), sr = Math.sin(rot), Pw = (lx, lz) => { const X = x + lx * cr + lz * sr, Z = z - lx * sr + lz * cr; return V3(X, gh(lv, X, Z) + 0.03, Z); };
    b.phase = phase;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs, z0 = -d / 2 + d * t0, z1 = -d / 2 + d * t1;
      // v del atlas: v1 en el borde "cercano" (lz = -d/2) para el reflejo alargado
      const v0 = lerp(D[3], D[1], t0), v1 = lerp(D[3], D[1], t1);
      b.hq(Pw(-w / 2, z1), Pw(w / 2, z1), Pw(w / 2, z0), Pw(-w / 2, z0), c, [[D[0], v1], [D[2], v1], [D[2], v0], [D[0], v0]]);
    }
    b.phase = -1;
  }

  // ---------------------------------------------------------------- edificios comunes
  const STYLE = { brick: ['#b0786c', '#a06a62', '#94675e'], tower: ['#8a96ae', '#7c88a0', '#96a0b4'], deco: ['#c0a898', '#b49c90', '#c8b4a4'] };
  function streetFacing(lv, x, z) {
    for (const r of lv.playArea || []) { const q = norm4(r); if (x >= q.x1 - 1.5 && x <= q.x2 + 1.5 && z >= q.z1 - 1.5 && z <= q.z2 + 1.5) return true; }
    return false;
  }
  function buildBlocks(lv) {
    const fb = ctx.b('facade'), sb = ctx.b('shops'), so = ctx.b('solid'), gl = ctx.b('glow'), rnd = ctx.rnd, VT = window.VS_Tex;
    let shopN = 0;
    (lv.blocks || []).forEach((bk, bi) => {
      const r = norm4(bk), h = bk.h || 18, tint = (STYLE[bk.style] || STYLE.brick)[bi % 3];
      const sides = [   // recorrido con la normal hacia afuera: wall(x1,z1,x2,z2) mira a (dz,-dx)
        [r.x1, r.z1, r.x2, r.z1, 0, -1], [r.x2, r.z1, r.x2, r.z2, 1, 0], [r.x2, r.z2, r.x1, r.z2, 0, 1], [r.x1, r.z2, r.x1, r.z1, -1, 0]];
      const u0 = Math.floor(rnd() * 8) / 4, v0 = Math.floor(rnd() * 4) / 4;
      for (const [x1, z1, x2, z2, nx, nz] of sides) {
        const L = Math.hypot(x2 - x1, z2 - z1), mx = (x1 + x2) / 2 + nx * 2, mz = (z1 + z2) / 2 + nz * 2;
        const street = streetFacing(lv, mx, mz) || (L > 30 && (streetFacing(lv, lerp(x1, x2, 0.2) + nx * 2, lerp(z1, z2, 0.2) + nz * 2) || streetFacing(lv, lerp(x1, x2, 0.8) + nx * 2, lerp(z1, z2, 0.8) + nz * 2)));
        const base = street ? 3.75 : 0;
        fb.wall(x1, z1, x2, z2, base, h, tint, 12, 12.8, u0, v0 - base / 12.8);
        if (!street) continue;
        // planta baja: locales de ~6 m
        const n = Math.max(1, Math.round(L / 6)), dx = (x2 - x1) / n, dz = (z2 - z1) / n;
        for (let i = 0; i < n; i++) {
          const ax = x1 + dx * i, az = z1 + dz * i, bx = ax + dx, bz = az + dz;
          let cell = (bi * 7 + i * 3 + shopN) % 8; if (cell === 5 && shopN % 3) cell = 2;   // la tienda EUFORIAX aparece de vez en cuando
          shopN++;
          const uv = VT ? VT.shopUV(cell) : [0, 0, 1, 1];
          sb.quad(V3(bx + nx * 0.02, 0, bz + nz * 0.02), V3(ax + nx * 0.02, 0, az + nz * 0.02), V3(ax + nx * 0.02, 3.75, az + nz * 0.02), V3(bx + nx * 0.02, 3.75, bz + nz * 0.02), '#ffffff', [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
          // pilar entre locales
          box(so, null, ax + nx * 0.12, 1.9, az + nz * 0.12, Math.abs(nz) * 0.0 + 0.32, 3.8, 0.32, '#3b3546');
          // toldo de color sobre el local (v2)
          if (cell !== 0 && cell !== 3) {
            const AC = ['#7a0a14', '#e8dccc', '#141014', '#b0001c', '#2a4a3a', '#d8a040'][(bi + i) % 6], ext = 1.1;
            const a0 = V3(ax + nx * 0.06, 3.55, az + nz * 0.06), b0 = V3(bx + nx * 0.06, 3.55, bz + nz * 0.06), b1 = V3(bx + nx * ext, 3.0, bz + nz * ext), a1 = V3(ax + nx * ext, 3.0, az + nz * ext);
            const sh = 0.35 * Math.hypot(dx, dz) / 6;
            const A0 = V3(a0.x + (bx - ax) * 0.06, a0.y, a0.z + (bz - az) * 0.06), B0 = V3(b0.x - (bx - ax) * 0.06, b0.y, b0.z - (bz - az) * 0.06), B1 = V3(b1.x - (bx - ax) * 0.06, b1.y, b1.z - (bz - az) * 0.06), A1 = V3(a1.x + (bx - ax) * 0.06, a1.y, a1.z + (bz - az) * 0.06);
            so.quad(B0, A0, A1, B1, AC); so.quad(A0, B0, B1, A1, AC);
            so.quad(V3(B1.x, 2.72, B1.z), V3(A1.x, 2.72, A1.z), A1, B1, AC); so.quad(V3(A1.x, 2.72, A1.z), V3(B1.x, 2.72, B1.z), B1, A1, AC);
            void sh;
          }
          // reflejo de la vidriera en la vereda mojada (sólo las encendidas)
          if (cell !== 0 && cell !== 3) addDecal((ax + bx) / 2 + nx * 1.6, (az + bz) / 2 + nz * 1.6, 4.4, 3.2, Math.atan2(nx, nz), ['#ffd08a', '#fff1c2', '#ffb35c', '#ffd08a', '#ffd08a', '#ff5fd0', '#99ffff', '#e9fff0'][cell], 0.16, 'streak', -1, 3);
        }
        // marquesina corrida sobre los locales
        const cs = new T.Vector3(x2 - x1, 0, z2 - z1).normalize();
        const m0 = V3(x1 + nx * 0.05, 3.78, z1 + nz * 0.05), m1 = V3(x2 + nx * 0.05, 3.78, z2 + nz * 0.05), m2 = V3(x2 + nx * 0.9, 3.95, z2 + nz * 0.9), m3 = V3(x1 + nx * 0.9, 3.95, z1 + nz * 0.9);
        so.quad(m0, m1, m2, m3, '#2a2532'); so.quad(m0, m3, m2, m1, '#2a2532');
        void cs;
        // balcones con baranda en algunas ventanas (v2): las ventanas caen cada 3 m desde la esquina, pisos de 3,2 m desde 3,75 m
        const me = ctx.b('metal'), tx = (x2 - x1) / L, tz = (z2 - z1) / L;
        for (let a = 1.5; a < L - 1; a += 3) for (let y = 3.75 + 3.2 + 0.45; y < h - 2.5; y += 3.2) {
          if (rnd() > 0.24) continue;
          const px = x1 + tx * a, pz = z1 + tz * a, bw = 2.3, ry = Math.atan2(tx, tz);
          box(so, null, px + nx * 0.42, y - 0.08, pz + nz * 0.42, Math.abs(tz) * 0.84 + Math.abs(tx) * bw, 0.16, Math.abs(tx) * 0.84 + Math.abs(tz) * bw, '#4a3e48');
          const c0 = [px - tx * bw / 2 + nx * 0.82, pz - tz * bw / 2 + nz * 0.82], c1 = [px + tx * bw / 2 + nx * 0.82, pz + tz * bw / 2 + nz * 0.82];
          rod(me, null, [c0[0], y + 0.95, c0[1]], [c1[0], y + 0.95, c1[1]], 0.03, '#1a1418');
          for (let k = 0; k <= 4; k++) { const t2 = k / 4, qx = lerp(c0[0], c1[0], t2), qz = lerp(c0[1], c1[1], t2); rod(me, null, [qx, y, qz], [qx, y + 0.95, qz], 0.014, '#1a1418'); }
          for (const c of [c0, c1]) rod(me, null, [c[0], y + 0.95, c[1]], [c[0] - nx * 0.8, y + 0.95, c[1] - nz * 0.8], 0.03, '#1a1418');
          if (rnd() < 0.5) { so.addGeo(G.sphere, place(null, px + nx * 0.6 + tx * 0.7, y + 0.3, pz + nz * 0.6 + tz * 0.7, 0.5, 0.45, 0.5), '#3a6a3a'); ctx.b('glow').addGeo(G.sphere, place(null, px + nx * 0.65 + tx * 0.7, y + 0.52, pz + nz * 0.65 + tz * 0.7, 0.1, 0.1, 0.1), '#ff3a4a'); }
          void ry;
        }
      }
      // techo, parapeto y cosas de azotea
      so.floor(r.x1, r.z1, r.x2, r.z2, h, '#1c1824');
      const pc = '#2c2636';
      box(so, null, (r.x1 + r.x2) / 2, h + 0.5, r.z1 + 0.2, r.x2 - r.x1, 1, 0.4, pc); box(so, null, (r.x1 + r.x2) / 2, h + 0.5, r.z2 - 0.2, r.x2 - r.x1, 1, 0.4, pc);
      box(so, null, r.x1 + 0.2, h + 0.5, (r.z1 + r.z2) / 2, 0.4, 1, r.z2 - r.z1, pc); box(so, null, r.x2 - 0.2, h + 0.5, (r.z1 + r.z2) / 2, 0.4, 1, r.z2 - r.z1, pc);
      const nProps = Math.min(6, Math.floor((r.x2 - r.x1) * (r.z2 - r.z1) / 300) + 1);
      for (let k = 0; k < nProps; k++) {
        const px = lerp(r.x1 + 3, r.x2 - 3, rnd()), pz = lerp(r.z1 + 3, r.z2 - 3, rnd());
        if (rnd() < 0.5) box(so, null, px, h + 0.7, pz, 2.2, 1.4, 1.6, '#3a3446');
        else { cyl(so, null, px, h + 2.2, pz, 1.1, 2.0, '#4a4252'); for (const [ox, oz] of [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]]) box(so, null, px + ox, h + 0.6, pz + oz, 0.12, 1.2, 0.12, '#2a2432'); }
      }
      // antena con baliza roja
      if (h > 20) { const ax = lerp(r.x1, r.x2, 0.7), az = lerp(r.z1, r.z2, 0.3); box(so, null, ax, h + 3, az, 0.12, 6, 0.12, '#55505e'); gl.phase = 4.3; box(gl, null, ax, h + 6.1, az, 0.25, 0.25, 0.25, '#ff2030'); gl.phase = -1; ctx.halo(ax, h + 6.1, az, '#ff3040', 2.2, 4.3); }
      // ventanas que sangran luz (halos tenues en la fachada que da a la calle)
    });
  }

  // ---------------------------------------------------------------- boliches
  function clubFrame(c) { return frameAt(c.x, c.z, c.rot || 0); }
  function buildClubs(lv) {
    (lv.clubs || []).forEach((c, i) => { clubIndex[c.id] = i; buildClub(lv, c, i); });
  }
  function buildClub(lv, c, i) {
    const F = clubFrame(c), so = ctx.b('solid'), gl = ctx.b('glow'), me = ctx.b('metal'), sg = ctx.b('signs');
    const pal = c.palette || {}, neon = col(pal.neon || '#ff2bd6'), alt = col(pal.alt || '#7b2cff');
    const w = c.w, d = c.d, h = c.h, fz = d / 2;           // fachada en z local = d/2
    const body = { 'club-efx': '#2a161c', 'pride-room': '#2a2036', 'latex-bar': '#2c1012', velvet: '#26182e' }[c.id] || '#251a24';
    box(so, F, 0, h / 2, 0, w, h, d, body);
    box(so, F, 0, h + 0.4, fz - 0.3, w, 0.8, 0.6, '#0e0a14');
    // zócalo brillante y vereda frente a la puerta (alfombra)
    box(me, F, 0, 0.35, fz + 0.02, w, 0.7, 0.08, '#0a0a10');
    const carpet = { 'club-efx': '#3a0a3a', 'pride-room': '#2a0a40', 'latex-bar': '#5a0610', velvet: '#3a0a52' }[c.id] || '#300a30';
    so.hq(local(F, -1.3, 0.015, fz), local(F, 1.3, 0.015, fz), local(F, 1.3, 0.015, fz + 3.2), local(F, -1.3, 0.015, fz + 3.2), carpet);
    gl.phase = i;
    // contorno de neón de la fachada
    const inset = 0.45, tz = fz + 0.08, t = 0.13;
    box(gl, F, 0, h - inset, tz, w - inset * 2, t, t, neon); box(gl, F, 0, inset + 0.6, tz, w - inset * 2, t, t, alt);
    box(gl, F, -w / 2 + inset, (h + 0.6) / 2, tz, t, h - 0.6 - inset * 2, t, neon); box(gl, F, w / 2 - inset, (h + 0.6) / 2, tz, t, h - 0.6 - inset * 2, t, neon);
    // puerta: hueco oscuro, luz interior y marco de neón
    const dw = 2.4, dh = 3.0;
    box(so, F, 0, dh / 2, fz - 0.15, dw + 0.4, dh + 0.3, 0.4, '#050308');
    gl.phase = -1; box(gl, F, 0, dh / 2, fz - 0.05, dw, dh, 0.05, alt.clone().multiplyScalar(0.55)); gl.phase = i;
    box(gl, F, -dw / 2 - 0.08, dh / 2, tz, 0.1, dh, 0.1, neon); box(gl, F, dw / 2 + 0.08, dh / 2, tz, 0.1, dh, 0.1, neon); box(gl, F, 0, dh + 0.08, tz, dw + 0.26, 0.1, 0.1, neon);
    // marquesina con línea de luces
    box(so, F, 0, 3.55, fz + 0.9, 5.4, 0.32, 1.8, '#0c0912');
    box(gl, F, 0, 3.38, fz + 1.79, 5.4, 0.07, 0.05, neon);
    for (let k = -4; k <= 4; k++) { const p = local(F, k * 0.6, 3.36, fz + 1.5); ctx.halo(p.x, p.y, p.z, '#ffe6c8', 0.28, i); }
    // cartel con el nombre
    const sw = Math.min(w * 0.72, 13), sh = sw / 4, sy = 4.15 + sh / 2, n = Math.max(1, (lv.clubs || []).length);
    const uv = [0, 1 - (i + 1) / n, 1, 1 - i / n];
    sg.phase = i;
    sg.quad(local(F, -sw / 2, sy - sh / 2, fz + 0.22), local(F, sw / 2, sy - sh / 2, fz + 0.22), local(F, sw / 2, sy + sh / 2, fz + 0.22), local(F, -sw / 2, sy + sh / 2, fz + 0.22), '#ffffff', [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
    sg.phase = -1;
    box(so, F, 0, sy, fz + 0.1, sw + 0.4, sh + 0.3, 0.14, '#08060c');
    for (let k = -2; k <= 2; k++) { const p = local(F, k * sw / 5, sy, fz + 0.9); ctx.halo(p.x, p.y, p.z, neon.clone().multiplyScalar(0.45), sh * 1.1, i); }
    // detalles por boliche
    if (c.id === 'pride-room') {
      const RB = (window.VS_Tex && VS_Tex.RAINBOW) || [];
      RB.forEach((k, j) => { box(gl, F, 0, sy + sh / 2 + 0.7 + (5 - j) * 0.34, tz, w - 1.6, 0.22, 0.08, k); });
    } else if (c.id === 'latex-bar') {
      for (let k = 0; k < 6; k++) { const x = -w / 2 + 1.6 + k * (w - 3.2) / 5; if (Math.abs(x) < 3) continue; box(gl, F, x, (h + 1) / 2 + 0.3, tz, 0.12, h - 2.4, 0.12, k % 2 ? neon : alt); }
      // labios de neón
      lips(gl, F, 0, sy + sh / 2 + 1.6, tz, 1.4, neon);
    } else if (c.id === 'velvet') {
      // cortinas de terciopelo a los costados de la puerta
      for (const s of [-1, 1]) for (let k = 0; k < 5; k++) box(so, F, s * (dw / 2 + 0.35 + k * 0.12), dh / 2 + 0.1, fz + 0.12, 0.13, dh + 0.2, 0.12 + (k % 2) * 0.06, k % 2 ? '#4a0e6a' : '#3a0a55');
      for (let k = 0; k < 4; k++) box(gl, F, 0, 6.5 + k * 2.1, tz, w * (0.82 - k * 0.15), 0.1, 0.1, k % 2 ? neon : alt);
    } else {
      // CLUB EFX: rombos de neón y franjas verticales
      for (let k = 0; k < 4; k++) { const x = (k - 1.5) * w / 4.6; box(gl, F, x, sy + sh / 2 + 2.2, tz, 0.12, 2.6, 0.12, alt, 0, 0, Math.PI / 4); box(gl, F, x, sy + sh / 2 + 2.2, tz, 0.12, 2.6, 0.12, neon, 0, 0, -Math.PI / 4); }
    }
    gl.phase = -1;
    // ventanas angostas que laten arriba
    gl.phase = i;
    for (let k = 0; k < 3; k++) { const x = (k - 1) * w / 3.4; if (c.id === 'pride-room') continue; box(gl, F, x, h - 2.4, tz - 0.04, 1.4, 0.18, 0.05, alt.clone().multiplyScalar(0.8)); }
    gl.phase = -1;
    // reflejos en el piso mojado: puerta, cartel y contorno
    const dp = local(F, 0, 0, fz + 0.2);
    addDecal(dp.x, dp.z, 3.6, 9, (c.rot || 0) + Math.PI, alt, 0.42, 'streak', i);
    addDecal(dp.x, dp.z, sw * 0.9, 12, (c.rot || 0) + Math.PI, neon, 0.32, 'streak', i);
    const pp = local(F, 0, 0, fz + 2.2); addDecal(pp.x, pp.z, 7, 6, c.rot || 0, neon, 0.28, 'pool', i);
    for (const s of [-1, 1]) { const e = local(F, s * (w / 2 - inset), 0, fz + 0.2); addDecal(e.x, e.z, 1.4, 7, (c.rot || 0) + Math.PI, neon, 0.3, 'streak', i); }
    // halo grande de la puerta y luz real (late)
    const hp = local(F, 0, 2.2, fz + 0.6); ctx.halo(hp.x, hp.y, hp.z, alt.clone().multiplyScalar(0.6), 3.2, i);
    // antorchas (fueguitos) a los lados de la puerta (v2)
    for (const s of [-1, 1]) torch(F, s * (dw / 2 + 0.75), 2.7, fz + 0.05);
    const L = new T.PointLight(neon.getHex(), 1, 26, 2); const lp = local(F, 0, 3.0, fz + 2.6); L.position.copy(lp); ctx.add(L);
    ctx.lights.push({ light: L, i, base: 160 });
    // reflectores en la azotea (haces que barren el cielo con la niebla)
    if (c.id === 'club-efx' || c.id === 'latex-bar') for (const s of [-1, 1]) { const p = local(F, s * w * 0.3, h + 0.8, 0); ctx.beams.push({ x: p.x, y: p.y, z: p.z, color: s > 0 ? neon : alt, ph: i * 1.7 + (s > 0 ? 0 : 2.4), i }); box(me, null, p.x, p.y - 0.3, p.z, 0.9, 0.6, 0.9, '#222028'); }
    // cola de gente: valla de cromo + cordón
    buildQueueRope(lv, c, i);
  }
  function lips(b, F, x, y, z, s, color) {
    const N = 10;
    for (let k = 0; k < N; k++) {
      const a0 = Math.PI * k / N, a1 = Math.PI * (k + 1) / N;
      const up = (a) => [Math.cos(a) * s, Math.sin(a) * s * 0.45 + Math.abs(Math.sin(a * 2)) * s * 0.12];
      const dn = (a) => [Math.cos(a) * s, -Math.sin(a) * s * 0.5];
      for (const fn of [up, dn]) { const p = fn(a0), q = fn(a1); rod(b, F, [x + p[0], y + p[1], z], [x + q[0], y + q[1], z], 0.06, color); }
    }
  }
  function queueOf(lv, c) {
    const door = c.door || { x: c.x, z: c.z };
    let best = null, bd = 9;
    for (const q of lv.colliders || []) if (q.model === 'queue') { const d = Math.hypot(q.x - door.x, q.z - door.z); if (d < bd + Math.max(q.w, q.d) / 2) { if (!best || d < bd) { best = q; bd = d; } } }
    return best;
  }
  function buildQueueRope(lv, c, i) {
    const q = queueOf(lv, c); if (!q) return;
    const ch = ctx.b('chrome'), so = ctx.b('solid'), n = V3(Math.sin(c.rot || 0), 0, Math.cos(c.rot || 0));
    const alongX = q.w > q.d, L = Math.max(q.w, q.d), y0 = gh(lv, q.x, q.z);
    const ropeC = { 'latex-bar': '#9a0a1a', 'pride-room': '#7a1aa0', velvet: '#6a1290' }[c.id] || '#a01060';
    const posts = Math.max(2, Math.round(L / 1.4) + 1), off = 0.45;   // valla del lado de la calle
    const pts = [];
    for (let k = 0; k < posts; k++) {
      const a = -L / 2 + L * k / (posts - 1), px = q.x + (alongX ? a : 0) + n.x * off, pz = q.z + (alongX ? 0 : a) + n.z * off;
      cyl(ch, null, px, y0 + 0.5, pz, 0.035, 1.0, '#ffffff'); cyl(ch, null, px, y0 + 0.02, pz, 0.16, 0.04, '#ffffff'); ch.addGeo(G.sphere, place(null, px, y0 + 1.03, pz, 0.1, 0.1, 0.1), '#ffffff');
      pts.push([px, y0 + 0.92, pz]);
    }
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1], m = 6;
      for (let s = 0; s < m; s++) { const t0 = s / m, t1 = (s + 1) / m, sag = (t) => -0.16 * Math.sin(t * Math.PI); rod(so, null, [lerp(a[0], b[0], t0), a[1] + sag(t0), lerp(a[2], b[2], t0)], [lerp(a[0], b[0], t1), a[1] + sag(t1), lerp(a[2], b[2], t1)], 0.03, ropeC); }
    }
    ctx.queues = ctx.queues || []; ctx.queues.push({ q, club: c, i, n, alongX, L });
  }

  // ---------------------------------------------------------------- gente (VS_Crowd): colas, patovica y grupitos que bailan
  function buildCrowd(lv) {
    if (!window.VS_Crowd || !VS_Crowd.create) return;
    const people = [], rnd = rng(hash('gente-' + lv.id));
    for (const Q of ctx.queues || []) {
      const { q, club, n, alongX, L } = Q, door = club.door || { x: club.x, z: club.z };
      // la cola va del extremo cercano a la puerta hacia afuera; mira a la puerta
      const a0 = alongX ? Math.sign(door.x - q.x) : Math.sign(door.z - q.z), count = Math.floor(L / 0.78);
      for (let k = 0; k < count; k++) {
        const a = a0 * (L / 2 - 0.4 - k * 0.78), x = q.x + (alongX ? a : 0) - n.x * 0.2 + (rnd() - 0.5) * 0.12, z = q.z + (alongX ? 0 : a) - n.z * 0.2 + (rnd() - 0.5) * 0.12;
        const toDoor = Math.atan2(door.x - x, door.z - z), chat = rnd() < 0.35;
        people.push({ x, z, yaw: chat ? toDoor + (rnd() < 0.5 ? 1.4 : -1.4) : toDoor + (rnd() - 0.5) * 0.4, act: chat ? (rnd() < 0.5 ? 0 : 7) : rnd() < 0.3 ? 1 : (rnd() < 0.5 ? 7 : 2), ph: rnd() * 6 });
      }
      // patovica al otro lado de la puerta, mirando a la calle
      const side = alongX ? -a0 : -a0, bx = door.x + (alongX ? side * 1.9 : 0) - n.x * 0.6, bz = door.z + (alongX ? 0 : side * 1.9) - n.z * 0.6;
      people.push({ x: bx, z: bz, yaw: club.rot || 0, act: 0, woman: 0, sc: 1.08, bouncer: true, ph: 0 });
    }
    // grupitos bailando contra la pared, lejos de la puerta
    for (const c of lv.clubs || []) {
      const F = clubFrame(c), fz = c.d / 2;
      for (const s of [-1, 1]) {
        if (queueOf(lv, c) && s > 0) continue;
        for (let k = 0; k < 3; k++) {
          const p = local(F, s * (c.w / 2 - 2.2 - k * 0.9), 0, fz + 0.9 + (k % 2) * 0.7);
          people.push({ x: p.x, z: p.z, yaw: (c.rot || 0) + (rnd() - 0.5) * 2.4, act: 3, ph: rnd() * 6 });
        }
      }
    }
    // curiosos mirando la vidriera de la tienda
    const S = lv.store;
    if (S && S.window) {
      const n = V3(Math.sin(S.rot || 0), 0, Math.cos(S.rot || 0)), tx = n.z, tz = -n.x;
      [[-2.4, 1.3, 0], [-1.6, 1.6, 7], [3.6, 1.4, 1]].forEach(([a, off, act]) => {
        const x = S.window.x + tx * a - n.x * (1.6 - off), z = S.window.z + tz * a - n.z * (1.6 - off);
        people.push({ x, z, yaw: (S.rot || 0) + Math.PI + (rnd() - 0.5) * 0.5, act, ph: rnd() * 6 });
      });
    }
    try {
      const crowd = VS_Crowd.create({ T, people, low: isTouch(), seed: 31, groundY: (x, z) => gh(lv, x, z) });
      ctx.crowd = crowd; root.add(crowd.group);
    } catch (e) { console.warn('[VS_World] VS_Crowd', e); }
  }

  // ---------------------------------------------------------------- faroles, árboles, autos, bolardos
  function buildLamps(lv) {
    const me = ctx.b('metal'), gl = ctx.b('glow');
    for (const L of (lv.decor || {}).lamps || []) {
      const y0 = gh(lv, L.x, L.z), hgt = 5.6;
      // el brazo apunta hacia la calle más cercana
      const toX = Math.abs(L.x) > 12 ? 0 : -Math.sign(L.x), toZ = Math.abs(L.x) > 12 ? -Math.sign(L.z) : 0;
      cyl(me, null, L.x, y0 + hgt / 2, L.z, 0.08, hgt, '#2a2834'); cyl(me, null, L.x, y0 + 0.3, L.z, 0.16, 0.6, '#22202a');
      const hx = L.x + toX * 1.3, hz = L.z + toZ * 1.3;
      rod(me, null, [L.x, y0 + hgt - 0.1, L.z], [hx, y0 + hgt + 0.15, hz], 0.05, '#2a2834');
      box(me, null, hx, y0 + hgt + 0.1, hz, 0.7, 0.16, 0.38, '#1e1c26', Math.atan2(toX, toZ));
      gl.phase = -1; box(gl, null, hx, y0 + hgt, hz, 0.55, 0.04, 0.28, '#ffd9a8', Math.atan2(toX, toZ));
      ctx.halo(hx, y0 + hgt - 0.05, hz, '#ffcf96', 1.5);
      addDecal(hx, hz, 8, 8, 0, '#ffb870', 0.42, 'pool', -1, 4);
      addDecal(hx + toX * 2.6, hz + toZ * 2.6, 1.6, 5.5, Math.atan2(toX, toZ), '#ffcf96', 0.3, 'streak', -1, 3);
      // banderín EFX colgado del poste (v2): brazo corto hacia la calle y banner vertical de doble faz, de cara al sentido de la vereda
      const bnb = ctx.b('banners'), along = Math.atan2(toZ === 0 ? 0 : 1, toZ === 0 ? 1 : 0), k = (Math.round(L.x * 7 + L.z) % 4 + 4) % 4;
      const Fb = frameAt(L.x + toX * 0.42, L.z + toZ * 0.42, along, y0);
      rod(me, null, [L.x, y0 + 4.75, L.z], [L.x + toX * 0.75, y0 + 4.75, L.z + toZ * 0.75], 0.025, '#2a2834');
      bannerQuad(bnb, Fb, 0, 2.95, 0, 0.55, 1.75, [0, 1, 3, 2][k]);
    }
  }
  function buildTrees(lv) {
    const so = ctx.b('solid'), gl = ctx.b('glow');
    for (const t of (lv.decor || {}).trees || []) {
      const y0 = gh(lv, t.x, t.z), rnd = rng(hash(t.x + ':' + t.z)), H = 6 + rnd() * 2, lean = (rnd() - 0.5) * 0.5;
      box(so, null, t.x, y0 + 0.25, t.z, 1.1, 0.5, 1.1, '#2a2632');
      let px = t.x, pz = t.z, py = y0 + 0.4;
      for (let k = 0; k < 7; k++) { const nx = t.x + Math.sin(k / 6 * 1.2) * lean, ny = y0 + 0.4 + (H - 0.4) * (k + 1) / 7; rod(so, null, [px, py, pz], [nx, ny, t.z], 0.17 - k * 0.012, k % 2 ? '#4a3a34' : '#55443c'); px = nx; py = ny; }
      for (let k = 0; k < 9; k++) {
        const a = k / 9 * Math.PI * 2 + rnd(), L = 2.6 + rnd() * 0.8, ex = px + Math.sin(a) * L, ez = pz + Math.cos(a) * L;
        rod(so, null, [px, py, pz], [lerp(px, ex, 0.55), py + 0.35, lerp(pz, ez, 0.55)], 0.09, '#1f4a3a');
        rod(so, null, [lerp(px, ex, 0.55), py + 0.35, lerp(pz, ez, 0.55)], [ex, py - 0.9, ez], 0.07, '#1a3f32');
      }
      // luz violeta desde el cantero hacia la copa
      gl.phase = -1; box(gl, null, t.x, y0 + 0.52, t.z, 0.3, 0.04, 0.3, '#b070ff');
      ctx.halo(t.x, y0 + 1.2, t.z, '#9b5cff', 1.6);
      addBeamQuad(t.x, y0 + 0.5, t.z, 0.9, H * 0.9, '#7b2cff', 0.12);
    }
  }
  // haz vertical (dos planos cruzados) con el calco 'beam'
  function addBeamQuad(x, y, z, w, h, color, k, phase = -1) {
    const D = (window.VS_Tex && VS_Tex.DECAL.beam) || [0, 0, 1, 1], b = ctx.b('add'), c = col(color).clone().multiplyScalar(k);
    b.phase = phase;
    for (const a of [0, Math.PI / 2]) {
      const dx = Math.cos(a) * w / 2, dz = Math.sin(a) * w / 2;
      b.quad(V3(x - dx, y, z - dz), V3(x + dx, y, z + dz), V3(x + dx, y + h, z + dz), V3(x - dx, y + h, z - dz), c, [[D[0], D[1]], [D[2], D[1]], [D[2], D[3]], [D[0], D[3]]]);
      b.quad(V3(x + dx, y, z + dz), V3(x - dx, y, z - dz), V3(x - dx, y + h, z - dz), V3(x + dx, y + h, z + dz), c, [[D[0], D[1]], [D[2], D[1]], [D[2], D[3]], [D[0], D[3]]]);
    }
    b.phase = -1;
  }
  function buildProps(lv) {
    const me = ctx.b('metal'), gl = ctx.b('glow'), ch = ctx.b('chrome'), so = ctx.b('solid');
    for (const o of lv.colliders || []) {
      const y0 = gh(lv, o.x, o.z);
      if (o.model === 'car' || o.model === 'taxi') {
        const F = frameAt(o.x, o.z, o.rot || 0, y0), taxi = o.model === 'taxi', rnd = rng(hash(o.x + '/' + o.z));
        const bodyC = taxi ? '#111114' : ['#6a1a3a', '#1e2a4a', '#2a2a30', '#d8d4dc'][Math.floor(rnd() * 4)], L = Math.max(o.w, o.d), Wd = Math.min(o.w, o.d);
        box(me, F, 0, 0.62, 0, Wd, 0.62, L, bodyC);
        box(me, F, 0, 1.15, -0.25, Wd * 0.86, 0.5, L * 0.5, taxi ? '#e8c21a' : bodyC);
        box(me, F, 0, 1.15, -0.25, Wd * 0.88, 0.36, L * 0.46, '#0c0e18');
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) so.addGeo(G.cyl, new T.Matrix4().multiplyMatrices(F, place(null, sx * (Wd / 2 - 0.05), 0.33, sz * (L / 2 - 0.75), 0.66, 0.24, 0.66, 0, 0, Math.PI / 2)), '#111');
        gl.phase = -1;
        for (const s of [-1, 1]) { box(gl, F, s * (Wd / 2 - 0.25), 0.7, L / 2 + 0.01, 0.35, 0.12, 0.04, '#fff4e0'); box(gl, F, s * (Wd / 2 - 0.22), 0.75, -L / 2 - 0.01, 0.3, 0.1, 0.04, '#ff2030'); }
        const tl = local(F, 0, 0.75, -L / 2 - 0.2); ctx.halo(tl.x, tl.y, tl.z, '#ff2030', 1.2);
        if (taxi) { box(gl, F, 0, 1.47, -0.25, 0.5, 0.14, 0.22, '#ffe14d'); }
      } else if (o.model === 'truck') {
        const F = frameAt(o.x, o.z, o.rot || 0, y0);
        box(me, F, 0, 1.55, 0, o.w, 2.5, o.d, '#f2e8f0'); box(me, F, 0, 0.35, 0, o.w * 0.9, 0.3, o.d * 0.9, '#222');
        box(gl, F, 0.2, 1.75, o.d / 2 + 0.01, o.w * 0.55, 0.9, 0.04, '#ffd9a0');
        box(gl, F, 0, 2.85, o.d / 2 + 0.02, o.w * 0.9, 0.22, 0.04, '#ff2bd6');
        for (let k = -3; k <= 3; k++) { const p = local(F, k * 0.7, 2.6, o.d / 2 + 0.4); ctx.halo(p.x, p.y, p.z, '#ffe6c8', 0.5); }
        const fp = local(F, 0, 0, o.d / 2 + 1.6); addDecal(fp.x, fp.z, 4.5, 3, o.rot || 0, '#ffd9a0', 0.22, 'pool', -1, 2);
      } else if (o.model === 'busstop') {
        // refugio: techo con filete rojo, vidrio trasero, banco y afiche iluminado mirando al sur (a quien viene caminando)
        const fc = o.face || -1, hw = o.w / 2, hd = o.d / 2, back = o.x - fc * hw;
        for (const sz of [-1, 1]) { box(me, null, back, y0 + 1.25, o.z + sz * (hd - 0.06), 0.08, 2.5, 0.08, '#1a1418'); box(me, null, o.x + fc * hw * 0.8, y0 + 1.25, o.z + sz * (hd - 0.06), 0.08, 2.5, 0.08, '#1a1418'); }
        box(me, null, o.x, y0 + 2.55, o.z, o.w + 0.2, 0.1, o.d + 0.2, '#141014');
        gl.phase = -1; box(gl, null, o.x + fc * (hw + 0.1), y0 + 2.5, o.z, 0.04, 0.07, o.d + 0.2, '#e0102a');
        box(ch, null, back, y0 + 1.4, o.z, 0.03, 1.9, o.d - 0.3, '#ffffff');
        box(so, null, back + fc * 0.3, y0 + 0.46, o.z, 0.42, 0.06, o.d * 0.7, '#3a2a2e');
        // afiche (atlas de banners: 4 = EFX15, 5 = SENTÍ LA LIBERTAD) en la punta sur, de cara al sur, y otro en la punta norte
        const bn = ctx.b('banners'), ai = o.ad === 'EFX15' ? 4 : 5;
        for (const end of [-1, 1]) {
          const z = o.z + end * (hd + 0.02), Fp = frameAt(o.x, z, end < 0 ? Math.PI : 0, y0);
          box(me, null, o.x, y0 + 1.3, z - end * 0.04, 1.2, 2.3, 0.08, '#141014');
          bannerQuad(bn, Fp, 0, 0.25, 0.02, 1.0, 2.0, end < 0 ? ai : (ai === 4 ? 5 : 4));
          const hp = local(Fp, 0, 1.3, 0.6); ctx.halo(hp.x, hp.y, hp.z, col('#ff6a4a').clone().multiplyScalar(0.3), 2.2);
        }
        const lp = V3(o.x, y0 + 2.4, o.z); ctx.halo(lp.x, lp.y, lp.z, '#ffe2c8', 1.2);
      } else if (o.model === 'bench') {
        const alongZ = o.d > o.w, L = Math.max(o.w, o.d), fc = o.face || 1, bx = alongZ ? -fc : 0, bz = alongZ ? 0 : -fc;
        for (let k = 0; k < 3; k++) { const off = (k - 1) * 0.13; box(so, null, o.x + (alongZ ? off : 0), y0 + 0.45, o.z + (alongZ ? 0 : off), alongZ ? 0.1 : L, 0.04, alongZ ? L : 0.1, '#8a5a3a'); }
        for (let k = 0; k < 2; k++) box(so, null, o.x + bx * 0.24, y0 + 0.62 + k * 0.14, o.z + bz * 0.24, alongZ ? 0.04 : L, 0.1, alongZ ? L : 0.04, '#8a5a3a');
        for (const s2 of [-1, 1]) box(me, null, o.x + (alongZ ? 0 : s2 * (L / 2 - 0.15)), y0 + 0.36, o.z + (alongZ ? s2 * (L / 2 - 0.15) : 0), alongZ ? 0.5 : 0.06, 0.7, alongZ ? 0.06 : 0.5, '#1a1418');
      } else if (o.model === 'planter') {
        const rnd = rng(hash('pl' + o.x + o.z));
        box(so, null, o.x, y0 + 0.27, o.z, o.w, 0.55, o.d, '#8a7f7a'); box(so, null, o.x, y0 + 0.56, o.z, o.w + 0.08, 0.06, o.d + 0.08, '#a29890');
        box(so, null, o.x, y0 + 0.55, o.z, o.w - 0.12, 0.04, o.d - 0.12, '#3a2a22');
        const L = Math.max(o.w, o.d), alongZ = o.d > o.w;
        for (let k = 0; k < 5; k++) {
          const t2 = (k + 0.5) / 5 - 0.5, px = o.x + (alongZ ? (rnd() - 0.5) * 0.3 : t2 * L * 0.85), pz = o.z + (alongZ ? t2 * L * 0.85 : (rnd() - 0.5) * 0.3), r = 0.28 + rnd() * 0.16;
          so.addGeo(G.sphere, place(null, px, y0 + 0.62 + r * 0.6, pz, r * 2, r * 1.6, r * 2), ['#2f6a3a', '#3a7a40', '#2a5a34'][k % 3]);
          if (rnd() < 0.7) for (let f = 0; f < 3; f++) so.addGeo(G.sphere, place(null, px + (rnd() - 0.5) * r * 1.4, y0 + 0.7 + r * 1.1, pz + (rnd() - 0.5) * r * 1.4, 0.1, 0.1, 0.1), ['#ff3a4a', '#ffd04a', '#ff8ad0', '#ffffff'][(k + f) % 4]);
        }
      } else if (o.model === 'bollard') {
        cyl(ch, null, o.x, y0 + (o.h || 0.9) / 2, o.z, o.r, o.h || 0.9, '#ffffff');
        gl.phase = -2; cyl(gl, null, o.x, y0 + (o.h || 0.9) - 0.12, o.z, o.r + 0.01, 0.06, '#ff2bd6'); gl.phase = -1;
      }
    }
  }

  // ---------------------------------------------------------------- billboards y guiños LGBT+
  function buildBillboards(lv) {
    const bb = ctx.b('billboards'), me = ctx.b('metal'), gl = ctx.b('glow'), texts = ctx.bbTexts || ['EUFORIAX'], n = texts.length;
    for (const B of (lv.decor || {}).billboards || []) {
      const F = frameAt(B.x, B.z, B.rot || 0, B.y), w = B.w || 12, h = B.h || 5, i = Math.max(0, texts.indexOf(B.text || 'EUFORIAX'));
      const uv = [0, 1 - (i + 1) / n, 1, 1 - i / n];
      bb.quad(local(F, -w / 2, -h / 2, 0.25), local(F, w / 2, -h / 2, 0.25), local(F, w / 2, h / 2, 0.25), local(F, -w / 2, h / 2, 0.25), '#ffffff', [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
      box(me, F, 0, 0, 0.1, w + 0.5, h + 0.5, 0.28, '#14121a');
      for (let k = -1; k <= 1; k++) { const p = local(F, k * w / 3, h / 2 + 0.5, 0.9); rod(me, F, [k * w / 3, h / 2 + 0.25, 0.3], [k * w / 3, h / 2 + 0.55, 0.95], 0.04, '#222'); gl.phase = -1; box(gl, null, p.x, p.y, p.z, 0.35, 0.12, 0.35, '#fff0f8'); ctx.halo(p.x, p.y - 0.2, p.z, '#ffd1f3', 1.2); }
      const c = local(F, 0, 0, 2.5); ctx.halo(c.x, c.y, c.z, col('#ff2bd6').clone().multiplyScalar(0.35), Math.max(w, h) * 0.8, -1);
      if (B.y > 25) for (const s of [-1, 1]) box(me, F, s * w * 0.3, -B.y / 2 + 1, -0.6, 0.3, 4, 0.3, '#1a1820');
    }
  }
  function buildPride(lv) {
    const fl = ctx.b('flag'), me = ctx.b('metal'), mu = ctx.b('mural'), gl = ctx.b('glow');
    for (const p of (lv.decor || {}).pride || []) {
      if (p.kind === 'flag') {
        // mástil saliendo de la pared a 35°, bandera colgando ondulante
        const F = frameAt(p.x, p.z, p.rot || 0), base = local(F, 0, 5.4, 0.1), tip = local(F, 0, 7.3, 2.6);
        rod(me, null, [base.x, base.y, base.z], [tip.x, tip.y, tip.z], 0.05, '#c8c4d4');
        const fw = 2.4, fh = 1.5, segs = 8;
        for (let s = 0; s < segs; s++) {
          const t0 = s / segs, t1 = (s + 1) / segs;
          const a0 = new T.Vector3().lerpVectors(base, tip, 0.12 + 0.86 * t0), a1 = new T.Vector3().lerpVectors(base, tip, 0.12 + 0.86 * t1);
          // la bandera cuelga del mástil: u a lo largo del mástil (desde la pared), v hacia abajo
          fl.quad(V3(a0.x, a0.y - fh, a0.z), V3(a1.x, a1.y - fh, a1.z), a1, a0, '#ffffff', [[t0, 0], [t1, 0], [t1, 1], [t0, 1]]);
        }
        void fw;
        const sp = local(F, 0, 4.6, 1.2); ctx.halo(sp.x, sp.y, sp.z, '#ffffff', 1.4);
      } else if (p.kind === 'mural') {
        const F = frameAt(p.x, p.z, p.rot || 0), w = p.w || 18, h = p.h || 7, y0 = 4.4;
        mu.quad(local(F, -w / 2, y0, 0.06), local(F, w / 2, y0, 0.06), local(F, w / 2, y0 + h, 0.06), local(F, -w / 2, y0 + h, 0.06), '#ffffff');
        for (const s of [-0.3, 0.3]) { const q = local(F, s * w, y0 - 0.3, 0.5); gl.phase = -1; box(gl, null, q.x, q.y, q.z, 0.4, 0.15, 0.4, '#fff4ff'); ctx.halo(q.x, q.y + 0.4, q.z, '#ffd1f3', 2.2); }
        const c = local(F, 0, 0, 2.2); addDecal(c.x, c.z, w * 0.8, 4, p.rot || 0, '#ff8be6', 0.12, 'pool', -1, 2);
      }
    }
  }

  // ================================================================ v2: tienda EuforiaX
  // Fachada premium negro/rojo/cromo, marquesina con el wordmark en neón, vidriera iluminada con productos reales
  // (atlas VS_Tex.storeAtlas), maniquí con arnés y la «máquina del placer» animada. Marco local: puerta/vidriera en +z.
  function buildStore(lv) {
    const S = lv.store; if (!S) return;
    const F = frameAt(S.x, S.z, S.rot || 0), w = S.w, d = S.d, h = S.h, fz = d / 2;
    const so = ctx.b('solid'), me = ctx.b('metal'), gl = ctx.b('glow'), ch = ctx.b('chrome'), st = ctx.b('store'), rf = ctx.b('roof');
    const UV = (window.VS_Tex && VS_Tex.STORE_UV) || null;
    const toLocal = (p) => { const inv = new T.Matrix4().copy(F).invert(); return V3(p.x, 0, p.z).applyMatrix4(inv); };
    const wl = toLocal(S.window || { x: S.x, z: S.z + fz }), dl = toLocal(S.door || { x: S.x, z: S.z + fz });
    const DEP = 5;                                       // fondo de la vidriera
    const wx0 = Math.max(-w / 2 + 1.2, Math.min(wl.x, dl.x + 3) - 0.4), wx1 = Math.min(w / 2 - 1.2, wl.x + 6.2);   // vidriera
    const y0 = 0.45, y1 = 4.1, iz = fz - DEP;
    const dx = dl.x, dw = 2.3;
    const BLACK = '#0b0709', RED = '#e0102a';
    // cuerpo trasero + paredes del frente alrededor del hueco de la vidriera
    box(so, F, 0, h / 2, (-fz + iz) / 2, w, h, iz + fz, '#120a0e');
    const L0 = -w / 2, R0 = w / 2;
    box(so, F, (L0 + wx0) / 2, h / 2, (iz + fz) / 2, wx0 - L0, h, DEP, BLACK);
    box(so, F, (wx1 + R0) / 2, h / 2, (iz + fz) / 2, R0 - wx1, h, DEP, BLACK);
    box(so, F, (wx0 + wx1) / 2, (y1 + h) / 2, (iz + fz) / 2, wx1 - wx0, h - y1, DEP, BLACK);
    box(me, F, (wx0 + wx1) / 2, y0 / 2, fz - 0.3, wx1 - wx0, y0, 0.6, '#1a1014');
    box(so, F, 0, h + 0.35, fz - 0.3, w + 0.2, 0.7, 0.7, '#08050a');
    // revestimiento: zócalo y pilastras de cromo, filetes rojos de neón
    box(ch, F, 0, 0.12, fz + 0.04, w, 0.24, 0.1, '#ffffff');
    for (const x of [L0 + 0.15, wx0 - 0.12, wx1 + 0.12, R0 - 0.15]) box(ch, F, x, h / 2, fz + 0.06, 0.24, h, 0.14, '#ffffff');
    box(ch, F, (wx0 + wx1) / 2, y1 + 0.08, fz + 0.06, wx1 - wx0 + 0.3, 0.16, 0.14, '#ffffff');
    box(ch, F, (wx0 + wx1) / 2, y0 - 0.06, fz + 0.06, wx1 - wx0 + 0.3, 0.12, 0.14, '#ffffff');
    gl.phase = -1;
    box(gl, F, 0, h - 0.3, fz + 0.12, w - 0.6, 0.1, 0.08, RED);
    box(gl, F, (wx0 + wx1) / 2, y1 + 0.24, fz + 0.14, wx1 - wx0, 0.07, 0.06, RED);
    box(gl, F, (wx0 + wx1) / 2, y0 + 0.02, fz + 0.14, wx1 - wx0, 0.05, 0.06, '#ff2bd6');
    // puerta de vidrio con interior cálido, marco cromado y toldo
    box(gl, F, dx, 1.5, fz + 0.02, dw, 3.0, 0.04, '#d8a8a0');
    box(so, F, dx, 1.5, fz + 0.05, 0.06, 3.0, 0.05, '#2a1418');
    for (const s2 of [-1, 1]) box(ch, F, dx + s2 * (dw / 2 + 0.06), 1.55, fz + 0.06, 0.12, 3.1, 0.12, '#ffffff');
    box(ch, F, dx, 3.08, fz + 0.06, dw + 0.24, 0.12, 0.12, '#ffffff');
    for (const s2 of [-1, 1]) box(ch, F, dx + s2 * 0.18, 1.2, fz + 0.12, 0.04, 0.7, 0.04, '#ffffff');
    // toldo negro con borde rojo sobre la puerta
    const aw = dw + 1.6;
    so.quad(local(F, dx + aw / 2, 3.35, fz + 0.05), local(F, dx - aw / 2, 3.35, fz + 0.05), local(F, dx - aw / 2, 3.0, fz + 1.4), local(F, dx + aw / 2, 3.0, fz + 1.4), BLACK);
    so.quad(local(F, dx - aw / 2, 3.35, fz + 0.05), local(F, dx + aw / 2, 3.35, fz + 0.05), local(F, dx + aw / 2, 3.0, fz + 1.4), local(F, dx - aw / 2, 3.0, fz + 1.4), BLACK);
    box(gl, F, dx, 2.92, fz + 1.4, aw, 0.16, 0.04, RED);
    // marquesina: panel negro + wordmark de neón (atlas del cartel de techo) + fueguitos de verdad
    const mw = Math.min(wx1 - wx0 + 1.5, 13), mh = mw / 4, my = y1 + 0.55 + mh / 2, mx = (wx0 + wx1) / 2;
    box(so, F, mx, my, fz + 0.1, mw + 0.6, mh + 0.3, 0.16, '#050305');
    rf.phase = -1;
    rf.quad(local(F, mx - mw / 2, my - mh / 2, fz + 0.22), local(F, mx + mw / 2, my - mh / 2, fz + 0.22), local(F, mx + mw / 2, my + mh / 2, fz + 0.22), local(F, mx - mw / 2, my + mh / 2, fz + 0.22), '#ffffff');
    for (let k = -3; k <= 3; k++) { const p = local(F, mx + k * mw / 7, my, fz + 1.0); ctx.halo(p.x, p.y, p.z, col('#ff2a1e').clone().multiplyScalar(0.45), mh * 1.2); }
    // cartel de techo de la tienda: letras de neón paradas sobre la cornisa, con estructura
    const rw = 13.5, rh = rw / 4, ry = h + 1.1 + rh / 2;
    rf.quad(local(F, -rw / 2, ry - rh / 2, fz - 1.2), local(F, rw / 2, ry - rh / 2, fz - 1.2), local(F, rw / 2, ry + rh / 2, fz - 1.2), local(F, -rw / 2, ry + rh / 2, fz - 1.2), '#ffffff');
    for (let k = -3; k <= 3; k++) { rod(me, F, [k * rw / 7, h + 0.7, fz - 1.3], [k * rw / 7, ry + rh / 2 - 0.3, fz - 1.3], 0.05, '#2a2228'); rod(me, F, [k * rw / 7, h + 0.7, fz - 2.4], [k * rw / 7, ry, fz - 1.35], 0.04, '#2a2228'); }
    box(me, F, 0, h + 0.85, fz - 1.3, rw, 0.12, 0.12, '#2a2228');
    for (const s2 of [-1, 1]) { const p = local(F, s2 * (rw / 2 + 0.6), h + 1.8, fz - 1.2); ctx.flame(p.x, p.y, p.z, 2.4, '#ff4a14'); box(me, null, p.x, h + 0.9, p.z, 0.6, 0.5, 0.6, '#1a1214'); ctx.halo(p.x, p.y, p.z, '#ff5a1e', 3.2); }
    const rc = local(F, 0, ry, fz + 1); ctx.halo(rc.x, rc.y, rc.z, col('#ff2a1e').clone().multiplyScalar(0.35), rw * 0.7);
    // antorchas a los lados de la puerta
    for (const s2 of [-1, 1]) torch(F, dx + s2 * (dw / 2 + 0.7), 2.5, fz + 0.06);
    // ---------- interior de la vidriera (materiales sin luz: se ve brillante desde la calle)
    const iw = wx1 - wx0, cx = (wx0 + wx1) / 2;
    // piso, techo y paredes claras (rosado cálido)
    const e = 0.02, Y0 = y0 + e, Y1 = y1 - e, X0 = wx0 + e, X1 = wx1 - e, IZ = iz + e;
    gl.hq(local(F, X0, Y0, fz - 0.05), local(F, X1, Y0, fz - 0.05), local(F, X1, Y0, IZ), local(F, X0, Y0, IZ), '#a8868c');
    gl.quad(local(F, X0, Y1, IZ), local(F, X1, Y1, IZ), local(F, X1, Y1, fz - 0.05), local(F, X0, Y1, fz - 0.05), '#c8aaa8');
    gl.quad(local(F, X0, Y0, fz), local(F, X0, Y0, IZ), local(F, X0, Y1, IZ), local(F, X0, Y1, fz), '#b08a90');
    gl.quad(local(F, X1, Y0, IZ), local(F, X1, Y0, fz), local(F, X1, Y1, fz), local(F, X1, Y1, IZ), '#b08a90');
    // pared del fondo con el arte de la tienda (atlas) y banda
    if (UV) {
      const u = UV.wall, b = UV.band;
      st.quad(local(F, X0, Y0, iz + 0.04), local(F, X1, Y0, iz + 0.04), local(F, X1, y1 - 0.5, iz + 0.04), local(F, X0, y1 - 0.5, iz + 0.04), '#ffffff', [[u[0], u[1]], [u[2], u[1]], [u[2], u[3]], [u[0], u[3]]]);
      st.quad(local(F, X0, y1 - 0.5, iz + 0.04), local(F, X1, y1 - 0.5, iz + 0.04), local(F, X1, Y1, iz + 0.04), local(F, X0, Y1, iz + 0.04), '#ffffff', [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]);
    }
    // podio central rojo con anillo de luz
    const mX = cx + iw * 0.06, mZ = fz - 2.2;
    cyl(me, F, mX, y0 + 0.15, mZ, 0.85, 0.3, '#16080c', G.cyl);
    gl.phase = 4.0; cyl(gl, F, mX, y0 + 0.31, mZ, 0.87, 0.04, RED, G.cyl); gl.phase = -1;
    // estantes a la derecha con cajas de productos (foto real en el frente)
    const shX0 = mX + 1.7, shX1 = wx1 - 0.25;
    const prod = (x, y, z, bw, bh, bd, i, colr) => {
      box(so, F, x, y + bh / 2, z, bw, bh, bd, colr || '#ffffff');
      if (!UV) return; const u = UV.prod(i);
      st.quad(local(F, x - bw / 2, y, z + bd / 2 + 0.005), local(F, x + bw / 2, y, z + bd / 2 + 0.005), local(F, x + bw / 2, y + bh, z + bd / 2 + 0.005), local(F, x - bw / 2, y + bh, z + bd / 2 + 0.005), '#ffffff', [[u[0], u[1]], [u[2], u[1]], [u[2], u[3]], [u[0], u[3]]]);
    };
    if (shX1 - shX0 > 1.2) {
      const sw2 = shX1 - shX0, scx = (shX0 + shX1) / 2;
      [1.35, 2.25, 3.15].forEach((sy, row) => {
        box(gl, F, scx, y0 + sy - 0.03, iz + 0.45, sw2, 0.05, 0.8, '#d8d0d4');
        box(gl, F, scx, y0 + sy - 0.07, iz + 0.84, sw2, 0.03, 0.02, '#ff3a3a');
        const n = 3;
        for (let k = 0; k < n; k++) {
          const i = (row * 3 + k) % 8, x = shX0 + sw2 * (k + 0.5) / n;
          prod(x, y0 + sy, iz + 0.45, 0.62, 0.68, 0.22, i, k % 2 ? '#1a0a0e' : '#ffffff');
        }
      });
      // mesa baja junto al vidrio con 3 cajas más
      box(me, F, scx, y0 + 0.35, fz - 0.75, sw2 * 0.9, 0.7, 0.8, '#0e0709');
      box(gl, F, scx, y0 + 0.71, fz - 0.75, sw2 * 0.9, 0.02, 0.8, '#d8c8c4');
      [5, 6, 7].forEach((i, k) => prod(scx + (k - 1) * sw2 * 0.3, y0 + 0.72, fz - 0.75, 0.5, 0.55, 0.18, i, '#ffffff'));
    }
    // afiches de producto grandes en la pared lateral y en la pared del fondo a la izquierda
    if (UV) {
      const ph = (i, a, b, c, dd) => { const u = UV.prod(i); st.quad(a, b, c, dd, '#ffffff', [[u[0], u[1]], [u[2], u[1]], [u[2], u[3]], [u[0], u[3]]]); };
      ph(0, local(F, wx0 + 0.04, 1.4, fz - 2.2), local(F, wx0 + 0.04, 1.4, fz - 3.6), local(F, wx0 + 0.04, 2.8, fz - 3.6), local(F, wx0 + 0.04, 2.8, fz - 2.2));
      ph(1, local(F, wx0 + 0.04, 1.4, fz - 0.5), local(F, wx0 + 0.04, 1.4, fz - 1.9), local(F, wx0 + 0.04, 2.8, fz - 1.9), local(F, wx0 + 0.04, 2.8, fz - 0.5));
      ph(2, local(F, wx1 - 0.04, 1.4, fz - 2.0), local(F, wx1 - 0.04, 1.4, fz - 0.6), local(F, wx1 - 0.04, 2.8, fz - 0.6), local(F, wx1 - 0.04, 2.8, fz - 2.0));
    }
    // maniquí con arnés (a la izquierda del podio)
    mannequin(F, wx0 + Math.min(1.6, (mX - wx0) * 0.45), y0, fz - 1.9);
    // cartel «NUEVO · MÁQUINA DEL PLACER» colgado sobre la máquina y otro chico al pie del podio
    if (UV) {
      const u = UV.sign, sW = 2.6, sH = sW / 8, sy = y1 - 0.75;
      st.quad(local(F, mX - sW / 2, sy, mZ + 0.2), local(F, mX + sW / 2, sy, mZ + 0.2), local(F, mX + sW / 2, sy + sH, mZ + 0.2), local(F, mX - sW / 2, sy + sH, mZ + 0.2), '#ffffff', [[u[0], u[1]], [u[2], u[1]], [u[2], u[3]], [u[0], u[3]]]);
      for (const s2 of [-1, 1]) rod(me, F, [mX + s2 * sW * 0.4, sy + sH, mZ + 0.2], [mX + s2 * sW * 0.4, y1, mZ + 0.2], 0.01, '#222');
      const s2W = 1.5, s2H = s2W / 8;
      st.quad(local(F, mX - s2W / 2, y0 + 0.06, mZ + 0.95), local(F, mX + s2W / 2, y0 + 0.06, mZ + 0.95), local(F, mX + s2W / 2, y0 + 0.06 + s2H, mZ + 0.8), local(F, mX - s2W / 2, y0 + 0.06 + s2H, mZ + 0.8), '#ffffff', [[u[0], u[1]], [u[2], u[1]], [u[2], u[3]], [u[0], u[3]]]);
    }
    // spots: latas en el techo + conos de luz aditivos + charco de luz en el piso
    const spots = [[mX, mZ], [mX, mZ - 1.2], [wx0 + 1.3, fz - 1.9], [shX0 + 0.6, iz + 1.1], [shX1 - 0.6, iz + 1.1], [cx, fz - 0.8]];
    for (const [sx, sz] of spots) {
      box(me, F, sx, y1 - 0.08, sz, 0.26, 0.16, 0.26, '#1a1418');
      gl.phase = -1; box(gl, F, sx, y1 - 0.17, sz, 0.2, 0.02, 0.2, '#fff6e8');
      const top = local(F, sx, y1 - 0.18, sz); spotCone(top.x, top.y, top.z, 0.15, 1.2, y1 - y0 - 0.2, '#ffe2d0', 0.12);
    }
    // vidrio: reflejos aditivos en diagonal, muy suaves
    const ad = ctx.b('add'), D = (window.VS_Tex && VS_Tex.DECAL.streak) || [0, 0, 1, 1];
    for (let k = 0; k < 3; k++) {
      const x = wx0 + iw * (0.18 + k * 0.3), c = col('#ffd8e0').clone().multiplyScalar(0.12);
      ad.quad(local(F, x - 0.4, y0, fz + 0.02), local(F, x + 0.5, y0, fz + 0.02), local(F, x + 1.6, y1, fz + 0.02), local(F, x + 0.7, y1, fz + 0.02), c, [[D[0], D[1]], [D[2], D[1]], [D[2], D[3]], [D[0], D[3]]]);
    }
    // la vidriera ilumina la vereda
    const wp = local(F, cx, 0, fz + 1.8); addDecal(wp.x, wp.z, iw * 0.95, 3.6, S.rot || 0, '#ffd2d0', 0.2, 'pool', -1, 3);
    const wp2 = local(F, cx, 0, fz + 0.3); addDecal(wp2.x, wp2.z, iw * 0.9, 6, (S.rot || 0) + Math.PI, '#ff6a5a', 0.14, 'streak', -1, 3);
    const mp = local(F, mx, 0, fz + 0.2); addDecal(mp.x, mp.z, mw * 0.8, 8, (S.rot || 0) + Math.PI, '#ff2a1e', 0.22, 'streak', -1);
    const L = new T.PointLight('#ffb0a8', 1, 18, 2); L.position.copy(local(F, cx, 3.2, fz + 2.2)); ctx.add(L); ctx.lights.push({ light: L, i: -1, base: 120 });
    // máquina del placer (partes móviles aparte)
    buildMachine(F, mX, y0 + 0.32, mZ);
  }
  // cono de luz de un spot (hacia abajo): cuatro planos con el calco 'beam' invertido
  function spotCone(x, y, z, r0, r1, len, color, k) {
    const D = (window.VS_Tex && VS_Tex.DECAL.beam) || [0, 0, 1, 1], b = ctx.b('add'), c = col(color).clone().multiplyScalar(k);
    b.phase = -1;
    for (const a of [0, Math.PI / 2]) {
      const ex = Math.cos(a), ez = Math.sin(a);
      const A = V3(x - ex * r1, y - len, z - ez * r1), B = V3(x + ex * r1, y - len, z + ez * r1), C = V3(x + ex * r0, y, z + ez * r0), Dd = V3(x - ex * r0, y, z - ez * r0);
      const uv = [[D[0], D[3]], [D[2], D[3]], [D[2], D[1]], [D[0], D[1]]];
      b.quad(A, B, C, Dd, c, uv); b.quad(B, A, Dd, C, c, [uv[1], uv[0], uv[3], uv[2]]);
    }
  }
  // antorcha de pared: soporte metálico + copa + fueguito
  function torch(F, x, y, z) {
    const me = ctx.b('metal');
    rod(me, F, [x, y - 0.5, z], [x, y - 0.05, z + 0.32], 0.035, '#1a1416');
    const cp = local(F, x, y, z + 0.34);
    me.addGeo(G.cone, place(null, cp.x, cp.y - 0.05, cp.z, 0.3, 0.26, 0.3, 0, Math.PI), '#2a1c18');
    ctx.flame(cp.x, cp.y + 0.28, cp.z, 0.95, '#ff5a14');
    ctx.halo(cp.x, cp.y + 0.25, cp.z, '#ff6a20', 1.8);
    const fp = local(F, x, 0, z + 1.4); addDecal(fp.x, fp.z, 2.4, 2.4, 0, '#ff7a30', 0.22, 'pool', -1, 2);
  }
  // maniquí neutro (sin rasgos) con arnés de eco cuero y argollas cromadas
  function mannequin(F, x, y, z) {
    const so = ctx.b('solid'), me = ctx.b('metal'), ch = ctx.b('chrome'), C = '#e9e2e6', K = '#141014';
    const M = new T.Matrix4().multiplyMatrices(F, frameAt(x, z, 0.35, y));
    cyl(ch, M, 0, 0.03, 0, 0.32, 0.06, '#ffffff'); cyl(ch, M, 0, 0.5, 0, 0.025, 0.95, '#ffffff');
    so.addGeo(G.sphere, place(M, 0, 1.0, 0, 0.36, 0.24, 0.24), C);                 // cadera
    so.addGeo(G.cyl, place(M, 0, 1.25, 0, 0.3, 0.45, 0.2), C);                     // cintura
    so.addGeo(G.sphere, place(M, 0, 1.5, 0, 0.44, 0.34, 0.25), C);                 // pecho
    so.addGeo(G.cyl, place(M, 0, 1.72, 0, 0.1, 0.14, 0.1), C);                     // cuello
    so.addGeo(G.sphere, place(M, 0, 1.88, 0, 0.2, 0.25, 0.21), C);                 // cabeza
    for (const s2 of [-1, 1]) {
      so.addGeo(G.sphere, place(M, s2 * 0.24, 1.6, 0, 0.14, 0.14, 0.14), C);
      rod(so, M, [s2 * 0.26, 1.58, 0], [s2 * 0.34, 1.2, 0.02], 0.055, C, G.cyl);
      rod(so, M, [s2 * 0.34, 1.2, 0.02], [s2 * 0.3, 0.92, 0.12], 0.045, C, G.cyl);
      rod(so, M, [s2 * 0.1, 0.95, 0], [s2 * 0.12, 0.62, 0.02], 0.08, C, G.cyl);     // muslo (corta: maniquí de torso)
    }
    // arnés: tiras al hombro, anillo central, tira bajo el pecho y cinturón
    const ring = (yy, rx, rz) => { const n = 14; for (let k = 0; k < n; k++) { const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2; rod(me, M, [Math.cos(a0) * rx, yy, Math.sin(a0) * rz], [Math.cos(a1) * rx, yy, Math.sin(a1) * rz], 0.016, K); } };
    ring(1.36, 0.17, 0.115); ring(1.07, 0.19, 0.13); ring(1.74, 0.065, 0.065);
    for (const s2 of [-1, 1]) {
      rod(me, M, [s2 * 0.05, 1.73, 0.06], [s2 * 0.13, 1.66, 0.12], 0.016, K); rod(me, M, [s2 * 0.13, 1.66, 0.12], [0, 1.47, 0.135], 0.016, K);
      rod(me, M, [s2 * 0.05, 1.73, -0.06], [s2 * 0.16, 1.62, -0.12], 0.016, K); rod(me, M, [s2 * 0.16, 1.62, -0.12], [s2 * 0.12, 1.36, -0.12], 0.016, K);
    }
    rod(me, M, [0, 1.47, 0.135], [0, 1.36, 0.118], 0.016, K); rod(me, M, [0, 1.36, 0.118], [0, 1.07, 0.13], 0.016, K);
    ch.addGeo(G.torus, place(M, 0, 1.47, 0.14, 0.09, 0.09, 0.09), '#ffffff');
    ch.addGeo(G.torus, place(M, 0, 1.07, 0.135, 0.07, 0.07, 0.07), '#ffffff');
    // antifaz de raso rojo
    so.addGeo(G.box, place(M, 0, 1.9, 0.1, 0.2, 0.05, 0.03), '#c0001c');
  }
  // máquina del placer: pedestal cromado + brazo + pistón que entra y sale con una punta rosa redondeada (varita estilizada)
  function buildMachine(F, x, y, z) {
    const ch = ctx.b('chrome'), me = ctx.b('metal'), gl = ctx.b('glow');
    const M = new T.Matrix4().multiplyMatrices(F, frameAt(x, z, 0, y));
    cyl(ch, M, 0, 0.06, 0, 0.42, 0.12, '#ffffff', G.cyl);
    cyl(me, M, 0, 0.16, 0, 0.3, 0.1, '#1a1014', G.cyl);
    cyl(ch, M, 0, 0.62, 0, 0.07, 0.9, '#ffffff', G.cyl);
    ch.addGeo(G.sphere, place(M, 0, 1.1, 0, 0.18, 0.18, 0.18), '#ffffff');
    // carcasa del motor inclinada 22° hacia +x local (de perfil para la calle)
    const ang = 0.38, dir = V3(Math.cos(ang), Math.sin(ang), 0), start = V3(-0.25, 1.1, 0).addScaledVector(dir, -0.05), end = V3(-0.25, 1.1, 0).addScaledVector(dir, 0.0);
    void start; void end;
    rod(me, M, [-0.32 * dir.x, 1.1 - 0.32 * dir.y, 0], [0.38 * dir.x, 1.1 + 0.38 * dir.y, 0], 0.11, '#120a0e', G.cyl);
    rod(ch, M, [0.38 * dir.x, 1.1 + 0.38 * dir.y, 0], [0.44 * dir.x, 1.1 + 0.44 * dir.y, 0], 0.125, '#ffffff', G.cyl);
    gl.phase = 4.0; rod(gl, M, [0.0, 1.1, 0], [0.16 * dir.x, 1.1 + 0.16 * dir.y, 0], 0.115, '#ff2236', G.cyl); gl.phase = -1;
    // partes móviles: vástago cromado + punta rosa (LatheGeometry: cuerpo + cabeza redondeada)
    const prof = [[0.0, 0], [0.07, 0], [0.072, 0.2], [0.085, 0.25], [0.105, 0.3], [0.112, 0.35], [0.104, 0.4], [0.082, 0.44], [0.05, 0.465], [0.0, 0.475]].map(p => new T.Vector2(p[0], p[1]));
    const tipG = ctx.track(new T.LatheGeometry(prof, 18));
    const tipM = ctx.track(new T.MeshStandardMaterial({ color: '#ff7aa8', emissive: new T.Color('#ff2a6a'), emissiveIntensity: 0.6, roughness: 0.28, metalness: 0.05, envMap: ctx.M.chrome.envMap || null, envMapIntensity: 0.6 }));
    const rodG = ctx.track(new T.CylinderGeometry(0.032, 0.032, 0.5, 10)); rodG.translate(0, 0.25, 0);
    const base = new T.Group(); base.matrixAutoUpdate = false;
    base.matrix.copy(M).multiply(new T.Matrix4().compose(V3(0.44 * dir.x, 1.1 + 0.44 * dir.y, 0), new T.Quaternion().setFromUnitVectors(UP, dir), V3(1, 1, 1)));
    const piston = new T.Group(); base.add(piston);
    const rodM = new T.Mesh(rodG, ctx.M.chrome); piston.add(rodM);
    const tip = new T.Mesh(tipG, tipM); tip.position.y = 0.46; piston.add(tip);
    let glow = null;
    if (ctx.M.radial) { glow = new T.Sprite(ctx.track(new T.SpriteMaterial({ map: ctx.M.radial, color: '#ff4a8a', transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }))); glow.scale.set(0.9, 0.9, 1); glow.position.y = 0.78; piston.add(glow); }
    root.add(base);
    const hw = local(M, 0.6, 1.4, 0.3); ctx.halo(hw.x, hw.y, hw.z, '#ff3a6a', 1.6, 4.0);
    ctx.machine = { piston, tipM, glow };
  }
  function stepMachine() {
    const m = ctx.machine; if (!m) return;
    const bpm = 108, ph = time * bpm / 60, f = ph - Math.floor(ph);
    const e = 0.5 - 0.5 * Math.cos(f * Math.PI * 2);        // entra y sale, suave
    m.piston.position.y = 0.02 + e * 0.3;
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.4);
    m.tipM.emissiveIntensity = 0.45 + pulse * 0.7;
    if (m.glow) { m.glow.material.opacity = 0.45 + pulse * 0.55; m.glow.scale.setScalar(0.7 + pulse * 0.5); }
  }

  // ================================================================ v2: carteles EuforiaX, pantallas, banners, guirnaldas, charcos, logos
  function buildRoofSigns(lv) {
    const rf = ctx.b('roof'), me = ctx.b('metal');
    for (const R of (lv.decor || {}).roofSigns || []) {
      if (R.store) continue;                              // el de la tienda lo arma buildStore
      const F = frameAt(R.x, R.z, R.rot || 0, R.y), w = R.w || 20, h = R.h || w / 4, y0 = 1.2;
      rf.phase = -1;
      rf.quad(local(F, -w / 2, y0, 0), local(F, w / 2, y0, 0), local(F, w / 2, y0 + h, 0), local(F, -w / 2, y0 + h, 0), '#ffffff');
      // doble faz: la cara de atrás se lee derecho (no espejada)
      rf.quad(local(F, w / 2, y0, -0.6), local(F, -w / 2, y0, -0.6), local(F, -w / 2, y0 + h, -0.6), local(F, w / 2, y0 + h, -0.6), '#ffffff');
      // andamio
      const n = 6;
      for (let k = 0; k <= n; k++) { const x = -w / 2 + w * k / n; rod(me, F, [x, 0, -0.3], [x, y0 + h * 0.9, -0.3], 0.07, '#2a2026'); rod(me, F, [x, 0, -1.6], [x, y0 + h * 0.6, -0.35], 0.05, '#2a2026'); }
      box(me, F, 0, y0 - 0.1, -0.3, w, 0.18, 0.18, '#2a2026'); box(me, F, 0, y0 + h * 0.55, -0.3, w, 0.12, 0.12, '#2a2026');
      for (const s2 of [-1, 1]) { const p = local(F, s2 * (w / 2 + 1.2), y0 + 1.6, 0); box(me, null, p.x, R.y + 0.5, p.z, 1, 1, 1, '#1a1214'); ctx.flame(p.x, p.y, p.z, 3.6, '#ff4a14'); ctx.halo(p.x, p.y, p.z, '#ff5a1e', 5); }
      for (const side of [1, -1]) { const c = local(F, 0, y0 + h / 2, side * 2.5); ctx.halo(c.x, c.y, c.z, col('#ff2a1e').clone().multiplyScalar(0.3), w * 0.75); }
    }
  }
  function buildScreens(lv) {
    const sc = ctx.b('screens'), me = ctx.b('metal'), gl = ctx.b('glow');
    for (const S of (lv.decor || {}).screens || []) {
      const F = frameAt(S.x, S.z, S.rot || 0, S.y), w = S.w || 8, h = S.h || 4.5, row = (S.row != null ? S.row : ((S.x * 3 + S.z) > 0 ? 0 : 1)) % 2;
      const v0 = row ? 0 : 0.5, v1 = row ? 0.5 : 1;
      box(me, F, 0, 0, 0.12, w + 0.5, h + 0.5, 0.24, '#0a0608');
      sc.quad(local(F, -w / 2, -h / 2, 0.26), local(F, w / 2, -h / 2, 0.26), local(F, w / 2, h / 2, 0.26), local(F, -w / 2, h / 2, 0.26), '#ffffff', [[0, v0], [1, v0], [1, v1], [0, v1]]);
      gl.phase = -1; box(gl, F, 0, -h / 2 - 0.3, 0.28, w + 0.5, 0.06, 0.04, '#e0102a');
      const c = local(F, 0, 0, 2.2); ctx.halo(c.x, c.y, c.z, col('#ff3a2a').clone().multiplyScalar(0.25), Math.max(w, h) * 0.9);
      const gp = local(F, 0, 0, 1.5); addDecal(gp.x, gp.z, w, 7, (S.rot || 0) + Math.PI, '#ff4a3a', 0.12, 'streak', -1, 3);
    }
  }
  function bannerQuad(b, F, x, y, z, w, h, i) {
    const u = (window.VS_Tex && VS_Tex.BANNER_UV) ? VS_Tex.BANNER_UV(i) : [0, 0, 1, 1];
    b.quad(local(F, x - w / 2, y, z), local(F, x + w / 2, y, z), local(F, x + w / 2, y + h, z), local(F, x - w / 2, y + h, z), '#ffffff', [[u[0], u[1]], [u[2], u[1]], [u[2], u[3]], [u[0], u[3]]]);
  }
  function buildBanners(lv) {
    const bn = ctx.b('banners'), me = ctx.b('metal');
    ((lv.decor || {}).banners || []).forEach((B, k) => {
      const F = frameAt(B.x, B.z, B.rot || 0, 0), w = B.w || 1.9, h = B.h || 7.4, y = B.y || 8;
      bannerQuad(bn, F, 0, y - h / 2, 0.12, w, h, [0, 3, 1, 0, 3, 2][k % 6]);
      box(me, F, 0, y + h / 2 + 0.05, 0.14, w + 0.3, 0.08, 0.08, '#1a1418'); box(me, F, 0, y - h / 2 - 0.05, 0.14, w + 0.3, 0.08, 0.08, '#1a1418');
    });
  }
  function buildStrings(lv) {
    const so = ctx.b('solid'), gl = ctx.b('glow'), COLS = ['#ffd9a0', '#ffb070', '#ffe8c8', '#ff3a2a', '#ffd9a0', '#ff8ad0'];
    ((lv.decor || {}).strings || []).forEach((S, si) => {
      const ya = S.y || 6.5, n = 16, sag = 0.9, pts = [];
      for (let k = 0; k <= n; k++) { const t = k / n; pts.push([lerp(S.x1, S.x2, t), ya - sag * Math.sin(Math.PI * t), lerp(S.z1, S.z2, t)]); }
      for (let k = 0; k < n; k++) rod(so, null, pts[k], pts[k + 1], 0.012, '#1a1418');
      const L = Math.hypot(S.x2 - S.x1, S.z2 - S.z1), nb = Math.round(L / 1.05);
      for (let k = 1; k < nb; k++) {
        const t = k / nb, x = lerp(S.x1, S.x2, t), z = lerp(S.z1, S.z2, t), y = ya - sag * Math.sin(Math.PI * t) - 0.12, c = COLS[(k + si) % COLS.length];
        gl.phase = -1; gl.addGeo(G.box, place(null, x, y, z, 0.08, 0.11, 0.08, Math.PI / 4), c);
        ctx.halo(x, y, z, col(c).clone().multiplyScalar(0.8), 0.55);
      }
      for (const [x, z] of [[S.x1, S.z1], [S.x2, S.z2]]) box(so, null, x, ya, z, 0.12, 0.12, 0.12, '#2a2228');
    });
  }
  function buildPuddles(lv) {
    const pb = ctx.b('puddle'), ad = ctx.b('add');
    void ad;
    for (const P of (lv.decor || {}).puddles || []) {
      const rnd = rng(hash('pd' + P.x + P.z)), n = 14, y = gh(lv, P.x, P.z) + 0.012, sx = P.r * (1 + rnd() * 0.5), sz = P.r * (0.6 + rnd() * 0.3), rot = rnd() * Math.PI;
      const c = V3(P.x, y, P.z), ring = [];
      for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, wob = 0.9 + 0.1 * Math.sin(a * 2 + P.x); const lx = Math.cos(a) * sx * wob, lz = Math.sin(a) * sz * wob; ring.push(V3(P.x + lx * Math.cos(rot) - lz * Math.sin(rot), y, P.z + lx * Math.sin(rot) + lz * Math.cos(rot))); }
      for (let k = 0; k < n; k++) { const a = ring[k], b = ring[(k + 1) % n]; pb.tri(c, b, a, '#ffffff'); }
      addDecal(P.x, P.z, sx * 1.4, sz * 3, 0, '#ff8a6a', 0.08, 'streak', -1, 2);
    }
  }
  function buildLogos(lv) {
    const lb = ctx.b('logo');
    for (const L of (lv.decor || {}).logos || []) {
      const w = L.w || 8, d = w / 4, cr = Math.cos(L.rot || 0), sr = Math.sin(L.rot || 0);
      const P = (lx, lz) => { const X = L.x + lx * cr + lz * sr, Z = L.z - lx * sr + lz * cr; return V3(X, gh(lv, X, Z) + 0.02, Z); };
      // se lee mirando hacia +z local (en el sentido de la marcha)
      lb.hq(P(w / 2, -d / 2), P(-w / 2, -d / 2), P(-w / 2, d / 2), P(w / 2, d / 2), '#ffffff', [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  }

  // ---------------------------------------------------------------- letras E F X 3D
  const LETTER_PATHS = {
    E: [[0, 0], [1.1, 0], [1.1, 0.34], [0.36, 0.34], [0.36, 0.63], [0.95, 0.63], [0.95, 0.97], [0.36, 0.97], [0.36, 1.26], [1.1, 1.26], [1.1, 1.6], [0, 1.6]],
    F: [[0, 0], [0.36, 0], [0.36, 0.63], [0.95, 0.63], [0.95, 0.97], [0.36, 0.97], [0.36, 1.26], [1.1, 1.26], [1.1, 1.6], [0, 1.6]],
    X: [[0, 0], [0.4, 0], [0.65, 0.52], [0.9, 0], [1.3, 0], [0.87, 0.8], [1.3, 1.6], [0.9, 1.6], [0.65, 1.08], [0.4, 1.6], [0, 1.6], [0.43, 0.8]],
  };
  function letterGeometry(ch) {
    const pts = LETTER_PATHS[ch] || LETTER_PATHS.X, sh = new T.Shape();
    pts.forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])); sh.closePath();
    const g = new T.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2, curveSegments: 1 });
    g.computeBoundingBox(); const bb = g.boundingBox; g.translate(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -(bb.min.z + bb.max.z) / 2);
    return g;
  }
  function buildLetters(lv) {
    const M = ctx.M;
    for (const p of lv.pickups || []) {
      const g = ctx.track(letterGeometry(p.letter));
      const face = ctx.track(new T.MeshBasicMaterial({ map: M.letterFace || null, color: new T.Color(1.7, 1.7, 1.7), toneMapped: false, transparent: true }));
      if (face.map) { face.map.repeat.set(1, 1 / 1.6); face.map.offset.set(0, 0); }
      const chrome = ctx.track(new T.MeshStandardMaterial({ color: '#ffffff', metalness: 1, roughness: 0.12, envMap: M.chrome.envMap || null, envMapIntensity: 1.6, transparent: true }));
      const mesh = new T.Mesh(g, [face, chrome]);
      const grp = new T.Group(); grp.position.set(p.x, gh(lv, p.x, p.z) + (p.y || 1.25) + 0.15, p.z); grp.add(mesh);
      let glow = null, ring = null, beam = null;
      if (M.radial) {
        const gm = ctx.track(new T.SpriteMaterial({ map: M.radial, color: '#ff3a1e', transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
        glow = new T.Sprite(gm); glow.scale.set(4.2, 4.2, 1); glow.renderOrder = 8; grp.add(glow);
        const rm = ctx.track(new T.MeshBasicMaterial({ map: M.add.map, color: '#ff3a1e', transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
        const rg = ctx.track(new T.PlaneGeometry(3.2, 3.2)); const D = (window.VS_Tex && VS_Tex.DECAL.ring) || [0, 0, 1, 1];
        const uv = rg.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, lerp(D[0], D[2], uv.getX(k)), lerp(D[1], D[3], uv.getY(k)));
        ring = new T.Mesh(rg, rm); ring.rotation.x = -Math.PI / 2; ring.position.set(p.x, gh(lv, p.x, p.z) + 0.04, p.z); ring.renderOrder = 6; root.add(ring);
        // columna de luz para encontrar la letra activa desde lejos (v2: más alta y ancha, rojo fuego)
        const bmat = ctx.track(new T.MeshBasicMaterial({ map: M.add.map, color: '#ff3a1e', transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, side: T.DoubleSide }));
        const bgeo = new T.BufferGeometry(), B = (window.VS_Tex && VS_Tex.DECAL.beam) || [0, 0, 1, 1], pos = [], uvs = [], idx = [];
        for (const [a, r, hh] of [[0, 1.7, 120], [Math.PI / 3, 1.7, 120], [2 * Math.PI / 3, 1.7, 120], [Math.PI / 6, 0.55, 90], [Math.PI * 2 / 3 + Math.PI / 6, 0.55, 90]]) {
          const dx = Math.cos(a) * r, dz = Math.sin(a) * r, o = pos.length / 3;
          pos.push(-dx, 0, -dz, dx, 0, dz, dx, hh, dz, -dx, hh, -dz); uvs.push(B[0], B[1], B[2], B[1], B[2], B[3], B[0], B[3]); idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
        }
        bgeo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); bgeo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); bgeo.setIndex(idx); ctx.track(bgeo);
        beam = new T.Mesh(bgeo, bmat); beam.position.set(p.x, gh(lv, p.x, p.z), p.z); beam.renderOrder = 6; beam.frustumCulled = false; root.add(beam);
      }
      root.add(grp);
      ctx.letters.push({ p, grp, mesh, face, chrome, glow, ring, beam, pop: 0, state: '' , spin: hash(p.letter) % 7 });
    }
  }
  function stepLetters(dt, s) {
    const next = s ? (s.mission && s.mission.next) : null, got = s ? (s.letters || '') : '';
    for (const L of ctx.letters) {
      const ch = L.p.letter, collected = got.indexOf(ch) >= 0, active = s ? next === ch : ch === 'E';
      const b = beatFor(L.p.clubId);
      if (collected) {
        if (L.state !== 'got') { L.state = 'got'; L.pop = 0.0001; }
        if (L.pop > 0 && L.pop < 1) {
          L.pop = Math.min(1, L.pop + dt * 1.6); const k = L.pop;
          L.grp.scale.setScalar(1 + k * 1.6); L.grp.position.y += dt * 2.2; L.grp.rotation.y += dt * 12;
          L.face.opacity = L.chrome.opacity = 1 - k; if (L.glow) L.glow.material.opacity = 1 - k;
          L.grp.visible = true;
        } else L.grp.visible = false;
        if (L.ring) L.ring.visible = false; if (L.beam) L.beam.visible = false;
        continue;
      }
      L.state = active ? 'on' : 'off';
      L.grp.visible = true; L.grp.scale.setScalar(active ? 1 + b * 0.09 : 0.85);
      L.grp.rotation.y += dt * (active ? 1.6 : 0.5);
      const by = gh(ctx.level, L.p.x, L.p.z) + (L.p.y || 1.25) + 0.15;
      L.grp.position.y = by + Math.sin(time * 2 + L.spin) * (active ? 0.16 : 0.08);
      L.face.opacity = active ? 1 : 0.22; L.chrome.opacity = active ? 1 : 0.18;
      L.face.color.setScalar(active ? 1.0 + b * 0.55 : 0.7); L.face.depthWrite = active; L.chrome.depthWrite = active;
      if (L.glow) { L.glow.visible = active; L.glow.material.opacity = 0.55 + b * 0.45; L.glow.scale.setScalar(3.6 + b * 1.2); }
      if (L.ring) { L.ring.visible = active; L.ring.material.opacity = 1; L.ring.scale.setScalar(1 + ((time * 0.8) % 1) * 0.6); L.ring.material.color.setRGB(1, 0.25, 0.1).multiplyScalar(1.3 - ((time * 0.8) % 1)); }
      if (L.beam) { L.beam.visible = active; L.beam.material.color.setRGB(1, 0.24, 0.1).multiplyScalar(0.55 + b * 0.3); L.beam.rotation.y += dt * 0.3; }
    }
  }

  // ---------------------------------------------------------------- flecha guía sobre el jugador (v2)
  function buildArrow() {
    const sh = new T.Shape();
    [[0, 0.62], [0.5, 0.06], [0.2, 0.06], [0.2, -0.5], [-0.2, -0.5], [-0.2, 0.06], [-0.5, 0.06]].forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1]));
    sh.closePath();
    const g = ctx.track(new T.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1 }));
    g.translate(0, 0, -0.06); g.rotateX(Math.PI / 2);             // punta hacia +z, acostada
    const m = ctx.track(new T.MeshBasicMaterial({ color: new T.Color(0.85, 0.07, 0.03), toneMapped: false, transparent: true, opacity: 0.95, fog: false }));
    const mesh = new T.Mesh(g, m); mesh.renderOrder = 20; mesh.visible = false;
    const edge = new T.Mesh(g, ctx.track(new T.MeshBasicMaterial({ color: new T.Color(1.0, 0.55, 0.15), toneMapped: false, transparent: true, opacity: 0.5, depthWrite: false, fog: false })));
    edge.scale.set(1.22, 0.4, 1.22); edge.position.y = -0.03; edge.renderOrder = 19; mesh.add(edge);
    root.add(mesh); ctx.arrow = mesh;
  }
  function stepArrow(s) {
    const A = ctx.arrow; if (!A) return;
    const t = s && s.mission && s.mission.target;
    const show = !!(t && !s.done && !(s.dance && s.dance.kind === 'door') && t.dist > 2.2);
    A.visible = show; if (!show) return;
    // flota a media altura delante del personaje, del lado de la letra: la cámara (detrás y arriba) la ve entera
    const k = clamp((t.dist - 2.2) / 3, 0.35, 1), r = 2.3 + 0.15 * Math.sin(time * 5);
    A.position.set(s.x + Math.sin(t.angle) * r, (s.y || 0) + 0.4 + Math.sin(time * 3.2) * 0.06, s.z + Math.cos(t.angle) * r);
    A.rotation.set(0, t.angle, 0);
    A.scale.setScalar(k * 0.62);
  }

  // ---------------------------------------------------------------- haces de reflectores (InstancedMesh, 1 llamada)
  function buildBeams() {
    if (!ctx.beams.length || !ctx.M.add.map) return;
    const D = (window.VS_Tex && VS_Tex.DECAL.beam) || [0, 0, 1, 1];
    const g = new T.CylinderGeometry(1.8, 0.18, 1, 12, 1, true); g.translate(0, 0.5, 0);
    const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, lerp(D[0], D[2], 0.5 + 0.35 * Math.sin(uv.getX(k) * Math.PI * 2)), lerp(D[1], D[3], uv.getY(k)));
    const m = new T.MeshBasicMaterial({ map: ctx.M.add.map, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, fog: false, side: T.DoubleSide, vertexColors: false });
    const im = new T.InstancedMesh(g, m, ctx.beams.length); im.frustumCulled = false; im.renderOrder = 4;
    ctx.beams.forEach((b, k) => im.setColorAt(k, col(b.color).clone().multiplyScalar(0.22)));
    ctx.track(g); ctx.track(m); root.add(im); ctx.beamMesh = im;
  }
  const _bm = new T.Matrix4(), _bq = new T.Quaternion(), _be = new T.Euler(), _bp = new T.Vector3(), _bs = new T.Vector3();
  function stepBeams() {
    const im = ctx.beamMesh; if (!im) return;
    ctx.beams.forEach((b, k) => {
      const a = time * 0.45 + b.ph, tilt = 0.45 + 0.25 * Math.sin(time * 0.31 + b.ph * 2);
      _be.set(Math.cos(a) * tilt, 0, Math.sin(a) * tilt, 'XYZ'); _bq.setFromEuler(_be);
      _bm.compose(_bp.set(b.x, b.y, b.z), _bq, _bs.set(1, 60, 1)); im.setMatrixAt(k, _bm);
    });
    im.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- sombra de contacto del jugador
  function buildBlob() {
    if (!ctx.M.radial) return;
    const m = ctx.track(new T.MeshBasicMaterial({ map: ctx.M.radial, color: '#000000', transparent: true, opacity: 0.55, depthWrite: false }));
    const g = ctx.track(new T.PlaneGeometry(1.3, 1.3)); g.rotateX(-Math.PI / 2);
    const mesh = new T.Mesh(g, m); mesh.renderOrder = 3; mesh.visible = false; root.add(mesh); ctx.blob = mesh;
  }

  // ---------------------------------------------------------------- carga del nivel
  W.load = function (lv) {
    if (!renderer || !lv) return;
    if (level === lv && root) { resetDynamic(); return; }
    disposeLevel();
    level = lv; root = new T.Group(); root.name = 'efx-level'; scene.add(root);
    makeContext(lv);
    const th = lv.theme || {};
    if (th.fog) { scene.fog.color.set(th.fog); scene.background.set(th.fog); }
    if (th.fogDensity) scene.fog.density = th.fogDensity;
    if (th.sky) { sky.material.uniforms.horizon.value.set(th.sky[0]); sky.material.uniforms.zenith.value.set(th.sky[1]); }
    if (th.skyMid) sky.material.uniforms.mid.value.set(th.skyMid);
    if (th.fog) sky.material.uniforms.fogC.value.set(th.fog);
    if (th.sun) moon.color.set(th.sun);
    const steps = [buildGround, buildBlocks, buildClubs, buildStore, buildLamps, buildTrees, buildProps, buildBillboards, buildPride, buildLetters,
      buildRoofSigns, buildScreens, buildBanners, buildStrings, buildPuddles, buildLogos, buildArrow];
    for (const f of steps) { try { f(lv); } catch (e) { console.error('[VS_World] ' + f.name, e); } }
    try { buildBeams(); buildBlob(); flush(); buildCrowd(lv); } catch (e) { console.error('[VS_World] flush', e); }
    computeOrbit(lv);
    resetDynamic();
  };
  function resetDynamic() { cheerLv = 0; if (ctx) for (const L of ctx.letters) { L.state = ''; L.pop = 0; L.grp.scale.setScalar(1); L.grp.visible = true; L.face.opacity = L.chrome.opacity = 1; if (L.glow) L.glow.material.opacity = 1; } }

  W.setPlayer = function (r) { player = r && r.root ? r : (r && r.isObject3D ? { root: r } : null); };
  W.cheer = function (n) { cheerLv = Math.max(cheerLv, n || 0.6); };

  // ---------------------------------------------------------------- pulso
  const BPM = 126;
  function beatFor(id) {
    const i = clubIndex[id] != null ? clubIndex[id] : 0;
    return uBeat.value.getComponent(Math.min(3, i));
  }
  W.beat = beatFor;
  function stepBeat() {
    const A = window.VS_Audio, cl = (level && level.clubs) || [];
    for (let i = 0; i < 4; i++) {
      let b = null; const c = cl[i];
      if (c && A && typeof A.beat === 'function') { try { const v = A.beat(c.id); if (typeof v === 'number' && isFinite(v)) b = clamp(v, 0, 1); } catch (e) { b = null; } }
      if (b == null) { const ph = time * BPM / 60 + i * 0.37; b = Math.pow(1 - (ph - Math.floor(ph)), 2.4); }
      uBeat.value.setComponent(i, b);
    }
  }

  // ---------------------------------------------------------------- update / render
  function animate(dt, s) {
    time += dt; uTime.value = time;
    stepBeat();
    if (!ctx) return;
    for (const L of ctx.lights) L.light.intensity = L.base * ctx.lightK * (L.i < 0 ? 1 : 0.45 + 0.75 * uBeat.value.getComponent(Math.min(3, L.i)));
    stepLetters(dt, s);
    stepBeams();
    stepMachine();
    stepArrow(s);
    if (ctx.led) { ctx.ledT = (ctx.ledT || 0) + dt; if (ctx.ledT > 0.1) { ctx.ledT = 0; try { ctx.led.update(time); } catch (e) { ctx.led = null; } } }
    cheerLv = Math.max(0, cheerLv - dt * 0.25);
    if (ctx.crowd) {
      const fx = s ? s.x : camera.position.x, fz = s ? s.z : camera.position.z;
      ctx.crowd.setFocus(fx, fz);
      try { ctx.crowd.step(dt, time, 0.35 + cheerLv * 0.65); } catch (e) { console.warn('[VS_World] crowd.step', e); ctx.crowd = null; }
    }
    if (ctx.blob) {
      if (s && !player) { ctx.blob.visible = true; const g0 = gh(level, s.x, s.z); ctx.blob.position.set(s.x, g0 + 0.035, s.z); const k = clamp(1 - (s.y - g0) * 0.4, 0.4, 1); ctx.blob.scale.setScalar(0.7 + 0.3 * k); ctx.blob.material.opacity = 0.55 * k; }
      else ctx.blob.visible = false;
    }
  }
  W.update = function (dt, s) {
    lastUpdateAt = performance.now();
    animate(clamp(dt || 0, 0, 0.1), s || null);
  };
  W.render = function () {
    if (!renderer) return;
    if (skipNextRender) { skipNextRender = false; return; }
    draw();
  };
  // calidad adaptativa: si el cuadro promedio pasa 22 ms durante ~2 s, baja la resolución y apaga el bloom
  const Q = W.quality = { level: 0, ms: 16, slow: 0, last: 0, t0: 0, dprCap: 9 };
  function qualityTick(now) {
    if (Q.last && now - lastUpdateAt < 300 && now - Q.t0 > 2500) {
      const dt = now - Q.last;
      if (dt < 250) {
        Q.ms += (dt - Q.ms) * 0.08;
        if (Q.ms > 22) { Q.slow += dt; if (Q.slow > 2000 && Q.level < 3) { Q.level++; Q.slow = 0; Q.ms = 17; applyQuality(); } } else Q.slow = 0;
      }
    } else if (!Q.t0) Q.t0 = now;
    Q.last = now;
  }
  function applyQuality() {
    if (Q.level >= 1 && window.VS_FX && VS_FX.on) VS_FX.disable();
    Q.dprCap = Q.level >= 3 ? 0.85 : Q.level >= 2 ? 1 : 1.25;
    resize(true);
  }
  function draw() {
    qualityTick(performance.now());
    resize();
    sky.position.copy(camera.position);
    if (window.VS_FX) VS_FX.render(); else renderer.render(scene, camera);
    const info = renderer.info.render; W.stats.drawCalls = info.calls; W.stats.triangles = info.triangles;
  }

  // Fondo de menús: la cámara recorre la calle de los boliches y mira a las fachadas.
  let orbit = null;
  function computeOrbit(lv) {
    const cl = lv.clubs || [], pa = (lv.playArea || []).map(norm4);
    const main = pa.slice().sort((a, b) => (b.z2 - b.z1) - (a.z2 - a.z1))[0] || { x1: -8, x2: 8, z1: -60, z2: 60 };
    orbit = { cx: (main.x1 + main.x2) / 2, half: Math.max(1, (main.x2 - main.x1) / 2 - 2.5), z1: main.z1 + 12, z2: main.z2 - 12, clubs: cl };
  }
  W.showcase = function (t) {
    if (!renderer) return;
    t = t || 0;
    if (performance.now() - lastUpdateAt > 120) { const dt = lastShowT == null ? 0 : clamp(t - lastShowT, 0, 0.1); animate(dt, null); }
    lastShowT = t;
    if (!orbit) computeOrbit(level || {});
    const span = Math.min(42, (orbit.z2 - orbit.z1) / 2), mid = (orbit.z1 + orbit.z2) / 2;
    const u = t * 0.05, cz = mid + Math.sin(u) * span, dir = Math.cos(u);
    const cx = orbit.cx + Math.sin(t * 0.13) * orbit.half * 0.8, tall = camera.aspect < 1;
    camera.position.set(cx, 3.2 + Math.sin(t * 0.21) * 0.8 + (tall ? 1.2 : 0), cz);
    // mira hacia adelante y, cuando frena para dar la vuelta, gira hacia las fachadas
    const side = Math.sin(t * 0.07) >= 0 ? 1 : -1, look = 1 - Math.min(1, Math.abs(dir) * 1.4);
    const lx = cx + side * 14 * look, lz = cz + Math.sign(dir || 1) * 20 * (1 - look) + 4 * look;
    camera.lookAt(lx, 4.2 + look * 1.5, lz);
    draw(); skipNextRender = true;
  };

  return W;
})();
