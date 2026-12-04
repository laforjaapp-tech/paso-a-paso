// Tareas — «Mis tareas»: lo mío de todos los espacios. Estilo C: pestañas en píldora Hoy · Semana · Hechas en la
// cabecera azul y una tarjeta cerrada por tarea (color, título y avance). Hoy = Vencidas · Hoy · Por aprobar · En progreso
// · Bloqueadas; Semana = Próximas; Hechas = Completadas. Los filtros (Todo · Compartidas · Supervisas, espacio, mi papel,
// prioridad y fecha) están a un toque en el botón «Filtros». «Ver más» por grupo.
// Los filtros usan los que ya entiende el servidor (mis_responsabilidades: espacio, papel, prioridad, estado, hasta).
import { ico, filaBandeja, vacio, cargando } from '../componentes.mjs';
import { esc, fechaLocalISO, sumarDias, PRIORIDAD_TEXTO, PAPELES } from '../util.mjs';
import { abrir as abrirCrear } from './crear.mjs';
import { pendientes as pendientesDeAyer } from '../datos-arrastre.mjs';

const PAGINA = 20;
const EN_TIEMPO = ['pendiente', 'en_espera']; // lo que se ordena por fecha; en progreso y bloqueadas van aparte

/** Grupos de la pantalla. `fuentes` = grupos del servidor que se leen en orden (con su filtro de estado). */
export const SECCIONES = {
  vencidas: { titulo: 'Vencidas', roja: true, col: 1, primera: PAGINA, fuentes: [{ g: 'vencidas' }] },
  hoy: { titulo: 'Hoy', col: 1, primera: PAGINA, fuentes: [{ g: 'hoy', estado: EN_TIEMPO }] },
  aprobaciones: { titulo: 'Por aprobar', col: 1, primera: 10, fuentes: [{ g: 'aprobaciones' }] },
  proximas: { titulo: 'Próximas', col: 1, primera: 8, calendario: true, fuentes: [{ g: 'proximas', estado: EN_TIEMPO }] },
  en_progreso: { titulo: 'En progreso', col: 2, primera: 10, fuentes: [{ g: 'hoy', estado: ['en_progreso'] }, { g: 'proximas', estado: ['en_progreso'] }] },
  bloqueadas: { titulo: 'Bloqueadas', col: 2, primera: 10, fuentes: [{ g: 'hoy', estado: ['bloqueada'] }, { g: 'proximas', estado: ['bloqueada'] }] },
  completadas: { titulo: 'Completadas', col: 2, primera: 5, fuentes: [{ g: 'completadas' }] },
  compartidas: { titulo: 'Compartidas', col: 1, primera: PAGINA, fuentes: [{ g: 'compartidas' }] },
  supervisas: { titulo: 'Las que supervisas', col: 1, primera: PAGINA, fuentes: [{ g: 'supervisas' }] },
};
// Desde los indicadores de «Ahora»: el grupo completo (todos los estados), para que el número coincida.
const SECCIONES_FOCO = {
  vencidas: { ...SECCIONES.vencidas, col: 1 },
  hoy: { ...SECCIONES.hoy, titulo: 'Para hoy', fuentes: [{ g: 'hoy' }] },
  proximas: { ...SECCIONES.proximas, primera: PAGINA, fuentes: [{ g: 'proximas' }] },
  en_progreso: { ...SECCIONES.en_progreso, col: 1, primera: PAGINA, fuentes: ['vencidas', 'hoy', 'proximas'].map((g) => ({ g, estado: ['en_progreso'] })) },
};
const FOCOS = { vencidas: 'Vencidas', hoy: 'Para hoy', proximas: 'Próximas', en_progreso: 'En progreso' };
const FECHAS = { '': 'Cualquier fecha', semana: 'Hasta el domingo', mes: 'Este mes' };

let filtro = 'todo';
let espacioFiltro = '';
let papelFiltro = '';
let prioridadFiltro = '';
let fechaFiltro = '';
let foco = null;
const plegadas = new Set();
// Pestañas en píldora (estilo C): qué grupos se ven en cada una. Lo hecho vive aparte, en «Hechas».
export const VISTAS = {
  hoy: ['Hoy', ['vencidas', 'hoy', 'aprobaciones', 'en_progreso', 'bloqueadas']],
  semana: ['Semana', ['proximas']],
  hechas: ['Hechas', ['completadas']],
};
let vista = 'hoy';

/** Abre Tareas mostrando solo un grupo (o todo con `null`/'todo'). */
export function enfocar(f) { foco = FOCOS[f] ? f : null; if (foco) filtro = 'todo'; else vista = 'hoy'; }

/** Qué grupos se muestran, en orden. */
export function planSecciones(f = filtro, fc = foco) {
  if (fc && SECCIONES_FOCO[fc]) return [[fc, SECCIONES_FOCO[fc]]];
  if (f === 'compartidas' || f === 'supervisas') return [[f, SECCIONES[f]]];
  return ['vencidas', 'hoy', 'aprobaciones', 'proximas', 'en_progreso', 'bloqueadas', 'completadas'].map((k) => [k, SECCIONES[k]]);
}

/** Filtros para el servidor (los mismos nombres que mis_responsabilidades). */
export function filtrosServidor({ espacio = '', papel = '', prioridad = '', fecha = '' } = {}, hoy = new Date()) {
  const f = {};
  if (espacio) f.espacio = espacio;
  if (papel) f.papel = papel;
  if (prioridad) f.prioridad = [prioridad];
  if (fecha === 'semana') f.hasta = fechaLocalISO(sumarDias(hoy, 6 - ((hoy.getDay() + 6) % 7)));
  if (fecha === 'mes') f.hasta = fechaLocalISO(new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0));
  return f;
}

/** Revisión en el teléfono de lo que el servidor ya filtró (si una copia vieja no lo hizo, no se cuela nada). */
export function cumple(t, f) {
  if (f.estado && t.estado && !f.estado.includes(t.estado)) return false;
  if (f.prioridad && t.prioridad && !f.prioridad.includes(t.prioridad)) return false;
  if (f.papel && Array.isArray(t.misPapeles) && !t.misPapeles.includes(f.papel)) return false;
  if (f.hasta && t.fechaLimite && t.fechaLimite > f.hasta) return false;
  return true;
}

const cuantos = (n) => (n >= 200 ? '200+' : String(n));

export async function pintar(cont, app) {
  const hoy = new Date();
  const esps = app.espacios;
  const base = filtrosServidor({ espacio: espacioFiltro, papel: papelFiltro, prioridad: prioridadFiltro, fecha: fechaFiltro }, hoy);
  const hayFiltros = Boolean(espacioFiltro || papelFiltro || prioridadFiltro || fechaFiltro);
  const nFiltros = [espacioFiltro, papelFiltro, prioridadFiltro, fechaFiltro].filter(Boolean).length + (filtro !== 'todo' ? 1 : 0);
  const porVista = !foco && filtro === 'todo'; // las pestañas Hoy · Semana · Hechas mandan cuando no hay foco ni Compartidas/Supervisas
  const aviso = foco ? `Mostrando: <b>${FOCOS[foco]}</b>` : filtro !== 'todo' ? `Mostrando: <b>${filtro === 'compartidas' ? 'Compartidas' : 'Las que supervisas'}</b>` : '';

  cont.innerHTML = `<div class="tr">
    <header class="banda tr-cabeza">
      <div class="tr-titulo-fila"><h1><span class="tr-largo">Mis tareas</span><span class="tr-corto" aria-hidden="true">Mis tareas</span></h1>
        <a class="btn suave sg-acceso" href="#seguimiento" aria-label="Seguimiento" title="Pendientes de días anteriores">${ico('arrastre')}<span class="sg-acceso-t">Seguimiento</span><span class="cuenta roja" data-sg-n hidden></span></a>
        <a class="btn-icono solo-movil" href="#calendario" aria-label="Ver calendario" title="Calendario">${ico('cal')}</a>${app.botonPerfil()}</div>
      <div class="tr-pestanas">
        <div class="segmento" role="tablist" aria-label="Qué tareas ver">
          ${Object.entries(VISTAS).map(([k, [t]]) => `<button role="tab" aria-selected="${porVista && vista === k}" class="${porVista && vista === k ? 'sel' : ''}" data-vista="${k}">${t}</button>`).join('')}
        </div>
        <button class="btn suave tr-btn-filtros${nFiltros ? ' activo' : ''}" type="button" data-filtros aria-haspopup="dialog">Filtros${nFiltros ? ` <span class="cuenta">${nFiltros}</span>` : ''}</button>
      </div></header>
    ${aviso || hayFiltros ? `<div class="foco-activo"><span>${aviso || 'Con filtros'}</span><button class="btn fantasma" data-quitar-foco>${ico('cerrar')}${aviso ? 'Ver todo' : 'Quitar filtros'}</button></div>` : ''}
    <div class="lista-bandeja tr-lista" aria-live="polite">${cargando()}</div></div>`;

  const repintar = () => pintar(cont, app);
  // Acceso «Seguimiento (N)»: el número llega aparte para no demorar la lista.
  pendientesDeAyer({ ahora: hoy }).then(({ filas }) => {
    const n = cont.querySelector('[data-sg-n]');
    const a = cont.querySelector('.sg-acceso');
    if (!n || !a) return;
    n.hidden = !filas.length;
    n.textContent = filas.length > 99 ? '99+' : String(filas.length);
    a.setAttribute('aria-label', filas.length ? `Seguimiento (${filas.length})` : 'Seguimiento');
  }).catch(() => {});
  cont.querySelectorAll('[data-vista]').forEach((b) => { b.onclick = () => { vista = b.dataset.vista; filtro = 'todo'; foco = null; repintar(); }; });
  cont.querySelector('[data-quitar-foco]')?.addEventListener('click', () => {
    if (aviso) { foco = null; filtro = 'todo'; } else espacioFiltro = papelFiltro = prioridadFiltro = fechaFiltro = '';
    repintar();
  });
  cont.querySelector('[data-filtros]').onclick = () => hojaFiltros(app, esps, repintar);

  const espMap = app.espaciosPorId();
  const lista = cont.querySelector('.lista-bandeja');
  let generales = {};
  try { generales = await app.datos.conteos(hoy, base); } catch { /* sin copia: los números salen de lo cargado */ }

  // Estado de cada grupo: sus fuentes con su cursor y las filas que ya se ven.
  const secciones = planSecciones().filter(([clave]) => !porVista || VISTAS[vista][1].includes(clave)).map(([clave, s]) => ({
    clave, ...s, filas: [], cargada: false,
    fuentes: s.fuentes.map((x) => ({ ...x, filtros: x.estado ? { ...base, estado: x.estado } : base, cursor: null, fin: false })),
  }));
  const cargar = async (sec, limite) => {
    let falta = limite;
    const nuevas = [];
    for (const fu of sec.fuentes) {
      if (fu.fin || falta <= 0) continue;
      const r = await app.datos.bandeja(fu.g, { filtros: fu.filtros, limite: falta, cursor: fu.cursor, ahora: hoy });
      const filas = r.filas.filter((t) => cumple(t, fu.filtros));
      nuevas.push(...filas);
      falta -= r.filas.length;
      fu.cursor = r.cursor;
      fu.fin = !r.cursor;
      if (!fu.fin) break;
    }
    sec.filas.push(...nuevas);
    sec.cargada = true;
    return nuevas;
  };
  const hayMas = (sec) => sec.fuentes.some((fu) => !fu.fin);
  // Número del grupo: lo cargado si ya está todo; si hay más páginas, el que cuenta el servidor.
  const conteosPorEstado = new Map();
  const numero = async (sec) => {
    if (sec.cargada && !hayMas(sec)) return String(sec.filas.length);
    let n = 0;
    for (const fu of sec.fuentes) {
      let c = generales;
      if (fu.estado) {
        const k = fu.estado.join(',');
        if (!conteosPorEstado.has(k)) conteosPorEstado.set(k, app.datos.conteos(hoy, fu.filtros).catch(() => null));
        c = await conteosPorEstado.get(k);
      }
      if (c?.[fu.g] == null) return sec.cargada ? `${sec.filas.length}+` : '';
      n += c[fu.g];
    }
    return cuantos(n);
  };

  for (const sec of secciones) {
    const plegada = plegadas.has(sec.clave) && !foco;
    const sinEstado = sec.fuentes.every((fu) => !fu.estado);
    // Un grupo plegado no se lee hasta abrirlo (si el servidor ya dio su número).
    if (plegada && sinEstado && sec.fuentes.every((fu) => generales[fu.g] != null)) continue;
    await cargar(sec, sec.primera);
  }
  for (const sec of secciones) {
    sec.n = await numero(sec);
    sec.visible = sec.cargada ? sec.filas.length > 0 : sec.n !== '0' && sec.n !== '';
  }

  if (!secciones.some((s) => s.visible)) {
    if (foco) {
      lista.innerHTML = vacio('check', `Nada en «${FOCOS[foco]}»`, 'No tienes tareas en este grupo ahora mismo.', '<button class="btn sec" data-ver-todo>Ver todo</button>');
      lista.querySelector('[data-ver-todo]').onclick = () => { foco = null; repintar(); };
      return;
    }
    if (hayFiltros) {
      lista.innerHTML = vacio('hoy', 'Nada con estos filtros', 'Prueba con otros o quítalos para ver todas tus tareas.', '<button class="btn sec" data-quitar-filtros>Quitar filtros</button>');
      lista.querySelector('[data-quitar-filtros]').onclick = () => { espacioFiltro = papelFiltro = prioridadFiltro = fechaFiltro = ''; repintar(); };
      return;
    }
    const textos = filtro !== 'todo' ? {
      compartidas: ['No tienes tareas compartidas', 'Son las que haces junto con otras personas de un grupo.'],
      supervisas: ['No supervisas ninguna tarea', 'Cuando te nombren supervisor de una tarea, la seguirás desde aquí.'],
    }[filtro] : {
      hoy: ['Nada pendiente para hoy', 'Lo vencido, lo de hoy y lo que está en marcha aparece aquí. Mira lo que viene en «Semana».'],
      semana: ['Nada próximo', 'Cuando pongas fecha a una tarea, la verás aquí en orden.'],
      hechas: ['Todavía no has terminado ninguna', 'Lo que termines queda guardado aquí.'],
    }[vista];
    const botones = filtro !== 'todo' ? '' : `<button class="btn prim" data-crear>${ico('mas')}Crear tarea</button>${vista === 'hoy' ? '<button class="btn sec" data-ver-semana>Ver la semana</button>' : ''}`;
    lista.innerHTML = `<div class="tarjeta">${vacio('hoy', textos[0], textos[1], botones)}</div>`;
    lista.querySelector('[data-crear]')?.addEventListener('click', () => abrirCrear(app, 'tarea'));
    lista.querySelector('[data-ver-semana]')?.addEventListener('click', () => { vista = 'semana'; repintar(); });
    return;
  }

  const bloque = (sec) => {
    const plegada = plegadas.has(sec.clave) && !foco;
    const idCuerpo = `tr-sec-${sec.clave}`;
    return `<section class="seccion tr-sec${plegada ? ' plegada' : ''}" data-sec="${sec.clave}">
      <div class="seccion-cab"><h2><button class="tr-plegar" type="button" data-plegar="${sec.clave}" aria-expanded="${!plegada}" aria-controls="${idCuerpo}">
        <span class="tr-chev" aria-hidden="true">${ico('abajo')}</span><span>${esc(sec.titulo)}</span>${sec.n ? `<span class="cuenta${sec.roja ? ' roja' : ''}">${esc(sec.n)}</span>` : ''}</button></h2>
        ${sec.calendario ? '<a class="enlace solo-movil" href="#calendario">Calendario</a>' : ''}</div>
      <div class="tr-cuerpo" id="${idCuerpo}" ${plegada ? 'hidden' : ''}>${sec.cargada ? cuerpoSeccion(sec) : ''}</div></section>`;
  };
  const cuerpoSeccion = (sec) => `<div class="pila grupo-cosas">${filasDe(sec.clave, sec.filas, espMap, hoy)}</div>
    ${hayMas(sec) ? `<div class="mas-paginas"><button class="btn sec" data-mas="${sec.clave}">${ico('abajo')}Ver más</button></div>` : ''}`;
  const visibles = secciones.filter((s) => s.visible);
  // Una sola columna de lectura (también en PC): primero lo de la columna principal, luego lo de estado.
  lista.innerHTML = `<div class="tr-col">${[...visibles.filter((s) => s.col === 1), ...visibles.filter((s) => s.col === 2)].map(bloque).join('')}</div>`;

  const porClave = new Map(secciones.map((s) => [s.clave, s]));
  lista.addEventListener('click', async (ev) => {
    const pl = ev.target.closest('[data-plegar]');
    if (pl) {
      const sec = porClave.get(pl.dataset.plegar);
      const el = pl.closest('.tr-sec');
      const cuerpo = el.querySelector('.tr-cuerpo');
      const abrir = pl.getAttribute('aria-expanded') !== 'true';
      if (abrir) plegadas.delete(sec.clave); else plegadas.add(sec.clave);
      pl.setAttribute('aria-expanded', String(abrir));
      el.classList.toggle('plegada', !abrir);
      cuerpo.hidden = !abrir;
      if (abrir && !sec.cargada) {
        cuerpo.innerHTML = cargando();
        try { await cargar(sec, sec.primera); cuerpo.innerHTML = cuerpoSeccion(sec); } catch (e) { cuerpo.innerHTML = ''; app.aviso(e, 'error'); }
      }
      return;
    }
    const mas = ev.target.closest('[data-mas]');
    if (mas) {
      mas.disabled = true;
      const sec = porClave.get(mas.dataset.mas);
      try {
        const nuevas = await cargar(sec, PAGINA);
        mas.closest('.tr-cuerpo').querySelector('.grupo-cosas').insertAdjacentHTML('beforeend', filasDe(sec.clave, nuevas, espMap, hoy));
        if (!hayMas(sec)) mas.parentElement.remove(); else mas.disabled = false;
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
        await repintar();
      } catch (e) { app.aviso(e, 'error'); comp.disabled = false; }
      return;
    }
    const ap = ev.target.closest('[data-aprobar]');
    if (!ap) return;
    const resolver = async (motivo) => {
      ap.disabled = true;
      try {
        await app.datos.resolverAprobacion(ap.dataset.aprobar, ap.dataset.decision, motivo);
        app.aviso(ap.dataset.decision === 'aprobada' ? 'Aprobada.' : 'Devuelta con tu comentario.');
        await app.cambio();
        await repintar();
      } catch (e) { app.aviso(e, 'error'); ap.disabled = false; }
    };
    if (ap.dataset.decision === 'devuelta') pedirMotivo(app, { titulo: 'Devolver la tarea', etiqueta: '¿Qué le falta?', nota: 'Se lo decimos a quien la hizo.', boton: 'Devolver', alEnviar: resolver });
    else resolver(null);
  });
}

/** Filtros en una hoja (no a la vista): Todo · Compartidas · Supervisas, espacio, mi papel, prioridad y fecha. Se aplican al tocar. */
function hojaFiltros(app, esps, repintar) {
  const selector = (clave, etiqueta, opciones, valor) => `<label class="campo"><span>${esc(etiqueta)}</span>
      <select data-f="${clave}">${opciones.map(([k, v]) => `<option value="${esc(k)}" ${k === valor ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
  const pintarHoja = () => app.hoja(`<div class="hoja-cab"><h2>Filtros</h2></div>
    <div class="form-hoja">
      <div class="campo" role="group" aria-labelledby="tr-l-ver"><span id="tr-l-ver">Qué tareas ver</span><div class="chips elegir">
        ${[['todo', 'Todas las mías'], ['compartidas', 'Compartidas'], ['supervisas', 'Las que supervisas']].map(([k, v]) => `<button type="button" class="chip-op${filtro === k ? ' sel' : ''}" aria-pressed="${filtro === k}" data-filtro="${k}">${v}</button>`).join('')}</div></div>
      ${esps.length > 1 ? selector('espacio', 'Espacio', [['', 'Todos los espacios'], ...esps.map((e) => [e.id, e.esPersonal ? 'Personal' : e.nombre])], espacioFiltro) : ''}
      <div class="dos-col">${selector('papel', 'Mi papel', [['', 'Cualquier papel'], ...['principal', 'secundario', 'colaborador'].map((k) => [k, `Soy ${PAPELES[k].toLowerCase()}`])], papelFiltro)}
      ${selector('prioridad', 'Prioridad', [['', 'Toda prioridad'], ...Object.entries(PRIORIDAD_TEXTO).map(([k, [v]]) => [k, v])], prioridadFiltro)}</div>
      ${selector('fecha', 'Fecha', Object.entries(FECHAS), fechaFiltro)}
    </div>
    <div class="hoja-pie"><button class="btn fantasma izq" type="button" data-quitar-filtros>Quitar filtros</button><button class="btn prim" type="button" data-cerrar-hoja>Listo</button></div>`, (h) => {
    h.querySelectorAll('[data-filtro]').forEach((b) => { b.onclick = () => { filtro = b.dataset.filtro; foco = null; repintar(); pintarHoja(); }; });
    h.querySelector('[data-quitar-filtros]').onclick = () => { filtro = 'todo'; espacioFiltro = papelFiltro = prioridadFiltro = fechaFiltro = ''; repintar(); app.cerrarHoja(); };
    h.querySelectorAll('[data-f]').forEach((s) => {
      s.onchange = () => {
        const v = s.value;
        if (s.dataset.f === 'espacio') espacioFiltro = v; else if (s.dataset.f === 'papel') papelFiltro = v;
        else if (s.dataset.f === 'prioridad') prioridadFiltro = v; else fechaFiltro = v;
        repintar();
      };
    });
  });
  pintarHoja();
}

/** Hoja con un campo de texto obligatorio (motivo). Solo para acciones importantes: devolver, cerrar antes del 100 %. */
export function pedirMotivo(app, { titulo, etiqueta, nota = '', boton = 'Enviar', peligro = false, alEnviar }) {
  app.hoja(`<div class="hoja-cab"><h2>${esc(titulo)}</h2></div><form class="form-hoja" novalidate>
    <label class="campo"><span>${esc(etiqueta)}</span><textarea name="motivo" rows="3" maxlength="2000" required autofocus></textarea></label>
    ${nota ? `<p class="nota">${esc(nota)}</p>` : ''}<p class="error" role="alert" hidden></p>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn ${peligro ? 'peligro' : 'prim'}" type="submit">${esc(boton)}</button></div></form>`, (h) => {
    const f = h.querySelector('form');
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const m = f.motivo.value.trim();
      const err = f.querySelector('.error');
      if (!m) { err.textContent = 'Escribe el motivo para poder seguir.'; err.hidden = false; f.motivo.focus(); return; }
      f.querySelector('[type=submit]').disabled = true;
      app.cerrarHoja();
      await alEnviar(m);
    };
  });
}

function filasDe(grupo, filas, espMap, hoy) {
  if (grupo !== 'aprobaciones') return filas.map((t) => filaBandeja(t, { espacios: espMap, hoy })).join('');
  return filas.map((t) => {
    const esp = espMap.get(t.espacioId);
    return `<div class="fila-aprobar cosa" data-ir="tarea/${esc(t.tareaId)}"><div class="titulo tr-titulo-ap">${esc(t.titulo)}</div>
      <div class="meta">${esp ? `<span class="punto">${esc(esp.esPersonal ? 'Personal' : esp.nombre)}</span>` : ''}<span class="estado e-aprob">${ico('sello')}Pide tu visto bueno</span></div>
      <div class="acciones"><button class="btn sec" data-aprobar="${esc(t.aprobacionId)}" data-decision="devuelta">Devolver</button>
        <button class="btn prim" data-aprobar="${esc(t.aprobacionId)}" data-decision="aprobada">${ico('check')}Aprobar</button></div></div>`;
  }).join('');
}
