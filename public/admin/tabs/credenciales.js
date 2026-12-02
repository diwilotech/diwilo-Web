// Panel Diwilo · pestaña «credenciales» (solo titulares): credenciales OAuth de la plataforma y «Iniciar con Google» por app.
// API: GET /admin/api/credenciales · PUT /admin/api/credenciales/<google|facebook> · PUT /admin/api/credenciales/apps/<app> (worker/src/ingreso.js)
Admin.tab('credenciales', (A) => {
  const { $, esc, toast, api, copy, fmtDate } = A;
  const AYUDA = {
    google: 'Google Cloud → APIs y servicios → Credenciales → tu «ID de cliente de OAuth» (tipo Aplicación web) → Descargar JSON. Pega el JSON o el ID y la clave secreta.',
    facebook: 'Meta for Developers → tu app → Configuración → Básica: identificador de la app y clave secreta. (El ingreso con Facebook se activa en una próxima versión.)',
  };
  let d = null;
  const caja = (t) => `<div class="font-monospace small text-break p-2 rounded-3 d-flex gap-2 align-items-center" style="background:rgba(var(--bs-body-color-rgb),.06)"><span class="flex-grow-1">${esc(t)}</span><button class="btn btn-sm btn-link p-0" data-cp="${esc(t)}" title="Copiar"><i class="bi bi-clipboard"></i></button></div>`;
  function pintar() {
    $('#credProv').innerHTML = d.proveedores.map((p) => `<div class="dw-card">
      <div class="d-flex align-items-center gap-2 mb-2"><i class="bi bi-${p.proveedor} fs-4"></i><h2 class="mb-0">${esc(p.nombre)}</h2>
        <span class="badge ms-auto ${p.configurado ? 'text-bg-success' : 'text-bg-secondary'}">${p.configurado ? 'Configurado' : 'Sin configurar'}</span></div>
      ${p.configurado ? `<div class="small mb-2"><i class="bi bi-check-circle text-success me-1"></i><span class="font-monospace">${esc(p.client_id)}</span>${p.updated_at ? ` · ${fmtDate(p.updated_at)}` : ''}</div>` : ''}
      <p class="small text-body-secondary">${esc(AYUDA[p.proveedor] || '')}</p>
      ${p.proveedor === 'google' ? `<div class="small fw-semibold mb-1">URLs de redirección autorizadas (agrégalas las dos en Google Cloud)</div>${caja(d.redirect)}<div class="mt-1">${caja(d.redirect_admin)}</div>
        <div class="small text-body-secondary mt-1 mb-2">La primera es para entrar a las apps y para que los negocios vinculen Gmail; la segunda, para Mensajes de este panel.</div>` : ''}
      <form data-cred="${p.proveedor}" class="d-grid gap-2">
        ${p.proveedor === 'google' ? '<input class="form-control form-control-sm" type="file" name="archivo" accept=".json,application/json"><textarea class="form-control form-control-sm font-monospace" name="json" rows="2" placeholder=\'o pega el JSON: {"web":{"client_id":"…","client_secret":"…"}}\'></textarea><div class="small text-body-secondary text-center">— o —</div>' : ''}
        <input class="form-control form-control-sm" name="client_id" placeholder="${p.proveedor === 'google' ? 'ID de cliente (…apps.googleusercontent.com)' : 'Identificador de la app'}" autocomplete="off">
        <input class="form-control form-control-sm" name="client_secret" type="password" placeholder="Clave secreta" autocomplete="new-password">
        <button class="btn btn-sm btn-primary">${p.configurado ? 'Reemplazar' : 'Guardar'}</button></form></div>`).join('');
    $('#credApps').innerHTML = d.apps.map((a) => `<tr><td><b>${esc(a.nombre)}</b>${a.conectada ? '' : ' <span class="badge text-bg-warning">sin conexión</span>'}</td>
      <td class="small">${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.url.replace('https://', ''))}</a>` : '—'}</td>
      <td class="text-center"><div class="form-check form-switch d-inline-block m-0"><input class="form-check-input" type="checkbox" data-app="${a.app}" data-prov="google" ${a.google ? 'checked' : ''}></div></td>
      <td class="text-center"><div class="form-check form-switch d-inline-block m-0" title="Próximamente"><input class="form-check-input" type="checkbox" disabled></div></td>
      <td>${caja(a.entrada)}</td></tr>`).join('');
  }
  async function cargar() { d = await api('credenciales'); pintar(); }
  $('#credProv').addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-cred]'); if (!f) return; e.preventDefault();
    let body;
    const archivo = f.archivo?.files?.[0];
    if (archivo) body = { json: await archivo.text() };
    else if (f.json && f.json.value.trim()) body = { json: f.json.value.trim() };
    else body = { client_id: f.client_id.value.trim(), client_secret: f.client_secret.value.trim() };
    try {
      const r = await api(`credenciales/${f.dataset.cred}`, { method: 'PUT', body });
      toast(r.cuentas_conservadas === false ? 'Guardado. Era otro cliente: los negocios deben volver a vincular sus cuentas de Google en Mensajes.' : 'Credenciales guardadas');
      cargar();
    } catch (x) { toast(x.message, false); }
  });
  document.addEventListener('click', (e) => { const b = e.target.closest('#credProv [data-cp], #credApps [data-cp]'); if (b) copy(b.dataset.cp); });
  $('#credApps').addEventListener('change', async (e) => {
    const i = e.target.closest('[data-app]'); if (!i) return;
    try { await api(`credenciales/apps/${i.dataset.app}`, { method: 'PUT', body: { [i.dataset.prov]: i.checked } }); toast(i.checked ? 'Ingreso con Google activo' : 'Ingreso con Google apagado'); } catch (x) { i.checked = !i.checked; toast(x.message, false); }
  });
  return { show: cargar };
});
