// Asistente Vinted — Escritura in-place en el formulario
// Usa el setter nativo del prototipo + eventos input/change para que frameworks
// como React o Vue detecten el cambio sin que el usuario tenga que copiar/pegar.
(function (root) {
  'use strict';

  var VA = (root.VintedAssistant = root.VintedAssistant || {});

  function isEditableField(el) {
    return !!(el && (el.isContentEditable || (el.getAttribute && el.getAttribute('contenteditable') === 'true')));
  }

  function currentValue(el) {
    if (!el) return '';
    if (isEditableField(el)) return String(el.textContent || '');
    return String(el.value == null ? '' : el.value);
  }

  function setNativeValue(el, value) {
    if (!el) return false;
    if (isEditableField(el)) {
      try { el.textContent = value; } catch (e) { return false; }
    } else {
      var proto = Object.getPrototypeOf(el);
      var desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
      // React adjunta un _valueTracker al nodo: forzamos que detecte el cambio
      try { if (el._valueTracker) el._valueTracker.setValue(''); } catch (e) { /* noop */ }
      try {
        if (desc && typeof desc.set === 'function') desc.set.call(el, value);
        else el.value = value;
      } catch (e) {
        try { el.value = value; } catch (e2) { return false; }
      }
      try { if (el._valueTracker) el._valueTracker.setValue(''); } catch (e) { /* noop */ }
    }

    var view = (el.ownerDocument && el.ownerDocument.defaultView) || root;
    var EventCtor = (view && view.Event) || Event;
    try {
      el.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new EventCtor('change', { bubbles: true }));
    } catch (e) { /* noop */ }
    return true;
  }

  // El campo de precio de Vinted es una máscara numérica: solo acepta el número
  // con punto decimal («3» o «3.50») y él mismo lo muestra como «3,50 €». Si se le
  // escribe «3,50» o «3,50 €» se queda en «NaN €». Por eso se escribe siempre así.
  function priceInputValue(value) {
    var n = Number(value);
    if (!isFinite(n) || n < 0) return '';
    return n.toFixed(2);
  }

  // changes: { title?: string, description?: string, price?: number }
  // Devuelve { applied: [...], skipped: [...], missing: [...], values: {...} }
  function applyChanges(changes) {
    changes = changes || {};
    var ex = VA.extract;
    var results = { applied: [], skipped: [], missing: [], values: {} };

    if (typeof changes.title === 'string') {
      var t = ex.getField('title');
      if (!t) results.missing.push('title');
      else if (currentValue(t) === changes.title) results.skipped.push('title');
      else if (setNativeValue(t, changes.title)) {
        results.applied.push('title');
        results.values.title = changes.title;
      }
    }

    if (typeof changes.description === 'string') {
      var d = ex.getField('description');
      if (!d) results.missing.push('description');
      else if (currentValue(d) === changes.description) results.skipped.push('description');
      else if (setNativeValue(d, changes.description)) {
        results.applied.push('description');
        results.values.description = changes.description;
      }
    }

    if (typeof changes.price === 'number' && isFinite(changes.price)) {
      var p = ex.getField('price');
      if (!p) results.missing.push('price');
      else {
        var raw = currentValue(p);
        var current = ex.parsePrice(raw);
        if (current != null && Math.abs(current - changes.price) < 0.005) {
          results.skipped.push('price');
        } else if (setNativeValue(p, priceInputValue(changes.price))) {
          results.applied.push('price');
          results.values.price = changes.price;
          results.values.priceRaw = ex.formatPriceLike(changes.price, raw);
        }
      }
    }

    return results;
  }

  /* ------------------------------------------------------------------ */
  /* Desplegables con lista (marca, estado)                              */
  /* ------------------------------------------------------------------ */
  // Vinted los implementa como un modal: se abre al hacer clic en el campo, se
  // elige una opción (radio) y se confirma con «Guardar». Aquí se reproducen esos
  // mismos clics sobre la página abierta, una sola vez, sin tocar nada más.

  function normLabel(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }

  // Índice de la opción que coincide con `wanted`, o -1. Exacta (sin mayúsculas ni
  // tildes); con `loose` también acepta que una contenga a la otra. La marca va
  // siempre exacta para no elegir «Disney x Bershka» en lugar de «Bershka».
  function matchOption(labels, wanted, loose) {
    var w = normLabel(wanted);
    if (!w || !labels) return -1;
    var norm = labels.map(normLabel);
    var i = norm.indexOf(w);
    if (i !== -1) return i;
    if (!loose) return -1;
    for (i = 0; i < norm.length; i++) {
      if (norm[i] && (norm[i].indexOf(w) !== -1 || w.indexOf(norm[i]) !== -1)) return i;
    }
    return -1;
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function waitFor(fn, timeout, step) {
    var end = Date.now() + (timeout || 2500);
    function tick() {
      var v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return Promise.resolve(v);
      if (Date.now() >= end) return Promise.resolve(null);
      return sleep(step || 80).then(tick);
    }
    return tick();
  }

  function optionLabel(el) {
    var t = el.querySelector('[class*="Cell__title"], [data-testid$="--title"]');
    return String((t || el).textContent || '').trim();
  }

  function dialogOf(el) { return (el.closest && el.closest('[role="dialog"]')) || el.ownerDocument; }

  function pickInDialog(optionEls, wanted, loose, doc, closeId) {
    var labels = optionEls.map(optionLabel);
    var idx = matchOption(labels, wanted, loose);
    if (idx === -1) return Promise.resolve(false);
    var opt = optionEls[idx];
    var dlg = dialogOf(opt);
    opt.click();
    return waitFor(function () {
      var b = dlg.querySelector('[data-testid="input-dropdown-save-button"]');
      return b && !b.disabled ? b : null;
    }, 1500).then(function (btn) {
      if (!btn) return false;
      btn.click();
      return true;
    });
  }

  function closeDialog(doc, testId) {
    var b = doc.querySelector('[data-testid="' + testId + '"]');
    if (b) { try { b.click(); } catch (e) { /* noop */ } }
  }

  function fieldDone(input, doc) {
    return waitFor(function () { return String(input.value || '').trim() ? input.value : null; }, 2000)
      .then(function (v) { return !!v; });
  }

  // → Promise<'applied' | 'skipped' | 'missing' | 'notfound' | 'failed'>
  function selectCondition(label, doc) {
    doc = doc || document;
    var input = VA.extract && VA.extract.getField('condition');
    if (!input) return Promise.resolve('missing');
    if (String(input.value || '').trim()) return Promise.resolve('skipped');
    if (!normLabel(label)) return Promise.resolve('skipped');
    input.click();
    return waitFor(function () {
      var l = doc.querySelectorAll('[data-testid^="condition-"][role="radio"]');
      return l.length ? Array.prototype.slice.call(l) : null;
    }, 2500).then(function (opts) {
      if (!opts) return 'failed';
      return pickInDialog(opts, label, true, doc).then(function (ok) {
        if (!ok) { closeDialog(doc, 'category-condition-single-list-close-button'); return 'notfound'; }
        return fieldDone(input, doc).then(function (done) { return done ? 'applied' : 'failed'; });
      });
    });
  }

  function selectBrand(label, doc) {
    doc = doc || document;
    var input = VA.extract && VA.extract.getField('brand');
    if (!input) return Promise.resolve('missing');
    if (String(input.value || '').trim()) return Promise.resolve('skipped');
    if (!normLabel(label)) return Promise.resolve('skipped');
    input.click();
    return waitFor(function () { return doc.querySelector('[data-testid="brand-search--input"]'); }, 2500).then(function (search) {
      if (!search) return 'failed';
      setNativeValue(search, String(label));
      // Los resultados llegan de forma asíncrona: espera a que aparezca la marca exacta.
      return waitFor(function () {
        var l = Array.prototype.slice.call(dialogOf(search).querySelectorAll('[id^="brand-"][role="radio"]'));
        return matchOption(l.map(optionLabel), label, false) !== -1 ? l : null;
      }, 4000, 120).then(function (opts) {
        if (!opts) { closeDialog(doc, 'brand-select-dropdown-close-button'); return 'notfound'; }
        return pickInDialog(opts, label, false, doc).then(function (ok) {
          if (!ok) { closeDialog(doc, 'brand-select-dropdown-close-button'); return 'failed'; }
          return fieldDone(input, doc).then(function (done) { return done ? 'applied' : 'failed'; });
        });
      });
    });
  }

  VA.apply = {
    applyChanges: applyChanges,
    setNativeValue: setNativeValue,
    selectBrand: selectBrand,
    selectCondition: selectCondition,
    matchOption: matchOption,
    priceInputValue: priceInputValue,
    normLabel: normLabel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = VA.apply;
})(typeof globalThis !== 'undefined' ? globalThis : this);
