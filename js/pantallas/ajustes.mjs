// Ajustes: Cuenta (tu nombre) · Seguridad (Google Authenticator: estado, configurar en otro celular con QR, desactivar con
// código) · Apariencia (claro/oscuro/automático) · Sesión (cerrar sesión) y versión de la app. Todo texto que viene de la base entra como nodo de texto.
import { ico, cargando } from '../componentes.mjs';
import { qrSVG, secretoEnGrupos } from '../qr.mjs';
import { NOMBRE_APP } from '../config.mjs';
import { MESES } from '../util.mjs';
import { el, fijo, avatarNodo, mensajeGrupo, confirmar } from './grupos.mjs';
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
// Orden: Cuenta · Seguridad (autenticador) · Apariencia · Sesión. Cerrar sesión y desactivar el autenticador piden
// confirmación en una hoja. Estilos en css/p-grupos.css (.pg-ajustes).
const campoCodigo = (etiqueta) => {
  const i = el('input', { class: 'codigo', name: 'codigo', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '7', placeholder: '000 000', 'aria-label': etiqueta, enterkeyhint: 'done' });
  i.addEventListener('input', () => { i.value = formatoCodigo(i.value); i.removeAttribute('aria-invalid'); });
  return i;
};
const errorCaja = () => el('p', { class: 'error', role: 'alert', hidden: true });
const verError = (caja, e) => { caja.textContent = typeof e === 'string' ? e : mensajeGrupo(e); caja.hidden = false; };
const seccionAj = (titulo, ...cuerpo) => el('section', { class: 'seccion compacta', 'aria-label': titulo },
  el('div', { class: 'seccion-cab' }, el('h2', {}, titulo)), el('div', { class: 'grupo-filas' }, ...cuerpo));
const filaAj = (...hijos) => el('div', { class: 'pg-fila' }, ...hijos);
/** Formulario del código de 6 números: etiqueta visible, campo grande y el botón a la derecha. */
function formCodigo(etiqueta, textoBoton, { peligro = false } = {}) {
  const codigo = campoCodigo(etiqueta);
  const err = errorCaja();
  const b = el('button', { class: `btn ${peligro ? 'peligro' : 'prim'}`, type: 'submit' }, textoBoton);
  const f = el('form', { class: 'pg-codigo', novalidate: true }, el('label', { class: 'campo' }, el('span', {}, etiqueta), codigo), err, el('div', { class: 'pg-acciones' }, b));
  return { f, codigo, err, b };
}

export async function pintar(cont, app) {
  let correo = '';
  try { const { data } = await app.datos.cliente().auth.getSession(); correo = data?.session?.user?.email ?? ''; } catch { correo = ''; }
  const nombre = app.perfil?.nombre ?? '';

  const entrada = el('input', { id: 'aj-nombre', name: 'nombre', maxlength: '120', value: nombre, placeholder: 'Cómo te verán en tus grupos', autocomplete: 'name' });
  const guardar = el('button', { class: 'btn suave', type: 'submit' }, 'Guardar');
  const errNombre = errorCaja();
  const formNombre = el('form', { class: 'pg-nombre', novalidate: true },
    el('label', { class: 'pg-etq', for: 'aj-nombre' }, 'Tu nombre'),
    el('div', { class: 'agregar' }, entrada, guardar), errNombre,
    el('p', { class: 'nota' }, 'Así te verán en tus grupos.'));
  formNombre.onsubmit = async (ev) => {
    ev.preventDefault();
    const fallo = validarNombre(entrada.value);
    if (fallo) { verError(errNombre, fallo); entrada.focus(); return; }
    guardar.disabled = true; errNombre.hidden = true;
    try {
      const n = await app.datos.guardarNombre(entrada.value);
      app.perfil = { ...app.perfil, nombre: n };
      app.aviso('Nombre guardado.');
      await app.cambio();
      pintar(cont, app);
    } catch (e) { verError(errNombre, e); guardar.disabled = false; }
  };

  const lugarAut = el('div', { class: 'pg-fila' }, fijo(cargando()));
  const salir = el('button', { class: 'btn peligro', type: 'button' }, 'Cerrar sesión');
  salir.onclick = async () => {
    let activo = true;
    try { activo = (await app.datos.estadoAutenticador()).activo; } catch { /* se avisa igual */ }
    const si = await confirmar(app, activo
      ? { titulo: '¿Cerrar sesión?', texto: 'Se cerrará en este aparato. Para volver a entrar necesitas tu correo y el código del autenticador.', boton: 'Cerrar sesión', peligro: true }
      : { titulo: 'Tu autenticador NO está activo', texto: 'Si cierras sesión ahora no podrás volver a entrar a tu cuenta. Actívalo primero en «Seguridad». ¿Cerrar sesión de todos modos?', boton: 'Cerrar de todos modos', peligro: true });
    if (!si) return;
    salir.disabled = true;
    try { await app.datos.salir(); } catch (e) { app.aviso(mensajeGrupo(e), 'error'); salir.disabled = false; return; }
    history.replaceState(null, '', location.pathname + location.search);
    app.alSalir();
  };

  const raiz = el('div', { class: 'pg pg-ajustes' },
    el('div', { class: 'banda' },
      el('div', { class: 'barra-sup' }, el('a', { class: 'btn-icono', href: '#centro', 'aria-label': 'Volver', html: ico('atras') }),
        el('span', { class: 'medio' }, 'Ajustes'), el('span', { class: 'btn-icono', 'aria-hidden': 'true' })),
      el('header', { class: 'pg-perfil' }, avatarNodo(app.perfil?.id, nombre || correo || '?'),
        el('div', { class: 'pg-cab-txt' }, el('h1', {}, nombre || 'Sin nombre'), el('p', { class: 'pg-cab-meta' }, correo)))),
    seccionAj('Cuenta', filaAj(formNombre)),
    seccionAj('Seguridad', lugarAut),
    seccionAj('Apariencia', filaAj(el('p', { class: 'pg-etq', id: 'aj-tema' }, 'Modo de color'), interruptorTema(),
      el('p', { class: 'nota' }, 'Automático sigue lo que tenga el teléfono (claro de día, oscuro de noche si así lo configuraste).'))),
    seccionAj('Sesión', filaAj(el('div', { class: 'pg-fila-linea' },
      el('div', { class: 'pg-fila-txt' }, el('b', {}, 'Cerrar sesión en este aparato'), el('span', { class: 'nota' }, 'Tus datos quedan guardados en tu cuenta.')), salir))),
    el('p', { class: 'pg-version' }, `${NOMBRE_APP} · versión ${VERSION_APP}`));
  cont.replaceChildren(raiz);
  pintarAutenticador(lugarAut, app);
}

/** Automático / Claro / Oscuro (se guarda en este teléfono). */
function interruptorTema() {
  const actual = temaElegido();
  const caja = el('div', { class: 'segmento pg-tema', role: 'radiogroup', 'aria-labelledby': 'aj-tema' });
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

/** Cabecera del bloque del autenticador: icono, nombre y estado (color + icono + palabra). */
function cabAutenticador(t) {
  const icono = t.clase === 'e-comp' ? 'check' : 'aviso';
  return el('div', { class: 'pg-aut-cab' }, el('span', { class: 'pg-ico-fila', html: ico('candado') }),
    el('div', { class: 'pg-fila-txt' }, el('b', {}, 'Google Authenticator'), el('span', { class: 'nota' }, t.texto)),
    el('span', { class: `estado ${t.clase}`, html: ico(icono) }, t.chip));
}

async function pintarAutenticador(lugar, app) {
  lugar.replaceChildren(fijo(cargando()));
  let est;
  try { est = await app.datos.estadoAutenticador(); } catch (e) {
    lugar.replaceChildren(el('p', { class: 'error' }, mensajeGrupo(e)), el('div', { class: 'pg-acciones' }, el('button', { class: 'btn sec', type: 'button', onclick: () => pintarAutenticador(lugar, app) }, 'Reintentar')));
    return;
  }
  const t = textoEstado(est);
  if (!est.activo) {
    lugar.replaceChildren(cabAutenticador(t), el('div', { class: 'pg-acciones' }, el('button', { class: 'btn prim', type: 'button', onclick: () => nuevoQR(lugar, app) }, fijo(ico('candado')), est.pendiente ? 'Terminar de conectar' : 'Activar')));
    return;
  }
  // Activo: cambiar de celular (código → QR nuevo) o desactivar (código + confirmación).
  const accion = (titulo, icono, nota, textoBoton, alOk, peligro = false) => {
    const { f, codigo, err, b } = formCodigo('Código actual del autenticador', textoBoton, { peligro });
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const c = codigoLimpio(codigo.value);
      if (!c) { codigo.setAttribute('aria-invalid', 'true'); verError(err, 'Escribe los 6 números que muestra tu autenticador ahora.'); codigo.focus(); return; }
      if (peligro) {
        const si = await confirmar(app, { titulo: '¿Desactivar el autenticador?', texto: 'Sin autenticador no podrás volver a entrar si cierras sesión. Tendrás que activarlo de nuevo antes de salir.', boton: 'Desactivar', peligro: true });
        if (!si) return;
      }
      b.disabled = true; err.hidden = true;
      try {
        if (!(await app.datos.desactivarAutenticador(c))) { codigo.setAttribute('aria-invalid', 'true'); verError(err, 'Ese código no coincide. Escribe el que se ve ahora (cambia cada 30 segundos).'); b.disabled = false; return; }
        await alOk();
      } catch (e) { verError(err, e); b.disabled = false; }
    };
    return el('details', { class: `pg-desplegable${peligro ? ' pg-peligro' : ''}` },
      el('summary', {}, el('span', { class: 'pg-ico-fila', html: ico(icono) }), el('span', { class: 'pg-fila-txt' }, el('b', {}, titulo)), fijo(ico('abajo', 'class="i chev"'))),
      el('div', { class: 'pg-desplegable-cuerpo' }, el('p', { class: 'nota' }, nota), f));
  };
  lugar.replaceChildren(cabAutenticador(t),
    el('div', { class: 'pg-aut-acciones' },
      accion('Configurar en otro celular', 'refrescar', 'Escribe el código actual. Luego te mostraremos un código QR nuevo para escanear en el otro celular.', 'Seguir', () => nuevoQR(lugar, app)),
      accion('Desactivar el autenticador', 'cerrar', 'Atención: sin autenticador no podrás volver a entrar si cierras sesión. Actívalo de nuevo antes de salir.', 'Desactivar', async () => {
        app.aviso('Autenticador desactivado. Vuelve a activarlo antes de cerrar sesión.');
        await pintarAutenticador(lugar, app);
      }, true)));
}

async function nuevoQR(lugar, app) {
  lugar.replaceChildren(fijo(cargando('Preparando el código QR…')));
  let q;
  try { q = await app.datos.iniciarAutenticador(); } catch (e) {
    lugar.replaceChildren(el('p', { class: 'error' }, mensajeGrupo(e)), el('div', { class: 'pg-acciones' }, el('button', { class: 'btn sec', type: 'button', onclick: () => pintarAutenticador(lugar, app) }, 'Volver')));
    return;
  }
  const url = enlaceSeguro(q.url);
  let qr;
  try { qr = el('div', { class: 'qr-caja', html: qrSVG(q.url) }); } catch (e) { qr = el('p', { class: 'nota' }, e.message); }
  const { f, codigo, err, b } = formCodigo('Código de 6 números', 'Confirmar');
  b.prepend(fijo(ico('check')));
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const c = codigoLimpio(codigo.value);
    if (!c) { codigo.setAttribute('aria-invalid', 'true'); verError(err, 'Escribe los 6 números que muestra Google Authenticator.'); codigo.focus(); return; }
    b.disabled = true; err.hidden = true;
    try {
      if (!(await app.datos.confirmarAutenticador(c))) { codigo.setAttribute('aria-invalid', 'true'); verError(err, 'Ese código no coincide. Escribe el que se ve ahora.'); b.disabled = false; return; }
      app.aviso('Autenticador activo.');
      pintarAutenticador(lugar, app);
    } catch (e) { verError(err, e); b.disabled = false; }
  };
  lugar.replaceChildren(
    el('ol', { class: 'pasos-qr pg-pasos' },
      el('li', {}, 'Abre Google Authenticator en el celular, toca «+» y escanea este código.'),
      el('li', {}, 'Escribe abajo el código de 6 números que aparece.')),
    qr,
    el('p', { class: 'nota centro-texto pg-clave' },
      url ? el('a', { class: 'enlace', href: url }, 'Abrir en el autenticador') : null, url ? ' · ' : '', 'o escribe la clave: ', el('code', {}, secretoEnGrupos(q.secreto))),
    f);
  codigo.focus();
}
