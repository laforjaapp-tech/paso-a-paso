// ESTRATEGA · 3. Planificador: reparte el trabajo en los huecos libres de cada persona.
// Reglas: nunca dos cosas a la vez para la misma persona; respeta horario y capacidad diaria; deja margen (15 %)
// y descansos; NUNCA mueve lo que tiene hora fija; lo obligatorio va primero.
import {
  MIN_DIA, aMinutos, traeHora, horaAMinutos, inicioDia, diaSemana, isoMin, esAbierta, vencimientoDe,
  fechaTexto, horaTexto, duracionTexto, comillas, huella, mayuscula,
} from './util.mjs';
import { asegurarContexto } from './contexto.mjs';

export const MARGEN = 0.15;
export const BLOQUE_MAX = 90;   // nadie trabaja más de 90 min seguidos en una tarea
export const BLOQUE_MIN = 25;   // no se parten tareas en pedacitos menores
export const PAUSA_MIN = 10;    // descanso tras un bloque largo
export const PAUSA_TRAS = 50;
export const CAPACIDAD_DIARIA = 360;
export const HORARIO_POR_DEFECTO = {
  0: [], 1: [['08:00', '12:00'], ['13:00', '17:00']], 2: [['08:00', '12:00'], ['13:00', '17:00']],
  3: [['08:00', '12:00'], ['13:00', '17:00']], 4: [['08:00', '12:00'], ['13:00', '17:00']],
  5: [['08:00', '12:00'], ['13:00', '17:00']], 6: [['09:00', '12:00']],
};
const NUM_DIA = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, 'miércoles': 3, jueves: 4, viernes: 5, sabado: 6, 'sábado': 6 };

/** Horario de la persona como { 0..6: [[iniMin, finMin]] } */
const memoHorario = new WeakMap();
const memoAusencias = new WeakMap();

export function horarioDe(persona) {
  if (persona && typeof persona === 'object' && memoHorario.has(persona)) return memoHorario.get(persona);
  const crudo = persona?.horario ?? HORARIO_POR_DEFECTO;
  const res = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (const [k, rangos] of Object.entries(crudo)) {
    const n = /^\d$/.test(k) ? +k : NUM_DIA[k.toLowerCase()];
    if (n == null) continue;
    res[n] = (rangos ?? []).map(([a, b]) => [horaAMinutos(a), horaAMinutos(b)]).filter(([a, b]) => a != null && b > a);
  }
  if (persona && typeof persona === 'object') memoHorario.set(persona, res);
  return res;
}

export function estaAusente(persona, diaMin) {
  if (persona?.disponible === false) return true;
  if (!persona?.ausencias?.length) return false;
  let rangos = memoAusencias.get(persona);
  if (!rangos) {
    rangos = persona.ausencias.map((a) => [aMinutos(a.desde), aMinutos(a.hasta)]).filter(([d]) => d != null)
      .map(([d, h]) => [inicioDia(d), h != null ? inicioDia(h) : Infinity]);
    memoAusencias.set(persona, rangos);
  }
  return rangos.some(([d, h]) => diaMin >= d && diaMin <= h);
}

/** Minutos de trabajo que caben ese día (tope diario o lo que da el horario, menos el margen). */
export function capacidadDia(persona, diaMin, margen = MARGEN) {
  if (estaAusente(persona, diaMin)) return 0;
  const horario = horarioDe(persona)[diaSemana(diaMin)];
  const total = horario.reduce((s, [a, b]) => s + (b - a), 0);
  return Math.floor(Math.min(persona?.capacidadDiariaMin ?? CAPACIDAD_DIARIA, total) * (1 - margen));
}

function restar(intervalos, ocupados) {
  let res = intervalos;
  for (const [oa, ob] of ocupados) {
    const sig = [];
    for (const [a, b] of res) {
      if (ob <= a || oa >= b) { sig.push([a, b]); continue; }
      if (oa > a) sig.push([a, oa]);
      if (ob < b) sig.push([ob, b]);
    }
    res = sig;
  }
  return res;
}

/** Huecos libres de la persona entre dos momentos (horario − ausencias − compromisos). */
export function huecosLibres(persona, desdeMin, hastaMin, ocupados = []) {
  const horario = horarioDe(persona);
  const res = [];
  for (let dia = inicioDia(desdeMin); dia < hastaMin; dia += MIN_DIA) {
    if (estaAusente(persona, dia)) continue;
    for (const [a, b] of horario[diaSemana(dia)]) {
      const ini = Math.max(dia + a, desdeMin), fin = Math.min(dia + b, hastaMin);
      if (fin > ini) res.push([ini, fin]);
    }
  }
  const compromisos = (persona?.compromisos ?? []).map((c) => [aMinutos(c.inicio), aMinutos(c.fin)]).filter(([a, b]) => a != null && b > a);
  return restar(res, [...compromisos, ...ocupados]);
}

/** Coloca `dur` minutos lo más temprano posible desde `desde`. Devuelve null si no cabe (sin tocar la agenda). */
function colocar(ag, dur, desde, divisible) {
  const intervalos = ag.intervalos.map((x) => x.slice());
  const usado = new Map(ag.usado);
  const bloques = [], pausas = [];
  let resto = dur, i = 0, temprano = desde;
  while (resto > 0 && i < intervalos.length) {
    const iv = intervalos[i];
    if (iv[1] <= temprano) { i++; continue; }
    const ini = Math.max(iv[0], temprano);
    const dia = ag.diaDe(ini);
    const capLibre = ag.cap(dia) - (usado.get(dia) ?? 0);
    const cabe = Math.min(iv[1] - ini, capLibre);
    let largo;
    if (!divisible) {
      if (cabe < resto) { i++; continue; }
      largo = resto;
    } else {
      largo = Math.min(resto, cabe, BLOQUE_MAX);
      if (largo < Math.min(resto, BLOQUE_MIN)) { i++; continue; }
    }
    bloques.push([ini, ini + largo]);
    usado.set(dia, (usado.get(dia) ?? 0) + largo);
    resto -= largo;
    let finOcupado = ini + largo;
    const pausa = largo >= PAUSA_TRAS ? Math.min(PAUSA_MIN, iv[1] - finOcupado) : 0;
    if (pausa > 0) { pausas.push([finOcupado, finOcupado + pausa]); finOcupado += pausa; }
    const nuevos = [];
    if (ini > iv[0]) nuevos.push([iv[0], ini]);
    if (finOcupado < iv[1]) nuevos.push([finOcupado, iv[1]]);
    intervalos.splice(i, 1, ...nuevos);
    if (ini > iv[0]) i++;
    temprano = finOcupado;
  }
  if (resto > 0) return null;
  ag.intervalos = intervalos;
  ag.usado = usado;
  return { bloques, pausas };
}

/**
 * Arma un plan.
 * @param {*} estadoOCtx estado o contexto
 * @param {{ahora?:any, personaId?:string, personasIds?:string[], dias?:number, desde?:string, hasta?:string,
 *          minutosDisponibles?:number, margen?:number, tareasIds?:string[]}} op
 * @returns {import('./tipos.mjs').Plan}
 */
export function planificar(estadoOCtx, op = {}) {
  const ctx = asegurarContexto(estadoOCtx, op.ahora);
  const margen = op.margen ?? MARGEN;
  const desde = Math.max(op.desde ? aMinutos(op.desde) : ctx.ahoraMin, ctx.ahoraMin);
  const modoTiempo = Number(op.minutosDisponibles) > 0;
  let hasta;
  if (modoTiempo) hasta = desde + Math.round(Number(op.minutosDisponibles));
  else if (op.hasta) hasta = aMinutos(op.hasta) + (traeHora(op.hasta) ? 0 : MIN_DIA);
  else hasta = inicioDia(desde) + (op.dias ?? 7) * MIN_DIA;

  let objetivo;
  if (op.personaId) objetivo = [ctx.personasPorId.get(op.personaId) ?? { id: op.personaId, nombre: op.personaId }];
  else if (op.personasIds) objetivo = op.personasIds.map((id) => ctx.personasPorId.get(id) ?? { id, nombre: id });
  else objetivo = ctx.personas.length ? ctx.personas : [{ id: 'yo', nombre: 'Usted' }];
  const unaSola = objetivo.length === 1;
  const idsObjetivo = new Set(objetivo.map((p) => p.id));
  const filtro = op.tareasIds ? new Set(op.tareasIds.map(String)) : null;

  const items = [], alertas = [], noCaben = [], bloqueadas = [], sinResponsable = [];
  const duenosDe = (t) => {
    const propios = t.responsables.filter((r) => idsObjetivo.has(r));
    if (propios.length) return t.modoCompletar === 'cada_uno' ? propios : [propios[0]];
    if (!t.responsables.length && unaSola) return [objetivo[0].id];
    return [];
  };

  // 1. Lo de hora fija se coloca primero y no se mueve.
  const ocupadosPor = new Map(objetivo.map((p) => [p.id, []]));
  const fijasPorPersona = new Map();
  for (const t of ctx.tareas) {
    if (!t.inicioFijo || !esAbierta(t) || (filtro && !filtro.has(t.id))) continue;
    const ini = aMinutos(t.inicioFijo), fin = ini + ctx.duracion(t.id);
    if (fin <= desde || ini >= hasta) continue;
    for (const pid of duenosDe(t)) {
      ocupadosPor.get(pid).push([ini, fin]);
      if (!fijasPorPersona.has(pid)) fijasPorPersona.set(pid, []);
      fijasPorPersona.get(pid).push({ t, ini, fin });
      items.push({ tipo: 'fija', tareaId: t.id, titulo: t.titulo, personaId: pid, ini, fin, minutos: fin - ini, fija: true });
    }
  }
  for (const [pid, fijas] of fijasPorPersona) {
    fijas.sort((a, b) => a.ini - b.ini);
    for (let i = 1; i < fijas.length; i++) if (fijas[i].ini < fijas[i - 1].fin) {
      alertas.push(`Choque de compromisos de ${ctx.nombreDe(pid)}: ${comillas(fijas[i - 1].t)} y ${comillas(fijas[i].t)} coinciden el ${fechaTexto(fijas[i].ini)}.`);
    }
  }

  // 2. Agenda de cada persona.
  const agendas = new Map();
  for (const p of objetivo) {
    const intervalos = modoTiempo
      ? restar([[desde, hasta]], [...(p.compromisos ?? []).map((c) => [aMinutos(c.inicio), aMinutos(c.fin)]), ...ocupadosPor.get(p.id)])
      : huecosLibres(p, desde, hasta, ocupadosPor.get(p.id));
    const capTiempo = Math.floor((hasta - desde) * (1 - margen));
    const capMemo = new Map();
    const capDia = (dia) => {
      if (!capMemo.has(dia)) capMemo.set(dia, capacidadDia(p, dia, margen));
      return capMemo.get(dia);
    };
    const ag = {
      persona: p,
      intervalos,
      usado: new Map(),
      diaDe: modoTiempo ? () => 0 : inicioDia,
      cap: modoTiempo ? () => capTiempo : capDia,
    };
    for (const { ini, fin } of fijasPorPersona.get(p.id) ?? []) {
      const d = ag.diaDe(ini);
      ag.usado.set(d, (ag.usado.get(d) ?? 0) + (fin - ini));
    }
    agendas.set(p.id, ag);
  }

  // 3. Tareas a colocar, en orden de prioridad, respetando dependencias.
  const candidatas = [];
  for (const id of ctx.orden) {
    const t = ctx.porId.get(id);
    if (t.inicioFijo || ctx.analisis.get(id).esMadre || (filtro && !filtro.has(id))) continue;
    const duenos = duenosDe(t);
    if (!duenos.length) {
      if (!t.responsables.length) sinResponsable.push({ tareaId: id, titulo: t.titulo });
      continue;
    }
    candidatas.push({ t, duenos });
  }
  const idsCandidatas = new Set(candidatas.map((c) => c.t.id));
  const finDe = new Map(), descartadas = new Set();
  let pendientes = candidatas, cambio = true;
  while (pendientes.length && cambio) {
    cambio = false;
    const siguiente = [];
    for (const c of pendientes) {
      const { t } = c;
      const b = ctx.dep.bloqueo.get(t.id);
      if (b?.bloqueada && b.tipo !== 'dependencia') {
        bloqueadas.push({ tareaId: t.id, titulo: t.titulo, razon: b.razon });
        descartadas.add(t.id); cambio = true; continue;
      }
      const deps = t.dependeDe.filter((d) => ctx.porId.has(d) && esAbierta(ctx.porId.get(d)));
      const sinFin = deps.filter((d) => !finDe.has(d));
      if (sinFin.length) {
        if (sinFin.every((d) => idsCandidatas.has(d) && !descartadas.has(d))) { siguiente.push(c); continue; }
        const d = ctx.porId.get(sinFin[0]);
        bloqueadas.push({ tareaId: t.id, titulo: t.titulo, razon: `Espera a ${comillas(d)}, que no entra en este plan${d.responsables.length && !d.responsables.some((r) => idsObjetivo.has(r)) ? ` (es de ${ctx.nombreDe(d.responsables[0])})` : ''}` });
        descartadas.add(t.id); cambio = true; continue;
      }
      let temprano = Math.max(desde, ...deps.map((d) => finDe.get(d)));
      const noAntes = aMinutos(t.noAntesDe);
      if (noAntes != null) temprano = Math.max(temprano, noAntes);
      const dur = ctx.duracion(t.id);
      const divisible = t.dividible !== false && dur > BLOQUE_MAX;
      const venc = vencimientoDe(t);
      const p = ctx.prioridades.get(t.id);
      let finTarea = -Infinity;
      for (const pid of c.duenos) {
        const ag = agendas.get(pid);
        const r = colocar(ag, dur, temprano, divisible);
        if (!r) {
          const libre = ag.intervalos.reduce((s, [a, b]) => s + Math.max(0, b - Math.max(a, temprano)), 0);
          const capRest = modoTiempo ? ag.cap(0) - (ag.usado.get(0) ?? 0) : null;
          const queda = capRest != null ? Math.min(libre, capRest) : libre;
          noCaben.push({ tareaId: t.id, titulo: t.titulo, personaId: pid, minutos: dur,
            razon: `No cabe: necesita ${duracionTexto(dur)} y a ${ctx.nombreDe(pid)} le quedan ${duracionTexto(Math.max(0, queda))} libres en este plan (con margen y descansos)` });
          descartadas.add(t.id);
          continue;
        }
        r.bloques.forEach(([ini, fin], k) => {
          items.push({ tipo: 'trabajo', tareaId: t.id, titulo: t.titulo, personaId: pid, ini, fin, minutos: fin - ini,
            parte: r.bloques.length > 1 ? `${k + 1}/${r.bloques.length}` : null, nivel: p.nivel, puntuacion: p.puntuacion,
            tarde: venc != null && venc > desde && fin > venc, ...(venc != null && venc <= desde ? { yaVencida: true } : {}) });
        });
        r.pausas.forEach(([ini, fin]) => items.push({ tipo: 'descanso', titulo: 'Descanso', personaId: pid, ini, fin, minutos: fin - ini }));
        const fin = r.bloques[r.bloques.length - 1][1];
        finTarea = Math.max(finTarea, fin);
        if (venc != null && venc > desde && fin > venc) alertas.push(`${mayuscula(comillas(t))} quedaría lista el ${fechaTexto(fin)} a las ${horaTexto(fin)}, después de su fecha límite (${fechaTexto(venc - 1)}).`);
      }
      if (finTarea > -Infinity && !descartadas.has(t.id)) finDe.set(t.id, finTarea);
      cambio = true;
    }
    pendientes = siguiente;
  }
  for (const { t } of pendientes) bloqueadas.push({ tareaId: t.id, titulo: t.titulo, razon: ctx.dep.bloqueo.get(t.id)?.razon ?? 'Espera a tareas que no se pudieron planificar' });

  // 4. Limpieza: los descansos solo quedan si después viene más trabajo inmediato.
  const inicios = new Set(items.filter((x) => x.tipo !== 'descanso').map((x) => `${x.personaId}|${x.ini}`));
  const finales = items.filter((x) => x.tipo !== 'descanso' || inicios.has(`${x.personaId}|${x.fin}`));
  finales.sort((a, b) => a.ini - b.ini || (a.personaId < b.personaId ? -1 : a.personaId > b.personaId ? 1 : 0));

  const sumaPorPersona = new Map();
  for (const x of finales) if (x.tipo !== 'descanso') sumaPorPersona.set(x.personaId, (sumaPorPersona.get(x.personaId) ?? 0) + x.minutos);
  const porPersona = objetivo.map((p) => {
    const ag = agendas.get(p.id);
    const planificadoMin = sumaPorPersona.get(p.id) ?? 0;
    let capacidadMin = 0;
    if (modoTiempo) capacidadMin = ag.cap(0);
    else for (let d = inicioDia(desde); d < hasta; d += MIN_DIA) capacidadMin += ag.cap(d);
    return { personaId: p.id, nombre: p.nombre, planificadoMin, capacidadMin, usoPct: capacidadMin ? Math.round((planificadoMin / capacidadMin) * 100) : 0 };
  });

  const itemsSalida = finales.map((x) => {
    const salida = { tipo: x.tipo, tareaId: x.tareaId, titulo: x.titulo, personaId: x.personaId, inicio: isoMin(x.ini), fin: isoMin(x.fin), minutos: x.minutos };
    if (x.tipo === 'trabajo') {
      salida.parte = x.parte; salida.nivel = x.nivel; salida.puntuacion = x.puntuacion; salida.tarde = x.tarde;
      if (x.yaVencida) salida.yaVencida = true;
    }
    if (x.fija) salida.fija = true;
    if (salida.tareaId === undefined) delete salida.tareaId;
    return salida;
  });
  const huellaItems = finales.map((x) => `${x.tareaId ?? '-'}|${x.personaId}|${x.ini}|${x.fin}`).join(';');
  const plan = {
    id: '',
    tipo: modoTiempo ? 'tiempo' : 'periodo',
    desde: isoMin(desde),
    hasta: isoMin(hasta),
    margenPct: Math.round(margen * 100),
    items: itemsSalida,
    porPersona, noCaben, bloqueadas, sinResponsable, alertas,
    resumen: [],
  };
  plan.id = `plan_${huella(`${plan.desde}|${plan.hasta}|${huellaItems}`)}`;
  plan.resumen = resumirPlan(plan, ctx, finales);
  return plan;
}

/** Texto del plan, día por día. */
export function resumirPlan(plan, ctx, internos = null) {
  const lineas = [];
  const varias = plan.porPersona.length > 1;
  let diaActual = null;
  for (const x of internos ?? plan.items) {
    if (x.tipo === 'descanso') continue;
    const ini = x.ini ?? aMinutos(x.inicio), fin = typeof x.fin === 'number' ? x.fin : aMinutos(x.fin);
    const dia = fechaTexto(ini);
    if (dia !== diaActual) { lineas.push(`${mayuscula(dia)}:`); diaActual = dia; }
    const quien = varias ? ` — ${ctx.nombreDe(x.personaId)}` : '';
    const etiqueta = x.tipo === 'fija' ? 'hora fija' : x.nivel;
    lineas.push(`  ${horaTexto(ini)}–${horaTexto(fin)} ${comillas(x)}${x.parte ? ` (parte ${x.parte})` : ''} [${etiqueta}]${quien}${x.tarde ? ' ⚠ después de su fecha' : ''}`);
  }
  for (const p of plan.porPersona) lineas.push(`${p.nombre}: ${duracionTexto(p.planificadoMin)} de trabajo de ${duracionTexto(p.capacidadMin)} disponibles (${p.usoPct} %), con ${plan.margenPct} % de margen para imprevistos.`);
  const algunas = (xs) => `${xs.slice(0, 5).map((n) => comillas(n)).join(', ')}${xs.length > 5 ? ` y ${xs.length - 5} más` : ''}`;
  const corto = plan.tipo === 'tiempo' || aMinutos(plan.hasta) - aMinutos(plan.desde) <= MIN_DIA;
  if (plan.noCaben.length) lineas.push(`${corto ? 'Quedan para después' : 'No caben en este plan'}: ${algunas(plan.noCaben)}.`);
  if (plan.bloqueadas.length) lineas.push(`Bloqueadas: ${algunas(plan.bloqueadas)}.`);
  if (plan.sinResponsable.length) lineas.push(`Sin responsable (ver propuestas de reparto): ${plan.sinResponsable.length}.`);
  return lineas;
}
