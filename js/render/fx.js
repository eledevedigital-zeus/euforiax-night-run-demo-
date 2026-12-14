/* VS_FX — posprocesado de EFX Night Run: resplandor (bloom) de neones, tono ACES, viñeta y grano suave.
 * La escena se dibuja en HDR (media precisión) y lo que pasa de 1.0 (neones, letras, carteles) se derrama en un
 * resplandor de tres niveles. En celular queda apagado salvo ?graficos=alta (ahí los brillos los hacen sprites aditivos).
 *   VS_FX.init(renderer, scene, camera, {touch, gfx}) -> bool (on)
 *   VS_FX.render()        dibuja el cuadro (con o sin posproceso)
 *   VS_FX.on / VS_FX.bloom (intensidad 0..2) / VS_FX.disable()
 */
(function (root) {
  'use strict';
  const T = root.THREE, FX = root.VS_FX = { on: false, bloom: 1 };
  if (!T) return;
  let R = null, scene = null, cam = null, P = null;

  FX.init = function (renderer, sc, camera, o = {}) {
    R = renderer; scene = sc; cam = camera;
    const gl2 = !!(R.capabilities && R.capabilities.isWebGL2), float = gl2 && !!R.extensions.get('EXT_color_buffer_float');
    FX.on = o.gfx !== 'baja' && float && (!o.touch || o.gfx === 'alta');
    FX.samples = o.touch ? 0 : 4;
    return FX.on;
  };
  FX.disable = function () { FX.on = false; };

  const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
  const mat = (frag, u) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader: frag, uniforms: u, depthTest: false, depthWrite: false, toneMapped: false });
  function build() {
    const v = (x) => ({ value: x }), hf = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, stencilBuffer: false };
    const main = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, samples: FX.samples, stencilBuffer: false });
    P = { w: 0, h: 0, main, b: [0, 1, 2, 3, 4, 5].map(() => new T.WebGLRenderTarget(4, 4, hf)), sc: new T.Scene(), cam: new T.Camera() };
    P.quad = new T.Mesh(new T.PlaneGeometry(2, 2)); P.quad.frustumCulled = false; P.sc.add(P.quad);
    // pasa lo brillante (umbral suave), con 4 muestras para no titilar
    P.mBright = mat('varying vec2 vUv;uniform sampler2D t;uniform vec2 px;void main(){vec3 s=vec3(0.);for(int x=0;x<2;x++)for(int y=0;y<2;y++){vec3 c=min(texture2D(t,vUv+(vec2(x,y)-.5)*px*2.).rgb,vec3(8.));float l=max(c.r,max(c.g,c.b));s+=c*smoothstep(.75,1.8,l);}gl_FragColor=vec4(s*.25,1.);}', { t: v(null), px: v(new T.Vector2()) });
    P.mGauss = mat('varying vec2 vUv;uniform sampler2D t;uniform vec2 dr;void main(){vec3 s=texture2D(t,vUv).rgb*.227;s+=(texture2D(t,vUv+dr*1.385).rgb+texture2D(t,vUv-dr*1.385).rgb)*.316;s+=(texture2D(t,vUv+dr*3.231).rgb+texture2D(t,vUv-dr*3.231).rgb)*.0703;gl_FragColor=vec4(s,1.);}', { t: v(null), dr: v(new T.Vector2()) });
    P.mOut = mat(`varying vec2 vUv;uniform sampler2D tC,b0,b1,b2;uniform float ex,kB;
vec3 aces(vec3 c){c*=ex/.6;c=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*c;vec3 a=c*(c+.0245786)-.000090537,b=c*(.983729*c+.4329510)+.238081;c=a/b;return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);}
void main(){vec3 c=texture2D(tC,vUv).rgb;
 c+=(texture2D(b0,vUv).rgb*.55+texture2D(b1,vUv).rgb*.45+texture2D(b2,vUv).rgb*.4)*kB*.55;
 c=aces(c);c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
 float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,1.08);
 vec2 q=vUv-.5;c*=1.-dot(q,q)*.42;c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/200.;
 gl_FragColor=vec4(c,1.);}`, { tC: v(null), b0: v(null), b1: v(null), b2: v(null), ex: v(1), kB: v(1) });
  }
  function size(w, h) {
    if (P.w === w && P.h === h) return; P.w = w; P.h = h;
    P.main.setSize(w, h);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) P.b[i * 2 + j].setSize(Math.max(2, w >> (2 + i)), Math.max(2, h >> (2 + i)));
  }
  function pass(m, rt) { P.quad.material = m; R.setRenderTarget(rt); R.render(P.sc, P.cam); }
  const sz = new T.Vector2();
  FX.render = function () {
    if (!FX.on) { R.render(scene, cam); return; }
    try {
      if (!P) build();
      R.getDrawingBufferSize(sz); size(sz.x, sz.y);
      R.info.autoReset = false; R.info.reset();
      R.setRenderTarget(P.main); R.render(scene, cam);
      const calls = R.info.render.calls, tris = R.info.render.triangles;
      P.mBright.uniforms.t.value = P.main.texture; P.mBright.uniforms.px.value.set(1 / P.w, 1 / P.h); pass(P.mBright, P.b[0]);
      for (let i = 0; i < 3; i++) {
        const a = P.b[i * 2], b = P.b[i * 2 + 1], src = i ? P.b[i * 2 - 2] : a;
        P.mGauss.uniforms.t.value = src.texture; P.mGauss.uniforms.dr.value.set(1 / a.width, 0); pass(P.mGauss, b);
        P.mGauss.uniforms.t.value = b.texture; P.mGauss.uniforms.dr.value.set(0, 1 / a.height); pass(P.mGauss, a);
      }
      const u = P.mOut.uniforms; u.tC.value = P.main.texture; u.b0.value = P.b[0].texture; u.b1.value = P.b[2].texture; u.b2.value = P.b[4].texture;
      u.ex.value = R.toneMappingExposure; u.kB.value = FX.bloom;
      pass(P.mOut, null); R.info.autoReset = true; R.info.render.calls = calls; R.info.render.triangles = tris;
    } catch (e) { console.error('[VS_FX] posprocesado apagado', e); FX.on = false; R.setRenderTarget(null); R.info.autoReset = true; R.render(scene, cam); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
