// Capa de datos del SEGUIMIENTO (arrastre diario, migración 0007).
// Pedido del dueño: «las tareas pendientes pasan para el otro día, creando una lista de pendientes por no
// resolverse el día anterior, para que se le dé seguimiento».
// - Al abrir la app (una vez al día) y al volver a ella si cambió el día, llama registrar_arrastre con la fecha
//   LOCAL del teléfono. El servidor pasa a hoy lo que se puede mover y anota lo demás. El reloj de la nube hace
//   lo mismo a las 00:05 para todas las personas, así que llamarla de nuevo no duplica nada.
// - Sin conexión: NO se mueve nada; solo se muestra lo último guardado en el teléfono.
// - Lee con pendientes_de_ayer y resuelve con resolver_arrastre (las dos con los permisos de siempre).
// - Partes sin pantalla (agrupar, textos, veces para el Estratega) se prueban solas en Node.
import * as datos from './datos.mjs';
import * as local from './local.mjs';
import { clavesCamel, fechaLocalISO, desdeISO, sumarDias, esErrorDeRed, DIAS, DIAS_CORTOS, MESES, MESES_CORTOS } from './util.mjs';

const CLAVE_DIA = 'paso-a-paso-arrastre-dia';
const POR_PAGINA = 200;
const MAX_PAGINAS = 5;

const yo = () => datos.miId();
const claveCopia = () => `${yo() ?? 'nadie'}:arrastre`;
const intentarServidor = () => globalThis.navigator?.onLine !== false;
const lista = (d) => (Array.isArray(d) ? d : d == null ? [] : [d]);

/** 'AAAA-MM-DD' de hoy en el teléfono. */
export const hoyLocal = (d = new Date()) => fechaLocalISO(d);

function errorDe(x) {
  const e = new Error(x?.message ?? 'Error del servidor');
  e.code = x?.code; e.detalle = x?.details ?? x?.detail;
  if (esErrorDeRed(e)) e.sinRed = true;
  return e;
}
async function rpc(nombre, args) {
  const r = await datos.cliente().rpc(nombre, args);
  if (r.error) {
    const e = errorDe(r.error);
    datos.anotarRed?.(!e.sinRed);
    throw e;
  }
  datos.anotarRed?.(true);
  return r.data;
}

// ───────────────────────────── Registrar el día ─────────────────────────────
const leerLS = (k) => { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } };
const escribirLS = (k, v) => { try { globalThis.localStorage?.setItem(k, v); } catch { /* modo privado */ } };
const memoriaDia = new Map(); // por si no hay localStorage (Node)
let enCurso = null;

/**
 * Registra el arrastre de hoy si en este teléfono todavía no se hizo. Devuelve el resumen del servidor
 * ({registradas, movidas, sin_mover}) o null si no tocaba, no hay conexión o el servidor no lo tiene.
 */
export async function registrarSiToca(ahora = new Date()) {
  if (!yo()) return null;
  const hoy = hoyLocal(ahora);
  const clave = `${CLAVE_DIA}:${yo()}`;
  if ((leerLS(clave) ?? memoriaDia.get(clave)) === hoy) return null;
  if (!intentarServidor()) return null; // sin conexión: no se mueve nada
  if (enCurso) return enCurso;
  enCurso = (async () => {
    try {
      const r = await rpc('registrar_arrastre', { p_hoy: hoy });
      escribirLS(clave, hoy); memoriaDia.set(clave, hoy);
      return r ?? null;
    } catch {
      return null; // sin red, reloj del teléfono equivocado o la nube aún sin 0007: se intenta la próxima vez
    } finally { enCurso = null; }
  })();
  return enCurso;
}

let vigilando = false;
/** Registra al abrir y vuelve a revisar al volver a la app o al pasar la medianoche con la app abierta. */
export function vigilar(app) {
  let dia = hoyLocal();
  const correr = async () => {
    dia = hoyLocal();
    const r = await registrarSiToca();
    if (r && r.registradas > 0) { await app.cambio(); app.refrescar(); }
  };
  correr();
  if (vigilando || !globalThis.document) return;
  vigilando = true;
  globalThis.document.addEventListener('visibilitychange', () => { if (globalThis.document.visibilityState === 'visible') correr(); });
  globalThis.addEventListener?.('online', correr);
  setInterval(() => { if (globalThis.document.visibilityState === 'visible' && hoyLocal() !== dia) correr(); }, 60_000);
}

// ───────────────────────────── Leer la lista ─────────────────────────────
let ultimas = null; // lo último leído (para el Estratega, sin pedir nada a la red)

const deServidor = (f) => {
  const c = clavesCamel(f);
  return { ...c, hora: c.hora ? String(c.hora).slice(0, 5) : null, acciones: lista(c.acciones) };
};

/**
 * Pendientes de días anteriores sin resolver. Devuelve { filas, sinConexion }.
 * Con internet lee del servidor y guarda la copia; sin internet devuelve la copia guardada.
 */
export async function pendientes({ espacio = null, ahora = new Date() } = {}) {
  const hoy = hoyLocal(ahora);
  if (intentarServidor()) {
    try {
      const filas = [];
      let cursor = null;
      for (let i = 0; i < MAX_PAGINAS; i++) {
        const pag = lista(await rpc('pendientes_de_ayer', { p_hoy: hoy, p_espacio: espacio, p_cursor: cursor, p_limite: POR_PAGINA })).map(deServidor);
        filas.push(...pag);
        if (pag.length < POR_PAGINA) break;
        cursor = pag.at(-1).id;
      }
      if (!espacio) {
        ultimas = filas;
        local.guardar('copias', claveCopia(), { v: filas, cuando: Date.now() }).catch(() => {});
      }
      return { filas, sinConexion: false };
    } catch (e) {
      if (!e.sinRed) throw e;
    }
  }
  const filas = (await guardados()).filter((f) => !espacio || f.espacioId === espacio);
  return { filas, sinConexion: true };
}

/** Lo último guardado en el teléfono (sin red). */
export async function guardados() {
  if (ultimas) return ultimas;
  const c = await local.leer('copias', claveCopia()).catch(() => null);
  ultimas = c?.v ?? [];
  return ultimas;
}

/** Cuenta para el aviso de Ahora y el acceso de Tareas. Nunca falla: sin datos, 0. */
export async function cuantos() {
  try { return (await pendientes()).filas.length; } catch { return (await guardados().catch(() => [])).length; }
}

// ───────────────────────────── Resolver con un toque ─────────────────────────────
export const ACCIONES = ['hecha', 'hoy', 'manana', 'semana', 'delegada', 'cancelada', 'sigue'];

/** Hace la acción real sobre la tarea (con los permisos de siempre). Necesita internet. Devuelve la versión nueva. */
export async function resolver(fila, accion, ahora = new Date()) {
  if (!ACCIONES.includes(accion)) throw new Error('Acción no válida.');
  if (!intentarServidor()) {
    const e = new Error('Sin conexión. Cuando vuelva el internet podrás decidir qué hacer con este pendiente.');
    e.sinRed = true;
    throw e;
  }
  const v = await rpc('resolver_arrastre', { p_id: fila.id, p_accion: accion, p_version: fila.version ?? null, p_hoy: hoyLocal(ahora) });
  const resto = (await guardados()).filter((f) => f.id !== fila.id);
  ultimas = resto;
  await local.guardar('copias', claveCopia(), { v: resto, cuando: Date.now() }).catch(() => {});
  return v;
}

/** Solo para pruebas: olvida lo guardado en memoria. */
export function reiniciar() { ultimas = null; memoriaDia.clear(); enCurso = null; }

// ═════════════════════════════ Partes sin pantalla ═════════════════════════════

/** «Esta semana» = el viernes de esta semana; si hoy ya es viernes, sábado o domingo, el de la que viene (igual que el servidor). */
export function viernesDeLaSemana(hoy = new Date()) {
  const iso = ((hoy.getDay() + 6) % 7) + 1; // lunes 1 … domingo 7
  return sumarDias(hoy, iso >= 5 ? 12 - iso : 5 - iso);
}

/** Grupos por día de corte, del más reciente al más viejo: [{ fecha, titulo, filas }]. */
export function agrupar(filas, ahora = new Date()) {
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  const porDia = new Map();
  for (const f of filas) {
    if (!porDia.has(f.fechaCorte)) porDia.set(f.fechaCorte, []);
    porDia.get(f.fechaCorte).push(f);
  }
  return [...porDia.entries()].sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0)).map(([fecha, fs]) => ({
    fecha, titulo: tituloDia(fecha, hoy),
    filas: [...fs].sort((x, y) => (y.veces ?? 1) - (x.veces ?? 1) || String(x.titulo).localeCompare(String(y.titulo), 'es')),
  }));
}

/** «De ayer, jueves 3» · «Del martes 1» · «Del lunes 24 de noviembre» (más de una semana o de otro mes). */
export function tituloDia(fecha, hoy = new Date()) {
  const d = desdeISO(fecha);
  if (!d) return 'De días anteriores';
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const dias = Math.round((base - d) / 86_400_000);
  const nombre = `${DIAS[d.getDay()]} ${d.getDate()}`;
  if (dias === 1) return `De ayer, ${nombre}`;
  if (dias <= 0) return `De hoy, ${nombre}`;
  const lejos = dias > 6 || d.getMonth() !== base.getMonth();
  return `Del ${nombre}${lejos ? ` de ${MESES[d.getMonth()]}` : ''}`;
}

/** «Lleva 3 días pasando» (resaltado desde 3). */
export function textoVeces(veces = 1) {
  const n = Math.max(1, Number(veces) || 1);
  return { texto: `Lleva ${n} ${n === 1 ? 'día' : 'días'} pasando`, resaltar: n >= 3 };
}

const fechaCorta = (iso) => {
  const d = desdeISO(iso);
  return d ? `${DIAS_CORTOS[d.getDay()]} ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}` : '';
};

/** Si se pasó para otro día o no, y por qué (en palabras sencillas). */
export function textoMovida(f, ahora = new Date()) {
  if (f.movida) {
    const hoy = hoyLocal(ahora);
    return { movida: true, texto: !f.fechaNueva || f.fechaNueva === hoy ? 'Pasada a hoy' : `Pasada al ${fechaCorta(f.fechaNueva)}` };
  }
  const motivo = f.motivoNoMovida === 'obligatoria' ? 'su fecha es obligatoria'
    : f.motivoNoMovida === 'grupo_sin_permiso' ? 'en este grupo no puedes moverla' : 'no se pudo mover';
  return { movida: false, texto: `Se quedó en su fecha (${fechaCorta(f.fechaOriginal)}): ${motivo}` };
}

/** Qué botones de un toque se ofrecen según los permisos de la persona en esa tarea. */
export function accionesDe(f) {
  const a = new Set(f.acciones ?? []);
  const r = [];
  if (a.has('editar')) r.push('hoy', 'manana', 'semana');
  if (!f.esPersonal && (a.has('asignar_persona') || a.has('asignar_equipo'))) r.push('delegada');
  if (a.has('cambiar_estado') || a.has('marcar_parte')) r.push('hecha');
  if (a.has('cancelar')) r.push('cancelada');
  if (!a.has('editar')) r.push('sigue'); // sin permiso de mover: al menos dejar constancia de que sigue
  return r;
}

export const ETIQUETA = {
  hoy: 'Hacer hoy', manana: 'Mañana', semana: 'Esta semana', delegada: 'Delegar', hecha: 'Ya la hice', cancelada: 'Cancelar', sigue: 'Sigue pendiente',
};

/** Mensaje corto después de resolver. */
export function mensajeHecho(f, accion, ahora = new Date()) {
  if (accion === 'hecha') {
    if (['todos', 'cada_uno'].includes(f.modoCompletar)) return 'Marcaste tu parte.';
    return f.requiereAprobacion ? 'Listo: se pidió la aprobación.' : '¡Terminada!';
  }
  if (accion === 'hoy') return 'Queda para hoy.';
  if (accion === 'manana') return 'Pasada a mañana.';
  if (accion === 'semana') { const v = viernesDeLaSemana(ahora); return `Pasada al viernes ${v.getDate()}.`; }
  if (accion === 'cancelada') return 'Tarea cancelada.';
  if (accion === 'delegada') return 'Delegada.';
  return 'Anotado: sigue pendiente.';
}

/**
 * Para el ESTRATEGA (sin cambiar el motor): cada tarea lleva `vecesArrastrada`, y si ya pasó 2 días o más se usa el
 * dato «oportunidad» que el priorizador ya entiende (+5 con su razón legible).
 */
export function conVeces(estado, filas = []) {
  if (!estado?.tareas || !filas.length) return estado;
  const veces = new Map(filas.map((f) => [f.tareaId, f.veces ?? 1]));
  return {
    ...estado,
    tareas: estado.tareas.map((t) => {
      const n = veces.get(t.id);
      if (!n) return t;
      return { ...t, vecesArrastrada: n, ...(n >= 2 && !t.oportunidad ? { oportunidad: `lleva ${n} días pasando para el otro día` } : {}) };
    }),
  };
}
