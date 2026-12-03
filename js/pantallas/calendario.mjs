// Calendario dentro de Tareas: día / semana / mes con las tareas que me tocan (fecha límite).
import { ico, filaBandeja, vacio, cargando, colorCat } from '../componentes.mjs';
import { esc, fechaLocalISO, sumarDias, mismoDia, MESES, DIAS, DIAS_CORTOS, desdeISO, fechaLarga } from '../util.mjs';

let modo = 'semana';
let foco = null; // Date

const inicioSemana = (d) => sumarDias(d, -((d.getDay() + 6) % 7)); // semana de lunes a domingo

export async function pintar(cont, app) {
  const hoy = new Date();
  foco = foco ?? new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  let desde, hasta, etiqueta;
  if (modo === 'dia') { desde = foco; hasta = foco; etiqueta = fechaLarga(foco); }
  else if (modo === 'semana') { desde = inicioSemana(foco); hasta = sumarDias(desde, 6); etiqueta = `${desde.getDate()} ${MESES[desde.getMonth()].slice(0, 3)} – ${hasta.getDate()} ${MESES[hasta.getMonth()].slice(0, 3)}`; }
  else {
    const primero = new Date(foco.getFullYear(), foco.getMonth(), 1);
    desde = inicioSemana(primero);
    hasta = sumarDias(inicioSemana(new Date(foco.getFullYear(), foco.getMonth() + 1, 0)), 6);
    etiqueta = `${MESES[foco.getMonth()][0].toUpperCase()}${MESES[foco.getMonth()].slice(1)} ${foco.getFullYear()}`;
  }
  cont.innerHTML = `<div class="barra-sup"><a class="btn-icono solo-movil" href="#tareas" aria-label="Volver a Tareas">${ico('atras')}</a>
      <span class="medio">Calendario</span><span class="btn-icono" aria-hidden="true"></span></div>
    <h1>${esc(etiqueta)}</h1>
    <div class="cal-controles">
      <div class="segmento" role="tablist" aria-label="Vista">${[['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']].map(([k, v]) => `<button role="tab" aria-selected="${modo === k}" class="${modo === k ? 'sel' : ''}" data-modo="${k}">${v}</button>`).join('')}</div>
      <div class="cal-mover"><button class="btn-redondo" data-mover="-1" aria-label="Anterior">${ico('atras')}</button>
        <button class="btn sec" data-hoy>Hoy</button>
        <button class="btn-redondo" data-mover="1" aria-label="Siguiente">${ico('chev')}</button></div>
    </div>
    <div class="cal-cuerpo">${cargando()}</div>`;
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

  if (modo === 'mes') {
    let celdas = '';
    for (let d = desde; d <= hasta; d = sumarDias(d, 1)) {
      const ts = delDia(d);
      celdas += `<button class="cal-dia${d.getMonth() !== foco.getMonth() ? ' fuera' : ''}${mismoDia(d, hoy) ? ' hoy' : ''}" data-dia="${fechaLocalISO(d)}" aria-label="${esc(`${DIAS[d.getDay()]} ${d.getDate()}: ${ts.length} tareas`)}">
        <span class="n">${d.getDate()}</span><span class="puntos">${ts.slice(0, 3).map((t) => `<i style="background:var(--c-${colorCat(t).attr.match(/data-cat="(\w+)"/)[1]})"></i>`).join('')}</span>
        ${ts.length > 3 ? `<span class="mas">+${ts.length - 3}</span>` : ''}</button>`;
    }
    cuerpo.innerHTML = `<div class="cal-mes"><div class="cal-sem">${['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((x) => `<span>${x}</span>`).join('')}</div><div class="cal-grilla">${celdas}</div></div>
      ${tareas.length ? '' : vacio('cal', 'Nada con fecha este mes', 'Cuando pongas fecha a una tarea, aparecerá aquí.')}`;
    cuerpo.querySelectorAll('[data-dia]').forEach((b) => { b.onclick = () => { foco = desdeISO(b.dataset.dia); modo = 'dia'; pintar(cont, app); }; });
    return;
  }
  if (modo === 'semana') {
    let html = '';
    for (let d = desde; d <= hasta; d = sumarDias(d, 1)) {
      const ts = delDia(d);
      html += `<div class="seccion compacta"><div class="seccion-cab"><h2 class="${mismoDia(d, hoy) ? 'es-hoy' : ''}">${esc(`${DIAS_CORTOS[d.getDay()]} ${d.getDate()}`)}${mismoDia(d, hoy) ? ' · hoy' : ''}</h2></div>
        ${ts.length ? `<div class="grupo-filas">${ts.map((t) => filaBandeja(t, { espacios: espMap, hoy })).join('')}</div>` : '<p class="nota-suave">Libre</p>'}</div>`;
    }
    cuerpo.innerHTML = html;
    return;
  }
  const ts = delDia(foco);
  cuerpo.innerHTML = ts.length ? `<div class="grupo-filas">${ts.map((t) => filaBandeja(t, { espacios: espMap, hoy })).join('')}</div>`
    : vacio('cal', 'Nada para este día', 'Toca «+» para agregar una tarea con fecha.');
}
