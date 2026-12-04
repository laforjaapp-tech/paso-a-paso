// Botón «+»: hoja para crear Tarea (con responsables), Producto (elige o crea la lista), Nota o Recordatorio.
// «Nueva tarea» se llena CASI SOLA (regla del dueño): solo se escriben el título y el detalle; todo lo demás
// son chips de un toque con valores por defecto inteligentes. La categoría, la duración y los pasos los sugiere
// el motor (js/estratega: analista y guía) mientras se escribe el título. Enter guarda.
// Las piezas de chips (fecha, hora, prioridad, categoría, duración) también las usa «Editar» del detalle.
import { ico, barritas } from '../componentes.mjs';
import { esc, CATEGORIAS_COLOR, PRIORIDAD_TEXTO, fechaLocalISO, sumarDias, mensajeError, colorDeTarea, minutosTexto, MESES_CORTOS, DIAS_CORTOS, desdeISO } from '../util.mjs';
import { estimarDuracion, categoriaDe } from '../estratega/analista.mjs';
import { generarPasos } from '../estratega/guia.mjs';
import { abrirNuevaLista } from './listas.mjs';
import { abrirNuevaNota } from './notas.mjs';
import { abrirNuevoRecordatorio } from './recordatorios.mjs';

const CLAVE_ESPACIO = 'paso-a-paso-ultimo-espacio';
let espacioElegido = null;
const nombreEsp = (e) => (e.esPersonal ? 'Personal' : e.nombre);
const espaciosParaCrear = (app) => app.espacios.filter((e) => e.nivel >= 30);
const leerUltimo = () => { try { return localStorage.getItem(CLAVE_ESPACIO); } catch { return null; } };
const guardarUltimo = (id) => { try { localStorage.setItem(CLAVE_ESPACIO, id); } catch { /* sin guardar */ } };

/** Espacio por defecto: el de la pantalla abierta (#grupo/<id>), si no el último usado, si no el primero. */
export function espacioPorDefecto(esps, { hash = globalThis.location?.hash ?? '', ultimo = null, actual = null } = {}) {
  const deRuta = /^#grupo\/(.+)$/.exec(hash)?.[1];
  for (const id of [deRuta, actual, ultimo]) if (id && esps.some((e) => e.id === id)) return id;
  return esps[0]?.id ?? null;
}

const selectorEspacio = (app) => {
  const esps = espaciosParaCrear(app);
  espacioElegido = espacioPorDefecto(esps, { ultimo: leerUltimo(), actual: espacioElegido });
  if (esps.length <= 1) return '';
  return `<label class="chip selector"><span class="punto">En:</span><select data-en aria-label="Espacio donde se crea">${esps.map((e) => `<option value="${esc(e.id)}" ${e.id === espacioElegido ? 'selected' : ''}>${esc(nombreEsp(e))}</option>`).join('')}</select>${ico('abajo')}</label>`;
};

// ───────────── Opciones de un toque ─────────────
/** Fecha de cada atajo. «Esta semana» = el domingo (o hoy si ya es domingo). */
export function fechaDeAtajo(clave, hoy = new Date()) {
  if (clave === 'hoy') return fechaLocalISO(hoy);
  if (clave === 'manana') return fechaLocalISO(sumarDias(hoy, 1));
  if (clave === 'semana') return fechaLocalISO(sumarDias(hoy, (7 - hoy.getDay()) % 7));
  return '';
}
const ATAJOS_FECHA = [['hoy', 'Hoy'], ['manana', 'Mañana'], ['semana', 'Esta semana'], ['', 'Sin fecha']];
export const HORAS = [['09:00', 'Mañana 9:00'], ['12:00', 'Mediodía'], ['15:00', 'Tarde 3:00'], ['19:00', 'Noche 7:00'], ['', 'Sin hora']];
export const DURACIONES = [[15, '15 min'], [30, '30 min'], [60, '1 h'], [120, '2 h']];
export const PRIORIDADES = ['baja', 'normal', 'alta', 'urgente'];
/** Avisos (minutos antes de la fecha y hora; sin hora se toma las 9:00). */
export const AVISOS = [['', 'Sin aviso', null], ['15m', '15 min antes', 15], ['1h', '1 h antes', 60], ['1d', 'El día antes', 24 * 60]];

export const duracionCercana = (min) => DURACIONES.reduce((a, [m]) => (Math.abs(m - min) < Math.abs(a - min) ? m : a), DURACIONES[0][0]);
const fechaCorta = (iso) => { const d = desdeISO(iso); return `${DIAS_CORTOS[d.getDay()]} ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`; };

/** Lo que sugiere el motor para un título (y detalle): categoría con color, duración en chip y pasos de la guía. */
export function sugerir(titulo = '', descripcion = '') {
  const t = { titulo: String(titulo), descripcion: String(descripcion) };
  if (!t.titulo.trim()) return { categoria: '', duracion: null, pasos: [] };
  const deMotor = categoriaDe(t);
  const [clave] = colorDeTarea(t);
  // Si el motor no la reconoce, se queda «Automática» (salvo salud y familia, que se reconocen por palabras).
  const categoria = deMotor === 'generica' && !['salud', 'familia'].includes(clave) ? '' : clave;
  const duracion = duracionCercana(estimarDuracion(t).minutos);
  const pasos = deMotor === 'generica' ? [] : generarPasos(t).pasos.map((p) => p.texto);
  return { categoria, duracion, pasos };
}

/** Fecha y hora del aviso: `fecha` AAAA-MM-DD, `hora` HH:MM. null si no aplica. */
export function momentoAviso(fecha, hora, clave) {
  const a = AVISOS.find(([k]) => k === clave);
  if (!fecha || !a || a[2] == null) return null;
  const [y, m, d] = fecha.split('-').map(Number);
  const [h, mi] = String(hora || '09:00').split(':').map(Number);
  const x = new Date(y, m - 1, d, h, mi - a[2]);
  const dos = (n) => String(n).padStart(2, '0');
  return { fecha: fechaLocalISO(x), hora: `${dos(x.getHours())}:${dos(x.getMinutes())}`, cuando: x };
}

// ───────────── Piezas de chips (también para «Editar») ─────────────
const boton = (grupo, v, texto, sel, extra = '') => `<button type="button" class="chip-op${sel ? ' sel' : ''}" data-v="${esc(v)}" aria-pressed="${sel}"${extra ? ` ${extra}` : ''}>${texto}</button>`;
const grupo = (nombre, etiqueta, botones, { multi = false, nota = '' } = {}) => `<div class="campo cr-grupo" role="group" aria-labelledby="cr-l-${nombre}">
    <span id="cr-l-${nombre}">${etiqueta}</span><div class="chips elegir" data-grupo="${nombre}"${multi ? ' data-multi' : ''}>${botones}</div>${nota}</div>`;

/** Chips de fecha: Hoy · Mañana · Esta semana · Sin fecha · Elegir… (abre el calendario del teléfono). */
export function chipsFecha(fecha = '', hoy = new Date()) {
  const atajo = ATAJOS_FECHA.find(([k]) => fechaDeAtajo(k, hoy) === fecha)?.[0];
  const elegida = atajo === undefined && fecha;
  return grupo('fecha', '¿Para cuándo?', ATAJOS_FECHA.map(([k, t]) => boton('fecha', k, t, atajo === k)).join('')
    + boton('fecha', 'elegir', `${ico('cal')}<span class="cr-elegida">${elegida ? esc(fechaCorta(fecha)) : 'Elegir…'}</span>`, Boolean(elegida))
    + `<input type="date" class="cr-fecha-otra" tabindex="-1" aria-label="Elegir otra fecha" value="${esc(elegida ? fecha : '')}">`);
}
export const chipsHora = (hora = '', conFecha = true) => grupo('hora', 'Hora', HORAS.map(([v, t]) => boton('hora', v, t, v === hora, !conFecha && v ? 'disabled' : '')).join(''),
  { nota: '<p class="nota cr-sin-fecha"' + (conFecha ? ' hidden' : '') + '>La hora se activa al elegir una fecha.</p>' });
export const chipsPrioridad = (p = 'normal') => grupo('prioridad', 'Prioridad', PRIORIDADES.map((k) => boton('prioridad', k, `<span class="prio ${PRIORIDAD_TEXTO[k][1]}" aria-hidden="true">${barritas}</span>${PRIORIDAD_TEXTO[k][0]}`, k === p)).join(''));
export const chipsCategoria = (c = '', etiqueta = 'Categoría <small>(sugerida, cámbiala de un toque)</small>') => grupo('categoria', etiqueta,
  boton('categoria', '', 'Automática', !c) + CATEGORIAS_COLOR.map(([k, v]) => boton('categoria', k, v, k === c, `style="--cat:var(--c-${k})"`).replace('class="chip-op', 'class="chip-op con-color')).join(''));
export function chipsDuracion(min = null) {
  const extra = min && !DURACIONES.some(([m]) => m === min) ? [[min, minutosTexto(min)]] : [];
  return grupo('duracion', 'Duración <small>(estimada)</small>', [...DURACIONES, ...extra].sort((a, b) => a[0] - b[0]).map(([m, t]) => boton('duracion', m, t, m === min)).join(''));
}

/**
 * Enlaza los grupos de chips de `raiz` con `estado` (un objeto con las mismas claves).
 * Un toque elige; en grupos `data-multi` se marcan varios. `alCambiar(nombre)` avisa qué cambió.
 */
export function enlazarChips(raiz, estado, alCambiar = () => {}) {
  const marcar = (g, v) => g.querySelectorAll('[data-v]').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('sel', on); b.setAttribute('aria-pressed', String(on)); });
  raiz.querySelectorAll('[data-grupo]').forEach((g) => {
    const nombre = g.dataset.grupo;
    const otra = g.querySelector('.cr-fecha-otra');
    if (otra) {
      otra.addEventListener('change', () => {
        if (!otra.value) return;
        estado.fecha = otra.value;
        marcar(g, 'elegir');
        g.querySelector('.cr-elegida').textContent = fechaCorta(otra.value);
        alCambiar('fecha');
      });
    }
    g.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-v]');
      if (!b || b.disabled) return;
      const v = b.dataset.v;
      if (g.hasAttribute('data-multi')) {
        const on = b.classList.toggle('sel');
        b.setAttribute('aria-pressed', String(on));
        estado[nombre] = [...g.querySelectorAll('.chip-op.sel')].map((x) => x.dataset.v);
      } else if (nombre === 'fecha' && v === 'elegir') {
        try { otra.showPicker(); } catch { otra.classList.add('visible'); otra.focus(); }
        return;
      } else {
        marcar(g, v);
        estado[nombre] = nombre === 'fecha' ? fechaDeAtajo(v) : nombre === 'duracion' ? Number(v) : v;
        if (nombre === 'fecha') { g.querySelector('.cr-elegida').textContent = 'Elegir…'; otra.value = ''; }
      }
      alCambiar(nombre, true);
    });
  });
  return { marcar: (nombre, v) => { const g = raiz.querySelector(`[data-grupo="${nombre}"]`); if (g) marcar(g, String(v)); } };
}

/** Hora y aviso dependen de la fecha: sin fecha, se apagan. */
export function ajustarAFecha(raiz, estado) {
  const conFecha = Boolean(estado.fecha);
  raiz.querySelectorAll('[data-grupo="hora"] [data-v], [data-grupo="aviso"] [data-v]').forEach((b) => { if (b.dataset.v) b.disabled = !conFecha; });
  raiz.querySelectorAll('.cr-sin-fecha').forEach((p) => { p.hidden = conFecha; });
  if (!conFecha) {
    for (const n of ['hora', 'aviso']) {
      if (!(n in estado)) continue;
      estado[n] = '';
      raiz.querySelector(`[data-grupo="${n}"] [data-v=""]`)?.click();
    }
  }
}

// ───────────── Hoja del + ─────────────
export function abrir(app, tipo = null, textoInicial = '') {
  if (tipo === 'tarea') return formTarea(app, textoInicial);
  app.hoja(`<div class="hoja-cab"><h2>Crear</h2>${selectorEspacio(app)}</div>
    <div class="captura"><input type="text" name="rapido" placeholder="Escribe aquí… luego elige qué es" aria-label="Texto rápido" autofocus maxlength="200"></div>
    <div class="opciones">
      <button class="opcion" data-tipo="tarea"><span class="ico ic-tarea">${ico('tarea')}</span><span><b>Tarea</b><small>Algo que alguien debe hacer</small></span><span class="chev" aria-hidden="true">${ico('chev')}</span></button>
      ${[['producto', 'Producto', 'bolsa', 'ic-prod', 'Para una lista de compras'], ['nota', 'Nota', 'nota', 'ic-nota', 'Apuntar algo para no olvidarlo'], ['recordatorio', 'Recordatorio', 'campana', 'ic-rec', 'Que te avise el día y la hora']]
        .map(([k, n, i, c, sub]) => `<button class="opcion" data-tipo="${k}"><span class="ico ${c}">${ico(i)}</span><span><b>${n}</b><small>${sub}</small></span><span class="chev" aria-hidden="true">${ico('chev')}</span></button>`).join('')}
    </div>
    <div class="hoja-pie"><button class="btn sec" data-cerrar-hoja>Cancelar</button></div>`, (h) => {
    h.querySelector('[data-en]')?.addEventListener('change', (ev) => { espacioElegido = ev.target.value; });
    const rapido = h.querySelector('[name=rapido]');
    rapido.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && rapido.value.trim()) formTarea(app, rapido.value); });
    const abrirTipo = { tarea: formTarea, producto: abrirNuevaLista, nota: abrirNuevaNota, recordatorio: abrirNuevoRecordatorio };
    h.querySelectorAll('[data-tipo]').forEach((b) => { b.onclick = () => abrirTipo[b.dataset.tipo](app, rapido.value.trim()); });
  });
}

/** Estado inicial del formulario: todo con valores seguros (solo falta escribir el título). */
export function estadoInicial({ texto = '', espacioId = null, yo = null } = {}) {
  const s = sugerir(texto);
  return { fecha: '', hora: '', prioridad: 'normal', categoria: s.categoria, duracion: s.duracion, aviso: '', espacio: espacioId, responsables: yo ? [yo] : [], pasos: false, sugeridos: s.pasos };
}

/** Lo que se manda a crearTarea a partir del estado (sin pantalla: se prueba solo). */
export function datosParaGuardar(estado, { titulo, descripcion = '', esPersonal = false }) {
  return {
    espacioId: estado.espacio, titulo: String(titulo).trim(), esPersonal,
    responsables: esPersonal ? [] : estado.responsables,
    datos: {
      fechaLimite: estado.fecha || undefined, hora: estado.fecha && estado.hora ? `${estado.hora}:00` : undefined,
      prioridad: estado.prioridad, categoria: estado.categoria || undefined, descripcion: String(descripcion).trim() || undefined,
      duracionEstimadaMin: estado.duracion > 0 ? estado.duracion : undefined,
    },
  };
}

/** HTML del formulario (sin pantalla: se prueba solo). */
export function htmlFormTarea({ texto = '', espacios = [], estado = estadoInicial({ texto }), hoy = new Date() } = {}) {
  const esp = espacios.length > 1
    ? grupo('espacio', '¿En qué espacio?', espacios.map((e) => boton('espacio', e.id, esc(nombreEsp(e)), e.id === estado.espacio)).join(''))
    : '';
  return `<div class="hoja-cab"><h2>Nueva tarea</h2>${espacios.length === 1 ? `<span class="punto${espacios[0].esPersonal ? ' p-personal' : ''} cr-un-espacio">${esc(nombreEsp(espacios[0]))}</span>` : ''}
      <button class="btn-icono cr-cerrar" type="button" data-cerrar-hoja aria-label="Cancelar">${ico('cerrar')}</button></div>
    <form class="form-hoja cr" novalidate>
      <div class="cr-textos">
        <label class="campo"><span class="oculto-visual">¿Qué hay que hacer?</span><input name="titulo" value="${esc(texto)}" maxlength="200" required autofocus placeholder="Ponle un nombre" autocomplete="off" enterkeyhint="done"></label>
        <label class="campo"><span class="oculto-visual">Detalle (opcional)</span><textarea name="descripcion" rows="2" maxlength="10000" placeholder="Detalle (opcional)"></textarea></label>
      </div>
      ${chipsFecha(estado.fecha, hoy)}
      ${esp}
      <p class="cr-sugerido" aria-live="polite"></p>
      <p class="nota-info">${ico('lista-pasos')}<span>Al crearla se abre, y ahí vas agregando una por una lo que lleva.</span></p>
      <div class="cr-opciones" id="cr-opciones" hidden>
        ${chipsHora(estado.hora, Boolean(estado.fecha))}
        ${chipsPrioridad(estado.prioridad)}
        ${chipsCategoria(estado.categoria)}
        ${chipsDuracion(estado.duracion)}
        <div class="lugar-responsables"></div>
        ${grupo('aviso', 'Recordatorio', AVISOS.map(([k, t]) => boton('aviso', k, t, k === estado.aviso, !estado.fecha && k ? 'disabled' : '')).join(''), { nota: `<p class="nota cr-sin-fecha"${estado.fecha ? ' hidden' : ''}>Elige una fecha para poder avisarte.</p>` })}
        <div class="lugar-pasos"></div>
      </div>
      <p class="error" role="alert" hidden></p>
      <div class="hoja-pie"><button type="button" class="btn fantasma cr-mas izq" data-mas-opciones aria-expanded="false" aria-controls="cr-opciones">Más opciones<span class="cr-chev" aria-hidden="true">${ico('abajo')}</span></button>
        <button class="btn prim" type="submit">Crear y abrir</button></div>
    </form>`;
}

async function formTarea(app, texto = '') {
  const esps = espaciosParaCrear(app);
  espacioElegido = espacioPorDefecto(esps, { ultimo: leerUltimo(), actual: espacioElegido });
  const yo = app.datos.miId();
  const estado = estadoInicial({ texto, espacioId: espacioElegido, yo });
  const tocado = new Set(); // lo que la persona eligió a mano ya no lo cambia la sugerencia
  app.hoja(htmlFormTarea({ texto, espacios: esps, estado }), (h) => {
    const f = h.querySelector('form');
    const linea = h.querySelector('.cr-sugerido');
    const chips = enlazarChips(h, estado, (nombre, aMano) => {
      if (aMano) tocado.add(nombre);
      if (nombre === 'fecha') ajustarAFecha(h, estado);
      if (nombre === 'espacio') { espacioElegido = estado.espacio; estado.responsables = yo ? [yo] : []; pintarResp(); }
      pintarLinea();
    });
    const pintarLinea = () => {
      const cat = CATEGORIAS_COLOR.find(([k]) => k === estado.categoria);
      linea.innerHTML = f.titulo.value.trim() && (cat || estado.duracion)
        ? `${ico('idea')}<span>Sugerido:</span>${cat ? `<span class="chip-cat" style="--cat:var(--c-${cat[0]})">${esc(cat[1])}</span>` : ''}${estado.duracion ? `<span>${esc(minutosTexto(estado.duracion))}</span>` : ''}${estado.sugeridos.length ? `<span>${estado.sugeridos.length} pasos</span>` : ''}`
        : '';
    };
    // Mientras se escribe el título, el motor sugiere categoría, duración y pasos.
    let espera = null;
    const actualizarSugerencia = () => {
      const s = sugerir(f.titulo.value, f.descripcion.value);
      if (!tocado.has('categoria')) { estado.categoria = s.categoria; chips.marcar('categoria', s.categoria); }
      if (!tocado.has('duracion') && s.duracion) { estado.duracion = s.duracion; chips.marcar('duracion', s.duracion); }
      estado.sugeridos = s.pasos;
      pintarPasos();
      pintarLinea();
    };
    const alEscribir = () => { clearTimeout(espera); espera = setTimeout(actualizarSugerencia, 200); };
    f.titulo.addEventListener('input', alEscribir);
    f.descripcion.addEventListener('input', alEscribir);
    // Ctrl+Enter guarda desde el detalle (Enter en el título ya guarda)
    f.descripcion.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) f.requestSubmit(); });

    const botonMas = h.querySelector('[data-mas-opciones]');
    const opciones = h.querySelector('.cr-opciones');
    botonMas.onclick = () => {
      const abrirlas = opciones.hidden;
      opciones.hidden = !abrirlas;
      botonMas.setAttribute('aria-expanded', String(abrirlas));
      botonMas.classList.toggle('abierto', abrirlas);
      if (abrirlas) pintarResp();
    };

    // Pasos sugeridos por la guía del motor: un chip «Agregar estos pasos»
    const lugarPasos = h.querySelector('.lugar-pasos');
    const pintarPasos = () => {
      if (!estado.sugeridos.length) { lugarPasos.innerHTML = ''; estado.pasos = false; return; }
      lugarPasos.innerHTML = `<div class="campo" role="group" aria-labelledby="cr-l-pasos"><span id="cr-l-pasos">Pasos sugeridos</span>
        <ol class="cr-pasos">${estado.sugeridos.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>
        <div class="chips elegir"><button type="button" class="chip-op${estado.pasos ? ' sel' : ''}" data-agregar-pasos aria-pressed="${estado.pasos}">${ico('lista-pasos')}Agregar estos pasos</button></div></div>`;
      lugarPasos.querySelector('[data-agregar-pasos]').onclick = (ev) => {
        estado.pasos = !estado.pasos;
        ev.currentTarget.classList.toggle('sel', estado.pasos);
        ev.currentTarget.setAttribute('aria-pressed', String(estado.pasos));
      };
    };
    pintarPasos();
    pintarLinea();

    // Responsables: «Yo» + las personas del espacio (las más usadas primero)
    const lugarResp = h.querySelector('.lugar-responsables');
    let respDe = null;
    const pintarResp = async () => {
      const esp = app.espacios.find((e) => e.id === estado.espacio);
      if (opciones.hidden || respDe === estado.espacio) return;
      respDe = estado.espacio;
      if (!esp || esp.esPersonal) { lugarResp.innerHTML = ''; return; }
      lugarResp.innerHTML = '<p class="nota-suave">Cargando integrantes…</p>';
      try {
        const usos = new Map();
        for (const t of app._motor?.tareas ?? []) if (t.espacioId === esp.id) for (const u of t.responsables ?? []) usos.set(u, (usos.get(u) ?? 0) + 1);
        const gente = (await app.datos.integrantes(esp.id)).filter((g) => g.nivel >= 20 && g.usuarioId !== yo)
          .sort((a, b) => (usos.get(b.usuarioId) ?? 0) - (usos.get(a.usuarioId) ?? 0));
        lugarResp.innerHTML = grupo('responsables', 'Responsables <small>(el primero es el principal)</small>',
          [boton('responsables', yo, 'Yo', estado.responsables.includes(yo)), ...gente.map((g) => boton('responsables', g.usuarioId, esc(g.nombre), estado.responsables.includes(g.usuarioId)))].join(''), { multi: true });
        enlazarChips(lugarResp, estado, () => {});
      } catch (e) { lugarResp.innerHTML = `<p class="nota-suave">${esc(mensajeError(e))}</p>`; respDe = null; }
    };

    let crearRecordatorio = null;
    import('../datos-fase3.mjs').then((m) => { if (typeof m.crearRecordatorio === 'function') crearRecordatorio = m.crearRecordatorio; }).catch(() => {});

    f.onsubmit = async (ev) => {
      ev.preventDefault();
      clearTimeout(espera);
      if (!tocado.has('categoria') || !tocado.has('duracion')) actualizarSugerencia();
      const error = f.querySelector('.error');
      const fallo = (texto, campo) => { error.textContent = texto; error.hidden = false; campo?.focus(); };
      error.hidden = true;
      if (!f.titulo.value.trim()) return fallo('Escribe qué hay que hacer.', f.titulo);
      if (!estado.espacio) return fallo('No tienes un espacio donde crear tareas.');
      const momento = momentoAviso(estado.fecha, estado.hora, estado.aviso);
      if (momento && momento.cuando < new Date()) return fallo('Ese aviso quedaría en el pasado. Elige otro o «Sin aviso».');
      const enviar = f.querySelector('[type=submit]');
      enviar.disabled = true;
      const esp = app.espacios.find((e) => e.id === estado.espacio);
      let id;
      try {
        id = await app.datos.crearTarea(datosParaGuardar(estado, { titulo: f.titulo.value, descripcion: f.descripcion.value, esPersonal: Boolean(esp?.esPersonal) }));
      } catch (e) { fallo(mensajeError(e)); enviar.disabled = false; return; }
      guardarUltimo(estado.espacio);
      const faltas = [];
      if (estado.pasos) {
        for (const p of estado.sugeridos) { try { await app.datos.agregarPaso(id, p); } catch { faltas.push('pasos'); break; } }
      }
      if (momento) {
        try {
          if (!crearRecordatorio) throw new Error('sin recordatorios');
          await crearRecordatorio({ espacioId: estado.espacio, titulo: f.titulo.value, datos: { fecha: momento.fecha, hora: momento.hora, tareaId: id } });
        } catch { faltas.push('el recordatorio'); }
      }
      app.cerrarHoja();
      app.aviso(faltas.length ? `Tarea creada, pero no se pudo guardar ${faltas.join(' ni ')}.` : momento ? 'Tarea creada. Te avisaremos a tiempo.' : 'Tarea creada. Agrega lo que lleva, uno por uno.', faltas.length ? 'error' : 'ok');
      await app.cambio();
      // «Crear y abrir»: se abre por dentro con el campo «Escribe y pulsa Enter» listo.
      app._abrirParaAgregar = id;
      app.ir(`tarea/${id}`);
    };
  });
}
