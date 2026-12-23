// Asistente Vinted — Service worker (MV3)
// Coordina las pestañas de edición abiertas: mantiene la lista de anuncios
// abiertos (en storage.session, solo memoria local) y permite saltar de una
// pestaña a otra. También hace de puente con LM Studio local y con las fotos
// del CDN de Vinted cuando se usa la IA (ver más abajo). No lee cookies.
'use strict';

if (typeof importScripts === 'function') {
  importScripts('content/common.js');
} else if (typeof require === 'function' && typeof globalThis !== 'undefined' && (!globalThis.VintedAssistant || !globalThis.VintedAssistant.common)) {
  require('./content/common.js');
}
var common = globalThis.VintedAssistant.common;
var normalizeBaseUrl = common.resolveBaseUrl;
var isLocalBaseUrl = common.isLocalBaseUrl;

var OPEN_KEY = 'va:openItems';
var MAX_ITEMS = 30;

function getChrome() {
  return (typeof chrome !== 'undefined' && chrome) ? chrome : null;
}

function readOpen() {
  return new Promise(function (resolve) {
    var c = getChrome();
    if (!c || !c.storage || !c.storage.session) { resolve([]); return; }
    try {
      c.storage.session.get(OPEN_KEY, function (res) {
        if (c.runtime && c.runtime.lastError) { resolve([]); return; }
        var list = res && res[OPEN_KEY];
        resolve(Array.isArray(list) ? list : []);
      });
    } catch (e) { resolve([]); }
  });
}

function writeOpen(items) {
  return new Promise(function (resolve) {
    var c = getChrome();
    if (!c || !c.storage || !c.storage.session) { resolve(); return; }
    try {
      var obj = {};
      obj[OPEN_KEY] = items;
      c.storage.session.set(obj, function () {
        if (c.runtime && c.runtime.lastError) { /* ignorar */ }
        resolve();
      });
    } catch (e) { resolve(); }
  });
}

function sanitizeText(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function sanitizeItem(info, tab) {
  info = info || {};
  tab = tab || {};
  var url = String(info.url || tab.url || '').slice(0, 600);
  return {
    tabId: tab.id != null ? tab.id : null,
    windowId: tab.windowId != null ? tab.windowId : null,
    itemKey: sanitizeText(info.itemKey, 200),
    url: url,
    title: sanitizeText(info.title, 120) || (common.isNewItemUrl(url) ? 'Artículo nuevo' : 'Anuncio sin título'),
    thumbnail: String(info.thumbnail || '').slice(0, 65536),
    changes: Math.max(0, Math.min(99, Number(info.changes) || 0)),
    status: ['pending', 'clean', 'applied', 'error'].indexOf(info.status) !== -1 ? info.status : 'clean',
    error: sanitizeText(info.error, 160),
    updatedAt: Date.now()
  };
}

function broadcast(items, exceptTabId) {
  var c = getChrome();
  if (!c || !c.tabs || typeof c.tabs.sendMessage !== 'function') return;
  var msg = { type: 'va:open-items', items: items };
  items.forEach(function (it) {
    if (it.tabId == null || it.tabId === exceptTabId) return;
    try {
      c.tabs.sendMessage(it.tabId, msg, function () {
        if (c.runtime && c.runtime.lastError) { /* pestaña cerrada o sin content script */ }
      });
    } catch (e) { /* ignorar */ }
  });
}

// Cola para las modificaciones de la lista de anuncios abiertos: varios
// content scripts pueden registrarse o latir a la vez y, sin serializar,
// dos lecturas-modificación-escritura concurrentes se pisan y pierden
// pestañas (solo quedaban 2 o 3 anuncios de los abiertos).
var openQueue = Promise.resolve();
function enqueueOpen(task) {
  var run = openQueue.then(task, task);
  openQueue = run.then(function () {}, function () {});
  return run;
}

function upsertItem(info, tab) {
  if (!tab || tab.id == null) return readOpen();
  return enqueueOpen(function () {
    return readOpen().then(function (items) {
      var existing = items.filter(function (it) { return it.tabId === tab.id; })[0] || null;
      // La miniatura solo se envía cuando cambia: si no viene en el mensaje se conserva la anterior.
      if (existing && info && info.thumbnail === undefined) {
        info = Object.assign({}, info, { thumbnail: existing.thumbnail });
      }
      var item = sanitizeItem(info, tab);
      item.registeredAt = existing && existing.registeredAt ? existing.registeredAt : Date.now();
      var next = items.filter(function (it) { return it.tabId !== tab.id; });
      if (!info || info.active !== false) next.push(item);
      next.sort(function (a, b) { return (a.registeredAt || 0) - (b.registeredAt || 0); });
      if (next.length > MAX_ITEMS) next = next.slice(next.length - MAX_ITEMS);
      return writeOpen(next).then(function () {
        broadcast(next, tab.id);
        return next;
      });
    });
  });
}

function removeItem(tabId) {
  if (tabId == null) return readOpen();
  return enqueueOpen(function () {
    return readOpen().then(function (items) {
      var next = items.filter(function (it) { return it.tabId !== tabId; });
      if (next.length === items.length) return next;
      return writeOpen(next).then(function () {
        broadcast(next, tabId);
        return next;
      });
    });
  });
}

function focusTab(tabId, windowId) {
  return new Promise(function (resolve) {
    var c = getChrome();
    if (!c || !c.tabs || typeof c.tabs.update !== 'function' || tabId == null) { resolve(false); return; }
    try {
      c.tabs.update(tabId, { active: true }, function (tab) {
        if (c.runtime && c.runtime.lastError) { resolve(false); return; }
        if (!tab) { resolve(false); return; }
        var wid = windowId != null ? windowId : tab.windowId;
        function openTarget() {
          try {
            c.tabs.sendMessage(tabId, { type: 'va:open' }, function () {
              if (c.runtime && c.runtime.lastError) { /* ignorar */ }
            });
          } catch (e) { /* ignorar */ }
        }
        if (wid != null && c.windows && typeof c.windows.update === 'function') {
          c.windows.update(wid, { focused: true }, function () {
            if (c.runtime && c.runtime.lastError) { /* ignorar */ }
            openTarget();
            resolve(true);
          });
        } else {
          openTarget();
          resolve(true);
        }
      });
    } catch (e) { resolve(false); }
  });
}

/* ------------------------------------------------------------------ */
/* IA local (LM Studio) e imágenes del CDN                            */
/* ------------------------------------------------------------------ */
// El service worker hace de puente porque la página de Vinted (https) no puede
// llamar a http://localhost por mixed-content/CORS. Solo se permite:
//  - servidor LM Studio en http://localhost o http://127.0.0.1 (cualquier puerto)
//  - descargar imágenes de https://*.vinted.net (sin cookies) para enviarlas al
//    modelo local como datos adjuntos. Nada sale de tu ordenador.

var LLM_CHAT_TIMEOUT_MS = 180000;
var LLM_MODELS_TIMEOUT_MS = 8000;
var LLM_NATIVE_MODELS_TIMEOUT_MS = 4000;
var IMAGE_TIMEOUT_MS = 20000;
var IMAGE_MAX_BYTES = 8 * 1024 * 1024;

function fetchWithTimeout(url, opts, timeoutMs) {
  return new Promise(function (resolve, reject) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var settled = false;
    var timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      if (ctrl) { try { ctrl.abort(); } catch (e) { /* ignorar */ } }
      reject(new Error('timeout'));
    }, timeoutMs);
    var o = Object.assign({}, opts || {});
    if (ctrl) o.signal = ctrl.signal;
    Promise.resolve().then(function () { return fetch(url, o); }).then(function (res) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    }, function (err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}

function connErrorMessage(baseUrl, err) {
  var m = String((err && err.message) || err || '');
  if (m === 'timeout') return 'LM Studio no ha respondido a tiempo (' + baseUrl + ').';
  // Errores del propio servidor (HTTP 4xx/5xx): se muestra su mensaje tal cual.
  if (/ha respondido \d+|^LM Studio \(/.test(m)) return m;
  return 'No se puede conectar con LM Studio en ' + baseUrl + '. Comprueba que está abierto y que has pulsado Start Server (pestaña Developer).';
}

function listModels(baseUrl) {
  return fetchWithTimeout(baseUrl + '/models', { method: 'GET', credentials: 'omit' }, LLM_MODELS_TIMEOUT_MS).then(function (res) {
    return res.text().then(function (txt) {
      var json = null;
      try { json = txt ? JSON.parse(txt) : null; } catch (e) { json = null; }
      if (!res.ok || !json || !Array.isArray(json.data)) {
        throw new Error('LM Studio ha respondido ' + res.status + ' al listar los modelos.');
      }
      var models = json.data.map(function (m) { return { id: String((m && m.id) || ''), type: '' }; }).filter(function (m) { return m.id; });
      // La API nativa de LM Studio añade el tipo de modelo (vlm = visión). Es opcional.
      var origin = baseUrl.replace(/\/v1$/i, '');
      return fetchWithTimeout(origin + '/api/v0/models', { method: 'GET', credentials: 'omit' }, LLM_NATIVE_MODELS_TIMEOUT_MS).then(function (r2) {
        return r2.text().then(function (t2) {
          try {
            var j2 = JSON.parse(t2);
            var byId = {};
            (j2.data || []).forEach(function (m) { if (m && m.id) byId[m.id] = String(m.type || ''); });
            models.forEach(function (m) { if (byId[m.id]) m.type = byId[m.id]; });
          } catch (e) { /* la API nativa es opcional */ }
          return models;
        });
      }).catch(function () { return models; });
    });
  });
}

function chatCompletion(baseUrl, model, body) {
  var payload = Object.assign({}, body && typeof body === 'object' ? body : {}, { model: model, stream: false });
  return fetchWithTimeout(baseUrl + '/chat/completions', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }, LLM_CHAT_TIMEOUT_MS).then(function (res) {
    return res.text().then(function (txt) {
      var json = null;
      try { json = txt ? JSON.parse(txt) : null; } catch (e) { json = null; }
      if (!res.ok) {
        var detail = json && json.error ? (typeof json.error === 'string' ? json.error : (json.error.message || '')) : '';
        if (!detail) detail = String(txt || '').replace(/\s+/g, ' ').trim().slice(0, 240);
        return { ok: false, status: res.status, error: 'LM Studio (' + res.status + ')' + (detail ? ': ' + detail : '') };
      }
      var choice = (json && json.choices && json.choices[0]) || {};
      var msg = choice.message || null;
      var content = msg ? msg.content : '';
      if (Array.isArray(content)) content = content.map(function (p) { return typeof p === 'string' ? p : ((p && p.text) || ''); }).join('');
      content = String(content == null ? '' : content);
      // Algunos modelos con razonamiento (p. ej. Qwen 3.x servido por LM Studio) dejan la
      // respuesta en reasoning_content y content vacío, sobre todo con response_format.
      if (!content.trim() && msg) {
        var alt = msg.reasoning_content != null ? msg.reasoning_content : msg.reasoning;
        if (Array.isArray(alt)) alt = alt.map(function (p) { return typeof p === 'string' ? p : ((p && p.text) || ''); }).join('');
        if (alt && String(alt).trim()) content = String(alt);
      }
      if (!content.trim()) {
        if (choice.finish_reason === 'length') {
          return { ok: false, status: res.status, error: 'El modelo agotó el límite de tokens antes de responder (¿está razonando demasiado?). Prueba con otro modelo con visión o desactiva el razonamiento en LM Studio.' };
        }
        return { ok: false, status: res.status, error: 'El modelo no ha devuelto texto. Prueba con otro modelo con visión.' };
      }
      return { ok: true, content: content, model: (json && json.model) || model };
    });
  }, function (err) {
    return { ok: false, status: 0, error: connErrorMessage(baseUrl, err) };
  });
}

// Permisos de host que necesita la IA local: hablar con LM Studio en local y leer
// las fotos del anuncio desde el CDN de Vinted. Chrome puede "retenerlos" al
// actualizar una extensión descomprimida que añade permisos nuevos; en ese caso
// hay que pedirlos con chrome.permissions.request desde una página de la extensión
// (grant.html) y un clic del usuario.
var HOST_PERMISSION_ORIGINS = common.HOST_PERMISSION_ORIGINS;
var NEEDS_PERMISSION_ERROR = 'Chrome ha retenido el permiso de conexión con LM Studio y con las fotos de Vinted. Concede el permiso para continuar.';

function hostPermissionsGranted() {
  return new Promise(function (resolve) {
    var c = getChrome();
    if (!c || !c.permissions || typeof c.permissions.contains !== 'function') { resolve(true); return; }
    try {
      c.permissions.contains({ origins: HOST_PERMISSION_ORIGINS }, function (ok) {
        if (c.runtime && c.runtime.lastError) { resolve(true); return; }
        resolve(!!ok);
      });
    } catch (e) { resolve(true); }
  });
}

function openGrantPage() {
  return new Promise(function (resolve) {
    var c = getChrome();
    if (!c || !c.tabs || typeof c.tabs.create !== 'function' || !c.runtime || typeof c.runtime.getURL !== 'function') { resolve(false); return; }
    try {
      c.tabs.create({ url: c.runtime.getURL('grant.html'), active: true }, function (tab) {
        if (c.runtime.lastError) { resolve(false); return; }
        resolve(!!tab);
      });
    } catch (e) { resolve(false); }
  });
}

function handleLlm(msg, sendResponse) {
  var base = normalizeBaseUrl(msg.baseUrl);
  if (!base || !isLocalBaseUrl(base)) {
    sendResponse({ ok: false, error: 'Solo se permite un servidor local: http://localhost o http://127.0.0.1 (p. ej. http://127.0.0.1:1234/v1).' });
    return true;
  }
  if (msg.action !== 'models' && msg.action !== 'chat') {
    sendResponse({ ok: false, error: 'Acción desconocida.' });
    return true;
  }
  hostPermissionsGranted().then(function (granted) {
    if (!granted) {
      // Sin el permiso de host, el fetch haría CORS y fallaría con "Failed to fetch":
      // es mejor decir exactamente que falta por conceder el permiso.
      sendResponse({ ok: false, code: 'needs-permission', error: NEEDS_PERMISSION_ERROR });
      return;
    }
    if (msg.action === 'models') {
      listModels(base).then(function (models) {
        sendResponse({ ok: true, models: models, baseUrl: base });
      }, function (err) {
        sendResponse({ ok: false, error: connErrorMessage(base, err), baseUrl: base });
      });
      return;
    }
    var model = String(msg.model == null ? '' : msg.model).trim();
    if (!model) { sendResponse({ ok: false, error: 'Falta el modelo.' }); return; }
    if (!msg.body || typeof msg.body !== 'object') { sendResponse({ ok: false, error: 'Petición inválida.' }); return; }
    chatCompletion(base, model, msg.body).then(function (out) { sendResponse(out); });
  });
  return true;
}

function isAllowedImageUrl(raw) {
  var u;
  try { u = new URL(String(raw == null ? '' : raw)); } catch (e) { return false; }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  return /(^|\.)vinted\.net$/i.test(u.hostname);
}

function arrayBufferToBase64(buf) {
  var bytes = new Uint8Array(buf);
  var chunks = [];
  var step = 0x8000;
  for (var i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + step)));
  }
  return btoa(chunks.join(''));
}

function fetchImageAsDataUrl(rawUrl) {
  var url = String(rawUrl == null ? '' : rawUrl);
  if (/^data:image\/(?:jpeg|png|webp|gif|svg\+xml);base64,/i.test(url)) return Promise.resolve({ ok: true, dataUrl: url });
  if (!isAllowedImageUrl(url)) return Promise.resolve({ ok: false, error: 'Solo se pueden leer imágenes del CDN de Vinted (vinted.net).' });
  return fetchWithTimeout(url, { method: 'GET', credentials: 'omit' }, IMAGE_TIMEOUT_MS).then(function (res) {
    if (!res.ok) return { ok: false, error: 'La imagen ha respondido ' + res.status + '.' };
    var type = String(res.headers && res.headers.get ? res.headers.get('content-type') : '').toLowerCase();
    if (type && type.indexOf('image/') !== 0) return { ok: false, error: 'La URL no devuelve una imagen.' };
    return res.arrayBuffer().then(function (buf) {
      if (!buf || !buf.byteLength) return { ok: false, error: 'La imagen está vacía.' };
      if (buf.byteLength > IMAGE_MAX_BYTES) return { ok: false, error: 'La imagen es demasiado grande.' };
      var mime = (type.split(';')[0] || 'image/jpeg').trim();
      return { ok: true, dataUrl: 'data:' + mime + ';base64,' + arrayBufferToBase64(buf) };
    });
  }, function (err) {
    return { ok: false, error: err && err.message === 'timeout' ? 'La imagen ha tardado demasiado.' : 'No se ha podido descargar la imagen.' };
  });
}

function handleMessage(msg, sender, sendResponse) {
  if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('va:') !== 0) return;
  var tab = sender && sender.tab ? sender.tab : null;

  if (msg.type === 'va:hello') {
    if (!tab || tab.id == null) { sendResponse({ items: [], tabId: null }); return; }
    if (msg.item && msg.item.active === false) {
      removeItem(tab.id).then(function (items) { sendResponse({ items: items, tabId: tab.id }); });
      return true;
    }
    upsertItem(msg.item, tab).then(function (items) { sendResponse({ items: items, tabId: tab.id }); });
    return true;
  }

  if (msg.type === 'va:leave') {
    if (!tab || tab.id == null) { sendResponse({ ok: true }); return; }
    removeItem(tab.id).then(function () { sendResponse({ ok: true }); });
    return true;
  }

  if (msg.type === 'va:list') {
    enqueueOpen(function () { return readOpen(); }).then(function (items) {
      sendResponse({ items: items, tabId: tab ? tab.id : null });
    });
    return true;
  }

  if (msg.type === 'va:focus') {
    focusTab(msg.tabId, msg.windowId).then(function (ok) { sendResponse({ ok: ok }); });
    return true;
  }

  if (msg.type === 'va:llm') {
    return handleLlm(msg, sendResponse);
  }

  if (msg.type === 'va:fetch-image') {
    hostPermissionsGranted().then(function (granted) {
      if (!granted) { sendResponse({ ok: false, code: 'needs-permission', error: NEEDS_PERMISSION_ERROR }); return; }
      return fetchImageAsDataUrl(msg.url).then(function (out) { sendResponse(out); });
    });
    return true;
  }

  if (msg.type === 'va:permission-status') {
    hostPermissionsGranted().then(function (granted) { sendResponse({ granted: granted }); });
    return true;
  }

  if (msg.type === 'va:open-grant') {
    openGrantPage().then(function (ok) { sendResponse({ ok: ok }); });
    return true;
  }
}

function registerListeners() {
  var c = getChrome();
  if (!c) return;
  if (c.runtime && c.runtime.onMessage) c.runtime.onMessage.addListener(handleMessage);
  if (c.tabs && c.tabs.onRemoved) {
    c.tabs.onRemoved.addListener(function (tabId) { removeItem(tabId); });
  }
  if (c.runtime && c.runtime.onStartup) {
    c.runtime.onStartup.addListener(function () {
      try {
        if (c.storage && c.storage.session) c.storage.session.remove(OPEN_KEY);
      } catch (e) { /* ignorar */ }
    });
  }
}

registerListeners();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    sanitizeItem: sanitizeItem,
    handleMessage: handleMessage,
    normalizeBaseUrl: normalizeBaseUrl,
    isLocalBaseUrl: isLocalBaseUrl,
    isAllowedImageUrl: isAllowedImageUrl,
    HOST_PERMISSION_ORIGINS: HOST_PERMISSION_ORIGINS,
    hostPermissionsGranted: hostPermissionsGranted,
    openGrantPage: openGrantPage
  };
}
