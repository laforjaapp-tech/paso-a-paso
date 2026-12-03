// Entrada SIN contraseña (decisión del dueño, docs/05-acceso.md):
//   Crear cuenta: correo → la app crea la cuenta con una contraseña al azar que nadie ve → QR del autenticador → código → dentro.
//   Entrar: correo + código de 6 números del autenticador.
import { ico } from '../componentes.mjs';
import { esc } from '../util.mjs';
import { NOMBRE_APP } from '../config.mjs';
import { qrSVG, secretoEnGrupos } from '../qr.mjs';

const marca = `<div class="marca-entrada"><span class="logo">${ico('hoy')}</span><b>${esc(NOMBRE_APP)}</b></div>`;

export function pintar(raiz, app, { paso = 'inicio', modo = 'entrar' } = {}) {
  document.body.classList.add('sin-nav', 'sin-fab');
  if (paso === 'qr') return pintarQR(raiz, app);
  raiz.innerHTML = `<div class="entrada"><div class="entrada-caja">
    ${marca}
    <h1>${modo === 'entrar' ? 'Entra a tu cuenta' : 'Crea tu cuenta'}</h1>
    <p class="saludo">Organiza lo tuyo y lo de tu grupo, paso a paso.</p>
    <div class="segmento" role="tablist" aria-label="Elegir">
      <button type="button" role="tab" class="${modo === 'entrar' ? 'sel' : ''}" aria-selected="${modo === 'entrar'}" data-modo="entrar">Ya tengo cuenta</button>
      <button type="button" role="tab" class="${modo === 'crear' ? 'sel' : ''}" aria-selected="${modo === 'crear'}" data-modo="crear">Crear cuenta</button>
    </div>
    <form class="form-entrada" novalidate>
      <label class="campo"><span>Tu correo</span>
        <input type="email" name="correo" autocomplete="email" inputmode="email" required placeholder="nombre@correo.com" autofocus></label>
      ${modo === 'entrar' ? `<label class="campo"><span>Código del autenticador</span>
        <input class="codigo" name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="7" placeholder="000 000" required></label>
        <p class="nota">Abre Google Authenticator (u otra app igual) y escribe los 6 números de ${esc(NOMBRE_APP)}.</p>` :
        '<p class="nota">No necesitas contraseña: en el siguiente paso conectas tu cuenta con Google Authenticator y entras siempre con su código de 6 números.</p>'}
      <p class="error" role="alert" hidden></p>
      <div class="acciones-form"><button class="btn prim" type="submit">${modo === 'entrar' ? `${ico('enviar')}Entrar` : 'Crear cuenta'}</button></div>
    </form>
    ${modo === 'entrar' ? '<p class="nota pie-entrada">¿Perdiste el celular? Pide a quien administra la app que borre tu autenticador; después vuelves a conectarlo.</p>' : ''}
  </div></div>`;

  raiz.querySelectorAll('[data-modo]').forEach((b) => { b.onclick = () => pintar(raiz, app, { modo: b.dataset.modo }); });
  const f = raiz.querySelector('form');
  const error = f.querySelector('.error');
  const cod = f.querySelector('.codigo');
  cod?.addEventListener('input', () => {
    const d = cod.value.replace(/\D/g, '').slice(0, 6);
    cod.value = d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
  });
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    error.hidden = true;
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
      error.textContent = e.message;
      error.hidden = false;
      boton.disabled = false;
    }
  };
}

async function pintarQR(raiz, app) {
  raiz.innerHTML = `<div class="entrada"><div class="entrada-caja">${marca}<h1>Conecta tu autenticador</h1><div class="qr-caja cargando">Preparando tu código…</div></div></div>`;
  let datosQR;
  try {
    datosQR = await app.datos.iniciarAutenticador();
  } catch (e) {
    raiz.querySelector('.qr-caja').outerHTML = `<p class="error" role="alert">${esc(e.message)}</p>
      <div class="acciones-form"><button class="btn sec" data-otro>Usar otro correo</button><button class="btn prim" data-reintentar>Reintentar</button></div>`;
    raiz.querySelector('[data-reintentar]').onclick = () => pintarQR(raiz, app);
    raiz.querySelector('[data-otro]').onclick = async () => { await app.datos.salir(); pintar(raiz, app, { modo: 'crear' }); };
    return;
  }
  raiz.querySelector('.entrada-caja').innerHTML = `${marca}
    <h1>Conecta tu autenticador</h1>
    <ol class="pasos-qr">
      <li>Abre <b>Google Authenticator</b> (o Microsoft Authenticator, Authy…) y toca <b>+</b>.</li>
      <li>Elige <b>Escanear código QR</b> y apunta a este código.</li>
      <li>Escribe aquí los 6 números que te salen.</li>
    </ol>
    <div class="qr-caja">${qrSVG(datosQR.url)}</div>
    <p class="nota centro-texto">¿Estás en el mismo celular? <a class="enlace" href="${esc(datosQR.url)}">Abrir en el autenticador</a></p>
    <details class="secreto"><summary>Escribir la clave a mano</summary><p><code>${esc(secretoEnGrupos(datosQR.secreto))}</code></p>
      <p class="nota">En el autenticador: «Ingresar clave de configuración», nombre ${esc(NOMBRE_APP)}, tipo «Basada en el tiempo».</p></details>
    <form class="form-entrada" novalidate>
      <label class="campo"><span>Código de 6 números</span>
        <input class="codigo" name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000" required></label>
      <p class="error" role="alert" hidden></p>
      <div class="acciones-form"><button class="btn sec" type="button" data-otro>Usar otro correo</button><button class="btn prim" type="submit">${ico('check')}Confirmar</button></div>
    </form>
    <p class="nota pie-entrada">Guarda bien tu autenticador: es tu llave para entrar desde cualquier celular o computadora.</p>`;
  const f = raiz.querySelector('form');
  const cod = f.querySelector('.codigo');
  const error = f.querySelector('.error');
  cod.addEventListener('input', () => {
    const d = cod.value.replace(/\D/g, '').slice(0, 6);
    cod.value = d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
  });
  raiz.querySelector('[data-otro]').onclick = async () => { await app.datos.salir(); pintar(raiz, app, { modo: 'crear' }); };
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    error.hidden = true;
    const b = f.querySelector('[type=submit]');
    b.disabled = true;
    try {
      const ok = await app.datos.confirmarAutenticador(cod.value);
      if (!ok) throw new Error('Ese código no coincide. Escribe el que se ve ahora en el autenticador (cambia cada 30 segundos).');
      document.body.classList.remove('sin-nav', 'sin-fab');
      await app.entrar();
      app.aviso('¡Listo! Tu cuenta está activa.');
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
      b.disabled = false;
    }
  };
}
