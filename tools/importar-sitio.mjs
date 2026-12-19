// Pasa el sitio de diwilo.com al módulo Sitios web (Diwilo Modulos) UNA vez: páginas (secciones html), marco propio (cabecera y pie),
// blog con sus entradas y portadas, y la primera versión publicada. Genera SQL; no escribe nada por sí solo.
//   node tools/importar-sitio.mjs sitio   > sitio.sql     (sitio + páginas + versión 1)
//   node tools/importar-sitio.mjs blog posts.json > blog.sql   (posts.json = salida --json de «SELECT * FROM posts» en diwilo-admin-db)
//   npx wrangler d1 execute diwilo-modulos-db --remote --file=sitio.sql   (desde Diwilo Modulos)
// Después, todo se edita en /admin → Sitios web (o con la IA: herramientas sitios.*). Las páginas legales y /docs/api siguen en build.py.
import { readFileSync } from 'node:fs';
import { HEAD, NAV, FOOTER } from '../worker/src/shell.js';

const MOD = new URL('../../Diwilo Modulos/src/modulos/sitios/', import.meta.url);
const { normalizarDiseno } = await import(new URL('diseno.js', MOD));
const { archivosDe } = await import(new URL('render.js', MOD));

const ORG = 'diwilo:diwilo', APP = 'diwilo', SLUG = 'diwilo', T0 = Date.now();
const SITIO = `(SELECT id FROM sw_sitios WHERE app = '${APP}' AND slug = '${SLUG}')`;
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const MAX = 60000;
// D1 limita cada sentencia a ~100 KB: los textos grandes se escriben por partes (INSERT con la primera y UPDATE … || con el resto)
function largo(tabla, col, where, texto) {
  const out = [];
  for (let i = MAX; i < texto.length; i += MAX) out.push(`UPDATE ${tabla} SET ${col} = ${col} || ${q(texto.slice(i, i + MAX))} WHERE ${where};`);
  return { primera: texto.slice(0, MAX), resto: out };
}

const PAGINAS = [['inicio', 'index.html', 'Inicio'], ['servicios', 'servicios.html', 'Servicios'], ['apps', 'apps.html', 'Apps'], ['arquitectura', 'arquitectura.html', 'Arquitectura'], ['contacto', 'contacto.html', 'Contacto']];
const dec = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function leerPagina(archivo) {
  const html = readFileSync(new URL(`../public/${archivo}`, import.meta.url), 'utf8');
  const titulo = dec(html.match(/<title>([^<]*)<\/title>/)[1]), desc = dec(html.match(/<meta name="description" content="([^"]*)"/)[1]);
  const m = html.match(/<main id="main"([^>]*)>\n([\s\S]*?)\n\s*<\/main>/);
  const clase = (m[1].match(/class="([^"]+)"/) || [])[1] || '';
  // Una sección por cada hijo directo de <main> (4 espacios de sangría); los comentarios van con la sección que sigue
  const secciones = [], lineas = m[2].split('\n');
  let actual = [], nombre = '';
  const cerrar = () => { if (actual.join('').trim()) secciones.push({ tipo: 'html', datos: { html: actual.join('\n'), ...(nombre ? { nombre } : {}) } }); actual = []; nombre = ''; };
  let comentario = false;
  for (const l of lineas) {
    const top = /^ {4}<(?!\/)/.test(l);
    if (top && !comentario) { const c = l.match(/^ {4}<!--\s*(.*?)\s*-->/); if (actual.length && !actual.every((x) => /^ {4}<!--/.test(x) || !x.trim())) cerrar(); if (c) nombre = c[1].slice(0, 60); comentario = !!c; }
    else if (top) comentario = false;
    actual.push(l);
  }
  cerrar();
  return { titulo, desc, clase, secciones };
}

const APPS_CARD = `<div class="side-card side-apps">
  <p class="side-title"><i class="ph-light ph-squares-four"></i>Apps de Diwilo</p>
  <p class="side-text">Pedidos, Nutrición, Citas y Residentes: software listo para tu negocio, administrado por nosotros.</p>
  <div class="side-apps__icons" aria-hidden="true"><i class="ph-light ph-storefront"></i><i class="ph-light ph-heartbeat"></i><i class="ph-light ph-calendar-check"></i><i class="ph-light ph-buildings"></i></div>
  <button type="button" class="btn btn--primary btn--sm btn--block" data-open-apps>¿Te interesa alguna? <i class="ph-light ph-arrow-right"></i></button>
</div>`;
const CTA_CARD = `<div class="side-card side-cta"><p class="side-title"><i class="ph-light ph-lightning"></i>¿Un proceso que consume horas?</p>
  <p class="side-text">Te decimos qué se puede automatizar y en qué orden. Primera sesión sin costo.</p>
  <a class="btn btn--sm btn--block" href="/contacto">Agendar diagnóstico</a></div>`;
const CIERRE = `<section class="container section section--last center">
      <h2 class="h2" data-reveal>¿Quieres aplicar esto en tu empresa?</h2>
      <p class="sub" style="margin-bottom:28px" data-reveal>Cuéntanos el proceso y te decimos qué se puede automatizar, con qué esfuerzo y en qué orden.</p>
      <div class="row row--center" data-reveal><a class="btn btn--primary btn--lg" href="/contacto">Agendar diagnóstico</a><button type="button" class="btn btn--lg" data-open-apps>Ver apps de Diwilo</button></div>
    </section>`;

function sitio() {
  const paginas = PAGINAS.map(([slug, archivo, titulo], i) => { const p = leerPagina(archivo); return { slug, title: titulo, orden: i, seo_title: p.titulo, seo_desc: p.desc, clase: p.clase, secciones: p.secciones }; });
  const config = {
    marco: { head: HEAD, cabecera: NAV, pie: FOOTER, clases: Object.fromEntries(paginas.filter((p) => p.clase).map((p) => [p.slug, p.clase])) },
    blog: { activo: true, titulo: 'Blog de Diwilo', encabezado: 'Ideas para operar con datos e IA', intro: 'Automatización, ciencia de datos, agentes de IA y casos reales de empresas que trabajan con menos tareas manuales.', por_pagina: 9,
      seo_title: 'Blog de Diwilo · Datos, automatización e IA', seo_desc: 'Artículos de Diwilo sobre automatización de procesos, ciencia de datos, agentes de IA y software para empresas en Colombia.',
      autor: { nombre: 'Y. Alejandro Echavarría', foto: '/assets/img/alejandro.jpg', bio: 'Fundador de Diwilo. Especialista en IA, ciencia de datos y web dashboards.' }, lateral_html: `${APPS_CARD}\n${CTA_CARD}`, cierre_html: CIERRE },
    contacto: { correo: 'hola@diwilo.com', whatsapp: '573207445260' }, politica_url: '/privacidad',
  };
  const diseno = normalizarDiseno({ tipo: 'saas', estilo: 'saas' });
  const s = { name: 'Diwilo', slug: SLUG, dominio: 'diwilo.com', frase: 'Software, ciencia de datos y automatización para empresas.', config, diseno };
  const archivos = JSON.stringify(archivosDe(s, paginas, { analitica: true }));
  const sql = [`-- Sitio de diwilo.com en Sitios web (${new Date().toISOString()})`,
    `INSERT INTO sw_sitios (business_id, app, name, slug, tipo, frase, dominio, dominio_estado, status, diseno, config, version, published_at, created_at, updated_at) VALUES (${[ORG, APP, s.name, SLUG, 'saas', s.frase, 'diwilo.com', JSON.stringify({ modo: 'cuenta', zona: 'diwilo.com', hosts: ['diwilo.com', 'www.diwilo.com'] }), 'publicado', JSON.stringify(diseno)].map(q).join(', ')}, '{}', 1, ${T0}, ${T0}, ${T0});`];
  const cfg = largo('sw_sitios', 'config', `app = '${APP}' AND slug = '${SLUG}'`, JSON.stringify(config));
  sql.push(`UPDATE sw_sitios SET config = ${q(cfg.primera)} WHERE app = '${APP}' AND slug = '${SLUG}';`, ...cfg.resto);
  for (const p of paginas) {
    const sec = largo('sw_paginas', 'secciones', `site_id = ${SITIO} AND slug = '${p.slug}'`, JSON.stringify(p.secciones));
    sql.push(`INSERT INTO sw_paginas (business_id, site_id, slug, title, orden, seo_title, seo_desc, secciones, created_at, updated_at) VALUES (${q(ORG)}, ${SITIO}, ${q(p.slug)}, ${q(p.title)}, ${p.orden}, ${q(p.seo_title)}, ${q(p.seo_desc)}, ${q(sec.primera)}, ${T0}, ${T0});`, ...sec.resto);
  }
  const ar = largo('sw_versiones', 'archivos', `site_id = ${SITIO} AND version = 1`, archivos);
  sql.push(`INSERT INTO sw_versiones (business_id, site_id, version, archivos, nota, created_by, created_at) VALUES (${q(ORG)}, ${SITIO}, 1, ${q(ar.primera)}, 'Sitio importado de diwilo.com', 'importar-sitio', ${T0});`, ...ar.resto);
  console.error(`Páginas: ${paginas.map((p) => `${p.slug} (${p.secciones.length} secciones)`).join(', ')} · versión ${Math.round(archivos.length / 1024)} KB`);
  return sql.join('\n');
}

function blog(archivo) {
  const datos = JSON.parse(readFileSync(archivo, 'utf8')), posts = (Array.isArray(datos) ? datos[0] : datos).results;
  const sql = [`-- Entradas del blog de diwilo.com → sw_entradas (mismos ids: /blog/img/portada-<id> sigue igual)`];
  for (const p of posts) {
    sql.push(`INSERT INTO sw_entradas (id, business_id, site_id, slug, title, excerpt, content, category, tags, author, status, featured, published_at, seo_title, seo_desc, views, created_at, updated_at) VALUES (${p.id}, ${q(ORG)}, ${SITIO}, ${[p.slug, p.title, p.excerpt, p.content, p.category, p.tags, p.author, p.status === 'published' ? 'publicada' : 'borrador'].map(q).join(', ')}, ${p.featured ? 1 : 0}, ${p.published_at ?? 'NULL'}, ${q(p.seo_title)}, ${q(p.seo_desc)}, ${p.views || 0}, ${p.created_at}, ${p.updated_at});`);
    if (p.cover_data) { const c = largo('sw_entradas', 'cover_data', `id = ${p.id}`, p.cover_data); sql.push(`UPDATE sw_entradas SET cover_data = ${q(c.primera)} WHERE id = ${p.id};`, ...c.resto); }
  }
  console.error(`Entradas: ${posts.length} (${posts.filter((p) => p.status === 'published').length} publicadas)`);
  return sql.join('\n');
}

const [modo, arg] = process.argv.slice(2);
process.stdout.write(`${modo === 'blog' ? blog(arg) : sitio()}\n`);
