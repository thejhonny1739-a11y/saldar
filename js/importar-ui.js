// Pantalla para importar pestañas de una hoja de cálculo (CSV). La lógica está en importar.js.
import { esc, modal } from './util.js';
import * as I from './importar.js';

const ORDEN = { deudas: 0, compromisos: 1, movimientos: 2 };
const NOMBRE = { deudas: 'Deudas', compromisos: 'Compromisos', movimientos: 'Movimientos' };

// Analiza y aplica los archivos en orden (primero deudas, para que los abonos encuentren su deuda).
function procesar(estado, textos) {
  const analisis = textos.map((t) => ({ ...t, r: I.analizarCSV(estado, t.texto) }))
    .sort((a, b) => (ORDEN[a.r.tipo] ?? 9) - (ORDEN[b.r.tipo] ?? 9));
  const total = { compra: 0, pago: 0, deuda: 0, compromiso: 0 };
  for (const a of analisis) {
    if (a.r.error) continue;
    a.r = I.analizarCSV(estado, a.texto); // de nuevo, ya con lo anterior aplicado
    const n = I.aplicar(estado, a.r);
    for (const k of Object.keys(total)) total[k] += n[k];
  }
  return { analisis, total };
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function resumen({ analisis, total }) {
  const partes = [
    total.deuda && plural(total.deuda, 'deuda', 'deudas'),
    total.compromiso && plural(total.compromiso, 'compromiso', 'compromisos'),
    total.compra && plural(total.compra, 'compra', 'compras'),
    total.pago && plural(total.pago, 'abono a deudas', 'abonos a deudas')
  ].filter(Boolean);
  const archivos = analisis.map((a) => {
    if (a.r.error) return `<p class="nota"><b>${esc(a.nombre)}</b>: ${esc(a.r.error)}</p>`;
    const avisos = a.r.nuevos.filter((x) => x.avisos && x.avisos.length).map((x) => `<li>${esc(x.nombre)}: ${esc(x.avisos.join(', '))}</li>`);
    const omit = a.r.omitidos.map((o) => `<li>Fila ${o.fila}: ${esc(o.motivo)}</li>`);
    return `<p class="nota" style="margin-bottom:4px"><b>${esc(a.nombre)}</b> (${NOMBRE[a.r.tipo]}): ${plural(a.r.nuevos.length, 'nuevo', 'nuevos')}${a.r.repetidos ? `, ${plural(a.r.repetidos, 'ya estaba', 'ya estaban')}` : ''}${omit.length ? `, ${plural(omit.length, 'omitido', 'omitidos')}` : ''}.</p>
      ${avisos.length || omit.length ? `<ul class="nota" style="margin:0 0 10px 18px;padding:0">${avisos.join('')}${omit.join('')}</ul>` : ''}`;
  }).join('');
  return { texto: partes.length ? partes.join(', ') : 'Nada nuevo', archivos, hay: partes.length > 0 };
}

export function abrir(ctx) {
  const m = modal(`
    <h2>Importar desde una hoja</h2>
    <p class="nota">Trae tus <b>Deudas</b>, <b>Compromisos</b> y <b>Movimientos</b> desde Google Sheets o Excel.</p>
    <ol class="nota" style="margin:0 0 12px 18px;padding:0">
      <li>En Google Sheets abre la pestaña y toca <b>Archivo &gt; Descargar &gt; Valores separados por comas (.csv)</b>.</li>
      <li>Repite con cada pestaña que quieras traer.</li>
      <li>Elige aquí los archivos, todos juntos o uno por uno.</li>
    </ol>
    <p class="nota">Antes de guardar ves qué se va a agregar. Lo que ya importaste no se repite, y lo importado no cambia el saldo de tus cuentas ni de tus deudas.</p>
    <div id="prev"></div>
    <div class="error" id="err"></div>
    <button class="btn" id="elegir" style="max-width:none">Elegir archivos CSV</button>
    <button class="btn" id="ok" style="max-width:none;display:none">Importar</button>
    <button class="volver" id="cancel">Cancelar</button>`);
  const $ = (s) => m.el.querySelector(s);
  $('#cancel').onclick = m.cerrar;
  let textos = [];

  $('#elegir').onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = true;
    inp.accept = '.csv,text/csv,text/plain';
    inp.onchange = async () => {
      $('#err').textContent = '';
      try {
        textos = await Promise.all([...inp.files].map(async (f) => ({ nombre: f.name, texto: await f.text() })));
      } catch { $('#err').textContent = 'No se pudo leer el archivo.'; return; }
      if (!textos.length) return;
      // Vista previa sobre una copia: no toca tus datos hasta que confirmes.
      const r = resumen(procesar(structuredClone(ctx.sesion().estado), textos));
      $('#prev').innerHTML = `<div class="card" style="margin:8px 0 12px"><b>Se agregará: ${esc(r.texto)}</b>${r.archivos}</div>`;
      $('#ok').style.display = r.hay ? '' : 'none';
      $('#elegir').textContent = 'Elegir otros archivos';
      $('#elegir').className = 'btn sec';
    };
    inp.click();
  };

  $('#ok').onclick = async () => {
    const e = ctx.sesion().estado;
    const copia = structuredClone(e);
    const r = resumen(procesar(e, textos));
    try { await ctx.guardar(); } catch { Object.assign(e, copia); return; }
    m.cerrar();
    ctx.aviso(`Importado: ${r.texto}`);
    ctx.ir('inicio', null);
  };
}
