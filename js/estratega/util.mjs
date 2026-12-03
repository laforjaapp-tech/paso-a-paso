// ESTRATEGA · utilidades comunes (fechas, textos, huellas). JavaScript puro, sin red y sin reloj propio.
//
// Las fechas se manejan como «minutos desde 1970» en HORA LOCAL ingenua: '2026-12-07T08:00' es las 8:00 del
// lugar donde está la persona, sin zonas horarias. Así el motor da lo mismo en el teléfono y en la PC.

export const MIN_DIA = 1440;
export const ESTADOS_ABIERTOS = new Set(['pendiente', 'en_progreso', 'en_espera', 'bloqueada']);

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Convierte 'YYYY-MM-DD', 'YYYY-MM-DDTHH:MM', un Date o un número de minutos a minutos. */
export function aMinutos(valor) {
  if (valor == null || valor === '') return null;
  if (typeof valor === 'number') return Number.isFinite(valor) ? Math.floor(valor) : null;
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    return Date.UTC(valor.getFullYear(), valor.getMonth(), valor.getDate(), valor.getHours(), valor.getMinutes()) / 60000;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(String(valor).trim());
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0) / 60000;
}

/** true si el texto trae hora ('...T08:00'). */
export const traeHora = (valor) => typeof valor === 'string' && /[T ]\d{1,2}:\d{2}/.test(valor);

/** 'HH:MM' → minutos desde medianoche. */
export function horaAMinutos(hora) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hora ?? ''));
  return m ? +m[1] * 60 + +m[2] : null;
}

export const inicioDia = (min) => Math.floor(min / MIN_DIA) * MIN_DIA;
/** 0 = domingo … 6 = sábado. */
export const diaSemana = (min) => (((Math.floor(min / MIN_DIA) + 4) % 7) + 7) % 7;

/** Año, mes (0-11), día, hora y minuto sin crear objetos Date (algoritmo civil de H. Hinnant). */
function partes(min) {
  const dias = Math.floor(min / MIN_DIA);
  const resto = min - dias * MIN_DIA;
  const z = dias + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const dia = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const mes = mp < 10 ? mp + 2 : mp - 10;
  const anio = yoe + era * 400 + (mes <= 1 ? 1 : 0);
  return { anio, mes, dia, hora: Math.floor(resto / 60), minuto: resto % 60 };
}
const dos = (n) => String(n).padStart(2, '0');

export function fechaISO(min) {
  const p = partes(min);
  return `${p.anio}-${dos(p.mes + 1)}-${dos(p.dia)}`;
}
export function isoMin(min) {
  const p = partes(min);
  return `${fechaISO(min)}T${dos(p.hora)}:${dos(p.minuto)}`;
}
/** '8:00 a. m.' */
export function horaTexto(min) {
  const p = partes(min);
  const h12 = p.hora % 12 === 0 ? 12 : p.hora % 12;
  return `${h12}:${dos(p.minuto)} ${p.hora < 12 ? 'a. m.' : 'p. m.'}`;
}
/** 'lunes 7 dic' */
export function fechaTexto(min) {
  const p = partes(min);
  return `${DIAS[diaSemana(min)]} ${p.dia} ${MESES[p.mes]}`;
}
export const cuandoTexto = (min) => `${fechaTexto(min)}, ${horaTexto(min)}`;
export const nombreDia = (n) => DIAS[n];

/** 90 → '1 h 30 min' */
export function duracionTexto(min) {
  min = Math.max(0, Math.round(min));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Minuto en que vence la tarea (fin del día si no trae hora). null si no tiene fecha. */
export function vencimientoDe(tarea) {
  const base = aMinutos(tarea?.fechaLimite);
  if (base == null) return null;
  const h = horaAMinutos(tarea.hora);
  return h == null ? base + MIN_DIA : base + h;
}

export const esAbierta = (t) => ESTADOS_ABIERTOS.has(t?.estado ?? 'pendiente');

/** Minúsculas, sin tildes, sin signos. 'mañana' → 'manana'. (Con memoria: los mismos textos se repiten mucho.) */
const memoNormal = new Map();
export function normalizar(texto) {
  const crudo = String(texto ?? '');
  const previo = memoNormal.get(crudo);
  if (previo !== undefined) return previo;
  if (memoNormal.size > 50000) memoNormal.clear();
  const limpio = crudo
    .toLowerCase()
    .replace(/[^\x00-\x7f]/g, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    .replace(/[¿?¡!"'«»“”()[\]{};]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  memoNormal.set(crudo, limpio);
  return limpio;
}

/** JSON con las llaves ordenadas: el mismo contenido da siempre el mismo texto. */
export function canonico(valor) {
  if (valor === undefined) return 'null';
  if (valor === null || typeof valor !== 'object') return JSON.stringify(valor);
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`;
  return `{${Object.keys(valor).sort().filter((k) => valor[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonico(valor[k])}`).join(',')}}`;
}

function fnv(texto, semilla) {
  let h = semilla >>> 0;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
/** Huella determinista de 16 caracteres (dos FNV-1a con semillas distintas). */
export const huella = (texto) => fnv(texto, 2166136261) + fnv(texto, 3735928559);

export const limitar = (n, min, max) => Math.min(max, Math.max(min, n));
export const mayuscula = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const comillas = (t) => `«${t?.titulo ?? t}»`;

export function mediana(numeros) {
  if (!numeros.length) return null;
  const o = [...numeros].sort((a, b) => a - b);
  const m = o.length >> 1;
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
}

/** Une textos en español: 'a, b y c'. */
export function listaTexto(cosas) {
  const c = cosas.filter(Boolean);
  if (c.length <= 1) return c.join('');
  return `${c.slice(0, -1).join(', ')} y ${c[c.length - 1]}`;
}
