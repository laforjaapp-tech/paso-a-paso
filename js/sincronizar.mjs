// Tiempo real y sin conexión (lo que se ve):
// - Aviso discreto arriba cuando no hay internet; la cola de cambios se envía sola al volver.
// - «Otra persona cambió esta tarea»: hoja para ver los dos cambios y elegir (nunca se pisa nada).
// - Canales privados «espacio:<id>» (Supabase Realtime, private: true). El aviso trae solo ids y versión:
//   la app vuelve a leer con sus permisos y refresca la pantalla abierta sin parpadeos.
// - Si Realtime falla, cada 60 s se pregunta al servidor qué cambió (cambios_desde), solo con la app a la vista.
import { ico } from './componentes.mjs';
import { esc } from './util.mjs';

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
    window.addEventListener('online', () => { pintarBarra(); d.enviarCola().catch(() => {}); revisarCambios(true); });
    window.addEventListener('offline', () => pintarBarra());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { d.enviarCola().catch(() => {}); if (debeSondear()) revisarCambios(true); }
    });
    reloj = setInterval(() => { if (debeSondear()) revisarCambios(); }, SONDEO_MS);
    relojCola = setInterval(async () => { if (await d.cuantosEnCola() && navigator.onLine !== false) d.enviarCola().catch(() => {}); }, REINTENTO_COLA_MS);
  }
  pintarBarra();
  actualizarCanales();
  app.datos.enviarCola().catch(() => {});
  // Conflictos que quedaron de antes (la app se cerró sin elegir).
  app.datos.conflictos().then((cs) => { if (cs[0]) mostrarConflicto(cs[0]); }).catch(() => {});
}

/** Al salir: se cierran los canales. */
export function detener() {
  for (const { canal } of canales.values()) quitarCanal(canal);
  canales.clear();
  document.getElementById('barra-red')?.remove();
}

// ───────────────────────────── Aviso de conexión ─────────────────────────────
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

function alCambiarCola(info) {
  pendientes = info.pendientes ?? 0;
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
}

/** Llegó un aviso (ids y versión): se espera un momento por si llegan varios juntos y se refresca una vez. */
function avisoDeCambio(payload) {
  if (payload?.tarea_id) tareasAvisadas.add(payload.tarea_id);
  clearTimeout(esperaAviso);
  esperaAviso = setTimeout(async () => {
    const tareas = tareasAvisadas;
    tareasAvisadas = new Set();
    if (!app?.datos.miId()) return;
    await app.cambio();
    app.refrescar?.({ tareas });
  }, 700);
}
