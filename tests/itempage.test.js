// Tests de la lectura de la página pública de un anuncio propio (sin navegador).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const itempage = require('../content/itempage.js');

function el(props) { return Object.assign({ textContent: '', innerText: undefined }, props); }

// Documento falso: `map` asocia cada selector exacto con sus elementos.
function fakeDoc(map) {
  return {
    querySelector(sel) { return (map[sel] || [])[0] || null; },
    querySelectorAll(sel) { return map[sel] || []; }
  };
}

const LD = {
  '@type': 'Product',
  name: 'Vestido corto morado',
  description: 'Vestido corto.\n\n• Color: Multicolor\n• Estado: Muy bueno',
  image: 'https://images1.vinted.net/t/02_x/f800/aaa.jpeg?s=1',
  brand: { '@type': 'Brand', name: 'Local' },
  offers: { price: 3, priceCurrency: 'EUR' },
  category: 'Mujer Midi',
  color: 'Morado'
};

function ownPage(extra) {
  return fakeDoc(Object.assign({
    '[data-testid="item-edit-button"]': [el({})],
    'script[type="application/ld+json"]': [el({ textContent: JSON.stringify(LD) })],
    '[data-testid="item-price"]': [el({ innerText: '3,00 €' })],
    '[data-testid^="item-attributes-"]': [
      el({ getAttribute: () => 'item-attributes-size', innerText: 'Tamaño\nM' }),
      el({ getAttribute: () => 'item-attributes-status', innerText: 'Estado\nMuy bueno' }),
      el({ getAttribute: () => 'item-attributes-color', innerText: 'Color\nMorado' }),
      el({ getAttribute: () => 'item-attributes-upload_date', innerText: 'Subido\nhace 13 horas' }),
      el({ getAttribute: () => 'item-attributes-size-faq-link', innerText: '' }),
      el({ getAttribute: () => 'item-attributes-brand-menu-button', innerText: '' })
    ],
    'a[href*="referrer=item-crumbs"]': ['Mujer', 'Ropa', 'Vestidos'].map((t) => el({ innerText: t })),
    '[class*="item-photos"] img, [data-testid^="item-photo-"] img': [
      el({ src: 'https://images1.vinted.net/t/02_x/f800/aaa.jpeg?s=1', naturalWidth: 539, naturalHeight: 720 }),
      el({ src: 'https://images1.vinted.net/t/02_y/f800/bbb.jpeg?s=2', naturalWidth: 539, naturalHeight: 720 }),
      el({ src: 'https://example.com/otra.jpg' })
    ]
  }, extra || {}));
}

test('isItemUrl: página de anuncio sí; edición, nuevo y armario no', () => {
  assert.equal(itempage.isItemUrl('https://www.vinted.es/items/11305759131-vestido-corto'), true);
  assert.equal(itempage.isItemUrl('https://www.vinted.es/items/11305759131'), true);
  assert.equal(itempage.isItemUrl('https://www.vinted.es/items/11305759131/edit'), false);
  assert.equal(itempage.isItemUrl('https://www.vinted.es/items/new'), false);
  assert.equal(itempage.isItemUrl('https://www.vinted.es/member/12345-user'), false);
});

test('isOwnItemPage exige el botón «Editar anuncio» (solo tus anuncios)', () => {
  const url = 'https://www.vinted.es/items/11305759131-vestido';
  assert.equal(itempage.isOwnItemPage(ownPage(), url), true);
  assert.equal(itempage.isOwnItemPage(fakeDoc({}), url), false);
  assert.equal(itempage.isOwnItemPage(ownPage(), 'https://www.vinted.es/items/new'), false);
});

test('readItemPage lee datos, atributos y categoría', () => {
  const { snapshot: s } = itempage.readItemPage(ownPage());
  assert.equal(s.title, 'Vestido corto morado');
  assert.match(s.description, /^Vestido corto\.\n\n• Color: Multicolor/);
  assert.equal(s.price.raw, '3,00 €');
  assert.equal(s.price.value, 3);
  assert.equal(s.brand, 'Local');
  assert.equal(s.condition, 'Muy bueno');
  assert.equal(s.size, 'M');
  assert.equal(s.color, 'Morado');
  assert.equal(s.category, 'Mujer > Ropa > Vestidos');
  assert.deepEqual(s.extras, []);
});

test('readItemPage: solo fotos de vinted.net, sin repetir tamaños', () => {
  const { images } = itempage.readItemPage(ownPage());
  assert.equal(images.length, 2);
  assert.ok(images.every((i) => /vinted\.net/.test(i.src)));
  assert.equal(itempage.photoKey('https://images1.vinted.net/t/02_x/f800/aaa.jpeg?s=1'), itempage.photoKey('https://images1.vinted.net/t/02_x/f310/aaa.jpeg?s=9'));
});

test('readItemPage sin título devuelve null', () => {
  assert.equal(itempage.readItemPage(fakeDoc({})), null);
});
