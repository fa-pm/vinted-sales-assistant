// Asistente Vinted — Service worker (MV3)
// Coordina las pestañas de edición abiertas: mantiene la lista de anuncios
// abiertos (en storage.session, solo memoria local) y permite saltar de una
// pestaña a otra. También hace de puente con el servicio de IA que elijas (local o
// en la nube) y con las fotos del CDN de Vinted (ver más abajo). No lee cookies.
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
/* IA (en tu ordenador o en la nube) e imágenes del CDN               */
/* ------------------------------------------------------------------ */
// El service worker hace de puente porque la página de Vinted (https) no puede
// llamar a http://localhost ni a otros servidores por mixed-content/CORS. Solo
// se conecta con el servicio que tú eliges en «Ajustes de IA»:
//  - en tu ordenador o tu red (LM Studio, Ollama, vLLM…): nada sale de tu red;
//  - en la nube (OpenAI, Gemini, Claude, OpenRouter u otro): las fotos y el texto
//    del anuncio van a ese servicio con TU clave de API. Chrome pide permiso para
//    ese servidor concreto la primera vez.
// Las claves se guardan solo en este navegador (chrome.storage.local), solo las lee
// este service worker (nunca llegan a la página ni a los content scripts) y solo se
// envían al servidor para el que se guardaron.
// También se descargan imágenes de https://*.vinted.net (sin cookies) para enviarlas
// al modelo como datos adjuntos.

var LLM_CHAT_TIMEOUT_MS = 180000;
var LLM_MODELS_TIMEOUT_MS = 8000;
var LLM_NATIVE_MODELS_TIMEOUT_MS = 4000;
var IMAGE_TIMEOUT_MS = 20000;
var IMAGE_MAX_BYTES = 8 * 1024 * 1024;
var KEYS_STORAGE = 'va:aiKeys';
var ANTHROPIC_VERSION = '2023-06-01';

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

/* --- Claves de API ---------------------------------------------------- */

function localArea() {
  var c = getChrome();
  return c && c.storage && c.storage.local ? c.storage.local : null;
}

function readKeys() {
  return new Promise(function (resolve) {
    var area = localArea();
    if (!area) { resolve({}); return; }
    try {
      area.get(KEYS_STORAGE, function (res) {
        var c = getChrome();
        if (c.runtime && c.runtime.lastError) { resolve({}); return; }
        var map = res && res[KEYS_STORAGE];
        resolve(map && typeof map === 'object' ? map : {});
      });
    } catch (e) { resolve({}); }
  });
}

function writeKeys(map) {
  return new Promise(function (resolve, reject) {
    var area = localArea();
    if (!area) { reject(new Error('No se puede guardar la clave: el almacenamiento del navegador no está disponible.')); return; }
    try {
      var obj = {};
      obj[KEYS_STORAGE] = map;
      area.set(obj, function () {
        var c = getChrome();
        if (c.runtime && c.runtime.lastError) { reject(new Error('No se ha podido guardar la clave.')); return; }
        resolve();
      });
    } catch (e) { reject(new Error('No se ha podido guardar la clave.')); }
  });
}

function originOf(base) {
  try { return new URL(base).origin; } catch (e) { return ''; }
}

// Dirección efectiva del servicio. En los servicios con dirección fija se ignora la
// que mande la página (así una clave nunca se envía a otro servidor); en los locales
// solo valen tu ordenador o tu red.
function providerBase(prov, raw) {
  var base;
  if (prov.editableUrl) {
    if (!common.clean(raw) && !prov.baseUrl) return '';
    base = normalizeBaseUrl(raw, prov.baseUrl);
  } else {
    base = prov.baseUrl;
  }
  if (!base || !common.isAllowedBaseUrl(base)) return '';
  if (prov.local && !common.isPrivateHost(new URL(base).hostname)) return '';
  return base;
}

function usesKey(prov) { return !!(prov.needsKey || prov.keyOptional); }

// state: 'none' | 'saved' | 'other-server' (guardada para otra dirección).
function keyStatus(prov, base) {
  return readKeys().then(function (map) {
    var e = map[prov.id];
    if (!e || !e.key) return { state: 'none', key: '' };
    if (e.origin !== originOf(base)) return { state: 'other-server', key: '' };
    return { state: 'saved', key: String(e.key) };
  });
}

function isValidKey(k) { return /^[\x21-\x7e]{8,512}$/.test(k); }

function handleAiKey(msg, sendResponse) {
  var prov = common.getProvider(msg.provider);
  if (!usesKey(prov)) { sendResponse({ ok: false, error: prov.name + ' no usa clave de API.' }); return true; }
  var base = providerBase(prov, msg.baseUrl);
  if (!base) { sendResponse({ ok: false, error: BAD_URL_ERROR }); return true; }
  var action = msg.action;
  if (action === 'status') {
    keyStatus(prov, base).then(function (ks) { sendResponse({ ok: true, state: ks.state }); });
    return true;
  }
  if (action === 'clear') {
    readKeys().then(function (map) {
      delete map[prov.id];
      return writeKeys(map);
    }).then(function () { sendResponse({ ok: true, state: 'none' }); },
      function (err) { sendResponse({ ok: false, error: err.message }); });
    return true;
  }
  if (action === 'set') {
    var key = String(msg.key == null ? '' : msg.key).trim();
    if (!isValidKey(key)) {
      sendResponse({ ok: false, error: 'La clave no parece válida. Cópiala entera, sin espacios.' });
      return true;
    }
    readKeys().then(function (map) {
      map[prov.id] = { key: key, origin: originOf(base) };
      return writeKeys(map);
    }).then(function () { sendResponse({ ok: true, state: 'saved' }); },
      function (err) { sendResponse({ ok: false, error: err.message }); });
    return true;
  }
  sendResponse({ ok: false, error: 'Acción desconocida.' });
  return true;
}

/* --- Peticiones al servicio de IA --------------------------------------- */

var BAD_URL_ERROR = 'La dirección del servidor no es válida. Usa https:// (o http:// solo en tu ordenador o tu red local, p. ej. http://127.0.0.1:1234/v1).';

function authHeaders(prov, key) {
  var h = {};
  if (prov.format === 'anthropic') {
    h['x-api-key'] = key;
    h['anthropic-version'] = ANTHROPIC_VERSION;
    // Obligatoria para llamar a la API de Anthropic desde un navegador.
    h['anthropic-dangerous-direct-browser-access'] = 'true';
  } else if (key) {
    h['Authorization'] = 'Bearer ' + key;
  }
  return h;
}

function connErrorMessage(prov, baseUrl, err) {
  var m = String((err && err.message) || err || '');
  if (m === 'timeout') return prov.name + ' no ha respondido a tiempo' + (prov.local ? ' (' + baseUrl + ')' : '') + '.';
  // Errores del propio servicio (HTTP 4xx/5xx): se muestra su mensaje tal cual.
  if (/ha respondido \d+|\(\d{3}\)|ha limitado|ha denegado|ha rechazado|no es válida/.test(m)) return m;
  if (!prov.local && prov.id !== 'custom') return 'No se ha podido conectar con ' + prov.name + '. Comprueba tu conexión a internet.';
  var start = prov.id === 'lmstudio' ? ' y que has pulsado Start Server (pestaña Developer)'
    : prov.id === 'ollama' ? ' (ejecuta «ollama serve»)' : ' y que el servidor está encendido';
  return 'No se puede conectar con ' + prov.name + ' en ' + baseUrl + '. Comprueba que está abierto' + start + '.';
}

function httpErrorMessage(prov, status, detail) {
  detail = String(detail || '');
  if (status === 401) return 'La clave de API de ' + prov.name + ' no es válida (401).';
  if (status === 403) {
    if (prov.id === 'ollama') return 'Ollama ha rechazado la conexión (403). Arráncalo con la variable OLLAMA_ORIGINS=chrome-extension://* y vuelve a probar (ver README).';
    return prov.name + ' ha denegado el acceso (403)' + (detail ? ': ' + detail : '') + '. Comprueba la clave y sus permisos.';
  }
  if (status === 429) return prov.name + ' ha limitado las peticiones o te falta saldo (429)' + (detail ? ': ' + detail : '') + '.';
  return prov.name + ' (' + status + ')' + (detail ? ': ' + detail : '');
}

function errorDetail(json, txt) {
  var detail = json && json.error ? (typeof json.error === 'string' ? json.error : (json.error.message || '')) : '';
  if (!detail) detail = String(txt || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  return detail;
}

function listModels(prov, baseUrl, key) {
  var url = baseUrl + '/models' + (prov.format === 'anthropic' ? '?limit=100' : '');
  return fetchWithTimeout(url, { method: 'GET', credentials: 'omit', headers: authHeaders(prov, key) }, LLM_MODELS_TIMEOUT_MS).then(function (res) {
    return res.text().then(function (txt) {
      var json = null;
      try { json = txt ? JSON.parse(txt) : null; } catch (e) { json = null; }
      if (!res.ok) {
        if (res.status === 401 || res.status === 403 || res.status === 429) throw new Error(httpErrorMessage(prov, res.status, res.status === 401 ? '' : errorDetail(json, '')));
        throw new Error(prov.name + ' ha respondido ' + res.status + ' al listar los modelos.');
      }
      if (!json || !Array.isArray(json.data)) {
        throw new Error(prov.name + ' ha respondido ' + res.status + ' al listar los modelos.');
      }
      var models = json.data.map(function (m) {
        var id = String((m && m.id) || '');
        if (prov.modelPrefix && id.indexOf(prov.modelPrefix) === 0) id = id.slice(prov.modelPrefix.length);
        return { id: id, type: '' };
      }).filter(function (m) { return m.id; });
      if (prov.id !== 'lmstudio') return models;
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

// La página manda el cuerpo en formato OpenAI (mensajes con partes de texto e
// imagen). Cada servicio recibe el suyo.
function adaptOpenAiBody(prov, model, body) {
  var p = Object.assign({}, body && typeof body === 'object' ? body : {}, { model: model, stream: false });
  if (prov.id === 'openai') {
    // Los modelos actuales de OpenAI usan max_completion_tokens, y los de razonamiento
    // (o-series, gpt-5) no admiten temperature.
    if (p.max_tokens != null) { p.max_completion_tokens = p.max_tokens; delete p.max_tokens; }
    if (/^(o\d|gpt-5)/i.test(model)) delete p.temperature;
  }
  return p;
}

function toAnthropicBody(model, body) {
  body = body && typeof body === 'object' ? body : {};
  var system = [];
  var messages = [];
  (body.messages || []).forEach(function (m) {
    if (!m) return;
    var parts = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (Array.isArray(m.content) ? m.content : []);
    if (m.role === 'system') {
      parts.forEach(function (p) { if (p && p.type === 'text' && p.text) system.push(String(p.text)); });
      return;
    }
    var images = [];
    var texts = [];
    parts.forEach(function (p) {
      if (!p) return;
      if (p.type === 'text') {
        if (p.text) texts.push({ type: 'text', text: String(p.text) });
      } else if (p.type === 'image_url' && p.image_url && typeof p.image_url.url === 'string') {
        var mm = p.image_url.url.match(/^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/i);
        if (mm) images.push({ type: 'image', source: { type: 'base64', media_type: mm[1].toLowerCase(), data: mm[2] } });
      }
    });
    // Claude rinde mejor con las imágenes antes del texto.
    var blocks = images.concat(texts);
    if (blocks.length) messages.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: blocks });
  });
  var out = { model: model, max_tokens: Number(body.max_tokens) || 1600, messages: messages };
  if (system.length) out.system = system.join('\n\n');
  return out;
}

function flattenText(content) {
  if (Array.isArray(content)) return content.map(function (p) { return typeof p === 'string' ? p : ((p && p.text) || ''); }).join('');
  return String(content == null ? '' : content);
}

function chatCompletion(prov, baseUrl, model, body, key) {
  var anthropic = prov.format === 'anthropic';
  var payload = anthropic ? toAnthropicBody(model, body) : adaptOpenAiBody(prov, model, body);
  var headers = Object.assign({ 'Content-Type': 'application/json' }, authHeaders(prov, key));
  return fetchWithTimeout(baseUrl + (anthropic ? '/messages' : '/chat/completions'), {
    method: 'POST',
    credentials: 'omit',
    headers: headers,
    body: JSON.stringify(payload)
  }, LLM_CHAT_TIMEOUT_MS).then(function (res) {
    return res.text().then(function (txt) {
      var json = null;
      try { json = txt ? JSON.parse(txt) : null; } catch (e) { json = null; }
      if (!res.ok) {
        return { ok: false, status: res.status, error: httpErrorMessage(prov, res.status, res.status === 401 ? '' : errorDetail(json, txt)) };
      }
      var content;
      var truncated;
      if (anthropic) {
        content = ((json && json.content) || []).filter(function (b) { return b && b.type === 'text'; }).map(function (b) { return b.text || ''; }).join('');
        truncated = !!(json && json.stop_reason === 'max_tokens');
      } else {
        var choice = (json && json.choices && json.choices[0]) || {};
        var msg = choice.message || null;
        content = flattenText(msg ? msg.content : '');
        // Algunos modelos con razonamiento (p. ej. Qwen 3.x servido por LM Studio) dejan la
        // respuesta en reasoning_content y content vacío, sobre todo con response_format.
        if (!content.trim() && msg) {
          var alt = msg.reasoning_content != null ? msg.reasoning_content : msg.reasoning;
          alt = flattenText(alt);
          if (alt.trim()) content = alt;
        }
        truncated = choice.finish_reason === 'length';
      }
      if (!content.trim()) {
        if (truncated) {
          return { ok: false, status: res.status, error: 'El modelo agotó el límite de tokens antes de responder (¿está razonando demasiado?). Prueba con otro modelo con visión o desactiva su razonamiento.' };
        }
        return { ok: false, status: res.status, error: 'El modelo no ha devuelto texto. Prueba con otro modelo con visión.' };
      }
      return { ok: true, content: content, model: (json && json.model) || model };
    });
  }, function (err) {
    return { ok: false, status: 0, error: connErrorMessage(prov, baseUrl, err) };
  });
}

// Permisos de host. Los de tu ordenador y el CDN de Vinted van en el manifiesto; los
// de un servicio en la nube se piden al usarlo (chrome.permissions.request desde
// grant.html, con un clic). Chrome también puede «retener» los del manifiesto al
// actualizar una extensión descomprimida.
var HOST_PERMISSION_ORIGINS = common.HOST_PERMISSION_ORIGINS;
var NEEDS_PERMISSION_ERROR = 'Chrome ha retenido el permiso de conexión con tu IA local y con las fotos de Vinted. Concede el permiso para continuar.';

function permissionError(origin) {
  if (!origin || HOST_PERMISSION_ORIGINS.indexOf(origin) !== -1) return NEEDS_PERMISSION_ERROR;
  return 'Chrome necesita tu permiso para conectar con ' + origin.replace(/^https?:\/\//, '').replace(/\/\*$/, '') + '.';
}

function hostPermissionsGranted(origins) {
  return new Promise(function (resolve) {
    var c = getChrome();
    if (!c || !c.permissions || typeof c.permissions.contains !== 'function') { resolve(true); return; }
    try {
      c.permissions.contains({ origins: origins || HOST_PERMISSION_ORIGINS }, function (ok) {
        if (c.runtime && c.runtime.lastError) { resolve(true); return; }
        resolve(!!ok);
      });
    } catch (e) { resolve(true); }
  });
}

function openGrantPage(origin) {
  return new Promise(function (resolve) {
    var c = getChrome();
    if (!c || !c.tabs || typeof c.tabs.create !== 'function' || !c.runtime || typeof c.runtime.getURL !== 'function') { resolve(false); return; }
    try {
      var url = c.runtime.getURL('grant.html') + (common.isOriginPattern(origin) ? '?origin=' + encodeURIComponent(origin) : '');
      c.tabs.create({ url: url, active: true }, function (tab) {
        if (c.runtime.lastError) { resolve(false); return; }
        resolve(!!tab);
      });
    } catch (e) { resolve(false); }
  });
}

function handleLlm(msg, sendResponse) {
  var prov = common.getProvider(msg.provider);
  var base = providerBase(prov, msg.baseUrl);
  if (!base) {
    sendResponse({ ok: false, error: prov.local
      ? 'Este servicio solo funciona en tu ordenador o tu red local: http://localhost o http://127.0.0.1 (p. ej. http://127.0.0.1:1234/v1).'
      : BAD_URL_ERROR });
    return true;
  }
  if (msg.action !== 'models' && msg.action !== 'chat') {
    sendResponse({ ok: false, error: 'Acción desconocida.' });
    return true;
  }
  var model = String(msg.model == null ? '' : msg.model).trim();
  if (msg.action === 'chat') {
    if (!model) { sendResponse({ ok: false, error: 'Falta el modelo.' }); return true; }
    if (!msg.body || typeof msg.body !== 'object') { sendResponse({ ok: false, error: 'Petición inválida.' }); return true; }
  }
  var pattern = common.originPattern(base);
  hostPermissionsGranted([pattern]).then(function (granted) {
    if (!granted) {
      // Sin el permiso de host, el fetch haría CORS y fallaría con "Failed to fetch":
      // es mejor decir exactamente que falta por conceder el permiso.
      sendResponse({ ok: false, code: 'needs-permission', origin: pattern, error: permissionError(pattern) });
      return;
    }
    return (usesKey(prov) ? keyStatus(prov, base) : Promise.resolve({ state: 'none', key: '' })).then(function (ks) {
      if (usesKey(prov) && ks.state === 'other-server') {
        sendResponse({ ok: false, code: 'key-other-server', error: 'La clave guardada es de otro servidor. Vuelve a pegarla en «Ajustes de IA».' });
        return;
      }
      if (prov.needsKey && ks.state !== 'saved') {
        sendResponse({ ok: false, code: 'no-key', error: 'Falta la clave de API de ' + prov.name + '. Pégala en «Ajustes de IA».' });
        return;
      }
      if (msg.action === 'models') {
        return listModels(prov, base, ks.key).then(function (models) {
          sendResponse({ ok: true, models: models, baseUrl: base });
        }, function (err) {
          sendResponse({ ok: false, error: connErrorMessage(prov, base, err), baseUrl: base });
        });
      }
      return chatCompletion(prov, base, model, msg.body, ks.key).then(function (out) { sendResponse(out); });
    });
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
    hostPermissionsGranted(common.isOriginPattern(msg.origin) ? [msg.origin] : undefined).then(function (granted) { sendResponse({ granted: granted }); });
    return true;
  }

  if (msg.type === 'va:open-grant') {
    openGrantPage(msg.origin).then(function (ok) { sendResponse({ ok: ok }); });
    return true;
  }

  if (msg.type === 'va:ai-key') {
    return handleAiKey(msg, sendResponse);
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
    openGrantPage: openGrantPage,
    providerBase: providerBase,
    toAnthropicBody: toAnthropicBody,
    adaptOpenAiBody: adaptOpenAiBody
  };
}
