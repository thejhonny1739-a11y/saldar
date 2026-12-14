// Pantallas de presupuesto por categoría y del plan para salir de deudas. La lógica está en presupuestos.js y plan-deudas.js.
import { esc, pesos, miles, enlazarMonto, modal, mesAnio } from './util.js';
import { parseMonto } from './calculos.js';
import { categoriaDe } from './compromisos.js';
import * as P from './presupuestos.js';
import * as D from './plan-deudas.js';

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const COLOR = { ok: 'var(--menta)', cerca: 'var(--ambar)', pasado: 'var(--rosa)' };
const cat = (e, id) => categoriaDe(e, { categoriaId: id, tipo: 'gasto' });

/* ================= Presupuesto (pestaña Compras) ================= */

export function tarjeta(e, hoy = new Date()) {
  const r = P.resumen(e, hoy.getFullYear(), hoy.getMonth(), hoy);
  if (!r.filas.length) {
    return `<div class="card"><div class="etiqueta">Presupuesto del mes</div>
      <p class="nota" style="margin:6px 0 10px">Ponle un límite a cada categoría y Saldar te avisa cuando te acerques.</p>
      <button class="btn-chico" id="presupuesto">Crear presupuesto</button></div>`;
  }
  const filas = r.filas.map((f) => {
    const k = cat(e, f.id);
    return `<div style="margin-top:12px">
      <div class="ajuste" style="padding:0"><span>${esc(k.icono)} ${esc(k.nombre)}</span><b class="${f.nivel === 'pasado' ? 'rosa' : f.nivel === 'cerca' ? 'ambar' : ''}">${pesos(f.gastado)} <small class="suave">de ${pesos(f.limite)}</small></b></div>
      <div class="barra" style="margin-top:6px"><span style="width:${Math.min(100, Math.round(f.pct * 100))}%;background:${COLOR[f.nivel]}"></span></div>
      <div class="nota" style="margin:4px 0 0">${f.resta >= 0 ? `Quedan ${pesos(f.resta)}` : `Te pasaste por ${pesos(-f.resta)}`}</div></div>`;
  }).join('');
  return `<div class="card">
    <div class="ajuste" style="padding:0"><span class="etiqueta">Presupuesto del mes</span><button class="enlace" id="presupuesto" style="padding:0">Editar</button></div>
    <div class="cifra">${pesos(r.usado)} <small class="suave" style="font-size:15px">de ${pesos(r.total)}</small></div>
    ${r.pasadas ? `<div class="deuda-sub rosa">${plural(r.pasadas, 'categoría pasada', 'categorías pasadas')} del límite</div>` : ''}
    ${filas}
    ${r.sinLimite ? `<p class="nota" style="margin:12px 0 0">Además gastaste ${pesos(r.sinLimite)} en categorías sin presupuesto.</p>` : ''}
  </div>`;
}

export function enlazar(ctx, c) {
  const b = c.querySelector('#presupuesto');
  if (b) b.onclick = () => editar(ctx);
}

function editar(ctx) {
  const e = ctx.sesion().estado;
  const hoy = new Date();
  const actual = e.presupuestos || {};
  const sug = P.sugerir(e, hoy);
  const cats = (e.categorias || []).filter((k) => k.tipo === 'gasto');
  const haySug = Object.keys(sug).length > 0;
  const m = modal(`
    <h2>Presupuesto mensual</h2>
    <p class="nota">Escribe cuánto quieres gastar al mes en cada categoría. Deja en blanco las que no quieras controlar.</p>
    ${haySug ? '<button class="btn sec" id="sugerir" type="button" style="max-width:none;margin-top:0">Usar el promedio de los últimos 3 meses</button>' : ''}
    <form id="fp">
      ${cats.map((k) => `<label>${esc(k.icono)} ${esc(k.nombre)}${sug[k.id] ? ` <small class="suave">· promedio ${pesos(sug[k.id])}</small>` : ''}
        <input name="${esc(k.id)}" data-monto inputmode="numeric" value="${miles(actual[k.id] || 0)}" placeholder="Sin límite" autocomplete="off"></label>`).join('')}
      <button class="btn" type="submit" style="max-width:none">Guardar presupuesto</button>
      <button class="volver" type="button" id="cancel">Cancelar</button>
    </form>`);
  enlazarMonto(m.el);
  m.el.querySelector('#cancel').onclick = m.cerrar;
  const s = m.el.querySelector('#sugerir');
  if (s) s.onclick = () => { for (const [id, v] of Object.entries(sug)) { const i = m.el.querySelector(`input[name="${CSS.escape(id)}"]`); if (i) i.value = miles(v); } };
  m.el.querySelector('#fp').onsubmit = async (ev) => {
    ev.preventDefault();
    const nuevo = {};
    for (const k of cats) { const v = parseMonto(ev.target.elements[k.id].value); if (v > 0) nuevo[k.id] = v; }
    const antes = e.presupuestos;
    e.presupuestos = nuevo;
    try { await ctx.guardar(); } catch { e.presupuestos = antes; return; }
    m.cerrar();
    ctx.aviso('Presupuesto guardado');
    ctx.ir('compras', null);
  };
}

/* ================= Plan para salir de deudas (pestaña Deudas) ================= */

export function tarjetaPlan(e) {
  const activas = e.deudas.filter((d) => d.saldo > 0);
  if (!activas.length) return '';
  return `<button class="alerta info" id="plan">Plan para salir de deudas: ¿qué pagar primero? Toca aquí.</button>`;
}

export function enlazarPlan(ctx, c) {
  const b = c.querySelector('#plan');
  if (b) b.onclick = () => plan(ctx);
}

const NOMBRES = { avalancha: 'Avalancha', bola: 'Bola de nieve' };
const fin = (meses) => mesAnio(new Date(new Date().getFullYear(), new Date().getMonth() + meses, 1));

function bloque(r, clave, mejor) {
  if (r.imposible) {
    return `<div class="card"><b>${NOMBRES[clave]}</b><p class="nota" style="margin:6px 0 0">${r.motivo === 'sin-cuotas' ? 'Agrega la cuota de tus deudas o un pago extra para calcular.' : 'Con estas cuotas no se alcanza a cubrir los intereses. Sube la cuota o el pago extra.'}</p></div>`;
  }
  return `<div class="card">
    <div class="ajuste" style="padding:0"><b>${NOMBRES[clave]}</b>${mejor === clave ? '<span class="insignia" style="margin:0">Conviene</span>' : ''}</div>
    <div class="ajuste"><span>Terminas</span><b>${esc(fin(r.meses))} (${plural(r.meses, 'mes', 'meses')})</b></div>
    <div class="ajuste"><span>Intereses</span><b>${pesos(r.interes)}</b></div>
    <p class="nota" style="margin:8px 0 0">Orden: ${r.orden.map((o, i) => `${i + 1}. ${esc(o.nombre)} (mes ${o.mes})`).join(' · ')}</p>
  </div>`;
}

function plan(ctx) {
  const e = ctx.sesion().estado;
  const activas = e.deudas.filter((d) => d.saldo > 0);
  const sinTasa = activas.filter((d) => !d.tasa).length;
  const m = modal(`
    <h2>Plan para salir de deudas</h2>
    <p class="nota">Pagas todas tus cuotas y lo que puedas de más va a una sola deuda. <b>Avalancha</b> ataca primero la tasa más alta y paga menos intereses. <b>Bola de nieve</b> ataca primero la más pequeña y te da victorias rápidas.</p>
    <label>Pago extra al mes (opcional)<input id="extra" data-monto inputmode="numeric" value="${miles(e.ajustes.extraDeudas || 0)}" placeholder="0" autocomplete="off"></label>
    <div id="res"></div>
    ${sinTasa ? `<p class="nota">${plural(sinTasa, 'deuda no tiene', 'deudas no tienen')} tasa de interés: se calcula como si fuera 0 %. Agrégala en cada deuda para un plan más exacto.</p>` : ''}
    <button class="btn" id="cerrar" style="max-width:none">Listo</button>`);
  enlazarMonto(m.el);
  const pintar = () => {
    const extra = parseMonto(m.el.querySelector('#extra').value);
    const c = D.comparar(activas, extra);
    m.el.querySelector('#res').innerHTML = bloque(c.avalancha, 'avalancha', c.mejor) + bloque(c.bola, 'bola', c.mejor)
      + (c.mejor && c.ahorro ? `<p class="nota">${NOMBRES[c.mejor]} te ahorra ${pesos(c.ahorro)} en intereses.</p>` : '');
  };
  m.el.querySelector('#extra').addEventListener('input', pintar);
  pintar();
  m.el.querySelector('#cerrar').onclick = async () => {
    const extra = parseMonto(m.el.querySelector('#extra').value);
    m.cerrar();
    if (extra !== (e.ajustes.extraDeudas || 0)) { e.ajustes.extraDeudas = extra; try { await ctx.guardar(); } catch { /* aviso ya mostrado */ } }
  };
}
