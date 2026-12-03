// ESTRATEGA · tipos de datos (JSDoc) y normalización de la entrada.
// Los nombres siguen la Fase 2 (docs/03) en camelCase: fecha_limite → fechaLimite, etc.

/**
 * @typedef {'pendiente'|'en_progreso'|'en_espera'|'bloqueada'|'completada'|'cancelada'} EstadoTarea
 * @typedef {'baja'|'normal'|'alta'|'urgente'} PrioridadDeclarada
 * @typedef {'CRÍTICA'|'ALTA'|'MEDIA'|'BAJA'|'ESTRATÉGICA'} Nivel
 * @typedef {'ninguna'|'economica'|'familiar'|'legal'|'salud'} Consecuencia
 */

/**
 * @typedef {Object} Tarea
 * @property {string} id
 * @property {string} titulo
 * @property {string} [descripcion]
 * @property {string} [categoria]            documentos|evento|compras|pago|tramite|reparacion|mudanza|limpieza|estudio|generica
 * @property {string} [fechaLimite]          'YYYY-MM-DD'
 * @property {string} [hora]                 'HH:MM' (solo con fecha)
 * @property {string} [inicioFijo]           'YYYY-MM-DDTHH:MM' — compromiso a hora fija: el planificador NUNCA lo mueve
 * @property {string} [noAntesDe]            'YYYY-MM-DD' — no planificar antes de esa fecha
 * @property {PrioridadDeclarada} [prioridad]
 * @property {EstadoTarea} [estado]
 * @property {string} [motivoEstado]
 * @property {string|null} [tareaPadreId]
 * @property {string} [proyectoId]
 * @property {string[]} [responsables]       ids de persona (también se acepta `responsable`)
 * @property {'cualquiera'|'todos'|'cada_uno'} [modoCompletar]
 * @property {number} [duracionEstimadaMin]
 * @property {number} [tiempoRealMin]
 * @property {number} [importancia]          1 a 5
 * @property {Consecuencia} [consecuenciaRetraso]
 * @property {boolean} [esObligatoria]       fecha obligatoria o legal
 * @property {boolean} [compromisoConfirmado]
 * @property {string} [objetivoId]
 * @property {string[]} [criteriosTerminado]
 * @property {string[]} [criteriosCumplidos]
 * @property {{texto:string, hecho?:boolean}[]} [pasos]
 * @property {string[]} [dependeDe]          ids de tareas que deben terminarse antes
 * @property {string[]} [habilidades]        habilidades que pide
 * @property {boolean} [requiereAprobacion]
 * @property {boolean} [aprobada]
 * @property {boolean} [requiereEvidencia]
 * @property {string} [evidencia]
 * @property {boolean|string} [faltaMaterial]
 * @property {boolean|string} [faltaPresupuesto]
 * @property {boolean} [dividible]           false = no partir en bloques
 * @property {number} [partesTotal]
 * @property {number} [partesHechas]
 * @property {string} [creadaPor]
 * @property {string} [creadaEn]
 * @property {string} [actualizadaEn]
 * @property {string} [completadaEn]
 */

/**
 * @typedef {Object} Disponibilidad
 * @property {string} [personaId]
 * @property {Object<string, string[][]>} [horario]  { lunes: [['08:00','12:00'], ['13:00','17:00']], ... } o con 0-6
 * @property {number} [capacidadDiariaMin]          tope de trabajo por día (por defecto 360 = 6 h)
 * @property {{inicio:string, fin:string, titulo?:string}[]} [compromisos]  ocupado (citas, trabajo fijo)
 * @property {{desde:string, hasta:string, motivo?:string}[]} [ausencias]   fechas en que no está
 */

/**
 * @typedef {Disponibilidad & {id:string, nombre:string, habilidades?:string[], disponible?:boolean}} Persona
 */

/**
 * @typedef {Object} Razon
 * @property {string} factor    urgencia|importancia|consecuencia|desbloquea|duracion|oportunidad|regla
 * @property {number} puntos
 * @property {string} texto     legible, en español
 */

/**
 * @typedef {Object} ItemPlan
 * @property {'trabajo'|'fija'|'descanso'} tipo
 * @property {string} [tareaId]
 * @property {string} titulo
 * @property {string} personaId
 * @property {string} inicio   'YYYY-MM-DDTHH:MM'
 * @property {string} fin
 * @property {number} minutos
 * @property {string} [parte]  '1/2'
 * @property {boolean} [tarde] termina después de la fecha límite
 */

/**
 * @typedef {Object} Plan
 * @property {string} id
 * @property {string} desde
 * @property {string} hasta
 * @property {number} margenPct
 * @property {ItemPlan[]} items
 * @property {{personaId:string, nombre:string, planificadoMin:number, capacidadMin:number, usoPct:number}[]} porPersona
 * @property {{tareaId:string, titulo:string, minutos:number, razon:string}[]} noCaben
 * @property {{tareaId:string, titulo:string, razon:string}[]} bloqueadas
 * @property {{tareaId:string, titulo:string}[]} sinResponsable
 * @property {string[]} alertas
 * @property {string[]} resumen
 */

/**
 * @typedef {Object} Cambio
 * @property {string} tareaId
 * @property {string} [campo]
 * @property {*} [antes]
 * @property {*} [despues]
 * @property {'editar'|'crear'} [accion]
 * @property {Tarea} [tarea]   para accion 'crear'
 */

/**
 * @typedef {Object} Propuesta
 * @property {string} id                     huella del contenido: la misma propuesta siempre tiene el mismo id
 * @property {string} tipo                   asignar|repartir|reasignar|mover_fecha|posponer|dividir|prioridad|completar|esperar
 * @property {string} titulo
 * @property {Cambio[]} cambios
 * @property {string[]} razones
 * @property {boolean} requiereAutorizacion
 * @property {string[]} motivosAutorizacion
 * @property {'pendiente'} estado
 */

/**
 * @typedef {Object} Estado
 * @property {Tarea[]} tareas
 * @property {Persona[]} [personas]
 * @property {Disponibilidad[]} [disponibilidad]
 * @property {string} [usuarioId]            quien usa el motor (para saber qué es «de otra persona»)
 * @property {string[]} [propuestasAplicadas]
 */

export const NIVELES = ['CRÍTICA', 'ALTA', 'MEDIA', 'BAJA', 'ESTRATÉGICA'];
export const ESTADOS = ['pendiente', 'en_progreso', 'en_espera', 'bloqueada', 'completada', 'cancelada'];

const lista = (v) => (Array.isArray(v) ? v.filter((x) => x != null).map(String) : v != null && v !== '' ? [String(v)] : []);

/** Copia la tarea con valores por defecto seguros (no modifica la original). */
export function normalizarTarea(t) {
  return {
    ...t,
    id: String(t.id),
    titulo: String(t.titulo ?? '').trim() || '(sin título)',
    estado: t.estado ?? 'pendiente',
    prioridad: t.prioridad ?? 'normal',
    responsables: t.responsables != null ? lista(t.responsables) : lista(t.responsable),
    dependeDe: lista(t.dependeDe),
    habilidades: lista(t.habilidades),
    pasos: Array.isArray(t.pasos) ? t.pasos : [],
    criteriosTerminado: lista(t.criteriosTerminado),
    criteriosCumplidos: lista(t.criteriosCumplidos),
    tareaPadreId: t.tareaPadreId != null ? String(t.tareaPadreId) : null,
  };
}

/** Une personas y la lista aparte de disponibilidad (si viene) por id. */
export function normalizarPersonas(estado) {
  const extra = new Map((estado.disponibilidad ?? []).map((d) => [String(d.personaId), d]));
  const personas = (estado.personas ?? []).map((p) => {
    const d = extra.get(String(p.id)) ?? {};
    return {
      ...d, ...p,
      id: String(p.id),
      nombre: p.nombre ?? String(p.id),
      habilidades: lista(p.habilidades).map((h) => h.toLowerCase()),
      horario: p.horario ?? d.horario,
      capacidadDiariaMin: p.capacidadDiariaMin ?? d.capacidadDiariaMin,
      compromisos: [...(p.compromisos ?? []), ...(d.compromisos ?? [])],
      ausencias: [...(p.ausencias ?? []), ...(d.ausencias ?? [])],
    };
  });
  return personas;
}
