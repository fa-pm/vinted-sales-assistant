// Asistente Vinted — IA opcional con el servicio que elijas: en tu ordenador (LM Studio,
// Ollama, vLLM…) o en la nube con tu propia clave (OpenAI, Gemini, Claude, OpenRouter u
// otro compatible con OpenAI). Las peticiones las hace el service worker (background.js)
// porque una página https no puede llamar a http://localhost ni a otros servidores por
// mixed-content/CORS, y ahí se guardan las claves: este archivo nunca las ve. Aquí se
// preparan las fotos, el prompt y el parseo de la respuesta.
(function (root) {
  'use strict';

  var VA = (root.VintedAssistant = root.VintedAssistant || {});
  if (!VA.common && typeof module !== 'undefined' && module.exports) require('./common.js');
  var common = VA.common;
  var clean = common.clean;
  var norm = common.norm;
  var sendToBackground = common.sendRuntimeMessage;

  var DEFAULT_BASE_URL = common.DEFAULT_BASE_URL;
  var MAX_IMAGES = 6;
  var MAX_SIDE = 768;
  var JPEG_QUALITY = 0.82;
  var IMAGE_TIMEOUT_MS = 9000;

  /* ------------------------------------------------------------------ */
  /* Prompt                                                              */
  /* ------------------------------------------------------------------ */

  var SYSTEM_ES = [
    'Eres un asistente que describe artículos de segunda mano a partir de lo que se ve en sus fotos y de los datos del anuncio.',
    '',
    'Reglas obligatorias:',
    '1. Describe solo lo que se aprecie con claridad en las fotos. Puedes reformular datos que ya estén en el título o en la descripción actual del anuncio, pero no añadas nada que no aparezca en las fotos ni en esos datos. No inventes marca, talla, modelo, medidas, precio, año ni características. Describe SOLO el artículo que se vende: ignora y NUNCA menciones el fondo, la superficie o el lugar donde está (cama, suelo, mesa, percha, alfombra, tela estampada de fondo), la iluminación, cómo está colocado para la foto ni objetos que no se venden.',
    '2. Los datos del formulario son solo contexto para interpretar las fotos: no los presentes como vistos si no aparecen en las fotos.',
    '3. Si algo no se distingue o no estás seguro, déjalo vacío ("" o []) y baja la confianza. Es mejor decir menos que inventar.',
    '4. No uses lenguaje publicitario ni valoraciones ("ideal", "perfecto", "práctica y versátil", "gran oportunidad"). Redacta SIEMPRE en primera persona (como lo escribiría quien vende: "Tiene cintura elástica. Talla M. Sin uso.") o de forma directa e impersonal sobre el artículo; NUNCA hables del vendedor en tercera persona ("el vendedor estima/afirma/indica que…", "según el vendedor", "la vendedora…") ni atribuyas los datos a nadie: afirma los hechos directamente.',
    '5. Si se incluye un TEXTO ANTERIOR del vendedor, es la fuente PRINCIPAL: el resumen debe CONSERVAR todos sus datos concretos (medidas, usos, modelo, accesorios incluidos, cantidades, condiciones de lote o envío) reformulados con claridad, y las fotos solo los confirman o completan. Los defectos, desperfectos o signos de uso que mencione NUNCA se omiten ni se suavizan. No lo contradigas ni lo ignores por brevedad. Conserva sus advertencias y recomendaciones al comprador (p. ej. "mejor preguntar antes de comprar", "revisar el estado") con el mismo sentido y sus referencias a fotos ("tercera foto"). NO añadas valoraciones positivas que el vendedor no haya escrito ("buen estado", "como nuevo", "perfecto"): si dice que conviene revisar algo, no afirmes que está bien.',
    '6. Responde en español y SOLO con un objeto JSON válido, sin markdown ni texto fuera del JSON, con exactamente estas claves:',
    '{"tipo":"", "color":"", "material":"", "estado":"", "detalles":[], "palabras_clave":[], "resumen":"", "confianza":"alta|media|baja"}',
    '- tipo: qué es el artículo (p. ej. "mochila", "zapatillas", "camiseta"), si se reconoce.',
    '- color: color o colores que se ven claramente.',
    '- material: solo si se distingue a simple vista (p. ej. "lona", "cuero", "metal"); si no, "".',
    '- estado: solo si se aprecia claramente (p. ej. "parece nuevo", "con signos de uso"); si no, "".',
    '- detalles: hasta 5 rasgos del artículo (visibles en las fotos o recogidos del texto anterior: cremalleras, bolsillos, estampados, defectos, marcas de uso...), en frases cortas; nada sobre el fondo ni sobre dónde está colocado.',
    '- palabras_clave: hasta 5 palabras o expresiones cortas útiles para buscar el artículo.',
    '- resumen: descripción nueva y cohesionada (1 a 4 frases, máximo 420 caracteres) que MEZCLE lo que se ve en las fotos con TODA la información útil del TEXTO ANTERIOR y del título (sin perder ningún dato concreto ni defecto), sin repetir la marca, el color, la talla ni el estado (ya van en su propia ficha), sin hashtags, sin precio y sin lenguaje publicitario. Redáctalo con un tono cuidado y de moda, algo femenino, como lo haría una estilista pero sin florituras: usa vocabulario sencillo de prenda y complemento (corte, caída, silueta, cintura, largo, tejido, estampado, cierre, detalle) para decir cómo es, solo con lo que se ve y sin exagerar. Si la categoría es de hombre o de niños, usa un tono neutro.',
    '- confianza: "alta" si las fotos son claras y se ve bien el artículo; "media" si hay dudas; "baja" si apenas se aprecia.'
  ].join('\n');

  var SYSTEM_EN = [
    'You are an assistant that describes second-hand items from what is visible in their photos and the listing data.',
    '',
    'Mandatory rules:',
    '1. Describe only what is clearly visible in the photos. You may rephrase information already present in the listing title or current description, but do not add anything that is not in the photos or in that data. Do not invent brand, size, model, measurements, price, year or features. Describe ONLY the item being sold: ignore and NEVER mention the background, the surface or place it is on (bed, floor, table, hanger, rug, patterned fabric behind it), the lighting, how it is laid out for the photo or objects that are not for sale.',
    '2. The form data is only context to interpret the photos: do not present it as seen unless it appears in the photos.',
    '3. If something is not distinguishable or you are unsure, leave it empty ("" or []) and lower the confidence. Better to say less than to invent.',
    '4. Do not use marketing language or praise ("ideal", "perfect", "practical and versatile", "great deal"). ALWAYS write in the first person (as the person selling would: "It has an elastic waist. Size M. Never worn.") or directly and impersonally about the item; NEVER refer to the seller in the third person ("the seller estimates/states/says that…", "according to the seller", "the owner…") nor attribute facts to anyone: state them directly.',
    '5. If a PREVIOUS TEXT from the seller is included, it is the MAIN source: the summary must KEEP all its concrete facts (measurements, uses, model, included accessories, quantities, bundle or shipping terms), rephrased clearly, and the photos only confirm or complete them. Any defects, damage or signs of wear it mentions must NEVER be omitted or softened. Do not contradict it or drop it for brevity. Keep its warnings and advice to the buyer (e.g. "better ask before buying", "check the condition") with the same meaning and its photo references ("third photo"). Do NOT add positive judgements the seller did not write ("good condition", "like new", "perfect"): if they say something should be checked, do not claim it is fine.',
    '6. Answer in English and ONLY with a valid JSON object, no markdown and no text outside the JSON, with exactly these keys:',
    '{"tipo":"", "color":"", "material":"", "estado":"", "detalles":[], "palabras_clave":[], "resumen":"", "confianza":"alta|media|baja"}',
    '- tipo: what the item is (e.g. "backpack", "sneakers", "t-shirt"), if recognisable.',
    '- color: colour(s) clearly visible.',
    '- material: only if distinguishable at a glance (e.g. "canvas", "leather", "metal"); otherwise "".',
    '- estado: only if clearly visible (e.g. "looks new", "signs of wear"); otherwise "".',
    '- detalles: up to 5 features (visible in the photos or taken from the previous text: zippers, pockets, prints, defects, signs of wear...), in short phrases; nothing about the background or where it is placed.',
    '- palabras_clave: up to 5 short words or phrases useful to search for the item.',
    '- resumen: a new, cohesive description (1 to 4 sentences, max 420 characters) that MERGES what is visible in the photos with ALL the useful information from the PREVIOUS TEXT and the title (losing no concrete fact or defect), without repeating brand, colour, size or condition (they go in their own fields), without hashtags, price or marketing language. Write it in a polished, fashion-aware, slightly feminine tone, like a stylist would but without flourishes: use simple garment and accessory vocabulary (cut, drape, silhouette, waist, length, fabric, print, fastening, detail) to say what it is like, only from what is visible and without exaggerating. If the category is for men or for children, use a neutral tone.',
    '- confianza: "alta" if photos are clear and the item is well visible; "media" if in doubt; "baja" if barely visible.'
  ].join('\n');

  var FORM_LABELS = {
    es: { title: 'Título', category: 'Categoría', brand: 'Marca', color: 'Color', material: 'Material', condition: 'Estado', size: 'Talla', description: 'Descripción actual' },
    en: { title: 'Title', category: 'Category', brand: 'Brand', color: 'Color', material: 'Material', condition: 'Condition', size: 'Size', description: 'Current description' }
  };

  function listFormContext(snapshot, lang) {
    var s = snapshot || {};
    var labels = FORM_LABELS[lang === 'en' ? 'en' : 'es'];
    var keys = ['title', 'category', 'brand', 'color', 'material', 'condition', 'size'];
    var out = [];
    keys.forEach(function (k) {
      var v = clean(s[k]);
      if (!v) return;
      out.push('- ' + labels[k] + ': ' + v);
    });
    return out;
  }

  // Texto anterior del vendedor (sin la plantilla ni los hashtags que genera la
  // propia extensión), con saltos de línea y recortado para no inflar el prompt.
  function priorTextFor(snapshot) {
    var t = common.priorText(snapshot && snapshot.description);
    if (t.length > 1800) t = t.slice(0, 1797).trim() + '…';
    return t;
  }

  function buildUserText(snapshot, lang, imageCount) {
    var es = lang !== 'en';
    var lines = listFormContext(snapshot, lang);
    var prior = priorTextFor(snapshot);
    var n = Math.max(1, Number(imageCount) || 1);
    var head = es
      ? 'Datos del anuncio (contexto; no los des por vistos si no se aprecian en las fotos):'
      : 'Listing data (context; do not assume they are visible unless they appear in the photos):';
    var priorBlock = prior
      ? (es
        ? '\n\nTEXTO ANTERIOR DEL VENDEDOR (fuente PRINCIPAL: conserva todos sus datos concretos y sus defectos en el resumen; las fotos solo los confirman o completan):\n\"\"\"\n' + prior + '\n\"\"\"'
        : '\n\nPREVIOUS TEXT FROM THE SELLER (MAIN source: keep all its concrete facts and defects in the summary; the photos only confirm or complete them):\n\"\"\"\n' + prior + '\n\"\"\"')
      : '';
    var tail = es
      ? 'Observa ' + (n === 1 ? 'la foto adjunta' : 'las ' + n + ' fotos adjuntas') + ' y devuelve el JSON.'
      : 'Look at the ' + (n === 1 ? 'attached photo' : n + ' attached photos') + ' and return the JSON.';
    return head + '\n' + (lines.length ? lines.join('\n') : (es ? '- (sin datos)' : '- (no data)')) + priorBlock + '\n\n' + tail;
  }

  // Mensaje de usuario con partes multimodales (texto + imágenes data-URI).
  function buildMessages(snapshot, lang, imageDataUrls) {
    var imgs = (imageDataUrls || []).filter(Boolean);
    var parts = [{ type: 'text', text: buildUserText(snapshot, lang, imgs.length) }];
    imgs.forEach(function (url) { parts.push({ type: 'image_url', image_url: { url: url } }); });
    return [
      { role: 'system', content: lang === 'en' ? SYSTEM_EN : SYSTEM_ES },
      { role: 'user', content: parts }
    ];
  }

  var RESULT_SCHEMA = {
    type: 'object',
    properties: {
      tipo: { type: 'string' },
      color: { type: 'string' },
      material: { type: 'string' },
      estado: { type: 'string' },
      detalles: { type: 'array', items: { type: 'string' } },
      palabras_clave: { type: 'array', items: { type: 'string' } },
      resumen: { type: 'string' },
      confianza: { type: 'string', enum: ['alta', 'media', 'baja'] }
    },
    required: ['tipo', 'color', 'material', 'estado', 'detalles', 'palabras_clave', 'resumen', 'confianza'],
    additionalProperties: false
  };

  function buildRequestBody(model, snapshot, lang, imageDataUrls, structured) {
    var body = {
      model: model,
      temperature: 0.1,
      max_tokens: 1600,
      stream: false,
      messages: buildMessages(snapshot, lang, imageDataUrls)
    };
    if (structured) {
      body.response_format = {
        type: 'json_schema',
        json_schema: { name: 'analisis_fotos', strict: true, schema: RESULT_SCHEMA }
      };
    }
    return body;
  }

  /* ------------------------------------------------------------------ */
  /* Parseo y normalización de la respuesta                              */
  /* ------------------------------------------------------------------ */

  function toStr(v, max) { return clean(typeof v === 'string' || typeof v === 'number' ? v : '').slice(0, max); }

  function toList(v, maxItems, maxLen) {
    if (!Array.isArray(v)) return [];
    var out = [];
    var seen = {};
    for (var i = 0; i < v.length && out.length < maxItems; i++) {
      var t = toStr(v[i], maxLen).replace(/^#+/, '').replace(/[.,;]+$/, '').trim();
      if (!t) continue;
      var k = norm(t);
      if (seen[k]) continue;
      seen[k] = 1;
      out.push(t);
    }
    return out;
  }

  function normalizeResult(obj) {
    obj = obj && typeof obj === 'object' ? obj : {};
    var conf = norm(obj.confianza);
    if (conf !== 'alta' && conf !== 'media' && conf !== 'baja') conf = '';
    return {
      tipo: toStr(obj.tipo, 40),
      color: toStr(obj.color, 40),
      material: toStr(obj.material, 40),
      estado: toStr(obj.estado, 60),
      detalles: toList(obj.detalles, 5, 90),
      palabras_clave: toList(obj.palabras_clave, 5, 30),
      resumen: toStr(obj.resumen, 420),
      confianza: conf
    };
  }

  // Extrae el primer objeto JSON válido del texto (aguanta bloques ```json,
  // texto alrededor y modelos que razonan antes de responder).
  function extractJson(text) {
    var t = String(text || '').replace(/```(?:json)?/gi, '').trim();
    if (!t) return null;
    try { return JSON.parse(t); } catch (e) { /* seguir buscando */ }
    for (var i = 0; i < t.length; i++) {
      if (t.charAt(i) !== '{') continue;
      var depth = 0, inStr = false, esc = false;
      for (var j = i; j < t.length; j++) {
        var ch = t.charAt(j);
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            try { return JSON.parse(t.slice(i, j + 1)); } catch (e) { /* probar con el siguiente '{' */ }
            break;
          }
        }
      }
    }
    return null;
  }

  function parseAiResult(content) {
    var parsed = extractJson(content);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      var res = normalizeResult(parsed);
      if (res.tipo || res.color || res.material || res.estado || res.detalles.length || res.palabras_clave.length || res.resumen) return res;
      return null;
    }
    // Sin JSON: si el modelo devolvió texto plano, se muestra como resumen para que el usuario decida.
    var raw = clean(String(content == null ? '' : content).replace(/```/g, ''));
    if (!raw) return null;
    return normalizeResult({ resumen: raw.slice(0, 420) });
  }

  /* ------------------------------------------------------------------ */
  /* Insertar el resumen de la IA en la descripción                      */
  /* ------------------------------------------------------------------ */

  function insertIntoDescription(description, text) {
    var desc = String(description == null ? '' : description);
    var t = clean(text).slice(0, 320);
    if (!t) return { text: desc, changed: false };
    if (norm(desc).indexOf(norm(t)) !== -1) return { text: desc, changed: false };
    var trimmed = desc.replace(/\s+$/, '');
    // Si la descripción termina con una línea de hashtags, el texto se inserta antes.
    var m = trimmed.match(/\n{1,2}((?:#[^\s#]+\s*)+)$/);
    if (m) {
      var head = trimmed.slice(0, m.index).replace(/\s+$/, '');
      return { text: (head ? head + '\n\n' : '') + t + '\n\n' + m[1].trim(), changed: true };
    }
    return { text: trimmed ? trimmed + '\n\n' + t : t, changed: true };
  }

  /* ------------------------------------------------------------------ */
  /* Imágenes: reducción y conversión a JPEG data-URI                    */
  /* ------------------------------------------------------------------ */

  function loadImage(src, crossOrigin) {
    return new Promise(function (resolve, reject) {
      var img = new root.Image();
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; reject(new Error('timeout')); }
      }, IMAGE_TIMEOUT_MS);
      img.onload = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error('error de imagen'));
      };
      if (crossOrigin) img.crossOrigin = 'anonymous';
      img.src = src;
    });
  }

  // Dibuja la imagen en un canvas, la reduce a maxSide y la exporta como JPEG.
  // Si el canvas queda "tainted" (CORS), toDataURL lanza SecurityError.
  function imageToJpegDataUrl(src, maxSide) {
    return loadImage(src, !/^data:/i.test(src)).then(function (img) {
      var w = img.naturalWidth || img.width || 0;
      var h = img.naturalHeight || img.height || 0;
      if (!w || !h) throw new Error('imagen vacía');
      var scale = Math.min(1, (maxSide || MAX_SIDE) / Math.max(w, h));
      var cw = Math.max(1, Math.round(w * scale));
      var ch = Math.max(1, Math.round(h * scale));
      var canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      var g = canvas.getContext('2d');
      if (!g) throw new Error('canvas no disponible');
      // Fondo blanco para imágenes con transparencia (PNG/WebP/SVG)
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, cw, ch);
      g.drawImage(img, 0, 0, cw, ch);
      var url = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
      if (!/^data:image\/jpeg;base64,/.test(url)) throw new Error('no se pudo convertir la imagen');
      return url;
    });
  }

  function dataUrlToJpeg(dataUrl, maxSide) {
    return imageToJpegDataUrl(dataUrl, maxSide).catch(function () {
      // Si por lo que sea no se puede redibujar (p. ej. SVG raro), se envía tal cual.
      return /^data:image\/(?:jpeg|png|webp);base64,/i.test(dataUrl) ? dataUrl : null;
    });
  }

  // Fotos recién subidas en la página de artículo nuevo: el navegador las muestra
  // con una URL blob: del propio origen, que el service worker no puede descargar.
  function blobToJpegDataUrl(src, maxSide) {
    return fetch(src).then(function (res) {
      if (!res.ok) throw new Error('blob');
      return res.blob();
    }).then(function (blob) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result || '')); };
        reader.onerror = function () { reject(new Error('blob')); };
        reader.readAsDataURL(blob);
      });
    }).then(function (dataUrl) {
      return dataUrlToJpeg(dataUrl, maxSide);
    });
  }

  // Obtiene una foto como data-URI JPEG reducido. Intenta leerla desde la página
  // (canvas con CORS); si el CDN no lo permite, la pide al service worker.
  function getImageDataUrl(src, opts) {
    opts = opts || {};
    var maxSide = opts.maxSide || MAX_SIDE;
    src = String(src || '');
    if (!src) return Promise.reject(new Error('sin imagen'));
    if (/^data:image\//i.test(src)) return dataUrlToJpeg(src, maxSide);
    if (/^blob:/i.test(src)) {
      return imageToJpegDataUrl(src, maxSide).catch(function () {
        return blobToJpegDataUrl(src, maxSide);
      }).catch(function () {
        throw new Error('no se ha podido leer la foto');
      });
    }
    return imageToJpegDataUrl(src, maxSide).catch(function () {
      return new Promise(function (resolve, reject) {
        sendToBackground({ type: 'va:fetch-image', url: src }, function (res) {
          if (!res || !res.ok || !res.dataUrl) {
            var err = new Error((res && res.error) || 'no se ha podido leer la foto');
            if (res && res.code) err.code = res.code;
            reject(err);
            return;
          }
          dataUrlToJpeg(res.dataUrl, maxSide).then(function (dataUrl) {
            if (dataUrl) resolve(dataUrl); else reject(new Error('no se ha podido preparar la foto'));
          }, function () { reject(new Error('no se ha podido preparar la foto')); });
        });
      });
    });
  }

  function prepareImages(images, opts) {
    opts = opts || {};
    var maxImages = Math.min(opts.maxImages || MAX_IMAGES, MAX_IMAGES);
    var maxSide = opts.maxSide || MAX_SIDE;
    var list = (images || []).slice(0, maxImages);
    var out = [];
    var errors = [];
    var idx = 0;
    function next() {
      if (idx >= list.length) return Promise.resolve({ dataUrls: out, errors: errors });
      var i = idx++;
      return getImageDataUrl(list[i] && list[i].src, { maxSide: maxSide }).then(function (dataUrl) {
        out.push(dataUrl);
      }).catch(function (err) {
        errors.push({ index: i, message: String(err && err.message || err), code: (err && err.code) || '' });
      }).then(next);
    }
    return next();
  }

  /* ------------------------------------------------------------------ */
  /* Orquestación del análisis                                           */
  /* ------------------------------------------------------------------ */

  function isStructuredFormatError(res) {
    if (!res || res.ok) return false;
    var e = String(res.error || '').toLowerCase();
    return /response_format|json_schema|json schema|structured|400/.test(e);
  }

  function chatOnce(provider, baseUrl, model, snapshot, lang, imageDataUrls, structured) {
    return new Promise(function (resolve) {
      var body = buildRequestBody(model, snapshot, lang, imageDataUrls, structured);
      sendToBackground({ type: 'va:llm', action: 'chat', provider: provider, baseUrl: baseUrl, model: model, body: body }, function (res) {
        resolve(res || { ok: false, error: 'Sin respuesta de la extensión (service worker).' });
      });
    });
  }

  function analyze(opts) {
    opts = opts || {};
    var prov = common.getProvider(opts.provider);
    var baseUrl = prov.editableUrl ? opts.baseUrl : prov.baseUrl;
    var model = clean(opts.model);
    var snapshot = opts.snapshot || {};
    var images = opts.images || snapshot.images || [];
    var lang = opts.lang === 'en' ? 'en' : 'es';
    if (!common.isAllowedBaseUrl(baseUrl) || (prov.local && common.isCloudBaseUrl(baseUrl))) {
      return Promise.reject(new Error(prov.local
        ? 'Este servicio solo funciona en tu ordenador o tu red local (p. ej. http://127.0.0.1:1234/v1).'
        : 'La dirección del servidor no es válida. Usa https:// (o http:// solo en tu ordenador o tu red local).'));
    }
    if (!model) return Promise.reject(new Error('Falta el modelo. Escribe o detecta uno con visión en «Ajustes de IA».'));
    if (!images.length) return Promise.reject(new Error('No hay fotos en el formulario que analizar.'));
    if (typeof chrome === 'undefined' || !chrome || !chrome.runtime || !chrome.runtime.id) {
      return Promise.reject(new Error('La IA solo funciona con la extensión cargada en Chrome.'));
    }

    return prepareImages(images, { maxImages: MAX_IMAGES, maxSide: MAX_SIDE }).then(function (prep) {
      if (!prep.dataUrls.length) {
        var first = prep.errors.length ? prep.errors[0] : null;
        var detail = first ? first.message : '';
        var imgErr = new Error('No se han podido leer las fotos de este anuncio' + (detail ? ' (' + detail + ')' : '') + '.');
        if (first && first.code) imgErr.code = first.code;
        throw imgErr;
      }
      // La API de Anthropic no usa response_format: se pide el JSON en el prompt.
      var structured = prov.format !== 'anthropic';
      return chatOnce(prov.id, baseUrl, model, snapshot, lang, prep.dataUrls, structured).then(function (res) {
        // Algunos modelos/servidores no admiten json_schema: se reintenta sin modo estructurado.
        if (structured && isStructuredFormatError(res)) return chatOnce(prov.id, baseUrl, model, snapshot, lang, prep.dataUrls, false);
        return res;
      }).then(function (res) {
        if (!res || !res.ok) {
          var chatErr = new Error((res && res.error) || (prov.name + ' no ha devuelto respuesta.'));
          if (res && res.code) chatErr.code = res.code;
          if (res && res.origin) chatErr.origin = res.origin;
          throw chatErr;
        }
        var result = parseAiResult(res.content);
        if (!result) throw new Error('El modelo no ha devuelto un análisis legible. Prueba con otro modelo con visión.');
        return {
          result: result,
          meta: {
            model: clean(res.model || model),
            imageCount: prep.dataUrls.length,
            imageErrors: prep.errors,
            at: Date.now()
          }
        };
      });
    });
  }

  VA.ai = {
    DEFAULT_BASE_URL: DEFAULT_BASE_URL,
    MAX_IMAGES: MAX_IMAGES,
    MAX_SIDE: MAX_SIDE,
    resolveBaseUrl: common.resolveBaseUrl,
    isLocalBaseUrl: common.isLocalBaseUrl,
    isAllowedBaseUrl: common.isAllowedBaseUrl,
    isCloudBaseUrl: common.isCloudBaseUrl,
    PROVIDERS: common.AI_PROVIDERS,
    getProvider: common.getProvider,
    buildMessages: buildMessages,
    buildRequestBody: buildRequestBody,
    extractJson: extractJson,
    parseAiResult: parseAiResult,
    insertIntoDescription: insertIntoDescription,
    analyze: analyze
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = VA.ai;
})(typeof globalThis !== 'undefined' ? globalThis : this);
