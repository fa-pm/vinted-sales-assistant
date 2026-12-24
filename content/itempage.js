// Asistente Vinted — Lectura de la página pública de TU anuncio
// Permite copiar (guardar en local) un anuncio desde su propia página, sin pasar
// por el formulario de edición. Solo lee el DOM ya cargado: no abre otras páginas,
// no hace peticiones y no actúa sobre el anuncio. Solo se activa en anuncios tuyos
// (los que tienen el botón «Editar anuncio»), nunca en los de otros vendedores.
(function (root, factory) {
  'use strict';

  var api = factory();
  var VA = (root.VintedAssistant = root.VintedAssistant || {});
  VA.itempage = api;

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MAX_PHOTOS = 20;
  // Atributos que no son datos del anuncio.
  var SKIP_ATTR = /(faq-link|menu-button|upload_date)$/;

  function clean(v) {
    return String(v == null ? '' : v).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function isItemUrl(href) {
    var path = '';
    try { path = new URL(String(href == null ? '' : href)).pathname; }
    catch (e) { path = String(href == null ? '' : href).split(/[?#]/)[0]; }
    path = path.replace(/\/+$/, '');
    return /(?:^|\/)items\/\d+(?:-[^/]*)?$/i.test(path);
  }

  function q(doc, sel) {
    try { return doc.querySelector(sel); } catch (e) { return null; }
  }

  function qa(doc, sel) {
    try { return Array.prototype.slice.call(doc.querySelectorAll(sel)); } catch (e) { return []; }
  }

  // Solo anuncios propios: Vinted muestra «Editar anuncio» únicamente al vendedor.
  function isOwnItemPage(doc, href) {
    if (!doc || !isItemUrl(href)) return false;
    return !!q(doc, '[data-testid="item-edit-button"]');
  }

  function readLd(doc) {
    var scripts = qa(doc, 'script[type="application/ld+json"]');
    for (var i = 0; i < scripts.length; i++) {
      try {
        var j = JSON.parse(scripts[i].textContent || '');
        var list = Array.isArray(j) ? j : [j];
        for (var k = 0; k < list.length; k++) {
          if (list[k] && list[k]['@type'] === 'Product') return list[k];
        }
      } catch (e) { /* siguiente */ }
    }
    return null;
  }

  function text(el) { return el ? String(el.innerText != null ? el.innerText : el.textContent || '') : ''; }

  // «Estado\nMuy bueno» → «Muy bueno»
  function attrValue(el) {
    var lines = text(el).split(/\n+/).map(clean).filter(Boolean);
    return lines.length > 1 ? lines.slice(1).join(', ') : '';
  }

  function formatPrice(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    return n.toFixed(2).replace('.', ',') + ' €';
  }

  function parsePrice(raw) {
    var m = String(raw || '').replace(/\s/g, '').match(/(\d+(?:[.,]\d+)?)/);
    if (!m) return null;
    var v = parseFloat(m[1].replace(',', '.'));
    return isFinite(v) ? v : null;
  }

  // Misma foto en distintos tamaños: se compara por la ruta sin parámetros.
  function photoKey(src) {
    return String(src || '').split('?')[0].replace(/\/(?:f\d+|t\d+|big|medium|small)\//, '/');
  }

  function readImages(doc, ld) {
    var seen = {};
    var out = [];
    function add(src, w, h) {
      src = String(src || '');
      if (!/^https:\/\/[^/]*vinted\.net\//i.test(src)) return;
      var k = photoKey(src);
      if (seen[k] || out.length >= MAX_PHOTOS) return;
      seen[k] = true;
      out.push({ src: src, width: w || 0, height: h || 0 });
    }
    // Galería del anuncio (no las fotos de «artículos similares» ni el avatar).
    var scope = qa(doc, '[class*="item-photos"] img, [data-testid^="item-photo-"] img');
    scope.forEach(function (im) { add(im.currentSrc || im.src || im.getAttribute('src'), im.naturalWidth, im.naturalHeight); });
    if (ld && ld.image) (Array.isArray(ld.image) ? ld.image : [ld.image]).forEach(function (s) { add(typeof s === 'string' ? s : s && s.url); });
    return out;
  }

  // Devuelve { snapshot, images } con la misma forma que usa el guardado desde el
  // formulario (title, description, price.raw, category, brand, condition, color,
  // material, size, extras, lang), o null si no hay datos suficientes.
  function readItemPage(doc) {
    if (!doc) return null;
    var ld = readLd(doc);
    var h1 = q(doc, 'h1');
    var title = clean((ld && ld.name) || text(h1));
    if (!title) return null;

    var description = '';
    if (ld && typeof ld.description === 'string') description = ld.description;
    else {
      var dEl = q(doc, '[itemprop="description"]');
      description = text(dEl);
    }
    description = String(description).replace(/\r\n?/g, '\n').trim();

    var priceRaw = clean(text(q(doc, '[data-testid="item-price"]')));
    if (!priceRaw && ld && ld.offers && ld.offers.price != null) priceRaw = formatPrice(Number(ld.offers.price));
    var priceValue = parsePrice(priceRaw);

    var attrs = {};
    qa(doc, '[data-testid^="item-attributes-"]').forEach(function (el) {
      var id = String(el.getAttribute('data-testid') || '').replace(/^item-attributes-/, '');
      if (!id || SKIP_ATTR.test('item-attributes-' + id)) return;
      var v = attrValue(el);
      if (v) attrs[id] = v;
    });

    var brand = clean((ld && ld.brand && (ld.brand.name || ld.brand)) || '');
    if (!brand) {
      var bRow = qa(doc, '.details-list__item').map(text).filter(function (t) { return /^\s*Marca/i.test(t); })[0];
      if (bRow) brand = clean(bRow.replace(/^\s*Marca\s*/i, ''));
    }

    var crumbs = qa(doc, 'a[href*="referrer=item-crumbs"]').map(function (a) { return clean(text(a)); }).filter(Boolean);
    var category = crumbs.length ? crumbs.join(' > ') : clean(ld && ld.category);

    var known = { status: 1, size: 1, color: 1, material: 1, brand: 1 };
    var extras = Object.keys(attrs).filter(function (k) { return !known[k]; }).slice(0, 6)
      .map(function (k) { return { label: k.replace(/_/g, ' '), value: attrs[k] }; });

    var snapshot = {
      title: title,
      description: description,
      price: { raw: priceRaw, value: priceValue },
      category: category,
      brand: brand,
      condition: clean(attrs.status),
      color: clean(attrs.color || (ld && ld.color)),
      material: clean(attrs.material || (ld && ld.material)),
      size: clean(attrs.size),
      extras: extras,
      lang: 'es'
    };
    return { snapshot: snapshot, images: readImages(doc, ld) };
  }

  return {
    isItemUrl: isItemUrl,
    isOwnItemPage: isOwnItemPage,
    readItemPage: readItemPage,
    photoKey: photoKey,
    MAX_PHOTOS: MAX_PHOTOS
  };
});
