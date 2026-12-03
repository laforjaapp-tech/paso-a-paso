// ESTRATEGA · 8. Riesgos: alertas por reglas antes de que algo falle.
import { MIN_DIA, aMinutos, inicioDia, esAbierta, vencimientoDe, duracionTexto, comillas, fechaTexto, mayuscula } from './util.mjs';
import { asegurarContexto } from './contexto.mjs';
import { capacidadDia, huecosLibres, MARGEN } from './planificador.mjs';
import { cargas as calcularCargas } from './delegador.mjs';

const HORIZONTE_DIAS = 14;

/**
 * @returns {{tipo:string, nivel:'alto'|'medio', tareaId?:string, personaId?:string, mensaje:string}[]}
 */
export function evaluarRiesgos(estadoOCtx, { ahora, plan = null, cargasMap = null } = {}) {
  const ctx = asegurarContexto(estadoOCtx, ahora);
  const cargasMapa = cargasMap ?? calcularCargas(ctx);
  const alertas = [];
  const hoy = inicioDia(ctx.ahoraMin);

  // Capacidad acumulada por persona día a día (para no recalcular por tarea).
  const acumulada = new Map();
  for (const p of ctx.personas) {
    const xs = [];
    let suma = 0;
    for (let i = 0; i <= HORIZONTE_DIAS; i++) {
      const d = hoy + i * MIN_DIA;
      let c = capacidadDia(p, d);
      if (i === 0) c = Math.min(c, Math.floor(huecosLibres(p, ctx.ahoraMin, d + MIN_DIA).reduce((s, [a, b]) => s + b - a, 0) * (1 - MARGEN)));
      suma += c; xs.push(suma);
    }
    acumulada.set(p.id, xs);
  }
  const capHasta = (pid, venc) => {
    const xs = acumulada.get(pid);
    if (!xs) return null;
    const i = Math.floor((inicioDia(venc - 1) - hoy) / MIN_DIA);
    return i < 0 ? 0 : xs[Math.min(i, xs.length - 1)];
  };

  // 1. Fecha muy cerca para lo que dura, y 2. lo que vence antes no deja espacio (revisión por fecha, como en la cola).
  const porPersona = new Map();
  for (const t of ctx.tareas) {
    if (!esAbierta(t) || ctx.analisis.get(t.id).esMadre || t.inicioFijo) continue;
    const venc = vencimientoDe(t);
    if (venc == null || venc <= ctx.ahoraMin || venc - ctx.ahoraMin > HORIZONTE_DIAS * MIN_DIA) continue;
    for (const r of t.responsables) {
      if (!porPersona.has(r)) porPersona.set(r, []);
      porPersona.get(r).push({ t, venc, dur: ctx.duracion(t.id) / (t.modoCompletar === 'cada_uno' ? 1 : t.responsables.length) });
    }
  }
  for (const [pid, xs] of porPersona) {
    xs.sort((a, b) => a.venc - b.venc);
    let demanda = 0;
    for (const { t, venc, dur } of xs) {
      demanda += dur;
      const cap = capHasta(pid, venc);
      if (cap == null) continue;
      if (dur > cap) alertas.push({ tipo: 'fecha_cerca', nivel: 'alto', tareaId: t.id, personaId: pid, mensaje: `${mayuscula(comillas(t))} necesita ${duracionTexto(dur)} y a ${ctx.nombreDe(pid)} le quedan ${duracionTexto(cap)} hábiles antes de la fecha.` });
      else if (demanda > cap) alertas.push({ tipo: 'no_da_el_tiempo', nivel: 'medio', tareaId: t.id, personaId: pid, mensaje: `Sumando lo que vence antes, a ${ctx.nombreDe(pid)} no le da el tiempo para ${comillas(t)} (${duracionTexto(demanda)} de trabajo para ${duracionTexto(cap)}).` });
    }
  }

  // 3. Persona sin horas libres.
  for (const c of cargasMapa.values()) if (c.asignadoMin > c.capacidadMin) {
    alertas.push({ tipo: 'sobrecarga', nivel: 'alto', personaId: c.personaId, mensaje: `${c.nombre} no tiene horas libres: ${duracionTexto(c.asignadoMin)} asignadas para ${duracionTexto(c.capacidadMin)} disponibles esta semana.` });
  }

  // 4. Depende de algo atrasado. 5. Falta material o presupuesto.
  for (const t of ctx.tareas) {
    if (!esAbierta(t)) continue;
    for (const d of t.dependeDe) {
      const dt = ctx.porId.get(d);
      const vd = dt ? vencimientoDe(dt) : null;
      if (dt && esAbierta(dt) && vd != null && vd <= ctx.ahoraMin) {
        alertas.push({ tipo: 'dependencia_atrasada', nivel: 'medio', tareaId: t.id, mensaje: `${mayuscula(comillas(t))} depende de ${comillas(dt)}, que está atrasada${dt.responsables.length ? ` (a cargo de ${ctx.nombreDe(dt.responsables[0])})` : ''}.` });
      }
    }
    if (t.faltaMaterial) alertas.push({ tipo: 'material', nivel: 'medio', tareaId: t.id, mensaje: `A ${comillas(t)} le falta material${typeof t.faltaMaterial === 'string' ? `: ${t.faltaMaterial}` : ''}.` });
    if (t.faltaPresupuesto) alertas.push({ tipo: 'presupuesto', nivel: 'medio', tareaId: t.id, mensaje: `A ${comillas(t)} le falta presupuesto${typeof t.faltaPresupuesto === 'string' ? `: ${t.faltaPresupuesto}` : ''}.` });
  }

  // 6. Compromisos que chocan (hora fija de la misma persona).
  const fijas = new Map();
  for (const t of ctx.tareas) {
    if (!t.inicioFijo || !esAbierta(t)) continue;
    const ini = aMinutos(t.inicioFijo), fin = ini + ctx.duracion(t.id);
    for (const r of t.responsables) { if (!fijas.has(r)) fijas.set(r, []); fijas.get(r).push({ t, ini, fin }); }
  }
  for (const p of ctx.personas) for (const c of p.compromisos ?? []) {
    const ini = aMinutos(c.inicio), fin = aMinutos(c.fin);
    if (ini == null || fin == null) continue;
    if (!fijas.has(p.id)) fijas.set(p.id, []);
    fijas.get(p.id).push({ t: { titulo: c.titulo ?? 'compromiso' }, ini, fin });
  }
  for (const [pid, xs] of fijas) {
    xs.sort((a, b) => a.ini - b.ini);
    for (let i = 1; i < xs.length; i++) if (xs[i].ini < xs[i - 1].fin && xs[i].t.id) {
      alertas.push({ tipo: 'choque', nivel: 'alto', tareaId: xs[i].t.id, personaId: pid, mensaje: `${ctx.nombreDe(pid)} tiene dos cosas a la vez el ${fechaTexto(xs[i].ini)}: ${comillas(xs[i - 1].t)} y ${comillas(xs[i].t)}.` });
    }
  }

  // 7. Lo que el plan deja después de su fecha.
  if (plan) for (const x of plan.items) if (x.tarde && !alertas.some((a) => a.tipo === 'plan_tarde' && a.tareaId === x.tareaId)) {
    alertas.push({ tipo: 'plan_tarde', nivel: 'alto', tareaId: x.tareaId, personaId: x.personaId, mensaje: `En el plan, ${comillas(x)} termina después de su fecha límite.` });
  }

  const peso = { alto: 0, medio: 1 };
  return alertas.sort((a, b) => peso[a.nivel] - peso[b.nivel]);
}
