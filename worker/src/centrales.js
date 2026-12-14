// Módulos centrales NUEVOS de Diwilo Modulos en el panel, sin tocar el panel: todo módulo con "central": true, menú y página
// (y que no sea base) aparece solo en el menú del admin y se ve en un iframe /admin/m/<id>, con su API /api/<id>/… por el mismo puente.
// FIJOS = los que el panel ya conecta a mano (pestañas propias en public/admin/tabs/). Solo aplica al panel /admin de Diwilo.
export const FIJOS = ['finanzas', 'marketing', 'nomina', 'proyectos', 'whatsapp', 'ai', 'marca', 'dashboard'];
let cache = null, hasta = 0;

export async function centrales(env) {
  if (cache && Date.now() < hasta) return cache;
  if (!env.MODULOS) return [];
  try {
    const cat = await env.MODULOS.catalog();
    cache = cat.filter((m) => m.central && !m.base && m.menu && m.pagina && /^[a-z][a-z0-9]{1,30}$/.test(m.id || ''))
      .map((m) => ({ id: m.id, nombre: String(m.nombre || m.id), icono: /^bi-[a-z0-9-]+$/.test(m.icono || '') ? m.icono : 'bi-grid', orden: Number(m.menu.orden) || 99 }))
      .sort((a, b) => a.orden - b.orden);
    hasta = Date.now() + 5 * 60000;
  } catch (e) { console.error('catálogo de módulos', e.message); cache = cache || []; hasta = Date.now() + 30000; }
  return cache;
}
export const nuevos = async (env) => (await centrales(env)).filter((m) => !FIJOS.includes(m.id));
export const esNuevo = async (env, id) => (await nuevos(env)).some((m) => m.id === id);
