// Capa de datos: TODO lo que la app lee o escribe pasa por aquí.
// - Lee las tablas (RLS decide qué ve cada quien) y escribe SOLO con las funciones RPC del servidor.
// - Traduce snake_case (base) ↔ camelCase (app y motor ESTRATEGA).
// - No inventa datos: si algo no existe, devuelve listas vacías.
import { clavesCamel, clavesSnake, contrasenaAleatoria, fechaLocalISO, horaLocal, nuevoId } from './util.mjs';
import { SUPABASE_URL, SUPABASE_CLAVE_ANON } from './config.mjs';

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

/** Lanza el error de Supabase (con su código) o devuelve los datos. */
function ok(r) {
  if (r.error) {
    const e = new Error(r.error.message ?? 'Error del servidor');
    e.code = r.error.code; e.detalle = r.error.details ?? r.error.detail;
    throw e;
  }
  return r.data;
}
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
  const { data } = await sb.auth.getSession();
  yo = data?.session?.user?.id ?? null;
  return data?.session ?? null;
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
  yo = null;
}

// Autenticador (TOTP)
export async function iniciarAutenticador() {
  const [fila] = lista(await rpc('iniciar_autenticador'));
  if (!fila?.url) throw new Error('El servidor no devolvió el código QR.');
  return { secreto: fila.secreto, url: fila.url };
}
export const confirmarAutenticador = async (codigo) => Boolean(await rpc('confirmar_autenticador', { p_codigo: String(codigo).replace(/\D/g, '') }));
export const desactivarAutenticador = async (codigo) => Boolean(await rpc('desactivar_autenticador', { p_codigo: String(codigo).replace(/\D/g, '') }));
export async function estadoAutenticador() {
  const [f] = lista(await rpc('estado_autenticador'));
  return { activo: Boolean(f?.activo), pendiente: Boolean(f?.pendiente), activadoEn: f?.activado_en ?? null };
}

// ───────────────────────────── Perfil, espacios, grupos ─────────────────────────────

export async function miPerfil() {
  const d = ok(await sb.from('perfiles').select('id,nombre,telefono').eq('id', yo).maybeSingle());
  return d ? clavesCamel(d) : { id: yo, nombre: '' };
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
export async function misEspacios() {
  const mios = lista(ok(await sb.from('miembros').select('espacio_id,rol').eq('usuario_id', yo).eq('estado', 'activo')));
  if (!mios.length) return [];
  const rol = new Map(mios.map((m) => [m.espacio_id, m.rol]));
  const esp = await enTrozos([...rol.keys()], (t) => sb.from('espacios').select('id,nombre,tipo,es_personal,dueno,archivado_en,descripcion').in('id', t));
  const NIVEL = { propietario: 60, administrador: 50, coordinador: 40, responsable: 30, colaborador: 20, observador: 10 };
  return esp.filter((e) => !e.archivado_en).map((e) => ({ ...clavesCamel(e), miRol: rol.get(e.id), nivel: NIVEL[rol.get(e.id)] ?? 0 }))
    .sort((a, b) => (b.esPersonal - a.esPersonal) || a.nombre.localeCompare(b.nombre, 'es'));
}

export async function integrantes(espacioId) {
  const m = lista(ok(await sb.from('miembros').select('usuario_id,rol,estado,unido_en').eq('espacio_id', espacioId).eq('estado', 'activo')));
  const nom = await nombres(m.map((x) => x.usuario_id));
  const NIVEL = { propietario: 60, administrador: 50, coordinador: 40, responsable: 30, colaborador: 20, observador: 10 };
  return m.map((x) => ({ usuarioId: x.usuario_id, nombre: nom.get(x.usuario_id) ?? 'Sin nombre', rol: x.rol, nivel: NIVEL[x.rol] ?? 0, unidoEn: x.unido_en }))
    .sort((a, b) => b.nivel - a.nivel || a.nombre.localeCompare(b.nombre, 'es'));
}

export const crearGrupo = (nombre, tipo, descripcion = null) => rpc('crear_espacio', { p_nombre: nombre, p_tipo: tipo, p_descripcion: descripcion });
export const cambiarRol = (espacioId, usuarioId, rol) => rpc('cambiar_rol', { p_espacio: espacioId, p_usuario: usuarioId, p_rol: rol });
export const retirarIntegrante = (espacioId, usuarioId) => rpc('retirar_miembro', { p_espacio: espacioId, p_usuario: usuarioId });

export async function equipos(espacioId) {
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
export async function bandeja(grupo, { filtros = {}, cursor = null, limite = 30, ahora = new Date() } = {}) {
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
export async function conteos(ahora = new Date(), filtros = {}) {
  return (await rpc('mis_responsabilidades_conteos', { p_hoy: fechaLocalISO(ahora), p_ahora: horaLocal(ahora), p_filtros: clavesSnake(filtros) })) ?? {};
}

/** Tareas con fecha entre dos días (para el calendario): lo mío de la bandeja, sin repetir. */
export async function tareasEntre(desde, hasta, ahora = new Date()) {
  const filtros = { desde, hasta };
  const vistas = new Map();
  for (const g of ['vencidas', 'hoy', 'proximas', 'completadas']) {
    const { filas } = await bandeja(g, { filtros, limite: 200, ahora });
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

/** Todo el detalle de una tarea en una llamada. */
export async function detalleTarea(id) {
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
  const tid = await rpc('crear_tarea', { p_espacio: espacioId, p_titulo: String(titulo).trim(), p_datos: clavesSnake(soloPermitidos(datos)), p_id: id });
  if (!esPersonal) {
    const personas = resp.length ? resp : [yo];
    for (let i = 0; i < personas.length; i++) {
      await rpc('asignar', { p_tarea: tid, p_destino: 'persona', p_a: personas[i], p_papel: i === 0 ? 'principal' : 'secundario' });
    }
  }
  return tid;
}
export const editarTarea = (id, version, cambios) => rpc('editar_tarea', { p_id: id, p_version: version, p_cambios: clavesSnake(soloPermitidos(cambios)) });
export const cambiarEstado = (id, estado, { motivo = null, version = null, forzar = false } = {}) =>
  rpc('cambiar_estado_tarea', { p_id: id, p_estado: estado, p_motivo: motivo, p_version: version, p_forzar: forzar });
export const asignar = (tareaId, destino, a, papel = 'principal') => rpc('asignar', { p_tarea: tareaId, p_destino: destino, p_a: a, p_papel: papel });
export const reasignar = (asignacionId, nuevo, version = null) => rpc('reasignar', { p_asignacion: asignacionId, p_nuevo: nuevo, p_version: version });
export const quitarAsignacion = (asignacionId, version = null) => rpc('quitar_asignacion', { p_asignacion: asignacionId, p_version: version });
export const comentar = (tareaId, texto) => rpc('comentar', { p_tarea: tareaId, p_texto: String(texto).trim(), p_id: nuevoId() });
export const marcarMiParte = (tareaId, hecha = true) => rpc('marcar_mi_parte', { p_tarea: tareaId, p_hecha: hecha });
export const solicitarAprobacion = (tareaId) => rpc('solicitar_aprobacion', { p_tarea: tareaId, p_id: nuevoId() });
export const resolverAprobacion = (aprobacionId, decision, motivo = null) => rpc('resolver_aprobacion', { p_aprobacion: aprobacionId, p_decision: decision, p_motivo: motivo });
export const agregarPaso = (tareaId, texto, id = nuevoId()) => rpc('agregar_paso', { p_tarea: tareaId, p_texto: String(texto).trim(), p_id: id });
export const marcarPaso = (pasoId, hecho = true) => rpc('marcar_paso', { p_id: pasoId, p_hecho: hecho });
export const agregarDependencia = (tareaId, dependeDe) => rpc('agregar_dependencia', { p_tarea: tareaId, p_depende_de: dependeDe });

// ───────────────────────────── Sesiones de trabajo (cronómetro) ─────────────────────────────

/** Mi sesión abierta (activa o en pausa) de una tarea, o null. */
export async function sesionDeTrabajo(tareaId) {
  const s = ok(await sb.from('sesiones_trabajo').select('id,estado,iniciada_en,tramo_desde,acumulado_seg,version')
    .eq('tarea_id', tareaId).eq('usuario_id', yo).neq('estado', 'terminada').maybeSingle());
  return s ? clavesCamel(s) : null;
}
/** Mi sesión activa en cualquier tarea (para el aviso «Estás trabajando en…»). */
export async function sesionActiva() {
  const s = ok(await sb.from('sesiones_trabajo').select('id,tarea_id,estado,tramo_desde,acumulado_seg').eq('usuario_id', yo).eq('estado', 'activa').maybeSingle());
  return s ? clavesCamel(s) : null;
}
/** Segundos trabajados en la sesión hasta `ahora`. */
export function segundosDeSesion(s, ahora = Date.now()) {
  if (!s) return 0;
  const tramo = s.estado === 'activa' && s.tramoDesde ? Math.max(0, (ahora - Date.parse(s.tramoDesde)) / 1000) : 0;
  return Math.floor((s.acumuladoSeg ?? 0) + tramo);
}
export const comenzarTrabajo = (tareaId) => rpc('comenzar_trabajo', { p_tarea: tareaId, p_id: nuevoId() });
export const pausarTrabajo = (sesionId) => rpc('pausar_trabajo', { p_sesion: sesionId });
export const continuarTrabajo = (sesionId) => rpc('continuar_trabajo', { p_sesion: sesionId });
export const terminarTrabajo = (sesionId) => rpc('terminar_trabajo', { p_sesion: sesionId });

// ───────────────────────────── Estado para el motor ESTRATEGA ─────────────────────────────

/**
 * Arma el estado que entiende el motor (camelCase) con datos reales:
 * mis tareas abiertas de la bandeja + las abiertas sin responsable de mis grupos + sus pasos, dependencias y responsables.
 */
export async function estadoParaMotor({ ahora = new Date(), espacios = null } = {}) {
  const esp = espacios ?? await misEspacios();
  const mias = new Set();
  const aprobaciones = [];
  for (const g of ['vencidas', 'hoy', 'proximas']) {
    const { filas } = await bandeja(g, { limite: 200, ahora });
    filas.forEach((f) => mias.add(f.tareaId));
  }
  {
    const { filas } = await bandeja('aprobaciones', { limite: 50, ahora });
    aprobaciones.push(...filas);
  }
  // Abiertas de los espacios (la base solo deja ver las de mis espacios), las más próximas primero.
  const abiertas = lista(ok(await sb.from('tareas').select(COLS_TAREA).is('eliminada_en', null).in('estado', ABIERTOS)
    .order('fecha_limite', { ascending: true, nullsFirst: false }).limit(300)));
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

  // Personas: yo + integrantes de los grupos donde puedo asignar (nivel ≥ 30).
  const personas = new Map([[yo, { id: yo, nombre: 'Tú', espacios: [] }]]);
  for (const e of esp.filter((x) => !x.esPersonal && x.nivel >= 30)) {
    for (const p of await integrantes(e.id)) {
      if (!personas.has(p.usuarioId)) personas.set(p.usuarioId, { id: p.usuarioId, nombre: p.usuarioId === yo ? 'Tú' : p.nombre, espacios: [] });
      if (p.nivel >= 20) personas.get(p.usuarioId).espacios.push(e.id);
    }
  }
  const per = await miPerfil();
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
export const tareasSinResponsable = async (espacioId) => lista(await rpc('tareas_sin_responsable', { p_espacio: espacioId, p_limite: 200 })).map(clavesCamel);
