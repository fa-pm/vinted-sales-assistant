// Tests del guardado local de anuncios (sin navegador ni IndexedDB).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const ex = require('../content/exports.js');

test('buildDataFromSnapshot copia solo datos planos y limita los extras', () => {
  const d = ex.buildDataFromSnapshot({
    title: '  Chaqueta   vaquera ',
    description: 'Línea 1\nLínea 2',
    price: { raw: '12,00 €', value: 12 },
    category: 'Chaquetas', brand: 'Levi\'s', condition: 'Muy bueno', color: 'Azul', material: 'Algodón', size: 'M',
    extras: [{ label: 'Estilo', value: 'Casual' }, { label: '', value: 'X' }, { label: 'Vacío', value: '' }, null],
    lang: 'fr',
    images: [{ src: 'https://x/y.jpg' }]
  });
  assert.equal(d.title, 'Chaqueta vaquera');
  assert.equal(d.description, 'Línea 1\nLínea 2'); // conserva saltos de línea
  assert.equal(d.priceRaw, '12,00 €');
  assert.deepEqual(d.extras, [{ label: 'Estilo', value: 'Casual' }, { label: 'Extra', value: 'X' }]);
  assert.equal(d.lang, 'es');
  assert.equal('images' in d, false);
  assert.deepEqual(ex.buildDataFromSnapshot(null).extras, []);
});

test('photoName y photoExtension', () => {
  assert.equal(ex.photoName(0, 'image/jpeg'), 'foto-01.jpg');
  assert.equal(ex.photoName(11, 'image/png'), 'foto-12.png');
  assert.equal(ex.photoExtension('image/webp; charset=x'), 'webp');
  assert.equal(ex.photoExtension(''), 'jpg');
});

test('formatBytes', () => {
  assert.equal(ex.formatBytes(0), '0 B');
  assert.equal(ex.formatBytes(512), '512 B');
  assert.equal(ex.formatBytes(1536), '1,5 KB');
  assert.equal(ex.formatBytes(5 * 1024 * 1024), '5,0 MB');
});

test('dataUrlToBlob decodifica base64 y rechaza texto que no es data-URI', () => {
  const blob = ex.dataUrlToBlob('data:image/png;base64,iVBORw0KGgo=');
  assert.equal(blob.type, 'image/png');
  assert.equal(blob.size, 8);
  assert.throws(() => ex.dataUrlToBlob('https://example.com/a.jpg'));
});

test('recordBytes suma fotos y datos', () => {
  const rec = { photos: [{ blob: { size: 100 } }, { blob: { size: 50 } }, {}], data: { title: 'a' } };
  assert.equal(ex.recordBytes(rec), 150 + JSON.stringify(rec.data).length);
  assert.equal(ex.recordBytes(null), 0);
});

test('sin IndexedDB, isAvailable es false y el almacén falla con un error claro', async () => {
  assert.equal(ex.isAvailable(), false);
  await assert.rejects(ex.listSaved(), /IndexedDB/);
});

test('republishWarnings avisa de repeticiones y de cargas en bloque', () => {
  const now = Date.now();
  const fresh = { id: 'a' };
  assert.deepEqual(ex.republishWarnings(fresh, [fresh], now), []);
  const twice = { id: 'b', importedAt: [now - 1000] };
  assert.equal(ex.republishWarnings(twice, [twice], now).length, 1);
  const many = [1, 2, 3].map((i) => ({ id: 'm' + i, importedAt: [now - i * 1000] }));
  assert.equal(ex.republishWarnings(fresh, many, now).length, 1);
  const old = [1, 2, 3].map((i) => ({ id: 'o' + i, importedAt: [now - 30 * 86400000] }));
  assert.deepEqual(ex.republishWarnings(fresh, old, now), []);
});

test('importHistory ignora valores no válidos', () => {
  assert.deepEqual(ex.importHistory({ importedAt: [0, 'x', 5] }).length, 1);
  assert.deepEqual(ex.importHistory(null), []);
});
