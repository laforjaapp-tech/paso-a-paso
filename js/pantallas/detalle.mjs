// Detalle de tarea «abierta por dentro» (estilo C, regla del dueño «todo cerrado como carpeta»): cabecera azul con
// categoría, ⋯ y «Cerrar», título, «3 de 9» y su barra · tarjeta con el campo «Escribe y pulsa Enter» (agrega uno por
// uno) y lo que falta para marcar; lo hecho plegado · «Comenzar» y «Dar por terminada» · «Más detalles» plegado con
// estado, prioridad y fecha, descripción, responsables, grupo, tiempo, subtareas, dependencias, comentarios, evidencias e historial.
// La tarea madre NUNCA se cierra sola: «Dar por terminada» se activa al 100 % o, con permiso, con un motivo.
// En PC se abre a pantalla completa (sin dividir): ver css/p-tareas.css.
import { ico, avatar, chipEstado, chipPrioridad, vacio, cargando, colorCat } from '../componentes.mjs';
import { esc, textoVence, minutosTexto, plural, colorDeTarea, PAPELES, ESTADO_TEXTO, PRIORIDAD_TEXTO } from '../util.mjs';
import { pedirMotivo } from './tareas.mjs';
import { chipsFecha, chipsHora, chipsPrioridad, chipsCategoria, chipsDuracion, enlazarChips, ajustarAFecha } from './crear.mjs';

const check = '<span><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span>';
const cuando = (iso) => {
  if (!iso) return '';
  const d = new Date(iso), h = new Date();
  const dias = Math.round((new Date(h.getFullYear(), h.getMonth(), h.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  return dias === 0 ? `hoy ${d.toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' })}` : dias === 1 ? 'ayer' : d.toLocaleDateString('es-DO', { day: 'numeric', month: 'short' });
};
const MODOS = { cualquiera: 'La termina cualquiera de los responsables.', todos: 'Todos deben hacer su parte.', cada_uno: 'Cada uno completa su parte.' };

/** Cuentas de la tarea (avance, si se puede cerrar). Sin pantalla: se prueba sola. */
export function resumenTarea({ tarea: t, pasos = [], subtareas = [], acciones = new Set() }) {
  const cerrada = ['completada', 'cancelada'].includes(t.estado);
  const usaSub = subtareas.length > 0 || t.partesTotal > 0;
  const hechos = usaSub ? (t.partesHechas ?? 0) : pasos.filter((p) => p.hecho).length;
  const total = usaSub ? (t.partesTotal ?? 0) : pasos.length;
  const pct = total ? Math.round((hechos / total) * 100) : (cerrada ? 100 : 0);
  const listo = !total || pct === 100;
  const puedeForzar = acciones.has('forzar');
  return { cerrada, usaSub, hechos, total, pct, listo, puedeForzar, puedeTerminar: acciones.has('cambiar_estado') && (listo || puedeForzar) };
}

/** Responsables por papel: principal, colaboradores (secundario y colaborador), supervisor y aprobador. */
export function responsablesPorPapel(responsables = []) {
  const de = (papeles) => responsables.filter((r) => r.papeles?.some((p) => papeles.includes(p)));
  return [
    ['Principal', de(['principal'])], ['Colaboradores', de(['secundario', 'colaborador'])],
    ['Supervisor', de(['supervisor'])], ['Aprobador', de(['aprobador'])],
  ].filter(([, gente]) => gente.length);
}

/** Lo que va en el menú «⋯» (acciones secundarias). */
export function accionesSecundarias(acciones, { cerrada, enGrupo }) {
  const m = [];
  if (acciones.has('editar')) m.push(['editar', 'Editar la tarea', 'Título, fecha, prioridad, categoría y tiempo', 'tarea']);
  if (enGrupo && acciones.has('asignar_persona')) m.push(['asignar', 'Agregar responsable', 'Principal, colaborador, supervisor o aprobador', 'gente']);
  if (acciones.has('crear_subtarea') && !cerrada) m.push(['subtarea', 'Agregar subtarea', 'El avance sube con cada una', 'lista-pasos']);
  return m;
}

const abiertoMas = new Set(); // tareas con «Más detalles» abierto (se respeta al volver a pintar)
let enfocarRapido = null;      // tras agregar uno, el campo queda listo para el siguiente

export async function pintar(cont, app, id) {
  if (!cont.querySelector('.dt')) cont.innerHTML = cargando(); // al recargar la misma tarea no parpadea
  const d = await app.datos.detalleTarea(id);
  if (!d) { cont.innerHTML = vacio('aviso', 'No se encontró la tarea', 'Puede que la hayan borrado o que ya no tengas acceso.', '<a class="btn sec" href="#tareas">Volver a Tareas</a>'); return; }
  const { tarea: t, pasos, subtareas, responsables, comentarios, acciones } = d;
  const esp = app.espaciosPorId().get(t.espacioId);
  const v = textoVence(t.fechaLimite, t.hora);
  const { attr } = colorCat(t);
  const r = resumenTarea(d);
  const { cerrada, usaSub, hechos, total, pct, listo, puedeForzar } = r;
  const compartida = responsables.filter((x) => x.papeles.some((p) => ['principal', 'secundario', 'colaborador'].includes(p))).length > 1;
  const enGrupo = Boolean(esp && !esp.esPersonal);
  const menu = accionesSecundarias(acciones, { cerrada, enGrupo });
  const nombreEsp = esp ? (esp.esPersonal ? 'Personal' : esp.nombre) : '';
  const sec = (clave, titulo, cuerpo, extra = '') => `<section class="dt-sec" data-dt="${clave}" aria-labelledby="dt-${clave}">
    <div class="seccion-cab"><h2 id="dt-${clave}">${titulo}</h2>${extra}</div>${cuerpo}</section>`;

  // Responsables
  const porPapel = responsablesPorPapel(responsables);
  const marcaPapel = (grupo, p) => {
    if (grupo === 'Supervisor') return `<span class="estado e-prog dt-papel">${ico('supervision')}Supervisor</span>`;
    if (grupo === 'Aprobador') return `<span class="estado e-aprob dt-papel">${ico('sello')}Aprobador</span>`;
    if (grupo === 'Principal') return '<span class="etq dt-papel">Principal</span>';
    return `<span class="etq-discreta dt-papel">${esc(PAPELES[p.papeles.find((x) => x === 'secundario' || x === 'colaborador')] ?? 'Colaborador')}</span>`;
  };
  const htmlResp = enGrupo ? sec('responsables', 'Responsables', `${porPapel.length ? `<div class="grupo-filas">${porPapel.map(([grupo, gente]) => gente.map((p) => `<div class="persona">${avatar(p.usuarioId, p.nombre)}
      <div class="quien"><div class="nombre">${esc(p.nombre)}</div>${p.parte ? `<div class="rol">Su parte: ${esc(p.parte)}</div>` : ''}</div>${marcaPapel(grupo, p)}</div>`).join('')).join('')}</div>`
      : '<p class="nota-suave">Sin responsable todavía.</p>'}
      ${MODOS[t.modoCompletar] ? `<p class="modo">${ico('gente')}${esc(MODOS[t.modoCompletar])}</p>` : ''}`) : '';

  // Tiempo estimado contra real
  const est = t.duracionEstimadaMin ?? 0, real = t.tiempoRealMin ?? 0;
  const pctTiempo = est ? Math.min(100, Math.round((real / est) * 100)) : 0;
  const htmlTiempo = sec('tiempo', 'Tiempo', `<div class="dt-tiempo">
      <div class="dt-cifra"><span>Estimado</span><b>${est ? esc(minutosTexto(est)) : 'Sin estimado'}</b></div>
      <div class="dt-cifra"><span>Real</span><b class="${est && real > est ? 'rojo' : ''}">${real ? esc(minutosTexto(real)) : 'Aún nada'}</b></div>
      ${est ? `<div class="barra-prog dt-barra-tiempo${real > est ? ' pasada' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctTiempo}" aria-label="Tiempo usado: ${pctTiempo} % del estimado"><i style="width:${pctTiempo}%"></i></div>` : ''}
    </div>${!est && acciones.has('editar') ? '<p class="nota">Ponle un tiempo estimado desde «⋯ › Editar la tarea».</p>' : ''}`);

  // Por dentro (regla del dueño): arriba el campo «Escribe y pulsa Enter» que agrega UNO POR UNO; debajo lo que falta
  // para marcar; lo hecho, plegado («Ver los 3 hechos»). Si la tarea avanza con subtareas, lo de adentro son ellas.
  const modoSub = usaSub && !pasos.length;
  const puedeAgregar = !cerrada && (modoSub ? acciones.has('crear_subtarea') : acciones.has('pasos'));
  const puedeMarcarPaso = acciones.has('pasos') || acciones.has('trabajar');
  const filaPaso = (p) => `<div class="fila${p.hecho ? ' marcado hecha' : ''}"><button class="marcar" data-paso="${esc(p.id)}" data-hecho="${p.hecho}" aria-label="${p.hecho ? 'Desmarcar' : 'Marcar como hecho'}: ${esc(p.texto)}" ${puedeMarcarPaso ? '' : 'disabled'}>${check}</button>
      <div class="cuerpo"><div class="titulo">${esc(p.texto)}</div></div></div>`;
  const filaSub = (s) => {
    const vs = textoVence(s.fechaLimite, s.hora);
    const hecha = s.estado === 'completada';
    return `<div class="fila${hecha ? ' marcado hecha' : ''}" data-ir="tarea/${esc(s.id)}" tabindex="0" role="link"><button class="marcar" data-sub="${esc(s.id)}" data-version="${s.version}" aria-label="${hecha ? 'Completada' : 'Dar por terminada'}: ${esc(s.titulo)}" ${hecha ? 'disabled' : ''}>${check}</button>
        <div class="cuerpo"><div class="titulo">${esc(s.titulo)}</div>${!hecha && (s.estado !== 'pendiente' || vs.texto) ? `<div class="meta">${s.estado !== 'pendiente' ? chipEstado(s.estado) : ''}${vs.texto ? `<span class="${vs.vencida ? 'rojo' : ''}">${esc(vs.texto)}</span>` : ''}</div>` : ''}</div></div>`;
  };
  const adentro = modoSub ? subtareas.map((s) => ({ hecho: s.estado === 'completada', html: filaSub(s) })) : pasos.map((p) => ({ hecho: p.hecho, html: filaPaso(p) }));
  const faltan = adentro.filter((x) => !x.hecho), listos = adentro.filter((x) => x.hecho);
  const palabraHechos = modoSub ? (listos.length === 1 ? 'la hecha' : `las ${listos.length} hechas`) : (listos.length === 1 ? 'el hecho' : `los ${listos.length} hechos`);
  const htmlDentro = `<section class="tarjeta dt-dentro" aria-label="${modoSub ? 'Subtareas' : 'Pasos'}">
    ${puedeAgregar ? `<form class="agregar dt-rapido" data-rapido autocomplete="off"><input name="texto" maxlength="${modoSub ? 200 : 500}" placeholder="Escribe y pulsa Enter" aria-label="${modoSub ? 'Agregar una subtarea' : 'Agregar un paso'}" enterkeyhint="enter">
      <button class="btn-redondo" type="submit" aria-label="Agregar">${ico('mas')}</button></form>` : ''}
    ${faltan.length ? `<div class="dt-filas">${faltan.map((x) => x.html).join('')}</div>`
      : `<p class="nota-suave dt-sin">${adentro.length ? '¡Todo hecho por dentro!' : puedeAgregar ? 'Escribe arriba lo que lleva, uno por uno. Cada uno queda para marcar.' : usaSub ? 'Avanza con sus partes.' : 'Sin pasos.'}</p>`}
    ${listos.length ? `<div class="ver-hechas"><button type="button" data-ver-hechas aria-expanded="false" aria-controls="dt-hechas">Ver ${palabraHechos}${ico('abajo')}</button></div>
      <div class="dt-filas dt-hechas" id="dt-hechas" hidden>${listos.map((x) => x.html).join('')}</div>` : ''}
  </section>`;
  const htmlSub = !modoSub && (subtareas.length || acciones.has('crear_subtarea')) ? sec('subtareas', `Subtareas${subtareas.length ? ` <span class="cuenta">${subtareas.filter((s) => s.estado === 'completada').length} de ${subtareas.length}</span>` : ''}`,
    `${subtareas.length ? `<div class="grupo-filas">${subtareas.map((s) => {
      const vs = textoVence(s.fechaLimite, s.hora);
      const hecha = s.estado === 'completada';
      return `<div class="fila${hecha ? ' marcado hecha' : ''}" data-ir="tarea/${esc(s.id)}" tabindex="0" role="link"><button class="marcar" data-sub="${esc(s.id)}" data-version="${s.version}" aria-label="${hecha ? 'Completada' : 'Dar por terminada'}: ${esc(s.titulo)}" ${hecha ? 'disabled' : ''}>${check}</button>
        <div class="cuerpo"><div class="titulo">${esc(s.titulo)}</div><div class="meta">${s.estado !== 'pendiente' ? chipEstado(s.estado) : ''}${vs.texto ? `<span class="${vs.vencida ? 'rojo' : ''}">${esc(vs.texto)}</span>` : ''}</div></div></div>`;
    }).join('')}</div>` : '<p class="nota-suave">Divide la tarea en partes: el avance subirá con cada una. La tarea madre no se cierra sola.</p>'}
    <form class="agregar" data-form-sub hidden><input name="titulo" maxlength="200" placeholder="Nueva subtarea…" aria-label="Nueva subtarea"><button class="btn suave" type="submit">${ico('mas')}Agregar</button></form>`) : '';

  const subBanda = [nombreEsp ? `<span>${esc(nombreEsp)}</span>` : '', total ? `<b>${hechos} de ${total}</b>` : '',
    v.texto ? `<span class="${v.vencida ? 'dt-vencida' : ''}">${esc(v.texto)}</span>` : ''].filter(Boolean).join('<span aria-hidden="true">·</span>');
  cont.innerHTML = `<article class="dt" ${attr}>
    <header class="banda solapa dt-banda">
      <div class="banda-fila"><span class="pildora-cat con-texto dt-cat">${esc(colorDeTarea(t)[1])}</span>
        <div class="derecha">${menu.length ? `<button class="btn-icono" type="button" data-menu aria-label="Más acciones" aria-haspopup="dialog" title="Más acciones">${ico('mas-opc')}</button>` : ''}
          <button class="btn claro dt-cerrar" type="button" data-volver>Cerrar</button></div></div>
      <h1 class="dt-titulo">${esc(t.titulo)}</h1>
      ${subBanda ? `<p class="banda-sub">${subBanda}</p>` : ''}
      ${total ? `<div class="barra-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${hechos} de ${total} ${usaSub ? 'partes' : 'pasos'} hechos (${pct} %)"><i style="width:${pct}%"></i></div>` : ''}
    </header>
    <div class="dt-cuerpo">
      ${htmlDentro}
      ${t.estado === 'bloqueada' && t.motivoEstado ? `<p class="nota-aviso">${ico('aviso')}<span>${esc(t.motivoEstado)}</span></p>` : ''}
      <div class="dt-acciones" role="group" aria-label="Acciones principales"></div>

      <details class="dt-mas" data-mas-detalles${abiertoMas.has(id) ? ' open' : ''}><summary><span>Más detalles${comentarios.length ? ` · ${plural(comentarios.length, 'comentario', 'comentarios')}` : ''}</span><span class="dt-chev" aria-hidden="true">${ico('abajo')}</span></summary>
      <div class="dt-chips">${t.estado === 'pendiente' && v.vencida ? chipEstado('vencida') : chipEstado(t.estado)}
        ${chipPrioridad(t.prioridad, 'Prioridad ') || `<span class="etq-discreta">Prioridad ${esc(PRIORIDAD_TEXTO[t.prioridad]?.[0] ?? 'normal')}</span>`}
        <span class="etq-discreta dt-fecha${v.vencida ? ' rojo' : ''}">${ico('cal')}${esc(v.texto || 'Sin fecha')}</span>
        ${t.esObligatoria ? `<span class="etq-discreta">${ico('candado')}Fecha fija</span>` : ''}
        ${compartida ? `<span class="etq-discreta">${ico('grupos')}Compartida</span>` : ''}
        ${t.requiereAprobacion ? `<span class="etq-discreta">${ico('sello')}Pide aprobación</span>` : ''}</div>
      ${t.descripcion ? sec('descripcion', 'Descripción', `<p class="dt-texto">${esc(t.descripcion)}</p>`) : ''}
      ${htmlResp}
      ${sec('grupo', 'Grupo y proyecto', `<div class="grupo-filas dt-datos">
        <div class="dt-dato"><span>Espacio</span><b class="punto${esp?.esPersonal ? ' p-personal' : ''}">${esc(nombreEsp || 'Sin espacio')}</b></div>
        ${t.equipoId ? '<div class="dt-dato" data-equipo><span>Equipo</span><b>…</b></div>' : ''}
        ${t.tareaPadreId ? `<a class="dt-dato dt-enlace" href="#tarea/${esc(t.tareaPadreId)}" data-madre><span>Parte de</span><b>la tarea madre</b>${ico('chev')}</a>` : ''}
      </div>`)}
      ${htmlTiempo}
      ${htmlSub}
      ${sec('dependencias', 'Dependencias', `<div class="dt-deps">${cargando('Revisando de qué depende…')}</div>`)}
      ${sec('comentarios', `Comentarios${comentarios.length ? ` <span class="cuenta">${comentarios.length}</span>` : ''}`, `${comentarios.length ? `<div class="grupo-filas">${comentarios.map((c) => `<div class="comentario">${avatar(c.autor, c.autorNombre, true)}<div><b>${esc(c.autorNombre)}</b><span class="cuando">${esc(cuando(c.creadoEn))}</span>
        ${c.tipo === 'devolucion' ? `<span class="estado e-esp">${ico('reloj')}Devuelta</span>` : ''}<p>${esc(c.texto)}</p></div></div>`).join('')}</div>` : '<p class="nota-suave">Sin comentarios todavía.</p>'}
        ${acciones.has('comentar') ? `<form class="agregar" data-comentar><input name="texto" maxlength="5000" placeholder="Escribe un comentario…" aria-label="Escribe un comentario"><button class="btn suave" type="submit">${ico('enviar')}Enviar</button></form>` : ''}`)}
      ${sec('evidencias', 'Evidencias', `<div class="vacio chico dt-evid">${ico('foto')}<p class="vacio-t">Todavía no se pueden adjuntar fotos ni archivos</p>
        <p class="vacio-x">Llegará en una próxima versión. Por ahora, describe la prueba en un comentario.</p></div>`)}
      <details class="dt-sec dt-historial" data-historial><summary><h2>Historial</h2><span class="dt-chev" aria-hidden="true">${ico('abajo')}</span></summary><div class="grupo-filas lista-historial">${cargando()}</div></details>
      </details>
    </div>
  </article>`;

  // Volver: a donde estaba (Ahora, Tareas o el calendario)
  cont.querySelector('[data-volver]').onclick = () => app.volver('tareas');

  // Acciones principales
  const zona = cont.querySelector('.dt-acciones');
  if (cerrada) {
    zona.innerHTML = `<span class="pista">${t.estado === 'completada' ? `${ico('check')}Terminada.` : 'Cancelada.'}</span>${acciones.has('reabrir') ? `<button class="btn sec" data-reabrir>${ico('refrescar')}Reabrir</button>` : ''}`;
  } else {
    const trabajando = t.estado === 'en_progreso';
    const terminarPrim = listo && (trabajando || !acciones.has('trabajar'));
    const pista = listo ? (total ? 'Todo listo. Ciérrala cuando lo confirmes.' : 'Ciérrala cuando la termines.')
      : puedeForzar ? `Va en ${pct} %. Puedes cerrarla antes con un motivo.` : `Va en ${pct} %. «Dar por terminada» se activa al 100 %.`;
    zona.innerHTML = `<span class="pista">${esc(pista)}</span>
      ${acciones.has('trabajar') ? `<a class="btn ${terminarPrim ? 'sec' : 'prim'}" href="#ejecucion/${esc(t.id)}">${ico('play')}${trabajando ? 'Seguir' : 'Comenzar'}</a>` : ''}
      ${acciones.has('cambiar_estado') ? `<button class="btn ${terminarPrim ? 'prim' : 'sec'} btn-terminar" data-terminar ${r.puedeTerminar ? '' : 'disabled'}>${ico('check')}Dar por terminada</button>` : ''}`;
    if (!zona.querySelector('.btn')) zona.innerHTML = '<span class="pista">Solo sus responsables pueden trabajar en ella.</span>';
  }

  const recargar = async () => { await app.cambio(); await pintar(cont, app, id); };
  const accion = (fn) => async (ev) => {
    ev.stopPropagation();
    const b = ev.currentTarget;
    b.disabled = true;
    try { await fn(b); } catch (e) { app.aviso(e, 'error'); b.disabled = false; }
  };
  const terminar = async (motivo) => {
    if (t.requiereAprobacion) { await app.datos.solicitarAprobacion(t.id); app.aviso('Enviada para aprobación. Te avisarán si la aprueban o la devuelven.'); }
    else { await app.datos.cambiarEstado(t.id, 'completada', { version: t.version, motivo, forzar: !listo }); app.aviso('¡Terminada!'); }
    await recargar();
  };
  zona.querySelector('[data-terminar]')?.addEventListener('click', (ev) => {
    if (listo) { accion(() => terminar(null))(ev); return; }
    // Cerrar antes del 100 % es importante: se pide el motivo (queda en el historial).
    pedirMotivo(app, { titulo: 'Cerrar antes de terminar', etiqueta: `Va en ${pct} %. ¿Por qué la das por terminada?`, nota: 'El motivo queda en el historial de la tarea.', boton: 'Dar por terminada', alEnviar: (m) => terminar(m).catch((e) => app.aviso(e, 'error')) });
  });
  zona.querySelector('[data-reabrir]')?.addEventListener('click', accion(async () => { await app.datos.cambiarEstado(t.id, 'en_progreso', { version: t.version }); app.aviso('Reabierta.'); await recargar(); }));
  cont.querySelectorAll('[data-paso]').forEach((b) => b.addEventListener('click', accion(async () => { await app.datos.marcarPaso(b.dataset.paso, b.dataset.hecho !== 'true'); await recargar(); })));
  cont.querySelectorAll('[data-sub]').forEach((b) => b.addEventListener('click', accion(async () => {
    await app.datos.cambiarEstado(b.dataset.sub, 'completada', { version: Number(b.dataset.version) || null });
    app.aviso('Subtarea terminada.');
    await recargar();
  })));
  // Por dentro: ver lo hecho, y agregar uno por uno con Enter (el campo queda listo para el siguiente).
  cont.querySelector('[data-ver-hechas]')?.addEventListener('click', (ev) => {
    const b = ev.currentTarget;
    const abrir = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(abrir));
    cont.querySelector('.dt-hechas').hidden = !abrir;
    b.firstChild.textContent = abrir ? 'Ocultar lo hecho' : `Ver ${palabraHechos}`;
  });
  const fR = cont.querySelector('[data-rapido]');
  if (fR) {
    fR.onsubmit = async (ev) => {
      ev.preventDefault();
      const texto = fR.texto.value.trim();
      if (!texto) { fR.texto.focus(); return; }
      fR.texto.value = '';
      try {
        if (modoSub) await app.datos.crearTarea({ espacioId: t.espacioId, titulo: texto, esPersonal: Boolean(esp?.esPersonal), datos: { tareaPadreId: t.id, categoria: t.categoria ?? undefined } });
        else await app.datos.agregarPaso(t.id, texto);
        enfocarRapido = t.id;
        await recargar();
      } catch (e) { app.aviso(e, 'error'); fR.texto.value = texto; fR.texto.focus(); }
    };
    if (enfocarRapido === t.id || app._abrirParaAgregar === t.id) { enfocarRapido = null; app._abrirParaAgregar = null; fR.texto.focus(); }
  }
  const mas = cont.querySelector('[data-mas-detalles]');
  mas.addEventListener('toggle', () => { if (mas.open) abiertoMas.add(id); else abiertoMas.delete(id); });

  const fSub = cont.querySelector('[data-form-sub]');
  if (fSub) fSub.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!fSub.titulo.value.trim()) { fSub.titulo.focus(); return; }
    try {
      await app.datos.crearTarea({ espacioId: t.espacioId, titulo: fSub.titulo.value, esPersonal: Boolean(esp?.esPersonal), datos: { tareaPadreId: t.id, categoria: t.categoria ?? undefined } });
      app.aviso('Subtarea agregada.');
      await recargar();
    } catch (e) { app.aviso(e, 'error'); }
  };
  const fCom = cont.querySelector('[data-comentar]');
  if (fCom) fCom.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!fCom.texto.value.trim()) { fCom.texto.focus(); return; }
    try { await app.datos.comentar(t.id, fCom.texto.value); await recargar(); } catch (e) { app.aviso(e, 'error'); }
  };

  // Menú «⋯»: acciones secundarias en una hoja
  cont.querySelector('[data-menu]')?.addEventListener('click', () => {
    app.hoja(`<div class="hoja-cab"><h2>Más acciones</h2></div><div class="opciones">${menu.map(([k, titulo, sub, icono]) => `<button class="opcion" data-op="${k}"><span class="ico ic-tarea">${ico(icono)}</span><span><b>${esc(titulo)}</b><small>${esc(sub)}</small></span><span class="chev" aria-hidden="true">${ico('chev')}</span></button>`).join('')}</div>
      <div class="hoja-pie"><button class="btn sec" data-cerrar-hoja>Cerrar</button></div>`, (h) => {
      h.querySelectorAll('[data-op]').forEach((b) => {
        b.onclick = () => {
          const op = b.dataset.op;
          if (op === 'editar') hojaEditar(app, t, recargar);
          else if (op === 'asignar') hojaAsignar(app, t, acciones, recargar);
          else if (op === 'subtarea') {
            app.cerrarHoja();
            const campo = fSub ?? fR; // si la tarea ya avanza con subtareas, se agregan arriba, en el campo rápido
            if (fSub) { mas.open = true; fSub.hidden = false; }
            campo.scrollIntoView({ block: 'center' });
            (campo.titulo ?? campo.texto).focus();
          }
        };
      });
    });
  });

  // Historial (se lee al abrirlo)
  const hist = cont.querySelector('[data-historial]');
  hist.addEventListener('toggle', async () => {
    if (!hist.open || hist.dataset.listo) return;
    hist.dataset.listo = '1';
    const lista = hist.querySelector('.lista-historial');
    try {
      const h = await app.datos.historial(t.id);
      lista.innerHTML = h.length ? h.map((x) => `<div class="comentario">${avatar(x.actor, x.actorNombre, true)}<div><b>${esc(x.actorNombre)}</b><span class="cuando">${esc(cuando(x.cuando))}</span><p>${esc(describir(x))}</p></div></div>`).join('')
        : '<p class="nota-suave">Sin cambios registrados.</p>';
    } catch (e) { lista.innerHTML = `<p class="nota-suave">${esc(e.message)}</p>`; }
  });

  // Lo que se lee aparte: dependencias, equipo y tarea madre (si falla, se dice sin inventar nada)
  const deps = cont.querySelector('.dt-deps');
  try {
    const b = await app.datos.bloqueosDe(t.id);
    deps.innerHTML = b.length
      ? `<p class="nota dt-nota-deps">${ico('candado')}Espera a que terminen:</p><div class="grupo-filas">${b.map((x) => {
        const vx = textoVence(x.fechaLimite, null);
        return `<div class="fila-c" data-ir="tarea/${esc(x.tareaId)}" tabindex="0" role="link"><div class="cuerpo"><div class="titulo">${esc(x.titulo)}</div>
          <div class="meta">${chipEstado(x.estado)}${vx.texto ? `<span class="${vx.vencida ? 'rojo' : ''}">${esc(vx.texto)}</span>` : ''}</div></div><span class="chev" aria-hidden="true">${ico('chev')}</span></div>`;
      }).join('')}</div>`
      : '<p class="nota-suave">No depende de ninguna otra tarea pendiente.</p>';
  } catch { deps.innerHTML = '<p class="nota-suave">No se pudo revisar ahora (sin conexión).</p>'; }
  const eq = cont.querySelector('[data-equipo] b');
  if (eq) {
    try { eq.textContent = (await app.datos.equipos(t.espacioId)).find((x) => x.id === t.equipoId)?.nombre ?? 'Un equipo del grupo'; } catch { eq.textContent = 'Un equipo del grupo'; }
  }
  const madre = cont.querySelector('[data-madre] b');
  if (madre) {
    try { const m = await app.datos.tarea(t.tareaPadreId); if (m?.titulo) madre.textContent = m.titulo; } catch { /* se queda «la tarea madre» */ }
  }
}

/** Una línea del historial en palabras sencillas. */
export function describir(h) {
  const a = h.antes ?? {}, d = h.despues ?? {};
  if (h.tabla === 'tareas') {
    if (h.accion === 'INSERT') return `Creó la tarea${d.titulo ? ` «${d.titulo}»` : ''}.`;
    if (d.estado && d.estado !== a.estado) return `Cambió el estado a «${ESTADO_TEXTO[d.estado]?.[0] ?? d.estado}».`;
    if (d.fecha_limite !== undefined && d.fecha_limite !== a.fecha_limite) return `Cambió la fecha a ${d.fecha_limite ?? 'sin fecha'}.`;
    if (d.prioridad && d.prioridad !== a.prioridad) return `Cambió la prioridad a ${PRIORIDAD_TEXTO[d.prioridad]?.[0] ?? d.prioridad}.`;
    if (d.titulo && d.titulo !== a.titulo) return `Cambió el título a «${d.titulo}».`;
    return 'Editó la tarea.';
  }
  if (h.tabla === 'asignaciones') return h.accion === 'INSERT' ? `Asignó un responsable (${PAPELES[d.papel] ?? d.papel ?? ''}).` : d.retirada_en ? 'Quitó un responsable.' : 'Cambió un responsable.';
  if (h.tabla === 'comentarios') return 'Comentó.';
  if (h.tabla === 'pasos_tarea') return h.accion === 'INSERT' ? `Agregó el paso «${d.texto ?? ''}».` : d.hecho ? `Marcó el paso «${d.texto ?? a.texto ?? ''}».` : 'Cambió un paso.';
  if (h.tabla === 'aprobaciones') return d.estado === 'aprobada' ? 'La aprobó.' : d.estado === 'devuelta' ? 'La devolvió.' : 'Pidió aprobación.';
  if (h.tabla === 'partes_tarea') return 'Marcó su parte.';
  return 'Hizo un cambio.';
}

export async function hojaAsignar(app, t, acciones, recargar) {
  const gente = await app.datos.integrantes(t.espacioId);
  const papeles = [['principal', 'Principal'], ['secundario', 'Secundario'], ['colaborador', 'Colaborador']];
  if (acciones.has('asignar_supervision')) papeles.push(['supervisor', 'Supervisor'], ['aprobador', 'Aprobador']);
  app.hoja(`<div class="hoja-cab"><h2>Agregar responsable</h2></div><form class="form-hoja">
    <label class="campo"><span>Persona</span><select name="persona">${gente.filter((g) => g.nivel >= 20).map((g) => `<option value="${esc(g.usuarioId)}">${esc(g.nombre)}</option>`).join('')}</select></label>
    <label class="campo"><span>Papel</span><select name="papel">${papeles.map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit">Asignar</button></div></form>`, (h) => {
    h.querySelector('form').onsubmit = async (ev) => {
      ev.preventDefault();
      try { await app.datos.asignar(t.id, 'persona', ev.target.persona.value, ev.target.papel.value); app.cerrarHoja(); app.aviso('Responsable agregado.'); await recargar(); } catch (e) { app.aviso(e, 'error'); }
    };
  });
}

/** Cambios a mandar al editar (solo lo que cambió). Sin pantalla: se prueba solo. */
export function cambiosDeEdicion(t, estado, { titulo, descripcion }) {
  const c = {};
  if (titulo.trim() !== t.titulo) c.titulo = titulo.trim();
  if ((descripcion.trim() || null) !== (t.descripcion ?? null)) c.descripcion = descripcion.trim() || null;
  if ((estado.fecha || null) !== (t.fechaLimite ?? null)) c.fechaLimite = estado.fecha || null;
  const hora = estado.fecha && estado.hora ? `${estado.hora}:00` : null;
  if (hora !== (t.hora ? String(t.hora).slice(0, 8) : null)) c.hora = hora;
  if (estado.prioridad !== t.prioridad) c.prioridad = estado.prioridad;
  if ((estado.categoria || null) !== (t.categoria ?? null)) c.categoria = estado.categoria || null;
  if (estado.duracion > 0 && estado.duracion !== t.duracionEstimadaMin) c.duracionEstimadaMin = estado.duracion;
  return c;
}

/** Editar: solo se escriben el título y el detalle; lo demás son chips de un toque (como al crear). */
function hojaEditar(app, t, recargar) {
  const estado = { fecha: t.fechaLimite ?? '', hora: String(t.hora ?? '').slice(0, 5), prioridad: t.prioridad ?? 'normal', categoria: t.categoria ?? '', duracion: t.duracionEstimadaMin ?? null };
  app.hoja(`<div class="hoja-cab"><h2>Editar tarea</h2></div><form class="form-hoja cr" novalidate>
    <label class="campo"><span>Título</span><input name="titulo" value="${esc(t.titulo)}" maxlength="200" required enterkeyhint="done"></label>
    <label class="campo"><span>Detalle</span><textarea name="descripcion" rows="3" maxlength="10000">${esc(t.descripcion ?? '')}</textarea></label>
    ${chipsFecha(estado.fecha)}
    ${chipsHora(estado.hora, Boolean(estado.fecha))}
    ${chipsPrioridad(estado.prioridad)}
    ${chipsCategoria(estado.categoria, 'Categoría')}
    ${chipsDuracion(estado.duracion)}
    <p class="error" role="alert" hidden></p>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit">${ico('check')}Guardar</button></div></form>`, (h) => {
    const f = h.querySelector('form');
    enlazarChips(h, estado, (nombre) => { if (nombre === 'fecha') ajustarAFecha(h, estado); });
    f.descripcion.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) f.requestSubmit(); });
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const err = f.querySelector('.error');
      if (!f.titulo.value.trim()) { err.textContent = 'El título no puede quedar vacío.'; err.hidden = false; f.titulo.focus(); return; }
      const cambios = cambiosDeEdicion(t, estado, { titulo: f.titulo.value, descripcion: f.descripcion.value });
      if (!Object.keys(cambios).length) { app.cerrarHoja(); return; }
      try { await app.datos.editarTarea(t.id, t.version, cambios); app.cerrarHoja(); app.aviso('Guardado.'); await recargar(); } catch (e) { app.aviso(e, 'error'); if (e.code === 'PT409') { app.cerrarHoja(); await recargar(); } }
    };
  });
}
