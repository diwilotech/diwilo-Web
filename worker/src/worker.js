/**
 * Entrada del Worker "diwilo" (diwilo.com). Antes era un proyecto Pages con functions/;
 * ahora un solo Worker con archivos estáticos (public/ vía env.ASSETS):
 *   - Páginas del sitio: HTML o Markdown según la cabecera Accept (markdown.js)
 *   - /api, /admin/api, /v1, /l, /c y /mcp: lógica dinámica (index.js)
 *   - /blog: índice, artículos, RSS y sitemap del blog (blog.js)
 *   - /validar/:código: validación pública de cuentas de cobro (central.js)
 *   - Todo lo demás: archivo estático de public/ (con sus cabeceras de public/_headers)
 * Sitios web (módulo central de Diwilo Modulos): el sitio de Diwilo vive allí (páginas y blog, editables desde /admin → Sitios web).
 *   - diwilo.com: las páginas del sitio, /blog, el formulario (/_f) y las redirecciones de rutas que no existen se piden a MODULOS.sitioDominio('diwilo.com', …); si no está publicado o no existe
 *     la página, se sirve lo de public/ como antes (respaldo).
 *   - Cualquier otro dominio que llegue a este Worker (Custom Domain o Cloudflare for SaaS) es el dominio propio de un sitio.
 */
import app from './index.js';
import { negotiate } from './markdown.js';
import { blogPublic } from './blog.js';
import { publicValidate } from './central.js';
import { purgeArchived } from './platform.js';
import { runModulosDaily } from './modulos.js';
import { runAgentesDiwilo } from './propias.js';
import { callAI } from './index.js';
import { LINKS as LINKS_DESCUBRIMIENTO } from './markdown.js';

const PROPIOS = /^(www\.)?diwilo\.com$|\.workers\.dev$|^localhost$|^127\.0\.0\.1$/;
const quiereMd = (req) => /(^|,)\s*text\/markdown/i.test(req.headers.get('accept') || '');
// Respuesta del módulo Sitios ({ status, headers, body }) → Response
const respuesta = (r, extra = {}) => new Response(r.body, { status: r.status, headers: { ...r.headers, ...extra } });
async function pedirSitio(req, env, host, path, url) {
  if (!env.MODULOS?.sitioDominio) return null;
  const body = req.method === 'POST' ? await req.text() : '';
  return env.MODULOS.sitioDominio(host, path, { method: req.method === 'HEAD' ? 'GET' : req.method, body, query: url.search.slice(1), accept: req.headers.get('accept') || '', ua: req.headers.get('user-agent') || '', ip: req.headers.get('cf-connecting-ip') || '', pais: req.cf?.country || '' });
}

const PAGES = {
  '/': '/index.md',
  '/contacto': '/contacto.md',
  '/servicios': '/servicios.md',
  '/apps': '/apps.md',
  '/arquitectura': '/arquitectura.md',
  '/privacidad': '/privacidad.md',
  '/derechos-de-autor': '/derechos-de-autor.md',
  '/docs/api': '/docs/api.md',
};
const DYNAMIC = ['/api/', '/admin/api/', '/admin/m/', '/v1/', '/l/', '/c/', '/wa/', '/google/', '/ingreso/', '/unirse/', '/demo/'];

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), host = url.hostname.toLowerCase();
    const path = url.pathname.replace(/\/+$/, '') || '/';
    // Dominio propio de un sitio (todo lo que no sea diwilo.com)
    if (!PROPIOS.test(host)) {
      const r = await pedirSitio(req, env, host, url.pathname, url).catch((e) => { console.error('sitio', host, e.message); return null; });
      if (r && r.status !== 404) return respuesta(r);
      return new Response('Este sitio no está disponible.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
    // diwilo.com desde Sitios web (páginas del sitio, /blog, el medidor de visitas). Markdown de las páginas: el estático (build.py).
    const esBlog = path === '/blog' || path === '/blog.md' || path.startsWith('/blog/');
    if ((PAGES[path] && !quiereMd(req) && path !== '/docs/api') || esBlog || path === '/_e' || path === '/_f' || path === '/js/analitica.js') {
      const r = await pedirSitio(req, env, 'diwilo.com', path, url).catch((e) => { console.error('sitio diwilo', e.message); return null; });
      if (r && r.status !== 404) return respuesta(r, /text\/html/.test(r.headers['content-type'] || '') ? { link: `${LINKS_DESCUBRIMIENTO}, <${PAGES[path] || (path === '/blog' ? '/blog.md' : `${path}.md`)}>; rel="alternate"; type="text/markdown"`, vary: 'Accept' } : {});
    }
    if (path === '/blog' || path === '/blog.md' || path.startsWith('/blog/')) return blogPublic(req, env, ctx);
    // Validación pública de cuentas de cobro (QR del documento)
    if (path.startsWith('/validar/')) return publicValidate(req, env);
    if (PAGES[path]) return negotiate({ request: req, env, next: () => env.ASSETS.fetch(req) }, PAGES[path]);
    if (path === '/mcp' || DYNAMIC.some((p) => (path + '/').startsWith(p))) return app.fetch(req, env, ctx);
    const est = await env.ASSETS.fetch(req);
    // Redirecciones 301/302 que se configuran en Sitios web (solo cuando la ruta no existe)
    if (est.status === 404 && (req.method === 'GET' || req.method === 'HEAD')) {
      const r = await pedirSitio(req, env, 'diwilo.com', url.pathname, url).catch(() => null);
      if (r && r.status >= 301 && r.status <= 308) return respuesta(r);
    }
    return est;
  },

  // Cron diario (wrangler.jsonc → triggers): las apps borran por lotes los negocios archivados hace más de 20 días.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(purgeArchived(env));
    // Módulos: reenvía a los negocios cuya lista cambió (fechas que empiezan o terminan, envíos que fallaron, módulos nuevos)
    ctx.waitUntil(runModulosDaily(env));
    // Gastos recurrentes y automatizaciones de Marketing y Finanzas: los corre Diwilo Modulos (su propio cron).
    // Agentes de Diwilo del módulo IA (blog, videos…): diarios todos los días, semanales los lunes. Sus herramientas propias viven aquí.
    ctx.waitUntil(runAgentesDiwilo(env, callAI));
    // El plan gratis de Cloudflare permite 5 cron por cuenta: este es el único diario y despierta la tarea diaria de cada app y de Diwilo Modulos
    // (Citas conserva el suyo cada 15 min por los recordatorios).
    for (const k of ['MODULOS', 'ACADEMIA', 'PRESENCIA', 'RESIDENTES']) if (typeof env[k]?.diaria === 'function') ctx.waitUntil(Promise.resolve(env[k].diaria()).catch((e) => console.error(`diaria ${k}`, e.message)));
  },
};
