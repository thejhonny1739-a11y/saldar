// Importación desde una hoja de cálculo (CSV exportado de Google Sheets o Excel). Lógica pura, sin pantalla.
// Reconoce tres tipos de pestaña por sus encabezados:
//   Movimientos:  Fecha, Concepto, Entidad o comercio, Monto, Moneda, Categoría
//   Deudas:       Nombre, Acreedor, Tipo, Monto original, Saldo actual, Tasa anual %, Cuota, Día de pago, Notas
//   Compromisos:  Nombre, Tipo, Categoría en Saldar, Monto, Frecuencia, Día de pago, Inicio, Fin, Notas
// Nada se guarda aquí: `analizarCSV` arma una vista previa y `aplicar` la agrega al estado, sin repetir lo ya importado.
import { normalizar } from './lector.js';
import { aISO } from './calculos.js';

// Minúsculas y sin tildes, pero conserva guiones, barras y puntos (los necesitan las fechas).
const base = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

/* ---------- CSV ---------- */

// Lee CSV con comillas, comas o punto y coma, y saltos de línea dentro de comillas.
export function leerCSV(texto) {
  const t = String(texto || '').replace(/^﻿/, '');
  const primera = t.split(/\r?\n/, 1)[0] || '';
  const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';' : ',';
  const filas = [];
  let fila = [], celda = '', comillas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (comillas) {
      if (ch === '"' && t[i + 1] === '"') { celda += '"'; i++; }
      else if (ch === '"') comillas = false;
      else celda += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === sep) { fila.push(celda); celda = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      fila.push(celda); filas.push(fila); fila = []; celda = '';
    } else celda += ch;
  }
  if (celda !== '' || fila.length) { fila.push(celda); filas.push(fila); }
  return filas.map((f) => f.map((c) => c.trim()));
}

/* ---------- Valores ---------- */

// "200.263,89" -> 200264 · "1,250,000.50" -> 1250001 · "$ 64.575" -> 64575 · "Variable" -> 0. Siempre pesos enteros.
export function monto(txt) {
  let s = String(txt || '').replace(/[^\d.,-]/g, '');
  if (!/\d/.test(s)) return 0;
  const hayPunto = s.includes('.'), hayComa = s.includes(',');
  let dec = '';
  if (hayPunto && hayComa) dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
  else if (hayPunto || hayComa) {
    const sep = hayPunto ? '.' : ',';
    const partes = s.split(sep);
    // Repetido (1.250.000) o seguido de 3 dígitos (64.575): es de miles. Si no (5,20): decimal.
    if (partes.length === 2 && partes[1].length !== 3) dec = sep;
  }
  if (dec) {
    const i = s.lastIndexOf(dec);
    s = s.slice(0, i).replace(/[.,]/g, '') + '.' + s.slice(i + 1);
  } else s = s.replace(/[.,]/g, '');
  const n = Math.round(Math.abs(Number(s)));
  return Number.isFinite(n) ? n : 0;
}

const MESES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };

// "12 dic 2026", "2026-12-12", "12/12/2026" -> "2026-12-12" (o '' si no se entiende).
export function fecha(txt) {
  const s = base(txt);
  const pad = (n) => String(n).padStart(2, '0');
  const ok = (y, m, d) => (y > 1990 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : '');
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\s*(?:de\s+)?([a-z]{3})[a-z]*\.?\s*(?:de\s+)?(\d{4})/);
  if (m && MESES[m[2]]) return ok(+m[3], MESES[m[2]], +m[1]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (m) return ok(+m[3], +m[2], +m[1]);
  return '';
}

// "1 al 5" -> 1 · "Fin de mes" -> 31 · "Sin dato" -> 0
export function dia(txt) {
  const s = base(txt);
  if (s.includes('fin')) return 31;
  const m = s.match(/\d{1,2}/);
  const n = m ? Number(m[0]) : 0;
  return n >= 1 && n <= 31 ? n : 0;
}

const FRECUENCIA = { 'una vez': 'unico', unico: 'unico', semanal: 'semanal', quincenal: 'quincenal', mensual: 'mensual', bimensual: 'bimensual', trimestral: 'trimestral', semestral: 'semestral', anual: 'anual' };
function frecuencia(txt) {
  const s = base(txt).replace(/\(.*\)/, '').trim();
  return FRECUENCIA[s] || '';
}

const TIPO_DEUDA = [['tarjeta', 'Tarjeta de crédito'], ['alkosto', 'Almacén / Alkosto'], ['almacen', 'Almacén / Alkosto'], ['credito', 'Préstamo'], ['prestamo', 'Préstamo'], ['persona', 'Persona'], ['servicio', 'Servicio']];
function tipoDeuda(txt) {
  const s = normalizar(txt);
  return (TIPO_DEUDA.find(([k]) => s.includes(k)) || [null, 'Otro'])[1];
}

// Busca la categoría por nombre ("Servicios públicos") o id ("servicios").
function categoria(estado, txt, tipo) {
  const s = normalizar(txt);
  const lista = (estado.categorias || []).filter((k) => k.tipo === tipo);
  const k = lista.find((x) => normalizar(x.nombre) === s || x.id === s);
  return k ? k.id : (tipo === 'ingreso' ? 'otros-ing' : 'otros');
}

/* ---------- Detección de la pestaña ---------- */

const COLUMNAS = {
  movimientos: { fecha: ['fecha'], concepto: ['concepto'], comercio: ['entidad o comercio', 'comercio', 'entidad'], monto: ['monto', 'valor'], moneda: ['moneda'], categoria: ['categoria', 'categoria en saldar'], ref: ['cus referencia', 'referencia'] },
  deudas: { nombre: ['nombre'], acreedor: ['acreedor como en historial', 'acreedor'], tipo: ['tipo'], montoOriginal: ['monto original'], saldo: ['saldo actual', 'saldo'], tasa: ['tasa anual', 'tasa'], cuota: ['cuota'], dia: ['dia de pago'], notas: ['notas'] },
  compromisos: { nombre: ['nombre'], tipo: ['tipo'], categoria: ['categoria en saldar', 'categoria'], monto: ['monto'], frecuencia: ['frecuencia'], dia: ['dia de pago'], inicio: ['inicio'], fin: ['fin'], notas: ['notas'] }
};
const CLAVE = { movimientos: ['fecha', 'monto', 'comercio'], deudas: ['nombre', 'acreedor', 'cuota'], compromisos: ['nombre', 'monto', 'frecuencia'] };

// Mapa columna -> índice, usando la PRIMERA columna que coincide (las tablas auxiliares a la derecha se ignoran).
function indices(encabezado, tipo) {
  const enc = encabezado.map(normalizar);
  const r = {};
  for (const [campo, nombres] of Object.entries(COLUMNAS[tipo])) {
    for (const n of nombres) { const i = enc.indexOf(n); if (i >= 0) { r[campo] = i; break; } }
  }
  return r;
}

// Encuentra la fila de encabezados (puede haber títulos arriba) y el tipo de pestaña.
export function detectar(filas) {
  for (let f = 0; f < Math.min(filas.length, 15); f++) {
    for (const tipo of ['deudas', 'compromisos', 'movimientos']) {
      const idx = indices(filas[f], tipo);
      if (CLAVE[tipo].every((c) => idx[c] !== undefined)) return { tipo, fila: f, idx };
    }
  }
  return null;
}

/* ---------- Análisis (vista previa) ---------- */

export const huella = (partes) => partes.map((p) => normalizar(String(p))).join('|');

// Devuelve { tipo, nuevos: [...], repetidos, omitidos: [{ fila, motivo }] }. No modifica el estado.
export function analizarCSV(estado, texto, hoy = new Date()) {
  const filas = leerCSV(texto);
  const d = detectar(filas);
  if (!d) return { error: 'No reconozco este archivo. Exporta una de las pestañas Movimientos, Deudas o Compromisos como CSV.' };
  const ya = new Set(estado.importados || []);
  const r = { tipo: d.tipo, nuevos: [], repetidos: 0, omitidos: [] };
  const v = (fila, campo) => (d.idx[campo] === undefined ? '' : fila[d.idx[campo]] || '');
  for (let i = d.fila + 1; i < filas.length; i++) {
    const fila = filas[i];
    const n = i + 1;
    if (!fila.slice(0, 9).some((c) => c)) continue;
    let item;
    if (d.tipo === 'movimientos') item = movimiento(estado, fila, v, n, r);
    else if (d.tipo === 'deudas') item = deuda(estado, fila, v, n, r);
    else item = compromiso(estado, fila, v, n, r, hoy);
    if (!item) continue;
    if (ya.has(item.huella) || r.nuevos.some((x) => x.huella === item.huella)) { r.repetidos++; continue; }
    r.nuevos.push(item);
  }
  return r;
}

function movimiento(estado, fila, v, n, r) {
  const f = fecha(v(fila, 'fecha'));
  const comercio = v(fila, 'comercio') || v(fila, 'concepto');
  const m = monto(v(fila, 'monto'));
  const moneda = normalizar(v(fila, 'moneda'));
  if (!f || !comercio) { if (v(fila, 'fecha') || comercio) r.omitidos.push({ fila: n, motivo: 'Falta la fecha o el comercio' }); return null; }
  if (moneda && moneda !== 'cop') { r.omitidos.push({ fila: n, motivo: `${comercio}: moneda sin confirmar` }); return null; }
  if (m <= 0) { r.omitidos.push({ fila: n, motivo: `${comercio}: sin monto` }); return null; }
  const cat = categoria(estado, v(fila, 'categoria'), 'gasto');
  const concepto = v(fila, 'concepto');
  // Abonos a una deuda que ya existe en Saldar (mismo acreedor): van como pago de esa deuda.
  const deudaId = cat === 'tarjetas' ? deudaDe(estado, comercio) : null;
  return { clase: deudaId ? 'pago' : 'compra', fecha: f, comercio, monto: m, categoria: cat, deudaId, nota: concepto && concepto !== comercio ? concepto : '', huella: huella(['mov', f, m, comercio]) };
}

function deudaDe(estado, entidad) {
  const s = normalizar(entidad);
  if (!s) return null;
  const d = (estado.deudas || []).find((x) => {
    const a = normalizar(x.acreedor || '');
    return a && (a === s || a.includes(s) || s.includes(a));
  });
  return d ? d.id : null;
}

function deuda(estado, fila, v, n, r) {
  const nombre = v(fila, 'nombre');
  if (!nombre) return null;
  const montoOriginal = monto(v(fila, 'montoOriginal'));
  const saldoTxt = v(fila, 'saldo');
  const saldo = saldoTxt ? monto(saldoTxt) : montoOriginal;
  if (!montoOriginal && !saldo) { r.omitidos.push({ fila: n, motivo: `${nombre}: faltan el monto original y el saldo actual` }); return null; }
  if (estado.deudas.some((x) => normalizar(x.nombre) === normalizar(nombre))) { r.repetidos++; return null; }
  const tasa = Number(String(v(fila, 'tasa')).replace(',', '.').replace(/[^\d.]/g, '')) || 0;
  const avisos = [];
  if (!saldoTxt) avisos.push('sin saldo actual: se usa el monto original');
  return {
    clase: 'deuda', nombre, acreedor: v(fila, 'acreedor'), tipo: tipoDeuda(v(fila, 'tipo')),
    montoOriginal: montoOriginal || saldo, saldo, tasa: tasa > 300 ? 0 : tasa, cuota: monto(v(fila, 'cuota')), dia: dia(v(fila, 'dia')),
    notas: v(fila, 'notas').slice(0, 300), avisos, huella: huella(['deuda', nombre])
  };
}

function compromiso(estado, fila, v, n, r, hoy) {
  const nombre = v(fila, 'nombre');
  if (!nombre) return null;
  const tipo = normalizar(v(fila, 'tipo')) === 'ingreso' ? 'ingreso' : 'gasto';
  const m = monto(v(fila, 'monto'));
  const frec = frecuencia(v(fila, 'frecuencia'));
  if (!frec) { r.omitidos.push({ fila: n, motivo: `${nombre}: frecuencia "${v(fila, 'frecuencia') || 'vacía'}" no es fija` }); return null; }
  if (m <= 0) { r.omitidos.push({ fila: n, motivo: `${nombre}: falta el monto` }); return null; }
  if (estado.compromisos.some((x) => normalizar(x.nombre) === normalizar(nombre))) { r.repetidos++; return null; }
  let inicio = fecha(v(fila, 'inicio'));
  const dd = dia(v(fila, 'dia'));
  if (!inicio) {
    // Sin fecha inicial: el día de pago en el mes actual (o hoy si no hay día).
    const ult = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
    inicio = aISO(new Date(hoy.getFullYear(), hoy.getMonth(), dd ? Math.min(dd, ult) : hoy.getDate()));
  }
  const fin = fecha(v(fila, 'fin')) || null;
  return {
    clase: 'compromiso', nombre, tipo, monto: m, categoriaId: categoria(estado, v(fila, 'categoria'), tipo),
    frecuencia: frec, inicio, fin: fin && fin >= inicio ? fin : null, nota: v(fila, 'notas').slice(0, 80),
    avisos: dd ? [] : ['sin día de pago: empieza hoy'], huella: huella(['comp', nombre])
  };
}

/* ---------- Aplicar ---------- */

// Agrega lo nuevo al estado. Lo importado no mueve el saldo de tus cuentas ni de tus deudas:
// la hoja ya refleja lo pagado. Devuelve cuántos de cada clase se agregaron.
export function aplicar(estado, analisis, ahora = Date.now()) {
  const cuenta = { compra: 0, pago: 0, deuda: 0, compromiso: 0 };
  if (!analisis || !analisis.nuevos) return cuenta;
  if (!Array.isArray(estado.importados)) estado.importados = [];
  const espacioId = estado.ajustes.espacioActivo || ((estado.espacios || [])[0] || {}).id;
  for (const x of analisis.nuevos) {
    const id = crypto.randomUUID();
    if (x.clase === 'compra') {
      estado.compras.push({ id, comercio: x.comercio, monto: x.monto, fecha: x.fecha, tarjeta: '', categoria: x.categoria, nota: x.nota, cuentaId: '', origen: 'hoja', creada: ahora });
    } else if (x.clase === 'pago') {
      const d = estado.deudas.find((k) => k.id === x.deudaId);
      if (!d) continue;
      estado.pagos.push({ id, deudaId: d.id, monto: x.monto, fecha: x.fecha, nota: 'Importado de la hoja', cuentaId: '', importado: true });
      d.historial.push({ id: crypto.randomUUID(), f: ahora, tipo: 'abono', monto: x.monto, fecha: x.fecha, nota: 'Importado de la hoja', pagoId: id, importado: true });
    } else if (x.clase === 'deuda') {
      estado.deudas.push({
        id, nombre: x.nombre, acreedor: x.acreedor, tipo: x.tipo, montoOriginal: x.montoOriginal, saldo: x.saldo, tasa: x.tasa,
        cuota: x.cuota, dia: x.dia, notas: x.notas, tarjeta: '', espacioId, creada: ahora, planDesde: ahora,
        historial: [{ id: crypto.randomUUID(), f: ahora, tipo: 'creada' }]
      });
    } else if (x.clase === 'compromiso') {
      estado.compromisos.push({
        id, nombre: x.nombre, tipo: x.tipo, monto: x.monto, categoriaId: x.categoriaId, frecuencia: x.frecuencia,
        inicio: x.inicio, fin: x.fin, avisoDias: 1, espacioId, nota: x.nota, cuentaId: 'auto', creada: ahora, cumplidos: {}
      });
    } else continue;
    estado.importados.push(x.huella);
    cuenta[x.clase]++;
  }
  return cuenta;
}
