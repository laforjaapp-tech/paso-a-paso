// Entrada SIN contraseña (decisión del dueño, docs/05-acceso.md):
//   Crear cuenta: correo → la app crea la cuenta con una contraseña al azar que nadie ve → QR del autenticador → código → dentro.
//   Entrar: correo + código de 6 números del autenticador.
import { ico } from '../componentes.mjs';
import { esc } from '../util.mjs';
import { NOMBRE_APP } from '../config.mjs';
import { qrSVG, secretoEnGrupos } from '../qr.mjs';

// Activación en curso: si la persona sale a Google Authenticator y la app se recarga al volver, se muestra el MISMO QR
// (lo guardado en esta pestaña) en vez de pedir una llave nueva, que dejaría inútil la que ya guardó en el teléfono.
const CLAVE_ACTIVACION = 'paso-a-paso-activacion';
function activacionGuardada(usuario) {
  try {
    const a = JSON.parse(sessionStorage.getItem(CLAVE_ACTIVACION) ?? 'null');
    return a?.usuario && a.usuario === usuario && /^otpauth:\/\//i.test(a.url ?? '') ? a : null;
  } catch { return null; }
}
function guardarActivacion(a) {
  try { sessionStorage.setItem(CLAVE_ACTIVACION, JSON.stringify(a)); } catch { /* sin guardar: igual sigue */ }
}
export function terminarActivacion() {
  try { sessionStorage.removeItem(CLAVE_ACTIVACION); } catch { /* nada */ }
}
const AVISO_VOLVER = `<div class="aviso-volver" role="status">${ico('aviso')}<span>Vuelve aquí y escribe los 6 números que te muestra el autenticador</span></div>`;

const marca = `<div class="marca-entrada"><span class="logo">${ico('hoy')}</span><b>${esc(NOMBRE_APP)}</b></div>`;
// Presentación (mismo marco que el resto de la app; estilos en css/p-grupos.css bajo .pg-entrada):
// marca arriba, una tarjeta con título + formulario, y la ayuda como fila con icono.
const ayuda = (icono, html) => `<p class="pg-ayuda">${ico(icono)}<span>${html}</span></p>`;
/** Mensaje claro antes de ir al servidor (la validación del servidor sigue igual). */
function revisarEntrada(f, modo) {
  const correo = f.correo.value.trim();
  if (!correo) return { campo: f.correo, texto: 'Escribe tu correo.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return { campo: f.correo, texto: 'Ese correo no está completo. Revisa que tenga @ y el punto (por ejemplo: nombre@correo.com).' };
  if (modo === 'entrar' && f.codigo.value.replace(/\D/g, '').length !== 6) return { campo: f.codigo, texto: 'Escribe los 6 números que te muestra el autenticador ahora.' };
  return null;
}
const PISTA_FALLO = 'Correo o código incorrecto.';
const textoError = (e) => (e?.message === PISTA_FALLO
  ? 'Correo o código incorrecto. Revisa el correo y escribe el código que se ve ahora en el autenticador (cambia cada 30 segundos).'
  : e?.message || 'Algo salió mal. Inténtalo de nuevo.');
function verError(caja, texto, campo = null) {
  caja.textContent = texto;
  caja.hidden = false;
  if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.focus(); }
}

export function pintar(raiz, app, { paso = 'inicio', modo = 'entrar' } = {}) {
  document.body.classList.add('sin-nav', 'sin-fab');
  if (paso === 'qr') return pintarQR(raiz, app);
  raiz.innerHTML = `<div class="entrada pg-entrada"><div class="entrada-caja">
    ${marca}
    <section class="pg-panel" aria-labelledby="entrada-titulo">
      <h1 id="entrada-titulo">${modo === 'entrar' ? 'Entra a tu cuenta' : 'Crea tu cuenta'}</h1>
      <p class="saludo">Organiza lo tuyo y lo de tu grupo, paso a paso.</p>
      <div class="segmento" role="tablist" aria-label="Elegir">
        <button type="button" role="tab" class="${modo === 'entrar' ? 'sel' : ''}" aria-selected="${modo === 'entrar'}" data-modo="entrar">Ya tengo cuenta</button>
        <button type="button" role="tab" class="${modo === 'crear' ? 'sel' : ''}" aria-selected="${modo === 'crear'}" data-modo="crear">Crear cuenta</button>
      </div>
      <form class="form-entrada" novalidate>
        <label class="campo"><span>Tu correo</span>
          <input type="email" name="correo" autocomplete="email" inputmode="email" required placeholder="nombre@correo.com" autofocus aria-describedby="entrada-error"></label>
        ${modo === 'entrar' ? `<label class="campo"><span>Código del autenticador <small>(6 números)</small></span>
          <input class="codigo" name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="7" placeholder="000 000" required aria-describedby="entrada-pista entrada-error" enterkeyhint="go"></label>
          <p class="nota" id="entrada-pista">Abre Google Authenticator (u otra app igual) y escribe los 6 números de ${esc(NOMBRE_APP)}.</p>` :
          `<p class="nota">No necesitas contraseña: en el siguiente paso conectas tu cuenta con Google Authenticator y entras siempre con su código de 6 números.</p>`}
        <p class="error" id="entrada-error" role="alert" hidden></p>
        <div class="acciones-form"><button class="btn prim grande" type="submit">${modo === 'entrar' ? `${ico('enviar')}Entrar` : `Crear cuenta${ico('enviar')}`}</button></div>
      </form>
    </section>
    ${modo === 'entrar' ? ayuda('candado', '¿Perdiste el celular? Pide a quien administra la app que borre tu autenticador; después vuelves a conectarlo.') : ayuda('candado', 'Tu cuenta queda protegida con el código que cambia cada 30 segundos en tu celular.')}
  </div></div>`;

  raiz.querySelectorAll('[data-modo]').forEach((b) => { b.onclick = () => pintar(raiz, app, { modo: b.dataset.modo }); });
  const f = raiz.querySelector('form');
  const error = f.querySelector('.error');
  const cod = f.querySelector('.codigo');
  cod?.addEventListener('input', () => {
    const d = cod.value.replace(/\D/g, '').slice(0, 6);
    cod.value = d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
  });
  f.querySelectorAll('input').forEach((i) => i.addEventListener('input', () => i.removeAttribute('aria-invalid')));
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    error.hidden = true;
    const falta = revisarEntrada(f, modo);
    if (falta) { verError(error, falta.texto, falta.campo); return; }
    const boton = f.querySelector('[type=submit]');
    boton.disabled = true;
    try {
      if (modo === 'entrar') {
        await app.datos.entrarConCodigo(f.correo.value, f.codigo.value);
        document.body.classList.remove('sin-nav', 'sin-fab');
        await app.entrar();
      } else {
        await app.datos.crearCuenta(f.correo.value);
        pintarQR(raiz, app);
      }
    } catch (e) {
      verError(error, textoError(e));
      boton.disabled = false;
    }
  };
}

async function pintarQR(raiz, app, { nueva = false } = {}) {
  raiz.innerHTML = `<div class="entrada pg-entrada"><div class="entrada-caja">${marca}<section class="pg-panel"><h1>Conecta tu autenticador</h1><div class="qr-caja cargando">Preparando tu código…</div></section></div></div>`;
  const usuario = app.datos.miId();
  if (nueva) terminarActivacion();
  let datosQR = activacionGuardada(usuario);
  if (!datosQR) {
    try {
      // Sin parámetros: el servidor devuelve la misma llave pendiente si ya había una.
      const q = await app.datos.iniciarAutenticador();
      datosQR = { usuario, secreto: q.secreto, url: q.url, abrio: false };
      guardarActivacion(datosQR);
    } catch (e) {
      raiz.querySelector('.qr-caja').outerHTML = `<p class="error" role="alert">${esc(e.message)}</p>
        <div class="acciones-form"><button class="btn sec" data-otro>Usar otro correo</button><button class="btn prim" data-reintentar>Reintentar</button></div>`;
      raiz.querySelector('[data-reintentar]').onclick = () => pintarQR(raiz, app);
      raiz.querySelector('[data-otro]').onclick = async () => { terminarActivacion(); await app.datos.salir(); pintar(raiz, app, { modo: 'crear' }); };
      return;
    }
  }
  raiz.querySelector('.entrada-caja').innerHTML = `${marca}
    <div class="lugar-aviso-volver">${datosQR.abrio ? AVISO_VOLVER : ''}</div>
    <section class="pg-panel" aria-labelledby="qr-titulo">
      <p class="eyebrow">Paso 2 de 2 · Verificación en dos pasos</p>
      <h1 id="qr-titulo">Conecta tu autenticador</h1>
      <ol class="pasos-qr pg-pasos">
        <li>Abre <b>Google Authenticator</b> (o Microsoft Authenticator, Authy…) y toca <b>+</b>.</li>
        <li>Elige <b>Escanear código QR</b> y apunta a este código.</li>
        <li>Escribe aquí los 6 números que te salen.</li>
      </ol>
      <div class="qr-caja">${qrSVG(datosQR.url)}</div>
      <p class="nota centro-texto">¿Estás en el mismo celular? <a class="enlace" data-abrir-autenticador href="${esc(datosQR.url)}">Abrir en el autenticador</a></p>
      <details class="secreto"><summary>Escribir la clave a mano</summary><p><code>${esc(secretoEnGrupos(datosQR.secreto))}</code></p>
        <p class="nota">En el autenticador: «Ingresar clave de configuración», nombre ${esc(NOMBRE_APP)}, tipo «Basada en el tiempo».</p></details>
      <form class="form-entrada" novalidate>
        <label class="campo"><span>Código de 6 números</span>
          <input class="codigo" name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000" required aria-describedby="qr-error" enterkeyhint="done"></label>
        <p class="error" id="qr-error" role="alert" hidden></p>
        <div class="acciones-form"><button class="btn sec" type="button" data-otro>Usar otro correo</button><button class="btn prim grande" type="submit">${ico('check')}Confirmar</button></div>
      </form>
    </section>
    ${ayuda('candado', 'Guarda bien tu autenticador: es tu llave para entrar desde cualquier celular o computadora.')}
    <p class="nota centro-texto">¿El código nunca funciona? <button class="enlace" type="button" data-llave-nueva>Volver a cargar el QR</button></p>`;
  const f = raiz.querySelector('form');
  const cod = f.querySelector('.codigo');
  const error = f.querySelector('.error');
  // Al tocar «Abrir en el autenticador»: aviso grande arriba para que la persona sepa que debe volver.
  raiz.querySelector('[data-abrir-autenticador]')?.addEventListener('click', () => {
    datosQR.abrio = true;
    guardarActivacion(datosQR);
    const lugar = raiz.querySelector('.lugar-aviso-volver');
    if (lugar && !lugar.children.length) lugar.innerHTML = AVISO_VOLVER;
    window.scrollTo(0, 0);
  });
  const alVolver = () => {
    if (document.visibilityState !== 'visible') return;
    if (!document.body.contains(cod)) { document.removeEventListener('visibilitychange', alVolver); return; }
    if (datosQR.abrio) cod.focus();
  };
  document.addEventListener('visibilitychange', alVolver);
  raiz.querySelector('[data-llave-nueva]').onclick = () => {
    if (window.confirm('Se volverá a pedir el código QR al servidor. Si sale distinto al de antes, borra la cuenta vieja en el autenticador y escanea este. ¿Seguir?')) pintarQR(raiz, app, { nueva: true });
  };
  cod.addEventListener('input', () => {
    const d = cod.value.replace(/\D/g, '').slice(0, 6);
    cod.value = d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
    cod.removeAttribute('aria-invalid');
  });
  raiz.querySelector('[data-otro]').onclick = async () => { terminarActivacion(); await app.datos.salir(); pintar(raiz, app, { modo: 'crear' }); };
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    error.hidden = true;
    if (cod.value.replace(/\D/g, '').length !== 6) { verError(error, 'Escribe los 6 números que te muestra el autenticador ahora.', cod); return; }
    const b = f.querySelector('[type=submit]');
    b.disabled = true;
    try {
      const ok = await app.datos.confirmarAutenticador(cod.value);
      if (!ok) throw new Error('Ese código no coincide. Escribe el que se ve ahora en el autenticador (cambia cada 30 segundos).');
      terminarActivacion();
      document.body.classList.remove('sin-nav', 'sin-fab');
      await app.entrar();
      app.aviso('¡Listo! Tu cuenta está activa.');
    } catch (e) {
      verError(error, textoError(e), cod);
      b.disabled = false;
    }
  };
}
