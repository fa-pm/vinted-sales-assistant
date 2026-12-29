// Tests de la lógica local (sin navegador): generación, hashtags, precio y parseo.
// Ejecutar con: npm test   (Node 18+)
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const extract = require('../content/extract.js');
const analyze = require('../content/analyze.js');

// Snapshot de ejemplo equivalente a un formulario de edición
function baseSnapshot(overrides) {
  return Object.assign({
    url: 'https://www.vinted.es/items/123-edit',
    lang: 'es',
    title: 'Mochila negra',
    description: 'Mochila negra de cuerina en perfecto estado.',
    price: { raw: '3,00 €', value: 3 },
    category: 'Mochilas',
    brand: 'Primark',
    condition: 'Nuevo sin etiquetas',
    color: 'Negro',
    material: '',
    size: 'Única',
    sizeSource: 'form',
    extras: [],
    images: [
      { src: 'data:image/svg+xml,1', alt: 'Mochila negra frontal' },
      { src: 'data:image/svg+xml,2', alt: 'Mochila negra trasera' }
    ],
    priceStrategies: {
      min: { value: 1, label: 'Ganga' },
      mid: { value: 2, label: 'Óptimo' },
      max: { value: 3, label: 'Prémium' }
    }
  }, overrides || {});
}

test('parsePrice entiende los formatos habituales de Vinted', () => {
  assert.equal(extract.parsePrice('3,00 €'), 3);
  assert.equal(extract.parsePrice('3,00\u00a0€'), 3);
  assert.equal(extract.parsePrice('1.234,56 €'), 1234.56);
  assert.equal(extract.parsePrice('1,234.56'), 1234.56);
  assert.equal(extract.parsePrice('12,5'), 12.5);
  assert.equal(extract.parsePrice('3'), 3);
  assert.equal(extract.parsePrice('3.000'), 3000);
  assert.equal(extract.parsePrice('0,50 €'), 0.5);
  assert.equal(extract.parsePrice(''), null);
  assert.equal(extract.parsePrice('abc'), null);
});

test('formatPriceLike imita el formato del input original', () => {
  assert.equal(extract.formatPriceLike(2, '3,00 €'), '2,00\u00a0€');
  assert.equal(extract.formatPriceLike(2.5, '3.00'), '2.50');
  assert.equal(extract.formatPriceLike(1234.5, '3,00 €'), '1.234,50\u00a0€');
  assert.equal(extract.formatPriceLike(9.99, ''), '9,99\u00a0€');
  assert.equal(extract.formatPriceLike(10, '€3.00'), '€\u00a010.00');
});

test('generate: propuesta completa con el ejemplo base', () => {
  const p = analyze.generate(baseSnapshot(), { lang: 'es', tone: 'natural' });

  assert.equal(p.title, 'Mochila negra Primark');
  assert.ok(p.title.length <= 64);
  assert.ok(p.description.length <= 2000);

  // Gancho + detalles + cierre
  assert.match(p.description, /^Mochila negra de Primark\./);
  assert.doesNotMatch(p.description, /• Marca:/); // la marca va en el gancho y en su campo
  assert.match(p.description, /• Color: Negro/);
  assert.match(p.description, /• Material: Cuerina/); // detectado en la descripción
  assert.match(p.description, /• Estado: Nuevo sin etiquetas/);
  assert.doesNotMatch(p.description, /Práctica y versátil/); // nada de frases inventadas
  assert.match(p.description, /Si tienes alguna duda/);

  // Talla "Única" no se añade al título pero sí a los datos
  assert.doesNotMatch(p.title, /Única/);
  assert.equal(p.context.materialSource, 'text');

  // Hashtags esperados, sin duplicados y separados
  for (const tag of ['mochila', 'mochilanegra', 'primark', 'negro', 'cuerina', 'nuevosinetiquetas', 'nuevo']) {
    assert.ok(p.hashtags.includes(tag), `falta #${tag} en ${p.hashtags.join(', ')}`);
  }
  assert.equal(new Set(p.hashtags).size, p.hashtags.length);
  assert.ok(p.hashtags.length <= 12);
  assert.ok(p.description.endsWith(p.hashtags.map((t) => '#' + t).join(' ')));
  // No se cuelan palabras de relleno
  assert.ok(!p.hashtags.includes('perfecto'));
  assert.ok(!p.hashtags.includes('estado'));
});

test('generate: precio recomendado a partir de las estrategias de Vinted', () => {
  const p = analyze.generate(baseSnapshot(), {});
  assert.equal(p.price.current, 3);
  assert.equal(p.price.recommended, 2);
  assert.equal(p.price.level, 'tip');
  assert.match(p.price.reason, /por encima del rango óptimo/);

  const ok = analyze.generate(baseSnapshot({ price: { raw: '2,00 €', value: 2 } }), {});
  assert.equal(ok.price.recommended, 2);
  assert.equal(ok.price.level, 'ok');

  const noStrategies = analyze.generate(baseSnapshot({ priceStrategies: null }), {});
  assert.equal(noStrategies.price.recommended, null);
});

test('generate: talla y marca se añaden al título sin duplicarse', () => {
  const withSize = analyze.generate(baseSnapshot({ size: 'M' }), {});
  assert.equal(withSize.title, 'Mochila negra Primark M');
  assert.doesNotMatch(withSize.description, /• Talla:/); // la talla no va en viñetas
  assert.ok(withSize.hashtags.includes('tallam'));

  const brandInTitle = analyze.generate(baseSnapshot({ title: 'Mochila Primark negra', size: 'Única' }), {});
  assert.equal(brandInTitle.title, 'Mochila Primark negra');
});

test('generate: plantilla fija en español con hashtags al final (sin bloque en inglés)', () => {
  // Tono e idioma ya no cambian el resultado.
  const a = analyze.generate(baseSnapshot(), {});
  const b = analyze.generate(baseSnapshot(), { lang: 'en', tone: 'minimal' });
  assert.equal(a.description, b.description);
  assert.equal(b.lang, 'es');

  assert.doesNotMatch(a.description, /———/);
  assert.doesNotMatch(a.description, /Condition:|Details:|just message me/);
  assert.match(a.description, /^Mochila negra de Primark\.\n\n• Color: Negro\n• Material: Cuerina\n• Estado: Nuevo sin etiquetas\n\nSi tienes alguna duda o necesitas más fotos, escríbeme\./);
  assert.ok(a.description.endsWith(a.hashtags.map((t) => '#' + t).join(' ')));
  for (const w of ['black', 'cotton', 'condition', 'message', 'photos', 'fauxleather']) assert.ok(!a.hashtags.includes(w), w);
});

test('generate: el resumen de la IA va dentro de «Detalles» y los campos en inglés se ignoran', () => {
  const ai = { tipo: 'mochila', resumen: 'Dos bolsillos frontales.', nombre_en: 'black backpack', resumen_en: 'Two front pockets.', detalles: [], palabras_clave: [], confianza: 'alta' };
  const p = analyze.generate(baseSnapshot(), { ai });
  assert.match(p.description, /• Detalles: Dos bolsillos frontales\./);
  assert.doesNotMatch(p.description, /Two front pockets|Black backpack|Details:/);
  assert.ok(!p.hashtags.includes('pockets'));
});

test('generate: sin título ni marca no rompe y crea un título razonable', () => {
  const p = analyze.generate(baseSnapshot({
    title: '', brand: '', category: 'Mochilas', color: 'Negro', size: '', sizeSource: '', description: ''
  }), {});
  assert.equal(p.title, 'Mochila negro');
  assert.ok(p.title.length <= 64);
  assert.ok(p.description.length > 0);
  assert.doesNotMatch(p.description, /• Marca:/);
});

test('generate: es idempotente (aplicar la propuesta y regenerar no cambia nada)', () => {
  for (const extra of [{}, { size: 'M' }, { size: 'M', title: 'Mochila Primark negra' }, { lang: 'en', tone: 'venta' }, { description: '' }]) {
    const snap = baseSnapshot(extra);
    const first = analyze.generate(snap, { lang: extra.lang || 'es', tone: extra.tone || 'natural' });
    const applied = Object.assign({}, snap, {
      title: first.title,
      description: first.description,
      price: { raw: first.price.recommended === 2 ? '2,00 €' : snap.price.raw, value: first.price.recommended === 2 ? 2 : snap.price.value }
    });
    const second = analyze.generate(applied, { lang: extra.lang || 'es', tone: extra.tone || 'natural' });
    assert.equal(second.title, first.title, 'título distinto tras aplicar');
    assert.equal(second.description, first.description, 'descripción distinta tras aplicar');
    assert.deepEqual(second.hashtags, first.hashtags, 'hashtags distintos tras aplicar');
    for (const bad of ['marca', 'color', 'material', 'talla', 'estado', 'unica']) {
      assert.ok(!second.hashtags.includes(bad), `hashtag genérico inesperado #${bad}`);
    }
  }
});

test('tallas: solo se aceptan valores plausibles y se ignora basura como "on"', () => {
  for (const ok of ['Única', 'unica', 'Talla única', 'One Size', 'Estándar', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '3XL', '38', '38,5', '38/40', '36-38', 'S/M', 'Talla 38', 'EU 42', '38 EU', '6-7 años', '12 meses', '0-3 meses', 'M (38)', '38 (M)']) {
    assert.equal(extract.isPlausibleSize(ok), true, `debería aceptar «${ok}»`);
    assert.equal(analyze.isPlausibleSize(ok), true, `analyze debería aceptar «${ok}»`);
  }
  for (const bad of ['on', 'off', 'ON', 'true', 'false', 'yes', 'no', 'none', 'selected', '', '   ', 'perfecto', 'hola', 'a', '123456', 'size', 'unico', 'Mochila', 'Mochila negra']) {
    assert.equal(extract.isPlausibleSize(bad), false, `debería rechazar «${bad}»`);
    assert.equal(analyze.isPlausibleSize(bad), false, `analyze debería rechazar «${bad}»`);
  }

  // Un checkbox con value="on" no debe colarse como talla
  const p = analyze.generate(baseSnapshot({ size: 'on', sizeSource: 'form' }), { tone: 'minimal' });
  assert.equal(p.title, 'Mochila negra Primark');
  assert.ok(!p.description.includes('Talla'));
  assert.ok(!p.description.includes('• Talla'));
  assert.ok(!p.hashtags.includes('tallaon'));
  assert.ok(!p.hashtags.some((t) => t.startsWith('talla')));
  assert.ok(!p.title.includes(' on'));
});

test('detectSizeInText solo devuelve tallas reales (no palabras tras "talla")', () => {
  assert.equal(extract.detectSizeInText('Mochila negra talla en perfecto estado'), '');
  assert.equal(extract.detectSizeInText('Mochila negra talla perfecta'), '');
  assert.equal(extract.detectSizeInText('Vendo mochila talla M'), 'M');
  assert.equal(extract.detectSizeInText('Talla: 38'), '38');
  assert.equal(extract.detectSizeInText('talla única'), 'Única');
  assert.equal(extract.detectSizeInText('Size: One Size'), 'Única');
  assert.equal(extract.detectSizeInText('Mochila negra de cuerina'), '');
});

test('generate: la descripción solo usa datos reales del formulario y del anuncio', () => {
  const snap = baseSnapshot({ size: '', tone: undefined });
  const p = analyze.generate(snap, {});

  // Título: solo título original + marca del formulario
  assert.equal(p.title, 'Mochila negra Primark');

  // Bloque en español: gancho + bullets con datos del formulario / texto original + cierre
  const lines = p.body.split('\n\n———\n\n')[0].split('\n').filter(Boolean);
  assert.equal(lines[0], 'Mochila negra de Primark.');
  assert.deepEqual(lines.slice(1), [
    '• Color: Negro',
    '• Material: Cuerina', // estaba en la descripción original
    '• Estado: Nuevo sin etiquetas',
    'Si tienes alguna duda o necesitas más fotos, escríbeme.'
  ]);

  // No se inventan frases de marketing ni características que no estén en los datos
  for (const invented of ['Práctica', 'versátil', 'día a día', 'cómoda', 'ideal', 'perfecta para']) {
    assert.ok(!p.description.toLowerCase().includes(invented.toLowerCase()), `no debería contener «${invented}»`);
  }
  assert.ok(!p.description.includes('Talla') && !p.description.includes('Size'), 'no hay talla en el formulario ni en el texto');
});

test('generate: recorta título y descripción a los límites de Vinted', () => {
  const longTitle = 'Mochila negra de gran capacidad con múltiples compartimentos y cremalleras resistentes al agua';
  const p1 = analyze.generate(baseSnapshot({ title: longTitle }), {});
  assert.ok(p1.title.length <= analyze.TITLE_MAX, `título de ${p1.title.length} caracteres`);

  const longDesc = Array(400).fill('palabra').join(' ');
  const manyKeywords = 'escolar viaje portatil ordenador senderismo montana playa gimnasio trabajo universidad';
  const p2 = analyze.generate(baseSnapshot({ title: 'Mochila negra ' + manyKeywords, description: longDesc }), {});
  assert.ok(p2.description.length <= analyze.DESC_MAX, `descripción de ${p2.description.length} caracteres`);
});

test('hashtags: categorías, singular y combinación con color', () => {
  assert.equal(analyze.categorySingular('Mochilas'), 'mochila');
  assert.equal(analyze.categorySingular('Pantalones'), 'pantalon');
  assert.equal(analyze.categorySingular('Camisetas'), 'camiseta');
  assert.equal(analyze.categorySingular('Jerséis'), 'jersey');
  assert.equal(analyze.categorySingular('Bikinis'), 'bikini');

  const p = analyze.generate(baseSnapshot({ category: 'Vestidos', color: 'Rojo', title: 'Vestido rojo', brand: 'Zara' }), {});
  assert.ok(p.hashtags.includes('vestido'));
  assert.ok(p.hashtags.includes('vestidorojo'));
  assert.ok(p.hashtags.includes('zara'));
  assert.ok(p.hashtags.includes('rojo'));
});

test('marca genérica no genera hashtag ni relleno de marca', () => {
  const p = analyze.generate(baseSnapshot({ brand: 'Sin marca' }), {});
  assert.ok(!p.hashtags.includes('sinmarca'));
  assert.doesNotMatch(p.description, /• Marca:/);
  assert.match(p.description, /^Mochila negra\./);
});

test('colores y estados se reconocen en varios idiomas', () => {
  assert.equal(analyze.detectColor('Mochila NEGRA de cuerina').key, 'negro');
  assert.equal(analyze.detectColor('Bolso azul marino').key, 'azul');
  assert.equal(analyze.matchCondition('Nuevo sin etiquetas'), 'new_without_tags');
  assert.equal(analyze.matchCondition('New with tags'), 'new_with_tags');
  assert.equal(analyze.matchCondition('Muy bueno'), 'very_good');
  assert.equal(analyze.matchCondition('Satisfactorio'), 'satisfactory');
  assert.equal(analyze.matchCondition('Nonexistent'), null);
  assert.ok(analyze.colorsSimilar('Marrón', 'marrón claro'));
  assert.ok(!analyze.colorsSimilar('Negro', 'Azul marino'));
});

test('generate con IA local: usa lo visible en las fotos para completar y enriquecer la propuesta', () => {
  const snap = baseSnapshot({
    title: '', category: '', brand: '', color: '', material: '', size: '', sizeSource: '', description: '', condition: ''
  });
  const ai = {
    tipo: 'mochila', color: 'negra', material: 'lona', estado: 'parece nuevo',
    detalles: ['cremallera frontal', 'dos bolsillos'],
    palabras_clave: ['mochila escolar', 'bandolera'],
    resumen: 'Mochila negra de lona con cremallera frontal y dos bolsillos.',
    confianza: 'alta'
  };
  const p = analyze.generate(snap, { tone: 'minimal', ai });

  // Título: tipo y color de la IA cuando el formulario no los trae
  assert.equal(p.title, 'Mochila negra');
  // Descripción: gancho + ficha + descripción nueva de la IA dentro de «Detalles»
  assert.match(p.description, /^Mochila negra\./);
  assert.match(p.description, /• Color: Negro/);
  assert.match(p.description, /• Material: Lona/);
  assert.match(p.description, /• Estado: parece nuevo/);
  assert.match(p.description, /• Detalles: Mochila negra de lona con cremallera frontal y dos bolsillos\./);
  // La descripción de la IA no se repite fuera de «Detalles»
  assert.equal((p.description.match(/Mochila negra de lona con cremallera frontal y dos bolsillos\./g) || []).length, 1);
  // Hashtags: se añaden las palabras clave de la IA
  assert.ok(p.hashtags.includes('mochila'));
  assert.ok(p.hashtags.includes('mochilanegra'));
  assert.ok(p.hashtags.includes('mochilaescolar'));
  assert.ok(p.hashtags.includes('bandolera'));
  assert.ok(p.hashtags.length <= analyze.MAX_HASHTAGS);
  // Contexto: deja constancia de qué huecos ha rellenado la IA
  assert.equal(p.context.materialSource, 'ai');
  assert.equal(p.context.colorSource, 'ai');
  assert.equal(p.context.aiUsed.tipo, true);
  assert.equal(p.context.aiUsed.color, true);
  assert.equal(p.context.aiUsed.material, true);
  assert.equal(p.context.aiUsed.estado, true);
  assert.equal(p.context.aiUsed.detalles, true);
  assert.equal(p.context.aiUsed.resumen, true);
  assert.equal(p.context.aiUsed.palabras_clave, true);
});

test('generate con IA local: los datos del formulario mandan sobre la IA', () => {
  const ai = {
    tipo: 'bolso', color: 'azul', material: 'metal', estado: 'usado',
    detalles: ['banda horizontal'], palabras_clave: ['mochila negra'], resumen: 'Mochila con banda horizontal.',
    confianza: 'alta'
  };
  const p = analyze.generate(baseSnapshot(), { tone: 'minimal', ai });

  assert.equal(p.title, 'Mochila negra Primark'); // no lo cambia por "bolso"
  assert.match(p.description, /• Color: Negro/);
  assert.match(p.description, /• Material: Cuerina/);
  assert.match(p.description, /• Estado: Nuevo sin etiquetas/);
  assert.match(p.description, /• Detalles: Mochila con banda horizontal\./);
  assert.equal((p.description.match(/Mochila con banda horizontal\./g) || []).length, 1);
  // No se cuelan los atributos de la IA que contradicen al formulario
  assert.doesNotMatch(p.description, /• Color: azul/);
  assert.doesNotMatch(p.description, /• Material: metal/);
  assert.doesNotMatch(p.description, /• Estado: usado/);
  assert.equal(p.context.materialSource, 'text');
  assert.equal(p.context.aiUsed.tipo, false);
  assert.equal(p.context.aiUsed.color, false);
  assert.equal(p.context.aiUsed.material, false);
  assert.equal(p.context.aiUsed.estado, false);
});

test('generate con IA local: es idempotente al aplicar la propuesta y regenerar', () => {
  const ai = {
    tipo: 'mochila', color: 'negra', material: 'lona', estado: 'parece nuevo',
    detalles: ['cremallera frontal', 'dos bolsillos'],
    palabras_clave: ['mochila escolar', 'bandolera'],
    resumen: 'Mochila negra de lona con cremallera frontal y dos bolsillos.',
    confianza: 'alta'
  };
  const cases = [
    baseSnapshot(),
    baseSnapshot({ title: '', category: '', brand: '', color: '', material: '', size: '', sizeSource: '', description: '' }),
    baseSnapshot({ lang: 'en' })
  ];
  for (const snap of cases) {
    const opts = { lang: snap.lang || 'es', tone: 'natural', ai };
    const first = analyze.generate(snap, opts);
    const applied = Object.assign({}, snap, { title: first.title, description: first.description });
    const second = analyze.generate(applied, opts);
    assert.equal(second.title, first.title, 'título distinto tras aplicar');
    assert.equal(second.description, first.description, 'descripción distinta tras aplicar');
    assert.deepEqual(second.hashtags, first.hashtags, 'hashtags distintos tras aplicar');
    assert.equal((second.description.match(/Mochila negra de lona/g) || []).length, 1, 'resumen duplicado');
  }
});

test('generate con IA local: tolera resultados raros o incompletos sin romper', () => {
  const empty = analyze.generate(baseSnapshot(), { tone: 'minimal', ai: { detalles: [], palabras_clave: [], resumen: '', tipo: '', color: '', material: '', estado: '' } });
  const base = analyze.generate(baseSnapshot(), { tone: 'minimal' });
  assert.equal(empty.description, base.description);
  assert.deepEqual(empty.hashtags, base.hashtags);

  const weird = analyze.generate(baseSnapshot({ title: 'Bolsa', color: '', description: '' }), { ai: { tipo: { x: 1 }, color: 42, material: null, estado: ['no'], detalles: 'no-es-lista', palabras_clave: [null, '', 'ok'], resumen: 123, confianza: 'alta' } });
  assert.equal(weird.context.aiUsed.tipo, false);
  assert.ok(weird.hashtags.includes('ok'));
  assert.match(weird.description, /• Color: 42/);
  assert.match(weird.description, /• Detalles: 123/);
});

test('generate con IA local: con texto en el formulario deja solo la descripción nueva combinada, no el texto antiguo + el nuevo', () => {
  const oldDesc = 'Mochila que usé poco, está como nueva. Tiene un pequeño arañazo abajo. ' +
    'La compré en una tienda local y la usé solo un par de veces, ideal para viajar.';
  const snap = baseSnapshot({ title: 'Mochila negra', description: oldDesc });
  const ai = {
    color: 'negra', material: 'lona', detalles: ['cremallera frontal'],
    palabras_clave: ['mochila escolar'], resumen: 'Mochila negra de lona con cremallera frontal.', confianza: 'alta'
  };
  const p = analyze.generate(snap, { tone: 'natural', ai });

  // Resultado único: datos del formulario + descripción nueva de la IA en «Detalles»
  assert.match(p.description, /^Mochila negra de Primark\./);
  assert.match(p.description, /• Detalles: Mochila negra de lona con cremallera frontal\./);
  assert.ok(p.description.indexOf('• Detalles: Mochila negra de lona') < p.description.indexOf('Si tienes alguna duda'));
  assert.equal(p.context.formHasText, true);
  assert.equal(p.context.descriptionSource, 'combined');

  // El texto antiguo no se pega junto al nuevo ni se duplica la descripción de la IA
  assert.doesNotMatch(p.description, /Mochila que usé poco/);
  assert.equal((p.description.match(/Mochila negra de lona con cremallera frontal\./g) || []).length, 1);
  assert.equal(p.description.endsWith(p.hashtags.map((t) => '#' + t).join(' ')), true);

  // Al aplicar y regenerar, el resultado es estable y sigue habiendo una sola descripción
  const applied = Object.assign({}, snap, { title: p.title, description: p.description });
  const again = analyze.generate(applied, { tone: 'natural', ai });
  assert.equal(again.description, p.description);
  assert.equal((again.description.match(/Mochila negra de lona con cremallera frontal\./g) || []).length, 1);
  assert.doesNotMatch(again.description, /Mochila que usé poco/);

  // Sin resultado de IA se usa la plantilla como siempre, también sin arrastrar el texto antiguo
  const noAi = analyze.generate(snap, { tone: 'natural' });
  assert.equal(noAi.context.descriptionSource, 'template');
  assert.doesNotMatch(noAi.description, /^Mochila que usé poco/);
  assert.doesNotMatch(noAi.description, /Mochila negra de lona con cremallera frontal/);
});

test('generate con IA local: sin texto en el formulario se genera todo desde la plantilla', () => {
  const snap = baseSnapshot({
    title: '', description: '', brand: '', category: '', color: '', material: '',
    condition: '', size: '', sizeSource: ''
  });
  const ai = {
    tipo: 'mochila', color: 'negra', material: 'lona', detalles: ['dos bolsillos'],
    resumen: 'Mochila negra de lona con dos bolsillos.', confianza: 'alta'
  };
  const p = analyze.generate(snap, { tone: 'minimal', ai });

  assert.equal(p.context.formHasText, false);
  assert.equal(p.context.descriptionSource, 'template');
  assert.match(p.description, /^Mochila negra\./);
  assert.match(p.description, /• Color: Negro/);
  assert.match(p.description, /• Detalles: Mochila negra de lona con dos bolsillos\./);
  assert.equal((p.description.match(/Mochila negra de lona con dos bolsillos\./g) || []).length, 1);
});

test('generate con IA local: el título también se combina con lo escrito usando lo que ve la IA', () => {
  // Título escrito escueto: la IA aporta tipo y color que faltan, sin duplicar ni pisar lo escrito.
  const snap = baseSnapshot({
    title: 'Mochila', brand: '', category: '', color: '', material: '', size: '', sizeSource: '', description: ''
  });
  const ai = {
    tipo: 'mochila', color: 'negra', material: 'lona', estado: 'parece nuevo',
    detalles: ['cremallera frontal'], palabras_clave: ['bandolera'],
    resumen: 'Mochila negra de lona con cremallera frontal.', confianza: 'alta'
  };
  const p = analyze.generate(snap, { tone: 'minimal', ai });
  assert.equal(p.title, 'Mochila negra');
  assert.equal(p.context.titleSource, 'combined');

  // Al aplicar y regenerar no se duplica el color ni el tipo
  const applied = Object.assign({}, snap, { title: p.title, description: p.description });
  const again = analyze.generate(applied, { tone: 'minimal', ai });
  assert.equal(again.title, p.title);

  // Si el título ya menciona el color (aunque sea en otra forma: negra/negro), no lo repite
  const withColor = analyze.generate(baseSnapshot({ title: 'Mochila negra', brand: '', category: '', color: '' }), { tone: 'minimal', ai });
  assert.equal(withColor.title, 'Mochila negra');

  // Título vacío: se genera desde la plantilla con el tipo y color de la IA
  const emptyTitle = analyze.generate(
    baseSnapshot({ title: '', brand: '', category: '', color: '', material: '', size: '', sizeSource: '', description: '' }),
    { tone: 'minimal', ai }
  );
  assert.equal(emptyTitle.title, 'Mochila negra');
  assert.equal(emptyTitle.context.titleSource, 'template');

  // Nunca se pasa de 64 caracteres aunque se añadan extras de la IA
  const long = analyze.generate(baseSnapshot({ title: 'Mochila negra de gran capacidad con muchos compartimentos', brand: 'Primark', category: '', color: '' }), { tone: 'minimal', ai });
  assert.ok(long.title.length <= analyze.TITLE_MAX);
  assert.ok(long.title.startsWith('Mochila negra de gran capacidad'));
});

test('buildInsights: incluye lo que ha visto la IA local y avisa si tiene poca confianza', () => {
  const snap = baseSnapshot();
  const p = analyze.generate(snap, {});
  const ai = { tipo: 'mochila', color: 'Negro', material: 'Cuerina', estado: 'parece nuevo', detalles: ['cremallera'], palabras_clave: ['mochila'], resumen: 'Mochila negra.', confianza: 'alta' };
  const text = analyze.buildInsights(snap, p, null, ai).map((i) => i.level + ':' + i.text).join('\n');
  assert.match(text, /La IA local ha visto en las fotos: tipo: mochila · color: Negro · material: Cuerina · estado: parece nuevo/);
  assert.match(text, /La propuesta incluye el resumen y los detalles visibles/);
  assert.doesNotMatch(text, /poca confianza/);

  const low = analyze.buildInsights(snap, p, null, Object.assign({}, ai, { confianza: 'baja' })).map((i) => i.level + ':' + i.text).join('\n');
  assert.match(low, /warn:La IA no está segura/);
});

test('buildInsights: avisos de fotos, color, campos y precio', () => {
  const snap = baseSnapshot({ images: [{ src: 'x' }], material: '', size: '' });
  const p = analyze.generate(snap, {});
  const ia = { colorDetected: 'Rojo', notes: [] };
  const insights = analyze.buildInsights(snap, p, ia);
  const text = insights.map((i) => i.level + ':' + i.text).join('\n');

  assert.match(text, /Solo hay 1 foto/);
  assert.match(text, /no coincide con el dominante de la foto/);
  assert.match(text, /No se ha detectado la talla/);
  assert.match(text, /Material detectado en la descripción: «Cuerina»/);
  assert.match(text, /por encima del rango óptimo/);
  assert.match(text, /Título sugerido/);

  const noImages = analyze.buildInsights(baseSnapshot({ images: [] }), p, null).map((i) => i.text).join('\n');
  assert.match(noImages, /No se han detectado fotos/);
});

test('buildInsights avisa si la propuesta pierde datos concretos del texto anterior', () => {
  const snap = baseSnapshot({ description: 'Mochila negra, usada 2 veces. Mide 40 cm y tiene una mancha en el bolsillo.' });
  const p = analyze.generate(snap, {});
  const warn = analyze.buildInsights(snap, p, null, null).find((i) => i.level === 'warn' && /menciona/.test(i.text));
  assert.ok(warn, 'debería avisar');
  assert.match(warn.text, /40 cm/);
  assert.match(warn.text, /2 veces/);
  assert.match(warn.text, /mancha/);
  // Con una descripción de la IA que los recoge, ya no avisa
  const ai = { tipo: 'mochila', resumen: 'Usada 2 veces, mide 40 cm. Tiene una mancha en el bolsillo.', detalles: [], palabras_clave: [], confianza: 'alta' };
  const p2 = analyze.generate(snap, { ai });
  assert.ok(!analyze.buildInsights(snap, p2, null, ai).some((i) => /menciona/.test(i.text)));
});

test('generate: la IA no puede inventar valoraciones ni perder las advertencias del vendedor', () => {
  const orig = 'Bolso blanco y pequeño (tamaño de fiesta) de Bershka. Se cierra con corchetes y tiene un bolsillo con cremallera en el interior. Sólo que le falta la etiqueta interior (tercera foto).\nLleva mucho tiempo guardado asi que mejor preguntar antes de comprar para enviar más fotos y revisar como esta la polipiel';
  const snap = baseSnapshot({ title: 'Bolso blanco Bershka', description: orig, category: 'Bolsos', brand: 'Bershka', condition: '', color: 'Blanco', material: 'Polipiel', size: '' });
  const ai = {
    tipo: 'bolso', color: 'blanco', material: 'polipiel', estado: '', detalles: [], palabras_clave: [], confianza: 'alta',
    resumen: 'Bolso blanco pequeño con cadena metálica. No tiene etiqueta interior, pero la polipiel parece en buen estado tras guardar tiempo.',
  };
  const p = analyze.generate(snap, { ai });
  // Fuera la valoración inventada, pero se conserva el resto de la frase
  assert.doesNotMatch(p.description, /buen estado/);
  assert.match(p.description, /No tiene etiqueta interior\./);
  // Se conservan tus frases con la advertencia y la referencia a la foto
  assert.match(p.description, /\(tercera foto\)/);
  assert.match(p.description, /mejor preguntar antes de comprar/);
  assert.match(p.description, /Material: Polipiel/);
  assert.doesNotMatch(p.description, /faux leather|Please ask|———/i);
  // Sin avisos de datos perdidos y sin marca duplicada ni hashtags basura
  assert.ok(!analyze.buildInsights(snap, p, null, ai).some((i) => /menciona/.test(i.text)));
  for (const bad of ['tercera', 'falta', 'tamano', 'enviar']) assert.ok(!p.hashtags.includes(bad), bad);
  // Aplicar la propuesta y regenerar no cambia nada
  assert.equal(analyze.generate(Object.assign({}, snap, { description: p.description }), { ai }).description, p.description);
  // Si el vendedor sí escribe «buen estado», se respeta
  const own = analyze.generate(Object.assign({}, snap, { description: orig + ' Está en buen estado.' }), { ai });
  assert.match(own.description, /buen estado/);
});

test('generate: la descripción no habla del vendedor en tercera persona', () => {
  const snap = baseSnapshot({ title: 'Falda Pimkie', description: '', category: 'Faldas', brand: 'Pimkie', condition: 'Nuevo sin etiquetas', color: 'Multicolor', size: 'M' });
  const ai = {
    tipo: 'falda', color: 'multicolor', material: '', estado: '', detalles: [], palabras_clave: [], confianza: 'alta',
    resumen: 'Falda con franjas geométricas en tonos naranjas, grises y blancos. Cintura elástica blanca. El vendedor estima que la talla es M y afirma que no tiene uso.'
  };
  const d = analyze.generate(snap, { ai }).description;
  assert.doesNotMatch(d, /vendedor/i);
  assert.match(d, /La talla es M y no tiene uso\./);
});

test('importantInsights: solo advertencias y pocas fotos, máximo 3', () => {
  const list = [
    { level: 'tip', text: 'Título sugerido' },
    { level: 'info', text: 'Descripción larga' },
    { key: 'photos', level: 'info', text: 'Tienes 2 fotos' },
    { level: 'warn', text: 'Falta algo' },
    { key: 'price', level: 'tip', text: 'Precio alto' },
    { level: 'ok', text: 'Todo bien' },
    { level: 'warn', text: 'Otro aviso' }
  ];
  const out = analyze.importantInsights(list, 3);
  assert.deepEqual(out.map((i) => i.text), ['Falta algo', 'Otro aviso', 'Tienes 2 fotos']);
  assert.ok(!analyze.importantInsights(list, 5).some((i) => i.key === 'price'), 'el precio no va en los avisos');
  assert.deepEqual(analyze.importantInsights([{ level: 'tip', text: 'x' }, { level: 'ok', text: 'y' }]), []);
  assert.deepEqual(analyze.importantInsights(null), []);
});

test('importantInsights con un anuncio real: no enseña avisos informativos', () => {
  const snap = baseSnapshot();
  const p = analyze.generate(snap, {});
  const all = analyze.buildInsights(snap, p, null, null);
  const imp = analyze.importantInsights(all, 3);
  assert.ok(imp.length <= 3);
  assert.ok(imp.every((i) => i.level === 'warn' || i.key === 'photos'));
});

test('generate: el fondo de la foto no entra en la descripción', () => {
  const snap = baseSnapshot({ title: 'Pantalón capri blanco', description: '', category: 'Pantalones', brand: '', condition: '', color: 'Blanco', size: 'L/XL' });
  const ai = {
    tipo: 'pantalón capri', color: 'blanco', material: '', estado: '', detalles: [], palabras_clave: [], confianza: 'alta',
    resumen: 'Pantalón capri con cintura elástica y cuerda de ajuste negra con texto repetido. Incluye etiqueta interior, talla L/XL. El artículo se encuentra doblado sobre una superficie con estampado floral.'
  };
  const d = analyze.generate(snap, { ai }).description;
  assert.match(d, /cintura elástica y cuerda de ajuste negra/);
  assert.doesNotMatch(d, /superficie|doblado|floral/);
});

/* ---------------- estado y hashtags de la IA ---------------- */

const bufandaSnap = {
  title: 'Bufanda',
  description: 'Bufanda gruesa de cuadros. Mide unos 190 cm de largo (medida con la bufanda doblada) y 45 cm de ancho.\nLe quité la etiqueta hace tiempo.\nTiene muy pocos usos.\nSi necesitas más fotos no dudes en escribirme.',
  price: {}, images: [], extras: []
};

test('los flecos de diseño no se cuentan como desgaste en el estado', () => {
  const ai = {
    tipo: 'bufanda', color: 'beige', material: '', estado: 'Con signos de uso visibles en los bordes y fruncidos',
    detalles: [], palabras_clave: [], resumen: 'Bufanda con estampado a cuadros.', confianza: 'media'
  };
  const out = analyze.generate(bufandaSnap, { ai });
  assert.ok(!/Estado:/.test(out.description), out.description);
  assert.ok(!/signos de uso/i.test(out.description));
});

test('«signos de uso» de la IA se descarta si el vendedor dice que tiene pocos usos', () => {
  const ai = { tipo: 'bufanda', color: 'beige', material: '', estado: 'Con signos de uso', detalles: [], palabras_clave: [], resumen: 'Bufanda suave.', confianza: 'media' };
  assert.ok(!/signos de uso/i.test(analyze.generate(bufandaSnap, { ai }).description));
  // Sin esa frase del vendedor, la valoración de la IA se mantiene.
  const sinUsos = Object.assign({}, bufandaSnap, { description: 'Bufanda suave de lana.' });
  assert.ok(/signos de uso/i.test(analyze.generate(sinUsos, { ai }).description));
});

test('las palabras clave con conjunciones, medidas o relleno no se convierten en hashtags', () => {
  const ai = {
    tipo: 'bufanda', color: 'beige', material: '', estado: '', detalles: [],
    palabras_clave: ['bufandas y pañuelos', 'medida 208 cm', 'aproximadamente', 'estampado a cuadros', 'flecos'],
    resumen: 'Bufanda con flecos.', confianza: 'media'
  };
  const out = analyze.generate(bufandaSnap, { ai });
  const tags = out.hashtags.join(' ');
  assert.ok(/estampadoacuadros/.test(tags) && /flecos/.test(tags), tags);
  assert.ok(!/bufandasypa|medida208|aproximadamente/.test(tags), tags);
  ['hace', 'dudes', 'largo', 'doblado', 'mitad', 'ancho', 'imagen', 'quite'].forEach((w) => {
    assert.ok(!out.hashtags.includes(w), 'hashtag de relleno: ' + w + ' en ' + tags);
  });
});
