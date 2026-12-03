// ESTRATEGA · 1. Analista: completa lo que falta con reglas (categoría, duración, si conviene dividir, qué preguntar).
import { normalizar, duracionTexto } from './util.mjs';

/** Palabras clave y duración típica de cada categoría (minutos). */
export const CATEGORIAS = {
  documentos: { nombre: 'documentos', minutos: 60, palabras: ['documento', 'documentos', 'informe', 'reporte', 'carta', 'contrato', 'redactar', 'escribir', 'presentacion', 'propuesta', 'expediente', 'imprimir', 'firmar', 'formulario', 'oficio', 'cotizacion', 'archivar', 'escanear'] },
  evento: { nombre: 'evento', minutos: 240, palabras: ['evento', 'fiesta', 'cumpleanos', 'boda', 'reunion', 'celebracion', 'retiro', 'culto', 'conferencia', 'taller', 'campamento', 'graduacion', 'aniversario', 'actividad'] },
  compras: { nombre: 'compras', minutos: 60, palabras: ['comprar', 'compra', 'compras', 'supermercado', 'colmado', 'mercado', 'surtir', 'adquirir', 'ferreteria', 'farmacia', 'encargar'] },
  pago: { nombre: 'pago', minutos: 20, palabras: ['pagar', 'pago', 'factura', 'prestamo', 'cuota', 'renta', 'alquiler', 'deposito', 'transferencia', 'colegiatura', 'abonar', 'impuesto', 'luz', 'edenorte', 'edesur', 'edeeste'] },
  tramite: { nombre: 'trámite', minutos: 120, palabras: ['tramite', 'cedula', 'pasaporte', 'licencia', 'visa', 'dgii', 'registro', 'certificado', 'notario', 'legalizar', 'acta', 'solicitud', 'renovar', 'renovacion', 'cita', 'ayuntamiento', 'banco', 'inscripcion', 'inscribir', 'marbete', 'seguro'] },
  reparacion: { nombre: 'reparación', minutos: 120, palabras: ['reparar', 'arreglar', 'reparacion', 'arreglo', 'mecanico', 'plomero', 'electricista', 'gotera', 'tuberia', 'averia', 'danado', 'roto', 'mantenimiento', 'pintar', 'instalar', 'destapar'] },
  mudanza: { nombre: 'mudanza', minutos: 480, palabras: ['mudanza', 'mudar', 'mudarse', 'mudarnos', 'empacar', 'cajas', 'trasladar', 'desocupar', 'flete'] },
  limpieza: { nombre: 'limpieza', minutos: 60, palabras: ['limpiar', 'limpieza', 'lavar', 'barrer', 'trapear', 'recoger', 'fregar', 'basura', 'desyerbar', 'planchar'] },
  estudio: { nombre: 'estudio', minutos: 90, palabras: ['estudiar', 'estudio', 'examen', 'leer', 'repasar', 'curso', 'clase', 'investigar', 'practicar', 'aprender', 'tesis', 'asignacion', 'exposicion'] },
  generica: { nombre: 'general', minutos: 45, palabras: [] },
};

const PALABRAS_DIVIDIR = ['organizar', 'organiza', 'proyecto', 'evento', 'preparar', 'planificar', 'mudanza', 'construir', 'remodelar', 'montar'];

function coincide(token, palabra) {
  if (token === palabra) return true;
  if (palabra.length >= 6) return token.startsWith(palabra.slice(0, -2)) && token.length <= palabra.length + 3;
  return false;
}

// Índices precalculados (rápido con miles de tareas).
const EXACTAS = new Map();   // palabra → categorías
const RAICES = new Map();    // 3 letras → [raíz, largoMax, categoría, palabra] (comprar → compras, comprando)
const FRASES = [];           // [frase, categoría]
for (const [clave, cat] of Object.entries(CATEGORIAS)) {
  for (const p of cat.palabras) {
    if (p.includes(' ')) { FRASES.push([p, clave]); continue; }
    if (!EXACTAS.has(p)) EXACTAS.set(p, []);
    EXACTAS.get(p).push(clave);
    if (p.length >= 6) {
      const k = p.slice(0, 3);
      if (!RAICES.has(k)) RAICES.set(k, []);
      RAICES.get(k).push([p.slice(0, -2), p.length + 3, clave, p]);
    }
  }
}
const ORDEN_CATEGORIAS = Object.keys(CATEGORIAS);
const NOMBRE_A_CLAVE = new Map(ORDEN_CATEGORIAS.flatMap((c) => [[c, c], [normalizar(CATEGORIAS[c].nombre).replace(/\s+/g, ''), c]]));

/** Categoría por palabras clave. El primer verbo pesa más («comprar agua» = compras, no pago). */
const memoCategoria = new Map();
export function detectarCategoria(texto) {
  if (memoCategoria.has(texto)) return memoCategoria.get(texto);
  if (memoCategoria.size > 20000) memoCategoria.clear();
  const r = detectarSinMemoria(texto);
  memoCategoria.set(texto, r);
  return r;
}

function detectarSinMemoria(texto) {
  const norm = normalizar(texto);
  const tokens = norm.split(' ').filter(Boolean);
  const puntos = new Map();
  const sumar = (c, n) => puntos.set(c, (puntos.get(c) ?? 0) + n);
  for (const [frase, c] of FRASES) if (norm.includes(frase)) sumar(c, 2);
  tokens.forEach((tk, i) => {
    const peso = i === 0 ? 2 : 1;
    for (const c of EXACTAS.get(tk) ?? []) sumar(c, peso);
    for (const [raiz, max, c, palabra] of RAICES.get(tk.slice(0, 3)) ?? []) {
      if (tk !== palabra && tk.length <= max && tk.startsWith(raiz)) sumar(c, peso);
    }
  });
  let mejor = 'generica', mejorPuntos = 0;
  for (const c of ORDEN_CATEGORIAS) if ((puntos.get(c) ?? 0) > mejorPuntos) { mejor = c; mejorPuntos = puntos.get(c); }
  return mejor;
}

/** Categoría que usa el motor: la que puso la persona si es conocida; si no, por palabras clave. */
export function categoriaDe(tarea) {
  if (tarea.categoria) {
    const conocida = NOMBRE_A_CLAVE.get(normalizar(tarea.categoria).replace(/\s+/g, ''));
    if (conocida) return conocida;
  }
  return detectarCategoria(`${tarea.titulo ?? ''} ${tarea.descripcion ?? ''}`);
}

/**
 * Duración estimada: la de la persona; si no, la típica de la categoría ajustada por el historial propio.
 * @returns {{minutos:number, fuente:'usuario'|'historial'|'categoria', razon:string}}
 */
export function estimarDuracion(tarea, factores = {}, categoria = null) {
  if (Number(tarea.duracionEstimadaMin) > 0) {
    return { minutos: Math.round(Number(tarea.duracionEstimadaMin)), fuente: 'usuario', razon: 'duración indicada en la tarea' };
  }
  const cat = categoria ?? categoriaDe(tarea);
  const base = CATEGORIAS[cat].minutos;
  const f = factores[cat];
  if (f && f !== 1) {
    const minutos = Math.max(5, Math.round((base * f) / 5) * 5);
    return { minutos, fuente: 'historial', razon: `típico de ${CATEGORIAS[cat].nombre} (${duracionTexto(base)}) ajustado por su historial ×${f}` };
  }
  return { minutos: base, fuente: 'categoria', razon: `típico de ${CATEGORIAS[cat].nombre}` };
}

/** ¿Conviene dividirla? Más de 2 h o palabras de proyecto, y que todavía no tenga subtareas. */
export function convieneDividir(tarea, minutos, tieneHijos = false) {
  if (tieneHijos) return { conviene: false, razon: 'ya está dividida en subtareas' };
  const tokens = normalizar(tarea.titulo).split(' ');
  const palabra = PALABRAS_DIVIDIR.find((p) => tokens.some((tk) => coincide(tk, p)));
  if (minutos > 120) return { conviene: true, razon: `dura más de 2 horas (${duracionTexto(minutos)})` };
  if (palabra) return { conviene: true, razon: `es de tipo proyecto («${palabra}»)` };
  return { conviene: false, razon: '' };
}

/** Lo mínimo que falta preguntar. A lo simple no se le pregunta nada. */
export function datosFaltantes(tarea, { minutos = 45, hayGrupo = false } = {}) {
  const faltan = [];
  const importante = ['alta', 'urgente'].includes(tarea.prioridad) || tarea.esObligatoria || tarea.compromisoConfirmado;
  if (!tarea.fechaLimite && importante) faltan.push({ campo: 'fechaLimite', pregunta: '¿Para cuándo debe estar lista?' });
  if (hayGrupo && !(tarea.responsables ?? []).length && minutos > 30) faltan.push({ campo: 'responsables', pregunta: '¿Quién se encarga?' });
  if (tarea.requiereAprobacion && !(tarea.criteriosTerminado ?? []).length) faltan.push({ campo: 'criteriosTerminado', pregunta: '¿Cómo sabremos que quedó bien hecha?' });
  return faltan;
}

/** Análisis completo de una tarea. */
export function analizarTarea(tarea, { factores = {}, hayGrupo = false, tieneHijos = false } = {}) {
  const categoria = categoriaDe(tarea);
  const est = estimarDuracion(tarea, factores, categoria);
  let restante = est.minutos;
  if (Number(tarea.tiempoRealMin) > 0 && tarea.estado === 'en_progreso') restante = Math.max(10, est.minutos - Number(tarea.tiempoRealMin));
  const dividir = convieneDividir(tarea, est.minutos, tieneHijos);
  return {
    tareaId: tarea.id,
    categoria,
    duracionMin: est.minutos,
    restanteMin: restante,
    fuenteDuracion: est.fuente,
    razonDuracion: est.razon,
    esMadre: tieneHijos,
    convieneDividir: dividir.conviene,
    razonDividir: dividir.razon,
    faltan: datosFaltantes(tarea, { minutos: est.minutos, hayGrupo }),
  };
}
