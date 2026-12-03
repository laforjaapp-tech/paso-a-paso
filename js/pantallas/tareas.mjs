// Tareas — «Mis responsabilidades»: lo mío de todos los espacios. Filtro Todo · Compartidas · Supervisas, con «Ver más».
import { ico, filaBandeja, seccion, vacio, cargando } from '../componentes.mjs';
import { esc, fechaLarga } from '../util.mjs';
import { abrir as abrirCrear } from './crear.mjs';

const PAGINA = 20;
let filtro = 'todo';
let espacioFiltro = '';
// Foco que llega desde los indicadores de «Ahora» (vencidas, hoy, próximas, en progreso). Se quita con «Ver todo».
const FOCOS = { vencidas: 'Vencidas', hoy: 'Para hoy', proximas: 'Próximas', en_progreso: 'En progreso' };
let foco = null;
/** Abre Tareas mostrando solo un grupo (o todo con `null`/'todo'). */
export function enfocar(f) { foco = FOCOS[f] ? f : null; if (foco) filtro = 'todo'; }

export async function pintar(cont, app) {
  const hoy = new Date();
  const esps = app.espacios;
  cont.innerHTML = `<header class="cabeza"><div class="titulos"><p class="fecha">${esc(fechaLarga(hoy))}</p><h1>Mis responsabilidades</h1></div>
      <a class="btn-icono solo-movil" href="#calendario" aria-label="Ver calendario">${ico('cal')}</a>${app.botonPerfil()}</header>
    ${esps.length > 1 ? `<div class="chips"><label class="chip selector"><select data-espacio aria-label="Espacio">
        <option value="">Todos mis espacios</option>${esps.map((e) => `<option value="${esc(e.id)}" ${e.id === espacioFiltro ? 'selected' : ''}>${esc(e.esPersonal ? 'Personal' : e.nombre)}</option>`).join('')}
      </select>${ico('abajo')}</label></div>` : ''}
    <div class="segmento filtro" role="tablist" aria-label="Filtrar">
      ${[['todo', 'Todo'], ['compartidas', 'Compartidas'], ['supervisas', 'Supervisas']].map(([k, v]) => `<button role="tab" aria-selected="${filtro === k}" class="${filtro === k ? 'sel' : ''}" data-filtro="${k}">${v}</button>`).join('')}
    </div>
    <div class="resumen"></div>
    ${foco ? `<div class="foco-activo"><span>Mostrando: <b>${FOCOS[foco]}</b></span><button class="btn fantasma" data-quitar-foco>${ico('cerrar')}Ver todo</button></div>` : ''}
    <div class="lista-bandeja">${cargando()}</div>`;

  cont.querySelectorAll('[data-filtro]').forEach((b) => { b.onclick = () => { filtro = b.dataset.filtro; foco = null; pintar(cont, app); }; });
  cont.querySelector('[data-quitar-foco]')?.addEventListener('click', () => { foco = null; pintar(cont, app); });
  const sel = cont.querySelector('[data-espacio]');
  if (sel) sel.onchange = () => { espacioFiltro = sel.value; pintar(cont, app); };

  const filtros = espacioFiltro ? { espacio: espacioFiltro } : {};
  const espMap = app.espaciosPorId();
  const lista = cont.querySelector('.lista-bandeja');

  const c = await app.datos.conteos(hoy, filtros);
  const partes = [];
  if (c.vencidas) partes.push(`<span class="rojo"><b>${c.vencidas}</b> vencida${c.vencidas === 1 ? '' : 's'}</span>`);
  if (c.hoy) partes.push(`<span><b>${c.hoy}</b> para hoy</span>`);
  if (c.aprobaciones) partes.push(`<span><b>${c.aprobaciones}</b> por aprobar</span>`);
  if (c.proximas) partes.push(`<span><b>${c.proximas >= 200 ? '200+' : c.proximas}</b> próxima${c.proximas === 1 ? '' : 's'}</span>`);
  cont.querySelector('.resumen').innerHTML = partes.join('');

  const todos = [['vencidas', 'Vencidas', true], ['hoy', 'Hoy'], ['aprobaciones', 'Por aprobar'], ['proximas', 'Próximas'], ['completadas', 'Completadas']];
  const grupos = foco === 'en_progreso' ? todos.filter(([g]) => g !== 'completadas' && g !== 'aprobaciones')
    : foco ? todos.filter(([g]) => g === foco)
    : filtro === 'todo'
    ? [['vencidas', 'Vencidas', true], ['hoy', 'Hoy'], ['aprobaciones', 'Por aprobar'], ['proximas', 'Próximas'], ['completadas', 'Completadas']]
    : [[filtro, filtro === 'compartidas' ? 'Compartidas' : 'Las que supervisas']];
  const bloques = [];
  for (const [g, titulo, roja] of grupos) {
    const lim = g === 'completadas' ? 5 : PAGINA;
    const r = await app.datos.bandeja(g, { filtros, limite: lim, ahora: hoy });
    if (foco === 'en_progreso') r.filas = r.filas.filter((t) => t.estado === 'en_progreso');
    if (!r.filas.length) continue;
    bloques.push({ g, titulo, roja, r, lim });
  }
  if (!bloques.length) {
    const textos = {
      todo: ['Aquí verás todo lo que te toca', 'Tus tareas de todos tus espacios, ordenadas: vencidas, de hoy y próximas.'],
      compartidas: ['No tienes tareas compartidas', 'Son las que haces junto con otras personas de un grupo.'],
      supervisas: ['No supervisas ninguna tarea', 'Cuando te nombren supervisor de una tarea, la seguirás desde aquí.'],
    }[filtro];
    if (foco) { lista.innerHTML = vacio('check', `Nada en «${FOCOS[foco]}»`, 'No tienes tareas en este grupo ahora mismo.', '<button class="btn sec" data-ver-todo>Ver todo</button>'); lista.querySelector('[data-ver-todo]').onclick = () => { foco = null; pintar(cont, app); }; return; }
    lista.innerHTML = vacio('hoy', textos[0], textos[1], filtro === 'todo' ? `<button class="btn prim" data-crear>${ico('mas')}Crear tarea</button>` : '');
    lista.querySelector('[data-crear]')?.addEventListener('click', () => abrirCrear(app, 'tarea'));
    return;
  }
  lista.innerHTML = bloques.map((b) => seccion(b.titulo, null, filasDe(b.g, b.r.filas, espMap, hoy), {
    roja: b.roja, compacta: false,
    extra: b.g === 'proximas' ? '<a class="enlace" href="#calendario">Ver calendario</a>' : '',
    pie: b.r.cursor && foco !== 'en_progreso' ? `<div class="mas-paginas"><button class="btn sec" data-mas="${b.g}">Ver más</button></div>` : '',
  })).join('');

  // Paginado: «Ver más» trae la siguiente página del mismo grupo.
  const cursores = new Map(bloques.map((b) => [b.g, b.r.cursor]));
  lista.addEventListener('click', async (ev) => {
    const mas = ev.target.closest('[data-mas]');
    if (mas) {
      mas.disabled = true;
      try {
        const g = mas.dataset.mas;
        const r = await app.datos.bandeja(g, { filtros, limite: PAGINA, cursor: cursores.get(g), ahora: hoy });
        cursores.set(g, r.cursor);
        mas.closest('.seccion').querySelector('.grupo-filas').insertAdjacentHTML('beforeend', filasDe(g, r.filas, espMap, hoy));
        if (!r.cursor) mas.parentElement.remove(); else mas.disabled = false;
      } catch (e) { app.aviso(e, 'error'); mas.disabled = false; }
      return;
    }
    const comp = ev.target.closest('[data-accion=completar]');
    if (comp) {
      comp.disabled = true;
      try {
        await app.datos.cambiarEstado(comp.dataset.id, 'completada', { version: Number(comp.dataset.version) || null });
        app.aviso('¡Terminada!');
        await app.cambio();
        await pintar(cont, app);
      } catch (e) { app.aviso(e, 'error'); comp.disabled = false; }
      return;
    }
    const ap = ev.target.closest('[data-aprobar]');
    if (ap) {
      let motivo = null;
      if (ap.dataset.decision === 'devuelta') { motivo = window.prompt('¿Qué le falta? (se lo decimos a quien la hizo)'); if (!motivo?.trim()) return; }
      ap.disabled = true;
      try {
        await app.datos.resolverAprobacion(ap.dataset.aprobar, ap.dataset.decision, motivo);
        app.aviso(ap.dataset.decision === 'aprobada' ? 'Aprobada.' : 'Devuelta con tu comentario.');
        await app.cambio();
        await pintar(cont, app);
      } catch (e) { app.aviso(e, 'error'); ap.disabled = false; }
    }
  });
}

function filasDe(grupo, filas, espMap, hoy) {
  if (grupo !== 'aprobaciones') return filas.map((t) => filaBandeja(t, { espacios: espMap, hoy })).join('');
  return filas.map((t) => {
    const esp = espMap.get(t.espacioId);
    return `<div class="fila-aprobar" data-ir="tarea/${esc(t.tareaId)}"><div class="titulo" style="font-weight:600">${esc(t.titulo)}</div>
      <div class="meta">${esp ? `<span class="punto">${esc(esp.esPersonal ? 'Personal' : esp.nombre)}</span>` : ''}<span>Pide tu visto bueno</span></div>
      <div class="acciones"><button class="btn sec" data-aprobar="${esc(t.aprobacionId)}" data-decision="devuelta">Devolver</button>
        <button class="btn prim" data-aprobar="${esc(t.aprobacionId)}" data-decision="aprobada">${ico('check')}Aprobar</button></div></div>`;
  }).join('');
}
