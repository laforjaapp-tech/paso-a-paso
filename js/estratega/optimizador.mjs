// ESTRATEGA · 10. Optimizador: estimado vs. real, tareas que conviene volver recurrentes, sobrecargas que se repiten
// y cómo reducir el tiempo total. Sin juzgar a nadie: toma en cuenta dependencias e imprevistos.
import { categoriaDe, CATEGORIAS } from './analista.mjs';
import { esAbierta, normalizar, mediana, limitar, duracionTexto, comillas, listaTexto } from './util.mjs';

/** Estimado vs. real por categoría, solo con tareas terminadas que tienen los dos datos. */
export function estimadoVsReal(tareas) {
  const grupos = new Map();
  for (const t of tareas) {
    if (t.estado !== 'completada') continue;
    const est = Number(t.duracionEstimadaMin), real = Number(t.tiempoRealMin);
    if (!(est > 0 && real > 0)) continue;
    const cat = categoriaDe(t);
    if (!grupos.has(cat)) grupos.set(cat, []);
    grupos.get(cat).push({ est, real });
  }
  return [...grupos.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([categoria, xs]) => {
    const estimadoMin = xs.reduce((s, x) => s + x.est, 0);
    const realMin = xs.reduce((s, x) => s + x.real, 0);
    return {
      categoria,
      nombre: CATEGORIAS[categoria].nombre,
      cantidad: xs.length,
      estimadoMin,
      realMin,
      desvioPct: Math.round(((realMin - estimadoMin) / estimadoMin) * 100),
      factor: Math.round(limitar(mediana(xs.map((x) => x.real / x.est)), 0.5, 3) * 100) / 100,
    };
  });
}

/** Factor de ajuste por categoría (mediana real/estimado) cuando hay al menos 3 tareas de muestra. */
export function factoresAjuste(tareas) {
  const f = {};
  for (const g of estimadoVsReal(tareas)) if (g.cantidad >= 3 && g.factor !== 1) f[g.categoria] = g.factor;
  return f;
}

const claveTitulo = (titulo) => normalizar(titulo).replace(/\d+/g, '#').replace(/\b(de|del|la|el|los|las|mes|semana|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/g, '').replace(/\s+/g, ' ').trim();

/** Tareas con el mismo nombre 3 veces o más que no son recurrentes: conviene programarlas una sola vez. */
export function sugerirRecurrentes(tareas) {
  const grupos = new Map();
  for (const t of tareas) {
    if (t.recurrente) continue;
    const k = claveTitulo(t.titulo);
    if (!k) continue;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(t);
  }
  return [...grupos.values()].filter((g) => g.length >= 3).map((g) => ({
    titulo: g[0].titulo,
    veces: g.length,
    tareasIds: g.map((t) => t.id),
    texto: `${comillas(g[0])} se ha creado ${g.length} veces: conviene volverla recurrente para no escribirla cada vez.`,
  }));
}

/** Causas de atraso que se repiten (viene de supervisor.revisar). */
export function problemasRepetidos(revision) {
  const cuenta = new Map();
  for (const a of revision.atrasadas ?? []) cuenta.set(a.causa.tipo, (cuenta.get(a.causa.tipo) ?? 0) + 1);
  return [...cuenta.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])
    .map(([tipo, veces]) => ({ tipo, veces, texto: `La causa «${tipo}» aparece en ${veces} atrasos: vale la pena atenderla de raíz.` }));
}

/** Personas que siguen con más trabajo que horas (viene de delegador.cargas). */
export function personasSobrecargadas(cargas) {
  return [...cargas.values()].filter((c) => c.asignadoMin > c.capacidadMin && c.capacidadMin >= 0)
    .map((c) => ({ personaId: c.personaId, nombre: c.nombre, excesoMin: c.asignadoMin - c.capacidadMin,
      texto: `${c.nombre} tiene ${duracionTexto(c.asignadoMin)} de trabajo para ${duracionTexto(c.capacidadMin)} disponibles; no es falta de ganas, es más de lo que cabe.` }));
}

/** Cadena de dependencias más larga entre tareas abiertas (lo que marca el tiempo mínimo del proyecto). */
export function caminoCritico(ctx, ids, { minTareas = 1 } = {}) {
  const dentro = new Set(ids);
  const largo = new Map(), previo = new Map();
  const memo = (id, visitando = new Set()) => {
    if (largo.has(id)) return largo.get(id);
    if (visitando.has(id)) return 0; // ciclo: se corta
    visitando.add(id);
    let mejor = 0, prev = null;
    for (const d of ctx.porId.get(id)?.dependeDe ?? []) {
      if (!dentro.has(d)) continue;
      const l = memo(d, visitando);
      if (l > mejor) { mejor = l; prev = d; }
    }
    visitando.delete(id);
    const total = mejor + ctx.duracion(id);
    largo.set(id, total); previo.set(id, prev);
    return total;
  };
  let fin = null, max = 0;
  for (const id of ids) {
    const l = memo(id);
    if (l > max && (minTareas <= 1 || previo.get(id) != null)) { max = l; fin = id; }
  }
  const cadena = [];
  for (let x = fin; x != null; x = previo.get(x)) cadena.push(x);
  return { tareasIds: cadena.reverse(), minutos: max };
}

/**
 * «Busca cómo reducir el tiempo»: agrupar salidas, repartir lo que va en paralelo, duplicados, estimaciones, cadena crítica.
 * @returns {{sugerencias:{tipo:string, texto:string, ahorroMin:number, tareasIds:string[]}[], ahorroTotalMin:number, texto:string}}
 */
export function buscarReduccion(ctx, { personaId = null, proyectoId = null, cargas = null } = {}) {
  const abiertas = ctx.tareas.filter((t) => esAbierta(t) && !ctx.analisis.get(t.id).esMadre
    && (!personaId || t.responsables.includes(personaId) || !t.responsables.length)
    && (!proyectoId || ctx.enProyecto(t.id, proyectoId)));
  const sugerencias = [];

  // 1. Agrupar salidas a la calle (compras, trámites, pagos)
  const AHORRO_SALIDA = { compras: 20, tramite: 30, pago: 5 };
  for (const cat of Object.keys(AHORRO_SALIDA)) {
    const g = abiertas.filter((t) => ctx.analisis.get(t.id).categoria === cat && !t.inicioFijo);
    if (g.length >= 2) {
      const ahorro = AHORRO_SALIDA[cat] * (g.length - 1);
      sugerencias.push({ tipo: 'agrupar', ahorroMin: ahorro, tareasIds: g.map((t) => t.id),
        texto: `Hacer juntas ${g.length} tareas de ${CATEGORIAS[cat].nombre} (${listaTexto(g.slice(0, 4).map(comillas))}${g.length > 4 ? '…' : ''}) en una sola salida: ahorra cerca de ${duracionTexto(ahorro)}.` });
    }
  }

  // 2. Posibles duplicados
  const vistos = new Map();
  for (const t of abiertas) {
    const k = normalizar(t.titulo);
    if (vistos.has(k)) sugerencias.push({ tipo: 'duplicado', ahorroMin: ctx.duracion(t.id), tareasIds: [vistos.get(k).id, t.id],
      texto: `${comillas(t)} aparece dos veces; si es la misma, una sobra (ahorra ${duracionTexto(ctx.duracion(t.id))}).` });
    else vistos.set(k, t);
  }

  // 3. Lo que va en paralelo y puede hacerlo otra persona con horas libres
  if (cargas && personaId) {
    const libres = [...cargas.values()].filter((c) => c.personaId !== personaId && c.capacidadMin - c.asignadoMin >= 60)
      .sort((a, b) => (b.capacidadMin - b.asignadoMin) - (a.capacidadMin - a.asignadoMin));
    const propias = abiertas.filter((t) => t.responsables.includes(personaId) && !ctx.dep.bloqueo.get(t.id)?.bloqueada && !t.esObligatoria)
      .sort((a, b) => ctx.duracion(b.id) - ctx.duracion(a.id)).slice(0, 2);
    propias.forEach((t, i) => {
      const otro = libres[i];
      if (otro && otro.capacidadMin - otro.asignadoMin >= ctx.duracion(t.id)) sugerencias.push({ tipo: 'paralelo', ahorroMin: ctx.duracion(t.id), tareasIds: [t.id],
        texto: `${comillas(t)} no depende de nada; ${otro.nombre} tiene horas libres y podría hacerla en paralelo (le libera ${duracionTexto(ctx.duracion(t.id))} de agenda; se haría como propuesta).` });
    });
  }

  // 4. Estimaciones que el historial dice que sobran
  for (const [cat, f] of Object.entries(ctx.factores)) {
    if (f < 0.9) sugerencias.push({ tipo: 'estimacion', ahorroMin: 0, tareasIds: [],
      texto: `Sus tareas de ${CATEGORIAS[cat].nombre} suelen tomar menos de lo estimado (×${f}); el motor ya ajusta esas estimaciones.` });
  }

  // 5. Cadena crítica
  const cc = caminoCritico(ctx, abiertas.map((t) => t.id), { minTareas: 2 });
  if (cc.tareasIds.length >= 2) {
    sugerencias.push({ tipo: 'cadena', ahorroMin: 0, tareasIds: cc.tareasIds,
      texto: `La cadena más larga es ${cc.tareasIds.map((id) => comillas(ctx.porId.get(id))).join(' → ')} (${duracionTexto(cc.minutos)}). Acortar o repartir cualquiera de esas adelanta todo lo demás.` });
  }

  const ahorroTotalMin = sugerencias.reduce((s, x) => s + x.ahorroMin, 0);
  const texto = sugerencias.length
    ? `Encontré ${sugerencias.length} forma${sugerencias.length > 1 ? 's' : ''} de ganar tiempo${ahorroTotalMin ? ` (hasta ${duracionTexto(ahorroTotalMin)})` : ''}.`
    : 'No encontré cómo reducir más el tiempo sin quitar trabajo: el plan ya está ajustado.';
  return { sugerencias, ahorroTotalMin, texto };
}
