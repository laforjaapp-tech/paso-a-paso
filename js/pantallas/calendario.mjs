// Calendario dentro de Tareas: día / semana / mes con las tareas que me tocan (fecha límite).
// Misma jerarquía que Tareas: título de una línea, controles compactos, días como secciones con su conteo,
// filas con la barra de color de su categoría. En el mes: puntos de color (celular) o títulos (PC).
import { ico, filaBandeja, vacio, cargando } from '../componentes.mjs';
import { esc, fechaLocalISO, sumarDias, mismoDia, MESES, DIAS, DIAS_CORTOS, desdeISO, fechaLarga, colorDeTarea } from '../util.mjs';

let modo = 'semana';
let foco = null; // Date

const inicioSemana = (d) => sumarDias(d, -((d.getDay() + 6) % 7)); // semana de lunes a domingo
const mayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Rango y etiqueta de lo que se ve (sin pantalla: se prueba solo). */
export function rango(m, f) {
  if (m === 'dia') return { desde: f, hasta: f, etiqueta: mayuscula(fechaLarga(f)) };
  if (m === 'semana') {
    const desde = inicioSemana(f), hasta = sumarDias(desde, 6);
    return { desde, hasta, etiqueta: `${desde.getDate()} ${MESES[desde.getMonth()].slice(0, 3)} – ${hasta.getDate()} ${MESES[hasta.getMonth()].slice(0, 3)}` };
  }
  const desde = inicioSemana(new Date(f.getFullYear(), f.getMonth(), 1));
  const hasta = sumarDias(inicioSemana(new Date(f.getFullYear(), f.getMonth() + 1, 0)), 6);
  return { desde, hasta, etiqueta: `${mayuscula(MESES[f.getMonth()])} ${f.getFullYear()}` };
}

export async function pintar(cont, app) {
  const hoy = new Date();
  foco = foco ?? new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const { desde, hasta, etiqueta } = rango(modo, foco);
  const vistaDe = { dia: 'el día', semana: 'la semana', mes: 'el mes' }[modo];
  cont.innerHTML = `<div class="cal">
    <header class="banda cal-cabeza">
      <div class="cabeza"><a class="btn-icono solo-movil" href="#tareas" aria-label="Volver a Tareas">${ico('atras')}</a>
        <div class="titulos"><p class="fecha">Calendario</p><h1 aria-live="polite">${esc(etiqueta)}</h1></div>
        ${app.botonPerfil()}</div>
      <div class="cal-controles">
        <div class="segmento" role="tablist" aria-label="Vista">${[['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']].map(([k, v]) => `<button role="tab" aria-selected="${modo === k}" class="${modo === k ? 'sel' : ''}" data-modo="${k}">${v}</button>`).join('')}</div>
        <div class="cal-mover"><button class="btn-icono" data-mover="-1" aria-label="Ver ${vistaDe} anterior">${ico('atras')}</button>
          <button class="btn sec" data-hoy>Hoy</button>
          <button class="btn-icono" data-mover="1" aria-label="Ver ${vistaDe} siguiente">${ico('chev')}</button></div>
      </div></header>
    <div class="cal-cuerpo">${cargando()}</div></div>`;
  cont.querySelectorAll('[data-modo]').forEach((b) => { b.onclick = () => { modo = b.dataset.modo; pintar(cont, app); }; });
  cont.querySelector('[data-hoy]').onclick = () => { foco = null; pintar(cont, app); };
  cont.querySelectorAll('[data-mover]').forEach((b) => {
    b.onclick = () => {
      const n = Number(b.dataset.mover);
      foco = modo === 'dia' ? sumarDias(foco, n) : modo === 'semana' ? sumarDias(foco, 7 * n) : new Date(foco.getFullYear(), foco.getMonth() + n, 1);
      pintar(cont, app);
    };
  });

  const tareas = await app.datos.tareasEntre(fechaLocalISO(desde), fechaLocalISO(hasta), hoy);
  const delDia = (d) => tareas.filter((t) => t.fechaLimite === fechaLocalISO(d)).sort((a, b) => String(a.hora ?? '99').localeCompare(String(b.hora ?? '99')));
  const espMap = app.espaciosPorId();
  const cuerpo = cont.querySelector('.cal-cuerpo');
  cuerpo.addEventListener('click', async (ev) => {
    const comp = ev.target.closest('[data-accion=completar]');
    if (!comp) return;
    comp.disabled = true;
    try {
      await app.datos.cambiarEstado(comp.dataset.id, 'completada', { version: Number(comp.dataset.version) || null });
      app.aviso('¡Terminada!');
      await app.cambio();
      await pintar(cont, app);
    } catch (e) { app.aviso(e, 'error'); comp.disabled = false; }
  });
  const filas = (ts) => `<div class="pila">${ts.map((t) => filaBandeja(t, { espacios: espMap, hoy })).join('')}</div>`;

  if (modo === 'mes') {
    let celdas = '';
    for (let d = desde; d <= hasta; d = sumarDias(d, 1)) {
      const ts = delDia(d);
      const cats = ts.map((t) => colorDeTarea(t)[0]);
      celdas += `<button class="cal-dia${d.getMonth() !== foco.getMonth() ? ' fuera' : ''}${mismoDia(d, hoy) ? ' hoy' : ''}${ts.length ? ' con' : ''}" data-dia="${fechaLocalISO(d)}" aria-label="${esc(`${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}: ${ts.length ? `${ts.length} tarea${ts.length === 1 ? '' : 's'}` : 'libre'}`)}">
        <span class="n">${d.getDate()}</span><span class="puntos" aria-hidden="true">${cats.slice(0, 3).map((c) => `<i style="background:var(--c-${c})"></i>`).join('')}</span>
        ${ts.length > 3 ? `<span class="mas" aria-hidden="true">+${ts.length - 3}</span>` : ''}
        <span class="cal-tits" aria-hidden="true">${ts.slice(0, 2).map((t, i) => `<span class="cal-tit${t.estado === 'completada' ? ' hecha' : ''}" style="--cat:var(--c-${cats[i]})">${esc(t.titulo)}</span>`).join('')}${ts.length > 2 ? `<span class="cal-tit-mas">+${ts.length - 2} más</span>` : ''}</span></button>`;
    }
    cuerpo.innerHTML = `<div class="cal-mes"><div class="cal-sem" aria-hidden="true">${['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((x) => `<span>${x}</span>`).join('')}</div><div class="cal-grilla">${celdas}</div></div>
      ${tareas.length ? '<p class="nota cal-pista">Toca un día para ver sus tareas.</p>' : vacio('cal', 'Nada con fecha este mes', 'Cuando pongas fecha a una tarea, aparecerá aquí.')}`;
    cuerpo.querySelectorAll('[data-dia]').forEach((b) => { b.onclick = () => { foco = desdeISO(b.dataset.dia); modo = 'dia'; pintar(cont, app); }; });
    return;
  }
  if (modo === 'semana') {
    let html = '';
    for (let d = desde; d <= hasta; d = sumarDias(d, 1)) {
      const ts = delDia(d);
      const esHoy = mismoDia(d, hoy);
      html += `<section class="seccion compacta cal-dia-sec${ts.length ? '' : ' libre'}${esHoy ? ' es-hoy' : ''}" aria-label="${esc(`${DIAS[d.getDay()]} ${d.getDate()}`)}">
        <div class="seccion-cab"><h2 class="${esHoy ? 'es-hoy' : ''}">${esc(`${mayuscula(DIAS_CORTOS[d.getDay()])} ${d.getDate()}`)}${esHoy ? ' <span class="etq">Hoy</span>' : ''}${ts.length ? ` <span class="cuenta">${ts.length}</span>` : ''}</h2>
          ${ts.length ? '' : '<span class="cal-libre">Libre</span>'}</div>
        ${ts.length ? filas(ts) : ''}</section>`;
    }
    cuerpo.innerHTML = tareas.length ? html : vacio('cal', 'Semana libre', 'No tienes tareas con fecha en estos días. Toca «+» para agregar una.');
    return;
  }
  const ts = delDia(foco);
  cuerpo.innerHTML = ts.length ? `<section class="seccion compacta"><div class="seccion-cab"><h2>Tareas del día <span class="cuenta">${ts.length}</span></h2></div>${filas(ts)}</section>`
    : vacio('cal', 'Nada para este día', 'Toca «+» para agregar una tarea con fecha.');
}
