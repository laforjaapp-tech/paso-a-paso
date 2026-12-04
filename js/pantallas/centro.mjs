// Ahora — Centro de Ejecución (pantalla principal): «¿Qué debo hacer ahora?» con el motor ESTRATEGA.
// Orden de lectura (jerarquía): A) saludo y jornada · B) la acción principal · C) indicadores pequeños
// · D) lista de ejecución (Primero / Después / Bloqueadas / Para delegar / Por aprobar) · E) avance.
import { ico, filaCentro, seccion, vacio, chipNivel, colorCat, cargando, miniMedidor } from '../componentes.mjs';
import { esc, fechaLarga, minutosTexto, textoVence, plural } from '../util.mjs';
import { calcularCentro, responderOrden } from '../estratega-app.mjs';
import { tarjetaPropuesta } from '../propuesta-ui.mjs';
import { abrir as abrirCrear } from './crear.mjs';
import { enfocar as enfocarTareas } from './tareas.mjs';
import { pendientes as pendientesDeAyer, hoyLocal } from '../datos-arrastre.mjs';
import { sumarDias } from '../util.mjs';

const saludoHora = (d) => (d.getHours() < 12 ? 'Buenos días' : d.getHours() < 19 ? 'Buenas tardes' : 'Buenas noches');
const ABIERTA = new Set(['pendiente', 'en_progreso', 'en_espera', 'bloqueada']);

export async function pintar(cont, app) {
  const hoy = new Date();
  const nombre = (app.perfil?.nombre ?? '').split(/\s+/)[0];
  cont.innerHTML = `<div class="pagina-ahora">
    <header class="cabeza cabeza-ahora"><div class="titulos"><p class="fecha">${esc(fechaLarga(hoy))}</p>
      <h1>${esc(saludoHora(hoy))}${nombre ? `, ${esc(nombre)}` : ''}</h1><p class="resumen-dia"></p></div>
      <button class="btn suave btn-estratega" type="button" data-estratega aria-label="Estratega" aria-expanded="false" aria-controls="panel-estratega" hidden>${ico('estratega')}<span>Estratega</span></button>
      ${app.botonPerfil()}</header>
    <div class="cuerpo-centro">${cargando('El Estratega está revisando tus pendientes…')}</div></div>`;
  const pedirCuentas = app.datos.conteos(hoy).catch(() => ({})); // a la vez que el motor; sin conexión y sin copia: las del motor
  const estado = await app.estadoMotor();
  const c = calcularCentro(estado, hoy);
  const cuentas = await pedirCuentas;
  const cuerpo = cont.querySelector('.cuerpo-centro');
  const total = c.resumen.pendientes;
  const resumenDia = cont.querySelector('.resumen-dia');

  // ── Vacío: invita a empezar, sin datos inventados ──
  if (!estado.tareas.length && !c.porAprobar.length) {
    resumenDia.textContent = 'Tu espacio está listo para que pongas lo tuyo.';
    cuerpo.innerHTML = `${vacio('brujula', 'Empieza por tu primera tarea', 'Escribe algo que tengas que hacer. El Estratega te dirá qué hacer primero y te guiará paso a paso.',
      `<button class="btn prim" data-crear>${ico('mas')}Crear mi primera tarea</button><a class="btn sec" href="#grupos">${ico('grupos')}Crear o unirme a un grupo</a>`)}`;
    cuerpo.querySelector('[data-crear]').onclick = () => abrirCrear(app, 'tarea');
    return;
  }

  // ── Seguimiento: aviso compacto SOLO si quedaron pendientes de días anteriores sin resolver ──
  let sgHTML = '';
  try {
    const { filas } = await pendientesDeAyer({ ahora: hoy });
    if (filas.length) {
      const deAyer = filas.every((f) => f.fechaCorte === hoyLocal(sumarDias(hoy, -1)));
      sgHTML = `<a class="sg-aviso" href="#seguimiento">${ico('arrastre')}<span>Te ${filas.length === 1 ? 'quedó' : 'quedaron'} <b>${esc(plural(filas.length, 'pendiente', 'pendientes'))}</b> ${deAyer ? 'de ayer' : 'de días anteriores'}</span><span class="sg-revisar">Revisar${ico('chev')}</span></a>`;
    }
  } catch { /* sin seguimiento (sin red y sin copia, o la nube aún sin 0007): no se muestra nada */ }

  // ── A) Jornada en una línea + acceso al Estratega ──
  const vencidas = cuentas.vencidas ?? c.resumen.atrasadas;
  resumenDia.innerHTML = `Tienes <b>${esc(plural(total, 'pendiente', 'pendientes'))}</b>${vencidas ? ` y <b class="rojo">${esc(plural(vencidas, 'vencida', 'vencidas'))}</b>` : ''}. Vamos una por una.`;
  const btnEstratega = cont.querySelector('[data-estratega]');
  btnEstratega.hidden = false;

  // ── B) Acción principal ──
  const rec = c.recomendada;
  const recHTML = rec ? (() => {
    const { attr, chip } = colorCat(rec.tarea);
    const v = textoVence(rec.tarea.fechaLimite, rec.tarea.hora, hoy);
    const esp = app.espaciosPorId().get(rec.tarea.espacioId);
    return `<article class="recomendada" ${attr} data-recomendada="${esc(rec.tarea.id)}">
      <p class="rec-etq">Empieza por esta</p>
      <h3 class="rec-titulo">${esc(rec.tarea.titulo)}</h3>
      <p class="rec-porque">${ico('idea')}<span>${esc(rec.porque)}</span></p>
      <div class="meta">${chip}${esp && !esp.esPersonal ? `<span class="punto">${esc(esp.nombre)}</span>` : ''}${chipNivel(rec.nivel)}
        ${v.texto ? `<span class="${v.vencida ? 'rojo' : ''}">${esc(v.texto)}</span>` : ''}<span>${ico('reloj')}${esc(minutosTexto(rec.minutos))}</span></div>
      <div class="rec-acciones"><a class="btn sec" href="#tarea/${esc(rec.tarea.id)}">Ver detalle</a>
        <a class="btn prim grande" href="#ejecucion/${esc(rec.tarea.id)}">${ico('play')}Comenzar</a></div></article>`;
  })() : `<article class="recomendada sin-tarea"><p class="rec-etq">Por ahora</p><h3 class="rec-titulo">${esc(c.porqueSinTarea ?? 'Nada pendiente')}</h3>
      <div class="rec-acciones"><button class="btn sec" data-crear>${ico('mas')}Crear tarea</button></div></article>`;

  // ── C) Indicadores pequeños que llevan a la lista filtrada ──
  const yo = estado.usuarioId;
  const enProgreso = estado.tareas.filter((t) => t.estado === 'en_progreso' && (t.esMia || t.responsables?.includes(yo))).length;
  const indicadores = [
    ['todo', 'Pendientes', total],
    ['vencidas', 'Vencidas', vencidas, 'rojo'],
    ['hoy', 'Para hoy', cuentas.hoy ?? 0],
    ['proximas', 'Próximas', cuentas.proximas >= 200 ? '200+' : (cuentas.proximas ?? 0)],
    ['en_progreso', 'En progreso', enProgreso],
  ].map(([foco, texto, n, tono]) => `<a class="indicador${n ? '' : ' cero'}${n && tono ? ` ${tono}` : ''}" href="#tareas" data-foco="${foco}"><b>${esc(String(n))}</b><span>${texto}</span></a>`).join('');

  // ── D) Lista de ejecución ──
  const sec = (titulo, filas, opts) => (filas.length ? seccion(titulo, filas.length, filas.join(''), opts) : '');
  const comenzar = (t) => `<a class="btn-icono comenzar" href="#ejecucion/${esc(t.id)}" aria-label="Comenzar «${esc(t.titulo)}»" title="Comenzar">${ico('play')}</a>`;
  const conDuracion = (f) => (f.minutos ? `<span>${esc(minutosTexto(f.minutos))}</span>` : '');
  const primero = c.despues.map((f) => filaCentro(f, { meta: conDuracion(f), derecha: comenzar(f.tarea) }));
  const vistos = new Set();
  const despues = [...c.prioritarias, ...c.porVencer].filter((f) => !vistos.has(f.tarea.id) && vistos.add(f.tarea.id)).map((f) => {
    const v = textoVence(f.tarea.fechaLimite, f.tarea.hora, hoy);
    return filaCentro(f, { meta: `${chipNivel(f.nivel)}${v.texto ? `<span class="${v.vencida ? 'rojo' : ''}">${esc(v.texto)}</span>` : ''}${conDuracion(f)}` });
  });
  const bloqueadas = c.bloqueadas.map((f) => filaCentro(f, { meta: `<span class="estado e-bloq">${ico('candado')}${esc(f.razon)}</span>`, derecha: `<a class="btn sec" href="#tarea/${esc(f.tarea.id)}">Ver</a>` }));
  const delegar = c.paraDelegar.map((d, n) => filaCentro({ tarea: d.tarea }, {
    meta: `<span>Sugerido: ${esc(d.persona.nombre)}${d.persona.razones?.[0] ? ` · ${esc(d.persona.razones[0].replace(/^«[^»]*» → [^:]*: /, ''))}` : ''}</span>`,
    derecha: `<button class="btn suave" data-delegar="${n}">Delegar</button>`,
  }));
  const aprobar = c.porAprobar.map((t) => filaCentro({ tarea: { ...t, id: t.tareaId } }, { meta: `<span class="estado e-aprob">${ico('sello')}Pide tu visto bueno</span>`, derecha: `<a class="btn sec" href="#tarea/${esc(t.tareaId)}">Revisar</a>` }));
  const lista = [sec('Primero', primero), sec('Después', despues), sec('Bloqueadas', bloqueadas), sec('Para delegar', delegar), sec('Por aprobar', aprobar, { roja: false })].join('');

  // ── E) Avance (lo que existe en los datos: tareas con pasos o partes) ──
  const avance = estado.tareas.filter((t) => ABIERTA.has(t.estado) && (t.esMia || t.responsables?.includes(yo)))
    .map((t) => {
      const total = t.pasos?.length || t.partesTotal || 0;
      const hechas = t.pasos?.length ? t.pasos.filter((p) => p.hecho).length : (t.partesHechas ?? 0);
      return { t, total, hechas, pct: total ? Math.round((hechas / total) * 100) : 0 };
    })
    .filter((x) => x.total).sort((a, b) => b.pct - a.pct).slice(0, 5);
  const avanceHTML = avance.length
    ? `<div class="grupo-filas">${avance.map(({ t, total, hechas, pct }) => {
      const { attr } = colorCat(t);
      return `<div class="fila-avance" ${attr} data-ir="tarea/${esc(t.id)}" tabindex="0" role="link"><div class="titulo">${esc(t.titulo)}</div>${miniMedidor(hechas, total, pct)}</div>`;
    }).join('')}</div>`
    : vacio('supervision', 'Sin avance que medir todavía', 'Divide una tarea en pasos y aquí verás cuánto le falta a cada una.');

  cuerpo.innerHTML = `
    <div class="panel-estratega" id="panel-estratega" hidden>
      <form class="agregar orden" role="search" aria-label="Dile al Estratega">
        ${ico('estratega')}
        <input name="orden" type="text" placeholder="Dile al Estratega… (p. ej. «tengo 2 horas»)" aria-label="Dile al Estratega" autocomplete="off">
        ${'webkitSpeechRecognition' in window || 'SpeechRecognition' in window ? `<button class="btn-icono" type="button" data-voz aria-label="Dictar">${ico('micro')}</button>` : ''}
        <button class="btn suave" type="submit">${ico('enviar')}<span class="solo-ancho">Decir</span></button></form>
      <div class="respuesta-orden" aria-live="polite"></div></div>
    <div class="rejilla-ahora">
      <section class="ahora" aria-labelledby="t-ahora">
        <div class="ahora-cab"><h2 id="t-ahora">¿Qué debo hacer ahora?</h2>
          <button class="btn fantasma" type="button" data-ahora>${ico('refrescar')}<span class="solo-ancho">Volver a preguntar</span></button></div>
        ${sgHTML}${recHTML}
        ${c.avisos.length ? `<p class="nota-aviso">${ico('aviso')}<span>${esc(c.avisos[0])}</span></p>` : ''}
      </section>
      <nav class="indicadores" aria-label="Resumen de actividad">${indicadores}</nav>
      <div class="lista-ejecucion">${lista || vacio('check', 'Nada más en la fila', 'Cuando termines la recomendada, aquí verás lo que sigue.').replace('class="vacio"', 'class="vacio chico"')}</div>
      <section class="avance" aria-labelledby="t-avance"><div class="seccion-cab"><h2 id="t-avance">Avance</h2></div>
        ${avanceHTML.replace('class="vacio"', 'class="vacio chico"')}</section>
    </div>`;

  // Estratega: se abre desde el encabezado.
  const panel = cuerpo.querySelector('.panel-estratega');
  const abrirEstratega = (abrir = panel.hidden) => {
    panel.hidden = !abrir;
    btnEstratega.setAttribute('aria-expanded', String(abrir));
    btnEstratega.classList.toggle('activo', abrir);
    if (abrir) panel.querySelector('input').focus();
  };
  btnEstratega.onclick = () => abrirEstratega();

  // «¿Qué debo hacer ahora?»: vuelve a preguntar al motor con los datos más nuevos.
  cuerpo.querySelector('[data-ahora]').onclick = async () => {
    await app.cambio();
    await pintar(cont, app);
    cont.querySelector('.recomendada')?.classList.add('resaltar');
  };
  cuerpo.querySelector('[data-crear]')?.addEventListener('click', () => abrirCrear(app, 'tarea'));
  cuerpo.querySelectorAll('[data-foco]').forEach((a) => { a.onclick = () => enfocarTareas(a.dataset.foco); });
  cuerpo.querySelectorAll('[data-delegar]').forEach((b) => {
    b.onclick = () => {
      const d = c.paraDelegar[+b.dataset.delegar];
      app.hoja('<div class="hoja-cab"><h2>Delegar</h2></div><div class="lugar-propuesta"></div>', (h) => {
        tarjetaPropuesta(h.querySelector('.lugar-propuesta'), app, {
          propuestas: [d.propuesta], estado,
          alTerminar: async () => { app.cerrarHoja(); await pintar(cont, app); },
        });
      });
    };
  });
  conectarOrden(cuerpo, app, estado, cont, () => abrirEstratega(true));
}

/** Campo «Dile al Estratega…»: entiende la orden y muestra la respuesta; si trae propuesta, se decide aquí. */
function conectarOrden(cuerpo, app, estado, cont, mostrarPanel) {
  const f = cuerpo.querySelector('form.orden');
  const salida = cuerpo.querySelector('.respuesta-orden');
  const responder = (texto) => {
    if (!texto.trim()) return;
    if (cuerpo.querySelector('.panel-estratega').hidden) mostrarPanel();
    const r = responderOrden(estado, texto, new Date());
    salida.innerHTML = `<div class="estratega respuesta"><div class="cab">${ico('estratega')}${esc(r.titulo)}</div>
      ${r.lineas.map((l) => `<p>${esc(l)}</p>`).join('')}
      ${r.opciones ? `<div class="botones">${r.opciones.slice(0, 8).map((o) => `<button class="btn sec" data-ejemplo="${esc(o.ejemplo)}">${esc(o.ejemplo)}</button>`).join('')}</div>` : ''}
      <div class="lugar-propuesta"></div></div>`;
    salida.querySelectorAll('[data-ejemplo]').forEach((b) => { b.onclick = () => { f.orden.value = b.dataset.ejemplo; responder(b.dataset.ejemplo); }; });
    if (r.propuesta) tarjetaPropuesta(salida.querySelector('.lugar-propuesta'), app, { propuestas: [r.propuesta], estado, alTerminar: () => pintar(cont, app) });
  };
  f.onsubmit = (ev) => { ev.preventDefault(); responder(f.orden.value); };
  const voz = f.querySelector('[data-voz]');
  if (voz) {
    voz.onclick = () => {
      const R = window.SpeechRecognition || window.webkitSpeechRecognition;
      const rec = new R();
      rec.lang = 'es-DO';
      rec.onresult = (e) => { const t = e.results[0][0].transcript; f.orden.value = t; responder(t); };
      rec.onerror = () => app.aviso('No se pudo escuchar. Escríbelo, por favor.', 'error');
      rec.start();
      app.aviso('Te escucho…');
    };
  }
}
