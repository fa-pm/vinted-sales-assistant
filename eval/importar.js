#!/usr/bin/env node
// Importa anuncios de TU exportación de datos de Vinted (listings/index.html) al conjunto
// de evaluación. Todo es local: lee archivos de tu disco y escribe en eval/data/ (ignorado
// por git). No hace ninguna petición de red.
//
//   node eval/importar.js <carpeta-listings> --lista
//       Muestra un resumen de todos los anuncios (id, fecha, título, si la descripción
//       parece generada por la extensión, nº de fotos).
//   node eval/importar.js <carpeta-listings> <id> [<id> ...] [--conjunto reservado]
//       Crea eval/data/<slug>/anuncio.json (con el formulario ya rellenado) y copia las
//       fotos. Lo demás (se_ve, prohibido…) hay que anotarlo a mano.
//
// <carpeta-listings> es la que contiene index.html y photos/.

'use strict';
const fs = require('fs');
const path = require('path');

const MAX_FOTOS = 6; // las mismas que la extensión manda al modelo
const PLANTILLA_EXT = /necesitas más fotos, escríbeme/i;

const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const decode = (t) => t.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => entities[m]).trim();

function leerAnuncios(dir) {
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  return html.split('itemscope>\n    <div class="cell-header"').slice(1).map((trozo) => {
    const prop = (n) => {
      const m = trozo.match(new RegExp('itemprop="' + n + '">\\s*([\\s\\S]*?)\\s*</(?:span|div)>'));
      return m ? decode(m[1]) : '';
    };
    const fotos = [...trozo.matchAll(/<img src="(photos\/[^"]+)"/g)].map((m) => m[1]);
    const id = fotos.length ? fotos[0].split('/')[1] : '';
    return {
      id,
      titulo: prop('title'),
      descripcion: prop('description'),
      marca: prop('brand'),
      talla: prop('size'),
      estado: prop('status'),
      color: prop('color'),
      material: prop('material'),
      fecha: prop('created_at').slice(0, 10),
      fotos,
      generada: PLANTILLA_EXT.test(trozo),
    };
  });
}

function slug(t) {
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'anuncio';
}

function main() {
  const args = process.argv.slice(2);
  const dir = args.shift();
  if (!dir || !fs.existsSync(path.join(dir, 'index.html'))) {
    console.error('Uso: node eval/importar.js <carpeta-listings> --lista | <id> [<id> ...]');
    process.exit(1);
  }
  const ci = args.indexOf('--conjunto');
  const conjunto = ci >= 0 ? args.splice(ci, 2)[1] : 'ajuste';
  const anuncios = leerAnuncios(dir);

  if (args.includes('--lista')) {
    for (const a of anuncios) {
      console.log([a.id, a.fecha, a.generada ? 'EXT' : 'ORI', a.fotos.length + 'f', a.titulo].join('\t'));
    }
    console.log('\nORI = descripción original; EXT = lleva la plantilla de la extensión.');
    return;
  }

  const out = path.join(__dirname, 'data');
  for (const id of args) {
    const a = anuncios.find((x) => x.id === id);
    if (!a) { console.error('No existe el anuncio', id); continue; }
    const carpeta = path.join(out, slug(a.titulo) + '-' + id.slice(-4));
    fs.mkdirSync(carpeta, { recursive: true });
    const fotos = a.fotos.slice(0, MAX_FOTOS).map((f, i) => {
      const ext = path.extname(f);
      const nombre = String(i + 1) + ext;
      fs.copyFileSync(path.join(dir, f), path.join(carpeta, nombre));
      return nombre;
    });
    const anuncio = {
      id: path.basename(carpeta),
      conjunto,
      dificil: false,
      revisado: false,
      notas: a.generada
        ? 'La descripción exportada lleva la plantilla de la extensión: es una propuesta ya aplicada, no el texto original.'
        : '',
      origen: { id_vinted: id, fecha: a.fecha },
      fotos,
      form: {
        title: a.titulo,
        description: a.descripcion,
        category: '',
        brand: a.marca,
        color: a.color,
        material: a.material,
        condition: a.estado,
        size: a.talla,
      },
      se_ve: { tipo: '', color: '', material: '', estado: '', detalles: [] },
      no_se_sabe: [],
      prohibido: [],
      debe_conservar: [],
    };
    fs.writeFileSync(path.join(carpeta, 'anuncio.json'), JSON.stringify(anuncio, null, 2) + '\n');
    console.log('OK', path.relative(process.cwd(), carpeta), '(' + fotos.length + ' fotos)');
  }
}

main();
