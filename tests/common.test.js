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
