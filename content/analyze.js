// Asistente Vinted — Generación local de título, descripción, hashtags y precio
// Sin IA remota ni peticiones de red: todo se calcula a partir de los datos del formulario.
(function (root) {
  'use strict';

  var VA = (root.VintedAssistant = root.VintedAssistant || {});
  if (!VA.common && typeof module !== 'undefined' && module.exports) require('./common.js');
  var common = VA.common;
  var clean = common.clean;
  var norm = common.norm;
  var cap = common.cap;
  var tagify = common.tagify;
  var tokens = common.tokens;
  var escapeRegExp = common.escapeRegExp;
  var wordIn = common.wordIn;
  var clampWords = common.clampWords;
  var isPlausibleSize = common.isPlausibleSize;
  var isNeutralSize = common.isNeutralSize;
  var sizeOf = common.sizeOf;

  var TITLE_MAX = 64;
  var DESC_MAX = 2000;
  var MAX_HASHTAGS = 12;
  var MAX_KEYWORDS = 4;

  /* ------------------------------------------------------------------ */
  /* Diccionarios                                                        */
  /* ------------------------------------------------------------------ */

  var STOPWORDS = new Set((
    'a al algo algun alguna algunas alguno algunos ante antes como con contra cual cuales cuando de del desde donde durante e el ella ellas ellos en entre era eres es esa esas ese eso esos esta estan estas este esto estos fue ha han hasta hay la las le les lo los mas me mi mis mucho muy no nos o os para pero poco por porque que quien se sea segun ser si sin sobre solo son su sus tal tambien tan tanto te tiene todo todos tu tus un una unas uno unos y ya ni'
  ).split(' '));

  var FILLER_WORDS = new Set((
    'enviar tiempo lleva interior asi falta faltan tamano tercera primera segunda cuarta quinta sexta mejor preguntar comprar revisar guardado guardada solo sola foto fotos perfecto perfecta perfectos perfectas estado vendo vender venta nuevo nueva nuevos nuevas usar usada usado uso casi impecable inmejorable hace hacen hacia dudes dudar escribir escribirme largo ancho alto doblado doblada doblados mitad aproximadamente aproximada aproximado medida medidas medido medida imagen imagenes quite quito quitado quitada etiqueta etiquetas fotografia tienda duda dudas escribeme escribirme pocos poco muchos mucho oportunidad chollo barato barata bonito bonita original autentico autentica calidad regalo ideal articulo producto cosa super extra mega solo unicamente practica practico practicos practicas versatil versatiles comodo comoda comodos comodas facil facilmente combina combinar combinable look looks dia dias'
  ).split(' '));

  // Tallas: si un valor no parece una talla real (p. ej. "on", "off", "true")
  // se ignora por completo: no se añade al título, ni a la descripción, ni a
  // los hashtags (la validación vive en common.js).
  var GENERIC_BRANDS = [
    'sin marca', 'no brand', 'unbranded', 'other', 'otra', 'otros', 'otras', 'ninguna', 'n/a',
    'no especificada', 'marca no especificada', 'sans marque', 'ohne marke', 'senza marca', 'sem marca'
  ];

  function isGenericBrand(b) {
    var n = norm(b);
    return !n || GENERIC_BRANDS.indexOf(n) !== -1;
  }

  function isGenericMaterial(m) {
    var n = norm(m);
    return !n || ['otro', 'otros', 'otra', 'otras', 'ninguno', 'ninguna', 'no especificado', 'sin especificar', 'n/a'].indexOf(n) !== -1;
  }

  // Clave interna del estado a partir del texto del formulario (varios idiomas)
  var CONDITION_KEYS = {
    'nuevo con etiquetas': 'new_with_tags', 'nuevo con etiqueta': 'new_with_tags',
    'new with tags': 'new_with_tags', 'neuf avec etiquettes': 'new_with_tags', 'neuf avec etiquette': 'new_with_tags',
    'neu mit etikett': 'new_with_tags', 'nuovo con cartellino': 'new_with_tags', 'novo com etiqueta': 'new_with_tags',
    'nuevo sin etiquetas': 'new_without_tags', 'nuevo sin etiqueta': 'new_without_tags', 'nuevo sin usar': 'new_without_tags',
    'new without tags': 'new_without_tags', 'neuf sans etiquettes': 'new_without_tags', 'neuf sans etiquette': 'new_without_tags',
    'neu ohne etikett': 'new_without_tags', 'nuovo senza cartellino': 'new_without_tags', 'novo sem etiqueta': 'new_without_tags',
    'muy bueno': 'very_good', 'very good': 'very_good', 'comme neuf': 'very_good', 'sehr gut': 'very_good', 'ottimo': 'very_good', 'muito bom': 'very_good',
    'bueno': 'good', 'good': 'good', 'bon etat': 'good', 'gut': 'good', 'buono': 'good', 'bom': 'good',
    'satisfactorio': 'satisfactory', 'satisfactory': 'satisfactory', 'satisfaisant': 'satisfactory', 'akzeptabel': 'satisfactory',
    'discreto': 'satisfactory', 'nuevo': 'new', 'new': 'new', 'neuf': 'new', 'neu': 'new', 'nuovo': 'new', 'novo': 'new'
  };

  function matchCondition(raw) {
    var n = norm(raw).replace(/^(estado|condition|etat|zustand|condizione|condicao|condicion)\s*[:\-]?\s*/, '');
    return CONDITION_KEYS[n] || null;
  }

  var CONDITION_TEXT = {
    es: {
      new_with_tags: { label: 'Nuevo con etiquetas', tags: ['nuevoconetiquetas', 'nuevo'] },
      new_without_tags: { label: 'Nuevo sin etiquetas', tags: ['nuevosinetiquetas', 'nuevo'] },
      new: { label: 'Nuevo', tags: ['nuevo'] },
      very_good: { label: 'Muy bueno', tags: ['muybuenestado'] },
      good: { label: 'Bueno', tags: ['buenestado'] },
      satisfactory: { label: 'Satisfactorio', tags: ['satisfactorio'] }
    },
    en: {
      new_with_tags: { label: 'New with tags', tags: ['newwithtags', 'new'] },
      new_without_tags: { label: 'New without tags', tags: ['newwithouttags', 'new'] },
      new: { label: 'New', tags: ['new'] },
      very_good: { label: 'Very good', tags: ['verygoodcondition'] },
      good: { label: 'Good', tags: ['goodcondition'] },
      satisfactory: { label: 'Satisfactory', tags: ['satisfactorycondition'] }
    }
  };

  // Singular de categorías frecuentes (claves normalizadas sin tildes)
  var CATEGORY_SINGULARS = {
    'mochilas': 'mochila', 'bolsos': 'bolso', 'carteras': 'cartera', 'bandoleras': 'bandolera', 'maletas': 'maleta', 'neceseres': 'neceser',
    'zapatos': 'zapato', 'zapatillas': 'zapatilla', 'botas': 'bota', 'botines': 'botin', 'sandalias': 'sandalia', 'tacones': 'tacon', 'chanclas': 'chancla', 'calzado': 'calzado',
    'camisetas': 'camiseta', 'camisas': 'camisa', 'blusas': 'blusa', 'tops': 'top', 'vestidos': 'vestido', 'faldas': 'falda', 'pantalones': 'pantalon', 'vaqueros': 'vaquero',
    'shorts': 'short', 'leggings': 'leggings', 'sudaderas': 'sudadera', 'jerseis': 'jersey', 'chaquetas': 'chaqueta', 'abrigos': 'abrigo', 'cazadoras': 'cazadora',
    'americanas': 'americana', 'chalecos': 'chaleco', 'trajes': 'traje', 'pijamas': 'pijama', 'calcetines': 'calcetin', 'medias': 'media', 'ropa interior': 'ropa interior',
    'banadores': 'banador', 'bikinis': 'bikini', 'ropa': 'ropa', 'ropa deportiva': 'ropa deportiva', 'trajes de bano': 'traje de bano',
    'gorras': 'gorra', 'sombreros': 'sombrero', 'bufandas': 'bufanda', 'guantes': 'guante', 'cinturones': 'cinturon', 'collares': 'collar', 'pulseras': 'pulsera',
    'anillos': 'anillo', 'pendientes': 'pendiente', 'relojes': 'reloj', 'gafas de sol': 'gafas de sol', 'gafas': 'gafas', 'joyas': 'joya', 'accesorios': 'accesorio', 'complementos': 'complemento',
    'juguetes': 'juguete', 'peluches': 'peluche', 'libros': 'libro', 'comics': 'comic', 'videojuegos': 'videojuego', 'consolas': 'consola', 'moviles': 'movil', 'telefonos': 'telefono',
    'ordenadores': 'ordenador', 'electronica': 'electronica', 'cascos': 'casco', 'auriculares': 'auricular', 'altavoces': 'altavoz',
    'decoracion': 'decoracion', 'muebles': 'mueble', 'lamparas': 'lampara', 'vajillas': 'vajilla', 'cosmeticos': 'cosmetico', 'perfumes': 'perfume',
    'bicicletas': 'bicicleta', 'deportes': 'deporte', 'raquetas': 'raqueta', 'balones': 'balon',
    'herramientas': 'herramienta', 'recambios': 'recambio', 'guitarras': 'guitarra', 'papeleria': 'papeleria', 'mascotas': 'mascota',
    'bebes': 'bebe', 'cochecitos': 'cochecito', 'tronas': 'trona'
  };

  function categorySingular(category) {
    var n = norm(category);
    if (!n) return '';
    if (CATEGORY_SINGULARS[n]) return CATEGORY_SINGULARS[n];
    // Heurística suave: quitar la "s" final si no rompe terminaciones típicas de plural (-es)
    if (n.length > 4 && /s$/.test(n) && !/(ss|es)$/.test(n)) return n.slice(0, -1);
    return n;
  }

  var MATERIALS = [
    ['cuerina', 'Cuerina'], ['cuero', 'Cuero'], ['polipiel', 'Polipiel'], ['piel', 'Piel'], ['ante', 'Ante'], ['gamuza', 'Gamuza'], ['antelina', 'Antelina'],
    ['poliester', 'Poliéster'], ['algodon', 'Algodón'], ['lona', 'Lona'], ['denim', 'Denim'], ['jeans', 'Denim'], ['mezclilla', 'Mezclilla'],
    ['lino', 'Lino'], ['lana', 'Lana'], ['seda', 'Seda'], ['viscosa', 'Viscosa'], ['licra', 'Licra'], ['elastano', 'Elastano'], ['poliamida', 'Poliamida'],
    ['nylon', 'Nailon'], ['nailon', 'Nailon'], ['terciopelo', 'Terciopelo'], ['peluche', 'Peluche'], ['rafia', 'Rafia'], ['yute', 'Yute'], ['encaje', 'Encaje'], ['tul', 'Tul'],
    ['neopreno', 'Neopreno'], ['microfibra', 'Microfibra'], ['acrilico', 'Acrílico'], ['modal', 'Modal'], ['bambu', 'Bambú'], ['caucho', 'Caucho'], ['goma', 'Goma'],
    ['madera', 'Madera'], ['metal', 'Metal'], ['plastico', 'Plástico'], ['cristal', 'Cristal'], ['vidrio', 'Vidrio'], ['mimbre', 'Mimbre']
  ];
  var MATERIAL_BY_TOKEN = {};
  MATERIALS.forEach(function (m) { MATERIAL_BY_TOKEN[m[0]] = m[1]; });

  function detectMaterial(text) {
    var toks = tokens(text);
    for (var i = 0; i < toks.length; i++) {
      if (MATERIAL_BY_TOKEN[toks[i]]) return MATERIAL_BY_TOKEN[toks[i]];
    }
    return '';
  }

  // Colores: token -> clave canónica
  var COLOR_DISPLAY = {};
  var COLOR_FORMS = {};
  [
    ['negro', 'Negro', ['negro', 'negra', 'negros', 'negras']],
    ['blanco', 'Blanco', ['blanco', 'blanca', 'blancos', 'blancas']],
    ['gris', 'Gris', ['gris', 'grises', 'grisaceo', 'grisacea']],
    ['rojo', 'Rojo', ['rojo', 'roja', 'rojos', 'rojas']],
    ['azul', 'Azul', ['azul', 'azules', 'marino', 'marina', 'celeste']],
    ['verde', 'Verde', ['verde', 'verdes', 'oliva', 'menta']],
    ['amarillo', 'Amarillo', ['amarillo', 'amarilla', 'amarillos', 'amarillas', 'mostaza']],
    ['naranja', 'Naranja', ['naranja', 'naranjas', 'coral', 'teja']],
    ['marron', 'Marrón', ['marron', 'marrones', 'cafe']],
    ['beige', 'Beige', ['beige', 'crema', 'arena', 'crudo', 'cruda', 'nude', 'tostado', 'tostada', 'camel', 'caqui']],
    ['rosa', 'Rosa', ['rosa', 'rosas', 'rosado', 'rosada', 'rosados', 'rosadas', 'fucsia', 'chicle']],
    ['morado', 'Morado', ['morado', 'morada', 'morados', 'moradas', 'lila', 'violeta', 'purpura', 'malva', 'lavanda']],
    ['dorado', 'Dorado', ['dorado', 'dorada', 'dorados', 'doradas', 'oro']],
    ['plateado', 'Plateado', ['plateado', 'plateada', 'plateados', 'plateadas', 'plata']],
    ['granate', 'Granate', ['granate', 'burdeos', 'vino', 'borgona']],
    ['turquesa', 'Turquesa', ['turquesa', 'petroleo', 'aguamarina']],
    ['multicolor', 'Multicolor', ['multicolor', 'estampado', 'estampada', 'floral', 'rayas', 'cuadros', 'lunares', 'animal', 'print', 'camuflaje']],
    ['transparente', 'Transparente', ['transparente', 'transparentes']]
  ].forEach(function (d) {
    COLOR_DISPLAY[d[0]] = d[1];
    d[2].forEach(function (f) { COLOR_FORMS[norm(f)] = d[0]; });
  });

  // Nombres en inglés (para la parte inglesa de la descripción).
  var COLOR_EN = {
    negro: 'Black', blanco: 'White', gris: 'Grey', rojo: 'Red', azul: 'Blue', verde: 'Green', amarillo: 'Yellow',
    naranja: 'Orange', marron: 'Brown', beige: 'Beige', rosa: 'Pink', morado: 'Purple', dorado: 'Gold',
    plateado: 'Silver', granate: 'Burgundy', turquesa: 'Turquoise', multicolor: 'Multicolour', transparente: 'Transparent'
  };
  var MATERIAL_EN = {
    cuerina: 'Faux leather', cuero: 'Leather', polipiel: 'Faux leather', piel: 'Leather', ante: 'Suede', gamuza: 'Suede', antelina: 'Faux suede',
    poliester: 'Polyester', algodon: 'Cotton', lona: 'Canvas', denim: 'Denim', mezclilla: 'Denim', lino: 'Linen', lana: 'Wool', seda: 'Silk',
    viscosa: 'Viscose', licra: 'Lycra', elastano: 'Elastane', poliamida: 'Polyamide', nailon: 'Nylon', terciopelo: 'Velvet', peluche: 'Plush',
    rafia: 'Raffia', yute: 'Jute', encaje: 'Lace', tul: 'Tulle', neopreno: 'Neoprene', microfibra: 'Microfibre', acrilico: 'Acrylic',
    modal: 'Modal', bambu: 'Bamboo', caucho: 'Rubber', goma: 'Rubber', madera: 'Wood', metal: 'Metal', plastico: 'Plastic',
    cristal: 'Glass', vidrio: 'Glass', mimbre: 'Wicker'
  };

  function canonicalColor(str) {
    var toks = tokens(str);
    for (var i = 0; i < toks.length; i++) {
      if (COLOR_FORMS[toks[i]]) return COLOR_FORMS[toks[i]];
    }
    return '';
  }

  function detectColor(text) {
    var toks = tokens(text);
    for (var i = 0; i < toks.length; i++) {
      var key = COLOR_FORMS[toks[i]];
      if (key) return { key: key, display: COLOR_DISPLAY[key] };
    }
    return null;
  }

  // Forma del color tal y como aparece en el título ("negra" en "Mochila negra")
  function findColorFormInTitle(title, colorKey) {
    var toks = tokens(title);
    for (var i = 0; i < toks.length; i++) {
      if (COLOR_FORMS[toks[i]] === colorKey) return toks[i];
    }
    return '';
  }

  function colorsSimilar(a, b) {
    var ca = canonicalColor(a), cb = canonicalColor(b);
    if (!ca || !cb) return true;
    return ca === cb;
  }

  var TONES = {
    es: {
      natural: { label: 'Natural', closer: 'Si tienes alguna duda o necesitas más fotos, escríbeme.' },
      minimal: { label: 'Minimalista', closer: '' },
      venta: { label: 'Con llamada a la acción', closer: '¿Te gusta? Escríbeme y te doy todos los detalles.' }
    },
    en: {
      natural: { label: 'Natural', closer: 'If you have any questions or need more photos, just message me.' },
      minimal: { label: 'Minimal', closer: '' },
      venta: { label: 'Call to action', closer: 'Like it? Send me a message and I will be happy to help.' }
    }
  };

  var LANG_SEPARATOR = '———';

  var L = {
    es: { brand: 'Marca', color: 'Color', material: 'Material', size: 'Talla', condition: 'Estado', details: 'Detalles', of: ' de ', selling: 'Vendo ', generic: 'artículo' },
    en: { brand: 'Brand', color: 'Color', material: 'Material', size: 'Size', condition: 'Condition', details: 'Details', of: ' by ', selling: 'Selling ', generic: 'item' }
  };

  // Palabras genéricas (etiquetas, frases y cierres que genera la propia extensión).
  // Se excluyen de los hashtags para que regenerar sobre una descripción ya generada
  // sea idempotente y no convierta "Marca", "Color", "versátil"... en hashtags.
  var GENERIC_WORDS = new Set();
  (function () {
    function addAll(text) {
      tokens(text).forEach(function (t) { if (t.length >= 3) GENERIC_WORDS.add(t); });
    }
    Object.keys(L).forEach(function (k) { Object.keys(L[k]).forEach(function (x) { addAll(L[k][x]); }); });
    Object.keys(TONES).forEach(function (k) { Object.keys(TONES[k]).forEach(function (x) { addAll(TONES[k][x].label); addAll(TONES[k][x].closer); }); });
    Object.keys(CONDITION_TEXT).forEach(function (k) {
      Object.keys(CONDITION_TEXT[k]).forEach(function (x) { addAll(CONDITION_TEXT[k][x].label); });
    });
    Object.keys(COLOR_EN).forEach(function (k) { addAll(COLOR_EN[k]); });
    Object.keys(MATERIAL_EN).forEach(function (k) { addAll(MATERIAL_EN[k]); });
    ('marca marcas color colores material materiales talla tallas estado estados unica unico unicos unicas estandar standard detalle detalles medidas caracteristicas condicion').split(' ').forEach(function (t) { GENERIC_WORDS.add(t); });
  })();

  /* ------------------------------------------------------------------ */
  /* Contexto: material, color y estado efectivos                        */
  /* ------------------------------------------------------------------ */

  function splitMaterials(raw) {
    return clean(raw).split(/[,/;]/).map(function (m) { return clean(m); }).filter(function (m) { return m && !isGenericMaterial(m); });
  }

  // Contexto: mandan el formulario y el texto del anuncio; lo que ve la IA
  // local en las fotos solo rellena el color o el material si no constan.
  function buildContext(s, ai) {
    var text = (s.title || '') + ' ' + (s.description || '') + ' ' + (s.extras || []).map(function (e) { return e.value; }).join(' ');
    ai = ai || null;

    var materials = splitMaterials(s.material);
    var materialSource = materials.length ? 'form' : 'none';
    if (!materials.length) {
      var dm = detectMaterial(text);
      if (dm) { materials = [dm]; materialSource = 'text'; }
    }
    if (!materials.length && ai && ai.material && !isGenericMaterial(ai.material)) {
      // Se normaliza con el diccionario para que, tras aplicar la propuesta,
      // el material detectado en el texto generado coincida y sea idempotente.
      materials = [detectMaterial(ai.material) || ai.material];
      materialSource = 'ai';
    }

    var colorDisplay = clean(s.color);
    var colorKey = colorDisplay ? canonicalColor(colorDisplay) : '';
    var colorSource = colorDisplay ? 'form' : 'none';
    if (!colorDisplay) {
      var dc = detectColor(text);
      if (dc) { colorDisplay = dc.display; colorKey = dc.key; colorSource = 'text'; }
    }
    if (!colorDisplay && ai && ai.color) {
      var dcAi = detectColor(ai.color);
      colorDisplay = dcAi ? dcAi.display : ai.color;
      colorKey = dcAi ? dcAi.key : norm(ai.color);
      colorSource = 'ai';
    }
    if (!colorKey && colorDisplay) colorKey = norm(colorDisplay);

    var brandUsable = clean(s.brand);
    if (!brandUsable || isGenericBrand(brandUsable)) brandUsable = '';

    return {
      materials: materials,
      materialDisplay: materials.join(', '),
      materialSource: materialSource,
      colorDisplay: colorDisplay,
      colorKey: colorKey,
      colorSource: colorSource,
      brandUsable: brandUsable,
      conditionKey: matchCondition(s.condition)
    };
  }

  // Sanea el resultado de la IA local que llega como opción de generate().
  // Así un borrador restaurado o una respuesta rara no puede meter tipos
  // inesperados ni textos desmesurados en la propuesta.
  function cleanStringList(value, maxItems, maxLen) {
    if (!Array.isArray(value)) return [];
    var out = [], seen = {};
    for (var i = 0; i < value.length && out.length < maxItems; i++) {
      var t = clean(typeof value[i] === 'string' || typeof value[i] === 'number' ? value[i] : '').slice(0, maxLen);
      if (!t) continue;
      var k = norm(t);
      if (seen[k]) continue;
      seen[k] = 1;
      out.push(t);
    }
    return out;
  }

  function normalizeAiContext(ai) {
    if (!ai || typeof ai !== 'object') return null;
    var conf = norm(ai.confianza);
    if (conf !== 'alta' && conf !== 'media' && conf !== 'baja') conf = '';
    var out = {
      tipo: clean(ai.tipo).slice(0, 40),
      color: clean(ai.color).slice(0, 40),
      material: clean(ai.material).slice(0, 40),
      estado: clean(ai.estado).slice(0, 60),
      detalles: cleanStringList(ai.detalles, 5, 90),
      palabras_clave: cleanStringList(ai.palabras_clave, 5, 30),
      resumen: clean(ai.resumen).slice(0, 420),
      confianza: conf
    };
    if (!out.tipo && !out.color && !out.material && !out.estado && !out.detalles.length && !out.palabras_clave.length && !out.resumen) return null;
    return out;
  }

  // Garantías sobre el texto de la IA respecto al texto anterior del vendedor:
  //  - fuera las frases con valoraciones positivas que él no escribió;
  //  - las frases suyas con medidas, defectos, advertencias o referencias a fotos
  //    que la IA no recoja se añaden tal cual a «Detalles».
  // El estado que dice la IA no puede contradecir al vendedor ni confundir un rasgo del diseño
  // (flecos, bordes deshilachados o fruncidos) con desgaste.
  function sanitizeEstado(estado, prior) {
    var e = clean(estado);
    if (!e) return '';
    var n = norm(e);
    if (/\b(flecos?|deshilachad\w*|fruncid\w*|bordes?)\b/.test(n)) return '';
    var claimsWear = /(signos? de uso|desgast|marcas? de uso|uso visible|rozad|deteriorad)/.test(n);
    var lowUse = /(poco uso|pocos usos|muy poco usad|sin usar|sin uso|nunca (se )?ha usado|como nuev|solo (se )?ha usado|estrenad)/.test(norm(prior || ''));
    if (claimsWear && lowUse) return '';
    return e;
  }

  // Palabras clave que valen como hashtag: nada de conjunciones («bufandas y pañuelos» son dos
  // ideas), ni de palabras de relleno o de medidas («medida 208 cm», «aproximadamente»).
  function cleanKeywords(list) {
    return (list || []).filter(function (k) {
      var ts = tokens(k);
      if (!ts.length) return false;
      if (ts.some(function (t) { return t === 'y' || t === 'o' || t === 'e'; })) return false;
      return !ts.some(function (t) { return FILLER_WORDS.has(t) || /mente$/.test(t); });
    });
  }

  function sanitizeAi(ai, description) {
    if (!ai) return ai;
    var prior = common.priorText(description);
    var out = Object.assign({}, ai);
    out.estado = sanitizeEstado(ai.estado, prior);
    out.palabras_clave = cleanKeywords(ai.palabras_clave);
    out.resumen = common.stripPhotoContext(common.stripThirdPerson(common.stripUnsupportedClaims(ai.resumen, prior, 'es'), 'es'));
    var aiText = clean(out.resumen) || clean((out.detalles || []).join('; '));
    out.keep = prior ? common.keepSentences(prior, aiText) : [];
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Título                                                              */
  /* ------------------------------------------------------------------ */

  // ¿La palabra ya está en el texto? Tolera plural/singular (mochila/mochilas).
  function hasWordLoose(text, word) {
    var w = norm(word);
    if (!w) return false;
    if (wordIn(norm(text), w)) return true;
    var wTag = tagify(w);
    if (wTag.length < 4) return false;
    return tokens(text).some(function (t) {
      var tg = tagify(t);
      if (!tg) return false;
      return tg === wTag || (tg.length >= 4 && Math.abs(tg.length - wTag.length) <= 2 && (tg.indexOf(wTag) === 0 || wTag.indexOf(tg) === 0));
    });
  }

  function buildTitle(s, ai, opts) {
    opts = opts || {};
    var title = clean(s.title);
    var brand = clean(s.brand);
    var size = sizeOf(s);
    var category = clean(s.category);
    var color = clean(s.color) || (ai && ai.color ? clean(ai.color) : '');
    var brandUsable = brand && !isGenericBrand(brand);

    if (!title) {
      // Campo Título vacío: se genera 100 % desde la plantilla (con lo que ve la IA).
      title = clean([category ? cap(categorySingular(category)) : '', color ? norm(color) : ''].filter(Boolean).join(' '));
      if (!title) return '';
      var made = title;
      if (brandUsable && !hasWordLoose(made, brand)) made = clean(made + ' ' + brand);
      if (size && !isNeutralSize(size) && !wordIn(norm(made), size)) made = clean(made + ' ' + size);
      if (made.length > TITLE_MAX) {
        var withoutSize = title;
        if (brandUsable && !hasWordLoose(withoutSize, brand)) withoutSize = clean(withoutSize + ' ' + brand);
        return clampWords(withoutSize, TITLE_MAX);
      }
      return made;
    }

    // Título ya escrito: se conserva como base y se combina con lo que falte de
    // la plantilla/IA (tipo y color vistos en las fotos si el formulario no los
    // trae, marca y talla), sin duplicar ni contradecir lo ya escrito.
    if (title.length > TITLE_MAX) return clampWords(title, TITLE_MAX);
    var current = title;
    var extras = [];
    if (ai) {
      if (opts.categoryFromAi && ai.tipo && !hasWordLoose(current, ai.tipo)) extras.push(norm(ai.tipo));
      if (!clean(s.color) && ai.color && !detectColor(current)) extras.push(norm(ai.color));
    }
    if (brandUsable && !hasWordLoose(current, brand)) extras.push(brand);
    if (size && !isNeutralSize(size) && !wordIn(norm(current), size)) extras.push(size);

    for (var i = 0; i < extras.length; i++) {
      var candidate = clean(current + ' ' + extras[i]);
      if (candidate.length <= TITLE_MAX) current = candidate;
    }
    return current;
  }

  /* ------------------------------------------------------------------ */
  /* Hashtags                                                            */
  /* ------------------------------------------------------------------ */

  function extractKeywords(s, used, ctx, skip) {
    var weighted = [];
    function scan(text, weight) {
      tokens(text).forEach(function (t) {
        if (t.length < 4 || /^\d+$/.test(t)) return;
        if (/mente$/.test(t)) return;
        if (skip && skip[t]) return;
        if (STOPWORDS.has(t) || FILLER_WORDS.has(t) || GENERIC_WORDS.has(t)) return;
        if (ctx.colorKey && COLOR_FORMS[t] === ctx.colorKey) return;
        if (ctx.brandUsable && t === tagify(ctx.brandUsable)) return;
        var tg = tagify(t);
        if (!tg || used[tg]) return;
        weighted.push({ t: t, tg: tg, w: weight, pos: weighted.length });
      });
    }
    scan(s.title, 3);
    scan(s.description, 1);

    var byTok = {};
    weighted.forEach(function (x) { if (!byTok[x.t]) byTok[x.t] = x; });
    var list = Object.keys(byTok).map(function (k) { return byTok[k]; });
    list.sort(function (a, b) { return b.w - a.w || a.pos - b.pos; });

    var usedKeys = Object.keys(used);
    var out = [];
    list.forEach(function (x) {
      if (out.length >= MAX_KEYWORDS) return;
      // Evitar variantes singular/plural de una etiqueta ya presente
      var dup = usedKeys.some(function (u) {
        return u === x.tg || (Math.abs(u.length - x.tg.length) === 1 && (u.indexOf(x.tg) === 0 || x.tg.indexOf(u) === 0));
      });
      if (dup || out.indexOf(x.tg) !== -1) return;
      out.push(x.tg);
    });
    return out;
  }

  function buildHashtags(s, ctx, lang, ai) {
    var out = [];
    var seen = {};
    function add(raw) {
      var t = tagify(raw);
      if (!t || seen[t] || t.length > 30) return;
      seen[t] = 1;
      out.push(t);
    }

    var cat = clean(s.category);
    var catSing = categorySingular(cat);

    add(catSing);
    if (catSing && ctx.colorKey) {
      // Si el anuncio no tiene título, se usa el sugerido para que el resultado
      // sea estable al aplicar la propuesta y regenerarla.
      var form = findColorFormInTitle(s.title || ctx.titleSuggestion || '', ctx.colorKey);
      if (form) add(catSing + ' ' + form);
    }
    if (ctx.brandUsable) add(ctx.brandUsable);
    if (ctx.colorDisplay) add(ctx.colorDisplay);
    ctx.materials.forEach(add);
    if (ctx.conditionKey && CONDITION_TEXT[lang][ctx.conditionKey]) CONDITION_TEXT[lang][ctx.conditionKey].tags.forEach(add);
    var size = sizeOf(s);
    if (size && !isNeutralSize(size)) add('talla' + size);
    add(cat);

    // Palabras clave que aporta la IA local (visibles en las fotos). Se añaden
    // antes de las extraídas del texto para que no se queden fuera del límite.
    // Sus tokens se excluyen de la extracción posterior: así, al aplicar la
    // propuesta y regenerar, el texto de la IA no genera hashtags nuevos.
    var skip = {};
    if (ai) {
      var aiTexts = [ai.tipo, ai.color, ai.material, ai.estado, ai.resumen]
        .concat(ai.detalles || []).concat(ai.palabras_clave || []);
      aiTexts.forEach(function (txt) {
        tokens(txt).forEach(function (t) { if (t.length >= 3) skip[t] = 1; });
      });
      // Lo que ya está en el título del anuncio se puede seguir usando como palabra clave.
      tokens(s.title || '').forEach(function (t) { delete skip[t]; });
      (ai.palabras_clave || []).forEach(add);
    }

    extractKeywords(s, seen, ctx, skip).forEach(add);
    return out.slice(0, MAX_HASHTAGS);
  }

  /* ------------------------------------------------------------------ */
  /* Cuerpo de la descripción                                            */
  /* ------------------------------------------------------------------ */

  // Plantilla fija de la descripción:
  //   Descripción corta.
  //
  //   • Color: …   • Material: …   • Estado: …   • Detalles: …
  //
  //   Cierre.
  // Marca y talla no van en viñetas: ya están en su propio campo de Vinted.
  function buildBullets(ctx, lang, conditionLabel, ai) {
    var labels = L[lang];
    var bullets = [];
    var color = ctx.colorDisplay;
    if (color) bullets.push('• ' + labels.color + ': ' + color);
    var material = ctx.materialDisplay;
    if (material) bullets.push('• ' + labels.material + ': ' + material);
    if (conditionLabel) bullets.push('• ' + labels.condition + ': ' + conditionLabel);
    // La descripción nueva (mezcla de lo visto en las fotos y del anuncio
    // existente que devuelve la IA) va dentro de «Detalles», en una sola línea.
    if (ai) {
      var aiText = [clean(ai.resumen) || clean((ai.detalles || []).join('; '))].concat(ai.keep || []).filter(Boolean).join(' ');
      if (aiText) bullets.push('• ' + labels.details + ': ' + aiText);
    }
    return bullets;
  }

  function stripWord(text, word) {
    var w = clean(word);
    if (!w) return text;
    return clean(String(text).replace(new RegExp('(^|\\s)' + escapeRegExp(w) + '(?=\\s|$)', 'i'), ' '));
  }

  function conditionLabel(s, ctx, lang, ai) {
    var cond = ctx.conditionKey && CONDITION_TEXT[lang][ctx.conditionKey] ? CONDITION_TEXT[lang][ctx.conditionKey].label : clean(s.condition);
    // Si el formulario no indica estado, se usa el que se aprecia en las fotos.
    if (!cond && ai && ai.estado) cond = ai.estado;
    return cond;
  }

  function buildBlock(s, ctx, lang, ai) {
    var labels = L[lang];
    var brand = clean(s.brand);
    var brandUsable = brand && !isGenericBrand(brand);
    var opener = '';
    {
      // El gancho usa el título original (si existe) para poder añadir "de Marca";
      // si el título estaba vacío, usa el título sugerido.
      var title = clean(s.title) || clean(ctx.titleSuggestion);
      var size = sizeOf(s);
      var sizeUsable = size && !isNeutralSize(size);
      // Si el título ya incluye la marca o la talla (porque se añadieron al aplicarlo),
      // se quitan del gancho para que la propuesta sea estable al regenerar.
      var baseTitle = title;
      if (baseTitle && brandUsable) baseTitle = stripWord(baseTitle, brand);
      if (baseTitle && sizeUsable) baseTitle = stripWord(baseTitle, size);
      if (!baseTitle) baseTitle = title;
      opener = baseTitle
        ? cap(baseTitle) + (brandUsable ? labels.of + brand : '') + '.'
        : labels.selling + (clean(s.category).toLowerCase() || labels.generic) + '.';
    }

    var blocks = [];
    if (opener) blocks.push(opener);
    var bullets = buildBullets(ctx, lang, conditionLabel(s, ctx, lang, ai), ai);
    if (bullets.length) blocks.push(bullets.join('\n'));
    blocks.push(TONES[lang].natural.closer);
    return blocks.join('\n\n');
  }

  // Descripción final: bloque en español y hashtags (Vinted ya ofrece traducir los anuncios).
  function buildBody(s, ctx, ai) {
    return buildBlock(s, ctx, 'es', ai);
  }

  function composeDescription(body, tags) {
    var out = body || '';
    if (tags && tags.length) out += (out ? '\n\n' : '') + tags.map(function (t) { return '#' + t; }).join(' ');
    return out;
  }

  // ¿El formulario ya trae texto escrito por el usuario (título o descripción)?
  function formHasText(s) {
    return !!(clean(s && s.title) || String((s && s.description) || '').trim());
  }

  /* ------------------------------------------------------------------ */
  /* Precio                                                              */
  /* ------------------------------------------------------------------ */

  function fmtPrice(n) {
    return Number(n).toFixed(2).replace('.', ',') + ' €';
  }

  function suggestPrice(s) {
    var current = s.price && typeof s.price.value === 'number' ? s.price.value : null;
    var st = s.priceStrategies || {};
    var mid = st.mid && typeof st.mid.value === 'number' ? st.mid.value : null;
    var max = st.max && typeof st.max.value === 'number' ? st.max.value : null;
    var min = st.min && typeof st.min.value === 'number' ? st.min.value : null;
    var res = { current: current, recommended: null, reason: '', level: 'info', strategies: st };

    if (mid != null) {
      if (current == null) {
        res.recommended = mid;
        res.reason = 'Vinted marca ' + fmtPrice(mid) + ' como precio óptimo.';
        res.level = 'tip';
      } else if (current > mid + 0.004) {
        res.recommended = mid;
        res.reason = 'Tu precio (' + fmtPrice(current) + ') está por encima del rango óptimo que marca Vinted (' + fmtPrice(mid) + ').';
        res.level = 'tip';
      } else if (current < mid - 0.004) {
        res.recommended = mid;
        res.reason = 'Tu precio (' + fmtPrice(current) + ') está por debajo del precio óptimo que marca Vinted (' + fmtPrice(mid) + ').';
        res.level = 'tip';
      } else {
        res.recommended = current;
        res.reason = 'Tu precio coincide con el rango óptimo de Vinted (' + fmtPrice(mid) + ').';
        res.level = 'ok';
      }
    } else if (current != null && min != null && max != null) {
      if (current > max) {
        res.recommended = max;
        res.reason = 'Tu precio (' + fmtPrice(current) + ') supera el rango que marca Vinted (' + fmtPrice(min) + ' – ' + fmtPrice(max) + ').';
        res.level = 'tip';
      } else if (current < min) {
        res.recommended = min;
        res.reason = 'Tu precio (' + fmtPrice(current) + ') está por debajo del rango que marca Vinted (' + fmtPrice(min) + ' – ' + fmtPrice(max) + ').';
        res.level = 'tip';
      } else {
        res.recommended = current;
        res.reason = 'Tu precio está dentro del rango que marca Vinted (' + fmtPrice(min) + ' – ' + fmtPrice(max) + ').';
        res.level = 'ok';
      }
    }
    return res;
  }

  /* ------------------------------------------------------------------ */
  /* Avisos / análisis                                                   */
  /* ------------------------------------------------------------------ */

  function buildInsights(s, proposal, imageAnalysis, ai) {
    var out = [];
    if (!s) return out;
    var title = clean(s.title);
    var desc = clean(s.description);
    var brand = clean(s.brand);

    // Título y descripción
    if (!title) out.push({ level: 'warn', text: 'El título está vacío. Vinted no permite publicar sin título.' });
    else if (proposal && proposal.title && proposal.title !== title) {
      out.push({ level: 'tip', text: 'Título sugerido: «' + proposal.title + '» (' + proposal.title.length + '/' + TITLE_MAX + ' caracteres).' });
    }
    if (!desc) out.push({ level: 'warn', text: 'La descripción está vacía.' });
    else {
      var len = clean(s.description).length;
      if (len < 30) out.push({ level: 'tip', text: 'La descripción es muy corta (' + len + ' caracteres). La propuesta añade marca, color, material y estado.' });
      else if (len > 900) out.push({ level: 'info', text: 'La descripción es larga (' + len + ' caracteres). Una versión concisa suele leerse mejor.' });
      if (/#[^\s#]+/.test(s.description)) out.push({ level: 'info', text: 'La descripción ya incluye hashtags. La propuesta los reorganiza y elimina repetidos.' });
      // Datos concretos del texto anterior (medidas, usos, defectos) que la propuesta no recoge.
      if (proposal && proposal.description) {
        var lost = common.missingFacts(common.priorText(s.description), proposal.description);
        if (lost.length) {
          out.push({ level: 'warn', text: 'Tu descripción actual menciona ' + lost.slice(0, 6).join(', ') + ' y la propuesta no lo incluye. Añádelo a mano o pulsa «Mejorar con IA».' });
        }
      }
    }

    // Campos
    if (isGenericBrand(brand)) out.push({ level: 'tip', text: 'Sin marca indicada: si la conoces, añádela; mejora la búsqueda y la confianza del comprador.' });
    var size = sizeOf(s);
    if (!size) out.push({ level: 'tip', text: 'No se ha detectado la talla. Si aplica, indícala en Vinted o en la descripción.' });
    else if (s.sizeSource === 'text') out.push({ level: 'info', text: 'Talla detectada en el texto: «' + size + '». No se encontró el campo de talla en el formulario.' });

    if (!clean(s.material)) {
      if (proposal && proposal.context && proposal.context.materialSource === 'text') {
        out.push({ level: 'tip', text: 'Material detectado en la descripción: «' + proposal.context.materialDisplay + '». Si puedes, selecciónalo también en el campo Material.' });
      } else {
        out.push({ level: 'tip', text: 'Material no indicado. Añadirlo ayuda al comprador a decidir.' });
      }
    }
    if (!clean(s.color)) out.push({ level: 'tip', text: 'Color no indicado en el formulario.' });

    // Imágenes
    var count = s.images ? s.images.length : 0;
    if (count === 0) out.push({ level: 'warn', text: 'No se han detectado fotos en el formulario.' });
    else if (count === 1) out.push({ key: 'photos', level: 'tip', text: 'Solo hay 1 foto. Con más ángulos (delante, detrás, detalles y etiqueta) se vende antes.' });
    else if (count < 4) out.push({ key: 'photos', level: 'info', text: 'Tienes ' + count + ' fotos. Con 4 o más suele venderse antes.' });
    else out.push({ level: 'ok', text: 'Tienes ' + count + ' fotos.' });

    if (imageAnalysis) {
      if (imageAnalysis.colorDetected) {
        var formColor = clean(s.color);
        if (!formColor) {
          out.push({ level: 'tip', text: 'El color dominante de la foto es «' + imageAnalysis.colorDetected + '». Selecciónalo en el campo Color.' });
        } else if (!colorsSimilar(formColor, imageAnalysis.colorDetected)) {
          out.push({ level: 'info', text: 'El color del formulario («' + formColor + '») no coincide con el dominante de la foto («' + imageAnalysis.colorDetected + '», aproximado). Revisa que sea correcto.' });
        } else {
          out.push({ level: 'ok', text: 'El color de la foto («' + imageAnalysis.colorDetected + '») coincide con el del formulario.' });
        }
      }
      (imageAnalysis.notes || []).forEach(function (n) { out.push(n); });
    }

    // IA local: lo que ha visto en las fotos y cómo se ha usado en la propuesta
    if (ai) {
      var visible = [];
      if (ai.tipo) visible.push('tipo: ' + ai.tipo);
      if (ai.color) visible.push('color: ' + ai.color);
      if (ai.material) visible.push('material: ' + ai.material);
      if (ai.estado) visible.push('estado: ' + ai.estado);
      if (visible.length) {
        out.push({ level: 'info', text: 'La IA local ha visto en las fotos: ' + visible.join(' · ') + '. Se ha tenido en cuenta para la propuesta; revisa que coincida antes de aplicar.' });
      }
      if ((ai.detalles && ai.detalles.length) || ai.resumen) {
        out.push({ level: 'info', text: 'La propuesta incluye el resumen y los detalles visibles que ha detectado la IA local.' });
      }
      if (ai.confianza === 'baja') {
        out.push({ level: 'warn', text: 'La IA no está segura de lo que ve en las fotos. Revisa el texto antes de aplicar.' });
      }
    }

    // Precio (recomendación que muestra el propio Vinted en el formulario)
    if (proposal && proposal.price && proposal.price.reason) {
      out.push({ key: 'price', level: proposal.price.level || 'info', text: proposal.price.reason });
    }

    // Atributos extra
    if (s.extras && s.extras.length) {
      out.push({ level: 'info', text: 'Atributos detectados: ' + s.extras.map(function (e) { return e.label + ': ' + e.value; }).join(' · ') + '.' });
    }

    return out;
  }

  // Avisos que de verdad importan a quien vende, en pocas frases: todas las
  // advertencias y, después, las pocas fotos. El precio se explica junto a su campo.
  function importantInsights(list, max) {
    max = max > 0 ? max : 3;
    list = Array.isArray(list) ? list : [];
    var picked = [];
    function take(fn) {
      list.forEach(function (it) { if (picked.length < max && picked.indexOf(it) === -1 && fn(it)) picked.push(it); });
    }
    take(function (it) { return it.level === 'warn'; });
    take(function (it) { return it.key === 'photos'; });
    return picked;
  }

  /* ------------------------------------------------------------------ */
  /* Generación completa                                                 */
  /* ------------------------------------------------------------------ */

  function generate(snapshot, options) {
    options = options || {};
    // La plantilla es única: bloque en español + bloque en inglés. Los hashtags y
    // el título van siempre en español.
    var lang = 'es';
    var tone = 'natural';
    var raw = snapshot || { price: {}, images: [], extras: [] };
    // Resultado opcional del análisis de fotos con IA local: solo completa lo que
    // el formulario no trae (tipo/categoría, color, material, estado), añade los
    // detalles visibles, el resumen y las palabras clave como hashtags.
    var ai = sanitizeAi(normalizeAiContext(options.ai), raw.description);
    // Sanea la talla: cualquier valor que no parezca una talla real se descarta
    // antes de generar (no debe aparecer ni en título ni en descripción/hashtags).
    var validSize = sizeOf(raw);
    var formCategory = clean(raw.category);
    var s = Object.assign({}, raw, { size: validSize, sizeSource: validSize ? raw.sizeSource : '' });
    if (!formCategory && ai && ai.tipo) s.category = ai.tipo;
    var ctx = buildContext(s, ai);
    var title = buildTitle(s, ai, { categoryFromAi: !formCategory && !!(ai && ai.tipo) });
    ctx.titleSuggestion = title;
    var body = buildBody(s, ctx, ai);
    var tags = buildHashtags(s, ctx, lang, ai);

    var text = composeDescription(body, tags);
    if (text.length > DESC_MAX) {
      while (tags.length && composeDescription(body, tags).length > DESC_MAX) tags.pop();
      if (body.length > DESC_MAX) body = clampWords(body, DESC_MAX);
      text = composeDescription(body, tags);
    }

    var price = suggestPrice(s);
    var cond = conditionLabel(s, ctx, lang, ai);
    // Al generar con IA local:
    //  - Si el formulario no tiene texto, se usa la plantilla tal cual (100 % plantilla,
    //    completada con lo que la IA ve en las fotos si lo hay).
    //  - Si ya hay texto escrito, la propuesta resultante es UNA descripción nueva
    //    que combina los datos del formulario (marca, color, material, talla, estado,
    //    atributos) con los detalles y el resumen de la IA. Nunca se pega el texto
    //    antiguo completo junto al nuevo: el resultado sustituye al anterior, así
    //    no aparecen dos descripciones ni se duplica lo mismo.
    var descriptionSource = ai && formHasText(raw) ? 'combined' : 'template';

    return {
      lang: lang,
      tone: tone,
      title: title,
      description: text,
      body: body,
      hashtags: tags,
      price: price,
      original: { title: clean(raw.title), description: raw.description || '', priceRaw: (raw.price && raw.price.raw) || '' },
      context: {
        materials: ctx.materials,
        materialDisplay: ctx.materialDisplay,
        materialSource: ctx.materialSource,
        colorDisplay: ctx.colorDisplay,
        colorKey: ctx.colorKey,
        colorSource: ctx.colorSource,
        conditionKey: ctx.conditionKey,
        conditionDisplay: cond,
        formHasText: formHasText(raw),
        titleSource: ai && clean(raw.title) ? 'combined' : 'template',
        descriptionSource: descriptionSource,
        aiUsed: ai ? {
          tipo: !clean(raw.category) && !!ai.tipo,
          color: ctx.colorSource === 'ai',
          material: ctx.materialSource === 'ai',
          estado: !clean(raw.condition) && !!ai.estado,
          detalles: !!((ai.detalles && ai.detalles.length) || ai.resumen),
          palabras_clave: !!(ai.palabras_clave && ai.palabras_clave.length),
          resumen: !!ai.resumen
        } : null
      }
    };
  }

  VA.analyze = {
    generate: generate,
    buildInsights: buildInsights,
    importantInsights: importantInsights,
    categorySingular: categorySingular,
    detectColor: detectColor,
    matchCondition: matchCondition,
    colorsSimilar: colorsSimilar,
    isPlausibleSize: isPlausibleSize,
    TITLE_MAX: TITLE_MAX,
    DESC_MAX: DESC_MAX,
    MAX_HASHTAGS: MAX_HASHTAGS,
    TONES: TONES
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = VA.analyze;
})(typeof globalThis !== 'undefined' ? globalThis : this);
