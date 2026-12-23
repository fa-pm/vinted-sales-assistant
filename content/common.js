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
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
    var u;
    try { u = new URL(s); } catch (e) { return ''; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    var path = u.pathname.replace(/\/+$/, '');
    if (!path) path = '/v1';
    return u.origin + path;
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
    clean: clean,
    norm: norm,
    cap: cap,
    tagify: tagify,
    tokens: tokens,
    escapeRegExp: escapeRegExp,
    wordIn: wordIn,
    clampWords: clampWords,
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
