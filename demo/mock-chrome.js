// Solo para la DEMO local (demo/edit-form.html).
// Emula chrome.runtime + el service worker (background.js) usando localStorage y
// BroadcastChannel entre pestañas del mismo origen, para poder probar sin instalar
// la extensión: varias pestañas de la demo se ven entre sí en la pestaña «Anuncios».
// La extensión real NO carga este archivo.
(function () {
  'use strict';
  if (window.chrome && window.chrome.runtime && window.chrome.runtime.id) return;

  var REG_KEY = 'va-demo:openItems';
  var TAB_KEY = 'va-demo:tabId';
  var tabId;
  try {
    tabId = Number(sessionStorage.getItem(TAB_KEY));
    if (!tabId) { tabId = 100000 + Math.floor(Math.random() * 900000); sessionStorage.setItem(TAB_KEY, String(tabId)); }
  } catch (e) { tabId = 100000 + Math.floor(Math.random() * 900000); }

  var listeners = [];
  var channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('va-demo') : null;

  function read() {
    try {
      var v = JSON.parse(localStorage.getItem(REG_KEY) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function write(items) {
    try { localStorage.setItem(REG_KEY, JSON.stringify(items)); } catch (e) { /* sin almacenamiento */ }
  }
  function broadcast(items, exceptTabId) {
    if (!channel) return;
    items.forEach(function (it) {
      if (it.tabId === exceptTabId) return;
      channel.postMessage({ kind: 'items', tabId: it.tabId, msg: { type: 'va:open-items', items: items } });
    });
  }
  function deliver(msg) {
    listeners.forEach(function (fn) {
      try { fn(msg, {}, function () {}); } catch (e) { /* ignorar */ }
    });
  }
  if (channel) {
    channel.onmessage = function (ev) {
      var d = ev.data || {};
      if (d.tabId !== tabId) return;
      if (d.kind === 'items' && d.msg) deliver(d.msg);
      else if (d.kind === 'open') deliver({ type: 'va:open' });
    };
  }

  function leave(cb) {
    var items = read();
    var next = items.filter(function (it) { return it.tabId !== tabId; });
    write(next);
    broadcast(next, tabId);
    cb({ ok: true, items: next, tabId: tabId });
  }

  function hello(msg, cb) {
    if (msg.item && msg.item.active === false) return leave(cb);
    var info = msg.item || {};
    var items = read();
    var existing = items.filter(function (it) { return it.tabId === tabId; })[0] || null;
    if (existing && info.thumbnail === undefined) info = Object.assign({}, info, { thumbnail: existing.thumbnail });
    var url = String(info.url || '').slice(0, 600);
    var item = {
      tabId: tabId,
      windowId: null,
      itemKey: String(info.itemKey || '').slice(0, 200),
      url: url,
      title: String(info.title || (common.isNewItemUrl(url) ? 'Artículo nuevo' : 'Anuncio sin título')).slice(0, 120),
      thumbnail: String(info.thumbnail || '').slice(0, 65536),
      changes: Math.max(0, Math.min(99, Number(info.changes) || 0)),
      status: ['pending', 'clean', 'applied', 'error'].indexOf(info.status) !== -1 ? info.status : 'clean',
      error: String(info.error || '').slice(0, 160),
      updatedAt: Date.now(),
      registeredAt: existing && existing.registeredAt ? existing.registeredAt : Date.now()
    };
    var next = items.filter(function (it) { return it.tabId !== tabId; });
    next.push(item);
    next.sort(function (a, b) { return (a.registeredAt || 0) - (b.registeredAt || 0); });
    write(next);
    broadcast(next, tabId);
    cb({ items: next, tabId: tabId });
  }

  // --- Solo demo: puente con LM Studio (equivalente a va:llm del service worker real).
  // La demo se sirve por http://127.0.0.1, así que puede llamar a LM Studio directamente
  // si este permite CORS desde el origen de la demo.
  var common = window.VintedAssistant.common;
  // Claves de API de la demo: solo en memoria de esta página (la extensión real las guarda
  // en chrome.storage.local, dentro del service worker).
  var demoKeys = {};
  function aiKey(msg, cb) {
    var prov = common.getProvider(msg.provider);
    if (!(prov.needsKey || prov.keyOptional)) { cb({ ok: false, error: prov.name + ' no usa clave de API.' }); return; }
    var origin = common.originPattern(prov.editableUrl ? common.resolveBaseUrl(msg.baseUrl, prov.baseUrl) : prov.baseUrl);
    if (msg.action === 'set') {
      if (!/^[\x21-\x7e]{8,512}$/.test(String(msg.key || '').trim())) { cb({ ok: false, error: 'La clave no parece válida. Cópiala entera, sin espacios.' }); return; }
      demoKeys[prov.id] = { origin: origin };
      cb({ ok: true, state: 'saved' }); return;
    }
    if (msg.action === 'clear') { delete demoKeys[prov.id]; cb({ ok: true, state: 'none' }); return; }
    var e = demoKeys[prov.id];
    cb({ ok: true, state: !e ? 'none' : (e.origin === origin ? 'saved' : 'other-server') });
  }

  function llm(msg, cb) {
    var prov = common.getProvider(msg.provider);
    if (!prov.local) {
      // La demo no llama a servicios en la nube: solo enseña los avisos de clave.
      if (prov.needsKey && !demoKeys[prov.id]) { cb({ ok: false, code: 'no-key', error: 'Falta la clave de API de ' + prov.name + '. Pégala en «Ajustes de IA».' }); return; }
      cb({ ok: false, error: 'En la demo no se llama a servicios en la nube. Instala la extensión para usar ' + prov.name + '.' });
      return;
    }
    var base = common.resolveBaseUrl(msg.baseUrl);
    if (!base || !common.isLocalBaseUrl(base)) { cb({ ok: false, error: 'Solo se permite un servidor local: http://localhost o http://127.0.0.1.' }); return; }
    var fail = function (err) {
      var msg = String(err && err.message || err);
      if (/timed? ?out|abort/i.test(msg)) { cb({ ok: false, status: 0, error: 'LM Studio no ha respondido a tiempo.' }); return; }
      // En la demo la petición la hace la propia página, así que LM Studio debe permitir CORS.
      cb({ ok: false, status: 0, error: 'No se puede conectar con LM Studio en ' + base + '. Comprueba que está abierto y con Start Server pulsado en la pestaña Developer; en la demo, activa también «Enable CORS» en Developer → Server Settings.' });
    };
    if (msg.action === 'models') {
      fetch(base + '/models', { method: 'GET', credentials: 'omit' }).then(function (res) {
        return res.json().then(function (json) {
          if (!res.ok || !json || !Array.isArray(json.data)) throw new Error('LM Studio ha respondido ' + res.status + ' al listar los modelos.');
          return json.data.map(function (m) { return { id: String((m && m.id) || ''), type: '' }; }).filter(function (m) { return m.id; });
        });
      }).then(function (models) {
        return fetch(base.replace(/\/v1$/i, '') + '/api/v0/models', { method: 'GET', credentials: 'omit' })
          .then(function (r) { return r.json(); })
          .then(function (j) {
            var byId = {};
            (j.data || []).forEach(function (m) { if (m && m.id) byId[m.id] = String(m.type || ''); });
            models.forEach(function (m) { if (byId[m.id]) m.type = byId[m.id]; });
            return models;
          }).catch(function () { return models; });
      }).then(function (models) { cb({ ok: true, models: models, baseUrl: base }); }, fail);
      return;
    }
    if (msg.action === 'chat') {
      var payload = Object.assign({}, msg.body || {}, { model: String(msg.model || ''), stream: false });
      fetch(base + '/chat/completions', {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      }).then(function (res) {
        return res.text().then(function (txt) {
          var json = null;
          try { json = txt ? JSON.parse(txt) : null; } catch (e) { json = null; }
          if (!res.ok) {
            var detail = json && json.error ? (typeof json.error === 'string' ? json.error : (json.error.message || '')) : '';
            cb({ ok: false, status: res.status, error: 'LM Studio (' + res.status + ')' + (detail ? ': ' + detail : '') });
            return;
          }
          var choice = (json && json.choices && json.choices[0]) || {};
          var m = choice.message || null;
          var content = m ? m.content : '';
          if (Array.isArray(content)) content = content.map(function (p) { return typeof p === 'string' ? p : ((p && p.text) || ''); }).join('');
          content = String(content == null ? '' : content);
          if (!content.trim() && m) {
            var alt = m.reasoning_content != null ? m.reasoning_content : m.reasoning;
            if (Array.isArray(alt)) alt = alt.map(function (p) { return typeof p === 'string' ? p : ((p && p.text) || ''); }).join('');
            if (alt && String(alt).trim()) content = String(alt);
          }
          if (!content.trim()) {
            cb({ ok: false, status: res.status, error: choice.finish_reason === 'length' ? 'El modelo agotó el límite de tokens antes de responder (¿está razonando demasiado?). Prueba con otro modelo con visión o desactiva el razonamiento en LM Studio.' : 'El modelo no ha devuelto texto. Prueba con otro modelo con visión.' });
            return;
          }
          cb({ ok: true, content: content, model: (json && json.model) || payload.model });
        });
      }).catch(fail);
      return;
    }
    cb({ ok: false, error: 'Acción desconocida.' });
  }

  var runtime = {
    id: 'va-demo-mock',
    lastError: null,
    onMessage: { addListener: function (fn) { listeners.push(fn); } },
    sendMessage: function (msg, cb) {
      var reply = function (res) { setTimeout(function () { if (cb) cb(res); }, 20); };
      if (!msg || typeof msg.type !== 'string') { reply(null); return; }
      if (msg.type === 'va:hello') return hello(msg, reply);
      if (msg.type === 'va:leave') return leave(reply);
      if (msg.type === 'va:list') return reply({ items: read(), tabId: tabId });
      if (msg.type === 'va:focus') {
        // En la demo no se puede activar otra pestaña del navegador: se le pide abrir su panel.
        if (channel) channel.postMessage({ kind: 'open', tabId: msg.tabId });
        reply({ ok: true });
        return;
      }
      if (msg.type === 'va:llm') return llm(msg, reply);
      if (msg.type === 'va:ai-key') return aiKey(msg, reply);
      // En la demo no hay permisos de host que conceder (y la página no puede abrir grant.html).
      if (msg.type === 'va:permission-status') return reply({ granted: true });
      if (msg.type === 'va:open-grant') return reply({ ok: false });
      reply(null);
    }
  };

  try {
    Object.defineProperty(window, 'chrome', { value: { runtime: runtime }, configurable: true });
  } catch (e) {
    window.chrome = { runtime: runtime };
  }

  // Al cerrar o recargar la pestaña de la demo, se quita de la lista (en la extensión
  // real esto lo hace el service worker con chrome.tabs.onRemoved).
  window.addEventListener('pagehide', function () { leave(function () {}); });
})();
