// Tests del resumen de rendimiento del armario (sin navegador).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const closet = require('../content/closet.js');

function fakeDoc(items) {
  return {
    querySelector() { return null; },
    querySelectorAll(sel) {
      if (sel !== '[data-testid="grid-item"]') return [];
      return items.map((it) => ({
        textContent: it.title + ' ' + it.views + ' visitas ' + it.likes + ' favoritos ' + it.price,
        querySelector(s) {
          if (s === '[data-testid^="product-item-id-"]') return { getAttribute: () => 'product-item-id-' + it.id };
          if (s.endsWith('--overlay-link"]')) {
            return { getAttribute: () => '/items/' + it.id + '?x=1', querySelector: () => ({ getAttribute: () => it.title + ', marca: X, estado: Bueno, ' + it.price }) };
          }
          if (s.endsWith('--image--img"]')) return { getAttribute: () => 'https://images/x.jpg' };
          if (s.endsWith('--price-text"]')) return { textContent: it.price };
          if (s === '[data-testid="bump-button"]') return it.active === false ? null : {};
          return null;
        }
      }));
    }
  };
}

const ITEMS = [
  { id: '1', title: 'Vestido corto morado, blanco y negro', price: '3,00 €', views: 0, likes: 0 },
  { id: '2', title: 'Mochila negra', price: '3,00 €', views: 53, likes: 5 },
  { id: '3', title: 'Botines', price: '5,00 €', views: 21, likes: 1 },
  { id: '4', title: 'Set organizadores', price: '3,50 €', views: 187, likes: 49 },
  { id: '5', title: 'Pizarra', price: '2,00 €', views: 0, likes: 0 },
  { id: '6', title: 'Vendido', price: '9,00 €', views: 9, likes: 9, active: false }
];

test('readCards lee id, título con comas, precio, visitas y favoritos', () => {
  const cards = closet.readCards(fakeDoc(ITEMS));
  assert.equal(cards.length, 6);
  assert.equal(cards[0].title, 'Vestido corto morado, blanco y negro');
  assert.equal(cards[1].href, '/items/2');
  assert.equal(cards[1].views, 53);
  assert.equal(cards[1].likes, 5);
  assert.equal(cards[1].price, '3,00 €');
  assert.equal(cards[5].active, false);
});

test('buildReport ignora no activos y separa sin movimiento y los que más se mueven', () => {
  const rep = closet.buildReport(closet.readCards(fakeDoc(ITEMS)));
  assert.equal(rep.total, 5);
  assert.equal(rep.views, 261);
  assert.equal(rep.likes, 55);
  assert.equal(rep.avgViews, 52.2);
  assert.deepEqual(rep.still.map((c) => c.id), ['1', '5']);
  assert.deepEqual(rep.top.map((c) => c.id), ['4', '2', '3']);
});

test('buildReport sin tarjetas no rompe', () => {
  const rep = closet.buildReport([]);
  assert.equal(rep.total, 0);
  assert.equal(rep.avgViews, 0);
  assert.deepEqual(rep.top, []);
});

test('isClosetPage solo con los filtros del armario', () => {
  assert.equal(closet.isClosetPage({ querySelector: (s) => (s === '[data-testid="closet-seller-filters"]' ? {} : null) }), true);
  assert.equal(closet.isClosetPage({ querySelector: () => null }), false);
  assert.equal(closet.isClosetPage(null), false);
});
