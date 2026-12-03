// ESTRATEGA · 9. Calidad: una tarea con criterios, pasos o aprobación no se da por terminada solo con un botón.
import { asegurarContexto } from './contexto.mjs';
import { calcularProgreso } from './supervisor.mjs';
import { crearPropuesta } from './propuestas.mjs';
import { comillas, esAbierta } from './util.mjs';

/**
 * ¿Se puede marcar como completada? Dice qué falta, en palabras claras.
 * @param {{evidencia?:string, aprobada?:boolean, criteriosCumplidos?:string[]}} entrega
 */
export function puedeCompletar(ctx, tareaId, entrega = {}) {
  const t = ctx.porId.get(String(tareaId));
  const faltan = [];
  const hijos = (ctx.hijos.get(t.id) ?? []).map((h) => ctx.porId.get(h)).filter((h) => esAbierta(h));
  if (hijos.length) {
    const prog = calcularProgreso(ctx, t.id);
    faltan.push(`Tiene ${hijos.length} subtarea(s) abiertas (progreso ${prog.porcentaje} %). La tarea madre no se completa sola: se cierra aparte cuando todo esté hecho.`);
  }
  const pasosPend = t.pasos.filter((p) => !p?.hecho);
  if (pasosPend.length) faltan.push(`Faltan ${pasosPend.length} paso(s): ${pasosPend.slice(0, 3).map((p) => (typeof p === 'string' ? p : p.texto)).join('; ')}`);
  const cumplidos = new Set([...(t.criteriosCumplidos ?? []), ...(entrega.criteriosCumplidos ?? [])]);
  const sinCumplir = t.criteriosTerminado.filter((c, i) => !cumplidos.has(c) && !cumplidos.has(String(i)));
  if (sinCumplir.length) faltan.push(`Confirme que se cumple: ${sinCumplir.join('; ')}`);
  if (t.requiereEvidencia && !(entrega.evidencia || t.evidencia)) faltan.push('Hace falta una evidencia (foto, recibo o nota) de que quedó hecha');
  if (t.requiereAprobacion && !(entrega.aprobada || t.aprobada)) faltan.push('Necesita la aprobación de quien la revisa (nadie aprueba lo suyo)');
  return {
    tareaId: t.id,
    permitido: faltan.length === 0,
    faltan,
    mensaje: faltan.length ? `Todavía no se puede dar por terminada ${comillas(t)}: ${faltan.join('. ')}.` : `${comillas(t)} cumple todo para darse por terminada.`,
  };
}

/** Propuesta de completar (solo si la calidad lo permite). */
export function proponerCompletar(estadoOCtx, tareaId, { ahora, evidencia, aprobada, criteriosCumplidos } = {}) {
  const ctx = asegurarContexto(estadoOCtx, ahora);
  const r = puedeCompletar(ctx, tareaId, { evidencia, aprobada, criteriosCumplidos });
  if (!r.permitido) return { ...r, propuesta: null };
  const t = ctx.porId.get(String(tareaId));
  const cambios = [{ tareaId: t.id, campo: 'estado', antes: t.estado, despues: 'completada' }];
  if (evidencia) cambios.push({ tareaId: t.id, campo: 'evidencia', antes: t.evidencia ?? null, despues: evidencia });
  return { ...r, propuesta: crearPropuesta(ctx, { tipo: 'completar', titulo: `Dar por terminada ${comillas(t)}`, cambios, razones: [r.mensaje] }) };
}

/** Tareas marcadas como completadas a las que les falta algo (para que el central lo señale). */
export function revisarCompletadas(ctx) {
  const res = [];
  for (const t of ctx.tareas) {
    if (t.estado !== 'completada') continue;
    const faltas = [];
    if (t.requiereAprobacion && !t.aprobada) faltas.push('no tiene aprobación');
    if (t.requiereEvidencia && !t.evidencia) faltas.push('no tiene evidencia');
    const abiertos = (ctx.hijos.get(t.id) ?? []).filter((h) => esAbierta(ctx.porId.get(h)));
    if (abiertos.length) faltas.push(`tiene ${abiertos.length} subtarea(s) abiertas`);
    if (faltas.length) res.push({ tareaId: t.id, titulo: t.titulo, faltas });
  }
  return res;
}
