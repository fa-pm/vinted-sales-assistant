// Tests de utilidades compartidas (sin navegador).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const common = require('../content/common.js');

test('isNewItemUrl detecta la página de artículo nuevo y no la de edición', () => {
  assert.equal(common.isNewItemUrl('https://www.vinted.es/items/new'), true);
  assert.equal(common.isNewItemUrl('https://www.vinted.es/items/new/'), true);
  assert.equal(common.isNewItemUrl('https://www.vinted.es/items/new?category_id=12'), true);
  assert.equal(common.isNewItemUrl('https://www.vinted.es/items/11142204585/edit'), false);
  assert.equal(common.isNewItemUrl('https://www.vinted.es/items/new-edit'), false);
  assert.equal(common.isNewItemUrl(''), false);
});

test('priorText deja solo lo escrito por el vendedor', () => {
  const t = common.priorText('Pantalón usado 2 veces.\nSin defectos.\n\n• Marca: Zara\n• Detalles: Talle bajo.\n\n¿Te gusta? Escríbeme y te doy todos los detalles.\n\n———\n\nBlack trousers.\n\n#pantalon #zara');
  assert.equal(t, 'Pantalón usado 2 veces.\nSin defectos.\n\nTalle bajo.');
  assert.equal(common.priorText(''), '');
  assert.equal(common.priorText(null), '');
});

test('missingFacts detecta medidas, usos y defectos que se pierden', () => {
  const prior = 'Mide 40 cm. Usado 2 veces. Tiene una mancha pequeña.';
  assert.deepEqual(common.missingFacts(prior, 'Mochila negra de Primark.'), ['40 cm', '2 veces', '«mancha»']);
  assert.deepEqual(common.missingFacts(prior, 'Mide 40cm, lo usé 2 veces. Hay una mancha.'), []);
  assert.deepEqual(common.missingFacts('Mide 12,5 cm', 'Mide 12.5 cm'), []);
  assert.deepEqual(common.missingFacts('', 'texto'), []);
});

test('missingFacts también cubre advertencias y fotos; keepSentences las recupera', () => {
  const prior = 'Le falta la etiqueta (tercera foto).\nMejor preguntar antes de comprar.';
  assert.ok(common.missingFacts(prior, 'Bolso blanco.').length >= 2);
  assert.deepEqual(common.keepSentences(prior, 'Bolso blanco.'), ['Le falta la etiqueta (tercera foto).', 'Mejor preguntar antes de comprar.']);
  assert.deepEqual(common.keepSentences(prior, 'Falta la etiqueta, ver tercera foto. Mejor preguntar antes de comprar.'), []);
});

test('stripUnsupportedClaims quita solo la parte con la valoración inventada', () => {
  assert.equal(common.stripUnsupportedClaims('Bolso blanco. No tiene etiqueta, pero parece en buen estado.', 'Bolso blanco', 'es'), 'Bolso blanco. No tiene etiqueta.');
  assert.equal(common.stripUnsupportedClaims('Parece como nuevo.', 'Bolso', 'es'), '');
  // Si el vendedor lo dijo, se respeta
  assert.equal(common.stripUnsupportedClaims('En buen estado.', 'Está en buen estado', 'es'), 'En buen estado.');
});

test('stripThirdPerson quita las atribuciones al vendedor y afirma el dato', () => {
  assert.equal(
    common.stripThirdPerson('Falda multicolor con cintura elástica. El vendedor estima que la talla es M y afirma que no tiene uso.', 'es'),
    'Falda multicolor con cintura elástica. La talla es M y no tiene uso.'
  );
  assert.equal(common.stripThirdPerson('Según el vendedor, nunca se ha usado.', 'es'), 'Nunca se ha usado.');
  assert.equal(common.stripThirdPerson('Cuenta con bolsillos.', 'es'), 'Cuenta con bolsillos.');
  assert.equal(
    common.stripThirdPerson('Multicolor skirt. The seller states that it has never been worn and claims that size is M.', 'en'),
    'Multicolor skirt. It has never been worn and size is M.'
  );
  assert.equal(common.stripThirdPerson('', 'es'), '');
});

test('stripPhotoContext quita el fondo o la superficie, pero no datos reales de la prenda', () => {
  assert.equal(
    common.stripPhotoContext('Pantalón capri blanco con cintura elástica. El artículo se encuentra doblado sobre una superficie con estampado floral.'),
    'Pantalón capri blanco con cintura elástica.'
  );
  assert.equal(common.stripPhotoContext('Vestido midi con caída fluida, doblado sobre una cama blanca.'), 'Vestido midi con caída fluida.');
  assert.equal(common.stripPhotoContext('Top en la mesa de madera, escote cuadrado.'), 'Top, escote cuadrado.');
  assert.equal(common.stripPhotoContext('Falda plisada con cintura elástica, sobre un fondo de tela estampada, y forro interior.'), 'Falda plisada con cintura elástica y forro interior.');
  // Datos de la prenda: no se tocan
  for (const t of ['Bolso en tela vaquera con cierre de cremallera.', 'Camisa con tela fluida y botones.', 'Camiseta con estampado floral en el pecho.', 'Incluye etiqueta interior marca HUA YI FASHION S.L., talla L/XL.']) {
    assert.equal(common.stripPhotoContext(t), t);
  }
  assert.equal(common.stripPhotoContext(''), '');
});

test('servicios de IA: catálogo, direcciones admitidas y permisos por servidor', () => {
  const ids = common.AI_PROVIDERS.map((p) => p.id);
  assert.deepEqual(ids, ['lmstudio', 'ollama', 'vllm', 'openai', 'gemini', 'claude', 'openrouter', 'custom']);
  assert.equal(common.getProvider('claude').format, 'anthropic');
  assert.equal(common.getProvider('desconocido').id, 'lmstudio');
  // Los servicios en la nube tienen dirección fija y piden clave; los locales no
  common.AI_PROVIDERS.filter((p) => p.group === 'cloud').forEach((p) => {
    assert.equal(p.needsKey, true, p.id);
    assert.equal(p.editableUrl, false, p.id);
    assert.equal(common.isAllowedBaseUrl(p.baseUrl), true, p.id);
    assert.equal(common.isCloudBaseUrl(p.baseUrl), true, p.id);
  });
  common.AI_PROVIDERS.filter((p) => p.local).forEach((p) => {
    assert.equal(p.needsKey, false, p.id);
    assert.equal(common.isCloudBaseUrl(p.baseUrl), false, p.id);
  });

  assert.equal(common.isAllowedBaseUrl('https://api.openai.com/v1'), true);
  assert.equal(common.isAllowedBaseUrl('http://api.openai.com/v1'), false);
  assert.equal(common.isAllowedBaseUrl('http://192.168.0.5:11434/v1'), true);
  assert.equal(common.isAllowedBaseUrl('http://172.32.0.1/v1'), false);
  assert.equal(common.isAllowedBaseUrl('https://user:pw@api.openai.com/v1'), false);
  assert.equal(common.isAllowedBaseUrl('ftp://localhost/v1'), false);
  assert.equal(common.isPrivateHost('mi-pc.local'), true);
  assert.equal(common.isPrivateHost('999.1.1.1'), false);

  assert.equal(common.originPattern('https://api.openai.com/v1'), 'https://api.openai.com/*');
  assert.equal(common.originPattern('http://localhost:1234/v1'), 'http://localhost/*');
  assert.equal(common.originPattern('javascript:alert(1)'), '');
  assert.equal(common.isOriginPattern('https://api.openai.com/*'), true);
  assert.equal(common.isOriginPattern('https://*.com/*'), false);
  assert.equal(common.isOriginPattern('file:///x/*'), false);

  // Sin esquema: http en tu red, https en internet
  assert.equal(common.resolveBaseUrl('192.168.1.5:11434'), 'http://192.168.1.5:11434/v1');
  assert.equal(common.resolveBaseUrl('api.groq.com/openai/v1'), 'https://api.groq.com/openai/v1');
});
