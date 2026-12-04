// Notas (Fase 3): la lista (#notas) con fijadas arriba, buscador y etiquetas; una nota (#nota/<id>) para leer,
// editar, comentar y «Convertir en tarea». Crear, editar y comentar funcionan sin internet («Por enviar»).
import { ico, vacio, cargando, avatar } from '../componentes.mjs';
import { esc, mensajeError, CATEGORIAS_COLOR } from '../util.mjs';
import * as d3 from '../datos-fase3.mjs';
import { selectorF3, selectorEspacio, filtroEspacio, ponerFiltroEspacio, nombreEspacio, porEnviar, avisoGuardado, espacioParaCrear, cuandoCorto, chipsPersonas } from './listas.mjs';

// ───────────────────────────── Lógica pura (con pruebas) ─────────────────────────────

/** «compras, Casa ,#urgente» → ['compras', 'casa', 'urgente'] (sin repetir, como las guarda el servidor). */
export function leerEtiquetas(texto) {
  return [...new Set(String(texto ?? '').split(/[,;\n]+/).map((t) => t.trim().replace(/^#+/, '').toLowerCase()).filter(Boolean).map((t) => t.slice(0, 40)))].slice(0, 20);
}
/** Todas las etiquetas usadas en estas notas, las más usadas primero. */
export function etiquetasDe(lista) {
  const n = new Map();
  for (const x of lista ?? []) for (const t of x.etiquetas ?? []) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(([t]) => t);
}
/** Primer renglón del contenido, corto. */
export function extracto(contenido, max = 120) {
  const s = String(contenido ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}
/** ¿Puedo editar esta nota? (quien la escribió con rol responsable o más, o un coordinador o más). */
export const puedeEditarNota = (n, nivel, yo) => (n?.creadaPor === yo && nivel >= 30) || nivel >= 40;

// Palabras que sugieren la categoría (se compara sin tildes y por comienzo de palabra).
const PALABRAS_CAT = {
  trabajo: ['trabajo', 'oficina', 'informe', 'reunion', 'cliente', 'proyecto', 'empresa', 'jefe', 'entrega', 'presupuesto', 'contrato', 'junta directiva'],
  casa: ['casa', 'puerta', 'limpi', 'cocina', 'patio', 'repar', 'arregl', 'pintar', 'mueble', 'mudanza', 'nevera', 'bano', 'techo', 'jardin'],
  salud: ['medic', 'doctor', 'cita', 'pastilla', 'salud', 'hospital', 'clinica', 'farmacia', 'dieta', 'ejercicio', 'presion', 'analisis', 'vacuna', 'dentista'],
  compras: ['compra', 'super', 'colmado', 'mercado', 'tienda', 'comprar'],
  familia: ['familia', 'mama', 'papa', 'hijo', 'hija', 'abuel', 'cumpleano', 'esposa', 'esposo', 'boda', 'nino', 'nina', 'sobrin', 'herman'],
  comunidad: ['iglesia', 'comunidad', 'vecino', 'culto', 'ministerio', 'evento', 'voluntari', 'fiesta', 'actividad'],
  pagos: ['pago', 'pagar', 'factura', 'luz', 'prestamo', 'banco', 'cuota', 'deuda', 'tarjeta', 'alquiler', 'renta', 'impuesto', 'seguro'],
  estudio: ['estudi', 'clase', 'examen', 'universidad', 'escuela', 'colegio', 'curso', 'libro', 'tesis', 'leer', 'capitulo'],
};
const sinTildes = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Categoría sugerida por el título y el contenido (la que más palabras reconoce). null si nada encaja. */
export function categoriaSugerida(texto) {
  const t = ` ${sinTildes(texto).replace(/[^a-z0-9ñ ]+/g, ' ')} `;
  let mejor = null;
  let max = 0;
  for (const [cat, ps] of Object.entries(PALABRAS_CAT)) {
    const n = ps.filter((w) => t.includes(` ${w}`)).length;
    if (n > max) { max = n; mejor = cat; }
  }
  return mejor;
}
/** Lo que se guarda al crear con solo título y contenido: categoría sugerida si la persona no eligió otra. */
export function datosNuevaNota({ titulo, contenido = '', categoria, etiquetas = [], fijada = false }) {
  const d = {};
  if (String(contenido).trim()) d.contenido = String(contenido).trim();
  const cat = categoria === undefined ? categoriaSugerida(`${titulo} ${contenido}`) : categoria;
  if (cat) d.categoria = cat;
  if (etiquetas.length) d.etiquetas = leerEtiquetas(etiquetas.join(','));
  if (fijada) d.fijada = true;
  return d;
}

const NOMBRE_CAT = Object.fromEntries(CATEGORIAS_COLOR);

/**
 * Chips de categoría y etiquetas (nueva nota y editor). `v` = { categoria, etiquetas[], categoriaElegida }.
 * Si la persona no tocó la categoría, se va sugiriendo sola con `sugerir()`. `alCambiar` avisa de cada toque.
 */
function conectarChipsNota(raiz, v, { recientes = [], alCambiar = () => {} } = {}) {
  const cajaCat = raiz.querySelector('[data-cat-chips]');
  const cajaEtq = raiz.querySelector('[data-etq-chips]');
  const pintarCat = () => {
    if (!cajaCat) return;
    cajaCat.innerHTML = `<button type="button" class="chip-op${v.categoria ? '' : ' sel'}" data-c="" aria-pressed="${!v.categoria}">Ninguna</button>${CATEGORIAS_COLOR.map(([k, t]) => `<button type="button" class="chip-op con-color${v.categoria === k ? ' sel' : ''}" data-c="${k}" style="--cat:var(--c-${k})" aria-pressed="${v.categoria === k}">${esc(t)}${v.categoria === k && !v.categoriaElegida ? ' <small>(sugerida)</small>' : ''}</button>`).join('')}`;
    cajaCat.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { v.categoria = b.dataset.c || null; v.categoriaElegida = true; pintarCat(); alCambiar(); }; });
  };
  const pintarEtq = () => {
    if (!cajaEtq) return;
    const todas = [...new Set([...v.etiquetas, ...recientes])].slice(0, 14);
    cajaEtq.innerHTML = `${todas.map((t) => `<button type="button" class="chip-op${v.etiquetas.includes(t) ? ' sel' : ''}" data-e="${esc(t)}" aria-pressed="${v.etiquetas.includes(t)}">#${esc(t)}</button>`).join('')}
      <span class="nueva-etq"><button type="button" class="chip-op" data-nueva-etq>${ico('mas')}Nueva</button><input name="etq-nueva" maxlength="40" placeholder="Etiqueta" aria-label="Nueva etiqueta" hidden enterkeyhint="done"></span>`;
    cajaEtq.querySelectorAll('[data-e]').forEach((b) => { b.onclick = () => { const t = b.dataset.e; v.etiquetas = v.etiquetas.includes(t) ? v.etiquetas.filter((x) => x !== t) : [...v.etiquetas, t]; pintarEtq(); alCambiar(); }; });
    const nueva = cajaEtq.querySelector('[name="etq-nueva"]');
    const boton = cajaEtq.querySelector('[data-nueva-etq]');
    const poner = () => { const [t] = leerEtiquetas(nueva.value); if (t && !v.etiquetas.includes(t)) { v.etiquetas = [...v.etiquetas, t]; alCambiar(); } pintarEtq(); };
    boton.onclick = () => { boton.hidden = true; nueva.hidden = false; nueva.focus(); };
    nueva.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); poner(); } };
    nueva.onblur = () => { if (nueva.value.trim()) poner(); };
  };
  pintarCat();
  pintarEtq();
  return {
    sugerir: (texto) => { if (v.categoriaElegida) return; const c = categoriaSugerida(texto); if (c !== v.categoria) { v.categoria = c; pintarCat(); } },
    recientes: (xs) => { recientes = xs; pintarEtq(); },
  };
}
const atributosCat = (n) => (NOMBRE_CAT[n.categoria] ? `data-cat="${esc(n.categoria)}" style="--cat:var(--c-${esc(n.categoria)})"` : '');
const chipCat = (n) => (NOMBRE_CAT[n.categoria] ? `<span class="chip-cat">${esc(NOMBRE_CAT[n.categoria])}</span>` : '');

// ───────────────────────────── Pantalla ─────────────────────────────

const filtros = { buscar: '', etiqueta: null };
let borrador = null; // { id, valores } lo escrito en una nota y no guardado: un refresco en vivo no lo borra

export async function mostrar(cont, app, param) {
  if (param) return pintarNota(cont, app, param);
  return pintarNotas(cont, app);
}
export const pintar = mostrar;

async function pintarNotas(cont, app) {
  const espacio = filtroEspacio(app);
  const puedeCrear = app.espacios.some((e) => e.nivel >= 30);
  cont.innerHTML = `<header class="banda"><div class="cabeza"><div class="titulos"><h1>Notas</h1></div>${app.botonPerfil()}</div>
    ${selectorF3('notas')}</header>
    <div class="herramientas-f3">
      <form class="agregar buscar-f3" role="search" data-buscar><input type="search" name="q" value="${esc(filtros.buscar)}" placeholder="Buscar por título" aria-label="Buscar notas por título" autocomplete="off"></form>
      ${selectorEspacio(app, espacio)}
      ${puedeCrear ? `<button class="btn prim" type="button" data-nueva>${ico('mas')}Nueva nota</button>` : ''}</div>
    <div class="lugar-etiquetas"></div>
    <div class="lugar-notas">${cargando()}</div>`;
  cont.querySelector('[data-espacio]')?.addEventListener('change', (ev) => { ponerFiltroEspacio(ev.target.value); filtros.etiqueta = null; pintarNotas(cont, app); });
  cont.querySelector('[data-nueva]')?.addEventListener('click', () => abrirNuevaNota(app));
  const form = cont.querySelector('[data-buscar]');
  let espera = null;
  form.onsubmit = (ev) => { ev.preventDefault(); clearTimeout(espera); filtros.buscar = form.q.value.trim(); pintarResultados(cont, app); };
  form.q.oninput = () => { clearTimeout(espera); espera = setTimeout(() => { filtros.buscar = form.q.value.trim(); pintarResultados(cont, app); }, 300); };
  await pintarResultados(cont, app);
}

async function pintarResultados(cont, app) {
  const espacio = filtroEspacio(app);
  const puedeCrear = app.espacios.some((e) => e.nivel >= 30);
  // Las etiquetas salen de todas las notas del espacio (sin filtrar), para poder cambiar de etiqueta.
  const [todas, lista] = await Promise.all([
    d3.notas(espacio),
    filtros.buscar || filtros.etiqueta ? d3.notas(espacio, { buscar: filtros.buscar, etiqueta: filtros.etiqueta }) : null,
  ]);
  const notas = lista ?? todas;
  const etqs = etiquetasDe(todas);
  if (filtros.etiqueta && !etqs.includes(filtros.etiqueta)) filtros.etiqueta = null;
  cont.querySelector('.lugar-etiquetas').innerHTML = etqs.length ? `<div class="chips etiquetas-f3" role="group" aria-label="Filtrar por etiqueta">
      <button type="button" class="chip-op${filtros.etiqueta ? '' : ' sel'}" data-etq="" aria-pressed="${!filtros.etiqueta}">Todas</button>
      ${etqs.slice(0, 12).map((t) => `<button type="button" class="chip-op${filtros.etiqueta === t ? ' sel' : ''}" data-etq="${esc(t)}" aria-pressed="${filtros.etiqueta === t}">#${esc(t)}</button>`).join('')}</div>` : '';
  cont.querySelectorAll('[data-etq]').forEach((b) => { b.onclick = () => { filtros.etiqueta = b.dataset.etq || null; pintarResultados(cont, app); }; });

  const lugar = cont.querySelector('.lugar-notas');
  if (!notas.length) {
    const filtrando = filtros.buscar || filtros.etiqueta;
    lugar.innerHTML = filtrando
      ? vacio('nota', 'Ninguna nota coincide', filtros.buscar ? `No hay notas con «${filtros.buscar}» en el título.` : 'Prueba con otra etiqueta.', '<button class="btn sec" type="button" data-limpiar>Ver todas las notas</button>')
      : vacio('nota', 'Todavía no tienes notas', puedeCrear ? 'Apunta ideas, datos o acuerdos para no olvidarlos. Cuando algo haya que hacerlo, conviértelo en tarea.' : 'Cuando alguien de tu grupo escriba una nota, la verás aquí.',
        puedeCrear ? `<button class="btn prim" type="button" data-nueva>${ico('mas')}Escribir mi primera nota</button>` : '');
    lugar.querySelector('[data-limpiar]')?.addEventListener('click', () => { filtros.buscar = ''; filtros.etiqueta = null; const q = cont.querySelector('[name=q]'); if (q) q.value = ''; pintarResultados(cont, app); });
    lugar.querySelector('[data-nueva]')?.addEventListener('click', () => abrirNuevaNota(app));
    return;
  }
  const esps = app.espaciosPorId();
  const fila = (n) => {
    const e = esps.get(n.espacioId);
    // Cerrada como carpeta: color, título y cuándo; el texto se lee al abrirla (nunca el contenido afuera).
    const sub = [e && !e.esPersonal ? `<span>${esc(e.nombre)}</span>` : '', n.tareaId ? '<span>Ya es tarea</span>' : '', porEnviar(n)].filter(Boolean).join('');
    return `<div class="cosa nota-fila" ${atributosCat(n)} data-ir="nota/${esc(n.id)}" tabindex="0" role="link">
      <div class="cosa-arriba"><span class="pildora-cat" role="img" aria-label="${esc(NOMBRE_CAT[n.categoria] ?? 'Sin categoría')}"></span><span class="cosa-titulo">${esc(n.titulo)}</span><span class="cosa-cuenta">${esc(cuandoCorto(n.actualizadaEn))}</span></div>
      ${sub ? `<div class="cosa-sub">${sub}</div>` : ''}</div>`;
  };
  const fijadas = notas.filter((n) => n.fijada);
  const otras = notas.filter((n) => !n.fijada);
  const sec = (titulo, xs) => (xs.length ? `<div class="seccion compacta"><div class="seccion-cab"><h2>${titulo} <span class="cuenta">${xs.length}</span></h2></div><div class="pila">${xs.map(fila).join('')}</div></div>` : '');
  lugar.innerHTML = sec('Fijadas', fijadas) + sec(fijadas.length ? 'Las demás' : (filtros.buscar || filtros.etiqueta ? 'Resultados' : 'Notas'), otras);
}

/** Hoja «Nueva nota» (también desde el botón +): se escribe solo título y contenido; categoría y etiquetas son chips. */
export function abrirNuevaNota(app, tituloInicial = '') {
  let espacio = espacioParaCrear(app, 30);
  if (!espacio) { app.aviso('Para crear notas necesitas rol de responsable o mayor en algún espacio.', 'error'); return; }
  const v = { categoria: categoriaSugerida(tituloInicial), categoriaElegida: false, etiquetas: [], fijada: false };
  app.hoja(`<div class="hoja-cab"><h2>Nueva nota</h2>${selectorEspacio(app, espacio, { todos: false, minimo: 30, etiqueta: 'Espacio de la nota', atributo: 'data-en' })}</div>
    <form class="form-hoja" novalidate>
      <label class="campo"><span>Título</span><input name="titulo" maxlength="200" required autofocus enterkeyhint="done" value="${esc(tituloInicial)}" placeholder="De qué trata"></label>
      <label class="campo"><span>Detalle <small>(opcional)</small></span><textarea name="contenido" rows="4" maxlength="20000" placeholder="Escribe aquí"></textarea></label>
      <div class="campo"><span>Categoría</span><div class="chips elegir" data-cat-chips></div></div>
      <div class="campo"><span>Etiquetas</span><div class="chips elegir" data-etq-chips></div></div>
      <div class="chips elegir"><button type="button" class="chip-op" data-fijar aria-pressed="false">Fijar arriba</button></div>
      <p class="error" role="alert" hidden></p>
      <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit">${ico('check')}Guardar nota</button></div>
    </form>`, (h) => {
    const f = h.querySelector('form');
    const chips = conectarChipsNota(h, v);
    const recientes = () => d3.notas(espacio).then((ns) => chips.recientes(etiquetasDe(ns))).catch(() => {});
    recientes();
    h.querySelector('[data-en]')?.addEventListener('change', (ev) => { espacio = ev.target.value; recientes(); });
    const sugerir = () => chips.sugerir(`${f.titulo.value} ${f.contenido.value}`);
    f.titulo.addEventListener('input', sugerir);
    f.contenido.addEventListener('input', sugerir);
    const fijar = h.querySelector('[data-fijar]');
    fijar.onclick = () => { v.fijada = !v.fijada; fijar.classList.toggle('sel', v.fijada); fijar.setAttribute('aria-pressed', String(v.fijada)); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const err = f.querySelector('.error');
      err.hidden = true;
      if (!f.titulo.value.trim()) { err.textContent = 'Escribe el título de la nota.'; err.hidden = false; f.titulo.focus(); return; }
      const boton = f.querySelector('[type=submit]');
      boton.disabled = true;
      try {
        const id = await d3.crearNota({ espacioId: espacio, titulo: f.titulo.value, datos: datosNuevaNota({ titulo: f.titulo.value, contenido: f.contenido.value, categoria: v.categoria, etiquetas: v.etiquetas, fijada: v.fijada }) });
        app.cerrarHoja();
        avisoGuardado(app, 'Nota guardada.');
        app.ir(`nota/${id}`);
      } catch (e) { err.textContent = mensajeError(e); err.hidden = false; boton.disabled = false; }
    };
  });
}

// ───────────────────────────── Una nota ─────────────────────────────

async function pintarNota(cont, app, id) {
  const atras = `<a class="btn-icono" href="#notas" aria-label="Volver a las notas">${ico('atras')}</a>`;
  cont.innerHTML = `<div class="barra-sup">${atras}</div>${cargando()}`;
  const r = await d3.nota(id);
  if (!r?.nota) {
    if (borrador?.id === id) borrador = null;
    cont.innerHTML = `<div class="barra-sup">${atras}</div>${vacio('nota', 'Esta nota no está disponible', 'Puede que la hayan eliminado o que ya no tengas acceso a ella.', '<a class="btn sec" href="#notas">Ver las notas</a>')}`;
    return;
  }
  const { nota: n, comentarios } = r;
  const e = app.espaciosPorId().get(n.espacioId);
  const nivel = e?.nivel ?? 0;
  const yo = app.datos.miId();
  const editar = puedeEditarNota(n, nivel, yo);
  const comentar = nivel >= 20;
  const asignar = nivel >= 40 && e && !e.esPersonal;
  const v = borrador?.id === id ? borrador.valores : null;
  const val = (k, def) => (v && k in v ? v[k] : def);
  const ro = editar ? '' : ' readonly';

  cont.innerHTML = `<div class="banda solapa banda-fina"><div class="barra-sup">${atras}<span class="medio">${e ? esc(nombreEspacio(e)) : ''}</span>
      ${editar ? `<button class="btn-icono" type="button" data-opciones aria-label="Opciones de la nota">${ico('mas-opc')}</button>` : ''}</div></div>
    <form class="nota-editor tarjeta" data-editor novalidate>
      <label class="oculto-visual" for="titulo-nota">Título</label>
      <input id="titulo-nota" class="titulo-nota" name="titulo" maxlength="200" value="${esc(val('titulo', n.titulo))}"${ro} placeholder="Título">
      <div class="meta-nota" ${atributosCat(n)}>${chipCat(n)}<span>Escrita por ${esc(n.creadaPorNombre === 'Tú' ? 'ti' : n.creadaPorNombre ?? 'alguien')}</span><span>Actualizada ${esc(cuandoCorto(n.actualizadaEn))}</span>${porEnviar(n)}</div>
      <label class="oculto-visual" for="contenido-nota">Contenido</label>
      <textarea id="contenido-nota" class="contenido-nota" name="contenido" rows="8" maxlength="20000"${ro} placeholder="${editar ? 'Escribe aquí' : 'Sin contenido'}">${esc(val('contenido', n.contenido ?? ''))}</textarea>
      ${editar ? `<div class="datos-nota">
        <div class="campo"><span>Categoría</span><div class="chips elegir" data-cat-chips></div></div>
        <div class="campo"><span>Etiquetas</span><div class="chips elegir" data-etq-chips></div></div>
        ${asignar ? '<div class="campo"><span>Seguimiento a cargo de</span><div class="chips elegir" data-seguimiento><p class="nota-suave">Cargando integrantes…</p></div></div>' : ''}
        <label class="casilla"><input type="checkbox" name="fijada"${val('fijada', n.fijada) ? ' checked' : ''}> Fijar arriba</label></div>`
    : `<div class="meta-nota">${(n.etiquetas ?? []).map((t) => `<span class="etq-discreta">#${esc(t)}</span>`).join('')}${n.responsableNombre ? `<span>Seguimiento: <b>${esc(n.responsableNombre)}</b></span>` : ''}</div>`}
      ${!asignar && editar && n.responsableNombre ? `<p class="nota">Seguimiento a cargo de <b>${esc(n.responsableNombre)}</b>.</p>` : ''}
      <p class="error" role="alert" hidden></p>
      <div class="acciones-derecha">
        ${n.tareaId ? `<a class="btn sec" href="#tarea/${esc(n.tareaId)}">${ico('tarea')}Ver la tarea</a>` : nivel >= 30 ? `<button class="btn sec" type="button" data-a-tarea>${ico('tarea')}Convertir en tarea</button>` : ''}
        ${editar ? `<button class="btn prim" type="submit" data-guardar${v ? '' : ' disabled'}>${ico('check')}Guardar</button>` : ''}
      </div>
    </form>
    <section class="seccion" aria-labelledby="t-coment"><div class="seccion-cab"><h2 id="t-coment">Comentarios <span class="cuenta">${comentarios.length}</span></h2></div>
      ${comentarios.length ? `<div class="grupo-filas">${comentarios.map((c) => `<div class="comentario">${avatar(c.autor, c.autorNombre, true)}<div><b>${esc(c.autorNombre)}</b><span class="cuando">${esc(cuandoCorto(c.creadoEn))}</span>${porEnviar(c)}<p>${esc(c.texto)}</p></div></div>`).join('')}</div>` : '<p class="nota-suave">Todavía no hay comentarios.</p>'}
      ${comentar ? `<form class="agregar" data-comentar autocomplete="off"><input name="texto" maxlength="5000" placeholder="Escribe un comentario…" aria-label="Comentario"><button class="btn suave" type="submit">${ico('enviar')}<span class="solo-ancho">Enviar</span></button></form>` : ''}
    </section>`;

  const f = cont.querySelector('[data-editor]');
  const guardar = f.querySelector('[data-guardar]');
  const err = f.querySelector('.error');
  // Categoría, etiquetas y seguimiento son chips (estado en `ch`); el texto lo escribe la persona.
  const ch = { categoria: val('categoria', n.categoria ?? null), categoriaElegida: true, etiquetas: [...val('etiquetas', n.etiquetas ?? [])], responsable: val('responsable', n.responsable ?? null) };
  const valores = () => ({ titulo: f.titulo.value, contenido: f.contenido.value, etiquetas: [...ch.etiquetas], categoria: ch.categoria ?? '', fijada: f.fijada?.checked ?? false, ...(asignar ? { responsable: ch.responsable ?? '' } : {}) });
  if (editar) {
    const marcarCambio = () => { borrador = { id, valores: valores() }; guardar.disabled = false; };
    f.addEventListener('input', (ev) => { if (ev.target.name !== 'etq-nueva') marcarCambio(); });
    f.addEventListener('change', (ev) => { if (ev.target.name !== 'etq-nueva') marcarCambio(); });
    const chips = conectarChipsNota(f, ch, { alCambiar: marcarCambio });
    d3.notas(n.espacioId).then((ns) => chips.recientes(etiquetasDe(ns))).catch(() => {});
    const cajaSeg = f.querySelector('[data-seguimiento]');
    if (cajaSeg) {
      const pintarSeg = (gente) => {
        cajaSeg.innerHTML = chipsPersonas(gente, ch.responsable, yo);
        cajaSeg.querySelectorAll('[data-u]').forEach((b) => { b.onclick = () => { ch.responsable = ch.responsable === b.dataset.u ? null : b.dataset.u; pintarSeg(gente); marcarCambio(); }; });
      };
      app.datos.integrantes(n.espacioId).then((g) => pintarSeg(g.filter((x) => x.nivel >= 20))).catch(() => { cajaSeg.closest('.campo').hidden = true; });
    }
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      err.hidden = true;
      const x = valores();
      if (!x.titulo.trim()) { err.textContent = 'La nota necesita un título.'; err.hidden = false; return; }
      const cambios = { titulo: x.titulo.trim(), contenido: x.contenido.trim() || null, etiquetas: leerEtiquetas(x.etiquetas.join(',')), categoria: x.categoria || null, fijada: x.fijada };
      if ('responsable' in x) cambios.responsable = x.responsable || null;
      guardar.disabled = true;
      try {
        await d3.editarNota(n.id, n.version, cambios);
        borrador = null;
        avisoGuardado(app, 'Nota guardada.');
        await pintarNota(cont, app, id);
      } catch (e) {
        guardar.disabled = false;
        if (e.code === 'CONFLICTO') return; // la hoja para elegir sale sola (sincronizar.mjs)
        err.textContent = mensajeError(e); err.hidden = false;
      }
    };
  }
  f.querySelector('[data-a-tarea]')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const tareaId = await d3.notaATarea(n.id, {});
      await app.cambio();
      app.aviso('Listo: la nota ahora es una tarea.');
      app.ir(`tarea/${tareaId}`);
    } catch (e) { b.disabled = false; app.aviso(e.sinRed ? e.message : e, 'error'); }
  });
  cont.querySelector('[data-opciones]')?.addEventListener('click', () => opcionesNota(app, n, cont, id));
  const fc = cont.querySelector('[data-comentar]');
  if (fc) {
    fc.onsubmit = async (ev) => {
      ev.preventDefault();
      const texto = fc.texto.value.trim();
      if (!texto) return;
      fc.querySelector('button').disabled = true;
      try {
        await d3.comentarNota(n.id, texto);
        fc.texto.value = '';
        if (!app.datos.hayConexion()) app.aviso('Comentario guardado en el teléfono. Se enviará al volver el internet.');
        if (borrador?.id === id) borrador = { id, valores: valores() };
        await pintarNota(cont, app, id);
      } catch (e) { fc.querySelector('button').disabled = false; app.aviso(e, 'error'); }
    };
  }
}

function opcionesNota(app, n, cont, id) {
  app.hoja(`<div class="hoja-cab"><h2>${esc(n.titulo)}</h2></div>
    <div class="opciones"><button class="opcion" type="button" data-fijar><span class="ico ic-nota">${ico('nota')}</span><span><b>${n.fijada ? 'Quitar de arriba' : 'Fijar arriba'}</b><small>${n.fijada ? 'Vuelve a su lugar por fecha' : 'Siempre de primera en la lista'}</small></span></button>
      <button class="opcion" type="button" data-eliminar><span class="ico ic-elim">${ico('cerrar')}</span><span><b>Eliminar nota</b><small>Se quita para todos los del espacio</small></span></button></div>
    <p class="error" role="alert" hidden></p>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cerrar</button></div>`, (h) => {
    const err = h.querySelector('.error');
    h.querySelector('[data-fijar]').onclick = async () => {
      try { await d3.editarNota(n.id, n.version, { fijada: !n.fijada }); app.cerrarHoja(); avisoGuardado(app, n.fijada ? 'Nota suelta.' : 'Nota fijada arriba.'); await pintarNota(cont, app, id); } catch (e) { if (e.code === 'CONFLICTO') app.cerrarHoja(); else { err.textContent = mensajeError(e); err.hidden = false; } }
    };
    h.querySelector('[data-eliminar]').onclick = () => confirmarEliminar(app, n);
  });
}

function confirmarEliminar(app, n) {
  app.hoja(`<div class="hoja-cab"><h2>¿Eliminar «${esc(n.titulo)}»?</h2></div>
    <p class="nota">La nota y sus comentarios dejan de verse para todos. ${n.tareaId ? 'La tarea que salió de ella se queda.' : ''}</p>
    <p class="error" role="alert" hidden></p>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn peligro" type="button" data-si>${ico('cerrar')}Eliminar</button></div>`, (h) => {
    h.querySelector('[data-si]').onclick = async () => {
      try { await d3.eliminarNota(n.id, n.version); borrador = null; app.cerrarHoja(); app.aviso('Nota eliminada.'); app.ir('notas'); } catch (e) { const err = h.querySelector('.error'); err.textContent = mensajeError(e); err.hidden = false; }
    };
  });
}
