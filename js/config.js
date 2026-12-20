/* VS_CONFIG — configuración de EFX Night Run (EuforiaX): cupón, estilos, personaje y productos del carrusel.
   Para cambiar el cupón o los productos se edita SOLO este archivo. */
(function () {
  'use strict';

  var UTM = 'utm_source=efx-night-run&utm_medium=juego&utm_campaign=efx15';

  /* Premio único: el mismo cupón para todos los que completan E·F·X a tiempo. */
  var coupon = {
    code: 'EFX15',
    discount: '15%',
    minPurchase: '$50.000',
    validUntil: '28/02/2027',
    site: 'euforiax.com.ar',
    storeUrl: 'https://euforiax.com.ar/'
  };

  /* Estilos de ropa (inspirados en productos reales de la tienda). productId = producto del carrusel ligado al estilo. */
  var styles = [
    { id: 'fetish',   name: { es: 'Fetish',          en: 'Fetish' },         tag: { es: 'Arnés y antifaz',               en: 'Harness & mask' },        productId: '384068803', accent: '#e0102a' },
    { id: 'sado',     name: { es: 'Sado',            en: 'Sado' },           tag: { es: 'Látex, tachas y esposas',       en: 'Latex, studs & cuffs' },  productId: '384057329', accent: '#e11d48' },
    { id: 'gatubela', name: { es: 'Gatúbela',        en: 'Catwoman' },       tag: { es: 'Catsuit, orejas y antifaz',     en: 'Catsuit, ears & mask' },  productId: '384069468', accent: '#b0001c' },
    { id: 'raso',     name: { es: 'Raso & puntilla', en: 'Satin & lace' },   tag: { es: 'Rojo pasión y puntilla',        en: 'Passion red & lace' },    productId: '384070679', accent: '#ff3b5c' },
    { id: 'harness',  name: { es: 'Bóxer + arnés',   en: 'Boxer + harness' }, tag: { es: 'Eco cuero, torso al aire',     en: 'Faux leather, bare chest' }, productId: '384068145', accent: '#ff8a00' },
    { id: 'drag',     name: { es: 'Drag Diva',       en: 'Drag Diva' },      tag: { es: 'Plataformas, brillo y peluca',  en: 'Platforms, glitter & wig' }, productId: null,      accent: '#ffd1f3' }
  ];

  /* Cuerpos: cualquier cuerpo puede usar cualquier estilo. */
  var bodies = [
    { id: 'curvy',    name: { es: 'Curvy',     en: 'Curvy' },    hint: { es: 'Curvas a full', en: 'All curves' } },
    { id: 'slim',     name: { es: 'Delgado',   en: 'Slim' },     hint: { es: 'Fino y alto', en: 'Tall & lean' } },
    { id: 'athletic', name: { es: 'Atlético',  en: 'Athletic' }, hint: { es: 'Marcado', en: 'Toned' } },
    { id: 'broad',    name: { es: 'Robusto',   en: 'Broad' },    hint: { es: 'Grandote', en: 'Big & bold' } }
  ];
  /* Tonos de piel (de más claro a más oscuro). */
  var skins = ['#f6d5c0', '#e8b896', '#c98f66', '#9a6340', '#5e3a24'];
  /* Colores de acento elegibles. */
  var accents = [
    { id: '#e0102a', name: { es: 'Rojo fuego', en: 'Fire red' } },
    { id: '#ff6a1a', name: { es: 'Llama',    en: 'Flame' } },
    { id: '#ffd1f3', name: { es: 'Rosa',     en: 'Pink' } },
    { id: '#ff2bd6', name: { es: 'Fucsia',   en: 'Fuchsia' } },
    { id: '#2bd9ff', name: { es: 'Celeste',  en: 'Cyan' } },
    { id: '#c9ced6', name: { es: 'Cromo',    en: 'Chrome' } }
  ];

  /* Productos del carrusel final (datos de Tiendanube, precios en ARS).
     img: foto del producto (assets/productos/<id>.webp); si falla la carga se muestra la tarjeta ilustrada con ícono de categoría. price null = sin precio (se ve «Ver en la tienda»).
     promo: precio con descuento (el precio normal se muestra tachado). cat: categoría, para el ícono. */
  var products = [
    { id: '384068803', name: 'Arnés choker de pecho Afrodita negro Mordisco', price: 19999, promo: null, cat: 'lenceria-bdsm',
      url: 'https://euforiax.com.ar/productos/arnes-choker-de-pecho-afrodita-negro-mordisco-9uc1d', img: 'assets/productos/384068803.webp' },
    { id: '384057329', name: 'Disfraz sado Mordisco', price: 49999, promo: null, cat: 'lenceria-bdsm',
      url: 'https://euforiax.com.ar/productos/disfraz-sado-mordisco-m22v7', img: 'assets/productos/384057329.webp' },
    { id: '384069468', name: 'Disfraz de gatúbela Catwoman Mordisco', price: 42999, promo: null, cat: 'disfraces',
      url: 'https://euforiax.com.ar/productos/disfraz-de-gatubela-catwoman-mordisco-1eudm', img: 'assets/productos/384069468.webp' },
    { id: '384070679', name: 'Antifaz y pezoneras de raso y puntilla rojo pasión Infarta Sens', price: 28999, promo: null, cat: 'lenceria',
      url: 'https://euforiax.com.ar/productos/antifaz-y-pezoneras-de-raso-y-puntilla-rojo-pasion-infarta-sens-s87ya', img: 'assets/productos/384070679.webp' },
    { id: '384068145', name: 'Arnés unisex regulable eco cuero negro Infarta Fetish', price: 24999, promo: null, cat: 'lenceria-bdsm',
      url: 'https://euforiax.com.ar/productos/arnes-unisex-regulable-eco-cuero-negro-infarta-fetish-1ikfm', img: 'assets/productos/384068145.webp' },
    { id: '257622980', name: 'Succionador vibrador Infarta amouva', price: 129990, promo: null, cat: 'juguetes',
      url: 'https://euforiax.com.ar/productos/succionador-vibrador-infarta-amouva', img: 'assets/productos/257622980.webp' },
    { id: '253373506', name: 'Gel lubricante íntimo neutro 200 ml Sextual', price: 15368, promo: null, cat: 'lubricantes',
      url: 'https://euforiax.com.ar/productos/gel-lubricante-intimo-neutro-200ml', img: 'assets/productos/253373506.webp' },
    { id: '249013611', name: 'Juego de cartas Kamasutra 50 posiciones Sexitive', price: 21028, promo: 16822, cat: 'juegos',
      url: 'https://euforiax.com.ar/productos/juego-de-cartas-kamasutra-50-posiciones-sexitive', img: 'assets/productos/249013611.webp' },
    { id: '253373310', name: 'Limpiador líquido de juguetes Toy Cleaner Premium Fly Night x 120 ml', price: 11248, promo: null, cat: 'cuidado',
      url: 'https://euforiax.com.ar/productos/toy-cleaner-limpiador-de-juguetes-premium-spray-120ml', img: 'assets/productos/253373310.webp' },
    { id: '264931874', name: 'Dildo vibrador rabbit Stellar Infarta', price: 139999, promo: null, cat: 'juguetes',
      url: 'https://euforiax.com.ar/productos/dildo-vibrador-rabbit-stellar-infarta', img: 'assets/productos/264931874.webp' },
    { id: '248942806', name: 'Vibrador succionador multifuncional recargable USB', price: 175408, promo: 165089, cat: 'juguetes',
      url: 'https://euforiax.com.ar/productos/vibrador-succionador-multifuncional-recargable-usb', img: 'assets/productos/248942806.webp' }
  ];

  function findStyle(id) {
    for (var i = 0; i < styles.length; i++) if (styles[i].id === id) return styles[i];
    return styles[0];
  }
  /* Link a la ficha del producto con los UTM de la campaña. */
  function productLink(p) {
    var u = (p && p.url) || coupon.storeUrl;
    return u + (u.indexOf('?') >= 0 ? '&' : '?') + UTM;
  }
  /* Productos en orden de aparición: primero el ligado al estilo elegido. */
  function productsFor(styleId) {
    var st = findStyle(styleId), first = null, rest = [];
    products.forEach(function (p) { if (st && p.id === st.productId) first = p; else rest.push(p); });
    return first ? [first].concat(rest) : rest;
  }

  window.VS_CONFIG = {
    brand: 'EuforiaX',
    gameName: 'EFX Night Run',
    levelId: 'efx-night',
    minAge: 18,
    seconds: 60,
    leadsEndpoint: null,
    /* (Desde 20/12/2026 el registro es propio: /api/lead lo guarda en Perfit.) Registro externo: los datos (nombre, mail, edad, acepto) se cargan en el formulario Tailform de
       euforiax.com.ar/euforiax-game/, que al enviarse redirige al juego con ?via=efx.
       El juego no pide ni guarda datos personales. Poné leadMode: 'internal' para volver al formulario propio. */
    leadMode: 'internal',
    registerUrl: 'https://euforiax.com.ar/euforiax-game/',
    registerParam: 'via',
    registerValue: 'efx',
    couponEndpoint: null,
    coupon: coupon,
    styles: styles,
    bodies: bodies,
    skins: skins,
    accents: accents,
    products: products,
    utm: UTM,
    storeUrl: coupon.storeUrl,
    /* PENDIENTE: crear en Tiendanube (Mi tienda → Páginas) la página «Bases y condiciones EFX Night Run» con el contenido de legal/; su URL debe ser esta. La sección de privacidad tiene id="privacidad". */
    termsUrl: 'https://euforiax.com.ar/bases-y-condiciones-efx-night-run/',
    privacyUrl: 'https://euforiax.com.ar/bases-y-condiciones-efx-night-run/#privacidad',
    developerUrl: 'https://eledeve.com.ar',
    defaultLang: 'es',
    findStyle: findStyle,
    productLink: productLink,
    productsFor: productsFor
  };
})();
