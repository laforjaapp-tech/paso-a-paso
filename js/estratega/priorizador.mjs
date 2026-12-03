// ESTRATEGA · 2. Priorizador: puntuación 0-100 SIEMPRE con sus razones legibles.
// Reglas fijas por encima de la puntuación: fecha obligatoria o legal y compromiso confirmado.
import { vencimientoDe, inicioDia, MIN_DIA, fechaTexto, mayuscula } from './util.mjs';

const IMPORTANCIA_POR_PRIORIDAD = { baja: 1, normal: 2, alta: 4, urgente: 5 };
const ETIQUETA_IMPORTANCIA = ['', 'baja', 'normal', 'media', 'alta', 'muy alta'];
const CONSECUENCIAS = {
  legal: [15, 'si se atrasa trae consecuencia legal'],
  salud: [15, 'si se atrasa afecta la salud'],
  economica: [12, 'si se atrasa cuesta dinero'],
  familiar: [10, 'si se atrasa afecta a la familia'],
};

/** Días (de calendario) desde hoy hasta el día en que vence. null si no tiene fecha. */
export function diasParaVencer(tarea, ahoraMin) {
  const venc = vencimientoDe(tarea);
  if (venc == null) return null;
  return Math.floor((inicioDia(venc - 1) - inicioDia(ahoraMin)) / MIN_DIA);
}

export const esObligatoria = (t) => Boolean(t.esObligatoria || t.compromisoConfirmado);

/**
 * @param {import('./tipos.mjs').Tarea} tarea
 * @param {{ahoraMin:number, duracionMin?:number, desbloquea?:number}} contexto
 */
export function puntuar(tarea, { ahoraMin, duracionMin = 45, desbloquea = 0 }) {
  /** @type {import('./tipos.mjs').Razon[]} */
  const razones = [];
  const sumar = (factor, puntos, texto) => { if (puntos > 0) razones.push({ factor, puntos, texto }); };

  // Urgencia (0-35)
  const venc = vencimientoDe(tarea);
  const dias = diasParaVencer(tarea, ahoraMin);
  if (venc != null) {
    const resto = venc - ahoraMin;
    if (resto <= 0) sumar('urgencia', 35, `está vencida desde el ${fechaTexto(venc - 1)}`);
    else if (dias === 0) sumar('urgencia', 32, 'vence hoy');
    else if (dias === 1) sumar('urgencia', 28, 'vence mañana');
    else if (dias <= 3) sumar('urgencia', 22, `vence en ${dias} días`);
    else if (dias <= 7) sumar('urgencia', 14, `vence en ${dias} días`);
    else if (dias <= 14) sumar('urgencia', 8, `vence en ${dias} días`);
    else sumar('urgencia', 3, 'vence en más de dos semanas');
    if (resto > 0 && dias > 0 && duracionMin > resto * 0.25 && dias <= 3) sumar('urgencia', 5, 'queda poco tiempo para lo que dura');
  }

  // Importancia (0-20) + marca de urgente
  const imp = Number(tarea.importancia) >= 1 ? Math.min(5, Math.round(Number(tarea.importancia))) : (IMPORTANCIA_POR_PRIORIDAD[tarea.prioridad] ?? 2);
  sumar('importancia', imp * 4, `importancia ${ETIQUETA_IMPORTANCIA[imp]}`);
  if (tarea.prioridad === 'urgente') sumar('importancia', 8, 'está marcada como urgente');

  // Consecuencia del retraso (0-15)
  const cons = CONSECUENCIAS[tarea.consecuenciaRetraso];
  if (cons) sumar('consecuencia', cons[0], cons[1]);

  // Lo que desbloquea (0-10)
  if (desbloquea > 0) sumar('desbloquea', Math.min(10, desbloquea * 4), `desbloquea ${desbloquea} tarea${desbloquea > 1 ? 's' : ''}`);

  // Duración: lo rápido se quita del medio (0-5)
  if (duracionMin <= 15) sumar('duracion', 5, 'es rápida (15 min o menos)');
  else if (duracionMin <= 30) sumar('duracion', 4, 'es corta (30 min o menos)');
  else if (duracionMin <= 60) sumar('duracion', 2, 'dura una hora o menos');

  // Oportunidad (0-5)
  if (tarea.oportunidad) sumar('oportunidad', 5, typeof tarea.oportunidad === 'string' ? tarea.oportunidad : 'ahora es buen momento');
  else if (tarea.estado === 'en_progreso') sumar('oportunidad', 4, 'ya está empezada');

  const puntuacion = Math.min(100, razones.reduce((s, r) => s + r.puntos, 0));
  const obligatoria = esObligatoria(tarea);
  const manda = obligatoria && (dias == null || dias <= 7);
  if (obligatoria) {
    razones.push({ factor: 'regla', puntos: 0, texto: tarea.esObligatoria ? 'tiene fecha obligatoria o legal' : 'es un compromiso confirmado' });
  }

  let nivel;
  if (manda || puntuacion >= 70) nivel = 'CRÍTICA';
  else if (puntuacion >= 50) nivel = 'ALTA';
  else if ((dias == null || dias > 7) && (imp >= 4 || tarea.objetivoId)) nivel = 'ESTRATÉGICA';
  else if (puntuacion >= 30) nivel = 'MEDIA';
  else nivel = 'BAJA';
  if (obligatoria && nivel !== 'CRÍTICA') nivel = 'ALTA';

  const principales = [...razones].sort((a, b) => (b.factor === 'regla') - (a.factor === 'regla') || b.puntos - a.puntos).slice(0, 3);
  return {
    tareaId: tarea.id,
    puntuacion,
    nivel,
    razones,
    obligatoria,
    manda,
    dias,
    vencimiento: venc,
    resumen: mayuscula(principales.map((r) => r.texto).join(', ')),
  };
}

/** Explicación completa: 'CRÍTICA · 87/100: vence hoy (+32), importancia alta (+16), …' */
export function explicarPuntuacion(p) {
  const detalle = p.razones.map((r) => (r.puntos ? `${r.texto} (+${r.puntos})` : `${r.texto} (regla fija: va por encima de la puntuación)`));
  return `${p.nivel} · ${p.puntuacion}/100: ${detalle.join(', ') || 'sin factores que la empujen'}`;
}

/**
 * Orden de trabajo: primero lo obligatorio cercano (por fecha), luego la puntuación,
 * luego la fecha más cercana y por último el id (para que siempre salga igual).
 */
export function compararPrioridad(pa, pb) {
  if (pa.manda !== pb.manda) return pa.manda ? -1 : 1;
  if (pa.manda && pa.vencimiento !== pb.vencimiento) return (pa.vencimiento ?? Infinity) - (pb.vencimiento ?? Infinity);
  if (pa.puntuacion !== pb.puntuacion) return pb.puntuacion - pa.puntuacion;
  const va = pa.vencimiento ?? Infinity, vb = pb.vencimiento ?? Infinity;
  if (va !== vb) return va - vb;
  return pa.tareaId < pb.tareaId ? -1 : pa.tareaId > pb.tareaId ? 1 : 0;
}
