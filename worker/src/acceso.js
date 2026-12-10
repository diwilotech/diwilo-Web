/**
 * Acceso a los negocios sin pedir el correo del dueño, y demos.
 *
 * Negocio por reclamar: desde /admin se crea sin correo; queda aquí (tabla biz_pending) con un link
 * para compartir, /unirse/<token>. Quien lo abre escribe su nombre y correo: en ese momento se crea el
 * negocio en la app con esa persona como dueña (y su plan de módulos), y se la lleva a crear su
 * contraseña. El link sirve una sola vez. Los días de prueba cuentan desde que se reclama.
 *
 * Links de cada negocio (tabla biz_links, uno por negocio). En la ficha del negocio un interruptor lo
 * pasa entre «Negocio» y «Demo»:
 *   - Negocio → link de registro /unirse/<reg_token>: quien lo abre escribe su nombre y correo, queda
 *     como DUEÑO de ese negocio y va a crear su contraseña (no hay que asignar el dueño a mano; luego
 *     organiza su equipo dentro de la app). Sirve una vez; se puede pedir uno nuevo.
 *   - Demo → link /demo/<demo_token>: entra como el dueño del negocio, sin contraseña, las veces que
 *     se quiera (pase de un solo uso de la app, el mismo de «Entrar como dueño»). Una línea puede tener
 *     varios demos; cualquier negocio se vuelve demo y vuelve a ser negocio.
 *
 *   POST   /admin/api/platform/:app/businesses                 sin owner_email → { pending: true, token, share_url }
 *   DELETE /admin/api/platform/:app/pending/:token             borrar un negocio por reclamar
 *   GET    /admin/api/platform/:app/businesses/:id/acceso      { demo, demo_url, reg_url, reg_used_at, reg_email, visits, last_visit }
 *   PUT    /admin/api/platform/:app/businesses/:id/acceso      { demo: true|false }
 *   POST   /admin/api/platform/:app/businesses/:id/acceso/link { tipo: 'demo'|'registro' } link nuevo (el anterior deja de servir)
 *   GET    /unirse/:token  ·  POST /unirse/:token               (públicas) reclamar el negocio (por reclamar o existente)
 *   GET    /demo/:token                                          (pública) entrar al demo
 */
import { APPS, AppError, callApp } from './platform.js';
import { onBusinessCreated } from './modulos.js';

let ready = false;
export async function ensureAcceso(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS biz_pending (token TEXT PRIMARY KEY, app TEXT NOT NULL, name TEXT NOT NULL, slug TEXT, plan_id INTEGER, trial_days INTEGER,
      created_by TEXT, created_at INTEGER NOT NULL, claimed_at INTEGER, claimed_email TEXT, business_id TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS biz_links (app TEXT NOT NULL, business_id TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 0,
      demo_token TEXT NOT NULL UNIQUE, reg_token TEXT NOT NULL UNIQUE, reg_used_at INTEGER, reg_email TEXT,
      visits INTEGER NOT NULL DEFAULT 0, last_visit INTEGER, updated_at INTEGER NOT NULL, PRIMARY KEY (app, business_id))`),
  ]);
  await limpiarDemosAutomaticos(env);
  ready = true;
}

/**
 * Una sola vez: el 2026-12-08 se crearon solos negocios «Demo <App>» (dueño <correo>+demo-<app>@…) en cada
 * línea. No eran la idea: cada línea ya tenía sus demos. Se archivan (se pueden restaurar 20 días) y se
 * deja de usar la tabla vieja biz_demos (un demo por línea).
 */
async function limpiarDemosAutomaticos(env) {
  const k = 'acceso_limpieza_demos_auto';
  const hecho = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(k).first().catch(() => null);
  if (hecho) return;
  await env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(k, String(Date.now())).run();
  for (const app of Object.keys(APPS)) {
    try {
      const { businesses = [] } = await callApp(env, app, 'GET', '/businesses');
      for (const b of businesses) {
        const owner = b.users?.find((u) => u.role === 'owner');
        if (b.name === `Demo ${APPS[app].name}` && owner && owner.email.includes(`+demo-${app}@`)) {
          await callApp(env, app, 'DELETE', `/businesses/${encodeURIComponent(b.id)}`);
          await env.DB.prepare('INSERT INTO events (ts, type, path, label) VALUES (?, ?, ?, ?)').bind(Date.now(), 'admin', '/admin', `sistema: archivó el demo automático «${b.name}» de ${APPS[app].name}`).run().catch(() => {});
        }
      }
    } catch (e) { console.error('limpieza demos', app, e.message); }
  }
  await env.DB.prepare('DROP TABLE IF EXISTS biz_demos').run().catch(() => {});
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

// Para la lista de la línea: negocios por reclamar y cuáles negocios son demo.
export async function listAcceso(env, app) {
  await ensureAcceso(env);
  const [p, d] = await Promise.all([
    env.DB.prepare('SELECT token, name, slug, created_at, created_by FROM biz_pending WHERE app = ? AND claimed_at IS NULL ORDER BY created_at DESC').bind(app).all(),
    env.DB.prepare('SELECT business_id, demo_token, visits, last_visit FROM biz_links WHERE app = ? AND demo = 1').bind(app).all(),
  ]);
  return {
    pending: p.results.map((r) => ({ ...r, share_url: shareUrl(r.token) })),
    demos: d.results.map((r) => ({ business_id: r.business_id, url: demoUrl(r.demo_token), visits: r.visits, last_visit: r.last_visit })),
  };
}

export async function accesoRoute(req, env, app, resource, id) {
  await ensureAcceso(env);
  if (resource === 'pending' && id && req.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM biz_pending WHERE token = ? AND app = ? AND claimed_at IS NULL').bind(id, app).run();
    return { ok: true };
  }
  return null;
}

// Links de un negocio (se crean la primera vez que se piden).
async function linksOf(env, app, id) {
  let r = await env.DB.prepare('SELECT * FROM biz_links WHERE app = ? AND business_id = ?').bind(app, id).first();
  if (!r) {
    await env.DB.prepare('INSERT OR IGNORE INTO biz_links (app, business_id, demo_token, reg_token, updated_at) VALUES (?, ?, ?, ?, ?)').bind(app, id, newToken(), newToken(), Date.now()).run();
    r = await env.DB.prepare('SELECT * FROM biz_links WHERE app = ? AND business_id = ?').bind(app, id).first();
  }
  return { demo: !!r.demo, demo_url: demoUrl(r.demo_token), reg_url: shareUrl(r.reg_token), reg_used_at: r.reg_used_at, reg_email: r.reg_email, visits: r.visits, last_visit: r.last_visit };
}

export async function accesoNegocio(req, env, app, id, sub, adminEmail) {
  await ensureAcceso(env);
  const M = req.method;
  if (!sub && M === 'GET') return linksOf(env, app, id);
  const b = await req.json().catch(() => ({}));
  const audit = (label) => env.DB.prepare('INSERT INTO events (ts, type, path, label) VALUES (?, ?, ?, ?)').bind(Date.now(), 'admin', '/admin', `${adminEmail || 'admin'}: ${label}`.slice(0, 300)).run().catch(() => {});
  if (!sub && M === 'PUT') {
    const biz = await callApp(env, app, 'GET', `/businesses/${encodeURIComponent(id)}`); // que exista
    await linksOf(env, app, id);
    await env.DB.prepare('UPDATE biz_links SET demo = ?, updated_at = ? WHERE app = ? AND business_id = ?').bind(b.demo ? 1 : 0, Date.now(), app, id).run();
    await audit(`${b.demo ? 'volvió demo' : 'volvió negocio'} «${biz.name}» de ${APPS[app].name}`);
    return linksOf(env, app, id);
  }
  if (sub === 'link' && M === 'POST') {
    await linksOf(env, app, id);
    const sql = b.tipo === 'demo' ? 'UPDATE biz_links SET demo_token = ?, updated_at = ? WHERE app = ? AND business_id = ?'
      : 'UPDATE biz_links SET reg_token = ?, reg_used_at = NULL, reg_email = NULL, updated_at = ? WHERE app = ? AND business_id = ?';
    await env.DB.prepare(sql).bind(newToken(), Date.now(), app, id).run();
    return linksOf(env, app, id);
  }
  return null;
}

/* ---------- páginas públicas ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Las invitaciones de CD Rotary (rotary.diwilo.com) se ven como su ingreso: rueda arriba y «Rotary | diwilo» abajo
const ROTARY_CSS = `<style>:root{color-scheme:light;--p:#7a2e5c}body{background:linear-gradient(135deg,#d9cff5,#f6e6ee 45%,#f7e3c4);color:#14121f}
main{background:#fff;text-align:center;box-shadow:0 18px 46px rgba(40,20,90,.18)}p{color:#4b5563}label{text-align:left}input{border-color:#d1d5db;color:#14121f}
.acepto{display:flex;gap:10px;align-items:flex-start;font-size:12.5px;color:#4b5563}.acepto input{width:auto;margin:3px 0 0;flex:none}
button.g{display:flex;align-items:center;justify-content:center;gap:10px;background:#fff;color:#1f2937;border:1px solid #d1d5db}.o{margin:16px 0;font-size:13px;color:#6b7280}
.rueda{width:64px;height:64px}.app{font-weight:700;margin:4px 0 16px}.colab{display:block;margin:22px 0 8px;font-size:10.5px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:#6b7280}
.logos{display:inline-flex;align-items:center;gap:12px;padding:10px 14px;border-radius:12px;border:1px solid #e5e7eb;background:#fff}
.logos span{display:inline-flex;align-items:center;gap:5px;font-weight:700;font-size:18px;color:#17458F}.logos img{width:24px;height:24px}.logos i{width:1px;height:24px;background:#cbd5e1}
.logos .dw{color:#1e1b3a;font-weight:600}.logos svg{width:21px;height:21px}</style>`;
const ROTARY_ARRIBA = '<img class="rueda" src="/assets/img/rotary-rueda.svg" alt="Rueda de Rotary"><div class="app">CD Rotary</div>';
const ROTARY_ABAJO = `<span class="colab">Colaborador de clubes Rotary</span><div class="logos"><span>Rotary<img src="/assets/img/rotary-rueda-oro.svg" alt=""></span><i></i><span class="dw"><svg viewBox="18 14 168 172" aria-hidden="true"><defs><linearGradient id="dwl2" gradientUnits="userSpaceOnUse" x1="30" y1="20" x2="170" y2="180"><stop offset="0" stop-color="#C084FC"/><stop offset="1" stop-color="#7C3AED"/></linearGradient></defs><g fill="none" stroke="url(#dwl2)" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"><path d="M48 72V146Q48 170 72 170H84"/><path d="M156.6 135A70 70 0 0 0 96 30H86"/><path d="M84 134V124Q84 108 100 108H124"/></g><g fill="url(#dwl2)"><circle cx="48" cy="34" r="13"/><circle cx="112" cy="72" r="13"/><circle cx="125.6" cy="163.4" r="13"/></g></svg>diwilo</span></div>`;
const page = (title, body, status = 200, app = '') => new Response(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · ${app === 'rotaract' ? 'CD Rotary' : 'Diwilo'}</title><style>
:root{color-scheme:light dark;--p:#6d28d9}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f2fa;color:#1d1b26}
main{width:min(420px,92vw);background:#fff;border-radius:16px;padding:28px;box-shadow:0 10px 30px rgba(40,20,90,.12)}h1{font-size:22px;margin:0 0 6px}p{margin:0 0 16px;color:#5b5870}
label{display:block;font-size:14px;margin:0 0 12px}input{display:block;width:100%;margin-top:4px;padding:11px 12px;border:1px solid #d6d2e4;border-radius:10px;font:inherit;background:transparent;color:inherit}
button,.btn{display:block;width:100%;padding:12px;border:0;border-radius:10px;background:var(--p);color:#fff;font:600 16px system-ui;cursor:pointer;text-align:center;text-decoration:none}
.err{color:#b42318;font-size:14px}.marca{font-weight:700;color:var(--p);margin-bottom:14px;letter-spacing:.3px}
@media (prefers-color-scheme:dark){body{background:#12111a;color:#eceaf4}main{background:#1d1b28;box-shadow:none}p{color:#a9a5bd}input{border-color:#3a3650}}
</style>${app === 'rotaract' ? ROTARY_CSS : ''}</head><body><main>${app === 'rotaract' ? ROTARY_ARRIBA : '<div class="marca">Diwilo</div>'}${body}${app === 'rotaract' ? ROTARY_ABAJO : ''}</main></body></html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' } });

// Invitación de CD Rotary: entrar de una vez con Google (ver ingreso.js, «unirse»). Antes se aceptan los datos.
const conGoogle = (p) => p.app !== 'rotaract' ? '' : `<form method="get" action="/ingreso/google" class="google"><input type="hidden" name="app" value="rotaract"><input type="hidden" name="unirse" value="${esc(p.token)}">
  <label class="acepto"><input type="checkbox" name="acepto" value="1" required><span>Autorizo el tratamiento de mis datos según la <a href="https://rotary.diwilo.com/privacidad" target="_blank" rel="noopener">Política de datos</a> y confirmo que soy mayor de 18 años (o tengo permiso de mi acudiente).</span></label>
  <button class="g"><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>Continuar con Google</button></form>
  <p class="o">— o escribe tus datos —</p>`;
const claimForm = (p, err = '', v = {}) => page(`Tu negocio en ${APPS[p.app].name}`, `<h1>${esc(p.name)}</h1>
  <p>${p.app === 'rotaract' ? 'Te invitaron a dirigir este club en CD Rotary.' : `Te invitaron a ${esc(APPS[p.app].name)} de Diwilo como dueño de este negocio. Escribe tus datos y luego crearás tu contraseña.`}</p>
  ${conGoogle(p)}<form method="post"><label>Tu nombre<input name="name" maxlength="100" required autocomplete="name" value="${esc(v.name || '')}"></label>
  <label>Tu correo<input name="email" type="email" maxlength="254" required autocomplete="email" value="${esc(v.email || '')}"></label>
  ${err ? `<p class="err">${esc(err)}</p>` : ''}<button>Continuar</button></form>`, err ? 400 : 200, p.app);

export async function unirsePublic(req, env, token) {
  await ensureAcceso(env);
  const p = await env.DB.prepare('SELECT * FROM biz_pending WHERE token = ?').bind(token).first();
  if (!p) return registroPublic(req, env, token);
  if (!APPS[p.app]) return page('Link no válido', '<h1>Este link no es válido</h1><p>Pide a Diwilo un link nuevo.</p>', 404);
  const base = appBase(env, p.app);
  p.token = token;
  if (p.claimed_at) return page('Negocio ya activado', `<h1>${esc(p.name)} ya tiene dueño</h1><p>Este link ya se usó. Entra con tu correo y contraseña.</p>${base ? `<a class="btn" href="${esc(base)}/">Ir a ${esc(APPS[p.app].name)}</a>` : ''}`, 410, p.app);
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
    r = await callApp(env, p.app, 'POST', '/businesses', { name: p.name, slug: p.slug || undefined, owner_email: email, owner_name: name, paid_until: addDays(today(), trial), publico: true });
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

// Link de registro de un negocio que ya existe: quien lo abre queda como dueño y va a crear su contraseña.
async function registroPublic(req, env, token) {
  const l = await env.DB.prepare('SELECT * FROM biz_links WHERE reg_token = ?').bind(token).first();
  const malo = () => page('Link no válido', '<h1>Este link no es válido</h1><p>Pide a Diwilo un link nuevo.</p>', 404);
  if (!l || l.demo || !APPS[l.app]) return malo();
  let biz;
  try { biz = await callApp(env, l.app, 'GET', `/businesses/${encodeURIComponent(l.business_id)}`); } catch { return malo(); }
  const p = { app: l.app, name: biz.name, token }, base = appBase(env, l.app);
  if (l.reg_used_at) return page('Link ya usado', `<h1>${esc(biz.name)} ya tiene dueño</h1><p>Este link ya se usó. Entra con tu correo y contraseña.</p>${base ? `<a class="btn" href="${esc(base)}/">Ir a ${esc(APPS[l.app].name)}</a>` : ''}`, 410, l.app);
  if (req.method !== 'POST') return claimForm(p);
  const f = await req.formData().catch(() => null);
  const name = String(f?.get('name') || '').trim().slice(0, 100);
  const email = String(f?.get('email') || '').trim().toLowerCase().slice(0, 254);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return claimForm(p, 'Revisa tu nombre y tu correo.', { name, email });
  const lock = await env.DB.prepare('UPDATE biz_links SET reg_used_at = ?, reg_email = ? WHERE reg_token = ? AND reg_used_at IS NULL').bind(Date.now(), email, token).run();
  if (!lock.meta.changes) return registroPublic(new Request(req.url), env, token);
  let r;
  try { r = await callApp(env, l.app, 'POST', `/businesses/${encodeURIComponent(l.business_id)}/users`, { email, name, role: 'owner', publico: true }); }
  catch (e) {
    await env.DB.prepare('UPDATE biz_links SET reg_used_at = NULL, reg_email = NULL WHERE reg_token = ?').bind(token).run();
    return claimForm(p, e.status === 400 || e.status === 409 ? e.message : 'No pudimos registrarte en este momento. Intenta de nuevo en un rato.', { name, email });
  }
  await env.DB.prepare('INSERT INTO events (ts, type, path, label) VALUES (?, ?, ?, ?)').bind(Date.now(), 'admin', '/unirse', `${email} quedó como dueño de «${biz.name}» en ${APPS[l.app].name} (link de registro)`.slice(0, 300)).run().catch(() => {});
  const go = r.invite_path && base ? base + r.invite_path : base ? base + '/' : null;
  return go ? Response.redirect(go, 303) : page('Listo', `<h1>¡Listo!</h1><p>Ya eres dueño de ${esc(biz.name)}.</p>`);
}

export async function demoPublic(env, token) {
  await ensureAcceso(env);
  const d = await env.DB.prepare('SELECT * FROM biz_links WHERE demo_token = ? AND demo = 1').bind(token).first();
  if (!d || !APPS[d.app]) return page('Demo no disponible', '<h1>Este demo no está disponible</h1><p>Pide a Diwilo un link nuevo.</p>', 404);
  const base = appBase(env, d.app);
  try {
    const r = await callApp(env, d.app, 'POST', `/businesses/${encodeURIComponent(d.business_id)}/sso`);
    await env.DB.prepare('UPDATE biz_links SET visits = visits + 1, last_visit = ? WHERE app = ? AND business_id = ?').bind(Date.now(), d.app, d.business_id).run();
    return new Response(null, { status: 302, headers: { location: base + r.path, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  } catch (e) {
    console.error('demo', d.app, e.message);
    return page('Demo no disponible', `<h1>El demo de ${esc(APPS[d.app].name)} no está listo</h1><p>Intenta de nuevo en un rato o escríbenos.</p>`, 503);
  }
}
