// IA Diwilo: botón flotante (abajo a la derecha) con un asistente que consulta y gestiona el panel.
// Las acciones que cambian datos llegan como propuesta y solo se ejecutan al tocar «Confirmar».
(() => {
  const { $, esc, api, toast } = Admin;
  // Chats guardados en este navegador (los últimos 15); el actual se sigue en la pestaña
  const KEY = 'dwl_ia_hist', KCH = 'dwl_ia_chats', KCUR = 'dwl_ia_chat';
  const leer = (st, k, d) => { try { return JSON.parse(st.getItem(k) || '') ?? d; } catch { return d; } };
  let CHATS = leer(localStorage, KCH, []), cur = leer(sessionStorage, KCUR, null);
  let hist = (CHATS.find((c) => c.id === cur) || {}).hist || leer(sessionStorage, KEY, []);
  let ADJ = null;   // archivo de texto adjunto al próximo mensaje
  const save = () => {
    try { sessionStorage.setItem(KEY, JSON.stringify(hist.slice(-30))); } catch {}
    if (!hist.some((m) => m.role === 'user')) return;
    if (!cur) { cur = `c${Date.now().toString(36)}`; try { sessionStorage.setItem(KCUR, JSON.stringify(cur)); } catch {} }
    const titulo = (hist.find((m) => m.role === 'user')?.content || 'Chat').replace(/^Archivo adjunto «([^»]+)»:[\s\S]*?\n\n/, '📄 $1 · ').slice(0, 60);
    CHATS = [{ id: cur, titulo, ts: Date.now(), hist: hist.slice(-30) }, ...CHATS.filter((c) => c.id !== cur)].slice(0, 15);
    try { localStorage.setItem(KCH, JSON.stringify(CHATS)); } catch { CHATS = CHATS.slice(0, 5); try { localStorage.setItem(KCH, JSON.stringify(CHATS)); } catch {} }
    chatsN();
  };
  const ctx = () => {
    let tab = 'dashboard', org = 'diwilo';
    try { tab = sessionStorage.getItem('dwl_admin_tab') || tab; org = sessionStorage.getItem('dwl_hub_org') || org; } catch {}
    return { tab, org };
  };
  const SUGG = ['¿Cómo va el sitio esta semana?', '¿Qué negocios vencen en los próximos 7 días?', 'Resumen de marketing de este mes', '¿Qué tareas tengo pendientes?', 'Gastos y flujo de caja del mes'];
  const SECTION = { resumen: 'En vivo', negocios: 'Negocios', marketing: 'Marketing', finanzas: 'Finanzas', blog: 'Blog', ia: 'IA' };

  document.body.insertAdjacentHTML('beforeend', `
    <button class="ia-fab" id="iaFab" aria-label="Abrir IA Diwilo" title="IA Diwilo"><img src="/assets/img/brand/logo-mark.svg" alt=""><span>IA Diwilo</span></button>
    <div class="ia-back" id="iaBack" hidden></div>
    <aside class="ia-panel" id="iaPanel" hidden aria-label="IA Diwilo">
      <header><img src="/assets/img/brand/logo-mark.svg" alt=""><div><b>IA Diwilo</b><small>Consulta y gestiona el panel. Las acciones te piden confirmar.</small></div>
        <span class="ia-chw"><button type="button" class="ia-hb" id="iaChats" title="Tus chats" aria-label="Tus chats" aria-expanded="false"><i class="bi bi-list"></i><span id="iaChatsN"></span></button>
          <div class="ia-chl" id="iaChatsL" hidden></div></span>
        <button class="btn btn-sm btn-outline-secondary" id="iaNew" title="Chat nuevo" aria-label="Chat nuevo"><i class="bi bi-pencil-square"></i></button><button class="btn btn-sm btn-outline-secondary" id="iaClose" aria-label="Cerrar"><i class="bi bi-x-lg"></i></button></header>
      <div class="ia-log" id="iaLog" aria-live="polite"></div>
      <div class="ia-sugg" id="iaSugg"></div>
      <div class="ia-adj" id="iaAdj" hidden></div>
      <form class="ia-form" id="iaForm"><button type="button" class="ia-hb ia-clip" id="iaClip" title="Adjuntar un archivo de texto (CSV, TXT, JSON… hasta 200 KB)" aria-label="Adjuntar archivo"><i class="bi bi-paperclip"></i></button><input type="file" id="iaFile" accept=".csv,.txt,.tsv,.md,.json,text/plain,text/csv" hidden><textarea class="form-control" name="q" rows="1" placeholder="Pregunta o pide algo: «crea una tarea para llamar a…»" maxlength="2000"></textarea><button class="btn btn-primary" aria-label="Enviar"><i class="bi bi-send"></i></button></form>
    </aside>`);
  const panel = $('#iaPanel'), log = $('#iaLog'), form = $('#iaForm'), ta = form.q;
  const md = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^[-•]\s+(.*)$/gm, '<span class="li">$1</span>').replace(/\n/g, '<br>');

  function bubble(m) {
    const div = document.createElement('div');
    div.className = `ia-msg ${m.role}`;
    const adj = m.role === 'user' && /^Archivo adjunto «([^»]+)»:\n[\s\S]*?\n\n/.exec(m.content);
    div.innerHTML = m.role === 'user' ? (adj ? `<span class="ia-file"><i class="bi bi-file-earmark-text"></i>${esc(adj[1])}</span>${esc(m.content.slice(adj[0].length))}` : esc(m.content)) : md(m.content)
      + (m.open ? `<button class="btn btn-sm ia-open btn-outline-secondary" data-open="${esc(m.open)}"><i class="bi bi-box-arrow-up-right"></i>Abrir ${esc(SECTION[m.open] || m.open)}</button>` : '')
      + (m.used?.length ? `<small class="ia-used">Consultó: ${m.used.map((u) => esc(u.replace(/_/g, ' '))).join(', ')}</small>` : '');
    if (m.pending) {
      div.insertAdjacentHTML('beforeend', `<div class="ia-pending"><span><i class="bi bi-lightning-charge"></i>${esc(m.pending.summary)}</span>
        ${m.done ? `<small class="text-body-secondary">${esc(m.done)}</small>` : '<div class="dw-row"><button class="btn btn-sm btn-primary" data-ok>Confirmar</button><button class="btn btn-sm btn-outline-secondary" data-no>Cancelar</button></div>'}</div>`);
      $('[data-ok]', div)?.addEventListener('click', () => run(m, div));
      $('[data-no]', div)?.addEventListener('click', () => { m.done = 'Cancelado'; save(); div.replaceWith(bubble(m)); });
    }
    return div;
  }
  function draw() {
    log.innerHTML = '';
    if (!hist.length) log.innerHTML = '<div class="ia-msg assistant">Hola. Puedo contarte cómo va el sitio, qué negocios vencen, cómo van marketing y finanzas, y crear tareas, contactos, campañas o movimientos (siempre te pido confirmar).</div>';
    hist.forEach((m) => log.appendChild(bubble(m)));
    $('#iaSugg').innerHTML = hist.length ? '' : SUGG.map((s) => `<button class="pill" type="button">${esc(s)}</button>`).join('');
    log.scrollTop = log.scrollHeight;
  }
  async function run(m, div) {
    $$btns(div, true);
    const live = document.createElement('div'); live.className = 'ia-msg assistant ia-live'; log.appendChild(live); log.scrollTop = log.scrollHeight;
    const p = Admin.progress(live, 'Haciéndolo');
    try {
      const r = await Admin.stream('assistant/run', { tool: m.pending.tool, args: m.pending.args, org: m.pending.org }, (ev) => { p.update(ev); log.scrollTop = log.scrollHeight; });
      m.done = r.message; toast('Hecho');
    } catch (x) { m.done = `No se pudo: ${x.message}`; }
    live.remove(); save(); draw();
  }
  const $$btns = (el, dis) => el.querySelectorAll('button').forEach((b) => { b.disabled = dis; });

  async function ask(q) {
    q = q.trim(); if (!q && !ADJ) return;
    if (ADJ) { q = `Archivo adjunto «${ADJ.nombre}»:\n${ADJ.texto}\n\n${q || 'Revisa este archivo y dime qué puedo hacer con él.'}`; ADJ = null; adjDraw(); }
    hist.push({ role: 'user', content: q }); save(); draw();
    const wait = document.createElement('div'); wait.className = 'ia-msg assistant ia-live';
    log.appendChild(wait); log.scrollTop = log.scrollHeight;
    const p = Admin.progress(wait, 'IA Diwilo');
    form.querySelector('button').disabled = true;
    try {
      const messages = hist.filter((m) => !m.pending || m.done).map((m) => ({ role: m.role, content: m.content + (m.done ? `\n(${m.done})` : '') }));
      const r = await Admin.stream('assistant', { messages, context: ctx() }, (ev) => { p.update(ev); log.scrollTop = log.scrollHeight; });
      hist.push({ role: 'assistant', content: r.reply, open: r.open, pending: r.pending, used: r.used });
    } catch (x) { hist.push({ role: 'assistant', content: `No pude responder: ${x.message}` }); }
    form.querySelector('button').disabled = false;
    save(); draw();
  }

  const open = (on) => { panel.hidden = !on; $('#iaBack').hidden = !on; $('#iaFab').classList.toggle('on', on); if (on) { draw(); setTimeout(() => ta.focus(), 50); } };
  $('#iaFab').onclick = () => open(panel.hidden);
  $('#iaClose').onclick = () => open(false);
  $('#iaBack').onclick = () => open(false);
  // Chat nuevo, lista de chats y adjuntos
  const nuevo = () => { hist = []; cur = null; try { sessionStorage.removeItem(KCUR); } catch {} save(); draw(); };
  const chatsN = () => { const n = CHATS.length; $('#iaChatsN').textContent = n > 1 ? n : ''; $('#iaChats').hidden = !n; };
  const cuando = (ts) => { const d = new Date(ts), h = new Date(); return d.toDateString() === h.toDateString() ? d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }); };
  const lista = (on) => { const L = $('#iaChatsL'); L.hidden = !on; $('#iaChats').setAttribute('aria-expanded', on);
    if (on) L.innerHTML = `<b>Tus chats</b>${CHATS.map((c) => `<div class="ia-ch ${c.id === cur ? 'on' : ''}"><button type="button" data-ch="${esc(c.id)}"><span>${esc(c.titulo)}</span><small>${esc(cuando(c.ts))}</small></button><button type="button" data-chx="${esc(c.id)}" aria-label="Quitar de la lista" title="Quitar de la lista"><i class="bi bi-x"></i></button></div>`).join('')}<small class="ia-chn">Se guardan en este navegador</small>`; };
  $('#iaNew').onclick = () => { lista(false); nuevo(); };
  $('#iaChats').onclick = (e) => { e.stopPropagation(); lista($('#iaChatsL').hidden); };
  $('#iaChatsL').onclick = (e) => {
    e.stopPropagation();
    const x = e.target.closest('[data-chx]'), a = e.target.closest('[data-ch]');
    if (x) { CHATS = CHATS.filter((c) => c.id !== x.dataset.chx); try { localStorage.setItem(KCH, JSON.stringify(CHATS)); } catch {} if (x.dataset.chx === cur) nuevo(); chatsN(); CHATS.length ? lista(true) : lista(false); return; }
    if (a) { const c = CHATS.find((k) => k.id === a.dataset.ch); if (!c) return; cur = c.id; hist = c.hist || []; try { sessionStorage.setItem(KCUR, JSON.stringify(cur)); sessionStorage.setItem(KEY, JSON.stringify(hist)); } catch {} lista(false); draw(); }
  };
  document.addEventListener('click', () => { if (!$('#iaChatsL').hidden) lista(false); });
  const adjDraw = () => { const A = $('#iaAdj'); A.hidden = !ADJ; A.innerHTML = ADJ ? `<span><i class="bi bi-file-earmark-text"></i>${esc(ADJ.nombre)} <small>${Math.ceil(ADJ.texto.length / 1024)} KB</small></span><button type="button" aria-label="Quitar archivo"><i class="bi bi-x"></i></button>` : ''; };
  $('#iaAdj').onclick = (e) => { if (e.target.closest('button')) { ADJ = null; adjDraw(); } };
  $('#iaClip').onclick = () => $('#iaFile').click();
  $('#iaFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.size > 200 * 1024) return toast('El archivo pasa de 200 KB: divídelo o súbelo en su módulo', false);
    const texto = await f.text();
    if (/\u0000/.test(texto)) return toast('Solo archivos de texto (CSV, TXT, JSON…). Los PDF e imágenes se suben en su módulo.', false);
    ADJ = { nombre: f.name, texto: texto.slice(0, 7000) }; adjDraw();
    if (texto.length > 7000) toast('El archivo es largo: la IA leerá el comienzo (unas 7.000 letras)');
    ta.focus();
  };
  chatsN();
  $('#iaSugg').onclick = (e) => { const b = e.target.closest('.pill'); if (b) ask(b.textContent); };
  log.addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) Admin.go(b.dataset.open); });
  form.onsubmit = (e) => { e.preventDefault(); const q = ta.value; ta.value = ''; ta.style.height = ''; ask(q); };
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden && !document.querySelector('dialog[open]')) open(false); });
})();
