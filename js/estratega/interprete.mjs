// ESTRATEGA · Intérprete de órdenes en español, con reglas (sin IA): sinónimos, errores comunes,
// números en letras, días. Devuelve {intencion, parametros, confianza}; si no entiende, las órdenes posibles.
import { normalizar, aMinutos, inicioDia, diaSemana, fechaISO, MIN_DIA } from './util.mjs';

/** Órdenes que entiende (también sirven de botones cuando no entiende). */
export const ORDENES_POSIBLES = [
  { intencion: 'que_hago_ahora', ejemplo: '¿Qué hago ahora?' },
  { intencion: 'organizar_semana', ejemplo: 'Organiza mi semana' },
  { intencion: 'plan_hoy', ejemplo: 'Organiza mi día' },
  { intencion: 'tiempo_disponible', ejemplo: 'Tengo 3 horas' },
  { intencion: 'organizar', ejemplo: 'Organiza por fecha límite' },
  { intencion: 'marcar_urgente', ejemplo: 'Esto es más urgente' },
  { intencion: 'dividir', ejemplo: 'Divide este proyecto' },
  { intencion: 'repartir', ejemplo: 'Reparte estas tareas entre el grupo' },
  { intencion: 'atrasadas', ejemplo: '¿Qué tengo atrasado?' },
  { intencion: 'trancando', ejemplo: '¿Qué está trancando este proyecto?' },
  { intencion: 'plan_antes_de', ejemplo: 'Plan para terminar antes del viernes' },
  { intencion: 'reducir_tiempo', ejemplo: 'Busca cómo reducir el tiempo' },
  { intencion: 'informe', ejemplo: 'Informe de la semana' },
];

const NUMEROS = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiun: 21, veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90, cien: 100,
};
const DECENAS = new Set(['treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa']);
const DIAS = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };

// Errores de escritura comunes (abreviaturas de chat incluidas).
const ATAJOS = {
  q: 'que', k: 'que', ke: 'que', qe: 'que', xq: 'porque', pq: 'porque', xfa: 'por favor', pls: 'por favor',
  aora: 'ahora', ahorita: 'ahora', orita: 'ahora', horita: 'ahora', ahoita: 'ahora', oy: 'hoy', ase: 'hace', ago: 'hago',
  tngo: 'tengo', tego: 'tengo', hrs: 'horas', hr: 'hora', hs: 'horas', mins: 'minutos', min: 'minutos', smna: 'semana',
  sem: 'semana', tb: 'tambien', tmb: 'tambien', d: 'de', x: 'por', urge: 'urgente', urgentisimo: 'urgente',
  atrazado: 'atrasado', atrazada: 'atrasada', atrazadas: 'atrasadas', atrazados: 'atrasados', biernes: 'viernes',
  vienes: 'viernes', mierc: 'miercoles', sabdo: 'sabado', ls: 'las', pa: 'para', pal: 'para el',
};

// Palabras que el corrector puede «adivinar» cuando vienen mal escritas.
const VOCABULARIO = [
  'organiza', 'organizar', 'organizame', 'ordena', 'ordenar', 'planifica', 'planificar', 'acomoda', 'semana', 'hago', 'hacer',
  'primero', 'ahora', 'tengo', 'horas', 'hora', 'minutos', 'media', 'cuarto', 'urgente', 'importante', 'divide', 'dividir',
  'proyecto', 'reparte', 'repartir', 'distribuye', 'distribuir', 'delega', 'delegar', 'tareas', 'tarea', 'grupo', 'equipo',
  'entre', 'atrasado', 'atrasada', 'atrasadas', 'atrasados', 'vencido', 'vencidas', 'trancando', 'tranca', 'bloqueando',
  'frenando', 'atascado', 'terminar', 'acabar', 'antes', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado',
  'domingo', 'manana', 'busca', 'buscar', 'reducir', 'tiempo', 'informe', 'resumen', 'reporte', 'empiezo', 'comienzo',
  'prioridad', 'fecha', 'limite', 'disponibilidad', 'impacto', 'naturaleza', 'estrategico', 'responsable', 'acortar',
  'ahorrar', 'rapido', 'quedan', 'dispongo', 'separa', 'desglosa', 'avanza', 'siguiente', 'categoria', 'automatico',
  'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'veinte', 'treinta', 'cuarenta', 'quince',
];
const CONOCIDAS = new Set([
  ...VOCABULARIO, ...Object.keys(NUMEROS), 'que', 'de', 'la', 'el', 'mi', 'mis', 'me', 'lo', 'los', 'las', 'le', 'les', 'esto', 'esta',
  'este', 'estas', 'estos', 'eso', 'esa', 'ese', 'para', 'por', 'con', 'del', 'al', 'y', 'o', 'a', 'en', 'es', 'mas', 'como', 'cual',
  'hay', 'se', 'su', 'sus', 'todo', 'todas', 'todos', 'hace', 'quiero', 'puedo', 'debo', 'ya', 'no', 'si', 'hoy', 'dia', 'plan',
  'cosas', 'pendientes', 'favor', 'tambien', 'porque', 'toca', 'sigue', 'cuanto', 'donde', 'gente', 'personas', 'muchachos',
  'tiene', 'tienes', 'tenemos', 'dame', 'dime', 'haz', 'hazme', 'arma', 'armame', 'quedan', 'queda', 'listo', 'lista', 'hasta',
  'pasado', 'fin', 'proximo', 'proxima', 'parte', 'partes', 'pasos', 'subtareas', 'urgencia', 'bien', 'trabajo', 'semanal',
  'retrasado', 'retrasadas', 'pendiente', 'deteniendo', 'detiene', 'frena', 'impide', 'avanzar', 'menos', 'optimiza', 'optimizar',
  'balance', 'hice', 'fue', 'como', 'nada', 'hola', 'gracias', 'nos', 'van', 'voy', 'vamos', 'una', 'cada', 'quien', 'quienes',
]);

/** Distancia de edición con transposición (Damerau, versión OSA). */
export function distancia(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[m][n];
}

function corregirPalabra(tk) {
  if (ATAJOS[tk]) return ATAJOS[tk];
  if (tk.length < 4 || CONOCIDAS.has(tk) || /\d/.test(tk)) return tk;
  const tope = tk.length <= 7 ? 1 : 2;
  let mejor = tk, mejorD = tope + 1;
  for (const v of VOCABULARIO) {
    if (v[0] !== tk[0]) continue;
    const dd = distancia(tk, v);
    if (dd < mejorD) { mejor = v; mejorD = dd; }
  }
  return mejorD <= tope ? mejor : tk;
}

/** Cambia números en letras por cifras: 'treinta y cinco' → '35', 'dos' → '2'. */
function numerosACifras(tokens) {
  const res = [];
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (DECENAS.has(tk) && tokens[i + 1] === 'y' && NUMEROS[tokens[i + 2]] != null && NUMEROS[tokens[i + 2]] < 10) {
      res.push(String(NUMEROS[tk] + NUMEROS[tokens[i + 2]])); i += 2; continue;
    }
    // «un/una» solo es número delante de una unidad de tiempo; si no, se deja (un proyecto, una tarea).
    if ((tk === 'un' || tk === 'una' || tk === 'uno') && !/^(hora|horas|minuto|minutos|cuarto)$/.test(tokens[i + 1] ?? '')) { res.push(tk); continue; }
    res.push(NUMEROS[tk] != null ? String(NUMEROS[tk]) : tk);
  }
  return res;
}

/** Texto normalizado y corregido, listo para las reglas. */
export function prepararTexto(texto) {
  const base = normalizar(texto).replace(/(\d),(\d)/g, '$1.$2').replace(/[,;:]+/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = base.split(' ').filter(Boolean).flatMap((tk) => {
    const m = /^(\d+(?:\.\d+)?)(h|hr|hrs|horas?|m|min|mins|minutos?)$/.exec(tk); // '3h', '45min'
    return m ? [m[1], m[2].startsWith('h') ? 'horas' : 'minutos'] : [corregirPalabra(tk)];
  });
  return numerosACifras(tokens.join(' ').split(' ')).join(' ');
}

/** Minutos mencionados: 'tengo 2 horas y media' → 150. null si no menciona tiempo. */
export function extraerMinutos(t) {
  let m = /(\d+(?:\.\d+)?)\s*(?:horas?|h)\b(?:\s*(?:y\s*)?(media|1 cuarto|cuarto|(\d+)\s*minutos?))?/.exec(t);
  if (m) {
    let total = parseFloat(m[1]) * 60;
    if (m[2] === 'media') total += 30;
    else if (m[2] === 'cuarto' || m[2] === '1 cuarto') total += 15;
    else if (m[3]) total += +m[3];
    return Math.round(total);
  }
  if (/\bmedia hora\b/.test(t)) return 30;
  if (/\b1 cuarto de hora\b|\bcuarto de hora\b/.test(t)) return 15;
  if (/\bhora y media\b/.test(t)) return 90;
  m = /(\d+)\s*minutos?\b/.exec(t);
  if (m) return +m[1];
  if (/\b(tengo|me queda|dispongo de) (1 |una )?hora\b/.test(t)) return 60;
  return null;
}

/** Día mencionado ('antes del viernes', 'para mañana', 'antes del 15'). Con `ahora`, también la fecha. */
export function extraerDia(t, ahora = null) {
  const ahoraMin = aMinutos(ahora);
  const hoy = ahoraMin != null ? inicioDia(ahoraMin) : null;
  const fecha = (d) => (d != null ? fechaISO(d) : null);
  let m = /\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/.exec(t);
  if (m) {
    let f = null;
    if (hoy != null) {
      let delta = (DIAS[m[1]] - diaSemana(hoy) + 7) % 7;
      if (/\bproxim[oa] \w*\s*(domingo|lunes|martes|miercoles|jueves|viernes|sabado)|\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado) (que viene|proximo)\b/.test(t) && delta === 0) delta = 7;
      f = hoy + delta * MIN_DIA;
    }
    return { dia: m[1], fecha: fecha(f) };
  }
  if (/\bpasado manana\b/.test(t)) return { dia: 'pasado mañana', fecha: fecha(hoy != null ? hoy + 2 * MIN_DIA : null) };
  if (/\bmanana\b/.test(t) && !/\b(por|en|de) la manana\b/.test(t)) return { dia: 'mañana', fecha: fecha(hoy != null ? hoy + MIN_DIA : null) };
  if (/\bfin de semana\b/.test(t)) return { dia: 'fin de semana', fecha: fecha(hoy != null ? hoy + ((6 - diaSemana(hoy) + 7) % 7) * MIN_DIA : null) };
  m = /\b(?:antes del?|para el|hasta el|el dia)\s+(\d{1,2})\b(?!\s*(?:horas?|minutos?))/.exec(t);
  if (m && +m[1] >= 1 && +m[1] <= 31) {
    let f = null;
    if (hoy != null) {
      const d = new Date(hoy * 60000);
      let y = d.getUTCFullYear(), mes = d.getUTCMonth();
      if (+m[1] < d.getUTCDate()) { mes++; if (mes > 11) { mes = 0; y++; } }
      f = Date.UTC(y, mes, +m[1]) / 60000;
    }
    return { dia: `día ${m[1]}`, fecha: fecha(f) };
  }
  if (/\bhoy\b/.test(t)) return { dia: 'hoy', fecha: fecha(hoy) };
  return null;
}

const METODOS = [
  ['fecha_limite', /\b(fecha|fechas|vencimiento|cuando vence|limite)\b/],
  ['prioridad', /\bprioridad(es)?\b/],
  ['disponibilidad', /\b(disponibilidad|horario|tiempo libre|huecos)\b/],
  ['impacto', /\bimpacto\b/],
  ['naturaleza', /\b(naturaleza|tipo|categoria|clase)\b/],
  ['estrategico', /\b(estrategic\w*|objetivo\w*|metas?)\b/],
  ['responsable', /\b(responsable\w*|persona|personas|quien)\b/],
  ['proyecto', /\bproyectos?\b/],
  ['automatico', /\b(automatico|como sea mejor|lo mejor|tu decides)\b/],
];
function extraerMetodo(t) {
  const porParte = /\bpor (.+)$/.exec(t);
  if (!porParte) return null;
  return METODOS.find(([, re]) => re.test(porParte[1]))?.[0] ?? null;
}

const VERBO_ORGANIZAR = '(organiza\\w*|ordena\\w*|planifica\\w*|acomoda\\w*|arma\\w*|planea\\w*|prepara\\w*|cuadra\\w*|agrupa\\w*|clasifica\\w*)';

/** [intención, expresión, confianza]. Se queda con la de mayor confianza (si empatan, la primera). */
const REGLAS = [
  ['repartir', /\b(reparte|repartir|repartelas|distribuye|distribuir|delega|delegar|asigna\w*|divide|dividir)\b.*\b(entre|grupo|equipo|todos|personas|gente|muchachos)\b/, 0.96],
  ['repartir', /\b(reparte|repartir|repartelas|distribuye|distribuir|delega|delegar)\b/, 0.8],
  ['dividir', /\b(divide|dividir|dividelo|separa|separar|desglosa|desglosar|descompon\w*|parte|partir)\b.*\b(proyecto|tarea|esto|eso|partes|pasos|subtareas)\b/, 0.95],
  ['dividir', /\b(divide|dividir|dividelo|desglosa|desglosar)\b/, 0.75],
  ['plan_antes_de', /\b(plan|terminar|acabar|completar|listo|lista|entregar|tenerlo)\b.*\b(antes del?|para el|hasta el|a mas tardar|para (pasado )?manana|para hoy)\b/, 0.95],
  ['plan_antes_de', /\b(antes del?|a mas tardar)\b/, 0.6],
  ['organizar', new RegExp(`\\b${VERBO_ORGANIZAR}\\b.*\\bpor (\\w+)`), 0.93],
  ['organizar_semana', new RegExp(`\\b${VERBO_ORGANIZAR}\\b.*\\bsemana\\b`), 0.95],
  ['organizar_semana', /\b(plan|agenda) (de|para) (la|mi|esta) semana\b/, 0.9],
  ['plan_hoy', new RegExp(`\\b${VERBO_ORGANIZAR}\\b.*\\b(dia|hoy)\\b`), 0.9],
  ['plan_hoy', /\b(plan|agenda) (de|para) (hoy|mi dia)\b/, 0.9],
  ['organizar', new RegExp(`\\b${VERBO_ORGANIZAR}\\b.*\\b(tareas|pendientes|cosas|todo)\\b`), 0.75],
  ['que_hago_ahora', /\bque (hago|hacer|me toca|sigue|debo hacer|tengo que hacer|hago yo)\b/, 0.9],
  ['que_hago_ahora', /\bpor (donde|cual|que) (empiezo|comienzo|arranco|empezar)\b/, 0.95],
  ['que_hago_ahora', /\b(que|cual) es lo (primero|mas importante|que sigue)\b/, 0.85],
  ['que_hago_ahora', /\b(siguiente|proxima) tarea\b|\bque hay que hacer\b/, 0.8],
  ['marcar_urgente', /\b(esto|esta|eso|esa|este|ese)\b.*\b(mas )?urgente\b/, 0.95],
  ['marcar_urgente', /\b(sube\w* (la )?prioridad|prioriza\w* (esto|esta|eso)|pon\w* (esto |esta |eso )?primero|es urgente|corre prisa)\b/, 0.9],
  ['marcar_urgente', /\burgente\b/, 0.6],
  ['atrasadas', /\b(que|cuales|cuantas?)\b.*\b(atrasad\w*|vencid\w*|retrasad\w*)\b/, 0.95],
  ['atrasadas', /\b(atrasad\w*|vencid\w*|retrasad\w*|se me paso|se me pasaron|se me fue)\b/, 0.8],
  ['trancando', /\b(tranca\w*|bloquea\w*|frena\w*|detiene|deteniendo|atasca\w*|atora\w*|estanca\w*|impide)\b/, 0.95],
  ['trancando', /\bpor que no (avanza|sale|camina)\b/, 0.9],
  ['reducir_tiempo', /\b(reduc\w*|acort\w*|ahorr\w*|disminu\w*|recort\w*|optimiz\w*|baja\w*)\b.*\btiempo\b/, 0.95],
  ['reducir_tiempo', /\b(mas rapido|en menos tiempo|terminar antes)\b/, 0.8],
  ['informe', /\b(informe|resumen|reporte|balance)\b/, 0.9],
  ['informe', /\bcomo (me|nos) fue\b|\bque (hice|hicimos)\b/, 0.9],
  ['tiempo_disponible', /\b(tengo|dispongo|me quedan?|cuento con|hay)\b/, 0.0], // la confianza se calcula con los minutos
];

/**
 * @param {string} texto
 * @param {{ahora?:string|Date}} [op]
 * @returns {{intencion:string, parametros:object, confianza:number, texto:string, opciones?:typeof ORDENES_POSIBLES, mensaje?:string}}
 */
export function interpretar(texto, { ahora = null } = {}) {
  const t = prepararTexto(texto);
  const minutos = extraerMinutos(t);
  let mejor = null;
  for (const [intencion, re, conf] of REGLAS) {
    if (!re.test(t)) continue;
    let c = conf;
    if (intencion === 'tiempo_disponible') c = minutos ? 0.95 : 0;
    if (!mejor || c > mejor.confianza) mejor = { intencion, confianza: c };
  }
  if (minutos && (!mejor || mejor.confianza < 0.7)) mejor = { intencion: 'tiempo_disponible', confianza: 0.75 };
  if (!mejor || mejor.confianza < 0.5) {
    return {
      intencion: 'desconocida', parametros: {}, confianza: 0, texto: t, opciones: ORDENES_POSIBLES,
      mensaje: 'No le entendí bien. Puede tocar una de estas órdenes o decirla con otras palabras.',
    };
  }
  const parametros = {};
  if (minutos) parametros.minutos = minutos;
  const dia = extraerDia(t, ahora);
  if (dia) Object.assign(parametros, dia);
  const metodo = extraerMetodo(t);
  if (metodo) parametros.metodo = metodo;
  if (mejor.intencion === 'organizar' && !parametros.metodo) parametros.metodo = 'automatico';
  if (mejor.intencion === 'que_hago_ahora') parametros.momento = /\bhoy\b/.test(t) ? 'hoy' : 'ahora';
  if (mejor.intencion === 'organizar_semana') parametros.alcance = 'semana';
  if (mejor.intencion === 'plan_hoy') parametros.alcance = 'hoy';
  if (mejor.intencion === 'plan_antes_de' && !parametros.fecha && !parametros.dia) mejor.confianza = Math.min(mejor.confianza, 0.6);
  return { intencion: mejor.intencion, parametros, confianza: mejor.confianza, texto: t };
}
