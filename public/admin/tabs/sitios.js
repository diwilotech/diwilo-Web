// Panel Diwilo · pestaña «Sitios web». Muestra la página del módulo central (la misma que ven los negocios en sus apps)
// con los datos de Diwilo: se recoge el brief del sitio (datos, logo y fotos, colores, letra, tono) y la IA arma las páginas.
Admin.tab('sitios', (A) => {
  const { $ } = A;
  const load = () => { const f = $('#swFrame'); if (!f.getAttribute('src')) f.src = '/admin/m/sitios?org=diwilo'; };
  return { show: load, hide: () => {} };
});
