// Invitación por enlace: #invitacion/<token> (y la vieja #unirse/<token>).
// - Sin cuenta: ver_invitacion (funciona sin sesión) → «Te invitaron a <grupo> como <rol>» → crear cuenta o entrar;
//   el token se guarda y, al terminar de entrar, se retoma solo.
// - Con cuenta: «Unirme» → aceptar_invitacion → entra al grupo.
// Todo texto que viene de la base entra como nodo de texto.
import { ico, cargando } from '../componentes.mjs';
import { NOMBRE_APP } from '../config.mjs';
import { el, fijo, nombreTipo, etiquetaRol, etiquetaRolNodo, logoGrupo, mensajeGrupo } from './grupos.mjs';

export const CLAVE_TOKEN = 'paso-a-paso-invitacion';
/** La clave que app.mjs ya revisa al entrar (entrarALaApp → #unirse/<token>). */
export const CLAVE_APP = 'paso-a-paso-unirse';
const VIGENCIA_MS = 7 * 86400000;

// ───────────────────────────── Lógica pura ─────────────────────────────
/** Saca el token de '#invitacion/<token>' o '#unirse/<token>'; null si no parece un token. */
export function tokenDeRuta(hash) {
  const m = /^#?(?:invitacion|unirse)\/([^?#\s]+)/.exec(String(hash ?? ''));
  return m ? limpiarToken(m[1]) : null;
}
export function limpiarToken(t) {
  let x = String(t ?? '').trim();
  try { x = decodeURIComponent(x); } catch { /* se deja como vino */ }
  return /^[A-Za-z0-9_-]{16,200}$/.test(x) ? x : null;
}

const almacen = (tipo) => { try { return globalThis[tipo] ?? null; } catch { return null; } };
/** Guarda el token para retomarlo después de crear la cuenta o entrar. */
export function guardarToken(token) {
  const t = limpiarToken(token);
  if (!t) return false;
  try { almacen('localStorage')?.setItem(CLAVE_TOKEN, JSON.stringify({ token: t, en: Date.now() })); } catch { /* sin almacenamiento */ }
  try { almacen('sessionStorage')?.setItem(CLAVE_APP, t); } catch { /* sin almacenamiento */ }
  return true;
}
/** Token guardado y vigente (sin borrarlo). */
export function tokenGuardado(ahora = Date.now()) {
  try {
    const crudo = almacen('localStorage')?.getItem(CLAVE_TOKEN);
    if (crudo) {
      const { token, en } = JSON.parse(crudo);
      if (limpiarToken(token) && ahora - Number(en) < VIGENCIA_MS) return token;
    }
  } catch { /* nada guardado */ }
  try { return limpiarToken(almacen('sessionStorage')?.getItem(CLAVE_APP)); } catch { return null; }
}
export function borrarToken() {
  try { almacen('localStorage')?.removeItem(CLAVE_TOKEN); } catch { /* nada */ }
  try { almacen('sessionStorage')?.removeItem(CLAVE_APP); } catch { /* nada */ }
}
/** Texto principal de la invitación. */
export const textoInvitacion = (inv) => `Te invitaron a «${inv.espacioNombre}» como ${etiquetaRol(inv.rol).toLowerCase()}`;

/** Lee la invitación: { estado: 'valida'|'no_sirve'|'error', inv?, mensaje? }. */
export async function revisar(datos, token) {
  if (!limpiarToken(token)) return { estado: 'no_sirve' };
  try {
    const inv = await datos.verInvitacion(token);
    if (!inv || !inv.valida) return { estado: 'no_sirve', inv };
    return { estado: 'valida', inv };
  } catch (e) { return { estado: 'error', mensaje: mensajeGrupo(e) }; }
}
/** Acepta y devuelve el id del grupo. */
export async function aceptar(datos, token) {
  const id = await datos.aceptarInvitacion(token);
  borrarToken();
  return id;
}

// ───────────────────────────── Pantallas ─────────────────────────────
// Misma identidad que el resto: tarjeta con el logo del grupo, título, rol con icono y palabra, botones compactos a la derecha.
// Estilos en css/p-grupos.css (.pg-invitacion).
const tarjetaInvitacion = (inv) => el('div', { class: 'pg-invitacion-cab' },
  logoGrupo(inv.espacioNombre, inv.tipo, 'grande'),
  el('p', { class: 'eyebrow' }, 'Invitación'),
  el('h1', { class: 'pg-invitacion-titulo' }, `Te invitaron a «${inv.espacioNombre}»`),
  el('p', { class: 'pg-linea centro' }, el('span', {}, `${nombreTipo(inv.tipo)} · entras como`), etiquetaRolNodo(inv.rol)),
  el('p', { class: 'pg-texto' }, `Ahí se reparten las tareas en ${NOMBRE_APP}: cada quien ve lo suyo y el grupo ve cómo avanza.`));

const tarjeta = (...hijos) => el('section', { class: 'pg-invitacion', 'aria-label': 'Invitación a un grupo' }, ...hijos);
const acciones = (...b) => el('div', { class: 'pg-acciones' }, ...b);
const noSirve = (...botones) => tarjeta(el('div', { class: 'vacio chico' }, fijo(ico('aviso')), el('p', { class: 'vacio-t' }, 'Esta invitación ya no sirve'),
  el('p', { class: 'vacio-x' }, 'Venció, la anularon o ya se usó. Pide un enlace nuevo a quien te invitó.')), acciones(...botones));
const fallo = (mensaje, ...botones) => tarjeta(el('div', { class: 'vacio chico' }, fijo(ico('aviso')), el('p', { class: 'vacio-t' }, 'No se pudo abrir la invitación'),
  el('p', { class: 'vacio-x' }, mensaje)), acciones(...botones));

/** Con sesión: pinta la invitación en el contenedor y deja unirse. */
export async function pintar(cont, app, param) {
  const token = limpiarToken(param) ?? tokenDeRuta(globalThis.location?.hash) ?? tokenGuardado();
  const raiz = el('div', { class: 'pg pg-centrada' }, fijo(cargando('Revisando la invitación…')));
  cont.replaceChildren(raiz);
  const r = await revisar(app.datos, token);
  const irInicio = () => el('a', { class: 'btn sec', href: '#centro', onclick: () => borrarToken() }, 'Ir al inicio');
  if (r.estado === 'no_sirve') { borrarToken(); raiz.replaceChildren(noSirve(irInicio())); return; }
  if (r.estado === 'error') {
    const reintentar = el('button', { class: 'btn prim', type: 'button', onclick: () => pintar(cont, app, token) }, fijo(ico('refrescar')), 'Reintentar');
    raiz.replaceChildren(fallo(r.mensaje, irInicio(), reintentar));
    return;
  }
  const error = el('p', { class: 'error', role: 'alert', hidden: true });
  const unirme = el('button', { class: 'btn prim', type: 'button' }, fijo(ico('check')), 'Unirme al grupo');
  unirme.onclick = async () => {
    unirme.disabled = true; error.hidden = true;
    try {
      const id = await aceptar(app.datos, token);
      await app.cambio({ espacios: true });
      app.aviso('¡Bienvenido al grupo!');
      app.ir(`grupo/${id}`);
    } catch (e) { error.textContent = mensajeGrupo(e); error.hidden = false; unirme.disabled = false; }
  };
  raiz.replaceChildren(tarjeta(tarjetaInvitacion(r.inv), error,
    acciones(el('a', { class: 'btn sec', href: '#centro', onclick: () => borrarToken() }, 'Ahora no'), unirme)));
  unirme.focus();
}

/** Dirección #unirse/<token> o #invitacion/<token> con sesión abierta: se pinta en la pantalla principal. */
export async function unirse(app, token) {
  const cont = document.getElementById('principal');
  document.body.classList.remove('con-lateral');
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('sel', a.dataset.nav === 'grupos'));
  return pintar(cont, app, token);
}

/** SIN sesión: muestra la invitación (con el marco de la entrada) y manda a crear cuenta o entrar; al terminar, app.mjs la retoma. */
export async function pintarSinCuenta(raiz, app, param) {
  const token = limpiarToken(param) ?? tokenDeRuta(globalThis.location?.hash);
  document.body.classList.add('sin-nav', 'sin-fab');
  const marca = el('div', { class: 'marca-entrada', html: `<span class="logo">${ico('hoy')}</span>` }, el('b', {}, NOMBRE_APP));
  const caja = el('div', { class: 'entrada-caja' }, marca, fijo(cargando('Revisando la invitación…')));
  raiz.replaceChildren(el('div', { class: 'entrada pg-entrada' }, caja));
  const r = await revisar(app.datos, token);
  const irEntrada = async (modo) => {
    if (token) guardarToken(token);
    const entrada = await import('./entrada.mjs');
    entrada.pintar(raiz, app, { modo });
  };
  if (r.estado !== 'valida') {
    borrarToken();
    const seguir = el('button', { class: 'btn prim', type: 'button', onclick: () => irEntrada('entrar') }, 'Ir a la entrada');
    caja.replaceChildren(marca, r.estado === 'error' ? fallo(r.mensaje, seguir) : noSirve(seguir));
    return;
  }
  guardarToken(token);
  caja.replaceChildren(marca, tarjeta(tarjetaInvitacion(r.inv),
    el('p', { class: 'aviso info pg-sin-cuenta' }, fijo(ico('candado')), el('span', {}, 'Para unirte necesitas una cuenta. Es gratis y sin contraseña: entras con el código de Google Authenticator.')),
    acciones(el('button', { class: 'btn sec', type: 'button', onclick: () => irEntrada('entrar') }, 'Ya tengo cuenta'),
      el('button', { class: 'btn prim', type: 'button', onclick: () => irEntrada('crear') }, 'Crear cuenta y unirme'))));
}

/** Tras entrar a la app: si quedó una invitación pendiente, la abre. Devuelve true si la abrió. */
export function retomarPendiente(app) {
  const t = tokenGuardado();
  if (!t) return false;
  app.ir(`invitacion/${t}`);
  return true;
}
