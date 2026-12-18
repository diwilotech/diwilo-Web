/* Diwilo — interacciones y animaciones de scroll. Sin dependencias. */
(() => {
  'use strict';

  const CONTACT_EMAIL = 'hola@diwilo.com';
  const WHATSAPP = '573207445260';
  // La API vive en el mismo dominio (Cloudflare Pages Functions; panel en /admin)
  const API_BASE = '';
  // El formulario se guarda en el panel; si falla, se abre el correo (mailto).
  const FORM_ENDPOINT = API_BASE + '/api/lead';

  /* Teléfono con indicativo de país: en cada campo de teléfono (type="tel") se muestra una lista con bandera y +indicativo (+57 Colombia, +1 Estados Unidos…)
     y el número; lo que se envía es «+57 3001112233». El campo original queda oculto con ese valor, así que los formularios siguen igual. */
  const PAISES = [['57', 'CO', 'Colombia'], ['1', 'US', 'Estados Unidos / Canadá'], ['52', 'MX', 'México'], ['34', 'ES', 'España'], ['51', 'PE', 'Perú'], ['54', 'AR', 'Argentina'], ['56', 'CL', 'Chile'], ['593', 'EC', 'Ecuador'], ['58', 'VE', 'Venezuela'], ['507', 'PA', 'Panamá'], ['506', 'CR', 'Costa Rica'], ['502', 'GT', 'Guatemala'], ['503', 'SV', 'El Salvador'], ['504', 'HN', 'Honduras'], ['505', 'NI', 'Nicaragua'], ['591', 'BO', 'Bolivia'], ['595', 'PY', 'Paraguay'], ['598', 'UY', 'Uruguay'], ['55', 'BR', 'Brasil'], ['53', 'CU', 'Cuba'], ['1809', 'DO', 'Rep. Dominicana'], ['1787', 'PR', 'Puerto Rico'], ['44', 'GB', 'Reino Unido'], ['33', 'FR', 'Francia'], ['49', 'DE', 'Alemania'], ['39', 'IT', 'Italia'], ['351', 'PT', 'Portugal'], ['31', 'NL', 'Países Bajos'], ['41', 'CH', 'Suiza'], ['971', 'AE', 'Emiratos Árabes'], ['972', 'IL', 'Israel'], ['86', 'CN', 'China'], ['81', 'JP', 'Japón'], ['91', 'IN', 'India'], ['61', 'AU', 'Australia'], ['27', 'ZA', 'Sudáfrica']];
  const bandera = (iso) => String.fromCodePoint(...[...iso].map((c) => 127397 + c.charCodeAt(0)));
  const partirTel = (v) => {
    const d = String(v || '').replace(/\D/g, '').replace(/^00/, '');
    if (!d) return { cc: '57', iso: 'CO', num: '' };
    if (d.length === 10 && d[0] === '3') return { cc: '57', iso: 'CO', num: d };
    const p = [...PAISES].sort((a, b) => b[0].length - a[0].length).find(([cc]) => d.startsWith(cc));
    return p ? { cc: p[0], iso: p[1], num: d.slice(p[0].length) } : { cc: '57', iso: 'CO', num: d };
  };
  function mejorarTelefono(inp) {
    if (inp.dataset.cc || inp.type !== 'tel') return;
    inp.dataset.cc = '1';
    const ini = partirTel(inp.value), id = (inp.id || `tel${Math.random().toString(36).slice(2, 7)}`);
    const wrap = document.createElement('div'); wrap.className = 'phone-cc';
    const sel = document.createElement('select'); sel.className = 'input'; sel.setAttribute('aria-label', 'Indicativo del país');
    sel.innerHTML = PAISES.map(([cc, iso, n]) => `<option value="${cc}|${iso}" ${cc === ini.cc && iso === ini.iso ? 'selected' : ''}>${bandera(iso)} +${cc} ${n}</option>`).join('');
    const num = document.createElement('input'); num.className = 'input'; num.type = 'tel'; num.inputMode = 'tel'; num.autocomplete = 'tel-national'; num.placeholder = '300 000 0000'; num.value = ini.num; num.id = `${id}-num`;
    num.dataset.cc = '1'; // evita que el observador lo vuelva a envolver (bucle infinito)
    num.setAttribute('aria-label', 'Número de teléfono');
    inp.parentNode.insertBefore(wrap, inp); wrap.append(sel, num); wrap.appendChild(inp);
    inp.type = 'hidden';
    const label = inp.id && document.querySelector(`label[for="${inp.id}"]`); if (label) label.htmlFor = num.id;
    const sync = () => { const d = num.value.replace(/\D/g, '').replace(/^0+/, ''); inp.value = d ? `+${sel.value.split('|')[0]} ${d}` : ''; inp.dispatchEvent(new Event('input', { bubbles: true })); };
    sel.addEventListener('change', sync); num.addEventListener('input', sync); sync();
    const f = inp.form; if (f) f.addEventListener('reset', () => setTimeout(() => { num.value = ''; sync(); }));
  }
  const buscarTelefonos = (raiz = document) => raiz.querySelectorAll?.('input[type="tel"]:not([data-cc])').forEach(mejorarTelefono);
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.matches?.('input[type="tel"]')) mejorarTelefono(n); else buscarTelefonos(n); } }))).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => buscarTelefonos());

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* Almacenamiento tolerante a fallos (modo privado, cookies bloqueadas) */
  const store = (area) => ({
    get(k) { try { return JSON.parse(window[area].getItem(k)); } catch (_) { return null; } },
    set(k, v) { try { window[area].setItem(k, JSON.stringify(v)); } catch (_) { /* sin almacenamiento */ } }
  });
  const local = store('localStorage'), session = store('sessionStorage');

  /* ---------------- Rastreo (visitas, clics, campañas) ---------------- */
  const sid = local.get('dwl_sid') || (() => {
    const id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, '');
    local.set('dwl_sid', id);
    return id;
  })();

  // Los UTM de la llegada se conservan durante la visita para atribuir el lead
  const utm = (() => {
    const q = new URLSearchParams(location.search);
    const fresh = {};
    ['utm_source', 'utm_medium', 'utm_campaign'].forEach((k) => { if (q.get(k)) fresh[k] = q.get(k).slice(0, 100); });
    if (Object.keys(fresh).length) session.set('dwl_utm', fresh);
    return session.get('dwl_utm') || {};
  })();

  // No se cuentan vistas locales (archivo o localhost) ni navegadores automatizados
  const noTrack = location.protocol === 'file:' || /^(localhost|127\.)/.test(location.hostname) || navigator.webdriver;

  function track(type, extra = {}) {
    if (noTrack) return;
    const body = JSON.stringify({ type, path: location.pathname, sid, ...utm, ...extra });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(API_BASE + '/api/track', new Blob([body], { type: 'text/plain' }))) return;
    } catch (_) { /* usa fetch */ }
    fetch(API_BASE + '/api/track', { method: 'POST', body, keepalive: true, headers: { 'content-type': 'text/plain' } }).catch(() => {});
  }

  function initTracking() {
    if (noTrack) return;
    const ref = document.referrer && !document.referrer.startsWith(location.origin) ? document.referrer : '';
    track('pageview', { ref });
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a, button');
      if (!a) return;
      const label = (a.textContent || a.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      if (a.href && a.href.includes('wa.me') && !a.closest('[data-wa-handoff]')) track('click_whatsapp', { label });
      else if (a.classList.contains('btn--primary')) track('cta', { label });
    }, { capture: true });
  }

  /* Cambia el contenido de un bloque con un pequeño fundido */
  function swap(el, fn) {
    if (!el) return;
    if (reduced) { fn(); return; }
    el.classList.add('swap', 'is-out');
    setTimeout(() => { fn(); requestAnimationFrame(() => el.classList.remove('is-out')); }, 200);
  }

  /* Grupo de botones con un único activo */
  function choice(buttons, onSelect, start = 0) {
    buttons.forEach((b, i) => {
      b.addEventListener('click', () => select(i));
    });
    function select(i, silent) {
      buttons.forEach((b, j) => {
        b.classList.toggle('is-active', i === j);
        b.setAttribute('aria-pressed', String(i === j));
      });
      if (!silent) onSelect(i);
    }
    select(start, true);
    return select;
  }

  /* ---------------- Navegación ---------------- */
  function initNav() {
    const wrap = $('.nav-wrap');
    if (!wrap) return;
    const toggle = $('.nav__toggle', wrap);
    toggle?.addEventListener('click', () => {
      const open = wrap.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
      toggle.innerHTML = open ? '<i class="ph-light ph-x"></i>' : '<i class="ph-light ph-list"></i>';
    });
    $$('.nav__links a', wrap).forEach((a) => a.addEventListener('click', () => wrap.classList.remove('is-open')));
  }

  /* ---------------- Scroll: progreso, nav, paralaje, línea de ruta ---------------- */
  function initScroll() {
    const bar = $('.scroll-progress');
    const nav = $('.nav-wrap');
    const grid = $('.page-bg__grid');
    const beam = $('.page-bg__beam');
    const route = $('.route');
    const steps = route ? $$('.route__step', route) : [];
    let ticking = false;

    function update() {
      ticking = false;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - innerHeight;
      if (bar) bar.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
      nav?.classList.toggle('is-scrolled', y > 12);

      if (!reduced) {
        if (grid) grid.style.transform = `translate3d(0, ${y * 0.35}px, 0)`;
        if (beam) {
          beam.style.opacity = String(Math.max(0, 1 - y / 900));
          beam.style.transform = `translate3d(0, ${y * 0.2}px, 0) scaleX(${1 + y / 2500})`;
        }
      }

      if (route) {
        const r = route.getBoundingClientRect();
        const anchor = innerHeight * 0.6;
        const p = Math.min(1, Math.max(0, (anchor - r.top) / r.height));
        route.style.setProperty('--route', p.toFixed(3));
        steps.forEach((s) => {
          const sr = s.getBoundingClientRect();
          s.classList.toggle('is-lit', sr.top + 20 < anchor);
        });
      }
    }
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', onScroll);
    update();
  }

  /* ---------------- Aparición al hacer scroll ---------------- */
  function initReveal() {
    // Escalonado automático para hijos de [data-stagger]
    $$('[data-stagger]').forEach((group) => {
      const step = Number(group.dataset.stagger) || 90;
      Array.from(group.children).forEach((child, i) => {
        if (!child.hasAttribute('data-reveal')) child.setAttribute('data-reveal', group.dataset.revealType || '');
        child.style.setProperty('--d', String(i * step));
      });
    });

    const items = $$('[data-reveal]');
    if (reduced || !('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('is-visible');
          e.target.dispatchEvent(new CustomEvent('reveal'));
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
    items.forEach((el) => io.observe(el));
  }

  /* Ejecuta fn una sola vez cuando el elemento entra en pantalla */
  function onceVisible(el, fn, threshold = 0.35) {
    if (!el) return;
    if (!('IntersectionObserver' in window)) { fn(); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fn(); }
    }, { threshold });
    io.observe(el);
  }

  /* ---------------- Hero: palabra por palabra ---------------- */
  function initHero() {
    $$('[data-split]').forEach((h) => {
      const words = h.textContent.trim().split(/\s+/);
      h.setAttribute('aria-label', h.textContent.trim());
      h.innerHTML = words.map((w, i) => `<span class="word" aria-hidden="true" style="--w:${i}">${esc(w)}</span>`).join(' ');
    });
  }

  /* ---------------- Contadores ---------------- */
  function initCounters() {
    $$('[data-count]').forEach((el) => {
      const target = Number(el.dataset.count);
      const prefix = el.dataset.prefix || '';
      const suffix = el.dataset.suffix || '';
      const set = (v) => { el.textContent = prefix + v + suffix; };
      if (reduced) { set(target); return; }
      set(0);
      onceVisible(el, () => {
        const t0 = performance.now(), dur = 1600;
        const tick = (now) => {
          const k = Math.min(1, (now - t0) / dur);
          const eased = 1 - Math.pow(1 - k, 4);
          set(Math.round(target * eased));
          if (k < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, 0.6);
    });
  }

  /* ---------------- Foco de luz en tarjetas ---------------- */
  function initSpotlight() {
    if (reduced || matchMedia('(hover: none)').matches) return;
    document.addEventListener('pointermove', (e) => {
      const card = e.target.closest?.('.card');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    }, { passive: true });
  }

  /* ================= DEMOS ================= */

  /* Flujo de automatización (puede haber varios en la página) */
  const FLOW = [
    { icon: 'ph-database', label: 'Extracción', t: '0.4 s', title: 'Extracción de datos', text: 'Leemos pedidos del CRM, adjuntos del correo y registros del ERP. Cada fuente con su propia credencial y su propio reintento.' },
    { icon: 'ph-funnel', label: 'Transformación', t: '1.2 s', title: 'Transformación', text: 'Normalizamos formatos, validamos reglas de negocio y descartamos duplicados antes de que lleguen al modelo.' },
    { icon: 'ph-brain', label: 'Inteligencia', t: '2.6 s', title: 'Inteligencia', text: 'Un modelo clasifica la solicitud y estima prioridad. Si la confianza baja del umbral, el caso pasa a una persona.' },
    { icon: 'ph-lightning', label: 'Acción', t: '0.8 s', title: 'Acción', text: 'Se crea la tarea en el CRM, se notifica al responsable y el resultado queda registrado para auditoría.' }
  ];

  function initFlow(root) {
    root.innerHTML = `
      <div class="demo__head">
        <span class="demo__label">Flujo de automatización</span>
        <span class="status" data-status>en espera</span>
      </div>
      <div class="flow__steps">
        ${FLOW.map((p) => `
          <button type="button" class="list-btn flow__step">
            <i class="ph-light ${p.icon}"></i><span>${p.label}</span><span class="list-btn__aside">${p.t}</span>
          </button>`).join('')}
      </div>
      <div class="inset" data-detail>
        <p class="h3 h3--sm" style="font-size:15px;margin:0 0 6px"></p>
        <p class="body"></p>
      </div>
      <div class="row" style="align-items:center;--gap:12px">
        <button type="button" class="btn btn--primary btn--sm" data-run>Ejecutar flujo</button>
        <span class="muted" style="font-size:12px" data-hint>Haz clic en cualquier paso</span>
      </div>`;

    const steps = $$('.flow__step', root);
    const detail = $('[data-detail]', root);
    const status = $('[data-status]', root);
    const run = $('[data-run]', root);
    const hint = $('[data-hint]', root);
    let running = false, timer;

    const show = (i) => {
      const d = FLOW[i];
      detail.children[0].textContent = d.title;
      detail.children[1].textContent = d.text;
    };
    const select = choice(steps, (i) => { if (!running) swap(detail, () => show(i)); });
    show(0);

    function go(i) {
      steps.forEach((s) => s.classList.remove('is-running'));
      if (i >= FLOW.length) {
        running = false;
        status.textContent = 'completado';
        status.classList.remove('is-running');
        run.textContent = 'Ejecutar de nuevo';
        hint.textContent = 'Haz clic en cualquier paso';
        return;
      }
      select(i, true);
      steps[i].classList.add('is-running');
      show(i);
      timer = setTimeout(() => go(i + 1), 850);
    }
    function start() {
      if (running) return;
      running = true;
      clearTimeout(timer);
      status.textContent = 'ejecutando';
      status.classList.add('is-on', 'is-running');
      run.textContent = 'Ejecutando…';
      hint.textContent = '5.0 s de punta a punta';
      go(0);
    }
    run.addEventListener('click', start);
    // Al aparecer en pantalla, el flujo se ejecuta solo una vez
    if (!reduced) onceVisible(root, () => setTimeout(start, 500), 0.6);
  }

  /* Tablero de operación */
  function initBoard(root) {
    const months = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
    const series = [
      { label: 'Horas manuales', unit: ' h', caption: 'horas manuales este mes', data: [420, 405, 388, 350, 322, 290, 268, 240, 221, 198, 182, 168] },
      { label: 'Casos resueltos', unit: '', caption: 'casos resueltos este mes', data: [180, 210, 245, 268, 300, 342, 361, 398, 430, 465, 498, 540] },
      { label: 'Errores', unit: '', caption: 'errores registrados este mes', data: [64, 58, 51, 44, 39, 31, 27, 22, 18, 14, 11, 9] }
    ];
    root.innerHTML = `
      <div class="demo__head" style="align-items:flex-start">
        <div>
          <p class="h3 h3--sm" style="margin:0">Tablero de operación</p>
          <p class="mono" style="margin-top:3px;font-size:11px;letter-spacing:.08em;text-transform:uppercase">Datos de demostración · 12 meses</p>
        </div>
        <div class="row" style="--gap:6px">
          ${series.map((s) => `<button type="button" class="pill pill--sm">${s.label}</button>`).join('')}
        </div>
      </div>
      <div class="board__metrics">
        <div><p class="board__big gradient-text" data-now></p><p class="muted" style="margin:3px 0 0;font-size:13px" data-caption></p></div>
        <div><p class="board__big" style="color:var(--sky)" data-delta></p><p class="muted" style="margin:3px 0 0;font-size:13px">frente al primer mes</p></div>
      </div>
      <div class="board__bars">
        ${months.map((m) => `<div class="bar"><div class="bar__fill"></div><span>${m}</span></div>`).join('')}
      </div>
      <div class="inset" style="font-size:13px;min-height:42px" data-tip>Pasa el cursor sobre una barra para ver el valor del mes.</div>`;

    const bars = $$('.bar', root);
    const tip = $('[data-tip]', root);
    let cur = 0, shown = false;
    const defaultTip = 'Pasa el cursor sobre una barra para ver el valor del mes.';

    function render() {
      const s = series[cur];
      const max = Math.max(...s.data);
      const first = s.data[0], last = s.data[s.data.length - 1];
      const delta = Math.round(((last - first) / first) * 100);
      $('[data-now]', root).textContent = last + s.unit;
      $('[data-caption]', root).textContent = s.caption;
      $('[data-delta]', root).textContent = (delta > 0 ? '+' : '') + delta + '%';
      bars.forEach((b, i) => {
        const h = shown ? Math.round((s.data[i] / max) * 100) : 0;
        const fill = b.firstElementChild;
        fill.style.transitionDelay = shown ? `${i * 40}ms` : '0ms';
        fill.style.setProperty('--h', String(h));
      });
      tip.textContent = defaultTip;
    }
    choice($$('.pill', root), (i) => { cur = i; render(); });
    bars.forEach((b, i) => {
      b.addEventListener('mouseenter', () => {
        const s = series[cur];
        tip.textContent = `Mes ${i + 1} · ${s.label.toLowerCase()}: ${s.data[i]}${s.unit}`;
      });
      b.addEventListener('mouseleave', () => { tip.textContent = defaultTip; });
    });
    render();
    // Las barras crecen cuando el tablero entra en pantalla
    onceVisible(root, () => { shown = true; render(); }, 0.4);
  }

  /* Agente de atención */
  function initAgent(root) {
    const hello = 'Hola, soy el agente de Diwilo. Puedo consultar pedidos, agendar visitas o responder sobre servicios. ¿Qué necesitas?';
    root.classList.add('agent');
    root.innerHTML = `
      <div class="agent__head">
        <span class="icon-circle icon-circle--sm" style="width:34px;height:34px;font-size:17px"><i class="ph-light ph-robot"></i></span>
        <div style="flex:1">
          <p class="h3 h3--sm" style="margin:0;font-size:15px">Agente de atención</p>
          <p class="mono" style="margin-top:2px;font-size:11px;letter-spacing:.08em;text-transform:uppercase">Demostración</p>
        </div>
        <button type="button" class="btn btn--sm" data-reset>Reiniciar</button>
      </div>
      <div class="agent__log" aria-live="polite"></div>
      <div class="agent__foot">
        <div class="row" style="--gap:6px">
          ${['¿Dónde está mi pedido?', '¿Cuánto cuesta?', 'Quiero agendar una cita'].map((s) => `<button type="button" class="pill pill--sm" data-suggest>${s}</button>`).join('')}
        </div>
        <form class="row" style="--gap:8px;flex-wrap:nowrap">
          <label class="sr-only" for="agent-q">Tu pregunta</label>
          <input id="agent-q" class="input" name="q" placeholder="Escribe tu pregunta…" autocomplete="off">
          <button type="submit" class="btn btn--solid" aria-label="Enviar" style="padding:11px 18px"><i class="ph-light ph-paper-plane-tilt"></i></button>
        </form>
      </div>`;

    const log = $('.agent__log', root);
    const form = $('form', root);
    let timer;

    const add = (who, text) => {
      const m = document.createElement('div');
      m.className = `msg msg--${who}`;
      m.textContent = text;
      log.appendChild(m);
      log.scrollTop = log.scrollHeight;
      return m;
    };
    function reply(q) {
      const t = q.toLowerCase();
      let r = 'Anotado. Un asesor humano te contacta hoy mismo; mientras tanto, ¿quieres que te comparta un resumen de lo que automatizamos en tu sector?';
      if (/pedido|orden/.test(t)) r = 'Pedido #40213: despachado ayer 16:40, transportadora Envía, guía 9930-114.\n¿Te envío la guía por WhatsApp?';
      else if (/precio|costo|cu[aá]nto/.test(t)) r = 'Depende del alcance. Un diagnóstico de automatización toma 1 a 2 semanas y la primera sesión no tiene costo. ¿Agendamos?';
      else if (/cita|agenda|reun/.test(t)) r = 'Tengo disponible el jueves 10:00 y el viernes 15:00. ¿Cuál te sirve?';
      else if (/factura/.test(t)) r = 'Factura FV-2281 emitida el 3 de este mes por $2.480.000, estado: pagada. Te la reenvío al correo registrado.';
      else if (/servicio|hacen/.test(t)) r = 'Trabajamos en analítica de datos, automatización de flujos, agentes de IA y desarrollo de dashboards. ¿Cuál te interesa?';
      const typing = add('bot', 'escribiendo…');
      typing.classList.add('msg--typing');
      timer = setTimeout(() => { typing.remove(); add('bot', r); }, 800);
    }
    function send(q) {
      if (!q.trim()) return;
      add('me', q);
      form.q.value = '';
      reply(q);
    }
    function reset() { clearTimeout(timer); log.innerHTML = ''; add('bot', hello); }

    form.addEventListener('submit', (e) => { e.preventDefault(); send(form.q.value); });
    $$('[data-suggest]', root).forEach((b) => b.addEventListener('click', () => send(b.textContent)));
    $('[data-reset]', root).addEventListener('click', reset);
    reset();
  }

  /* ================= PÁGINAS ================= */

  /* Inicio: casos */
  function initCases() {
    const root = $('[data-cases]');
    if (!root) return;
    const cases = [
      { name: 'Dashboards PMO', sector: 'Construcción · PMO', img: 'assets/img/caso-pmo.jpg', text: 'Consolidamos avance, costo y cronograma de todos los proyectos en un tablero único que se alimenta solo desde las hojas y el ERP.', tags: ['Python', 'ETL', 'Dashboard'], done: ['Un tablero único para todos los proyectos', 'Carga automática desde hojas de cálculo y ERP', 'Alertas cuando un proyecto se desvía del cronograma'] },
      { name: 'Automatización n8n', sector: 'Operaciones', img: 'assets/img/caso-n8n.png', text: 'Flujos que integran CRM, correo y base de datos, con alertas y reintentos automáticos cuando una fuente falla.', tags: ['n8n', 'APIs', 'Webhooks'], done: ['CRM, correo y base de datos conectados', 'Reintentos automáticos ante fallas', 'Ejecución desatendida 24/7 con registro'] },
      { name: 'Becas Centenario', sector: 'Sector social', img: 'assets/img/caso-becas.png', text: 'Plataforma de gestión del programa: postulaciones en línea, seguimiento por etapas y reportes para el comité.', tags: ['Web', 'Supabase', 'Reportes'], done: ['Postulaciones 100% en línea', 'Seguimiento de cada becario por etapas', 'Reportes listos para el comité'] }
    ];
    const tabs = $('[data-cases-tabs]', root);
    tabs.innerHTML = cases.map((c) => `<button type="button" class="pill">${esc(c.name)}</button>`).join('');
    const body = $('[data-cases-body]', root);
    const img = $('[data-cases-img]', root);

    function render(i) {
      const c = cases[i];
      $('[data-f="sector"]', body).textContent = c.sector;
      $('[data-f="name"]', body).textContent = c.name;
      $('[data-f="text"]', body).textContent = c.text;
      $('[data-f="tags"]', body).innerHTML = c.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('');
      $('[data-f="done"]', root).innerHTML = c.done.map((d) => `<div class="check"><i class="ph-light ph-check"></i><span>${esc(d)}</span></div>`).join('');
    }
    function swapImg(i) {
      img.classList.add('is-swapping');
      setTimeout(() => { img.src = cases[i].img; img.alt = cases[i].name; img.onload = () => img.classList.remove('is-swapping'); }, 250);
    }
    choice($$('.pill', tabs), (i) => { swap(body, () => render(i)); swapImg(i); });
    render(0);
  }

  /* Servicios: selector de demos */
  function initDemoSwitcher() {
    const root = $('[data-demos]');
    if (!root) return;
    const desc = $('[data-demos-desc]', root);
    const panes = $$('[data-pane]', root);
    const texts = [
      'Un tablero de operación con tres indicadores. Cambia de métrica y pasa el cursor sobre las barras para leer cada mes.',
      'Un flujo de cuatro etapas. Haz clic en cada paso para ver qué hace, o ejecútalo completo y observa el recorrido.',
      'Un agente de atención conectado a pedidos y agenda. Escríbele o usa una de las preguntas sugeridas.'
    ];
    choice($$('[data-demos-tabs] .pill', root), (i) => {
      swap(desc, () => { desc.textContent = texts[i]; });
      panes.forEach((p, j) => { p.hidden = i !== j; });
      const pane = panes[i];
      if (!reduced) pane.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.22,1,.36,1)' });
    });
  }

  /* Servicios: proyectos */
  function initProjects() {
    const root = $('[data-projects]');
    if (!root) return;
    const projects = [
      { name: 'Madetableros', type: 'Sitio corporativo', icon: 'ph-storefront', url: 'madetableros.com.co', link: 'https://madetableros.com.co/', img: 'assets/img/proy-madetableros.png', text: 'Sitio institucional con catálogo de productos y captación de contactos comerciales.', blocks: [['ph-image-square', 'Portada y propuesta de valor', '60%'], ['ph-squares-four', 'Catálogo por categorías', '80%'], ['ph-envelope-simple', 'Formulario de cotización', '45%']] },
      { name: 'Amor por Medellín', type: 'Portal institucional', icon: 'ph-heart', url: 'fundacionamorpormedellin.com', link: 'https://fundacionamorpormedellin.com/', img: 'assets/img/proy-amor.png', text: 'Portal de fundación con programas, convocatorias y canal de donaciones.', blocks: [['ph-users-three', 'Programas sociales', '70%'], ['ph-hand-heart', 'Donaciones en línea', '55%'], ['ph-newspaper', 'Noticias y convocatorias', '65%']] },
      { name: 'Rotary Medellín', type: 'Web informativa', icon: 'ph-globe-hemisphere-west', url: 'rotaryclubmedellin.org', link: 'https://www.rotaryclubmedellin.org/', img: 'assets/img/proy-rotary.png', text: 'Sitio informativo con agenda de actividades, proyectos y noticias del club.', blocks: [['ph-calendar-dots', 'Agenda de sesiones', '75%'], ['ph-projector-screen', 'Proyectos del club', '60%'], ['ph-article', 'Noticias', '50%']] },
      { name: 'Becas Centenario', type: 'Gestión de programas', icon: 'ph-graduation-cap', url: 'becasdelcentenariorotario.org', link: 'https://www.becasdelcentenariorotario.org/', img: 'assets/img/caso-becas.png', text: 'Plataforma de postulación y seguimiento del programa de becas, con reportes para el comité.', blocks: [['ph-file-text', 'Formulario de postulación', '85%'], ['ph-list-checks', 'Seguimiento por etapas', '70%'], ['ph-chart-pie-slice', 'Reportes del comité', '55%']] },
      { name: 'Dashboards PMO', type: 'Dashboard', icon: 'ph-squares-four', url: 'app.interno/pmo', link: '', img: 'assets/img/caso-pmo.jpg', text: 'Indicadores de proyecto en tiempo real: avance, costo y cronograma consolidados.', blocks: [['ph-gauge', 'Avance por proyecto', '90%'], ['ph-currency-circle-dollar', 'Ejecución presupuestal', '65%'], ['ph-warning-circle', 'Alertas de desviación', '40%']] },
      { name: 'Panel n8n', type: 'Automatización', icon: 'ph-flow-arrow', url: 'app.interno/flujos', link: '', img: 'assets/img/caso-n8n.png', text: 'Monitoreo de flujos automatizados con analítica de ejecuciones y reintentos.', blocks: [['ph-play-circle', 'Ejecuciones del día', '80%'], ['ph-arrows-clockwise', 'Reintentos automáticos', '35%'], ['ph-bell-ringing', 'Alertas a responsables', '50%']] }
    ];
    const list = $('[data-projects-list]', root);
    list.innerHTML = projects.map((p) => `
      <button type="button" class="list-btn">
        <i class="ph-light ${p.icon}"></i>
        <span><span class="list-btn__title">${esc(p.name)}</span><span class="list-btn__meta">${esc(p.type)}</span></span>
      </button>`).join('');
    const url = $('[data-f="url"]', root), img = $('[data-f="img"]', root), body = $('[data-f="body"]', root);
    function render(i) {
      const p = projects[i];
      url.textContent = p.url;
      $('[data-f="blocks"]', root).innerHTML = p.blocks.map((b) => `<div class="block-row"><i class="ph-light ${b[0]}"></i><span>${esc(b[1])}</span><span class="meter" style="width:${b[2]}"></span></div>`).join('');
      $('[data-f="text"]', root).textContent = p.text;
      const link = $('[data-f="link"]', root);
      link.hidden = !p.link;
      if (p.link) link.href = p.link;
    }
    choice($$('.list-btn', list), (i) => {
      img.classList.add('is-swapping');
      setTimeout(() => { img.src = projects[i].img; img.alt = projects[i].name; img.onload = () => img.classList.remove('is-swapping'); }, 250);
      swap(body, () => render(i));
    });
    render(0);
  }

  /* Arquitectura: capas */
  function initLayers() {
    const root = $('[data-layers]');
    if (!root) return;
    const layers = [
      { name: 'Fuentes de datos', level: 'Capa 1', icon: 'ph-database', text: 'Todo lo que ya existe en la empresa: bases de datos, hojas de cálculo, correo, documentos escaneados y APIs de terceros.', points: ['Conectores con credenciales aisladas por fuente', 'Lectura incremental para no recargar los sistemas', 'Registro de qué se leyó y cuándo'], tags: ['PostgreSQL', 'Google Sheets', 'APIs REST'] },
      { name: 'Orquestación', level: 'Capa 2', icon: 'ph-flow-arrow', text: 'El motor que decide qué corre, cuándo y en qué orden. Cada ejecución queda registrada con su resultado.', points: ['Reintentos automáticos ante fallas de red', 'Colas para no saturar servicios externos', 'Alertas al responsable cuando algo se detiene'], tags: ['n8n', 'Webhooks', 'Cron'] },
      { name: 'Datos y modelos', level: 'Capa 3', icon: 'ph-brain', text: 'Donde vive la lógica analítica: transformaciones, reglas de negocio y modelos de predicción o clasificación.', points: ['Versionado de datos y de modelos', 'Umbral de confianza con paso a revisión humana', 'Monitoreo de deriva y reentrenamiento'], tags: ['Python', 'scikit-learn', 'LLMs'] },
      { name: 'Aplicación', level: 'Capa 4', icon: 'ph-squares-four', text: 'La interfaz con la que trabaja tu equipo: dashboards, formularios, portales y canales de atención.', points: ['Accesos por rol y registro de auditoría', 'Tableros con la fuente de cada número', 'Atención integrada a WhatsApp y correo'], tags: ['Supabase', 'Web dashboards', 'Chatwoot'] },
      { name: 'Infraestructura', level: 'Capa 5', icon: 'ph-hard-drives', text: 'Cloudflare (Workers y R2) o servidores dedicados con contenedores, con respaldos programados y monitoreo de disponibilidad.', points: ['Ambientes separados de pruebas y producción', 'Despliegues reversibles', 'Cifrado en tránsito y en reposo'], tags: ['Cloudflare', 'GNU/Linux', 'Docker', 'Dokploy'] }
    ];
    const list = $('[data-layers-list]', root);
    list.innerHTML = layers.map((l) => `
      <button type="button" class="list-btn" style="padding:15px 18px">
        <i class="ph-light ${l.icon}" style="font-size:19px"></i>
        <span class="list-btn__title">${esc(l.name)}</span>
        <span class="list-btn__aside">${esc(l.level)}</span>
      </button>`).join('');
    const panel = $('[data-layers-panel]', root);
    function render(i) {
      const l = layers[i];
      $('[data-f="level"]', panel).textContent = l.level;
      $('[data-f="name"]', panel).textContent = l.name;
      $('[data-f="text"]', panel).textContent = l.text;
      $('[data-f="points"]', panel).innerHTML = l.points.map((p) => `<div class="check" style="box-shadow:none;padding:0"><i class="ph-light ph-check"></i><span>${esc(p)}</span></div>`).join('');
      $('[data-f="tags"]', panel).innerHTML = l.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('');
    }
    choice($$('.list-btn', list), (i) => swap(panel, () => render(i)));
    render(0);
  }

  /* Arquitectura: metodologías */
  function initMethods() {
    const root = $('[data-methods]');
    if (!root) return;
    const methods = [
      { name: 'Scrum', use: 'Entrega de producto', text: 'Sprints de dos semanas, backlog priorizado con el cliente y demo al cierre de cada ciclo. El alcance se ajusta sobre lo que ya funciona.', out: 'backlog, demo quincenal, informe de sprint', phases: ['Refinamiento del backlog', 'Planeación del sprint', 'Desarrollo y seguimiento diario', 'Demo y retrospectiva'] },
      { name: 'Kanban', use: 'Soporte y flujo continuo', text: 'Para operación y mantenimiento: tablero con límites de trabajo en curso y tiempos de respuesta acordados.', out: 'tablero compartido, SLA de atención', phases: ['Ingreso y clasificación', 'En curso con límite de WIP', 'Revisión', 'Cerrado y medido'] },
      { name: 'CRISP-DM', use: 'Proyectos de datos', text: 'Entendimiento del negocio y de los datos, preparación, modelado, evaluación y despliegue. Nada se modela antes de entender el proceso.', out: 'informe de datos, modelo evaluado, plan de despliegue', phases: ['Entendimiento del negocio', 'Entendimiento y preparación de datos', 'Modelado', 'Evaluación y despliegue'] },
      { name: 'MLOps y DevOps', use: 'Modelos en producción', text: 'Versionado de datos y modelos, integración y despliegue continuos, monitoreo de deriva y reentrenamiento programado.', out: 'pipeline CI/CD, tablero de monitoreo', phases: ['Versionado de datos y código', 'Integración continua y pruebas', 'Despliegue automatizado', 'Monitoreo y reentrenamiento'] },
      { name: 'PMI / PMBOK', use: 'Gestión de proyectos', text: 'Para contratos con entidades y organizaciones que exigen acta de constitución, cronograma formal y control de cambios.', out: 'acta, cronograma, matriz de riesgos', phases: ['Inicio y acta de constitución', 'Planeación y cronograma', 'Ejecución y control de cambios', 'Cierre y lecciones aprendidas'] },
      { name: 'Ley 1581 / ISO 27001', use: 'Protección de datos', text: 'Tratamiento de datos personales conforme a la norma colombiana: autorización, finalidad, control de acceso y cifrado en tránsito y reposo.', out: 'política de tratamiento, registro de accesos', phases: ['Inventario de datos personales', 'Autorización y finalidad', 'Controles de acceso y cifrado', 'Revisión periódica'] }
    ];
    const tabs = $('[data-methods-tabs]', root);
    tabs.innerHTML = methods.map((m) => `<button type="button" class="pill">${esc(m.name)}</button>`).join('');
    const panel = $('[data-methods-panel]', root);
    function render(i) {
      const m = methods[i];
      $('[data-f="use"]', panel).textContent = m.use;
      $('[data-f="name"]', panel).textContent = m.name;
      $('[data-f="text"]', panel).textContent = m.text;
      $('[data-f="out"]', panel).textContent = m.out;
      $('[data-f="phases"]', panel).innerHTML = m.phases.map((p, j) => `<div class="phase"><span class="phase__num">0${j + 1}</span><span class="phase__label">${esc(p)}</span><span class="phase__dot"></span></div>`).join('');
    }
    choice($$('.pill', tabs), (i) => swap(panel, () => render(i)));
    render(0);
  }

  /* Arquitectura: ecosistema */
  function initStack() {
    const root = $('[data-stack]');
    if (!root) return;
    const out = $('[data-stack-detail]', root);
    const def = out.textContent;
    $$('.tool', root).forEach((t) => {
      const show = () => { out.textContent = t.dataset.detail; };
      const hide = () => { out.textContent = def; };
      t.addEventListener('mouseenter', show);
      t.addEventListener('focus', show);
      t.addEventListener('mouseleave', hide);
      t.addEventListener('blur', hide);
    });
  }

  /* Contacto: formulario */
  function initContact() {
    const form = $('[data-contact]');
    if (!form) return;
    const topics = $$('[data-topic]', form);
    topics.forEach((b) => b.addEventListener('click', () => {
      const on = b.classList.toggle('is-active');
      b.setAttribute('aria-pressed', String(on));
    }));
    const wrap = form.parentElement;
    const done = $('[data-contact-done]', wrap);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const data = {
        nombre: (f.get('nombre') || '').toString().trim(),
        correo: (f.get('correo') || '').toString().trim(),
        telefono: (f.get('telefono') || '').toString().trim(),
        temas: topics.filter((b) => b.classList.contains('is-active')).map((b) => b.textContent).join(', '),
        mensaje: (f.get('mensaje') || '').toString().trim()
      };
      const btn = $('button[type="submit"]', form);
      btn.disabled = true;
      btn.textContent = 'Enviando…';
      let sent = false;
      if (FORM_ENDPOINT) {
        try {
          const payload = {
            name: data.nombre, email: data.correo, phone: data.telefono, topics: data.temas, message: data.mensaje,
            page: location.pathname, sid, ...utm, website: (f.get('website') || '').toString()
          };
          const r = await fetch(FORM_ENDPOINT, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(payload) });
          sent = r.ok;
        } catch (_) { sent = false; }
      }
      if (!sent) {
        const body = `Nombre y empresa: ${data.nombre}\nCorreo: ${data.correo}\nWhatsApp: ${data.telefono || '-'}\nNecesito: ${data.temas || '-'}\n\n${data.mensaje}`;
        location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Diagnóstico — ' + data.nombre)}&body=${encodeURIComponent(body)}`;
      }
      $('[data-f="name"]', done).textContent = data.nombre.split(/[\s·]+/)[0] || '';
      $('[data-f="mail"]', done).textContent = data.correo || 'tu correo';
      $('[data-f="how"]', done).textContent = sent
        ? 'Recibimos tu mensaje.'
        : 'Abrimos tu correo con el mensaje listo para enviar; si no se abrió, escríbenos a hola@diwilo.com.';
      form.hidden = true;
      done.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Enviar mensaje';
    });
    $('[data-contact-reset]', wrap)?.addEventListener('click', () => {
      form.reset();
      topics.forEach((b) => { b.classList.remove('is-active'); b.setAttribute('aria-pressed', 'false'); });
      done.hidden = true;
      form.hidden = false;
    });
  }

  /* Contacto: calculadora */
  function initCalc() {
    const root = $('[data-calc]');
    if (!root) return;
    const inputs = $$('input[type="range"]', root);
    const hoursEl = $('[data-f="hours"]', root), daysEl = $('[data-f="days"]', root);
    let shown = 0, raf;
    function animateTo(target) {
      cancelAnimationFrame(raf);
      const from = shown, t0 = performance.now(), dur = reduced ? 1 : 500;
      const tick = (now) => {
        const k = Math.min(1, (now - t0) / dur);
        shown = from + (target - from) * (1 - Math.pow(1 - k, 3));
        hoursEl.textContent = Math.round(shown) + ' h';
        daysEl.textContent = Math.round(shown / 8) + ' jornadas';
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    function update() {
      const v = {};
      inputs.forEach((i) => {
        v[i.name] = Number(i.value);
        i.style.setProperty('--p', ((i.value - i.min) / (i.max - i.min)) * 100 + '%');
        $(`[data-out="${i.name}"]`, root).textContent = i.value + (i.dataset.unit || '');
      });
      animateTo(v.personas * v.horas * 4.3 * (v.pct / 100));
    }
    inputs.forEach((i) => i.addEventListener('input', update));
    inputs.forEach((i) => i.style.setProperty('--p', ((i.value - i.min) / (i.max - i.min)) * 100 + '%'));
    onceVisible(root, update, 0.4);
  }

  /* ---------------- WhatsApp con el resumen de la conversación ---------------- */
  // En las respuestas del chat, los links de WhatsApp y el número abren WhatsApp con un resumen
  // de lo hablado (lo genera la IA en /api/chat/handoff), para no tener que repetir todo.
  const chatLinkify = (t) => esc(t)
    .replace(/https?:\/\/(?:api\.)?wa\.me\/[^\s<]*/g, '\u0001')
    .replace(/(?:\+?57[\s-]?)?305[\s-]?384[\s-]?0193/g, '\u0002')
    .replace(/(https?:\/\/[^\s<\u0001\u0002]+[^\s<.,;:!?)\u0001\u0002])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
    .replace(/([\w.+-]+@[\w-]+\.[\w.]+)/g, '<a href="mailto:$1">$1</a>')
    .replace(/\u0001/g, `<a href="https://wa.me/${WHATSAPP}" data-wa-handoff>abrir WhatsApp</a>`)
    .replace(/\u0002/g, `<a href="https://wa.me/${WHATSAPP}" data-wa-handoff>+57 320 744 5260</a>`);
  const HANDOFF_BTN = `<button type="button" class="wa-handoff" data-wa-handoff><i class="ph-light ph-whatsapp-logo"></i><span><b>Seguir por WhatsApp</b><small>Enviamos el resumen de esta conversación</small></span></button>`;

  async function openHandoff(el) {
    if (el.dataset.busy) return;
    el.dataset.busy = '1';
    const label = el.querySelector('b');
    const before = label ? label.textContent : '';
    if (label) label.textContent = 'Preparando WhatsApp…';
    // La ventana se abre en el clic (si no, el navegador la bloquea) y luego se lleva a WhatsApp
    const w = window.open('', '_blank');
    if (w) { try { w.document.write('<p style="font:16px system-ui;padding:24px;color:#555">Preparando WhatsApp con el resumen de tu conversación…</p>'); } catch (_) { /* sin acceso */ } }
    let url = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Hola Diwilo, vengo del chat de diwilo.com. Quiero información sobre sus servicios.')}`;
    try {
      const r = await fetch(API_BASE + '/api/chat/handoff', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ sid, page: location.pathname }) });
      const d = await r.json();
      if (d.url) url = d.url;
    } catch (_) { /* se usa el mensaje general */ }
    if (w && !w.closed) w.location.href = url; else location.href = url;
    if (label) label.textContent = before;
    delete el.dataset.busy;
  }
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-wa-handoff]');
    if (!el) return;
    e.preventDefault();
    openHandoff(el);
  });

  /* ---------------- Botones flotantes: WhatsApp + chat IA ---------------- */
  function initFab() {
    // Se prenden, apagan y ajustan en Sitio web → Avisos y formulario (window.DW_SITIO); sin configurar, los dos activos
    const CFG = window.DW_SITIO || {}, WA_ON = CFG.wa ? CFG.wa.activo !== false : true, IA_ON = CFG.chat ? CFG.chat.activo !== false : true;
    const WA_NUM = (CFG.wa && CFG.wa.numero) || WHATSAPP, WA_MSG = (CFG.wa && CFG.wa.mensaje) || 'Hola, quiero información sobre sus servicios';
    if (!WA_ON && !IA_ON) return;
    const HELLO = '¡Hola! Soy el asistente de Diwilo. Te cuento sobre automatización, datos y agentes de IA, o te ayudo a agendar un diagnóstico sin costo. ¿En qué te ayudo?';
    const wrap = document.createElement('div');
    wrap.className = 'fab';
    wrap.innerHTML = `${IA_ON ? `
      <section class="chatbox" role="dialog" aria-label="Chat con el asistente de Diwilo" aria-hidden="true">
        <header class="chatbox__head">
          <span class="chatbox__avatar"><img src="/assets/img/brand/logo-mark.svg" alt="" width="20" height="20"><span class="fab__dot"></span></span>
          <div><p class="chatbox__title">Asistente Diwilo</p><p class="chatbox__sub">IA · responde al instante</p></div>
          <button type="button" class="chatbox__close" aria-label="Cerrar chat"><i class="ph-light ph-x"></i></button>
        </header>
        <div class="chatbox__log" aria-live="polite"></div>
        <div class="chatbox__foot">
          <div class="chatbox__sugg">
            ${['¿Qué servicios ofrecen?', '¿Cuánto cuesta?', 'Quiero automatizar un proceso', 'Agendar diagnóstico'].map((s) => `<button type="button" class="pill">${s}</button>`).join('')}
          </div>
          <form class="chatbox__form">
            <label class="sr-only" for="fab-q">Tu mensaje</label>
            <input id="fab-q" class="input" name="q" placeholder="Escribe tu pregunta…" autocomplete="off" maxlength="1000">
            <button type="submit" class="btn btn--solid" aria-label="Enviar"><i class="ph-light ph-paper-plane-tilt"></i></button>
          </form>
          <p class="chatbox__note">Asistente con IA · <a href="https://wa.me/${WHATSAPP}" data-wa-handoff>hablar con una persona</a></p>
        </div>
      </section>` : ''}${WA_ON ? `
      <a class="fab__btn fab__btn--wa" href="https://wa.me/${WA_NUM}?text=${encodeURIComponent(WA_MSG)}" ${CFG.wa && CFG.wa.numero ? 'target="_blank" rel="noopener"' : 'data-wa-handoff'} aria-label="Escribir por WhatsApp">
        <i class="ph-light ph-whatsapp-logo"></i><span class="fab__label">WhatsApp</span>
      </a>` : ''}${IA_ON ? `
      <button type="button" class="fab__btn fab__btn--ai" aria-label="Abrir chat con IA" aria-expanded="false">
        <i class="ph-light ph-chats-teardrop"></i><span class="fab__label">Pregúntale a la IA</span>
      </button>` : ''}`;
    document.body.appendChild(wrap);
    if (!IA_ON) return;

    const box = $('.chatbox', wrap), log = $('.chatbox__log', wrap), form = $('.chatbox__form', wrap);
    const toggle = $('.fab__btn--ai', wrap), input = form.q;
    let history = session.get('dwl_chat') || [];
    let busy = false, opened = false;

    function add(role, text, save = true, handoff = false) {
      const m = document.createElement('div');
      m.className = `msg msg--${role === 'user' ? 'me' : 'bot'}`;
      m.innerHTML = chatLinkify(text);
      log.appendChild(m);
      if (handoff) { $$('.wa-handoff', log).forEach((b) => b.remove()); log.insertAdjacentHTML('beforeend', HANDOFF_BTN); }
      log.scrollTop = log.scrollHeight;
      if (save) { history.push({ role, text, handoff }); session.set('dwl_chat', history.slice(-40)); }
    }
    function render() {
      log.innerHTML = '';
      add('assistant', HELLO, false);
      history.forEach((m) => add(m.role, m.text, false, m.handoff));
    }
    function setOpen(open) {
      wrap.classList.toggle('is-open', open);
      box.setAttribute('aria-hidden', String(!open));
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Cerrar chat' : 'Abrir chat con IA');
      $('i', toggle).className = open ? 'ph-light ph-x' : 'ph-light ph-chats-teardrop';
      if (open) {
        if (!opened) { opened = true; render(); track('chat_open'); }
        setTimeout(() => input.focus({ preventScroll: true }), 250);
      }
    }
    async function send(text) {
      text = text.trim();
      if (!text || busy) return;
      busy = true;
      add('user', text);
      input.value = '';
      const typing = document.createElement('div');
      typing.className = 'msg msg--bot';
      typing.innerHTML = '<span class="typing"><span></span><span></span><span></span></span>';
      log.appendChild(typing);
      log.scrollTop = log.scrollHeight;
      let reply, handoff = false;
      try {
        const r = await fetch(API_BASE + '/api/chat', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ sid, message: text, page: location.pathname }) });
        const d = await r.json();
        reply = d.reply; handoff = !!d.handoff;
      } catch (_) { /* respuesta de respaldo abajo */ }
      typing.remove();
      add('assistant', reply || `No pude conectarme ahora. Toca «Seguir por WhatsApp» o escríbenos a ${CONTACT_EMAIL}.`, true, handoff || !reply);
      busy = false;
    }

    toggle.addEventListener('click', () => setOpen(!wrap.classList.contains('is-open')));
    $('.chatbox__close', wrap).addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && wrap.classList.contains('is-open')) setOpen(false); });
    form.addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
    $$('.chatbox__sugg .pill', wrap).forEach((b) => b.addEventListener('click', () => send(b.textContent)));
    // Cualquier enlace del sitio con data-open-chat abre el asistente
    document.addEventListener('click', (e) => { if (e.target.closest('[data-open-chat]')) { e.preventDefault(); setOpen(true); } });
  }

  /* ---------------- WebMCP: herramientas del sitio para agentes en el navegador ---------------- */
  function initWebMCP() {
    const mc = document.modelContext || navigator.modelContext;
    if (!mc || typeof mc.registerTool !== 'function') return;
    const text = (t) => ({ content: [{ type: 'text', text: t }] });
    const post = async (path, body) => {
      const r = await fetch(API_BASE + path, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body) });
      return r.json();
    };
    const pages = { inicio: '/', servicios: '/servicios', arquitectura: '/arquitectura', contacto: '/contacto', api: '/docs/api' };
    const tools = [
      {
        name: 'preguntar_a_diwilo',
        description: 'Pregunta al asistente de Diwilo sobre servicios de datos, automatización, agentes de IA, precios o tiempos.',
        inputSchema: { type: 'object', properties: { pregunta: { type: 'string', description: 'La pregunta en lenguaje natural' } }, required: ['pregunta'] },
        execute: async ({ pregunta }) => text((await post('/api/chat', { sid, message: String(pregunta).slice(0, 1000), page: location.pathname })).reply || 'Sin respuesta')
      },
      {
        name: 'ir_a_pagina',
        description: 'Abre una sección del sitio de Diwilo.',
        inputSchema: { type: 'object', properties: { pagina: { type: 'string', enum: Object.keys(pages) } }, required: ['pagina'] },
        execute: async ({ pagina }) => { location.href = pages[pagina] || '/'; return text(`Abriendo ${pagina}`); }
      }
    ];
    // En /contacto el formulario ya se expone de forma declarativa con el mismo nombre
    if (!document.querySelector('form[toolname="solicitar_diagnostico"]')) {
      tools.push({
        name: 'solicitar_diagnostico',
        description: 'Envía a Diwilo una solicitud de diagnóstico de automatización (sin costo). Úsala solo con el consentimiento de la persona.',
        inputSchema: {
          type: 'object',
          properties: {
            nombre: { type: 'string', description: 'Nombre y empresa' },
            correo: { type: 'string', format: 'email', description: 'Correo de contacto' },
            telefono: { type: 'string', description: 'WhatsApp (opcional)' },
            necesidad: { type: 'string', description: 'Proceso que quiere automatizar' }
          },
          required: ['nombre', 'correo', 'necesidad']
        },
        execute: async (a) => {
          const r = await post('/api/lead', { name: a.nombre, email: a.correo, phone: a.telefono, message: a.necesidad, topics: 'Diagnóstico (WebMCP)', page: location.pathname, sid, via: 'webmcp', ...utm });
          return text(r.ok ? `Solicitud recibida. Diwilo responderá a ${a.correo} en menos de 24 horas hábiles.` : `No se pudo enviar: ${r.error || 'error'}`);
        }
      });
    }
    tools.forEach((tool) => { try { Promise.resolve(mc.registerTool(tool)).catch(() => {}); } catch (_) { /* navegador sin soporte completo */ } });
  }

  /* ---------------- Modal: ¿qué app te interesa? ---------------- */
  const APPS = [
    { key: 'Pedidos', icon: 'ph-storefront', text: 'Restaurantes, bares y mostrador: mesas, comandas, inventario y cuentas por cobrar.' },
    { key: 'Nutrición', icon: 'ph-heartbeat', text: 'Consultorios de nutrición: pacientes, consultas, medidas, agenda y archivos.' },
    { key: 'Citas', icon: 'ph-calendar-check', text: 'Reservas en línea para tu negocio: agenda, servicios, personal y recordatorios.' },
    { key: 'Residentes', icon: 'ph-buildings', text: 'Propiedad horizontal: cartera, PQRS, reservas, portal de propietarios y asistente IA.' },
    { key: 'Academia', icon: 'ph-graduation-cap', text: 'Academias y centros de formación: cursos, matrículas, cuotas, docentes y notas.' }
  ];
  function initAppsModal() {
    const modal = document.createElement('div');
    modal.className = 'apps-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'apps-title');
    modal.innerHTML = `
      <div class="apps-dialog">
        <button type="button" class="apps-close" aria-label="Cerrar"><i class="ph-light ph-x"></i></button>
        <div data-step="pick">
          <h2 id="apps-title">¿Qué app te interesa?</h2>
          <p>Elige una o varias. Te mostramos una demo y te ayudamos a empezar; las administramos por ti.</p>
          <div class="apps-grid">${APPS.map((a) => `
            <button type="button" class="app-card" data-app="${a.key}" aria-pressed="false">
              <span class="app-card__check"><i class="ph-light ph-check"></i></span>
              <span class="app-card__icon"><i class="ph-light ${a.icon}"></i></span>
              <b>${a.key}</b><span>${a.text}</span>
            </button>`).join('')}</div>
          <form class="apps-form" novalidate>
            <div class="row-2">
              <div class="field"><label for="ap-name">Nombre y negocio</label><input class="input" id="ap-name" name="name" required autocomplete="name" placeholder="Ana · Restaurante La 70"></div>
              <div class="field"><label for="ap-mail">Correo</label><input class="input" id="ap-mail" name="email" type="email" required autocomplete="email" placeholder="ana@negocio.com"></div>
              <div class="field"><label for="ap-wa">WhatsApp (opcional)</label><input class="input" id="ap-wa" name="phone" type="tel" autocomplete="tel" placeholder="+57 300 000 0000"></div>
              <div class="field"><label for="ap-msg">¿Algo que debamos saber? (opcional)</label><input class="input" id="ap-msg" name="message" placeholder="Tengo 2 sedes, 8 empleados…"></div>
            </div>
            <div class="apps-actions">
              <span class="muted" style="font-size:12px" data-apps-hint>Elige al menos una app.</span>
              <button type="submit" class="btn btn--primary">Quiero una demo <i class="ph-light ph-arrow-right"></i></button>
            </div>
          </form>
        </div>
        <div class="apps-done" data-step="done" hidden>
          <i class="ph-light ph-check"></i>
          <h2 style="margin:0">¡Listo!</h2>
          <p class="muted" style="margin:0;max-width:44ch">Te escribimos en menos de 24 horas hábiles con la demo de <b data-apps-chosen style="color:var(--hi);font-weight:500"></b>.</p>
          <a class="btn btn--sm" href="https://wa.me/${WHATSAPP}" target="_blank" rel="noopener"><i class="ph-light ph-whatsapp-logo"></i>¿Prefieres hablar ya? WhatsApp</a>
        </div>
      </div>`;
    document.body.appendChild(modal);
    const chosen = new Set();
    const form = $('.apps-form', modal), hint = $('[data-apps-hint]', modal);
    let lastFocus = null;

    const open = (preset) => {
      lastFocus = document.activeElement;
      if (preset && APPS.some((a) => a.key === preset)) { chosen.clear(); chosen.add(preset); }
      sync();
      $('[data-step="pick"]', modal).hidden = false; $('[data-step="done"]', modal).hidden = true;
      modal.classList.add('is-open');
      document.documentElement.style.overflow = 'hidden';
      setTimeout(() => $('.app-card', modal).focus({ preventScroll: true }), 50);
      track('apps_open', { label: preset || '' });
      hideNudge(true);
    };
    const close = () => {
      modal.classList.remove('is-open');
      document.documentElement.style.overflow = '';
      if (lastFocus) lastFocus.focus({ preventScroll: true });
    };
    function sync() {
      $$('.app-card', modal).forEach((c) => { const on = chosen.has(c.dataset.app); c.classList.toggle('is-on', on); c.setAttribute('aria-pressed', String(on)); });
      hint.textContent = chosen.size ? `Seleccionaste: ${[...chosen].join(', ')}` : 'Elige al menos una app.';
    }
    $$('.app-card', modal).forEach((c) => c.addEventListener('click', () => {
      chosen.has(c.dataset.app) ? chosen.delete(c.dataset.app) : chosen.add(c.dataset.app);
      sync();
    }));
    $('.apps-close', modal).addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal.classList.contains('is-open')) close(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!chosen.size) { hint.textContent = 'Elige al menos una app arriba.'; hint.style.color = 'var(--lilac)'; return; }
      const f = new FormData(form);
      const email = String(f.get('email') || '').trim();
      if (!String(f.get('name') || '').trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { hint.textContent = 'Escribe tu nombre y un correo válido.'; hint.style.color = 'var(--lilac)'; return; }
      const btn = $('button[type="submit"]', form); btn.disabled = true;
      const apps = [...chosen].join(', ');
      try {
        const r = await fetch(API_BASE + '/api/lead', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({
          name: f.get('name'), email, phone: f.get('phone'), message: f.get('message') || `Interesado en: ${apps}`,
          topics: `Apps: ${apps}`, page: location.pathname, sid, via: 'apps', ...utm }) });
        if (!r.ok) throw new Error();
        $('[data-apps-chosen]', modal).textContent = apps;
        $('[data-step="pick"]', modal).hidden = true; $('[data-step="done"]', modal).hidden = false;
        local.set('dwl_apps_done', 1);
        form.reset(); chosen.clear();
      } catch (_) {
        hint.textContent = 'No pudimos enviarlo. Escríbenos por WhatsApp.'; hint.style.color = 'var(--lilac)';
      }
      btn.disabled = false;
    });
    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-open-apps]');
      if (t) { e.preventDefault(); open(t.dataset.openApps); }
    });
    window.dwlOpenApps = open;
  }

  // Aviso discreto en los artículos: aparece una sola vez tras leer más de la mitad
  let nudge = null;
  function hideNudge(forever) { if (nudge) nudge.classList.remove('is-on'); if (forever) local.set('dwl_apps_nudge', 1); }
  function initAppsNudge() {
    const body = $('#post-body');
    if (!body || local.get('dwl_apps_nudge') || local.get('dwl_apps_done')) return;
    nudge = document.createElement('div');
    nudge.className = 'apps-nudge';
    nudge.setAttribute('role', 'status');
    nudge.innerHTML = `<span class="icon-circle icon-circle--sm" style="width:40px;height:40px"><i class="ph-light ph-squares-four"></i></span>
      <p><b>¿Quieres tu app en semanas?</b>Mira ejemplos de lo que ya funciona.</p>
      <button type="button" class="btn btn--primary btn--sm" data-open-apps>Ver</button>
      <button type="button" class="x" aria-label="No mostrar más"><i class="ph-light ph-x"></i></button>`;
    document.body.appendChild(nudge);
    $('.x', nudge).addEventListener('click', () => hideNudge(true));
    let shown = false;
    addEventListener('scroll', () => {
      if (shown) return;
      const r = body.getBoundingClientRect();
      if (r.top + r.height * 0.55 < innerHeight) { shown = true; setTimeout(() => nudge.classList.add('is-on'), 400); }
    }, { passive: true });
  }

  /* ---------------- Artículos del blog: índice activo, avance y copiar enlace ---------------- */
  function initPost() {
    const body = $('#post-body');
    if (!body) return;
    const links = $$('.toc a');
    const heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);
    const bar = $('.toc-progress i');
    const update = () => {
      const r = body.getBoundingClientRect();
      if (bar) bar.style.width = Math.min(100, Math.max(0, ((innerHeight * 0.3 - r.top) / r.height) * 100)) + '%';
      let cur = heads[0];
      heads.forEach((h) => { if (h.getBoundingClientRect().top < innerHeight * 0.3) cur = h; });
      links.forEach((a) => a.classList.toggle('is-active', cur && a.hash === '#' + cur.id));
    };
    addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
    update();
    document.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-copy-link]'); if (!b) return;
      try { await navigator.clipboard.writeText(b.dataset.copyLink); b.innerHTML = '<i class="ph-light ph-check"></i>'; setTimeout(() => { b.innerHTML = '<i class="ph-light ph-link-simple"></i>'; }, 1600); } catch (_) { prompt('Copia el enlace:', b.dataset.copyLink); }
    });
    track('post_read_start', { label: body.closest('[data-post]')?.dataset.post || '' });
  }

  /* ---------------- Inicio: chat con la IA en el hero ---------------- */
  function initHeroChat() {
    const root = $('[data-hero-chat]');
    if (!root) return;
    const log = $('.hero-chat__log', root), sugg = $('.hero-chat__sugg', root), form = $('.hero-chat__form', root), input = form.q;
    const INTRO_Q = '¿Qué hace Diwilo?';
    const INTRO_A = 'Diseñamos, construimos y operamos software de datos, automatización y agentes de IA para empresas en Colombia. Tu app queda lista en semanas, no en meses, porque partimos de una base probada. ¿Qué proceso te gustaría automatizar?';
    /* Respuestas predeterminadas: las sugerencias (y lo que se escriba parecido) se responden aquí sin gastar IA.
       k: palabras que reconocen la pregunta escrita · a: respuesta · next: siguientes sugerencias · wa: ofrecer WhatsApp */
    const CANNED = [
      { q: '¿Cuánto cuesta una app?', k: /(cuest|vale|valor|precio|cobra|tarifa|mensualidad|suscrip|prueba).*(app|aplicacion|pedidos|presencia|citas|residentes)|(app|aplicacion|pedidos|presencia|citas|residentes).*(cuest|vale|valor|precio|cobra|tarifa|mensualidad|suscrip|prueba)/,
        a: 'Las apps se pagan con una suscripción mensual por negocio y tienen un periodo de prueba gratis. El valor depende del plan y de cuántas sedes o usuarios necesites; te lo confirmamos en la demo. Si quieres, sigue por WhatsApp y te pasamos la propuesta.',
        next: ['¿Cómo empiezo con una app?', '¿Qué apps tienen?'], wa: true },
      { q: '¿Cómo empiezo con una app?', k: /(empie|empez|inici|activ|crear|registr|demo|probar).*(app|aplicacion|pedidos|nutricion|citas|residentes|cuenta)/,
        a: 'Pides una demo, nosotros creamos la cuenta de tu negocio con tus datos y empiezas el periodo de prueba. Al terminar sigues con la suscripción mensual; si no renuevas, la información queda en solo lectura, no se pierde.',
        next: ['¿Cuánto cuesta una app?', '¿Qué apps tienen?'], wa: true },
      { q: '¿Qué hace CD Pedidos?', k: /pedidos|restaurante|\bbar(es)?\b|comanda|mesas?\b/,
        a: 'CD Pedidos es para restaurantes, bares y negocios de mostrador: plano de mesas por pisos, comandas y cuentas por mesa, inventario que se descuenta al vender, cuentas por cobrar y ventas del día por persona. Se instala en el celular y funciona sin conexión. Míralo en https://diwilo.com/apps',
        next: ['¿Cuánto cuesta una app?', '¿Cómo empiezo con una app?', '¿Qué hace CD Citas?'] },
      { q: '¿Qué hace CD Presencia?', k: /presencia|sitio web|pagina web|página web|blog|dominio/,
        a: 'CD Presencia es para negocios que quieren estar bien en internet: sitio web con su marca hecho con IA, blog, fotos, tarjetas con QR, WhatsApp y asistente de IA en el sitio, y los contactos que llegan quedan en Marketing. Míralo en https://diwilo.com/apps',
        next: ['¿Cuánto cuesta una app?', '¿Cómo empiezo con una app?', '¿Qué hace CD Citas?'] },
      { q: '¿Qué hace CD Citas?', k: /\bcitas?\b|reserva|agenda|peluquer|barber|estetica|spa\b/,
        a: 'CD Citas es para negocios que trabajan con reservas: tu propia página donde el cliente elige servicio, especialista y hora, recordatorios automáticos y avisos por WhatsApp con el número de tu negocio. Tú manejas especialistas, espacios y bloqueos de horario. Míralo en https://diwilo.com/apps',
        next: ['¿Cuánto cuesta una app?', '¿Cómo empiezo con una app?', '¿Qué hace CD Residentes?'] },
      { q: '¿Qué hace CD Residentes?', k: /residente|propiedad horizontal|conjunto|edificio|copropiedad|administrador/,
        a: 'CD Residentes es para administrar uno o varios conjuntos: cartera y cuenta de cobro en PDF, PQRS con respuesta asistida por IA, portería, reservas de zonas comunes, comunicados por WhatsApp y correo, y un portal donde cada propietario consulta lo suyo. Míralo en https://diwilo.com/apps',
        next: ['¿Cuánto cuesta una app?', '¿Cómo empiezo con una app?', '¿Qué hace CD Pedidos?'] },
      { q: '¿Qué apps tienen?', k: /\bapps?\b|aplicacion|software listo|programa/,
        a: 'Tu app a la medida queda lista en semanas, no en meses, porque partimos de una base probada. Ya operan con ella CD Pedidos (restaurantes y bares), CD Nutrición (consultorios), CD Citas (negocios con reservas), CD Residentes (propiedad horizontal) y CD Academia (centros de formación). Las ves todas en https://diwilo.com/apps',
        next: ['¿Qué hace CD Pedidos?', '¿Qué hace CD Nutrición?', '¿Qué hace CD Citas?', '¿Qué hace CD Residentes?', '¿Cuánto cuesta una app?'] },
      { q: '¿Cuánto cuesta un proyecto?', k: /cuest|cuanto vale|valor|precio|cobran|tarifa|presupuesto|cotiza|costo/,
        a: 'Depende del alcance: no es lo mismo conectar dos sistemas que montar un agente de IA con varios canales. Por eso empezamos con un diagnóstico de 1 a 2 semanas, con una primera sesión de 45 minutos sin costo, y ahí te damos un valor cerrado.',
        next: ['¿Cuánto tarda un proyecto?', '¿Cómo empezamos?', 'Agendar diagnóstico'], wa: true },
      { q: '¿Cuánto tarda un proyecto?', k: /tarda|demora|tiempo|semanas|cuando estaria|plazo/,
        a: 'El diagnóstico toma de 1 a 2 semanas. Un proyecto cerrado va de 4 a 12 semanas, en sprints de dos semanas con una demo al final de cada uno, así ves avances desde el principio. Después podemos quedarnos con la operación y el soporte mensual.',
        next: ['¿Cuánto cuesta un proyecto?', '¿Cómo empezamos?', 'Agendar diagnóstico'] },
      { q: 'Quiero automatizar WhatsApp', k: /whats ?app|chatbot|\bbot\b|atencion al cliente|responder mensajes/,
        a: 'Montamos agentes de IA en WhatsApp Business que responden 24/7, consultan tus datos (inventario, citas, pedidos) y pasan la conversación a una persona cuando hace falta, con todo el historial en Chatwoot. Cuéntame qué preguntas te hacen más tus clientes.',
        next: ['¿Qué es un agente de IA?', '¿Cuánto cuesta un proyecto?', '¿Con qué herramientas trabajan?'], wa: true },
      { q: '¿Qué es un agente de IA?', k: /agente|inteligencia artificial|\bia\b|\bai\b|llm|chatgpt|gemini/,
        a: 'Es un asistente con IA que no solo conversa: también hace tareas, como consultar una base de datos, agendar, crear un pedido o enviar un correo, siguiendo las reglas de tu negocio. Lo conectamos a tus sistemas y a canales como WhatsApp.',
        next: ['Quiero automatizar WhatsApp', '¿Qué más automatizan?', '¿Cuánto cuesta un proyecto?'] },
      { q: '¿Protegen mis datos?', k: /dato.*(proteg|segur|privac)|segur|privacidad|confidencial|nda|1581|habeas/,
        a: 'Sí. Tratamos los datos conforme a la Ley 1581 de 2012, damos accesos por rol y firmamos un acuerdo de confidencialidad (NDA) si lo necesitas. Puedes ver la política en https://diwilo.com/privacidad',
        next: ['¿Cómo empezamos?', '¿Dónde están ubicados?'] },
      { q: '¿Qué más automatizan?', k: /automatiz|que hacen|servicios|ofrecen|dashboard|tablero|datos|reporte|excel|scraping|ocr/,
        a: 'Además de agentes y chatbots: automatización de flujos entre sistemas (CRM, correo, hojas, ERP), extracción de datos de documentos y sitios web, dashboards con indicadores en tiempo real, analítica y modelos predictivos, y sitios y apps web.',
        next: ['¿Con qué herramientas trabajan?', '¿Qué proyectos han hecho?', '¿Cuánto cuesta un proyecto?'] },
      { q: '¿Con qué herramientas trabajan?', k: /herramienta|tecnolog|stack|n8n|python|supabase|cloudflare|lenguaje/,
        a: 'n8n para orquestar flujos, Python y SQL para datos y modelos, LLMs para los agentes, Supabase y Cloudflare para las apps y dashboards, y Chatwoot con WhatsApp Business para la atención. Elegimos según lo que ya usas. Más detalle en https://diwilo.com/arquitectura',
        next: ['¿Qué proyectos han hecho?', '¿Protegen mis datos?', '¿Cómo empezamos?'] },
      { q: '¿Qué proyectos han hecho?', k: /proyecto|caso|clientes|portafolio|han hecho|experiencia|ejemplo/,
        a: 'Dashboards PMO para construcción, automatizaciones con n8n, la plataforma de Becas del Centenario Rotario y sitios para Madetableros, Fundación Amor por Medellín, Rotary Club Medellín y Fundación Jardín de Amor, este último creado y gestionado con IA. Los ves en https://diwilo.com/apps',
        next: ['¿Cómo empezamos?', '¿Qué apps tienen?', '¿Protegen mis datos?'] },
      { q: '¿Dónde están ubicados?', k: /donde|ubica|ciudad|medellin|oficina|presencial|remoto/,
        a: 'Estamos en Medellín y trabajamos en horario de Colombia, de forma remota o presencial según el proyecto. Respondemos en menos de 24 horas hábiles.',
        next: ['¿Cómo empezamos?', '¿Qué hace Diwilo?'] },
      { q: '¿Cómo empezamos?', k: /empez|empie|inici|arranc|siguiente paso|contrat|reunion|llamada|hablar con/,
        a: 'Con una sesión de 45 minutos sin costo: nos cuentas el proceso que más te duele y te decimos si se resuelve con una de nuestras apps o con algo a la medida. Puedes agendarla en https://diwilo.com/contacto o seguir por WhatsApp.',
        next: ['Agendar diagnóstico', '¿Cuánto tarda un proyecto?'], wa: true },
      { q: '¿Qué hace Diwilo?', k: /que (hace|es) diwilo|quienes son|a que se dedican|^hola\b|^buen/,
        a: INTRO_A, next: ['¿Cuánto cuesta un proyecto?', '¿Qué apps tienen?', 'Quiero automatizar WhatsApp', '¿Cuánto tarda un proyecto?'] },
    ];
    const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¿?¡!.,]/g, ' ').replace(/\s+/g, ' ').trim();
    // Pregunta escrita: solo si es corta y se reconoce; lo demás va a la IA
    // Tras hablar de las apps, "¿cuánto cuesta?" o "¿cómo empezamos?" se refieren a la app
    const APP_Q = /CD |apps?\b/;
    const ABOUT_APP = { '¿Cuánto cuesta un proyecto?': '¿Cuánto cuesta una app?', '¿Cómo empezamos?': '¿Cómo empiezo con una app?' };
    let lastQ = '';
    function findCanned(q) {
      const exact = CANNED.find((c) => c.q === q);
      if (exact) return exact;
      const t = norm(q);
      if (t.length > 70) return null;
      const c = CANNED.find((x) => x.k.test(t));
      if (c && ABOUT_APP[c.q] && APP_Q.test(lastQ) && !/proyecto|automatiz|a la medida/.test(t)) return CANNED.find((x) => x.q === ABOUT_APP[c.q]);
      return c || null;
    }
    let options = ['¿Cuánto cuesta un proyecto?', '¿Qué apps tienen?', 'Quiero automatizar WhatsApp', '¿Cuánto tarda un proyecto?', 'Agendar diagnóstico'];
    const asked = new Set([INTRO_Q]);
    let busy = false, used = false;
    const wait = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms));
    const linkify = chatLinkify;
    const scroll = () => { log.scrollTop = log.scrollHeight; };
    function bubble(who) {
      const m = document.createElement('div');
      m.className = `msg msg--${who}`;
      log.appendChild(m); scroll();
      return m;
    }
    async function typeText(el, text, perChar) {
      if (reduced) { el.innerHTML = linkify(text); return; }
      el.innerHTML = '<span></span><span class="caret"></span>';
      const out = el.firstChild;
      // Por palabras, como cuando la IA responde en vivo
      const parts = text.split(/(\s+)/);
      let acc = '';
      for (const w of parts) { acc += w; out.innerHTML = linkify(acc); scroll(); await wait(perChar * Math.max(1, w.length)); }
      el.innerHTML = linkify(text);
    }
    function typing() {
      const t = bubble('bot');
      t.innerHTML = '<span class="typing"><span></span><span></span><span></span></span>';
      return t;
    }
    function showSugg() {
      sugg.innerHTML = options.slice(0, 4).map((o) => `<button type="button" class="pill">${esc(o)}</button>`).join('');
    }
    async function answer(q) {
      if (busy) return;
      q = q.trim(); if (!q) return;
      busy = true; sugg.innerHTML = ''; input.value = '';
      if (!used) { used = true; track('hero_chat', { label: q.slice(0, 80) }); }
      if (/agendar diagn/i.test(q)) { location.href = '/contacto'; return; }
      bubble('me').textContent = q;
      const t = typing();
      let reply, handoff = false;
      const c = findCanned(q);
      if (c) {
        asked.add(c.q); lastQ = c.q;
        await wait(700);
        t.classList.remove('msg--typing');
        await typeText(t, c.a, 14);
        if (c.wa) { $$('.wa-handoff', log).forEach((b) => b.remove()); log.insertAdjacentHTML('beforeend', HANDOFF_BTN); scroll(); }
        // Se guarda en la conversación (sin IA) para que el resumen de WhatsApp y el panel lo tengan
        fetch(API_BASE + '/api/chat', { method: 'POST', keepalive: true, headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ sid, message: q, canned: c.a, page: location.pathname }) }).catch(() => {});
        const pool = [...(c.next || []), ...options];
        options = [...new Set(pool)].filter((o) => !asked.has(o) || o === 'Agendar diagnóstico');
        if (!options.includes('Agendar diagnóstico')) options.push('Agendar diagnóstico');
        showSugg();
        busy = false;
        return;
      }
      try {
        const r = await fetch(API_BASE + '/api/chat', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ sid, message: q, page: location.pathname }) });
        const d = await r.json();
        reply = d.reply; handoff = !!d.handoff;
      } catch (_) { /* respuesta de respaldo */ }
      lastQ = '';
      t.classList.remove('msg--typing');
      await typeText(t, reply || 'No pude conectarme ahora. Toca «Seguir por WhatsApp» y te respondemos allá.', 14);
      if (handoff || !reply) { $$('.wa-handoff', log).forEach((b) => b.remove()); log.insertAdjacentHTML('beforeend', HANDOFF_BTN); scroll(); }
      options = options.filter((o) => o !== q);
      showSugg();
      busy = false;
    }
    async function intro() {
      busy = true;
      await wait(900);
      const me = bubble('me');
      await typeText(me, INTRO_Q, 45);
      const t = typing();
      await wait(900);
      await typeText(t, INTRO_A, 22);
      showSugg();
      busy = false;
    }
    sugg.addEventListener('click', (e) => { const b = e.target.closest('.pill'); if (b) answer(b.textContent); });
    form.addEventListener('submit', (e) => { e.preventDefault(); answer(input.value); });
    intro();
  }

  /* ---------------- Inicio: últimas entradas del blog ---------------- */
  async function initLatestPosts() {
    const sec = $('[data-latest]');
    if (!sec && !$('.app-show, .app-row')) return;
    let d;
    try { d = await (await fetch('/blog/latest.json')).json(); } catch (_) { return; }
    // Botones "Guía" de las apps: solo si la guía ya está publicada
    $$('.app-show a[href^="/blog/"], .app-row a[href^="/blog/"]').forEach((a) => { a.hidden = !d.slugs.includes(a.getAttribute('href').slice(6)); });
    if (!sec || !d.posts.length) return;
    $('[data-latest-list]', sec).innerHTML = d.posts.map((p) => `
      <article class="post-card">
        <a class="post-card__media" href="/blog/${esc(p.slug)}" tabindex="-1" aria-hidden="true">${p.cover ? `<img class="post-cover" src="${esc(p.cover)}" alt="" loading="lazy">` : '<div class="post-cover post-cover--ph"><i class="ph-light ph-article"></i></div>'}</a>
        <div class="post-card__body">
          <div class="post-meta">${p.category ? `<span class="tag">${esc(p.category)}</span>` : ''}<span>${esc(p.date)}</span><span>· ${p.minutes} min</span></div>
          <h3 class="post-card__title"><a href="/blog/${esc(p.slug)}">${esc(p.title)}</a></h3>
          ${p.excerpt ? `<p class="post-card__excerpt">${esc(p.excerpt)}</p>` : ''}
        </div>
      </article>`).join('');
    sec.hidden = false;
  }

  /* ---------------- Arranque ---------------- */
  document.addEventListener('DOMContentLoaded', () => {
    initHero();
    initNav();
    $$('[data-demo="flow"]').forEach(initFlow);
    $$('[data-demo="board"]').forEach(initBoard);
    $$('[data-demo="agent"]').forEach(initAgent);
    initCases();
    initDemoSwitcher();
    initProjects();
    initLayers();
    initMethods();
    initStack();
    initContact();
    initCalc();
    initCounters();
    initReveal();
    initScroll();
    initSpotlight();
    initFab();
    initTracking();
    initWebMCP();
    initAppsModal();
    initAppsNudge();
    initPost();
    initHeroChat();
    initLatestPosts();
    const y = $('[data-year]');
    if (y) y.textContent = new Date().getFullYear();
  });
})();
