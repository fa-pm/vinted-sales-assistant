// Asistente Vinted — Sidebar (Shadow DOM aislado para no heredar estilos de Vinted)
(function (root) {
  'use strict';

  var VA = (root.VintedAssistant = root.VintedAssistant || {});
  var common = VA.common;
  var getRuntime = common.getRuntime;
  var sendRuntimeMessage = common.sendRuntimeMessage;
  var clean = common.clean;
  var TITLE_MAX = VA.analyze.TITLE_MAX;
  var DESC_MAX = VA.analyze.DESC_MAX;

  var DRAFT_PREFIX = 'va:draft:';
  var AI_CONFIG_KEY = 'va:ai:config';
  var SYNC_MS = 4000;
  var DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  var PERMISSION_POLL_MS = 1000;
  var PERMISSION_POLL_MAX = 180;

  var state = {
    mounted: false, open: false, hasForm: false,
    snapshot: null, proposal: null, imageAnalysis: null, imageSeq: 0, applySeq: 0,
    tone: 'natural', lang: 'es', langTouched: false, tab: 'proposal',
    toastTimer: null,
    // Anuncios abiertos (varias pestañas de Editar) y borrador por anuncio
    itemKey: '', tabId: null, openItems: [], appliedOk: false, lastItemsJson: '',
    lastThumbSent: '', heartbeatTimer: null, persistTimer: null, syncTimer: null, urlTimer: null,
    msgBound: false,
    // IA local (LM Studio)
    aiConfig: { baseUrl: VA.ai.DEFAULT_BASE_URL, model: '' },
    aiModels: [], aiModelsLoading: false, aiLoading: false, aiError: '',
    aiResult: null, aiMeta: null, aiSettingsOpen: false, aiSeq: 0,
    aiNeedsPermission: false, aiPermTimer: null, aiPermChecks: 0
  };
  var host = null, shadow = null, els = {};

  /* ------------------------------------------------------------------ */
  /* Estilos                                                             */
  /* ------------------------------------------------------------------ */

  var CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
button, input, textarea, select { font: inherit; color: inherit; margin: 0; }
button { cursor: pointer; background: none; border: 0; padding: 0; }
img { display: block; max-width: 100%; }
:is(.tab, .btn, .chip, .mini-btn, .icon-btn, .fab, .link-btn):focus-visible { outline: 2px solid #007782; outline-offset: 2px; }

.fab { position: fixed; right: 20px; bottom: 24px; width: 52px; height: 52px; border-radius: 50%; background: linear-gradient(135deg, #007782 0%, #00a3a3 100%); color: #fff; display: none; align-items: center; justify-content: center; pointer-events: auto; box-shadow: 0 10px 26px rgba(0,119,130,.38), 0 2px 6px rgba(0,0,0,.12); transition: transform .16s ease, box-shadow .16s ease; }
:host(.va-has-form) .fab { display: flex; }
:host(.va-open) .fab { display: none; }
.fab:hover { transform: translateY(-2px) scale(1.03); }
.fab-icon { font-size: 24px; line-height: 1; }
.fab-badge { position: absolute; top: -5px; right: -5px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 999px; background: #14252b; color: #fff; font-size: 11px; font-weight: 700; line-height: 20px; text-align: center; border: 2px solid #fff; box-sizing: content-box; }
.fab-badge[hidden] { display: none; }

.panel { position: fixed; top: 0; right: 0; bottom: 0; width: 404px; max-width: 100vw; background: #fff; color: #14252b; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: 13px; line-height: 1.45; text-align: left; display: flex; flex-direction: column; pointer-events: auto; box-shadow: -14px 0 44px rgba(8,28,33,.20); transform: translateX(106%); visibility: hidden; transition: transform .22s ease, visibility 0s linear .22s; }
:host(.va-open) .panel { transform: translateX(0); visibility: visible; transition: transform .22s ease; }

.head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px; background: linear-gradient(135deg, #007782 0%, #009a9a 100%); color: #fff; flex: 0 0 auto; }
.brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.brand-logo { width: 32px; height: 32px; border-radius: 10px; background: rgba(255,255,255,.18); display: flex; align-items: center; justify-content: center; font-size: 16px; flex: 0 0 auto; }
.brand-txt { min-width: 0; }
.brand-name { font-size: 15px; font-weight: 700; letter-spacing: -.01em; line-height: 1.2; }
.brand-sub { font-size: 11.5px; opacity: .88; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.icon-btn { width: 30px; height: 30px; border-radius: 8px; color: #fff; font-size: 14px; display: flex; align-items: center; justify-content: center; flex: 0 0 auto; transition: background .15s ease; }
.icon-btn:hover { background: rgba(255,255,255,.18); }

.tabs { display: flex; gap: 2px; padding: 0 12px; border-bottom: 1px solid #e2e9ea; background: #fff; flex: 0 0 auto; }
.tab { position: relative; padding: 11px 12px 10px; font-size: 13px; font-weight: 600; color: #5f7379; border-bottom: 2px solid transparent; margin-bottom: -1px; transition: color .15s ease; }
.tab:hover { color: #14252b; }
.tab.active { color: #007782; border-bottom-color: #007782; }
.tab-count { display: inline-block; min-width: 16px; padding: 1px 5px; border-radius: 999px; background: #e6f4f5; color: #007782; font-size: 10.5px; font-weight: 700; line-height: 1.4; margin-left: 3px; vertical-align: 1px; }
.tab-count:empty { display: none; }
.tab:not(.active) .tab-count { background: #eef2f3; color: #5f7379; }

.items-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 2px 0 9px; }
.items-head h3 { margin: 0; font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: #5f7379; }
.items-head .hint { margin: 0; }
.items-note { margin: 0 0 10px; font-size: 12px; color: #5f7379; line-height: 1.45; }
.items-list { display: flex; flex-direction: column; gap: 8px; }
.item { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; background: #fff; border: 1px solid #e2e9ea; border-radius: 12px; padding: 9px 10px; transition: border-color .15s ease, box-shadow .15s ease, background .15s ease; }
button.item:hover { border-color: #007782; box-shadow: 0 4px 14px rgba(0,119,130,.12); }
.item.current { border-color: #9fd3d7; background: #f2fafa; cursor: default; }
.item-thumb { position: relative; width: 46px; height: 46px; border-radius: 9px; overflow: hidden; background: #eef2f3; border: 1px solid #e2e9ea; flex: 0 0 auto; display: flex; align-items: center; justify-content: center; color: #9fb0b4; font-size: 18px; }
.item-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.item-main { flex: 1 1 auto; min-width: 0; }
.item-title { font-size: 13px; font-weight: 700; color: #14252b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 3px; font-size: 11.5px; color: #5f7379; }
.item-dot { width: 7px; height: 7px; border-radius: 50%; background: #9fb0b4; flex: 0 0 auto; }
.item.pending .item-dot { background: #e0a100; }
.item.applied .item-dot { background: #12a150; }
.item.error .item-dot { background: #c0392b; }
.item-current-tag { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #007782; background: #dff1f2; border-radius: 999px; padding: 2px 7px; white-space: nowrap; }
.item-go { flex: 0 0 auto; font-size: 11.5px; font-weight: 700; color: #007782; white-space: nowrap; }

.content { flex: 1 1 auto; overflow-y: auto; overscroll-behavior: contain; padding: 14px 16px 18px; background: #f7fafa; }
.content::-webkit-scrollbar { width: 8px; }
.content::-webkit-scrollbar-thumb { background: #cfdbdd; border-radius: 8px; }
.pane { display: none; }
.pane.active { display: block; }

.section { background: #fff; border: 1px solid #e2e9ea; border-radius: 12px; padding: 12px 12px 13px; margin-bottom: 12px; }
.section h3 { margin: 0 0 9px; font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: #5f7379; }

.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.cell { background: #f5f8f8; border-radius: 8px; padding: 7px 9px; min-width: 0; }
.cell .k { display: block; font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .03em; color: #5f7379; margin-bottom: 1px; }
.cell .v { display: block; font-size: 13px; font-weight: 600; color: #14252b; word-break: break-word; }
.cell.missing .v { color: #98a8ac; font-weight: 500; font-style: italic; }

.thumbs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.thumb { aspect-ratio: 1 / 1; border-radius: 8px; overflow: hidden; background: #eef2f3; border: 1px solid #e2e9ea; }
.thumb img { width: 100%; height: 100%; object-fit: cover; }
.pill-row { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 6px; }
.pill { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; color: #14252b; background: #eef6f7; border: 1px solid #cfe5e7; border-radius: 999px; padding: 3px 9px; }
.nodata { font-size: 12px; color: #5f7379; font-style: italic; }

.pc-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; }
.pc { display: flex; flex-direction: column; align-items: center; gap: 2px; background: #f5f8f8; border: 1px solid #e2e9ea; border-radius: 10px; padding: 8px 6px 7px; text-align: center; }
.pc.mid { border-color: #9fd3d7; background: #eef8f8; }
.pc-label { font-size: 11px; font-weight: 600; color: #5f7379; }
.pc-val { font-size: 13.5px; font-weight: 700; color: #14252b; }
.mini-btn { margin-top: 4px; font-size: 11px; font-weight: 600; color: #007782; background: #fff; border: 1px solid #bfe0e3; border-radius: 999px; padding: 2px 10px; transition: background .15s ease, color .15s ease; }
.mini-btn:hover:not(:disabled) { background: #007782; color: #fff; }
.mini-btn:disabled { opacity: .45; cursor: default; }

.ins-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
.ins { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; color: #27383d; line-height: 1.4; }
.ins-ic { flex: 0 0 auto; width: 18px; height: 18px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 10.5px; font-weight: 700; margin-top: 0; }
.ins.ok .ins-ic { background: #e7f6ec; color: #067647; }
.ins.tip .ins-ic { background: #fff2d9; color: #b26a00; }
.ins.warn .ins-ic { background: #fdecea; color: #b42318; }
.ins.info .ins-ic { background: #eaf2ff; color: #175cd3; }

.privacy { margin: 2px 2px 0; font-size: 11px; color: #7b8d92; line-height: 1.4; }
.empty { background: #fff; border: 1px dashed #cbd8da; border-radius: 12px; padding: 22px 16px; text-align: center; color: #5f7379; font-size: 13px; }

.controls { display: flex; align-items: flex-end; gap: 8px; margin-bottom: 12px; }
.ctl { display: flex; flex-direction: column; gap: 3px; flex: 1 1 0; min-width: 0; }
.ctl > span { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #5f7379; }
.ctl select { width: 100%; background: #fff; border: 1px solid #cfdbdd; border-radius: 8px; padding: 6px 8px; font-size: 12.5px; color: #14252b; }
.link-btn { flex: 0 0 auto; font-size: 12px; font-weight: 600; color: #007782; padding: 7px 8px; border-radius: 8px; white-space: nowrap; }
.link-btn:hover { background: #e6f4f5; }

.field { background: #fff; border: 1px solid #e2e9ea; border-radius: 12px; padding: 11px 12px 12px; margin-bottom: 12px; }
.frow { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.flabel { font-size: 12.5px; font-weight: 700; color: #14252b; }
.counter { font-size: 11px; color: #7b8d92; font-variant-numeric: tabular-nums; }
.counter.over { color: #b42318; font-weight: 700; }
.hint { margin: 7px 0 0; font-size: 11.5px; color: #6b7f84; line-height: 1.4; }
.text-input { width: 100%; background: #fff; border: 1px solid #cfdbdd; border-radius: 9px; padding: 8px 10px; font-size: 13px; color: #14252b; outline: none; transition: border-color .15s ease, box-shadow .15s ease; }
.text-input:focus, .textarea:focus { border-color: #007782; box-shadow: 0 0 0 3px rgba(0,119,130,.14); }
.textarea { width: 100%; min-height: 170px; resize: vertical; background: #fff; border: 1px solid #cfdbdd; border-radius: 9px; padding: 8px 10px; font-size: 13px; line-height: 1.5; color: #14252b; outline: none; transition: border-color .15s ease, box-shadow .15s ease; }
.chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
.chip { display: inline-flex; align-items: center; font-size: 11.5px; font-weight: 600; line-height: 1; padding: 5px 9px; border-radius: 999px; border: 1px solid #cfe0e2; background: #fff; color: #3d5358; transition: background .12s ease, color .12s ease, border-color .12s ease; }
.chip:hover { border-color: #007782; color: #007782; }
.chip.on { background: #007782; border-color: #007782; color: #fff; }
.chip.on:hover { background: #00616b; color: #fff; }
.price-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.price-input { width: 118px; flex: 0 0 auto; font-weight: 700; font-variant-numeric: tabular-nums; }
.price-row .chips { margin-top: 0; flex: 1 1 auto; }
.note { margin: 8px 0 0; font-size: 12px; color: #33484d; line-height: 1.4; }

.foot { flex: 0 0 auto; border-top: 1px solid #e2e9ea; background: #fff; padding: 10px 14px 12px; }
.foot-info { font-size: 11.5px; color: #6b7f84; margin-bottom: 8px; min-height: 16px; line-height: 1.35; }
.foot-info.err { color: #b42318; font-weight: 600; }
.foot-actions { display: flex; gap: 8px; }
.btn { border-radius: 9px; padding: 9px 13px; font-size: 13px; font-weight: 700; line-height: 1.1; transition: background .15s ease, opacity .15s ease; }
.btn.ghost { background: #fff; border: 1px solid #cfdbdd; color: #33484d; flex: 0 0 auto; }
.btn.ghost:hover { background: #f1f6f6; }
.btn.primary { background: #007782; color: #fff; flex: 1 1 auto; }
.btn.primary:hover:not(:disabled) { background: #00616b; }
.btn:disabled { opacity: .5; cursor: default; }

.ai-status { display: flex; align-items: flex-start; gap: 7px; font-size: 12.5px; color: #27383d; line-height: 1.4; margin-bottom: 8px; }
.ai-dot { width: 8px; height: 8px; border-radius: 50%; background: #9fb0b4; flex: 0 0 auto; margin-top: 4px; }
.ai-dot.ok { background: #12a150; }
.ai-dot.err { background: #c0392b; }
.ai-dot.busy { background: #e0a100; animation: va-pulse 1s ease-in-out infinite; }
@keyframes va-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .3; } }
.ai-cfg { margin: 2px 0 10px; border: 1px solid #e2e9ea; border-radius: 10px; padding: 8px 10px 10px; background: #f7fafa; }
.ai-cfg summary { cursor: pointer; font-size: 12px; font-weight: 700; color: #33484d; outline: none; }
.ai-cfg[open] summary { margin-bottom: 8px; }
.ai-label { display: block; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #5f7379; margin: 8px 0 3px; }
.ai-model-row { display: flex; gap: 6px; align-items: center; }
.ai-model-row select { flex: 1 1 auto; min-width: 0; background: #fff; border: 1px solid #cfdbdd; border-radius: 9px; padding: 8px 8px; font-size: 12.5px; color: #14252b; }
.ai-model-row .mini-btn { margin-top: 0; flex: 0 0 auto; padding: 5px 10px; }
.ai-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
.ai-actions .mini-btn { margin-top: 0; }
.btn-ai { border-radius: 9px; padding: 8px 12px; font-size: 12.5px; font-weight: 700; background: #14252b; color: #fff; transition: background .15s ease, opacity .15s ease; }
.btn-ai:hover:not(:disabled) { background: #243f48; }
.btn-ai:disabled { opacity: .5; cursor: default; }
.ai-perm { border: 1px solid #f0c36b; background: #fff9ec; border-radius: 10px; padding: 10px 12px; }
.ai-perm-title { margin: 0 0 4px; font-size: 13px; font-weight: 700; color: #6b4a00; }
.ai-perm code { background: #fff; border: 1px solid #eedfb9; border-radius: 4px; padding: 0 4px; font-size: 11.5px; }
.ai-perm .ai-actions { margin-top: 8px; }
.ai-result { margin-top: 10px; border-top: 1px dashed #d7e0e2; padding-top: 10px; }
.ai-summary { margin: 0 0 8px; font-size: 13px; color: #14252b; line-height: 1.5; }
.ai-pill-row { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }
.ai-details { margin: 0 0 8px; padding-left: 18px; font-size: 12.5px; color: #27383d; line-height: 1.45; }
.ai-details li { margin-bottom: 2px; }
.toast { position: fixed; left: 50%; bottom: 26px; transform: translate(-50%, 16px); max-width: min(520px, 86vw); background: #14252b; color: #fff; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 12.5px; font-weight: 500; line-height: 1.4; padding: 10px 14px; border-radius: 10px; box-shadow: 0 10px 30px rgba(0,0,0,.25); opacity: 0; pointer-events: none; transition: opacity .18s ease, transform .18s ease; text-align: center; }
.toast.show { opacity: 1; transform: translate(-50%, 0); }
.toast.ok { background: #0b5d54; }
.toast.warn { background: #9a3412; }
.toast.info { background: #1e3a5f; }
`;

  var HTML = `
<button class="fab" id="va-fab" type="button" title="Abrir Asistente Vinted" aria-label="Abrir Asistente Vinted"><span class="fab-icon">✦</span><span class="fab-badge" id="va-fab-badge" hidden></span></button>
<aside class="panel" id="va-panel" aria-label="Asistente Vinted">
  <header class="head">
    <div class="brand">
      <span class="brand-logo">✦</span>
      <div class="brand-txt">
        <div class="brand-name">Asistente Vinted</div>
        <div class="brand-sub" id="va-sub">Leyendo formulario…</div>
      </div>
    </div>
    <button class="icon-btn" id="va-close" type="button" title="Cerrar" aria-label="Cerrar">✕</button>
  </header>
  <nav class="tabs" role="tablist">
    <button class="tab active" type="button" role="tab" data-tab="proposal" id="va-tab-proposal" aria-selected="true">Análisis y propuesta</button>
    <button class="tab" type="button" role="tab" data-tab="items" id="va-tab-items" aria-selected="false">Anuncios <span class="tab-count" id="va-items-count"></span></button>
  </nav>
  <main class="content">
    <section class="pane active" id="va-pane-proposal" role="tabpanel"></section>
    <section class="pane" id="va-pane-items" role="tabpanel"></section>
  </main>
  <footer class="foot">
    <div class="foot-info" id="va-foot-info"></div>
    <div class="foot-actions">
      <button class="btn ghost" id="va-reload" type="button" title="Volver a leer el formulario de Vinted">↻ Releer</button>
      <button class="btn primary" id="va-apply" type="button" disabled>Aplicar en Vinted</button>
    </div>
  </footer>
</aside>
<div class="toast" id="va-toast" role="status" aria-live="polite"></div>
`;

  /* ------------------------------------------------------------------ */
  /* Utilidades                                                          */
  /* ------------------------------------------------------------------ */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function hasHashtag(text, tag) {
    return new RegExp('#' + common.escapeRegExp(tag) + '(?![a-z0-9_])', 'i').test(String(text || ''));
  }

  function appendHashtag(text, tag) {
    var trimmed = String(text || '').replace(/\s+$/, '');
    if (!trimmed) return '#' + tag;
    var lines = trimmed.split('\n');
    var last = lines[lines.length - 1].trim();
    if (/^#[^\s#]+(\s+#[^\s#]+)*$/.test(last)) return trimmed + ' #' + tag;
    return trimmed + '\n\n#' + tag;
  }

  function removeHashtag(text, tag) {
    var out = String(text || '').replace(new RegExp('[ \\t]*#' + common.escapeRegExp(tag) + '(?![a-z0-9_])', 'gi'), '');
    out = out.split('\n').map(function (l) { return l.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/, ''); }).join('\n');
    return out.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '');
  }

  function showToast(msg, level, ms) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.className = 'toast show ' + (level || 'ok');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      if (els.toast) els.toast.className = 'toast ' + (level || 'ok');
    }, ms || 3400);
  }

  /* ------------------------------------------------------------------ */
  /* Varios anuncios: borrador por anuncio y lista de pestañas abiertas  */
  /* ------------------------------------------------------------------ */

  // Identificador estable del anuncio a partir de la URL de edición.
  function itemKeyFromUrl(href) {
    var url;
    try { url = new URL(href); } catch (e) { return 'url-' + clean(href).slice(0, 180); }
    var path = url.pathname.replace(/\/+$/, '');
    var m = path.match(/\/items?\/(\d+)/) || String(url.search || '').match(/[?&](?:item_id|itemId|id)=(\d+)/);
    if (m) return 'item-' + m[1];
    if (path) return 'url-' + (path + (url.search || '')).slice(0, 180);
    return 'url-' + clean(href).slice(0, 180);
  }

  function draftStoreKey(itemKey) { return DRAFT_PREFIX + itemKey; }

  function snapshotBase(s) {
    return {
      title: clean(s.title),
      description: String(s.description == null ? '' : s.description),
      priceRaw: clean(s.price && s.price.raw)
    };
  }

  function readStoredDraft(itemKey) {
    if (!itemKey) return null;
    try {
      var raw = localStorage.getItem(draftStoreKey(itemKey));
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || d.v !== 1 || !d.base) return null;
      if (typeof d.title !== 'string' || typeof d.description !== 'string' || typeof d.priceRaw !== 'string') return null;
      return d;
    } catch (e) { return null; }
  }

  function removeStoredDraft(itemKey) {
    if (!itemKey) return;
    try { localStorage.removeItem(draftStoreKey(itemKey)); } catch (e) { /* almacenamiento no disponible */ }
  }

  function sameBase(a, b) {
    if (!a || !b) return false;
    return clean(a.title) === clean(b.title) &&
      String(a.description == null ? '' : a.description) === String(b.description == null ? '' : b.description) &&
      clean(a.priceRaw) === clean(b.priceRaw);
  }

  // Guarda en localStorage la propuesta editable (título, descripción, precio,
  // tono e idioma) de ESTE anuncio, junto con los valores del formulario sobre
  // los que se hizo («base»). Al volver a abrir o recargar la pestaña se restaura
  // solo si el formulario sigue teniendo esa misma base (mismo anuncio y sin
  // cambios hechos a mano en Vinted). Lo pendiente se calcula comparando el
  // borrador con el formulario, no por el mero hecho de tener borrador.
  function persistDraft() {
    if (!state.snapshot || !state.itemKey || !shadow) return;
    if (!shadow.getElementById('va-title') || !shadow.getElementById('va-desc') || !shadow.getElementById('va-price')) return;
    var d = readDraft();
    var base = snapshotBase(state.snapshot);
    try {
      localStorage.setItem(draftStoreKey(state.itemKey), JSON.stringify({
        v: 1, base: base,
        title: d.title, description: d.description, priceRaw: d.priceRaw,
        tone: state.tone, lang: state.lang, langTouched: state.langTouched,
        ai: state.aiResult ? { result: state.aiResult, meta: state.aiMeta } : null,
        updatedAt: Date.now()
      }));
    } catch (e) { /* almacenamiento no disponible o lleno */ }
  }

  // Limpia borradores antiguos (más de 30 días) para no acumular basura local.
  function pruneDrafts() {
    try {
      var cutoff = Date.now() - DRAFT_TTL_MS;
      var remove = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(DRAFT_PREFIX) !== 0) continue;
        var d = null;
        try { d = JSON.parse(localStorage.getItem(k)); } catch (e) { d = null; }
        if (!d || !d.updatedAt || d.updatedAt < cutoff) remove.push(k);
      }
      remove.forEach(function (key) { localStorage.removeItem(key); });
    } catch (e) { /* almacenamiento no disponible */ }
  }

  function schedulePersistAndSync() {
    clearTimeout(state.persistTimer);
    state.persistTimer = setTimeout(function () {
      persistDraft();
    }, 250);
    clearTimeout(state.syncTimer);
    state.syncTimer = setTimeout(function () {
      if (state.hasForm && state.snapshot) syncOpenList();
    }, 300);
  }

  function currentStatus(c) {
    if (c.error) return { status: 'error', error: c.error };
    if (c.count > 0) return { status: 'pending', error: '' };
    return { status: state.appliedOk ? 'applied' : 'clean', error: '' };
  }

  function otherOpenItems() {
    return (state.openItems || []).filter(function (it) { return it.tabId !== state.tabId; });
  }

  // Mensaje que resume este anuncio para que otras pestañas lo vean en su lista.
  function buildSummary() {
    var s = state.snapshot;
    if (!s) return { type: 'va:list' };
    var c = computeChanges();
    var st = currentStatus(c);
    var d = readDraft();
    var title = clean(d.title || s.title || '');
    var thumb = s.images && s.images[0] ? String(s.images[0].src || '') : '';
    var item = {
      active: true,
      itemKey: state.itemKey || itemKeyFromUrl(location.href),
      url: location.href,
      title: title || 'Anuncio sin título',
      changes: c.count,
      status: st.status,
      error: st.error
    };
    // La miniatura puede ser un data-URI grande (demo): solo se envía si ha cambiado.
    if (thumb !== state.lastThumbSent) {
      item.thumbnail = thumb;
      state.lastThumbSent = thumb;
    }
    return { type: 'va:hello', item: item };
  }

  function syncOpenList(cb) {
    var msg = state.snapshot ? buildSummary() : { type: 'va:list' };
    sendRuntimeMessage(msg, function (res) {
      if (res && Array.isArray(res.items)) {
        if (res.tabId != null) state.tabId = res.tabId;
        applyOpenItems(res.items);
      }
      if (cb) cb(res);
    });
  }

  function applyOpenItems(items) {
    if (!shadow) return;
    var json = '';
    try { json = JSON.stringify(items); } catch (e) { json = String(Date.now()); }
    if (json === state.lastItemsJson) return;
    state.lastItemsJson = json;
    state.openItems = items;
    renderOpenIndicators();
    if (state.tab === 'items') renderItemsPane();
  }

  function leaveOpenList() {
    sendRuntimeMessage({ type: 'va:leave' });
    state.openItems = [];
    state.lastItemsJson = '';
    renderOpenIndicators();
    if (state.tab === 'items') renderItemsPane();
  }

  function startHeartbeat() {
    if (state.heartbeatTimer) return;
    state.heartbeatTimer = setInterval(function () {
      if (state.hasForm && state.snapshot) syncOpenList();
    }, SYNC_MS);
  }

  function bindRuntimeMessages() {
    if (state.msgBound) return;
    var rt = getRuntime();
    if (!rt || !rt.onMessage || typeof rt.onMessage.addListener !== 'function') return;
    state.msgBound = true;
    rt.onMessage.addListener(function (msg) {
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'va:open-items' && Array.isArray(msg.items)) {
        applyOpenItems(msg.items);
      } else if (msg.type === 'va:open') {
        openPanel();
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* IA local (LM Studio): configuración, análisis y resultado           */
  /* ------------------------------------------------------------------ */

  function loadAiConfig() {
    try {
      var d = JSON.parse(localStorage.getItem(AI_CONFIG_KEY) || 'null');
      if (d && typeof d === 'object') {
        if (typeof d.baseUrl === 'string' && d.baseUrl.trim()) state.aiConfig.baseUrl = d.baseUrl.trim();
        if (typeof d.model === 'string') state.aiConfig.model = d.model.trim();
      }
    } catch (e) { /* configuración por defecto */ }
  }

  function saveAiConfig() {
    try {
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({ baseUrl: state.aiConfig.baseUrl, model: state.aiConfig.model }));
    } catch (e) { /* almacenamiento no disponible */ }
  }

  function aiModelOptions() {
    var list = (state.aiModels || []).slice();
    var cur = state.aiConfig.model;
    if (cur && !list.some(function (m) { return m.id === cur; })) list.unshift({ id: cur, type: '' });
    list.sort(function (a, b) { return (a.type === 'vlm' ? 0 : 1) - (b.type === 'vlm' ? 0 : 1); });
    return list.map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (m.id === cur ? ' selected' : '') + '>' +
        esc(m.id) + (m.type === 'vlm' ? ' · visión' : '') + '</option>';
    }).join('');
  }

  // Si LM Studio responde con un error de red, se explica cómo arrancarlo.
  // Los mensajes concretos del service worker (con URL, tiempo de espera, demo/CORS…) se respetan.
  function aiErrorMessage(res) {
    if (!res) return 'No hay respuesta de la extensión (service worker). Recarga la extensión en chrome://extensions.';
    var e = String(res.error || '');
    if (/failed to fetch|networkerror|load failed|ERR_/i.test(e)) {
      return 'No se puede conectar con LM Studio. Comprueba que está abierto y que has pulsado Start Server (pestaña Developer).';
    }
    return e || 'LM Studio no ha respondido.';
  }

  /* --- Permisos de host retenidos por Chrome ------------------------- */
  // Al añadir permisos nuevos a una extensión ya cargada, Chrome los "retiene"
  // (CORS bloquea localhost) hasta que el usuario los concede con
  // chrome.permissions.request desde la página grant.html de la extensión.

  function stopAiPermissionWatch() {
    clearTimeout(state.aiPermTimer);
    state.aiPermTimer = null;
  }

  function enterAiNeedsPermission() {
    stopAiPermissionWatch();
    state.aiNeedsPermission = true;
    state.aiModelsLoading = false;
    state.aiLoading = false;
    state.aiError = '';
    renderAnalysisPane();
    showToast('Chrome ha retenido el permiso de conexión: pulsa «Conceder permiso»', 'warn', 5200);
  }

  function aiPermissionGranted() {
    stopAiPermissionWatch();
    if (!state.aiNeedsPermission) return;
    state.aiNeedsPermission = false;
    state.aiPermChecks = 0;
    renderAnalysisPane();
    showToast('Permiso concedido · conectando con LM Studio…', 'ok');
    detectAiModels();
  }

  function checkAiPermission(silent) {
    if (!getRuntime()) {
      if (!silent) showToast('La IA local solo funciona con la extensión cargada en Chrome.', 'warn');
      return;
    }
    sendRuntimeMessage({ type: 'va:permission-status' }, function (res) {
      if (res && res.granted === true) { aiPermissionGranted(); return; }
      if (!silent) showToast('El permiso aún no está concedido. Pulsa «Conceder permiso…» y elige «Permitir» en el aviso de Chrome.', 'warn', 5200);
    });
  }

  function watchAiPermission() {
    stopAiPermissionWatch();
    state.aiPermChecks = 0;
    function tick() {
      if (!state.aiNeedsPermission || !state.open) { stopAiPermissionWatch(); return; }
      if (++state.aiPermChecks > PERMISSION_POLL_MAX) { stopAiPermissionWatch(); return; }
      sendRuntimeMessage({ type: 'va:permission-status' }, function (res) {
        if (!state.aiNeedsPermission) return;
        if (res && res.granted === true) { aiPermissionGranted(); return; }
        state.aiPermTimer = setTimeout(tick, PERMISSION_POLL_MS);
      });
    }
    state.aiPermTimer = setTimeout(tick, 700);
  }

  function requestAiPermission() {
    if (!getRuntime()) {
      showToast('La IA local solo funciona con la extensión cargada en Chrome.', 'warn');
      return;
    }
    sendRuntimeMessage({ type: 'va:open-grant' }, function (res) {
      if (res && res.ok) {
        showToast('Se ha abierto una pestaña para conceder el permiso', 'info', 4200);
        watchAiPermission();
      } else {
        showToast('No se ha podido abrir la página de permisos. Revisa «Acceso a sitios» en chrome://extensions.', 'warn', 5600);
      }
    });
  }

  function detectAiModels() {
    if (state.aiModelsLoading) return;
    if (!getRuntime()) {
      state.aiError = 'La IA local solo funciona con la extensión cargada en Chrome.';
      renderAnalysisPane();
      return;
    }
    var rawUrl = state.aiConfig.baseUrl;
    var base = VA.ai.resolveBaseUrl(rawUrl);
    if (!base || !VA.ai.isLocalBaseUrl(base)) {
      state.aiError = 'El servidor debe ser local: http://localhost o http://127.0.0.1 (p. ej. http://127.0.0.1:1234/v1).';
      state.aiSettingsOpen = true;
      renderAnalysisPane();
      return;
    }
    state.aiConfig.baseUrl = base;
    saveAiConfig();
    state.aiModelsLoading = true;
    state.aiError = '';
    state.aiNeedsPermission = false;
    renderAnalysisPane();

    sendRuntimeMessage({ type: 'va:llm', action: 'models', baseUrl: base }, function (res) {
      if (!res || !res.ok) {
        state.aiModelsLoading = false;
        if (res && res.code === 'needs-permission') { enterAiNeedsPermission(); return; }
        var raw = String((res && res.error) || '');
        var maybeNetwork = !res || /failed to fetch|networkerror|load failed|ERR_|no se puede conectar|no ha respondido|timeout/i.test(raw);
        if (maybeNetwork) {
          // Un "fallo de red" puede ser en realidad un permiso de host retenido (bloqueo CORS).
          sendRuntimeMessage({ type: 'va:permission-status' }, function (ps) {
            if (ps && ps.granted === false) { enterAiNeedsPermission(); return; }
            state.aiError = aiErrorMessage(res);
            renderAnalysisPane();
            showToast('No se ha podido conectar con LM Studio', 'warn');
          });
          return;
        }
        state.aiError = aiErrorMessage(res);
        renderAnalysisPane();
        showToast('No se ha podido conectar con LM Studio', 'warn');
        return;
      }
      state.aiModelsLoading = false;
      var all = Array.isArray(res.models) ? res.models : [];
      // Los modelos de embeddings no sirven para analizar fotos: no se ofrecen.
      state.aiModels = all.filter(function (m) { return m && m.id && !/embed/i.test(m.id); });
      state.aiError = '';
      if (!state.aiModels.length) {
        state.aiError = 'LM Studio está conectado, pero no hay modelos de chat/visión disponibles. Descarga y carga uno con visión (tipo VLM).';
        renderAnalysisPane();
        showToast('LM Studio conectado, sin modelos con visión', 'warn');
        return;
      }
      var known = state.aiModels.some(function (m) { return m.id === state.aiConfig.model; });
      if (!known) {
        var vision = state.aiModels.filter(function (m) { return m.type === 'vlm'; });
        state.aiConfig.model = (vision[0] || state.aiModels[0]).id;
        saveAiConfig();
      }
      renderAnalysisPane();
      var hasVision = state.aiModels.some(function (m) { return m.type === 'vlm'; });
      showToast(state.aiModels.length + ' modelo(s) detectado(s)' + (hasVision ? ' · con visión disponible' : ' · no se ha detectado ninguno de visión'), hasVision ? 'ok' : 'warn');
    });
  }

  // Genera la propuesta incluyendo, si existe, el resultado del análisis de
  // fotos con IA local (completa huecos, añade detalles, resumen y hashtags).
  function buildProposal(snap) {
    return VA.analyze.generate(snap, { lang: state.lang, tone: state.tone, ai: state.aiResult });
  }

  // Re-renderiza la propuesta con state.proposal actualizado. Si keepPrice es
  // true conserva lo que el usuario haya escrito en el campo Precio (la IA no
  // propone precios: eso sigue saliendo de las estrategias de Vinted).
  function renderProposalFromState(keepPrice) {
    if (!state.snapshot || !shadow) return;
    var prevPrice = null;
    if (keepPrice) {
      var oldPrice = shadow.getElementById('va-price');
      if (oldPrice) prevPrice = oldPrice.value;
    }
    renderProposalPane();
    if (prevPrice !== null) {
      var pr = shadow.getElementById('va-price');
      if (pr) pr.value = prevPrice;
      refreshDraftUI();
    }
  }

  function runAiAnalysis() {
    if (state.aiLoading || !state.snapshot) return;
    var base = VA.ai.resolveBaseUrl(state.aiConfig.baseUrl);
    if (!base || !VA.ai.isLocalBaseUrl(base)) {
      state.aiError = 'El servidor debe ser local: http://localhost o http://127.0.0.1 (p. ej. http://127.0.0.1:1234/v1).';
      state.aiSettingsOpen = true;
      renderAnalysisPane();
      return;
    }
    state.aiConfig.baseUrl = base;
    saveAiConfig();
    if (!state.aiConfig.model) {
      state.aiError = 'Elige un modelo con visión en «Configurar LM Studio» (pulsa «Detectar»).';
      state.aiSettingsOpen = true;
      renderAnalysisPane();
      return;
    }
    if (!getRuntime()) {
      state.aiError = 'La IA local solo funciona con la extensión cargada en Chrome.';
      renderAnalysisPane();
      return;
    }
    if (!(state.snapshot.images || []).length) {
      state.aiError = 'No hay fotos en el formulario que analizar.';
      renderAnalysisPane();
      return;
    }

    state.aiLoading = true;
    state.aiError = '';
    var seq = ++state.aiSeq;
    var itemKey = state.itemKey;
    renderAnalysisPane();

    VA.ai.analyze({
      baseUrl: base,
      model: state.aiConfig.model,
      snapshot: state.snapshot,
      images: state.snapshot.images,
      lang: state.lang
    }).then(function (out) {
      if (seq !== state.aiSeq || itemKey !== state.itemKey) return;
      state.aiLoading = false;
      state.aiError = '';
      state.aiResult = out.result;
      state.aiMeta = out.meta;
      state.appliedOk = false;
      // La propuesta (título, descripción y hashtags) se actualiza con el análisis.
      state.proposal = buildProposal(state.snapshot);
      renderProposalFromState(true);
      renderSub();
      persistDraft();
      syncOpenList();
      showToast('Análisis completado · propuesta actualizada con la IA', 'ok', 4200);
    }, function (err) {
      if (seq !== state.aiSeq || itemKey !== state.itemKey) return;
      state.aiLoading = false;
      if (err && err.code === 'needs-permission') { enterAiNeedsPermission(); return; }
      state.aiError = aiErrorMessage({ error: String(err && err.message || err) });
      renderAnalysisPane();
      showToast('La IA local no ha podido analizar las fotos', 'warn', 5000);
    });
  }

  function clearAiResult() {
    state.aiSeq++;
    state.aiLoading = false;
    state.aiResult = null;
    state.aiMeta = null;
    state.aiError = '';
    state.appliedOk = false;
    // Sin resultado de IA la propuesta vuelve a generarse solo con los datos del formulario.
    if (state.snapshot) {
      state.proposal = buildProposal(state.snapshot);
      renderProposalFromState(true);
      renderSub();
      persistDraft();
      syncOpenList();
      if (state.open) renderItemsPane();
    }
  }

  function insertAiIntoDescription() {
    if (!state.aiResult || !state.aiResult.resumen) return;
    var d = shadow && shadow.getElementById('va-desc');
    if (!d) return;
    var out = VA.ai.insertIntoDescription(d.value, state.aiResult.resumen);
    if (!out.changed) {
      showToast('Ese resumen ya está en la descripción', 'info');
      return;
    }
    d.value = out.text;
    state.appliedOk = false;
    refreshDraftUI();
    showToast('Resumen de la IA añadido a la descripción. Revísalo antes de aplicar.', 'ok', 4200);
  }

  function aiResultHtml() {
    var r = state.aiResult;
    if (!r) return '';
    var meta = state.aiMeta || {};
    var rows = [];
    if (r.tipo) rows.push(['Tipo', r.tipo]);
    if (r.color) rows.push(['Color', r.color]);
    if (r.material) rows.push(['Material', r.material]);
    if (r.estado) rows.push(['Estado', r.estado]);
    if (r.confianza) rows.push(['Confianza', r.confianza]);
    var pills = rows.map(function (it) {
      return '<span class="pill"><b>' + esc(it[0]) + ':</b> ' + esc(it[1]) + '</span>';
    }).join('');
    var html = '<div class="ai-result">';
    if (r.resumen) html += '<p class="ai-summary">' + esc(r.resumen) + '</p>';
    if (pills) html += '<div class="ai-pill-row">' + pills + '</div>';
    if (r.detalles && r.detalles.length) {
      html += '<ul class="ai-details">' + r.detalles.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>';
    }
    if (r.palabras_clave && r.palabras_clave.length) {
      html += '<div class="chips">' + r.palabras_clave.map(function (t) { return '<span class="pill">#' + esc(t) + '</span>'; }).join('') + '</div>';
    }
    var info = 'Generado por tu modelo local' + (meta.model ? ' (' + esc(meta.model) + ')' : '') + ' a partir de ' + (meta.imageCount || 0) + ' foto(s).';
    if (meta.imageErrors && meta.imageErrors.length) info += ' ' + meta.imageErrors.length + ' foto(s) no se han podido leer.';
    if (r.resumen) {
      html += '<div class="ai-actions"><button class="mini-btn" type="button" data-action="ai-insert-desc">Añadir resumen a la descripción</button></div>';
    }
    html += '<p class="hint">' + info + ' Se ha incorporado a la propuesta (descripción y hashtags). Comprueba que coincide con el artículo antes de aplicar: nada se escribe en Vinted hasta que pulses «Aplicar».</p></div>';
    return html;
  }

  function aiPermissionHtml() {
    return '<div class="ai-perm">' +
      '<p class="ai-perm-title">Chrome ha retenido el permiso de conexión</p>' +
      '<p class="hint">Al añadirse la IA local, la extensión necesita permiso para hablar con LM Studio en tu ordenador (<code>http://127.0.0.1</code> / <code>http://localhost</code>) y para leer las fotos del anuncio desde el CDN de Vinted. Mientras no lo concedas, Chrome bloquea la conexión.</p>' +
      '<div class="ai-actions">' +
        '<button class="btn-ai" type="button" data-action="ai-grant">Conceder permiso…</button>' +
        '<button class="link-btn" type="button" data-action="ai-perm-check">Ya lo he concedido · comprobar</button>' +
      '</div>' +
      '<p class="hint">Se abre una pestaña de la extensión con un botón: al pulsarlo, Chrome muestra el aviso y eliges <b>Permitir</b>. Después vuelve a Vinted: la conexión se reintenta sola.</p>' +
    '</div>';
  }

  function aiSectionHtml() {
    var s = state.snapshot;
    if (!s) return '';
    if (state.aiNeedsPermission) return aiPermissionHtml();
    var cfg = state.aiConfig;
    var nImgs = (s.images || []).length;
    var statusCls = 'ai-dot';
    var statusTxt;
    if (state.aiLoading) {
      statusCls += ' busy';
      statusTxt = 'Analizando ' + Math.min(nImgs, VA.ai.MAX_IMAGES) + ' de ' + nImgs + ' foto(s) con «' + (cfg.model || 'modelo local') + '»… puede tardar unos segundos.';
    } else if (state.aiError) {
      statusCls += ' err';
      statusTxt = state.aiError;
    } else if (state.aiResult) {
      statusCls += ' ok';
      statusTxt = 'Análisis listo · ' + ((state.aiMeta && state.aiMeta.model) || cfg.model || 'modelo local');
    } else {
      statusTxt = cfg.model
        ? 'Modelo seleccionado: ' + cfg.model + '. Pulsa «Analizar fotos con IA».'
        : 'Configura LM Studio (servidor y modelo con visión) para analizar las fotos.';
    }

    var busy = state.aiLoading || state.aiModelsLoading;
    var analyzeDisabled = busy || !nImgs;
    var html = '<div class="ai-status"><span class="' + statusCls + '"></span><span>' + esc(statusTxt) + '</span></div>';

    html += '<details class="ai-cfg" id="va-ai-cfg"' + (state.aiSettingsOpen ? ' open' : '') + '>' +
      '<summary>Configurar LM Studio</summary>' +
      '<label class="ai-label" for="va-ai-url">Servidor local</label>' +
      '<input class="text-input" id="va-ai-url" type="url" autocomplete="off" spellcheck="false" placeholder="' + esc(VA.ai.DEFAULT_BASE_URL) + '" value="' + esc(cfg.baseUrl) + '">' +
      '<label class="ai-label" for="va-ai-model">Modelo con visión</label>' +
      '<div class="ai-model-row">' +
        '<select id="va-ai-model" aria-label="Modelo de LM Studio">' + (aiModelOptions() || '<option value="">— Pulsa «Detectar» —</option>') + '</select>' +
        '<button class="mini-btn" type="button" data-action="ai-models"' + (busy ? ' disabled' : '') + '>' + (state.aiModelsLoading ? 'Buscando…' : '↻ Detectar') + '</button>' +
      '</div>' +
      '<p class="hint">En LM Studio abre la pestaña <b>Developer</b>, pulsa <b>Start Server</b> (por defecto <code>http://127.0.0.1:1234/v1</code>) y ten cargado un modelo con visión (tipo <b>VLM</b>). Solo se permite localhost / 127.0.0.1: las fotos no salen de tu ordenador.</p>' +
    '</details>';

    html += '<div class="ai-actions">' +
      '<button class="btn-ai" type="button" data-action="ai-analyze"' + (analyzeDisabled ? ' disabled' : '') + '>' + (state.aiLoading ? 'Analizando…' : '✦ Analizar fotos con IA') + '</button>' +
      (state.aiResult && !state.aiLoading ? '<button class="link-btn" type="button" data-action="ai-clear">Quitar resultado</button>' : '') +
    '</div>';
    if (!nImgs) html += '<p class="hint">No hay fotos en el formulario que analizar.</p>';
    else html += '<p class="hint">Se envían hasta ' + VA.ai.MAX_IMAGES + ' fotos reducidas a ' + VA.ai.MAX_SIDE + ' px al modelo que tengas cargado en LM Studio. El resultado es orientativo: comprueba que coincide con el artículo.</p>';

    html += aiResultHtml();
    return html;
  }

  /* ------------------------------------------------------------------ */
  /* Montaje                                                             */
  /* ------------------------------------------------------------------ */

  function mount() {
    if (state.mounted) return;
    host = document.createElement('div');
    host.id = 'vinted-sales-assistant-host';
    host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483646; pointer-events: none;';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<style>' + CSS + '</style>' + HTML;
    (document.body || document.documentElement).appendChild(host);

    els.fab = shadow.getElementById('va-fab');
    els.fabBadge = shadow.getElementById('va-fab-badge');
    els.close = shadow.getElementById('va-close');
    els.sub = shadow.getElementById('va-sub');
    els.tabs = shadow.querySelectorAll('.tab');
    els.itemsCount = shadow.getElementById('va-items-count');
    els.paneProposal = shadow.getElementById('va-pane-proposal');
    els.paneItems = shadow.getElementById('va-pane-items');
    els.footInfo = shadow.getElementById('va-foot-info');
    els.reload = shadow.getElementById('va-reload');
    els.applyBtn = shadow.getElementById('va-apply');
    els.toast = shadow.getElementById('va-toast');
    els.content = shadow.querySelector('.content');

    els.fab.addEventListener('click', openPanel);
    els.close.addEventListener('click', closePanel);
    els.reload.addEventListener('click', function () {
      loadFromForm({ fresh: true });
      showToast('Formulario releído y propuesta regenerada', 'ok');
    });
    els.applyBtn.addEventListener('click', onApply);

    for (var i = 0; i < els.tabs.length; i++) {
      els.tabs[i].addEventListener('click', function () {
        setTab(this.getAttribute('data-tab'));
      });
    }

    els.paneProposal.addEventListener('input', onDraftEvent);
    els.paneProposal.addEventListener('input', onAiFieldInput);
    els.paneProposal.addEventListener('change', onProposalChange);
    els.paneProposal.addEventListener('change', onAiFieldChange);
    els.paneProposal.addEventListener('click', onProposalClick);
    els.paneProposal.addEventListener('toggle', onAiToggle, true);
    els.paneItems.addEventListener('click', onItemsClick);
    shadow.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && state.open) closePanel();
    });

    state.mounted = true;
    pruneDrafts();
    loadAiConfig();
    bindRuntimeMessages();
    startHeartbeat();
    // Al volver a esta pestaña (Chrome puede ralentizar los timers en segundo plano),
    // se refresca la lista de anuncios abiertos al momento.
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.hasForm && state.snapshot) syncOpenList();
    });
    window.addEventListener('focus', function () {
      if (state.hasForm && state.snapshot) syncOpenList();
      // Al volver de la pestaña de permisos, se comprueba si ya se han concedido.
      if (state.aiNeedsPermission && state.open) checkAiPermission(true);
    });
    renderAll();
  }

  function ensureMounted() {
    if (!state.mounted) { mount(); return; }
    if (host && !host.isConnected) {
      (document.body || document.documentElement).appendChild(host);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Carga y render                                                      */
  /* ------------------------------------------------------------------ */

  function loadFromForm(opts) {
    opts = opts || {};
    // Antes de releer o cambiar de anuncio, guarda lo escrito en este anuncio.
    if (state.snapshot && state.itemKey) persistDraft();
    clearTimeout(state.persistTimer);
    clearTimeout(state.syncTimer);

    var snap = VA.extract.readForm();
    state.imageSeq++;

    // Al pulsar «Releer» se descarta el borrador guardado y se regenera desde cero.
    if (opts.fresh && state.itemKey) removeStoredDraft(state.itemKey);

    // Un análisis de IA en curso deja de ser válido al releer o cambiar de anuncio.
    resetAiRun();

    if (!snap) {
      state.snapshot = null;
      state.proposal = null;
      state.imageAnalysis = null;
      state.itemKey = '';
      renderAll();
      return;
    }

    var newKey = itemKeyFromUrl(location.href);
    if (newKey !== state.itemKey) state.lastThumbSent = '';
    state.itemKey = newKey;
    state.appliedOk = false;
    state.snapshot = snap;
    state.imageAnalysis = null;

    // ¿Hay un borrador guardado de ESTE mismo anuncio (mismo formulario de base)?
    var stored = opts.fresh ? null : readStoredDraft(newKey);
    var restore = stored && sameBase(stored.base, snapshotBase(snap)) ? stored : null;
    if (restore) {
      var rlang = restore.lang === 'en' ? 'en' : 'es';
      if (VA.analyze.TONES[rlang] && VA.analyze.TONES[rlang][restore.tone]) {
        state.tone = restore.tone;
        state.lang = rlang;
        state.langTouched = !!restore.langTouched;
      }
    } else if (!state.langTouched) {
      state.lang = snap.lang === 'en' ? 'en' : 'es';
    }
    if (restore && restore.ai && restore.ai.result) {
      state.aiResult = restore.ai.result;
      state.aiMeta = restore.ai.meta || null;
    }

    state.proposal = buildProposal(snap);
    renderAll();

    // Restaura en los campos editables el borrador guardado (si lo había).
    if (restore && shadow) {
      var tEl = shadow.getElementById('va-title');
      var dEl = shadow.getElementById('va-desc');
      var pEl = shadow.getElementById('va-price');
      if (tEl) tEl.value = restore.title;
      if (dEl) dEl.value = restore.description;
      if (pEl) pEl.value = restore.priceRaw;
      refreshDraftUI();
      renderSub();
    }
    persistDraft();
    syncOpenList();

    var seq = state.imageSeq;
    if (snap.images && snap.images.length) {
      VA.extract.analyzeImages(snap.images).then(function (ia) {
        if (seq !== state.imageSeq || !state.snapshot) return;
        state.imageAnalysis = ia;
        if (state.open) renderAnalysisPane();
      }).catch(function () { /* el análisis de color es opcional */ });
    }
  }

  function renderAll() {
    renderSub();
    renderAnalysisPane();
    renderProposalPane();
    renderItemsPane();
    setTab(state.tab, true);
    updateFooter();
  }

  function renderSub() {
    if (!els.sub) return;
    if (!state.snapshot) {
      els.sub.textContent = state.hasForm ? 'Leyendo formulario…' : 'Abre la edición de un artículo';
      return;
    }
    var t = state.snapshot.title ? ' · ' + state.snapshot.title : '';
    if (t.length > 34) t = t.slice(0, 33) + '…';
    els.sub.textContent = 'Formulario leído' + t;
  }

  function setTab(tab, silent) {
    state.tab = tab === 'items' ? 'items' : 'proposal';
    if (!shadow) return;
    for (var i = 0; i < els.tabs.length; i++) {
      var on = els.tabs[i].getAttribute('data-tab') === state.tab;
      els.tabs[i].classList.toggle('active', on);
      els.tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    els.paneProposal.classList.toggle('active', state.tab === 'proposal');
    els.paneItems.classList.toggle('active', state.tab === 'items');
    if (!silent && els.content) els.content.scrollTop = 0;
    if (state.tab === 'items' && !silent) syncOpenList();
  }

  /* ------------------------------------------------------------------ */
  /* Pestaña «Anuncios»: otras pestañas de Editar abiertas              */
  /* ------------------------------------------------------------------ */

  function statusText(status, changes, error) {
    if (status === 'error') return error || 'Revisa la propuesta';
    if (status === 'pending') return changes === 1 ? '1 cambio pendiente' : changes + ' cambios pendientes';
    if (status === 'applied') return 'Aplicado en el formulario · falta guardar en Vinted';
    return error || 'Sin cambios pendientes';
  }

  function thumbHtml(src) {
    return '<div class="item-thumb"><span aria-hidden="true">✦</span>' +
      (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
      '</div>';
  }

  function currentItemEntry() {
    if (!state.snapshot) return null;
    var c = computeChanges();
    var st = currentStatus(c);
    var d = readDraft();
    var title = clean(d.title || state.snapshot.title || '') || 'Anuncio sin título';
    var thumb = state.snapshot.images && state.snapshot.images[0] ? state.snapshot.images[0].src : '';
    return {
      tabId: state.tabId,
      itemKey: state.itemKey,
      title: title,
      thumbnail: thumb,
      changes: c.count,
      status: st.status,
      error: st.error
    };
  }

  function renderItemsPane() {
    var pane = els.paneItems;
    if (!pane) return;
    var supported = !!getRuntime();
    var me = currentItemEntry();
    var others = otherOpenItems();
    var total = others.length + (me ? 1 : 0);

    var html = '<div class="items-head"><h3>Anuncios abiertos (' + total + ')</h3>' +
      (supported ? '<button class="link-btn" type="button" data-action="refresh-items" title="Actualizar la lista">↻ Actualizar</button>' : '') +
      '</div>';

    if (!supported) {
      html += '<div class="empty">La lista de anuncios abiertos funciona cuando la extensión está cargada en Chrome. En esta demo local solo se muestra el anuncio actual.</div>';
    }

    if (me) {
      html += '<div class="items-list">' +
        '<div class="item current ' + esc(me.status) + '">' +
          thumbHtml(me.thumbnail) +
          '<div class="item-main">' +
            '<div class="item-title">' + esc(me.title) + '</div>' +
            '<div class="item-meta"><span class="item-dot"></span>' + esc(statusText(me.status, me.changes, me.error)) + '</div>' +
          '</div>' +
          '<span class="item-current-tag">Este anuncio</span>' +
        '</div>';
    }

    if (others.length) {
      if (!me) html += '<div class="items-list">';
      others.forEach(function (it) {
        html += '<button class="item ' + esc(it.status || 'clean') + '" type="button" data-focus-tab="' + esc(String(it.tabId)) + '"' +
          (it.windowId != null ? ' data-focus-window="' + esc(String(it.windowId)) + '"' : '') +
          ' title="Ir a este anuncio y abrir su panel">' +
          thumbHtml(it.thumbnail) +
          '<div class="item-main">' +
            '<div class="item-title">' + esc(it.title || 'Anuncio sin título') + '</div>' +
            '<div class="item-meta"><span class="item-dot"></span>' + esc(statusText(it.status, it.changes, it.error)) + '</div>' +
          '</div>' +
          '<span class="item-go">Abrir →</span>' +
        '</button>';
      });
      html += '</div>';
    } else if (supported) {
      html += '<p class="items-note" style="margin-top:10px">' +
        (me ? 'No hay otros anuncios abiertos. Abre la edición de otro artículo en otra pestaña y aparecerá aquí para saltar a él con un clic.'
            : 'Abre la edición de un artículo en otra pestaña y aparecerá aquí.') +
        '</p>';
    }

    html += '<p class="privacy" style="margin-top:12px">Cada pestaña guarda su propia propuesta en este navegador. La lista de pestañas abiertas vive solo en memoria local: no se envía nada a ningún servidor.</p>';

    pane.innerHTML = html;

    // Miniaturas rotas (p. ej. imagen caducada): se oculta la imagen y queda el marcador ✦.
    var imgs = pane.querySelectorAll('.item-thumb img');
    for (var i = 0; i < imgs.length; i++) {
      imgs[i].addEventListener('error', function () { if (this.parentNode) this.parentNode.removeChild(this); });
    }
  }

  function renderOpenIndicators() {
    var n = otherOpenItems().length;
    if (els.fabBadge) {
      els.fabBadge.textContent = n > 0 ? String(n) : '';
      els.fabBadge.hidden = n <= 0;
    }
    if (els.itemsCount) els.itemsCount.textContent = n > 0 ? String(n) : '';
    if (els.fab) els.fab.title = n > 0 ? 'Abrir Asistente Vinted (' + n + (n === 1 ? ' anuncio más abierto)' : ' anuncios más abiertos)') : 'Abrir Asistente Vinted';
  }

  function onItemsClick(ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
    if (!btn) return;
    if (btn.getAttribute('data-action') === 'refresh-items') {
      syncOpenList();
      return;
    }
    var tabAttr = btn.getAttribute('data-focus-tab');
    if (tabAttr == null) return;
    var tabId = Number(tabAttr);
    var winAttr = btn.getAttribute('data-focus-window');
    var windowId = winAttr != null && winAttr !== '' ? Number(winAttr) : null;
    if (!isFinite(tabId)) return;
    sendRuntimeMessage({ type: 'va:focus', tabId: tabId, windowId: windowId }, function (res) {
      if (!res || !res.ok) {
        showToast('Ese anuncio ya no está abierto. Se actualiza la lista.', 'warn');
        syncOpenList();
      }
    });
  }

  // Contenido de análisis dentro de la página única «Análisis y propuesta»
  // (datos leídos, fotos, IA local, recomendación de precio y sugerencias).
  // Se renderiza en su propio contenedor para actualizarlo sin perder lo que
  // el usuario esté escribiendo en los campos de la propuesta.
  function renderAnalysisPane() {
    var pane = shadow && shadow.getElementById('va-analysis-wrap');
    var s = state.snapshot, p = state.proposal, ia = state.imageAnalysis;
    if (!pane) return;
    if (!s) {
      pane.innerHTML = '';
      return;
    }

    var matDisplay = s.material ? s.material : (p && p.context.materialSource === 'text' ? p.context.materialDisplay + ' (en la descripción)' : '');
    var colorDisplay = s.color ? s.color : (p ? p.context.colorDisplay : '');
    var fields = [
      ['Categoría', s.category],
      ['Marca', s.brand],
      ['Talla', s.size ? (s.size + (s.sizeSource === 'text' ? ' (en el texto)' : '')) : ''],
      ['Estado', s.condition],
      ['Color', colorDisplay],
      ['Material', matDisplay],
      ['Precio', s.price.raw]
    ];
    var grid = fields.map(function (f) {
      return '<div class="cell' + (f[1] ? '' : ' missing') + '"><span class="k">' + esc(f[0]) + '</span><span class="v">' + (f[1] ? esc(f[1]) : 'Sin indicar') + '</span></div>';
    }).join('');

    var imgs = s.images || [];
    var imgHtml;
    if (imgs.length) {
      imgHtml = '<div class="thumbs">' + imgs.slice(0, 8).map(function (im, i) {
        var alt = im.alt || ('Foto ' + (i + 1));
        return '<div class="thumb"><img src="' + esc(im.src) + '" alt="' + esc(alt) + '" loading="lazy" referrerpolicy="no-referrer"></div>';
      }).join('') + '</div>' + (imgs.length > 8 ? '<p class="hint">+' + (imgs.length - 8) + ' fotos más</p>' : '');
    } else {
      imgHtml = '<div class="nodata">No se han detectado fotos en el formulario.</div>';
    }
    var iaHtml = '';
    if (ia && ia.colorDetected) {
      iaHtml = '<div class="pill-row"><span class="pill">Color dominante en la foto: <b>' + esc(ia.colorDetected) + '</b> (aprox.)</span></div>';
    }

    var st = s.priceStrategies, stHtml = '';
    if (st) {
      var cards = ['min', 'mid', 'max'].filter(function (k) { return st[k]; }).map(function (k) {
        var it = st[k];
        var val = it.value != null ? VA.extract.formatPriceLike(it.value, s.price.raw) : '';
        return '<div class="pc' + (k === 'mid' ? ' mid' : '') + '"><span class="pc-label">' + esc(it.label || k) + '</span><span class="pc-val">' + (val ? esc(val) : '—') + '</span>' +
          '<button class="mini-btn" type="button" data-use-price="' + (it.value != null ? esc(String(it.value)) : '') + '"' + (it.value == null ? ' disabled' : '') + '>Usar</button></div>';
      }).join('');
      stHtml = '<div class="section"><h3>Recomendación de precio de Vinted</h3><div class="pc-row">' + cards + '</div></div>';
    }

    var insights = VA.analyze.buildInsights(s, p, ia, state.aiResult);
    var insHtml = insights.map(function (it) {
      var glyph = it.level === 'ok' ? '✓' : it.level === 'warn' ? '!' : it.level === 'tip' ? '✦' : 'i';
      return '<li class="ins ' + esc(it.level) + '"><span class="ins-ic">' + glyph + '</span><span>' + esc(it.text) + '</span></li>';
    }).join('');

    pane.innerHTML =
      '<div class="section" id="va-ai-section"><h3>Análisis con IA local (LM Studio)</h3>' + aiSectionHtml() + '</div>' +
      '<div class="section"><h3>Datos leídos del formulario</h3><div class="grid">' + grid + '</div></div>' +
      '<div class="section"><h3>Fotos (' + imgs.length + ')</h3>' + imgHtml + iaHtml + '</div>' +
      stHtml +
      '<div class="section"><h3>Análisis y sugerencias</h3><ul class="ins-list">' + insHtml + '</ul></div>' +
      '<p class="privacy">Solo se leen los campos de este formulario. Sin cookies, sin scraping y sin peticiones externas.</p>';
  }

  function renderProposalPane() {
    var pane = els.paneProposal;
    var s = state.snapshot, p = state.proposal;
    if (!pane) return;
    if (!s || !p) {
      pane.innerHTML = '<div class="empty">Aún no hay datos. Abre la edición de un artículo y pulsa «↻ Releer».</div>';
      updateFooter();
      return;
    }

    var tones = VA.analyze.TONES[state.lang] || VA.analyze.TONES.es;
    var toneOpts = ['natural', 'minimal', 'venta'].map(function (k) {
      return '<option value="' + k + '"' + (state.tone === k ? ' selected' : '') + '>' + esc(tones[k].label) + '</option>';
    }).join('');
    var langOpts = [['es', 'Español'], ['en', 'English']].map(function (l) {
      return '<option value="' + l[0] + '"' + (state.lang === l[0] ? ' selected' : '') + '>' + l[1] + '</option>';
    }).join('');

    var tagChips = p.hashtags.map(function (t) {
      return '<button class="chip" type="button" data-tag="' + esc(t) + '" aria-pressed="false">#' + esc(t) + '</button>';
    }).join('');

    var st = s.priceStrategies || {};
    var priceChips = ['min', 'mid', 'max'].filter(function (k) { return st[k] && st[k].value != null; }).map(function (k) {
      var v = st[k].value;
      var label = (st[k].label ? st[k].label + ' · ' : '') + VA.extract.formatPriceLike(v, s.price.raw);
      return '<button class="chip" type="button" data-price="' + esc(String(v)) + '" title="Cargar este precio en el campo">' + esc(label) + '</button>';
    }).join('');

    pane.innerHTML =
      '<div class="controls">' +
        '<label class="ctl"><span>Tono</span><select id="va-tone">' + toneOpts + '</select></label>' +
        '<label class="ctl"><span>Idioma</span><select id="va-lang">' + langOpts + '</select></label>' +
        '<button class="link-btn" type="button" data-action="regen" title="Volver a generar la propuesta a partir de los datos del formulario">↺ Regenerar</button>' +
      '</div>' +

      '<div class="field">' +
        '<div class="frow"><label class="flabel" for="va-title">Título</label><span class="counter" id="va-title-count"></span></div>' +
        '<input class="text-input" id="va-title" type="text" maxlength="' + TITLE_MAX + '" autocomplete="off" spellcheck="false" value="' + esc(p.title) + '">' +
      '</div>' +

      '<div class="field">' +
        '<div class="frow"><label class="flabel" for="va-desc">Descripción</label><span class="counter" id="va-desc-count"></span></div>' +
        '<textarea class="textarea" id="va-desc" maxlength="' + DESC_MAX + '" rows="11" spellcheck="true">' + esc(p.description) + '</textarea>' +
        '<div class="chips" id="va-tag-chips" aria-label="Hashtags sugeridos">' + (tagChips || '<span class="nodata">Sin hashtags sugeridos</span>') + '</div>' +
        '<p class="hint">Pulsa un hashtag para añadirlo o quitarlo de la descripción.</p>' +
      '</div>' +

      '<div class="field">' +
        '<div class="frow"><label class="flabel" for="va-price">Precio</label><span class="hint" id="va-price-current" style="margin:0">Actual en Vinted: ' + esc(s.price.raw || '—') + '</span></div>' +
        '<div class="price-row">' +
          '<input class="text-input price-input" id="va-price" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00 €" value="' + esc(s.price.raw || '') + '">' +
          (priceChips ? '<div class="chips" id="va-price-chips" aria-label="Precios recomendados por Vinted">' + priceChips + '</div>' : '') +
        '</div>' +
        '<p class="note" id="va-price-note">' + esc(p.price.reason || 'Vinted no muestra recomendación de precio para este artículo.') + '</p>' +
        '<p class="hint">Los cambios se escriben en el formulario al pulsar «Aplicar». Después revisa y guarda en Vinted.</p>' +
      '</div>' +

      '<div id="va-analysis-wrap"></div>';

    renderAnalysisPane();
    refreshDraftUI();
  }

  function refreshDraftUI() {
    if (!state.snapshot || !state.proposal) { updateFooter(); return; }
    var titleEl = shadow.getElementById('va-title');
    var descEl = shadow.getElementById('va-desc');
    var priceEl = shadow.getElementById('va-price');

    if (titleEl) {
      var tc = shadow.getElementById('va-title-count');
      if (tc) {
        tc.textContent = titleEl.value.length + '/' + TITLE_MAX;
        tc.classList.toggle('over', titleEl.value.length > TITLE_MAX);
      }
    }
    if (descEl) {
      var dc = shadow.getElementById('va-desc-count');
      if (dc) {
        dc.textContent = descEl.value.length + '/' + DESC_MAX;
        dc.classList.toggle('over', descEl.value.length > DESC_MAX);
      }
      var chips = shadow.querySelectorAll('#va-tag-chips [data-tag]');
      for (var i = 0; i < chips.length; i++) {
        var on = hasHashtag(descEl.value, chips[i].getAttribute('data-tag'));
        chips[i].classList.toggle('on', on);
        chips[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    if (priceEl) {
      var chipsP = shadow.querySelectorAll('#va-price-chips [data-price]');
      for (var j = 0; j < chipsP.length; j++) {
        var pv = parseFloat(chipsP[j].getAttribute('data-price'));
        var cur = VA.extract.parsePrice(priceEl.value);
        var same = cur != null && isFinite(pv) && Math.abs(cur - pv) < 0.005;
        chipsP[j].classList.toggle('on', same);
      }
    }
    updateFooter();
    schedulePersistAndSync();
  }

  function readDraft() {
    var t = shadow.getElementById('va-title');
    var d = shadow.getElementById('va-desc');
    var pr = shadow.getElementById('va-price');
    return {
      title: t ? t.value.trim() : '',
      description: d ? d.value : '',
      priceRaw: pr ? pr.value : ''
    };
  }

  function computeChanges() {
    var s = state.snapshot;
    if (!s) return { changes: {}, count: 0, error: '' };
    var d = readDraft();
    var changes = {}, count = 0, error = '';

    if (!d.title) error = 'El título no puede quedar vacío.';
    else if (d.title.length > TITLE_MAX) error = 'El título supera los ' + TITLE_MAX + ' caracteres permitidos por Vinted.';
    else if (d.title !== clean(s.title)) { changes.title = d.title; count++; }

    if (!error) {
      if (!d.description.trim()) error = 'La descripción no puede quedar vacía.';
      else if (d.description.length > DESC_MAX) error = 'La descripción supera los ' + DESC_MAX + ' caracteres permitidos por Vinted.';
      else if (d.description !== (s.description || '')) { changes.description = d.description; count++; }
    }

    var priceRawTrim = String(d.priceRaw).trim();
    var pv = VA.extract.parsePrice(priceRawTrim);
    if (!error && priceRawTrim !== '' && pv == null) error = 'El precio no tiene un formato válido (ej.: 12,50 €).';
    if (!error && pv != null && (s.price.value == null || Math.abs(pv - s.price.value) > 0.004)) {
      changes.price = pv;
      count++;
    }
    return { changes: changes, count: count, error: error };
  }

  function updateFooter() {
    var btn = els.applyBtn, info = els.footInfo;
    if (!btn) return;
    if (!state.snapshot) {
      btn.disabled = true;
      btn.textContent = 'Aplicar en Vinted';
      info.textContent = '';
      info.className = 'foot-info';
      return;
    }
    var c = computeChanges();
    if (c.error) {
      btn.disabled = true;
      btn.textContent = 'Aplicar en Vinted';
      info.textContent = c.error;
      info.className = 'foot-info err';
      return;
    }
    if (c.count === 0) {
      btn.disabled = true;
      btn.textContent = 'Sin cambios';
      info.textContent = state.appliedOk
        ? 'Cambios aplicados ✓ Revisa el formulario y pulsa «Guardar» en Vinted.'
        : 'El formulario ya coincide con la propuesta.';
      info.className = 'foot-info';
      return;
    }
    btn.disabled = false;
    btn.textContent = 'Aplicar ' + (c.count === 1 ? '1 cambio' : c.count + ' cambios');
    info.textContent = 'Se escribirán directamente en el formulario de Vinted.';
    info.className = 'foot-info';
  }

  /* ------------------------------------------------------------------ */
  /* Eventos                                                             */
  /* ------------------------------------------------------------------ */

  function onDraftEvent(ev) {
    var t = ev.target;
    if (!t || !t.id) return;
    if (t.id === 'va-title' || t.id === 'va-desc' || t.id === 'va-price') {
      state.appliedOk = false;
      refreshDraftUI();
    }
  }

  function onProposalChange(ev) {
    var t = ev.target;
    if (!t || !t.id) return;
    if (t.id === 'va-tone') {
      if (VA.analyze.TONES[state.lang][t.value]) state.tone = t.value;
      regenerate();
    } else if (t.id === 'va-lang') {
      state.lang = t.value === 'en' ? 'en' : 'es';
      state.langTouched = true;
      regenerate();
    }
  }

  function regenerate() {
    if (!state.snapshot) return;
    state.appliedOk = false;
    state.proposal = buildProposal(state.snapshot);
    renderProposalPane();
    renderSub();
    persistDraft();
    syncOpenList();
  }

  function onProposalClick(ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
    if (!btn || btn.disabled) return;
    if (btn.hasAttribute('data-tag')) {
      toggleTag(btn.getAttribute('data-tag'));
      return;
    }
    if (btn.hasAttribute('data-price')) {
      usePrice(parseFloat(btn.getAttribute('data-price')));
      return;
    }
    if (btn.hasAttribute('data-use-price')) {
      var pv = parseFloat(btn.getAttribute('data-use-price'));
      if (!isFinite(pv)) return;
      usePrice(pv);
      showToast('Precio cargado en la propuesta. Pulsa «Aplicar» para escribirlo en Vinted.', 'info');
      return;
    }
    var action = btn.getAttribute('data-action');
    if (action === 'regen') {
      regenerate();
      showToast('Propuesta regenerada con los datos del formulario', 'ok');
      return;
    }
    if (action === 'ai-insert-desc') { insertAiIntoDescription(); return; }
    if (action === 'ai-models') { detectAiModels(); return; }
    if (action === 'ai-analyze') { runAiAnalysis(); return; }
    if (action === 'ai-clear') { clearAiResult(); showToast('Resultado de la IA quitado · propuesta regenerada sin IA', 'info'); return; }
    if (action === 'ai-grant') { requestAiPermission(); return; }
    if (action === 'ai-perm-check') { checkAiPermission(false); }
  }

  function onAiFieldInput(ev) {
    var t = ev.target;
    if (!t || t.id !== 'va-ai-url') return;
    state.aiConfig.baseUrl = t.value;
  }

  function onAiFieldChange(ev) {
    var t = ev.target;
    if (!t) return;
    if (t.id === 'va-ai-url') {
      var base = VA.ai.resolveBaseUrl(t.value);
      // Si lo escrito no es una URL válida, se conserva tal cual para que el usuario lo corrija.
      state.aiConfig.baseUrl = base || t.value.trim();
      saveAiConfig();
      if (base !== t.value.trim()) {
        renderAnalysisPane();
        var again = shadow && shadow.getElementById('va-ai-cfg');
        if (again) again.open = true;
      }
      return;
    }
    if (t.id === 'va-ai-model') {
      state.aiConfig.model = t.value;
      saveAiConfig();
      // Actualiza solo el texto de estado para no perder el foco en el desplegable.
      var sec = shadow && shadow.getElementById('va-ai-section');
      if (sec) {
        var dot = sec.querySelector('.ai-status .ai-dot');
        var txt = sec.querySelector('.ai-status span:last-child');
        if (dot && txt && !state.aiLoading && !state.aiError && !state.aiResult) {
          txt.textContent = state.aiConfig.model
            ? 'Modelo seleccionado: ' + state.aiConfig.model + '. Pulsa «Analizar fotos con IA».'
            : 'Configura LM Studio (servidor y modelo con visión) para analizar las fotos.';
        }
      }
    }
  }

  function onAiToggle(ev) {
    var t = ev.target;
    if (t && t.id === 'va-ai-cfg') state.aiSettingsOpen = !!t.open;
  }

  function toggleTag(tag) {
    var d = shadow.getElementById('va-desc');
    if (!d || !tag) return;
    var txt = d.value;
    d.value = hasHashtag(txt, tag) ? removeHashtag(txt, tag) : appendHashtag(txt, tag);
    state.appliedOk = false;
    refreshDraftUI();
  }

  function usePrice(value) {
    if (!isFinite(value) || !state.snapshot) return;
    var el = shadow.getElementById('va-price');
    if (!el) return;
    el.value = VA.extract.formatPriceLike(value, state.snapshot.price.raw);
    state.appliedOk = false;
    refreshDraftUI();
  }

  function onApply() {
    if (!state.snapshot) return;
    var c = computeChanges();
    if (c.error) { showToast(c.error, 'warn'); return; }
    if (!c.count) return;

    state.appliedOk = false;
    var appliedChanges = c.changes;
    var res = VA.apply.applyChanges(appliedChanges);
    if (!res.applied.length) {
      showToast('No se ha podido escribir en el formulario. Prueba a recargar la página.', 'warn');
      return;
    }

    var seq = ++state.applySeq;
    setTimeout(function () {
      if (seq !== state.applySeq) return;
      var fresh = VA.extract.readForm();
      if (!fresh) {
        loadFromForm();
        showToast('El formulario ha cambiado mientras se aplicaban los cambios.', 'warn');
        return;
      }
      var failed = [];
      if (res.applied.indexOf('title') !== -1 && fresh.title !== appliedChanges.title) failed.push('título');
      if (res.applied.indexOf('description') !== -1 && (fresh.description || '') !== appliedChanges.description) failed.push('descripción');
      if (res.applied.indexOf('price') !== -1 && !(fresh.price.value != null && Math.abs(fresh.price.value - appliedChanges.price) < 0.005)) failed.push('precio');

      if (failed.length) {
        // El formulario no tiene lo aplicado: se relee y se conserva el borrador pendiente.
        loadFromForm();
        showToast('Vinted no ha aceptado: ' + failed.join(', ') + '. Prueba a editar ese campo a mano.', 'warn', 6500);
        return;
      }

      // Éxito: el formulario ya contiene exactamente lo aplicado. Se refresca el
      // snapshot y los paneles SIN regenerar la propuesta editable, para que la
      // sidebar siga mostrando tal cual lo aplicado («Sin cambios · Aplicado»).
      state.snapshot = fresh;
      state.appliedOk = true;
      state.proposal = buildProposal(fresh);
      var pc = shadow && shadow.getElementById('va-price-current');
      if (pc) pc.textContent = 'Actual en Vinted: ' + (fresh.price.raw || '—');
      var pn = shadow && shadow.getElementById('va-price-note');
      if (pn) pn.textContent = state.proposal.price.reason || 'Vinted no muestra recomendación de precio para este artículo.';
      renderSub();
      renderAnalysisPane();
      persistDraft();
      updateFooter();
      renderItemsPane();
      syncOpenList();
      showToast('Cambios escritos en el formulario ✓ Revisa y pulsa «Guardar» en Vinted.', 'ok', 4800);
    }, 280);
  }

  /* ------------------------------------------------------------------ */
  /* API pública para content.js                                         */
  /* ------------------------------------------------------------------ */

  function resetAiRun() {
    state.aiSeq++;
    state.aiLoading = false;
    state.aiError = '';
    state.aiResult = null;
    state.aiMeta = null;
  }

  function openPanel() {
    if (!state.mounted) mount();
    state.open = true;
    if (host) host.classList.add('va-open');
    bindRuntimeMessages();
    if (!state.snapshot) loadFromForm();
    else syncOpenList();
  }

  function closePanel() {
    state.open = false;
    if (host) host.classList.remove('va-open');
    stopAiPermissionWatch();
    persistDraft();
  }

  function setHasForm(has) {
    has = !!has;
    var was = state.hasForm;
    state.hasForm = has;
    if (host) host.classList.toggle('va-has-form', has);
    if (has && !state.snapshot) loadFromForm();
    if (!has && was) {
      if (state.snapshot) persistDraft();
      clearTimeout(state.persistTimer);
      clearTimeout(state.syncTimer);
      state.imageSeq++;
      state.snapshot = null;
      state.proposal = null;
      state.imageAnalysis = null;
      state.itemKey = '';
      state.appliedOk = false;
      state.lastThumbSent = '';
      resetAiRun();
      leaveOpenList();
      if (state.open) renderAll();
    }
  }

  function onUrlChange() {
    // También con el panel cerrado: así la pestaña aparece en la lista de los
    // demás anuncios con el título correcto y su borrador se guarda/carga solo.
    if (!state.hasForm) return;
    loadFromForm();
    // En navegación SPA el DOM del formulario puede tardar un instante en
    // actualizarse: se relee una vez más para no quedarse con los datos anteriores.
    clearTimeout(state.urlTimer);
    state.urlTimer = setTimeout(function () {
      if (state.hasForm && state.snapshot) loadFromForm();
    }, 900);
  }

  VA.sidebar = {
    ensureMounted: ensureMounted,
    setHasForm: setHasForm,
    onUrlChange: onUrlChange
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
