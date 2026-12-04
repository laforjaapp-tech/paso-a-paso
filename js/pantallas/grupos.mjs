// Grupos: lista de mis grupos, crear grupo y la pantalla de un grupo (#grupo/<id>).
// Pantalla de un grupo: cabecera baja (nombre, tipo, descripción, propietario, tu rol, «Invitar») y pestañas en píldora:
// Integrantes (buscador + páginas de 50, rol con icono y palabra, tareas abiertas de cada quien, UN menú por persona),
// Equipos, Tareas, Invitaciones (enlaces activos con «Anular») y Permisos (qué puede hacer cada rol, en palabras sencillas).
// Las opciones del grupo (pasar la propiedad, salir, organizar en equipos) van en el menú ⋯ de arriba.
// Regla: todo texto que viene de la base entra como NODO DE TEXTO (textContent), nunca dentro de HTML.
// En un grupo de 2 a 10 personas sin equipos, la pantalla se simplifica (sin buscador, sin pestaña de equipos ni de
// invitaciones, roles «Administra / Participa»).
// Estilos: css/p-grupos.css (todo bajo .pg, solo variables de tokens.css).
import { ico, vacio, cargando, filaBandeja, seccion } from '../componentes.mjs';
import { iniciales, tonoDe, nombreRol, ROLES, TIPOS_GRUPO, mensajeError, plural, MESES_CORTOS } from '../util.mjs';
import { NOMBRE_APP } from '../config.mjs';

// ───────────────────────────── Constantes ─────────────────────────────
export const ENLACE_BASE = 'https://laforjaapp-tech.github.io/paso-a-paso/';
export const POR_PAGINA = 50;
export const LIMITE_CHICO = 10;
const ORDEN_TIPOS = ['pareja', 'familia', 'amigos', 'vecinos', 'escuela', 'iglesia', 'deportivo', 'empresa', 'asociacion', 'organizacion', 'comunidad', 'otro'];
const NIVEL = Object.fromEntries(ROLES.map(([k, , n]) => [k, n]));
const ABIERTOS = ['pendiente', 'en_progreso', 'en_espera', 'bloqueada'];
const PAPELES_A_CARGO = ['principal', 'secundario', 'colaborador'];
const LIMITE_CARGA = 2000; // si el grupo tiene más tareas abiertas que esto, no se cuentan (no se muestra un número a medias)

// ───────────────────────────── Lógica pura (se prueba en Node) ─────────────────────────────
export const nombreTipo = (t) => TIPOS_GRUPO.find((x) => x[0] === t)?.[1] ?? 'Grupo';
export const TIPOS = ORDEN_TIPOS.map((k) => [k, nombreTipo(k)]);

/** Qué puede hacer alguien con este nivel en el grupo (igual que las reglas del servidor). */
export function permisos(nivel) {
  const n = Number(nivel) || 0;
  return { invitar: n >= 50, gestionar: n >= 50, equipos: n >= 50, transferir: n >= 60, salir: n > 0 };
}
/** Roles que puedo dar: siempre menores que el mío y nunca propietario. */
export const rolesQuePuedoDar = (nivel) => ROLES.filter(([k, , n]) => k !== 'propietario' && n < nivel).map(([k, v]) => [k, v]);
/** Grupo chico (pareja, familia…): hasta 10 personas y sin equipos. */
export const esGrupoChico = (nIntegrantes, nEquipos) => nIntegrantes <= LIMITE_CHICO && nEquipos === 0;
/** Roles simplificados del grupo chico. */
export function rolesSimples(nivel) {
  const r = [['responsable', 'Participa']];
  if (nivel > NIVEL.administrador) r.unshift(['administrador', 'Administra']);
  return r.filter(([k]) => NIVEL[k] < nivel);
}
export function etiquetaRol(rol, chico = false) {
  if (!chico) return nombreRol(rol);
  return { propietario: 'Dueño del grupo', administrador: 'Administra', observador: 'Solo mira' }[rol] ?? 'Participa';
}
/** Icono de cada rol (la etiqueta siempre lleva icono + palabra). */
export const ICONO_ROL = { propietario: 'sello', administrador: 'candado', coordinador: 'grupos', responsable: 'check', colaborador: 'comentario', observador: 'enfoque' };
/** Quién se resalta en la lista: propietario y administradores. */
export const administra = (rol) => (NIVEL[rol] ?? 0) >= NIVEL.administrador;
/** ¿Puedo cambiar el rol o retirar a esta persona? */
export const puedoGestionarA = (miNivel, persona, yo) => miNivel >= 50 && persona.usuarioId !== yo && persona.nivel < miNivel;

/**
 * Lo que agrega cada rol, en palabras sencillas (mismas reglas que el servidor: docs/01 y docs/03).
 * Cada rol puede además todo lo de los roles de abajo.
 */
export const PUEDE_ROL = {
  observador: ['Ve las tareas y los integrantes del grupo'],
  colaborador: ['Ayuda en las tareas donde lo ponen', 'Comenta en las tareas', 'Crea pasos y subtareas de lo que tiene a cargo'],
  responsable: ['Crea tareas y se las asigna a una persona', 'Ve las tareas que no tienen responsable', 'Elimina las tareas que creó'],
  coordinador: ['Edita y cambia el estado de cualquier tarea', 'Asigna tareas a un equipo', 'Nombra supervisor o aprobador', 'Reabre tareas terminadas'],
  administrador: ['Invita y retira personas', 'Cambia roles (siempre menores que el suyo)', 'Crea equipos', 'Asigna tareas a todo el grupo', 'Elimina cualquier tarea'],
  propietario: ['Nombra administradores', 'Pasa la propiedad del grupo a otra persona'],
};
/** Lo que NO hereda nadie (solo se dice en ese rol). */
export const NOTA_ROL = { observador: 'Solo mira: no crea tareas ni comenta.' };
/**
 * Filas de la pestaña Permisos, de mayor a menor. El rol más bajo mostrado lleva todo lo suyo;
 * los demás dicen «Todo lo de <anterior>, y además:» con lo que agregan.
 */
export function filasPermisos(chico = false) {
  const claves = chico ? ['propietario', 'administrador', 'responsable'] : ROLES.map(([k]) => k);
  const asc = [...claves].sort((a, b) => NIVEL[a] - NIVEL[b]);
  return asc.map((rol, i) => {
    const desde = i === 0 ? 0 : NIVEL[asc[i - 1]];
    const puede = ROLES.filter(([, , n]) => n > desde && n <= NIVEL[rol]).sort((a, b) => a[2] - b[2]).flatMap(([k]) => PUEDE_ROL[k]);
    return { rol, nombre: etiquetaRol(rol, chico), heredaDe: i === 0 ? null : etiquetaRol(asc[i - 1], chico), puede, nota: NOTA_ROL[rol] ?? null };
  }).reverse();
}

/** Tareas abiertas a cargo de cada persona (Map usuarioId → cuántas), a partir de las asignaciones vigentes. */
export function contarCarga(asignaciones) {
  const porPersona = new Map();
  for (const a of asignaciones ?? []) {
    if (a.retirada_en || a.destino !== 'persona' || !a.usuario_id || !PAPELES_A_CARGO.includes(a.papel)) continue;
    if (!porPersona.has(a.usuario_id)) porPersona.set(a.usuario_id, new Set());
    porPersona.get(a.usuario_id).add(a.tarea_id);
  }
  return new Map([...porPersona].map(([u, s]) => [u, s.size]));
}
export const textoCarga = (n) => (n ? plural(n, 'tarea abierta', 'tareas abiertas') : 'Sin tareas abiertas');

const normal = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
/** Búsqueda por nombre o rol, sin importar tildes ni mayúsculas. */
export function filtrarIntegrantes(lista, texto) {
  const q = normal(texto);
  if (!q) return lista;
  return lista.filter((p) => normal(p.nombre).includes(q) || normal(nombreRol(p.rol)).includes(q));
}
/** Las primeras `cuantas` filas y si quedan más. */
export const recorte = (lista, cuantas = POR_PAGINA) => ({ filas: lista.slice(0, cuantas), hayMas: lista.length > cuantas, total: lista.length });

export const enlaceInvitacion = (token) => `${ENLACE_BASE}#invitacion/${encodeURIComponent(token)}`;
export const mensajeInvitacion = (grupo, rol, enlace, chico = false) =>
  `Te invito a «${grupo}» en ${NOMBRE_APP} para organizarnos juntos (entras como ${etiquetaRol(rol, chico).toLowerCase()}). Entra aquí: ${enlace}`;
export const enlaceWhatsApp = (mensaje) => `https://wa.me/?text=${encodeURIComponent(mensaje)}`;

/** Invitaciones que todavía sirven (no anuladas, no vencidas, con usos libres), las que vencen primero arriba. */
export function invitacionesActivas(lista, ahora = Date.now()) {
  return lista.filter((i) => !i.revocada && (!i.expiraEn || Date.parse(i.expiraEn) > ahora) && (i.usosMax == null || (i.usos ?? 0) < i.usosMax))
    .sort((a, b) => String(a.expiraEn ?? '').localeCompare(String(b.expiraEn ?? '')));
}
export function textoVenceInvitacion(iso, ahora = new Date()) {
  if (!iso) return 'sin fecha de vencimiento';
  const d = new Date(iso);
  const base = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  const dias = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - base) / 86400000);
  if (dias <= 0) return 'vence hoy';
  if (dias === 1) return 'vence mañana';
  return `vence el ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`;
}
/** A quién se le pueden pasar las tareas de alguien que se va: colaborador o más, que no sea esa persona. */
export const destinosDeTareas = (gente, saliente) => gente.filter((p) => p.usuarioId !== saliente && p.nivel >= NIVEL.colaborador);

export function validarNuevoGrupo(nombre, tipo) {
  const n = String(nombre ?? '').trim();
  if (!n) return 'Ponle un nombre al grupo.';
  if (n.length > 120) return 'El nombre es muy largo (máximo 120 letras).';
  if (!ORDEN_TIPOS.includes(tipo)) return 'Elige qué tipo de grupo es.';
  return null;
}

const PARECE_INGLES = /\b(the|violates|denied|duplicate|null value|column|relation|policy|constraint|invalid input|syntax)\b/i;
/** Errores del servidor en palabras claras (los del servidor ya vienen en español; los técnicos se traducen). */
export function mensajeGrupo(e) {
  const code = e?.code ?? '';
  const m = String(e?.message ?? '');
  if (code === '23505' || /duplicate key/i.test(m)) return 'Esa persona ya está en ese equipo.';
  if (/row-level security|permission denied/i.test(m)) return 'Tu rol en este grupo no te permite hacer esto.';
  if (code === '22P02' || /invalid input syntax/i.test(m)) return 'El enlace o el dato no es válido.';
  const general = mensajeError(e);
  if (general !== m) return general; // ya lo tradujo la traducción común (sin conexión, función que falta, sesión…)
  if (PARECE_INGLES.test(m)) {
    if (code === '42501') return 'Tu rol en este grupo no te permite hacer esto.';
    if (code === '23514' || code === '23503') return 'Esa persona ya no es integrante activa del grupo.';
    return 'No se pudo completar. Inténtalo de nuevo.';
  }
  return general;
}

// ───────────────────────────── Datos (lo que no está en datos.mjs) ─────────────────────────────
function ok(r) {
  if (r?.error) { const e = new Error(r.error.message ?? 'Error del servidor'); e.code = r.error.code; throw e; }
  return r?.data;
}
const listaDe = (d) => (Array.isArray(d) ? d : d == null ? [] : [d]);
const rpc = async (datos, nombre, args) => ok(await datos.cliente().rpc(nombre, args));

/** Cuántos integrantes activos tiene cada grupo (Map id → número, o null si no se pudo saber). */
export async function contarIntegrantes(datos, ids) {
  const sb = datos.cliente();
  const pares = await Promise.all(ids.map(async (id) => {
    try {
      const r = await sb.from('miembros').select('usuario_id', { count: 'exact', head: true }).eq('espacio_id', id).eq('estado', 'activo');
      if (r.error) return [id, null];
      return [id, typeof r.count === 'number' ? r.count : listaDe(r.data).length];
    } catch { return [id, null]; }
  }));
  return new Map(pares);
}

/** Todos los integrantes activos (de 1000 en 1000, para grupos grandes), con nombre y nivel. */
export async function cargarIntegrantes(datos, espacioId) {
  const sb = datos.cliente();
  const TAM = 1000;
  const conRango = typeof sb.from('miembros').range === 'function';
  const filas = [];
  for (let desde = 0; ; desde += TAM) {
    let q = sb.from('miembros').select('usuario_id,rol,unido_en').eq('espacio_id', espacioId).eq('estado', 'activo').order('usuario_id');
    if (conRango) q = q.range(desde, desde + TAM - 1);
    const d = listaDe(ok(await q));
    filas.push(...d);
    if (!conRango || d.length < TAM) break;
  }
  const nom = await datos.nombres(filas.map((x) => x.usuario_id));
  return filas.map((x) => ({ usuarioId: x.usuario_id, nombre: nom.get(x.usuario_id) ?? 'Sin nombre', rol: x.rol, nivel: NIVEL[x.rol] ?? 0, unidoEn: x.unido_en }))
    .sort((a, b) => b.nivel - a.nivel || a.nombre.localeCompare(b.nombre, 'es'));
}

/**
 * Tareas abiertas a cargo de cada integrante (Map usuarioId → número).
 * Devuelve null si no se puede saber con certeza (sin conexión, error o grupo con demasiadas tareas): entonces no se muestra.
 */
export async function cargaDeIntegrantes(datos, espacioId) {
  try {
    const sb = datos.cliente();
    const tareas = listaDe(ok(await sb.from('tareas').select('id').eq('espacio_id', espacioId).is('eliminada_en', null)
      .in('estado', ABIERTOS).limit(LIMITE_CARGA + 1)));
    if (tareas.length > LIMITE_CARGA) return null;
    const ids = tareas.map((t) => t.id);
    const asig = [];
    for (let i = 0; i < ids.length; i += 150) {
      asig.push(...listaDe(ok(await sb.from('asignaciones').select('tarea_id,usuario_id,destino,papel')
        .in('tarea_id', ids.slice(i, i + 150)).is('retirada_en', null))));
    }
    return contarCarga(asig);
  } catch { return null; }
}

export async function listarInvitaciones(datos, espacioId, ahora = Date.now()) {
  const d = listaDe(ok(await datos.cliente().from('invitaciones').select('id,rol,expira_en,usos,usos_max,revocada,creado_en')
    .eq('espacio_id', espacioId).eq('revocada', false)));
  return invitacionesActivas(d.map((x) => ({ id: x.id, rol: x.rol, expiraEn: x.expira_en ?? null, usos: x.usos ?? 0, usosMax: x.usos_max ?? null, revocada: Boolean(x.revocada) })), ahora);
}
export const anularInvitacion = (datos, id) => rpc(datos, 'revocar_invitacion', { p_id: id });

export async function tareasDeIntegrante(datos, espacioId, usuarioId) {
  return listaDe(await rpc(datos, 'tareas_de_integrante', { p_espacio: espacioId, p_usuario: usuarioId }))
    .map((x) => ({ asignacionId: x.asignacion_id, tareaId: x.tarea_id, titulo: x.titulo, papel: x.papel, estado: x.estado, fechaLimite: x.fecha_limite }));
}
export const repartirTareas = (datos, espacioId, usuarioId, modo, destino = null) =>
  rpc(datos, 'retirar_integrante_tareas', { p_espacio: espacioId, p_usuario: usuarioId, p_modo: modo, p_destino: modo === 'persona' ? destino : null });
export const transferirPropiedad = (datos, espacioId, nuevo) => rpc(datos, 'transferir_propiedad', { p_espacio: espacioId, p_nuevo: nuevo });
export const cambiarCoordinador = async (datos, equipoId, usuarioId) => ok(await datos.cliente().from('equipos').update({ coordinador: usuarioId || null }).eq('id', equipoId));

/**
 * Retira a alguien (o a mí mismo): primero reparte sus tareas pendientes y luego lo saca del grupo.
 * modo: 'persona' (con destino) | 'coordinador' | 'sin_responsable'. Devuelve cuántas tareas se movieron.
 */
export async function retirarConTareas(datos, espacioId, usuarioId, { modo = 'sin_responsable', destino = null, hayTareas = true } = {}) {
  if (!['persona', 'coordinador', 'sin_responsable'].includes(modo)) throw new Error('Elige qué hacer con sus tareas.');
  if (modo === 'persona' && !destino) throw new Error('Elige a quién pasarle las tareas.');
  let movidas = 0;
  if (hayTareas) movidas = Number(await repartirTareas(datos, espacioId, usuarioId, modo, destino)) || 0;
  await datos.retirarIntegrante(espacioId, usuarioId);
  return movidas;
}

// ───────────────────────────── Ayudantes de pantalla ─────────────────────────────
/** Crea un elemento. Los textos (strings) entran como nodos de texto; `html` es SOLO para marcado fijo (íconos). */
export function el(tag, props = {}, ...hijos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (typeof v !== 'string' && k in n) n[k] = v;
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const h of hijos.flat(Infinity)) {
    if (h == null || h === false) continue;
    n.append(h instanceof Node ? h : document.createTextNode(String(h)));
  }
  return n;
}
/** Marcado FIJO (nunca datos de la base) → fragmento. */
export function fijo(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content;
}
export const avatarNodo = (id, nombre) => el('span', { class: `av a${tonoDe(id)}`, title: nombre }, iniciales(nombre));
/** Etiqueta de rol: icono + palabra (propietario y administradores resaltados). */
export function etiquetaRolNodo(rol, chico = false) {
  const clase = rol === 'propietario' ? 'alto' : administra(rol) ? 'medio' : 'normal';
  return el('span', { class: `pg-rol ${clase}` }, fijo(ico(ICONO_ROL[rol] ?? 'gente')), etiquetaRol(rol, chico));
}
/** Logo con las iniciales del grupo (color según el tipo de grupo). */
export const logoGrupo = (nombre, tipo, clase = '') =>
  el('span', { class: `pg-logo ${['familia', 'pareja'].includes(tipo) ? 't-familia' : 't-grupo'} ${clase}`.trim(), 'aria-hidden': 'true' }, iniciales(nombre));

/** Abre la hoja de abajo con nodos (no HTML). */
function hojaCon(app, titulo, ...cuerpo) {
  app.hoja('', (h) => {
    h.append(el('div', { class: 'hoja-cab' }, el('h2', {}, titulo)), el('div', { class: 'form-hoja pg-hoja' }, ...cuerpo));
    setTimeout(() => h.querySelector('[autofocus]')?.focus(), 230);
  });
}
const pie = (...botones) => el('div', { class: 'hoja-pie' }, ...botones);
const btnCerrar = (texto = 'Cancelar') => el('button', { class: 'btn sec', type: 'button', 'data-cerrar-hoja': true }, texto);
const cajaError = () => el('p', { class: 'error', role: 'alert', hidden: true });
const mostrarError = (caja, e) => { caja.textContent = typeof e === 'string' ? e : mensajeGrupo(e); caja.hidden = false; };

/**
 * Hoja de confirmación del producto (en lugar del cuadro del navegador). Resuelve true si la persona confirma.
 * «Cancelar» queda con el foco: lo seguro es lo primero.
 */
export function confirmar(app, { titulo, texto, boton, peligro = false }) {
  return new Promise((resolver) => {
    let listo = false;
    const fin = (v) => { if (!listo) { listo = true; resolver(v); } };
    const no = el('button', { class: 'btn sec', type: 'button', 'data-cerrar-hoja': true, autofocus: true, onclick: () => fin(false) }, 'Cancelar');
    const si = el('button', { class: `btn ${peligro ? 'peligro' : 'prim'}`, type: 'button', onclick: () => { fin(true); app.cerrarHoja(); } }, boton);
    hojaCon(app, titulo, el('p', { class: 'pg-texto' }, texto), pie(no, si));
  });
}

/** Bloquea el botón mientras corre la acción; si falla, muestra el error. */
async function conBoton(boton, caja, fn) {
  boton.disabled = true;
  if (caja) caja.hidden = true;
  try { await fn(); } catch (e) { if (caja) mostrarError(caja, e); boton.disabled = false; }
}
/** Pestañas en píldora con flechas del teclado. */
function pestanasNodo(lista, actual, alElegir, etiqueta) {
  const caja = el('div', { class: 'segmento pg-pestanas', role: 'tablist', 'aria-label': etiqueta });
  for (const [k, t, n] of lista) {
    caja.append(el('button', { type: 'button', role: 'tab', 'aria-selected': String(actual === k), tabindex: actual === k ? '0' : '-1', class: actual === k ? 'sel' : '', 'data-pestana': k, onclick: () => alElegir(k) },
      t, n != null ? el('span', { class: 'cuenta' }, String(n)) : null));
  }
  caja.addEventListener('keydown', (ev) => {
    if (!['ArrowRight', 'ArrowLeft'].includes(ev.key)) return;
    const bs = [...caja.querySelectorAll('[role=tab]')];
    const i = bs.indexOf(document.activeElement);
    if (i < 0) return;
    const b = bs[(i + (ev.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length];
    b.focus(); b.click();
  });
  return caja;
}

// ───────────────────────────── Lista de grupos ─────────────────────────────
const vistas = new Map(); // id del grupo → { pestana, busqueda, visibles }
const vistaDe = (id) => { if (!vistas.has(id)) vistas.set(id, { pestana: 'integrantes', busqueda: '', visibles: POR_PAGINA }); return vistas.get(id); };

export async function pintar(cont, app, grupoId) {
  // Todo va dentro de .pg (el contenedor se clona entre pantallas: no se le ponen clases propias).
  const raiz = el('div', { class: 'pg' });
  cont.replaceChildren(raiz);
  if (grupoId) return pintarGrupo(raiz, app, grupoId);
  const grupos = app.espacios.filter((e) => !e.esPersonal);
  const botonCrear = (clase = 'btn suave') => el('button', { class: clase, type: 'button', onclick: () => hojaNuevoGrupo(app) }, fijo(ico('mas')), 'Crear grupo');
  raiz.append(el('header', { class: 'banda cabeza' },
    el('div', { class: 'titulos' }, el('h1', {}, 'Grupos'),
      grupos.length ? el('p', { class: 'pg-resumen' }, `Estás en ${plural(grupos.length, 'grupo', 'grupos')}.`) : null),
    grupos.length ? botonCrear() : null, fijo(app.botonPerfil())));

  if (!grupos.length) {
    raiz.append(fijo(vacio('grupos', 'Crea o únete a un grupo', 'Familia, pareja, iglesia, trabajo o vecinos: compartan tareas y repártanse lo que hay que hacer. Invita por WhatsApp con un enlace.', '<span data-lugar-boton></span>')));
    raiz.querySelector('[data-lugar-boton]').replaceWith(botonCrear('btn prim'));
  } else {
    const metas = new Map();
    const filas = grupos.map((g) => {
      const meta = el('span', {}, nombreTipo(g.tipo));
      metas.set(g.id, { meta, g });
      return el('a', { class: 'pg-grupo', href: `#grupo/${encodeURIComponent(g.id)}` },
        logoGrupo(g.nombre, g.tipo),
        el('span', { class: 'cuerpo' }, el('span', { class: 'titulo' }, g.nombre),
          el('span', { class: 'meta' }, meta, etiquetaRolNodo(g.miRol))),
        fijo(ico('chev', 'class="i chev"')));
    });
    raiz.append(el('section', { class: 'seccion compacta', 'aria-label': 'Mis grupos' }, el('div', { class: 'pila' }, filas)));
    contarIntegrantes(app.datos, grupos.map((g) => g.id)).then((cuentas) => {
      for (const [id, { meta, g }] of metas) {
        const n = cuentas.get(id);
        if (n != null) meta.textContent = `${nombreTipo(g.tipo)} · ${plural(n, 'integrante', 'integrantes')}`;
      }
    }).catch(() => {});
  }
  raiz.append(el('p', { class: 'pg-pista' }, fijo(ico('cadena')), el('span', {}, '¿Te invitaron? Abre el enlace que te mandaron y te unirás aquí.')));
}

function hojaNuevoGrupo(app) {
  let tipo = '';
  const error = cajaError();
  const nombre = el('input', { name: 'nombre', maxlength: '120', required: true, autofocus: true, placeholder: 'Por ejemplo: Mi familia', autocomplete: 'off' });
  const chips = el('div', { class: 'chips elegir', role: 'radiogroup', 'aria-label': 'Tipo de grupo' }, TIPOS.map(([k, v]) =>
    el('button', { type: 'button', class: 'chip-op', role: 'radio', 'aria-checked': 'false', 'data-tipo': k, onclick: (ev) => {
      tipo = k;
      chips.querySelectorAll('[data-tipo]').forEach((b) => { const s = b === ev.currentTarget; b.classList.toggle('sel', s); b.setAttribute('aria-checked', String(s)); });
    } }, v)));
  const crear = el('button', { class: 'btn prim', type: 'submit' }, 'Crear grupo');
  const form = el('form', { class: 'form-hoja pg-hoja', novalidate: true },
    el('label', { class: 'campo' }, el('span', {}, 'Nombre del grupo'), nombre),
    el('div', { class: 'campo' }, el('span', {}, '¿Qué tipo de grupo es?'), chips),
    error, pie(btnCerrar(), crear));
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const fallo = validarNuevoGrupo(nombre.value, tipo);
    if (fallo) { mostrarError(error, fallo); return; }
    conBoton(crear, error, async () => {
      const id = await app.datos.crearGrupo(nombre.value.trim(), tipo);
      app.cerrarHoja();
      await app.cambio({ espacios: true });
      app.aviso('Grupo creado. Ahora invita a los demás.');
      app.ir(`grupo/${id}`);
    });
  };
  app.hoja('', (h) => { h.append(el('div', { class: 'hoja-cab' }, el('h2', {}, 'Nuevo grupo')), form); setTimeout(() => nombre.focus(), 230); });
}

// ───────────────────────────── Un grupo ─────────────────────────────
async function pintarGrupo(cont, app, id) {
  let g = app.espacios.find((e) => e.id === id);
  if (!g) { try { await app.cambio({ espacios: true }); } catch { /* se avisa abajo */ } g = app.espacios.find((e) => e.id === id); }
  if (!g || g.esPersonal) {
    cont.replaceChildren(fijo(vacio('grupos', 'No perteneces a este grupo', 'Puede que te hayan retirado o que el enlace esté mal.', '<a class="btn sec" href="#grupos">Ver mis grupos</a>')));
    return;
  }
  cont.replaceChildren(fijo(cargando()));
  const [gente, equipos] = await Promise.all([cargarIntegrantes(app.datos, id), app.datos.equipos(id)]);
  const yo = app.datos.miId();
  const chico = esGrupoChico(gente.length, equipos.length);
  const p = permisos(g.nivel);
  const v = vistaDe(id);
  const pestanas = [['integrantes', 'Integrantes', gente.length]];
  if (!chico) pestanas.push(['equipos', 'Equipos', equipos.length]);
  pestanas.push(['tareas', 'Tareas']);
  if (!chico && p.invitar) pestanas.push(['invitaciones', 'Invitaciones']);
  pestanas.push(['permisos', 'Permisos']);
  if (!pestanas.some(([k]) => k === v.pestana)) v.pestana = 'integrantes';
  const ctx = { app, g, gente, equipos, yo, chico, p, v, carga: null, recargar: () => pintarGrupo(cont, app, id) };

  const dueno = gente.find((x) => x.rol === 'propietario');
  const lugar = el('div', { class: 'pg-lugar', role: 'tabpanel', 'aria-label': pestanas.find(([k]) => k === v.pestana)[1] });
  const invitar = p.invitar ? el('button', { class: 'btn prim', type: 'button', onclick: () => hojaInvitar(ctx) }, fijo(ico('whats')), 'Invitar') : null;
  cont.replaceChildren(
    el('div', { class: 'banda' },
      el('div', { class: 'barra-sup' },
        el('a', { class: 'btn-icono', href: '#grupos', 'aria-label': 'Volver a mis grupos', html: ico('atras') }),
        el('span', { class: 'medio' }, 'Grupos'),
        el('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Opciones del grupo', 'aria-haspopup': 'dialog', html: ico('mas-opc'), onclick: () => hojaOpcionesGrupo(ctx) })),
      el('header', { class: 'pg-cab' },
        logoGrupo(g.nombre, g.tipo, 'grande'),
        el('div', { class: 'pg-cab-txt' },
          el('h1', {}, g.nombre),
          el('p', { class: 'pg-cab-meta' }, `${nombreTipo(g.tipo)} · ${plural(gente.length, 'integrante', 'integrantes')}`,
            dueno && dueno.usuarioId !== yo ? ` · Propietario: ${dueno.nombre}` : '')),
        g.descripcion ? el('p', { class: 'pg-cab-desc' }, g.descripcion) : null,
        el('div', { class: 'pg-cab-pie' }, el('span', { class: 'pg-turol' }, 'Tu rol', etiquetaRolNodo(g.miRol, chico)), invitar)),
      pestanasNodo(pestanas, v.pestana, (k) => { v.pestana = k; v.enfocar = true; ctx.recargar(); }, 'Partes del grupo')),
    lugar);
  // Pestañas que no caben (celular): la elegida queda a la vista y el borde avisa que hay más.
  const tira = cont.querySelector('.pg-pestanas');
  const marcarTira = () => {
    tira.classList.toggle('desliza', tira.scrollWidth > tira.clientWidth + 1);
    tira.classList.toggle('al-final', tira.scrollLeft + tira.clientWidth >= tira.scrollWidth - 2);
  };
  tira.addEventListener('scroll', marcarTira, { passive: true });
  requestAnimationFrame(() => {
    const sel = tira.querySelector('.sel');
    if (sel && tira.scrollWidth > tira.clientWidth) tira.scrollLeft += sel.getBoundingClientRect().left - tira.getBoundingClientRect().left - (tira.clientWidth - sel.offsetWidth) / 2;
    marcarTira();
  });
  if (v.enfocar) { v.enfocar = false; tira.querySelector('[aria-selected=true]')?.focus({ preventScroll: true }); }

  if (v.pestana === 'integrantes') return pintarIntegrantes(lugar, ctx);
  if (v.pestana === 'equipos') return pintarEquipos(lugar, ctx);
  if (v.pestana === 'invitaciones') return pintarInvitaciones(lugar, ctx);
  if (v.pestana === 'permisos') return pintarPermisos(lugar, ctx);
  return pintarTareas(lugar, ctx);
}

/** Menú ⋯ del grupo: organizar en equipos (grupo chico), pasar la propiedad y salir. */
function hojaOpcionesGrupo(ctx) {
  const { app, g, gente, chico, p } = ctx;
  const opcion = (icono, titulo, sub, fn, peligro = false) => el('button', { class: `opcion${peligro ? ' pg-peligro' : ''}`, type: 'button', onclick: fn },
    el('span', { class: 'ico', html: ico(icono) }), el('span', {}, el('b', {}, titulo), el('small', {}, sub)), fijo(ico('chev', 'class="i chev"')));
  const ops = [];
  if (chico && p.equipos && gente.length > 2) ops.push(opcion('grupos', 'Organizar en equipos', 'Útil si el grupo crece: reparte el trabajo por áreas.', () => hojaEquipo(ctx, null)));
  if (p.transferir && gente.length > 1) ops.push(opcion('sello', 'Pasar la propiedad', 'Otra persona queda como dueña del grupo.', () => hojaTransferir(ctx)));
  ops.push(opcion('atras', 'Salir del grupo', g.miRol === 'propietario' ? 'Primero tienes que pasar la propiedad.' : 'Dejarás de ver sus tareas.', () => hojaSalir(ctx), true));
  hojaCon(app, g.nombre, el('div', { class: 'opciones pg-opciones' }, ops), pie(btnCerrar('Cerrar')));
}

// ── Integrantes ──
function filaPersona(ctx, persona) {
  const { g, yo, chico, carga } = ctx;
  const soyYo = persona.usuarioId === yo;
  const puede = puedoGestionarA(g.nivel, persona, yo);
  const n = carga?.get(persona.usuarioId) ?? 0;
  return el('div', { class: `persona pg-persona${administra(persona.rol) ? ' destacada' : ''}` },
    avatarNodo(persona.usuarioId, persona.nombre),
    el('div', { class: 'quien' },
      el('div', { class: 'nombre' }, persona.nombre, soyYo ? el('span', { class: 'etq-discreta' }, 'tú') : null),
      el('div', { class: 'pg-linea' }, etiquetaRolNodo(persona.rol, chico),
        carga ? el('span', { class: `pg-carga${n ? '' : ' cero'}` }, textoCarga(n)) : null)),
    puede ? el('button', { class: 'btn-icono', type: 'button', 'aria-label': `Opciones de ${persona.nombre}`, 'aria-haspopup': 'dialog', html: ico('mas-opc'), onclick: () => hojaPersona(ctx, persona) }) : null);
}

function pintarIntegrantes(lugar, ctx) {
  const { app, g, gente, chico, p, v } = ctx;
  const listas = el('div');
  const masLugar = el('div');
  const pintarLista = () => {
    const busca = chico ? '' : v.busqueda.trim();
    const filtrados = filtrarIntegrantes(gente, busca);
    const r = recorte(filtrados, v.visibles);
    listas.replaceChildren();
    masLugar.replaceChildren();
    if (!r.filas.length) { masLugar.append(el('p', { class: 'nota-suave' }, `Nadie coincide con «${busca}».`)); return; }
    // Sin búsqueda y en grupos que no son chicos: primero quienes administran, aparte.
    const arriba = !chico && !busca ? r.filas.filter((x) => administra(x.rol)) : [];
    const resto = r.filas.filter((x) => !arriba.includes(x));
    const bloque = (titulo, cuantos, filas) => el('section', { class: 'seccion compacta' },
      el('div', { class: 'seccion-cab' }, el('h2', {}, titulo, el('span', { class: 'cuenta' }, String(cuantos)))),
      el('div', { class: 'grupo-filas' }, filas.map((x) => filaPersona(ctx, x))));
    if (arriba.length) listas.append(bloque('Administran', gente.filter((x) => administra(x.rol)).length, arriba));
    if (resto.length) listas.append(bloque(busca ? 'Resultados' : arriba.length ? 'Integrantes' : 'Todos', busca ? filtrados.length : arriba.length ? gente.length - arriba.length : gente.length, resto));
    if (r.hayMas) {
      masLugar.append(el('div', { class: 'pg-paginas' }, el('span', {}, `Mostrando ${r.filas.length} de ${r.total}`),
        el('button', { class: 'btn sec', type: 'button', onclick: () => { v.visibles += POR_PAGINA; pintarLista(); } }, 'Ver más')));
    }
  };

  const partes = [];
  if (!chico) {
    const buscar = el('input', { type: 'search', value: v.busqueda, placeholder: 'Buscar por nombre o rol', 'aria-label': 'Buscar integrantes', autocomplete: 'off', enterkeyhint: 'search' });
    buscar.addEventListener('input', () => { v.busqueda = buscar.value; v.visibles = POR_PAGINA; pintarLista(); });
    partes.push(el('form', { class: 'agregar pg-buscar', role: 'search', onsubmit: (ev) => ev.preventDefault() }, fijo(ico('gente')), buscar));
  }
  partes.push(listas, masLugar);
  if (gente.length === 1) {
    partes.push(el('div', { class: 'vacio chico' }, fijo(ico('grupos')), el('p', { class: 'vacio-t' }, 'Por ahora estás solo en el grupo'),
      el('p', { class: 'vacio-x' }, p.invitar ? 'Toca «Invitar» y manda el enlace por WhatsApp.' : 'Pide a quien administra que invite a los demás.')));
  }
  if (chico && p.invitar) partes.push(seccionInvitaciones(ctx));
  lugar.replaceChildren(...partes);
  pintarLista();
  // Tareas abiertas de cada quien: llega después y solo se muestra si se pudo saber.
  cargaDeIntegrantes(app.datos, g.id).then((m) => { if (m && lugar.isConnected !== false) { ctx.carga = m; pintarLista(); } });
}

// ── Invitaciones ──
function pintarInvitaciones(lugar, ctx) {
  lugar.replaceChildren(seccionInvitaciones(ctx));
}
function seccionInvitaciones(ctx) {
  const { app, g, chico } = ctx;
  const cuerpo = el('div', {}, fijo(cargando('Buscando enlaces…')));
  // Sin botón propio: «Invitar» (arriba) es el único que crea enlaces.
  const sec = el('section', { class: 'seccion compacta' }, el('div', { class: 'seccion-cab' }, el('h2', {}, 'Enlaces de invitación activos')), cuerpo);
  ctx.refrescarInvitaciones = async () => {
    try {
      const invs = await listarInvitaciones(app.datos, g.id);
      if (!invs.length) {
        cuerpo.replaceChildren(el('div', { class: 'vacio chico' }, fijo(ico('cadena')), el('p', { class: 'vacio-t' }, 'No hay enlaces activos'),
          el('p', { class: 'vacio-x' }, 'Toca «Invitar» para mandar uno por WhatsApp.')));
        return;
      }
      cuerpo.replaceChildren(el('div', { class: 'grupo-filas' }, invs.map((i) => {
        const anular = el('button', { class: 'btn peligro', type: 'button', 'aria-label': `Anular el enlace para entrar como ${etiquetaRol(i.rol, chico).toLowerCase()}` }, 'Anular');
        anular.onclick = async () => {
          const si = await confirmar(app, { titulo: '¿Anular este enlace?', texto: 'Quien lo tenga ya no podrá unirse con él. Las personas que ya entraron siguen en el grupo.', boton: 'Anular enlace', peligro: true });
          if (!si) return;
          conBoton(anular, null, async () => {
            try { await anularInvitacion(app.datos, i.id); app.aviso('Enlace anulado.'); await ctx.refrescarInvitaciones(); } catch (e) { app.aviso(mensajeGrupo(e), 'error'); anular.disabled = false; }
          });
        };
        return el('div', { class: 'persona pg-persona' }, el('span', { class: 'pg-ico-fila', 'aria-hidden': 'true', html: ico('cadena') }),
          el('div', { class: 'quien' }, el('div', { class: 'nombre' }, `Entra como ${etiquetaRol(i.rol, chico).toLowerCase()}`),
            el('div', { class: 'rol' }, `${textoVenceInvitacion(i.expiraEn)} · ${plural(i.usos, 'uso', 'usos')}${i.usosMax ? ` de ${i.usosMax}` : ''}`)), anular);
      })), el('p', { class: 'nota' }, 'Por seguridad, el enlace solo se ve al crearlo. Si lo perdiste, anúlalo y crea otro.'));
    } catch (e) { cuerpo.replaceChildren(el('p', { class: 'nota-suave' }, mensajeGrupo(e))); }
  };
  ctx.refrescarInvitaciones();
  return sec;
}

// ── Permisos (qué puede hacer cada rol) ──
function pintarPermisos(lugar, ctx) {
  const { g, chico } = ctx;
  const filas = filasPermisos(chico).map((f) => el('div', { class: `pg-permiso${f.rol === g.miRol ? ' mio' : ''}` },
    el('div', { class: 'pg-permiso-cab' }, etiquetaRolNodo(f.rol, chico), f.rol === g.miRol ? el('span', { class: 'etq' }, 'Tu rol') : null),
    f.heredaDe ? el('p', { class: 'pg-hereda' }, `Todo lo de ${f.heredaDe}, y además:`) : null,
    el('ul', {}, f.puede.map((t) => el('li', {}, t))),
    f.nota ? el('p', { class: 'pg-hereda' }, f.nota) : null));
  lugar.replaceChildren(el('section', { class: 'seccion compacta' },
    el('div', { class: 'seccion-cab' }, el('h2', {}, 'Qué puede hacer cada rol')),
    el('div', { class: 'grupo-filas' }, filas),
    el('p', { class: 'nota' }, chico ? 'En un grupo chico todo es más simple: quien administra invita y reparte; los demás participan.'
      : 'Nadie puede dar un rol igual o mayor que el suyo. Solo el propietario nombra administradores.')));
}

function selectorRol(ctx, actual) {
  const { g, chico } = ctx;
  const opciones = chico ? rolesSimples(g.nivel) : rolesQuePuedoDar(g.nivel);
  if (!opciones.some(([k]) => k === actual)) opciones.unshift([actual, etiquetaRol(actual, chico)]);
  return el('select', { name: 'rol', 'aria-label': 'Rol' }, opciones.map(([k, t]) => el('option', { value: k, selected: k === actual }, t)));
}

/** El ÚNICO menú de cada persona: cambiar rol, hacerle dueño, retirar. */
function hojaPersona(ctx, persona) {
  const { app, g, chico, p, carga } = ctx;
  const error = cajaError();
  const sel = selectorRol(ctx, persona.rol);
  const guardar = el('button', { class: 'btn prim', type: 'button' }, 'Guardar rol');
  guardar.onclick = () => conBoton(guardar, error, async () => {
    if (sel.value === persona.rol) { app.cerrarHoja(); return; }
    await app.datos.cambiarRol(g.id, persona.usuarioId, sel.value);
    app.cerrarHoja(); app.aviso('Rol cambiado.'); await app.cambio(); ctx.recargar();
  });
  const opcion = (icono, titulo, sub, fn, peligro = false) => el('button', { class: `opcion${peligro ? ' pg-peligro' : ''}`, type: 'button', onclick: fn },
    el('span', { class: 'ico', html: ico(icono) }), el('span', {}, el('b', {}, titulo), el('small', {}, sub)), fijo(ico('chev', 'class="i chev"')));
  const ops = [];
  if (p.transferir) ops.push(opcion('sello', 'Hacerle dueño del grupo', 'Tú quedarás como administrador.', () => hojaTransferir(ctx, persona)));
  ops.push(opcion('cerrar', 'Retirar del grupo', 'Antes te preguntamos qué hacer con sus tareas.', () => hojaRetirar(ctx, persona, false), true));
  hojaCon(app, persona.nombre,
    el('div', { class: 'pg-linea' }, etiquetaRolNodo(persona.rol, chico), carga ? el('span', { class: 'pg-carga' }, textoCarga(carga.get(persona.usuarioId) ?? 0)) : null),
    el('div', { class: 'pg-rol-form' },
      el('label', { class: 'campo' }, el('span', {}, chico ? '¿Qué puede hacer?' : 'Cambiar rol'), sel),
      guardar),
    chico ? null : el('p', { class: 'nota' }, 'Solo puedes dar roles menores que el tuyo.'),
    error,
    el('div', { class: 'opciones pg-opciones' }, ops),
    pie(btnCerrar('Cerrar')));
}

/** Retirar a alguien (o salir yo): muestra sus tareas pendientes y pregunta qué hacer con ellas. */
async function hojaRetirar(ctx, persona, soyYo) {
  const { app, g, gente, equipos } = ctx;
  hojaCon(app, soyYo ? 'Salir del grupo' : `Retirar a ${persona.nombre}`, fijo(cargando('Buscando tareas pendientes…')));
  let tareas;
  try { tareas = await tareasDeIntegrante(app.datos, g.id, persona.usuarioId); } catch (e) {
    hojaCon(app, soyYo ? 'Salir del grupo' : `Retirar a ${persona.nombre}`, el('p', { class: 'error' }, mensajeGrupo(e)), pie(btnCerrar('Cerrar')));
    return;
  }
  const error = cajaError();
  const destinos = destinosDeTareas(gente, persona.usuarioId);
  const puedeRepartir = g.nivel >= 50; // solo un administrador pasa tareas a otra persona
  let modo = 'sin_responsable';
  const selDestino = el('select', { 'aria-label': 'Pasar las tareas a', disabled: true },
    el('option', { value: '' }, 'Elige a una persona'), destinos.map((d) => el('option', { value: d.usuarioId }, d.nombre)));
  const radio = (valor, texto, extra = null) => {
    const r = el('input', { type: 'radio', name: 'modo', value: valor, checked: valor === modo });
    r.onchange = () => { modo = valor; selDestino.disabled = modo !== 'persona'; };
    return el('label', { class: 'casilla' }, r, el('span', {}, texto), extra);
  };
  const partes = [];
  if (tareas.length) {
    const muestra = tareas.slice(0, 8);
    partes.push(el('p', { class: 'pg-texto' }, soyYo ? `Tienes ${plural(tareas.length, 'tarea pendiente', 'tareas pendientes')} en este grupo:` : `Tiene ${plural(tareas.length, 'tarea pendiente', 'tareas pendientes')}:`),
      el('ul', { class: 'pg-lista-tareas' }, muestra.map((t) => el('li', {}, t.titulo)),
        tareas.length > muestra.length ? el('li', {}, `y ${tareas.length - muestra.length} más`) : null));
    const ops = [];
    if (puedeRepartir && destinos.length) ops.push(radio('persona', 'Pasarlas a otra persona'), el('label', { class: 'campo' }, selDestino));
    if (puedeRepartir && equipos.length) ops.push(radio('coordinador', 'Pasarlas al coordinador de su equipo (si no tiene, quedan sin responsable)'));
    ops.push(radio('sin_responsable', puedeRepartir ? 'Dejarlas sin responsable (se reparten después)' : 'Quedarán sin responsable y alguien del grupo las tomará'));
    partes.push(el('div', { class: 'campo', role: 'radiogroup', 'aria-label': '¿Qué pasa con esas tareas?' }, el('span', {}, '¿Qué pasa con esas tareas?'), ops));
  } else {
    partes.push(el('p', { class: 'pg-texto' }, soyYo ? 'No tienes tareas pendientes en este grupo.' : 'No tiene tareas pendientes en este grupo.'));
  }
  const confirmarBtn = el('button', { class: 'btn peligro', type: 'button' }, soyYo ? 'Salir del grupo' : 'Retirar');
  confirmarBtn.onclick = () => conBoton(confirmarBtn, error, async () => {
    const movidas = await retirarConTareas(app.datos, g.id, persona.usuarioId, { modo, destino: selDestino.value || null, hayTareas: tareas.length > 0 });
    app.cerrarHoja();
    if (soyYo) {
      await app.cambio({ espacios: true });
      app.aviso('Saliste del grupo.');
      app.ir('grupos');
      return;
    }
    app.aviso(movidas ? `Retirado. Se movieron ${plural(movidas, 'tarea', 'tareas')}.` : 'Retirado del grupo.');
    await app.cambio();
    ctx.recargar();
  });
  hojaCon(app, soyYo ? 'Salir del grupo' : `Retirar a ${persona.nombre}`, ...partes,
    el('p', { class: 'nota' }, soyYo ? 'Para volver necesitarás un enlace nuevo.' : 'Podrá volver solo con un enlace nuevo.'), error, pie(btnCerrar(), confirmarBtn));
}

function hojaSalir(ctx) {
  const { app, g, gente, yo, p } = ctx;
  if (g.miRol === 'propietario') {
    const pasar = gente.length > 1 && p.transferir ? el('button', { class: 'btn prim', type: 'button', onclick: () => hojaTransferir(ctx) }, 'Pasar la propiedad') : null;
    hojaCon(app, 'Salir del grupo',
      el('p', { class: 'pg-texto' }, gente.length > 1
        ? 'Eres el dueño del grupo. Antes de salir, pasa la propiedad a otra persona; luego podrás salir.'
        : 'Eres la única persona del grupo. Invita a alguien y pásale la propiedad si quieres salir.'),
      pie(btnCerrar('Cerrar'), pasar));
    return;
  }
  hojaRetirar(ctx, gente.find((x) => x.usuarioId === yo) ?? { usuarioId: yo, nombre: 'Tú', nivel: g.nivel, rol: g.miRol }, true);
}

function hojaTransferir(ctx, elegido = null) {
  const { app, g, gente, yo } = ctx;
  const otros = gente.filter((x) => x.usuarioId !== yo);
  const error = cajaError();
  const sel = el('select', { 'aria-label': 'Nueva persona dueña' }, el('option', { value: '' }, 'Elige a una persona'),
    otros.map((x) => el('option', { value: x.usuarioId, selected: x.usuarioId === elegido?.usuarioId }, x.nombre)));
  const pasar = el('button', { class: 'btn prim', type: 'button' }, 'Pasar la propiedad');
  const aviso = el('p', { class: 'nota-aviso', hidden: true, role: 'alert' });
  let pidioConfirmar = false;
  pasar.onclick = () => {
    if (!sel.value) { mostrarError(error, 'Elige a quién le pasas el grupo.'); return; }
    const nombre = otros.find((x) => x.usuarioId === sel.value)?.nombre ?? 'esa persona';
    // Confirmación en la misma hoja: el primer toque explica, el segundo pasa la propiedad.
    if (!pidioConfirmar) {
      pidioConfirmar = true;
      aviso.replaceChildren(fijo(ico('aviso')), el('span', {}, `¿Pasarle el grupo a ${nombre}? Tú quedarás como administrador y no podrás deshacerlo por tu cuenta. Toca otra vez para confirmar.`));
      aviso.hidden = false;
      pasar.textContent = 'Sí, pasar la propiedad';
      return;
    }
    conBoton(pasar, error, async () => {
      await transferirPropiedad(app.datos, g.id, sel.value);
      app.cerrarHoja(); app.aviso('Listo: el grupo tiene nuevo dueño.');
      await app.cambio({ espacios: true }); ctx.recargar();
    });
  };
  sel.onchange = () => { pidioConfirmar = false; aviso.hidden = true; pasar.textContent = 'Pasar la propiedad'; };
  hojaCon(app, 'Pasar la propiedad',
    el('p', { class: 'pg-texto' }, 'La persona elegida será la dueña del grupo. Tú quedarás como administrador.'),
    el('label', { class: 'campo' }, el('span', {}, 'Nueva persona dueña'), sel), aviso, error, pie(btnCerrar(), pasar));
}

// ── Equipos ──
function pintarEquipos(lugar, ctx) {
  const { equipos, gente, p } = ctx;
  const nombreDe = new Map(gente.map((x) => [x.usuarioId, x.nombre]));
  const conEquipo = new Set(equipos.flatMap((e) => e.integrantes));
  const sinEquipo = gente.filter((x) => !conEquipo.has(x.usuarioId)).length;
  const nuevo = p.equipos ? el('button', { class: 'btn suave', type: 'button', onclick: () => hojaEquipo(ctx, null) }, fijo(ico('mas')), 'Nuevo equipo') : null;
  lugar.replaceChildren(el('section', { class: 'seccion compacta' },
    el('div', { class: 'seccion-cab' }, el('h2', {}, 'Equipos', el('span', { class: 'cuenta' }, String(equipos.length))), nuevo),
    equipos.length
      ? el('div', { class: 'grupo-filas' }, equipos.map((e) => el('button', { class: 'pg-equipo', type: 'button', onclick: () => hojaEquipo(ctx, e) },
        el('span', { class: 'pg-ico-fila', html: ico('grupos') }),
        el('span', { class: 'cuerpo' }, el('span', { class: 'titulo' }, e.nombre),
          el('span', { class: 'meta' }, `${e.coordinador ? `Coordina ${nombreDe.get(e.coordinador) ?? 'alguien del grupo'}` : 'Sin coordinador'} · ${plural(e.integrantes.length, 'persona', 'personas')}`)),
        fijo(ico('chev', 'class="i chev"')))))
      : el('div', { class: 'vacio chico' }, fijo(ico('grupos')), el('p', { class: 'vacio-t' }, 'Todavía no hay equipos'),
        el('p', { class: 'vacio-x' }, 'Son opcionales: sirven para repartir el trabajo por áreas (cocina, transporte, finanzas…).')),
    equipos.length && sinEquipo ? el('p', { class: 'pg-pista' }, fijo(ico('gente')), el('span', {}, plural(sinEquipo, 'persona todavía sin equipo', 'personas todavía sin equipo'))) : null));
}

function hojaEquipo(ctx, equipo) {
  const { app, g, gente, yo } = ctx;
  const error = cajaError();
  const opcionesCoord = (actual) => [el('option', { value: '' }, 'Nadie por ahora'),
    ...gente.map((x) => el('option', { value: x.usuarioId, selected: x.usuarioId === actual }, x.nombre))];

  if (!equipo) {
    const nombre = el('input', { maxlength: '120', required: true, autofocus: true, placeholder: 'Por ejemplo: Cocina', autocomplete: 'off' });
    const coord = el('select', { 'aria-label': 'Coordinador' }, opcionesCoord(null));
    const crear = el('button', { class: 'btn prim', type: 'button' }, 'Crear equipo');
    crear.onclick = () => {
      if (!nombre.value.trim()) { mostrarError(error, 'Ponle un nombre al equipo.'); return; }
      conBoton(crear, error, async () => {
        await app.datos.crearEquipo(g.id, nombre.value, coord.value || null);
        app.cerrarHoja(); app.aviso('Equipo creado.'); ctx.v.pestana = 'equipos'; ctx.recargar();
      });
    };
    hojaCon(app, 'Nuevo equipo', el('label', { class: 'campo' }, el('span', {}, 'Nombre del equipo'), nombre),
      el('label', { class: 'campo' }, el('span', {}, 'Coordinador ', el('small', {}, '(opcional)')), coord), error, pie(btnCerrar(), crear));
    return;
  }

  const admin = g.nivel >= 50;
  const puede = admin || equipo.coordinador === yo;
  const miembros = new Set(equipo.integrantes);
  let cambio = false;
  const chips = el('div', { class: 'chips elegir' });
  const buscar = el('input', { type: 'search', placeholder: 'Buscar persona', 'aria-label': 'Buscar persona', autocomplete: 'off' });
  const pintarChips = () => {
    // Primero los del equipo; como mucho 50 a la vista para que no se vuelva una sábana.
    const lista = filtrarIntegrantes(gente, buscar.value).sort((a, b) => Number(miembros.has(b.usuarioId)) - Number(miembros.has(a.usuarioId)));
    const r = recorte(lista);
    chips.replaceChildren(...[...r.filas.map((x) => {
      const b = el('button', { type: 'button', class: `chip-op${miembros.has(x.usuarioId) ? ' sel' : ''}`, 'aria-pressed': String(miembros.has(x.usuarioId)), disabled: !puede }, x.nombre);
      b.onclick = () => conBoton(b, error, async () => {
        if (miembros.has(x.usuarioId)) { await app.datos.quitarDeEquipo(equipo.id, x.usuarioId); miembros.delete(x.usuarioId); } else { await app.datos.agregarAEquipo(equipo.id, x.usuarioId); miembros.add(x.usuarioId); }
        cambio = true; b.disabled = false; b.classList.toggle('sel', miembros.has(x.usuarioId)); b.setAttribute('aria-pressed', String(miembros.has(x.usuarioId)));
      });
      return b;
    }), r.hayMas ? el('p', { class: 'nota pg-ancho' }, `Hay ${r.total - r.filas.length} más: busca por nombre.`) : null].filter(Boolean));
  };
  buscar.addEventListener('input', pintarChips);
  const coord = admin ? el('select', { 'aria-label': 'Coordinador' }, opcionesCoord(equipo.coordinador)) : null;
  if (coord) {
    coord.onchange = async () => {
      coord.disabled = true;
      try { await cambiarCoordinador(app.datos, equipo.id, coord.value || null); if (coord.value) miembros.add(coord.value); cambio = true; app.aviso('Coordinador cambiado.'); pintarChips(); } catch (e) { mostrarError(error, e); }
      coord.disabled = false;
    };
  }
  const cerrar = btnCerrar('Listo');
  cerrar.addEventListener('click', () => { if (cambio) ctx.recargar(); });
  hojaCon(app, equipo.nombre,
    coord ? el('label', { class: 'campo' }, el('span', {}, 'Coordinador'), coord) : null,
    el('div', { class: 'campo' }, el('span', {}, 'Integrantes del equipo ', puede ? el('small', {}, '(toca para agregar o quitar)') : null),
      gente.length > POR_PAGINA / 2 ? el('div', { class: 'agregar pg-buscar' }, buscar) : null, chips),
    error, pie(cerrar));
  pintarChips();
}

// ── Tareas del grupo (lo mío en este grupo + aviso de tareas sin responsable) ──
async function pintarTareas(lugar, ctx) {
  const { app, g } = ctx;
  lugar.replaceChildren(fijo(cargando()));
  const filtros = { espacio: g.id };
  const [venc, hoy, prox] = await Promise.all(['vencidas', 'hoy', 'proximas'].map((x) => app.datos.bandeja(x, { filtros, limite: 50 })));
  let sinResp = [];
  if (g.nivel >= 30) { try { sinResp = await app.datos.tareasSinResponsable(g.id); } catch { sinResp = []; } }
  const filas = [...venc.filas, ...hoy.filas, ...prox.filas];
  // filaBandeja es el renglón común de la app y ya escapa cada dato de la base.
  lugar.innerHTML = `${sinResp.length ? `<div class="aviso">${ico('aviso')}<span>${sinResp.length === 1 ? '1 tarea sin responsable' : `${sinResp.length} tareas sin responsable`}</span><a class="btn" href="#centro">Ver sugerencias</a></div>` : ''}
    ${filas.length ? seccion('Lo tuyo en este grupo', filas.length, filas.map((t) => filaBandeja(t, { espacios: app.espaciosPorId() })).join(''))
    : vacio('hoy', 'No tienes tareas en este grupo', 'Crea una con «+» y elige este grupo.')}`;
}

// ── Invitar (WhatsApp a 2 toques: «Invitar» → «Enviar por WhatsApp») ──
function hojaInvitar(ctx) {
  const { app, g, chico } = ctx;
  const error = cajaError();
  const roles = chico ? rolesSimples(g.nivel) : rolesQuePuedoDar(g.nivel);
  const porDefecto = roles.some(([k]) => k === 'responsable') ? 'responsable' : roles[roles.length - 1]?.[0];
  const rol = el('select', { name: 'rol' }, roles.map(([k, t]) => el('option', { value: k, selected: k === porDefecto }, t)));
  const dias = el('select', { name: 'dias' }, [[1, '1 día'], [7, '7 días'], [30, '30 días']].map(([n, t]) => el('option', { value: String(n), selected: n === 7 }, t)));
  const resumen = el('p', { class: 'pg-texto' });
  const pintarResumen = () => {
    resumen.textContent = `Entra como ${etiquetaRol(rol.value, chico).toLowerCase()}. El enlace sirve ${dias.value === '1' ? '1 día' : `${dias.value} días`} y lo puedes anular cuando quieras.`;
  };
  rol.onchange = pintarResumen; dias.onchange = pintarResumen;
  pintarResumen();
  const ajustes = el('details', { class: 'pg-ajustes-enlace' }, el('summary', {}, 'Cambiar rol o vencimiento'),
    el('div', { class: 'dos-col' }, el('label', { class: 'campo' }, el('span', {}, chico ? 'Podrá' : 'Entra como'), rol),
      el('label', { class: 'campo' }, el('span', {}, 'El enlace vence en'), dias)));
  const lugarEnlace = el('div');
  let creado = null;
  const crearEnlace = async () => {
    if (creado) return creado;
    const { token } = await app.datos.crearInvitacion(g.id, rol.value, Number(dias.value));
    const enlace = enlaceInvitacion(token);
    creado = { enlace, mensaje: mensajeInvitacion(g.nombre, rol.value, enlace, chico) };
    mostrarEnlace();
    ctx.refrescarInvitaciones?.();
    return creado;
  };
  const whats = el('button', { class: 'btn prim', type: 'button' }, fijo(ico('whats')), 'Enviar por WhatsApp');
  const solo = el('button', { class: 'enlace', type: 'button' }, fijo(ico('cadena')), 'Crear solo el enlace (para copiarlo)');
  const lugarSolo = el('p', { class: 'pg-solo-enlace' }, solo);
  const botones = pie(btnCerrar('Cerrar'), whats);
  function mostrarEnlace() {
    const campo = el('input', { readonly: true, 'aria-label': 'Enlace de invitación' });
    campo.value = creado.enlace;
    const copiar = el('button', { class: 'btn sec', type: 'button' }, 'Copiar');
    copiar.onclick = async () => {
      try { await navigator.clipboard.writeText(creado.enlace); app.aviso('Enlace copiado.'); } catch { campo.select(); app.aviso('Mantén el dedo sobre el enlace para copiarlo.'); }
    };
    const compartir = navigator.share ? el('button', { class: 'btn sec', type: 'button', onclick: () => navigator.share({ title: NOMBRE_APP, text: creado.mensaje }).catch(() => {}) }, 'Compartir') : null;
    const abrirWhats = el('a', { class: 'btn prim', href: enlaceWhatsApp(creado.mensaje), target: '_blank', rel: 'noopener' }, fijo(ico('whats')), 'Enviar por WhatsApp');
    lugarEnlace.replaceChildren(el('p', { class: 'aviso ok' }, fijo(ico('check')), el('span', {}, 'Enlace listo. Mándalo a quien quieras invitar.')),
      el('div', { class: 'enlace-listo pg-enlace' }, campo), el('div', { class: 'pg-acciones pg-copiar' }, copiar, compartir));
    ajustes.hidden = true; lugarSolo.hidden = true;
    botones.replaceChildren(btnCerrar('Listo'), abrirWhats);
  }
  // La ventana se abre en el mismo toque (si no, el navegador la bloquea) y se llena cuando el enlace está listo.
  whats.onclick = () => {
    let ventana = null;
    try { ventana = window.open('', '_blank'); } catch { ventana = null; }
    conBoton(whats, error, async () => {
      try {
        const c = await crearEnlace();
        if (ventana && !ventana.closed) { ventana.opener = null; ventana.location.href = enlaceWhatsApp(c.mensaje); }
      } catch (e) { ventana?.close(); throw e; }
    });
  };
  solo.onclick = () => conBoton(solo, error, crearEnlace);
  hojaCon(app, `Invitar a ${g.nombre}`, resumen, ajustes, lugarSolo, error, lugarEnlace, botones);
}

/** Compatibilidad con la dirección vieja #unirse/<token>: la atiende la pantalla de invitación. */
export async function unirse(app, token) {
  const m = await import('./invitacion.mjs');
  return m.unirse(app, token);
}
