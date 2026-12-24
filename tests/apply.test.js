'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const apply = require('../content/apply.js');

test('normLabel ignora mayúsculas, tildes y espacios', () => {
  assert.equal(apply.normLabel('  Muy   BUENO '), 'muy bueno');
  assert.equal(apply.normLabel('Satisfactorio'), 'satisfactorio');
  assert.equal(apply.normLabel('Camión'), 'camion');
  assert.equal(apply.normLabel(null), '');
});

test('matchOption: la marca va siempre exacta', () => {
  const brands = ['Disney x Bershka', 'Bershka', 'Berghaus'];
  assert.equal(apply.matchOption(brands, 'bershka', false), 1);
  assert.equal(apply.matchOption(brands, 'Bersh', false), -1);
  assert.equal(apply.matchOption(['Disney x Bershka'], 'Bershka', false), -1);
  assert.equal(apply.matchOption(brands, '', false), -1);
});

test('matchOption: el estado admite coincidencia parcial', () => {
  const states = ['Nuevo con etiquetas', 'Nuevo sin etiquetas', 'Muy bueno', 'Bueno', 'Satisfactorio'];
  assert.equal(apply.matchOption(states, 'Muy bueno', true), 2);
  assert.equal(apply.matchOption(states, 'bueno', true), 3);   // la exacta gana a «Muy bueno»
  assert.equal(apply.matchOption(states, 'Nuevo sin etiquetas', true), 1);
  assert.equal(apply.matchOption(states, 'Estado: Satisfactorio', true), 4);
  assert.equal(apply.matchOption(states, 'Roto', true), -1);
});

test('priceInputValue escribe siempre el número con punto (la máscara de Vinted rechaza la coma)', () => {
  assert.equal(apply.priceInputValue(3), '3.00');
  assert.equal(apply.priceInputValue(12.5), '12.50');
  assert.equal(apply.priceInputValue('7,5'.replace(',', '.')), '7.50');
  assert.equal(apply.priceInputValue(1234.5), '1234.50');
  assert.equal(apply.priceInputValue(NaN), '');
  assert.equal(apply.priceInputValue(-1), '');
  assert.doesNotMatch(apply.priceInputValue(3), /[,€\s]/);
});
