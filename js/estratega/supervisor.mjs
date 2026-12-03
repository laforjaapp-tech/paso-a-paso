// ESTRATEGA · 7. Supervisor: pendientes, atrasadas, por vencer, bloqueadas, abandonadas y completadas;
// para cada atraso, la causa probable y la solución sugerida. Informe de la semana. Progreso de la tarea madre.
import { MIN_DIA, aMinutos, esAbierta, vencimientoDe, fechaTexto, horaTexto, duracionTexto, comillas, fechaISO, mayuscula, isoMin } from './util.mjs';
import { asegurarContexto } from './contexto.mjs';
import { cargas as calcularCargas } from './delegador.mjs';
import { estaAusente, planificar } from './planificador.mjs';
import { categoriaDe, CATEGORIAS } from './analista.mjs';
import { crearPropuesta } from './propuestas.mjs';

/**
 * Progreso de una tarea en porcentaje. La tarea madre NUNCA se completa sola: su porcentaje sale de sus
 * subtareas (pesadas por duración), y cerrarla es un paso aparte.
 */
export function calcularProgreso(ctx, id, profundidad = 0) {
  const t = ctx.porId.get(id);
  if (!t) return { porcentaje: 0, texto: '' };
  if (t.estado === 'completada') return { porcentaje: 100, texto: 'Completada' };
  const hijos = (ctx.hijos.get(id) ?? []).map((h) => ctx.porId.get(h)).filter((h) => h.estado !== 'cancelada');
  if (hijos.length && profundidad < 4) {
    let peso = 0, hecho = 0, terminadas = 0;
    for (const h of hijos) {
      const w = Math.max(1, Number(h.duracionEstimadaMin) || ctx.analisis.get(h.id).duracionMin);
      const p = calcularProgreso(ctx, h.id, profundidad + 1).porcentaje;
      peso += w; hecho += (w * p) / 100;
      if (h.estado === 'completada') terminadas++;
    }
    const porcentaje = Math.floor((hecho / peso) * 100);
    return {
      porcentaje, hechas: terminadas, total: hijos.length,
      listaParaCerrar: terminadas === hijos.length,
      texto: `${terminadas} de ${hijos.length} subtareas (${porcentaje} %)${terminadas === hijos.length ? '. Todo está hecho: cerrar la tarea madre es un paso aparte.' : ''}`,
    };
  }
  if (Number(t.partesTotal) > 0) {
    const porcentaje = Math.floor((Number(t.partesHechas || 0) / Number(t.partesTotal)) * 100);
    return { porcentaje, hechas: Number(t.partesHechas || 0), total: Number(t.partesTotal), texto: `${t.partesHechas || 0} de ${t.partesTotal} partes (${porcentaje} %)` };
  }
  if (t.pasos.length) {
    const h = t.pasos.filter((p) => p?.hecho).length;
    const porcentaje = Math.floor((h / t.pasos.length) * 100);
    return { porcentaje, hechas: h, total: t.pasos.length, texto: `${h} de ${t.pasos.length} pasos (${porcentaje} %)` };
  }
  return { porcentaje: 0, texto: 'Sin empezar' };
}

/**
 * Causa probable de un atraso (o de un riesgo), sin juzgar a nadie, y qué hacer.
 * @returns {{tipo:string, texto:string, solucion:string}}
 */
export function causaProbable(ctx, t, cargasMap) {
  const b = ctx.dep.bloqueo.get(t.id);
  if (b?.bloqueada && b.tipo === 'dependencia') {
    const d = ctx.porId.get(b.por[0]);
    const quien = d.responsables.length ? ` (responsable: ${ctx.nombreDe(d.responsables[0])})` : '';
    return { tipo: 'dependencia', texto: `depende de ${comillas(d)}, que todavía no está terminada${quien}`, solucion: `adelantar ${comillas(d)} o hablar con su responsable` };
  }
  if (b?.bloqueada) return { tipo: b.tipo === 'ciclo' ? 'ciclo' : 'bloqueo', texto: b.razon, solucion: b.tipo === 'ciclo' ? 'quitar una de las dependencias del ciclo' : 'resolver lo que la tiene bloqueada' };
  if (!t.responsables.length) return { tipo: 'sin_responsable', texto: 'no tiene responsable', solucion: 'asignarle a alguien (el delegador sugiere quién, como propuesta)' };
  const ausente = t.responsables.map((r) => ctx.personasPorId.get(r)).find((p) => p && estaAusente(p, ctx.ahoraMin));
  if (ausente) return { tipo: 'ausencia', texto: `${ausente.nombre} no está disponible`, solucion: 'pasarla a otra persona o esperar su regreso (como propuesta)' };
  const sobre = t.responsables.map((r) => cargasMap.get(r)).find((c) => c && c.asignadoMin > c.capacidadMin);
  if (sobre) return { tipo: 'sobrecarga', texto: `${sobre.nombre} tiene más trabajo que horas (${duracionTexto(sobre.asignadoMin)} para ${duracionTexto(sobre.capacidadMin)})`, solucion: 'mover o delegar parte de su trabajo' };
  if (Number(t.tiempoRealMin) > Number(t.duracionEstimadaMin || ctx.analisis.get(t.id).duracionMin)) {
    return { tipo: 'estimacion', texto: `ha tomado más de lo estimado (${duracionTexto(Number(t.tiempoRealMin))} contra ${duracionTexto(Number(t.duracionEstimadaMin || ctx.analisis.get(t.id).duracionMin))})`, solucion: 'ajustar la estimación y darle más tiempo' };
  }
  if (t.faltaMaterial || t.faltaPresupuesto) return { tipo: 'recursos', texto: t.faltaMaterial ? `falta material${typeof t.faltaMaterial === 'string' ? `: ${t.faltaMaterial}` : ''}` : 'falta presupuesto', solucion: 'conseguir lo que falta antes de seguir' };
  return { tipo: 'imprevisto', texto: 'los datos no muestran una causa clara; pudo ser un imprevisto', solucion: 'darle una nueva fecha realista y un espacio en el plan' };
}

/** Revisión general del cumplimiento. */
export function revisar(estadoOCtx, { ahora, diasAbandono = 7, diasPorVencer = 2, personaId = null } = {}) {
  const ctx = asegurarContexto(estadoOCtx, ahora);
  const cargasMap = calcularCargas(ctx);
  const r = { pendientes: [], enProgreso: [], atrasadas: [], porVencer: [], bloqueadas: [], abandonadas: [], completadas: [], sinResponsable: [] };
  const fila = (t) => ({ tareaId: t.id, titulo: t.titulo, responsables: t.responsables });
  for (const t of ctx.tareas) {
    if (personaId && !t.responsables.includes(personaId)) continue;
    if (t.estado === 'completada') { r.completadas.push(fila(t)); continue; }
    if (!esAbierta(t)) continue;
    (t.estado === 'en_progreso' ? r.enProgreso : r.pendientes).push(fila(t));
    const venc = vencimientoDe(t);
    if (venc != null && venc <= ctx.ahoraMin) {
      const causa = causaProbable(ctx, t, cargasMap);
      r.atrasadas.push({ ...fila(t), diasAtraso: Math.max(0, Math.floor((ctx.ahoraMin - venc) / MIN_DIA)), vencio: fechaTexto(venc - 1), causa,
        texto: `${mayuscula(comillas(t))} venció el ${fechaTexto(venc - 1)}. Causa probable: ${causa.texto}. Sugerencia: ${causa.solucion}.` });
    } else if (venc != null && venc - ctx.ahoraMin <= diasPorVencer * MIN_DIA) r.porVencer.push({ ...fila(t), vence: fechaTexto(venc - 1) });
    const b = ctx.dep.bloqueo.get(t.id);
    if (b?.bloqueada) r.bloqueadas.push({ ...fila(t), razon: b.razon });
    if (!t.responsables.length) r.sinResponsable.push(fila(t));
    const mov = aMinutos(t.actualizadaEn) ?? aMinutos(t.creadaEn);
    if (mov != null && ctx.ahoraMin - mov >= diasAbandono * MIN_DIA && !b?.bloqueada) {
      r.abandonadas.push({ ...fila(t), diasSinMovimiento: Math.floor((ctx.ahoraMin - mov) / MIN_DIA) });
    }
  }
  r.atrasadas.sort((a, b) => b.diasAtraso - a.diasAtraso || (a.tareaId < b.tareaId ? -1 : 1));
  r.resumen = `${r.atrasadas.length} atrasada(s), ${r.porVencer.length} por vencer, ${r.bloqueadas.length} bloqueada(s), ${r.abandonadas.length} sin movimiento, ${r.completadas.length} completada(s).`;
  return r;
}

/**
 * Una tarea no se completó a tiempo: busca la causa, le busca nuevo espacio en el plan y lo explica.
 * Si conviene cambiar la fecha, lo deja como propuesta (con autorización si es obligatoria).
 */
export function recalcularIncumplida(estadoOCtx, tareaId, { ahora, dias = 7 } = {}) {
  const ctx = asegurarContexto(estadoOCtx, ahora);
  const t = ctx.porId.get(String(tareaId));
  const venc = vencimientoDe(t);
  const causa = causaProbable(ctx, t, calcularCargas(ctx));
  const persona = t.responsables[0] ?? null;
  const plan = planificar(ctx, { personaId: persona ?? undefined, dias });
  const suyos = plan.items.filter((x) => x.tareaId === t.id);
  const explicacion = [`${mayuscula(comillas(t))} no se completó a tiempo${venc != null ? ` (vencía el ${fechaTexto(venc - 1)})` : ''}.`, `Causa probable: ${causa.texto}.`];
  let propuesta = null;
  if (suyos.length) {
    const ini = aMinutos(suyos[0].inicio), fin = aMinutos(suyos[suyos.length - 1].fin);
    explicacion.push(`Nuevo espacio en el plan: ${fechaTexto(ini)} de ${horaTexto(ini)} a ${horaTexto(fin)}`);
    const nueva = fechaISO(fin);
    if (venc != null && fin > venc) {
      propuesta = crearPropuesta(ctx, {
        tipo: 'mover_fecha', titulo: `Nueva fecha para ${comillas(t)}: ${nueva}`,
        cambios: [{ tareaId: t.id, campo: 'fechaLimite', antes: t.fechaLimite, despues: nueva }],
        razones: [causa.texto, `es el primer espacio realista en el plan (${fechaTexto(ini)})`],
      });
    }
  } else {
    const motivo = plan.bloqueadas.find((b) => b.tareaId === t.id)?.razon ?? plan.noCaben.find((b) => b.tareaId === t.id)?.razon ?? 'no tiene espacio en los próximos días';
    explicacion.push(`No se le encontró espacio: ${motivo}. Sugerencia: ${causa.solucion}.`);
  }
  return { tareaId: t.id, causa, explicacion: explicacion.join(' '), plan, propuesta };
}

/** Informe de la semana: lo hecho, lo atrasado y el estimado contra el real. */
export function informeSemana(estadoOCtx, { ahora, dias = 7, personaId = null } = {}) {
  const ctx = asegurarContexto(estadoOCtx, ahora);
  const desde = ctx.ahoraMin - dias * MIN_DIA;
  const mia = (t) => !personaId || t.responsables.includes(personaId);
  const hechas = ctx.tareas.filter((t) => mia(t) && t.estado === 'completada' && (aMinutos(t.completadaEn) ?? -Infinity) >= desde && aMinutos(t.completadaEn) <= ctx.ahoraMin);
  const rev = revisar(ctx, { personaId });
  let est = 0, real = 0, conDatos = 0;
  const porCat = new Map();
  for (const t of hechas) {
    const e = Number(t.duracionEstimadaMin) || ctx.analisis.get(t.id).duracionMin;
    const r = Number(t.tiempoRealMin);
    if (!(r > 0)) continue;
    conDatos++; est += e; real += r;
    const c = categoriaDe(t);
    const g = porCat.get(c) ?? { categoria: c, nombre: CATEGORIAS[c].nombre, estimadoMin: 0, realMin: 0, cantidad: 0 };
    g.estimadoMin += e; g.realMin += r; g.cantidad++;
    porCat.set(c, g);
  }
  const desvioPct = est ? Math.round(((real - est) / est) * 100) : 0;
  const categorias = [...porCat.values()].map((g) => ({ ...g, desvioPct: Math.round(((g.realMin - g.estimadoMin) / g.estimadoMin) * 100) }));
  const texto = [
    `Semana del ${fechaTexto(desde)} al ${fechaTexto(ctx.ahoraMin)}.`,
    `Hecho: ${hechas.length} tarea(s)${hechas.length ? ` — ${hechas.slice(0, 5).map(comillas).join(', ')}${hechas.length > 5 ? '…' : ''}` : ''}.`,
    `Atrasado: ${rev.atrasadas.length}${rev.atrasadas.length ? ` — ${rev.atrasadas.slice(0, 5).map((a) => `${comillas(a)} (${a.causa.texto})`).join('; ')}` : ''}.`,
    conDatos ? `Estimado contra real: ${duracionTexto(est)} estimadas, ${duracionTexto(real)} reales (${desvioPct >= 0 ? '+' : ''}${desvioPct} %).` : 'Estimado contra real: todavía no hay tiempos reales registrados.',
    ...categorias.filter((c) => Math.abs(c.desvioPct) >= 20).map((c) => `  ${mayuscula(c.nombre)}: tomó ${Math.abs(c.desvioPct)} % ${c.desvioPct > 0 ? 'más' : 'menos'} de lo estimado.`),
    `Por vencer: ${rev.porVencer.length}. Bloqueadas: ${rev.bloqueadas.length}.`,
  ];
  return {
    desde: isoMin(desde), hasta: isoMin(ctx.ahoraMin),
    hechas: hechas.map((t) => ({ tareaId: t.id, titulo: t.titulo, completadaEn: t.completadaEn, estimadoMin: Number(t.duracionEstimadaMin) || ctx.analisis.get(t.id).duracionMin, realMin: Number(t.tiempoRealMin) || null })),
    atrasadas: rev.atrasadas, porVencer: rev.porVencer, bloqueadas: rev.bloqueadas,
    estimadoMin: est, realMin: real, desvioPct, categorias, texto,
  };
}
