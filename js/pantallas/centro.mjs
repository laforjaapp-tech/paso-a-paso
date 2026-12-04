// Ahora — Centro de Ejecución (pantalla principal): «¿Qué debo hacer ahora?» con el motor ESTRATEGA.
// Estilo C «Tarjetas con respiro»: A) cabecera azul con saludo y jornada · B) UNA tarjeta grande «Ahora te toca»
// · C) como mucho una tarjeta resumida «Luego, N más» que lleva a la lista. Lo demás (indicadores, lista de ejecución,
// por aprobar, bloqueadas, para delegar y avance) queda a un toque en «Ver mi día», no todo a la vez.
import { ico, filaCentro, seccion, vacio, chipNivel, colorCat, cargando, miniMedidor } from '../componentes.mjs';
import { esc, fechaLarga, minutosTexto, textoVence, plural, colorDeTarea } from '../util.mjs';
import { calcularCentro, responderOrden } from '../estratega-app.mjs';
import { tarjetaPropuesta } from '../propuesta-ui.mjs';
import { abrir as abrirCrear } from './crear.mjs';
import { enfocar as enfocarTareas } from './tareas.mjs';
import { pendientes as pendientesDeAyer, hoyLocal } from '../datos-arrastre.mjs';
import { sumarDias } from '../util.mjs';

const saludoHora = (d) => (d.getHours() < 12 ? 'Buenos días' : d.getHours() < 19 ? 'Buenas tardes' : 'Buenas noches');
const ABIERTA = new Set(['pendiente', 'en_progreso', 'en_espera', 'bloqueada']);
let diaAbierto = false; // «Ver mi día» se queda como la persona lo dejó (también al refrescar en vivo)

/** El porqué corto: sin el puntaje del motor («ALTA (58/100): …») y con mayúscula inicial. */
export function porqueCorto(texto = '') {
  const t = String(texto).replace(/^[A-ZÁÉÍÓÚÑ ]+\(\d+\/100\):\s*/, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}
/** «Pagos, Salud y Trabajo» (sin repetir). */
export function listaNombres(nombres) {
  const xs = [...new Set(nombres)];
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

export async function pintar(cont, app) {
  const hoy = new Date();
  const nombre = (app.perfil?.nombre ?? '').split(/\s+/)[0];
  cont.innerHTML = `<div class="pagina-ahora">
    <header class="banda solapa cabeza-ahora">
      <div class="banda-fila"><p class="fecha">${esc(fechaLarga(hoy))}</p><div class="derecha">
        <button class="btn-icono btn-estratega" type="button" data-estratega aria-label="Estratega" title="Dile al Estratega" aria-expanded="false" aria-controls="panel-estratega" hidden>${ico('estratega')}</button>
        ${app.botonPerfil()}</div></div>
      <h1>${esc(saludoHora(hoy))}${nombre ? `, ${esc(nombre)}` : ''}</h1><p class="resumen-dia"></p></header>
    <div class="cuerpo-centro"><div class="tarjeta">${cargando('El Estratega está revisando tus pendientes…')}</div></div></div>`;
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
    cuerpo.innerHTML = `<div class="tarjeta">${vacio('brujula', 'Empieza por tu primera tarea', 'Escribe algo que tengas que hacer. El Estratega te dirá qué hacer primero y te guiará paso a paso.',
      `<button class="btn prim" data-crear>${ico('mas')}Crear mi primera tarea</button><a class="btn sec" href="#grupos">${ico('grupos')}Crear o unirme a un grupo</a>`)}</div>`;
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
  resumenDia.innerHTML = `Te ${total === 1 ? 'queda' : 'quedan'} <b>${esc(plural(total, 'cosa', 'cosas'))}</b>${vencidas ? ` y <b class="vencidas">${esc(plural(vencidas, 'vencida', 'vencidas'))}</b>` : ''}. Vamos una por una.`;
  const btnEstratega = cont.querySelector('[data-estratega]');
  btnEstratega.hidden = false;

  // ── B) Ahora te toca: una sola tarjeta grande ──
  const rec = c.recomendada;
  const recHTML = rec ? (() => {
    const { attr } = colorCat(rec.tarea);
    const [, nombreCat] = colorDeTarea(rec.tarea);
    const v = textoVence(rec.tarea.fechaLimite, rec.tarea.hora, hoy);
    const pasos = rec.tarea.pasos ?? [];
    const totalP = pasos.length || rec.tarea.partesTotal || 0;
    const hechos = pasos.length ? pasos.filter((p) => p.hecho).length : (rec.tarea.partesHechas ?? 0);
    const pct = totalP ? Math.round((hechos / totalP) * 100) : 0;
    const sub = [totalP ? `${hechos} de ${totalP} hechas` : '', v.texto ? `<span class="${v.vencida ? 'rojo' : ''}">${esc(v.texto)}</span>` : '', rec.minutos ? esc(minutosTexto(rec.minutos)) : ''].filter(Boolean);
    return `<article class="tarjeta recomendada" ${attr} data-recomendada="${esc(rec.tarea.id)}">
      <div class="rec-arriba"><span class="pildora-cat con-texto">${esc(nombreCat)}</span>
        <button class="btn-icono" type="button" data-ahora aria-label="Volver a preguntar al Estratega" title="Volver a preguntar">${ico('refrescar')}</button></div>
      <p class="rec-etq">Ahora te toca</p>
      <h2 class="rec-titulo">${esc(rec.tarea.titulo)}</h2>
      ${sub.length ? `<p class="rec-sub">${sub.join('<span aria-hidden="true"> · </span>')}</p>` : ''}
      ${totalP ? `<div class="barra-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Avance ${pct} %"><i style="width:${pct}%"></i></div>` : ''}
      ${rec.porque ? `<p class="rec-porque">${ico('idea')}<span>${esc(porqueCorto(rec.porque))}</span></p>` : ''}
      <div class="rec-acciones"><a class="btn sec" href="#tarea/${esc(rec.tarea.id)}">Abrir</a>
        <a class="btn prim" href="#ejecucion/${esc(rec.tarea.id)}">${ico('play')}Comenzar</a></div></article>`;
  })() : `<article class="tarjeta recomendada sin-tarea"><div class="rec-arriba"><p class="rec-etq">Por ahora</p>
        <button class="btn-icono" type="button" data-ahora aria-label="Volver a preguntar al Estratega" title="Volver a preguntar">${ico('refrescar')}</button></div>
      <h2 class="rec-titulo">${esc(c.porqueSinTarea ?? 'Nada pendiente')}</h2>
      <div class="rec-acciones"><button class="btn sec" data-crear>${ico('mas')}Crear tarea</button></div></article>`;

  // ── C) Luego, N más (lleva a la lista) ──
  const vistos = new Set(rec ? [rec.tarea.id] : []);
  const luego = [...c.despues, ...c.prioritarias, ...c.porVencer].filter((f) => !vistos.has(f.tarea.id) && vistos.add(f.tarea.id));
  const cats = luego.map((f) => colorDeTarea(f.tarea));
  const clavesCat = [...new Set(cats.map(([k]) => k))].slice(0, 4);
  const luegoHTML = luego.length ? `<a class="tarjeta luego" href="#tareas" data-luego>
      <span class="luego-txt"><b>Luego, ${luego.length} más</b><small>${esc(listaNombres(cats.map(([, n]) => n)))}</small></span>
      <span class="puntos-cat" aria-hidden="true">${clavesCat.map((k) => `<i style="--cat:var(--c-${k})"></i>`).join('')}</span>${ico('chev')}</a>` : '';

  // ── Mi día (a un toque): indicadores pequeños, lista de ejecución y avance ──
  const yo = estado.usuarioId;
  const enProgreso = estado.tareas.filter((t) => t.estado === 'en_progreso' && (t.esMia || t.responsables?.includes(yo))).length;
  const indicadores = [
    ['todo', 'Pendientes', total],
    ['vencidas', 'Vencidas', vencidas, 'rojo'],
    ['hoy', 'Para hoy', cuentas.hoy ?? 0],
    ['proximas', 'Próximas', cuentas.proximas >= 200 ? '200+' : (cuentas.proximas ?? 0)],
    ['en_progreso', 'En progreso', enProgreso],
  ].map(([foco, texto, n, tono]) => `<a class="indicador${n ? '' : ' cero'}${n && tono ? ` ${tono}` : ''}" href="#tareas" data-foco="${foco}"><b>${esc(String(n))}</b><span>${texto}</span></a>`).join('');

  const sec = (titulo, filas, opts) => (filas.length ? seccion(titulo, filas.length, filas.join(''), opts) : '');
  const comenzar = (t) => `<a class="btn-icono comenzar" href="#ejecucion/${esc(t.id)}" aria-label="Comenzar «${esc(t.titulo)}»" title="Comenzar">${ico('play')}</a>`;
  const conDuracion = (f) => (f.minutos ? `<span>${esc(minutosTexto(f.minutos))}</span>` : '');
  const primero = c.despues.map((f) => filaCentro(f, { meta: conDuracion(f), derecha: comenzar(f.tarea) }));
  const vistos2 = new Set();
  const despues = [...c.prioritarias, ...c.porVencer].filter((f) => !vistos2.has(f.tarea.id) && vistos2.add(f.tarea.id)).map((f) => {
    const v = textoVence(f.tarea.fechaLimite, f.tarea.hora, hoy);
    return filaCentro(f, { meta: `${chipNivel(f.nivel)}${v.texto ? `<span class="${v.vencida ? 'rojo' : ''}">${esc(v.texto)}</span>` : ''}${conDuracion(f)}` });
  });
  const bloqueadas = c.bloqueadas.map((f) => filaCentro(f, { meta: `<span class="estado e-bloq">${ico('candado')}${esc(f.razon)}</span>`, derecha: `<a class="btn sec" href="#tarea/${esc(f.tarea.id)}">Ver</a>` }));
  const delegar = c.paraDelegar.map((d, n) => filaCentro({ tarea: d.tarea }, {
    meta: `<span>Sugerido: ${esc(d.persona.nombre)}${d.persona.razones?.[0] ? ` · ${esc(d.persona.razones[0].replace(/^«[^»]*» → [^:]*: /, ''))}` : ''}</span>`,
    derecha: `<button class="btn suave" data-delegar="${n}">Delegar</button>`,
  }));
  const aprobar = c.porAprobar.map((t) => filaCentro({ tarea: { ...t, id: t.tareaId } }, { meta: `<span class="estado e-aprob">${ico('sello')}Pide tu visto bueno</span>`, derecha: `<a class="btn sec" href="#tarea/${esc(t.tareaId)}">Revisar</a>` }));
  const lista = [sec('Por aprobar', aprobar), sec('Primero', primero), sec('Después', despues), sec('Bloqueadas', bloqueadas), sec('Para delegar', delegar)].join('');

  // Avance (lo que existe en los datos: tareas con pasos o partes)
  const avance = estado.tareas.filter((t) => ABIERTA.has(t.estado) && (t.esMia || t.responsables?.includes(yo)))
    .map((t) => {
      const totalA = t.pasos?.length || t.partesTotal || 0;
      const hechas = t.pasos?.length ? t.pasos.filter((p) => p.hecho).length : (t.partesHechas ?? 0);
      return { t, total: totalA, hechas, pct: totalA ? Math.round((hechas / totalA) * 100) : 0 };
    })
    .filter((x) => x.total).sort((a, b) => b.pct - a.pct).slice(0, 5);
  const avanceHTML = avance.length
    ? `<div class="grupo-filas">${avance.map(({ t, total: tt, hechas, pct }) => {
      const { attr } = colorCat(t);
      return `<div class="fila-avance" ${attr} data-ir="tarea/${esc(t.id)}" tabindex="0" role="link"><div class="titulo">${esc(t.titulo)}</div>${miniMedidor(hechas, tt, pct)}</div>`;
    }).join('')}</div>`
    : vacio('supervision', 'Sin avance que medir todavía', 'Divide una tarea en pasos y aquí verás cuánto le falta a cada una.').replace('class="vacio"', 'class="vacio chico"');

  const extraDia = c.porAprobar.length ? ` · ${c.porAprobar.length} por aprobar` : '';
  cuerpo.innerHTML = `
    <div class="pila">
      ${sgHTML}${recHTML}
      <div class="panel-estratega" id="panel-estratega" hidden>
        <form class="agregar orden" role="search" aria-label="Dile al Estratega">
          ${ico('estratega')}
          <input name="orden" type="text" placeholder="Dile al Estratega… (p. ej. «tengo 2 horas»)" aria-label="Dile al Estratega" autocomplete="off">
          ${'webkitSpeechRecognition' in window || 'SpeechRecognition' in window ? `<button class="btn-icono" type="button" data-voz aria-label="Dictar">${ico('micro')}</button>` : ''}
          <button class="btn-redondo" type="submit" aria-label="Decir">${ico('enviar')}</button></form>
        <div class="respuesta-orden" aria-live="polite"></div></div>
      ${luegoHTML}
    </div>
    <div class="ver-dia"><button class="btn sec" type="button" data-ver-dia aria-expanded="${diaAbierto}" aria-controls="mi-dia">${ico('abajo')}<span>${diaAbierto ? 'Ocultar mi día' : `Ver mi día${esc(extraDia)}`}</span></button></div>
    <div class="mi-dia" id="mi-dia" ${diaAbierto ? '' : 'hidden'}>
      ${c.avisos.length ? `<p class="nota-aviso">${ico('aviso')}<span>${esc(c.avisos[0])}</span></p>` : ''}
      <nav class="indicadores" aria-label="Resumen de actividad">${indicadores}</nav>
      <div class="lista-ejecucion">${lista || vacio('check', 'Nada más en la fila', 'Cuando termines la recomendada, aquí verás lo que sigue.').replace('class="vacio"', 'class="vacio chico"')}</div>
      <section class="avance seccion compacta" aria-labelledby="t-avance"><div class="seccion-cab"><h2 id="t-avance">Avance</h2></div>${avanceHTML}</section>
    </div>`;

  // «Ver mi día»: lo demás, a un toque.
  const botonDia = cuerpo.querySelector('[data-ver-dia]');
  botonDia.onclick = () => {
    diaAbierto = !diaAbierto;
    cuerpo.querySelector('.mi-dia').hidden = !diaAbierto;
    botonDia.setAttribute('aria-expanded', String(diaAbierto));
    botonDia.querySelector('span').textContent = diaAbierto ? 'Ocultar mi día' : `Ver mi día${extraDia}`;
  };
  cuerpo.querySelector('[data-luego]')?.addEventListener('click', () => enfocarTareas(null));

  // Estratega: se abre desde el encabezado.
  const panel = cuerpo.querySelector('.panel-estratega');
  const abrirEstratega = (abrir = panel.hidden) => {
    panel.hidden = !abrir;
    btnEstratega.setAttribute('aria-expanded', String(abrir));
    btnEstratega.classList.toggle('activo', abrir);
    if (abrir) { panel.querySelector('input').focus(); panel.scrollIntoView({ block: 'nearest' }); }
  };
  btnEstratega.onclick = () => abrirEstratega();

  // «Volver a preguntar»: vuelve a preguntar al motor con los datos más nuevos.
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
