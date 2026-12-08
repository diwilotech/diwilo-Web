// Panel Diwilo · pestaña «negocios». La carga admin/core.js la primera vez que se abre.
Admin.tab('negocios', (A) => {
  const { $, $$, esc, ORIGIN, fmtN, fmtDate, ago, flag, toast, api, qrSvg, copy, formData, barChart, rank, setBadge, ask, sure } = A;

  /* ---------- NEGOCIOS (las apps de Diwilo) ---------- */
  const ROLE = { owner: 'Dueño', admin: 'Administrador', staff: 'Personal' };
  const USTATUS = { active: 'Activo', invited: 'Invitación pendiente', inactive: 'Inactivo' };
  const fmtCOP = (n) => '$' + fmtN(n);
  const fmtDay = (iso) => iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  let plat = null, bizApp = 'pedidos', newApp = 'pedidos', allBiz = [], biz = [], bizToday = '', bizSel = null;
  let lastMonthIncome = 0;
  let acc = {}; // por app: { pending: [negocios creados sin correo, esperando que los reclamen], demo: { business_id, url, visits } }
  const ARCHIVE_DAYS = 20;
  let showArchived = false;

  // Qué puede hacer cada rol (permisos). Residentes tiene el detalle; las demás apps usan el general.
  const PERMS = {
    residentes: {
      owner: 'Todo: configuración, equipo, cobros y cartera, propiedades, unidades y borrar registros. Es el titular de la cuenta.',
      admin: 'Igual que el dueño (configuración, equipo, cobros, borrar), sin ser el titular de la cuenta.',
      staff: 'Operación diaria: unidades, pagos, solicitudes, PQRS, reservas, mascotas y comunicados. No configura, no maneja el equipo, no genera ni anula cobros y no borra.',
    },
    _: {
      owner: 'Todo, incluida la configuración y el equipo. Es el titular de la cuenta.',
      admin: 'Administra el negocio y el equipo, sin ser el titular.',
      staff: 'Uso diario de la app, sin configuración ni manejo del equipo.',
    },
  };
  const permText = (role) => (PERMS[bizApp] || PERMS._)[role] || PERMS._[role] || '';
  const ICON = { owner: 'bi-award', admin: 'bi-shield-check', staff: 'bi-person' };

  // Editor de bloqueo: fecha hasta la que la app funciona (inclusive) o "No bloquear".
  function lockHtml(b) {
    const free = !b.paid_until;
    return `<form class="lock" data-lock="${esc(b.id)}">
      <label class="nolock"><input type="checkbox" name="nolock" ${free ? 'checked' : ''}> No bloquear (sin fecha límite, no se cobra)</label>
      <label class="dw-field">Activa hasta (incluido)<input class="form-control" type="date" name="paid_until" value="${esc(b.paid_until || '')}" ${free ? 'disabled' : ''}></label>
      <div class="chips">
        <button class="btn btn-sm btn-outline-secondary" type="button" data-add="1">+1 mes</button><button class="btn btn-sm btn-outline-secondary" type="button" data-add="3">+3 meses</button>
        <button class="btn btn-sm btn-outline-secondary" type="button" data-add="12">+1 año</button><button class="btn btn-sm btn-outline-danger" type="button" data-lockNow>Bloquear ya</button>
      </div>
      <p class="when" data-when></p>
      <div class="dw-row"><button class="btn btn-primary btn-sm" type="submit"><i class="bi bi-check-lg"></i>Guardar bloqueo</button><span class="text-danger small" data-err></span></div>
    </form>`;
  }
  function addMonthsIso(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const f = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate();
    f.setUTCDate(Math.min(d, last));
    return f.toISOString().slice(0, 10);
  }
  const nextDay = (iso) => new Date(Date.parse(iso + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
  function lockWhen(f) {
    const free = f.elements.nolock.checked, d = f.elements.paid_until.value;
    f.elements.paid_until.disabled = free;
    $('[data-when]', f).innerHTML = free ? 'La app <b>no se bloquea</b>.'
      : !d ? 'Elige una fecha o marca “No bloquear”.'
      : d < bizToday ? `<b>Bloqueada</b> desde el ${fmtDay(nextDay(d))}: está en solo lectura.`
      : `Funciona normal hasta el <b>${fmtDay(d)}</b> y se bloquea (solo lectura) el <b>${fmtDay(nextDay(d))}</b>.`;
  }
  function wireLock(root) {
    $$('form[data-lock]', root).forEach((f) => {
      lockWhen(f);
      f.addEventListener('input', () => lockWhen(f));
      f.addEventListener('click', (e) => {
        const add = e.target.closest('[data-add]');
        if (add) {
          const cur = f.elements.paid_until.value;
          f.elements.nolock.checked = false;
          f.elements.paid_until.value = addMonthsIso(cur && cur >= bizToday ? cur : bizToday, +add.dataset.add);
          lockWhen(f);
        }
        if (e.target.closest('[data-locknow]')) {
          f.elements.nolock.checked = false;
          f.elements.paid_until.value = new Date(Date.parse(bizToday + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
          lockWhen(f);
        }
      });
      f.addEventListener('submit', async (e) => {
        e.preventDefault(); e.stopPropagation();
        const err = $('[data-err]', f); err.textContent = '';
        const value = f.elements.nolock.checked ? null : f.elements.paid_until.value;
        if (!f.elements.nolock.checked && !value) { err.textContent = 'Elige una fecha o marca “No bloquear”.'; return; }
        const b = biz.find((x) => x.id === f.dataset.lock);
        if (value && value < bizToday && (await ask({ title: 'Bloquear la app', text: `${b.name} quedará en solo lectura desde ya.`, ok: 'Bloquear', danger: true })) === null) return;
        try {
          await api(bizPath(b.id), { method: 'PATCH', body: { paid_until: value } });
          toast(value ? `Activa hasta ${fmtDay(value)}` : 'Sin bloqueo');
          loadBiz();
        } catch (x) { err.textContent = x.message; }
      });
    });
  }

  // Lista compacta de usuarios (los permisos van en el tooltip del rol). Desde Diwilo solo se maneja al dueño.
  function usersHtml(b) {
    if (!b.users.length) return '<p class="text-body-secondary" style="margin:0">Sin usuarios.</p>';
    return `<div>${b.users.map((u) => {
      const nm = u.name || u.email.split('@')[0];
      return `<div class="urow2"><span class="avatar" aria-hidden="true">${esc(nm.charAt(0).toUpperCase())}</span>
        <div class="ubody"><b style="font-weight:500;color:var(--hi)">${esc(nm)}</b>${u.role === 'owner' ? `<button class="icon-btn" type="button" data-uemail="${esc(u.id)}" data-biz-id="${esc(b.id)}" title="Cambiar correo del dueño" aria-label="Cambiar el correo de ${esc(u.email)}"><i class="bi bi-pencil"></i></button>` : ''}
          <div class="text-body-secondary" style="font-size:12px;overflow:hidden;text-overflow:ellipsis">${esc(u.email)}</div>
          <div class="dw-row" style="gap:6px;margin-top:4px"><span class="rolechip" title="${esc(permText(u.role))}"><i class="bi ${ICON[u.role] || 'bi-person'}"></i>${ROLE[u.role] || esc(u.role)}</span><span class="st ${u.status === 'active' ? 'ok' : u.status === 'invited' ? 'soon' : 'free'}">${USTATUS[u.status] || esc(u.status)}</span></div></div>
        ${u.role === 'owner' ? iconLink(u, 'data-xlink') : `<button class="btn btn-sm btn-outline-secondary" data-mkowner="${esc(u.id)}" data-biz-id="${esc(b.id)}" title="Hacer dueño: le pasa la propiedad del negocio" aria-label="Hacer dueño a ${esc(nm)}"><i class="bi bi-award"></i></button>`}</div>`;
    }).join('')}</div>
      <p class="text-body-secondary" style="margin:0;font-size:12px">El equipo (administradores y personal) lo crea el dueño o un administrador dentro de la app.</p>`;
  }
  const iconLink = (u, attr) => u.status === 'active'
    ? `<button class="btn btn-sm btn-outline-secondary" ${attr}="${esc(u.id)}" title="Restablecer contraseña: genera un link para que elija una nueva" aria-label="Restablecer contraseña de ${esc(u.email)}"><i class="bi bi-key"></i></button>`
    : `<button class="btn btn-sm btn-outline-secondary" ${attr}="${esc(u.id)}" title="Link de registro: para que cree su contraseña" aria-label="Link de registro de ${esc(u.email)}"><i class="bi bi-envelope"></i></button>`;

  function subState(b, today = bizToday) {
    if (!b.paid_until) return { k: 'free', t: 'Sin límite' };
    if (b.read_only || b.paid_until < today) return { k: 'bad', t: 'Solo lectura' };
    const left = daysBetween(today, b.paid_until);
    return left <= 7 ? { k: 'soon', t: left === 0 ? 'Vence hoy' : `Vence en ${left} d` } : { k: 'ok', t: 'Al día' };
  }
  const appCfg = () => plat.apps.find((a) => a.key === bizApp);
  const bizPath = (id, rest = '') => `platform/${bizApp}/businesses/${encodeURIComponent(id)}${rest}`;

  // kind: 'registro' (aún no tiene contraseña) | 'reset' (restablecer) | 'ingreso' (dirección para entrar)
  const LINK_TEXT = {
    registro: ['Link de registro', 'Al abrirlo crea su contraseña y entra. Sirve una sola vez.', 'Te invito a la app. Crea tu contraseña aquí:'],
    reset: ['Link para restablecer contraseña', 'Al abrirlo elige una contraseña nueva. Sirve una sola vez; su contraseña actual sigue funcionando hasta que lo use.', 'Restablece tu contraseña aquí:'],
    reclamar: ['Link para activar el negocio', 'Compártelo con la persona: al abrirlo escribe su nombre y correo, queda como dueño y crea su contraseña. Sirve una sola vez.', 'Activa tu negocio en Diwilo aquí:'],
    demo: ['Link del demo', 'Entra al demo sin contraseña. Se puede compartir y abrir las veces que quieras; si pides un link nuevo, el anterior deja de servir.', 'Prueba la app aquí:'],
    ingreso: ['Link de ingreso', 'Dirección para entrar con correo y contraseña; después de entrar lleva a cada quien a su negocio. Se puede compartir las veces que quieras.', 'Entra a la app aquí:'],
  };
  function inviteHtml(url, who, kind = 'registro') {
    if (!url) return '';
    const [title, hint, wa] = LINK_TEXT[kind];
    return `<div class="newkey"><p style="margin:0 0 6px"><b style="color:var(--hi);font-weight:500">${title}</b>${who ? ` para ${esc(who)}` : ''}. ${hint}</p>
      <code class="font-monospace small" style="font-size:12px;color:var(--hi)">${esc(url)}</code>
      <div class="dw-row" style="margin-top:8px"><button class="btn btn-sm btn-outline-secondary" type="button" data-copy="${esc(url)}"><i class="bi bi-clipboard"></i>Copiar</button>
      <a class="btn btn-sm btn-outline-secondary" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(wa + ' ' + url)}"><i class="bi bi-whatsapp"></i>WhatsApp</a></div></div>`;
  }
  const linkKind = (u) => (u.status === 'active' ? 'reset' : 'registro');
  const linkBtn = (u, attr) => u.status === 'active'
    ? `<button class="btn btn-sm btn-outline-secondary" ${attr}="${esc(u.id)}" title="Genera un link para que elija una contraseña nueva"><i class="bi bi-key"></i>Restablecer contraseña</button>`
    : `<button class="btn btn-sm btn-outline-secondary" ${attr}="${esc(u.id)}" title="Genera el link para que cree su contraseña"><i class="bi bi-envelope"></i>Link de registro</button>`;
  // Dirección general de ingreso de la app (sin token ni negocio): la persona entra con su correo y
  // contraseña y la app la lleva a su negocio (o le deja elegir si tiene varios).
  function loginUrl(b) {
    const base = appCfg().url;
    if (!base) return null;
    // Academia atiende cada negocio en su propia dirección: /<slug>
    return bizApp === 'academia' && b?.slug ? `${base}/${b.slug}` : `${base}/`;
  }
  // Genera (en la app) un link nuevo para crear o restablecer la contraseña de u.
  async function issueLink(b, u, box) {
    const r = await api(bizPath(b.id, '/users'), { method: 'POST', body: { email: u.email, role: u.role } });
    const el = $(box); el.hidden = false; el.innerHTML = inviteHtml(r.invite_url, u.email, linkKind(u));
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function showInvite(url, who, kind) { const el = $('#inviteBox'); el.hidden = !url; el.innerHTML = inviteHtml(url, who, kind); }

  async function loadPlatform() {
    plat = await api('platform');
  }
  const APP_ICON = { pedidos: 'bi-bag', nutricion: 'bi-heart-pulse', citas: 'bi-calendar-check', residentes: 'bi-building', academia: 'bi-mortarboard', pmopmi: 'bi-kanban', rotaract: 'bi-gear-wide-connected' };
  // `biz` son los negocios de la app abierta en la ficha; `allBiz` es la lista de todas las líneas.
  const useApp = (key) => { bizApp = key; biz = allBiz.filter((b) => b._app === key); };
  // Ficha del negocio en un panel a la derecha (offcanvas de Bootstrap).
  const drawerEl = $('#bizDrawer'); document.body.appendChild(drawerEl);
  // En pantalla grande va como la barra izquierda: debajo de la barra superior, sin fondo oscuro, y el centro se achica (body.dw-ficha).
  const ancho = matchMedia('(min-width: 992px)').matches;
  const drawer = () => window.bootstrap.Offcanvas.getOrCreateInstance(drawerEl, { backdrop: !ancho, scroll: ancho });
  const openDrawer = () => { if (!drawerEl.classList.contains('show')) drawer().show(); };
  const closeDrawer = () => { if (drawerEl.classList.contains('show')) drawer().hide(); };
  drawerEl.addEventListener('show.bs.offcanvas', () => document.body.classList.add('dw-ficha'));
  drawerEl.addEventListener('hidden.bs.offcanvas', () => { document.body.classList.remove('dw-ficha'); bizSel = null; $$('#bizBody [data-biz]').forEach((x) => x.classList.remove('sel')); });
  function switchApp(key) {
    if (key === bizApp) return;
    if (bizSel) { bizSel = null; closeDrawer(); }
    useApp(key);
  }
  function openBiz(app, id, tab) {
    useApp(app); bizSel = id; if (tab) bizTab = tab;
    $$('#bizBody [data-biz]').forEach((x) => x.classList.toggle('sel', x.dataset.biz === id && x.dataset.bapp === app));
    renderDetail();
  }

  // Módulos de cada línea: catálogo y los activos de cada negocio (para las tarjetas). undefined = cargando, null = no se pudo.
  let mods = {};
  async function loadModsLineas() {
    const res = await Promise.all(plat.apps.filter((a) => a.connected).map((a) => api(`modulos/${a.key}?activos=1`)
      .then((d) => [a.key, { soporta: d.soporta, catalogo: (d.catalogo || []).filter((m) => m.en_app), activos: d.activos || {} }]).catch(() => [a.key, null])));
    mods = Object.fromEntries(res); redraw();
  }

  async function loadBiz() {
    $('#bizErr').textContent = '';
    const res = await Promise.all(plat.apps.filter((a) => a.connected).map(async (a) => { try { return { a, d: await api(`platform/${a.key}/businesses`) }; } catch (e) { return { a, e }; } }));
    allBiz = []; lastMonthIncome = 0; acc = {};
    const errs = [];
    for (const { a, d, e } of res) {
      if (d) { acc[a.key] = { pending: d.pending || [], demo: d.demo || null }; d.businesses.forEach((b) => allBiz.push({ ...b, _app: a.key })); bizToday = d.today; lastMonthIncome += d.month_income || 0; }
      else if (e.message === 'sesión') return;
      else errs.push(`${a.name}: ${e.message}`);
    }
    $('#bizErr').textContent = errs.join(' · ');
    useApp(bizApp); renderBiz(); loadArchived(); loadModsLineas();
  }

  // Vista: resumen por líneas (linea = null) → negocios de una línea → ficha a la derecha. La búsqueda cruza todas las líneas.
  let bizFilter = 'todos', bizQ = '', linea = null;
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const lineas = () => plat.apps.filter((a) => a.connected);
  const cuenta = (list) => { const c = { ok: 0, free: 0, soon: 0, bad: 0 }; list.forEach((b) => c[subState(b).k]++); return c; };
  const appIc = (k) => APP_ICON[k] || 'bi-app';

  function renderHome() {
    const solo = allBiz.filter((b) => subState(b).k === 'bad');
    const pronto = allBiz.filter((b) => { const k = subState(b).k; return k === 'soon' || (k === 'ok' && daysBetween(bizToday, b.paid_until) <= 30); })
      .sort((a, b) => a.paid_until.localeCompare(b.paid_until)).slice(0, 6);
    const ver = (b, extra = '') => `<button type="button" class="btn btn-link btn-sm p-0 align-baseline" data-ver="${esc(b.id)}" data-vapp="${esc(b._app)}">${esc(b.etiqueta || b.name)}</button>${extra}`;
    $('#bizAlert').innerHTML = (solo.length ? `<div class="alert alert-warning py-2 d-flex gap-2 align-items-baseline"><i class="bi bi-lock"></i><span>En solo lectura: ${solo.slice(0, 5).map((b) => ver(b)).join(', ')}${solo.length > 5 ? '…' : ''}</span></div>` : '')
      + (pronto.length ? `<div class="alert alert-info py-2 d-flex gap-2 align-items-baseline"><i class="bi bi-hourglass-split"></i><span>Vencen en 30 días: ${pronto.map((b) => ver(b, ` (${fmtDay(b.paid_until)})`)).join(', ')}</span></div>` : '');
    $('#bizLineas').innerHTML = lineas().map((a) => {
      const list = allBiz.filter((b) => b._app === a.key), c = cuenta(list), m = mods[a.key];
      const seg = (k) => (c[k] ? `<span class="${k}" style="flex:${c[k]}"></span>` : '');
      const pend = acc[a.key]?.pending.length || 0;
      const pie = list.length || pend ? [pend ? `<span class="text-info">${pend} por activar</span>` : '', c.ok + c.free ? `${c.ok + c.free} al día` : '', c.soon ? `<span class="text-warning">${c.soon} por vencer</span>` : '', c.bad ? `<span class="text-danger">${c.bad} solo lectura</span>` : ''].filter(Boolean).join(' · ') : 'Sin negocios todavía';
      return `<button type="button" class="dw-card linea" data-linea="${esc(a.key)}" aria-label="Ver los negocios de ${esc(a.name)}">
        <span class="linea-top"><span class="linea-ic"><i class="bi ${appIc(a.key)}"></i></span>
          <span class="linea-n"><b>${esc(a.name)}</b><span>${fmtN(list.length)} ${list.length === 1 ? 'negocio' : 'negocios'}${m?.catalogo?.length ? ` · ${m.catalogo.length} módulos` : ''}${acc[a.key]?.demo ? ' · <i class="bi bi-play-circle"></i> demo' : ''}</span></span><i class="bi bi-chevron-right"></i></span>
        <span class="linea-bar">${seg('ok')}${seg('free')}${seg('soon')}${seg('bad')}</span>
        <span class="linea-pie">${pie}</span></button>`;
    }).join('') || '<div class="dw-empty" style="grid-column:1/-1">No hay apps conectadas.</div>';
  }

  function modsHtml(b) {
    const m = mods[b._app];
    if (m === undefined) return '<div class="bizmods text-body-secondary small">Cargando módulos…</div>';
    if (!m) return '';
    if (m.soporta === false || !m.catalogo.length) return '<div class="bizmods text-body-secondary small"><i class="bi bi-check-all"></i> Todo activo (esta app no separa módulos)</div>';
    if (!(b.id in m.activos)) return '<div class="bizmods text-body-secondary small"><i class="bi bi-arrow-repeat"></i> Módulos sin sincronizar: ábrelo para sincronizar</div>';
    const on = new Set(m.activos[b.id]);
    const act = m.catalogo.filter((x) => on.has(x.modulo)), off = m.catalogo.filter((x) => !on.has(x.modulo));
    const chip = (x, y) => `<span class="mchip ${y ? 'on' : ''}"><i class="bi ${y ? 'bi-check-circle-fill' : 'bi-circle'}"></i>${esc(x.nombre)}</span>`;
    return `<div class="bizmods"><div class="small text-body-secondary">Módulos · <b>${act.length}</b> de ${m.catalogo.length} activos</div>
      <div class="mchips">${act.map((x) => chip(x, 1)).join('')}${off.slice(0, 8).map((x) => chip(x, 0)).join('')}${off.length > 8 ? `<span class="mchip">+${off.length - 8} más</span>` : ''}</div></div>`;
  }
  function cardHtml(b, conApp) {
    const s = subState(b), owner = b.users.find((u) => u.role === 'owner');
    const an = plat.apps.find((a) => a.key === b._app)?.name || b._app;
    return `<div class="dw-card bizcard ${b.id === bizSel && b._app === bizApp ? 'sel' : ''}" data-biz="${esc(b.id)}" data-bapp="${esc(b._app)}" tabindex="0" role="button" aria-label="Abrir ${esc(b.name)}">
      <div class="dw-row" style="justify-content:space-between;flex-wrap:nowrap;gap:8px;align-items:flex-start">
        <div style="min-width:0">${conApp ? `<span class="text-body-secondary" style="font-size:12px"><i class="bi ${appIc(b._app)}"></i> ${esc(an)}</span>` : ''}
          <div><b style="font-weight:500;color:var(--hi);font-size:15px">${esc(b.etiqueta || b.name)}</b>${acc[b._app]?.demo?.business_id === b.id ? ' <span class="badge text-bg-info fw-normal">Demo</span>' : ''}</div>
          <div class="text-body-secondary" style="font-size:13px;overflow:hidden;text-overflow:ellipsis">${owner ? esc(owner.email) : '—'}</div></div>
        <span class="st ${s.k}" style="flex:none">${s.t}</span></div>
      ${modsHtml(b)}
      <div class="dw-row" style="justify-content:space-between;flex-wrap:nowrap">
        <span class="estado-fecha" style="margin:0">${b.paid_until ? `${s.k === 'bad' ? 'Venció' : 'Termina'} ${fmtDay(b.paid_until)}` : 'No se bloquea'}</span>
        ${owner ? `<div class="dw-row" style="gap:6px;flex-wrap:nowrap"><button class="btn btn-sm btn-primary" data-sso="${esc(b.id)}" title="Entrar como dueño" aria-label="Entrar como dueño de ${esc(b.name)}"><i class="bi bi-box-arrow-in-right"></i></button>${iconLink(owner, 'data-olink')}</div>` : ''}</div></div>`;
  }

  // Negocio creado sin correo: espera que alguien lo active con su link (se crea en la app al reclamarlo).
  function pendHtml(p, appKey, conApp) {
    const an = plat.apps.find((a) => a.key === appKey)?.name || appKey;
    return `<div class="dw-card bizcard" style="border-style:dashed">
      <div class="dw-row" style="justify-content:space-between;flex-wrap:nowrap;gap:8px;align-items:flex-start">
        <div style="min-width:0">${conApp ? `<span class="text-body-secondary" style="font-size:12px"><i class="bi ${appIc(appKey)}"></i> ${esc(an)}</span>` : ''}
          <div><b style="font-weight:500;color:var(--hi);font-size:15px">${esc(p.name)}</b></div>
          <div class="text-body-secondary" style="font-size:13px">Sin dueño todavía · creado ${fmtDate(p.created_at)}</div></div>
        <span class="st soon" style="flex:none">Por activar</span></div>
      <p class="text-body-secondary small" style="margin:8px 0">Comparte el link: quien lo abra pone su correo, queda como dueño y el negocio se crea en la app.</p>
      <div class="dw-row" style="gap:6px"><button class="btn btn-sm btn-primary" type="button" data-pshare="${esc(p.share_url)}" data-pname="${esc(p.name)}"><i class="bi bi-share"></i>Compartir link</button>
        <button class="btn btn-sm btn-outline-danger" type="button" data-pdel="${esc(p.token)}" data-papp="${esc(appKey)}" title="Borrar" aria-label="Borrar ${esc(p.name)}"><i class="bi bi-trash"></i></button></div></div>`;
  }
  // Demo de la línea: un negocio de muestra con un link fijo que entra sin contraseña.
  function demoHtml(app) {
    const d = acc[app.key]?.demo, list = allBiz.filter((b) => b._app === app.key);
    const b = d && list.find((x) => x.id === d.business_id);
    const opts = list.map((x) => `<option value="${esc(x.id)}" ${d?.business_id === x.id ? 'selected' : ''}>${esc(x.etiqueta || x.name)}</option>`).join('');
    return `<div class="dw-card"><div class="dw-row" style="justify-content:space-between;align-items:flex-start">
      <div style="min-width:0"><h3 style="margin:0"><i class="bi bi-play-circle"></i> Demo de ${esc(app.name)}</h3>
        <p class="text-body-secondary small" style="margin:4px 0 0">${d ? `Negocio: <b>${esc(b ? b.etiqueta || b.name : d.business_id)}</b> · ${fmtN(d.visits)} ${d.visits === 1 ? 'ingreso' : 'ingresos'}${d.last_visit ? ` · último ${ago(d.last_visit)}` : ''}. El link entra como dueño del demo, sin contraseña, las veces que quieran.`
          : 'Toda línea tiene su demo y se crea sola. Si no apareció (la app no respondió), créalo aquí.'}</p></div>
      <div class="dw-row" style="gap:6px">${d ? `<button class="btn btn-sm btn-primary" type="button" data-pshare="${esc(d.url)}" data-pname="" data-kind="demo"><i class="bi bi-share"></i>Compartir link</button>
        <a class="btn btn-sm btn-outline-secondary" href="${esc(d.url)}" target="_blank" rel="noopener" title="Abrir el demo"><i class="bi bi-box-arrow-up-right"></i></a>
        <div class="dropdown"><button class="btn btn-sm btn-outline-secondary" data-bs-toggle="dropdown" aria-label="Opciones del demo"><i class="bi bi-three-dots"></i></button><ul class="dropdown-menu dropdown-menu-end">
          <li><button class="dropdown-item" type="button" data-dlink><i class="bi bi-arrow-repeat me-2"></i>Link nuevo (el anterior deja de servir)</button></li></ul></div>`
        : `<button class="btn btn-sm btn-primary" type="button" data-dcrear><i class="bi bi-plus-lg"></i>Crear demo</button>`}</div></div>
      ${list.length ? `<details style="margin-top:8px"><summary class="small">${d ? 'Usar otro negocio como demo' : 'Usar un negocio que ya existe'}</summary>
        <div class="dw-row" style="margin-top:8px;flex-wrap:nowrap"><select class="form-select form-select-sm" data-dsel>${d ? '' : '<option value="">Elige…</option>'}${opts}</select><button class="btn btn-sm btn-outline-secondary" type="button" data-dset>Usar</button></div></details>` : ''}</div>`;
  }
  $('#bizBody').addEventListener('click', async (e) => {
    const sh = e.target.closest('[data-pshare]');
    if (sh) { e.stopImmediatePropagation(); showInvite(sh.dataset.pshare, sh.dataset.pname, sh.dataset.kind || 'reclamar'); $('#inviteBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    const del = e.target.closest('[data-pdel]'); if (!del) return;
    e.stopImmediatePropagation();
    if (!(await sure('¿Borrar este negocio por activar? Su link deja de servir.', 'Borrar', true))) return;
    try { await api(`platform/${del.dataset.papp}/pending/${encodeURIComponent(del.dataset.pdel)}`, { method: 'DELETE' }); toast('Borrado'); loadBiz(); } catch (x) { toast(x.message); }
  }, true);
  $('#bizDemo').addEventListener('click', async (e) => {
    const key = linea; if (!key) return;
    const sh = e.target.closest('[data-pshare]');
    if (sh) { showInvite(sh.dataset.pshare, '', 'demo'); $('#inviteBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    const run = async (btn, req, msg) => { btn.disabled = true; try { const r = await req(); toast(msg); if (r?.url) showInvite(r.url, '', 'demo'); await loadBiz(); } catch (x) { toast(x.message); btn.disabled = false; } };
    let b;
    if ((b = e.target.closest('[data-dcrear]'))) {
      const an = plat.apps.find((a) => a.key === key).name;
      if (!(await sure(`¿Crear el negocio «Demo ${an}»? No se bloquea, tiene todos los módulos y queda con un link para entrar sin contraseña.`, 'Crear demo', false))) return;
      run(b, () => api(`platform/${key}/demo/crear`, { method: 'POST' }), 'Demo creado');
    } else if ((b = e.target.closest('[data-dlink]'))) {
      if (!(await sure('¿Crear un link nuevo? El link anterior deja de servir.', 'Link nuevo', true))) return;
      run(b, () => api(`platform/${key}/demo/link`, { method: 'POST' }), 'Link nuevo listo');
    } else if ((b = e.target.closest('[data-dset]'))) {
      const id = $('[data-dsel]', $('#bizDemo')).value; if (!id) return;
      run(b, () => api(`platform/${key}/demo`, { method: 'PUT', body: { business_id: id } }), 'Demo listo');
    }
  });

  function renderBiz(keepDetail = false) {
    const q = norm(bizQ.trim()), enLista = !!linea || !!q;
    const app = linea ? plat.apps.find((a) => a.key === linea) : null;
    $('#bizHome').hidden = enLista; $('#bizList').hidden = !enLista; $('#bizStatus').hidden = !enLista;
    $('#bizSearch').placeholder = app ? `Buscar en ${app.name}` : 'Buscar en todos los negocios';
    if (!enLista) {
      const c = cuenta(allBiz);
      $('#bizCrumb').innerHTML = `<span class="text-body-secondary small">${fmtN(allBiz.length)} negocios · ${fmtN(c.ok + c.free)} al día · ${fmtN(c.soon)} por vencer · ${fmtN(c.bad)} solo lectura · Cobrado este mes <b>${fmtCOP(lastMonthIncome)}</b></span>`;
      renderHome();
    } else {
      const inApp = allBiz.filter((b) => !app || b._app === app.key);
      const rows = inApp.filter((b) => (bizFilter === 'todos' || subState(b).k === bizFilter)
        && (!q || norm([b.name, b.etiqueta || '', b.slug, ...b.users.map((u) => u.email + ' ' + (u.name || ''))].join(' ')).includes(q)));
      $('#bizCrumb').innerHTML = `<button class="btn btn-sm btn-outline-secondary" type="button" data-back title="Volver a las líneas" aria-label="Volver a las líneas"><i class="bi bi-arrow-left"></i></button>
        <h2 style="margin:0;font-size:18px" class="text-truncate">${app ? `<i class="bi ${appIc(app.key)}"></i> ${esc(app.name)}` : 'Resultados'} <span class="text-body-secondary fw-normal" style="font-size:13px">· ${fmtN(rows.length)}${rows.length !== inApp.length ? ` de ${fmtN(inApp.length)}` : ''}</span></h2>`;
      const pend = (app ? acc[app.key]?.pending || [] : Object.entries(acc).flatMap(([k, v]) => v.pending.map((p) => ({ ...p, _app: k }))))
        .filter((p) => bizFilter === 'todos' && (!q || norm(p.name).includes(q)));
      $('#bizBody').innerHTML = pend.map((p) => pendHtml(p, app ? app.key : p._app, !app)).join('') + (rows.length ? rows.map((b) => cardHtml(b, !app)).join('')
        : pend.length ? '' : `<div class="dw-empty" style="grid-column:1/-1">${inApp.length ? 'Ningún negocio coincide con el filtro.' : 'Aún no hay negocios aquí. Crea el primero con «Nuevo negocio».'}</div>`);
      $('#bizDemo').innerHTML = app && !q ? demoHtml(app) : '';
    }
    if (bizSel && biz.some((b) => b.id === bizSel)) { if (!keepDetail) renderDetail(); } else if (bizSel) { bizSel = null; closeDrawer(); }
  }
  const redraw = () => renderBiz(true);
  const irLinea = (k) => { linea = k; bizFilter = 'todos'; $('#bizStatus').value = 'todos'; if (!k) { bizQ = ''; $('#bizSearch').value = ''; } redraw(); window.scrollTo({ top: 0 }); };
  $('#bizLineas').addEventListener('click', (e) => { const b = e.target.closest('[data-linea]'); if (b) irLinea(b.dataset.linea); });
  $('#bizCrumb').addEventListener('click', (e) => { if (e.target.closest('[data-back]')) irLinea(null); });
  $('#bizAlert').addEventListener('click', (e) => { const b = e.target.closest('[data-ver]'); if (b) openBiz(b.dataset.vapp, b.dataset.ver, 'plan'); });
  $('#bizStatus').addEventListener('change', (e) => { bizFilter = e.target.value; redraw(); });
  $('#bizSearch').addEventListener('input', (e) => { bizQ = e.target.value; redraw(); });

  /* ---------- Módulos del negocio (plan + excepciones; la API está en worker/src/modulos.js) ---------- */
  const ORIGEN = { plan: ['ok', 'Del plan'], agregado: ['soon', 'Agregado'], quitado: ['bad', 'Quitado'], fuera: ['free', 'No incluido'] };
  const MST = { ok: ['ok', 'Sincronizado'], pendiente: ['soon', 'Pendiente'], error: ['bad', 'Error al enviar'], sin_soporte: ['free', 'App sin módulos'] };
  // Cobro extra: aparece cuando hay módulos activados fuera del plan (o ya hay un cobro). Cambia el precio del negocio desde la fecha.
  function extraHtml(d) {
    const ag = d.modulos.filter((m) => m.activo && m.origen === 'agregado'), x = d.extra || { precio: 0 };
    if (!ag.length && !x.precio) return '';
    const base = d.plan?.precio || 0;
    return `<form class="sub" data-mextra style="margin-top:12px">
      <h3 style="margin:0 0 4px"><i class="bi bi-cash-coin"></i> Cobro extra por módulos</h3>
      <p class="text-body-secondary" style="font-size:12px;margin:0 0 8px">${ag.length ? `Activados aparte: <b>${ag.map((m) => esc(m.nombre)).join(', ')}</b>.` : 'Sin módulos activados aparte.'} Plan ${esc(d.plan?.nombre || '')}: ${fmtCOP(base)}/mes${x.precio ? ` · con el extra: <b>${fmtCOP(base + x.precio)}/mes</b>${x.desde ? ` desde ${fmtDay(x.desde)}` : ''}` : ''}.</p>
      <div class="dw-form" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr))">
        <label class="dw-field">Extra al mes (COP)<input class="form-control" type="number" name="extra_precio" min="0" step="1000" value="${x.precio || ''}" placeholder="0"></label>
        <label class="dw-field">Desde<input class="form-control" type="date" name="extra_desde" value="${esc(x.desde || bizToday || '')}"></label>
        <label class="dw-field dw-full">Nota<input class="form-control" name="extra_nota" maxlength="300" value="${esc(x.nota || '')}" placeholder="Qué incluye el extra"></label>
      </div>
      <div class="dw-row" style="margin-top:8px"><button class="btn btn-sm btn-primary" type="submit"><i class="bi bi-check-lg"></i>Guardar cobro</button>
        <span class="text-body-secondary" style="font-size:12px">0 = sin cobro extra</span></div></form>`;
  }
  async function loadMods(b) {
    const box = $('#bizMods'); if (!box) return;
    const app = bizApp, id = b.id;
    let d;
    try {
      d = await api(`modulos/${app}/negocios/${encodeURIComponent(id)}`);
    } catch (e) {
      // El negocio aún no está en módulos (app sin módulos o sin sincronizar)
      box.innerHTML = `<h3>Módulos</h3><p class="text-body-secondary" style="margin:0 0 10px;font-size:13px">${esc(e.message)}</p><button class="btn btn-sm btn-outline-secondary" data-modsync><i class="bi bi-arrow-clockwise"></i>Sincronizar ${esc(appCfg().name)}</button>`;
      $('[data-modsync]', box).onclick = async (ev) => {
        ev.target.disabled = true;
        try { const r = await api(`modulos/${app}/sincronizar`, { method: 'POST' }); toast(r.soporta === false ? 'Esta app aún no tiene módulos: tiene todo activo' : `${r.revisados} negocios revisados`); } catch (x) { toast(x.message); }
        if (bizSel === id) loadMods(b);
      };
      return;
    }
    if (bizSel !== id || bizApp !== app) return;
    const [sc, st] = MST[d.negocio.estado] || ['free', d.negocio.estado];
    const activos = d.modulos.filter((m) => m.activo), resto = d.modulos.filter((m) => !m.activo);
    const fila = (m) => {
      const [c, t] = ORIGEN[m.origen];
      return `<label class="mrow ${m.activo ? 'on' : ''}"><span class="mrow-t"><b>${esc(m.nombre)}</b>
          <span class="text-body-secondary" style="font-size:12px"><span class="st ${c}">${t}</span> ${m.tipo === 'compartido' ? 'Diwilo Modulos' : 'Propio de la app'}${m.registros != null ? ` · ${fmtN(m.registros)} registros` : ''}${m.hasta ? ` · hasta ${esc(m.hasta)}` : ''}</span></span>
        <span class="form-check form-switch m-0"><input class="form-check-input" type="checkbox" role="switch" data-mt="${esc(m.modulo)}" ${m.activo ? 'checked' : ''} aria-label="${m.activo ? 'Quitar' : 'Activar'} ${esc(m.nombre)}"></span></label>`;
    };
    box.innerHTML = `<div class="dw-row" style="justify-content:space-between;align-items:center">
        <span><b style="font-size:20px;color:var(--hi)">${activos.length}</b> <span class="text-body-secondary">de ${d.modulos.length} activos</span></span>
        <span class="st ${sc}">${st}</span></div>
      <div class="linea-bar" style="margin:8px 0 0"><span class="ok" style="flex:${activos.length}"></span><span class="off" style="flex:${resto.length}"></span></div>
      ${d.negocio.error ? `<p class="text-danger small" style="font-size:12px;margin:6px 0 0">${esc(d.negocio.error)}</p>` : ''}
      <div class="mlist" style="margin-top:12px">${d.modulos.map(fila).join('') || '<p class="text-body-secondary small m-0">Esta app no tiene módulos.</p>'}</div>
      ${d.excepciones.length ? `<details style="margin-top:12px"><summary class="small">Cambios fuera del plan · ${d.excepciones.length}</summary>${d.excepciones.map((e) => `<div class="urow"><span class="e"><span class="st ${e.modo === 'agregar' ? 'soon' : 'bad'}">${e.modo === 'agregar' ? 'Agregado' : 'Quitado'}</span>
        <b style="font-weight:500">${esc(d.modulos.find((m) => m.modulo === e.modulo)?.nombre || e.modulo)}</b>${e.desde || e.hasta ? ` · ${esc(e.desde || '…')} → ${esc(e.hasta || '…')}` : ''}<br><span style="font-size:12px">${esc(e.nota || '')} · ${esc(e.por || '')}</span></span>
        <button class="btn btn-sm btn-outline-secondary" data-mundo="${e.id}" title="Volver a lo del plan"><i class="bi bi-arrow-counterclockwise"></i></button></div>`).join('')}</details>` : ''}
      ${extraHtml(d)}
      <p class="text-body-secondary" style="font-size:12px;margin:10px 0 0">Quitar un módulo no borra sus datos: si se vuelve a activar, todo sigue ahí. Todo cambio queda en la bitácora. Para ponerle fechas usa Módulos → Negocios.</p>`;
    const reload = async (r, msg) => { toast(r?.estado === 'error' ? `Guardado, pero la app no respondió: ${r.error}` : msg); loadBiz(); };
    // Cobro extra por los módulos activados: suma al precio mensual del negocio desde la fecha elegida.
    const fx = $('[data-mextra]', box);
    if (fx) fx.onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target.elements, v = parseInt(f.extra_precio.value, 10) || 0;
      try { await reload(await api(`modulos/${app}/negocios/${encodeURIComponent(id)}`, { method: 'PUT', body: { extra_precio: v, extra_desde: f.extra_desde.value, extra_nota: f.extra_nota.value } }), v ? `Cobro extra de ${fmtCOP(v)}/mes guardado` : 'Sin cobro extra'); } catch (x) { toast(x.message); }
    };
    box.onclick = async (e) => {
      const u = e.target.closest('[data-mundo]'); if (!u) return;
      if (!(await sure('¿Quitar esta excepción? El negocio vuelve a tener lo de su plan.', 'Quitar excepción', false))) return;
      try { await reload(await api(`modulos/${app}/negocios/${encodeURIComponent(id)}/excepciones/${u.dataset.mundo}`, { method: 'DELETE' }), 'Vuelve a lo del plan'); } catch (x) { toast(x.message); }
    };
    // Interruptor: activar va directo; quitar pide confirmar (los datos no se borran). El motivo queda en la bitácora.
    box.onchange = async (e) => {
      const sw = e.target.closest('[data-mt]'); if (!sw) return;
      const m = d.modulos.find((x) => x.modulo === sw.dataset.mt), modo = sw.checked ? 'agregar' : 'quitar';
      if (modo === 'quitar' && !(await sure(`¿Quitar «${m.nombre}» a «${b.name}»?${m.registros ? `\n\nTiene ${fmtN(m.registros)} registros: no se borran.` : ''}`, 'Quitar módulo', true))) { sw.checked = true; return; }
      sw.disabled = true;
      try { await reload(await api(`modulos/${app}/negocios/${encodeURIComponent(id)}/excepciones`, { method: 'POST', body: { modulo: m.modulo, modo, nota: modo === 'agregar' ? 'Activado desde Negocios' : 'Quitado desde Negocios' } }), modo === 'agregar' ? `«${m.nombre}» activado` : `«${m.nombre}» quitado`); }
      catch (x) { toast(x.message); sw.checked = !sw.checked; sw.disabled = false; }
    };
  }

  /* ---------- Bitácora del negocio: cambios de plan y módulos + pagos ---------- */
  const BIZ_TABS = [['modulos', 'Módulos', 'bi-grid-1x2'], ['negocio', 'Negocio', 'bi-shop'], ['plan', 'Plan', 'bi-credit-card'], ['bitacora', 'Bitácora', 'bi-clock-history']];
  let bizTab = 'modulos';
  async function loadLog(b) {
    const box = $('#bizLog'); if (!box) return;
    const app = bizApp;
    try {
      const [lg, pays] = await Promise.all([api(`modulos/bitacora?app=${app}`).catch(() => ({ rows: [] })), api(bizPath(b.id, '/payments')).catch(() => [])]);
      if (bizSel !== b.id || bizApp !== app) return;
      const items = [...lg.rows.filter((r) => r.business_id === b.id).map((r) => ({ ts: r.ts, text: r.accion, who: r.por || '' })),
        ...pays.map((p) => ({ ts: p.ts, text: `Pago registrado · ${fmtCOP(p.amount)} · ${p.months} ${p.months === 1 ? 'mes' : 'meses'}${p.note ? ' · ' + p.note : ''} (hasta ${fmtDay(p.paid_until_after)})`, who: '' }))]
        .sort((x, y) => Date.parse(y.ts) - Date.parse(x.ts) || y.ts - x.ts);
      box.innerHTML = '<h3>Bitácora</h3>' + (items.length ? items.map((l) => `<div class="urow"><span class="e">${esc(l.text)}<br><span class="text-body-secondary" style="font-size:12px">${fmtDate(l.ts)}${l.who ? ' · ' + esc(l.who) : ''}</span></span></div>`).join('') : '<p class="text-body-secondary" style="margin:0">Sin movimientos todavía.</p>');
    } catch (x) { box.innerHTML = `<h3>Bitácora</h3><p class="text-danger small">${esc(x.message)}</p>`; }
  }

  async function renderDetail() {
    const b = biz.find((x) => x.id === bizSel); if (!b) return;
    const app = appCfg(), s = subState(b), price = b.plan?.precio ?? plat.prices[bizApp] ?? 0;
    const owner = b.users.find((u) => u.role === 'owner');
    const el = $('#bizDetail'); openDrawer();
    const kv = (rows) => `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    const pane = (k, html) => `<div data-bpane="${k}" ${bizTab === k ? '' : 'hidden'}>${html}</div>`;
    el.innerHTML = `<div class="dw-row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start">
        <div style="min-width:0"><span class="text-body-secondary small"><i class="bi ${appIc(bizApp)}"></i> ${esc(app.name)}</span><h2 style="margin:2px 0 6px" class="text-truncate">${esc(b.etiqueta || b.name)}</h2><span class="st ${s.k}">${s.t}</span></div>
        <button class="btn-close" type="button" data-close aria-label="Cerrar"></button></div>
      <div class="dw-row" style="margin-top:10px">${owner ? `<button class="btn btn-sm btn-primary" data-sso="${esc(b.id)}"><i class="bi bi-box-arrow-in-right"></i>Entrar como dueño</button>` : ''}${loginUrl(b) ? `<button class="btn btn-sm btn-outline-secondary" data-loginlink title="Link de ingreso a la app"><i class="bi bi-link-45deg"></i></button>` : ''}${app.url && b.slug && bizApp === 'citas' ? `<a class="btn btn-sm btn-outline-secondary" target="_blank" rel="noopener" href="${esc(app.url)}/${esc(b.slug)}" title="Ver reservas"><i class="bi bi-box-arrow-up-right"></i></a>` : ''}</div>
      <div class="btn-group d-flex" id="bizTabs" role="tablist" aria-label="Detalle del negocio" style="margin:14px 0 0">${BIZ_TABS.map(([k, l, ic]) => `<button type="button" role="tab" class="btn btn-sm btn-outline-secondary ${k === bizTab ? 'active' : ''}" aria-selected="${k === bizTab}" data-btab="${k}"><i class="bi ${ic}"></i>${l}</button>`).join('')}</div>
      ${pane('negocio', `<div class="bizgrid">
        <div class="sub"><h3>Datos del negocio</h3>
          ${kv([['Nombre', esc(b.name)], ...(b.slug ? [['Dirección', `<span class="font-monospace small">${esc((app.url || '').replace(/^https?:\/\//, ''))}/${esc(b.slug)}</span>`]] : []), ['Dueño', owner ? esc(owner.email) : '—'], ['App', esc(app.name)], ['Creado', fmtDay(b.created_at.slice(0, 10))]])}
          <details><summary>Editar nombre y dirección</summary>
            <form class="dw-row" id="renameForm" style="flex-wrap:nowrap;margin-top:8px"><input class="form-control" name="name" value="${esc(b.name)}" maxlength="120" required aria-label="Nombre"><button class="btn btn-sm btn-outline-secondary" type="submit">Renombrar</button></form>
            ${b.slug ? `<form id="slugForm" style="display:grid;gap:6px;margin-top:10px"><label class="text-body-secondary" for="slugIn" style="font-size:12px">Dirección del negocio</label>
              <div class="dw-row" style="flex-wrap:nowrap"><input class="form-control font-monospace small" id="slugIn" name="slug" value="${esc(b.slug)}" maxlength="40" pattern="[a-z0-9\-]{3,40}" required spellcheck="false" autocomplete="off"><button class="btn btn-sm btn-outline-secondary" type="submit">Cambiar</button></div>
              <span class="text-body-secondary" style="font-size:12px">Los links y QR con la dirección vieja siguen funcionando: redirigen a la nueva.</span></form>` : ''}
            <span class="text-danger small" data-err></span></details>
          <details><summary>Eliminar negocio</summary>
            <p class="text-body-secondary" style="margin:8px 0;font-size:12px">Se archiva: nadie puede entrar y sale de la lista. Se puede restaurar durante ${ARCHIVE_DAYS} días; después se borra con todos sus datos.</p>
            <button class="btn btn-sm btn-outline-danger" type="button" data-archive="${esc(b.id)}"><i class="bi bi-trash"></i>Eliminar negocio</button></details>
        </div>
        <div class="sub"><h3>Usuarios <span class="text-body-secondary" style="font-size:12px;font-weight:400">· ${b.users.length}</span></h3>
          ${usersHtml(b)}<div id="userInvite"></div>
          <details><summary>Cambiar el dueño</summary>
            <form class="dw-form" id="userForm" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr));margin-top:8px">
              <p class="text-body-secondary dw-full" style="margin:0;font-size:12px">Se le envía un link para crear su contraseña. El dueño actual queda como ${app.roles.includes('admin') ? 'administrador' : 'personal'}.</p>
              <label class="dw-field">Correo del nuevo dueño<input class="form-control" type="email" name="email" required></label>
              <label class="dw-field">Nombre<input class="form-control" name="name" maxlength="100"></label>
              <div class="dw-row dw-full"><button class="btn btn-outline-secondary" type="submit"><i class="bi bi-award"></i>Asignar como dueño</button><span class="text-danger small" data-err></span></div>
            </form></details>
        </div></div>`)}
      ${pane('plan', `<div class="bizgrid">
        <div class="sub"><h3>Suscripción</h3>
          ${kv([['Plan', b.plan?.nombre ? `${esc(b.plan.nombre)}${b.plan.extra ? ` · ${fmtCOP(b.plan.base)} + extra ${fmtCOP(b.plan.extra)} por módulos` : ''}${b.plan.estado === 'error' ? ' · <span style="color:var(--bad)">módulos con error</span>' : ''}` : 'Precio de la app'], ['Valor', `${fmtCOP(price)} / mes`], ['Estado', `<span class="st ${s.k}">${s.t}</span>`], ['Pagado hasta', fmtDay(b.paid_until)], ['Último pago', b.last_payment ? fmtDate(b.last_payment) : '—'], ['Total cobrado', fmtCOP(b.total_paid)]])}
          <details><summary>Bloqueo de la app</summary>${lockHtml(b)}</details>
        </div>
        <div class="sub"><h3>Registrar pago</h3>
          <form class="dw-form" id="payForm" style="grid-template-columns:repeat(auto-fit,minmax(110px,1fr))">
            <label class="dw-field">Meses<input class="form-control" type="number" name="months" min="1" max="24" value="1" required></label>
            <label class="dw-field">Monto (COP)<input class="form-control" type="number" name="amount" min="0" step="1000" value="${price}"></label>
            <label class="dw-field dw-full">Nota<input class="form-control" name="note" maxlength="300" placeholder="Transferencia, Nequi…"></label>
            <div class="dw-row dw-full"><button class="btn btn-primary" type="submit"><i class="bi bi-currency-dollar"></i>Registrar pago</button><span class="text-danger small" data-err></span></div>
          </form>
          <details><summary>Historial de pagos</summary><div id="payHist" class="text-body-secondary" style="margin-top:8px">Cargando…</div></details>
        </div></div>`)}
      ${pane('modulos', '<div id="bizMods" style="margin-top:14px"><p class="text-body-secondary" style="margin:0">Cargando…</p></div>')}
      ${pane('bitacora', '<div class="sub" id="bizLog" style="margin-top:14px"><h3>Bitácora</h3><p class="text-body-secondary" style="margin:0">Cargando…</p></div>')}`;
    wireLock(el);
    loadMods(b);
    if (bizTab === 'bitacora') loadLog(b);
    const pay = $('#payForm', el);
    pay.elements.months.addEventListener('input', () => { pay.elements.amount.value = price * (parseInt(pay.elements.months.value, 10) || 0); });
    try {
      const h = await api(bizPath(b.id, '/payments'));
      $('#payHist', el).innerHTML = h.length ? h.map((p) => `<div class="urow"><span class="e">${fmtCOP(p.amount)} · ${p.months} ${p.months === 1 ? 'mes' : 'meses'}${p.note ? ' · ' + esc(p.note) : ''}<br><span style="font-size:12px">${fmtDate(p.ts)} → hasta ${fmtDay(p.paid_until_after)}</span></span></div>`).join('') : 'Sin pagos registrados.';
    } catch { $('#payHist', el).textContent = 'No se pudo cargar.'; }
  }

  const load = async () => {
    try { if (!plat) await loadPlatform(); } catch (e) { $('#bizErr').textContent = e.message; return; }
    loadBiz();
  };
  // Formulario de nuevo negocio: el área se elige en el propio formulario.
  const newCfg = () => plat.apps.find((a) => a.key === newApp);
  async function prepNew() {
    const f = $('#bizNew'), app = newCfg();
    $('#bizSlug').hidden = !app.slug;
    $('#bizSlug').querySelector('input').required = app.slug === 'required';
    f.elements.trial_days.value = plat.trials?.[newApp] ?? plat.trial_days;
    const box = $('#bizPlan'); box.hidden = true;
    try {
      const d = await api(`modulos/${newApp}`);
      if (newApp === f.elements.app.value && d.soporta && d.planes.length) {
        f.elements.plan_id.innerHTML = d.planes.map((p) => `<option value="${p.id}" ${p.por_defecto ? 'selected' : ''}>${esc(p.nombre)} · ${fmtCOP(p.precio)}/mes</option>`).join('');
        box.hidden = false;
      }
    } catch {}
  }
  $('#bizNewBtn').addEventListener('click', async () => {
    const f = $('#bizNew'), apps = plat.apps.filter((a) => a.connected);
    newApp = linea && apps.some((a) => a.key === linea) ? linea : (apps.some((a) => a.key === newApp) ? newApp : apps[0]?.key);
    f.hidden = false; f.reset();
    f.elements.app.innerHTML = apps.map((a) => `<option value="${a.key}" ${a.key === newApp ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    f.elements.name.focus();
    prepNew();
  });
  $('#bizNew').elements.app.addEventListener('change', (e) => { newApp = e.target.value; prepNew(); });
  $('[data-cancel]', $('#bizNew')).addEventListener('click', () => { $('#bizNew').hidden = true; });
  $('#bizNew').addEventListener('submit', async (e) => {
    e.preventDefault(); const err = $('[data-err]', e.target); err.textContent = '';
    const { app: _a, ...body } = formData(e.target);
    try {
      const r = await api(`platform/${newApp}/businesses`, { method: 'POST', body });
      e.target.hidden = true;
      if (r.pending) {
        toast('Negocio listo para compartir');
        showInvite(r.share_url, body.name, 'reclamar');
        bizApp = newApp; linea = newApp; bizQ = ''; $('#bizSearch').value = ''; await loadBiz(); return;
      }
      toast('Negocio creado');
      showInvite(r.invite_url, body.owner_email, 'registro');
      bizApp = newApp; bizSel = r.id; bizTab = 'modulos'; linea = newApp; bizQ = ''; $('#bizSearch').value = ''; await loadBiz();
    } catch (x) { err.textContent = x.message; }
  });
  $('#bizBody').addEventListener('click', (e) => {
    const tr = e.target.closest('[data-biz]'); if (!tr) return;
    openBiz(tr.dataset.bapp, tr.dataset.biz, 'modulos');
  });
  // Botón "Link de registro / Restablecer contraseña" del dueño, directo en la tabla.
  $('#bizBody').addEventListener('keydown', (e) => { const c = e.target.closest('[data-biz]'); if (c && e.target === c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); c.click(); } });
  $('#bizBody').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-olink]'); if (!btn) return;
    e.stopImmediatePropagation();
    switchApp(btn.closest('[data-bapp]').dataset.bapp);
    const b = biz.find((x) => x.users.some((u) => u.id === btn.dataset.olink));
    const u = b.users.find((x) => x.id === btn.dataset.olink);
    btn.disabled = true;
    try { await issueLink(b, u, '#inviteBox'); } catch (x) { toast(x.message); } finally { btn.disabled = false; }
  }, true);
  $('#bizDetail').addEventListener('click', async (e) => {
    if (e.target.closest('[data-close]')) { closeDrawer(); return; }
    const b = biz.find((x) => x.id === bizSel);
    const tb = e.target.closest('[data-btab]');
    if (tb) {
      bizTab = tb.dataset.btab;
      $$('[data-btab]', $('#bizDetail')).forEach((x) => { const on = x === tb; x.classList.toggle('active', on); x.setAttribute('aria-selected', on); });
      $$('[data-bpane]', $('#bizDetail')).forEach((x) => { x.hidden = x.dataset.bpane !== bizTab; });
      if (bizTab === 'bitacora') loadLog(b);
      return;
    }
    if (e.target.closest('[data-loginlink]')) { const el = $('#userInvite'); el.innerHTML = inviteHtml(loginUrl(b), b.name, 'ingreso'); el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    const inv = e.target.closest('[data-uinvite], [data-xlink]');
    if (inv) {
      const u = b.users.find((x) => x.id === (inv.dataset.uinvite || inv.dataset.xlink));
      inv.disabled = true;
      try { await issueLink(b, u, '#userInvite'); } catch (x) { toast(x.message); } finally { inv.disabled = false; }
      return;
    }
  });
  $('#bizDetail').addEventListener('submit', async (e) => {
    if (e.target.matches('form[data-lock]')) return;
    e.preventDefault(); const f = e.target, b = biz.find((x) => x.id === bizSel), err = $('[data-err]', f);
    if (err) err.textContent = '';
    try {
      if (f.id === 'payForm') {
        const r = await api(bizPath(b.id, '/payments'), { method: 'POST', body: formData(f) });
        toast('Pago registrado: hasta ' + fmtDay(r.paid_until));
      } else if (f.id === 'slugForm') {
        const slug = f.elements.slug.value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
        if (slug === b.slug) return;
        const ok = await ask({ title: 'Cambiar la dirección', text: `${b.name} pasará de /${b.slug} a /${slug}. La dirección vieja redirige a la nueva, así que los links y QR que ya compartieron siguen funcionando.`, ok: 'Cambiar dirección' });
        if (ok === null) return;
        await api(bizPath(b.id), { method: 'PATCH', body: { slug } });
        toast(`Dirección cambiada: /${slug}`);
      } else if (f.id === 'renameForm') {
        await api(bizPath(b.id), { method: 'PATCH', body: { name: f.elements.name.value.trim() } });
        toast('Nombre actualizado');
      } else if (f.id === 'userForm') {
        const body = formData(f);
        const cur = b.users.find((u) => u.role === 'owner');
        if (cur && cur.email !== body.email.toLowerCase() && (await ask({ title: 'Cambiar el dueño', text: `${body.email} será el dueño de ${b.name}. ${cur.email} quedará como ${appCfg().roles.includes('admin') ? 'administrador' : 'personal'}.`, ok: 'Asignar dueño' })) === null) return;
        const r = await api(bizPath(b.id, '/users'), { method: 'POST', body });
        await loadBiz();
        $('#userInvite').innerHTML = inviteHtml(r.invite_url, body.email, 'registro');
        toast('Dueño asignado');
        return;
      }
      loadBiz();
    } catch (x) { if (err) err.textContent = x.message; else toast(x.message); }
  });
  document.addEventListener('click', (e) => { const c = e.target.closest('#inviteBox [data-copy], #userInvite [data-copy], [data-xinvite] [data-copy]'); if (c) copy(c.dataset.copy); });

  // Pasar la propiedad a alguien del equipo.
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-mkowner]'); if (!btn) return;
    e.stopImmediatePropagation();
    const b = biz.find((x) => x.id === btn.dataset.bizId), u = b?.users.find((x) => x.id === btn.dataset.mkowner);
    if (!u) return;
    const cur = b.users.find((x) => x.role === 'owner');
    if ((await ask({ title: 'Pasar la propiedad', text: `${u.email} será el dueño de ${b.name}.${cur ? ` ${cur.email} quedará como ${appCfg().roles.includes('admin') ? 'administrador' : 'personal'}.` : ''}`, ok: 'Hacer dueño' })) === null) return;
    btn.disabled = true;
    try { await api(bizPath(b.id, `/users/${encodeURIComponent(u.id)}`), { method: 'PATCH', body: { role: 'owner' } }); toast(`${u.email} ahora es el dueño`); loadBiz(); }
    catch (x) { toast(x.message); btn.disabled = false; }
  }, true);

  /* ---------- eliminar (archivar), archivados, correo y entrar como dueño ---------- */
  // Entrar como el dueño: la pestaña se abre ya (para que el navegador no la bloquee) y luego se le da la dirección.
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-sso]'); if (!btn) return;
    e.stopImmediatePropagation();
    const card = btn.closest('[data-bapp]'); if (card) switchApp(card.dataset.bapp);
    const w = window.open('about:blank', '_blank');
    btn.disabled = true;
    try {
      const r = await api(bizPath(btn.dataset.sso, '/sso'), { method: 'POST' });
      if (w) { w.opener = null; w.location.href = r.url; } else location.href = r.url;
    } catch (x) { if (w) w.close(); toast(x.message); }
    finally { btn.disabled = false; }
  }, true);

  // Cambiar el correo de un usuario (en la tabla y en el detalle).
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-uemail]'); if (!btn) return;
    e.stopImmediatePropagation();
    const b = biz.find((x) => x.id === btn.dataset.bizId), u = b?.users.find((x) => x.id === btn.dataset.uemail);
    if (!u) return;
    const mail = await ask({ title: 'Cambiar correo', text: `Nuevo correo para ${u.name || u.email}. Con él entrará a la app; la contraseña no cambia.`, input: true, value: u.email, ok: 'Guardar correo' });
    if (!mail || mail.toLowerCase() === u.email) return;
    try {
      await api(bizPath(b.id, `/users/${encodeURIComponent(u.id)}`), { method: 'PATCH', body: { new_email: mail.trim().toLowerCase() } });
      toast('Correo actualizado'); loadBiz();
    } catch (x) { toast(x.message); }
  }, true);

  // Eliminar = archivar. Se confirma escribiendo el nombre del negocio.
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-archive]'); if (!btn) return;
    const b = biz.find((x) => x.id === btn.dataset.archive); if (!b) return;
    const typed = await ask({
      title: `Eliminar «${b.name}»`,
      text: `Nadie de ${appCfg().name} podrá entrar desde ya. Durante ${ARCHIVE_DAYS} días lo puedes restaurar en «Archivados»; después se borran el negocio, sus usuarios y todos sus datos.\n\nEscribe el nombre del negocio para confirmar:`,
      input: true, placeholder: b.name, ok: 'Eliminar negocio', danger: true, match: b.name,
    });
    if (typed === null) return;
    btn.disabled = true;
    try {
      const r = await api(bizPath(b.id), { method: 'DELETE' });
      toast(`Archivado. Se borra el ${fmtDay(r.purge_on)}`);
      closeDrawer(); loadBiz();
    } catch (x) { toast(x.message); btn.disabled = false; }
  });

  async function loadArchived() {
    const el = $('#bizArchived');
    try {
      const res = await Promise.all(plat.apps.filter((a) => a.connected).map((a) => api(`platform/${a.key}/businesses?archived=1`).then((d) => d.businesses.map((b) => ({ ...b, _app: a.key, _name: a.name, _today: d.today }))).catch(() => [])));
      const list = res.flat();
      setBadge('bizArchCount', list.length);
      if (!showArchived) return;
      el.innerHTML = `<div class="dw-row" style="justify-content:space-between;margin-bottom:10px"><h2>Archivados</h2><span class="text-body-secondary" style="font-size:12px">Se borran solos, con todos sus datos, a los ${ARCHIVE_DAYS} días</span></div>`
        + (list.length ? `<div class="table-responsive"><table class="table table-sm align-middle"><thead><tr><th>Negocio</th><th>Área</th><th>Dueño</th><th>Archivado</th><th>Se borra</th><th></th></tr></thead><tbody>${list.map((b) => {
          const owner = b.users.find((u) => u.role === 'owner');
          const left = b.purge_on ? daysBetween(b._today, b.purge_on) : null;
          return `<tr><td><b style="font-weight:500;color:var(--hi)">${esc(b.name)}</b></td><td>${esc(b._name)}</td><td>${owner ? esc(owner.email) : '—'}</td>
            <td class="text-body-secondary">${b.archived_at ? fmtDate(Date.parse(b.archived_at)) : '—'}</td>
            <td><span class="st ${left !== null && left <= 3 ? 'bad' : 'soon'}">${b.purge_on ? `${fmtDay(b.purge_on)}${left !== null ? ` · ${left <= 0 ? 'hoy' : `en ${left} d`}` : ''}` : '—'}</span></td>
            <td><button class="btn btn-sm btn-outline-secondary" data-restore="${esc(b.id)}" data-rapp="${esc(b._app)}"><i class="bi bi-arrow-counterclockwise"></i>Restaurar</button></td></tr>`;
        }).join('')}</tbody></table></div>` : '<p class="text-body-secondary" style="margin:0">No hay negocios archivados.</p>');
    } catch (x) { if (showArchived) el.innerHTML = `<p class="text-danger small">${esc(x.message)}</p>`; }
  }
  $('#bizArchBtn').addEventListener('click', () => {
    showArchived = !showArchived;
    $('#bizArchBtn').classList.toggle('active', showArchived);
    $('#bizArchBtn').setAttribute('aria-pressed', showArchived);
    $('#bizArchived').hidden = !showArchived;
    if (showArchived) { $('#bizArchived').innerHTML = '<p class="text-body-secondary" style="margin:0">Cargando…</p>'; loadArchived(); }
  });
  $('#bizArchived').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-restore]'); if (!btn) return;
    btn.disabled = true;
    try { await api(`platform/${btn.dataset.rapp}/businesses/${encodeURIComponent(btn.dataset.restore)}/restore`, { method: 'POST' }); toast('Negocio restaurado'); loadBiz(); }
    catch (x) { toast(x.message); btn.disabled = false; }
  });


  /* ---------- Conectar asistente: conexión MCP de administración (token dwa_, solo el dueño) ---------- */
  async function openMcpAdmin(nuevo) {
    const d = document.createElement('dialog'); d.className = 'ask';
    document.body.appendChild(d); d.showModal();
    const close = () => { d.close(); d.remove(); };
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    let r; try { r = await api('mcp-admin'); } catch (x) { d.innerHTML = `<form method="dialog"><p class="text-danger">${esc(x.message)}</p><button class="btn btn-outline-secondary">Cerrar</button></form>`; $('form', d).onsubmit = close; return; }
    const cmd = nuevo ? `claude mcp add --transport http diwilo-admin ${r.url} --header "Authorization: Bearer ${nuevo}"` : '';
    const activos = r.tokens.filter((t) => !t.revoked_at);
    d.innerHTML = `<form method="dialog" style="max-width:640px">
      <div class="dw-row" style="justify-content:space-between"><h2 style="margin:0">Conectar asistente</h2><button class="btn-close" type="button" data-no aria-label="Cerrar"></button></div>
      <p class="text-body-secondary small" style="margin:6px 0 12px">Un asistente conectado (Claude Code u otro con MCP) puede ver las apps y negocios, <b>crear negocios</b> (envía la invitación), cambiar nombre, dirección, fecha de pago y dueño, y manejar módulos y planes. Todo queda en la bitácora a tu nombre. No puede entrar como el dueño, registrar pagos ni archivar.</p>
      ${nuevo ? `<div class="dw-card" style="border-color:var(--dw-p)"><b>Copia esto ahora: el token no se vuelve a mostrar.</b>
        <div class="small text-body-secondary mt-2">En la terminal (Claude Code):</div><pre class="small" style="white-space:pre-wrap;word-break:break-all;margin:4px 0">${esc(cmd)}</pre>
        <div class="dw-row"><button class="btn btn-primary btn-sm" type="button" data-copy="${esc(cmd)}"><i class="bi bi-clipboard"></i>Copiar comando</button><button class="btn btn-outline-secondary btn-sm" type="button" data-copy="${esc(nuevo)}">Copiar solo el token</button></div></div>` : ''}
      <h3 style="margin-top:14px">Conexiones</h3>
      ${activos.length ? activos.map((t) => `<div class="dw-row" style="justify-content:space-between;border-bottom:1px solid var(--dw-borde);padding:6px 0"><span><b>${esc(t.name)}</b><span class="small text-body-secondary d-block">${esc(t.email || '')} · ${t.last_used_at ? `usada ${ago(t.last_used_at)}` : 'sin usar'}</span></span><button class="btn btn-outline-danger btn-sm" type="button" data-rev="${t.id}">Revocar</button></div>`).join('') : '<p class="text-body-secondary small">Aún no hay conexiones.</p>'}
      <div class="dw-row" style="margin-top:12px"><input class="form-control" name="name" placeholder="Nombre, p. ej. Claude Code de Yomar" maxlength="60" style="flex:1"><button class="btn btn-primary"><i class="bi bi-plus-lg"></i>Crear conexión</button></div>
      <p class="text-danger small" data-err></p></form>`;
    $$('[data-no]', d).forEach((b) => (b.onclick = close));
    $$('[data-copy]', d).forEach((b) => (b.onclick = () => copy(b.dataset.copy)));
    $$('[data-rev]', d).forEach((b) => (b.onclick = async () => { if (!(await sure('¿Revocar esta conexión? El asistente deja de poder usarla.'))) return; await api(`mcp-admin/${b.dataset.rev}`, { method: 'DELETE' }); close(); openMcpAdmin(); }));
    $('form', d).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { const name = $('[name=name]', d).value.trim(); const x = await api('mcp-admin', { method: 'POST', body: { name } }); close(); openMcpAdmin(x.token); } catch (x) { $('[data-err]', d).textContent = x.message; }
    });
  }
  $('#mcpAdmBtn').addEventListener('click', () => openMcpAdmin().catch((x) => toast(x.message)));


  const show = async () => {
    try { if (!plat) await loadPlatform(); } catch (e) { $('#bizErr').textContent = e.message; return; }
    loadBiz();
  };
  return { show, hide: closeDrawer }; // al cambiar de pestaña se cierra la ficha (y el centro vuelve a su ancho)
});
