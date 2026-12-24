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
  var lastFormAvailable = null;
  var common = VA.common;

  function tick() {
    VA.sidebar.ensureMounted();

    var formAvailable = VA.extract.isEditFormPresent();
    // En /items/new la sidebar (y el botón ✦) está disponible en todos los
    // pasos, también antes de que existan título/descripción, para poder
    // importar un anuncio guardado y adjuntar sus fotos.
    var pageActive = formAvailable || !!(common && common.isNewItemUrl(location.href));
    if (pageActive !== lastHasForm) {
      lastHasForm = pageActive;
      VA.sidebar.setHasForm(pageActive);
    }
    if (pageActive) {
      if (formAvailable !== lastFormAvailable) {
        lastFormAvailable = formAvailable;
        if (typeof VA.sidebar.setFormAvailable === 'function') VA.sidebar.setFormAvailable(formAvailable);
      }
    } else {
      lastFormAvailable = null;
    }

    // Las fotos pueden añadirse o terminar de cargar más tarde (artículo nuevo).
    if (formAvailable && typeof VA.sidebar.refreshDynamicMedia === 'function') VA.sidebar.refreshDynamicMedia();

    // Página pública de un anuncio propio: botón para copiarlo (guardarlo en local).
    if (VA.itempage && typeof VA.sidebar.setItemPageMode === 'function') {
      VA.sidebar.setItemPageMode(!formAvailable && VA.itempage.isOwnItemPage(document, location.href));
    }

    // Armario propio: resumen de rendimiento (solo lee las tarjetas ya cargadas).
    if (VA.closet && typeof VA.sidebar.setClosetMode === 'function') {
      var inCloset = !formAvailable && VA.closet.isClosetPage(document);
      VA.sidebar.setClosetMode(inCloset);
      if (inCloset) VA.sidebar.refreshCloset();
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
