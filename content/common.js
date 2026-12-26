// Asistente Vinted — Utilidades compartidas
// Lo cargan los content scripts, el service worker, la página de permisos y la demo.
// Sin dependencias ni acceso al DOM: solo funciones puras y mensajería con la extensión.
(function (root, factory) {
  'use strict';

  var api = factory();
  var VA = (root.VintedAssistant = root.VintedAssistant || {});
  VA.common = api;

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_BASE_URL = 'http://127.0.0.1:1234/v1';
  // Servicios de IA admitidos. Todos hablan una de dos «lenguas»: la API de chat
  // compatible con OpenAI (LM Studio, Ollama, vLLM, OpenAI, Gemini, OpenRouter y la
  // mayoría de servicios) o la API de mensajes de Anthropic (Claude).
  //  - local: corre en tu ordenador o tu red; no necesita internet ni consentimiento.
  //  - editableUrl: la dirección se puede cambiar (puerto, servidor propio…). En los
  //    demás está fija, para que una clave nunca se envíe a otro servidor.
  //  - needsKey / keyOptional: pide clave de API (se guarda solo en este navegador).
  var AI_PROVIDERS = [
    { id: 'lmstudio', name: 'LM Studio', group: 'local', local: true, format: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', editableUrl: true, needsKey: false, keyOptional: false, model: '' },
    { id: 'ollama', name: 'Ollama', group: 'local', local: true, format: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', editableUrl: true, needsKey: false, keyOptional: false, model: '' },
    { id: 'vllm', name: 'vLLM', group: 'local', local: true, format: 'openai', baseUrl: 'http://127.0.0.1:8000/v1', editableUrl: true, needsKey: false, keyOptional: true, model: '' },
    { id: 'openai', name: 'OpenAI', group: 'cloud', local: false, format: 'openai', baseUrl: 'https://api.openai.com/v1', editableUrl: false, needsKey: true, keyOptional: false, model: 'gpt-4o-mini', keyHost: 'platform.openai.com' },
    { id: 'gemini', name: 'Google Gemini', group: 'cloud', local: false, format: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', editableUrl: false, needsKey: true, keyOptional: false, model: 'gemini-2.5-flash', keyHost: 'aistudio.google.com', modelPrefix: 'models/' },
    { id: 'claude', name: 'Claude (Anthropic)', group: 'cloud', local: false, format: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', editableUrl: false, needsKey: true, keyOptional: false, model: 'claude-haiku-5-5', keyHost: 'console.anthropic.com' },
    { id: 'openrouter', name: 'OpenRouter', group: 'cloud', local: false, format: 'openai', baseUrl: 'https://openrouter.ai/api/v1', editableUrl: false, needsKey: true, keyOptional: false, model: '', keyHost: 'openrouter.ai' },
    { id: 'custom', name: 'tu servicio de IA', menu: 'Otro (compatible con OpenAI)', group: 'other', local: false, format: 'openai', baseUrl: '', editableUrl: true, needsKey: false, keyOptional: true, model: '' }
  ];

  function getProvider(id) {
    var wanted = String(id == null ? '' : id);
    for (var i = 0; i < AI_PROVIDERS.length; i++) if (AI_PROVIDERS[i].id === wanted) return AI_PROVIDERS[i];
    return AI_PROVIDERS[0];
  }

  // Únicos orígenes que necesita la extensión (IA local y fotos del CDN de Vinted).
  var HOST_PERMISSION_ORIGINS = ['http://localhost/*', 'http://127.0.0.1/*', 'https://*.vinted.net/*'];

  /* ------------------------------------------------------------------ */
  /* Texto                                                               */
  /* ------------------------------------------------------------------ */

  function clean(s) {
    return String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function norm(s) {
    return clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function cap(s) {
    s = clean(s);
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function tagify(s) {
    return norm(s).replace(/[^a-z0-9]+/g, '');
  }

  function tokens(s) {
    return norm(s).split(/[^a-z0-9]+/).filter(Boolean);
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // Busca una palabra completa dentro de un texto ya normalizado.
  function wordIn(textNorm, word) {
    var w = norm(word);
    if (!w) return false;
    return new RegExp('(^|[^a-z0-9])' + escapeRegExp(w) + '($|[^a-z0-9])').test(textNorm);
  }

  function clampWords(text, max) {
    text = clean(text);
    if (text.length <= max) return text;
    var cut = text.slice(0, max + 1);
    var idx = cut.lastIndexOf(' ');
    cut = idx > 0 ? cut.slice(0, idx) : cut.slice(0, max);
    return cut.replace(/[\s,;:·\-–—]+$/, '');
  }

  /* ------------------------------------------------------------------ */
  /* Texto anterior de la descripción                                    */
  /* ------------------------------------------------------------------ */

  var OWN_LABELS = 'marca|talla|color|material|estado|brand|size|condition';
  var OWN_CLOSER_RE = /^(si tienes alguna duda|¿te gusta\?|if you have any questions|like it\?)/i;
  var LANG_SEPARATOR = '———';

  // Lo que el vendedor escribió de verdad: quita lo que genera la propia extensión
  // (bloque en inglés, viñetas de ficha, cierres y hashtags) para no reanalizar
  // su plantilla. Conserva saltos de línea y el contenido de «Detalles».
  function priorText(description) {
    var raw = String(description == null ? '' : description).replace(/\r/g, '');
    var sep = raw.indexOf(LANG_SEPARATOR);
    if (sep !== -1) raw = raw.slice(0, sep);
    var ownBullet = new RegExp('^[•\\-*]\\s*(?:' + OWN_LABELS + ')\\s*:', 'i');
    var out = [];
    raw.split('\n').forEach(function (line) {
      var l = line.replace(/[ \t\u00a0]+/g, ' ').trim();
      if (!l) { out.push(''); return; }
      if (/^(?:#[^\s#]+\s*)+$/.test(l)) return;
      if (ownBullet.test(l)) return;
      if (OWN_CLOSER_RE.test(l)) return;
      out.push(l.replace(/^[•\-*]\s*(?:detalles|details)\s*:\s*/i, ''));
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  var MEASURE_RE = /(\d+(?:[.,]\d+)?)\s?(cm|mm|kg|gr|g|ml|cl|l|w|gb|tb|mah|usos?|veces|meses|anos|horas|pulgadas|%)(?![a-z])/gi;
  var FLAW_RE = /\b(defect\w*|manch\w*|rot[oa]s?|rotur\w*|aranaz\w*|rasgu\w*|desgast\w*|descosid\w*|agujer\w*|decolorad\w*|rayad\w*|golpe\w*|pelusa\w*|bolitas?|deslucid\w*|no funciona\w*)/g;

  // Advertencias al comprador y referencias a fotos concretas («tercera foto»).
  var ADVICE_RE = /(antes de comprar|pregunt\w+ antes|consult\w+ antes|mejor pregunt\w+)/g;
  var PHOTO_RE = /\b((?:primera|segunda|tercera|cuarta|quinta|sexta|septima|octava|\d+[ªº])\s+foto)\b/g;

  function compactMeasure(m) {
    return norm(m).replace(/\s+/g, '').replace(/,/g, '.');
  }

  // Datos concretos del texto anterior (medidas, usos, defectos) que no aparecen en
  // el texto nuevo. Devuelve una lista legible; vacía si no se pierde nada.
  function missingFacts(prior, newText) {
    var p = norm(prior);
    // Los hashtags no cuentan como mención: «#mancha» no explica el defecto.
    var target = norm(String(newText == null ? '' : newText).replace(/#[^\s#]+/g, ' '));
    var targetCompact = target.replace(/\s+/g, '').replace(/,/g, '.');
    var out = [];
    var seen = {};
    var m;
    MEASURE_RE.lastIndex = 0;
    while ((m = MEASURE_RE.exec(p))) {
      var key = compactMeasure(m[0]);
      if (seen[key]) continue;
      seen[key] = 1;
      if (targetCompact.indexOf(key) === -1) out.push(clean(m[0]));
    }
    FLAW_RE.lastIndex = 0;
    while ((m = FLAW_RE.exec(p))) {
      var stem = m[1].slice(0, 5);
      if (seen['f' + stem]) continue;
      seen['f' + stem] = 1;
      if (target.indexOf(stem) === -1) out.push('«' + m[1] + '»');
    }
    [ADVICE_RE, PHOTO_RE].forEach(function (re) {
      re.lastIndex = 0;
      while ((m = re.exec(p))) {
        var k = 'a' + compactMeasure(m[1]);
        if (seen[k]) continue;
        seen[k] = 1;
        if (target.indexOf(norm(m[1])) === -1) out.push('«' + m[1] + '»');
      }
    });
    return out;
  }

  // Frases del texto anterior con algún dato concreto (medida, defecto, advertencia,
  // referencia a foto) que `text` no recoge: se añaden tal cual para no perderlas.
  function keepSentences(prior, text) {
    var out = [];
    String(prior || '').split(/\n+/).forEach(function (line) {
      (line.match(/[^.!?…]+(?:[.!?…]+|$)/g) || []).forEach(function (sentence) {
        var sn = clean(sentence);
        if (sn.length < 8) return;
        if (missingFacts(sn, text).length) out.push(sn);
      });
    });
    return out;
  }

  // Valoraciones positivas que el modelo suele añadir por su cuenta.
  var CLAIM_ES_RE = /(buen estado|buenas condiciones|perfecto estado|perfectas condiciones|excelente estado|impecable|como nuevo|como nueva|en muy buen)/i;
  var CLAIM_EN_RE = /(good condition|great condition|excellent condition|perfect condition|good shape|like new|pristine|in very good)/i;

  // Frases en tercera persona sobre quien vende («El vendedor estima que la talla es
  // M y afirma que no tiene uso»): se quita la atribución y se afirma el dato.
  var VERBS_ES = '(?:estima|afirma|indica|asegura|dice|menciona|comenta|se\u00f1ala|declara|explica|cuenta|apunta|advierte)';
  var VERBS_EN = '(?:estimates|states|says|claims|mentions|indicates|notes|explains|reports|asserts|believes)';
  var SUBJ_ES = '(?:el|la)\\s+(?:vendedor(?:a)?|propietari[oa]|due\u00f1[oa])';
  var SUBJ_EN = '(?:the)\\s+(?:seller|owner)';
  function stripThirdPerson(text, lang) {
    var t = clean(text);
    if (!t) return t;
    var en = lang === 'en';
    var subj = en ? SUBJ_EN : SUBJ_ES, verb = en ? VERBS_EN : VERBS_ES, that = en ? 'that' : 'que';
    var conj = en ? 'and' : 'y';
    // «El vendedor estima que …» / «Según el vendedor, …»
    t = t.replace(new RegExp('(^|[.!?]\\s+)' + subj + '\\s+' + verb + '\\s+' + that + '\\s+', 'gi'), '$1');
    t = t.replace(new RegExp('(^|[.!?]\\s+)' + (en ? 'according to the (?:seller|owner)' : 'seg\u00fan (?:el|la) (?:vendedor(?:a)?|propietari[oa]|due\u00f1[oa])') + ',?\\s+', 'gi'), '$1');
    // «… y afirma que …» (segundo verbo atribuido)
    t = t.replace(new RegExp('\\s+' + conj + '\\s+' + verb + '\\s+' + that + '\\s+', 'gi'), ' ' + conj + ' ');
    // Restos sueltos con el sujeto en mitad de la frase
    t = t.replace(new RegExp(subj + '\\s+' + verb + '\\s+' + that + '\\s+', 'gi'), '');
    return t.replace(/(^|[.!?]\s+)([a-z\u00e0-\u00ff])/g, function (m, a, b) { return a + b.toUpperCase(); });
  }

  // El fondo o la superficie donde está la prenda en la foto no es información del
  // artículo («doblado sobre una superficie con estampado floral»). Si el modelo lo
  // cuela, se quita esa parte de la frase; si la frase queda vacía, se elimina.
  var PLACE_NOUN = '(?:superficie|fondo|cama|colcha|s[a\u00e1]bana|manta|mesa|suelo|alfombra|sof[a\u00e1]|percha|perchero|pared|encimera)';
  var PLACEMENT_RE = new RegExp(
    '(?:,\\s*|\\s+y\\s+|\\s+)?(?:que\\s+)?(?:se\\s+(?:encuentra|ve|muestra)\\s+|est[a\u00e1]\\s+|aparece\\s+)?' +
    '(?:(?:doblad|colgad|apoyad|puest|colocad|extendid|tumbad|sujet)[oa]s?\\s+)?' +
    '(?:sobre|en|encima de|junto a|contra)\\s+(?:un|una|el|la|unos|unas)?\\s*(?:\\w+\\s+){0,2}?' + PLACE_NOUN + '\\b[^.,;!?]*|' +
    '(?:,\\s*|\\s+)(?:con\\s+)?(?:un\\s+|el\\s+)?fondo\\s+[^.,;!?]*', 'gi');
  var GENERIC_SUBJECT_RE = /^(?:el|la)\s+(?:art[i\u00ed]culo|prenda|pieza|producto)\s*[.!?]?$/i;

  function stripPhotoContext(text) {
    var t = clean(text);
    if (!t) return t;
    PLACEMENT_RE.lastIndex = 0;
    if (!PLACEMENT_RE.test(t)) return t;       // lo normal: no se toca ni un carácter
    var sentences = t.match(/[^.!?\u2026]+(?:[.!?\u2026]+\s*|$)/g) || [t];
    var out = [];
    sentences.forEach(function (sentence) {
      PLACEMENT_RE.lastIndex = 0;
      if (!PLACEMENT_RE.test(sentence)) { out.push(sentence); return; }
      var tail = (sentence.match(/[.!?\u2026]+\s*$/) || [''])[0];
      var body = clean(sentence.replace(/[.!?\u2026]+\s*$/, ''));
      PLACEMENT_RE.lastIndex = 0;
      var kept = clean(body.replace(PLACEMENT_RE, '').replace(/,\s*(y|e|o)\s+/gi, ' $1 ').replace(/\s+,/g, ','));
      if (!kept || kept.split(/\s+/).length < 3 || GENERIC_SUBJECT_RE.test(kept + '.')) return;
      out.push(kept + (tail.trim() || '.') + ' ');
    });
    return clean(out.join(''));
  }

  // Quita del texto de la IA las valoraciones positivas que el vendedor no escribió.
  // Si una frase mezcla datos y la valoración («No tiene etiqueta, pero parece en buen
  // estado»), solo se elimina la parte con la valoración y se conserva el resto.
  function stripUnsupportedClaims(text, prior, lang) {
    var t = clean(text);
    if (!t) return t;
    var re = lang === 'en' ? CLAIM_EN_RE : CLAIM_ES_RE;
    if (CLAIM_ES_RE.test(norm(prior)) || CLAIM_ES_RE.test(String(prior || ''))) return t;
    if (!re.test(t)) return t;
    var sentences = t.match(/[^.!?…]+(?:[.!?…]+|$)/g) || [t];
    var out = [];
    sentences.forEach(function (sentence) {
      if (!re.test(sentence)) { out.push(clean(sentence)); return; }
      var end = (sentence.match(/[.!?…]+\s*$/) || ['.'])[0].trim();
      var clauses = sentence.replace(/[.!?…]+\s*$/, '').split(/\s*[,;]\s*/);
      var kept = clauses.filter(function (c) { return !re.test(c); });
      if (!kept.length) return;
      var joined = clean(kept.join(', '));
      joined = joined.replace(/^(?:pero|aunque|but|although|and|y)\s+/i, '');
      out.push(joined.charAt(0).toUpperCase() + joined.slice(1) + end);
    });
    return clean(out.join(' '));
  }

  /* ------------------------------------------------------------------ */
  /* Tallas                                                              */
  /* ------------------------------------------------------------------ */

  // Solo se acepta como talla un valor con forma de talla real. Así se evita
  // confundir con otros controles (checkboxes con value="on", toggles, etc.)
  // o con palabras sueltas del texto ("talla en perfecto estado" -> "en").
  var SIZE_WORD_RE = /^(?:XXS|XS|S|M|L|XL|XXL|XXXL|X{1,4}L|[2-6]XL|U|TU|OS|UNICA|TALLA UNICA|ONE SIZE|ESTANDAR|STANDARD)$/;
  var SIZE_NUM_RE = /^\d{1,3}(?:[.,]\d)?(?:\s?(?:\/|-)\s?\d{1,3}(?:[.,]\d)?)?$/;
  var SIZE_UNIT_RE = /^(?:(?:EU|US|UK|ES|FR|IT|CM|MM|ANOS|MESES|MES|M)[\s.]?\d{1,3}(?:[.,]\d)?|\d{1,3}(?:[.,]\d)?\s?(?:EU|US|UK|ES|FR|IT|CM|MM|ANOS|MESES|MES|M))$/;
  var SIZE_AGE_RE = /^(?:\d{1,2}\s?(?:-|\/)\s?\d{1,2}|\d{1,2})\s?(?:ANOS|MESES|MES|M)$/;
  var SIZE_COMBO_RE = /^(?:XXS|XS|S|M|L|XL|XXL|XXXL)\s?\/\s?(?:XXS|XS|S|M|L|XL|XXL|XXXL)$/;
  var SIZE_NEUTRAL_RE = /^(?:UNICA|TALLA UNICA|ONE SIZE|ESTANDAR|STANDARD|U|TU|OS)$/;

  function isPlausibleSize(value) {
    var raw = clean(value);
    if (!raw || raw.length > 24) return false;
    var v = norm(raw).toUpperCase().replace(/^TALLA\s+/, '').trim();
    if (!v) return false;
    if (/^(?:ON|OFF|TRUE|FALSE|YES|NO|NONE|NULL|UNDEFINED|SELECTED|DEFAULT|CHECKED|UNCHECKED|\d{4,})$/.test(v)) return false;
    if (SIZE_WORD_RE.test(v) || SIZE_NUM_RE.test(v) || SIZE_UNIT_RE.test(v) || SIZE_AGE_RE.test(v) || SIZE_COMBO_RE.test(v)) return true;
    // Formatos con aclaración entre paréntesis: "M (38)", "38 (M)"
    var m = v.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
    if (m) {
      var a = m[1].trim();
      var b = m[2].trim();
      return !!a && !!b && a.length <= 12 && b.length <= 12 && (isPlausibleSize(a) || isPlausibleSize(b));
    }
    return false;
  }

  function isNeutralSize(value) {
    return SIZE_NEUTRAL_RE.test(norm(value).toUpperCase());
  }

  // Talla válida de un snapshot o cadena vacía si no lo es o no existe.
  function sizeOf(snapshot) {
    var v = clean(snapshot && snapshot.size);
    return isPlausibleSize(v) ? v : '';
  }

  /* ------------------------------------------------------------------ */
  /* Servidor local de IA (LM Studio)                                    */
  /* ------------------------------------------------------------------ */

  // Acepta "localhost:1234", "http://127.0.0.1:1234" o "http://127.0.0.1:1234/v1/"
  // y devuelve una base normalizada (http/https, sin credenciales y con /v1 por defecto).
  function resolveBaseUrl(raw, defaultUrl) {
    var s = clean(raw);
    if (!s) s = defaultUrl || DEFAULT_BASE_URL;
    // Sin esquema: http para tu ordenador o tu red, https para cualquier otro servidor.
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
      var probe;
      try { probe = new URL('http://' + s); } catch (e) { return ''; }
      s = (isPrivateHost(probe.hostname) ? 'http://' : 'https://') + s;
    }
    var u;
    try { u = new URL(s); } catch (e) { return ''; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    var path = u.pathname.replace(/\/+$/, '');
    if (!path) path = '/v1';
    return u.origin + path;
  }

  // Tu ordenador o tu red local (nunca internet): localhost, 127.x, ::1, 10.x,
  // 192.168.x, 172.16-31.x, 169.254.x y nombres .local.
  function isPrivateHost(hostname) {
    var h = String(hostname == null ? '' : hostname).toLowerCase().replace(/^\[|\]$/g, '');
    if (!h) return false;
    if (h === 'localhost' || h === '::1' || /\.local$/.test(h) || /\.localhost$/.test(h)) return true;
    var m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return false;
    var a = +m[1], b = +m[2];
    if ([a, b, +m[3], +m[4]].some(function (n) { return n > 255; })) return false;
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
  }

  function parseUrl(raw) {
    try { return new URL(String(raw == null ? '' : raw)); } catch (e) { return null; }
  }

  // Dirección admitida: sin credenciales y con https; http solo en tu ordenador o tu red.
  function isAllowedBaseUrl(raw) {
    var u = parseUrl(raw);
    if (!u || u.username || u.password) return false;
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && isPrivateHost(u.hostname);
  }

  // Servidor fuera de tu ordenador y de tu red: las fotos y el texto saldrán a internet.
  function isCloudBaseUrl(raw) {
    var u = parseUrl(raw);
    return !!u && !isPrivateHost(u.hostname);
  }

  // Patrón de permiso de Chrome para esa dirección (el puerto no cuenta).
  function originPattern(raw) {
    var u = parseUrl(raw);
    if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) return '';
    return u.protocol + '//' + u.hostname + '/*';
  }

  function isOriginPattern(raw) {
    return /^https?:\/\/[a-z0-9.-]+\/\*$/i.test(String(raw == null ? '' : raw));
  }

  // Solo se admite http sin credenciales en localhost o 127.0.0.1.
  function isLocalBaseUrl(raw) {
    var u;
    try { u = new URL(String(raw == null ? '' : raw)); } catch (e) { return false; }
    if (u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  }

  // Página de creación de un artículo nuevo (https://www.vinted.es/items/new).
  function isNewItemUrl(href) {
    var path = '';
    try { path = new URL(String(href == null ? '' : href)).pathname; }
    catch (e) { path = String(href == null ? '' : href).split(/[?#]/)[0]; }
    path = path.replace(/\/+$/, '');
    return /(?:^|\/)items?\/new$/i.test(path);
  }

  /* ------------------------------------------------------------------ */
  /* Mensajería con la extensión                                         */
  /* ------------------------------------------------------------------ */

  function getRuntime() {
    try {
      if (typeof chrome !== 'undefined' && chrome && chrome.runtime && chrome.runtime.id) return chrome.runtime;
    } catch (e) { /* sin extensión (demo) */ }
    return null;
  }

  function sendRuntimeMessage(msg, cb) {
    var rt = getRuntime();
    if (!rt || typeof rt.sendMessage !== 'function') { if (cb) cb(null); return; }
    try {
      rt.sendMessage(msg, function (res) {
        if (rt.lastError) { if (cb) cb(null); return; }
        if (cb) cb(res || null);
      });
    } catch (e) {
      if (cb) cb(null);
    }
  }

  return {
    DEFAULT_BASE_URL: DEFAULT_BASE_URL,
    HOST_PERMISSION_ORIGINS: HOST_PERMISSION_ORIGINS,
    AI_PROVIDERS: AI_PROVIDERS,
    getProvider: getProvider,
    isPrivateHost: isPrivateHost,
    isAllowedBaseUrl: isAllowedBaseUrl,
    isCloudBaseUrl: isCloudBaseUrl,
    originPattern: originPattern,
    isOriginPattern: isOriginPattern,
    clean: clean,
    norm: norm,
    cap: cap,
    tagify: tagify,
    tokens: tokens,
    escapeRegExp: escapeRegExp,
    wordIn: wordIn,
    clampWords: clampWords,
    priorText: priorText,
    missingFacts: missingFacts,
    keepSentences: keepSentences,
    stripUnsupportedClaims: stripUnsupportedClaims,
    stripThirdPerson: stripThirdPerson,
    stripPhotoContext: stripPhotoContext,
    isPlausibleSize: isPlausibleSize,
    isNeutralSize: isNeutralSize,
    sizeOf: sizeOf,
    resolveBaseUrl: resolveBaseUrl,
    isLocalBaseUrl: isLocalBaseUrl,
    isNewItemUrl: isNewItemUrl,
    getRuntime: getRuntime,
    sendRuntimeMessage: sendRuntimeMessage
  };
});
