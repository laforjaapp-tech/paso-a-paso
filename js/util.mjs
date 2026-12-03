// Utilidades sin pantalla (también corren en Node para las pruebas): fechas locales, textos, ids, errores, colores.
import { detectarCategoria } from './estratega/analista.mjs';

// ───────────── Fechas (hora LOCAL del teléfono, que es la que manda la bandeja) ─────────────
const dos = (n) => String(n).padStart(2, '0');
export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** 'YYYY-MM-DD' de una fecha local. */
export const fechaLocalISO = (d = new Date()) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
/** 'HH:MM:SS' local. */
export const horaLocal = (d = new Date()) => `${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;
/** 'YYYY-MM-DDTHH:MM' local (lo que espera el motor). */
export const ahoraParaMotor = (d = new Date()) => `${fechaLocalISO(d)}T${dos(d.getHours())}:${dos(d.getMinutes())}`;

/** 'YYYY-MM-DD' → Date local a medianoche. */
export function desdeISO(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
export const sumarDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const mismoDia = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** 'Miércoles 2 de diciembre' */
export function fechaLarga(d = new Date()) {
  const t = `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  return t[0].toUpperCase() + t.slice(1);
}

/** '14:30:00' → '2:30 p. m.' */
export function horaBonita(hora) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hora ?? ''));
  if (!m) return '';
  const h = +m[1];
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

/** Texto corto del vencimiento: «Venció ayer», «hoy, 3:00 p. m.», «mañana», «sáb 12 dic». */
export function textoVence(fecha, hora, hoy = new Date()) {
  const f = desdeISO(fecha);
  if (!f) return { texto: '', vencida: false };
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const dias = Math.round((f - base) / 86400000);
  const h = hora ? `, ${horaBonita(hora)}` : '';
  let vencida = dias < 0;
  if (dias === 0 && hora) {
    const [hh, mm] = String(hora).split(':').map(Number);
    vencida = hoy.getHours() * 60 + hoy.getMinutes() > hh * 60 + mm;
  }
  let texto;
  if (dias === -1) texto = 'Venció ayer';
  else if (dias < -1) texto = `Venció ${DIAS_CORTOS[f.getDay()]} ${f.getDate()} ${MESES_CORTOS[f.getMonth()]}`;
  else if (dias === 0) texto = vencida ? `Venció hoy${h}` : `hoy${h}`;
  else if (dias === 1) texto = `mañana${h}`;
  else texto = `${DIAS_CORTOS[f.getDay()]} ${f.getDate()} ${MESES_CORTOS[f.getMonth()]}${h}`;
  return { texto, vencida };
}

/** Segundos → '18:42' o '1:02:05'. */
export function reloj(seg) {
  seg = Math.max(0, Math.floor(seg));
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  return h ? `${h}:${dos(m)}:${dos(s)}` : `${m}:${dos(s)}`;
}

/** 90 → '1 h 30 min' */
export function minutosTexto(min) {
  min = Math.max(0, Math.round(Number(min) || 0));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

// ───────────── Textos ─────────────
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escapa texto para meterlo en HTML (todo lo que viene de la base pasa por aquí). */
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Iniciales de un nombre: dos palabras → dos letras (primera y última palabra). */
export function iniciales(nombre) {
  const p = String(nombre ?? '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '?';
  return ((p[0][0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}
/** Tono de avatar estable (1..5) según el id. */
export function tonoDe(id) {
  let h = 0;
  for (const c of String(id ?? '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h % 5) + 1;
}

export const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// ───────────── Ids ─────────────
let ultimoMs = 0;
let contador = 0;
/**
 * UUIDv7 (RFC 9562): los primeros 48 bits son la hora en milisegundos, así los ids hechos en el teléfono
 * quedan en orden de creación (la cola sin conexión se envía en ese orden). Dentro del mismo milisegundo
 * un contador de 12 bits mantiene el orden estricto.
 */
export function uuidV7(ms = Date.now()) {
  if (ms <= ultimoMs) {
    ms = ultimoMs;
    contador += 1;
    if (contador > 0xfff) { ms += 1; contador = 0; }
  } else {
    contador = globalThis.crypto.getRandomValues(new Uint16Array(1))[0] & 0x7ff; // deja espacio para seguir contando
  }
  ultimoMs = ms;
  const b = globalThis.crypto.getRandomValues(new Uint8Array(16));
  let t = ms;
  for (let i = 5; i >= 0; i--) { b[i] = t % 256; t = Math.floor(t / 256); }
  b[6] = 0x70 | ((contador >> 8) & 0x0f);   // versión 7 + 4 bits altos del contador
  b[7] = contador & 0xff;
  b[8] = (b[8] & 0x3f) | 0x80;               // variante RFC
  const x = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
/** Id nuevo hecho en el teléfono (UUIDv7, ordenado por hora). */
export const nuevoId = () => uuidV7();

/** ¿El error es por falta de internet (no un «no» del servidor)? */
export function esErrorDeRed(e) {
  if (!e) return false;
  if (e.sinRed) return true;
  const m = String(e.message ?? e ?? '');
  return /Failed to fetch|NetworkError|Load failed|FetchError|fetch failed|ERR_INTERNET|ERR_NETWORK|network ?error|Network request failed/i.test(m);
}

/** uuid estable a partir de un texto (SHA-256): la misma propuesta del motor = el mismo id en el servidor. */
export async function uuidDesdeTexto(texto) {
  const datos = new TextEncoder().encode(String(texto));
  const h = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', datos)).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;   // versión 5 (por nombre)
  h[8] = (h[8] & 0x3f) | 0x80;   // variante RFC 4122
  const x = [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** Contraseña aleatoria fuerte que nadie ve (cuentas sin contraseña, decisión del dueño). */
export function contrasenaAleatoria(largo = 40) {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_.!';
  const azar = globalThis.crypto.getRandomValues(new Uint32Array(largo));
  return [...azar].map((n) => letras[n % letras.length]).join('');
}

// ───────────── camelCase ↔ snake_case ─────────────
export const aCamel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
export const aSnake = (s) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
/** Cambia las claves de un objeto (o lista de objetos), un solo nivel. */
export function clavesCamel(o) {
  if (Array.isArray(o)) return o.map(clavesCamel);
  if (!o || typeof o !== 'object') return o;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [aCamel(k), v]));
}
export function clavesSnake(o) {
  if (Array.isArray(o)) return o.map(clavesSnake);
  if (!o || typeof o !== 'object') return o;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [aSnake(k), v]));
}

// ───────────── Errores del servidor en palabras sencillas ─────────────
export function mensajeError(e) {
  if (!e) return 'Algo salió mal. Inténtalo de nuevo.';
  const code = e.code ?? '';
  if (code === 'PT409') return 'Alguien cambió esto mientras lo veías. Se recargó con lo más nuevo; revísalo e inténtalo otra vez.';
  if (code === '28000') return 'Tu sesión se cerró. Entra de nuevo.';
  if (code === 'PGRST202' || /Could not find the function/i.test(e.message ?? '')) {
    return 'El servidor todavía no tiene esta función. Hay que subir la última versión de la base de datos.';
  }
  if (code === '42P01' || code === 'PGRST205') return 'El servidor todavía no tiene las tablas de esta parte. Hay que subir la base de datos.';
  if (/Failed to fetch|NetworkError|network/i.test(e.message ?? '')) return 'Sin conexión. Revisa el internet e inténtalo de nuevo.';
  return e.message || 'Algo salió mal. Inténtalo de nuevo.';
}

// ───────────── Color por categoría (diseño aprobado) ─────────────
/** Categorías con color que la persona puede elegir (se guardan en tareas.categoria). */
export const CATEGORIAS_COLOR = [
  ['trabajo', 'Trabajo'], ['casa', 'Casa'], ['salud', 'Salud'], ['compras', 'Compras'],
  ['familia', 'Familia'], ['comunidad', 'Comunidad'], ['pagos', 'Pagos'], ['estudio', 'Estudio'],
];
const DEL_MOTOR = {
  documentos: 'trabajo', evento: 'comunidad', compras: 'compras', pago: 'pagos', tramite: 'trabajo',
  reparacion: 'casa', mudanza: 'casa', limpieza: 'casa', estudio: 'estudio', generica: 'trabajo',
};
const quitarTildes = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** [clave de color, nombre visible] de una tarea: la categoría que eligió la persona, o la que deduce el motor. */
export function colorDeTarea(t) {
  const propia = quitarTildes(t?.categoria);
  const elegida = CATEGORIAS_COLOR.find(([k]) => k === propia);
  if (elegida) return elegida;
  if (propia && DEL_MOTOR[propia]) return CATEGORIAS_COLOR.find(([k]) => k === DEL_MOTOR[propia]);
  const texto = quitarTildes(`${t?.titulo ?? ''} ${t?.descripcion ?? ''}`);
  // Salud y familia no son categorías del motor: se reconocen aquí por palabras sueltas.
  const palabras = texto.split(/[^a-z0-9]+/).filter(Boolean);
  const tiene = (lista) => palabras.some((w) => lista.some((p) => (p.endsWith('*') ? w.startsWith(p.slice(0, -1)) : w === p)));
  if (tiene(['medic*', 'doctor*', 'salud', 'hospital', 'clinica', 'farmacia', 'dentista', 'odontolog*', 'vacuna*', 'analisis', 'pastilla*', 'terapia'])
    || texto.includes('cita de control')) return CATEGORIAS_COLOR.find(([k]) => k === 'salud');
  if (tiene(['mama', 'papa', 'hijo*', 'hija*', 'abuel*', 'familia*', 'cumpleanos', 'esposa', 'esposo', 'tio', 'tia', 'sobrin*', 'niet*'])) {
    return CATEGORIAS_COLOR.find(([k]) => k === 'familia');
  }
  const clave = DEL_MOTOR[detectarCategoria(`${t?.titulo ?? ''} ${t?.descripcion ?? ''}`)] ?? 'trabajo';
  return CATEGORIAS_COLOR.find(([k]) => k === clave);
}

// ───────────── Prioridades y estados ─────────────
export const ESTADO_TEXTO = {
  pendiente: ['Pendiente', 'e-pend'], en_progreso: ['En progreso', 'e-prog'], en_espera: ['En espera', 'e-esp'],
  bloqueada: ['Bloqueada', 'e-bloq'], completada: ['Completada', 'e-comp'], cancelada: ['Cancelada', 'e-canc'],
};
/** Prioridad de la base (baja|normal|alta|urgente) → clase del diseño. */
export const PRIORIDAD_TEXTO = {
  urgente: ['Urgente', 'critica'], alta: ['Alta', 'alta'], normal: ['Normal', 'media'], baja: ['Baja', 'baja'],
};
/** Nivel del Estratega → clase del diseño. */
export const NIVEL_CLASE = { 'CRÍTICA': 'critica', ALTA: 'alta', MEDIA: 'media', BAJA: 'baja', 'ESTRATÉGICA': 'estrategica' };

export const ROLES = [
  ['propietario', 'Propietario', 60], ['administrador', 'Administrador', 50], ['coordinador', 'Coordinador', 40],
  ['responsable', 'Responsable', 30], ['colaborador', 'Colaborador', 20], ['observador', 'Observador', 10],
];
export const nivelRol = (rol) => ROLES.find((r) => r[0] === rol)?.[2] ?? 0;
export const nombreRol = (rol) => ROLES.find((r) => r[0] === rol)?.[1] ?? rol;

export const TIPOS_GRUPO = [
  ['familia', 'Familia'], ['pareja', 'Pareja'], ['amigos', 'Amigos'], ['vecinos', 'Vecinos'], ['iglesia', 'Iglesia'],
  ['escuela', 'Escuela'], ['deportivo', 'Deportivo'], ['empresa', 'Empresa'], ['asociacion', 'Asociación'],
  ['organizacion', 'Organización'], ['comunidad', 'Comunidad'], ['otro', 'Otro'],
];
export const PAPELES = { principal: 'Principal', secundario: 'Secundario', colaborador: 'Colaborador', supervisor: 'Supervisor', aprobador: 'Aprobador' };
