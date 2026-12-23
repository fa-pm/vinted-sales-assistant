'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// Entorno falso de chrome.* para probar el service worker en Node sin navegador.
let onRemovedListener = null;
function makeChrome() {
  const store = {};
  const sent = [];
  const focused = [];
  const env = {
    store,
    sent,
    focused,
    hostPermissionsGranted: true, // Chrome puede retener los permisos de host de la IA local
    createdTabs: [],
    chrome: {
      runtime: {
        lastError: null,
        onMessage: { addListener() {} },
        onStartup: { addListener() {} },
        getURL(p) { return 'chrome-extension://testid/' + p; }
      },
      permissions: {
        contains(query, cb) { cb(env.hostPermissionsGranted); }
      },
      storage: {
        session: {
          get(key, cb) {
            const v = store[key];
            cb({ [key]: v === undefined ? undefined : JSON.parse(JSON.stringify(v)) });
          },
          set(obj, cb) {
            Object.keys(obj).forEach((k) => { store[k] = JSON.parse(JSON.stringify(obj[k])); });
            if (cb) cb();
          },
          remove(key) { delete store[key]; }
        }
      },
      tabs: {
        onRemoved: { addListener(fn) { onRemovedListener = fn; } },
        sendMessage(tabId, msg, cb) {
          sent.push({ tabId, msg });
          if (cb) cb();
        },
        create(info, cb) {
          env.createdTabs.push(info);
          if (cb) cb({ id: 999, url: info.url });
        },
        update(tabId, info, cb) {
          focused.push({ tabId, info });
          if (cb) cb({ id: tabId, windowId: 7 });
        }
      },
      windows: {
        update(windowId, info, cb) {
          focused.push({ windowId, info });
          if (cb) cb();
        }
      }
    }
  };
  return env;
}

let bg;
let env;

test.beforeEach(() => {
  env = makeChrome();
  global.chrome = env.chrome;
  if (!bg) bg = require('../background.js');
});

function send(msg, sender) {
  return new Promise((resolve) => {
    bg.handleMessage(msg, sender || {}, (res) => resolve(res));
  });
}

function hello(tabId, item) {
  return send({ type: 'va:hello', item: Object.assign({ active: true, itemKey: 'item-' + tabId, url: 'https://www.vinted.es/items/' + tabId + '/edit', title: 'Anuncio ' + tabId, changes: 0, status: 'clean' }, item) }, { tab: { id: tabId, windowId: 1 } });
}

test('varios anuncios: cada pestaña se registra y las demás reciben la lista', async () => {
  const r1 = await hello(11, { title: 'Mochila negra', changes: 2, status: 'pending', thumbnail: 'https://img/1.jpg' });
  assert.equal(r1.tabId, 11);
  assert.equal(r1.items.length, 1);
  assert.equal(r1.items[0].title, 'Mochila negra');
  assert.equal(r1.items[0].changes, 2);
  assert.equal(r1.items[0].status, 'pending');

  const r2 = await hello(22, { title: 'Zapatillas blancas', changes: 0, status: 'clean', thumbnail: 'https://img/2.jpg' });
  assert.deepEqual(r2.items.map((it) => it.tabId), [11, 22]);

  // La pestaña 11 recibe la lista actualizada; la 22 (emisora) no se mensajea a sí misma.
  assert.equal(env.sent.length, 1);
  assert.equal(env.sent[0].tabId, 11);
  assert.equal(env.sent[0].msg.type, 'va:open-items');
  assert.deepEqual(env.sent[0].msg.items.map((it) => it.tabId), [11, 22]);
});

test('actualizar una pestaña no duplica la entrada ni pierde la miniatura', async () => {
  await hello(11, { title: 'Mochila negra', changes: 2, status: 'pending', thumbnail: 'https://img/1.jpg' });
  // Segundo mensaje sin miniatura (solo se envía cuando cambia)
  const r = await hello(11, { title: 'Mochila negra Primark', changes: 1, status: 'pending' });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].title, 'Mochila negra Primark');
  assert.equal(r.items[0].changes, 1);
  assert.equal(r.items[0].thumbnail, 'https://img/1.jpg');
});

test('salir de la edición o cerrar la pestaña quita el anuncio de la lista', async () => {
  await hello(11, { title: 'A' });
  await hello(22, { title: 'B' });

  const left = await send({ type: 'va:leave' }, { tab: { id: 11, windowId: 1 } });
  assert.equal(left.ok, true);
  let list = await send({ type: 'va:list' }, { tab: { id: 11 } });
  assert.deepEqual(list.items.map((it) => it.tabId), [22]);

  // Cierre de pestaña (chrome.tabs.onRemoved): el service worker lo quita solo.
  assert.equal(typeof onRemovedListener, 'function');
  onRemovedListener(22);
  await new Promise((r) => setTimeout(r, 0));
  list = await send({ type: 'va:list' }, { tab: { id: 11 } });
  assert.deepEqual(list.items, []);
});

test('varios anuncios abiertos a la vez: registros simultáneos no se pisan (cola de la lista)', async () => {
  // Almacenamiento asíncrono realista: sin cola, varias pestañas que leen a la vez
  // y escriben después se pisan y solo sobreviven 2 o 3 anuncios.
  const store = {};
  const delay = (fn) => setTimeout(fn, 5);
  global.chrome = {
    runtime: {
      lastError: null,
      onMessage: { addListener() {} },
      onStartup: { addListener() {} },
      getURL(p) { return 'chrome-extension://testid/' + p; }
    },
    permissions: { contains(q, cb) { cb(true); } },
    storage: {
      session: {
        get(key, cb) {
          const snap = store[key];
          delay(() => cb({ [key]: snap === undefined ? undefined : JSON.parse(JSON.stringify(snap)) }));
        },
        set(obj, cb) {
          delay(() => {
            Object.keys(obj).forEach((k) => { store[k] = JSON.parse(JSON.stringify(obj[k])); });
            if (cb) cb();
          });
        },
        remove(key) { delete store[key]; }
      }
    },
    tabs: {
      onRemoved: { addListener() {} },
      sendMessage(tabId, msg, cb) { if (cb) setTimeout(cb, 0); },
      update(tabId, info, cb) { if (cb) cb({ id: tabId, windowId: 1 }); },
      create(info, cb) { if (cb) cb({ id: 999, url: info.url }); }
    },
    windows: { update(windowId, info, cb) { if (cb) cb(); } }
  };

  const results = await Promise.all([1, 2, 3, 4, 5].map((n) => hello(100 + n, { title: 'Anuncio ' + n })));
  const last = results[results.length - 1];
  assert.deepEqual(last.items.map((it) => it.tabId), [101, 102, 103, 104, 105]);

  const list = await send({ type: 'va:list' }, { tab: { id: 999 } });
  assert.deepEqual(list.items.map((it) => it.tabId), [101, 102, 103, 104, 105]);

  // Quitar una pestaña mientras otras siguen latiendo tampoco pierde las demás.
  await Promise.all([
    send({ type: 'va:leave' }, { tab: { id: 103 } }),
    hello(101, { title: 'Anuncio 1', changes: 1, status: 'pending' }),
    hello(106, { title: 'Anuncio 6' })
  ]);
  const after = await send({ type: 'va:list' }, { tab: { id: 999 } });
  assert.deepEqual(after.items.map((it) => it.tabId), [101, 102, 104, 105, 106]);
});

test('sanea los datos que llegan de las pestañas', async () => {
  const item = bg.sanitizeItem({ title: 'x'.repeat(500), changes: 999, status: 'raro', error: 'e'.repeat(500), thumbnail: 'y'.repeat(70000) }, { id: 5 });
  assert.equal(item.title.length, 120);
  assert.equal(item.changes, 99);
  assert.equal(item.status, 'clean');
  assert.equal(item.error.length, 160);
  assert.equal(item.thumbnail.length, 65536);

  assert.equal(bg.sanitizeItem({ title: '   ' }, { id: 5 }).title, 'Anuncio sin título');
  assert.equal(bg.sanitizeItem({ title: '   ', url: 'https://www.vinted.es/items/new' }, { id: 5 }).title, 'Artículo nuevo');
  assert.equal(bg.sanitizeItem({ changes: -3 }, { id: 5 }).changes, 0);
});

test('va:focus activa la pestaña destino, enfoca su ventana y le pide abrir el panel', async () => {
  const res = await send({ type: 'va:focus', tabId: 22, windowId: 7 }, { tab: { id: 11 } });
  assert.equal(res.ok, true);
  assert.deepEqual(env.focused[0], { tabId: 22, info: { active: true } });
  assert.deepEqual(env.focused[1], { windowId: 7, info: { focused: true } });
  const openMsg = env.sent.find((s) => s.tabId === 22 && s.msg.type === 'va:open');
  assert.ok(openMsg, 'debe pedir a la pestaña destino que abra su panel');
});

test('mensajes ajenos o inválidos se ignoran', async () => {
  const sender = { tab: { id: 1 } };
  let calls = 0;
  bg.handleMessage({ type: 'otro' }, sender, () => { calls++; });
  bg.handleMessage(null, sender, () => { calls++; });
  assert.equal(calls, 0);
});

/* ------------------------------------------------------------------ */
/* IA local (LM Studio) e imágenes                                     */
/* ------------------------------------------------------------------ */

test('va:llm solo permite servidor local y exige modelo', async () => {
  const remote = await send({ type: 'va:llm', action: 'models', baseUrl: 'https://api.openai.com/v1' });
  assert.equal(remote.ok, false);
  assert.match(remote.error, /local/i);

  const lan = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://192.168.0.5:1234/v1', model: 'm', body: {} });
  assert.equal(lan.ok, false);

  const noModel = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', model: '  ', body: {} });
  assert.equal(noModel.ok, false);
  assert.match(noModel.error, /modelo/i);

  assert.equal(bg.normalizeBaseUrl('localhost:1234'), 'http://localhost:1234/v1');
  assert.equal(bg.isLocalBaseUrl('http://127.0.0.1:1234/v1'), true);
  assert.equal(bg.isLocalBaseUrl('http://example.com:1234/v1'), false);
});

test('va:llm models lista modelos y marca los de visión con la API nativa', async () => {
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith('/api/v0/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'qwen/vlm', type: 'vlm' }, { id: 'phi', type: 'llm' }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: [{ id: 'qwen/vlm' }, { id: 'phi' }, { id: 'embed-x' }] }), { status: 200 });
  };
  try {
    const res = await send({ type: 'va:llm', action: 'models', baseUrl: 'http://localhost:1234' });
    assert.equal(res.ok, true);
    assert.equal(res.baseUrl, 'http://localhost:1234/v1');
    assert.deepEqual(res.models, [{ id: 'qwen/vlm', type: 'vlm' }, { id: 'phi', type: 'llm' }, { id: 'embed-x', type: '' }]);
    assert.deepEqual(calls, ['http://localhost:1234/v1/models', 'http://localhost:1234/api/v0/models']);
  } finally { global.fetch = realFetch; }
});

test('va:llm chat devuelve el contenido y explica errores del servidor o de red', async () => {
  const realFetch = global.fetch;
  try {
    global.fetch = async () => new Response(JSON.stringify({ model: 'qwen/vlm', choices: [{ message: { content: '{"tipo":"mochila"}' } }] }), { status: 200 });
    const ok = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen/vlm', body: { messages: [] } });
    assert.equal(ok.ok, true);
    assert.equal(ok.content, '{"tipo":"mochila"}');
    assert.equal(ok.model, 'qwen/vlm');

    global.fetch = async () => new Response(JSON.stringify({ error: { message: 'Model not loaded' } }), { status: 400 });
    const bad = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen/vlm', body: {} });
    assert.equal(bad.ok, false);
    assert.equal(bad.status, 400);
    assert.match(bad.error, /Model not loaded/);

    global.fetch = async () => new Response('boom', { status: 500 });
    const badModels = await send({ type: 'va:llm', action: 'models', baseUrl: 'http://127.0.0.1:1234/v1' });
    assert.equal(badModels.ok, false);
    assert.match(badModels.error, /ha respondido 500/);

    global.fetch = async () => { throw new Error('Failed to fetch'); };
    const down = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen/vlm', body: {} });
    assert.equal(down.ok, false);
    assert.match(down.error, /No se puede conectar con LM Studio/);
  } finally { global.fetch = realFetch; }
});

test('va:fetch-image solo permite imágenes del CDN de Vinted o data-URI', async () => {
  assert.equal(bg.isAllowedImageUrl('https://images1.vinted.net/t/abc/f800/1.jpeg?s=xyz'), true);
  assert.equal(bg.isAllowedImageUrl('https://vinted.net/a.jpg'), true);
  assert.equal(bg.isAllowedImageUrl('http://images1.vinted.net/a.jpg'), false);
  assert.equal(bg.isAllowedImageUrl('https://images1.vinted.net.evil.com/a.jpg'), false);
  assert.equal(bg.isAllowedImageUrl('https://evilvinted.net/a.jpg'), false);
  assert.equal(bg.isAllowedImageUrl('https://www.vinted.es/api/v2/items'), false);

  const dataRes = await send({ type: 'va:fetch-image', url: 'data:image/png;base64,AAAA' });
  assert.equal(dataRes.ok, true);
  assert.equal(dataRes.dataUrl, 'data:image/png;base64,AAAA');

  const blocked = await send({ type: 'va:fetch-image', url: 'https://example.com/a.jpg' });
  assert.equal(blocked.ok, false);

  const realFetch = global.fetch;
  global.fetch = async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
  try {
    const img = await send({ type: 'va:fetch-image', url: 'https://images1.vinted.net/t/abc/f800/1.jpeg' });
    assert.equal(img.ok, true);
    assert.equal(img.dataUrl, 'data:image/jpeg;base64,AQIDBA==');
  } finally { global.fetch = realFetch; }
});

test('si Chrome retiene los permisos de host, la IA local lo dice y no llama a fetch', async () => {
  env.hostPermissionsGranted = false;
  const realFetch = global.fetch;
  let fetched = 0;
  global.fetch = async () => { fetched++; return new Response('{}', { status: 200 }); };
  try {
    const llm = await send({ type: 'va:llm', action: 'models', baseUrl: 'http://127.0.0.1:1234/v1' });
    assert.equal(llm.ok, false);
    assert.equal(llm.code, 'needs-permission');
    assert.match(llm.error, /permiso/i);

    const chat = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'm', body: {} });
    assert.equal(chat.code, 'needs-permission');

    const img = await send({ type: 'va:fetch-image', url: 'https://images1.vinted.net/a.jpg' });
    assert.equal(img.ok, false);
    assert.equal(img.code, 'needs-permission');
    assert.equal(fetched, 0);

    assert.deepEqual(await send({ type: 'va:permission-status' }), { granted: false });
    env.hostPermissionsGranted = true;
    assert.deepEqual(await send({ type: 'va:permission-status' }), { granted: true });
    assert.equal((await bg.hostPermissionsGranted()), true);
    assert.equal(await bg.openGrantPage(), true);
  } finally { global.fetch = realFetch; }
});

test('va:open-grant abre grant.html de la extensión y los orígenes son los declarados', async () => {
  const res = await send({ type: 'va:open-grant' });
  assert.equal(res.ok, true);
  assert.deepEqual(env.createdTabs, [{ url: 'chrome-extension://testid/grant.html', active: true }]);
  assert.deepEqual(bg.HOST_PERMISSION_ORIGINS, ['http://localhost/*', 'http://127.0.0.1/*', 'https://*.vinted.net/*']);
});

test('va:llm chat usa reasoning_content si el modelo deja content vacío y avisa si agota los tokens', async () => {
  const realFetch = global.fetch;
  try {
    global.fetch = async () => new Response(JSON.stringify({ model: 'qwen/qwen3.5-9b', choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '', reasoning_content: '{"tipo":"mochila"}' } }] }), { status: 200 });
    const ok = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen/qwen3.5-9b', body: {} });
    assert.equal(ok.ok, true);
    assert.equal(ok.content, '{"tipo":"mochila"}');

    // Si hay content, manda content
    global.fetch = async () => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"tipo":"bolso"}', reasoning_content: '{"tipo":"otra"}' } }] }), { status: 200 });
    const normal = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'm', body: {} });
    assert.equal(normal.content, '{"tipo":"bolso"}');

    global.fetch = async () => new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: '' } }] }), { status: 200 });
    const cut = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen/qwen3.5-9b', body: {} });
    assert.equal(cut.ok, false);
    assert.match(cut.error, /límite de tokens/);
  } finally { global.fetch = realFetch; }
});
