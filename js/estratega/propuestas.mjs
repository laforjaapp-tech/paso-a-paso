// ESTRATEGA · Propuestas: toda acción que cambie algo pasa por aquí. Nada se aplica en silencio.
// Pide autorización si reasigna, cancela, mueve fechas obligatorias o toca tareas de otras personas.
// El id es la huella del contenido: la misma propuesta aplicada dos veces no se duplica.
import { huella, canonico, comillas, isoMin, aMinutos } from './util.mjs';
import { normalizarTarea } from './tipos.mjs';

const CAMPOS_DE_FECHA = new Set(['fechaLimite', 'hora', 'inicioFijo']);

function mismoConjunto(a = [], b = []) {
  const x = [...a].map(String).sort(), y = [...b].map(String).sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** ¿Es de quien usa el motor? Suya si es responsable, o si no tiene responsable y la creó (o no se sabe quién la creó). */
export function esDeUsuario(tarea, usuarioId) {
  if (!usuarioId || !tarea) return true;
  if ((tarea.responsables ?? []).includes(usuarioId)) return true;
  if (!(tarea.responsables ?? []).length) return !tarea.creadaPor || tarea.creadaPor === usuarioId;
  return false;
}

/** Motivos por los que una lista de cambios necesita que una persona autorice. */
export function motivosAutorizacion(porId, cambios, usuarioId = null, nombreDe = (x) => x) {
  const motivos = [];
  for (const c of cambios) {
    const t = porId.get(c.tareaId) ?? (c.accion === 'crear' && c.tarea?.tareaPadreId ? porId.get(String(c.tarea.tareaPadreId)) : null);
    if (c.campo === 'responsables' && (c.antes ?? []).length && !mismoConjunto(c.antes, c.despues)) {
      motivos.push(`Reasigna ${comillas(t ?? c.tareaId)} de ${(c.antes ?? []).map(nombreDe).join(', ')} a ${(c.despues ?? []).map(nombreDe).join(', ') || 'nadie'}`);
    }
    if (c.campo === 'estado' && c.despues === 'cancelada') motivos.push(`Cancela ${comillas(t ?? c.tareaId)}`);
    if (CAMPOS_DE_FECHA.has(c.campo) && t && (t.esObligatoria || t.compromisoConfirmado)) motivos.push(`Mueve la fecha obligatoria de ${comillas(t)}`);
    if (t && !esDeUsuario(t, usuarioId)) motivos.push(`Toca una tarea de otra persona (${comillas(t)})`);
  }
  return [...new Set(motivos)];
}

/**
 * @param {{porId:Map, usuarioId?:string, nombreDe?:Function}} ctx
 * @param {{tipo:string, titulo:string, cambios:import('./tipos.mjs').Cambio[], razones?:string[], datos?:object}} p
 * @returns {import('./tipos.mjs').Propuesta}
 */
export function crearPropuesta(ctx, { tipo, titulo, cambios, razones = [], datos }) {
  const motivos = motivosAutorizacion(ctx.porId, cambios, ctx.usuarioId, ctx.nombreDe);
  return {
    id: `prop_${huella(tipo + canonico(cambios))}`,
    tipo, titulo, cambios, razones,
    requiereAutorizacion: motivos.length > 0,
    motivosAutorizacion: motivos,
    estado: 'pendiente',
    ...(datos ? { datos } : {}),
  };
}

/**
 * Aplica una propuesta sobre el estado y devuelve un estado NUEVO (el original no se toca).
 * Idempotente: si ya se aplicó (mismo id), no hace nada.
 * Si alguna tarea cambió desde que se hizo la propuesta, no aplica nada (conflicto) para no pisar el trabajo de nadie.
 */
export function aplicarPropuesta(estado, propuesta, { autorizada = false, ahora = null } = {}) {
  const aplicadas = estado.propuestasAplicadas ?? [];
  if (aplicadas.includes(propuesta.id)) {
    return { estado, aplicada: false, duplicada: true, mensaje: 'Esta propuesta ya se aplicó antes; no se repite.' };
  }
  if (propuesta.requiereAutorizacion && !autorizada) {
    return { estado, aplicada: false, duplicada: false, mensaje: `Necesita autorización: ${propuesta.motivosAutorizacion.join('; ')}.` };
  }
  const tareas = (estado.tareas ?? []).map((t) => ({ ...t }));
  const porId = new Map(tareas.map((t) => [String(t.id), t]));
  const conflictos = [];
  for (const c of propuesta.cambios) {
    if (c.accion === 'crear') continue;
    const t = porId.get(String(c.tareaId));
    if (!t) { conflictos.push(`La tarea ${c.tareaId} ya no existe`); continue; }
    const actual = normalizarTarea(t)[c.campo];
    if ('antes' in c && canonico(actual ?? null) !== canonico(c.antes ?? null)) conflictos.push(`${comillas(t)} cambió desde que se hizo la propuesta (${c.campo})`);
  }
  if (conflictos.length) return { estado, aplicada: false, duplicada: false, conflicto: true, mensaje: `No se aplicó para no pisar cambios: ${conflictos.join('; ')}.` };

  for (const c of propuesta.cambios) {
    if (c.accion === 'crear') {
      if (!porId.has(String(c.tarea.id))) { const nueva = { ...c.tarea }; tareas.push(nueva); porId.set(String(nueva.id), nueva); }
      continue;
    }
    const t = porId.get(String(c.tareaId));
    if (c.campo === 'responsables') delete t.responsable;
    t[c.campo] = c.despues;
    if (ahora != null) t.actualizadaEn = isoMin(aMinutos(ahora));
  }
  const registro = { propuestaId: propuesta.id, tipo: propuesta.tipo, titulo: propuesta.titulo, cuando: ahora != null ? isoMin(aMinutos(ahora)) : null, cambios: propuesta.cambios };
  return {
    estado: { ...estado, tareas, propuestasAplicadas: [...aplicadas, propuesta.id], historialPropuestas: [...(estado.historialPropuestas ?? []), registro] },
    aplicada: true, duplicada: false, mensaje: `Aplicada: ${propuesta.titulo}.`,
  };
}
