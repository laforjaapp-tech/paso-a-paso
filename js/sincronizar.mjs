// Tiempo real y sin conexión (lo que se ve):
// - Aviso discreto arriba cuando no hay internet; la cola de cambios se envía sola al volver.
// - «Otra persona cambió esta tarea»: hoja para ver los dos cambios y elegir (nunca se pisa nada).
// - Canales privados «espacio:<id>» (Supabase Realtime, private: true). El aviso trae solo ids y versión:
//   la app vuelve a leer con sus permisos y refresca la pantalla abierta sin parpadeos.
// - Si Realtime falla, cada 60 s se pregunta al servidor qué cambió (cambios_desde), solo con la app a la vista.
// - Fase 3 (listas, notas, recordatorios; ver js/CONTRATO-fase3.md): su cola se suma al aviso de «Sin conexión»,
//   sus conflictos usan la misma hoja y sus avisos en vivo se juntan con los de las tareas.
import { ico } from './componentes.mjs';
import { esc } from './util.mjs';
import * as d3 from './datos-fase3.mjs';

const SONDEO_MS = 60_000;
const REINTENTO_COLA_MS = 30_000;

let app = null;
let iniciado = false;
const canales = new Map(); // espacioId → { canal, estado }
let reloj = null;
let relojCola = null;
let ultimoCambio = null;   // fecha (ISO) del último cambio visto por sondeo
let esperaAviso = null;
let tareasAvisadas = new Set();
let avisosFase3 = [];         // avisos de listas/notas/recordatorios juntados en la espera de 700 ms
let ultimoCambioF3 = null;    // igual que ultimoCambio, para cambios_desde_fase3
let fallaba = false;

/** Arranca todo después de entrar a la app (una sola vez por sesión). */
export function iniciar(ctx) {
  app = ctx;
  if (!iniciado) {
    iniciado = true;
    const d = app.datos;
    d.alCambiarRed((hay) => { pintarBarra(); if (hay) d.enviarCola().catch(() => {}); });
    d.alCambiarCola((info) => alCambiarCola(info));
    d.alConflicto((c) => mostrarConflicto(c));
    d3.iniciarFase3();
    d3.alCambiarColaFase3((info) => alCambiarCola(info, 'f3'));
    d3.alConflictoFase3((c) => mostrarConflicto({ ...c, fase3: true }));
    window.addEventListener('online', () => { pintarBarra(); d.enviarCola().catch(() => {}); d3.enviarColaFase3().catch(() => {}); revisarCambios(true); });
    window.addEventListener('offline', () => pintarBarra());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { d.enviarCola().catch(() => {}); d3.enviarColaFase3().catch(() => {}); if (debeSondear()) revisarCambios(true); }
    });
    reloj = setInterval(() => { if (debeSondear()) revisarCambios(); }, SONDEO_MS);
    relojCola = setInterval(async () => { if (await d.cuantosEnCola() && navigator.onLine !== false) d.enviarCola().catch(() => {}); }, REINTENTO_COLA_MS);
  }
  pintarBarra();
  actualizarCanales();
  app.datos.enviarCola().catch(() => {});
  d3.enviarColaFase3().catch(() => {});
  d3.cuantosEnColaFase3().then((n) => { pendientesF3 = n; pintarBarra(); }).catch(() => {});
  // Conflictos que quedaron de antes (la app se cerró sin elegir).
  app.datos.conflictos().then(async (cs) => {
    if (cs[0]) { mostrarConflicto(cs[0]); return; }
    const [c3] = await d3.conflictosFase3();
    if (c3) mostrarConflicto({ ...c3, fase3: true });
  }).catch(() => {});
}

/** Al salir: se cierran los canales. */
export function detener() {
  for (const { canal } of canales.values()) quitarCanal(canal);
  canales.clear();
  document.getElementById('barra-red')?.remove();
  d3.vaciarFase3(); // al cerrar sesión se borran las copias de listas, notas y recordatorios
}

// ───────────────────────────── Aviso de conexión ─────────────────────────────
let pendientesTareas = 0;
let pendientesF3 = 0;
let pendientes = 0;
function pintarBarra() {
  if (!app) return;
  const sinRed = !app.datos.hayConexion();
  let barra = document.getElementById('barra-red');
  if (!sinRed && !pendientes) { barra?.remove(); document.body.classList.remove('con-barra-red'); return; }
  if (!barra) {
    barra = document.createElement('div');
    barra.id = 'barra-red';
    barra.className = 'barra-red';
    barra.setAttribute('role', 'status');
    document.body.prepend(barra);
  }
  document.body.classList.add('con-barra-red');
  barra.classList.toggle('enviando', !sinRed);
  barra.innerHTML = sinRed
    ? `${ico('aviso')}<span>Sin conexión: tus cambios se guardan y se envían al volver${pendientes ? ` <b>(${pendientes})</b>` : ''}</span>`
    : `<span class="girador"></span><span>Enviando ${pendientes === 1 ? 'tu cambio' : `tus ${pendientes} cambios`}…</span>`;
}

function alCambiarCola(info, parte = 'tareas') {
  if (parte === 'f3') pendientesF3 = info.pendientes ?? 0; else pendientesTareas = info.pendientes ?? 0;
  pendientes = pendientesTareas + pendientesF3;
  pintarBarra();
  if (info.errores?.length) {
    const e = info.errores[0];
    app.aviso(`No se pudo enviar «${e.descripcion}»: ${e.mensaje}`, 'error');
  }
  if (info.enviados && !pendientes) {
    app.aviso(info.enviados === 1 ? 'Tu cambio se envió.' : `Se enviaron tus ${info.enviados} cambios.`);
    app.cambio();
    app.refrescar?.();
  }
}

// ───────────────────────────── Conflictos ─────────────────────────────
const ESTADOS = { pendiente: 'Pendiente', en_progreso: 'En progreso', en_espera: 'En espera', bloqueada: 'Bloqueada', completada: 'Terminada', cancelada: 'Cancelada' };
let mostrando = null;
async function mostrarConflicto(c) {
  if (!app || mostrando) return;
  if (c.fase3) { mostrarConflictoFase3(c); return; }
  mostrando = c.id;
  const t = c.actual;
  const hora = (iso) => { try { return new Date(iso).toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
  const ahora = t
    ? `<p><b>${esc(t.titulo)}</b></p><p>Estado: <b>${esc(ESTADOS[t.estado] ?? t.estado)}</b></p>${c.quien ? `<p class="nota">Último cambio: ${esc(c.quien)}</p>` : ''}`
    : '<p>La tarea ya no está disponible (quizá la borraron).</p>';
  app.hoja(`<div class="hoja-cab"><h2>Otra persona cambió esta tarea</h2></div>
    <p class="nota">Nada se pisó. Mira los dos y elige con cuál te quedas.</p>
    <div class="conflicto">
      <div class="lado"><h3>Tu cambio</h3><p>${esc(app.datos.describirCambio(c.op))}</p><p class="nota">Hecho a las ${esc(hora(c.op.creada))}</p></div>
      <div class="lado"><h3>Lo que hay ahora</h3>${ahora}</div>
    </div>
    <p class="error" role="alert" hidden></p>
    <div class="hoja-pie"><button class="btn sec" type="button" data-elegir="suyo">Dejar lo de ahora</button>
      ${t ? '<button class="btn prim" type="button" data-elegir="mio">Usar mi cambio</button>' : ''}</div>`, (h) => {
    h.querySelectorAll('[data-elegir]').forEach((b) => {
      b.onclick = async () => {
        h.querySelectorAll('[data-elegir]').forEach((x) => { x.disabled = true; });
        const err = h.querySelector('.error');
        try {
          await app.datos.resolverConflicto(c.id, b.dataset.elegir);
          app.cerrarHoja();
          app.aviso(b.dataset.elegir === 'mio' ? 'Se aplicó tu cambio.' : 'Quedó lo de la otra persona.');
        } catch (e) {
          err.textContent = e.code === 'CONFLICTO' ? 'Volvió a cambiar mientras elegías. Revisa otra vez.' : (e.message || 'No se pudo.');
          err.hidden = false;
          h.querySelectorAll('[data-elegir]').forEach((x) => { x.disabled = false; });
          if (e.code === 'CONFLICTO') { app.cerrarHoja(); mostrando = null; return; } // se abre el conflicto nuevo
        }
        mostrando = null;
        await app.cambio();
        app.refrescar?.();
        const [otro] = await app.datos.conflictos().catch(() => []);
        if (otro) mostrarConflicto(otro);
      };
    });
  });
  // Si la persona cierra la hoja sin elegir, el conflicto sigue guardado y vuelve a salir la próxima vez.
  const vigilar = setInterval(() => {
    if (!document.body.classList.contains('hoja-abierta')) { clearInterval(vigilar); mostrando = null; }
  }, 500);
}

// Conflicto de la Fase 3 (producto de una lista o nota): la misma hoja, con lo que hay ahora en palabras.
const ESTADOS_PRODUCTO = { pendiente: 'Por comprar', comprado: 'Comprado', no_hay: 'No hay' };
function mostrarConflictoFase3(c) {
  mostrando = c.id;
  const hora = (iso) => { try { return new Date(iso).toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
  const a = c.actual;
  const titulo = c.que === 'nota' ? 'Otra persona cambió esta nota' : 'Otra persona cambió este producto';
  const ahora = !a ? `<p>${c.que === 'nota' ? 'La nota' : 'El producto'} ya no está disponible (quizá lo quitaron).</p>`
    : c.que === 'nota' ? `<p><b>${esc(a.titulo)}</b></p>`
      : `<p><b>${esc(a.nombre ?? '')}</b></p><p>Estado: <b>${esc(ESTADOS_PRODUCTO[a.estado] ?? a.estado)}</b></p>`;
  app.hoja(`<div class="hoja-cab"><h2>${titulo}</h2></div>
    <p class="nota">Nada se pisó. Mira los dos y elige con cuál te quedas.</p>
    <div class="conflicto">
      <div class="lado"><h3>Tu cambio</h3><p>${esc(d3.describirCambioFase3(c.op))}</p><p class="nota">Hecho a las ${esc(hora(c.op?.creada))}</p></div>
      <div class="lado"><h3>Lo que hay ahora</h3>${ahora}${c.quien ? `<p class="nota">Último cambio: ${esc(c.quien)}</p>` : ''}</div>
    </div>
    <p class="error" role="alert" hidden></p>
    <div class="hoja-pie"><button class="btn sec" type="button" data-elegir="suyo">Dejar lo de ahora</button>
      ${a ? '<button class="btn prim" type="button" data-elegir="mio">Usar mi cambio</button>' : ''}</div>`, (h) => {
    h.querySelectorAll('[data-elegir]').forEach((b) => {
      b.onclick = async () => {
        h.querySelectorAll('[data-elegir]').forEach((x) => { x.disabled = true; });
        try {
          await d3.resolverConflictoFase3(c.id, b.dataset.elegir);
          app.cerrarHoja();
          app.aviso(b.dataset.elegir === 'mio' ? 'Se aplicó tu cambio.' : 'Quedó lo de la otra persona.');
        } catch (e) {
          if (e.code !== 'CONFLICTO') { const err = h.querySelector('.error'); err.textContent = e.message || 'No se pudo.'; err.hidden = false; h.querySelectorAll('[data-elegir]').forEach((x) => { x.disabled = false; }); return; }
          app.cerrarHoja(); // volvió a cambiar: sale el conflicto nuevo
        }
        mostrando = null;
        app.refrescar?.();
        const [otro] = await d3.conflictosFase3().catch(() => []);
        if (otro && otro.id !== c.id) mostrarConflicto({ ...otro, fase3: true });
      };
    });
  });
  const vigilar = setInterval(() => {
    if (!document.body.classList.contains('hoja-abierta')) { clearInterval(vigilar); if (mostrando === c.id) mostrando = null; }
  }, 500);
}

// ───────────────────────────── Tiempo real ─────────────────────────────
function quitarCanal(canal) {
  try { app?.cliente?.removeChannel?.(canal); } catch { /* nada */ }
}

/** Un canal por cada espacio mío; se quitan los de espacios que ya no son míos. */
export function actualizarCanales() {
  const cli = app?.cliente;
  if (!cli?.channel) { fallaba = true; return; } // sin Realtime: queda el sondeo
  const ids = new Set(app.espacios.map((e) => e.id));
  for (const [id, c] of canales) if (!ids.has(id)) { quitarCanal(c.canal); canales.delete(id); }
  for (const id of ids) {
    if (canales.has(id)) continue;
    const reg = { canal: null, estado: 'conectando' };
    canales.set(id, reg);
    try {
      reg.canal = cli.channel(`espacio:${id}`, { config: { private: true } })
        .on('broadcast', { event: 'cambio' }, (m) => avisoDeCambio(m?.payload))
        .subscribe((estado) => {
          reg.estado = estado;
          if (estado === 'SUBSCRIBED') {
            if (fallaba && todosConectados()) { fallaba = false; avisoDeCambio(null); } // al reconectar, ponerse al día
          } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(estado)) {
            if (!fallaba) ultimoCambio = ultimoCambio ?? new Date().toISOString();
            fallaba = true;
          }
        });
    } catch {
      reg.estado = 'CHANNEL_ERROR';
      fallaba = true;
    }
  }
}
const todosConectados = () => [...canales.values()].every((c) => c.estado === 'SUBSCRIBED');
const debeSondear = () => app && document.visibilityState === 'visible' && navigator.onLine !== false && (fallaba || !todosConectados());

/** Pregunta al servidor qué cambió desde la última vez (cuando Realtime no está funcionando). */
async function revisarCambios(forzar = false) {
  if (!app?.datos.miId()) return;
  const desde = ultimoCambio ?? new Date(Date.now() - SONDEO_MS).toISOString();
  try {
    let cursor = null;
    let nuevos = 0;
    let mayor = ultimoCambio;
    for (let pagina = 0; pagina < 10; pagina++) {
      const filas = await app.datos.cambiosDesde(desde, cursor);
      for (const f of filas) {
        if (ultimoCambio && Date.parse(f.cuando) <= Date.parse(ultimoCambio)) continue; // ya visto (margen de 5 min del servidor)
        nuevos++;
        if (f.tareaId) tareasAvisadas.add(f.tareaId);
        if (!mayor || Date.parse(f.cuando) > Date.parse(mayor)) mayor = f.cuando;
      }
      if (filas.length < 500) break;
      cursor = filas[filas.length - 1].cursor;
    }
    ultimoCambio = mayor ?? desde;
    if (nuevos || forzar) avisoDeCambio(null);
  } catch { /* sin conexión o sin la función: se intenta en la próxima vuelta */ }
  // Fase 3 (necesita 0006: sin ella el servidor da error y se traga en silencio).
  try {
    const desdeF3 = ultimoCambioF3 ?? new Date(Date.now() - SONDEO_MS).toISOString();
    const r = await d3.ponerseAlDiaFase3(desdeF3);
    const nuevas = r.filas.filter((f) => !ultimoCambioF3 || Date.parse(f.cuando) > Date.parse(ultimoCambioF3));
    ultimoCambioF3 = r.ultimo && (!ultimoCambioF3 || Date.parse(r.ultimo) > Date.parse(ultimoCambioF3)) ? r.ultimo : desdeF3;
    if (nuevas.length) { avisosFase3.push(...nuevas); avisoDeCambio(null); }
  } catch { /* sin conexión o el servidor todavía sin 0006 */ }
}

/** Llegó un aviso (ids y versión): se espera un momento por si llegan varios juntos y se refresca una vez. */
function avisoDeCambio(payload) {
  if (payload?.tarea_id) tareasAvisadas.add(payload.tarea_id);
  if (d3.esAvisoFase3(payload)) avisosFase3.push(payload);
  clearTimeout(esperaAviso);
  esperaAviso = setTimeout(async () => {
    const tareas = tareasAvisadas;
    const fase3 = d3.queRefrescar(avisosFase3);
    tareasAvisadas = new Set();
    avisosFase3 = [];
    if (!app?.datos.miId()) return;
    await app.cambio();
    app.refrescar?.({ tareas, fase3 });
  }, 700);
}
