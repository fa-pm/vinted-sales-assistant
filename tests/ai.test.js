'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../content/ai.js');

test('resolveBaseUrl normaliza y solo acepta URLs http(s) sin credenciales', () => {
  assert.equal(ai.resolveBaseUrl(''), 'http://127.0.0.1:1234/v1');
  assert.equal(ai.resolveBaseUrl('localhost:1234'), 'http://localhost:1234/v1');
  assert.equal(ai.resolveBaseUrl('http://127.0.0.1:1234/'), 'http://127.0.0.1:1234/v1');
  assert.equal(ai.resolveBaseUrl('http://127.0.0.1:1234/v1/'), 'http://127.0.0.1:1234/v1');
  assert.equal(ai.resolveBaseUrl('http://127.0.0.1:8080'), 'http://127.0.0.1:8080/v1');
  assert.equal(ai.resolveBaseUrl('ftp://127.0.0.1'), '');
  assert.equal(ai.resolveBaseUrl('http://user:pass@127.0.0.1:1234/v1'), '');
});

test('isLocalBaseUrl solo permite http en localhost / 127.0.0.1', () => {
  assert.equal(ai.isLocalBaseUrl('http://127.0.0.1:1234/v1'), true);
  assert.equal(ai.isLocalBaseUrl('http://localhost:1234/v1'), true);
  assert.equal(ai.isLocalBaseUrl('https://127.0.0.1:1234/v1'), false);
  assert.equal(ai.isLocalBaseUrl('http://192.168.1.20:1234/v1'), false);
  assert.equal(ai.isLocalBaseUrl('http://127.0.0.1.evil.com:1234/v1'), false);
  assert.equal(ai.isLocalBaseUrl('http://user@127.0.0.1:1234/v1'), false);
  assert.equal(ai.isLocalBaseUrl('no-es-url'), false);
});

test('buildMessages arma texto + imágenes data-URI en formato multimodal', () => {
  const msgs = ai.buildMessages({ title: 'Mochila negra', brand: 'Primark', size: 'on' }, 'es', ['data:image/jpeg;base64,AAA', 'data:image/jpeg;base64,BBB']);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[0].content, /No inventes/);
  assert.equal(msgs[1].role, 'user');
  assert.equal(msgs[1].content[0].type, 'text');
  assert.match(msgs[1].content[0].text, /Título: Mochila negra/);
  assert.match(msgs[1].content[0].text, /2 fotos adjuntas/);
  assert.deepEqual(msgs[1].content[1], { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } });
  assert.equal(msgs[1].content.length, 3);

  const en = ai.buildMessages({ title: 'Bag' }, 'en', []);
  assert.match(en[0].content, /Do not invent/);
  assert.match(en[1].content[0].text, /Look at the attached photo and return the JSON/);
});

test('buildMessages envía el texto anterior como fuente principal, limpio de plantilla', () => {
  const msgs = ai.buildMessages(
    {
      title: 'Mochila negra', brand: 'Primark', size: 'M',
      description: 'Mochila usada 2 veces.\nTiene una mancha de 3 cm en el lateral.\n\n• Color: Negro\n• Detalles: Dos bolsillos.\n\nSi tienes alguna duda o necesitas más fotos, escríbeme.\n\n———\n\n• Color: Black\n\nIf you have any questions or need more photos, just message me.\n\n#mochila #primark'
    },
    'es', ['data:image/jpeg;base64,AAA']
  );
  const text = msgs[1].content[0].text;
  assert.match(text, /TEXTO ANTERIOR DEL VENDEDOR \(fuente PRINCIPAL/);
  assert.match(text, /Mochila usada 2 veces\.\nTiene una mancha de 3 cm en el lateral\./); // conserva saltos de línea
  assert.match(text, /Dos bolsillos\./); // el contenido de «Detalles» se conserva
  // Sin la plantilla de la extensión ni hashtags ni el bloque inglés
  assert.doesNotMatch(text, /• Color/);
  assert.doesNotMatch(text, /escríbeme|just message me|#mochila|Black/);
  assert.doesNotMatch(text, /Descripción actual/);
  assert.match(msgs[0].content, /fuente PRINCIPAL/);
  assert.match(msgs[0].content, /NUNCA se omiten ni se suavizan/);
  // Una descripción muy larga se recorta para no inflar el prompt
  const long = ai.buildMessages({ title: 'X', description: 'a'.repeat(3000) }, 'es', []);
  assert.ok(long[1].content[0].text.length < 2600);
  // Sin texto anterior no hay sección
  assert.doesNotMatch(ai.buildMessages({ title: 'X' }, 'es', [])[1].content[0].text, /TEXTO ANTERIOR/);
});

test('buildRequestBody pide JSON estructurado solo cuando se indica', () => {
  const structured = ai.buildRequestBody('modelo-vlm', { title: 'X' }, 'es', ['data:image/jpeg;base64,AAA'], true);
  assert.equal(structured.model, 'modelo-vlm');
  assert.equal(structured.stream, false);
  assert.equal(structured.temperature, 0.1);
  assert.equal(structured.response_format.type, 'json_schema');
  assert.equal(structured.response_format.json_schema.strict, true);
  assert.deepEqual(structured.response_format.json_schema.schema.required, ['tipo', 'color', 'material', 'estado', 'detalles', 'palabras_clave', 'resumen', 'confianza']);

  const plain = ai.buildRequestBody('m', {}, 'es', [], false);
  assert.equal(plain.response_format, undefined);
});

test('extractJson aguanta markdown, texto alrededor y llaves dentro de cadenas', () => {
  assert.deepEqual(ai.extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(ai.extractJson('```json\n{"a":"x"}\n```'), { a: 'x' });
  assert.deepEqual(ai.extractJson('Pensando... {"tipo":"mochila","resumen":"lleva {correa}"} fin'), { tipo: 'mochila', resumen: 'lleva {correa}' });
  assert.equal(ai.extractJson('sin json'), null);
  assert.equal(ai.extractJson(''), null);
});

test('parseAiResult normaliza, recorta y no inventa campos', () => {
  const r = ai.parseAiResult(JSON.stringify({
    tipo: '  Mochila  ', color: 'Negro', material: 'Cuerina', estado: 'Nuevo', detalles: ['cremallera', 'cremallera', '#bolsillo', 'x'.repeat(200), 'a', 'b', 'c'],
    palabras_clave: ['mochila', 'Mochila', ''], resumen: 'r'.repeat(500), confianza: 'ALTA', extra: 'ignorado'
  }));
  assert.equal(r.tipo, 'Mochila');
  assert.equal(r.detalles.length, 5);
  assert.equal(r.detalles[1], 'bolsillo');
  assert.equal(r.palabras_clave.length, 1);
  assert.equal(r.resumen.length, 420);
  assert.equal(r.confianza, 'alta');
  assert.equal(r.extra, undefined);

  // Confianza rara se descarta
  assert.equal(ai.parseAiResult('{"tipo":"x","confianza":"seguro"}').confianza, '');

  // Sin JSON: texto plano como resumen de respaldo
  const plain = ai.parseAiResult('Mochila negra con dos bolsillos.');
  assert.equal(plain.resumen, 'Mochila negra con dos bolsillos.');
  assert.deepEqual(plain.detalles, []);

  // JSON vacío o texto vacío -> null
  assert.equal(ai.parseAiResult('{"tipo":"","detalles":[]}'), null);
  assert.equal(ai.parseAiResult('   '), null);
});

test('insertIntoDescription añade el resumen antes de los hashtags y sin duplicar', () => {
  const base = 'Mochila negra de Primark.\n\n• Marca: Primark\n\n#mochila #negro';
  const out = ai.insertIntoDescription(base, 'Mochila con cremallera frontal.');
  assert.equal(out.changed, true);
  assert.equal(out.text, 'Mochila negra de Primark.\n\n• Marca: Primark\n\nMochila con cremallera frontal.\n\n#mochila #negro');

  const again = ai.insertIntoDescription(out.text, 'Mochila con cremallera frontal.');
  assert.equal(again.changed, false);
  assert.equal(again.text, out.text);

  const plain = ai.insertIntoDescription('Mochila negra.', 'Lleva dos bolsillos.');
  assert.equal(plain.text, 'Mochila negra.\n\nLleva dos bolsillos.');

  assert.deepEqual(ai.insertIntoDescription('Mochila negra.', '   '), { text: 'Mochila negra.', changed: false });
  assert.equal(ai.insertIntoDescription('', 'Lleva dos bolsillos.').text, 'Lleva dos bolsillos.');
});

test('analyze rechaza direcciones no válidas, sin modelo, sin fotos o sin extensión', async () => {
  // Servicio local: solo tu ordenador o tu red, nunca internet
  await assert.rejects(() => ai.analyze({ baseUrl: 'https://example.com/v1', model: 'm', images: [{ src: 'data:image/png;base64,AA' }] }), /ordenador|red local/);
  await assert.rejects(() => ai.analyze({ provider: 'ollama', baseUrl: 'https://example.com/v1', model: 'm', images: [{ src: 'data:image/png;base64,AA' }] }), /ordenador|red local/);
  // Otro servicio: https, o http solo en tu red
  await assert.rejects(() => ai.analyze({ provider: 'custom', baseUrl: 'http://example.com/v1', model: 'm', images: [{ src: 'data:image/png;base64,AA' }] }), /no es válida/);
  await assert.rejects(() => ai.analyze({ provider: 'custom', baseUrl: '', model: 'm', images: [{ src: 'data:image/png;base64,AA' }] }), /no es válida/);
  // Servicio en la nube: la dirección es fija y no hay que darla
  await assert.rejects(() => ai.analyze({ provider: 'openai', model: '', images: [{ src: 'data:image/png;base64,AA' }] }), /modelo/i);
  await assert.rejects(() => ai.analyze({ baseUrl: 'http://127.0.0.1:1234/v1', model: '', images: [{ src: 'data:image/png;base64,AA' }] }), /modelo/i);
  await assert.rejects(() => ai.analyze({ baseUrl: 'http://127.0.0.1:1234/v1', model: 'm', images: [] }), /fotos/i);
  await assert.rejects(() => ai.analyze({ baseUrl: 'http://127.0.0.1:1234/v1', model: 'm', images: [{ src: 'data:image/png;base64,AA' }] }), /extensión/);
});

test('el prompt prohíbe hablar del vendedor en tercera persona (es y en)', () => {
  const es = ai.buildMessages({ title: 'X' }, 'es', [])[0].content;
  const en = ai.buildMessages({ title: 'X' }, 'en', [])[0].content;
  assert.match(es, /primera persona/);
  assert.match(es, /NUNCA hables del vendedor en tercera persona/);
  assert.match(en, /first person/);
  assert.match(en, /NEVER refer to the seller in the third person/);
});

test('el prompt ya no pide traducción al inglés', () => {
  const es = ai.buildMessages({ title: 'X' }, 'es', [])[0].content;
  const en = ai.buildMessages({ title: 'X' }, 'en', [])[0].content;
  for (const t of [es, en]) {
    assert.doesNotMatch(t, /nombre_en|resumen_en/);
  }
  const parsed = ai.parseAiResult('{"tipo":"falda","color":"azul","material":"","estado":"","detalles":[],"palabras_clave":[],"resumen":"Falda azul.","confianza":"alta"}');
  assert.ok(parsed && parsed.resumen === 'Falda azul.');
  assert.equal(parsed.resumen_en, undefined);
});

test('el prompt ignora el fondo y pide un tono cuidado y de moda (es y en)', () => {
  const es = ai.buildMessages({ title: 'X' }, 'es', [])[0].content;
  const en = ai.buildMessages({ title: 'X' }, 'en', [])[0].content;
  assert.match(es, /NUNCA menciones el fondo, la superficie/);
  assert.match(es, /estilista/);
  assert.match(es, /neutro/);
  assert.match(en, /NEVER mention the background/);
  assert.match(en, /stylist/);
  assert.match(en, /neutral/);
});
