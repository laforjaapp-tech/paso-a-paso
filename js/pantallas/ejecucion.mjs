// En curso: pasos marcables, medidor de %, cronómetro real (sesiones_trabajo) contra el estimado,
// Pausar / Continuar / Terminar. La tarea NUNCA se cierra sola: Terminar se activa al 100 % (o con permiso).
import { ico, medidor, vacio, cargando, colorCat } from '../componentes.mjs';
import { esc, reloj, minutosTexto, ahoraParaMotor } from '../util.mjs';
import { propuestasParaTarea, riesgosDeTarea } from '../estratega-app.mjs';
import { tarjetaPropuesta } from '../propuesta-ui.mjs';
import { crearContexto } from '../estratega/index.mjs';

const check = '<span><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span>';

export async function pintar(cont, app, tareaId) {
  cont.innerHTML = cargando();
  const d = await app.datos.detalleTarea(tareaId);
  if (!d) { cont.innerHTML = vacio('aviso', 'No se encontró la tarea', 'Puede que la hayan borrado o que ya no tengas acceso.', '<a class="btn sec" href="#centro">Volver</a>'); return; }
  const { tarea: t, pasos, acciones } = d;
  let sesion = await app.datos.sesionDeTrabajo(t.id);
  const estado = await app.estadoMotor();
  // Estimado: el de la tarea o el que calcula el motor (por categoría e historial).
  let estimadoMin = t.duracionEstimadaMin;
  if (!estimadoMin && estado.tareas.some((x) => x.id === t.id)) {
    try { estimadoMin = crearContexto(estado, ahoraParaMotor()).analisis.get(t.id)?.duracionMin; } catch { /* sin estimado */ }
  }
  const esp = app.espaciosPorId().get(t.espacioId);
  const cerrada = ['completada', 'cancelada'].includes(t.estado);
  const usaPartes = !pasos.length && t.partesTotal > 0;
  const hechos = usaPartes ? t.partesHechas : pasos.filter((p) => p.hecho).length;
  const total = usaPartes ? t.partesTotal : pasos.length;
  const pct = total ? Math.round((hechos / total) * 100) : 0;
  const puedeForzar = acciones.has('forzar');
  const puedeTrabajar = acciones.has('trabajar');
  const puedePasos = acciones.has('pasos');
  const { chip } = colorCat(t);
  const siguiente = pasos.findIndex((p) => !p.hecho);

  cont.innerHTML = `<div class="contenido-ejec">
    <div class="barra-sup"><a class="btn-icono atras" href="#centro" aria-label="Volver">${ico('atras')}</a><span class="medio">En curso</span>
      <a class="btn-icono" href="#tarea/${esc(t.id)}" aria-label="Ver el detalle">${ico('mas-opc')}</a></div>
    <div class="migas">${chip}<span class="punto${esp?.esPersonal ? ' p-personal' : ''}">${esc(esp ? (esp.esPersonal ? 'Personal' : esp.nombre) : '')}</span></div>
    <h1 style="margin-top:6px">${esc(t.titulo)}</h1>
    <div class="crono">
      <div class="fila-crono"><div><div class="lbl"><span class="vivo"></span><span class="estado-crono"></span></div><div class="num crono-num">0:00</div></div>
        <div class="estimado"><div class="lbl" style="justify-content:flex-end">Estimado</div><b>${estimadoMin ? esc(minutosTexto(estimadoMin)) : '—'}</b></div></div>
      <div class="barra-prog"><i class="barra-tiempo" style="width:0%"></i></div>
      <p class="nota nota-crono"></p>
    </div>
    ${total ? medidor(hechos, total, usaPartes ? 'partes' : 'pasos', null) : ''}
    <div class="seccion"><div class="seccion-cab"><h2>Pasos</h2></div>
      ${pasos.length ? `<div class="grupo-filas marcables">${pasos.map((p, n) => `<div class="fila${p.hecho ? ' marcado hecha' : ''}${n === siguiente ? ' actual' : ''}">
          <button class="marcar" data-paso="${esc(p.id)}" data-hecho="${p.hecho}" aria-label="${p.hecho ? 'Desmarcar' : 'Marcar como hecho'}" ${puedePasos || puedeTrabajar ? '' : 'disabled'}>${check}</button>
          <div class="cuerpo"><span class="paso-n">Paso ${n + 1}</span><div class="titulo">${esc(p.texto)}</div></div></div>`).join('')}</div>`
        : `<p class="nota-suave">${usaPartes ? 'Esta tarea avanza con sus partes y subtareas.' : 'Todavía no tiene pasos. Agrégalos o acepta los que sugiere el Estratega.'}</p>`}
      ${puedePasos && !cerrada ? `<form class="agregar" data-agregar-paso><input name="texto" maxlength="500" placeholder="Agregar un paso…" aria-label="Agregar un paso"><button class="btn suave" type="submit">${ico('mas')}Agregar</button></form>` : ''}
    </div>
    <div class="lugar-riesgos"></div>
    <div class="lugar-propuesta"></div>
    <div class="pie-acciones"></div>
  </div>`;

  // Cronómetro
  const pintarCrono = () => {
    const seg = app.datos.segundosDeSesion(sesion);
    const pausado = !sesion || sesion.estado !== 'activa';
    cont.querySelector('.crono').classList.toggle('pausado', pausado);
    cont.querySelector('.crono-num').textContent = reloj(seg);
    cont.querySelector('.estado-crono').textContent = !sesion ? 'Sin empezar' : pausado ? 'En pausa' : 'Tiempo real';
    const est = (estimadoMin ?? 0) * 60;
    cont.querySelector('.barra-tiempo').style.width = `${est ? Math.min(100, Math.round((seg / est) * 100)) : 0}%`;
    const resta = est ? Math.round((est - seg) / 60) : null;
    cont.querySelector('.nota-crono').textContent = !sesion ? 'El tiempo empieza a contar al tocar «Comenzar».'
      : pausado ? 'En pausa. El tiempo no corre.'
        : resta == null ? 'Contando tu tiempo.' : resta > 0 ? `Vas a tiempo: te quedan unos ${resta} min.` : `Pasaste el estimado por ${-resta} min.`;
  };
  pintarCrono();
  const intervalo = setInterval(() => { if (!document.body.contains(cont)) { clearInterval(intervalo); return; } pintarCrono(); }, 1000);

  // Botones de abajo
  const pie = cont.querySelector('.pie-acciones');
  const pintarPie = () => {
    if (cerrada) { pie.innerHTML = `<span class="pista">Esta tarea está ${t.estado === 'completada' ? 'terminada' : 'cancelada'}.</span><a class="btn sec" href="#centro">Volver</a>`; return; }
    if (!puedeTrabajar) { pie.innerHTML = '<span class="pista">Solo sus responsables pueden trabajar en ella.</span>'; return; }
    const listo = !total || pct === 100;
    const pista = listo ? 'Todo listo. Ciérrala cuando lo confirmes.' : puedeForzar ? 'Puedes cerrarla antes del 100 % (te pedirá el motivo).' : 'Terminar se activa al 100 %';
    if (!sesion) {
      pie.innerHTML = `<span class="pista">${esc(total ? `${pct} % hecho` : 'Lista para empezar')}</span><button class="btn prim" data-comenzar>${ico('play')}Comenzar</button>`;
    } else {
      const activa = sesion.estado === 'activa';
      pie.innerHTML = `<span class="pista">${esc(pista)}</span>
        <button class="btn sec" data-pausa>${ico(activa ? 'pausa' : 'play')}<span>${activa ? 'Pausar' : 'Continuar'}</span></button>
        <button class="btn prim btn-terminar" data-terminar ${listo || puedeForzar ? '' : 'disabled'}>${ico('check')}Terminar</button>`;
    }
    pie.querySelector('[data-comenzar]')?.addEventListener('click', accion(async () => {
      await app.datos.comenzarTrabajo(t.id);
      sesion = await app.datos.sesionDeTrabajo(t.id);
      await app.cambio();
      pintarCrono(); pintarPie();
    }));
    pie.querySelector('[data-pausa]')?.addEventListener('click', accion(async () => {
      if (sesion.estado === 'activa') await app.datos.pausarTrabajo(sesion.id); else await app.datos.continuarTrabajo(sesion.id);
      sesion = await app.datos.sesionDeTrabajo(t.id);
      pintarCrono(); pintarPie();
    }));
    pie.querySelector('[data-terminar]')?.addEventListener('click', accion(async () => {
      const listo = !total || pct === 100;
      let motivo = null;
      if (!listo) {
        motivo = window.prompt(`Va en ${pct} %. ¿Por qué la das por terminada?`);
        if (!motivo?.trim()) return;
      }
      await app.datos.terminarTrabajo(sesion.id);
      if (t.requiereAprobacion) {
        await app.datos.solicitarAprobacion(t.id);
        app.aviso('Enviada para aprobación. Te avisarán si la aprueban o la devuelven.');
      } else {
        await app.datos.cambiarEstado(t.id, 'completada', { version: t.version, motivo, forzar: !listo });
        app.aviso('¡Terminada! Buen trabajo.');
      }
      await app.cambio();
      app.ir('centro');
    }));
  };
  const accion = (fn) => async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try { await fn(); } catch (e) { app.aviso(e, 'error'); b.disabled = false; }
  };
  pintarPie();

  // Marcar pasos y agregar pasos
  cont.querySelectorAll('[data-paso]').forEach((b) => b.addEventListener('click', accion(async () => {
    await app.datos.marcarPaso(b.dataset.paso, b.dataset.hecho !== 'true');
    await app.cambio();
    await pintar(cont, app, tareaId);
  })));
  const fAg = cont.querySelector('[data-agregar-paso]');
  if (fAg) {
    fAg.onsubmit = async (ev) => {
      ev.preventDefault();
      if (!fAg.texto.value.trim()) return;
      try { await app.datos.agregarPaso(t.id, fAg.texto.value); await app.cambio(); await pintar(cont, app, tareaId); } catch (e) { app.aviso(e, 'error'); }
    };
  }

  // El Estratega: riesgos y propuestas (pasos sugeridos, dividir, nueva fecha)
  if (!cerrada && estado.tareas.some((x) => x.id === t.id)) {
    const riesgos = riesgosDeTarea(estado, t.id);
    if (riesgos.length) cont.querySelector('.lugar-riesgos').innerHTML = `<p class="nota-aviso">${ico('aviso')}<span>${esc(riesgos[0])}</span></p>`;
    const props = propuestasParaTarea(estado, t.id);
    if (props.length) {
      await tarjetaPropuesta(cont.querySelector('.lugar-propuesta'), app, {
        propuestas: props, estado, alTerminar: () => pintar(cont, app, tareaId),
      });
    }
  }
}
