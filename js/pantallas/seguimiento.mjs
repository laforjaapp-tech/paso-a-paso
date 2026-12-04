// Seguimiento (#seguimiento) — «Pendientes de días anteriores»: lo que se quedó sin hacer y pasó al día siguiente.
// Agrupado por día («De ayer, jueves 3», «Del martes 1»), cada fila con el color de su categoría, cuántos días lleva
// pasando (resaltado desde 3), si se movió o no y por qué, y decisiones de UN TOQUE:
// Hacer hoy · Mañana · Esta semana · Delegar · Ya la hice · Cancelar (con confirmación).
// Sin conexión: se muestra lo último guardado y no se mueve nada.
import { ico, colorCat, vacio, cargando } from '../componentes.mjs';
import { esc } from '../util.mjs';
import * as arrastre from '../datos-arrastre.mjs';
import { hojaAsignar } from './detalle.mjs';

const ICONO = { hoy: 'play', manana: 'flecha', semana: 'cal', delegada: 'gente', hecha: 'check', cancelada: 'cerrar', sigue: 'reloj' };

/** Una fila del seguimiento (sin pantalla: se prueba sola). */
export function filaSeguimiento(f, { ahora = new Date(), sinConexion = false } = {}) {
  const { attr, chip } = colorCat({ categoria: f.categoria, titulo: f.titulo });
  const v = arrastre.textoVeces(f.veces);
  const m = arrastre.textoMovida(f, ahora);
  const botones = arrastre.accionesDe(f).map((a) => `<button class="chip-op sg-op${a === 'cancelada' ? ' sg-peligro' : ''}${a === 'hecha' ? ' sg-hecha' : ''}" type="button"
      data-accion-sg="${a}" data-id="${esc(f.id)}" ${sinConexion ? 'disabled' : ''}>${ico(ICONO[a])}${esc(arrastre.ETIQUETA[a])}</button>`).join('');
  return `<article class="sg-fila" ${attr} data-fila="${esc(f.id)}">
    <a class="sg-titulo" href="#tarea/${esc(f.tareaId)}">${esc(f.titulo)}</a>
    <div class="meta">${chip}${f.esPersonal ? '' : `<span class="punto">${esc(f.espacioNombre ?? '')}</span>`}
      <span class="sg-veces${v.resaltar ? ' fuerte' : ''}">${ico('reloj')}${esc(v.texto)}</span></div>
    <p class="sg-movida${m.movida ? ' si' : ' no'}">${ico(m.movida ? 'flecha' : 'candado')}<span>${esc(m.texto)}</span></p>
    <div class="sg-acciones" role="group" aria-label="Qué hacer con «${esc(f.titulo)}»">${botones}</div>
  </article>`;
}

export async function mostrar(cont, app) {
  const ahora = new Date();
  cont.innerHTML = `<div class="sg">
    <header class="cabeza sg-cabeza"><div class="titulos"><h1>Seguimiento</h1>
      <p class="sg-sub">Pendientes de días anteriores. Decide con un toque qué hacer con cada uno.</p></div>${app.botonPerfil()}</header>
    <div class="sg-cuerpo">${cargando()}</div></div>`;
  const cuerpo = cont.querySelector('.sg-cuerpo');
  const { filas, sinConexion } = await arrastre.pendientes({ ahora });

  if (!filas.length) {
    cuerpo.innerHTML = `${sinConexion ? avisoSinRed() : ''}${vacio('check', 'Nada pendiente de días anteriores',
      'Cuando una tarea se quede sin hacer, pasará aquí al día siguiente para que decidas qué hacer con ella.',
      '<a class="btn sec" href="#tareas">Ver mis tareas</a>')}`;
    return;
  }

  const grupos = arrastre.agrupar(filas, ahora);
  cuerpo.innerHTML = `${sinConexion ? avisoSinRed() : ''}${grupos.map((g) => `<section class="seccion sg-dia">
      <div class="seccion-cab"><h2>${esc(g.titulo)} <span class="cuenta">${g.filas.length}</span></h2></div>
      <div class="grupo-filas">${g.filas.map((f) => filaSeguimiento(f, { ahora, sinConexion })).join('')}</div></section>`).join('')}`;

  const porId = new Map(filas.map((f) => [f.id, f]));
  const repintar = async () => { await app.cambio(); await mostrar(cont, app); };
  const hacer = async (f, accion, boton) => {
    cuerpo.querySelectorAll(`[data-fila="${CSS.escape(f.id)}"] button`).forEach((b) => { b.disabled = true; });
    try {
      await arrastre.resolver(f, accion);
      app.aviso(arrastre.mensajeHecho(f, accion));
      await repintar();
    } catch (e) {
      app.aviso(e, 'error');
      if (e.code === 'PT409') await repintar();
      else cuerpo.querySelectorAll(`[data-fila="${CSS.escape(f.id)}"] button`).forEach((b) => { b.disabled = false; });
      boton?.focus();
    }
  };

  cuerpo.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-accion-sg]');
    if (!b || b.disabled) return;
    const f = porId.get(b.dataset.id);
    const accion = b.dataset.accionSg;
    if (!f) return;
    if (accion === 'cancelada') { confirmarCancelar(app, f, () => hacer(f, 'cancelada', b)); return; }
    if (accion === 'delegada') {
      hojaAsignar(app, { id: f.tareaId, espacioId: f.espacioId }, new Set(f.acciones), () => hacer(f, 'delegada', b))
        .catch((e) => app.aviso(e, 'error'));
      return;
    }
    hacer(f, accion, b);
  });
}

function avisoSinRed() {
  return `<div class="aviso info sg-sinred">${ico('aviso')}<span>Sin conexión: esto es lo último guardado. Podrás decidir cuando vuelva el internet.</span></div>`;
}

function confirmarCancelar(app, f, siguiente) {
  app.hoja(`<div class="hoja-cab"><h2>¿Cancelar esta tarea?</h2></div>
    <p class="sg-confirma">«${esc(f.titulo)}» quedará cancelada${f.esPersonal ? '' : ' para todo el grupo'}. Se puede reactivar después desde su detalle.</p>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>No, dejarla</button>
      <button class="btn peligro" type="button" data-si>${ico('cerrar')}Sí, cancelarla</button></div>`, (h) => {
    h.querySelector('[data-si]').onclick = () => { app.cerrarHoja(); siguiente(); };
  });
}
