// Asistente Vinted — Escritura in-place en el formulario
// Usa el setter nativo del prototipo + eventos input/change para que frameworks
// como React o Vue detecten el cambio sin que el usuario tenga que copiar/pegar.
(function (root) {
  'use strict';

  var VA = (root.VintedAssistant = root.VintedAssistant || {});

  function setNativeValue(el, value) {
    if (!el) return false;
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

    var view = (el.ownerDocument && el.ownerDocument.defaultView) || root;
    var EventCtor = (view && view.Event) || Event;
    try {
      el.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new EventCtor('change', { bubbles: true }));
    } catch (e) { /* noop */ }
    return true;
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
      else if (t.value === changes.title) results.skipped.push('title');
      else if (setNativeValue(t, changes.title)) {
        results.applied.push('title');
        results.values.title = changes.title;
      }
    }

    if (typeof changes.description === 'string') {
      var d = ex.getField('description');
      if (!d) results.missing.push('description');
      else if (d.value === changes.description) results.skipped.push('description');
      else if (setNativeValue(d, changes.description)) {
        results.applied.push('description');
        results.values.description = changes.description;
      }
    }

    if (typeof changes.price === 'number' && isFinite(changes.price)) {
      var p = ex.getField('price');
      if (!p) results.missing.push('price');
      else {
        var raw = p.value || '';
        var formatted = ex.formatPriceLike(changes.price, raw);
        var current = ex.parsePrice(raw);
        if (current != null && Math.abs(current - changes.price) < 0.005) {
          results.skipped.push('price');
        } else if (setNativeValue(p, formatted)) {
          results.applied.push('price');
          results.values.price = changes.price;
          results.values.priceRaw = formatted;
        }
      }
    }

    return results;
  }

  VA.apply = { applyChanges: applyChanges, setNativeValue: setNativeValue };
})(typeof globalThis !== 'undefined' ? globalThis : this);
