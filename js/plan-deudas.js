// Plan para salir de deudas: avalancha (primero la tasa más alta) o bola de nieve (primero el saldo más pequeño).
// Cada mes se pagan todas las cuotas; el dinero extra y las cuotas de las deudas ya pagadas van a la deuda objetivo.
// Lógica pura, sin pantalla. Interés mensual = tasa anual / 12, igual que calculos.proyeccion.

const MAX_MESES = 600;

export function simular(deudas, extra = 0, estrategia = 'avalancha') {
  const ds = deudas.filter((d) => d.saldo > 0)
    .map((d) => ({ id: d.id, nombre: d.nombre, saldo: d.saldo, r: (d.tasa || 0) / 100 / 12, cuota: Math.max(0, d.cuota || 0), tasa: d.tasa || 0 }));
  if (!ds.length) return { meses: 0, interes: 0, orden: [] };
  const presupuesto = ds.reduce((t, d) => t + d.cuota, 0) + Math.max(0, extra);
  if (presupuesto <= 0) return { imposible: true, motivo: 'sin-cuotas' };
  const prioridad = estrategia === 'bola'
    ? (a, b) => a.saldo - b.saldo || b.tasa - a.tasa
    : (a, b) => b.tasa - a.tasa || a.saldo - b.saldo;

  const orden = [];
  let interes = 0, mes = 0;
  while (ds.some((d) => d.saldo > 0.5)) {
    if (++mes > MAX_MESES) return { imposible: true, motivo: 'no-alcanza' };
    const vivas = ds.filter((d) => d.saldo > 0.5);
    for (const d of vivas) { const i = d.saldo * d.r; d.saldo += i; interes += i; }
    let disponible = presupuesto;
    // 1) Cuota mínima de cada deuda.
    for (const d of vivas) { const p = Math.min(d.cuota, d.saldo, disponible); d.saldo -= p; disponible -= p; }
    // 2) Lo que sobra, a la deuda objetivo (y a la siguiente si esa se termina).
    for (const d of vivas.filter((x) => x.saldo > 0.5).sort(prioridad)) {
      if (disponible <= 0) break;
      const p = Math.min(d.saldo, disponible); d.saldo -= p; disponible -= p;
    }
    // Si en un mes nada baja, nunca se termina.
    if (mes === 1 && vivas.every((d) => d.saldo >= deudas.find((x) => x.id === d.id).saldo)) return { imposible: true, motivo: 'no-alcanza' };
    for (const d of vivas) if (d.saldo <= 0.5 && !orden.some((o) => o.id === d.id)) { d.saldo = 0; orden.push({ id: d.id, nombre: d.nombre, mes }); }
  }
  return { meses: mes, interes: Math.round(interes), orden };
}

// Compara las dos estrategias y dice cuál conviene.
export function comparar(deudas, extra = 0) {
  const av = simular(deudas, extra, 'avalancha');
  const bo = simular(deudas, extra, 'bola');
  let mejor = null;
  if (!av.imposible && !bo.imposible) mejor = av.interes < bo.interes ? 'avalancha' : bo.interes < av.interes ? 'bola' : (bo.meses < av.meses ? 'bola' : 'avalancha');
  return { avalancha: av, bola: bo, mejor, ahorro: mejor ? Math.abs(av.interes - bo.interes) : 0 };
}
