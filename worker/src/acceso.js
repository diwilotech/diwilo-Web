/**
 * Acceso a los negocios sin pedir el correo del dueño al crearlos, y demos por línea (app).
 *
 * Negocio por reclamar: desde /admin se crea sin correo; queda aquí (tabla biz_pending) con un link
 * para compartir, /unirse/<token>. Quien lo abre escribe su nombre y correo: en ese momento se crea el
 * negocio en la app con esa persona como dueña (y su plan de módulos), y se la lleva a crear su
 * contraseña. El link sirve una sola vez. Los días de prueba cuentan desde que se reclama.
 *
 * Demo: cada línea puede tener un negocio de demostración (tabla biz_demos) con un link fijo,
 * /demo/<token>, que se puede compartir y abrir las veces que se quiera: entra como el dueño del demo
 * con el pase de un solo uso de la app (el mismo de «Entrar como dueño»). Se puede cambiar el link.
 *
 *   POST   /admin/api/platform/:app/businesses        sin owner_email → { pending: true, token, share_url }
 *   DELETE /admin/api/platform/:app/pending/:token    borrar un negocio por reclamar
 *   PUT    /admin/api/platform/:app/demo               { business_id } elige el negocio demo
 *   POST   /admin/api/platform/:app/demo/crear         crea «Demo <App>» (sin bloqueo, plan con todo) y lo deja como demo
 *   POST   /admin/api/platform/:app/demo/link          link nuevo (el anterior deja de servir)
 *   DELETE /admin/api/platform/:app/demo               quitar el demo (el negocio no se borra)
 *   GET    /unirse/:token  ·  POST /unirse/:token      (públicas) reclamar el negocio
 *   GET    /demo/:token                                 (pública) entrar al demo
 */
import { APPS, AppError, callApp } from './platform.js';
import { onBusinessCreated } from './modulos.js';

let ready = false;
export async function ensureAcceso(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS biz_pending (token TEXT PRIMARY KEY, app TEXT NOT NULL, name TEXT NOT NULL, slug TEXT, plan_id INTEGER, trial_days INTEGER,
      created_by TEXT, created_at INTEGER NOT NULL, claimed_at INTEGER, claimed_email TEXT, business_id TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS biz_demos (app TEXT PRIMARY KEY, business_id TEXT NOT NULL, token TEXT NOT NULL UNIQUE, updated_at INTEGER NOT NULL,
      visits INTEGER NOT NULL DEFAULT 0, last_visit INTEGER)`),
  ]);
  ready = true;
}

const newToken = () => {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const SITE = 'https://diwilo.com';
const shareUrl = (t) => `${SITE}/unirse/${t}`;
const demoUrl = (t) => `${SITE}/demo/${t}`;
const appBase = (env, app) => (env[APPS[app].url] || '').replace(/\/+$/, '');
const today = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/* ---------- panel ---------- */
export async function createPending(env, app, b, adminEmail) {
  await ensureAcceso(env);
  const name = String(b.name || '').trim().slice(0, 120);
  if (!name) throw new AppError(400, 'Escribe el nombre del negocio');
  const slug = String(b.slug || '').trim().toLowerCase().slice(0, 40) || null;
  if (slug && !/^[a-z0-9-]{3,40}$/.test(slug)) throw new AppError(400, 'La dirección solo admite minúsculas, números y guiones (3 a 40)');
  if (!slug && APPS[app].slug === 'required') throw new AppError(400, 'Esta app necesita la dirección (slug)');
  const trial = b.trial_days !== undefined && b.trial_days !== '' ? Math.max(0, Math.min(365, parseInt(b.trial_days, 10) || 0)) : null;
  const token = newToken();
  await env.DB.prepare('INSERT INTO biz_pending (token, app, name, slug, plan_id, trial_days, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(token, app, name, slug, b.plan_id ? Number(b.plan_id) : null, trial, adminEmail || null, Date.now()).run();
  return { pending: true, token, name, share_url: shareUrl(token) };
}

export async function listAcceso(env, app, adminEmail) {
  await ensureDemo(env, app, adminEmail);
  const [p, d] = await Promise.all([
    env.DB.prepare('SELECT token, name, slug, created_at, created_by FROM biz_pending WHERE app = ? AND claimed_at IS NULL ORDER BY created_at DESC').bind(app).all(),
    env.DB.prepare('SELECT business_id, token, visits, last_visit FROM biz_demos WHERE app = ?').bind(app).first(),
  ]);
  return {
    pending: p.results.map((r) => ({ ...r, share_url: shareUrl(r.token) })),
    demo: d?.business_id ? { business_id: d.business_id, url: demoUrl(d.token), visits: d.visits, last_visit: d.last_visit } : null,
  };
}

export async function accesoRoute(req, env, app, resource, id, adminEmail) {
  await ensureAcceso(env);
  const M = req.method;
  if (resource === 'pending' && id && M === 'DELETE') {
    await env.DB.prepare('DELETE FROM biz_pending WHERE token = ? AND app = ? AND claimed_at IS NULL').bind(id, app).run();
    return { ok: true };
  }
  if (resource !== 'demo') return null;
  const setDemo = async (businessId) => {
    const cur = await env.DB.prepare('SELECT token FROM biz_demos WHERE app = ?').bind(app).first();
    const token = cur?.token || newToken();
    await env.DB.prepare('INSERT INTO biz_demos (app, business_id, token, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(app) DO UPDATE SET business_id = excluded.business_id, updated_at = excluded.updated_at')
      .bind(app, businessId, token, Date.now()).run();
    return { business_id: businessId, url: demoUrl(token) };
  };
  if (!id && M === 'PUT') {
    const b = await req.json().catch(() => ({}));
    if (!b.business_id) throw new AppError(400, 'Elige el negocio del demo');
    await callApp(env, app, 'GET', `/businesses/${encodeURIComponent(b.business_id)}`);
    return setDemo(String(b.business_id));
  }
  if (!id && M === 'DELETE') {
    await env.DB.prepare('DELETE FROM biz_demos WHERE app = ?').bind(app).run();
    return { ok: true };
  }
  if (id === 'link' && M === 'POST') {
    const r = await env.DB.prepare('UPDATE biz_demos SET token = ?, updated_at = ? WHERE app = ?').bind(newToken(), Date.now(), app).run();
    if (!r.meta.changes) throw new AppError(404, 'Esta línea aún no tiene demo');
    return (await listAcceso(env, app)).demo;
  }
  if (id === 'crear' && M === 'POST') {
    const r = await createDemo(env, app, adminEmail);
    return { ...(await setDemo(r.business_id)), invite_url: r.invite_url };
  }
  return null;
}

// Crear el demo: dueño con un correo de Diwilo (correo+demo-<app>), sin bloqueo y con el plan que tiene todos los módulos (sin datos).
async function createDemo(env, app, adminEmail) {
  const [user, dom] = String(adminEmail || 'demo@diwilo.com').split('@');
  const owner = `${user.split('+')[0]}+demo-${app}@${dom}`;
  const name = `Demo ${APPS[app].name}`;
  const slug = APPS[app].slug ? `demo-${app}` : undefined;
  const r = await callApp(env, app, 'POST', '/businesses', { name, slug, owner_email: owner, owner_name: 'Demo', paid_until: null });
  if (!r.id) throw new AppError(502, 'La app no devolvió el negocio del demo');
  const plan = await env.DB.prepare('SELECT id FROM mod_plans WHERE app = ? ORDER BY todos DESC, por_defecto DESC, id LIMIT 1').bind(app).first().catch(() => null);
  await onBusinessCreated(env, app, r.id, name, plan?.id, adminEmail);
  const base = appBase(env, app);
  return { business_id: r.id, invite_url: r.invite_path && base ? base + r.invite_path : null };
}

/**
 * Toda línea tiene su demo: si una línea conectada aún no lo tiene (línea nueva), se crea solo.
 * Lo llaman la lista de negocios de la línea y el cron diario. Una fila con business_id '' es el
 * candado mientras se crea (si quedó colgada más de 10 min, se vuelve a intentar).
 */
export async function ensureDemo(env, app, adminEmail) {
  await ensureAcceso(env);
  if (!APPS[app] || !(env[APPS[app].binding] || env[APPS[app].url])) return null;
  const t = Date.now();
  await env.DB.prepare("DELETE FROM biz_demos WHERE app = ? AND business_id = '' AND updated_at < ?").bind(app, t - 600000).run();
  const lock = await env.DB.prepare("INSERT OR IGNORE INTO biz_demos (app, business_id, token, updated_at) VALUES (?, '', ?, ?)").bind(app, newToken(), t).run();
  if (!lock.meta.changes) return null; // ya tiene demo (o se está creando)
  try {
    const r = await createDemo(env, app, adminEmail);
    await env.DB.prepare('UPDATE biz_demos SET business_id = ?, updated_at = ? WHERE app = ?').bind(r.business_id, Date.now(), app).run();
    return r;
  } catch (e) {
    console.error('demo automático', app, e.message);
    await env.DB.prepare("DELETE FROM biz_demos WHERE app = ? AND business_id = ''").bind(app).run();
    return null;
  }
}
export async function ensureDemos(env) {
  for (const app of Object.keys(APPS)) await ensureDemo(env, app).catch(() => {});
}

/* ---------- páginas públicas ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (title, body, status = 200) => new Response(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · Diwilo</title><style>
:root{color-scheme:light dark;--p:#6d28d9}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f2fa;color:#1d1b26}
main{width:min(420px,92vw);background:#fff;border-radius:16px;padding:28px;box-shadow:0 10px 30px rgba(40,20,90,.12)}h1{font-size:22px;margin:0 0 6px}p{margin:0 0 16px;color:#5b5870}
label{display:block;font-size:14px;margin:0 0 12px}input{display:block;width:100%;margin-top:4px;padding:11px 12px;border:1px solid #d6d2e4;border-radius:10px;font:inherit;background:transparent;color:inherit}
button,.btn{display:block;width:100%;padding:12px;border:0;border-radius:10px;background:var(--p);color:#fff;font:600 16px system-ui;cursor:pointer;text-align:center;text-decoration:none}
.err{color:#b42318;font-size:14px}.marca{font-weight:700;color:var(--p);margin-bottom:14px;letter-spacing:.3px}
@media (prefers-color-scheme:dark){body{background:#12111a;color:#eceaf4}main{background:#1d1b28;box-shadow:none}p{color:#a9a5bd}input{border-color:#3a3650}}
</style></head><body><main><div class="marca">Diwilo</div>${body}</main></body></html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' } });

const claimForm = (p, err = '', v = {}) => page(`Tu negocio en ${APPS[p.app].name}`, `<h1>${esc(p.name)}</h1>
  <p>Te invitaron a ${esc(APPS[p.app].name)} de Diwilo como dueño de este negocio. Escribe tus datos y luego crearás tu contraseña.</p>
  <form method="post"><label>Tu nombre<input name="name" maxlength="100" required autocomplete="name" value="${esc(v.name || '')}"></label>
  <label>Tu correo<input name="email" type="email" maxlength="254" required autocomplete="email" value="${esc(v.email || '')}"></label>
  ${err ? `<p class="err">${esc(err)}</p>` : ''}<button>Continuar</button></form>`, err ? 400 : 200);

export async function unirsePublic(req, env, token) {
  await ensureAcceso(env);
  const p = await env.DB.prepare('SELECT * FROM biz_pending WHERE token = ?').bind(token).first();
  if (!p || !APPS[p.app]) return page('Link no válido', '<h1>Este link no es válido</h1><p>Pide a Diwilo un link nuevo.</p>', 404);
  const base = appBase(env, p.app);
  if (p.claimed_at) return page('Negocio ya activado', `<h1>${esc(p.name)} ya tiene dueño</h1><p>Este link ya se usó. Entra con tu correo y contraseña.</p>${base ? `<a class="btn" href="${esc(base)}/">Ir a ${esc(APPS[p.app].name)}</a>` : ''}`, 410);
  if (req.method !== 'POST') return claimForm(p);

  const f = await req.formData().catch(() => null);
  const name = String(f?.get('name') || '').trim().slice(0, 100);
  const email = String(f?.get('email') || '').trim().toLowerCase().slice(0, 254);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return claimForm(p, 'Revisa tu nombre y tu correo.', { name, email });
  // Se marca primero (un solo uso aunque se envíe dos veces); si la app falla, se libera.
  const lock = await env.DB.prepare('UPDATE biz_pending SET claimed_at = ?, claimed_email = ? WHERE token = ? AND claimed_at IS NULL').bind(Date.now(), email, token).run();
  if (!lock.meta.changes) return unirsePublic(new Request(req.url), env, token);
  let r;
  try {
    const trial = p.trial_days ?? Number((await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(`platform_trial_${p.app}`).first())?.value ?? 15);
    r = await callApp(env, p.app, 'POST', '/businesses', { name: p.name, slug: p.slug || undefined, owner_email: email, owner_name: name, paid_until: addDays(today(), trial) });
  } catch (e) {
    await env.DB.prepare('UPDATE biz_pending SET claimed_at = NULL, claimed_email = NULL WHERE token = ?').bind(token).run();
    return claimForm(p, e.status === 400 || e.status === 409 ? e.message : 'No pudimos activar el negocio en este momento. Intenta de nuevo en un rato.', { name, email });
  }
  await env.DB.prepare('UPDATE biz_pending SET business_id = ? WHERE token = ?').bind(r.id || null, token).run();
  if (r.id) await onBusinessCreated(env, p.app, r.id, p.name, p.plan_id, `link compartido: ${email}`);
  await env.DB.prepare('INSERT INTO events (ts, type, path, label) VALUES (?, ?, ?, ?)').bind(Date.now(), 'admin', '/unirse', `${email} activó «${p.name}» en ${APPS[p.app].name}`.slice(0, 300)).run().catch(() => {});
  const go = r.invite_path && base ? base + r.invite_path : base ? base + '/' : null;
  return go ? Response.redirect(go, 303) : page('Listo', `<h1>¡Listo!</h1><p>${esc(p.name)} ya está activo.</p>`);
}

export async function demoPublic(env, token) {
  await ensureAcceso(env);
  const d = await env.DB.prepare('SELECT * FROM biz_demos WHERE token = ?').bind(token).first();
  if (!d || !d.business_id || !APPS[d.app]) return page('Demo no disponible', '<h1>Este demo no está disponible</h1><p>Pide a Diwilo un link nuevo.</p>', 404);
  const base = appBase(env, d.app);
  try {
    const r = await callApp(env, d.app, 'POST', `/businesses/${encodeURIComponent(d.business_id)}/sso`);
    await env.DB.prepare('UPDATE biz_demos SET visits = visits + 1, last_visit = ? WHERE app = ?').bind(Date.now(), d.app).run();
    return new Response(null, { status: 302, headers: { location: base + r.path, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  } catch (e) {
    console.error('demo', d.app, e.message);
    return page('Demo no disponible', `<h1>El demo de ${esc(APPS[d.app].name)} no está listo</h1><p>Intenta de nuevo en un rato o escríbenos.</p>`, 503);
  }
}
