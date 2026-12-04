// Paso a Paso — arranque, marco (barra de navegación, hoja del +, avisos) y direcciones (#centro, #tareas, …).
import { crearCliente } from './cliente.mjs';
import { clavePendiente, NOMBRE_APP } from './config.mjs';
import * as datos from './datos.mjs';
import { ico } from './componentes.mjs';
import { esc, mensajeError, iniciales, tonoDe } from './util.mjs';
import * as entrada from './pantallas/entrada.mjs';
import * as centro from './pantallas/centro.mjs';
import * as ejecucion from './pantallas/ejecucion.mjs';
import * as tareas from './pantallas/tareas.mjs';
import * as calendario from './pantallas/calendario.mjs';
import * as detalle from './pantallas/detalle.mjs';
import * as crear from './pantallas/crear.mjs';
import * as grupos from './pantallas/grupos.mjs';
import * as ajustes from './pantallas/ajustes.mjs';
import * as invitacion from './pantallas/invitacion.mjs';
import * as listas from './pantallas/listas.mjs';
import * as notas from './pantallas/notas.mjs';
import * as recordatorios from './pantallas/recordatorios.mjs';
import * as seguimiento from './pantallas/seguimiento.mjs';
import * as arrastre from './datos-arrastre.mjs';
import * as sincronizar from './sincronizar.mjs';
import { seguirAlTelefono } from './tema.mjs';

const raiz = document.getElementById('raiz');
const esPC = window.matchMedia('(min-width:1024px)');

// Qué pantalla abre cada dirección y qué botón de la barra queda marcado.
const RUTAS = {
  centro: { m: centro, nav: 'centro' },
  // En curso: «Enfoque centrado», la tarea sola a pantalla completa (en PC tampoco se divide la pantalla).
  ejecucion: { m: ejecucion, nav: 'centro', param: true, enfoque: true },
  tareas: { m: tareas, nav: 'tareas' },
  calendario: { m: calendario, nav: 'tareas', navPC: 'calendario' },
  // Pendientes de días anteriores (arrastre diario, 0007). En el celular se llega desde Tareas y desde Ahora.
  seguimiento: { m: seguimiento, nav: 'tareas', navPC: 'seguimiento' },
  tarea: { m: detalle, nav: 'tareas', detalle: true, base: 'tareas' },
  listas: { m: listas, nav: 'listas' },
  // Fase 3: una lista abierta, notas y recordatorios. En el celular se llega desde Listas (selector
  // «Compras · Notas · Recordatorios»); en PC además tienen su lugar en la barra lateral.
  lista: { m: listas, nav: 'listas', param: true },
  notas: { m: notas, nav: 'listas', navPC: 'notas' },
  nota: { m: notas, nav: 'listas', navPC: 'notas', param: true },
  recordatorios: { m: recordatorios, nav: 'listas', navPC: 'recordatorios' },
  grupos: { m: grupos, nav: 'grupos' },
  grupo: { m: grupos, nav: 'grupos', param: true },
  ajustes: { m: ajustes, nav: '' },
  invitacion: { m: invitacion, nav: 'grupos', param: true },
};

/** Lo que comparten las pantallas. */
const app = {
  datos,
  cliente: null,
  usuario: null,
  perfil: null,
  espacios: [],
  _motor: null,
  esPC: () => esPC.matches,
  ir: (h) => { if (location.hash === `#${h}`) mostrar(); else location.hash = h; },
  volver: (porDefecto = 'centro') => { if (history.length > 1 && app._anterior) history.back(); else app.ir(porDefecto); },
  aviso,
  hoja: abrirHoja,
  cerrarHoja,
  /** Estado para el motor (se guarda hasta que algo cambie). */
  async estadoMotor(forzar = false) {
    // Las veces que cada tarea lleva pasando de un día a otro van al Estratega como un dato más (sin cambiar el motor).
    if (!app._motor || forzar) app._motor = arrastre.conVeces(await datos.estadoParaMotor({ espacios: app.espacios }), await arrastre.guardados().catch(() => []));
    return app._motor;
  },
  /** Algo cambió: se vuelve a leer lo necesario la próxima vez. */
  async cambio({ espacios = false } = {}) {
    app._motor = null;
    if (espacios) { app.espacios = await datos.misEspacios(); pintarEspaciosNav(); sincronizar.actualizarCanales(); }
    refrescarGlobo();
  },
  /** Vuelve a pintar la pantalla abierta con datos nuevos, sin «Cargando…» ni saltos (tiempo real). */
  refrescar: () => refrescarSilencioso(),
  espaciosPorId: () => new Map(app.espacios.map((e) => [e.id, e])),
  mostrar: () => mostrar(),
};

// ───────────────────────────── Avisos y hoja ─────────────────────────────
let reloj = null;
function aviso(texto, tipo = 'ok') {
  let el = document.getElementById('aviso-flotante');
  if (!el) { el = document.createElement('div'); el.id = 'aviso-flotante'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.className = `aviso-flotante ${tipo}`;
  el.textContent = tipo === 'error' && typeof texto !== 'string' ? mensajeError(texto) : texto;
  el.classList.add('visible');
  clearTimeout(reloj);
  reloj = setTimeout(() => el.classList.remove('visible'), tipo === 'error' ? 6000 : 3200);
}
function abrirHoja(html, alAbrir) {
  const h = document.getElementById('hoja');
  h.innerHTML = `<div class="asa"></div>${html}`;
  document.body.classList.add('hoja-abierta');
  alAbrir?.(h);
  setTimeout(() => h.querySelector('[autofocus]')?.focus(), 230);
}
function cerrarHoja() {
  document.body.classList.remove('hoja-abierta');
}

// ───────────────────────────── Marco ─────────────────────────────
function pintarMarco() {
  raiz.innerHTML = `
  <div class="app">
    <nav class="nav" aria-label="Navegación principal">
      <div class="nombre-app"><span class="logo">${ico('hoy')}</span>${esc(NOMBRE_APP)}</div>
      <button class="btn prim crear-lateral" data-abrir-crear>${ico('mas')}Crear</button>
      <a href="#centro" data-nav="centro"><span class="pildora">${ico('brujula')}</span>Ahora</a>
      <a href="#tareas" data-nav="tareas"><span class="pildora">${ico('hoy')}</span>Tareas<span class="globo" hidden></span></a>
      <a href="#seguimiento" data-nav="seguimiento" class="solo-pc"><span class="pildora">${ico('arrastre')}</span>Seguimiento<span class="cuenta sg-nav" hidden></span></a>
      <span class="hueco-fab" aria-hidden="true"></span>
      <a href="#listas" data-nav="listas"><span class="pildora">${ico('listas')}</span>Listas</a>
      <a href="#notas" data-nav="notas" class="solo-pc"><span class="pildora">${ico('nota')}</span>Notas</a>
      <a href="#recordatorios" data-nav="recordatorios" class="solo-pc"><span class="pildora">${ico('campana')}</span>Recordatorios</a>
      <a href="#grupos" data-nav="grupos"><span class="pildora">${ico('grupos')}</span>Grupos</a>
      <a href="#calendario" data-nav="calendario" class="solo-pc"><span class="pildora">${ico('cal')}</span>Calendario</a>
      <div class="espacios"><h3>Mis espacios</h3><div class="lista-espacios"></div></div>
      <a href="#ajustes" data-nav="ajustes" class="solo-pc"><span class="pildora">${ico('gente')}</span>Ajustes</a>
    </nav>
    <main id="principal" class="pantalla activa"></main>
    <aside id="lateral" class="panel-detalle" aria-label="Detalle"></aside>
  </div>
  <button class="fab" data-abrir-crear aria-label="Crear">${ico('mas')}</button>
  <div class="velo" data-cerrar-hoja></div>
  <div class="hoja" id="hoja" role="dialog" aria-modal="true" aria-label="Crear"></div>`;
  pintarEspaciosNav();
}
function pintarEspaciosNav() {
  const cont = document.querySelector('.lista-espacios');
  if (!cont) return;
  cont.innerHTML = app.espacios.map((e) => `<div class="punto${e.esPersonal ? ' p-personal' : ''}">${esc(e.esPersonal ? 'Personal' : e.nombre)}</div>`).join('');
}
async function refrescarGlobo() {
  try {
    const c = await datos.conteos();
    const n = (c.vencidas ?? 0) + (c.aprobaciones ?? 0);
    document.querySelectorAll('.nav .globo').forEach((g) => { g.hidden = !n; g.textContent = n > 99 ? '99+' : String(n); });
  } catch { /* sin conexión: el globo simplemente no se actualiza */ }
  // Seguimiento (barra lateral de PC): lo último leído, sin pedir nada nuevo a la red.
  const sg = (await arrastre.guardados().catch(() => [])).length;
  document.querySelectorAll('.nav .sg-nav').forEach((c) => { c.hidden = !sg; c.textContent = sg > 99 ? '99+' : String(sg); });
}

/** Botón de perfil (iniciales) para la cabecera de cada pantalla principal. */
export const botonPerfil = () => `<a class="av a${tonoDe(app.perfil?.id)} btn-perfil" href="#ajustes" aria-label="Ajustes y perfil" title="Ajustes">${esc(iniciales(app.perfil?.nombre || '?'))}</a>`;
app.botonPerfil = botonPerfil;

// ───────────────────────────── Direcciones ─────────────────────────────
let vista = { base: null, lateral: null };
const nuevoContenedor = (id) => {
  const viejo = document.getElementById(id);
  const nuevo = viejo.cloneNode(false);
  viejo.replaceWith(nuevo);
  return nuevo;
};
async function pintarEn(id, modulo, param) {
  const cont = nuevoContenedor(id);
  try {
    // Interfaz común: mostrar(contenedor, ctx, parametro). Se acepta también pintar() (pantallas viejas).
    const fn = modulo.mostrar ?? modulo.pintar;
    await fn(cont, app, param);
  } catch (e) {
    console.error(e);
    cont.innerHTML = `<div class="cabeza"></div><div class="aviso error-caja">${ico('aviso')}<span>${esc(mensajeError(e))}</span><button class="btn" data-reintentar>Reintentar</button></div>`;
    cont.querySelector('[data-reintentar]').onclick = () => mostrar();
  }
}

async function mostrar() {
  if (!datos.miId()) return;
  generacion++;
  const [nombre, ...resto] = (location.hash || '#centro').slice(1).split('/');
  const param = resto.join('/') || null;
  if (nombre === 'unirse') { location.replace(`#invitacion/${param ?? ''}`); return; } // enlaces viejos
  if (nombre === 'crear') { history.replaceState(null, '', '#centro'); await mostrar(); crear.abrir(app); return; }
  const r = RUTAS[nombre] ?? RUTAS.centro;
  const mod = r.m;
  const pc = esPC.matches;
  document.body.classList.toggle('sin-nav', Boolean(r.enfoque) || (!pc && Boolean(r.detalle)));
  document.body.classList.toggle('sin-fab', Boolean(r.enfoque) || (!pc && Boolean(r.detalle)));
  document.body.classList.toggle('enfoque', Boolean(r.enfoque));
  document.body.dataset.ruta = RUTAS[nombre] ? nombre : 'centro';
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('sel', a.dataset.nav === (pc ? r.navPC ?? r.nav : r.nav)));
  cerrarHoja();

  if (pc && r.detalle) {
    // PC: la lista a la izquierda, el detalle a la derecha (como en la maqueta).
    document.body.classList.add('con-lateral');
    if (vista.base !== r.base) { vista.base = r.base; await pintarEn('principal', RUTAS[r.base].m, null); }
    vista.lateral = `${nombre}/${param}`;
    await pintarEn('lateral', mod, param);
    document.querySelectorAll('#principal .fila.sel, #principal .fila-c.sel').forEach((f) => f.classList.remove('sel'));
    document.querySelectorAll(`#principal [data-ir="tarea/${CSS.escape(param ?? '')}"]`).forEach((f) => f.classList.add('sel'));
    return;
  }
  document.body.classList.remove('con-lateral');
  vista = { base: r.detalle ? null : nombre, lateral: null };
  nuevoContenedor('lateral');
  window.scrollTo(0, 0);
  await pintarEn('principal', mod, r.param || r.detalle ? param : null);
}
// ───────────────────────────── Refresco sin parpadeos (tiempo real) ─────────────────────────────
// La pantalla nueva se arma escondida al lado de la vieja y se cambia de un golpe cuando está lista,
// conservando el lugar donde la persona estaba leyendo. No se refresca mientras escribe o tiene una hoja abierta.
let generacion = 0;            // sube en cada navegación: un refresco viejo nunca pisa una pantalla nueva
let refrescoPendiente = false;
const NO_REFRESCAR = new Set(['ajustes', 'invitacion']);
function ocupado() {
  if (document.body.classList.contains('hoja-abierta')) return true;
  const a = document.activeElement;
  if (a?.matches?.('input, textarea, select') && a.closest('#principal, #lateral')) return true;
  return Boolean(document.querySelector('#principal .respuesta-orden')?.children.length); // respuesta del Estratega a la vista
}
async function refrescarSilencioso() {
  if (!datos.miId() || !document.getElementById('principal')) return;
  if (ocupado()) { refrescoPendiente = true; return; }
  refrescoPendiente = false;
  const gen = generacion;
  const [nombre, ...resto] = (location.hash || '#centro').slice(1).split('/');
  if (NO_REFRESCAR.has(nombre)) return;
  const param = resto.join('/') || null;
  const r = RUTAS[nombre] ?? RUTAS.centro;
  const pc = esPC.matches;
  if (pc && r.detalle) {
    if (vista.base) await pintarEnSilencio('principal', RUTAS[vista.base].m, null, gen);
    if (gen === generacion) await pintarEnSilencio('lateral', r.m, param, gen);
    marcarSeleccion(param);
    return;
  }
  await pintarEnSilencio('principal', r.m, r.param || r.detalle ? param : null, gen);
}
async function pintarEnSilencio(id, modulo, param, gen) {
  const viejo = document.getElementById(id);
  if (!viejo) return;
  const nuevo = viejo.cloneNode(false);
  nuevo.hidden = true;
  viejo.after(nuevo);
  try {
    await (modulo.mostrar ?? modulo.pintar)(nuevo, app, param);
  } catch { nuevo.remove(); return; } // si falla, se queda lo que se veía
  if (gen !== generacion || !viejo.isConnected || ocupado()) { nuevo.remove(); if (gen === generacion) refrescoPendiente = true; return; }
  const y = window.scrollY;
  const arriba = viejo.scrollTop;
  viejo.remove();
  nuevo.hidden = false;
  nuevo.scrollTop = arriba;
  window.scrollTo(0, y);
}
function marcarSeleccion(param) {
  document.querySelectorAll('#principal .fila.sel, #principal .fila-c.sel').forEach((f) => f.classList.remove('sel'));
  document.querySelectorAll(`#principal [data-ir="tarea/${CSS.escape(param ?? '')}"]`).forEach((f) => f.classList.add('sel'));
}
setInterval(() => { if (refrescoPendiente && document.visibilityState === 'visible' && !ocupado()) refrescarSilencioso(); }, 3000);


// ───────────────────────────── Eventos generales ─────────────────────────────
document.addEventListener('click', (ev) => {
  const t = ev.target;
  if (t.closest('[data-cerrar-hoja]')) { cerrarHoja(); return; }
  if (t.closest('[data-abrir-crear]')) { crear.abrir(app); return; }
  if (t.closest('.nav [data-nav]')) tareas.enfocar(null); // desde la barra, Tareas se abre completa
  if (t.closest('button, a, input, select, textarea, label, summary')) return;
  const fila = t.closest('[data-ir]');
  if (fila) app.ir(fila.dataset.ir);
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') cerrarHoja();
  if (ev.key === 'Enter' && ev.target.matches?.('[data-ir][tabindex]')) app.ir(ev.target.dataset.ir);
});
window.addEventListener('hashchange', () => { app._anterior = true; mostrar(); });
esPC.addEventListener?.('change', () => { vista = { base: null, lateral: null }; if (document.getElementById('principal')) mostrar(); });

// ───────────────────────────── Arranque ─────────────────────────────
/** Perfil, correo y espacios a la vez (no dependen entre sí). */
const leerLoBasico = () => Promise.all([datos.miPerfil(), app.cliente.auth.getSession(), datos.misEspacios()]);
async function entrarALaApp(basico = null) {
  const [perfil, { data }, espacios] = await (basico ?? leerLoBasico());
  app.perfil = perfil;
  app.usuario = { id: datos.miId(), correo: data?.session?.user?.email ?? '', nombre: app.perfil?.nombre ?? '' };
  app.espacios = espacios;
  pintarMarco();
  vista = { base: null, lateral: null };
  // Invitación pendiente (abierta antes de tener cuenta o sesión): se retoma sola.
  const actual = invitacion.tokenDeRuta(location.hash);
  if (actual || !invitacion.retomarPendiente(app)) await mostrar();
  refrescarGlobo();
  sincronizar.iniciar(app);
  arrastre.vigilar(app); // pendientes que pasan al otro día: una vez al día, con la fecha del teléfono
}
app.entrar = entrarALaApp;
app.alSalir = () => { sincronizar.detener(); arrastre.reiniciar(); app._motor = null; app.perfil = null; app.usuario = null; location.hash = ''; entrada.pintar(raiz, app); };

function avisoConfiguracion(texto) {
  raiz.innerHTML = `<div class="entrada"><div class="entrada-caja">
    <div class="marca-entrada"><span class="logo">${ico('hoy')}</span><b>${esc(NOMBRE_APP)}</b></div>
    <div class="aviso">${ico('aviso')}<span>${esc(texto)}</span></div>
    <p class="nota">Cuando el dueño ponga la clave pública de Supabase en <code>js/config.mjs</code> al publicar, aquí aparecerá la entrada.</p>
  </div></div>`;
}

// ── Abrir rápido: se pinta con lo guardado en el teléfono y después se confirma y refresca desde el servidor ──
async function abrirConLoGuardado() {
  const g = await datos.loGuardadoParaAbrir().catch(() => null);
  if (!g) return false;
  app.perfil = g.perfil;
  app.espacios = g.espacios;
  app.usuario = { ...g.usuario, nombre: g.perfil?.nombre ?? '' };
  pintarMarco();
  vista = { base: null, lateral: null };
  datos.usarCopiasPrimero(true);
  try { if (!invitacion.retomarPendiente(app)) await mostrar(); } finally { datos.usarCopiasPrimero(false); }
  confirmarYRefrescar(g.usuario.id);
  return true;
}
async function confirmarYRefrescar(id) {
  let sesion;
  try { sesion = await datos.sesionActual(); } catch { sesion = { sinConexion: true }; }
  if (!sesion) { // la sesión ya no vale: a la entrada, como antes
    app._motor = null; app.perfil = null; app.usuario = null; location.hash = ''; entrada.pintar(raiz, app);
    return;
  }
  if (sesion.user?.id && sesion.user.id !== id) { location.reload(); return; }
  if (!sesion.sinConexion) {
    try {
      const a = await datos.estadoAutenticador();
      if (!a.activo) { entrada.pintar(raiz, app, { paso: 'qr' }); return; }
    } catch { /* si el servidor no responde, se sigue con lo guardado */ }
  }
  try {
    const [perfil, { data }, espacios] = await leerLoBasico();
    app.perfil = perfil;
    app.espacios = espacios;
    app.usuario = { id: datos.miId(), correo: data?.session?.user?.email ?? app.usuario?.correo ?? '', nombre: perfil?.nombre ?? '' };
    pintarEspaciosNav();
  } catch { /* sin conexión: se queda lo guardado */ }
  app._motor = null;
  sincronizar.iniciar(app);
  refrescarGlobo();
  app.refrescar(); // sin parpadeo: la pantalla nueva se cambia de un golpe cuando está lista
}

// ── Trabajador de servicio: guarda la app en el teléfono; avisa cuando hay una versión nueva ──
function registrarTrabajador() {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  const sw = navigator.serviceWorker;
  let habia = Boolean(sw.controller); // la primera vez no hay versión vieja que cambiar: no se avisa ni se recarga
  sw.addEventListener('controllerchange', () => { if (habia) avisoVersionNueva(); habia = true; });
  const registrar = () => sw.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  // Después de cargar: la primera vez, guardar la app en el teléfono no le quita velocidad al arranque.
  if (document.readyState === 'complete') registrar(); else window.addEventListener('load', registrar, { once: true });
}
function avisoVersionNueva() {
  if (document.getElementById('aviso-version')) return;
  const el = document.createElement('div');
  el.id = 'aviso-version';
  el.className = 'aviso-flotante visible aviso-version';
  el.setAttribute('role', 'status');
  el.innerHTML = '<span>Hay una versión nueva</span><button type="button">Actualizar</button>';
  el.querySelector('button').onclick = () => location.reload();
  document.body.append(el);
}

async function arrancar() {
  seguirAlTelefono();
  registrarTrabajador();
  if (clavePendiente()) { avisoConfiguracion('La app todavía no está conectada al servidor: falta la clave pública.'); return; }
  let cli;
  try { cli = crearCliente(); } catch (e) { avisoConfiguracion(e.message); return; }
  datos.iniciarDatos(cli);
  app.cliente = cli;
  // Invitación abierta sin sesión: se guarda para después de entrar.
  const token = /^#(?:invitacion|unirse)\//.test(location.hash) ? invitacion.tokenDeRuta(location.hash) : null;
  if (token) invitacion.guardarToken(token);
  if (!token && await abrirConLoGuardado()) return;
  let sesion = null;
  try { sesion = await datos.sesionActual(); } catch { sesion = null; }
  if (!sesion) {
    if (token) await invitacion.pintarSinCuenta(raiz, app, token); else entrada.pintar(raiz, app);
    return;
  }
  // Mientras se pregunta por el autenticador, ya se va leyendo lo básico (a la vez).
  const basico = leerLoBasico();
  basico.catch(() => {});
  // Cuenta creada pero sin terminar de activar el autenticador: se retoma el QR.
  try {
    const a = await datos.estadoAutenticador();
    if (!a.activo) { entrada.pintar(raiz, app, { paso: 'qr' }); return; }
  } catch { /* si el servidor no responde, se entra igual */ }
  await entrarALaApp(basico);
}
arrancar();
