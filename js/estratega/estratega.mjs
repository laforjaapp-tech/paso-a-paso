// ESTRATEGA · central: une los 10 módulos, detecta cuando se contradicen y lo explica con alternativas.
// Recomienda con justificación; todo cambio sale como Propuesta y lo aprueba una persona.
import {
  MIN_DIA, aMinutos, traeHora, inicioDia, esAbierta, vencimientoDe, fechaTexto, horaTexto, duracionTexto, comillas,
  mayuscula, fechaISO, listaTexto,
} from './util.mjs';
import { crearContexto, asegurarContexto } from './contexto.mjs';
import { CATEGORIAS } from './analista.mjs';
import { explicarPuntuacion } from './priorizador.mjs';
import { queAdelantar } from './dependencias.mjs';
import { planificar } from './planificador.mjs';
import { cargas as calcularCargas, proponerReparto, sugerirResponsables } from './delegador.mjs';
import { generarPasos } from './guia.mjs';
import { revisar, informeSemana, calcularProgreso, causaProbable } from './supervisor.mjs';
import { evaluarRiesgos } from './riesgos.mjs';
import { revisarCompletadas } from './calidad.mjs';
import { buscarReduccion, caminoCritico } from './optimizador.mjs';
import { crearPropuesta, aplicarPropuesta } from './propuestas.mjs';
import { interpretar, ORDENES_POSIBLES } from './interprete.mjs';

const primeraMinuscula = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);

/** ¿Le toca a esta persona? Suya, o sin responsable si trabaja sola o si ella la creó. */
function esParaPersona(ctx, t, personaId) {
  if (!personaId) return true;
  if (t.responsables.includes(personaId)) return true;
  return !t.responsables.length && (ctx.personas.length <= 1 || t.creadaPor === personaId);
}

function porqueCorto(ctx, id) {
  const p = ctx.prioridades.get(id);
  return `${p.nivel} (${p.puntuacion}/100): ${primeraMinuscula(p.resumen) || 'sin apuro especial'}.`;
}

/**
 * «¿Qué hago ahora?»: UNA tarea con su porqué en una línea, y las siguientes.
 * @param {*} estado
 * @param {string|Date} ahora
 * @param {{personaId?:string, minutosDisponibles?:number}} [op]
 */
export function queHagoAhora(estado, ahora, op = {}) {
  const ctx = asegurarContexto(estado, ahora);
  const personaId = op.personaId ?? ctx.usuarioId ?? (ctx.personas.length === 1 ? ctx.personas[0].id : null);
  const mias = ctx.tareas.filter((t) => esAbierta(t) && esParaPersona(ctx, t, personaId));
  const avisos = [];

  // 1. Si un compromiso de hora fija está empezando (o en curso), eso es lo que toca.
  let proximaFija = null;
  for (const t of mias) {
    if (!t.inicioFijo) continue;
    const ini = aMinutos(t.inicioFijo), fin = ini + ctx.duracion(t.id);
    if (ini <= ctx.ahoraMin + 15 && fin > ctx.ahoraMin) {
      return {
        tarea: { tareaId: t.id, titulo: t.titulo, nivel: 'CRÍTICA', puntuacion: ctx.prioridades.get(t.id).puntuacion, minutos: fin - Math.max(ini, ctx.ahoraMin), horaFija: true },
        porque: `Tiene hora fija: ${ini > ctx.ahoraMin ? 'empieza' : 'empezó'} a las ${horaTexto(ini)} y es un compromiso que no se mueve.`,
        siguientes: [], avisos, pasos: generarPasos(t, { minutos: ctx.duracion(t.id) }).pasos.slice(0, 3),
      };
    }
    if (ini > ctx.ahoraMin && ini < inicioDia(ctx.ahoraMin) + MIN_DIA && (!proximaFija || ini < proximaFija.ini)) proximaFija = { t, ini };
  }

  // 2. Candidatas: lo que se puede hacer ya, en orden de prioridad.
  const noAntesOk = (t) => (aMinutos(t.noAntesDe) ?? -Infinity) <= ctx.ahoraMin;
  const candidatas = ctx.orden.map((id) => ctx.porId.get(id)).filter((t) => esParaPersona(ctx, t, personaId) && !t.inicioFijo
    && !ctx.analisis.get(t.id).esMadre && !ctx.dep.bloqueo.get(t.id)?.bloqueada && noAntesOk(t));

  // Avisos: lo importante que está bloqueado (contradicción priorizador ↔ dependencias).
  for (const id of ctx.orden.slice(0, 50)) {
    const t = ctx.porId.get(id);
    const b = ctx.dep.bloqueo.get(id);
    const p = ctx.prioridades.get(id);
    if (!b?.bloqueada || !esParaPersona(ctx, t, personaId) || !['CRÍTICA', 'ALTA'].includes(p.nivel)) continue;
    const adelantar = queAdelantar(id, ctx.dep, ctx.porId);
    avisos.push(`${mayuscula(comillas(t))} es ${p.nivel} pero está bloqueada (${primeraMinuscula(b.razon)})${adelantar.length ? `; lo que destraba es ${listaTexto(adelantar.map(comillas))}` : ''}.`);
    if (avisos.length >= 3) break;
  }

  if (!candidatas.length) {
    return { tarea: null, porque: mias.length ? 'Todo lo pendiente está bloqueado o programado para más adelante.' : 'No tiene tareas pendientes. ¡Buen trabajo!', siguientes: [], avisos, pasos: [] };
  }

  // 3. Si hay poco tiempo (lo dijo la persona, o viene un compromiso fijo), la primera que quepa.
  const limites = [];
  if (Number(op.minutosDisponibles) > 0) limites.push({ min: Number(op.minutosDisponibles), texto: `en los ${duracionTexto(op.minutosDisponibles)} que tiene` });
  if (proximaFija) limites.push({ min: proximaFija.ini - ctx.ahoraMin, texto: `antes de ${comillas(proximaFija.t)} a las ${horaTexto(proximaFija.ini)}` });
  const limite = limites.sort((a, b) => a.min - b.min)[0];
  let elegida = candidatas[0];
  let nota = '';
  if (limite && ctx.duracion(elegida.id) > limite.min) {
    const cabe = candidatas.find((t) => ctx.duracion(t.id) <= limite.min);
    if (cabe) { nota = ` Cabe ${limite.texto}; ${comillas(elegida)} es más larga y va después.`; elegida = cabe; }
    else nota = ` No cabe completa ${limite.texto}: avance lo que pueda.`;
  } else if (limite) nota = ` Cabe ${limite.texto}${limite.texto.endsWith('.') ? '' : '.'}`;

  const p = ctx.prioridades.get(elegida.id);
  const siguientes = candidatas.filter((t) => t !== elegida).slice(0, 3).map((t) => ({
    tareaId: t.id, titulo: t.titulo, nivel: ctx.prioridades.get(t.id).nivel, minutos: ctx.duracion(t.id), porque: porqueCorto(ctx, t.id),
  }));
  return {
    tarea: { tareaId: elegida.id, titulo: elegida.titulo, nivel: p.nivel, puntuacion: p.puntuacion, minutos: ctx.duracion(elegida.id) },
    porque: porqueCorto(ctx, elegida.id) + nota,
    siguientes,
    avisos,
    pasos: generarPasos(elegida, { minutos: ctx.duracion(elegida.id) }).pasos.slice(0, 3),
  };
}

// ───────────────────────── organizar (8 métodos + automático) ─────────────────────────

export const METODOS = {
  prioridad: 'Por prioridad: mezcla urgencia, importancia, consecuencias y lo que desbloquea.',
  fecha_limite: 'Por fecha límite: primero lo vencido y lo que vence antes.',
  disponibilidad: 'Por disponibilidad: según los huecos libres de cada día.',
  impacto: 'Por impacto: primero lo que destraba a otros o tiene consecuencias graves.',
  naturaleza: 'Por naturaleza: agrupadas por tipo (compras, pagos, trámites…), para hacerlas juntas.',
  estrategico: 'Estratégico: primero lo que acerca a los objetivos, aunque no corra prisa.',
  responsable: 'Por responsable: lo de cada persona junto.',
  proyecto: 'Por proyecto: cada proyecto con sus tareas.',
};
const ALIAS_METODO = { fecha: 'fecha_limite', fechalimite: 'fecha_limite', 'fecha limite': 'fecha_limite', estrategica: 'estrategico', categoria: 'naturaleza', tipo: 'naturaleza', persona: 'responsable', auto: 'automatico' };

function elegirMetodo(ctx, filas, personaId) {
  const n = filas.length || 1;
  const urgentes = filas.filter((f) => f.p.dias != null && f.p.dias <= 0).length;
  const bloqueadas = filas.filter((f) => ctx.dep.bloqueo.get(f.t.id)?.bloqueada).length;
  const responsables = new Set(filas.flatMap((f) => f.t.responsables));
  const conObjetivo = filas.filter((f) => f.t.objetivoId).length;
  const prontas = filas.filter((f) => f.p.dias != null && f.p.dias <= 3).length;
  const proyectos = new Set(filas.map((f) => ctx.raizDe(f.t.id)).filter((r) => ctx.hijos.has(r)));
  if (urgentes / n >= 0.3) return ['fecha_limite', `${urgentes} de ${filas.length} tareas vencen hoy o ya vencieron: primero hay que apagar esos fuegos.`];
  if (bloqueadas / n >= 0.25) return ['impacto', `${bloqueadas} de ${filas.length} tareas esperan por otras: conviene empezar por las que destraban.`];
  if (!personaId && responsables.size >= 3) return ['responsable', `El trabajo está repartido entre ${responsables.size} personas: así cada quien ve lo suyo.`];
  if (conObjetivo / n >= 0.3 && prontas / n < 0.2) return ['estrategico', 'Hay poco apuro y varias tareas ligadas a objetivos: es buen momento para avanzar en lo importante.'];
  if (proyectos.size >= 3) return ['proyecto', `Hay ${proyectos.size} proyectos abiertos: verlos por separado ayuda a no perder el hilo.`];
  return ['prioridad', 'No hay una situación especial: lo mejor es el orden normal por prioridad.'];
}

/**
 * Organiza las tareas abiertas con uno de los 8 métodos, o 'automatico' (elige y explica por qué).
 * @param {*} estado
 * @param {{metodo?:string, ahora:any, personaId?:string}} op
 */
export function organizar(estado, op = {}) {
  const ctx = asegurarContexto(estado, op.ahora);
  let metodo = String(op.metodo ?? 'automatico').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  metodo = ALIAS_METODO[metodo] ?? metodo.replace(/\s+/g, '_');
  if (metodo !== 'automatico' && !METODOS[metodo]) throw new Error(`Método desconocido: ${op.metodo}. Use uno de: ${Object.keys(METODOS).join(', ')} o automatico.`);
  const personaId = op.personaId ?? null;
  const filas = ctx.orden.map((id) => ({ t: ctx.porId.get(id), p: ctx.prioridades.get(id) }))
    .filter((f) => !ctx.analisis.get(f.t.id).esMadre && esParaPersona(ctx, f.t, personaId));
  let porque = '';
  if (metodo === 'automatico') [metodo, porque] = elegirMetodo(ctx, filas, personaId);

  const grupos = new Map();
  const meter = (nombre, f) => { if (!grupos.has(nombre)) grupos.set(nombre, []); grupos.get(nombre).push(f); };
  const fila = (f, extra = {}) => ({ tareaId: f.t.id, titulo: f.t.titulo, nivel: f.p.nivel, puntuacion: f.p.puntuacion, minutos: ctx.duracion(f.t.id), fechaLimite: f.t.fechaLimite ?? null, responsables: f.t.responsables, ...extra });
  let ordenGrupos = null;

  switch (metodo) {
    case 'prioridad':
      ordenGrupos = ['CRÍTICA', 'ALTA', 'ESTRATÉGICA', 'MEDIA', 'BAJA'];
      for (const f of filas) meter(f.p.nivel, f);
      break;
    case 'fecha_limite': {
      ordenGrupos = ['Vencidas', 'Hoy', 'Mañana', 'Esta semana', 'Más adelante', 'Sin fecha'];
      const conFecha = [...filas].sort((a, b) => (a.p.vencimiento ?? Infinity) - (b.p.vencimiento ?? Infinity));
      for (const f of conFecha) {
        const d = f.p.dias, venc = f.p.vencimiento;
        meter(venc == null ? 'Sin fecha' : venc <= ctx.ahoraMin ? 'Vencidas' : d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : d <= 7 ? 'Esta semana' : 'Más adelante', f);
      }
      break;
    }
    case 'disponibilidad': {
      const plan = planificar(ctx, { personaId: personaId ?? undefined, dias: 7 });
      const primerDia = new Map();
      for (const x of plan.items) if (x.tareaId && !primerDia.has(x.tareaId)) primerDia.set(x.tareaId, aMinutos(x.inicio));
      const dias = [...new Set([...primerDia.values()].map(inicioDia))].sort((a, b) => a - b);
      ordenGrupos = [...dias.map((d) => mayuscula(fechaTexto(d))), 'No caben esta semana', 'Bloqueadas', 'Sin responsable'];
      const noCaben = new Set(plan.noCaben.map((x) => x.tareaId)), bloq = new Set(plan.bloqueadas.map((x) => x.tareaId));
      const ordenadas = [...filas].sort((a, b) => (primerDia.get(a.t.id) ?? Infinity) - (primerDia.get(b.t.id) ?? Infinity));
      for (const f of ordenadas) {
        const ini = primerDia.get(f.t.id);
        if (ini != null) meter(mayuscula(fechaTexto(ini)), { ...f, extra: { inicio: horaTexto(ini) } });
        else meter(noCaben.has(f.t.id) ? 'No caben esta semana' : bloq.has(f.t.id) ? 'Bloqueadas' : 'Sin responsable', f);
      }
      break;
    }
    case 'impacto': {
      ordenGrupos = ['Alto impacto', 'Impacto medio', 'Impacto bajo'];
      const memoImpacto = new Map();
      const impacto = (f) => {
        if (!memoImpacto.has(f.t.id)) memoImpacto.set(f.t.id, f.p.razones.filter((r) => ['desbloquea', 'consecuencia', 'importancia'].includes(r.factor)).reduce((s, r) => s + r.puntos, 0));
        return memoImpacto.get(f.t.id);
      };
      for (const f of [...filas].sort((a, b) => impacto(b) - impacto(a) || b.p.puntuacion - a.p.puntuacion)) {
        const i = impacto(f);
        meter(i >= 25 ? 'Alto impacto' : i >= 12 ? 'Impacto medio' : 'Impacto bajo', { ...f, extra: { impacto: i } });
      }
      break;
    }
    case 'naturaleza':
      for (const f of filas) meter(mayuscula(CATEGORIAS[ctx.analisis.get(f.t.id).categoria].nombre), f);
      break;
    case 'estrategico': {
      const conObj = filas.filter((f) => f.t.objetivoId);
      for (const f of [...conObj].sort((a, b) => (a.p.nivel === 'ESTRATÉGICA' ? 0 : 1) - (b.p.nivel === 'ESTRATÉGICA' ? 0 : 1))) meter(`Objetivo ${f.t.objetivoId}`, f);
      for (const f of filas.filter((x) => !x.t.objetivoId && x.p.nivel === 'ESTRATÉGICA')) meter('Importantes sin objetivo', f);
      for (const f of filas.filter((x) => !x.t.objetivoId && x.p.nivel !== 'ESTRATÉGICA')) meter('Resto', f);
      break;
    }
    case 'responsable':
      for (const f of filas) {
        if (!f.t.responsables.length) meter('Sin responsable', f);
        else for (const r of f.t.responsables) meter(ctx.nombreDe(r), f);
      }
      ordenGrupos = [...grupos.keys()].filter((k) => k !== 'Sin responsable').sort().concat('Sin responsable');
      break;
    case 'proyecto':
      for (const f of filas) {
        const raiz = ctx.raizDe(f.t.id);
        meter(raiz !== f.t.id ? ctx.porId.get(raiz).titulo : f.t.proyectoId ? `Proyecto ${f.t.proyectoId}` : 'Tareas sueltas', f);
      }
      ordenGrupos = [...grupos.keys()].filter((k) => k !== 'Tareas sueltas').sort().concat('Tareas sueltas');
      break;
    default: break;
  }
  const nombres = (ordenGrupos ?? [...grupos.keys()]).filter((k) => grupos.has(k));
  const lista = nombres.map((nombre) => ({ nombre, tareas: grupos.get(nombre).map((f) => fila(f, f.extra)) }));
  return {
    metodo,
    explicacion: porque ? `Elegí organizar ${primeraMinuscula(METODOS[metodo].split(':')[0])} porque ${primeraMinuscula(porque)}` : METODOS[metodo],
    grupos: lista,
    orden: lista.flatMap((g) => g.tareas.map((x) => x.tareaId)).filter((id, i, a) => a.indexOf(id) === i),
  };
}

// ───────────────────────── planes ─────────────────────────

export const planSemana = (estado, op = {}) => planificar(estado, { ...op, dias: 7 });
export const planHoy = (estado, op = {}) => planificar(estado, { ...op, dias: 1 });
export const planConTiempo = (estado, op = {}) => planificar(estado, { ...op, minutosDisponibles: op.minutos ?? op.minutosDisponibles });

/**
 * Plan para terminar a más tardar en una fecha. Incluye lo que vence hasta esa fecha (o todo el proyecto).
 * Si no cabe, explica cuánto falta y qué mover o delegar.
 */
export function planAntesDe(estado, { ahora, fecha, personaId = null, proyectoId = null } = {}) {
  const ctx = asegurarContexto(estado, ahora);
  const limite = aMinutos(fecha) + (traeHora(fecha) ? 0 : MIN_DIA);
  const quien = personaId ?? ctx.usuarioId ?? null;
  let ids = ctx.tareas.filter((t) => esAbierta(t) && (proyectoId ? ctx.enProyecto(t.id, proyectoId) : esParaPersona(ctx, t, quien) && (vencimientoDe(t) ?? Infinity) <= limite)).map((t) => t.id);
  if (!ids.length && !proyectoId) ids = ctx.tareas.filter((t) => esAbierta(t) && esParaPersona(ctx, t, quien)).map((t) => t.id);
  const plan = planificar(ctx, { personaId: proyectoId ? undefined : quien ?? undefined, hasta: fecha, tareasIds: ids });
  const cabe = !plan.noCaben.length && !plan.bloqueadas.length && !plan.items.some((x) => x.tarde);
  const faltaMin = plan.noCaben.reduce((s, x) => s + x.minutos, 0);
  const exceso = cabe ? null : detectarExceso(ctx, { personaId: quien, hasta: fecha, tareasIds: ids, plan });
  return {
    plan, cabe,
    explicacion: cabe
      ? `Sí da el tiempo: todo queda listo a más tardar el ${fechaTexto(limite - 1)}, con ${plan.margenPct} % de margen.`
      : `No da el tiempo para todo antes del ${fechaTexto(limite - 1)}: ${faltaMin ? `faltan ${duracionTexto(faltaMin)}` : 'hay tareas bloqueadas o que quedan tarde'}. ${exceso?.explicacion ?? ''}`.trim(),
    propuestas: exceso?.propuestas ?? [],
  };
}

/**
 * Más trabajo que tiempo: lo detecta y propone qué delegar (a quien tiene horas libres) o qué posponer
 * (lo de menor prioridad y nunca lo obligatorio).
 */
export function detectarExceso(estado, { ahora, personaId = null, dias = 7, hasta = null, tareasIds = null, plan = null } = {}) {
  const ctx = asegurarContexto(estado, ahora);
  const quien = personaId ?? ctx.usuarioId ?? (ctx.personas.length === 1 ? ctx.personas[0].id : null);
  const p = plan ?? planificar(ctx, { personaId: quien ?? undefined, dias, hasta: hasta ?? undefined, tareasIds: tareasIds ?? undefined });
  const deQuien = (x) => !quien || x.personaId === quien;
  const tardes = [...new Set(p.items.filter((x) => x.tarde && deQuien(x)).map((x) => x.tareaId))];
  const faltan = [...p.noCaben.filter(deQuien).map((x) => ({ tareaId: x.tareaId, minutos: x.minutos })), ...tardes.map((id) => ({ tareaId: id, minutos: ctx.duracion(id) }))];
  const filas = p.porPersona.filter(deQuien);
  const planificado = filas.reduce((s, x) => s + x.planificadoMin, 0);
  const capacidad = filas.reduce((s, x) => s + x.capacidadMin, 0);
  const faltanMin = faltan.reduce((s, x) => s + x.minutos, 0);
  if (!faltan.length) return { hayExceso: false, necesarioMin: planificado, disponibleMin: capacidad, faltanMin: 0, propuestas: [], explicacion: 'El trabajo cabe en el tiempo disponible.' };

  const cargasMap = calcularCargas(ctx, { dias });
  const libres = new Map([...cargasMap].map(([id, c]) => [id, c.libresMin]));
  const propuestas = [];
  let porLiberar = 0;
  for (const f of faltan) {
    const t = ctx.porId.get(f.tareaId);
    const sug = sugerirResponsables(ctx, t.id, { cargasMap, excluir: quien ? [quien] : t.responsables });
    const otro = sug.candidatos.find((c) => libres.get(c.personaId) >= f.minutos);
    if (otro) {
      libres.set(otro.personaId, libres.get(otro.personaId) - f.minutos);
      propuestas.push(crearPropuesta(ctx, {
        tipo: 'reasignar', titulo: `Delegar ${comillas(t)} a ${otro.nombre}`,
        cambios: [{ tareaId: t.id, campo: 'responsables', antes: t.responsables, despues: [otro.personaId] }],
        razones: [`no cabe en la agenda de ${ctx.nombreDe(quien ?? t.responsables[0])}`, ...otro.razones],
      }));
    } else porLiberar += f.minutos;
  }
  // Lo que no se pudo delegar: liberar espacio posponiendo lo menos prioritario que NO es obligatorio.
  if (porLiberar > 0) {
    const enPlan = [...new Set(p.items.filter((x) => x.tipo === 'trabajo' && deQuien(x)).map((x) => x.tareaId))]
      .map((id) => ctx.porId.get(id))
      .filter((t) => !ctx.prioridades.get(t.id).obligatoria && !faltan.some((f) => f.tareaId === t.id))
      .sort((a, b) => ctx.posicion.get(b.id) - ctx.posicion.get(a.id));
    const proximaSemana = fechaISO(inicioDia(ctx.ahoraMin) + 7 * MIN_DIA);
    for (const t of enPlan) {
      if (porLiberar <= 0) break;
      const cambios = [{ tareaId: t.id, campo: 'noAntesDe', antes: t.noAntesDe ?? null, despues: proximaSemana }];
      const venc = vencimientoDe(t);
      if (venc != null && venc < aMinutos(proximaSemana) + MIN_DIA) cambios.push({ tareaId: t.id, campo: 'fechaLimite', antes: t.fechaLimite, despues: fechaISO(aMinutos(t.fechaLimite) + 7 * MIN_DIA) });
      propuestas.push(crearPropuesta(ctx, {
        tipo: 'posponer', titulo: `Pasar ${comillas(t)} a la próxima semana`,
        cambios, razones: [`es de las de menor prioridad (${ctx.prioridades.get(t.id).nivel}, ${ctx.prioridades.get(t.id).puntuacion}/100) y no es obligatoria`, `libera ${duracionTexto(ctx.duracion(t.id))}`],
      }));
      porLiberar -= ctx.duracion(t.id);
    }
  }
  return {
    hayExceso: true,
    necesarioMin: planificado + faltanMin,
    disponibleMin: capacidad,
    faltanMin,
    tareasQueNoCaben: faltan.map((f) => f.tareaId),
    propuestas,
    explicacion: `Hay más trabajo que tiempo: ${duracionTexto(planificado + faltanMin)} de trabajo para ${duracionTexto(capacidad)} disponibles (ya con el margen de imprevistos); faltan ${duracionTexto(faltanMin)}. Propongo ${propuestas.filter((x) => x.tipo === 'reasignar').length} para delegar y ${propuestas.filter((x) => x.tipo === 'posponer').length} para posponer; lo obligatorio no se toca.`,
  };
}

// ───────────────────────── cambios de orden y propuestas ─────────────────────────

/** Compara el orden antes y después de un cambio y lo explica. */
export function explicarReorden(estadoAntes, estadoDespues, { ahora, personaId = null, cuantas = 5, foco = null } = {}) {
  const a = asegurarContexto(estadoAntes, ahora), b = asegurarContexto(estadoDespues, ahora);
  const filtro = (ctx) => ctx.orden.filter((id) => esParaPersona(ctx, ctx.porId.get(id), personaId) && !ctx.analisis.get(id).esMadre);
  const oa = filtro(a), ob = filtro(b);
  const pos = new Map(oa.map((id, i) => [id, i]));
  const cambios = [];
  ob.slice(0, cuantas).forEach((id, i) => {
    const t = b.porId.get(id);
    if (!pos.has(id)) cambios.push({ tareaId: id, antes: null, despues: i + 1, texto: `${mayuscula(comillas(t))} entra en el lugar ${i + 1} porque ${primeraMinuscula(b.prioridades.get(id).resumen)}.` });
    else if (pos.get(id) !== i) {
      const sube = pos.get(id) > i;
      cambios.push({ tareaId: id, antes: pos.get(id) + 1, despues: i + 1, texto: `${mayuscula(comillas(t))} ${sube ? 'sube' : 'baja'} del lugar ${pos.get(id) + 1} al ${i + 1}${sube ? ` (${primeraMinuscula(b.prioridades.get(id).resumen)})` : ' porque entró algo más urgente'}.` });
    }
  });
  const iFoco = foco != null ? ob.indexOf(String(foco)) : -1;
  if (iFoco >= cuantas && pos.has(String(foco)) && pos.get(String(foco)) !== iFoco) {
    const antes = pos.get(String(foco)) + 1, ahoraPos = iFoco + 1;
    cambios.unshift({ tareaId: String(foco), antes, despues: ahoraPos, texto: `${mayuscula(comillas(b.porId.get(String(foco))))} ${antes > ahoraPos ? 'sube' : 'baja'} del lugar ${antes} al ${ahoraPos}; todavía hay ${iFoco} cosa${iFoco === 1 ? '' : 's'} con más peso (fechas, obligaciones o consecuencias).` });
  }
  return { ordenAntes: oa.slice(0, cuantas), ordenDespues: ob.slice(0, cuantas), cambios, texto: cambios.length ? cambios.map((c) => c.texto).join(' ') : 'El orden no cambió.' };
}

/** «Esto es más urgente»: propuesta de subir la prioridad, con vista previa de cómo cambia el orden. */
export function marcarMasUrgente(estado, tareaId, { ahora, personaId = null } = {}) {
  const ctx = asegurarContexto(estado, ahora);
  const t = ctx.porId.get(String(tareaId));
  const cambios = [{ tareaId: t.id, campo: 'prioridad', antes: t.prioridad, despues: 'urgente' }];
  if (Number(t.importancia) > 0 && Number(t.importancia) < 5) cambios.push({ tareaId: t.id, campo: 'importancia', antes: t.importancia, despues: 5 });
  const propuesta = crearPropuesta(ctx, { tipo: 'prioridad', titulo: `Marcar ${comillas(t)} como urgente`, cambios, razones: ['la persona indicó que es más urgente'] });
  const despues = aplicarPropuesta(ctx.estado, { ...propuesta, requiereAutorizacion: false }).estado;
  return { propuesta, vistaPrevia: explicarReorden(ctx.estado, despues, { ahora: ctx.ahoraMin, personaId, foco: t.id }) };
}

/** «Divide este proyecto»: subtareas desde la guía. El primer paso va antes; los demás pueden ir en paralelo. */
export function dividirTarea(estado, tareaId, { ahora } = {}) {
  const ctx = asegurarContexto(estado, ahora);
  const t = ctx.porId.get(String(tareaId));
  if (ctx.hijos.has(t.id)) {
    return { propuesta: null, mensaje: `${mayuscula(comillas(t))} ya está dividida: ${calcularProgreso(ctx, t.id).texto}.` };
  }
  const guia = generarPasos(t, { minutos: ctx.analisis.get(t.id).duracionMin });
  const primero = `${t.id}-p1`;
  const cambios = guia.pasos.map((p) => ({
    tareaId: `${t.id}-p${p.n}`, accion: 'crear',
    tarea: {
      id: `${t.id}-p${p.n}`, titulo: p.texto, tareaPadreId: t.id, duracionEstimadaMin: p.minutos, estado: 'pendiente',
      prioridad: t.prioridad, responsables: t.responsables, fechaLimite: t.fechaLimite ?? null, categoria: guia.categoria,
      dependeDe: p.n === 1 ? [] : [primero], ...(t.creadaPor ? { creadaPor: t.creadaPor } : {}),
    },
  }));
  return {
    propuesta: crearPropuesta(ctx, {
      tipo: 'dividir', titulo: `Dividir ${comillas(t)} en ${cambios.length} subtareas`, cambios,
      razones: [ctx.analisis.get(t.id).razonDividir ? `conviene porque ${ctx.analisis.get(t.id).razonDividir}` : 'lo pidió la persona',
        `plantilla de ${CATEGORIAS[guia.categoria].nombre}; se puede editar`, 'el primer paso va antes; los demás se pueden repartir en paralelo',
        'la tarea madre no se completa sola: mostrará el porcentaje de avance'],
    }),
    guia,
  };
}

/** «Reparte estas tareas entre el grupo». */
export const repartir = (estado, op = {}) => proponerReparto(estado, op);

/** «¿Qué está trancando este proyecto?» */
export function queEstaTrancando(estado, { ahora, proyectoId = null } = {}) {
  const ctx = asegurarContexto(estado, ahora);
  const dentro = ctx.tareas.filter((t) => esAbierta(t) && (!proyectoId || ctx.enProyecto(t.id, proyectoId)));
  const cargasMap = calcularCargas(ctx);
  const trabas = [];
  for (const t of dentro) {
    const b = ctx.dep.bloqueo.get(t.id);
    const venc = vencimientoDe(t);
    if (b?.bloqueada) {
      const adelantar = queAdelantar(t.id, ctx.dep, ctx.porId);
      trabas.push({ tareaId: t.id, titulo: t.titulo, tipo: b.tipo, razon: b.razon, adelantar,
        texto: `${mayuscula(comillas(t))}: ${primeraMinuscula(b.razon)}.${adelantar.length ? ` Lo que se puede hacer ya para destrabarla: ${listaTexto(adelantar.map((x) => `${comillas(x)}${x.responsables.length ? ` (${ctx.nombreDe(x.responsables[0])})` : ''}`))}.` : ''}` });
    } else if (venc != null && venc <= ctx.ahoraMin && (ctx.dep.dependientes.get(t.id) ?? []).some((d) => esAbierta(ctx.porId.get(d)))) {
      const causa = causaProbable(ctx, t, cargasMap);
      trabas.push({ tareaId: t.id, titulo: t.titulo, tipo: 'atraso', razon: causa.texto, adelantar: [],
        texto: `${mayuscula(comillas(t))} está atrasada y otras esperan por ella. Causa probable: ${causa.texto}. Sugerencia: ${causa.solucion}.` });
    }
  }
  const cc = caminoCritico(ctx, dentro.filter((t) => !ctx.analisis.get(t.id).esMadre).map((t) => t.id), { minTareas: 2 });
  const progreso = proyectoId && ctx.porId.has(proyectoId) ? calcularProgreso(ctx, proyectoId) : null;
  return {
    trabas, caminoCritico: cc, progreso,
    texto: trabas.length
      ? `${trabas.length} traba(s): ${trabas.map((x) => x.texto).join(' ')}`
      : `Nada está trancado${progreso ? ` (${primeraMinuscula(progreso.texto)})` : ''}. ${cc.tareasIds.length > 1 ? `Lo que marca el tiempo es la cadena ${cc.tareasIds.map((id) => comillas(ctx.porId.get(id))).join(' → ')}.` : ''}`.trim(),
  };
}

// ───────────────────────── contradicciones entre módulos ─────────────────────────

/**
 * Detecta cuando dos módulos dicen cosas opuestas y lo explica con alternativas (algunas ya como propuesta).
 * @returns {{tipo:string, modulos:string[], tareaId:string, explicacion:string, alternativas:{texto:string, propuesta?:object}[]}[]}
 */
export function detectarContradicciones(estado, { ahora, personaId = null, plan = undefined } = {}) {
  const ctx = asegurarContexto(estado, ahora);
  const res = [];

  // 1. Priorizador dice «primero», dependencias dice «bloqueada».
  for (const id of ctx.orden) {
    const p = ctx.prioridades.get(id), b = ctx.dep.bloqueo.get(id), t = ctx.porId.get(id);
    if (!b?.bloqueada || !['CRÍTICA', 'ALTA'].includes(p.nivel) || (personaId && !esParaPersona(ctx, t, personaId))) continue;
    const alternativas = [];
    const adelantar = queAdelantar(id, ctx.dep, ctx.porId);
    for (const a of adelantar.slice(0, 2)) {
      const ta = ctx.porId.get(a.tareaId);
      alternativas.push({ texto: `Adelantar ${comillas(ta)}${ta.responsables.length ? ` (a cargo de ${ctx.nombreDe(ta.responsables[0])})` : ''}: al terminarla, ${comillas(t)} queda libre.`,
        propuesta: crearPropuesta(ctx, { tipo: 'prioridad', titulo: `Subir la prioridad de ${comillas(ta)}`, cambios: [{ tareaId: ta.id, campo: 'prioridad', antes: ta.prioridad, despues: 'urgente' }], razones: [`destraba ${comillas(t)} (${p.nivel})`] }) });
    }
    if (b.tipo === 'dependencia' || b.tipo === 'ciclo') {
      const quitar = b.tipo === 'ciclo' ? t.dependeDe : b.por;
      alternativas.push({ texto: `Si la dependencia no es realmente necesaria, quitarla para que ${comillas(t)} pueda empezar ya.`,
        propuesta: crearPropuesta(ctx, { tipo: 'quitar_dependencia', titulo: `Quitar dependencia de ${comillas(t)}`, cambios: [{ tareaId: t.id, campo: 'dependeDe', antes: t.dependeDe, despues: t.dependeDe.filter((d) => !quitar.includes(d)) }], razones: ['solo si se puede empezar sin lo anterior'] }) });
    }
    const otra = ctx.orden.find((x) => x !== id && !ctx.dep.bloqueo.get(x)?.bloqueada && !ctx.analisis.get(x).esMadre && esParaPersona(ctx, ctx.porId.get(x), personaId ?? (t.responsables[0] ?? null)));
    if (otra) alternativas.push({ texto: `Mientras tanto, avanzar con ${comillas(ctx.porId.get(otra))}, que es lo siguiente que sí se puede hacer.` });
    res.push({ tipo: 'prioridad_vs_bloqueo', modulos: ['priorizador', 'dependencias'], tareaId: id,
      explicacion: `El priorizador pone ${comillas(t)} como ${p.nivel} (${p.puntuacion}/100), pero dependencias dice que no se puede empezar: ${primeraMinuscula(b.razon)}.`, alternativas });
    if (res.length >= 20) break;
  }

  // 2. Lo obligatorio no cabe a tiempo según el planificador.
  const elPlan = plan === undefined ? planificar(ctx, { personaId: personaId ?? undefined, dias: 7 }) : plan;
  if (elPlan) {
    const problemas = [...elPlan.noCaben.map((x) => x.tareaId), ...elPlan.items.filter((x) => x.tarde).map((x) => x.tareaId)];
    const excesos = new Map();
    let cuenta = 0;
    for (const id of [...new Set(problemas)]) {
      const p = ctx.prioridades.get(id), t = ctx.porId.get(id);
      if (!p?.obligatoria || cuenta++ >= 20) continue;
      const alternativas = [];
      const sug = sugerirResponsables(ctx, id, { excluir: t.responsables }).candidatos.find((c) => c.alcanza);
      if (sug) alternativas.push({ texto: `Pasársela a ${sug.nombre}, que tiene horas libres.`, propuesta: crearPropuesta(ctx, { tipo: 'reasignar', titulo: `Pasar ${comillas(t)} a ${sug.nombre}`, cambios: [{ tareaId: id, campo: 'responsables', antes: t.responsables, despues: [sug.personaId] }], razones: sug.razones }) });
      const quien = personaId ?? t.responsables[0] ?? null;
      if (!excesos.has(quien)) excesos.set(quien, detectarExceso(ctx, { personaId: quien, plan: elPlan }));
      const exceso = excesos.get(quien);
      const posponer = exceso.propuestas.filter((x) => x.tipo === 'posponer').slice(0, 2);
      for (const pr of posponer) alternativas.push({ texto: `${pr.titulo} para hacerle espacio.`, propuesta: pr });
      alternativas.push({ texto: 'Dividirla y hacer primero la parte que exige la fecha.' });
      res.push({ tipo: 'obligatoria_sin_espacio', modulos: ['priorizador', 'planificador'], tareaId: id,
        explicacion: `El priorizador dice que ${comillas(t)} es obligatoria y va primero, pero el planificador no le encuentra espacio antes de su fecha.`, alternativas });
    }
    // 3. Importante sin urgencia que el plan deja sin tiempo en toda la semana.
    const enPlan = new Set(elPlan.items.map((x) => x.tareaId));
    const estrategicas = ctx.orden.filter((id) => ctx.prioridades.get(id).nivel === 'ESTRATÉGICA' && !enPlan.has(id) && !ctx.dep.bloqueo.get(id)?.bloqueada
      && !ctx.analisis.get(id).esMadre && (!personaId || esParaPersona(ctx, ctx.porId.get(id), personaId)) && elPlan.noCaben.some((x) => x.tareaId === id));
    for (const id of estrategicas.slice(0, 3)) {
      const t = ctx.porId.get(id);
      res.push({ tipo: 'estrategica_sin_tiempo', modulos: ['priorizador', 'planificador'], tareaId: id,
        explicacion: `El priorizador marca ${comillas(t)} como ESTRATÉGICA (importante), pero el plan de la semana no le deja tiempo porque lo urgente lo ocupa todo.`,
        alternativas: [{ texto: 'Reservarle un bloque fijo a la semana (por ejemplo, 1 hora el sábado).' }, { texto: 'Posponer o delegar algo de prioridad BAJA para hacerle espacio.' }] });
    }
  }

  // 4. Supervisor la da por terminada, pero calidad dice que le falta algo.
  for (const c of revisarCompletadas(ctx)) {
    res.push({ tipo: 'completada_sin_calidad', modulos: ['supervisor', 'calidad'], tareaId: c.tareaId,
      explicacion: `${mayuscula(comillas(c))} está marcada como completada, pero ${listaTexto(c.faltas)}.`,
      alternativas: [{ texto: 'Pedir la evidencia o la aprobación que falta.' }, { texto: 'Reabrirla hasta que se cumpla.' }] });
  }
  return res;
}

// ───────────────────────── órdenes en palabras ─────────────────────────

/**
 * Interpreta una orden en español y la ejecuta. Nunca cambia nada: devuelve resultados y propuestas.
 * @param {*} estado
 * @param {string} texto
 * @param {{ahora:any, personaId?:string, tareaId?:string, proyectoId?:string, tareasIds?:string[], personasIds?:string[]}} op
 */
export function ejecutarOrden(estado, texto, op = {}) {
  const ctx = crearContexto(estado, op.ahora);
  const orden = interpretar(texto, { ahora: ctx.ahoraMin });
  const personaId = op.personaId ?? ctx.usuarioId ?? undefined;
  const pr = orden.parametros;
  const necesita = (que) => ({ orden, resultado: null, mensaje: `¿Sobre cuál ${que}? Seleccione una y vuelva a decirlo.` });
  let resultado;
  switch (orden.intencion) {
    case 'que_hago_ahora': resultado = queHagoAhora(ctx, null, { personaId, minutosDisponibles: pr.minutos }); break;
    case 'tiempo_disponible': resultado = { plan: planificar(ctx, { personaId, minutosDisponibles: pr.minutos }), ahora: queHagoAhora(ctx, null, { personaId, minutosDisponibles: pr.minutos }) }; break;
    case 'organizar_semana': resultado = { plan: planificar(ctx, { personaId, dias: 7 }), organizacion: organizar(ctx, { metodo: pr.metodo ?? 'automatico', personaId }) }; break;
    case 'plan_hoy': resultado = { plan: planificar(ctx, { personaId, dias: 1 }) }; break;
    case 'organizar': resultado = organizar(ctx, { metodo: pr.metodo, personaId }); break;
    case 'marcar_urgente': if (!op.tareaId) return necesita('tarea'); resultado = marcarMasUrgente(ctx, op.tareaId, { personaId }); break;
    case 'dividir': if (!(op.tareaId ?? op.proyectoId)) return necesita('tarea o proyecto'); resultado = dividirTarea(ctx, op.tareaId ?? op.proyectoId); break;
    case 'repartir': {
      const ids = op.tareasIds ?? (op.proyectoId ? ctx.tareas.filter((t) => esAbierta(t) && ctx.enProyecto(t.id, op.proyectoId) && !t.responsables.length).map((t) => t.id) : undefined);
      resultado = proponerReparto(ctx, { tareasIds: ids, personasIds: op.personasIds });
      break;
    }
    case 'atrasadas': resultado = { atrasadas: revisar(ctx, { personaId }).atrasadas }; break;
    case 'trancando': resultado = queEstaTrancando(ctx, { proyectoId: op.proyectoId ?? op.tareaId ?? null }); break;
    case 'plan_antes_de': {
      const fecha = pr.fecha ?? fechaISO(inicioDia(ctx.ahoraMin) + 7 * MIN_DIA);
      resultado = planAntesDe(ctx, { fecha, personaId, proyectoId: op.proyectoId ?? null });
      break;
    }
    case 'reducir_tiempo': resultado = buscarReduccion(ctx, { personaId, proyectoId: op.proyectoId ?? null, cargas: calcularCargas(ctx) }); break;
    case 'informe': resultado = informeSemana(ctx, { personaId }); break;
    default: return { orden, resultado: null, mensaje: orden.mensaje, opciones: ORDENES_POSIBLES };
  }
  return { orden, resultado };
}

/** Panorama completo (para la pantalla principal): qué hacer ahora, riesgos, contradicciones y revisión. */
export function panorama(estado, { ahora, personaId = null } = {}) {
  const ctx = crearContexto(estado, ahora);
  const plan = planificar(ctx, { personaId: personaId ?? ctx.usuarioId ?? undefined, dias: 7 });
  return {
    ahora: queHagoAhora(ctx, null, { personaId }),
    plan,
    riesgos: evaluarRiesgos(ctx, { plan }),
    contradicciones: detectarContradicciones(ctx, { personaId, plan }),
    revision: revisar(ctx, { personaId }),
  };
}

export { explicarPuntuacion, aplicarPropuesta };
