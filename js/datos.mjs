// Capa de datos: TODO lo que la app lee o escribe pasa por aquí.
// - Lee las tablas (RLS decide qué ve cada quien) y escribe SOLO con las funciones RPC del servidor.
// - Traduce snake_case (base) ↔ camelCase (app y motor ESTRATEGA).
// - No inventa datos: si algo no existe, devuelve listas vacías.
// - Sin internet: lo leído se guarda en el teléfono (copias) y los cambios van a una cola que se envía al volver
//   (ver «Sin conexión» más abajo). Los ids los genera el teléfono (UUIDv7) y las RPC son idempotentes.
import { clavesCamel, clavesSnake, contrasenaAleatoria, fechaLocalISO, horaLocal, nuevoId, esErrorDeRed } from './util.mjs';
import { SUPABASE_URL, SUPABASE_CLAVE_ANON } from './config.mjs';
import * as local from './local.mjs';

let sb = null;
let fetchFn = (...a) => globalThis.fetch(...a);
let yo = null;

/** Conecta la capa con un cliente de Supabase (en pruebas, uno falso). */
export function iniciarDatos(cliente, { fetch: f } = {}) {
  sb = cliente;
  if (f) fetchFn = f;
  yo = null;
}
export const cliente = () => sb;
export const miId = () => yo;

const ABIERTOS = ['pendiente', 'en_progreso', 'en_espera', 'bloqueada'];

/** Lanza el error de Supabase (con su código) o devuelve los datos. De paso anota si hay internet o no. */
function ok(r) {
  if (r.error) {
    const e = new Error(r.error.message ?? 'Error del servidor');
    e.code = r.error.code; e.detalle = r.error.details ?? r.error.detail;
    if (esErrorDeRed(e)) { e.sinRed = true; marcarRed(false); } else marcarRed(true);
    throw e;
  }
  marcarRed(true);
  return r.data;
}

// ───────────────────────────── Estado de la conexión ─────────────────────────────
let sinRed = false;
const oyentesRed = new Set();
/** Avisa cuando se pierde o vuelve la conexión con el servidor: fn(hayConexion). */
export const alCambiarRed = (fn) => { oyentesRed.add(fn); return () => oyentesRed.delete(fn); };
function marcarRed(hay) {
  if (sinRed === !hay) return;
  sinRed = !hay;
  oyentesRed.forEach((fn) => { try { fn(hay); } catch { /* nada */ } });
}
/** Para datos-fase3.mjs: anota si su último pedido llegó o no al servidor (la misma barra «Sin conexión»). */
export const anotarRed = (hay) => marcarRed(Boolean(hay));
/** true si el teléfono dice que hay red y el último pedido al servidor no falló por falta de internet. */
export const hayConexion = () => !sinRed && globalThis.navigator?.onLine !== false;
/** Vale la pena intentar el servidor (el teléfono no dice que está desconectado). */
const intentarServidor = () => globalThis.navigator?.onLine !== false;
const rpc = async (nombre, args = {}) => ok(await sb.rpc(nombre, args));
const lista = (d) => (Array.isArray(d) ? d : d == null ? [] : [d]);

/** Parte una lista en trozos (para no hacer direcciones larguísimas con .in()). */
function trozos(xs, n = 80) {
  const r = [];
  for (let i = 0; i < xs.length; i += n) r.push(xs.slice(i, i + n));
  return r;
}
async function enTrozos(ids, consulta) {
  const salida = [];
  for (const t of trozos([...new Set(ids)])) if (t.length) salida.push(...lista(ok(await consulta(t))));
  return salida;
}

// ───────────────────────────── Sesión y entrada ─────────────────────────────

export async function sesionActual() {
  const { data, error } = await sb.auth.getSession();
  yo = data?.session?.user?.id ?? null;
  if (!yo && (esErrorDeRed(error) || !intentarServidor())) {
    // Sin internet y con la llave vencida: se entra con lo guardado (la sesión se renueva al volver la red).
    const u = usuarioGuardado();
    if (u) { yo = u.id; marcarRed(false); return { user: u, sinConexion: true }; }
  }
  return data?.session ?? null;
}
/** La persona de la sesión que Supabase dejó guardada en el teléfono (sin preguntar a nadie), o null. */
function usuarioGuardado() {
  try {
    const guardada = JSON.parse(globalThis.localStorage?.getItem('paso-a-paso-sesion') ?? 'null');
    const u = guardada?.user ?? guardada?.currentSession?.user;
    return u?.id ? u : null;
  } catch { return null; }
}

// ── Abrir rápido: pintar con lo guardado y refrescar después ──
// El autenticador activo se recuerda por persona para no preguntarlo al servidor antes de pintar.
const CLAVE_AUTENTICADOR = 'paso-a-paso-autenticador-activo';
function recordarAutenticador(activo) {
  try {
    if (activo && yo) globalThis.localStorage?.setItem(CLAVE_AUTENTICADOR, yo);
    else globalThis.localStorage?.removeItem(CLAVE_AUTENTICADOR);
  } catch { /* sin almacenamiento: se preguntará cada vez */ }
}
const autenticadorRecordado = (id) => { try { return globalThis.localStorage?.getItem(CLAVE_AUTENTICADOR) === id; } catch { return false; } };

let copiasPrimero = false;
/** Mientras está encendido, las lecturas devuelven la copia del teléfono si la hay (sin esperar al servidor). */
export const usarCopiasPrimero = (si) => { copiasPrimero = Boolean(si); };

/**
 * Lo necesario para pintar la app sin tocar la red: sesión guardada + autenticador ya activo + copias de perfil y espacios.
 * Devuelve { usuario, perfil, espacios } o null si falta algo (entonces se arranca por el camino de siempre).
 */
export async function loGuardadoParaAbrir() {
  const u = usuarioGuardado();
  if (!u || !autenticadorRecordado(u.id)) return null;
  yo = u.id;
  const [perfil, espacios] = await Promise.all(['perfil', 'espacios'].map((c) => local.leer('copias', claveCopia(c)).catch(() => null)));
  if (!perfil || !espacios) { yo = null; return null; }
  return { usuario: { id: u.id, correo: u.email ?? '' }, perfil: perfil.v, espacios: espacios.v };
}
export const alCambiarSesion = (fn) => sb.auth.onAuthStateChange((_ev, s) => { yo = s?.user?.id ?? null; fn(s); });

/**
 * Crear cuenta SIN contraseña (decisión del dueño): la app inventa una contraseña larga que nadie ve.
 * Requiere «Confirm email» APAGADO en Supabase para que la sesión quede abierta en el acto.
 */
export async function crearCuenta(correo) {
  const email = String(correo ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Escribe un correo válido.');
  const { data, error } = await sb.auth.signUp({ email, password: contrasenaAleatoria() });
  if (error) {
    if (/already|registered|exists/i.test(error.message ?? '')) throw new Error('Ese correo ya tiene cuenta. Toca «Ya tengo cuenta» y entra con tu código.');
    if (/rate|too many/i.test(error.message ?? '')) throw new Error('Demasiados intentos seguidos. Espera unos minutos.');
    throw new Error(error.message);
  }
  if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new Error('Ese correo ya tiene cuenta. Toca «Ya tengo cuenta» y entra con tu código.');
  }
  if (!data?.session) {
    throw new Error('La cuenta quedó esperando confirmación por correo. En Supabase hay que apagar «Confirm email» mientras se entra sin contraseña.');
  }
  yo = data.session.user.id;
  return data.session;
}

/** Entrar con correo + código de 6 del autenticador (función de borde «entrar-con-codigo»). */
export async function entrarConCodigo(correo, codigo) {
  const email = String(correo ?? '').trim();
  const cod = String(codigo ?? '').replace(/\D/g, '');
  const FALLO = 'Correo o código incorrecto.';
  if (!email || cod.length !== 6) throw new Error(FALLO);
  let r;
  try {
    r = await fetchFn(`${SUPABASE_URL}/functions/v1/entrar-con-codigo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_CLAVE_ANON },
      body: JSON.stringify({ correo: email, codigo: cod }),
    });
  } catch {
    throw new Error('Sin conexión con el servidor. Revisa el internet.');
  }
  if (!r.ok) throw new Error(FALLO);
  const { token_hash: tokenHash } = await r.json();
  const { data, error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
  if (error || !data?.session) throw new Error(FALLO);
  yo = data.session.user.id;
  return data.session;
}

export async function salir() {
  await sb.auth.signOut();
  recordarAutenticador(false);
  yo = null;
  // Lo guardado para usar sin internet es de esta persona: se borra al cerrar sesión.
  await local.vaciar('copias').catch(() => {});
}

// Autenticador (TOTP)
export async function iniciarAutenticador() {
  const [fila] = lista(await rpc('iniciar_autenticador'));
  if (!fila?.url) throw new Error('El servidor no devolvió el código QR.');
  return { secreto: fila.secreto, url: fila.url };
}
export async function confirmarAutenticador(codigo) {
  const listo = Boolean(await rpc('confirmar_autenticador', { p_codigo: String(codigo).replace(/\D/g, '') }));
  if (listo) recordarAutenticador(true);
  return listo;
}
export const desactivarAutenticador = async (codigo) => Boolean(await rpc('desactivar_autenticador', { p_codigo: String(codigo).replace(/\D/g, '') }));
export async function estadoAutenticador() {
  const [f] = lista(await rpc('estado_autenticador'));
  recordarAutenticador(Boolean(f?.activo));
  return { activo: Boolean(f?.activo), pendiente: Boolean(f?.pendiente), activadoEn: f?.activado_en ?? null };
}

// ───────────────────────────── Perfil, espacios, grupos ─────────────────────────────

export async function miPerfil() {
  return conCopia('perfil', async () => {
    const d = ok(await sb.from('perfiles').select('id,nombre,telefono').eq('id', yo).maybeSingle());
    return d ? clavesCamel(d) : { id: yo, nombre: '' };
  }, { sinCopia: () => ({ id: yo, nombre: '' }) });
}
export async function guardarNombre(nombre) {
  const n = String(nombre ?? '').trim().slice(0, 120);
  ok(await sb.from('perfiles').update({ nombre: n }).eq('id', yo));
  return n;
}

/** Nombres de personas por id (solo las que la base deja ver: las que comparten espacio). */
export async function nombres(ids) {
  const filas = await enTrozos(ids.filter(Boolean), (t) => sb.from('perfiles').select('id,nombre').in('id', t));
  return new Map(filas.map((p) => [p.id, p.nombre || 'Sin nombre']));
}

/** Mis espacios (el personal primero), con mi rol y nivel en cada uno. */
export const misEspacios = () => conCopia('espacios', leerMisEspacios);
async function leerMisEspacios() {
  const mios = lista(ok(await sb.from('miembros').select('espacio_id,rol').eq('usuario_id', yo).eq('estado', 'activo')));
  if (!mios.length) return [];
  const rol = new Map(mios.map((m) => [m.espacio_id, m.rol]));
  const esp = await enTrozos([...rol.keys()], (t) => sb.from('espacios').select('id,nombre,tipo,es_personal,dueno,archivado_en,descripcion').in('id', t));
  const NIVEL = { propietario: 60, administrador: 50, coordinador: 40, responsable: 30, colaborador: 20, observador: 10 };
  return esp.filter((e) => !e.archivado_en).map((e) => ({ ...clavesCamel(e), miRol: rol.get(e.id), nivel: NIVEL[rol.get(e.id)] ?? 0 }))
    .sort((a, b) => (b.esPersonal - a.esPersonal) || a.nombre.localeCompare(b.nombre, 'es'));
}

export const integrantes = (espacioId) => conCopia(`integrantes:${espacioId}`, () => leerIntegrantes(espacioId));
async function leerIntegrantes(espacioId) {
  const m = lista(ok(await sb.from('miembros').select('usuario_id,rol,estado,unido_en').eq('espacio_id', espacioId).eq('estado', 'activo')));
  const nom = await nombres(m.map((x) => x.usuario_id));
  const NIVEL = { propietario: 60, administrador: 50, coordinador: 40, responsable: 30, colaborador: 20, observador: 10 };
  return m.map((x) => ({ usuarioId: x.usuario_id, nombre: nom.get(x.usuario_id) ?? 'Sin nombre', rol: x.rol, nivel: NIVEL[x.rol] ?? 0, unidoEn: x.unido_en }))
    .sort((a, b) => b.nivel - a.nivel || a.nombre.localeCompare(b.nombre, 'es'));
}

export const crearGrupo = (nombre, tipo, descripcion = null) => rpc('crear_espacio', { p_nombre: nombre, p_tipo: tipo, p_descripcion: descripcion });
export const cambiarRol = (espacioId, usuarioId, rol) => rpc('cambiar_rol', { p_espacio: espacioId, p_usuario: usuarioId, p_rol: rol });
export const retirarIntegrante = (espacioId, usuarioId) => rpc('retirar_miembro', { p_espacio: espacioId, p_usuario: usuarioId });

export const equipos = (espacioId) => conCopia(`equipos:${espacioId}`, () => leerEquipos(espacioId));
async function leerEquipos(espacioId) {
  const eq = lista(ok(await sb.from('equipos').select('id,nombre,descripcion,coordinador,version').eq('espacio_id', espacioId)));
  const miem = eq.length ? await enTrozos(eq.map((e) => e.id), (t) => sb.from('miembros_equipo').select('equipo_id,usuario_id').in('equipo_id', t)) : [];
  return eq.map((e) => ({ ...clavesCamel(e), integrantes: miem.filter((m) => m.equipo_id === e.id).map((m) => m.usuario_id) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
export async function crearEquipo(espacioId, nombre, coordinador = null) {
  const d = ok(await sb.from('equipos').insert({ espacio_id: espacioId, nombre: String(nombre).trim(), coordinador }).select('id').single());
  return d.id;
}
export const agregarAEquipo = async (equipoId, usuarioId) => ok(await sb.from('miembros_equipo').insert({ equipo_id: equipoId, usuario_id: usuarioId }));
export const quitarDeEquipo = async (equipoId, usuarioId) => ok(await sb.from('miembros_equipo').delete().eq('equipo_id', equipoId).eq('usuario_id', usuarioId));

/** Invitación por enlace: el servidor devuelve el token UNA vez; la app arma el enlace. */
export async function crearInvitacion(espacioId, rol = 'responsable', dias = 7) {
  const [f] = lista(await rpc('crear_invitacion', { p_espacio: espacioId, p_rol: rol, p_dias: dias }));
  return { id: f.id, token: f.token };
}
export async function verInvitacion(token) {
  const [f] = lista(await rpc('ver_invitacion', { p_token: token }));
  return f ? clavesCamel(f) : null;
}
export const aceptarInvitacion = (token) => rpc('aceptar_invitacion', { p_token: token });

// ───────────────────────────── Bandeja «Mis responsabilidades» ─────────────────────────────

export const GRUPOS_BANDEJA = ['vencidas', 'hoy', 'proximas', 'aprobaciones', 'compartidas', 'supervisas', 'completadas'];

/** Una página de un grupo de la bandeja. Devuelve { filas, cursor } (cursor null = no hay más). */
export function bandeja(grupo, { filtros = {}, cursor = null, limite = 30, ahora = new Date() } = {}) {
  return conCopia(`bandeja:${grupo}:${JSON.stringify(filtros)}:${cursor ?? ''}:${limite}`, () => leerBandeja(grupo, { filtros, cursor, limite, ahora }),
    { meta: { grupo, filtros, cursor } });
}
async function leerBandeja(grupo, { filtros, cursor, limite, ahora }) {
  const filas = lista(await rpc('mis_responsabilidades', {
    p_grupo: grupo, p_hoy: fechaLocalISO(ahora), p_ahora: horaLocal(ahora), p_filtros: clavesSnake(filtros), p_cursor: cursor, p_limite: limite,
  })).map(clavesCamel);
  // La bandeja no trae la categoría: se pide aparte (una consulta por página) para pintar el color de cada tarea.
  if (filas.length) {
    const cats = await enTrozos(filas.map((f) => f.tareaId), (t) => sb.from('tareas').select('id,categoria,descripcion').in('id', t));
    const por = new Map(cats.map((c) => [c.id, c]));
    for (const f of filas) { f.categoria = por.get(f.tareaId)?.categoria ?? null; f.descripcion = por.get(f.tareaId)?.descripcion ?? null; }
  }
  return { filas, cursor: filas.length === limite ? filas[filas.length - 1].cursor : null };
}
export function conteos(ahora = new Date(), filtros = {}) {
  return conCopia(`conteos:${JSON.stringify(filtros)}`, async () => (await rpc('mis_responsabilidades_conteos', { p_hoy: fechaLocalISO(ahora), p_ahora: horaLocal(ahora), p_filtros: clavesSnake(filtros) })) ?? {}, { meta: { filtros } });
}

/** Tareas con fecha entre dos días (para el calendario): lo mío de la bandeja, sin repetir. */
export const tareasEntre = (desde, hasta, ahora = new Date()) => conCopia(`entre:${desde}:${hasta}`, () => leerTareasEntre(desde, hasta, ahora));
async function leerTareasEntre(desde, hasta, ahora) {
  const filtros = { desde, hasta };
  const vistas = new Map();
  for (const g of ['vencidas', 'hoy', 'proximas', 'completadas']) {
    const { filas } = await leerBandeja(g, { filtros, cursor: null, limite: 200, ahora });
    for (const f of filas) if (f.fechaLimite && !vistas.has(f.tareaId)) vistas.set(f.tareaId, { ...f, grupo: g });
  }
  return [...vistas.values()];
}

// ───────────────────────────── Una tarea ─────────────────────────────

const COLS_TAREA = 'id,espacio_id,equipo_id,tarea_padre_id,titulo,descripcion,categoria,fecha_limite,hora,prioridad,estado,motivo_estado,'
  + 'modo_completar,requiere_aprobacion,progreso,partes_total,partes_hechas,tiempo_real_min,duracion_estimada_min,importancia,'
  + 'consecuencia_retraso,es_obligatoria,objetivo_id,criterios_terminado,creada_por,creada_en,actualizada_en,completada_en,eliminada_en,version';

export async function tarea(id) {
  const t = ok(await sb.from('tareas').select(COLS_TAREA).eq('id', id).maybeSingle());
  return t ? clavesCamel(t) : null;
}
export async function pasos(tareaId) {
  return lista(ok(await sb.from('pasos_tarea').select('id,orden,texto,hecho,hecho_en,version').eq('tarea_id', tareaId).order('orden').order('creado_en')))
    .map(clavesCamel);
}
export async function subtareas(tareaId) {
  return lista(ok(await sb.from('tareas').select('id,titulo,estado,fecha_limite,hora,progreso,version').eq('tarea_padre_id', tareaId).is('eliminada_en', null).order('creada_en')))
    .map(clavesCamel);
}
export async function responsables(tareaId) {
  return lista(await rpc('responsables_de_tarea', { p_tarea: tareaId, p_limite: 200 })).map(clavesCamel);
}
export async function asignacionesDe(tareaId) {
  return lista(ok(await sb.from('asignaciones').select('id,destino,usuario_id,equipo_id,papel,version').eq('tarea_id', tareaId).is('retirada_en', null)))
    .map(clavesCamel);
}
export async function comentarios(tareaId) {
  const c = lista(ok(await sb.from('comentarios').select('id,autor,texto,tipo,creado_en,editado_en,eliminado_en,respuesta_a').eq('tarea_id', tareaId).is('eliminado_en', null).order('creado_en')));
  const nom = await nombres(c.map((x) => x.autor));
  return c.map((x) => ({ ...clavesCamel(x), autorNombre: nom.get(x.autor) ?? 'Alguien' }));
}
export async function historial(tareaId, antesDe = null) {
  const h = lista(await rpc('historial_tarea', { p_tarea: tareaId, p_antes_de: antesDe, p_limite: 30 })).map(clavesCamel);
  const nom = await nombres(h.map((x) => x.actor));
  return h.map((x) => ({ ...x, actorNombre: nom.get(x.actor) ?? 'Alguien' }));
}
export const accionesPermitidas = async (tareaId) => new Set(lista(await rpc('acciones_permitidas', { p_tarea: tareaId })));
export const bloqueosDe = async (tareaId) => lista(await rpc('bloqueos_de_tarea', { p_tarea: tareaId })).map(clavesCamel);

/** Todo el detalle de una tarea en una llamada (sin internet: la copia, o lo que sabe el motor de esa tarea). */
export const detalleTarea = (id) => conCopia(`detalle:${id}`, () => leerDetalle(id), { sinCopia: () => detalleDesdeMotor(id) });
async function leerDetalle(id) {
  const t = await tarea(id);
  if (!t) return null;
  const [ps, subs, resp, coms, acc] = await Promise.all([pasos(id), subtareas(id), responsables(id), comentarios(id), accionesPermitidas(id)]);
  return { tarea: t, pasos: ps, subtareas: subs, responsables: resp, comentarios: coms, acciones: acc };
}

// ───────────────────────────── Escribir tareas ─────────────────────────────

/** Datos de tarea permitidos por el servidor (camelCase en la app). */
const CAMPOS_TAREA = ['titulo', 'descripcion', 'categoria', 'fechaLimite', 'hora', 'prioridad', 'modoCompletar', 'requiereAprobacion', 'equipoId',
  'tareaPadreId', 'duracionEstimadaMin', 'importancia', 'consecuenciaRetraso', 'esObligatoria', 'objetivoId', 'criteriosTerminado'];
const soloPermitidos = (d) => Object.fromEntries(Object.entries(d ?? {}).filter(([k, v]) => CAMPOS_TAREA.includes(k) && v !== undefined && v !== ''));

/**
 * Crea una tarea y (si se eligen) sus responsables. En un grupo, si no se elige a nadie, queda para quien la crea.
 * @returns {Promise<string>} id
 */
export async function crearTarea({ espacioId, titulo, datos = {}, responsables: resp = [], id = nuevoId(), esPersonal = false }) {
  const personas = esPersonal ? [] : resp.length ? resp : [yo];
  // Los ids de las asignaciones también salen del teléfono: si se reintenta, el servidor no las repite.
  const args = { id, espacioId, titulo: String(titulo).trim(), datos: soloPermitidos(datos), responsables: personas, idsAsignacion: personas.map(() => nuevoId()) };
  await escribir('crearTarea', args);
  return id;
}
export const editarTarea = (id, version, cambios) => rpc('editar_tarea', { p_id: id, p_version: version, p_cambios: clavesSnake(soloPermitidos(cambios)) });
export const cambiarEstado = (id, estado, { motivo = null, version = null, forzar = false } = {}) =>
  escribir('cambiarEstado', { id, estado, motivo, version, forzar });
export const asignar = (tareaId, destino, a, papel = 'principal') => rpc('asignar', { p_tarea: tareaId, p_destino: destino, p_a: a, p_papel: papel });
export const reasignar = (asignacionId, nuevo, version = null) => rpc('reasignar', { p_asignacion: asignacionId, p_nuevo: nuevo, p_version: version });
export const quitarAsignacion = (asignacionId, version = null) => rpc('quitar_asignacion', { p_asignacion: asignacionId, p_version: version });
export async function comentar(tareaId, texto) {
  const id = nuevoId();
  await escribir('comentar', { id, tareaId, texto: String(texto).trim() });
  return id;
}
export const marcarMiParte = (tareaId, hecha = true) => rpc('marcar_mi_parte', { p_tarea: tareaId, p_hecha: hecha });
export const solicitarAprobacion = (tareaId) => rpc('solicitar_aprobacion', { p_tarea: tareaId, p_id: nuevoId() });
export const resolverAprobacion = (aprobacionId, decision, motivo = null) => rpc('resolver_aprobacion', { p_aprobacion: aprobacionId, p_decision: decision, p_motivo: motivo });
export const agregarPaso = (tareaId, texto, id = nuevoId()) => rpc('agregar_paso', { p_tarea: tareaId, p_texto: String(texto).trim(), p_id: id });
export const marcarPaso = (pasoId, hecho = true) => escribir('marcarPaso', { pasoId, hecho: Boolean(hecho) });
export const agregarDependencia = (tareaId, dependeDe) => rpc('agregar_dependencia', { p_tarea: tareaId, p_depende_de: dependeDe });

// ───────────────────────────── Sesiones de trabajo (cronómetro) ─────────────────────────────

/** Mi sesión abierta (activa o en pausa) de una tarea, o null. */
export const sesionDeTrabajo = (tareaId) => conCopia(`sesion:${tareaId}`, () => leerSesionDeTrabajo(tareaId), { sinCopia: () => null });
async function leerSesionDeTrabajo(tareaId) {
  const s = ok(await sb.from('sesiones_trabajo').select('id,estado,iniciada_en,tramo_desde,acumulado_seg,version')
    .eq('tarea_id', tareaId).eq('usuario_id', yo).neq('estado', 'terminada').maybeSingle());
  return s ? clavesCamel(s) : null;
}
/** Mi sesión activa en cualquier tarea (para el aviso «Estás trabajando en…»). */
export const sesionActiva = () => conCopia('sesion-activa', leerSesionActiva, { sinCopia: () => null });
async function leerSesionActiva() {
  const s = ok(await sb.from('sesiones_trabajo').select('id,tarea_id,estado,tramo_desde,acumulado_seg').eq('usuario_id', yo).eq('estado', 'activa').maybeSingle());
  return s ? clavesCamel(s) : null;
}
/** Segundos trabajados en la sesión hasta `ahora`. */
export function segundosDeSesion(s, ahora = Date.now()) {
  if (!s) return 0;
  const tramo = s.estado === 'activa' && s.tramoDesde ? Math.max(0, (ahora - Date.parse(s.tramoDesde)) / 1000) : 0;
  return Math.floor((s.acumuladoSeg ?? 0) + tramo);
}
export async function comenzarTrabajo(tareaId) {
  const id = nuevoId();
  const r = await escribir('comenzarTrabajo', { id, tareaId });
  return r ?? id;
}
export const pausarTrabajo = (sesionId) => escribir('pausarTrabajo', { sesionId });
export const continuarTrabajo = (sesionId) => escribir('continuarTrabajo', { sesionId });
export const terminarTrabajo = (sesionId) => escribir('terminarTrabajo', { sesionId });

// ───────────────────────────── Estado para el motor ESTRATEGA ─────────────────────────────

/**
 * Arma el estado que entiende el motor (camelCase) con datos reales:
 * mis tareas abiertas de la bandeja + las abiertas sin responsable de mis grupos + sus pasos, dependencias y responsables.
 */
export const estadoParaMotor = (op = {}) => conCopia('motor', () => leerEstadoParaMotor(op));
async function leerEstadoParaMotor({ ahora = new Date(), espacios = null } = {}) {
  const esp = espacios ?? await leerMisEspacios();
  // Todo lo que no depende entre sí va a la vez (en el celular cada ida y vuelta al servidor cuesta).
  // Personas: yo + integrantes de los grupos donde puedo asignar (nivel ≥ 30).
  const conGente = esp.filter((x) => !x.esPersonal && x.nivel >= 30);
  const [bandejas, apr, abiertasCrudas, gente, per] = await Promise.all([
    Promise.all(['vencidas', 'hoy', 'proximas'].map((g) => leerBandeja(g, { filtros: {}, cursor: null, limite: 200, ahora }))),
    leerBandeja('aprobaciones', { filtros: {}, cursor: null, limite: 50, ahora }),
    // Abiertas de los espacios (la base solo deja ver las de mis espacios), las más próximas primero.
    sb.from('tareas').select(COLS_TAREA).is('eliminada_en', null).in('estado', ABIERTOS)
      .order('fecha_limite', { ascending: true, nullsFirst: false }).limit(300),
    Promise.all(conGente.map((e) => leerIntegrantes(e.id))),
    miPerfil(),
  ]);
  const mias = new Set();
  for (const { filas } of bandejas) filas.forEach((f) => mias.add(f.tareaId));
  const aprobaciones = [...apr.filas];
  const abiertas = lista(ok(abiertasCrudas));
  const porId = new Map(abiertas.map((t) => [t.id, t]));
  const faltan = [...mias].filter((id) => !porId.has(id));
  if (faltan.length) (await enTrozos(faltan, (t) => sb.from('tareas').select(COLS_TAREA).in('id', t))).forEach((t) => porId.set(t.id, t));
  const ids = [...porId.keys()];

  const [asig, deps, ps] = ids.length ? await Promise.all([
    enTrozos(ids, (t) => sb.from('asignaciones').select('id,tarea_id,destino,usuario_id,equipo_id,papel,version').in('tarea_id', t).is('retirada_en', null)),
    enTrozos(ids, (t) => sb.from('dependencias_tarea').select('tarea_id,depende_de').in('tarea_id', t)),
    enTrozos(ids, (t) => sb.from('pasos_tarea').select('id,tarea_id,orden,texto,hecho').in('tarea_id', t)),
  ]) : [[], [], []];

  const RESP = new Set(['principal', 'secundario', 'colaborador']);
  const tareas = [...porId.values()].map((t) => {
    const a = asig.filter((x) => x.tarea_id === t.id);
    const responsables = [...new Set(a.filter((x) => x.destino === 'persona' && RESP.has(x.papel)).map((x) => x.usuario_id))];
    // Asignada a mi equipo o a todo el grupo (la bandeja lo sabe): cuenta como mía.
    if (mias.has(t.id) && !responsables.includes(yo)) responsables.push(yo);
    const c = clavesCamel(t);
    return {
      ...c,
      hora: c.hora ? String(c.hora).slice(0, 5) : undefined,
      fechaLimite: c.fechaLimite ?? undefined,
      criteriosTerminado: c.criteriosTerminado ? [c.criteriosTerminado] : [],
      responsables,
      asignaciones: a.map(clavesCamel),
      dependeDe: deps.filter((d) => d.tarea_id === t.id).map((d) => d.depende_de),
      pasos: ps.filter((p) => p.tarea_id === t.id).sort((x, y) => x.orden - y.orden).map((p) => ({ id: p.id, texto: p.texto, hecho: p.hecho })),
      tieneAsignacionDeGrupo: a.some((x) => x.destino !== 'persona' && RESP.has(x.papel)),
      esMia: mias.has(t.id) || responsables.includes(yo),
    };
  });

  const personas = new Map([[yo, { id: yo, nombre: 'Tú', espacios: [] }]]);
  conGente.forEach((e, i) => {
    for (const p of gente[i]) {
      if (!personas.has(p.usuarioId)) personas.set(p.usuarioId, { id: p.usuarioId, nombre: p.usuarioId === yo ? 'Tú' : p.nombre, espacios: [] });
      if (p.nivel >= 20) personas.get(p.usuarioId).espacios.push(e.id);
    }
  });
  return { usuarioId: yo, miNombre: per.nombre, tareas, personas: [...personas.values()], espacios: esp, aprobaciones };
}

// ───────────────────────────── Propuestas del Estratega ─────────────────────────────

/** Ids de propuestas ya decididas (para no volver a mostrarlas). */
export async function propuestasDecididas(ids) {
  if (!ids.length) return new Set();
  const f = await enTrozos(ids, (t) => sb.from('propuestas').select('id,estado').in('id', t));
  return new Set(f.filter((x) => x.estado !== 'pendiente').map((x) => x.id));
}
export const crearPropuestaServidor = (p) => rpc('crear_propuesta', {
  p_id: p.id, p_espacio: p.espacioId, p_tipo: p.tipo, p_titulo: String(p.titulo).slice(0, 200), p_porque: p.porque ?? null,
  p_acciones: p.acciones ?? [], p_tarea: p.tareaId ?? null, p_requiere_autorizacion: Boolean(p.requiereAutorizacion),
});
export async function decidirPropuesta(id, decision, { respuesta = null, motivo = null } = {}) {
  return rpc('decidir_propuesta', { p_id: id, p_decision: decision, p_respuesta: respuesta, p_motivo: motivo });
}
/** ¿A quién le toca decidir? (si requiere autorización, puede ser otra persona). */
export async function propuestaServidor(id) {
  const p = ok(await sb.from('propuestas').select('id,estado,decide,requiere_autorizacion,version').eq('id', id).maybeSingle());
  return p ? clavesCamel(p) : null;
}

/** Tareas abiertas de un grupo sin nadie a cargo (para el aviso «N tareas sin responsable»). */
export const tareasSinResponsable = (espacioId) => conCopia(`sin-responsable:${espacioId}`,
  async () => lista(await rpc('tareas_sin_responsable', { p_espacio: espacioId, p_limite: 200 })).map(clavesCamel));

/** Avisos de tiempo real perdidos: lo que cambió en mis espacios desde una fecha (página a página). */
export async function cambiosDesde(desde, cursor = null) {
  return lista(await rpc('cambios_desde', { p_desde: cursor ? null : desde, p_cursor: cursor, p_limite: 500 })).map(clavesCamel);
}

// ═════════════════════════════ Sin conexión ═════════════════════════════
// Copias: cada lectura buena se guarda en el teléfono; sin internet se devuelve la copia.
// Cola: los cambios (crear tarea, marcar paso, cambiar estado, comentar, sesiones de trabajo) se intentan en el acto;
// si no hay internet se guardan en orden y se envían al volver. Nada se pierde si se cierra la app.
// Conflicto (PT409): otra persona cambió la tarea antes; no se pisa: se guarda para que la persona elija.

const claveCopia = (c) => `${yo ?? 'nadie'}:${c}`;

/** Lee del servidor y guarda la copia; si no hay internet, devuelve la copia guardada. */
async function conCopia(clave, leerServidor, { sinCopia = null, meta = null } = {}) {
  if (copiasPrimero) { // abriendo la app: se pinta con lo guardado y luego se refresca desde el servidor
    const c = await local.leer('copias', claveCopia(clave)).catch(() => null);
    if (c) return c.v;
  }
  if (intentarServidor()) {
    await esperarCola();
    try {
      const v = await leerServidor();
      local.guardar('copias', claveCopia(clave), { v, cuando: Date.now(), meta }).catch(() => {});
      return v;
    } catch (e) {
      if (!esErrorDeRed(e)) throw e;
      marcarRed(false);
    }
  } else marcarRed(false);
  const c = await local.leer('copias', claveCopia(clave)).catch(() => null);
  if (c) return c.v;
  if (sinCopia) { const v = await sinCopia(); if (v !== undefined) return v; }
  const e = new Error('Sin conexión. Esto no se había abierto antes con internet en este teléfono, así que no hay copia guardada.');
  e.sinRed = true;
  throw e;
}

/** Sin copia de una tarea: se arma con lo que el motor ya tenía guardado de ella. */
async function detalleDesdeMotor(id) {
  const m = (await local.leer('copias', claveCopia('motor')).catch(() => null))?.v;
  const t = m?.tareas?.find((x) => x.id === id);
  if (!t) return undefined;
  const { pasos: ps = [], responsables: _r, asignaciones: _a, dependeDe: _d, esMia, tieneAsignacionDeGrupo: _g, ...tarea } = t;
  return {
    tarea: { ...tarea, criteriosTerminado: tarea.criteriosTerminado?.[0] ?? null },
    pasos: ps.map((p, i) => ({ ...p, orden: i + 1 })), subtareas: [], responsables: [], comentarios: [],
    acciones: new Set(esMia ? ['comentar', 'pasos', 'trabajar', 'cambiar_estado'] : ['comentar']),
  };
}

// ───────────── Cómo se envía cada cambio (todas las RPC son idempotentes con el id del teléfono) ─────────────
const ENVIAR = {
  async crearTarea(a) {
    await rpc('crear_tarea', { p_espacio: a.espacioId, p_titulo: a.titulo, p_datos: clavesSnake(a.datos ?? {}), p_id: a.id });
    for (let i = 0; i < (a.responsables ?? []).length; i++) {
      await rpc('asignar', { p_tarea: a.id, p_destino: 'persona', p_a: a.responsables[i], p_papel: i === 0 ? 'principal' : 'secundario', p_id: a.idsAsignacion?.[i] ?? null });
    }
    return a.id;
  },
  cambiarEstado: (a) => rpc('cambiar_estado_tarea', { p_id: a.id, p_estado: a.estado, p_motivo: a.motivo ?? null, p_version: a.version ?? null, p_forzar: Boolean(a.forzar) }),
  marcarPaso: (a) => rpc('marcar_paso', { p_id: a.pasoId, p_hecho: a.hecho }),
  comentar: (a) => rpc('comentar', { p_tarea: a.tareaId, p_texto: a.texto, p_id: a.id }),
  comenzarTrabajo: (a) => rpc('comenzar_trabajo', { p_tarea: a.tareaId, p_id: a.id }),
  pausarTrabajo: (a) => rpc('pausar_trabajo', { p_sesion: a.sesionId }),
  continuarTrabajo: (a) => rpc('continuar_trabajo', { p_sesion: a.sesionId }),
  async terminarTrabajo(a) {
    try { return await rpc('terminar_trabajo', { p_sesion: a.sesionId }); } catch (e) {
      if (/ya terminó/i.test(e.message ?? '')) return null; // ya se había enviado (se perdió la respuesta)
      throw e;
    }
  },
};
/** Lo que se le muestra a la persona sobre un cambio suyo. */
export function describirCambio(op) {
  const a = op?.args ?? {};
  const ESTADOS = { pendiente: 'Pendiente', en_progreso: 'En progreso', en_espera: 'En espera', bloqueada: 'Bloqueada', completada: 'Terminada', cancelada: 'Cancelada' };
  switch (op?.tipo) {
    case 'cambiarEstado': return `Pasarla a «${ESTADOS[a.estado] ?? a.estado}»${a.motivo ? ` (motivo: ${a.motivo})` : ''}`;
    case 'crearTarea': return `Crear la tarea «${a.titulo}»`;
    case 'marcarPaso': return a.hecho ? 'Marcar un paso como hecho' : 'Desmarcar un paso';
    case 'comentar': return `Comentar: «${a.texto}»`;
    case 'comenzarTrabajo': return 'Empezar a trabajar en ella';
    case 'pausarTrabajo': return 'Pausar el trabajo';
    case 'continuarTrabajo': return 'Seguir trabajando';
    case 'terminarTrabajo': return 'Terminar el tiempo de trabajo';
    default: return 'Un cambio';
  }
}

// ───────────── La cola ─────────────
const oyentesCola = new Set();
const oyentesConflicto = new Set();
/** fn({ pendientes, enviados?, errores? }) cada vez que la cola cambia o termina de enviarse. */
export const alCambiarCola = (fn) => { oyentesCola.add(fn); return () => oyentesCola.delete(fn); };
/** fn(conflicto) cuando el servidor no acepta un cambio porque otra persona cambió la tarea. */
export const alConflicto = (fn) => { oyentesConflicto.add(fn); return () => oyentesConflicto.delete(fn); };
const avisarCola = async (extra = {}) => {
  const pendientes = await cuantosEnCola();
  oyentesCola.forEach((fn) => { try { fn({ pendientes, ...extra }); } catch { /* nada */ } });
};

async function colaMia() {
  return (await local.todas('cola').catch(() => [])).map(([, v]) => v).filter((op) => op?.usuario === yo);
}
export const cuantosEnCola = async () => (yo ? (await colaMia()).length : 0);

/** Intenta el cambio en el acto; sin internet (o con cambios esperando delante) lo pone en la cola. */
async function escribir(tipo, args) {
  const op = { id: nuevoId(), tipo, args, usuario: yo, creada: new Date().toISOString() };
  if (intentarServidor() && !(await cuantosEnCola())) {
    try {
      return await ENVIAR[tipo](args);
    } catch (e) {
      if (e.code === 'PT409') throw await registrarConflicto(op, e);
      if (!esErrorDeRed(e)) throw e;
    }
  } else if (!intentarServidor()) marcarRed(false);
  await encolar(op);
  return undefined;
}

async function encolar(op) {
  await local.guardar('cola', op.id, op); // primero se guarda: si la app se cierra ahora, el cambio sigue ahí
  try { await aplicarEnCopias(op); } catch { /* la copia es solo para verlo; el cambio ya está guardado */ }
  await avisarCola();
  if (intentarServidor()) enviarCola().catch(() => {});
}

let enviando = null;
/** Envía la cola en orden. Devuelve { enviados, conflictos, errores, sinRed }. Una sola a la vez. */
export function enviarCola() {
  if (!enviando) enviando = procesarCola().finally(() => { enviando = null; });
  return enviando;
}
/** Antes de leer del servidor se espera a que salgan los cambios pendientes (máximo 8 s). */
async function esperarCola() {
  if (!enviando) return;
  await Promise.race([enviando.catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
}

async function procesarCola() {
  const r = { enviados: 0, conflictos: [], errores: [], sinRed: false };
  if (!yo) return r;
  for (let vueltas = 0; vueltas < 1000; vueltas++) {
    const [op] = await colaMia();
    if (!op) break;
    try {
      await ENVIAR[op.tipo](op.args);
      await local.borrar('cola', op.id);
      r.enviados++;
    } catch (e) {
      if (esErrorDeRed(e)) { r.sinRed = true; break; }
      if (e.code === '28000' || /JWT|PGRST30/i.test(`${e.code ?? ''} ${e.message ?? ''}`)) { r.sinRed = true; break; } // sesión por renovar: luego
      if (e.code === 'PT409') {
        if (!(await yaEstaba(op))) r.conflictos.push(await registrarConflicto(op, e, false));
        await local.borrar('cola', op.id);
        continue;
      }
      // El servidor dijo que no (permiso, datos inválidos…): no saldrá nunca; se quita y se avisa.
      await local.borrar('cola', op.id);
      r.errores.push({ op, mensaje: e.message, descripcion: describirCambio(op) });
    }
  }
  await avisarCola({ enviados: r.enviados, errores: r.errores, conflictos: r.conflictos.length });
  return r;
}

/** ¿El cambio ya había llegado antes (se perdió la respuesta)? */
async function yaEstaba(op) {
  if (op.tipo !== 'cambiarEstado') return false;
  try { return (await tarea(op.args.id))?.estado === op.args.estado; } catch { return false; }
}

// ───────────── Conflictos ─────────────
async function registrarConflicto(op, e, avisarAhora = true) {
  let actual = null;
  const tareaId = op.args.id ?? op.args.tareaId;
  try { actual = tareaId ? await tarea(tareaId) : null; } catch { actual = null; }
  let quien = null;
  try {
    const [h] = tareaId ? await historial(tareaId) : [];
    if (h && h.actor !== yo) quien = h.actorNombre;
  } catch { quien = null; }
  const c = { id: op.id, op, actual, quien, cuando: new Date().toISOString() };
  await local.guardar('conflictos', op.id, c);
  oyentesConflicto.forEach((fn) => { try { fn(c); } catch { /* nada */ } });
  const err = new Error('Otra persona cambió esta tarea.');
  err.code = 'CONFLICTO';
  return avisarAhora ? err : c;
}
/** Conflictos sin resolver de esta persona. */
export async function conflictos() {
  return (await local.todas('conflictos').catch(() => [])).map(([, v]) => v).filter((c) => c?.op?.usuario === yo);
}
/**
 * La persona eligió: 'suyo' = se queda lo que hizo la otra persona (mi cambio se descarta);
 * 'mio' = se aplica mi cambio encima de la versión actual.
 */
export async function resolverConflicto(id, eleccion) {
  const c = await local.leer('conflictos', id);
  if (!c) return;
  const args = { ...c.op.args };
  if (eleccion === 'mio' && 'version' in args) args.version = (await tarea(args.id))?.version ?? null; // si esto falla, el conflicto sigue ahí
  await local.borrar('conflictos', id);
  if (eleccion === 'mio') await escribir(c.op.tipo, args);
}

// ───────────── Ver los cambios de la cola en las copias (para verlos sin internet) ─────────────
async function cambiarCopias(prefijo, fn) {
  const base = claveCopia(prefijo);
  for (const [k, c] of await local.todas('copias')) {
    if (!k.startsWith(base) || !c) continue;
    if (fn(c.v, c.meta ?? {}, k) !== false) await local.guardar('copias', k, c);
  }
}
const ahoraISO = () => new Date().toISOString();
const ABIERTA = (e) => !['completada', 'cancelada'].includes(e);

async function aplicarEnCopias(op) {
  const a = op.args;
  if (op.tipo === 'marcarPaso') {
    await cambiarCopias('detalle:', (d) => {
      const p = d?.pasos?.find((x) => x.id === a.pasoId);
      if (!p) return false;
      p.hecho = a.hecho; p.hechoEn = a.hecho ? ahoraISO() : null;
      return true;
    });
    await cambiarCopias('motor', (m) => {
      let hubo = false;
      for (const t of m?.tareas ?? []) for (const p of t.pasos ?? []) if (p.id === a.pasoId) { p.hecho = a.hecho; hubo = true; }
      return hubo;
    });
  } else if (op.tipo === 'cambiarEstado') {
    await cambiarCopias('detalle:', (d) => {
      let hubo = false;
      if (d?.tarea?.id === a.id) { d.tarea.estado = a.estado; if (a.estado === 'completada') d.tarea.progreso = 100; hubo = true; }
      for (const s of d?.subtareas ?? []) if (s.id === a.id) { s.estado = a.estado; hubo = true; }
      return hubo;
    });
    await cambiarCopias('bandeja:', (b, meta) => {
      const antes = b?.filas?.length ?? 0;
      if (!b?.filas) return false;
      if (!ABIERTA(a.estado) && meta.grupo !== 'completadas') b.filas = b.filas.filter((f) => f.tareaId !== a.id);
      let hubo = b.filas.length !== antes;
      for (const f of b.filas) if (f.tareaId === a.id) { f.estado = a.estado; hubo = true; }
      return hubo;
    });
    await cambiarCopias('entre:', (filas) => {
      let hubo = false;
      for (const f of filas ?? []) if (f.tareaId === a.id) { f.estado = a.estado; hubo = true; }
      return hubo;
    });
    await cambiarCopias('motor', (m) => {
      const t = m?.tareas?.find((x) => x.id === a.id);
      if (!t) return false;
      if (ABIERTA(a.estado)) t.estado = a.estado; else m.tareas = m.tareas.filter((x) => x.id !== a.id);
      return true;
    });
  } else if (op.tipo === 'comentar') {
    await cambiarCopias(`detalle:${a.tareaId}`, (d) => {
      if (!d?.comentarios) return false;
      d.comentarios.push({ id: a.id, autor: yo, autorNombre: 'Tú', texto: a.texto, tipo: 'normal', creadoEn: ahoraISO(), pendiente: true });
      return true;
    });
  } else if (op.tipo === 'crearTarea') {
    await crearEnCopias(a);
  } else if (op.tipo === 'comenzarTrabajo') {
    const ahora = ahoraISO();
    await cambiarCopias('sesion:', (s) => {
      if (!s || s.estado !== 'activa') return false;
      s.acumuladoSeg = Math.floor((s.acumuladoSeg ?? 0) + Math.max(0, (Date.now() - Date.parse(s.tramoDesde)) / 1000));
      s.estado = 'pausada'; s.tramoDesde = null;
      return true;
    });
    await local.guardar('copias', claveCopia(`sesion:${a.tareaId}`), { v: { id: a.id, estado: 'activa', iniciadaEn: ahora, tramoDesde: ahora, acumuladoSeg: 0, version: 1 }, cuando: Date.now() });
    await local.guardar('copias', claveCopia('sesion-activa'), { v: { id: a.id, tareaId: a.tareaId, estado: 'activa', tramoDesde: ahora, acumuladoSeg: 0 }, cuando: Date.now() });
    await cambiarCopias(`detalle:${a.tareaId}`, (d) => {
      if (d?.tarea?.estado !== 'pendiente') return false;
      d.tarea.estado = 'en_progreso';
      return true;
    });
  } else if (['pausarTrabajo', 'continuarTrabajo', 'terminarTrabajo'].includes(op.tipo)) {
    const cambiar = (s) => {
      if (!s || s.id !== a.sesionId) return false;
      if (s.estado === 'activa' && op.tipo !== 'continuarTrabajo') {
        s.acumuladoSeg = Math.floor((s.acumuladoSeg ?? 0) + Math.max(0, (Date.now() - Date.parse(s.tramoDesde)) / 1000));
        s.estado = 'pausada'; s.tramoDesde = null;
      } else if (op.tipo === 'continuarTrabajo' && s.estado === 'pausada') { s.estado = 'activa'; s.tramoDesde = ahoraISO(); }
      return true;
    };
    for (const [k, c] of await local.todas('copias')) {
      if (!k.startsWith(claveCopia('sesion')) || !cambiar(c?.v)) continue;
      if (op.tipo === 'terminarTrabajo') c.v = null;
      await local.guardar('copias', k, c);
    }
  }
}

/** Una tarea creada sin internet aparece en la bandeja, en el motor y con su propio detalle. */
async function crearEnCopias(a) {
  const d = a.datos ?? {};
  const ahora = ahoraISO();
  const t = {
    id: a.id, espacioId: a.espacioId, equipoId: null, tareaPadreId: d.tareaPadreId ?? null, titulo: a.titulo, descripcion: d.descripcion ?? null,
    categoria: d.categoria ?? null, fechaLimite: d.fechaLimite ?? null, hora: d.hora ?? null, prioridad: d.prioridad ?? 'normal', estado: 'pendiente',
    motivoEstado: null, modoCompletar: 'cualquiera', requiereAprobacion: false, progreso: 0, partesTotal: 0, partesHechas: 0, tiempoRealMin: 0,
    duracionEstimadaMin: d.duracionEstimadaMin ?? null, importancia: null, consecuenciaRetraso: 'ninguna', esObligatoria: Boolean(d.esObligatoria),
    objetivoId: null, criteriosTerminado: null, creadaPor: yo, creadaEn: ahora, actualizadaEn: ahora, completadaEn: null, eliminadaEn: null, version: 1,
  };
  const nombres = new Map();
  const integ = (await local.leer('copias', claveCopia(`integrantes:${a.espacioId}`)).catch(() => null))?.v ?? [];
  integ.forEach((p) => nombres.set(p.usuarioId, p.nombre));
  const responsablesT = (a.responsables ?? []).map((u, i) => ({ usuarioId: u, nombre: u === yo ? 'Tú' : nombres.get(u) ?? 'Integrante', papeles: [i === 0 ? 'principal' : 'secundario'], parte: null }));
  await local.guardar('copias', claveCopia(`detalle:${a.id}`), {
    v: { tarea: t, pasos: [], subtareas: [], responsables: responsablesT, comentarios: [], acciones: new Set(['comentar', 'pasos', 'trabajar', 'cambiar_estado']) },
    cuando: Date.now(),
  });
  if (t.tareaPadreId) {
    await cambiarCopias(`detalle:${t.tareaPadreId}`, (p) => {
      if (!p?.subtareas) return false;
      p.subtareas.push({ id: t.id, titulo: t.titulo, estado: t.estado, fechaLimite: t.fechaLimite, hora: t.hora, progreso: 0, version: 1 });
      return true;
    });
    return;
  }
  const mia = !a.responsables?.length || a.responsables.includes(yo);
  if (!mia) return;
  const hoy = fechaLocalISO();
  const grupo = !t.fechaLimite ? 'proximas' : t.fechaLimite < hoy ? 'vencidas' : t.fechaLimite === hoy ? 'hoy' : 'proximas';
  const fila = {
    tareaId: t.id, espacioId: t.espacioId, titulo: t.titulo, estado: t.estado, prioridad: t.prioridad, fechaLimite: t.fechaLimite, hora: t.hora,
    progreso: 0, partesHechas: 0, partesTotal: 0, misPapeles: ['principal'], miParte: null, compartida: (a.responsables?.length ?? 0) > 1,
    bloqueadaPorDependencia: false, aprobacionId: null, version: 1, categoria: t.categoria, descripcion: t.descripcion, cursor: null,
  };
  const deEspacio = (f) => !f?.espacio || f.espacio === t.espacioId;
  await cambiarCopias(`bandeja:${grupo}:`, (b, meta) => {
    if (!b?.filas || meta.cursor || !deEspacio(meta.filtros)) return false;
    b.filas.unshift({ ...fila });
    return true;
  });
  await cambiarCopias('conteos:', (c, meta) => {
    if (!c || !deEspacio(meta.filtros) || grupo === 'proximas' && !t.fechaLimite) return false;
    c[grupo] = (c[grupo] ?? 0) + 1;
    return true;
  });
  await cambiarCopias('motor', (m) => {
    if (!m?.tareas) return false;
    m.tareas.push({ ...t, hora: t.hora ? String(t.hora).slice(0, 5) : undefined, fechaLimite: t.fechaLimite ?? undefined, criteriosTerminado: [],
      responsables: a.responsables?.length ? [...a.responsables] : [yo], asignaciones: [], dependeDe: [], pasos: [], tieneAsignacionDeGrupo: false, esMia: true });
    return true;
  });
}
