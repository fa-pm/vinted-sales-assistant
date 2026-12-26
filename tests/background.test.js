'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// Entorno falso de chrome.* para probar el service worker en Node sin navegador.
let onRemovedListener = null;
function makeChrome() {
  const store = {};
  const localStore = {};
  const sent = [];
  const focused = [];
  const env = {
    store,
    localStore,
    sent,
    focused,
    hostPermissionsGranted: true, // Chrome puede retener los permisos de host de la IA local
    permissionQueries: [],
    createdTabs: [],
    chrome: {
      runtime: {
        lastError: null,
        onMessage: { addListener() {} },
        onStartup: { addListener() {} },
        getURL(p) { return 'chrome-extension://testid/' + p; }
      },
      permissions: {
        contains(query, cb) { env.permissionQueries.push(query); cb(env.hostPermissionsGranted); }
      },
      storage: {
        local: {
          get(key, cb) {
            const v = localStore[key];
            cb({ [key]: v === undefined ? undefined : JSON.parse(JSON.stringify(v)) });
          },
          set(obj, cb) {
            Object.keys(obj).forEach((k) => { localStore[k] = JSON.parse(JSON.stringify(obj[k])); });
            if (cb) cb();
          }
        },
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

test('va:llm: los servicios locales solo admiten tu ordenador o tu red y se exige modelo', async () => {
  // LM Studio (por defecto) no puede apuntar a internet
  const remote = await send({ type: 'va:llm', action: 'models', baseUrl: 'https://api.openai.com/v1' });
  assert.equal(remote.ok, false);
  assert.match(remote.error, /ordenador|red local/i);
  const http = await send({ type: 'va:llm', action: 'models', provider: 'ollama', baseUrl: 'http://example.com:11434/v1' });
  assert.equal(http.ok, false);

  const noModel = await send({ type: 'va:llm', action: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', model: '  ', body: {} });
  assert.equal(noModel.ok, false);
  assert.match(noModel.error, /modelo/i);

  // Tu red local sí vale (un Ollama en otro equipo, por ejemplo)
  const realFetch = global.fetch;
  const urls = [];
  global.fetch = async (u) => { urls.push(u); return new Response(JSON.stringify({ data: [{ id: 'llava' }] }), { status: 200 }); };
  try {
    const lan = await send({ type: 'va:llm', action: 'models', provider: 'ollama', baseUrl: 'http://192.168.0.5:11434/v1' });
    assert.equal(lan.ok, true);
    assert.deepEqual(lan.models, [{ id: 'llava', type: '' }]);
    assert.equal(urls[0], 'http://192.168.0.5:11434/v1/models');
  } finally { global.fetch = realFetch; }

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

function installFetch(handler) {
  const realFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null });
    return handler(url, opts, calls);
  };
  return { calls, restore() { global.fetch = realFetch; } };
}

test('servicio en la nube sin clave: pide la clave y no llama a fetch', async () => {
  const f = installFetch(() => new Response('{}', { status: 200 }));
  try {
    const res = await send({ type: 'va:llm', action: 'models', provider: 'openai' });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'no-key');
    assert.match(res.error, /clave de API de OpenAI/);
    assert.equal(f.calls.length, 0);
  } finally { f.restore(); }
});

test('va:ai-key guarda la clave en este navegador, valida su forma y nunca la devuelve', async () => {
  const bad = await send({ type: 'va:ai-key', action: 'set', provider: 'openai', key: 'con espacios dentro' });
  assert.equal(bad.ok, false);
  assert.deepEqual(await send({ type: 'va:ai-key', action: 'status', provider: 'openai' }), { ok: true, state: 'none' });

  const set = await send({ type: 'va:ai-key', action: 'set', provider: 'openai', key: '  sk-test-1234567890  ' });
  assert.deepEqual(set, { ok: true, state: 'saved' });
  assert.equal(JSON.stringify(set).includes('sk-test'), false);
  assert.deepEqual(env.localStore['va:aiKeys'].openai, { key: 'sk-test-1234567890', origin: 'https://api.openai.com' });
  const status = await send({ type: 'va:ai-key', action: 'status', provider: 'openai' });
  assert.deepEqual(status, { ok: true, state: 'saved' });

  // LM Studio no usa clave
  const lm = await send({ type: 'va:ai-key', action: 'set', provider: 'lmstudio', key: 'sk-test-1234567890' });
  assert.equal(lm.ok, false);

  assert.deepEqual(await send({ type: 'va:ai-key', action: 'clear', provider: 'openai' }), { ok: true, state: 'none' });
  assert.equal(env.localStore['va:aiKeys'].openai, undefined);
});

test('OpenAI: usa su dirección fija con la clave en Authorization y max_completion_tokens', async () => {
  await send({ type: 'va:ai-key', action: 'set', provider: 'openai', key: 'sk-test-1234567890' });
  const f = installFetch(() => new Response(JSON.stringify({ model: 'gpt-4o-mini', choices: [{ message: { content: '{"tipo":"bolso"}' } }] }), { status: 200 }));
  try {
    // Aunque la página mande otra dirección, la clave solo va a api.openai.com
    const res = await send({ type: 'va:llm', action: 'chat', provider: 'openai', baseUrl: 'https://evil.example.com/v1', model: 'gpt-4o-mini', body: { temperature: 0.1, max_tokens: 1600, messages: [] } });
    assert.equal(res.ok, true);
    assert.equal(res.content, '{"tipo":"bolso"}');
    const call = f.calls[0];
    assert.equal(call.url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(call.opts.headers.Authorization, 'Bearer sk-test-1234567890');
    assert.equal(call.body.max_completion_tokens, 1600);
    assert.equal(call.body.max_tokens, undefined);
    assert.equal(call.body.temperature, 0.1);
    assert.deepEqual(env.permissionQueries[env.permissionQueries.length - 1], { origins: ['https://api.openai.com/*'] });
    // Modelos de razonamiento: sin temperature
    await send({ type: 'va:llm', action: 'chat', provider: 'openai', model: 'gpt-5-mini', body: { temperature: 0.1, messages: [] } });
    assert.equal(f.calls[1].body.temperature, undefined);
  } finally { f.restore(); }
});

test('la clave guardada para un servidor no se envía a otro (servicio «Otro»)', async () => {
  await send({ type: 'va:ai-key', action: 'set', provider: 'custom', baseUrl: 'https://api.groq.com/openai/v1', key: 'gsk-test-1234567890' });
  const f = installFetch(() => new Response(JSON.stringify({ data: [{ id: 'm1' }] }), { status: 200 }));
  try {
    const same = await send({ type: 'va:llm', action: 'models', provider: 'custom', baseUrl: 'https://api.groq.com/openai/v1' });
    assert.equal(same.ok, true);
    assert.equal(f.calls[0].opts.headers.Authorization, 'Bearer gsk-test-1234567890');
    const other = await send({ type: 'va:llm', action: 'models', provider: 'custom', baseUrl: 'https://otro.example.com/v1' });
    assert.equal(other.ok, false);
    assert.equal(other.code, 'key-other-server');
    assert.equal(f.calls.length, 1);
    assert.deepEqual(await send({ type: 'va:ai-key', action: 'status', provider: 'custom', baseUrl: 'https://otro.example.com/v1' }), { ok: true, state: 'other-server' });
    // Sin dirección no hay servidor
    assert.equal((await send({ type: 'va:llm', action: 'models', provider: 'custom', baseUrl: '' })).ok, false);
  } finally { f.restore(); }
});

test('Claude: API de mensajes con x-api-key, imágenes antes del texto y respuesta en bloques', async () => {
  await send({ type: 'va:ai-key', action: 'set', provider: 'claude', key: 'sk-ant-test-1234567890' });
  const f = installFetch((url) => {
    if (/\/models/.test(url)) return new Response(JSON.stringify({ data: [{ id: 'claude-haiku-5-5', display_name: 'Haiku' }] }), { status: 200 });
    return new Response(JSON.stringify({ model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: '{"tipo":' }, { type: 'text', text: '"vestido"}' }] }), { status: 200 });
  });
  try {
    const list = await send({ type: 'va:llm', action: 'models', provider: 'claude' });
    assert.deepEqual(list.models, [{ id: 'claude-haiku-5-5', type: '' }]);
    assert.equal(f.calls[0].url, 'https://api.anthropic.com/v1/models?limit=100');
    assert.equal(f.calls[0].opts.headers['x-api-key'], 'sk-ant-test-1234567890');
    assert.equal(f.calls[0].opts.headers['anthropic-version'], '2023-06-01');
    assert.equal(f.calls[0].opts.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.equal(f.calls[0].opts.headers.Authorization, undefined);

    const body = {
      temperature: 0.1, max_tokens: 900, response_format: { type: 'json_schema' },
      messages: [
        { role: 'system', content: 'Eres un asistente.' },
        { role: 'user', content: [{ type: 'text', text: 'Mira' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } }, { type: 'image_url', image_url: { url: 'https://externa/x.jpg' } }] }
      ]
    };
    const res = await send({ type: 'va:llm', action: 'chat', provider: 'claude', model: 'claude-haiku-5-5', body });
    assert.equal(res.ok, true);
    assert.equal(res.content, '{"tipo":"vestido"}');
    const sent = f.calls[1].body;
    assert.equal(f.calls[1].url, 'https://api.anthropic.com/v1/messages');
    assert.equal(sent.system, 'Eres un asistente.');
    assert.equal(sent.max_tokens, 900);
    assert.equal(sent.temperature, undefined);
    assert.equal(sent.response_format, undefined);
    assert.deepEqual(sent.messages[0].content, [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
      { type: 'text', text: 'Mira' }
    ]);
  } finally { f.restore(); }
});

test('errores de los servicios: clave inválida, límite y Ollama sin OLLAMA_ORIGINS', async () => {
  await send({ type: 'va:ai-key', action: 'set', provider: 'gemini', key: 'AIza-test-1234567890' });
  let status = 401;
  const f = installFetch(() => new Response(JSON.stringify({ error: { message: 'detalle' } }), { status }));
  try {
    const a = await send({ type: 'va:llm', action: 'chat', provider: 'gemini', model: 'm', body: {} });
    assert.match(a.error, /clave de API de Google Gemini no es válida/);
    status = 429;
    const b = await send({ type: 'va:llm', action: 'chat', provider: 'gemini', model: 'm', body: {} });
    assert.match(b.error, /limitado|saldo/);
    status = 403;
    const c = await send({ type: 'va:llm', action: 'chat', provider: 'ollama', model: 'm', body: {} });
    assert.match(c.error, /OLLAMA_ORIGINS/);
    const net = installFetch(() => { throw new Error('Failed to fetch'); });
    try {
      const d = await send({ type: 'va:llm', action: 'models', provider: 'ollama' });
      assert.match(d.error, /No se puede conectar con Ollama/);
      assert.match(d.error, /ollama serve/);
      await send({ type: 'va:ai-key', action: 'set', provider: 'openrouter', key: 'sk-or-test-1234567890' });
      const e = await send({ type: 'va:llm', action: 'models', provider: 'openrouter' });
      assert.match(e.error, /No se ha podido conectar con OpenRouter/);
    } finally { net.restore(); }
  } finally { f.restore(); }
});

test('Gemini quita el prefijo models/ de los nombres de modelo', async () => {
  await send({ type: 'va:ai-key', action: 'set', provider: 'gemini', key: 'AIza-test-1234567890' });
  const f = installFetch(() => new Response(JSON.stringify({ data: [{ id: 'models/gemini-2.5-flash' }] }), { status: 200 }));
  try {
    const res = await send({ type: 'va:llm', action: 'models', provider: 'gemini' });
    assert.deepEqual(res.models, [{ id: 'gemini-2.5-flash', type: '' }]);
    assert.equal(f.calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/openai/models');
  } finally { f.restore(); }
});

test('permiso por servidor: el servicio en la nube pide el suyo y grant.html lo recibe', async () => {
  env.hostPermissionsGranted = false;
  const f = installFetch(() => new Response('{}', { status: 200 }));
  try {
    await send({ type: 'va:ai-key', action: 'set', provider: 'openai', key: 'sk-test-1234567890' });
    const res = await send({ type: 'va:llm', action: 'models', provider: 'openai' });
    assert.equal(res.code, 'needs-permission');
    assert.equal(res.origin, 'https://api.openai.com/*');
    assert.match(res.error, /api\.openai\.com/);
    assert.equal(f.calls.length, 0);

    assert.deepEqual(await send({ type: 'va:permission-status', origin: 'https://api.openai.com/*' }), { granted: false });
    assert.deepEqual(env.permissionQueries[env.permissionQueries.length - 1], { origins: ['https://api.openai.com/*'] });
    // Un origen mal formado se ignora y se comprueban los del manifiesto
    await send({ type: 'va:permission-status', origin: 'file:///etc/*' });
    assert.deepEqual(env.permissionQueries[env.permissionQueries.length - 1].origins, bg.HOST_PERMISSION_ORIGINS);

    await send({ type: 'va:open-grant', origin: 'https://api.openai.com/*' });
    assert.equal(env.createdTabs[0].url, 'chrome-extension://testid/grant.html?origin=https%3A%2F%2Fapi.openai.com%2F*');
    await send({ type: 'va:open-grant', origin: 'javascript:alert(1)' });
    assert.equal(env.createdTabs[1].url, 'chrome-extension://testid/grant.html');
  } finally { f.restore(); }
});
