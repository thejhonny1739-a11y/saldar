// Pruebas del importador de hojas de cálculo (CSV). Ejecutar con:  node --test tests/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../js/importar.js';
import { migrar } from '../js/store.js';

const HOY = new Date(2026, 11, 14);

// Con la forma de una pestaña exportada de Google Sheets: título, nota, fila vacía, encabezados y una tabla auxiliar a la derecha.
const MOVIMIENTOS = `Movimientos,,,,,,,,,,
"Vista de la pestaña Historial, con fecha real.",,,,,,,,,,
,,,,,,,,,,
Fecha,Mes,Concepto,Entidad o comercio,Monto,Moneda,Categoría,Buzón,,Concepto en Historial,Categoría en Saldar
12 dic 2026,2026-12,Pago de tarjeta,Banco Uno,"200.263,89",COP,Tarjetas y créditos,Gmail,,Arriendo,Vivienda
9 dic 2026,2026-12,Servicio web,Hosting,"5,20",Sin confirmar,Tecnología,Gmail,,Compra de cine,Entretenimiento
4 dic 2026,2026-12,Arriendo,Inmobiliaria,"853.350,00",COP,Vivienda,Gmail,,,
3 dic 2026,2026-12,Recarga de transporte,Tarjeta bus,"11.230,00",COP,Transporte,Hotmail,,,
30 nov 2026,2026-11,Pago de crédito o tarjeta,Almacén Sur,"99.033,00",COP,Tarjetas y créditos,Gmail,,,
`;

const DEUDAS = `Deudas,,,,,,,,,,
Una fila por crédito.,,,,,,,,,,
Año para la columna Pagado en el año,2026,,,,,,,,,
Nombre,Acreedor (como en Historial),Tipo,Monto original,Saldo actual,Tasa anual %,Cuota,Día de pago,Último pago,Pagado en el año,Notas
Crédito cooperativa,Coop Ahorro,Crédito,10.000.000,,,381.980,11,11 nov 2026,4.723.843,36 cuotas
Tarjeta Banco Uno,Banco Uno,Tarjeta de crédito,,"1.200.000","28,5",Variable,18,12 dic 2026,1.718.785,
Tarjeta almacén,Almacén Sur,Tarjeta de crédito,,,,Variable,4,30 nov 2026,3.144.272,
`;

const COMPROMISOS = `Compromisos,,,,,,,,,,
Gastos fijos que se repiten.,,,,,,,,,,
,,,,,,,,,,
Nombre,Tipo,Categoría en Saldar,Monto,Frecuencia,Día de pago,Inicio,Fin,Entidad (como en Historial),Último pago,Notas
Arriendo,Gasto,Vivienda,853.350,Mensual,1 al 5,,,Inmobiliaria,4 dic 2026,El valor cambia cada mes
Plan móvil,Gasto,Servicios públicos,129.637,Mensual,Fin de mes,,,Operador,30 nov 2026,
Música,Gasto,Entretenimiento,10.100,Mensual,2,2 ene 2027,,Música,,
Seguro de vida,Gasto,Salud,,Mensual,,,,Aseguradora,,
Recargas bus,Gasto,Transporte,,Ocasional,,,,Tarjeta bus,7 dic 2026,
`;

test('montos en formato colombiano y otros', () => {
  assert.equal(I.monto('200.263,89'), 200264);
  assert.equal(I.monto('853.350,00'), 853350);
  assert.equal(I.monto('64.575'), 64575);
  assert.equal(I.monto('$ 1.250.000'), 1250000);
  assert.equal(I.monto('1,250,000.50'), 1250001);
  assert.equal(I.monto('5,20'), 5);
  assert.equal(I.monto('Variable'), 0);
  assert.equal(I.monto(''), 0);
});

test('fechas y días de pago', () => {
  assert.equal(I.fecha('12 dic 2026'), '2026-12-12');
  assert.equal(I.fecha('2 ene 2027'), '2027-01-02');
  assert.equal(I.fecha('2026-11-30'), '2026-11-30');
  assert.equal(I.fecha('5/03/2026'), '2026-03-05');
  assert.equal(I.fecha('Sin pago visto'), '');
  assert.equal(I.dia('1 al 5'), 1);
  assert.equal(I.dia('Fin de mes'), 31);
  assert.equal(I.dia('Sin dato'), 0);
});

test('CSV con comillas, comas y saltos de línea', () => {
  const f = I.leerCSV('a,"b, c","d ""e"""\n1,"dos\nlíneas",3');
  assert.deepEqual(f, [['a', 'b, c', 'd "e"'], ['1', 'dos\nlíneas', '3']]);
  assert.deepEqual(I.leerCSV('x;y\n1;2'), [['x', 'y'], ['1', '2']]);
});

test('reconoce el tipo de pestaña aunque tenga títulos arriba', () => {
  assert.equal(I.detectar(I.leerCSV(MOVIMIENTOS)).tipo, 'movimientos');
  assert.equal(I.detectar(I.leerCSV(DEUDAS)).tipo, 'deudas');
  assert.equal(I.detectar(I.leerCSV(COMPROMISOS)).tipo, 'compromisos');
  assert.ok(I.analizarCSV(migrar({}), 'hola,mundo\n1,2').error);
});

test('deudas: importa las que tienen monto y explica las que no', () => {
  const e = migrar({});
  const r = I.analizarCSV(e, DEUDAS, HOY);
  assert.equal(r.nuevos.length, 2);
  const [coop, tarjeta] = r.nuevos;
  assert.equal(coop.tipo, 'Préstamo');
  assert.equal(coop.saldo, 10000000);
  assert.equal(coop.cuota, 381980);
  assert.equal(coop.dia, 11);
  assert.ok(coop.avisos.length);
  assert.equal(tarjeta.saldo, 1200000);
  assert.equal(tarjeta.montoOriginal, 1200000);
  assert.equal(tarjeta.tasa, 28.5);
  assert.equal(r.omitidos.length, 1);
  assert.match(r.omitidos[0].motivo, /Tarjeta almacén/);

  const n = I.aplicar(e, r);
  assert.equal(n.deuda, 2);
  assert.equal(e.deudas[1].historial[0].tipo, 'creada');
  // Importar otra vez no repite.
  const r2 = I.analizarCSV(e, DEUDAS, HOY);
  assert.equal(r2.nuevos.length, 0);
  assert.equal(r2.repetidos, 2);
});

test('movimientos: compras, abonos a deudas existentes y monedas sin confirmar', () => {
  const e = migrar({});
  I.aplicar(e, I.analizarCSV(e, DEUDAS, HOY));
  const tarjeta = e.deudas.find((d) => d.acreedor === 'Banco Uno');
  const r = I.analizarCSV(e, MOVIMIENTOS, HOY);
  assert.equal(r.nuevos.length, 4);
  assert.equal(r.omitidos.length, 1);
  assert.match(r.omitidos[0].motivo, /moneda/);
  const pago = r.nuevos.find((x) => x.clase === 'pago');
  assert.equal(pago.deudaId, tarjeta.id);
  assert.equal(pago.monto, 200264);
  // El abono a "Almacén Sur" no tiene deuda en Saldar: queda como compra de Tarjetas y créditos.
  assert.equal(r.nuevos.find((x) => x.comercio === 'Almacén Sur').clase, 'compra');

  const n = I.aplicar(e, r);
  assert.deepEqual(n, { compra: 3, pago: 1, deuda: 0, compromiso: 0 });
  assert.equal(tarjeta.saldo, 1200000, 'lo importado no baja el saldo: la hoja ya lo refleja');
  assert.ok(tarjeta.historial.some((h) => h.tipo === 'abono' && h.importado));
  const arriendo = e.compras.find((k) => k.comercio === 'Inmobiliaria');
  assert.equal(arriendo.categoria, 'vivienda');
  assert.equal(arriendo.fecha, '2026-12-04');
  assert.equal(arriendo.cuentaId, '', 'no descuenta de ninguna cuenta');
  assert.equal(I.analizarCSV(e, MOVIMIENTOS, HOY).nuevos.length, 0);
});

test('compromisos: frecuencia fija, día de pago y fecha inicial', () => {
  const e = migrar({});
  const r = I.analizarCSV(e, COMPROMISOS, HOY);
  assert.deepEqual(r.nuevos.map((x) => x.nombre), ['Arriendo', 'Plan móvil', 'Música']);
  assert.equal(r.omitidos.length, 2);
  const [arr, movil, musica] = r.nuevos;
  assert.equal(arr.inicio, '2026-12-01');
  assert.equal(arr.categoriaId, 'vivienda');
  assert.equal(movil.inicio, '2026-12-31');
  assert.equal(movil.categoriaId, 'servicios');
  assert.equal(musica.inicio, '2027-01-02');
  assert.equal(musica.categoriaId, 'ocio');
  I.aplicar(e, r);
  assert.equal(e.compromisos.length, 3);
  assert.equal(e.compromisos[0].espacioId, 'personal');
  assert.deepEqual(e.compromisos[0].cumplidos, {});
});

test('migrar conserva lo importado', () => {
  const e = migrar({ importados: ['mov|x'] });
  assert.deepEqual(e.importados, ['mov|x']);
  assert.deepEqual(migrar({}).importados, []);
});
