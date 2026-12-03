// ESTRATEGA · contexto común: se calcula UNA vez por consulta (análisis, dependencias, prioridades, orden).
// Determinista: la hora la manda quien llama (`ahora`); el motor nunca lee el reloj.
import { normalizarTarea, normalizarPersonas } from './tipos.mjs';
import { aMinutos, esAbierta } from './util.mjs';
import { analizarTarea } from './analista.mjs';
import { puntuar, compararPrioridad } from './priorizador.mjs';
import { analizarDependencias, cuantasDesbloquea } from './dependencias.mjs';
import { factoresAjuste } from './optimizador.mjs';

/**
 * @param {import('./tipos.mjs').Estado} estado
 * @param {string|Date|number} ahora
 */
export function crearContexto(estado, ahora) {
  const ahoraMin = aMinutos(ahora);
  if (ahoraMin == null) throw new Error('Falta «ahora» (fecha y hora actual): el motor no lee el reloj por su cuenta.');
  const tareas = (estado?.tareas ?? []).map(normalizarTarea);
  const porId = new Map(tareas.map((t) => [t.id, t]));
  const personas = normalizarPersonas(estado ?? {});
  const personasPorId = new Map(personas.map((p) => [p.id, p]));

  const hijos = new Map();
  for (const t of tareas) {
    if (!t.tareaPadreId || !porId.has(t.tareaPadreId) || t.estado === 'cancelada') continue;
    if (!hijos.has(t.tareaPadreId)) hijos.set(t.tareaPadreId, []);
    hijos.get(t.tareaPadreId).push(t.id);
  }

  const factores = factoresAjuste(tareas);
  const hayGrupo = personas.length > 1;
  const analisis = new Map(tareas.map((t) => [t.id, analizarTarea(t, { factores, hayGrupo, tieneHijos: hijos.has(t.id) })]));
  const dep = analizarDependencias(tareas, porId);

  const cacheDur = new Map();
  const duracion = (id) => {
    if (cacheDur.has(id)) return cacheDur.get(id);
    const a = analisis.get(id);
    let d = a ? a.restanteMin : 0;
    if (a?.esMadre) {
      cacheDur.set(id, 0); // evita bucles si hubiera datos raros
      d = hijos.get(id).filter((h) => esAbierta(porId.get(h))).reduce((s, h) => s + duracion(h), 0);
    }
    cacheDur.set(id, d);
    return d;
  };

  const prioridades = new Map();
  for (const t of tareas) {
    if (!esAbierta(t)) continue;
    prioridades.set(t.id, puntuar(t, { ahoraMin, duracionMin: duracion(t.id), desbloquea: cuantasDesbloquea(t.id, dep, porId) }));
  }
  const orden = [...prioridades.values()].sort(compararPrioridad).map((p) => p.tareaId);
  const posicion = new Map(orden.map((id, i) => [id, i]));

  const raizDe = (id) => {
    let t = porId.get(id), pasos = 0;
    while (t?.tareaPadreId && porId.has(t.tareaPadreId) && pasos++ < 10) t = porId.get(t.tareaPadreId);
    return t?.id ?? id;
  };
  const enProyecto = (id, proyectoId) => {
    let t = porId.get(id), pasos = 0;
    while (t && pasos++ < 12) {
      if (t.id === proyectoId || t.proyectoId === proyectoId) return true;
      t = t.tareaPadreId ? porId.get(t.tareaPadreId) : null;
    }
    return false;
  };

  const cache = new Map();
  const memo = (clave, calcular) => {
    if (!cache.has(clave)) cache.set(clave, calcular());
    return cache.get(clave);
  };

  return {
    memo,
    estado, ahoraMin, tareas, porId, personas, personasPorId, hijos, factores, analisis, dep,
    prioridades, orden, posicion, duracion, raizDe, enProyecto,
    usuarioId: estado?.usuarioId != null ? String(estado.usuarioId) : null,
    nombreDe: (pid) => personasPorId.get(pid)?.nombre ?? pid,
  };
}

/** Acepta un estado o un contexto ya hecho (para no recalcular). */
export const asegurarContexto = (estadoOCtx, ahora) => (estadoOCtx?.prioridades instanceof Map ? estadoOCtx : crearContexto(estadoOCtx, ahora));
