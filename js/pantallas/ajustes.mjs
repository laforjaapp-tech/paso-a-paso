// Ajustes: tu nombre, Google Authenticator (estado, configurar en otro celular con QR, desactivar con código),
// cerrar sesión y versión de la app. Todo texto que viene de la base entra como nodo de texto.
import { ico, cargando } from '../componentes.mjs';
import { qrSVG, secretoEnGrupos } from '../qr.mjs';
import { NOMBRE_APP } from '../config.mjs';
import { MESES } from '../util.mjs';
import { el, fijo, avatarNodo, mensajeGrupo } from './grupos.mjs';
import { OPCIONES_TEMA, temaElegido, elegirTema } from '../tema.mjs';

export const VERSION_APP = '1.0.0';

// ───────────────────────────── Lógica pura ─────────────────────────────
/** '123 456' / '123456' → '123456'; null si no son 6 números. */
export function codigoLimpio(texto) {
  const d = String(texto ?? '').replace(/\D/g, '');
  return d.length === 6 ? d : null;
}
/** Formato mientras se escribe: '123456' → '123 456'. */
export function formatoCodigo(texto) {
  const d = String(texto ?? '').replace(/\D/g, '').slice(0, 6);
  return d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
}
export function validarNombre(nombre) {
  const n = String(nombre ?? '').trim();
  if (!n) return 'Escribe tu nombre: así te verán en tus grupos.';
  if (n.length > 120) return 'El nombre es muy largo (máximo 120 letras).';
  return null;
}
/** Texto del estado del autenticador. */
export function textoEstado(est) {
  if (est?.activo) {
    const d = est.activadoEn ? new Date(est.activadoEn) : null;
    return { chip: 'Activo', clase: 'e-comp', texto: d && !Number.isNaN(d.getTime()) ? `Conectado desde el ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}.` : 'Entras con el código de 6 números de tu autenticador.' };
  }
  if (est?.pendiente) return { chip: 'Sin terminar', clase: 'e-venc', texto: 'Empezaste a conectarlo pero falta escribir el código. Sin él no podrás volver a entrar.' };
  return { chip: 'Sin activar', clase: 'e-venc', texto: 'Actívalo ya: sin él no podrás volver a entrar a tu cuenta.' };
}
/** Solo se aceptan enlaces otpauth:// del servidor. */
export const enlaceSeguro = (url) => (/^otpauth:\/\//i.test(String(url ?? '')) ? String(url) : null);

// ───────────────────────────── Pantalla ─────────────────────────────
const campoCodigo = (etiqueta) => {
  const i = el('input', { class: 'codigo', name: 'codigo', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '7', placeholder: '000 000', 'aria-label': etiqueta });
  i.addEventListener('input', () => { i.value = formatoCodigo(i.value); });
  return i;
};
const errorCaja = () => el('p', { class: 'error', role: 'alert', hidden: true, style: 'margin-top:10px' });
const verError = (caja, e) => { caja.textContent = typeof e === 'string' ? e : mensajeGrupo(e); caja.hidden = false; };

export async function pintar(cont, app) {
  let correo = '';
  try { const { data } = await app.datos.cliente().auth.getSession(); correo = data?.session?.user?.email ?? ''; } catch { correo = ''; }
  const nombre = app.perfil?.nombre ?? '';

  const entrada = el('input', { name: 'nombre', maxlength: '120', value: nombre, 'aria-label': 'Tu nombre', placeholder: 'Cómo te verán en tus grupos', autocomplete: 'name' });
  const guardar = el('button', { class: 'btn suave', type: 'submit' }, 'Guardar');
  const errNombre = errorCaja();
  const formNombre = el('form', { class: 'agregar' }, entrada, guardar);
  formNombre.onsubmit = async (ev) => {
    ev.preventDefault();
    const fallo = validarNombre(entrada.value);
    if (fallo) { verError(errNombre, fallo); return; }
    guardar.disabled = true; errNombre.hidden = true;
    try {
      const n = await app.datos.guardarNombre(entrada.value);
      app.perfil = { ...app.perfil, nombre: n };
      app.aviso('Nombre guardado.');
      await app.cambio();
      pintar(cont, app);
    } catch (e) { verError(errNombre, e); guardar.disabled = false; }
  };

  const lugarAut = el('div', { class: 'tarjeta' }, fijo(cargando()));
  const salir = el('button', { class: 'btn sec', style: 'color:var(--venc)' }, 'Cerrar sesión');
  salir.onclick = async () => {
    let activo = true;
    try { activo = (await app.datos.estadoAutenticador()).activo; } catch { /* se avisa igual */ }
    const msg = activo
      ? '¿Cerrar sesión en este aparato? Para volver a entrar necesitas tu correo y el código del autenticador.'
      : 'Tu autenticador NO está activo: si cierras sesión no podrás volver a entrar. ¿Cerrar sesión de todos modos?';
    if (!window.confirm(msg)) return;
    salir.disabled = true;
    try { await app.datos.salir(); } catch (e) { app.aviso(mensajeGrupo(e), 'error'); salir.disabled = false; return; }
    history.replaceState(null, '', location.pathname + location.search);
    app.alSalir();
  };

  cont.replaceChildren(
    el('div', { class: 'barra-sup' }, el('a', { class: 'btn-icono', href: '#centro', 'aria-label': 'Volver', html: ico('atras') }),
      el('span', { class: 'medio' }, 'Ajustes'), el('span', { class: 'btn-icono', 'aria-hidden': 'true' })),
    el('div', { class: 'grupo-cab' }, avatarNodo(app.perfil?.id, nombre || correo || '?'),
      el('div', { style: 'min-width:0' }, el('h1', { style: 'font-size:1.35rem;overflow-wrap:anywhere' }, nombre || 'Sin nombre'),
        el('p', { style: 'overflow-wrap:anywhere' }, correo))),
    el('div', { class: 'seccion' }, el('div', { class: 'seccion-cab' }, el('h2', {}, 'Tu nombre')), formNombre, errNombre),
    el('div', { class: 'seccion' }, el('div', { class: 'seccion-cab' }, el('h2', {}, 'Apariencia')), interruptorTema(),
      el('p', { class: 'nota' }, 'Automático sigue lo que tenga el teléfono (claro de día, oscuro de noche si así lo configuraste).')),
    el('div', { class: 'seccion' }, el('div', { class: 'seccion-cab' }, el('h2', {}, 'Google Authenticator')), lugarAut),
    el('div', { class: 'seccion' }, el('div', { class: 'acciones-derecha' }, salir)),
    el('p', { class: 'nota centro-texto', style: 'margin-top:18px' }, `${NOMBRE_APP} · versión ${VERSION_APP}`));
  pintarAutenticador(lugarAut, app);
}

/** Automático / Claro / Oscuro (se guarda en este teléfono). */
function interruptorTema() {
  const actual = temaElegido();
  const caja = el('div', { class: 'segmento tema', role: 'radiogroup', 'aria-label': 'Modo de color' });
  for (const [k, v] of OPCIONES_TEMA) {
    const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(k === actual), class: k === actual ? 'sel' : '' }, v);
    b.onclick = () => {
      elegirTema(k);
      caja.querySelectorAll('button').forEach((x) => { const si = x === b; x.classList.toggle('sel', si); x.setAttribute('aria-checked', String(si)); });
    };
    caja.append(b);
  }
  return caja;
}

async function pintarAutenticador(lugar, app) {
  lugar.replaceChildren(fijo(cargando()));
  let est;
  try { est = await app.datos.estadoAutenticador(); } catch (e) {
    lugar.replaceChildren(el('p', { class: 'nota' }, mensajeGrupo(e)), el('div', { class: 'acciones-derecha' }, el('button', { class: 'btn sec', onclick: () => pintarAutenticador(lugar, app) }, 'Reintentar')));
    return;
  }
  const t = textoEstado(est);
  const linea = el('p', { class: 'linea-estado' }, el('span', { class: `estado ${t.clase}` }, t.chip), t.texto);
  if (!est.activo) {
    lugar.replaceChildren(linea, el('div', { class: 'acciones-derecha' }, el('button', { class: 'btn prim', onclick: () => nuevoQR(lugar, app) }, est.pendiente ? 'Terminar de conectar' : 'Activar')));
    return;
  }
  // Activo: cambiar de celular (código → QR nuevo) o desactivar (código).
  const accion = (titulo, nota, textoBoton, alOk, peligro = false) => {
    const codigo = campoCodigo('Código actual');
    const err = errorCaja();
    const b = el('button', { class: peligro ? 'btn sec' : 'btn prim', type: 'submit', style: peligro ? 'color:var(--venc)' : null }, textoBoton);
    const f = el('form', { class: 'agregar' }, codigo, b);
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const c = codigoLimpio(codigo.value);
      if (!c) { verError(err, 'Escribe los 6 números que muestra tu autenticador ahora.'); return; }
      b.disabled = true; err.hidden = true;
      try {
        if (!(await app.datos.desactivarAutenticador(c))) { verError(err, 'Ese código no coincide. Escribe el que se ve ahora (cambia cada 30 segundos).'); b.disabled = false; return; }
        await alOk();
      } catch (e) { verError(err, e); b.disabled = false; }
    };
    return el('details', { style: 'margin-top:10px' }, el('summary', { class: 'enlace' }, titulo), el('p', { class: 'nota' }, nota), f, err);
  };
  lugar.replaceChildren(linea,
    accion('Configurar en otro celular', 'Escribe el código actual. Luego te mostraremos un código QR nuevo para escanear en el otro celular.', 'Seguir', () => nuevoQR(lugar, app)),
    accion('Desactivar', 'Atención: sin autenticador no podrás volver a entrar si cierras sesión. Actívalo de nuevo antes de salir.', 'Desactivar', async () => {
      app.aviso('Autenticador desactivado. Vuelve a activarlo antes de cerrar sesión.');
      await pintarAutenticador(lugar, app);
    }, true));
}

async function nuevoQR(lugar, app) {
  lugar.replaceChildren(fijo(cargando('Preparando el código QR…')));
  let q;
  try { q = await app.datos.iniciarAutenticador(); } catch (e) {
    lugar.replaceChildren(el('p', { class: 'nota' }, mensajeGrupo(e)), el('div', { class: 'acciones-derecha' }, el('button', { class: 'btn sec', onclick: () => pintarAutenticador(lugar, app) }, 'Volver')));
    return;
  }
  const url = enlaceSeguro(q.url);
  let qr;
  try { qr = el('div', { class: 'qr-caja', html: qrSVG(q.url) }); } catch (e) { qr = el('p', { class: 'nota' }, e.message); }
  const codigo = campoCodigo('Código del autenticador');
  const err = errorCaja();
  const b = el('button', { class: 'btn prim', type: 'submit' }, 'Confirmar');
  const f = el('form', { class: 'agregar' }, codigo, b);
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const c = codigoLimpio(codigo.value);
    if (!c) { verError(err, 'Escribe los 6 números que muestra Google Authenticator.'); return; }
    b.disabled = true; err.hidden = true;
    try {
      if (!(await app.datos.confirmarAutenticador(c))) { verError(err, 'Ese código no coincide. Escribe el que se ve ahora.'); b.disabled = false; return; }
      app.aviso('Autenticador activo.');
      pintarAutenticador(lugar, app);
    } catch (e) { verError(err, e); b.disabled = false; }
  };
  lugar.replaceChildren(
    el('p', { class: 'nota' }, '1. Abre Google Authenticator en el celular, toca «+» y escanea este código.'),
    qr,
    el('p', { class: 'nota centro-texto', style: 'overflow-wrap:anywhere' },
      url ? el('a', { class: 'enlace', href: url }, 'Abrir en el autenticador') : null, url ? ' · ' : '', 'o escribe la clave: ', el('code', {}, secretoEnGrupos(q.secreto))),
    el('p', { class: 'nota' }, '2. Escribe el código de 6 números que aparece:'),
    f, err);
  codigo.focus();
}
