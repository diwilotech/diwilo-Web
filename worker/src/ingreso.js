// Credenciales e ingreso con proveedores (Google hoy; Facebook después).
//
// · Admin → Credenciales (solo titulares): guarda las credenciales OAuth de Diwilo en Diwilo Modulos (cifradas,
//   RPC credencialesGuardar/Listar) y prende o apaga «Iniciar con Google» en cada app (tabla ingreso_apps).
//   Mensajes usa las mismas credenciales para vincular Gmail/Calendar.
// · Ingreso a las apps (público): la app manda a https://diwilo.com/ingreso/google?app=<clave>[&asociar=<pase>].
//   Diwilo va a Google, vuelve por /google/callback (state «in_…», el de Mensajes no lleva prefijo), comprueba el
//   id_token y le pide a la app por su service binding (Platform.call → POST /api/platform/ingreso-externo) un pase de
//   un solo uso para esa persona. Luego lleva el navegador a <app>/api/auth/externo?t=<pase> y la app abre la sesión.
//   No hay claves compartidas con las apps: solo este Worker puede llamar a Platform.
import { APPS, callApp, AppError } from './platform.js';
import { unirsePublic } from './acceso.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const PROVEEDORES_INGRESO = ['google'];   // con flujo de ingreso hecho (Facebook: solo credenciales por ahora)

async function tablas(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS ingreso_apps (app TEXT PRIMARY KEY, google INTEGER NOT NULL DEFAULT 1, facebook INTEGER NOT NULL DEFAULT 0, updated_at INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS ingreso_estados (estado TEXT PRIMARY KEY, app TEXT NOT NULL, proveedor TEXT NOT NULL, asociar TEXT, expira INTEGER NOT NULL)'),
  ]);
}
const sitio = (env, url) => env.SITE_URL || url.origin;
export const redirectGoogle = (env, url) => `${sitio(env, url)}/google/callback`;
// Por defecto TODAS las apps tienen «Iniciar con Google» (las llaves de ingreso quedan generadas para todas); se apaga por app.
async function appActiva(env, app, proveedor) {
  const r = await env.DB.prepare('SELECT * FROM ingreso_apps WHERE app = ?').bind(app).first();
  return r ? !!r[proveedor] : proveedor === 'google';
}

/* ---------- Admin → Credenciales ---------- */
export async function credencialesApi(req, env, path, url, email) {
  await tablas(env);
  if (!env.MODULOS?.credencialesListar) return json({ error: 'Falta la conexión con Diwilo Modulos (o no está actualizado)' }, 503);
  const resto = path.replace(/^\/admin\/api\/credenciales\/?/, '');
  if (!resto && req.method === 'GET') {
    const apps = (await env.DB.prepare('SELECT * FROM ingreso_apps').all()).results || [];
    return json({
      proveedores: await env.MODULOS.credencialesListar(),
      redirect: redirectGoogle(env, url),
      redirect_admin: `${sitio(env, url)}/admin/api/google/callback`,
      apps: Object.entries(APPS).map(([k, a]) => {
        const r = apps.find((x) => x.app === k);
        return { app: k, nombre: a.name, url: env[a.url] || null, conectada: !!env[a.binding], google: r ? !!r.google : true, facebook: r ? !!r.facebook : false, entrada: `${sitio(env, url)}/ingreso/google?app=${k}` };
      }),
    });
  }
  let m = /^apps\/([a-z]+)$/.exec(resto);
  if (m && req.method === 'PUT') {
    if (!APPS[m[1]]) return json({ error: 'App no válida' }, 404);
    const b = await req.json().catch(() => ({}));
    await env.DB.prepare(`INSERT INTO ingreso_apps (app, google, facebook, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(app) DO UPDATE SET google = COALESCE(?, google), facebook = COALESCE(?, facebook), updated_at = excluded.updated_at`)
      .bind(m[1], b.google === false ? 0 : 1, b.facebook ? 1 : 0, Date.now(), b.google == null ? null : b.google ? 1 : 0, b.facebook == null ? null : b.facebook ? 1 : 0).run();
    await audit(env, email, `Ingreso de ${APPS[m[1]].name}: ${JSON.stringify(b)}`);
    return json({ ok: true });
  }
  m = /^(google|facebook)$/.exec(resto);
  if (m && req.method === 'PUT') {
    const b = await req.json().catch(() => ({}));
    const r = await env.MODULOS.credencialesGuardar(m[1], b.json ?? { client_id: b.client_id, client_secret: b.client_secret });
    if (!r?.ok) return json({ error: r?.error || 'No se pudo guardar' }, 400);
    await audit(env, email, `Guardó las credenciales de ${m[1]}`);
    return json(r);
  }
  return json({ error: 'No encontrado' }, 404);
}
const audit = (env, email, label) => env.DB.prepare('INSERT INTO events (ts, type, path, label) VALUES (?, ?, ?, ?)').bind(Date.now(), 'admin', '/admin', `${email || 'admin'}: ${label}`.slice(0, 300)).run().catch(() => {});

/* ---------- Ingreso público ---------- */
function pagina(titulo, texto, volver) {
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titulo)}</title>
<body style="font-family:system-ui,sans-serif;max-width:460px;margin:14vh auto;padding:0 20px;text-align:center;color:#222"><h1 style="font-size:21px">${esc(titulo)}</h1><p style="color:#555;line-height:1.5">${esc(texto)}</p>
${volver ? `<p><a href="${esc(volver)}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#1a56db;color:#fff;text-decoration:none">Volver a la app</a></p>` : ''}</body>`,
  { status: 400, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}
const urlApp = (env, app) => { const u = env[APPS[app]?.url]; return /^https:\/\/[a-z0-9.-]+$/i.test(u || '') ? u : null; };

// GET /ingreso/<proveedor>?app=<clave>[&asociar=<pase de la app> | &registro=<token del enlace de registro> | &unirse=<token de la invitación>&acepto=1]
export async function ingresoInicio(req, env, url, proveedor) {
  await tablas(env);
  const app = String(url.searchParams.get('app') || ''), asociar = String(url.searchParams.get('asociar') || ''), registro = String(url.searchParams.get('registro') || '');
  const vuelta = urlApp(env, app);
  if (!APPS[app] || !vuelta) return pagina('App no reconocida', 'El enlace para entrar no es válido.', null);
  if (!PROVEEDORES_INGRESO.includes(proveedor)) return pagina('Aún no disponible', 'Este medio de ingreso todavía no está habilitado.', vuelta);
  if (!(await appActiva(env, app, proveedor))) return pagina('Ingreso con Google apagado', `${APPS[app].name} no tiene activo el ingreso con Google. Entra con tu correo y contraseña.`, vuelta);
  const cred = await env.MODULOS?.credencialesUso?.(proveedor).catch(() => null);
  if (!cred) return pagina('Google aún no está configurado', 'Diwilo todavía no configuró el ingreso con Google. Entra con tu correo y contraseña.', vuelta);
  if (asociar && !/^[a-f0-9]{40,64}$/.test(asociar)) return pagina('Enlace no válido', 'Vuelve a la app y toca otra vez «Asociar Google».', vuelta);
  // Aceptar la invitación a dirigir un club con Google (solo CD Rotary): primero marca la autorización de datos
  const unirse = String(url.searchParams.get('unirse') || '');
  if (unirse && (app !== 'rotaract' || !/^[\w-]{10,64}$/.test(unirse) || url.searchParams.get('acepto') !== '1')) return pagina('Falta un paso', 'Vuelve a la invitación y marca la autorización de datos antes de continuar con Google.', null);
  if (registro && !/^[0-9a-f-]{36}$/.test(registro)) return pagina('Enlace no válido', 'Vuelve al enlace de registro de tu club.', vuelta);
  const estado = `in_${hex(20)}`;
  await env.DB.prepare('DELETE FROM ingreso_estados WHERE expira < ?').bind(Date.now()).run();
  await env.DB.prepare('INSERT INTO ingreso_estados (estado, app, proveedor, asociar, expira) VALUES (?, ?, ?, ?, ?)').bind(estado, app, proveedor, unirse ? `uni:${unirse}` : registro ? `reg:${registro}` : asociar || null, Date.now() + 10 * 60000).run();   // registro va con prefijo «reg:»
  const p = new URLSearchParams({ client_id: cred.client_id, redirect_uri: redirectGoogle(env, url), response_type: 'code', scope: 'openid email profile', state: estado, prompt: 'select_account' });
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${p}`, 302);
}

// Vuelta de Google con state «in_…»
export async function ingresoGoogleVuelta(req, env, url) {
  await tablas(env);
  const estado = String(url.searchParams.get('state') || '');
  const e = await env.DB.prepare('SELECT * FROM ingreso_estados WHERE estado = ?').bind(estado).first();
  if (e) await env.DB.prepare('DELETE FROM ingreso_estados WHERE estado = ?').bind(estado).run();
  if (!e || e.expira < Date.now() || !APPS[e.app]) return pagina('El enlace venció', 'Vuelve a la app y toca otra vez «Continuar con Google».', null);
  const vuelta = urlApp(env, e.app);
  const unirse = e.asociar?.startsWith('uni:') ? e.asociar.slice(4) : null;
  if (url.searchParams.get('error')) return Response.redirect(unirse ? `${sitio(env, url)}/unirse/${unirse}` : `${vuelta}/#ingreso=google_error`, 302);
  const cred = await env.MODULOS?.credencialesUso?.('google').catch(() => null);
  if (!cred) return pagina('Google aún no está configurado', 'Entra con tu correo y contraseña.', vuelta);
  const t = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: String(url.searchParams.get('code') || ''), client_id: cred.client_id, client_secret: cred.client_secret, redirect_uri: redirectGoogle(env, url), grant_type: 'authorization_code' }),
  }).then((r) => r.json()).catch(() => ({}));
  // El id_token llega directo de Google por TLS a cambio del código + secreto: basta revisar emisor, destinatario, vigencia y correo verificado
  let id = null;
  try { id = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(String(t.id_token || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))); } catch { id = null; }
  if (!id || !['accounts.google.com', 'https://accounts.google.com'].includes(id.iss) || id.aud !== cred.client_id || id.exp * 1000 < Date.now() || !id.sub)
    return pagina('No se pudo entrar con Google', 'Google no confirmó tu cuenta. Intenta de nuevo.', vuelta);
  // Invitación: primero queda como dueño (igual que con el formulario) y luego se le abre la sesión
  let alterno = null;
  if (unirse) {
    if (!(id.email_verified === true || id.email_verified === 'true') || !id.email) return pagina('No se pudo entrar con Google', 'Google no confirmó tu correo. Vuelve a la invitación y escribe tus datos.', `${sitio(env, url)}/unirse/${unirse}`);
    const datos = new FormData();
    datos.set('name', String(id.name || id.email.split('@')[0]).slice(0, 100)); datos.set('email', String(id.email));
    const a = await unirsePublic(new Request(`${sitio(env, url)}/unirse/${unirse}`, { method: 'POST', body: datos }), env, unirse);
    if (a.status !== 303) return a;   // la invitación ya se usó o no sirve: su misma página lo dice
    alterno = a.headers.get('location');
  }
  try {
    const r = await callApp(env, e.app, 'POST', '/ingreso-externo', {
      consent: !!unirse,
      proveedor: 'google', sub: String(id.sub), email: String(id.email || '').toLowerCase(), email_verificado: id.email_verified === true || id.email_verified === 'true',
      nombre: String(id.name || '').slice(0, 120), nombre_dado: String(id.given_name || '').slice(0, 80), apellido: String(id.family_name || '').slice(0, 80),
      foto: /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(String(id.picture || '')) ? String(id.picture) : null,
      asociar: e.asociar && !unirse && !e.asociar.startsWith('reg:') ? e.asociar : null, registro: e.asociar?.startsWith('reg:') ? e.asociar.slice(4) : null,
    });
    if (r?.path && /^\/[\w\-./#=?&%]*$/.test(r.path)) return Response.redirect(`${vuelta}${r.path}`, 302);   // registro con Google: vuelve al formulario lleno
    if (!r?.token) throw new AppError(400, 'La app no entregó el pase de ingreso');
    return Response.redirect(`${vuelta}/api/auth/externo?t=${encodeURIComponent(r.token)}`, 302);
  } catch (x) {
    if (alterno) return Response.redirect(alterno, 302);   // ya quedó como dueño: sigue por el camino normal
    return pagina('No pudiste entrar', x.message || 'La app no reconoció tu cuenta de Google.', vuelta);
  }
}
