// En curso — ENFOQUE CENTRADO: la tarea sola, sin dividir la pantalla (PC y celular).
// Pasos marcables, % de avance, cronómetro real (sesiones_trabajo) contra el estimado, Pausar / Continuar / Terminar.
// «Un paso a la vez»: solo el paso actual en grande + «Listo, siguiente».
// La tarea NUNCA se cierra sola: Terminar se activa al 100 % (o con permiso y motivo).
import { ico, vacio, cargando, colorCat } from '../componentes.mjs';
import { esc, reloj, minutosTexto, ahoraParaMotor } from '../util.mjs';
import { propuestasParaTarea, riesgosDeTarea } from '../estratega-app.mjs';
import { tarjetaPropuesta } from '../propuesta-ui.mjs';
import { crearContexto } from '../estratega/index.mjs';

const check = '<span><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span>';
const CLAVE_UN_PASO = 'paso-a-paso-un-paso';
const leerUnPaso = () => { try { return localStorage.getItem(CLAVE_UN_PASO) === '1'; } catch { return false; } };
const guardarUnPaso = (v) => { try { localStorage.setItem(CLAVE_UN_PASO, v ? '1' : '0'); } catch { /* sin guardar */ } };

export async function pintar(cont, app, tareaId) {
  if (!cont.querySelector('.enfoque')) cont.innerHTML = cargando(); // al volver a pintar la misma tarea no parpadea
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
  const puedeMarcar = puedePasos || puedeTrabajar;
  const { attr, chip } = colorCat(t);
  const siguiente = pasos.findIndex((p) => !p.hecho);
  const unPaso = leerUnPaso() && pasos.length > 0;
  const unidad = usaPartes ? 'partes' : 'pasos';

  const listaPasos = pasos.length
    ? `<div class="dt-filas marcables">${pasos.map((p, n) => `<div class="fila${p.hecho ? ' marcado hecha' : ''}${n === siguiente ? ' actual' : ''}">
        <button class="marcar" data-paso="${esc(p.id)}" data-hecho="${p.hecho}" aria-label="${p.hecho ? 'Desmarcar' : 'Marcar como hecho'}: ${esc(p.texto)}" ${puedeMarcar ? '' : 'disabled'}>${check}</button>
        <div class="cuerpo"><span class="paso-n">Paso ${n + 1}</span><div class="titulo">${esc(p.texto)}</div></div>${n === siguiente ? '<span class="etq etq-ahora">Ahora</span>' : ''}</div>`).join('')}</div>`
    : `<p class="nota-suave">${usaPartes ? `Esta tarea avanza con sus partes y subtareas: ${hechos} de ${total} hechas.` : 'Todavía no tiene pasos. Agrégalos o acepta los que sugiere el Estratega.'}</p>`;
  const agregarPaso = puedePasos && !cerrada
    ? `<form class="agregar" data-agregar-paso><input name="texto" maxlength="500" placeholder="Escribe y pulsa Enter" aria-label="Agregar un paso" enterkeyhint="enter"><button class="btn-redondo" type="submit" aria-label="Agregar">${ico('mas')}</button></form>` : '';
  const pasoActual = pasos[siguiente];
  const proximo = siguiente >= 0 ? pasos.slice(siguiente + 1).find((p) => !p.hecho) : null;
  const vistaUnPaso = siguiente < 0
    ? `<div class="un-paso-caja"><p class="eyebrow">Todos los pasos están hechos</p><p class="paso-grande">Listo para terminar</p>
        <p class="nota">Revisa y toca «Terminar» cuando lo confirmes.</p></div>`
    : `<div class="un-paso-caja"><p class="eyebrow">Paso ${siguiente + 1} de ${pasos.length}</p>
        <p class="paso-grande">${esc(pasoActual.texto)}</p>
        <button class="btn prim grande" data-siguiente="${esc(pasoActual.id)}" ${puedeMarcar && !cerrada ? '' : 'disabled'}>Listo, siguiente${ico('flecha')}</button>
        <div class="rayas" aria-hidden="true">${pasos.map((p, n) => `<i class="${p.hecho ? 'hecha' : n === siguiente ? 'actual' : ''}"></i>`).join('')}</div>
        <p class="nota">${proximo ? `Después: ${esc(proximo.texto)}` : 'Es el último paso.'}</p></div>`;

  cont.innerHTML = `<div class="enfoque${unPaso ? ' modo-un-paso' : ''}" ${attr}>
    <div class="banda solapa enfoque-banda"><div class="enfoque-ancho">
    <header class="enfoque-barra">
      <a class="btn fantasma salir" href="#centro" data-salir aria-label="Salir del enfoque">${ico('atras')}<span>Salir del enfoque</span></a>
      <div class="enfoque-herr">
        ${esp ? `<span class="punto${esp.esPersonal ? ' p-personal' : ''} solo-ancho">${esc(esp.esPersonal ? 'Personal' : esp.nombre)}</span>` : ''}
        ${pasos.length ? `<button class="btn sec btn-un-paso" type="button" data-un-paso aria-pressed="${unPaso}">${ico(unPaso ? 'lista-pasos' : 'enfoque')}<span>${unPaso ? 'Ver todos los pasos' : 'Un paso a la vez'}</span></button>` : ''}
        <a class="btn-icono" href="#tarea/${esc(t.id)}" aria-label="Ver el detalle de la tarea" title="Detalle">${ico('mas-opc')}</a>
      </div>
    </header>
      <div class="migas">${chip}</div>
      <h1 class="enfoque-titulo">${esc(t.titulo)}</h1>
      <div class="crono">
        <div class="fila-crono"><span class="num crono-num">0:00</span><span class="de-estimado">${estimadoMin ? `de ${esc(minutosTexto(estimadoMin))}` : 'sin estimado'}</span>
          ${total ? `<b class="pct" aria-label="Avance ${pct} %">${pct} %</b>` : ''}</div>
        ${total ? `<div class="barra-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${hechos} de ${total} ${unidad} hechos"><i style="width:${pct}%"></i></div>` : ''}
        <p class="linea-crono"><span class="vivo"></span><span class="estado-crono"></span><span class="nota-crono"></span></p>
      </div></div></div>
    <div class="enfoque-centro contenido-ejec">
      ${unPaso ? `<div class="tarjeta">${vistaUnPaso}</div>` : `<div class="tarjeta pasos-enfoque">${agregarPaso}${listaPasos}</div>`}
      <div class="pie-acciones"></div>
      <div class="lugar-riesgos"></div>
      <div class="lugar-propuesta"></div>
    </div>
  </div>`;

  // Salir: vuelve a donde estaba (Ahora o el detalle).
  cont.querySelector('[data-salir]').onclick = (ev) => { ev.preventDefault(); app.volver('centro'); };
  cont.querySelector('[data-un-paso]')?.addEventListener('click', () => { guardarUnPaso(!unPaso); pintar(cont, app, tareaId); });

  // Cronómetro
  const pintarCrono = () => {
    const seg = app.datos.segundosDeSesion(sesion);
    const pausado = !sesion || sesion.estado !== 'activa';
    cont.querySelector('.crono').classList.toggle('pausado', pausado);
    cont.querySelector('.crono-num').textContent = reloj(seg);
    cont.querySelector('.estado-crono').textContent = !sesion ? 'Sin empezar' : pausado ? 'En pausa' : 'Contando';
    const est = (estimadoMin ?? 0) * 60;
    const resta = est ? Math.round((est - seg) / 60) : null;
    cont.querySelector('.nota-crono').textContent = !sesion ? 'El tiempo empieza a contar al tocar «Comenzar».'
      : pausado ? 'El tiempo no corre.'
        : resta == null ? 'Contando tu tiempo.' : resta > 0 ? `Vas a tiempo: te quedan unos ${resta} min.` : `Pasaste el estimado por ${-resta} min.`;
  };
  pintarCrono();
  const intervalo = setInterval(() => { if (!document.body.contains(cont)) { clearInterval(intervalo); return; } pintarCrono(); }, 1000);

  const accion = (fn) => async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try { await fn(); } catch (e) { app.aviso(e, 'error'); b.disabled = false; }
  };

  // Botones de trabajo
  const pie = cont.querySelector('.pie-acciones');
  const pintarPie = () => {
    if (cerrada) { pie.innerHTML = `<span class="pista">Esta tarea está ${t.estado === 'completada' ? 'terminada' : 'cancelada'}.</span><a class="btn sec" href="#centro">Volver</a>`; return; }
    if (!puedeTrabajar) { pie.innerHTML = '<span class="pista">Solo sus responsables pueden trabajar en ella.</span>'; return; }
    const listo = !total || pct === 100;
    const pista = listo ? 'Todo listo. Ciérrala cuando lo confirmes.' : puedeForzar ? 'La tarea no se cierra sola. Puedes cerrarla antes del 100 % (te pedirá el motivo).' : 'La tarea no se cierra sola: «Terminar» se activa al 100 %.';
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
  pintarPie();

  // Marcar pasos («Listo, siguiente» marca el paso actual) y agregar pasos
  const marcar = (id, hecho) => accion(async () => {
    await app.datos.marcarPaso(id, hecho);
    await app.cambio();
    await pintar(cont, app, tareaId);
  });
  cont.querySelectorAll('[data-paso]').forEach((b) => b.addEventListener('click', marcar(b.dataset.paso, b.dataset.hecho !== 'true')));
  const sig = cont.querySelector('[data-siguiente]');
  if (sig) sig.addEventListener('click', marcar(sig.dataset.siguiente, true));
  const fAg = cont.querySelector('[data-agregar-paso]');
  if (fAg) {
    fAg.onsubmit = async (ev) => {
      ev.preventDefault();
      if (!fAg.texto.value.trim()) return;
      try {
        await app.datos.agregarPaso(t.id, fAg.texto.value);
        await app.cambio();
        await pintar(cont, app, tareaId);
        cont.querySelector('[data-agregar-paso] input')?.focus(); // listo para el siguiente
      } catch (e) { app.aviso(e, 'error'); }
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
