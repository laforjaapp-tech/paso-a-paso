// Une el motor ESTRATEGA (js/estratega, copia exacta de motor/estratega) con los datos reales.
// - Calcula las secciones del Centro de Ejecución.
// - Convierte las propuestas del motor en llamadas RPC cuando la persona las acepta (nunca en silencio).
import {
  crearContexto, queHagoAhora, revisar, crearPropuesta, dividirTarea, generarPasos, ejecutarOrden, ORDENES_POSIBLES,
  recalcularIncumplida, evaluarRiesgos, duracionTexto, vencimientoDe,
} from './estratega/index.mjs';
import { proponerReparto } from './estratega/delegador.mjs';
import * as datos from './datos.mjs';
import { uuidDesdeTexto, ahoraParaMotor, minutosTexto } from './util.mjs';

/** Tipo de propuesta del motor → tipo que acepta la base. */
export const TIPO_SERVIDOR = {
  asignar: 'asignacion', repartir: 'asignacion', reasignar: 'reasignacion', mover_fecha: 'cambio_fecha', posponer: 'cambio_fecha',
  dividir: 'dividir', prioridad: 'prioridad', cancelar: 'cancelar', completar: 'otra', esperar: 'otra', pasos: 'otra',
};

const CAMPOS_EDITABLES = new Set(['titulo', 'descripcion', 'categoria', 'fechaLimite', 'hora', 'prioridad', 'importancia',
  'duracionEstimadaMin', 'consecuenciaRetraso', 'esObligatoria', 'criteriosTerminado', 'modoCompletar', 'requiereAprobacion']);

// ───────────────────────────── Centro de Ejecución ─────────────────────────────

/**
 * Todas las secciones del Centro de Ejecución, calculadas por el motor con los datos reales.
 * @param {*} estado  lo que devuelve datos.estadoParaMotor()
 * @param {Date} ahoraFecha
 */
export function calcularCentro(estado, ahoraFecha = new Date(), { minutosDisponibles } = {}) {
  const ahora = ahoraParaMotor(ahoraFecha);
  const ctx = crearContexto(estado, ahora);
  const yo = estado.usuarioId;
  const porId = ctx.porId;
  const fila = (id, extra = {}) => {
    const t = estado.tareas.find((x) => x.id === id);
    return t ? { tarea: t, minutos: ctx.duracion(id), nivel: ctx.prioridades.get(id)?.nivel, ...extra } : null;
  };

  const ya = queHagoAhora(ctx, null, { personaId: yo, minutosDisponibles });
  const recomendada = ya.tarea ? fila(ya.tarea.tareaId, { porque: ya.porque, pasos: ya.pasos }) : null;
  const usados = new Set(recomendada ? [recomendada.tarea.id] : []);

  const paraDelegar = propuestasDeDelegar(ctx, estado).slice(0, 5);
  const delegables = new Set(paraDelegar.map((d) => d.tarea.id));
  // Lo que se sugiere delegar no se repite en «Después».
  const despues = ya.siguientes.filter((s) => !delegables.has(s.tareaId)).map((s) => fila(s.tareaId, { porque: s.porque })).filter(Boolean);
  despues.forEach((f) => usados.add(f.tarea.id));

  const mia = (t) => t.responsables.includes(yo) || (!t.responsables.length && (t.creadaPor === yo || ctx.personas.length <= 1));
  const prioritarias = ctx.orden
    .filter((id) => !usados.has(id) && mia(porId.get(id)) && ['CRÍTICA', 'ALTA'].includes(ctx.prioridades.get(id).nivel))
    .slice(0, 5).map((id) => fila(id, { porque: ctx.prioridades.get(id).resumen })).filter(Boolean);
  prioritarias.forEach((f) => usados.add(f.tarea.id));

  const rev = revisar(ctx, { personaId: yo });
  const porVencer = rev.porVencer.filter((r) => !usados.has(r.tareaId)).slice(0, 5)
    .map((r) => fila(r.tareaId, { vence: r.vence })).filter(Boolean);

  // Bloqueadas: por dependencias (motor) o marcadas a mano como bloqueadas, con su razón.
  const bloq = new Map(rev.bloqueadas.map((b) => [b.tareaId, b.razon]));
  for (const t of ctx.tareas) if (t.estado === 'bloqueada' && mia(t) && !bloq.has(t.id)) bloq.set(t.id, t.motivoEstado || 'Bloqueada');
  const bloqueadas = [...bloq].slice(0, 5).map(([id, razon]) => fila(id, { razon })).filter(Boolean);

  const abiertasMias = ctx.tareas.filter((t) => ['pendiente', 'en_progreso', 'en_espera', 'bloqueada'].includes(t.estado) && mia(t)).length;
  return {
    recomendada, porqueSinTarea: ya.tarea ? null : ya.porque, avisos: ya.avisos,
    despues, prioritarias, porVencer, bloqueadas, paraDelegar,
    porAprobar: estado.aprobaciones ?? [],
    resumen: { pendientes: abiertasMias, atrasadas: rev.atrasadas.length },
  };
}

/** Una propuesta por tarea sin responsable, en cada grupo donde puedo asignar (personas de ESE grupo). */
export function propuestasDeDelegar(ctx, estado) {
  const salida = [];
  for (const e of (estado.espacios ?? []).filter((x) => !x.esPersonal && x.nivel >= 30)) {
    const ids = ctx.tareas.filter((t) => t.espacioId === e.id && !t.responsables.length && !t.tieneAsignacionDeGrupo
      && ['pendiente', 'en_progreso', 'en_espera'].includes(t.estado) && !ctx.analisis.get(t.id).esMadre).map((t) => t.id);
    const personasIds = ctx.personas.filter((p) => (p.espacios ?? []).includes(e.id)).map((p) => p.id);
    if (!ids.length || !personasIds.length) continue;
    // El reparto del motor (quien tenga más horas libres), partido en una propuesta por tarea para delegar de a una.
    for (const id of ids) {
      const t = ctx.porId.get(id);
      const cand = sugerirUna(ctx, id, personasIds);
      if (!cand) continue;
      const p = crearPropuesta(ctx, {
        tipo: 'asignar', titulo: `Delegar «${t.titulo}» a ${cand.nombre}`,
        cambios: [{ tareaId: id, campo: 'responsables', antes: [], despues: [cand.personaId] }],
        razones: cand.razones,
      });
      salida.push({ propuesta: p, espacioId: e.id, tarea: estado.tareas.find((x) => x.id === id), persona: cand });
    }
  }
  return salida;
}

function sugerirUna(ctx, tareaId, personasIds) {
  // proponerReparto con UNA tarea: misma regla del motor (más horas libres, habilidades), sin duplicar lógica aquí.
  const r = ctx.memo(`reparto:${tareaId}:${personasIds.join(',')}`, () => repartoDeUna(ctx, tareaId, personasIds));
  return r;
}
function repartoDeUna(ctx, tareaId, personasIds) {
  const { propuesta } = proponerReparto(ctx, { tareasIds: [tareaId], personasIds });
  const c = propuesta.cambios[0];
  if (!c) return null;
  const pid = c.despues[0];
  return { personaId: pid, nombre: ctx.nombreDe(pid), razones: propuesta.razones.slice(0, 1) };
}

// ───────────────────────────── Propuestas para la tarea en curso ─────────────────────────────

/**
 * Sugerencias del Estratega para una tarea (pantalla En curso). Cada una es una propuesta:
 * pasos sugeridos (si no tiene), dividir (si conviene), nueva fecha (si está vencida), riesgos.
 */
export function propuestasParaTarea(estado, tareaId, ahoraFecha = new Date()) {
  const ahora = ahoraParaMotor(ahoraFecha);
  const ctx = crearContexto(estado, ahora);
  const t = ctx.porId.get(String(tareaId));
  if (!t) return [];
  const salida = [];
  if (!t.pasos.length && !ctx.analisis.get(t.id).esMadre) {
    const g = generarPasos(t, { minutos: ctx.analisis.get(t.id).duracionMin });
    salida.push({
      id: `pasos_${t.id}_${g.categoria}`, tipo: 'pasos', titulo: `Seguir ${g.pasos.length} pasos para «${t.titulo}»`,
      cambios: [{ tareaId: t.id, campo: 'pasos', antes: [], despues: g.pasos.map((p) => p.texto) }],
      razones: [`plantilla de ${g.categoria === 'generica' ? 'tareas generales' : g.categoria}; puedes cambiar los pasos antes de aceptar`,
        `tiempo estimado: ${duracionTexto(g.pasos.reduce((s, p) => s + p.minutos, 0))}`],
      requiereAutorizacion: false, motivosAutorizacion: [], estado: 'pendiente',
    });
  }
  const a = ctx.analisis.get(t.id);
  if (a.convieneDividir && !a.esMadre) {
    const d = dividirTarea(ctx, t.id);
    if (d.propuesta) salida.push(d.propuesta);
  }
  const venc = vencimientoDe(t);
  if (venc != null && venc <= ctx.ahoraMin) {
    const r = recalcularIncumplida(ctx, t.id);
    if (r.propuesta) salida.push(r.propuesta);
  }
  return salida;
}

/** Alertas de riesgo del motor para una tarea (texto). */
export function riesgosDeTarea(estado, tareaId, ahoraFecha = new Date()) {
  const ctx = crearContexto(estado, ahoraParaMotor(ahoraFecha));
  return evaluarRiesgos(ctx, {}).filter((x) => String(x.tareaId) === String(tareaId)).map((x) => x.mensaje);
}

// ───────────────────────────── Aplicar propuestas (con permiso de la persona) ─────────────────────────────

/** Espacio de la propuesta: el de la primera tarea real que toca. */
function espacioDe(propuesta, estado) {
  for (const c of propuesta.cambios) {
    const id = c.accion === 'crear' ? c.tarea?.tareaPadreId : c.tareaId;
    const t = estado.tareas.find((x) => x.id === String(id));
    if (t) return t.espacioId;
  }
  return estado.espacios?.find((e) => e.esPersonal)?.id ?? null;
}

/**
 * Guarda la propuesta en el servidor y, si quien decide soy yo, la aplica con las RPC y la marca decidida.
 * @param {'aceptada'|'modificada'|'rechazada'} decision
 * @param {object} [modificada]  la propuesta con los cambios que hizo la persona (para «Modificar»)
 * @returns {Promise<{aplicada:boolean, mensaje:string}>}
 */
export async function decidir(propuesta, estado, decision, modificada = null) {
  const id = await uuidDesdeTexto(propuesta.id);
  const espacioId = espacioDe(propuesta, estado);
  const primera = propuesta.cambios.find((c) => c.accion !== 'crear' && estado.tareas.some((t) => t.id === String(c.tareaId)));
  await datos.crearPropuestaServidor({
    id, espacioId, tipo: TIPO_SERVIDOR[propuesta.tipo] ?? 'otra', titulo: propuesta.titulo,
    porque: (propuesta.razones ?? []).join(' · ').slice(0, 4000), acciones: propuesta.cambios,
    tareaId: primera ? String(primera.tareaId) : null, requiereAutorizacion: propuesta.requiereAutorizacion,
  });
  const srv = await datos.propuestaServidor(id);
  if (decision === 'rechazada') {
    if (srv && srv.decide !== estado.usuarioId) return { aplicada: false, mensaje: 'Esta propuesta la decide otra persona.' };
    await datos.decidirPropuesta(id, 'rechazada', { motivo: 'La persona la rechazó.' });
    return { aplicada: false, mensaje: 'Propuesta rechazada. No se cambió nada.' };
  }
  if (srv && srv.decide !== estado.usuarioId) {
    return { aplicada: false, mensaje: 'Necesita autorización: quedó enviada a quien coordina el grupo. No se cambió nada todavía.' };
  }
  const final = modificada ?? propuesta;
  await aplicarCambios(final, estado);
  await datos.decidirPropuesta(id, decision === 'modificada' ? 'modificada' : 'aceptada', decision === 'modificada' ? { respuesta: { cambios: final.cambios } } : {});
  return { aplicada: true, mensaje: decision === 'modificada' ? 'Hecho, con tus cambios.' : 'Hecho. Quedó guardado en el historial.' };
}

/** Lleva cada cambio de la propuesta a la RPC que corresponde (los permisos los revisa el servidor). */
export async function aplicarCambios(propuesta, estado) {
  const porId = new Map(estado.tareas.map((t) => [t.id, t]));
  const nuevos = new Map();   // id del motor → uuid real (subtareas nuevas)
  const ediciones = new Map(); // tareaId → { campo: valor }

  for (const c of propuesta.cambios) {
    if (c.accion === 'crear') {
      nuevos.set(String(c.tareaId), await uuidDesdeTexto(`${propuesta.id}:${c.tareaId}`));
    }
  }
  for (const c of propuesta.cambios) {
    if (c.accion === 'crear') {
      const madre = porId.get(String(c.tarea.tareaPadreId));
      if (!madre) throw new Error('La tarea madre ya no está disponible.');
      const nt = c.tarea;
      await datos.crearTarea({
        espacioId: madre.espacioId, titulo: nt.titulo, id: nuevos.get(String(c.tareaId)),
        esPersonal: estado.espacios?.find((e) => e.id === madre.espacioId)?.esPersonal ?? false,
        responsables: (nt.responsables ?? []).filter(Boolean),
        datos: { tareaPadreId: madre.id, duracionEstimadaMin: nt.duracionEstimadaMin, prioridad: nt.prioridad, fechaLimite: nt.fechaLimite ?? undefined, categoria: madre.categoria ?? undefined },
      });
      continue;
    }
    const t = porId.get(String(c.tareaId));
    if (!t) throw new Error('Una de las tareas ya no está disponible.');
    if (c.campo === 'responsables') {
      const antes = c.antes ?? [], despues = c.despues ?? [];
      if (!antes.length) {
        for (let i = 0; i < despues.length; i++) await datos.asignar(t.id, 'persona', despues[i], i === 0 ? 'principal' : 'secundario');
      } else {
        const principal = (t.asignaciones ?? []).find((a) => a.papel === 'principal' && a.destino === 'persona');
        if (principal && despues[0]) await datos.reasignar(principal.id, despues[0], principal.version);
        for (const p of despues.slice(1)) if (!antes.includes(p)) await datos.asignar(t.id, 'persona', p, 'secundario');
      }
    } else if (c.campo === 'pasos') {
      for (let i = 0; i < c.despues.length; i++) {
        const texto = String(c.despues[i] ?? '').trim();
        if (texto) await datos.agregarPaso(t.id, texto, await uuidDesdeTexto(`${propuesta.id}:paso:${i}:${texto}`));
      }
    } else if (c.campo === 'estado') {
      await datos.cambiarEstado(t.id, c.despues, { version: t.version, motivo: c.motivo ?? null });
    } else if (CAMPOS_EDITABLES.has(c.campo)) {
      if (!ediciones.has(t.id)) ediciones.set(t.id, {});
      ediciones.get(t.id)[c.campo] = c.campo === 'criteriosTerminado' && Array.isArray(c.despues) ? c.despues.join('\n') : c.despues;
    }
  }
  for (const [tid, cambios] of ediciones) await datos.editarTarea(tid, porId.get(tid).version, cambios);
  // Dependencias entre las subtareas nuevas (el primer paso va antes).
  for (const c of propuesta.cambios) {
    if (c.accion !== 'crear') continue;
    for (const dep of c.tarea.dependeDe ?? []) {
      const real = nuevos.get(String(dep)) ?? (porId.has(String(dep)) ? String(dep) : null);
      if (real) await datos.agregarDependencia(nuevos.get(String(c.tareaId)), real);
    }
  }
}

// ───────────────────────────── «Dile al Estratega…» ─────────────────────────────

/**
 * Interpreta una orden en español y devuelve una respuesta para mostrar (sin cambiar nada).
 * @returns {{entendi:boolean, titulo:string, lineas:string[], opciones?:{intencion:string,ejemplo:string}[], propuesta?:object}}
 */
export function responderOrden(estado, texto, ahoraFecha = new Date(), op = {}) {
  const ahora = ahoraParaMotor(ahoraFecha);
  const r = ejecutarOrden(estado, texto, { ahora, personaId: estado.usuarioId, ...op });
  const nombre = (id) => estado.tareas.find((t) => t.id === id)?.titulo ?? '';
  if (!r.resultado) {
    return { entendi: false, titulo: r.mensaje ?? 'No le entendí bien.', lineas: [], opciones: r.opciones ?? ORDENES_POSIBLES };
  }
  const x = r.resultado;
  const lineas = [];
  let titulo = 'Esto es lo que veo';
  switch (r.orden.intencion) {
    case 'que_hago_ahora':
      titulo = x.tarea ? `Empieza por «${x.tarea.titulo}»` : 'No hay nada pendiente ahora';
      lineas.push(x.porque, ...(x.siguientes ?? []).map((s) => `Después: «${s.titulo}» (${minutosTexto(s.minutos)})`));
      break;
    case 'tiempo_disponible':
      titulo = x.ahora?.tarea ? `En ese tiempo: «${x.ahora.tarea.titulo}»` : 'No encontré algo que quepa';
      lineas.push(x.ahora?.porque ?? '', ...(x.plan?.resumen ?? []));
      break;
    case 'organizar_semana': case 'plan_hoy':
      titulo = r.orden.intencion === 'plan_hoy' ? 'Tu plan de hoy' : 'Tu semana organizada';
      lineas.push(...(x.plan?.resumen ?? []).slice(0, 16).map((l) => l.trim()));
      break;
    case 'organizar':
      titulo = 'Orden sugerido';
      lineas.push(x.explicacion ?? '', ...(x.grupos ?? []).flatMap((g) => [`${g.nombre}:`, ...g.tareas.slice(0, 5).map((f) => `  · ${f.titulo ?? nombre(f.tareaId)}`)]).slice(0, 14));
      break;
    case 'atrasadas':
      titulo = x.atrasadas.length ? `Tienes ${x.atrasadas.length} atrasada${x.atrasadas.length === 1 ? '' : 's'}` : 'No tienes nada atrasado';
      lineas.push(...x.atrasadas.slice(0, 6).map((a) => a.texto));
      break;
    case 'trancando':
      titulo = 'Lo que está trancando';
      lineas.push(x.texto ?? '');
      break;
    case 'plan_antes_de':
      titulo = x.cabe ? 'Sí da el tiempo' : 'No da el tiempo para todo';
      lineas.push(x.explicacion ?? '', ...(x.plan?.resumen ?? []).slice(0, 10));
      break;
    case 'informe':
      titulo = 'Informe de la semana';
      lineas.push(...[].concat(x.texto ?? []));
      break;
    case 'marcar_urgente':
      titulo = 'Marcarla como urgente';
      lineas.push(x.vistaPrevia?.texto ?? '');
      break;
    case 'dividir':
      titulo = x.propuesta ? x.propuesta.titulo : 'Ya está dividida';
      lineas.push(x.mensaje ?? '', ...(x.guia?.texto ?? []));
      break;
    case 'repartir':
      titulo = x.propuesta?.titulo ?? 'Reparto';
      lineas.push(...(x.propuesta?.razones ?? []), ...(x.sinAsignar ?? []).map((s) => `«${s.titulo}»: ${s.razon}`));
      break;
    default:
      lineas.push(...[].concat(x.texto ?? x.explicacion ?? x.resumen ?? x.mensaje ?? []).slice(0, 10));
  }
  const cand = x.propuesta ?? x.propuestas?.[0] ?? null;
  const propuesta = cand && cand.cambios?.length ? cand : null;
  return { entendi: true, titulo, lineas: lineas.filter(Boolean).map(String), propuesta };
}
