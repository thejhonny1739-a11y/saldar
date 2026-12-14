// Presupuesto mensual por categoría (idea tomada de Sure). Lógica pura, sin pantalla.
// estado.presupuestos = { [categoriaId]: límite mensual en pesos }.
// Lo gastado en un mes = compras + compromisos de gasto marcados como pagados + abonos a deudas (Tarjetas y créditos).
import { ocurrenciasMes } from './compromisos.js';

const pad = (n) => String(n).padStart(2, '0');
const prefijo = (y, m) => `${y}-${pad(m + 1)}`;

// Map categoriaId -> pesos gastados en el mes (m = 0 a 11).
export function gastadoPorCategoria(e, y, m, hoy = new Date()) {
  const pref = prefijo(y, m);
  const r = new Map();
  const sumar = (id, v) => { if (v > 0) r.set(id, (r.get(id) || 0) + v); };
  for (const x of e.compras || []) if (x.fecha && x.fecha.startsWith(pref)) sumar(x.categoria || 'otros', x.monto);
  for (const o of ocurrenciasMes(e, null, y, m, hoy)) if (o.tipo === 'gasto' && o.pagado) sumar(o.c.categoriaId || 'otros', o.monto);
  for (const p of e.pagos || []) if (p.fecha && p.fecha.startsWith(pref)) sumar('tarjetas', p.monto);
  return r;
}

// Una fila por categoría con límite: { id, limite, gastado, resta, pct, nivel }. nivel: 'ok' | 'cerca' (80 % o más) | 'pasado'.
export function resumen(e, y, m, hoy = new Date()) {
  const lim = e.presupuestos || {};
  const gastado = gastadoPorCategoria(e, y, m, hoy);
  const filas = Object.entries(lim)
    .filter(([id, v]) => v > 0 && (e.categorias || []).some((k) => k.id === id))
    .map(([id, limite]) => {
      const g = gastado.get(id) || 0;
      const pct = g / limite;
      return { id, limite, gastado: g, resta: limite - g, pct, nivel: pct > 1 ? 'pasado' : pct >= 0.8 ? 'cerca' : 'ok' };
    })
    .sort((a, b) => b.pct - a.pct);
  const total = filas.reduce((t, f) => t + f.limite, 0);
  const usado = filas.reduce((t, f) => t + f.gastado, 0);
  // Lo gastado en categorías sin presupuesto, para que no se esconda.
  const sinLimite = [...gastado].filter(([id]) => !(lim[id] > 0)).reduce((t, [, v]) => t + v, 0);
  return { filas, total, usado, sinLimite, pasadas: filas.filter((f) => f.nivel === 'pasado').length };
}

// Sugerencia: promedio de los últimos `meses` meses completos, redondeado hacia arriba a miles.
export function sugerir(e, hoy = new Date(), meses = 3) {
  const suma = new Map();
  for (let i = 1; i <= meses; i++) {
    const f = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    for (const [id, v] of gastadoPorCategoria(e, f.getFullYear(), f.getMonth(), hoy)) suma.set(id, (suma.get(id) || 0) + v);
  }
  const r = {};
  for (const [id, v] of suma) r[id] = Math.ceil(v / meses / 1000) * 1000;
  return r;
}
