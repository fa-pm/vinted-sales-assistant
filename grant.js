// Página de la extensión que pide los permisos de host retenidos por Chrome
// (necesarios para la IA local: LM Studio en localhost y fotos del CDN de Vinted).
// chrome.permissions.request solo puede llamarse desde una página de la extensión
// y dentro de un gesto del usuario (un clic).
(function () {
  'use strict';

  var ORIGINS = window.VintedAssistant.common.HOST_PERMISSION_ORIGINS;
  var btn = document.getElementById('grant');
  var statusEl = document.getElementById('status');
  var closeTimer = null;

  function setStatus(text, kind) {
    statusEl.textContent = text || '';
    statusEl.className = kind || '';
  }

  function hasPermission() {
    return new Promise(function (resolve) {
      try {
        chrome.permissions.contains({ origins: ORIGINS }, function (ok) {
          if (chrome.runtime.lastError) { resolve(false); return; }
          resolve(!!ok);
        });
      } catch (e) { resolve(false); }
    });
  }

  function showGranted(already) {
    btn.hidden = true;
    btn.disabled = true;
    setStatus(
      already
        ? '✓ El permiso ya está concedido. Vuelve a la pestaña de Vinted: la conexión con LM Studio se reintentará automáticamente.'
        : '✓ Permiso concedido. Vuelve a la pestaña de Vinted: la conexión con LM Studio se reintentará automáticamente. Esta ventana se cerrará sola.',
      'ok'
    );
    if (!already) {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(function () { try { window.close(); } catch (e) { /* se queda abierta */ } }, 2600);
    }
  }

  hasPermission().then(function (ok) { if (ok) showGranted(true); });

  btn.addEventListener('click', function () {
    btn.disabled = true;
    setStatus('Esperando tu respuesta en el aviso de Chrome…', '');
    // Debe llamarse de forma síncrona dentro del clic para conservar el gesto de usuario.
    try {
      chrome.permissions.request({ origins: ORIGINS }, function (granted) {
        if (chrome.runtime.lastError) {
          btn.disabled = false;
          setStatus('No se ha podido pedir el permiso: ' + chrome.runtime.lastError.message, 'err');
          return;
        }
        if (granted) { showGranted(false); return; }
        btn.disabled = false;
        setStatus('No se ha concedido el permiso. Pulsa el botón para intentarlo de nuevo y elige «Permitir» en el aviso de Chrome.', 'err');
      });
    } catch (e) {
      btn.disabled = false;
      setStatus('No se ha podido pedir el permiso: ' + ((e && e.message) || e), 'err');
    }
  });
})();
