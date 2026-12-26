// Página de la extensión que pide permisos de host:
//  - sin parámetros: los retenidos por Chrome tras una actualización (IA local en
//    localhost y fotos del CDN de Vinted);
//  - con ?origin=https://servidor/*: el permiso para UN servidor de IA en la nube que
//    el usuario ha elegido. Solo se aceptan patrones de un único host (sin comodines).
// chrome.permissions.request solo puede llamarse desde una página de la extensión
// y dentro de un gesto del usuario (un clic).
(function () {
  'use strict';

  var common = window.VintedAssistant.common;
  var requested = '';
  try { requested = new URLSearchParams(location.search).get('origin') || ''; } catch (e) { requested = ''; }
  var SITE = common.isOriginPattern(requested) ? requested : '';
  var ORIGINS = SITE ? [SITE] : common.HOST_PERMISSION_ORIGINS;
  var siteHost = SITE.replace(/^https?:\/\//, '').replace(/\/\*$/, '');
  if (SITE) {
    document.getElementById('title').textContent = 'Permiso para conectar con ' + siteHost;
    document.getElementById('intro').hidden = true;
    document.getElementById('intro-site').hidden = false;
    document.getElementById('site-name').textContent = siteHost;
    document.getElementById('site-origin').textContent = SITE;
  }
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
        ? '✓ El permiso ya está concedido. Vuelve a la pestaña de Vinted: la conexión se reintentará automáticamente.'
        : '✓ Permiso concedido. Vuelve a la pestaña de Vinted: la conexión se reintentará automáticamente. Esta ventana se cerrará sola.',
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
