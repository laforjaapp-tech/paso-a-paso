// ESTRATEGA · punto de entrada: exporta todo el motor (sin IA, sin red, sin dependencias).
export * from './util.mjs';
export * from './tipos.mjs';
export * from './contexto.mjs';
export * as analista from './analista.mjs';
export * as priorizador from './priorizador.mjs';
export * as planificador from './planificador.mjs';
export * as dependencias from './dependencias.mjs';
export * as delegador from './delegador.mjs';
export * as guia from './guia.mjs';
export * as supervisor from './supervisor.mjs';
export * as riesgos from './riesgos.mjs';
export * as calidad from './calidad.mjs';
export * as optimizador from './optimizador.mjs';
export * as propuestas from './propuestas.mjs';
export * as interprete from './interprete.mjs';
export * from './estratega.mjs';
// Atajos de uso frecuente.
export { planificar } from './planificador.mjs';
export { interpretar, ORDENES_POSIBLES } from './interprete.mjs';
export { crearPropuesta } from './propuestas.mjs';
export { generarPasos, editarPlantilla, PLANTILLAS } from './guia.mjs';
export { revisar, informeSemana, recalcularIncumplida, calcularProgreso } from './supervisor.mjs';
export { proponerReparto, alternativasResponsable, sugerirResponsables } from './delegador.mjs';
export { evaluarRiesgos } from './riesgos.mjs';
export { puedeCompletar, proponerCompletar } from './calidad.mjs';
export { buscarReduccion } from './optimizador.mjs';
export { detectarCiclos, validarDependencia } from './dependencias.mjs';
