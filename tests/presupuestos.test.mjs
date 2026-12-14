// Pruebas de presupuestos por categoría y del plan para salir de deudas. Ejecutar con:  node --test tests/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/presupuestos.js';
import * as D from '../js/plan-deudas.js';
import { proyeccion } from '../js/calculos.js';
import { migrar } from '../js/store.js';

const HOY = new Date(2026, 11, 14);

function estado() {
  const e = migrar({});
  e.compras.push(
    { id: 'a', comercio: 'Mercado', monto: 180000, fecha: '2026-12-03', categoria: 'alimentacion' },
    { id: 'b', comercio: 'Restaurante', monto: 50000, fecha: '2026-12-10', categoria: 'alimentacion' },
    { id: 'c', comercio: 'Bus', monto: 20000, fecha: '2026-12-07', categoria: 'transporte' },
    { id: 'd', comercio: 'Mercado', monto: 150000, fecha: '2026-11-05', categoria: 'alimentacion' },
    { id: 'e', comercio: 'Mercado', monto: 210000, fecha: '2026-10-05', categoria: 'alimentacion' },
    { id: 'f', comercio: 'Mercado', monto: 90000, fecha: '2026-09-05', categoria: 'alimentacion' }
  );
  e.compromisos.push({ id: 'k1', nombre: 'Arriendo', tipo: 'gasto', monto: 850000, frecuencia: 'mensual', inicio: '2026-01-04', categoriaId: 'vivienda', espacioId: 'personal', cumplidos: { '2026-12-04': 1 } });
  e.compromisos.push({ id: 'k2', nombre: 'Luz', tipo: 'gasto', monto: 90000, frecuencia: 'mensual', inicio: '2026-01-20', categoriaId: 'servicios', espacioId: 'personal', cumplidos: {} });
  e.pagos.push({ id: 'p1', deudaId: 'x', monto: 200000, fecha: '2026-12-12' });
  return e;
}

test('gastado del mes: compras, compromisos pagados y abonos a deudas', () => {
  const g = P.gastadoPorCategoria(estado(), 2026, 11, HOY);
  assert.equal(g.get('alimentacion'), 230000);
  assert.equal(g.get('transporte'), 20000);
  assert.equal(g.get('vivienda'), 850000);
  assert.equal(g.get('servicios'), undefined, 'la luz no está pagada');
  assert.equal(g.get('tarjetas'), 200000);
});

test('resumen del presupuesto: niveles y gasto sin presupuesto', () => {
  const e = estado();
  e.presupuestos = { alimentacion: 200000, transporte: 100000, vivienda: 1000000, borrada: 5000 };
  const r = P.resumen(e, 2026, 11, HOY);
  assert.deepEqual(r.filas.map((f) => [f.id, f.nivel]), [['alimentacion', 'pasado'], ['vivienda', 'cerca'], ['transporte', 'ok']]);
  assert.equal(r.filas[0].resta, -30000);
  assert.equal(r.total, 1300000);
  assert.equal(r.usado, 1100000);
  assert.equal(r.sinLimite, 200000);
  assert.equal(r.pasadas, 1);
});

test('sugerencia: promedio de los 3 meses anteriores, redondeado a miles', () => {
  const s = P.sugerir(estado(), HOY);
  assert.equal(s.alimentacion, 150000);
  assert.equal(s.vivienda, undefined, 'el arriendo no se marcó pagado en esos meses');
});

const DEUDAS = [
  { id: 'nu', nombre: 'Tarjeta', saldo: 1200000, tasa: 30, cuota: 100000 },
  { id: 'coop', nombre: 'Crédito', saldo: 10000000, tasa: 18, cuota: 381980 },
  { id: 'alm', nombre: 'Almacén', saldo: 300000, tasa: 25, cuota: 50000 }
];

test('plan de deudas: sin extra, cada deuda termina como en su proyección', () => {
  const r = D.simular([DEUDAS[1]], 0);
  const p = proyeccion(10000000, 18, 381980);
  assert.equal(r.meses, p.meses);
  assert.ok(Math.abs(r.interes - p.interes) <= 1);
});

test('plan de deudas: avalancha ahorra intereses y bola de nieve termina primero la más pequeña', () => {
  const c = D.comparar(DEUDAS, 200000);
  assert.equal(c.avalancha.orden[0].id, 'nu');
  assert.equal(c.bola.orden[0].id, 'alm');
  assert.ok(c.avalancha.interes <= c.bola.interes);
  assert.equal(c.mejor, 'avalancha');
  const sin = D.comparar(DEUDAS, 0);
  assert.ok(c.avalancha.meses < sin.avalancha.meses, 'el extra acorta el plazo');
  assert.ok(c.avalancha.interes < sin.avalancha.interes);
});

test('plan de deudas: casos sin solución', () => {
  assert.equal(D.simular([{ id: 'x', nombre: 'X', saldo: 1000000, tasa: 30, cuota: 0 }], 0).imposible, true);
  assert.equal(D.simular([{ id: 'x', nombre: 'X', saldo: 1000000, tasa: 120, cuota: 50000 }], 0).imposible, true);
  assert.deepEqual(D.simular([], 0), { meses: 0, interes: 0, orden: [] });
  // Una deuda sin cuota se paga con el extra.
  const r = D.simular([{ id: 'x', nombre: 'X', saldo: 300000, tasa: 0, cuota: 0 }], 100000);
  assert.equal(r.meses, 3);
});
