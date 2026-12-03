// Capa de datos de la FASE 3: listas de compras, notas y recordatorios.
// Mismas reglas que datos.mjs (las tareas):
// - Lee las tablas (la RLS decide qué ve cada quien) y escribe SOLO con las funciones RPC de 0005.
// - Traduce snake_case (base) ↔ camelCase (app). No inventa datos.
// - Sin internet: cada lectura buena se guarda en el teléfono (js/local-fase3.mjs) y, sin red, se devuelve esa copia.
//   Los cambios de todos los días (agregar producto, marcar comprado / no hay / desmarcar, crear o editar nota,
//   comentar, crear lista o recordatorio, completar o posponer) van a una cola que se envía EN ORDEN al volver la red.
//   Los ids los hace el teléfono (UUIDv7, nuevoId) y las RPC son idempotentes: reenviar no duplica.
// - Conflicto (PT409): otra persona cambió lo mismo antes. No se pisa nada: se guarda para que la persona elija.
// - Usa la sesión y el cliente de datos.mjs (iniciarDatos / sesionActual se llaman allá, una sola vez).
import * as datos from './datos.mjs';
import * as local from './local-fase3.mjs';
import { clavesCamel, clavesSnake, nuevoId, esErrorDeRed, mensajeError } from './util.mjs';

const sb = () => datos.cliente();
const yo = () => datos.miId();

// ───────────────────────────── Errores (en español) ─────────────────────────────

/** Convierte el error de Supabase en un Error con mensaje en español, su código y (si es PT409) la versión actual. */
function errorDe(x) {
  const e = new Error(x?.message ?? 'Error del servidor');
  e.code = x?.code; e.detalle = x?.details ?? x?.detail;
  if (esErrorDeRed(e)) {
    e.sinRed = true;
    e.message = 'Sin conexión con el servidor. Revisa el internet.';
  } else if (['28000', 'PGRST202', '42P01', 'PGRST205'].includes(e.code) || /Could not find the function/i.test(e.message)) {
    e.message = mensajeError(e);
  } else if (e.code === 'PT409') {
    try { e.versionActual = JSON.parse(e.detalle)?.version_actual ?? null; } catch { e.versionActual = null; }
  }
  return e;
}
function ok(r) {
  if (r.error) {
    const e = errorDe(r.error);
    datos.anotarRed?.(!e.sinRed);
    throw e;
  }
  datos.anotarRed?.(true);
  return r.data;
}
const rpc = async (nombre, args = {}) => ok(await sb().rpc(nombre, args));
const lista = (d) => (Array.isArray(d) ? d : d == null ? [] : [d]);
const intentarServidor = () => globalThis.navigator?.onLine !== false;
const num = (v) => (v == null || v === '' ? null : Number(v));
const ahoraISO = () => new Date().toISOString();
const soloDe = (permitidos, d) => clavesSnake(Object.fromEntries(Object.entries(d ?? {}).filter(([k, v]) => permitidos.includes(k) && v !== undefined)));

// ═════════════════════════════ LISTAS DE COMPRAS ═════════════════════════════

export const TIPOS_LISTA = [
  ['supermercado', 'Supermercado'], ['farmacia', 'Farmacia'], ['hogar', 'Hogar'], ['materiales', 'Materiales'],
  ['repuestos', 'Repuestos'], ['oficina', 'Oficina'], ['otra', 'Otra'],
];
export const ESTADO_PRODUCTO = { pendiente: 'Pendiente', comprado: 'Comprado', no_hay: 'No hay' };
const COLS_LISTA = 'id,espacio_id,tipo,nombre,creada_por,creada_en,actualizada_en,archivada_en,version';
const CAMPOS_PRODUCTO = ['cantidad', 'unidad', 'precioEstimado', 'categoria', 'observaciones', 'responsable'];
const TOTALES_CERO = { productos: 0, pendientes: 0, comprados: 0, noHay: 0, totalEstimado: 0, estimadoPendiente: 0, estimadoComprados: 0, totalReal: 0, diferencia: 0, compradosSinPrecio: 0 };

/**
 * Mis listas de un espacio (o de todos mis espacios si espacioId es null), las más recientes primero.
 * @returns {Promise<Array<{id, espacioId, tipo, nombre, creadaPor, actualizadaEn, archivadaEn, version}>>}
 */
export function misListas(espacioId = null, { archivadas = false } = {}) {
  return conCopia(`listas:${espacioId ?? 'todas'}:${archivadas ? 'archivadas' : 'activas'}`, async () => {
    let q = sb().from('listas').select(COLS_LISTA);
    if (espacioId) q = q.eq('espacio_id', espacioId);
    if (!archivadas) q = q.is('archivada_en', null);
    const filas = lista(ok(await q.order('actualizada_en', { ascending: false }).limit(300))).map(clavesCamel);
    return archivadas ? filas.filter((l) => l.archivadaEn) : filas;
  }, { meta: { espacioId, archivadas } });
}

/**
 * Abre una lista: sus datos, una página de productos (en el orden en que se agregaron) y los totales.
 * Página siguiente: abrirLista(id, { despuesDe: resultado.siguiente }). `estado` filtra (pendiente | comprado | no_hay).
 * @returns {Promise<{lista, productos, totales, siguiente: number|null}>}
 */
export function abrirLista(listaId, { estado = null, despuesDe = null, limite = 100 } = {}) {
  return conCopia(`lista:${listaId}:${estado ?? ''}:${despuesDe ?? ''}:${limite}`, async () => {
    const [l, filas, tot] = await Promise.all([
      sb().from('listas').select(COLS_LISTA).eq('id', listaId).maybeSingle().then(ok),
      rpc('productos_de_lista', { p_lista: listaId, p_estado: estado, p_despues_de: despuesDe, p_limite: limite }),
      rpc('totales_lista', { p_lista: listaId }),
    ]);
    const ps = lista(filas);
    const nom = await datos.nombres(ps.flatMap((p) => [p.responsable, p.comprado_por]).filter(Boolean));
    return {
      lista: l ? clavesCamel(l) : null,
      productos: ps.map((p) => productoApp(p, nom)),
      totales: totalesApp(lista(tot)[0]),
      siguiente: ps.length === limite ? ps.at(-1).orden : null,
    };
  }, { meta: { listaId, estado, despuesDe } });
}

/** Solo los totales de una lista (estimado vs real; precios por unidad × cantidad). */
export const totalesLista = (listaId) => conCopia(`totales:${listaId}`, async () => totalesApp(lista(await rpc('totales_lista', { p_lista: listaId }))[0]));

function productoApp(p, nom = new Map()) {
  const c = clavesCamel(p);
  return {
    ...c, cantidad: num(c.cantidad) ?? 1, precioEstimado: num(c.precioEstimado), precioReal: num(c.precioReal), orden: num(c.orden),
    responsableNombre: c.responsable ? (c.responsable === yo() ? 'Tú' : nom.get(c.responsable) ?? 'Integrante') : null,
    compradoPorNombre: c.compradoPor ? (c.compradoPor === yo() ? 'Tú' : nom.get(c.compradoPor) ?? 'Integrante') : null,
  };
}
function totalesApp(t) {
  const c = clavesCamel(t ?? {});
  return Object.fromEntries(Object.keys(TOTALES_CERO).map((k) => [k, num(c[k]) ?? 0]));
}

/** Crea una lista (responsable o más). Funciona sin internet. @returns {Promise<string>} id */
export async function crearLista({ espacioId, nombre, tipo = 'supermercado', id = nuevoId() }) {
  await escribir('crearLista', { id, espacioId, nombre: String(nombre ?? '').trim(), tipo });
  return id;
}
/** Cambia nombre y/o tipo. Devuelve la versión nueva. PT409 si alguien la cambió antes (e.versionActual). */
export const editarLista = (id, version, cambios) => rpc('editar_lista', { p_id: id, p_version: version, p_cambios: soloDe(['nombre', 'tipo'], cambios) });
/** Archiva (o desarchiva con archivar:false). */
export const archivarLista = (id, { archivar = true, version = null } = {}) => rpc('archivar_lista', { p_id: id, p_archivar: archivar, p_version: version });
/** Copia la lista con sus productos como PENDIENTES (sin precio real ni quién compró). Repetir con el mismo id no duplica. */
export const duplicarLista = (listaId, { nombre = null, id = nuevoId() } = {}) => rpc('duplicar_lista', { p_lista: listaId, p_nombre: nombre, p_id: id });

/** Agrega un producto (responsable o más). datos: { cantidad, unidad, precioEstimado, categoria, observaciones, responsable }. Funciona sin internet. */
export async function agregarProducto(listaId, nombre, datosProducto = {}, id = nuevoId()) {
  await escribir('agregarProducto', { id, listaId, nombre: String(nombre ?? '').trim(), datos: soloDe(CAMPOS_PRODUCTO, datosProducto) });
  return id;
}
/** Edita un producto (no el estado; tampoco quién lo compra: eso es asignarResponsableProducto). Devuelve la versión nueva. */
export const editarProducto = (id, version, cambios) => rpc('editar_producto', { p_id: id, p_version: version, p_cambios: soloDe([...CAMPOS_PRODUCTO.filter((k) => k !== 'responsable'), 'nombre', 'precioReal'], cambios) });
/** Quita un producto de la lista (borrado suave). */
export const quitarProducto = (id, version = null) => rpc('quitar_producto', { p_id: id, p_version: version });
/** Marca comprado: el servidor registra QUIÉN y CUÁNDO. precioReal es por unidad (opcional). Funciona sin internet. */
export const marcarComprado = (id, { precioReal = null, version = null } = {}) => escribir('marcarComprado', { id, precioReal: num(precioReal), version });
/** Marca «no hay». Funciona sin internet. */
export const marcarNoHay = (id, { version = null } = {}) => escribir('marcarNoHay', { id, version });
/** Vuelve a pendiente (borra quién lo compró y el precio real). Funciona sin internet. */
export const desmarcarProducto = (id, { version = null } = {}) => escribir('desmarcarProducto', { id, version });
/** Quién compra el producto (coordinador o más); usuarioId null = nadie. */
export const asignarResponsableProducto = (id, usuarioId, version = null) => rpc('asignar_responsable_producto', { p_id: id, p_usuario: usuarioId, p_version: version });

// ═════════════════════════════ NOTAS ═════════════════════════════

const COLS_NOTA = 'id,espacio_id,titulo,contenido,etiquetas,categoria,responsable,fijada,tarea_id,creada_por,creada_en,actualizada_en,version';
const CAMPOS_NOTA = ['contenido', 'etiquetas', 'categoria', 'responsable', 'fijada'];
const normalEtiqueta = (t) => String(t ?? '').trim().toLowerCase();
/** Escapa % y _ para buscar el texto tal cual con ilike. */
const paraLike = (t) => String(t).replace(/[\\%_]/g, (c) => `\\${c}`);
const ordenNotas = (a, b) => (b.fijada - a.fijada) || String(b.actualizadaEn).localeCompare(String(a.actualizadaEn));
function coincideNota(n, { buscar, etiqueta } = {}) {
  if (buscar && !String(n.titulo ?? '').toLocaleLowerCase('es').includes(String(buscar).trim().toLocaleLowerCase('es'))) return false;
  if (etiqueta && !(n.etiquetas ?? []).includes(normalEtiqueta(etiqueta))) return false;
  return true;
}

/**
 * Notas de un espacio (o de todos si espacioId es null): fijadas primero y luego las más recientes.
 * buscar: parte del título (sin importar mayúsculas). etiqueta: una etiqueta exacta.
 * Sin internet: si esa búsqueda no tiene copia, se busca dentro de la copia de todas las notas del espacio.
 */
export function notas(espacioId = null, { buscar = '', etiqueta = null, limite = 100 } = {}) {
  const b = String(buscar ?? '').trim();
  const et = etiqueta ? normalEtiqueta(etiqueta) : null;
  const filtro = { buscar: b, etiqueta: et };
  return conCopia(`notas:${espacioId ?? 'todas'}:${b}:${et ?? ''}:${limite}`, async () => {
    let q = sb().from('notas').select(COLS_NOTA).is('eliminada_en', null);
    if (espacioId) q = q.eq('espacio_id', espacioId);
    if (b) q = q.ilike('titulo', `%${paraLike(b)}%`);
    if (et) q = q.contains('etiquetas', [et]);
    const filas = lista(ok(await q.order('fijada', { ascending: false }).order('actualizada_en', { ascending: false }).limit(Math.min(limite, 500))));
    return filas.map(clavesCamel);
  }, {
    meta: { espacioId, ...filtro },
    sinCopia: async () => {
      if (!b && !et) return undefined;
      const todas = (await local.leer('copias', claveCopia(`notas:${espacioId ?? 'todas'}:::${limite}`)).catch(() => null))?.v
        ?? (await local.leer('copias', claveCopia(`notas:${espacioId ?? 'todas'}:::100`)).catch(() => null))?.v;
      return todas ? todas.filter((n) => coincideNota(n, filtro)) : undefined;
    },
  });
}

/** Una nota con sus comentarios. @returns {Promise<{nota, comentarios}|null>} */
export const nota = (id) => conCopia(`nota:${id}`, async () => {
  const n = ok(await sb().from('notas').select(COLS_NOTA).eq('id', id).maybeSingle());
  if (!n) return null;
  const cs = lista(ok(await sb().from('comentarios_nota').select('id,nota_id,autor,texto,creado_en,editado_en,eliminado_en,version')
    .eq('nota_id', id).is('eliminado_en', null).order('creado_en')));
  const nom = await datos.nombres([n.responsable, n.creada_por, ...cs.map((c) => c.autor)].filter(Boolean));
  const nombre = (u) => (u === yo() ? 'Tú' : nom.get(u) ?? 'Alguien');
  return {
    nota: { ...clavesCamel(n), responsableNombre: n.responsable ? nombre(n.responsable) : null, creadaPorNombre: n.creada_por ? nombre(n.creada_por) : null },
    comentarios: cs.map((c) => ({ ...clavesCamel(c), autorNombre: nombre(c.autor) })),
  };
});

/** Crea una nota (responsable o más). datos: { contenido, etiquetas[], categoria, responsable, fijada }. Funciona sin internet. */
export async function crearNota({ espacioId, titulo, datos: d = {}, id = nuevoId() }) {
  await escribir('crearNota', { id, espacioId, titulo: String(titulo ?? '').trim(), datos: soloDe(CAMPOS_NOTA, d) });
  return id;
}
/** Edita una nota con la versión que se veía. Sin internet queda en la cola. Si otra persona la cambió antes: conflicto (code 'CONFLICTO'). */
export const editarNota = (id, version, cambios) => escribir('editarNota', { id, version, cambios: soloDe(['titulo', ...CAMPOS_NOTA], cambios) });
/** Elimina la nota (borrado suave). */
export const eliminarNota = (id, version = null) => rpc('eliminar_nota', { p_id: id, p_version: version });
/** Comenta una nota (colaborador o más). Funciona sin internet. */
export async function comentarNota(notaId, texto, id = nuevoId()) {
  await escribir('comentarNota', { id, notaId, texto: String(texto ?? '').trim() });
  return id;
}
export const editarComentarioNota = (id, texto, version = null) => rpc('editar_comentario_nota', { p_id: id, p_texto: String(texto ?? '').trim(), p_version: version });
export const eliminarComentarioNota = (id) => rpc('eliminar_comentario_nota', { p_id: id });

/**
 * Convierte la nota en tarea (mismas reglas que crear tarea). Si ya tenía su tarea, devuelve ESA: repetir no duplica.
 * datos: los de una tarea (fechaLimite, hora, prioridad…). Necesita internet. @returns {Promise<string>} id de la tarea
 */
export async function notaATarea(notaId, datosTarea = {}, id = nuevoId()) {
  const sinInternet = () => Object.assign(new Error('Para convertir la nota en tarea se necesita internet.'), { sinRed: true });
  if (!intentarServidor()) throw sinInternet();
  let tareaId;
  try {
    tareaId = await rpc('convertir_nota_en_tarea', { p_nota: notaId, p_datos: clavesSnake(Object.fromEntries(Object.entries(datosTarea ?? {}).filter(([, v]) => v !== undefined && v !== ''))), p_id: id });
  } catch (e) {
    if (esErrorDeRed(e)) throw sinInternet();
    throw e;
  }
  await cambiarCopias('nota', (v) => {
    const n = v?.nota ?? (Array.isArray(v) ? v.find((x) => x.id === notaId) : null);
    if (!n || (n.id !== notaId)) return false;
    n.tareaId = tareaId;
    return true;
  }).catch(() => {});
  return tareaId;
}

// ═════════════════════════════ RECORDATORIOS ═════════════════════════════

const COLS_REC = 'id,espacio_id,titulo,nota,fecha,hora,zona_horaria,repeticion,dias_semana,dia_mes,cada_n,hasta,para,personas,'
  + 'equipo_id,tarea_id,lista_id,nota_id,activo,creado_por,creado_en,actualizada_en,version';
const CAMPOS_REC = ['titulo', 'nota', 'fecha', 'hora', 'zonaHoraria', 'repeticion', 'diasSemana', 'diaMes', 'cadaN', 'hasta', 'para',
  'personas', 'equipoId', 'tareaId', 'listaId', 'notaId', 'activo'];
export const ZONA_POR_DEFECTO = 'America/Santo_Domingo';
/** Ventanas cortas para pedir los próximos (así la consulta es liviana). */
export const VENTANAS = { '24h': 24 * 3600_000, '7d': 7 * 24 * 3600_000 };

/** Los recordatorios que veo (para la pantalla de administrarlos). */
export const misRecordatorios = (espacioId = null) => conCopia(`recordatorios:${espacioId ?? 'todos'}`, async () => {
  let q = sb().from('recordatorios').select(COLS_REC).is('eliminado_en', null);
  if (espacioId) q = q.eq('espacio_id', espacioId);
  return lista(ok(await q.order('fecha').order('hora').limit(500))).map(clavesCamel);
}, { meta: { espacioId } });

/**
 * Próximos avisos que RECIBO, con las repeticiones ya calculadas por el servidor, en una ventana corta:
 * ventana '24h' (por defecto) o '7d', desde `desde`. Página siguiente: { cursor: resultado.cursor }.
 * Cada fila: { recordatorioId, espacioId, titulo, nota, momento, ocurrencia, pospuesto, repeticion, para, tareaId, listaId, notaId }.
 * Para completar o posponer se usa `ocurrencia` (la hora prevista original), no `momento`.
 */
export function recordatoriosProximos({ ventana = '24h', desde = new Date(), espacioId = null, cursor = null, limite = 100 } = {}) {
  if (!VENTANAS[ventana]) throw new Error('Ventana no válida: usa «24h» o «7d».');
  const d = new Date(desde);
  const h = new Date(d.getTime() + VENTANAS[ventana]);
  return conCopia(`proximos:${ventana}:${espacioId ?? 'todos'}:${cursor ?? ''}:${limite}`, async () => {
    const filas = lista(await rpc('proximos_recordatorios', {
      p_desde: d.toISOString(), p_hasta: h.toISOString(), p_espacio: espacioId, p_cursor: cursor, p_limite: limite,
    })).map(filaProximo);
    return { filas, cursor: filas.length === limite ? filas.at(-1).cursor : null, desde: d.toISOString(), hasta: h.toISOString() };
  }, {
    meta: { ventana, espacioId, cursor, desde: d.toISOString(), hasta: h.toISOString() },
    // La copia se hizo antes: se quitan los que ya pasaron o quedan fuera de la ventana de ahora.
    alUsarCopia: (v) => ({ ...v, filas: v.filas.filter((f) => Date.parse(f.momento) >= d.getTime() && Date.parse(f.momento) < h.getTime()), desde: d.toISOString(), hasta: h.toISOString() }),
  });
}
const isoDe = (v) => (v == null ? null : new Date(v).toISOString());
function filaProximo(f) {
  const c = clavesCamel(f);
  return { ...c, momento: isoDe(c.momento), ocurrencia: isoDe(c.ocurrencia), pospuesto: Boolean(c.pospuesto) };
}

/**
 * Crea un recordatorio. datos: { fecha 'AAAA-MM-DD', hora 'HH:MM', zonaHoraria, repeticion (ninguna | diaria | semanal + diasSemana [1=lunes..7]
 * | mensual + diaMes | personalizada + cadaN), hasta, para (yo | personas + personas[] | equipo + equipoId | grupo), nota, tareaId, listaId, notaId }.
 * Funciona sin internet. @returns {Promise<string>} id
 */
export async function crearRecordatorio({ espacioId, titulo, datos: d = {}, id = nuevoId() }) {
  await escribir('crearRecordatorio', { id, espacioId, titulo: String(titulo ?? '').trim(), datos: soloDe(CAMPOS_REC, { zonaHoraria: ZONA_POR_DEFECTO, ...d }) });
  return id;
}
export const editarRecordatorio = (id, version, cambios) => rpc('editar_recordatorio', { p_id: id, p_version: version, p_cambios: soloDe(CAMPOS_REC, cambios) });
export const desactivarRecordatorio = (id, version = null) => rpc('desactivar_recordatorio', { p_id: id, p_version: version });
export const reactivarRecordatorio = (id, version = null) => rpc('editar_recordatorio', { p_id: id, p_version: version, p_cambios: { activo: true } });
export const eliminarRecordatorio = (id, version = null) => rpc('eliminar_recordatorio', { p_id: id, p_version: version });

/** Marca hecha UNA vez del recordatorio (solo para mí). `ocurrencia` = fila.ocurrencia. Funciona sin internet. */
export const completarOcurrencia = (recordatorioId, ocurrencia) => escribir('completarOcurrencia', { recordatorioId, ocurrencia: isoDe(ocurrencia) });
/** Pospone UNA vez del recordatorio hasta `hasta` (Date o ISO; solo para mí). Funciona sin internet. */
export const posponerOcurrencia = (recordatorioId, ocurrencia, hasta) => escribir('posponerOcurrencia', { recordatorioId, ocurrencia: isoDe(ocurrencia), hasta: isoDe(hasta) });
/** Atajo: pospone una fila de recordatoriosProximos N minutos (contados desde ahora o desde su hora, lo que sea más tarde). */
export function posponerPor(fila, minutos) {
  const base = Math.max(Date.now(), Date.parse(fila.momento));
  return posponerOcurrencia(fila.recordatorioId, fila.ocurrencia, new Date(base + minutos * 60_000));
}

// ═════════════════════════════ AVISOS EN VIVO Y SONDEO ═════════════════════════════

/** Lo que cambió en listas/notas/recordatorios desde una fecha (respaldo si el tiempo real se cae). Página a página. */
export async function cambiosDesdeFase3(desde, cursor = null, { espacioId = null, limite = 500 } = {}) {
  return lista(await rpc('cambios_desde_fase3', { p_desde: cursor ? null : desde, p_espacio: espacioId, p_cursor: cursor, p_limite: limite }))
    .map((f) => ({ ...clavesCamel(f), cuando: isoDe(f.cuando) }));
}

const TABLAS_FASE3 = new Set(['listas', 'productos_lista', 'notas', 'comentarios_nota', 'recordatorios', 'recordatorio_estados']);
/** ¿El aviso del canal 'espacio:<id>' (o una fila de cambiosDesdeFase3) es de la Fase 3? */
export const esAvisoFase3 = (a) => TABLAS_FASE3.has(a?.tabla);

/**
 * Agrupa avisos (del canal o del sondeo) en lo que hay que refrescar:
 * { listas: bool, listaIds: Set, notas: bool, notaIds: Set, recordatorios: bool }.
 * listas = la pantalla de «mis listas»; listaIds = listas abiertas cuyo contenido cambió; igual con notas.
 */
export function queRefrescar(avisos) {
  const r = { listas: false, listaIds: new Set(), notas: false, notaIds: new Set(), recordatorios: false };
  for (const a0 of [].concat(avisos ?? [])) {
    if (!a0) continue;
    const a = { ...a0, listaId: a0.listaId ?? a0.lista_id, notaId: a0.notaId ?? a0.nota_id };
    switch (a.tabla) {
      case 'listas': r.listas = true; r.listaIds.add(a.id ?? a.registroId ?? a.listaId); break;
      case 'productos_lista': if (a.listaId) r.listaIds.add(a.listaId); break;
      case 'notas': r.notas = true; r.notaIds.add(a.id ?? a.registroId ?? a.notaId); break;
      case 'comentarios_nota': if (a.notaId) r.notaIds.add(a.notaId); break;
      case 'recordatorios': case 'recordatorio_estados': r.recordatorios = true; break;
      default: break;
    }
  }
  r.listaIds.delete(undefined); r.notaIds.delete(undefined);
  return r;
}

/** Pide todos los cambios desde `desde` (hasta 10 páginas) y devuelve { filas, refrescar: queRefrescar(filas), ultimo }. */
export async function ponerseAlDiaFase3(desde) {
  const filas = [];
  let cursor = null;
  for (let pagina = 0; pagina < 10; pagina++) {
    const f = await cambiosDesdeFase3(desde, cursor);
    filas.push(...f);
    if (f.length < 500) break;
    cursor = f.at(-1).cursor;
  }
  return { filas, refrescar: queRefrescar(filas), ultimo: filas.at(-1)?.cuando ?? null };
}

// ═════════════════════════════ SIN CONEXIÓN ═════════════════════════════

const claveCopia = (c) => `${yo() ?? 'nadie'}:${c}`;

/** Lee del servidor y guarda la copia; si no hay internet, devuelve la copia guardada. */
async function conCopia(clave, leerServidor, { sinCopia = null, meta = null, alUsarCopia = null } = {}) {
  if (intentarServidor()) {
    await esperarCola();
    try {
      const v = await leerServidor();
      local.guardar('copias', claveCopia(clave), { v, cuando: Date.now(), meta }).catch(() => {});
      return v;
    } catch (e) {
      if (!esErrorDeRed(e)) throw e;
      datos.anotarRed?.(false);
    }
  } else datos.anotarRed?.(false);
  const c = await local.leer('copias', claveCopia(clave)).catch(() => null);
  if (c) return alUsarCopia ? alUsarCopia(c.v) : c.v;
  if (sinCopia) { const v = await sinCopia(); if (v !== undefined) return v; }
  const e = new Error('Sin conexión. Esto no se había abierto antes con internet en este teléfono, así que no hay copia guardada.');
  e.sinRed = true;
  throw e;
}

/** Al cerrar sesión: se borra lo guardado de esta parte (la cola se queda: es de cada usuario y se envía al volver). */
export const vaciarFase3 = () => local.vaciar('copias').catch(() => {});

// ───────────── Cómo se envía cada cambio (todas las RPC son idempotentes) ─────────────
const ENVIAR = {
  crearLista: (a) => rpc('crear_lista', { p_espacio: a.espacioId, p_nombre: a.nombre, p_tipo: a.tipo, p_id: a.id }),
  agregarProducto: (a) => rpc('agregar_producto', { p_lista: a.listaId, p_nombre: a.nombre, p_datos: a.datos ?? {}, p_id: a.id }),
  marcarComprado: (a) => rpc('marcar_comprado', { p_id: a.id, p_precio_real: a.precioReal ?? null, p_version: a.version ?? null }),
  marcarNoHay: (a) => rpc('marcar_no_hay', { p_id: a.id, p_version: a.version ?? null }),
  desmarcarProducto: (a) => rpc('desmarcar_producto', { p_id: a.id, p_version: a.version ?? null }),
  crearNota: (a) => rpc('crear_nota', { p_espacio: a.espacioId, p_titulo: a.titulo, p_datos: a.datos ?? {}, p_id: a.id }),
  editarNota: (a) => rpc('editar_nota', { p_id: a.id, p_version: a.version ?? null, p_cambios: a.cambios ?? {} }),
  comentarNota: (a) => rpc('comentar_nota', { p_nota: a.notaId, p_texto: a.texto, p_id: a.id }),
  crearRecordatorio: (a) => rpc('crear_recordatorio', { p_espacio: a.espacioId, p_titulo: a.titulo, p_datos: a.datos ?? {}, p_id: a.id }),
  completarOcurrencia: (a) => rpc('completar_ocurrencia', { p_recordatorio: a.recordatorioId, p_ocurrencia: a.ocurrencia }),
  posponerOcurrencia: (a) => rpc('posponer_ocurrencia', { p_recordatorio: a.recordatorioId, p_ocurrencia: a.ocurrencia, p_hasta: a.hasta }),
};
const OBJETIVO = { marcarComprado: 'producto', marcarNoHay: 'producto', desmarcarProducto: 'producto', editarNota: 'nota' };

/** Lo que se le muestra a la persona sobre un cambio suyo. */
export function describirCambioFase3(op) {
  const a = op?.args ?? {};
  switch (op?.tipo) {
    case 'crearLista': return `Crear la lista «${a.nombre}»`;
    case 'agregarProducto': return `Agregar «${a.nombre}» a la lista`;
    case 'marcarComprado': return 'Marcar un producto como comprado';
    case 'marcarNoHay': return 'Marcar que no hay un producto';
    case 'desmarcarProducto': return 'Desmarcar un producto';
    case 'crearNota': return `Crear la nota «${a.titulo}»`;
    case 'editarNota': return a.cambios?.titulo ? `Editar la nota «${a.cambios.titulo}»` : 'Editar una nota';
    case 'comentarNota': return `Comentar: «${a.texto}»`;
    case 'crearRecordatorio': return `Crear el recordatorio «${a.titulo}»`;
    case 'completarOcurrencia': return 'Marcar hecho un recordatorio';
    case 'posponerOcurrencia': return 'Posponer un recordatorio';
    default: return 'Un cambio';
  }
}

// ───────────── La cola ─────────────
const oyentesCola = new Set();
const oyentesConflicto = new Set();
/** fn({ pendientes, enviados?, errores?, conflictos? }) cada vez que la cola de esta parte cambia o termina de enviarse. */
export const alCambiarColaFase3 = (fn) => { oyentesCola.add(fn); return () => oyentesCola.delete(fn); };
/** fn(conflicto) cuando el servidor no acepta un cambio porque otra persona cambió lo mismo antes. */
export const alConflictoFase3 = (fn) => { oyentesConflicto.add(fn); return () => oyentesConflicto.delete(fn); };
const avisarCola = async (extra = {}) => {
  const pendientes = await cuantosEnColaFase3();
  oyentesCola.forEach((fn) => { try { fn({ pendientes, ...extra }); } catch { /* nada */ } });
};
async function colaMia() {
  return (await local.todas('cola').catch(() => [])).map(([, v]) => v).filter((op) => op?.usuario === yo());
}
export const cuantosEnColaFase3 = async () => (yo() ? (await colaMia()).length : 0);
const colaTareasVacia = async () => !(await datos.cuantosEnCola().catch(() => 0));

/** Intenta el cambio en el acto; sin internet (o con cambios esperando delante) lo pone en la cola. */
async function escribir(tipo, args) {
  const op = { id: nuevoId(), tipo, args, usuario: yo(), creada: ahoraISO() };
  if (intentarServidor() && !(await cuantosEnColaFase3()) && await colaTareasVacia()) {
    try {
      return await ENVIAR[tipo](args);
    } catch (e) {
      if (e.code === 'PT409') throw await registrarConflicto(op, e);
      if (!esErrorDeRed(e)) throw e;
    }
  } else if (!intentarServidor()) datos.anotarRed?.(false);
  await encolar(op);
  return undefined;
}
async function encolar(op) {
  await local.guardar('cola', op.id, op); // primero se guarda: si la app se cierra ahora, el cambio sigue ahí
  try { await aplicarEnCopias(op); } catch { /* la copia es solo para verlo; el cambio ya está guardado */ }
  await avisarCola();
  if (intentarServidor()) enviarColaFase3().catch(() => {});
}

let enviando = null;
/** Envía la cola en orden (después de la cola de las tareas). Devuelve { enviados, conflictos, errores, sinRed }. Una sola a la vez. */
export function enviarColaFase3() {
  if (!enviando) enviando = procesarCola().finally(() => { enviando = null; });
  return enviando;
}
async function esperarCola() {
  if (!enviando) return;
  await Promise.race([enviando.catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
}

async function procesarCola() {
  const r = { enviados: 0, conflictos: [], errores: [], sinRed: false };
  if (!yo()) return r;
  if (!(await colaMia()).length) return r;
  // Primero lo de las tareas (un recordatorio puede apuntar a una tarea hecha sin internet).
  if (!(await colaTareasVacia())) {
    await datos.enviarCola().catch(() => {});
    if (!(await colaTareasVacia())) { r.sinRed = true; await avisarCola(); return r; }
  }
  for (let vueltas = 0; vueltas < 1000; vueltas++) {
    const [op] = await colaMia();
    if (!op) break;
    try {
      await ENVIAR[op.tipo](op.args);
      await local.borrar('cola', op.id);
      r.enviados++;
    } catch (e) {
      if (esErrorDeRed(e)) { r.sinRed = true; break; }
      if (e.code === '28000' || /JWT|PGRST30/i.test(`${e.code ?? ''} ${e.message ?? ''}`)) { r.sinRed = true; break; } // sesión por renovar
      if (e.code === 'PT409') {
        if (!(await yaEstaba(op))) r.conflictos.push(await registrarConflicto(op, e, false));
        await local.borrar('cola', op.id);
        continue;
      }
      // El servidor dijo que no (permiso, datos inválidos…): no saldrá nunca; se quita y se avisa.
      await local.borrar('cola', op.id);
      r.errores.push({ op, mensaje: e.message, descripcion: describirCambioFase3(op) });
    }
  }
  await avisarCola({ enviados: r.enviados, errores: r.errores, conflictos: r.conflictos.length });
  return r;
}

const ESTADO_DESEADO = { marcarComprado: 'comprado', marcarNoHay: 'no_hay', desmarcarProducto: 'pendiente' };
/** ¿Lo que se quería ya está así en el servidor (otra persona hizo lo mismo)? Entonces no es conflicto. */
async function yaEstaba(op) {
  if (!ESTADO_DESEADO[op.tipo]) return false;
  try { return (await leerObjetivo(op))?.estado === ESTADO_DESEADO[op.tipo]; } catch { return false; }
}
async function leerObjetivo(op) {
  const que = OBJETIVO[op.tipo];
  if (que === 'producto') {
    const p = ok(await sb().from('productos_lista').select('id,lista_id,nombre,estado,comprado_por,comprado_en,precio_real,version').eq('id', op.args.id).maybeSingle());
    return p ? clavesCamel(p) : null;
  }
  if (que === 'nota') {
    const n = ok(await sb().from('notas').select(COLS_NOTA).eq('id', op.args.id).maybeSingle());
    return n ? clavesCamel(n) : null;
  }
  return null;
}

// ───────────── Conflictos ─────────────
async function registrarConflicto(op, e, avisarAhora = true) {
  let actual = null;
  try { actual = await leerObjetivo(op); } catch { actual = null; }
  let quien = null;
  try {
    const u = actual?.compradoPor ?? null;
    if (u && u !== yo()) quien = (await datos.nombres([u])).get(u) ?? null;
  } catch { quien = null; }
  const c = { id: op.id, op, que: OBJETIVO[op.tipo] ?? 'cambio', actual, quien, versionActual: e.versionActual ?? actual?.version ?? null, cuando: ahoraISO() };
  await local.guardar('conflictos', op.id, c);
  oyentesConflicto.forEach((fn) => { try { fn(c); } catch { /* nada */ } });
  const err = new Error(c.que === 'nota' ? 'Otra persona cambió esta nota.' : 'Otra persona cambió este producto.');
  err.code = 'CONFLICTO';
  err.conflicto = c;
  return avisarAhora ? err : c;
}
/** Conflictos sin resolver de esta persona (listas y notas). */
export async function conflictosFase3() {
  return (await local.todas('conflictos').catch(() => [])).map(([, v]) => v).filter((c) => c?.op?.usuario === yo());
}
/** 'suyo' = se queda lo de la otra persona; 'mio' = se aplica mi cambio sobre la versión actual. */
export async function resolverConflictoFase3(id, eleccion) {
  const c = await local.leer('conflictos', id);
  if (!c) return;
  const args = { ...c.op.args };
  if (eleccion === 'mio' && 'version' in args) args.version = (await leerObjetivo(c.op))?.version ?? null; // si falla, el conflicto sigue ahí
  await local.borrar('conflictos', id);
  if (eleccion === 'mio') await escribir(c.op.tipo, args);
}

// ───────────── Arranque: enviar la cola sola al volver la red ─────────────
let iniciado = false;
/** Llamar una vez después de entrar (js/sincronizar.mjs o la pantalla). Engancha el envío de la cola a la red. */
export function iniciarFase3() {
  if (iniciado) return;
  iniciado = true;
  datos.alCambiarRed((hay) => { if (hay) enviarColaFase3().catch(() => {}); });
  datos.alCambiarCola((info) => { if (!info.pendientes) enviarColaFase3().catch(() => {}); });
  globalThis.addEventListener?.('online', () => enviarColaFase3().catch(() => {}));
  const reloj = setInterval(async () => {
    if (intentarServidor() && await cuantosEnColaFase3()) enviarColaFase3().catch(() => {});
  }, 30_000);
  reloj.unref?.();
  enviarColaFase3().catch(() => {});
}

// ───────────── Ver los cambios de la cola en las copias (para verlos sin internet) ─────────────
async function cambiarCopias(prefijo, fn) {
  const base = claveCopia(prefijo);
  for (const [k, c] of await local.todas('copias')) {
    if (!k.startsWith(base) || !c) continue;
    if (fn(c.v, c.meta ?? {}, k) !== false) await local.guardar('copias', k, c);
  }
}

const redondear = (n) => Math.round(n * 100) / 100;
function aporte(p) {
  if (!p) return TOTALES_CERO;
  const c = Number(p.cantidad ?? 1);
  const e = p.precioEstimado == null ? null : Number(p.precioEstimado);
  const r = p.precioReal == null ? null : Number(p.precioReal);
  const s = p.estado;
  return {
    productos: 1, pendientes: +(s === 'pendiente'), comprados: +(s === 'comprado'), noHay: +(s === 'no_hay'),
    totalEstimado: s !== 'no_hay' && e != null ? c * e : 0,
    estimadoPendiente: s === 'pendiente' && e != null ? c * e : 0,
    estimadoComprados: s === 'comprado' && e != null ? c * e : 0,
    totalReal: s === 'comprado' && r != null ? c * r : 0,
    diferencia: s === 'comprado' && r != null && e != null ? c * (r - e) : 0,
    compradosSinPrecio: +(s === 'comprado' && r == null),
  };
}
function ajustarTotales(t, antes, despues) {
  if (!t) return;
  const a = aporte(antes); const d = aporte(despues);
  for (const k of Object.keys(TOTALES_CERO)) t[k] = redondear((t[k] ?? 0) - a[k] + d[k]);
}
const ordenProducto = (a, b) => (a.orden ?? Infinity) - (b.orden ?? Infinity);
const cabeEnPagina = (p, meta, v) => (!meta.estado || p.estado === meta.estado)
  && (meta.despuesDe == null || (p.orden ?? Infinity) > meta.despuesDe)
  && (v.siguiente == null || (p.orden != null && p.orden <= v.siguiente));

/** Cambia un producto en todas las copias de su lista (páginas, filtros por estado y totales). */
async function cambiarProductoEnCopias(productoId, cambiar) {
  const copias = (await local.todas('copias')).filter(([k, c]) => k.startsWith(claveCopia('lista:')) && c?.v?.productos);
  const conEl = copias.find(([, c]) => c.v.productos.some((p) => p.id === productoId));
  if (!conEl) return;
  const antes = conEl[1].v.productos.find((p) => p.id === productoId);
  const listaId = conEl[1].v.lista?.id ?? conEl[1].meta?.listaId;
  const despues = cambiar({ ...antes });
  for (const [k, c] of copias) {
    if ((c.v.lista?.id ?? c.meta?.listaId) !== listaId) continue;
    ajustarTotales(c.v.totales, antes, despues);
    const i = c.v.productos.findIndex((p) => p.id === productoId);
    const cabe = cabeEnPagina(despues, c.meta ?? {}, c.v);
    if (i >= 0 && cabe) c.v.productos[i] = { ...despues };
    else if (i >= 0) c.v.productos.splice(i, 1);
    else if (cabe) { c.v.productos.push({ ...despues }); c.v.productos.sort(ordenProducto); }
    await local.guardar('copias', k, c);
  }
  await cambiarCopias(`totales:${listaId}`, (t) => { ajustarTotales(t, antes, despues); });
}

async function aplicarEnCopias(op) {
  const a = op.args;
  const ahora = ahoraISO();
  switch (op.tipo) {
    case 'crearLista': {
      const l = { id: a.id, espacioId: a.espacioId, tipo: a.tipo, nombre: a.nombre, creadaPor: yo(), creadaEn: ahora, actualizadaEn: ahora, archivadaEn: null, version: 1, pendiente: true };
      await cambiarCopias('listas:', (ls, meta) => {
        if (!Array.isArray(ls) || meta.archivadas || (meta.espacioId && meta.espacioId !== a.espacioId)) return false;
        ls.unshift({ ...l });
        return true;
      });
      await local.guardar('copias', claveCopia(`lista:${a.id}:::100`), {
        v: { lista: l, productos: [], totales: { ...TOTALES_CERO }, siguiente: null }, cuando: Date.now(), meta: { listaId: a.id, estado: null, despuesDe: null },
      });
      break;
    }
    case 'agregarProducto': {
      const d = clavesCamel(a.datos ?? {});
      const p = {
        id: a.id, orden: null, nombre: a.nombre, cantidad: num(d.cantidad) ?? 1, unidad: d.unidad ?? null, precioEstimado: num(d.precioEstimado),
        precioReal: null, categoria: d.categoria ?? null, responsable: d.responsable ?? null, estado: 'pendiente', observaciones: d.observaciones ?? null,
        compradoPor: null, compradoEn: null, version: 1, responsableNombre: null, compradoPorNombre: null, pendiente: true,
      };
      await cambiarCopias(`lista:${a.listaId}:`, (v, meta) => {
        if (!v?.productos) return false;
        ajustarTotales(v.totales, null, p);
        if ((!meta.estado || meta.estado === 'pendiente') && v.siguiente == null) v.productos.push({ ...p });
        return true;
      });
      await cambiarCopias(`totales:${a.listaId}`, (t) => { ajustarTotales(t, null, p); });
      break;
    }
    case 'marcarComprado': case 'marcarNoHay': case 'desmarcarProducto': {
      const estado = ESTADO_DESEADO[op.tipo];
      await cambiarProductoEnCopias(a.id, (p) => {
        if (p.estado === estado && !(estado === 'comprado' && a.precioReal != null && a.precioReal !== p.precioReal)) return p;
        const n = { ...p, estado, version: (p.version ?? 1) + 1, pendiente: true };
        if (estado === 'comprado') {
          if (p.estado !== 'comprado') { n.compradoPor = yo(); n.compradoPorNombre = 'Tú'; n.compradoEn = ahora; }
          n.precioReal = a.precioReal ?? (p.estado === 'comprado' ? p.precioReal : null);
        } else { n.compradoPor = null; n.compradoPorNombre = null; n.compradoEn = null; n.precioReal = null; }
        return n;
      });
      break;
    }
    case 'crearNota': {
      const d = clavesCamel(a.datos ?? {});
      const n = {
        id: a.id, espacioId: a.espacioId, titulo: a.titulo, contenido: d.contenido ?? null,
        etiquetas: [...new Set((d.etiquetas ?? []).map(normalEtiqueta).filter(Boolean))].sort(), categoria: d.categoria ?? null,
        responsable: d.responsable ?? null, fijada: Boolean(d.fijada), tareaId: null, creadaPor: yo(), creadaEn: ahora, actualizadaEn: ahora, version: 1, pendiente: true,
      };
      await cambiarCopias('notas:', (ns, meta) => {
        if (!Array.isArray(ns) || (meta.espacioId && meta.espacioId !== a.espacioId) || !coincideNota(n, meta)) return false;
        ns.push({ ...n }); ns.sort(ordenNotas);
        return true;
      });
      await local.guardar('copias', claveCopia(`nota:${a.id}`), { v: { nota: { ...n, responsableNombre: null, creadaPorNombre: 'Tú' }, comentarios: [] }, cuando: Date.now() });
      break;
    }
    case 'editarNota': {
      const cambios = clavesCamel(a.cambios ?? {});
      if (cambios.etiquetas) cambios.etiquetas = [...new Set(cambios.etiquetas.map(normalEtiqueta).filter(Boolean))].sort();
      const aplicar = (n) => Object.assign(n, cambios, { version: (n.version ?? 1) + 1, actualizadaEn: ahora, pendiente: true });
      await cambiarCopias('notas:', (ns, meta) => {
        if (!Array.isArray(ns)) return false;
        const i = ns.findIndex((x) => x.id === a.id);
        if (i < 0) return false;
        aplicar(ns[i]);
        if (!coincideNota(ns[i], meta)) ns.splice(i, 1);
        ns.sort(ordenNotas);
        return true;
      });
      await cambiarCopias(`nota:${a.id}`, (v) => { if (!v?.nota) return false; aplicar(v.nota); return true; });
      break;
    }
    case 'comentarNota':
      await cambiarCopias(`nota:${a.notaId}`, (v) => {
        if (!v?.comentarios) return false;
        v.comentarios.push({ id: a.id, notaId: a.notaId, autor: yo(), autorNombre: 'Tú', texto: a.texto, creadoEn: ahora, editadoEn: null, eliminadoEn: null, version: 1, pendiente: true });
        return true;
      });
      break;
    case 'crearRecordatorio': {
      const d = clavesCamel(a.datos ?? {});
      const r = {
        id: a.id, espacioId: a.espacioId, titulo: a.titulo, nota: d.nota ?? null, fecha: d.fecha, hora: d.hora, zonaHoraria: d.zonaHoraria ?? ZONA_POR_DEFECTO,
        repeticion: d.repeticion ?? 'ninguna', diasSemana: d.diasSemana ?? [], diaMes: d.diaMes ?? null, cadaN: d.cadaN ?? null, hasta: d.hasta ?? null,
        para: d.para ?? 'yo', personas: d.personas ?? [], equipoId: d.equipoId ?? null, tareaId: d.tareaId ?? null, listaId: d.listaId ?? null,
        notaId: d.notaId ?? null, activo: d.activo ?? true, creadoPor: yo(), creadoEn: ahora, actualizadaEn: ahora, version: 1, pendiente: true,
      };
      await cambiarCopias('recordatorios:', (rs, meta) => {
        if (!Array.isArray(rs) || (meta.espacioId && meta.espacioId !== a.espacioId)) return false;
        rs.push({ ...r });
        return true;
      });
      // ¿Lo recibo yo? (para mí, para el grupo o para personas donde estoy; el de equipo lo calcula el servidor).
      if (!r.activo || !(r.para === 'yo' || r.para === 'grupo' || (r.para === 'personas' && r.personas.includes(yo())))) break;
      await cambiarCopias('proximos:', (v, meta) => {
        if (!v?.filas || meta.cursor || (meta.espacioId && meta.espacioId !== a.espacioId)) return false;
        const veces = ocurrenciasEntre(r, Date.parse(meta.desde), Date.parse(meta.hasta));
        if (!veces.length) return false;
        for (const t of veces) {
          const iso = new Date(t).toISOString();
          v.filas.push({ recordatorioId: r.id, espacioId: r.espacioId, titulo: r.titulo, nota: r.nota, momento: iso, ocurrencia: iso, pospuesto: false,
            repeticion: r.repeticion, para: r.para, tareaId: r.tareaId, listaId: r.listaId, notaId: r.notaId, cursor: null, pendiente: true });
        }
        v.filas.sort((x, y) => Date.parse(x.momento) - Date.parse(y.momento));
        return true;
      });
      break;
    }
    case 'completarOcurrencia': case 'posponerOcurrencia': {
      const oc = Date.parse(a.ocurrencia);
      await cambiarCopias('proximos:', (v, meta) => {
        if (!v?.filas) return false;
        const antes = v.filas.length;
        let hubo = false;
        v.filas = v.filas.filter((f) => {
          if (f.recordatorioId !== a.recordatorioId || Date.parse(f.ocurrencia) !== oc) return true;
          hubo = true;
          if (op.tipo === 'completarOcurrencia') return false;
          f.momento = a.hasta; f.pospuesto = true; f.pendiente = true;
          return Date.parse(a.hasta) < Date.parse(meta.hasta);
        });
        v.filas.sort((x, y) => Date.parse(x.momento) - Date.parse(y.momento));
        return hubo || v.filas.length !== antes;
      });
      break;
    }
    default: break;
  }
}

// ───────────── Repeticiones en el teléfono (solo para ver sin internet lo recién creado) ─────────────
// Misma regla que expandir_recordatorios (0005): fecha y hora de reloj local en la zona del recordatorio;
// mensual con día 29-31 cae el último día en los meses cortos. Con internet manda siempre el servidor.

/** Milisegundos de diferencia entre la hora de `zona` y UTC en el instante t. */
function desfaseZona(zona, t) {
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(t)).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  return Date.UTC(partes.year, partes.month - 1, partes.day, partes.hour, partes.minute, partes.second) - Math.floor(t / 1000) * 1000;
}
/** Instante (ms) de una fecha y hora de reloj local en `zona`. */
export function instanteEnZona(fecha, hora, zona = ZONA_POR_DEFECTO) {
  const [y, m, d] = String(fecha).split('-').map(Number);
  const [hh, mm] = String(hora).split(':').map(Number);
  const reloj = Date.UTC(y, m - 1, d, hh, mm || 0);
  let t = reloj - desfaseZona(zona, reloj);
  t = reloj - desfaseZona(zona, t); // segunda vuelta por cambios de horario
  return t;
}
const diaEnZona = (t, zona) => new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const diaUTC = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const textoDia = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Las veces (ms) que suena un recordatorio entre desde (incluido) y hasta (excluido). */
export function ocurrenciasEntre(r, desde, hasta) {
  const zona = r.zonaHoraria ?? ZONA_POR_DEFECTO;
  if (!r.fecha || !r.hora) return [];
  const DIA = 86_400_000;
  let ini = Math.max(diaUTC(r.fecha), diaUTC(diaEnZona(desde, zona)) - DIA);
  let fin = diaUTC(diaEnZona(hasta, zona)) + DIA;
  if (r.hasta) fin = Math.min(fin, diaUTC(r.hasta));
  if ((r.repeticion ?? 'ninguna') === 'ninguna') { ini = Math.max(ini, diaUTC(r.fecha)); fin = Math.min(fin, diaUTC(r.fecha)); }
  const salida = [];
  for (let dia = ini; dia <= fin; dia += DIA) {
    const f = new Date(dia);
    const iso = f.getUTCDay() || 7;
    const ultimo = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate();
    const toca = {
      ninguna: () => textoDia(dia) === r.fecha,
      diaria: () => true,
      semanal: () => (r.diasSemana?.length ? r.diasSemana.map(Number) : [new Date(diaUTC(r.fecha)).getUTCDay() || 7]).includes(iso),
      mensual: () => f.getUTCDate() === Math.min(Number(r.diaMes ?? Number(r.fecha.slice(8, 10))), ultimo),
      personalizada: () => Math.round((dia - diaUTC(r.fecha)) / DIA) % Number(r.cadaN) === 0,
    }[r.repeticion ?? 'ninguna'];
    if (!toca?.()) continue;
    const t = instanteEnZona(textoDia(dia), r.hora, zona);
    if (t >= desde && t < hasta) salida.push(t);
  }
  return salida;
}
