// Asistente Vinted — Guardado local de anuncios (datos + fotos) en IndexedDB
// Permite exportar un anuncio para borrarlo en Vinted y volver a publicarlo más
// tarde sin descargar y subir las fotos a mano. Todo se guarda en el navegador
// (IndexedDB del origen de Vinted); no se envía nada a ningún servidor.
(function (root, factory) {
  'use strict';

  var api = factory();
  var VA = (root.VintedAssistant = root.VintedAssistant || {});
  VA.exports = api;

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DB_NAME = 'vinted-sales-assistant';
  var DB_VERSION = 1;
  var STORE = 'exports';
  var MAX_EXPORT_PHOTOS = 20;

  function clean(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  }

  // Copia plana y saneada de los datos del anuncio (sin nodos del DOM).
  function buildDataFromSnapshot(snap) {
    snap = snap || {};
    var price = snap.price || {};
    var extras = [];
    if (Array.isArray(snap.extras)) {
      snap.extras.slice(0, 6).forEach(function (ex) {
        if (!ex) return;
        var value = clean(ex.value);
        if (!value) return;
        extras.push({ label: clean(ex.label) || 'Extra', value: value });
      });
    }
    return {
      title: clean(snap.title),
      description: String(snap.description == null ? '' : snap.description),
      priceRaw: clean(price.raw),
      category: clean(snap.category),
      brand: clean(snap.brand),
      condition: clean(snap.condition),
      color: clean(snap.color),
      material: clean(snap.material),
      size: clean(snap.size),
      extras: extras,
      lang: snap.lang === 'en' ? 'en' : 'es'
    };
  }

  function formatBytes(n) {
    n = Number(n) || 0;
    if (n <= 0) return '0 B';
    var units = ['B', 'KB', 'MB', 'GB'];
    var i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    var txt = (i === 0 || n >= 10) ? String(Math.round(n)) : n.toFixed(1).replace('.', ',');
    return txt + ' ' + units[i];
  }

  function photoExtension(mime) {
    var t = String(mime || '').toLowerCase().split(';')[0].trim();
    if (t === 'image/png') return 'png';
    if (t === 'image/webp') return 'webp';
    if (t === 'image/gif') return 'gif';
    return 'jpg';
  }

  function photoName(index, mime) {
    var num = (Number(index) || 0) + 1;
    return 'foto-' + (num < 10 ? '0' + num : String(num)) + '.' + photoExtension(mime);
  }

  // Convierte un data-URI de imagen en Blob para guardarlo en IndexedDB.
  function dataUrlToBlob(dataUrl) {
    var s = String(dataUrl || '');
    var m = s.match(/^data:([^;,]*)(;base64)?,([\s\S]*)$/);
    if (!m) throw new Error('La imagen no tiene un formato data-URI válido.');
    var mime = m[1] || 'application/octet-stream';
    var raw;
    if (m[2]) raw = atob(m[3]);
    else {
      try { raw = decodeURIComponent(m[3]); } catch (e) { raw = m[3]; }
    }
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i) & 0xff;
    if (typeof Blob !== 'function') throw new Error('Blob no está disponible en este navegador.');
    return new Blob([bytes], { type: mime });
  }

  // Tamaño aproximado de un registro guardado (fotos + datos JSON).
  function recordBytes(record) {
    if (!record) return 0;
    var total = 0;
    (record.photos || []).forEach(function (p) {
      if (p && p.blob && typeof p.blob.size === 'number') total += p.blob.size;
    });
    try { total += JSON.stringify(record.data || {}).length; } catch (e) { /* ignorar */ }
    return total;
  }

  /* ------------------------------------------------------------------ */
  /* IndexedDB                                                            */
  /* ------------------------------------------------------------------ */

  var dbPromise = null;

  function openDb() {
    var idb = (typeof indexedDB !== 'undefined') ? indexedDB : null;
    if (!idb) return Promise.reject(new Error('IndexedDB no está disponible en este navegador.'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req;
      try { req = idb.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        try {
          var db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
        } catch (e) { /* ignorar */ }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('No se ha podido abrir el almacén local.')); };
      req.onblocked = function () { reject(new Error('El almacén local está bloqueado por otra pestaña.')); };
    }).catch(function (err) {
      dbPromise = null;
      throw err;
    });
    return dbPromise;
  }

  function runStore(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(STORE, mode); } catch (e) { reject(e); return; }
        var out;
        tx.oncomplete = function () { resolve(out); };
        tx.onerror = function () { reject(tx.error || new Error('Error en el almacén local.')); };
        tx.onabort = function () { reject(tx.error || new Error('Operación cancelada en el almacén local.')); };
        try {
          var req = fn(tx.objectStore(STORE));
          if (req) req.onsuccess = function () { out = req.result; };
        } catch (e) {
          try { tx.abort(); } catch (e2) { /* ignorar */ }
          reject(e);
        }
      });
    });
  }

  function listSaved() {
    return runStore('readonly', function (store) { return store.getAll(); }).then(function (items) {
      return (Array.isArray(items) ? items : []).slice().sort(function (a, b) {
        return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
      });
    });
  }

  function getSaved(id) {
    if (!id) return Promise.resolve(null);
    return runStore('readonly', function (store) { return store.get(id); }).then(function (rec) { return rec || null; });
  }

  function saveRecord(record) {
    return runStore('readwrite', function (store) { return store.put(record); }).then(function () { return record; });
  }

  function removeSaved(id) {
    return runStore('readwrite', function (store) { return store.delete(id); }).then(function () { return true; });
  }

  function clearSaved() {
    return runStore('readwrite', function (store) { return store.clear(); }).then(function () { return true; });
  }

  // Vinted (ap. 6) prohíbe borrar y republicar el mismo artículo varias veces o
  // varios artículos en bloque. Se guarda cuándo se ha cargado cada anuncio para
  // avisar antes de repetirlo; la extensión nunca lo impide ni lo automatiza.
  var RECENT_DAYS = 7;
  var RECENT_LIMIT = 3;

  function importHistory(rec) {
    return Array.isArray(rec && rec.importedAt) ? rec.importedAt.filter(function (t) { return Number(t) > 0; }) : [];
  }

  function recentImportCount(records, now) {
    var since = (now || Date.now()) - RECENT_DAYS * 86400000;
    var n = 0;
    (records || []).forEach(function (r) {
      importHistory(r).forEach(function (t) { if (t >= since) n++; });
    });
    return n;
  }

  // Devuelve los avisos (texto) que conviene mostrar antes de cargar `rec`.
  function republishWarnings(rec, records, now) {
    var out = [];
    var h = importHistory(rec);
    if (h.length) out.push('Este anuncio ya se cargó ' + (h.length === 1 ? 'una vez' : h.length + ' veces') + '. Los Términos de Vinted prohíben eliminar y volver a publicar el mismo artículo varias veces.');
    var recent = recentImportCount(records, now);
    if (recent >= RECENT_LIMIT) out.push('Has cargado ' + recent + ' anuncios en los últimos ' + RECENT_DAYS + ' días. Los Términos de Vinted prohíben republicar varios artículos en bloque.');
    return out;
  }

  function isAvailable() {
    return typeof indexedDB !== 'undefined' && typeof Blob === 'function' && typeof DataTransfer === 'function';
  }

  return {
    DB_NAME: DB_NAME,
    STORE: STORE,
    MAX_EXPORT_PHOTOS: MAX_EXPORT_PHOTOS,
    buildDataFromSnapshot: buildDataFromSnapshot,
    formatBytes: formatBytes,
    photoExtension: photoExtension,
    photoName: photoName,
    dataUrlToBlob: dataUrlToBlob,
    recordBytes: recordBytes,
    listSaved: listSaved,
    getSaved: getSaved,
    saveRecord: saveRecord,
    removeSaved: removeSaved,
    clearSaved: clearSaved,
    importHistory: importHistory,
    recentImportCount: recentImportCount,
    republishWarnings: republishWarnings,
    isAvailable: isAvailable
  };
});
