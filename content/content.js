// Asistente Vinted — Arranque del content script
// Detecta el formulario de edición (también en navegación SPA) y avisa a la sidebar.
(function (root) {
  'use strict';

  var VA = root.VintedAssistant;
  if (!VA || !VA.extract || !VA.sidebar) return;
  if (root.__VINTED_ASSISTANT_BOOTED__) return;
  root.__VINTED_ASSISTANT_BOOTED__ = true;

  var lastHref = location.href;
  var lastHasForm = null;

  function tick() {
    VA.sidebar.ensureMounted();

    var hasForm = VA.extract.isEditFormPresent();
    if (hasForm !== lastHasForm) {
      lastHasForm = hasForm;
      VA.sidebar.setHasForm(hasForm);
    }

    if (location.href !== lastHref) {
      lastHref = location.href;
      VA.sidebar.onUrlChange();
    }
  }

  tick();
  setInterval(tick, 1000);
  window.addEventListener('popstate', tick);
  window.addEventListener('hashchange', tick);
})(typeof globalThis !== 'undefined' ? globalThis : this);
