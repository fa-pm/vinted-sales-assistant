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
  var NEW_ITEM_KEY = 'va:new-item-key';
  var AI_CONFIG_KEY = 'va:ai:config';          // configuración antigua (solo LM Studio), en el sitio
  var AI_SETTINGS_KEY = 'vaAiConfig';           // configuración actual, en chrome.storage.local (sin claves)
  var SYNC_MS = 4000;
  var DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  var PERMISSION_POLL_MS = 1000;
  var PERMISSION_POLL_MAX = 180;

  var state = {
    mounted: false, open: false, hasForm: false,
    snapshot: null, proposal: null, imageAnalysis: null, imageSeq: 0, applySeq: 0,
    tone: 'natural', lang: 'es', langTouched: false, tab: 'proposal',
    toastTimer: null,
    // Anuncios abiertos (varias pestañas de Editar o de artículo nuevo) y borrador por anuncio
    itemKey: '', newItemKey: '', tabId: null, openItems: [], appliedOk: false, lastItemsJson: '', imagesSig: '', analysisDirty: false,
    lastThumbSent: '', heartbeatTimer: null, persistTimer: null, syncTimer: null, urlTimer: null,
    msgBound: false,
    // IA (en tu ordenador o en la nube): servicio elegido, modelo y permisos
    aiConfig: { provider: 'lmstudio', baseUrl: VA.ai.DEFAULT_BASE_URL, model: '' },
    aiVerify: true,
    aiProfiles: {}, aiConsent: {}, aiKeyState: 'none', aiKeyBusy: false, aiPermOrigin: '',
    aiModels: [], aiModelsLoading: false, aiLoading: false, aiError: '',
    aiResult: null, aiMeta: null, aiSettingsOpen: false, aiAutoRun: false, aiSeq: 0,
    aiNeedsPermission: false, aiPermTimer: null, aiPermChecks: 0,
    // Anuncios guardados (export local con datos + fotos en IndexedDB)
    savedItems: [], savedLoaded: false, savedLoading: false, savedError: '',
    exporting: false, exportProgress: '', exportError: '',
    pendingImport: null, importedRef: null, selectsTimer: null,
    // Armario: rendimiento de los anuncios activos cargados
    closet: false, closetSig: '', closetReport: null,
    itemPage: false, panelWidth: 0, docked: true, dockPrev: null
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
.tab[data-tab="closet"] { display: none; }
:host(.va-closet) .tab { display: none; }
:host(.va-closet) .tab[data-tab="closet"] { display: inline-block; }
:host(.va-closet) .foot { display: none; }
:host(.va-itempage) .tab { display: none; }
:host(.va-itempage) .tab[data-tab="saved"] { display: inline-block; }
:host(.va-itempage) .foot { display: none; }
.perf-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
.perf-cell { background: #fff; border: 1px solid #e2e9ea; border-radius: 12px; padding: 9px 10px; }
.perf-cell b { display: block; font-size: 18px; color: #14252b; }
.perf-cell span { font-size: 11px; color: #5f7379; }
.old-card { display: flex; gap: 10px; background: #fff; border: 1px solid #e2e9ea; border-radius: 12px; padding: 9px; margin-bottom: 9px; }
.old-thumb { flex: 0 0 56px; width: 56px; height: 72px; border-radius: 8px; overflow: hidden; background: #eef2f3; }
.old-thumb img { width: 100%; height: 100%; object-fit: cover; }
.old-body { min-width: 0; flex: 1; }
.old-title { font-size: 13px; font-weight: 700; color: #14252b; word-break: break-word; }
.old-meta { font-size: 11.5px; color: #5f7379; margin-top: 2px; }
.old-link { display: inline-block; margin-top: 6px; font-size: 12px; font-weight: 600; color: #007782; text-decoration: none; }
.old-link:hover { text-decoration: underline; }
:host(.va-open) .fab { display: none; }
.fab:hover { transform: translateY(-2px) scale(1.03); }
.fab-icon { font-size: 24px; line-height: 1; }
.fab-badge { position: absolute; top: -5px; right: -5px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 999px; background: #14252b; color: #fff; font-size: 11px; font-weight: 700; line-height: 20px; text-align: center; border: 2px solid #fff; box-sizing: content-box; }
.fab-badge[hidden] { display: none; }

.panel { position: fixed; top: 0; right: 0; bottom: 0; width: var(--va-w, 404px); max-width: 100vw; background: #fff; color: #14252b; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: 13px; line-height: 1.45; text-align: left; display: flex; flex-direction: column; pointer-events: auto; box-shadow: -14px 0 44px rgba(8,28,33,.20); transform: translateX(106%); visibility: hidden; transition: transform .22s ease, visibility 0s linear .22s; }
.head-actions { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
#va-dock[aria-pressed="false"] { opacity: .55; }
.resizer { position: absolute; top: 0; bottom: 0; left: -5px; width: 12px; cursor: ew-resize; z-index: 5; touch-action: none; display: flex; align-items: center; justify-content: center; }
.resizer::after { content: ""; width: 4px; height: 44px; border-radius: 4px; background: rgba(255,255,255,.0); border: 1px solid transparent; transition: background .15s ease, border-color .15s ease; }
.resizer:hover::after, .resizer:focus-visible::after, :host(.va-resizing) .resizer::after { background: #00a3a3; border-color: #007782; }
:host(.va-resizing) .panel { transition: none !important; user-select: none; }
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

.saved-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 9px; }
.btn-export { border-radius: 9px; padding: 8px 12px; font-size: 12.5px; font-weight: 700; background: #14252b; color: #fff; transition: background .15s ease, opacity .15s ease; }
.btn-export:hover:not(:disabled) { background: #243f48; }
.btn-export:disabled { opacity: .5; cursor: default; }
.saved-card { background: #fff; border: 1px solid #e2e9ea; border-radius: 12px; padding: 10px 11px; margin-bottom: 10px; }
.saved-title { font-size: 13px; font-weight: 700; color: #14252b; word-break: break-word; }
.saved-meta { font-size: 11.5px; color: #5f7379; margin-top: 2px; }
.saved-desc { font-size: 12px; color: #33484d; line-height: 1.4; margin-top: 5px; white-space: pre-line; word-break: break-word; }
.saved-fields { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 7px; }
.saved-field { font-size: 11px; background: #f2f7f7; border: 1px solid #e2e9ea; border-radius: 999px; padding: 2px 8px; color: #33484d; }
.saved-card-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 9px; }
.saved-card-actions .btn-export { padding: 6px 10px; font-size: 12px; }
.saved-card-actions .link-btn { padding: 6px 7px; }
.saved-ref { background: #fff9ec; border: 1px solid #f0c36b; border-radius: 10px; padding: 9px 11px; margin-top: 10px; }
.saved-ref b { display: block; font-size: 12px; color: #6b4a00; margin-bottom: 3px; }
.saved-ref .saved-fields { margin-top: 6px; }
.saved-ref .saved-field { background: #fff; border-color: #eedfb9; }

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
.note:empty { display: none; }
.ai-steps { margin: 6px 0 10px 18px; padding: 0; font-size: 12px; color: #33484d; line-height: 1.6; }
.ai-cfg { margin: 2px 0 10px; border: 1px solid #e2e9ea; border-radius: 10px; padding: 8px 10px 10px; background: #f7fafa; }
.ai-cfg summary { cursor: pointer; font-size: 12px; font-weight: 700; color: #33484d; outline: none; }
.ai-cfg[open] summary { margin-bottom: 8px; }
.ai-label { display: block; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #5f7379; margin: 8px 0 3px; }
.ai-model-row { display: flex; gap: 6px; align-items: center; }
.ai-model-row select { flex: 1 1 auto; min-width: 0; background: #fff; border: 1px solid #cfdbdd; border-radius: 9px; padding: 8px 8px; font-size: 12.5px; color: #14252b; }
.ai-model-row .mini-btn { margin-top: 0; flex: 0 0 auto; padding: 5px 10px; }
.ai-model-row .text-input { flex: 1 1 auto; min-width: 0; }
.ai-select { width: 100%; background: #fff; border: 1px solid #cfdbdd; border-radius: 9px; padding: 8px 8px; font-size: 12.5px; color: #14252b; }
.ai-secret { -webkit-text-security: disc; text-security: disc; }
.ai-key-ok { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: #0c7a3d; font-weight: 600; margin: 2px 0 6px; }
.ai-privacy { margin: 10px 0 6px; padding: 8px 10px; font-size: 11.5px; line-height: 1.45; color: #5b3d00; background: #fff6e0; border: 1px solid #f0d9a0; border-radius: 9px; }
.ai-consent { display: flex; align-items: flex-start; gap: 7px; font-size: 12px; color: #14252b; margin: 4px 0 2px; cursor: pointer; }
.ai-consent input { margin-top: 2px; }
.hint.warn { color: #b3261e; }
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
  <div class="resizer" id="va-resizer" role="separator" aria-orientation="vertical" tabindex="0" title="Arrastra para cambiar el ancho · doble clic: tamaño original · también con ← →" aria-label="Cambiar el ancho de la barra lateral"></div>
  <header class="head">
    <div class="brand">
      <span class="brand-logo">✦</span>
      <div class="brand-txt">
        <div class="brand-name">Asistente Vinted</div>
        <div class="brand-sub" id="va-sub">Leyendo formulario…</div>
      </div>
    </div>
    <div class="head-actions">
      <button class="icon-btn" id="va-dock" type="button" aria-pressed="true" title="Anclada: la página se hace a un lado. Pulsa para superponerla" aria-label="Anclar la barra lateral">⇥</button>
      <button class="icon-btn" id="va-close" type="button" title="Cerrar" aria-label="Cerrar">✕</button>
    </div>
  </header>
  <nav class="tabs" role="tablist">
    <button class="tab active" type="button" role="tab" data-tab="proposal" id="va-tab-proposal" aria-selected="true">Propuesta</button>
    <button class="tab" type="button" role="tab" data-tab="items" id="va-tab-items" aria-selected="false">Anuncios <span class="tab-count" id="va-items-count"></span></button>
    <button class="tab" type="button" role="tab" data-tab="saved" id="va-tab-saved" aria-selected="false">Guardados <span class="tab-count" id="va-saved-count"></span></button>
    <button class="tab" type="button" role="tab" data-tab="closet" id="va-tab-closet" aria-selected="false">Armario <span class="tab-count" id="va-closet-count"></span></button>
  </nav>
  <main class="content">
    <section class="pane active" id="va-pane-proposal" role="tabpanel"></section>
    <section class="pane" id="va-pane-items" role="tabpanel"></section>
    <section class="pane" id="va-pane-saved" role="tabpanel"></section>
    <section class="pane" id="va-pane-closet" role="tabpanel"></section>
  </main>
  <footer class="foot">
    <div class="foot-info" id="va-foot-info"></div>
    <div class="foot-actions">
      <button class="btn ghost" id="va-reload" type="button" title="Volver a leer el formulario de Vinted">↻ Actualizar</button>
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

  // Identificador estable del anuncio a partir de la URL de edición. En
  // /items/new todavía no hay id: se usa una clave por pestaña que se conserva
  // al recargar (sessionStorage) y se renueva al empezar otro artículo nuevo.
  function newItemKeyForPage() {
    if (state.newItemKey) return state.newItemKey;
    var stored = '';
    try { stored = sessionStorage.getItem(NEW_ITEM_KEY) || ''; } catch (e) { stored = ''; }
    var navType = '';
    try {
      var entries = performance.getEntriesByType('navigation');
      navType = (entries && entries[0] && entries[0].type) || '';
    } catch (e) { navType = ''; }
    if (navType === 'reload' && /^new-/.test(stored)) {
      state.newItemKey = stored;
    } else {
      state.newItemKey = 'new-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      try { sessionStorage.setItem(NEW_ITEM_KEY, state.newItemKey); } catch (e) { /* sin sessionStorage */ }
    }
    return state.newItemKey;
  }

  function itemKeyFromUrl(href) {
    if (common.isNewItemUrl(href)) return newItemKeyForPage();
    state.newItemKey = '';
    var url;
    try { url = new URL(href); } catch (e) { return 'url-' + clean(href).slice(0, 180); }
    var path = url.pathname.replace(/\/+$/, '');
    var m = path.match(/\/items?\/(\d+)/) || String(url.search || '').match(/[?&](?:item_id|itemId|id)=(\d+)/);
    if (m) return 'item-' + m[1];
    if (path) return 'url-' + (path + (url.search || '')).slice(0, 180);
    return 'url-' + clean(href).slice(0, 180);
  }

  function untitledFallback() {
    return common.isNewItemUrl(location.href) ? 'Artículo nuevo' : 'Anuncio sin título';
  }

  // Miniatura válida para otras pestañas: las URLs blob: solo existen en la
  // pestaña que las creó (fotos recién subidas en /items/new).
  function thumbOf(snap) {
    var imgs = (snap && snap.images) || [];
    for (var i = 0; i < imgs.length; i++) {
      var src = String((imgs[i] && imgs[i].src) || '');
      if (/^(https?:|data:image\/)/i.test(src)) return src;
    }
    return '';
  }

  function imagesSignature(images) {
    return (images || []).map(function (im) { return String((im && im.src) || ''); }).join('\n');
  }

  // En un artículo nuevo (y en algunas cargas tardías) las fotos se añaden o
  // terminan de cargar después de leer el formulario. Se vuelven a leer sin
  // tocar la propuesta ni el borrador: solo se actualizan fotos, miniatura,
  // color dominante y avisos.
  function refreshDynamicMedia() {
    if (!state.hasForm || !state.snapshot) return;
    var imgs = VA.extract.readImages(document);
    var sig = imagesSignature(imgs);
    if (sig === state.imagesSig) return;
    state.imagesSig = sig;
    state.snapshot.images = imgs;
    state.imageAnalysis = null;
    state.imageSeq++;
    var seq = state.imageSeq;
    var rerender = function () {
      if (state.open) { state.analysisDirty = false; renderAnalysisPane(); }
      else state.analysisDirty = true;
    };
    if (imgs.length) {
      VA.extract.analyzeImages(imgs).then(function (ia) {
        if (seq !== state.imageSeq || !state.snapshot) return;
        state.imageAnalysis = ia;
        rerender();
      }).catch(function () { /* el análisis de color es opcional */ });
    }
    rerender();
    syncOpenList();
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
    if (!s) {
      // Artículo nuevo sin formulario de texto todavía (paso de fotos): que
      // las demás pestañas puedan verlo y saltar a él igualmente.
      if (state.hasForm && common.isNewItemUrl(location.href)) {
        return { type: 'va:hello', item: {
          active: true,
          itemKey: state.newItemKey || itemKeyFromUrl(location.href),
          url: location.href,
          title: 'Artículo nuevo',
          changes: 0,
          status: 'clean'
        } };
      }
      return { type: 'va:list' };
    }
    var c = computeChanges();
    var st = currentStatus(c);
    var d = readDraft();
    var title = clean(d.title || s.title || '');
    var thumb = thumbOf(s);
    var item = {
      active: true,
      itemKey: state.itemKey || itemKeyFromUrl(location.href),
      url: location.href,
      title: title || untitledFallback(),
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
  /* IA (local o en la nube): configuración, análisis y resultado        */
  /* ------------------------------------------------------------------ */

  function aiProv() { return VA.ai.getProvider(state.aiConfig.provider); }

  function aiProvLabel(prov) { return prov.menu || prov.name; }

  // Dirección efectiva del servicio elegido ('' si no es válida).
  function aiBase() {
    var prov = aiProv();
    if (!prov.editableUrl) return prov.baseUrl;
    if (!String(state.aiConfig.baseUrl || '').trim()) return '';
    var base = VA.ai.resolveBaseUrl(state.aiConfig.baseUrl, prov.baseUrl);
    if (!base || !VA.ai.isAllowedBaseUrl(base)) return '';
    if (prov.local && VA.ai.isCloudBaseUrl(base)) return '';
    return base;
  }

  function aiBadUrlMessage() {
    return aiProv().local
      ? 'Este servicio solo funciona en tu ordenador o tu red local (p. ej. http://127.0.0.1:1234/v1).'
      : 'Escribe la dirección del servidor, con https:// (o http:// solo si está en tu red local).';
  }

  function aiHost(base) {
    try { return new URL(base).host; } catch (e) { return ''; }
  }

  // Las fotos y el texto salen de tu red: hace falta que lo aceptes una vez.
  function aiNeedsConsent() {
    var base = aiBase();
    return !!base && VA.ai.isCloudBaseUrl(base);
  }

  function aiConsentKey() { return aiProv().id + '|' + VA.common.originPattern(aiBase()); }

  function aiConsented() { return state.aiConsent[aiConsentKey()] === true; }

  // Cada servicio recuerda su dirección y su modelo.
  function applyAiProfile() {
    var prov = aiProv();
    var p = state.aiProfiles[prov.id] || {};
    state.aiConfig.baseUrl = (prov.editableUrl && typeof p.baseUrl === 'string' && p.baseUrl.trim()) ? p.baseUrl.trim() : prov.baseUrl;
    state.aiConfig.model = (typeof p.model === 'string' && p.model.trim()) ? p.model.trim() : (prov.model || '');
  }

  function loadAiConfig() {
    loadSettings([AI_SETTINGS_KEY], function (r) {
      var d = r && r[AI_SETTINGS_KEY];
      if (d && typeof d === 'object') {
        if (typeof d.provider === 'string') state.aiConfig.provider = VA.ai.getProvider(d.provider).id;
        if (d.profiles && typeof d.profiles === 'object') state.aiProfiles = d.profiles;
        if (d.consent && typeof d.consent === 'object') state.aiConsent = d.consent;
        if (typeof d.verify === 'boolean') state.aiVerify = d.verify;
      } else {
        // Configuración anterior (solo LM Studio), guardada en el sitio.
        try {
          var old = JSON.parse(localStorage.getItem(AI_CONFIG_KEY) || 'null');
          if (old && typeof old === 'object') {
            state.aiProfiles = { lmstudio: { baseUrl: String(old.baseUrl || ''), model: String(old.model || '') } };
          }
        } catch (e) { /* configuración por defecto */ }
      }
      applyAiProfile();
      refreshAiKeyState();
      if (state.snapshot) renderAnalysisPane();
    });
  }

  function saveAiConfig() {
    var prov = aiProv();
    state.aiProfiles[prov.id] = { baseUrl: prov.editableUrl ? state.aiConfig.baseUrl : '', model: state.aiConfig.model };
    // Aquí nunca se guardan claves: viven solo en el service worker.
    saveSetting(AI_SETTINGS_KEY, { provider: prov.id, profiles: state.aiProfiles, consent: state.aiConsent, verify: state.aiVerify });
  }

  // Pregunta al service worker si hay clave guardada para este servicio y servidor.
  function refreshAiKeyState() {
    var prov = aiProv();
    state.aiKeyState = 'none';
    if (!(prov.needsKey || prov.keyOptional) || !getRuntime()) return;
    var base = aiBase();
    if (!base) return;
    sendRuntimeMessage({ type: 'va:ai-key', action: 'status', provider: prov.id, baseUrl: base }, function (res) {
      if (aiProv().id !== prov.id) return;
      state.aiKeyState = res && res.ok ? res.state : 'none';
      if (state.snapshot && state.open) renderAnalysisPane();
    });
  }

  function saveAiKey() {
    var prov = aiProv();
    var input = shadow && shadow.getElementById('va-ai-key');
    var key = input ? String(input.value || '').trim() : '';
    if (input) input.value = '';           // la clave no se queda en la página
    if (!key) { showToast('Pega primero tu clave de API', 'warn'); return; }
    var base = aiBase();
    if (!base) { state.aiError = aiBadUrlMessage(); state.aiSettingsOpen = true; renderAnalysisPane(); return; }
    state.aiKeyBusy = true;
    renderAnalysisPane();
    sendRuntimeMessage({ type: 'va:ai-key', action: 'set', provider: prov.id, baseUrl: base, key: key }, function (res) {
      state.aiKeyBusy = false;
      if (res && res.ok) {
        state.aiKeyState = 'saved';
        state.aiError = '';
        showToast('Clave guardada en este navegador', 'ok');
      } else {
        showToast((res && res.error) || 'No se ha podido guardar la clave', 'warn', 5200);
      }
      state.aiSettingsOpen = true;
      renderAnalysisPane();
    });
  }

  function clearAiKey() {
    var prov = aiProv();
    var base = aiBase();
    sendRuntimeMessage({ type: 'va:ai-key', action: 'clear', provider: prov.id, baseUrl: base }, function (res) {
      if (res && res.ok) { state.aiKeyState = 'none'; showToast('Clave borrada', 'info'); }
      else showToast((res && res.error) || 'No se ha podido borrar la clave', 'warn');
      state.aiSettingsOpen = true;
      renderAnalysisPane();
    });
  }

  // Antes de enviar nada fuera de tu red hay que aceptarlo (una vez por servicio).
  function askAiConsent() {
    var prov = aiProv();
    state.aiAutoRun = false;
    state.aiSettingsOpen = true;
    state.aiError = 'Antes de usar ' + prov.name + ', marca en «Ajustes de IA» que aceptas que tus fotos y el texto del anuncio se envíen a ese servicio.';
    renderAnalysisPane();
  }

  function aiModelOptions() {
    var list = (state.aiModels || []).slice();
    list.sort(function (a, b) { return (a.type === 'vlm' ? 0 : 1) - (b.type === 'vlm' ? 0 : 1); });
    return list.map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (m.type === 'vlm' ? ' label="' + esc(m.id) + ' · visión"' : '') + '></option>';
    }).join('');
  }

  // Si el servicio responde con un error de red, se explica qué revisar.
  // Los mensajes concretos del service worker (con URL, tiempo de espera, demo/CORS…) se respetan.
  function aiErrorMessage(res) {
    var prov = aiProv();
    if (!res) return 'No hay respuesta de la extensión (service worker). Recarga la extensión en chrome://extensions.';
    var e = String(res.error || '');
    if (/failed to fetch|networkerror|load failed|ERR_/i.test(e)) {
      return prov.local
        ? 'No se puede conectar con ' + prov.name + '. Comprueba que está abierto y con el servidor encendido.'
        : 'No se ha podido conectar con ' + prov.name + '. Comprueba tu conexión a internet.';
    }
    return e || prov.name + ' no ha respondido.';
  }

  /* --- Permisos de host retenidos por Chrome ------------------------- */
  // Al añadir permisos nuevos a una extensión ya cargada, Chrome los "retiene"
  // (CORS bloquea localhost) hasta que el usuario los concede con
  // chrome.permissions.request desde la página grant.html de la extensión.

  function stopAiPermissionWatch() {
    clearTimeout(state.aiPermTimer);
    state.aiPermTimer = null;
  }

  function enterAiNeedsPermission(origin) {
    stopAiPermissionWatch();
    state.aiPermOrigin = typeof origin === 'string' ? origin : '';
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
    showToast('Permiso concedido · conectando…', 'ok');
    detectAiModels();
  }

  function checkAiPermission(silent) {
    if (!getRuntime()) {
      if (!silent) showToast('La IA solo funciona con la extensión cargada en Chrome.', 'warn');
      return;
    }
    sendRuntimeMessage({ type: 'va:permission-status', origin: state.aiPermOrigin }, function (res) {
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
      sendRuntimeMessage({ type: 'va:permission-status', origin: state.aiPermOrigin }, function (res) {
        if (!state.aiNeedsPermission) return;
        if (res && res.granted === true) { aiPermissionGranted(); return; }
        state.aiPermTimer = setTimeout(tick, PERMISSION_POLL_MS);
      });
    }
    state.aiPermTimer = setTimeout(tick, 700);
  }

  function requestAiPermission() {
    if (!getRuntime()) {
      showToast('La IA solo funciona con la extensión cargada en Chrome.', 'warn');
      return;
    }
    sendRuntimeMessage({ type: 'va:open-grant', origin: state.aiPermOrigin }, function (res) {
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
    var prov = aiProv();
    if (!getRuntime()) {
      state.aiError = 'La IA solo funciona con la extensión cargada en Chrome.';
      renderAnalysisPane();
      return;
    }
    var base = aiBase();
    if (!base) {
      state.aiError = aiBadUrlMessage();
      state.aiSettingsOpen = true;
      renderAnalysisPane();
      return;
    }
    if (prov.editableUrl) state.aiConfig.baseUrl = base;
    saveAiConfig();
    if (aiNeedsConsent() && !aiConsented()) { askAiConsent(); return; }
    state.aiModelsLoading = true;
    state.aiError = '';
    state.aiNeedsPermission = false;
    renderAnalysisPane();
    var autoRun = !!state.aiAutoRun;
    state.aiAutoRun = false;
    var origin = VA.common.originPattern(base);

    sendRuntimeMessage({ type: 'va:llm', action: 'models', provider: prov.id, baseUrl: base }, function (res) {
      if (aiProv().id !== prov.id) { state.aiModelsLoading = false; return; }
      if (!res || !res.ok) {
        state.aiModelsLoading = false;
        if (res && res.code === 'needs-permission') { enterAiNeedsPermission(res.origin || origin); return; }
        if (res && (res.code === 'no-key' || res.code === 'key-other-server')) {
          state.aiKeyState = res.code === 'no-key' ? 'none' : 'other-server';
          state.aiError = res.error;
          state.aiSettingsOpen = true;
          renderAnalysisPane();
          showToast(res.error, 'warn', 5200);
          return;
        }
        var raw = String((res && res.error) || '');
        var maybeNetwork = !res || /failed to fetch|networkerror|load failed|ERR_|no se puede conectar|no se ha podido conectar|no ha respondido|timeout/i.test(raw);
        var fail = function () {
          state.aiError = aiErrorMessage(res);
          renderAnalysisPane();
          showToast(prov.local ? 'No se pudo conectar con ' + prov.name + '. Sigue los pasos de «Mejorar con IA».' : 'No se pudo conectar con ' + prov.name + '. Revisa «Ajustes de IA».', 'warn');
        };
        if (maybeNetwork) {
          // Un "fallo de red" puede ser en realidad un permiso de host retenido (bloqueo CORS).
          sendRuntimeMessage({ type: 'va:permission-status', origin: origin }, function (ps) {
            if (ps && ps.granted === false) { enterAiNeedsPermission(origin); return; }
            fail();
          });
          return;
        }
        fail();
        return;
      }
      state.aiModelsLoading = false;
      var isLm = prov.id === 'lmstudio';
      var all = Array.isArray(res.models) ? res.models : [];
      // Los modelos que no son de chat (embeddings, audio, imágenes…) no sirven para analizar fotos.
      state.aiModels = all.filter(function (m) { return m && m.id && !/embed|whisper|tts|dall-e|moderation|transcribe|realtime|audio|image-gen|gpt-image/i.test(m.id); });
      state.aiError = '';
      if (!state.aiModels.length) {
        state.aiError = isLm
          ? 'LM Studio responde, pero no tiene ningún modelo con visión cargado.'
          : prov.name + ' responde, pero no ha listado ningún modelo. Escribe su nombre en «Ajustes de IA».';
        state.aiSettingsOpen = !isLm;
        renderAnalysisPane();
        showToast(isLm ? 'LM Studio conectado, sin modelos con visión' : 'Conectado, pero sin lista de modelos', 'warn');
        return;
      }
      var known = state.aiModels.some(function (m) { return m.id === state.aiConfig.model; });
      // LM Studio solo lista lo que tiene cargado: si el modelo ya no está, se elige otro.
      // En los demás servicios se respeta el que hayas escrito.
      if (!known && (isLm || !state.aiConfig.model)) {
        var vision = state.aiModels.filter(function (m) { return m.type === 'vlm'; });
        var preferred = !isLm && state.aiModels.filter(function (m) { return m.id === prov.model; })[0];
        state.aiConfig.model = (preferred || vision[0] || state.aiModels[0]).id;
        saveAiConfig();
      }
      renderAnalysisPane();
      var hasVision = !isLm || state.aiModels.some(function (m) { return m.type === 'vlm'; });
      if (autoRun && hasVision) { runAiAnalysis(); return; }
      showToast(hasVision ? 'Listo para mejorar con IA' : 'LM Studio responde, pero no hay ningún modelo con visión cargado.', hasVision ? 'ok' : 'warn');
    });
  }

  // Genera la propuesta incluyendo, si existe, el resultado del análisis de
  // fotos con IA local (completa huecos, añade detalles, resumen y hashtags).
  function buildProposal(snap) {
    return VA.analyze.generate(snap, { ai: state.aiResult });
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
    var prov = aiProv();
    var base = aiBase();
    if (!base) {
      state.aiError = aiBadUrlMessage();
      state.aiSettingsOpen = true;
      renderAnalysisPane();
      return;
    }
    if (prov.editableUrl) state.aiConfig.baseUrl = base;
    if (aiNeedsConsent() && !aiConsented()) { askAiConsent(); return; }
    if (prov.needsKey && state.aiKeyState !== 'saved') {
      state.aiAutoRun = false;
      state.aiSettingsOpen = true;
      state.aiError = state.aiKeyState === 'other-server'
        ? 'La clave guardada es de otro servidor. Vuelve a pegarla en «Ajustes de IA».'
        : 'Falta la clave de API de ' + prov.name + '. Pégala en «Ajustes de IA».';
      renderAnalysisPane();
      return;
    }
    saveAiConfig();
    if (!state.aiConfig.model) {
      // Sin modelo elegido: se detecta solo y, si lo encuentra, sigue con el análisis.
      state.aiAutoRun = true;
      detectAiModels();
      return;
    }
    if (!getRuntime()) {
      state.aiError = 'La IA solo funciona con la extensión cargada en Chrome.';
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
      provider: prov.id,
      baseUrl: base,
      model: state.aiConfig.model,
      snapshot: state.snapshot,
      images: state.snapshot.images,
      lang: 'es',
      verify: state.aiVerify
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
      if (err && err.code === 'needs-permission') { enterAiNeedsPermission(err.origin || VA.common.originPattern(base)); return; }
      if (err && (err.code === 'no-key' || err.code === 'key-other-server')) {
        state.aiKeyState = err.code === 'no-key' ? 'none' : 'other-server';
        state.aiSettingsOpen = true;
      }
      state.aiError = aiErrorMessage({ error: String(err && err.message || err) });
      renderAnalysisPane();
      showToast('La IA no ha podido analizar las fotos', 'warn', 5000);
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
    var info = 'Hecho a partir de ' + (meta.imageCount || 0) + ' foto(s).';
    if (meta.imageErrors && meta.imageErrors.length) info += ' ' + meta.imageErrors.length + ' foto(s) no se han podido leer.';
    if (r.resumen) {
      html += '<div class="ai-actions"><button class="mini-btn" type="button" data-action="ai-insert-desc">Añadir resumen a la descripción</button></div>';
    }
    html += '<p class="hint">' + info + '</p></div>';
    return html;
  }

  function aiPermissionHtml() {
    var o = state.aiPermOrigin;
    var site = o ? o.replace(/^https?:\/\//, '').replace(/\/\*$/, '') : '';
    var fixed = !o || o === 'http://localhost/*' || o === 'http://127.0.0.1/*';
    var head = fixed
      ? '<p class="ai-perm-title">Chrome ha retenido el permiso de conexión</p>' +
        '<p class="hint">La extensión necesita permiso para hablar con tu IA local en tu ordenador (<code>http://127.0.0.1</code> / <code>http://localhost</code>) y para leer las fotos del anuncio desde el CDN de Vinted (<code>*.vinted.net</code>). Solo se usa para eso.</p>'
      : '<p class="ai-perm-title">Permiso para conectar con ' + esc(site) + '</p>' +
        '<p class="hint">Chrome necesita tu permiso para que la extensión hable con <b>' + esc(site) + '</b> (solo ese servidor). Tus fotos y el texto del anuncio se enviarán a ese servicio cuando pulses «Mejorar con IA».</p>';
    return '<div class="ai-perm">' + head +
      '<div class="ai-actions">' +
        '<button class="btn-ai" type="button" data-action="ai-grant">Conceder permiso…</button>' +
        '<button class="link-btn" type="button" data-action="ai-perm-check">Ya lo he concedido · comprobar</button>' +
      '</div>' +
      '<p class="hint">Se abre una pestaña de la extensión con un botón: al pulsarlo, Chrome muestra el aviso y eliges <b>Permitir</b>. Después vuelve a Vinted: la conexión se reintenta sola.</p>' +
    '</div>';
  }

  function aiProviderOptions() {
    var groups = [
      { id: 'local', title: 'En tu ordenador (privado)' },
      { id: 'cloud', title: 'En la nube (con tu clave de API)' },
      { id: 'other', title: 'Otro' }
    ];
    return groups.map(function (g) {
      var items = VA.ai.PROVIDERS.filter(function (p) { return p.group === g.id; });
      if (!items.length) return '';
      return '<optgroup label="' + esc(g.title) + '">' + items.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (p.id === state.aiConfig.provider ? ' selected' : '') + '>' + esc(aiProvLabel(p)) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }

  function aiStepsHtml(prov) {
    var steps;
    if (prov.id === 'lmstudio') {
      steps = ['Abre <b>LM Studio</b> en tu ordenador.', 'Pulsa <b>Developer</b> y después <b>Start Server</b>.', 'Carga un modelo con visión.', 'Vuelve aquí y pulsa <b>Mejorar con IA</b>.'];
    } else if (prov.id === 'ollama') {
      steps = ['Abre <b>Ollama</b> (o ejecuta <b>ollama serve</b>).', 'Descarga un modelo con visión, por ejemplo <b>qwen2.5vl</b> o <b>llava</b>.', 'Si da error 403, arráncalo con <b>OLLAMA_ORIGINS=chrome-extension://*</b>.', 'Vuelve aquí y pulsa <b>Mejorar con IA</b>.'];
    } else {
      steps = ['Arranca tu servidor y comprueba la dirección en <b>Ajustes de IA</b>.', 'Asegúrate de que sirve un modelo con visión.', 'Vuelve aquí y pulsa <b>Mejorar con IA</b>.'];
    }
    return '<ol class="ai-steps">' + steps.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ol>';
  }

  function aiKeyHtml(prov) {
    if (!(prov.needsKey || prov.keyOptional)) return '';
    var saved = state.aiKeyState === 'saved';
    var host = aiHost(aiBase());
    return '<label class="ai-label" for="va-ai-key">Clave de API' + (prov.keyOptional ? ' (opcional)' : '') + '</label>' +
      (saved ? '<div class="ai-key-ok"><span>✓ Clave guardada en este navegador</span><button class="link-btn" type="button" data-action="ai-key-clear">Borrar</button></div>' : '') +
      (state.aiKeyState === 'other-server' ? '<p class="hint warn">La clave guardada es de otro servidor. Pega la de este.</p>' : '') +
      '<div class="ai-model-row">' +
        // type="text" oculto con CSS: así Chrome no ofrece guardarla como contraseña de Vinted.
        '<input class="text-input ai-secret" id="va-ai-key" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore placeholder="' + (saved ? 'Pega una nueva para cambiarla' : 'Pega tu clave de API') + '">' +
        '<button class="mini-btn" type="button" data-action="ai-key-save"' + (state.aiKeyBusy ? ' disabled' : '') + '>' + (state.aiKeyBusy ? 'Guardando…' : 'Guardar') + '</button>' +
      '</div>' +
      '<p class="hint">Se guarda solo en este navegador y solo se envía a ' + esc(host || 'ese servidor') + '.' + (prov.keyHost ? ' La consigues en ' + esc(prov.keyHost) + '.' : '') + '</p>';
  }

  function aiSectionHtml() {
    var s = state.snapshot;
    if (!s) return '';
    if (state.aiNeedsPermission) return aiPermissionHtml();
    var cfg = state.aiConfig;
    var prov = aiProv();
    var cloud = aiNeedsConsent();
    var host = aiHost(aiBase());
    var nImgs = (s.images || []).length;
    var busy = state.aiLoading || state.aiModelsLoading;
    var btnTxt = state.aiLoading ? 'Mirando las fotos…' : (state.aiModelsLoading ? 'Conectando…' : (state.aiResult ? '✦ Volver a mejorar con IA' : '✦ Mejorar con IA'));

    var html = '<p class="hint" style="margin-top:0">La IA mira tus fotos y completa la descripción. ' +
      (cloud ? 'Usa tu cuenta de ' + esc(prov.name) + ': las fotos se envían a ese servicio.' : 'Funciona en tu ordenador, con ' + esc(prov.name) + '.') + '</p>';
    html += '<div class="ai-actions">' +
      '<button class="btn-ai" type="button" data-action="ai-analyze"' + (busy || !nImgs ? ' disabled' : '') + '>' + btnTxt + '</button>' +
      (state.aiResult && !state.aiLoading ? '<button class="link-btn" type="button" data-action="ai-clear">Quitar</button>' : '') +
    '</div>';
    if (!nImgs) html += '<p class="hint">Añade alguna foto para poder usarla.</p>';

    if (state.aiLoading) {
      html += '<div class="ai-status"><span class="ai-dot busy"></span><span>Puede tardar unos segundos…</span></div>';
    } else if (state.aiError) {
      var isConn = prov.local && /conectar|connect|fetch|ERR_/i.test(state.aiError);
      var showSteps = prov.local && (isConn || /modelo/i.test(state.aiError));
      var msg = isConn && !/modelo/i.test(state.aiError) ? 'No se ha podido conectar con ' + prov.name + '.' : state.aiError;
      html += '<div class="ai-status"><span class="ai-dot err"></span><span>' + esc(msg) + '</span></div>' + (showSteps ? aiStepsHtml(prov) : '');
    } else if (state.aiResult) {
      html += '<div class="ai-status"><span class="ai-dot ok"></span><span>Listo: la descripción ya incluye lo que ha visto la IA. Compruébalo antes de aplicar.</span></div>' +
        '<details class="ai-cfg"><summary>Ver lo que ha detectado</summary>' + aiResultHtml() + '</details>';
    }

    html += '<details class="ai-cfg" id="va-ai-cfg"' + (state.aiSettingsOpen ? ' open' : '') + '>' +
      '<summary>Ajustes de IA</summary>' +
      '<label class="ai-label" for="va-ai-provider">Servicio de IA</label>' +
      '<select class="ai-select" id="va-ai-provider" aria-label="Servicio de IA">' + aiProviderOptions() + '</select>';
    if (prov.editableUrl) {
      html += '<label class="ai-label" for="va-ai-url">Dirección del servidor</label>' +
        '<input class="text-input" id="va-ai-url" type="url" autocomplete="off" spellcheck="false" placeholder="' + esc(prov.baseUrl || 'https://…/v1') + '" value="' + esc(cfg.baseUrl) + '">';
    } else {
      html += '<p class="hint">Servidor: <b>' + esc(host) + '</b></p>';
    }
    html += aiKeyHtml(prov) +
      '<label class="ai-label" for="va-ai-model">Modelo con visión</label>' +
      '<div class="ai-model-row">' +
        '<input class="text-input" id="va-ai-model" list="va-ai-models" autocomplete="off" spellcheck="false" placeholder="' + esc(prov.model || 'Nombre del modelo') + '" value="' + esc(cfg.model) + '">' +
        '<datalist id="va-ai-models">' + aiModelOptions() + '</datalist>' +
        '<button class="mini-btn" type="button" data-action="ai-models"' + (busy ? ' disabled' : '') + '>' + (state.aiModelsLoading ? 'Buscando…' : '↻ Detectar') + '</button>' +
      '</div>';
    html += '<label class="ai-consent"><input type="checkbox" id="va-ai-verify"' + (state.aiVerify ? ' checked' : '') + '> Revisar lo que ve la IA (tarda unos segundos más, pero inventa menos)</label>';
    if (cloud) {
      html += '<div class="ai-privacy"><b>Privacidad:</b> al pulsar «Mejorar con IA», las fotos y el texto de tu anuncio se envían a <b>' + esc(host) + '</b>. Revisa su política de datos y sus costes: pueden cobrarte por uso.</div>' +
        '<label class="ai-consent"><input type="checkbox" id="va-ai-consent"' + (aiConsented() ? ' checked' : '') + '> Lo entiendo y quiero usar este servicio</label>';
    } else {
      html += '<p class="hint">Solo se conecta con tu propio ordenador o tu red: las fotos no salen de ahí.</p>';
    }
    return html + '</details>';
  }

  /* ------------------------------------------------------------------ */
  /* Montaje                                                             */
  /* ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ */
  /* Ancho de la barra lateral (arrastrable y recordado)                 */
  /* ------------------------------------------------------------------ */

  var PANEL_W_DEFAULT = 404;
  var PANEL_W_MIN = 320;
  var PANEL_W_KEY = 'vaPanelWidth';
  var DOCK_KEY = 'vaDocked';

  function clampPanelWidth(w) {
    var max = Math.max(PANEL_W_MIN, Math.min(960, (root.innerWidth || 1200) - 24));
    w = Math.round(Number(w));
    if (!isFinite(w)) w = PANEL_W_DEFAULT;
    return Math.max(PANEL_W_MIN, Math.min(max, w));
  }

  function setPanelWidth(w, persist) {
    state.panelWidth = clampPanelWidth(w);
    if (host) host.style.setProperty('--va-w', state.panelWidth + 'px');
    applyDock();
    if (persist) savePanelWidth(state.panelWidth);
  }

  // chrome.storage.local se comparte entre vinted.es, .fr, .de…; si no está
  // disponible se usa localStorage del sitio.
  function saveSetting(key, val) {
    try {
      if (root.chrome && chrome.storage && chrome.storage.local) { var o = {}; o[key] = val; chrome.storage.local.set(o); return; }
    } catch (e) { /* sigue */ }
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* sin almacenamiento */ }
  }

  function loadSettings(keys, cb) {
    try {
      if (root.chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(keys, function (r) { cb(r || {}); });
        return;
      }
    } catch (e) { /* sigue */ }
    var out = {};
    keys.forEach(function (k) {
      try { var v = localStorage.getItem(k); if (v != null) out[k] = JSON.parse(v); } catch (e) { /* noop */ }
    });
    cb(out);
  }

  function savePanelWidth(w) { saveSetting(PANEL_W_KEY, w); }

  function loadPanelWidth() {
    loadSettings([PANEL_W_KEY, DOCK_KEY], function (r) {
      if (r[DOCK_KEY] === false) state.docked = false;
      if (r[PANEL_W_KEY] != null) setPanelWidth(r[PANEL_W_KEY], false);
      else applyDock();
      syncDockButton();
    });
  }

  // Modo anclado: reserva el ancho de la barra en el margen derecho de <html>, de
  // modo que la página (cabecera incluida) se estrecha y no queda tapada. Al
  // cerrar la barra, o al superponerla, se restaura el margen original.
  function applyDock() {
    var de = document.documentElement;
    if (!de) return;
    var on = !!(state.open && state.docked);
    if (on) {
      if (state.dockPrev === null) {
        state.dockPrev = { v: de.style.getPropertyValue('margin-right'), p: de.style.getPropertyPriority('margin-right') };
      }
      de.style.setProperty('margin-right', (state.panelWidth || PANEL_W_DEFAULT) + 'px', 'important');
    } else if (state.dockPrev !== null) {
      if (state.dockPrev.v) de.style.setProperty('margin-right', state.dockPrev.v, state.dockPrev.p);
      else de.style.removeProperty('margin-right');
      state.dockPrev = null;
    }
  }

  function syncDockButton() {
    var b = shadow && shadow.getElementById('va-dock');
    if (!b) return;
    b.setAttribute('aria-pressed', state.docked ? 'true' : 'false');
    b.title = state.docked ? 'Anclada: la página se hace a un lado. Pulsa para superponerla' : 'Superpuesta: tapa la página. Pulsa para anclarla';
  }

  function setupResizer() {
    var bar = shadow.getElementById('va-resizer');
    if (!bar) return;
    loadPanelWidth();
    var startX = 0, startW = 0;
    function move(ev) { setPanelWidth(startW + (startX - ev.clientX), false); }
    function up(ev) {
      host.classList.remove('va-resizing');
      try { bar.releasePointerCapture(ev.pointerId); } catch (e) { /* noop */ }
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
      savePanelWidth(state.panelWidth || PANEL_W_DEFAULT);
    }
    bar.addEventListener('pointerdown', function (ev) {
      if (ev.button != null && ev.button !== 0) return;
      ev.preventDefault();
      startX = ev.clientX;
      startW = state.panelWidth || PANEL_W_DEFAULT;
      host.classList.add('va-resizing');
      try { bar.setPointerCapture(ev.pointerId); } catch (e) { /* noop */ }
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
      bar.addEventListener('pointercancel', up);
    });
    bar.addEventListener('dblclick', function () { setPanelWidth(PANEL_W_DEFAULT, true); });
    var dockBtn = shadow.getElementById('va-dock');
    if (dockBtn) dockBtn.addEventListener('click', function () {
      state.docked = !state.docked;
      saveSetting(DOCK_KEY, state.docked);
      applyDock();
      syncDockButton();
    });
    bar.addEventListener('keydown', function (ev) {
      var d = ev.key === 'ArrowLeft' ? 24 : (ev.key === 'ArrowRight' ? -24 : 0);
      if (ev.key === 'Home') { setPanelWidth(PANEL_W_DEFAULT, true); ev.preventDefault(); return; }
      if (!d) return;
      ev.preventDefault();
      setPanelWidth((state.panelWidth || PANEL_W_DEFAULT) + d, true);
    });
    root.addEventListener('resize', function () { if (state.panelWidth) setPanelWidth(state.panelWidth, false); });
  }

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
    els.savedCount = shadow.getElementById('va-saved-count');
    els.paneProposal = shadow.getElementById('va-pane-proposal');
    els.paneItems = shadow.getElementById('va-pane-items');
    els.paneSaved = shadow.getElementById('va-pane-saved');
    els.paneCloset = shadow.getElementById('va-pane-closet');
    els.closetCount = shadow.getElementById('va-closet-count');
    els.footInfo = shadow.getElementById('va-foot-info');
    els.reload = shadow.getElementById('va-reload');
    els.applyBtn = shadow.getElementById('va-apply');
    els.toast = shadow.getElementById('va-toast');
    els.content = shadow.querySelector('.content');

    setupResizer();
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
    els.paneSaved.addEventListener('click', onSavedClick);
    shadow.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && state.open) closePanel();
    });

    state.mounted = true;
    pruneDrafts();
    loadAiConfig();
    loadSavedItems();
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
      state.imagesSig = '';
      state.analysisDirty = false;
      state.itemKey = '';
      state.appliedOk = false;
      state.lastThumbSent = '';
      renderAll();
      return;
    }

    var newKey = itemKeyFromUrl(location.href);
    if (newKey !== state.itemKey) state.lastThumbSent = '';
    state.itemKey = newKey;
    state.appliedOk = false;
    state.snapshot = snap;
    state.imageAnalysis = null;
    state.imagesSig = imagesSignature(snap.images || []);
    state.analysisDirty = false;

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
    renderSavedPane();
    renderClosetPane();
    setTab(state.tab, true);
    updateFooter();
  }

  function renderSub() {
    if (!els.sub) return;
    if (state.closet && !state.hasForm) {
      els.sub.textContent = 'Armario · rendimiento de tus anuncios';
      return;
    }
    if (state.itemPage && !state.hasForm) {
      els.sub.textContent = 'Tu anuncio · cópialo para republicarlo';
      return;
    }
    if (!state.snapshot) {
      if (state.hasForm && common.isNewItemUrl(location.href)) els.sub.textContent = 'Artículo nuevo · importa un guardado o sube fotos';
      else els.sub.textContent = state.hasForm ? 'Leyendo formulario…' : 'Abre la edición o publica un artículo nuevo';
      return;
    }
    var t = state.snapshot.title ? ' · ' + state.snapshot.title : '';
    if (t.length > 34) t = t.slice(0, 33) + '…';
    els.sub.textContent = 'Formulario leído' + t;
  }

  function setTab(tab, silent) {
    state.tab = tab === 'items' ? 'items' : (tab === 'saved' ? 'saved' : (tab === 'closet' ? 'closet' : 'proposal'));
    if (!shadow) return;
    for (var i = 0; i < els.tabs.length; i++) {
      var on = els.tabs[i].getAttribute('data-tab') === state.tab;
      els.tabs[i].classList.toggle('active', on);
      els.tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    els.paneProposal.classList.toggle('active', state.tab === 'proposal');
    els.paneItems.classList.toggle('active', state.tab === 'items');
    els.paneSaved.classList.toggle('active', state.tab === 'saved');
    els.paneCloset.classList.toggle('active', state.tab === 'closet');
    if (!silent && els.content) els.content.scrollTop = 0;
    if (state.tab === 'items' && !silent) syncOpenList();
    if (state.tab === 'saved' && !silent) { loadSavedItems(); renderSavedPane(); }
  }

  /* ------------------------------------------------------------------ */
  /* Pestaña «Anuncios»: otras pestañas de Editar o artículo nuevo     */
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
    var title = clean(d.title || state.snapshot.title || '') || untitledFallback();
    var thumb = thumbOf(state.snapshot);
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
        (me ? 'No hay otros anuncios abiertos. Abre otro artículo (para editar o crear) en otra pestaña y aparecerá aquí para saltar a él con un clic.'
            : 'Abre un artículo para editar o crear en otra pestaña y aparecerá aquí.') +
        '</p>';
    }

    html += '<p class="privacy" style="margin-top:12px">Todo se queda en tu navegador.</p>';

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

  /* ------------------------------------------------------------------ */
  /* Pestaña «Guardados»: export local (datos + fotos) e importación     */
  /* ------------------------------------------------------------------ */

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function savedDateLabel(ts) {
    var d = new Date(Number(ts) || 0);
    if (!isFinite(d.getTime()) || !ts) return '';
    return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  // La importación (adjuntar fotos y escribir datos) solo se ofrece en la
  // página de artículo nuevo (o en la demo local). Así no se añaden fotos de
  // un guardado a un anuncio existente por error.
  function isImportContext() {
    if (common.isNewItemUrl(location.href)) return true;
    var h = '';
    try { h = String(location.hostname || ''); } catch (e) { h = ''; }
    return h === '127.0.0.1' || h === 'localhost';
  }

  function normalizeImageType(t) {
    var s = String(t || '').toLowerCase().split(';')[0].trim();
    if (s === 'image/jpg') return 'image/jpeg';
    return s;
  }

  function directFetchPhotoBlob(src) {
    return fetch(src, { credentials: 'omit' }).then(function (r) {
      if (!r.ok) throw new Error('La foto ha respondido ' + r.status + '.');
      return r.blob();
    });
  }

  // Obtiene el Blob de una foto visible en la página:
  //  - blob: / data: se leen directamente en la página;
  //  - https: (CDN de Vinted) se pide al service worker (sin cookies); si no,
  //    se intenta un fetch directo desde la página.
  function photoBlobFromSrc(src) {
    src = String(src || '');
    if (/^blob:/i.test(src) || /^data:image\//i.test(src)) {
      if (/^data:/i.test(src)) {
        try { return Promise.resolve(VA.exports.dataUrlToBlob(src)); }
        catch (e) { return Promise.reject(e); }
      }
      return directFetchPhotoBlob(src);
    }
    if (/^https?:\/\//i.test(src)) {
      return new Promise(function (resolve, reject) {
        if (!getRuntime()) {
          directFetchPhotoBlob(src).then(resolve, function () { reject(new Error('Hace falta la extensión cargada para descargar la foto.')); });
          return;
        }
        sendRuntimeMessage({ type: 'va:fetch-image', url: src }, function (res) {
          if (res && res.ok && res.dataUrl) {
            try { resolve(VA.exports.dataUrlToBlob(res.dataUrl)); }
            catch (e) { reject(new Error('La foto descargada no es válida.')); }
            return;
          }
          var msg = (res && res.code === 'needs-permission')
            ? 'Chrome ha retenido el permiso para leer las fotos de Vinted. Concede el permiso (página de permisos de la extensión) y vuelve a intentarlo.'
            : ((res && res.error) || 'No se ha podido descargar la foto del CDN.');
          directFetchPhotoBlob(src).then(resolve, function () { reject(new Error(msg)); });
        });
      });
    }
    return Promise.reject(new Error('URL de foto no admitida.'));
  }

  function convertPhotoToJpeg(blob) {
    return new Promise(function (resolve, reject) {
      var url = '';
      try { url = URL.createObjectURL(blob); } catch (e) { reject(new Error('No se ha podido leer la foto.')); return; }
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error('La foto está vacía.');
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          var g = canvas.getContext('2d');
          if (!g) throw new Error('No se ha podido preparar la foto.');
          g.fillStyle = '#ffffff';
          g.fillRect(0, 0, w, h);
          g.drawImage(img, 0, 0);
          if (typeof canvas.toBlob === 'function') {
            canvas.toBlob(function (out) {
              try { URL.revokeObjectURL(url); } catch (e) { /* ignorar */ }
              if (out) resolve(out); else reject(new Error('No se ha podido preparar la foto.'));
            }, 'image/jpeg', 0.92);
          } else {
            var data = canvas.toDataURL('image/jpeg', 0.92);
            try { URL.revokeObjectURL(url); } catch (e) { /* ignorar */ }
            resolve(VA.exports.dataUrlToBlob(data));
          }
        } catch (e) {
          try { URL.revokeObjectURL(url); } catch (e2) { /* ignorar */ }
          reject(e);
        }
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (e) { /* ignorar */ }
        reject(new Error('La foto no se ha podido leer.'));
      };
      img.src = url;
    });
  }

  function findPhotoFileInput() {
    var inputs;
    try { inputs = document.querySelectorAll('input[type="file"]'); } catch (e) { return null; }
    var fallback = null;
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      if (el.closest && el.closest('header, nav, footer, [role="banner"], [role="navigation"]')) continue;
      var accept = String(el.getAttribute('accept') || '').toLowerCase();
      if (/image|jpe?g|png|webp|heic/.test(accept)) return el;
      if (!fallback) fallback = el;
    }
    return fallback;
  }

  // Adjunta las fotos guardadas al input file del formulario (como si las
  // eligieras con el selector de archivos) y dispara input/change para que
  // Vinted las suba. El usuario sigue revisando y publicando a mano.
  function attachPhotosToForm(photos) {
    photos = Array.isArray(photos) ? photos : [];
    if (!photos.length) return { ok: false, count: 0, reason: 'empty' };
    var input = findPhotoFileInput();
    if (!input) return { ok: false, count: 0, reason: 'no-input' };
    if (typeof DataTransfer !== 'function') return { ok: false, count: 0, reason: 'no-datatransfer' };
    var dt;
    try { dt = new DataTransfer(); } catch (e) { return { ok: false, count: 0, reason: 'no-datatransfer' }; }
    var added = 0;
    for (var i = 0; i < photos.length; i++) {
      var ph = photos[i];
      var blob = ph && ph.blob;
      if (!blob || typeof blob.size !== 'number') continue;
      var type = normalizeImageType(ph.type || blob.type || 'image/jpeg');
      var name = ph.name || VA.exports.photoName(added, type);
      try {
        dt.items.add(new File([blob], name, { type: type || 'image/jpeg', lastModified: Date.now() }));
        added++;
      } catch (e) { /* foto no válida: se salta */ }
    }
    if (!added) return { ok: false, count: 0, reason: 'empty' };
    try {
      input.files = dt.files;
    } catch (e1) {
      try {
        var desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'files');
        if (desc && typeof desc.set === 'function') desc.set.call(input, dt.files);
        else return { ok: false, count: 0, reason: 'assign' };
      } catch (e2) { return { ok: false, count: 0, reason: 'assign' }; }
    }
    // Vuelve a disparar los eventos que escucha el uploader de Vinted (React).
    try {
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) { /* ignorar */ }
    return { ok: true, count: added };
  }

  // Escribe en el formulario actual los datos de la importación pendiente
  // (título, descripción y precio). La marca y el estado se seleccionan aparte
  // (startSelectsWatcher) cuando aparecen; el resto de desplegables se muestran
  // como referencia.
  function applyPendingImport() {
    var imp = state.pendingImport;
    if (!imp || imp.fieldsApplied || !state.snapshot) return false;
    var d = imp.data || {};
    var changes = {
      title: String(d.title == null ? '' : d.title),
      description: String(d.description == null ? '' : d.description)
    };
    var pv = VA.extract.parsePrice(d.priceRaw || '');
    if (pv != null) changes.price = pv;
    var res = null;
    try { res = VA.apply.applyChanges(changes); } catch (e) { res = null; }
    if (!res || (!res.applied.length && !res.skipped.length)) {
      showToast('No se han podido escribir los datos guardados en el formulario.', 'warn', 5600);
      return false;
    }
    imp.fieldsApplied = true;
    state.pendingImport = null;
    state.appliedOk = false;
    var seq = ++state.applySeq;
    setTimeout(function () {
      if (seq !== state.applySeq || !state.hasForm) return;
      var fresh = VA.extract.readForm();
      if (!fresh) {
        loadFromForm();
        showToast('El formulario ha cambiado mientras se importaba el anuncio.', 'warn', 5600);
        return;
      }
      var failed = [];
      if (changes.title !== undefined && fresh.title !== changes.title) failed.push('título');
      if (changes.description !== undefined && (fresh.description || '') !== changes.description) failed.push('descripción');
      if (changes.price !== undefined && !(fresh.price.value != null && Math.abs(fresh.price.value - changes.price) < 0.005)) failed.push('precio');
      loadFromForm();
      if (state.open) setTab('proposal', true);
      if (failed.length) {
        showToast('Vinted no ha aceptado: ' + failed.join(', ') + '. Revisa esos campos a mano.', 'warn', 6500);
        return;
      }
      showToast('Datos del anuncio guardado escritos ✓ La marca y el estado se rellenan al elegir la categoría; el resto de desplegables, tú.', 'ok', 5600);
    }, 320);
    return true;
  }

  // Marca y estado son desplegables que Vinted solo muestra tras elegir la
  // categoría. Cada segundo comprueba si ya están en la página y, si es así y no
  // estás usando otro desplegable ni escribiendo, los selecciona con los mismos
  // clics que harías tú (un solo intento más un reintento, máximo 5 minutos).
  function startSelectsWatcher() {
    var ref = state.importedRef;
    if (state.selectsTimer) { clearInterval(state.selectsTimer); state.selectsTimer = null; }
    if (!ref || !VA.apply || typeof VA.apply.selectBrand !== 'function') return;
    var d = ref.data || {};
    var tries = {};
    var results = {};
    if (String(d.brand || '').trim()) tries.brand = 0;
    if (String(d.condition || '').trim()) tries.condition = 0;
    if (!Object.keys(tries).length) return;
    var until = Date.now() + 5 * 60 * 1000;
    var busy = false;
    var LABEL = { brand: 'la marca', condition: 'el estado' };

    function stop() { clearInterval(state.selectsTimer); state.selectsTimer = null; }
    function summary() {
      var bad = Object.keys(results).filter(function (k) { return results[k] !== 'applied' && results[k] !== 'skipped'; });
      var good = Object.keys(results).filter(function (k) { return results[k] === 'applied'; });
      if (bad.length) {
        showToast('No he podido seleccionar ' + bad.map(function (k) { return LABEL[k] + ' «' + d[k] + '»'; }).join(' ni ') + ': elígelo a mano.', 'warn', 6500);
      } else if (good.length) {
        showToast('Seleccionado: ' + good.map(function (k) { return k === 'brand' ? 'marca' : 'estado'; }).join(' y ') + ' ✓', 'ok', 4200);
      }
    }
    function otherDropdownOpen() {
      return !!document.querySelector('[data-testid="input-dropdown-save-button"], [data-testid$="dropdown-close-button"], #catalog-search-input');
    }
    function userTyping() {
      var a = document.activeElement;
      return !!(a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName)));
    }

    state.selectsTimer = setInterval(function () {
      if (state.importedRef !== ref || !state.hasForm || Date.now() > until) {
        stop();
        if (state.importedRef === ref) summary();
        return;
      }
      if (busy) return;
      var pending = Object.keys(tries).filter(function (k) { return !results[k]; });
      if (!pending.length) { stop(); summary(); return; }
      var key = pending[0];
      if (!VA.extract.getField(key)) return;            // la categoría aún no está elegida
      if (otherDropdownOpen() || userTyping()) return;
      busy = true;
      var fn = key === 'brand' ? VA.apply.selectBrand : VA.apply.selectCondition;
      var next = function (r) {
        busy = false;
        if (r === 'applied' || r === 'skipped') results[key] = r;
        else if (++tries[key] >= 2) results[key] = r;
      };
      fn(d[key]).then(next, function () { next('failed'); });
    }, 1000);
  }

  function importSavedItem(id) {
    if (!isImportContext()) {
      showToast('Para cargar un anuncio guardado, pulsa «Vender» y abre esta sidebar en la página de artículo nuevo.', 'warn', 5600);
      return;
    }
    var rec = null;
    for (var i = 0; i < state.savedItems.length; i++) {
      if (state.savedItems[i] && state.savedItems[i].id === id) { rec = state.savedItems[i]; break; }
    }
    if (!rec) { showToast('Ese anuncio guardado ya no está disponible.', 'warn'); loadSavedItems(); return; }
    if (state.exporting) return;
    var warns = VA.exports.republishWarnings(rec, state.savedItems);
    if (warns.length) {
      var okGo = false;
      try { okGo = typeof root.confirm === 'function' ? root.confirm(warns.join('\n\n') + '\n\nLa extensión no publica nada por ti, pero la decisión es tuya. ¿Cargarlo de todos modos?') : true; } catch (e) { okGo = true; }
      if (!okGo) return;
    }
    // Registra la carga (solo en local) para poder avisar si se repite.
    rec.importedAt = VA.exports.importHistory(rec).concat([Date.now()]).slice(-20);
    VA.exports.saveRecord(rec).then(function () { renderSavedPane(); }, function () { /* sin historial: no bloquea */ });
    var photos = Array.isArray(rec.photos) ? rec.photos : [];
    state.pendingImport = { id: rec.id, data: rec.data || {}, photos: photos, photosAttached: false, fieldsApplied: false };
    state.importedRef = { id: rec.id, data: rec.data || {}, at: Date.now() };
    startSelectsWatcher();
    var photoRes = { ok: false, count: 0 };
    if (photos.length) {
      photoRes = attachPhotosToForm(photos);
      state.pendingImport.photosAttached = photoRes.ok;
    }
    var msg = [];
    if (photoRes.ok) msg.push(photoRes.count === 1 ? '1 foto adjuntada' : photoRes.count + ' fotos adjuntadas');
    else if (photos.length) msg.push('no se ha encontrado el selector de fotos en esta página');
    if (state.snapshot) {
      applyPendingImport();
    } else {
      msg.push('los datos se escribirán cuando aparezca el formulario de título y descripción');
    }
    renderSavedPane();
    if (msg.length) showToast(msg.join(' · '), photoRes.ok || !photos.length ? 'ok' : 'warn', 5600);
  }

  function exportCurrentItem() {
    if (state.exporting) return;
    var fromPage = !!(state.itemPage && !state.hasForm);
    if (!fromPage && !state.snapshot) { showToast('Abre la edición de un anuncio para poder guardarlo.', 'warn'); return; }
    if (!VA.exports || typeof VA.exports.saveRecord !== 'function') {
      showToast('El almacén local de la extensión no está disponible.', 'warn');
      return;
    }
    var snap = null;
    var images = [];
    var pageId = '';
    if (fromPage) {
      var pg = null;
      try { pg = VA.itempage.readItemPage(document); } catch (e) { pg = null; }
      if (!pg) { showToast('No he podido leer los datos de este anuncio en la página.', 'warn', 5200); return; }
      snap = pg.snapshot;
      images = pg.images.slice(0, VA.exports.MAX_EXPORT_PHOTOS || 20);
      var idm = String(location.pathname).match(/items\/(\d+)/);
      pageId = idm ? 'item-' + idm[1] : '';
    } else {
      snap = VA.extract.readForm() || state.snapshot;
      try { images = VA.extract.readImages(document).slice(0, VA.exports.MAX_EXPORT_PHOTOS || 20); } catch (e) { images = []; }
    }
    state.exporting = true;
    state.exportError = '';
    state.exportProgress = images.length ? 'Preparando fotos…' : 'Guardando datos…';
    renderSavedPane();

    var photos = [];
    var failures = 0;
    var lastError = '';
    var idx = 0;

    function setProgress(txt) {
      state.exportProgress = txt;
      var lbl = shadow && shadow.querySelector('[data-saved-export]');
      if (lbl) lbl.textContent = txt;
    }

    function nextPhoto() {
      if (idx >= images.length) return Promise.resolve();
      var i = idx++;
      var im = images[i] || {};
      setProgress('Guardando foto ' + (i + 1) + ' de ' + images.length + '…');
      return photoBlobFromSrc(im.src).then(function (blob) {
        var type = normalizeImageType(blob && blob.type);
        if (!/^image\/(jpeg|png|webp)$/i.test(type)) {
          return convertPhotoToJpeg(blob).then(function (jpeg) {
            photos.push({
              name: VA.exports.photoName(photos.length, 'image/jpeg'),
              type: 'image/jpeg',
              blob: jpeg,
              width: im.width || 0,
              height: im.height || 0
            });
          }, function (err) {
            failures++;
            lastError = String((err && err.message) || err || '');
          });
        }
        photos.push({
          name: VA.exports.photoName(photos.length, type),
          type: type,
          blob: blob,
          width: im.width || 0,
          height: im.height || 0
        });
      }, function (err) {
        failures++;
        lastError = String((err && err.message) || err || '');
      }).then(nextPhoto);
    }

    nextPhoto().then(function () {
      var now = Date.now();
      var record = {
        id: 'exp-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8),
        createdAt: now,
        updatedAt: now,
        sourceItemId: pageId || (/^item-/.test(state.itemKey) ? state.itemKey : ''),
        sourceUrl: location.href,
        data: VA.exports.buildDataFromSnapshot(snap),
        photos: photos,
        skippedPhotos: failures
      };
      return VA.exports.saveRecord(record).then(function () { return record; });
    }).then(function (record) {
      state.exporting = false;
      state.exportProgress = '';
      state.exportError = '';
      var n = record.photos.length;
      var msg = 'Anuncio guardado: ' + n + (n === 1 ? ' foto' : ' fotos') + (failures ? ' · ' + failures + ' foto(s) no se han podido leer' : '') + '.';
      showToast(msg, failures ? 'warn' : 'ok', 5400);
      loadSavedItems();
    }, function (err) {
      state.exporting = false;
      state.exportProgress = '';
      state.exportError = 'No se ha podido guardar el anuncio: ' + String((err && err.message) || err || 'error') + (lastError ? ' (' + lastError + ')' : '');
      renderSavedPane();
      showToast(state.exportError, 'warn', 6000);
    });
  }

  function loadSavedItems() {
    if (!VA.exports || typeof VA.exports.listSaved !== 'function') return;
    if (state.savedLoading) return;
    state.savedLoading = true;
    state.savedError = '';
    VA.exports.listSaved().then(function (items) {
      state.savedLoading = false;
      state.savedLoaded = true;
      state.savedItems = Array.isArray(items) ? items : [];
      renderSavedPane();
    }, function (err) {
      state.savedLoading = false;
      state.savedLoaded = true;
      state.savedError = 'No se han podido leer los anuncios guardados: ' + String((err && err.message) || err || 'error');
      renderSavedPane();
    });
  }

  function deleteSavedItem(id) {
    if (!id || state.exporting) return;
    var rec = null;
    for (var i = 0; i < state.savedItems.length; i++) {
      if (state.savedItems[i] && state.savedItems[i].id === id) { rec = state.savedItems[i]; break; }
    }
    var label = rec && rec.data && rec.data.title ? '«' + rec.data.title + '»' : 'este anuncio guardado';
    var ok = true;
    try { ok = typeof root.confirm === 'function' ? root.confirm('¿Borrar ' + label + '? Se eliminarán también sus fotos guardadas en este navegador.') : true; } catch (e) { ok = true; }
    if (!ok) return;
    VA.exports.removeSaved(id).then(function () {
      state.savedItems = state.savedItems.filter(function (it) { return it && it.id !== id; });
      if (state.importedRef && state.importedRef.id === id) state.importedRef = null;
      if (state.pendingImport && state.pendingImport.id === id) state.pendingImport = null;
      renderSavedPane();
      showToast('Anuncio guardado eliminado', 'info');
    }, function (err) {
      showToast('No se ha podido borrar: ' + String((err && err.message) || err || 'error'), 'warn', 5200);
    });
  }

  function deleteAllSavedItems() {
    var n = state.savedItems.length;
    if (!n || state.exporting) return;
    var ok = true;
    try { ok = typeof root.confirm === 'function' ? root.confirm('¿Borrar los ' + n + ' anuncios guardados? Se eliminarán también todas sus fotos guardadas en este navegador. No se puede deshacer.') : true; } catch (e) { ok = true; }
    if (!ok) return;
    VA.exports.clearSaved().then(function () {
      state.savedItems = [];
      state.importedRef = null;
      state.pendingImport = null;
      renderSavedPane();
      showToast('Anuncios guardados eliminados', 'info');
    }, function (err) {
      showToast('No se ha podido borrar: ' + String((err && err.message) || err || 'error'), 'warn', 5200);
    });
  }

  function savedFieldsHtml(d) {
    d = d || {};
    var rows = [
      ['Categoría', d.category], ['Marca', d.brand], ['Talla', d.size],
      ['Estado', d.condition], ['Color', d.color], ['Material', d.material]
    ];
    (d.extras || []).forEach(function (ex) {
      if (ex && ex.value) rows.push([ex.label || 'Extra', ex.value]);
    });
    return rows.filter(function (r) { return r[1]; }).map(function (r) {
      return '<span class="saved-field"><b>' + esc(r[0]) + ':</b> ' + esc(r[1]) + '</span>';
    }).join('');
  }

  function renderImportedRef() {
    var ref = state.importedRef;
    if (!ref || !ref.data) return '';
    var fields = savedFieldsHtml(ref.data);
    if (!fields) return '';
    return '<div class="saved-ref"><b>Te falta elegir en Vinted</b>' +
      '<span class="hint" style="margin:0">Título, descripción y precio ya están puestos; marca y estado se eligen solos al escoger la categoría. Categoría, talla, color y material elígelos tú:</span>' +
      '<div class="saved-fields">' + fields + '</div></div>';
  }

  function savedCardHtml(rec) {
    var d = rec.data || {};
    var photos = Array.isArray(rec.photos) ? rec.photos : [];
    var meta = [];
    meta.push(photos.length === 1 ? '1 foto' : photos.length + ' fotos');
    if (rec.skippedPhotos) meta.push(rec.skippedPhotos + ' sin leer');
    var nImp = VA.exports.importHistory(rec).length;
    if (nImp) meta.push('cargado ' + (nImp === 1 ? '1 vez' : nImp + ' veces'));
    meta.push(VA.exports.formatBytes(VA.exports.recordBytes(rec)));
    var date = savedDateLabel(rec.updatedAt || rec.createdAt);
    if (date) meta.push(date);
    var fields = savedFieldsHtml(d);
    var desc = String(d.description || '');
    var canImport = isImportContext();
    return '<div class="saved-card" data-saved-id="' + esc(rec.id) + '">' +
      '<div class="saved-title">' + esc(d.title || 'Sin título') + (d.priceRaw ? ' <span style="font-weight:500;color:#5f7379">· ' + esc(d.priceRaw) + '</span>' : '') + '</div>' +
      '<div class="saved-meta">' + esc(meta.join(' · ')) + '</div>' +
      (desc ? '<div class="saved-desc">' + esc(desc.slice(0, 180)) + (desc.length > 180 ? '…' : '') + '</div>' : '') +
      (fields ? '<div class="saved-fields">' + fields + '</div>' : '') +
      '<div class="saved-card-actions">' +
        (canImport ? '<button class="btn-export" type="button" data-saved-import="' + esc(rec.id) + '"' + (state.exporting ? ' disabled' : '') + '>Cargar en este artículo nuevo</button>' : '') +
        '<button class="link-btn" type="button" data-saved-remove="' + esc(rec.id) + '"' + (state.exporting ? ' disabled' : '') + '>Borrar</button>' +
      '</div>' +
    '</div>';
  }

  function renderSavedPane() {
    var pane = els.paneSaved;
    if (!pane) return;
    if (els.savedCount) els.savedCount.textContent = state.savedItems && state.savedItems.length ? String(state.savedItems.length) : '';
    var btnTxt = state.exporting ? (state.exportProgress || 'Guardando…') : 'Guardar este anuncio (datos + fotos)';
    var html = '<div class="section">' +
      '<h3>Copiar este anuncio para republicarlo</h3>' +
      '<p class="hint" style="margin-top:0">Guarda el anuncio (datos y fotos) en tu navegador para no tener que descargar las fotos a mano. <b>Úsalo solo con anuncios concretos:</b> Vinted no permite borrar y volver a publicar el mismo artículo varias veces ni en bloque.</p>' +
      '<div class="saved-actions">' +
        '<button class="btn-export" type="button" data-saved-export' + ((!state.snapshot && !(state.itemPage && !state.hasForm)) || state.exporting ? ' disabled' : '') + '>' + esc(state.itemPage && !state.hasForm && !state.exporting ? 'Copiar anuncio (datos + fotos)' : btnTxt) + '</button>' +
        (!state.snapshot && !(state.itemPage && !state.hasForm) ? '<span class="hint" style="margin:0">Abre la edición de un anuncio (o espera a que aparezca el formulario) para poder guardarlo.</span>' : '') +
      '</div>' +
      (state.exportError ? '<p class="hint" style="color:#b42318">' + esc(state.exportError) + '</p>' : '') +
      renderImportedRef() +
    '</div>' +
    '<div class="items-head"><h3>Anuncios guardados (' + state.savedItems.length + ')</h3>' +
      (state.savedLoaded ? '<button class="link-btn" type="button" data-saved-refresh>↻ Actualizar</button>' : '') +
      (state.savedItems.length ? '<button class="link-btn" type="button" data-saved-clear' + (state.exporting ? ' disabled' : '') + '>Borrar todos</button>' : '') +
    '</div>';
    if (state.savedLoading && !state.savedLoaded) {
      html += '<div class="empty">Leyendo anuncios guardados…</div>';
    } else if (state.savedError) {
      html += '<div class="empty">' + esc(state.savedError) + '</div>';
    } else if (!state.savedItems.length) {
      html += '<div class="empty">Aún no has guardado ningún anuncio. Abre uno tuyo y pulsa aquí «Copiar anuncio».</div>';
    } else {
      html += state.savedItems.map(savedCardHtml).join('');
    }
    if (!isImportContext() && state.savedItems.length) {
      html += '<p class="hint">Para publicarlo de nuevo: pulsa <b>Vender</b> en Vinted, abre esta barra y elige «Cargar en este artículo nuevo».</p>';
    }
    html += '<p class="privacy" style="margin-top:12px">Lo guardado se queda solo en este navegador. No se envía a ningún sitio.</p>';
    pane.innerHTML = html;
  }

  function onSavedClick(ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
    if (!btn || btn.disabled) return;
    if (btn.hasAttribute('data-saved-export')) { exportCurrentItem(); return; }
    if (btn.hasAttribute('data-saved-refresh')) { loadSavedItems(); return; }
    if (btn.hasAttribute('data-saved-clear')) { deleteAllSavedItems(); return; }
    var removeId = btn.getAttribute('data-saved-remove');
    if (removeId) { deleteSavedItem(removeId); return; }
    var importId = btn.getAttribute('data-saved-import');
    if (importId) { importSavedItem(importId); }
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

    // Solo los avisos que importan (máximo 3), en frases cortas.
    var important = VA.analyze.importantInsights(VA.analyze.buildInsights(s, p, ia, state.aiResult), 3);
    var insHtml = important.map(function (it) {
      var glyph = it.level === 'warn' ? '!' : '✦';
      return '<li class="ins ' + esc(it.level) + '"><span class="ins-ic">' + glyph + '</span><span>' + esc(it.text) + '</span></li>';
    }).join('');

    pane.innerHTML =
      (insHtml ? '<div class="section"><h3>Revisa antes de aplicar</h3><ul class="ins-list">' + insHtml + '</ul></div>' : '') +
      '<div class="section" id="va-ai-section"><h3>Mejorar con IA</h3>' + aiSectionHtml() + '</div>';
  }

  function renderProposalPane() {
    var pane = els.paneProposal;
    var s = state.snapshot, p = state.proposal;
    if (!pane) return;
    if (!s || !p) {
      pane.innerHTML = '<div class="empty">Aún no hay datos. Abre la edición de un artículo o crea uno nuevo y pulsa «↻ Actualizar».</div>';
      updateFooter();
      return;
    }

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
        '<span class="hint" style="margin:0">Propuesta para tu anuncio</span>' +
        '<button class="link-btn" type="button" data-action="regen" title="Volver a generar la propuesta a partir de los datos del formulario">↺ Volver a generar</button>' +
      '</div>' +

      '<div class="field">' +
        '<div class="frow"><label class="flabel" for="va-title">Título</label><span class="counter" id="va-title-count"></span></div>' +
        '<input class="text-input" id="va-title" type="text" maxlength="' + TITLE_MAX + '" autocomplete="off" spellcheck="false" value="' + esc(p.title) + '">' +
      '</div>' +

      '<div class="field">' +
        '<div class="frow"><label class="flabel" for="va-desc">Descripción</label><span class="counter" id="va-desc-count"></span></div>' +
        '<textarea class="textarea" id="va-desc" maxlength="' + DESC_MAX + '" rows="11" spellcheck="true">' + esc(p.description) + '</textarea>' +
        '<div class="chips" id="va-tag-chips" aria-label="Hashtags sugeridos">' + (tagChips || '<span class="nodata">Sin hashtags sugeridos</span>') + '</div>' +
        '<p class="hint">Pulsa un hashtag para añadirlo o quitarlo.</p>' +
      '</div>' +

      '<div class="field">' +
        '<div class="frow"><label class="flabel" for="va-price">Precio</label><span class="hint" id="va-price-current" style="margin:0">Actual en Vinted: ' + esc(s.price.raw || '—') + '</span></div>' +
        '<div class="price-row">' +
          '<input class="text-input price-input" id="va-price" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00 €" value="' + esc(s.price.raw || '') + '">' +
          (priceChips ? '<div class="chips" id="va-price-chips" aria-label="Precios recomendados por Vinted">' + priceChips + '</div>' : '') +
        '</div>' +
        '<p class="note" id="va-price-note">' + esc(p.price.reason || '') + '</p>' +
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
    info.textContent = 'Se escribirá en el formulario. Luego revisa y guarda en Vinted.';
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
    if (action === 'ai-key-save') { saveAiKey(); return; }
    if (action === 'ai-key-clear') { clearAiKey(); return; }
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
    if (t.id === 'va-ai-provider') {
      saveAiConfig();                                   // guarda la dirección y el modelo del servicio anterior
      state.aiConfig.provider = VA.ai.getProvider(t.value).id;
      applyAiProfile();
      state.aiModels = [];
      state.aiError = '';
      state.aiNeedsPermission = false;
      state.aiSettingsOpen = true;
      saveAiConfig();
      refreshAiKeyState();
      renderAnalysisPane();
      return;
    }
    if (t.id === 'va-ai-verify') {
      state.aiVerify = !!t.checked;
      saveAiConfig();
      state.aiSettingsOpen = true;
      renderAnalysisPane();
      return;
    }
    if (t.id === 'va-ai-consent') {
      if (aiBase()) state.aiConsent[aiConsentKey()] = !!t.checked;
      if (t.checked) state.aiError = '';
      saveAiConfig();
      state.aiSettingsOpen = true;
      renderAnalysisPane();
      return;
    }
    if (t.id === 'va-ai-url') {
      var base = VA.ai.resolveBaseUrl(t.value, aiProv().baseUrl);
      // Si lo escrito no es una URL válida, se conserva tal cual para que el usuario lo corrija.
      state.aiConfig.baseUrl = base || t.value.trim();
      saveAiConfig();
      refreshAiKeyState();
      if (base !== t.value.trim()) {
        renderAnalysisPane();
        var again = shadow && shadow.getElementById('va-ai-cfg');
        if (again) again.open = true;
      }
      return;
    }
    if (t.id === 'va-ai-model') {
      state.aiConfig.model = t.value.trim();
      saveAiConfig();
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
      if (pn) pn.textContent = state.proposal.price.reason || '';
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
    applyDock();
    bindRuntimeMessages();
    loadSavedItems();
    if (!state.snapshot) {
      loadFromForm();
      // En el paso de fotos de un artículo nuevo no hay formulario de texto:
      // se abre directamente la pestaña «Guardados» para poder importar.
      if (!state.snapshot && common.isNewItemUrl(location.href) && state.tab === 'proposal') setTab('saved', true);
      renderSavedPane();
    } else {
      syncOpenList();
      refreshDynamicMedia();
      if (state.analysisDirty) { state.analysisDirty = false; renderAnalysisPane(); }
      renderSavedPane();
    }
  }

  function closePanel() {
    state.open = false;
    if (host) host.classList.remove('va-open');
    applyDock();
    stopAiPermissionWatch();
    persistDraft();
  }

  // Limpia el estado ligado al formulario (no la clave de artículo nuevo ni
  // una importación pendiente de fotos entre pasos).
  function cleanupFormState() {
    if (state.snapshot) persistDraft();
    clearTimeout(state.persistTimer);
    clearTimeout(state.syncTimer);
    state.imageSeq++;
    state.snapshot = null;
    state.proposal = null;
    state.imageAnalysis = null;
    state.imagesSig = '';
    state.analysisDirty = false;
    state.itemKey = '';
    state.appliedOk = false;
    state.lastThumbSent = '';
    state.exportError = '';
    resetAiRun();
  }

  /* ------------------------------------------------------------------ */
  /* Armario: rendimiento de los anuncios cargados (visitas y favoritos) */
  /* ------------------------------------------------------------------ */

  function syncHostClasses() {
    if (!host) return;
    host.classList.toggle('va-has-form', !!(state.hasForm || state.closet || state.itemPage));
    host.classList.toggle('va-itempage', !!(state.itemPage && !state.hasForm));
    host.classList.toggle('va-closet', !!(state.closet && !state.hasForm));
  }

  function perfCardHtml(c) {
    var meta = [];
    if (c.price) meta.push(c.price);
    meta.push(c.views + (c.views === 1 ? ' visita' : ' visitas'));
    meta.push(c.likes + (c.likes === 1 ? ' favorito' : ' favoritos'));
    return '<div class="old-card"><div class="old-thumb">' + (c.thumb ? '<img src="' + esc(c.thumb) + '" alt="" referrerpolicy="no-referrer" loading="lazy">' : '') + '</div>' +
      '<div class="old-body"><div class="old-title">' + esc(c.title) + '</div>' +
      '<div class="old-meta">' + esc(meta.join(' · ')) + '</div>' +
      '<a class="old-link" href="' + esc(c.href) + '">Abrir anuncio →</a></div></div>';
  }

  function renderClosetPane() {
    var pane = els.paneCloset;
    if (!pane) return;
    var rep = state.closetReport;
    if (els.closetCount) els.closetCount.textContent = rep && rep.still.length ? String(rep.still.length) : '';
    if (!state.closet) { pane.innerHTML = ''; return; }
    if (!rep || !rep.total) {
      pane.innerHTML = '<div class="empty">No se ven anuncios activos en esta página. Abre la pestaña «Activos» de tu armario.</div>';
      return;
    }
    var html = '<div class="perf-grid">' +
      '<div class="perf-cell"><b>' + rep.total + '</b><span>anuncios cargados</span></div>' +
      '<div class="perf-cell"><b>' + rep.views + '</b><span>visitas (media ' + esc(String(rep.avgViews).replace('.', ',')) + ')</span></div>' +
      '<div class="perf-cell"><b>' + rep.likes + '</b><span>favoritos</span></div></div>';
    html += '<div class="items-head"><h3>Sin movimiento (' + rep.still.length + ')</h3><span class="hint">0 visitas y 0 favoritos</span></div>';
    html += rep.still.length ? rep.still.map(perfCardHtml).join('') : '<div class="empty">Todos los anuncios cargados tienen alguna visita o favorito.</div>';
    html += '<div class="items-head" style="margin-top:14px"><h3>Los que más se mueven</h3></div>';
    html += rep.top.length ? rep.top.map(perfCardHtml).join('') : '<div class="empty">Todavía no hay visitas ni favoritos en los anuncios cargados.</div>';
    html += '<p class="hint">Vinted carga el armario de 20 en 20: <b>baja hasta el final de la página</b> para que se incluyan los demás en el resumen. Las visitas y favoritos son los que Vinted ya muestra en cada tarjeta.</p>' +
      '<p class="privacy" style="margin-top:12px">Solo lee la página que tienes abierta. No publica ni borra nada por ti.</p>';
    pane.innerHTML = html;
  }

  // Se llama desde el bucle del content script: solo vuelve a pintar si ha
  // cambiado lo cargado o sus cifras (carga infinita al bajar).
  function refreshCloset() {
    if (!state.closet || !state.mounted) return;
    var rep = VA.closet.buildReport(VA.closet.readCards(document));
    var sig = rep.total + '|' + rep.views + '|' + rep.likes + '|' + rep.still.length;
    if (sig === state.closetSig) return;
    state.closetSig = sig;
    state.closetReport = rep;
    renderClosetPane();
  }

  function setClosetMode(on) {
    on = !!on;
    if (on === state.closet) { if (on) refreshCloset(); return; }
    state.closet = on;
    if (on) {
      state.closetSig = '';
      state.closetReport = null;
      if (!state.hasForm) state.tab = 'closet';
    } else {
      state.closetReport = null;
      if (state.tab === 'closet') state.tab = 'proposal';
    }
    syncHostClasses();
    if (!state.mounted) return;
    if (on) refreshCloset();
    renderAll();
  }

  // Página pública de un anuncio propio: permite copiarlo sin abrir la edición.
  function setItemPageMode(on) {
    on = !!on;
    if (on === state.itemPage) return;
    state.itemPage = on;
    if (on && !state.hasForm) state.tab = 'saved';
    else if (!on && state.tab === 'saved' && !state.hasForm) state.tab = 'proposal';
    syncHostClasses();
    if (!state.mounted) return;
    if (on) loadSavedItems();
    renderAll();
  }

  function setHasForm(has) {
    has = !!has;
    var was = state.hasForm;
    state.hasForm = has;
    syncHostClasses();
    if (has) {
      if (!state.snapshot) loadFromForm();
      if (state.open) { renderAll(); loadSavedItems(); }
    } else if (was) {
      cleanupFormState();
      state.newItemKey = '';
      state.pendingImport = null;
      state.importedRef = null;
      leaveOpenList();
      if (state.open) renderAll();
    }
  }

  // La página sigue activa (p. ej. /items/new) pero el formulario de texto
  // aparece o desaparece al cambiar de paso.
  function setFormAvailable(has) {
    has = !!has;
    if (!state.hasForm) return;
    if (has) {
      if (!state.snapshot) loadFromForm();
      var imp = state.pendingImport;
      if (imp && !imp.fieldsApplied) {
        setTimeout(function () {
          if (!state.hasForm || !state.snapshot || state.pendingImport !== imp || imp.fieldsApplied) return;
          applyPendingImport();
        }, 220);
      }
    } else if (state.snapshot) {
      cleanupFormState();
      if (state.open) renderAll();
      else renderSavedPane();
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
    setFormAvailable: setFormAvailable,
    setClosetMode: setClosetMode,
    setItemPageMode: setItemPageMode,
    refreshCloset: refreshCloset,
    onUrlChange: onUrlChange,
    refreshDynamicMedia: refreshDynamicMedia
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
