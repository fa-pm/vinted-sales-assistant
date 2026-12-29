#!/usr/bin/env node
// Ejecuta el conjunto de evaluación: pasa cada anuncio de eval/data/ por el MISMO prompt y la
// MISMA limpieza que usa la extensión, contra un servicio de IA que elijas, y puntúa el resultado.
//
//   node eval/ejecutar.js --modelo qwen3.5-4b-mlx
//   node eval/ejecutar.js --modelo qwen3.5-4b-mlx --conjunto ajuste --max 5 --repeticiones 3
//   node eval/ejecutar.js --modelo qwen3.5-4b-mlx --id bufanda --sin-fotos-extra
//
// Opciones:
//   --base <url>          servidor compatible con OpenAI (por defecto http://127.0.0.1:1234/v1)
//   --modelo <id>         modelo con visión (obligatorio)
//   --conjunto <x>        ajuste | reservado | todos (por defecto ajuste)
//   --id <texto>          solo anuncios cuyo nombre contenga este texto
//   --max <n>             como mucho n anuncios
//   --repeticiones <n>    veces que se repite cada anuncio (por defecto 1)
//   --variante <nombre>   etiqueta del informe (por defecto "base")
//   --salida <carpeta>    por defecto eval/informes
//
// Solo se conecta a la dirección que indiques. Las fotos salen del ordenador únicamente si esa
// dirección no es tuya, así que para servicios en la nube hace falta --nube y una clave en la
// variable de entorno VA_EVAL_KEY (nunca en un archivo).

'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ai = require('../content/ai.js');
const analyze = require('../content/analyze.js');
const common = require('../content/common.js');

const RAIZ = __dirname;
const DATA = path.join(RAIZ, 'data');

/* ----------------------------- utilidades ----------------------------- */

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

// ¿Aparece la frase como palabra o frase completa? («mma» no debe salir de «gamma»).
// Si la frase aparece negada («sin estampado», «no tiene cremallera») no cuenta como invento.
function contiene(texto, frase, ignorarNegadas) {
  const f = norm(frase).trim();
  if (!f) return false;
  const t = norm(texto);
  const re = new RegExp('(^|[^a-z0-9])(' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?=[^a-z0-9]|$)', 'g');
  let m;
  while ((m = re.exec(t))) {
    const antes = t.slice(Math.max(0, m.index - 14), m.index + m[1].length);
    if (!(ignorarNegadas && /(^|[^a-z])(sin|no|ni|nada de)\s+(\w+\s+)?$/.test(antes))) return true;
  }
  return false;
}

// ¿Está la idea, aunque esté parafraseada? Todas las palabras de más de 3 letras (por su raíz de
// 5 letras) y todas las cifras de la frase deben aparecer en el texto, en cualquier orden.
function tieneIdea(texto, frase) {
  const t = norm(texto);
  const toks = norm(frase).split(/[^a-z0-9]+/).filter(Boolean);
  const sinonimos = { y: 'and', and: 'y' };
  const pals = toks.filter((w) => w.length > 3 && !/^\d+$/.test(w));
  const nums = toks.filter((w) => /^\d+$/.test(w) || /\d/.test(w));
  if (!pals.length && !nums.length) return contiene(texto, frase);
  return pals.every((w) => t.indexOf(w.slice(0, 5)) >= 0) && nums.every((n) => new RegExp('(^|[^0-9])' + n + '([^0-9]|$)').test(t));
}

function parseArgs(argv) {
  const o = { base: 'http://127.0.0.1:1234/v1', conjunto: 'ajuste', repeticiones: 1, variante: 'base', salida: path.join(RAIZ, 'informes') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const sig = () => argv[++i];
    if (a === '--base') o.base = sig();
    else if (a === '--modelo') o.modelo = sig();
    else if (a === '--conjunto') o.conjunto = sig();
    else if (a === '--id') o.id = sig();
    else if (a === '--max') o.max = Number(sig());
    else if (a === '--repeticiones') o.repeticiones = Math.max(1, Number(sig()) || 1);
    else if (a === '--variante') o.variante = sig();
    else if (a === '--salida') o.salida = sig();
    else if (a === '--nube') o.nube = true;
    else if (a === '--verificar') o.verificar = true;
    else if (a === '--reevaluar') o.reevaluar = sig();
    else { console.error('Opción desconocida:', a); process.exit(1); }
  }
  return o;
}

function esLocal(url) {
  try { return common.isPrivateHost(new URL(url).hostname); } catch (e) { return false; }
}

/* ------------------------------- fotos -------------------------------- */

// Convierte cada foto a JPEG de como mucho MAX_SIDE px (como hace la extensión en el navegador)
// y la guarda en caché dentro de eval/informes/cache (ignorada por git).
function fotosComoDataUrl(carpeta, anuncio, salida) {
  const cache = path.join(salida, 'cache', anuncio.id);
  fs.mkdirSync(cache, { recursive: true });
  const urls = [];
  anuncio.fotos.slice(0, ai.MAX_IMAGES).forEach((f, i) => {
    const origen = path.join(carpeta, f);
    if (!fs.existsSync(origen)) return;
    const destino = path.join(cache, i + 1 + '.jpg');
    if (!fs.existsSync(destino)) {
      execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', String(ai.MAX_SIDE), origen, '--out', destino], { stdio: 'ignore' });
    }
    urls.push('data:image/jpeg;base64,' + fs.readFileSync(destino).toString('base64'));
  });
  return urls;
}

/* ------------------------------ servidor ------------------------------ */

function aTexto(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
  return '';
}

async function pedir(opts, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (opts.nube) headers.Authorization = 'Bearer ' + (process.env.VA_EVAL_KEY || '');
  const res = await fetch(opts.base.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', headers, body: JSON.stringify(Object.assign({}, body, { model: opts.modelo, stream: false })),
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
  const txt = await res.text();
  let j = null; try { j = JSON.parse(txt); } catch (e) { /* respuesta no JSON */ }
  if (!res.ok) return { ok: false, error: 'HTTP ' + res.status + ': ' + txt.slice(0, 200) };
  const choice = (j && j.choices && j.choices[0]) || {};
  const msg = choice.message || {};
  let content = aTexto(msg.content);
  if (!content.trim()) content = aTexto(msg.reasoning_content != null ? msg.reasoning_content : msg.reasoning);
  if (!content.trim()) return { ok: false, error: choice.finish_reason === 'length' ? 'agotó el límite de tokens' : 'respuesta vacía' };
  return { ok: true, content, tokens: j && j.usage ? j.usage.completion_tokens : null };
}

// Misma lógica que la extensión: primero con salida estructurada y, si el servidor la rechaza, sin ella.
async function analizar(opts, snapshot, fotos) {
  let body = ai.buildRequestBody(opts.modelo, snapshot, 'es', fotos, true);
  let r = await pedir(opts, body);
  if (!r.ok && /response_format|json_schema|schema/i.test(r.error)) {
    body = ai.buildRequestBody(opts.modelo, snapshot, 'es', fotos, false);
    r = await pedir(opts, body);
  }
  return r;
}

/* ------------------------------ métricas ------------------------------ */

function textoSalida(ia) {
  return [ia.resumen].concat(ia.detalles || []).concat(ia.palabras_clave || []).filter(Boolean).join(' ');
}

function puntuar(anuncio, ia, final) {
  const prohibidoFinal = anuncio.prohibido.filter((p) => contiene(final.title + ' ' + final.description, p, true));
  const prohibidoCrudo = anuncio.prohibido.filter((p) => contiene(textoSalida(ia), p, true));
  const conserva = anuncio.debe_conservar.filter((p) => tieneIdea(final.description, p));
  const f = anuncio.form;
  const sv = anuncio.se_ve;
  // Atributos que el modelo afirma sin que estén en el formulario ni en lo anotado como visible.
  const afirma = (v) => clean(v) && !/^(desconocid|no se|no visible|n\/a|ninguno)/.test(norm(v));
  const inventaMaterial = afirma(ia.material) && !clean(f.material) && !clean(sv.material);
  const inventaEstado = afirma(ia.estado) && !clean(f.condition) && !clean(sv.estado);
  const palabras = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  const solapa = (a, b) => { const A = palabras(a), B = palabras(b); return !!A.length && !!B.length && A.some((w) => B.some((x) => x.indexOf(w.slice(0, 5)) === 0 || w.indexOf(x.slice(0, 5)) === 0)); };
  const respaldo = norm([sv.tipo, sv.color, sv.material, sv.estado].concat(sv.detalles || [], Object.values(f)).join(' '));
  const sinRespaldo = (ia.detalles || []).filter((d) => {
    const ws = palabras(d).filter((w) => !/^\d+$/.test(w));
    return ws.length && !ws.some((w) => respaldo.indexOf(w.slice(0, 5)) >= 0);
  });
  return {
    detalles_sin_respaldo: sinRespaldo,
    inventos_final: prohibidoFinal,
    inventos_crudo: prohibidoCrudo,
    conservados: conserva.length,
    por_conservar: anuncio.debe_conservar.length,
    perdidos: anuncio.debe_conservar.filter((p) => !conserva.includes(p)),
    inventa_material: inventaMaterial,
    inventa_estado: inventaEstado,
    acierta_tipo: sv.tipo ? solapa(ia.tipo, sv.tipo) : null,
    acierta_color: sv.color ? solapa(ia.color, sv.color) : null,
    deja_vacio: ['material', 'estado'].filter((k) => !afirma(ia[k])).length,
  };
}

/* -------------------------------- main -------------------------------- */

function cargarAnuncios(opts) {
  return fs.readdirSync(DATA).filter((d) => fs.existsSync(path.join(DATA, d, 'anuncio.json'))).sort().map((d) => {
    const a = JSON.parse(fs.readFileSync(path.join(DATA, d, 'anuncio.json'), 'utf8'));
    a._carpeta = path.join(DATA, d);
    return a;
  }).filter((a) => a.revisado !== false && !/^pendiente/.test(String(a.revisado || '')))
    .filter((a) => opts.conjunto === 'todos' || a.conjunto === opts.conjunto)
    .filter((a) => !opts.id || a.id.indexOf(opts.id) >= 0)
    .slice(0, opts.max || Infinity);
}

const pct = (n, d) => (d ? Math.round((100 * n) / d) + '%' : '—');

function reevaluar(opts) {
  const previo = JSON.parse(fs.readFileSync(opts.reevaluar, 'utf8'));
  const porId = {};
  cargarAnuncios({ conjunto: 'todos' }).forEach((a) => { porId[a.id] = a; });
  const filas = previo.filas.map((f) => {
    const a = porId[f.id];
    if (!a || !f.ia) return f;
    const snapshot = Object.assign({ price: {}, images: [], extras: [] }, a.form);
    const final = analyze.generate(snapshot, { ai: f.ia });
    return Object.assign({}, f, { titulo: final.title, descripcion: final.description, puntos: puntuar(a, f.ia, final) });
  });
  opts.modelo = previo.resumen.modelo; opts.variante = (previo.resumen.variante || 'base') + '-reevaluado'; opts.base = previo.resumen.base; opts.conjunto = previo.resumen.conjunto;
  guardarResumen(opts, filas);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.reevaluar) { fs.mkdirSync(opts.salida, { recursive: true }); return reevaluar(opts); }
  if (!opts.modelo) { console.error('Falta --modelo <id>'); process.exit(1); }
  if (!esLocal(opts.base) && !opts.nube) {
    console.error('Esa dirección no es de tu ordenador o tu red. Para enviar tus fotos a un servicio en la nube añade --nube (y la clave en VA_EVAL_KEY).');
    process.exit(1);
  }
  const anuncios = cargarAnuncios(opts);
  if (!anuncios.length) { console.error('No hay anuncios que ejecutar (¿carpeta eval/data vacía o filtro sin resultados?)'); process.exit(1); }
  fs.mkdirSync(opts.salida, { recursive: true });

  console.log('Modelo:', opts.modelo, '| variante:', opts.variante, '| anuncios:', anuncios.length, '| repeticiones:', opts.repeticiones);
  const filas = [];
  for (const a of anuncios) {
    const snapshot = Object.assign({ price: {}, images: [], extras: [] }, a.form);
    const fotos = fotosComoDataUrl(a._carpeta, a, opts.salida);
    for (let r = 1; r <= opts.repeticiones; r++) {
      const t0 = Date.now();
      const fila = { id: a.id, rep: r, conjunto: a.conjunto, dificil: !!a.dificil, sinTexto: !clean(a.form.description) };
      try {
        const resp = await analizar(opts, snapshot, fotos);
        let verificacion = null;
        fila.segundos = Math.round((Date.now() - t0) / 100) / 10;
        fila.tokens = resp.tokens || null;
        if (!resp.ok) { fila.error = resp.error; }
        else {
          let ia = ai.parseAiResult(resp.content);
          fila.json_valido = !!ia;
          if (ia && opts.verificar) {
            fila.ia_inicial = ia;
            const claims = ai.claimsOf(ia, snapshot);
            if (claims.length) {
              let v = await pedir(opts, ai.buildVerifyBody(opts.modelo, snapshot, 'es', fotos, claims, true));
              if (!v.ok && /response_format|json_schema|schema/i.test(v.error)) v = await pedir(opts, ai.buildVerifyBody(opts.modelo, snapshot, 'es', fotos, claims, false));
              const verdicts = v.ok ? ai.parseVerdicts(v.content, claims.length) : null;
              if (verdicts) {
                const ap = ai.applyVerdicts(ia, claims, verdicts, snapshot);
                ia = ap.result; fila.quitado = ap.dropped; fila.verificado = true;
              } else { fila.verificado = false; }
            }
            fila.segundos = Math.round((Date.now() - t0) / 100) / 10;
          }
          if (ia) {
            const final = analyze.generate(snapshot, { ai: ia });
            fila.ia = ia;
            fila.titulo = final.title;
            fila.descripcion = final.description;
            fila.puntos = puntuar(a, ia, final);
          }
        }
      } catch (e) { fila.error = String(e && e.message || e); fila.segundos = Math.round((Date.now() - t0) / 100) / 10; }
      filas.push(fila);
      const p = fila.puntos;
      console.log(
        (fila.error ? 'ERROR ' : 'ok    ') + a.id.slice(0, 44).padEnd(44),
        fila.segundos + 's',
        p ? 'inventos ' + p.inventos_final.length + '/' + p.inventos_crudo.length + ' · conserva ' + p.conservados + '/' + p.por_conservar : (fila.error || 'sin JSON')
      );
    }
  }

  guardarResumen(opts, filas);
}

function guardarResumen(opts, filas) {
  const ok = filas.filter((f) => f.puntos);
  const sum = (fn) => ok.reduce((n, f) => n + fn(f.puntos), 0);
  const conTrampas = ok.filter((f) => f.puntos.inventos_crudo.length || f.puntos.inventos_final.length);
  const resumen = {
    modelo: opts.modelo, variante: opts.variante, base: opts.base, conjunto: opts.conjunto,
    fecha: new Date().toISOString(), ejecuciones: filas.length, con_resultado: ok.length,
    json_valido: pct(filas.filter((f) => f.json_valido).length, filas.length),
    errores: filas.filter((f) => f.error).length,
    anuncios_con_invento_crudo: ok.filter((f) => f.puntos.inventos_crudo.length).length,
    anuncios_con_invento_final: ok.filter((f) => f.puntos.inventos_final.length).length,
    inventos_crudo_total: sum((p) => p.inventos_crudo.length),
    inventos_final_total: sum((p) => p.inventos_final.length),
    retencion: pct(sum((p) => p.conservados), sum((p) => p.por_conservar)),
    inventa_material: pct(ok.filter((f) => f.puntos.inventa_material).length, ok.length),
    inventa_estado: pct(ok.filter((f) => f.puntos.inventa_estado).length, ok.length),
    acierta_tipo: pct(ok.filter((f) => f.puntos.acierta_tipo === true).length, ok.filter((f) => f.puntos.acierta_tipo !== null).length),
    acierta_color: pct(ok.filter((f) => f.puntos.acierta_color === true).length, ok.filter((f) => f.puntos.acierta_color !== null).length),
    segundos_medio: ok.length ? Math.round((10 * ok.reduce((n, f) => n + f.segundos, 0)) / ok.length) / 10 : null,
    trampas_con_fallo: conTrampas.length,
    detalles_sin_respaldo: sum((p) => (p.detalles_sin_respaldo || []).length),
  };
  const nombre = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '-' + opts.modelo.replace(/[^a-z0-9.]+/gi, '_') + '-' + opts.variante;
  fs.writeFileSync(path.join(opts.salida, nombre + '.json'), JSON.stringify({ resumen, filas }, null, 2));
  console.log('\n' + JSON.stringify(resumen, null, 2));
  console.log('\nInforme completo:', path.relative(process.cwd(), path.join(opts.salida, nombre + '.json')));
}

main().catch((e) => { console.error(e); process.exit(1); });
