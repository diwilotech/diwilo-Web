// Panel Diwilo · pestaña «Tareas». Muestra la página del módulo central de Tareas (la misma que ven los negocios en sus apps)
// con los datos de Diwilo: las tareas propias y las que crean Marketing, Mensajes, las automatizaciones y la IA.
Admin.tab('tareas', (A) => {
  const { $ } = A;
  const load = () => { const f = $('#taFrame'); if (!f.getAttribute('src')) f.src = '/admin/m/tareas?org=diwilo'; };
  return { show: load, hide: () => {} };
});
