// EFX Night Run · "La Cuadra" — ciudad nocturna compacta con cuatro boliches.
// Calle principal (La Noche) a lo largo de Z, cruzada en (0,0) por una transversal a lo largo de X.
// Recorrido de la misión: spawn (sur) → E en CLUB EFX (sureste) → F en PRIDE ROOM (noroeste) → X en LATEX BAR (este, sobre la transversal).
// ~160 m de recorrido: corriendo se completa en ~35–45 s de reloj (los bailes de puerta no descuentan tiempo).
// v2: «hora rosa» (anochecer cálido), tienda física EuforiaX en la calle principal (oeste, entre el spawn y el cruce),
// mobiliario urbano (bancos, canteros, paradas de colectivo), guirnaldas, pantallas LED y cartel de techo gigante.
// Contrato: docs/SPEC-EFX.md. rot de un boliche = hacia dónde mira su puerta: (sin rot, 0, cos rot).
window.VS_LEVELS = window.VS_LEVELS || {};
window.VS_LEVELS['efx-night'] = (function () {
  'use strict';
  var PI = Math.PI;

  // geometría base
  var ST = 7, SW = 11;        // calle principal: asfalto |x|<7, vereda hasta |x|<11
  var CT = 6, CW = 10;        // transversal: asfalto |z|<6, vereda hasta |z|<10
  var LEN = 82, CLEN = 74;    // largo jugable de cada calle

  var clubs = [
    { id: 'club-efx', name: 'CLUB EFX', music: 'techno', x: 20.5, z: -23, rot: -PI / 2, w: 26, d: 19, h: 13,
      door: { x: 9.4, z: -23 }, palette: { neon: '#ff2236', alt: '#ff8a1e' } },
    { id: 'pride-room', name: 'PRIDE ROOM', music: 'house', x: -20.5, z: 23, rot: PI / 2, w: 26, d: 19, h: 11,
      door: { x: -9.4, z: 23 }, palette: { neon: '#ff5fb8', alt: '#2ee6ff' } },
    { id: 'latex-bar', name: 'LATEX BAR', music: 'disco', x: 54, z: 20.5, rot: PI, w: 20, d: 21, h: 10,
      door: { x: 54, z: 8.4 }, palette: { neon: '#e0102a', alt: '#ff5a1e' } },
    { id: 'velvet', name: 'VELVET', music: 'deep', x: -20.5, z: -23, rot: PI / 2, w: 26, d: 19, h: 15,
      door: { x: -9.4, z: -23 }, palette: { neon: '#9b5cff', alt: '#ff3a4a' } },
  ];
  // w = ancho de fachada (a lo largo de la calle), d = profundidad (hacia adentro), h = alto.

  // Tienda física EuforiaX: fachada mirando a la calle principal (+x), vidriera grande con productos reales y la
  // «máquina del placer». window/door = puntos en la vereda frente a la vidriera y a la puerta.
  var store = { id: 'efx-store', name: 'EUFORIAX', x: -20.5, z: -50, rot: PI / 2, w: 20, d: 19, h: 9,
    window: { x: -9.8, z: -52.6 }, door: { x: -9.8, z: -43.6 } };

  return {
    id: 'efx-night',
    cityId: 'efx-night',
    name: { es: 'La Cuadra · Noche EFX', en: 'The Block · EFX Night' },
    // cielo de tres tonos: horizonte durazno → rojo fuego → violeta en el cenit
    theme: { sky: ['#ffb27a', '#3d2470'], skyMid: '#e0483e', fog: '#c27a86', fogDensity: 0.0055, sun: '#ffb48a', time: 'dusk' },
    spawn: { x: 0, z: -66, heading: -0.28 },   // levemente hacia el oeste: la tienda EuforiaX entra en cuadro también en celular vertical
    session: { seconds: 60 },

    playArea: [
      { x1: -SW + 0.3, z1: -LEN, x2: SW - 0.3, z2: LEN },
      { x1: -CLEN, z1: -CW + 0.3, x2: CLEN, z2: CW - 0.3 },
    ],

    surfaces: [
      { type: 'sidewalk', rect: { x1: -SW, z1: -LEN - 8, x2: SW, z2: LEN + 8 } },
      { type: 'sidewalk', rect: { x1: -CLEN - 8, z1: -CW, x2: CLEN + 8, z2: CW } },
      { type: 'asphalt', rect: { x1: -ST, z1: -LEN - 8, x2: ST, z2: LEN + 8 } },
      { type: 'asphalt', rect: { x1: -CLEN - 8, z1: -CT, x2: CLEN + 8, z2: CT } },
      // sendas: dos arcoíris (pride) y dos blancas
      { type: 'crosswalk', rect: { x1: -ST, z1: 7.2, x2: ST, z2: 10.6 }, rainbow: true },
      { type: 'crosswalk', rect: { x1: -ST, z1: -10.6, x2: ST, z2: -7.2 } },
      { type: 'crosswalk', rect: { x1: 7.6, z1: -CT, x2: 11, z2: CT }, rainbow: true },
      { type: 'crosswalk', rect: { x1: -11, z1: -CT, x2: -7.6, z2: CT } },
    ],

    // edificios comunes (sólidos). Los boliches van aparte en `clubs`.
    blocks: [
      // sureste
      { x1: SW, z1: -100, x2: 30, z2: -36, h: 22, style: 'tower' },
      { x1: 30, z1: -100, x2: 96, z2: -CW, h: 18, style: 'brick' },
      // noreste
      { x1: SW, z1: CW, x2: 44, z2: 46, h: 16, style: 'brick' },
      { x1: SW, z1: 46, x2: 44, z2: 100, h: 26, style: 'tower' },
      { x1: 44, z1: 31, x2: 64, z2: 100, h: 20, style: 'deco' },
      { x1: 64, z1: CW, x2: 96, z2: 100, h: 14, style: 'brick' },
      // noroeste
      { x1: -30, z1: 36, x2: -SW, z2: 100, h: 18, style: 'deco' },
      { x1: -96, z1: CW, x2: -30, z2: 100, h: 24, style: 'tower' },
      // suroeste
      { x1: -30, z1: -100, x2: -SW, z2: -60, h: 16, style: 'brick' },
      { x1: -30, z1: -40, x2: -SW, z2: -36, h: 12, style: 'deco' },
      { x1: -96, z1: -100, x2: -30, z2: -CW, h: 20, style: 'deco' },
      // remates de las calles (cierran la vista)
      { x1: -SW - 6, z1: LEN + 8, x2: SW + 6, z2: LEN + 26, h: 30, style: 'tower' },
      { x1: -SW - 6, z1: -LEN - 26, x2: SW + 6, z2: -LEN - 8, h: 24, style: 'deco' },
      { x1: CLEN + 8, z1: -CW - 6, x2: CLEN + 26, z2: CW + 6, h: 22, style: 'brick' },
      { x1: -CLEN - 26, z1: -CW - 6, x2: -CLEN - 8, z2: CW + 6, h: 22, style: 'brick' },
    ],

    clubs: clubs,
    store: store,

    colliders: [
      // vallas con cordón de terciopelo de las colas (la gente la dibuja world.js)
      { kind: 'box', x: 10.25, z: -16.9, w: 1.3, d: 8.6, h: 1.0, rot: 0, model: 'queue' },
      { kind: 'box', x: -10.25, z: 29.1, w: 1.3, d: 8.6, h: 1.0, rot: 0, model: 'queue' },
      { kind: 'box', x: 47.9, z: 9.25, w: 9.0, d: 1.3, h: 1.0, rot: 0, model: 'queue' },
      { kind: 'box', x: -10.25, z: -16.9, w: 1.3, d: 8.6, h: 1.0, rot: 0, model: 'queue' },
      // kiosco EuforiaX de esquina (preservativos y lubricantes), frente a la calle principal
      { kind: 'box', x: 10.15, z: 16.5, w: 1.5, d: 2.4, h: 2.9, rot: 0, model: 'kiosk', face: -PI / 2 },
      // autos estacionados junto al cordón
      { kind: 'box', x: -5.6, z: -44, w: 1.9, d: 4.4, h: 1.45, rot: 0, model: 'car', variant: 'hatch' },
      { kind: 'box', x: 5.6, z: 42, w: 1.9, d: 4.4, h: 1.45, rot: PI, model: 'car', variant: 'sedan' },
      { kind: 'box', x: 5.6, z: -52, w: 1.9, d: 4.4, h: 1.45, rot: PI, model: 'taxi' },
      { kind: 'box', x: -30, z: 4.6, w: 4.4, d: 1.9, h: 1.45, rot: PI / 2, model: 'car' },
      { kind: 'box', x: 32, z: -4.6, w: 4.4, d: 1.9, h: 1.45, rot: -PI / 2, model: 'taxi' },
      // camioneta ploteada EuforiaX estacionada frente a CLUB EFX
      { kind: 'box', x: 5.5, z: -35, w: 2.0, d: 5.0, h: 2.3, rot: PI, model: 'van' },
      // puesto de panchos / food truck en la transversal oeste
      { kind: 'box', x: -48, z: -7.6, w: 5.2, d: 2.3, h: 2.9, rot: 0, model: 'truck' },
      // bolardos de la esquina
      { kind: 'circle', x: 7.6, z: 11.6, r: 0.18, h: 0.9, model: 'bollard' },
      { kind: 'circle', x: -7.6, z: 11.6, r: 0.18, h: 0.9, model: 'bollard' },
      { kind: 'circle', x: 7.6, z: -11.6, r: 0.18, h: 0.9, model: 'bollard' },
      { kind: 'circle', x: -7.6, z: -11.6, r: 0.18, h: 0.9, model: 'bollard' },
      // mobiliario urbano: paradas de colectivo (con publicidad EuforiaX), bancos y canteros
      { kind: 'box', x: 10.05, z: -48, w: 1.5, d: 4.2, h: 2.6, rot: 0, model: 'busstop', face: -1, ad: 'EFX15' },
      { kind: 'box', x: -10.05, z: -30, w: 1.5, d: 4.2, h: 2.6, rot: 0, model: 'busstop', face: 1, ad: 'EUFORIAX' },
      { kind: 'box', x: 10.05, z: 52, w: 1.5, d: 4.2, h: 2.6, rot: 0, model: 'busstop', face: -1, ad: 'SENTÍ LA LIBERTAD' },
      { kind: 'box', x: 10.45, z: -70, w: 0.6, d: 1.8, h: 0.5, rot: 0, model: 'bench', face: -1 },
      { kind: 'box', x: -10.45, z: -66, w: 0.6, d: 1.8, h: 0.5, rot: 0, model: 'bench', face: 1 },
      { kind: 'box', x: 10.45, z: 30, w: 0.6, d: 1.8, h: 0.5, rot: 0, model: 'bench', face: -1 },
      { kind: 'box', x: -10.45, z: 60, w: 0.6, d: 1.8, h: 0.5, rot: 0, model: 'bench', face: 1 },
      { kind: 'box', x: 24, z: -9.45, w: 1.8, d: 0.6, h: 0.5, rot: 0, model: 'bench', face: 1 },
      { kind: 'box', x: 10.4, z: -62, w: 0.9, d: 2.2, h: 0.55, rot: 0, model: 'planter' },
      { kind: 'box', x: -10.4, z: -38, w: 0.9, d: 2.2, h: 0.55, rot: 0, model: 'planter' },
      { kind: 'box', x: 10.4, z: -32, w: 0.9, d: 2.2, h: 0.55, rot: 0, model: 'planter' },
      { kind: 'box', x: 10.4, z: 18, w: 0.9, d: 2.2, h: 0.55, rot: 0, model: 'planter' },
      { kind: 'box', x: -10.4, z: 44, w: 0.9, d: 2.2, h: 0.55, rot: 0, model: 'planter' },
      { kind: 'box', x: 10.4, z: 66, w: 0.9, d: 2.2, h: 0.55, rot: 0, model: 'planter' },
      { kind: 'box', x: 18, z: 9.4, w: 2.2, d: 0.9, h: 0.55, rot: 0, model: 'planter' },
      { kind: 'box', x: 40, z: -9.4, w: 2.2, d: 0.9, h: 0.55, rot: 0, model: 'planter' },
      { kind: 'box', x: -40, z: 9.4, w: 2.2, d: 0.9, h: 0.55, rot: 0, model: 'planter' },
      { kind: 'box', x: 62, z: 9.4, w: 2.2, d: 0.9, h: 0.55, rot: 0, model: 'planter' },
    ],

    // Misión: E → F → X en orden. Una letra por boliche (VELVET queda sin letra).
    pickups: [
      { x: 9.4, y: 1.25, z: -23, letter: 'E', clubId: 'club-efx' },
      { x: -9.4, y: 1.25, z: 23, letter: 'F', clubId: 'pride-room' },
      { x: 54, y: 1.25, z: 8.4, letter: 'X', clubId: 'latex-bar' },
    ],

    landmarks: [],

    decor: {
      lamps: [-74, -58, -42, -10.5, 13, 40, 56, 72].map(function (z, i) { return { x: i % 2 ? 10.3 : -10.3, z: z }; })
        .concat([-74, -58, -42, -12, 40, 56, 72].map(function (z, i) { return { x: i % 2 ? -10.3 : 10.3, z: z }; }))
        .concat([-62, -36, 20, 36, 66].map(function (x, i) { return { x: x, z: i % 2 ? 9.3 : -9.3 }; })),
      trees: [
        { x: -10, z: -63, kind: 'palm' }, { x: 10, z: -66, kind: 'palm' }, { x: 10, z: 60, kind: 'palm' }, { x: -10, z: 64, kind: 'palm' },
        { x: 26, z: 9, kind: 'palm' }, { x: -26, z: -9, kind: 'palm' }, { x: -60, z: 9, kind: 'palm' }, { x: 66, z: -9, kind: 'palm' },
      ],
      billboards: [
        { x: 0, y: 36, z: LEN + 7.8, rot: PI, w: 18, h: 7, text: 'EUFORIAX' },
        { x: 30.1, y: 15, z: -60, rot: -PI / 2, w: 14, h: 6, text: 'EUFORIAX' },
        { x: -30.1, y: 15, z: 60, rot: PI / 2, w: 14, h: 6, text: 'SENTÍ LA LIBERTAD' },
        { x: -CLEN - 7.8, y: 13, z: 0, rot: PI / 2, w: 14, h: 6, text: 'EUFORIAX' },
        { x: CLEN + 7.8, y: 13, z: 0, rot: -PI / 2, w: 14, h: 6, text: 'EUFORIAX' },
        { x: 0, y: 30, z: -LEN - 7.8, rot: 0, w: 16, h: 6.5, text: 'EUFORIAX' },
      ],
      // cartel de techo gigante (neón, doble faz) en la esquina noreste: se ve desde las dos calles
      roofSigns: [
        { x: 21, y: 16, z: 21, rot: -3 * PI / 4, w: 24, h: 6.5 },
        { x: -20.5, y: 9, z: -50, rot: PI / 2, w: 15, h: 4, store: true },
      ],
      // v3: la dirección web en grande — mural pintado frente al spawn, cinta LED corrida que dobla la esquina de la torre
      // y carteles de neón en las azoteas
      murals: [{ x: SW + 0.06, z: -51, rot: -PI / 2, w: 20, h: 7.5, y: 8.05 }],
      tickers: [
        { x: SW + 0.02, z: -66.5, rot: -PI / 2, w: 59, h: 1.3, y: 18.2 },
        { x: 20.5, z: -35.98, rot: 0, w: 19, h: 1.3, y: 18.2, u0: 59 / (1.3 * 16) },
      ],
      urlSigns: [
        { x: 13.5, y: 22, z: -60, rot: -PI / 2, w: 16 },
        { x: -13.5, y: 18, z: 72, rot: PI / 2, w: 14 },
      ],
      // tiendas EuforiaX chicas en planta baja (transversal y calle principal norte)
      miniStores: [
        { x: 48, z: -CW, rot: 0, w: 8, seed: 2 },
        { x: SW, z: 30, rot: -PI / 2, w: 8, seed: 5 },
      ],
      // pantallas LED animadas (EFX15 · 15% OFF / SENTÍ LA LIBERTAD / euforiax.com.ar)
      screens: [
        { x: -SW - 0.08, y: 10, z: -80, rot: PI / 2, w: 9, h: 5 },
        { x: -SW - 0.08, y: 9.5, z: 42, rot: PI / 2, w: 9, h: 5 },
        { x: 38, y: 9, z: -CW - 0.08, rot: 0, w: 10, h: 5 },
        { x: 28, y: 9, z: CW + 0.08, rot: PI, w: 9, h: 5 },
        { x: -40, y: 10, z: CW + 0.08, rot: PI, w: 10, h: 5 },
      ],
      // banners verticales en fachadas (los faroles llevan banderines solos)
      banners: [
        { x: SW + 0.1, y: 9, z: -38, rot: -PI / 2 }, { x: SW + 0.1, y: 9, z: 12, rot: -PI / 2 },
        { x: -SW - 0.1, y: 9, z: 36.5, rot: PI / 2 }, { x: -SW - 0.1, y: 8, z: -38, rot: PI / 2 },
        { x: 30.5, y: 9, z: -CW - 0.1, rot: 0 }, { x: 44.5, y: 9, z: CW + 0.1, rot: PI },
      ],
      // guirnaldas de luces que cruzan la calle (de fachada a fachada)
      strings: [-70, -56, -32, -16, 16, 34, 50, 66].map(function (z) { return { x1: -SW, z1: z, x2: SW, z2: z + 2, y: 6.6 }; })
        .concat([-60, -44, -24, 22, 36, 66].map(function (x) { return { x1: x, z1: -CW, x2: x + 2, z2: CW, y: 6.4 }; })),
      // charcos con reflejo (sobre el asfalto)
      puddles: [
        { x: -3, z: -58, r: 1.6 }, { x: 4, z: -38, r: 1.2 }, { x: -2.5, z: -18, r: 1.9 }, { x: 3.2, z: 18, r: 1.4 },
        { x: -4, z: 40, r: 1.7 }, { x: 18, z: 2.5, r: 1.5 }, { x: 40, z: -2, r: 1.8 }, { x: -30, z: -2.5, r: 1.4 },
      ],
      // logo EuforiaX pintado en el asfalto junto a las sendas blancas y antes del cruce
      logos: [
        { x: 0, z: -14.2, rot: 0, w: 9 }, { x: -14.6, z: 0, rot: -PI / 2, w: 8 }, { x: 0, z: -61, rot: -0.28, w: 9 }, { x: 30, z: 0, rot: PI / 2, w: 8 },
      ],
      pride: [
        { kind: 'crosswalk', x: 0, z: 8.9, rot: 0 },
        { kind: 'crosswalk', x: 9.3, z: 0, rot: PI / 2 },
        { kind: 'flag', x: -11, z: 34, rot: PI / 2 },
        { kind: 'flag', x: -11, z: 13.5, rot: PI / 2 },
        { kind: 'mural', x: -11, z: 50, rot: PI / 2, w: 22, h: 8 },
      ],
    },
  };
})();
