// Asistente Vinted — Rendimiento de tu armario
// Lee las tarjetas de anuncios activos que ya están cargadas en la página de tu
// armario (visitas y favoritos que Vinted muestra en cada una) y resume cuáles se
// mueven y cuáles no. Solo lectura del DOM abierto: no abre anuncios, no hace
// scroll ni peticiones, y no actúa sobre ningún anuncio.
(function (root, factory) {
  'use strict';

  var api = factory();
  var VA = (root.VintedAssistant = root.VintedAssistant || {});
  VA.closet = api;

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TOP_N = 5;

  function clean(v) {
    return String(v == null ? '' : v).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // El armario propio es la única página con los filtros Activos/Ocultos/Vendidos.
  function isClosetPage(doc) {
    try { return !!(doc && doc.querySelector('[data-testid="closet-seller-filters"]')); } catch (e) { return false; }
  }

  // Tarjetas de anuncios activos cargadas en el armario. Las de anuncios ocultos o
  // vendidos no tienen el botón «Destacar» y se marcan como no activas.
  function readCards(doc) {
    var out = [];
    var seen = {};
    var nodes;
    try { nodes = doc.querySelectorAll('[data-testid="grid-item"]'); } catch (e) { return out; }
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var box = node.querySelector('[data-testid^="product-item-id-"]');
      var idm = box && String(box.getAttribute('data-testid')).match(/^product-item-id-(\d+)$/);
      if (!idm || seen[idm[1]]) continue;
      seen[idm[1]] = 1;
      var id = idm[1];
      var link = node.querySelector('[data-testid="product-item-id-' + id + '--overlay-link"]');
      var labelEl = link && link.querySelector('[title]');
      var label = clean((labelEl && labelEl.getAttribute('title')) || '');
      // El título puede llevar comas: se corta en «, marca:» / «, estado:» / «, tamaño:» o en el precio final.
      var title = clean(label.split(/,\s*(?:marca|estado|tamaño|talla|brand|condition|size):/i)[0].replace(/,\s*[\d.,]+\s*€\s*$/, '')) || 'Sin título';
      var img = node.querySelector('[data-testid="product-item-id-' + id + '--image--img"]');
      var priceEl = node.querySelector('[data-testid="product-item-id-' + id + '--price-text"]');
      var text = clean(node.textContent);
      var vm = text.match(/(\d+)\s*visitas?/i);
      var fm = text.match(/(\d+)\s*favoritos?/i);
      var price = priceEl ? clean(priceEl.textContent) : '';
      if (!price) { var pm = label.match(/([\d.,]+\s*€)\s*$/); price = pm ? clean(pm[1]) : ''; }
      out.push({
        id: id,
        title: title,
        href: link ? (link.getAttribute('href') || '').split('?')[0] : '/items/' + id,
        thumb: img ? (img.getAttribute('src') || '') : '',
        price: price,
        views: vm ? parseInt(vm[1], 10) : null,
        likes: fm ? parseInt(fm[1], 10) : null,
        active: !!node.querySelector('[data-testid="bump-button"]')
      });
    }
    return out;
  }

  // Resume el rendimiento: totales, anuncios sin movimiento y los que más se mueven.
  function buildReport(cards) {
    var list = (cards || []).filter(function (c) { return c && c.active !== false && c.views != null && c.likes != null; });
    var views = 0, likes = 0;
    list.forEach(function (c) { views += c.views; likes += c.likes; });
    var still = list.filter(function (c) { return c.views === 0 && c.likes === 0; });
    // Más movimiento: por visitas y, a igualdad, por favoritos (los favoritos pesan más).
    var top = list.filter(function (c) { return c.views > 0 || c.likes > 0; }).slice().sort(function (a, b) {
      return (b.views + b.likes * 5) - (a.views + a.likes * 5);
    }).slice(0, TOP_N);
    return {
      total: list.length,
      views: views,
      likes: likes,
      avgViews: list.length ? Math.round(views / list.length * 10) / 10 : 0,
      still: still,
      top: top
    };
  }

  return {
    TOP_N: TOP_N,
    isClosetPage: isClosetPage,
    readCards: readCards,
    buildReport: buildReport
  };
});
