// Ahora — Centro de Ejecución (pantalla principal): «¿Qué debo hacer ahora?» con el motor ESTRATEGA.
import { ico, filaCentro, seccion, vacio, chipNivel, colorCat, cargando } from '../componentes.mjs';
import { esc, fechaLarga, minutosTexto, textoVence, plural } from '../util.mjs';
import { calcularCentro, responderOrden } from '../estratega-app.mjs';
import { tarjetaPropuesta } from '../propuesta-ui.mjs';
import { abrir as abrirCrear } from './crear.mjs';

const saludoHora = (d) => (d.getHours() < 12 ? 'Buenos días' : d.getHours() < 19 ? 'Buenas tardes' : 'Buenas noches');

export async function pintar(cont, app) {
  const hoy = new Date();
  const nombre = (app.perfil?.nombre ?? '').split(/\s+/)[0];
  cont.innerHTML = `<header class="cabeza"><div class="titulos"><p class="fecha">${esc(fechaLarga(hoy))}</p>
      <h1>${esc(saludoHora(hoy))}${nombre ? `, ${esc(nombre)}` : ''}</h1></div>${app.botonPerfil()}</header>
    <div class="cuerpo-centro">${cargando('El Estratega está revisando tus pendientes…')}</div>`;
  const estado = await app.estadoMotor();
  const c = calcularCentro(estado, hoy);
  const cuerpo = cont.querySelector('.cuerpo-centro');
  const total = c.resumen.pendientes;

  const orden = `<form class="agregar orden" role="search" aria-label="Dile al Estratega">
      ${ico('estratega', 'style="color:var(--estrat)"')}
      <input name="orden" type="text" placeholder="Dile al Estratega… (p. ej. «tengo 2 horas»)" aria-label="Dile al Estratega" autocomplete="off">
      ${'webkitSpeechRecognition' in window || 'SpeechRecognition' in window ? `<button class="btn-icono" type="button" data-voz aria-label="Dictar">${ico('micro')}</button>` : ''}
      <button class="btn suave" type="submit">${ico('enviar')}<span class="solo-ancho">Decir</span></button></form>
    <div class="respuesta-orden" aria-live="polite"></div>`;

  if (!estado.tareas.length && !c.porAprobar.length) {
    cuerpo.innerHTML = `<p class="saludo">Tu espacio está listo y vacío, para que pongas lo tuyo.</p>
      ${vacio('brujula', 'Empieza por tu primera tarea', 'Escribe algo que tengas que hacer. El Estratega te dirá qué hacer primero y te guiará paso a paso.',
        `<button class="btn prim" data-crear>${ico('mas')}Crear mi primera tarea</button>`)}
      <div class="atajos-vacio"><a class="btn sec" href="#grupos">${ico('grupos')}Crear o unirme a un grupo</a></div>`;
    cuerpo.querySelector('[data-crear]').onclick = () => abrirCrear(app, 'tarea');
    return;
  }

  const rec = c.recomendada;
  const recHTML = rec ? (() => {
    const { attr, chip } = colorCat(rec.tarea);
    const v = textoVence(rec.tarea.fechaLimite, rec.tarea.hora, hoy);
    const esp = app.espaciosPorId().get(rec.tarea.espacioId);
    return `<div class="recomendada" ${attr} data-recomendada="${esc(rec.tarea.id)}">
      <p class="rec-etq">Empieza por esta</p>
      <div class="rec-titulo">${esc(rec.tarea.titulo)}</div>
      <p class="rec-porque">${ico('idea')}<span>${esc(rec.porque)}</span></p>
      <div class="meta">${chip}${esp && !esp.esPersonal ? `<span class="punto">${esc(esp.nombre)}</span>` : ''}${chipNivel(rec.nivel)}
        ${v.texto ? `<span class="${v.vencida ? 'rojo' : ''}">${esc(v.texto)}</span>` : ''}<span>${esc(minutosTexto(rec.minutos))}</span></div>
      <div class="rec-acciones"><a class="btn sec" href="#tarea/${esc(rec.tarea.id)}">Ver</a>
        <a class="btn prim" href="#ejecucion/${esc(rec.tarea.id)}">${ico('play')}Comenzar tarea</a></div></div>`;
  })() : `<div class="recomendada"><p class="rec-etq">Por ahora</p><div class="rec-titulo">${esc(c.porqueSinTarea ?? 'Nada pendiente')}</div></div>`;

  const sec = (titulo, filas, opts) => (filas.length ? seccion(titulo, filas.length, filas.join(''), opts) : '');
  const despues = c.despues.map((f) => filaCentro(f));
  const prioritarias = c.prioritarias.map((f) => {
    const v = textoVence(f.tarea.fechaLimite, f.tarea.hora, hoy);
    return filaCentro(f, { meta: `${chipNivel(f.nivel)}${v.texto ? `<span class="${v.vencida ? 'rojo' : ''}">${esc(v.texto)}</span>` : ''}` });
  });
  const porVencer = c.porVencer.map((f) => filaCentro(f, { meta: `<span>${esc(textoVence(f.tarea.fechaLimite, f.tarea.hora, hoy).texto)}</span>` }));
  const bloqueadas = c.bloqueadas.map((f) => filaCentro(f, { meta: `<span class="estado e-bloq">${esc(f.razon)}</span>`, derecha: `<a class="btn sec" href="#tarea/${esc(f.tarea.id)}">Ver</a>` }));
  const delegar = c.paraDelegar.map((d, n) => filaCentro({ tarea: d.tarea }, {
    meta: `<span>Sugerido: ${esc(d.persona.nombre)}${d.persona.razones?.[0] ? ` · ${esc(d.persona.razones[0].replace(/^«[^»]*» → [^:]*: /, ''))}` : ''}</span>`,
    derecha: `<button class="btn suave" data-delegar="${n}">Delegar</button>`,
  }));
  const aprobar = c.porAprobar.map((t) => filaCentro({ tarea: { ...t, id: t.tareaId } }, { meta: '<span>Pide tu visto bueno</span>', derecha: `<a class="btn sec" href="#tarea/${esc(t.tareaId)}">Revisar</a>` }));

  cuerpo.innerHTML = `<p class="saludo">Tienes <b>${esc(plural(total, 'pendiente', 'pendientes'))}</b>${c.resumen.atrasadas ? ` y <b class="rojo">${c.resumen.atrasadas} atrasada${c.resumen.atrasadas === 1 ? '' : 's'}</b>` : ''}. Vamos una por una.</p>
    ${orden}
    <div class="ahora"><button class="btn prim btn-ahora" data-ahora>${ico('brujula')}¿Qué debo hacer ahora?</button>${recHTML}
      ${c.avisos.length ? `<p class="nota-aviso">${ico('aviso')}<span>${esc(c.avisos[0])}</span></p>` : ''}</div>
    ${sec('Después', despues)}
    ${sec('Prioritarias', prioritarias)}
    ${sec('Por vencer', porVencer)}
    ${sec('Bloqueadas', bloqueadas)}
    ${sec('Para delegar', delegar)}
    ${sec('Por aprobar', aprobar)}`;

  // «¿Qué debo hacer ahora?»: vuelve a preguntar al motor con los datos más nuevos.
  cuerpo.querySelector('[data-ahora]').onclick = async () => {
    await app.cambio();
    await pintar(cont, app);
    cont.querySelector('.recomendada')?.classList.add('resaltar');
  };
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
  conectarOrden(cuerpo, app, estado, cont);
}

/** Campo «Dile al Estratega…»: entiende la orden y muestra la respuesta; si trae propuesta, se decide aquí. */
function conectarOrden(cuerpo, app, estado, cont) {
  const f = cuerpo.querySelector('form.orden');
  const salida = cuerpo.querySelector('.respuesta-orden');
  const responder = (texto) => {
    if (!texto.trim()) return;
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
