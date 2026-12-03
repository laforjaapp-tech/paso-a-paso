// ESTRATEGA · 5. Delegador: sugiere responsable por disponibilidad, carga, habilidades y horas libres.
// NUNCA asigna: todo sale como Propuesta para que una persona la acepte.
import { MIN_DIA, inicioDia, esAbierta, vencimientoDe, duracionTexto, comillas, fechaISO, aMinutos, listaTexto } from './util.mjs';
import { capacidadDia, estaAusente, huecosLibres, MARGEN } from './planificador.mjs';
import { crearPropuesta } from './propuestas.mjs';
import { asegurarContexto } from './contexto.mjs';

/**
 * Carga de cada persona en los próximos `dias`: lo asignado (abierto, que vence en ese tiempo, vencido o sin fecha)
 * contra su capacidad real (horario, tope diario y margen).
 * @returns {Map<string,{personaId:string,nombre:string,asignadoMin:number,capacidadMin:number,libresMin:number,usoPct:number}>}
 */
export function cargas(ctx, { dias = 7 } = {}) {
  return ctx.memo ? ctx.memo(`cargas:${dias}`, () => calcularCargas(ctx, dias)) : calcularCargas(ctx, dias);
}

function calcularCargas(ctx, dias) {
  const desde = ctx.ahoraMin, hasta = inicioDia(desde) + dias * MIN_DIA;
  const res = new Map();
  for (const p of ctx.personas) {
    let capacidadMin = 0;
    for (let d = inicioDia(desde); d < hasta; d += MIN_DIA) {
      let c = capacidadDia(p, d);
      if (d === inicioDia(desde)) {
        const quedaHoy = huecosLibres(p, desde, d + MIN_DIA).reduce((s, [a, b]) => s + (b - a), 0);
        c = Math.min(c, Math.floor(quedaHoy * (1 - MARGEN)));
      }
      capacidadMin += c;
    }
    res.set(p.id, { personaId: p.id, nombre: p.nombre, asignadoMin: 0, capacidadMin, libresMin: 0, usoPct: 0 });
  }
  for (const t of ctx.tareas) {
    if (!esAbierta(t) || ctx.analisis.get(t.id).esMadre || !t.responsables.length) continue;
    const venc = vencimientoDe(t);
    if (venc != null && venc > hasta) continue;
    const dur = ctx.duracion(t.id);
    const parte = t.modoCompletar === 'cada_uno' ? dur : dur / t.responsables.length;
    for (const r of t.responsables) if (res.has(r)) res.get(r).asignadoMin += parte;
  }
  for (const c of res.values()) {
    c.asignadoMin = Math.round(c.asignadoMin);
    c.libresMin = c.capacidadMin - c.asignadoMin;
    c.usoPct = c.capacidadMin ? Math.round((c.asignadoMin / c.capacidadMin) * 100) : (c.asignadoMin ? 999 : 0);
  }
  return res;
}

/** Personas con más trabajo que horas. */
export function detectarSobrecarga(ctx, cargasMap = cargas(ctx)) {
  return [...cargasMap.values()].filter((c) => c.asignadoMin > c.capacidadMin)
    .map((c) => ({ ...c, texto: `${c.nombre} tiene ${duracionTexto(c.asignadoMin)} asignadas y solo ${duracionTexto(c.capacidadMin)} disponibles en la semana (${c.usoPct} %).` }));
}

function ausenteHasta(persona, desde, hasta) {
  if (persona.disponible !== false && !persona.ausencias?.length) return null;
  for (let d = inicioDia(desde); d <= hasta; d += MIN_DIA) if (estaAusente(persona, d)) return d;
  return null;
}

/**
 * Candidatos para una tarea, ordenados del más conveniente al menos, cada uno con sus razones.
 * Los que no están disponibles salen aparte con el porqué.
 */
export function sugerirResponsables(ctx, tareaId, { cargasMap = cargas(ctx), personasIds = null, excluir = [] } = {}) {
  const t = ctx.porId.get(tareaId);
  const dur = ctx.duracion(tareaId);
  const venc = vencimientoDe(t) ?? ctx.ahoraMin + 7 * MIN_DIA;
  const pide = t.habilidades.map((h) => h.toLowerCase());
  const candidatos = [], noDisponibles = [];
  for (const p of ctx.personas) {
    if ((personasIds && !personasIds.includes(p.id)) || excluir.includes(p.id)) continue;
    const aus = p.disponible === false ? ctx.ahoraMin : ausenteHasta(p, ctx.ahoraMin, Math.max(venc - 1, ctx.ahoraMin));
    if (aus != null) { noDisponibles.push({ personaId: p.id, nombre: p.nombre, razon: p.disponible === false ? 'marcada como no disponible' : `no está disponible el ${fechaISO(aus)}` }); continue; }
    const c = cargasMap.get(p.id) ?? { libresMin: 0, capacidadMin: 0, usoPct: 0 };
    const razones = [];
    let puntos = 0;
    if (pide.length) {
      const tiene = pide.filter((h) => p.habilidades.includes(h));
      puntos += 40 * (tiene.length / pide.length);
      razones.push(tiene.length ? `sabe de ${listaTexto(tiene)}` : `no tiene registrada la habilidad ${listaTexto(pide)}`);
    } else puntos += 20;
    const libres = c.libresMin;
    puntos += 40 * Math.max(0, Math.min(1, c.capacidadMin ? libres / c.capacidadMin : 0));
    if (libres >= dur) { puntos += 20; razones.push(`le quedan ${duracionTexto(libres)} libres esta semana (carga ${c.usoPct} %)`); }
    else razones.push(libres > 0 ? `solo le quedan ${duracionTexto(libres)} libres y la tarea necesita ${duracionTexto(dur)}` : `ya está sin horas libres (carga ${c.usoPct} %)`);
    candidatos.push({ personaId: p.id, nombre: p.nombre, puntos: Math.round(puntos), libresMin: libres, alcanza: libres >= dur, razones });
  }
  candidatos.sort((a, b) => b.puntos - a.puntos || (a.personaId < b.personaId ? -1 : 1));
  return { tareaId, minutos: dur, candidatos, noDisponibles };
}

/**
 * Reparte tareas entre personas sin sobrecargar a nadie (el trabajo más largo primero, a quien más horas libres tenga,
 * respetando habilidades). Devuelve UNA propuesta; no cambia nada.
 */
export function proponerReparto(estadoOCtx, { ahora, tareasIds, personasIds = null, dias = 7 } = {}) {
  const ctx = asegurarContexto(estadoOCtx, ahora);
  const cargasMap = cargas(ctx, { dias });
  const libres = new Map([...cargasMap].map(([id, c]) => [id, c.libresMin]));
  const ids = (tareasIds ?? ctx.orden.filter((id) => !ctx.porId.get(id).responsables.length)).map(String)
    .filter((id) => ctx.porId.has(id) && esAbierta(ctx.porId.get(id)) && !ctx.analisis.get(id).esMadre);
  const orden = [...ids].sort((a, b) => ctx.duracion(b) - ctx.duracion(a) || ctx.posicion.get(a) - ctx.posicion.get(b));
  const elegibles = ctx.personas.filter((p) => (!personasIds || personasIds.includes(p.id)) && p.disponible !== false);
  const cambios = [], razones = [], sinAsignar = [];
  const nuevoPorPersona = new Map(elegibles.map((p) => [p.id, 0]));
  for (const id of orden) {
    const t = ctx.porId.get(id);
    const dur = ctx.duracion(id);
    const pide = t.habilidades.map((h) => h.toLowerCase());
    const venc = vencimientoDe(t) ?? ctx.ahoraMin + dias * MIN_DIA;
    let grupo = elegibles.filter((p) => ausenteHasta(p, ctx.ahoraMin, Math.max(venc - 1, ctx.ahoraMin)) == null);
    const conHab = pide.length ? grupo.filter((p) => pide.every((h) => p.habilidades.includes(h))) : [];
    if (conHab.length) grupo = conHab;
    // Quien más horas libres tenga (empate: el id menor, para que siempre salga igual).
    let elegido = null, max = 0;
    for (const p of grupo) {
      const l = libres.get(p.id);
      if (l > max) max = l;
      if (l >= dur && (!elegido || l > libres.get(elegido.id) || (l === libres.get(elegido.id) && p.id < elegido.id))) elegido = p;
    }
    if (!elegido) {
      sinAsignar.push({ tareaId: id, titulo: t.titulo, razon: `Nadie tiene ${duracionTexto(dur)} libres (lo máximo es ${duracionTexto(max)}); conviene dividirla, moverle la fecha o liberar a alguien.` });
      continue;
    }
    libres.set(elegido.id, libres.get(elegido.id) - dur);
    nuevoPorPersona.set(elegido.id, nuevoPorPersona.get(elegido.id) + dur);
    cambios.push({ tareaId: id, campo: 'responsables', antes: t.responsables, despues: [elegido.id] });
    razones.push(`${comillas(t)} → ${elegido.nombre}: ${pide.length && conHab.includes(elegido) ? `sabe de ${listaTexto(pide)}; ` : ''}tenía ${duracionTexto(libres.get(elegido.id) + dur)} libres.`);
  }
  const resumenCarga = elegibles.map((p) => {
    const c = cargasMap.get(p.id);
    const total = c.asignadoMin + nuevoPorPersona.get(p.id);
    return { personaId: p.id, nombre: p.nombre, nuevoMin: nuevoPorPersona.get(p.id), totalMin: total, capacidadMin: c.capacidadMin, usoPct: c.capacidadMin ? Math.round((total / c.capacidadMin) * 100) : 0 };
  });
  const propuesta = crearPropuesta(ctx, {
    tipo: 'repartir',
    titulo: !ids.length ? 'No hay tareas sin responsable para repartir' : `Repartir ${cambios.length} tarea${cambios.length === 1 ? '' : 's'} entre ${elegibles.length} persona${elegibles.length === 1 ? '' : 's'}`,
    cambios, razones: [...razones, 'Nadie queda por encima de su capacidad de la semana (con 15 % de margen).'],
    datos: { resumenCarga, sinAsignar },
  });
  return { propuesta, resumenCarga, sinAsignar };
}

/**
 * El responsable no está disponible: alternativas, todas como propuestas (ninguna se aplica sola).
 */
export function alternativasResponsable(estadoOCtx, tareaId, { ahora } = {}) {
  const ctx = asegurarContexto(estadoOCtx, ahora);
  const t = ctx.porId.get(String(tareaId));
  const actual = t.responsables[0];
  const persona = ctx.personasPorId.get(actual);
  const venc = vencimientoDe(t);
  const motivo = persona?.disponible === false ? `${persona.nombre} no está disponible`
    : persona ? `${persona.nombre} no está disponible antes de la fecha` : 'No tiene responsable disponible';
  const sug = sugerirResponsables(ctx, t.id, { excluir: t.responsables });
  const propuestas = [];
  for (const c of sug.candidatos.filter((x) => x.alcanza).slice(0, 2)) {
    propuestas.push(crearPropuesta(ctx, {
      tipo: 'reasignar', titulo: `Pasar ${comillas(t)} a ${c.nombre}`,
      cambios: [{ tareaId: t.id, campo: 'responsables', antes: t.responsables, despues: [c.personaId] }],
      razones: [motivo, ...c.razones],
    }));
  }
  // Mover la fecha hasta que regrese (si se sabe cuándo).
  const regreso = (persona?.ausencias ?? []).map((a) => aMinutos(a.hasta)).filter((x) => x != null && x >= ctx.ahoraMin).sort((a, b) => a - b)[0];
  if (venc != null && regreso != null) {
    const nueva = fechaISO(regreso + 2 * MIN_DIA);
    propuestas.push(crearPropuesta(ctx, {
      tipo: 'mover_fecha', titulo: `Esperar a ${persona.nombre} y mover la fecha al ${nueva}`,
      cambios: [{ tareaId: t.id, campo: 'fechaLimite', antes: t.fechaLimite, despues: nueva }],
      razones: [`${persona.nombre} regresa el ${fechaISO(regreso)}`, t.esObligatoria || t.compromisoConfirmado ? 'ATENCIÓN: la fecha es obligatoria; moverla necesita autorización y puede tener consecuencias' : 'la fecha no es obligatoria'],
    }));
  }
  // Dividir entre dos personas si nadie puede sola.
  if (!propuestas.some((p) => p.tipo === 'reasignar') && sug.candidatos.length >= 2) {
    const dos = sug.candidatos.slice(0, 2);
    propuestas.push(crearPropuesta(ctx, {
      tipo: 'reasignar', titulo: `Compartir ${comillas(t)} entre ${dos[0].nombre} y ${dos[1].nombre}`,
      cambios: [{ tareaId: t.id, campo: 'responsables', antes: t.responsables, despues: dos.map((d) => d.personaId) }],
      razones: [motivo, 'nadie tiene sola todas las horas que hacen falta; entre dos sí'],
    }));
  }
  return { tareaId: t.id, motivo, propuestas, noDisponibles: sug.noDisponibles };
}
