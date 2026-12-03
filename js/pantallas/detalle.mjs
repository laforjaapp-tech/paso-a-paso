// Detalle de tarea: responsables, medidor, pasos, subtareas, comentarios e historial.
// «Dar por terminada» es un botón aparte: se activa al 100 % o para quien tenga permiso.
import { ico, avatar, chipEstado, chipPrioridad, medidor, vacio, cargando, colorCat } from '../componentes.mjs';
import { esc, textoVence, PAPELES, ESTADO_TEXTO, PRIORIDAD_TEXTO, CATEGORIAS_COLOR } from '../util.mjs';

const check = '<span><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span>';
const cuando = (iso) => {
  if (!iso) return '';
  const d = new Date(iso), h = new Date();
  const dias = Math.round((new Date(h.getFullYear(), h.getMonth(), h.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  return dias === 0 ? `hoy ${d.toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' })}` : dias === 1 ? 'ayer' : d.toLocaleDateString('es-DO', { day: 'numeric', month: 'short' });
};

export async function pintar(cont, app, id) {
  cont.innerHTML = cargando();
  const d = await app.datos.detalleTarea(id);
  if (!d) { cont.innerHTML = vacio('aviso', 'No se encontró la tarea', 'Puede que la hayan borrado o que ya no tengas acceso.', '<a class="btn sec" href="#tareas">Volver</a>'); return; }
  const { tarea: t, pasos, subtareas, responsables, comentarios, acciones } = d;
  const esp = app.espaciosPorId().get(t.espacioId);
  const v = textoVence(t.fechaLimite, t.hora);
  const { chip } = colorCat(t);
  const cerrada = ['completada', 'cancelada'].includes(t.estado);
  const usaSub = subtareas.length > 0 || t.partesTotal > 0;
  const hechos = usaSub ? t.partesHechas : pasos.filter((p) => p.hecho).length;
  const total = usaSub ? t.partesTotal : pasos.length;
  const pct = total ? Math.round((hechos / total) * 100) : (cerrada ? 100 : 0);
  const compartida = responsables.filter((r) => r.papeles.some((p) => ['principal', 'secundario', 'colaborador'].includes(p))).length > 1;
  const enGrupo = esp && !esp.esPersonal;

  const papelEtq = (p) => {
    const est = { principal: '', secundario: 'style="background:var(--superficie-2);color:var(--texto-2)"', aprobador: 'style="background:var(--bloq-f);color:var(--bloq)"', supervisor: 'style="background:var(--prog-f);color:var(--prog)"', colaborador: 'style="background:var(--superficie-2);color:var(--texto-2)"' }[p] ?? '';
    return `<span class="etq" ${est}>${esc(PAPELES[p] ?? p)}</span>`;
  };

  cont.innerHTML = `<div class="contenido-tarea">
    <div class="barra-sup"><a class="btn-icono atras" href="#tareas" aria-label="Volver">${ico('atras')}</a><span class="medio">Tarea</span>
      ${acciones.has('editar') ? `<button class="btn-icono" data-editar aria-label="Editar">${ico('mas-opc')}</button>` : '<span class="btn-icono" aria-hidden="true"></span>'}</div>
    <div class="migas">${chip}<span class="punto${esp?.esPersonal ? ' p-personal' : ''}">${esc(esp ? (esp.esPersonal ? 'Personal' : esp.nombre) : '')}</span></div>
    <h1 style="margin-top:6px">${esc(t.titulo)}</h1>
    <div class="datos">${chipEstado(t.estado)}${chipPrioridad(t.prioridad, 'Prioridad ')}
      ${v.texto ? `<span class="dato-fecha${v.vencida ? ' rojo' : ''}">${ico('reloj')}${esc(v.texto)}</span>` : ''}
      ${compartida ? `<span class="etq-discreta">${ico('grupos')}Compartida</span>` : ''}</div>
    ${t.estado === 'bloqueada' && t.motivoEstado ? `<p class="nota-aviso">${ico('aviso')}<span>${esc(t.motivoEstado)}</span></p>` : ''}
    ${total ? medidor(hechos, total, usaSub ? 'partes' : 'pasos') : ''}
    ${t.descripcion ? `<p class="descripcion">${esc(t.descripcion)}</p>` : ''}

    ${enGrupo ? `<div class="seccion"><div class="seccion-cab"><h2>Responsables</h2>${acciones.has('asignar_persona') ? '<button class="enlace" data-asignar>+ Agregar</button>' : ''}</div>
      ${responsables.length ? `<div class="grupo-filas">${responsables.map((r) => `<div class="persona">${avatar(r.usuarioId, r.nombre)}<div class="quien"><div class="nombre">${esc(r.nombre)}</div>
        ${r.parte ? `<div class="rol">Su parte: ${esc(r.parte)}</div>` : ''}</div>${r.papeles.map(papelEtq).join('')}</div>`).join('')}</div>`
        : '<p class="nota-suave">Sin responsable todavía.</p>'}
      <p class="modo">${ico('gente')}Modo: ${{ cualquiera: 'la termina cualquiera de los responsables', todos: 'todos deben hacer su parte', cada_uno: 'cada uno completa su parte' }[t.modoCompletar] ?? ''}</p></div>` : ''}

    ${pasos.length ? `<div class="seccion"><div class="seccion-cab"><h2>Pasos <span class="cuenta">${pasos.filter((p) => p.hecho).length} de ${pasos.length}</span></h2><a class="enlace" href="#ejecucion/${esc(t.id)}">Ir a En curso</a></div>
      <div class="grupo-filas">${pasos.map((p, n) => `<div class="fila${p.hecho ? ' marcado hecha' : ''}"><button class="marcar" data-paso="${esc(p.id)}" data-hecho="${p.hecho}" aria-label="${p.hecho ? 'Desmarcar' : 'Marcar'}" ${acciones.has('pasos') || acciones.has('trabajar') ? '' : 'disabled'}>${check}</button>
        <div class="cuerpo"><span class="paso-n">Paso ${n + 1}</span><div class="titulo">${esc(p.texto)}</div></div></div>`).join('')}</div></div>` : ''}

    <div class="seccion"><div class="seccion-cab"><h2>Subtareas${subtareas.length ? ` <span class="cuenta">${subtareas.filter((s) => s.estado === 'completada').length} de ${subtareas.length}</span>` : ''}</h2>
      ${acciones.has('crear_subtarea') && !cerrada ? '<button class="enlace" data-nueva-sub>+ Agregar</button>' : ''}</div>
      ${subtareas.length ? `<div class="grupo-filas">${subtareas.map((s) => {
        const vs = textoVence(s.fechaLimite, s.hora);
        const hecha = s.estado === 'completada';
        return `<div class="fila${hecha ? ' marcado hecha' : ''}" data-ir="tarea/${esc(s.id)}"><button class="marcar" data-sub="${esc(s.id)}" data-version="${s.version}" aria-label="${hecha ? 'Completada' : 'Dar por terminada'}" ${hecha ? 'disabled' : ''}>${check}</button>
          <div class="cuerpo"><div class="titulo">${esc(s.titulo)}</div><div class="meta">${s.estado !== 'pendiente' ? chipEstado(s.estado) : ''}${vs.texto ? `<span class="${vs.vencida ? 'rojo' : ''}">${esc(vs.texto)}</span>` : ''}</div></div></div>`;
      }).join('')}</div>` : '<p class="nota-suave">Divide la tarea en partes: el medidor avanzará con cada una.</p>'}
      <form class="agregar" data-form-sub hidden><input name="titulo" maxlength="200" placeholder="Nueva subtarea…" aria-label="Nueva subtarea"><button class="btn suave" type="submit">${ico('mas')}Agregar</button></form></div>

    <div class="seccion"><div class="seccion-cab"><h2>Comentarios</h2></div>
      ${comentarios.length ? `<div class="grupo-filas">${comentarios.map((c) => `<div class="comentario">${avatar(c.autor, c.autorNombre, true)}<div><b>${esc(c.autorNombre)}</b><span class="cuando">${esc(cuando(c.creadoEn))}</span>
        ${c.tipo === 'devolucion' ? '<span class="estado e-esp">Devuelta</span>' : ''}<p>${esc(c.texto)}</p></div></div>`).join('')}</div>` : ''}
      ${acciones.has('comentar') ? `<form class="agregar" data-comentar><input name="texto" maxlength="5000" placeholder="Escribe un comentario…" aria-label="Comentario"><button class="btn suave" type="submit">${ico('enviar')}Enviar</button></form>` : ''}</div>

    <details class="seccion historial" data-historial><summary><h2>Historial</h2></summary><div class="grupo-filas lista-historial">${cargando()}</div></details>

    <div class="pie-acciones"></div>
  </div>`;

  // Botones fijos de abajo
  const pie = cont.querySelector('.pie-acciones');
  const puedeForzar = acciones.has('forzar');
  if (cerrada) {
    pie.innerHTML = `<span class="pista">${t.estado === 'completada' ? 'Terminada' : 'Cancelada'}.</span>${acciones.has('reabrir') ? '<button class="btn sec" data-reabrir>Reabrir</button>' : ''}`;
  } else {
    const listo = !total || pct === 100;
    pie.innerHTML = `<span class="pista">${listo ? 'Todo listo. Ciérrala cuando lo confirmes.' : puedeForzar ? 'Puedes cerrarla antes del 100 % con un motivo.' : 'Se activa al llegar al 100 %'}</span>
      ${acciones.has('trabajar') ? `<a class="btn-redondo" href="#ejecucion/${esc(t.id)}" aria-label="Comenzar: abrir En curso" title="Comenzar">${ico('play')}</a>` : ''}
      ${acciones.has('cambiar_estado') ? `<button class="btn prim btn-terminar" data-terminar ${listo || puedeForzar ? '' : 'disabled'}>${ico('check')}Dar por terminada</button>` : ''}`;
  }

  const recargar = async () => { await app.cambio(); await pintar(cont, app, id); };
  const accion = (fn) => async (ev) => {
    ev.stopPropagation();
    const b = ev.currentTarget;
    b.disabled = true;
    try { await fn(b); } catch (e) { app.aviso(e, 'error'); b.disabled = false; }
  };
  pie.querySelector('[data-terminar]')?.addEventListener('click', accion(async () => {
    const listo = !total || pct === 100;
    let motivo = null;
    if (!listo) { motivo = window.prompt(`Va en ${pct} %. ¿Por qué la das por terminada?`); if (!motivo?.trim()) throw new Error('Hace falta el motivo.'); }
    if (t.requiereAprobacion) { await app.datos.solicitarAprobacion(t.id); app.aviso('Enviada para aprobación.'); }
    else { await app.datos.cambiarEstado(t.id, 'completada', { version: t.version, motivo, forzar: !listo }); app.aviso('¡Terminada!'); }
    await recargar();
  }));
  pie.querySelector('[data-reabrir]')?.addEventListener('click', accion(async () => { await app.datos.cambiarEstado(t.id, 'en_progreso', { version: t.version }); await recargar(); }));
  cont.querySelectorAll('[data-paso]').forEach((b) => b.addEventListener('click', accion(async () => { await app.datos.marcarPaso(b.dataset.paso, b.dataset.hecho !== 'true'); await recargar(); })));
  cont.querySelectorAll('[data-sub]').forEach((b) => b.addEventListener('click', accion(async () => {
    await app.datos.cambiarEstado(b.dataset.sub, 'completada', { version: Number(b.dataset.version) || null });
    await recargar();
  })));
  const fSub = cont.querySelector('[data-form-sub]');
  cont.querySelector('[data-nueva-sub]')?.addEventListener('click', () => { fSub.hidden = false; fSub.titulo.focus(); });
  fSub.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!fSub.titulo.value.trim()) return;
    try {
      await app.datos.crearTarea({ espacioId: t.espacioId, titulo: fSub.titulo.value, esPersonal: Boolean(esp?.esPersonal), datos: { tareaPadreId: t.id, categoria: t.categoria ?? undefined } });
      await recargar();
    } catch (e) { app.aviso(e, 'error'); }
  };
  const fCom = cont.querySelector('[data-comentar]');
  if (fCom) fCom.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!fCom.texto.value.trim()) return;
    try { await app.datos.comentar(t.id, fCom.texto.value); await recargar(); } catch (e) { app.aviso(e, 'error'); }
  };
  cont.querySelector('[data-asignar]')?.addEventListener('click', () => hojaAsignar(app, t, acciones, recargar));
  cont.querySelector('[data-editar]')?.addEventListener('click', () => hojaEditar(app, t, recargar));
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
  }, { once: false });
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

async function hojaAsignar(app, t, acciones, recargar) {
  const gente = await app.datos.integrantes(t.espacioId);
  const papeles = [['principal', 'Principal'], ['secundario', 'Secundario'], ['colaborador', 'Colaborador']];
  if (acciones.has('asignar_supervision')) papeles.push(['supervisor', 'Supervisor'], ['aprobador', 'Aprobador']);
  app.hoja(`<div class="hoja-cab"><h2>Agregar responsable</h2></div><form class="form-hoja">
    <label class="campo"><span>Persona</span><select name="persona">${gente.filter((g) => g.nivel >= 20).map((g) => `<option value="${esc(g.usuarioId)}">${esc(g.nombre)}</option>`).join('')}</select></label>
    <label class="campo"><span>Papel</span><select name="papel">${papeles.map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit">Asignar</button></div></form>`, (h) => {
    h.querySelector('form').onsubmit = async (ev) => {
      ev.preventDefault();
      try { await app.datos.asignar(t.id, 'persona', ev.target.persona.value, ev.target.papel.value); app.cerrarHoja(); await recargar(); } catch (e) { app.aviso(e, 'error'); }
    };
  });
}

function hojaEditar(app, t, recargar) {
  app.hoja(`<div class="hoja-cab"><h2>Editar tarea</h2></div><form class="form-hoja">
    <label class="campo"><span>Título</span><input name="titulo" value="${esc(t.titulo)}" maxlength="200" required></label>
    <label class="campo"><span>Descripción</span><textarea name="descripcion" rows="3" maxlength="10000">${esc(t.descripcion ?? '')}</textarea></label>
    <div class="dos-col"><label class="campo"><span>Fecha</span><input type="date" name="fechaLimite" value="${esc(t.fechaLimite ?? '')}"></label>
      <label class="campo"><span>Hora</span><input type="time" name="hora" value="${esc(String(t.hora ?? '').slice(0, 5))}"></label></div>
    <div class="dos-col"><label class="campo"><span>Prioridad</span><select name="prioridad">${Object.entries(PRIORIDAD_TEXTO).map(([k, [v]]) => `<option value="${k}" ${k === t.prioridad ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="campo"><span>Categoría</span><select name="categoria"><option value="">Automática</option>${CATEGORIAS_COLOR.map(([k, v]) => `<option value="${k}" ${k === t.categoria ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit">Guardar</button></div></form>`, (h) => {
    h.querySelector('form').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const cambios = {};
      if (f.titulo.value.trim() !== t.titulo) cambios.titulo = f.titulo.value.trim();
      if ((f.descripcion.value || null) !== (t.descripcion ?? null)) cambios.descripcion = f.descripcion.value || null;
      if ((f.fechaLimite.value || null) !== (t.fechaLimite ?? null)) cambios.fechaLimite = f.fechaLimite.value || null;
      const hora = f.hora.value ? `${f.hora.value}:00` : null;
      if (hora !== (t.hora ? String(t.hora).slice(0, 8) : null)) cambios.hora = f.fechaLimite.value ? hora : null;
      if (f.prioridad.value !== t.prioridad) cambios.prioridad = f.prioridad.value;
      if ((f.categoria.value || null) !== (t.categoria ?? null)) cambios.categoria = f.categoria.value || null;
      if (!Object.keys(cambios).length) { app.cerrarHoja(); return; }
      try { await app.datos.editarTarea(t.id, t.version, cambios); app.cerrarHoja(); app.aviso('Guardado.'); await recargar(); } catch (e) { app.aviso(e, 'error'); if (e.code === 'PT409') { app.cerrarHoja(); await recargar(); } }
    };
  });
}
