// Asistente Vinted — Lectura del formulario de edición
// Solo lee el DOM de la página que el usuario tiene abierta. No hace peticiones de red.
(function (root) {
  'use strict';

  var VA = (root.VintedAssistant = root.VintedAssistant || {});
  if (!VA.common && typeof module !== 'undefined' && module.exports) require('./common.js');
  var common = VA.common;
  var clean = common.clean;
  var norm = common.norm;
  var isPlausibleSize = common.isPlausibleSize;

  // Selectores basados en el HTML real del formulario de edición de Vinted.
  // Se prueban en orden (id -> name -> data-testid) y se usa el primer elemento visible.
  var FIELD_SELECTORS = {
    title: ['#title', 'input[name="title"]', '[data-testid="title--input"]'],
    description: ['#description', 'textarea[name="description"]', '[data-testid="description--input"]'],
    price: ['#price', 'input[name="price"]', '[data-testid="price-input--input"]'],
    category: ['#category', 'input[name="category"]', '[data-testid="catalog-select-dropdown-input"]'],
    brand: ['#brand', 'input[name="brand"]', '[data-testid="brand-select-dropdown-input"]'],
    condition: ['#condition', 'input[name="condition"]', '[data-testid="category-condition-single-list-input"]'],
    color: ['#color', 'input[name="color"]', '[data-testid="color-select-dropdown-input"]'],
    material: ['#material', 'input[name="material"]', '[data-testid="category-material-multi-list-input"]']
  };
  var EXTRA_FIELDS = ['category', 'brand', 'condition', 'color', 'material'];
  var KNOWN_FIELD_NAMES = { title: 1, description: 1, price: 1, category: 1, brand: 1, condition: 1, color: 1, material: 1, size: 1 };

  /* ------------------------------------------------------------------ */
  /* Utilidades                                                          */
  /* ------------------------------------------------------------------ */

  function cssEscape(value) {
    if (root.CSS && typeof root.CSS.escape === 'function') return root.CSS.escape(value);
    return String(value).replace(/["\\]/g, '\\$&');
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.type === 'hidden') return false;
    var doc = el.ownerDocument || document;
    var view = doc.defaultView || root;
    var cs = view.getComputedStyle ? view.getComputedStyle(el) : null;
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    return el.getClientRects().length > 0 || el.offsetParent !== null;
  }

  function queryVisible(selectors, scope, filter) {
    scope = scope || document;
    for (var i = 0; i < selectors.length; i++) {
      var nodes;
      try { nodes = scope.querySelectorAll(selectors[i]); } catch (e) { continue; }
      for (var j = 0; j < nodes.length; j++) {
        if (isVisible(nodes[j]) && (!filter || filter(nodes[j]))) return nodes[j];
      }
    }
    return null;
  }

  function getField(key) {
    return queryVisible(FIELD_SELECTORS[key] || [], document);
  }

  function valueOf(el) {
    if (!el) return '';
    if (el.tagName === 'SELECT') {
      var opt = el.options[el.selectedIndex];
      return clean(opt ? opt.textContent : el.value);
    }
    var v = el.value;
    if ((v == null || v === '') && el.getAttribute) v = el.getAttribute('value') || '';
    return clean(v);
  }

  function labelFor(el) {
    var doc = el.ownerDocument || document;
    if (el.id) {
      var l = doc.querySelector('label[for="' + cssEscape(el.id) + '"]');
      if (l) return clean(l.textContent).slice(0, 40);
    }
    var wrap = el.closest('label');
    if (wrap) {
      var copy = wrap.cloneNode(true);
      var rm = copy.querySelectorAll('input, textarea, select, svg, [class*="input-dropdown__note"], .web_ui__Input__note');
      for (var i = 0; i < rm.length; i++) if (rm[i].parentNode) rm[i].parentNode.removeChild(rm[i]);
      var txt = clean(copy.textContent);
      if (txt) return txt.slice(0, 40);
    }
    return '';
  }

  /* ------------------------------------------------------------------ */
  /* Detección del formulario                                            */
  /* ------------------------------------------------------------------ */

  function isEditFormPresent() {
    return !!(getField('title') && getField('description'));
  }

  /* ------------------------------------------------------------------ */
  /* Talla (Vinted la muestra como atributo del catálogo, no siempre    */
  /* como input con id="size")                                           */
  /* ------------------------------------------------------------------ */

  var SIZE_LABEL_RE = /^(talla|tamano|talle|size|taille|taglia|grosse|grootte|storlek|storrelse|velikost|meret|marime|rozmiar|dydis)(\s*\(.*\))?$/;

  function isTextField(el) {
    if (!el) return false;
    if (el.tagName === 'SELECT') return true;
    var type = String(el.getAttribute('type') || 'text').toLowerCase();
    return type === 'text' || type === 'number' || type === 'tel' || type === '';
  }

  function selectedTextIn(container, validator) {
    if (!container || !container.querySelectorAll) return '';
    var inputs = container.querySelectorAll('input, select');
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      if (!isTextField(el)) continue;
      if (!isVisible(el)) continue;
      var ph = norm(el.getAttribute('placeholder') || '');
      if (ph.indexOf('buscar') === 0 || ph.indexOf('search') === 0) continue;
      var v = valueOf(el);
      if (v && v.length <= 60 && (!validator || validator(v))) return v;
    }
    var marked = container.querySelectorAll('[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"]');
    for (var j = 0; j < marked.length; j++) {
      var t = clean(marked[j].textContent);
      if (!t) t = clean(marked[j].getAttribute('aria-label'));
      if (t && t.length <= 40 && (!validator || validator(t))) return t;
    }
    return '';
  }

  function findSize(scope) {
    scope = scope || document;
    var doc = scope.ownerDocument || scope;

    function inChrome(node) {
      return !!(node && node.closest && node.closest('header, nav, footer, [role="banner"], [role="navigation"]'));
    }

    // 1) Inputs/selects con id, name o data-testid de talla: solo campos de
    //    texto/select y con un valor que parezca una talla real.
    var direct = queryVisible([
      '#size', 'input[name="size"]', 'select[name="size"]',
      'input[name*="size" i]', 'select[name*="size" i]',
      '[data-testid="size-select-dropdown-input"]',
      '[data-testid*="size" i] input', '[data-testid*="size" i] select'
    ], scope, function (el) {
      return isTextField(el) && isPlausibleSize(valueOf(el));
    });
    if (direct) return { value: valueOf(direct), source: 'form' };

    // 2) Grupos accesibles (role=group / radiogroup) cuyo título sea "Talla"
    var groups = scope.querySelectorAll('[role="group"][aria-labelledby], [role="radiogroup"][aria-labelledby]');
    for (var g = 0; g < groups.length; g++) {
      var group = groups[g];
      if (inChrome(group)) continue;
      var lbl = doc.getElementById(group.getAttribute('aria-labelledby'));
      if (lbl && SIZE_LABEL_RE.test(norm(lbl.textContent))) {
        var gv = selectedTextIn(group, isPlausibleSize);
        if (gv) return { value: gv, source: 'form' };
      }
    }

    // 3) Etiquetas de texto "Talla" / "Size" ...
    var labels = scope.querySelectorAll('label, legend, h2, h3, h4, h5, h6, [role="heading"], [data-testid$="--title"], [data-testid*="title" i]');
    for (var i = 0; i < labels.length; i++) {
      var lab = labels[i];
      if (inChrome(lab)) continue;
      if (lab.querySelector('input, textarea, select')) continue;
      var text = clean(lab.textContent);
      if (!text || text.length > 40 || !SIZE_LABEL_RE.test(norm(text))) continue;

      if (lab.tagName === 'LABEL' && lab.htmlFor) {
        var target = doc.getElementById(lab.htmlFor);
        if (target && isTextField(target)) {
          var tv = valueOf(target);
          if (isPlausibleSize(tv)) return { value: tv, source: 'form' };
        }
      }

      var candidates = [];
      var closest = lab.closest ? lab.closest('[data-testid*="attribute" i], [class*="attribute" i], [class*="dropdown" i], fieldset') : null;
      if (closest) candidates.push(closest);
      if (lab.parentElement) candidates.push(lab.parentElement);
      if (lab.parentElement && lab.parentElement.parentElement) candidates.push(lab.parentElement.parentElement);
      if (lab.nextElementSibling) candidates.push(lab.nextElementSibling);

      for (var c = 0; c < candidates.length; c++) {
        var cand = candidates[c];
        if (!cand || !cand.querySelector) continue;
        // No usar contenedores que engloben otros campos conocidos del formulario
        if (cand.querySelector('#title, #description, #price, #category, #brand, #color, #condition, #material, [data-testid="price-input--input"]')) continue;
        var cv = selectedTextIn(cand, isPlausibleSize);
        if (cv && norm(cv) !== norm(text)) return { value: cv, source: 'form' };
      }
    }

    return { value: '', source: '' };
  }

  // Último recurso: buscar "Talla: M", "talla 38", "Talla única"... en el texto.
  // También pasa por la validación para no capturar palabras como "en".
  function detectSizeInText(text) {
    var t = clean(text);
    if (!t) return '';
    var m = t.match(/\b(?:talla|talle|size|taille|taglia)\s*[:\-–]?\s*(única|unica|one size|[A-Za-z0-9]{1,4}(?:\s?\/\s?[A-Za-z0-9]{1,4})?)\b/i);
    if (!m) return '';
    var v = clean(m[1]);
    if (!isPlausibleSize(v)) return '';
    if (common.isNeutralSize(v)) return 'Única';
    return v.toUpperCase().replace(/\s+/g, '');
  }

  /* ------------------------------------------------------------------ */
  /* Precio                                                              */
  /* ------------------------------------------------------------------ */

  function parsePrice(raw) {
    if (raw == null) return null;
    var s = String(raw).replace(/\u00a0/g, ' ').replace(/[^\d.,-]/g, '').trim();
    if (!s) return null;
    var lastComma = s.lastIndexOf(',');
    var lastDot = s.lastIndexOf('.');
    var decimalSep = null;
    if (lastComma !== -1 && lastDot !== -1) {
      decimalSep = lastComma > lastDot ? ',' : '.';
    } else if (lastComma !== -1) {
      var commaCount = (s.match(/,/g) || []).length;
      decimalSep = (commaCount > 1 || /^\d{1,3}(,\d{3})+$/.test(s)) ? null : ',';
    } else if (lastDot !== -1) {
      var dotCount = (s.match(/\./g) || []).length;
      decimalSep = (dotCount > 1 || /^\d{1,3}(\.\d{3})+$/.test(s)) ? null : '.';
    }
    var n;
    if (decimalSep === ',') n = parseFloat(s.replace(/\./g, '').replace(',', '.'));
    else if (decimalSep === '.') n = parseFloat(s.replace(/,/g, ''));
    else n = parseFloat(s.replace(/[.,]/g, ''));
    if (!isFinite(n)) return null;
    return Math.round(n * 100) / 100;
  }

  // Formatea un número imitando el formato del input original ("3,00 €" -> "2,00 €")
  function formatPriceLike(value, raw) {
    var n = Number(value);
    if (!isFinite(n)) return '';
    var rawClean = String(raw || '').replace(/\u00a0/g, ' ');
    var m = rawClean.match(/[\d.,]+/);
    var before = m ? rawClean.slice(0, m.index).trim() : '';
    var after = m ? rawClean.slice(m.index + m[0].length).trim() : '';
    var num = m ? m[0] : '';
    var lastComma = num.lastIndexOf(',');
    var lastDot = num.lastIndexOf('.');
    var decimal = ',';
    if (lastComma === -1 && lastDot !== -1) {
      decimal = ((num.length - lastDot - 1) === 2 && (num.match(/\./g) || []).length === 1) ? '.' : ',';
    }
    var parts = n.toFixed(2).split('.');
    var thousand = decimal === ',' ? '.' : ',';
    var intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, thousand);
    var numStr = intPart + decimal + parts[1];
    // Solo añadimos símbolo por defecto si el input estaba vacío (no conocemos la moneda)
    if (!before && !after) after = rawClean ? '' : '€';
    if (before) return before + '\u00a0' + numStr;
    if (!after) return numStr;
    return numStr + '\u00a0' + after;
  }

  function readPriceStrategies(scope) {
    scope = scope || document;
    var out = {};
    var any = false;
    ['min', 'mid', 'max'].forEach(function (k) {
      var el = scope.querySelector('[data-testid="pricing-strategy-item-' + k + '"]');
      if (!el) return;
      var titleEl = el.querySelector('.web_ui__Text__title');
      var bodyEl = el.querySelector('.web_ui__SelectionItem__body');
      var aria = clean(el.getAttribute('aria-label') || '');
      var text = titleEl ? clean(titleEl.textContent) : '';
      var value = parsePrice(text);
      if (value == null) value = parsePrice(aria);
      var label = bodyEl ? clean(bodyEl.textContent) : '';
      // Fallback: "1,00 €, Ganga: el precio..." -> etiqueta tras la coma
      if (!label && aria) {
        var mm = aria.match(/^[^,]+,\s*([^:]+):/);
        if (mm) label = clean(mm[1]);
      }
      if (value == null && !label) return;
      out[k] = { value: value, label: label, description: aria };
      any = true;
    });
    return any ? out : null;
  }

  /* ------------------------------------------------------------------ */
  /* Imágenes                                                            */
  /* ------------------------------------------------------------------ */

  function readImages(scope) {
    scope = scope || document;
    var pool = [];
    function pushAll(sel) {
      try { Array.prototype.push.apply(pool, scope.querySelectorAll(sel)); } catch (e) { /* selector no soportado */ }
    }
    pushAll('[data-testid*="photo" i] img, [data-testid*="image" i] img, [data-testid*="upload" i] img, [data-testid*="gallery" i] img');
    pushAll('[class*="photo" i] img, [class*="gallery" i] img, [class*="thumbnail" i] img');
    pushAll('main img, [role="main"] img, form img');

    var out = [];
    var seen = {};
    for (var i = 0; i < pool.length && out.length < 12; i++) {
      var img = pool[i];
      var src = img.currentSrc || img.src || '';
      if (!src || !/^(https?:|data:image\/)/i.test(src)) continue;
      var w = img.naturalWidth || img.width || 0;
      var h = img.naturalHeight || img.height || 0;
      if (Math.max(w, h) < 64) continue; // iconos y miniaturas de UI
      if (img.closest('header, nav, footer, [role="banner"], [role="navigation"], [data-testid*="avatar" i], [class*="avatar" i]')) continue;
      var className = typeof img.className === 'string' ? img.className : '';
      var meta = norm((img.alt || '') + ' ' + className + ' ' + (img.id || ''));
      if (/\b(avatar|logo|icon|flag|badge|sprite|emoji)\b/.test(meta)) continue;
      var key = src.split('#')[0].split('?')[0];
      if (seen[key]) continue;
      seen[key] = 1;
      out.push({ src: src, alt: clean(img.alt || ''), width: w, height: h });
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Atributos extra (estilo, edición, etc.)                             */
  /* ------------------------------------------------------------------ */

  function readExtras(scope) {
    var out = [];
    var seen = {};
    var nodes = scope.querySelectorAll('input[readonly], input[disabled]');
    for (var i = 0; i < nodes.length && out.length < 6; i++) {
      var el = nodes[i];
      if (el.type && el.type !== 'text') continue;
      if (!isVisible(el)) continue;
      var name = norm(el.name || el.id || '');
      if (!name || KNOWN_FIELD_NAMES[name]) continue;
      if (el.closest('header, nav, [role="banner"], [role="navigation"]')) continue;
      if (el.type === 'search' || norm(el.getAttribute('placeholder')).indexOf('buscar') === 0) continue;
      var val = valueOf(el);
      if (!val || val.length > 80) continue;
      // Valores basura de controles booleanos/toggles: no son atributos del artículo
      if (/^(on|off|true|false|yes|no|null|undefined|none|selected|default)$/i.test(val)) continue;
      var label = labelFor(el);
      var key = label + '|' + val;
      if (seen[key]) continue;
      seen[key] = 1;
      out.push({ label: label || name, value: val });
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Snapshot completo del formulario                                    */
  /* ------------------------------------------------------------------ */

  function readForm() {
    var titleEl = getField('title');
    var descEl = getField('description');
    if (!titleEl || !descEl) return null;
    var priceEl = getField('price');

    var fields = {};
    EXTRA_FIELDS.forEach(function (k) {
      var el = getField(k);
      fields[k] = el ? clean(el.value) : '';
    });

    var title = clean(titleEl.value);
    var description = descEl.value || '';
    var rawPrice = priceEl ? clean(priceEl.value) : '';

    var size = findSize(document);
    var sizeSource = size.source;
    if (!size.value) {
      var inText = detectSizeInText(title + ' ' + description);
      if (inText) { size.value = inText; sizeSource = 'text'; }
    }

    var docEl = document.documentElement;
    return {
      url: location.href,
      lang: ((docEl && docEl.getAttribute('lang')) || 'es').slice(0, 2).toLowerCase(),
      title: title,
      description: description,
      price: { raw: rawPrice, value: parsePrice(rawPrice) },
      category: fields.category,
      brand: fields.brand,
      condition: fields.condition,
      color: fields.color,
      material: fields.material,
      size: size.value,
      sizeSource: sizeSource,
      extras: readExtras(document),
      images: readImages(document),
      priceStrategies: readPriceStrategies(document)
    };
  }

  /* ------------------------------------------------------------------ */
  /* Análisis aproximado del color de las fotos (100 % local, vía canvas) */
  /* ------------------------------------------------------------------ */

  function rgbToColorName(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var l = (max + min) / 2;
    var d = max - min;
    var s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (s < 0.10) {
      if (l < 0.14) return 'negro';
      if (l < 0.72) return 'gris';
      if (l < 0.93) return 'gris claro';
      return 'blanco';
    }
    if (l < 0.10) return 'negro';
    if (l > 0.94 && s < 0.2) return 'blanco';
    var h = 0;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
    if (l > 0.82 && s < 0.45 && h >= 20 && h <= 65) return 'beige';
    if (h < 15 || h >= 345) {
      if (l < 0.35) return 'granate';
      if (l > 0.78 && s < 0.5) return 'rosa';
      return 'rojo';
    }
    if (h < 40) {
      if (l < 0.35) return 'marrón';
      if (l > 0.8) return 'beige';
      return s < 0.5 ? 'marrón claro' : 'naranja';
    }
    if (h < 65) {
      if (l < 0.4) return 'marrón';
      if (s < 0.45) return 'beige';
      return 'amarillo';
    }
    if (h < 165) return l < 0.25 ? 'verde oscuro' : 'verde';
    if (h < 195) return 'turquesa';
    if (h < 250) {
      if (l < 0.22) return 'azul marino';
      if (l > 0.75) return 'azul claro';
      return 'azul';
    }
    if (h < 290) return l > 0.75 ? 'lila' : 'morado';
    if (h < 345) return 'rosa';
    return 'gris';
  }

  function dominantColor(src, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; reject(new Error('timeout')); }
      }, timeoutMs || 1400);
      var img = new root.Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          var size = 24;
          var canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          var g = canvas.getContext('2d', { willReadFrequently: true });
          if (!g) return reject(new Error('canvas'));
          var sw = img.naturalWidth, sh = img.naturalHeight;
          // Recorte central (50 %) para intentar quedarnos con el producto y no con el fondo
          var cw = sw * 0.5, ch = sh * 0.5;
          g.drawImage(img, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, size, size);
          var data = g.getImageData(0, 0, size, size).data;
          var all = {}, colored = {};
          for (var i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 128) continue;
            var r = data[i], gg = data[i + 1], b = data[i + 2];
            var key = (r >> 5) + ',' + (gg >> 5) + ',' + (b >> 5);
            var a = all[key] || (all[key] = { n: 0, r: 0, g: 0, b: 0 });
            a.n++; a.r += r; a.g += gg; a.b += b;
            // Ignorar fondos muy claros si hay suficiente contenido con color
            if (!(r > 236 && gg > 236 && b > 236)) {
              var c = colored[key] || (colored[key] = { n: 0, r: 0, g: 0, b: 0 });
              c.n++; c.r += r; c.g += gg; c.b += b;
            }
          }
          var counts = Object.keys(colored).length ? colored : all;
          var best = null;
          Object.keys(counts).forEach(function (k) {
            if (!best || counts[k].n > counts[best].n) best = k;
          });
          if (!best) return resolve(null);
          var bk = counts[best];
          var R = Math.round(bk.r / bk.n), G = Math.round(bk.g / bk.n), B = Math.round(bk.b / bk.n);
          resolve({ name: rgbToColorName(R, G, B), rgb: [R, G, B] });
        } catch (e) {
          reject(e);
        }
      };
      img.onerror = function () {
        if (!done) { done = true; clearTimeout(timer); reject(new Error('load')); }
      };
      img.src = src;
    });
  }

  // Analiza las fotos detectadas: cantidad + color dominante aproximado de las primeras
  function analyzeImages(images) {
    var result = { count: (images || []).length, colorDetected: '', colorImageIndex: -1, available: true, notes: [] };
    if (!images || !images.length) return Promise.resolve(result);
    var limit = Math.min(images.length, 2);
    var idx = 0;
    function next() {
      if (idx >= limit) { result.available = !result.colorError; return Promise.resolve(result); }
      var i = idx++;
      return dominantColor(images[i].src, 1400).then(function (color) {
        if (color && color.name) {
          result.colorDetected = color.name;
          result.colorImageIndex = i;
          result.rgb = color.rgb;
          return result;
        }
        return next();
      }).catch(function () {
        result.colorError = true;
        result.available = false;
        return next();
      });
    }
    return next();
  }

  VA.extract = {
    getField: getField,
    readForm: readForm,
    isEditFormPresent: isEditFormPresent,
    detectSizeInText: detectSizeInText,
    isPlausibleSize: isPlausibleSize,
    parsePrice: parsePrice,
    formatPriceLike: formatPriceLike,
    analyzeImages: analyzeImages
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = VA.extract;
})(typeof globalThis !== 'undefined' ? globalThis : this);
