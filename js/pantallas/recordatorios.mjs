// Recordatorios (Fase 3, #recordatorios): lo próximo que ME toca (hoy / 7 días) con completar y posponer,
// crear con repetición y «para quién» según el rol, y administrar (activar/desactivar, eliminar).
// Los recordatorios privados no se anuncian por el canal en vivo: esta pantalla se refresca sola cada minuto
// mientras está abierta y al volver a la app (así también pasan de «próximo» a «ahora» a su hora).
import { ico, vacio, cargando } from '../componentes.mjs';
import { esc, mensajeError, horaBonita, DIAS_CORTOS, fechaLocalISO } from '../util.mjs';
import * as d3 from '../datos-fase3.mjs';
import { selectorF3, selectorEspacio, filtroEspacio, ponerFiltroEspacio, porEnviar, avisoGuardado, espacioParaCrear, horaCorta } from './listas.mjs';

// ───────────────────────────── Lógica pura (con pruebas) ─────────────────────────────

export const REPETICIONES = [['ninguna', 'Una vez'], ['diaria', 'Cada día'], ['semanal', 'Cada semana'], ['mensual', 'Cada mes'], ['personalizada', 'Cada N días']];
/** Días de la semana como los guarda el servidor: 1 = lunes … 7 = domingo. */
export const DIAS_ISO = [1, 2, 3, 4, 5, 6, 7];
const diaCorto = (iso) => DIAS_CORTOS[iso % 7];
const LETRA_DIA = { 1: 'L', 2: 'M', 3: 'X', 4: 'J', 5: 'V', 6: 'S', 7: 'D' };
const NOMBRE_DIA = { 1: 'lunes', 2: 'martes', 3: 'miércoles', 4: 'jueves', 5: 'viernes', 6: 'sábado', 7: 'domingo' };

/** Día ISO (1 = lunes … 7 = domingo) de 'AAAA-MM-DD'. */
export function diaIsoDe(fecha) {
  const [y, m, d] = String(fecha).split('-').map(Number);
  return new Date(y, m - 1, d).getDay() || 7;
}

/** «Una vez», «Cada día», «Cada lun y mié», «Cada mes, el día 5», «Cada 3 días». */
export function textoRepeticion(r) {
  switch (r?.repeticion) {
    case 'diaria': return 'Cada día';
    case 'semanal': {
      const ds = [...(r.diasSemana ?? [])].sort((a, b) => a - b);
      if (ds.length === 7) return 'Cada día';
      if (ds.join() === '1,2,3,4,5') return 'De lunes a viernes';
      if (!ds.length) return 'Cada semana';
      const n = ds.map(diaCorto);
      return `Cada ${n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n.at(-1)}` : n[0]}`;
    }
    case 'mensual': return r.diaMes ? `Cada mes, el día ${r.diaMes}` : 'Cada mes';
    case 'personalizada': return r.cadaN ? `Cada ${r.cadaN} días` : 'Cada cierto tiempo';
    default: return 'Una vez';
  }
}
export const PARA_TEXTO = { yo: 'Para ti', personas: 'Para personas', equipo: 'Para un equipo', grupo: 'Para todo el grupo' };

/** «Para quién» que puedo elegir en este espacio (las mismas reglas del servidor). */
export function opcionesPara(espacio, { coordinoEquipo = false } = {}) {
  const n = espacio?.nivel ?? 0;
  if (n < 20) return [];
  const r = [['yo', 'Yo']];
  if (espacio.esPersonal) return r;
  if (n >= 30) r.push(['personas', 'Personas']);
  if (n >= 40 || coordinoEquipo) r.push(['equipo', 'Un equipo']);
  if (n >= 50) r.push(['grupo', 'Todo el grupo']);
  return r;
}

const dosD = (n) => String(n).padStart(2, '0');
const horaDe = (d) => `${dosD(d.getHours())}:${dosD(d.getMinutes())}`;
/**
 * «¿Cuándo?» con un toque: En 1 h · Esta tarde (o Esta noche) · Mañana 9:00 · Elegir…  Cada una trae su fecha y hora.
 * La primera es la que viene marcada.
 */
export function opcionesCuando(ahora = new Date()) {
  const r = [];
  const enUna = new Date(Math.ceil((ahora.getTime() + 60 * 60_000) / (5 * 60_000)) * 5 * 60_000); // en 1 h, a los 5 min
  r.push({ k: 'hora', texto: 'En 1 h', fecha: fechaLocalISO(enUna), hora: horaDe(enUna) });
  const h = ahora.getHours();
  if (h < 16) r.push({ k: 'tarde', texto: 'Esta tarde', fecha: fechaLocalISO(ahora), hora: '17:00' });
  else if (h < 19) r.push({ k: 'tarde', texto: 'Esta noche', fecha: fechaLocalISO(ahora), hora: '20:00' });
  const man = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1, 9, 0);
  r.push({ k: 'manana', texto: 'Mañana 9:00', fecha: fechaLocalISO(man), hora: '09:00' });
  r.push({ k: 'elegir', texto: 'Elegir…', fecha: null, hora: null });
  return r;
}

/** Lo que se le manda a crearRecordatorio a partir del formulario. Lanza Error con un mensaje claro si falta algo. */
export function datosRecordatorio(v) {
  const falla = (m) => { throw new Error(m); };
  if (!String(v.titulo ?? '').trim()) falla('Escribe qué hay que recordar.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.fecha ?? '')) falla('Elige la fecha.');
  if (!/^\d{2}:\d{2}/.test(v.hora ?? '')) falla('Elige la hora.');
  const rep = v.repeticion ?? 'ninguna';
  const d = { fecha: v.fecha, hora: v.hora.slice(0, 5), repeticion: rep, para: v.para ?? 'yo' };
  if (rep === 'semanal') {
    const ds = [...new Set((v.diasSemana ?? []).map(Number).filter((x) => x >= 1 && x <= 7))].sort((a, b) => a - b);
    if (!ds.length) falla('Elige al menos un día de la semana.');
    d.diasSemana = ds;
  }
  if (rep === 'mensual') d.diaMes = Number(v.fecha.slice(8, 10));
  if (rep === 'personalizada') {
    const n = Number(v.cadaN);
    if (!Number.isInteger(n) || n < 2 || n > 365) falla('«Cada N días» debe ser un número entre 2 y 365.');
    d.cadaN = n;
  }
  if (rep !== 'ninguna' && v.hasta) {
    if (v.hasta < v.fecha) falla('«Hasta» debe ser después del primer día.');
    d.hasta = v.hasta;
  }
  if (d.para === 'personas') {
    if (!v.personas?.length) falla('Elige a quién avisarle.');
    d.personas = [...v.personas];
  }
  if (d.para === 'equipo') {
    if (!v.equipoId) falla('Elige el equipo.');
    d.equipoId = v.equipoId;
  }
  if (String(v.nota ?? '').trim()) d.nota = String(v.nota).trim();
  return d;
}

/** Hasta cuándo se pospone: '15m', '1h' (desde ahora o desde su hora, lo que sea más tarde) o 'manana' (al otro día, a la misma hora). */
export function posponerHasta(fila, opcion, ahora = new Date()) {
  const m = new Date(fila.momento);
  const base = new Date(Math.max(ahora.getTime(), m.getTime()));
  if (opcion === '15m') return new Date(base.getTime() + 15 * 60_000);
  if (opcion === '1h') return new Date(base.getTime() + 60 * 60_000);
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, m.getHours(), m.getMinutes());
}

/** Agrupa las filas de próximos: «Ya pasó la hora», «Hoy», «Mañana», «jueves 10 dic»… */
export function agruparPorDia(filas, ahora = new Date()) {
  const inicio = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const hoy = inicio(ahora);
  const grupos = [];
  const poner = (clave, titulo, f) => { let g = grupos.find((x) => x.clave === clave); if (!g) { g = { clave, titulo, filas: [] }; grupos.push(g); } g.filas.push(f); };
  for (const f of filas ?? []) {
    const m = new Date(f.momento);
    if (m.getTime() <= ahora.getTime()) { poner('atrasados', 'Ya pasó la hora', f); continue; }
    const dif = Math.round((inicio(m) - hoy) / 86_400_000);
    const titulo = dif === 0 ? 'Hoy' : dif === 1 ? 'Mañana' : `${NOMBRE_DIA[m.getDay() || 7]} ${m.getDate()} ${m.toLocaleDateString('es-DO', { month: 'short' }).replace('.', '')}`;
    poner(fechaLocalISO(m), titulo, f);
  }
  return grupos.sort((a, b) => (a.clave === 'atrasados' ? -1 : b.clave === 'atrasados' ? 1 : a.clave.localeCompare(b.clave)));
}

/** «hoy a las 3:15 p. m.», «mañana a las 9:00 a. m.», «el jueves 10 a las …». */
export function cuandoAviso(d, ahora = new Date()) {
  const inicio = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dif = Math.round((inicio(d) - inicio(ahora)) / 86_400_000);
  const h = horaCorta(d.toISOString());
  return dif === 0 ? `hoy a las ${h}` : dif === 1 ? `mañana a las ${h}` : `el ${NOMBRE_DIA[d.getDay() || 7]} ${d.getDate()} a las ${h}`;
}

// ───────────────────────────── Pantalla ─────────────────────────────

const estado = { vista: 'hoy', limite: 100 }; // vista: hoy | semana | administrar
let appRef = null;
let oyenteVisible = false;

export async function mostrar(cont, app) {
  appRef = app;
  if (!oyenteVisible) {
    oyenteVisible = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && location.hash.startsWith('#recordatorios')) appRef?.refrescar?.();
    });
  }
  // Cada minuto mientras esté abierta (si esta pantalla ya no está, el reloj se apaga solo).
  const reloj = setInterval(() => {
    if (!cont.isConnected) { clearInterval(reloj); return; }
    if (!cont.hidden && document.visibilityState === 'visible') app.refrescar?.();
  }, 60_000);

  const espacio = filtroEspacio(app);
  const puedeCrear = app.espacios.some((e) => e.nivel >= 20);
  const vistas = [['hoy', 'Hoy'], ['semana', '7 días'], ['administrar', 'Administrar']];
  cont.innerHTML = `<header class="banda"><div class="cabeza"><div class="titulos"><h1>Recordatorios</h1></div>${app.botonPerfil()}</div>
    ${selectorF3('recordatorios')}</header>
    <div class="herramientas-f3">
      <div class="chips vistas-rec" role="group" aria-label="Qué ver">${vistas.map(([k, t]) => `<button type="button" class="chip-op${estado.vista === k ? ' sel' : ''}" data-vista="${k}" aria-pressed="${estado.vista === k}">${t}</button>`).join('')}</div>
      ${selectorEspacio(app, espacio)}
      ${puedeCrear ? `<button class="btn prim" type="button" data-nuevo>${ico('mas')}Nuevo</button>` : ''}</div>
    <div class="lugar-rec">${cargando()}</div>`;
  cont.querySelector('[data-espacio]')?.addEventListener('change', (ev) => { ponerFiltroEspacio(ev.target.value); mostrar(cont, app); });
  cont.querySelector('[data-nuevo]')?.addEventListener('click', () => abrirNuevoRecordatorio(app));
  cont.querySelectorAll('[data-vista]').forEach((b) => { b.onclick = () => { estado.vista = b.dataset.vista; estado.limite = 100; clearInterval(reloj); mostrar(cont, app); }; });

  const lugar = cont.querySelector('.lugar-rec');
  if (estado.vista === 'administrar') await pintarAdministrar(lugar, app, espacio);
  else await pintarProximos(lugar, app, espacio, cont, puedeCrear);
}
export const pintar = mostrar;

async function pintarProximos(lugar, app, espacio, cont, puedeCrear) {
  const ahora = new Date();
  const desde = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()); // desde el inicio de hoy: lo atrasado también se ve
  const r = await d3.recordatoriosProximos({ ventana: estado.vista === 'semana' ? '7d' : '24h', desde, espacioId: espacio, limite: estado.limite });
  const filas = r.filas;
  if (!filas.length) {
    lugar.innerHTML = vacio('campana', estado.vista === 'semana' ? 'Nada en los próximos 7 días' : 'Nada pendiente para hoy',
      puedeCrear ? 'Pon un recordatorio con día y hora; puede repetirse cada día, cada semana o cada mes.' : 'Cuando alguien te ponga un recordatorio, lo verás aquí.',
      puedeCrear ? `<button class="btn prim" type="button" data-nuevo>${ico('mas')}Crear recordatorio</button>` : '');
    lugar.querySelector('[data-nuevo]')?.addEventListener('click', () => abrirNuevoRecordatorio(app));
    return;
  }
  const esps = app.espaciosPorId();
  const fila = (f, i, atrasado) => {
    const e = esps.get(f.espacioId);
    return `<div class="fila rec-fila${atrasado ? ' atrasado' : ''}" data-i="${i}">
      <button class="marcar" type="button" data-hecho aria-label="Marcar hecho «${esc(f.titulo)}»"><span><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span></button>
      <div class="cuerpo"><div class="titulo">${esc(f.titulo)}</div>
        <div class="meta"><b class="hora-rec${atrasado ? ' rojo' : ''}">${esc(horaCorta(f.momento))}</b>
          ${f.pospuesto ? `<span class="estado e-esp">${ico('reloj')}Pospuesto</span>` : ''}
          ${f.repeticion && f.repeticion !== 'ninguna' ? `<span>${esc(textoRepeticion(f))}</span>` : ''}
          ${f.para && f.para !== 'yo' ? `<span>${esc(PARA_TEXTO[f.para] ?? '')}</span>` : ''}
          ${e && !e.esPersonal ? `<span class="punto">${esc(e.nombre)}</span>` : ''}${porEnviar(f)}</div>
        ${f.nota ? `<p class="extracto">${esc(f.nota)}</p>` : ''}
        ${f.tareaId ? `<a class="enlace" href="#tarea/${esc(f.tareaId)}">${ico('tarea')}Ver la tarea</a>` : f.listaId ? `<a class="enlace" href="#lista/${esc(f.listaId)}">${ico('bolsa')}Ver la lista</a>` : f.notaId ? `<a class="enlace" href="#nota/${esc(f.notaId)}">${ico('nota')}Ver la nota</a>` : ''}</div>
      <button class="btn-icono" type="button" data-posponer aria-label="Posponer «${esc(f.titulo)}»" title="Posponer">${ico('reloj')}</button></div>`;
  };
  const grupos = agruparPorDia(filas, ahora);
  lugar.innerHTML = grupos.map((g) => `<div class="seccion compacta"><div class="seccion-cab"><h2>${esc(g.titulo)} <span class="cuenta${g.clave === 'atrasados' ? ' roja' : ''}">${g.filas.length}</span></h2></div>
      <div class="grupo-filas">${g.filas.map((f) => fila(f, filas.indexOf(f), g.clave === 'atrasados')).join('')}</div></div>`).join('')
    + (r.cursor ? '<div class="mas-paginas"><button class="btn sec" type="button" data-mas>Ver más</button></div>' : '');
  lugar.querySelector('[data-mas]')?.addEventListener('click', () => { estado.limite += 100; mostrar(cont, app); });
  lugar.querySelectorAll('.rec-fila').forEach((el) => {
    const f = filas[Number(el.dataset.i)];
    el.querySelector('[data-hecho]').onclick = async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      el.classList.add('hecha', 'marcado');
      try { await d3.completarOcurrencia(f.recordatorioId, f.ocurrencia); avisoGuardado(app, 'Hecho.'); } catch (e) { app.aviso(e, 'error'); }
      app.refrescar();
    };
    el.querySelector('[data-posponer]').onclick = () => abrirPosponer(app, f, () => app.refrescar());
  });
}

function abrirPosponer(app, f, alTerminar) {
  const ops = [['15m', '15 minutos'], ['1h', '1 hora'], ['manana', 'Mañana a esta hora']];
  app.hoja(`<div class="hoja-cab"><h2>Posponer «${esc(f.titulo)}»</h2></div>
    <p class="nota">Solo cambia para ti; a los demás les llega a su hora.</p>
    <div class="opciones">${ops.map(([k, t]) => {
      const h = posponerHasta(f, k);
      return `<button class="opcion" type="button" data-hasta="${k}"><span class="ico ic-rec">${ico('reloj')}</span><span><b>${t}</b><small>Te avisa ${esc(cuandoAviso(h))}</small></span></button>`;
    }).join('')}</div>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button></div>`, (h) => {
    h.querySelectorAll('[data-hasta]').forEach((b) => {
      b.onclick = async () => {
        h.querySelectorAll('[data-hasta]').forEach((x) => { x.disabled = true; });
        try { await d3.posponerOcurrencia(f.recordatorioId, f.ocurrencia, posponerHasta(f, b.dataset.hasta)); app.cerrarHoja(); avisoGuardado(app, 'Pospuesto.'); alTerminar(); } catch (e) { app.cerrarHoja(); app.aviso(e, 'error'); }
      };
    });
  });
}

// ───────────────────────────── Administrar ─────────────────────────────

/** «12 dic, 8:00 a. m.» o «Cada lun y mié, 8:00 a. m.». */
export function textoCuando(r) {
  const hora = horaBonita(String(r.hora ?? '').slice(0, 5));
  if (r.repeticion === 'ninguna' || !r.repeticion) {
    const [y, m, d] = String(r.fecha).split('-').map(Number);
    return `${new Date(y, m - 1, d).toLocaleDateString('es-DO', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')}, ${hora}`;
  }
  return `${textoRepeticion(r)}, ${hora}`;
}

async function pintarAdministrar(lugar, app, espacio) {
  const lista = await d3.misRecordatorios(espacio);
  const yo = app.datos.miId();
  const esps = app.espaciosPorId();
  const puede = (r) => { const n = esps.get(r.espacioId)?.nivel ?? 0; return (r.creadoPor === yo && n >= 20) || (['equipo', 'grupo'].includes(r.para) && n >= 50); };
  if (!lista.length) {
    lugar.innerHTML = vacio('campana', 'No hay recordatorios', 'Los recordatorios que crees (o que te pongan) aparecen aquí para cambiarlos o quitarlos.',
      app.espacios.some((e) => e.nivel >= 20) ? `<button class="btn prim" type="button" data-nuevo>${ico('mas')}Crear recordatorio</button>` : '');
    lugar.querySelector('[data-nuevo]')?.addEventListener('click', () => abrirNuevoRecordatorio(app));
    return;
  }
  const activos = lista.filter((r) => r.activo !== false);
  const apagados = lista.filter((r) => r.activo === false);
  const fila = (r) => {
    const e = esps.get(r.espacioId);
    return `<div class="fila-c adm-rec${r.activo === false ? ' apagado' : ''}" data-id="${esc(r.id)}">
      <span class="ico-f3">${ico('campana')}</span>
      <div class="cuerpo"><div class="titulo">${esc(r.titulo)}</div>
        <div class="meta"><span>${esc(textoCuando(r))}</span><span>${esc(PARA_TEXTO[r.para] ?? '')}</span>${e && !e.esPersonal ? `<span class="punto">${esc(e.nombre)}</span>` : ''}
          ${r.activo === false ? `<span class="estado e-canc">${ico('pausa')}Desactivado</span>` : ''}${porEnviar(r)}</div></div>
      ${puede(r) && !r.pendiente ? `<button class="btn-icono" type="button" data-opciones aria-label="Opciones de «${esc(r.titulo)}»">${ico('mas-opc')}</button>` : ''}</div>`;
  };
  const sec = (t, xs) => (xs.length ? `<div class="seccion compacta"><div class="seccion-cab"><h2>${t} <span class="cuenta">${xs.length}</span></h2></div><div class="grupo-filas">${xs.map(fila).join('')}</div></div>` : '');
  lugar.innerHTML = sec('Activos', activos) + sec('Desactivados', apagados);
  lugar.querySelectorAll('.adm-rec').forEach((el) => {
    const r = lista.find((x) => x.id === el.dataset.id);
    el.querySelector('[data-opciones]')?.addEventListener('click', () => opcionesRecordatorio(app, r));
  });
}

function opcionesRecordatorio(app, r) {
  const apagado = r.activo === false;
  app.hoja(`<div class="hoja-cab"><h2>${esc(r.titulo)}</h2></div>
    <p class="nota">${esc(textoCuando(r))} · ${esc(PARA_TEXTO[r.para] ?? '')}</p>
    <div class="opciones">
      <button class="opcion" type="button" data-activar><span class="ico ic-rec">${ico(apagado ? 'play' : 'pausa')}</span><span><b>${apagado ? 'Activar' : 'Desactivar'}</b><small>${apagado ? 'Vuelve a avisar a su hora' : 'No avisa hasta que lo actives; no se borra'}</small></span></button>
      <button class="opcion" type="button" data-eliminar><span class="ico ic-elim">${ico('cerrar')}</span><span><b>Eliminar</b><small>${r.para === 'yo' ? 'Ya no te avisará' : 'Ya no le avisará a nadie'}</small></span></button></div>
    <p class="error" role="alert" hidden></p>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cerrar</button></div>`, (h) => {
    const err = h.querySelector('.error');
    h.querySelector('[data-activar]').onclick = async () => {
      try {
        if (apagado) await d3.reactivarRecordatorio(r.id, r.version); else await d3.desactivarRecordatorio(r.id, r.version);
        app.cerrarHoja();
        app.aviso(apagado ? 'Recordatorio activado.' : 'Recordatorio desactivado: no avisará hasta que lo actives.');
        app.refrescar();
      } catch (e) { err.textContent = mensajeError(e); err.hidden = false; }
    };
    h.querySelector('[data-eliminar]').onclick = () => {
      app.hoja(`<div class="hoja-cab"><h2>¿Eliminar «${esc(r.titulo)}»?</h2></div>
        <p class="nota">${r.para === 'yo' ? 'Ya no te avisará.' : `Ya no le avisará a nadie (${esc((PARA_TEXTO[r.para] ?? '').toLowerCase())}).`} Si solo quieres pausarlo, usa «Desactivar».</p>
        <p class="error" role="alert" hidden></p>
        <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn peligro" type="button" data-si>${ico('cerrar')}Eliminar</button></div>`, (h2) => {
        h2.querySelector('[data-si]').onclick = async () => {
          try { await d3.eliminarRecordatorio(r.id, r.version); app.cerrarHoja(); app.aviso('Recordatorio eliminado.'); app.refrescar(); } catch (e) { const e2 = h2.querySelector('.error'); e2.textContent = mensajeError(e); e2.hidden = false; }
        };
      });
    };
  });
}

// ───────────────────────────── Nuevo recordatorio ─────────────────────────────

/** Hoja «Nuevo recordatorio» (también se puede abrir desde el botón +). */
export function abrirNuevoRecordatorio(app, tituloInicial = '') {
  let espacio = espacioParaCrear(app, 20);
  if (!espacio) { app.aviso('Tu rol solo permite ver: no puedes crear recordatorios.', 'error'); return; }
  // Por defecto (seguro): en 1 hora, una vez, para mí. La persona solo escribe qué recordar.
  const cuandos = opcionesCuando(new Date());
  const v = { cuando: cuandos[0].k, fecha: cuandos[0].fecha, hora: cuandos[0].hora, repeticion: 'ninguna', diasSemana: [diaIsoDe(cuandos[0].fecha)], para: 'yo', personas: [], equipoId: null };
  app.hoja(`<div class="hoja-cab"><h2>Nuevo recordatorio</h2>${selectorEspacio(app, espacio, { todos: false, minimo: 20, etiqueta: 'Espacio del recordatorio', atributo: 'data-en' })}</div>
    <form class="form-hoja" novalidate>
      <label class="campo"><span>¿Qué hay que recordar?</span><input name="titulo" maxlength="200" required autofocus enterkeyhint="done" value="${esc(tituloInicial)}" placeholder="Ej.: Tomar la pastilla"></label>
      <div class="campo"><span>¿Cuándo?</span><div class="chips elegir" data-cuando>${cuandos.map((c) => `<button type="button" class="chip-op${c.k === v.cuando ? ' sel' : ''}" data-q="${c.k}" aria-pressed="${c.k === v.cuando}">${esc(c.texto)}</button>`).join('')}</div>
        <p class="nota" data-cuando-texto></p></div>
      <div class="dos-col" data-elegir hidden><label class="campo"><span>Día</span><input type="date" name="fecha" value="${v.fecha}"></label>
        <label class="campo"><span>Hora</span><input type="time" name="hora" value="${v.hora}"></label></div>
      <div class="campo"><span>Repetir</span><div class="chips elegir" data-rep>${REPETICIONES.map(([k, t]) => `<button type="button" class="chip-op${k === v.repeticion ? ' sel' : ''}" data-r="${k}" aria-pressed="${k === v.repeticion}">${t}</button>`).join('')}</div></div>
      <div class="campo" data-solo="semanal" hidden><span>Qué días</span><div class="chips dias-rec" role="group" aria-label="Días de la semana">
        ${DIAS_ISO.map((d) => `<button type="button" class="chip-op dia" data-d="${d}" aria-pressed="false" aria-label="${NOMBRE_DIA[d]}">${LETRA_DIA[d]}</button>`).join('')}</div></div>
      <p class="nota" data-solo="mensual" hidden></p>
      <label class="campo" data-solo="personalizada" hidden><span>Cada cuántos días</span><input type="number" name="cadaN" min="2" max="365" value="2" inputmode="numeric"></label>
      <div class="lugar-para"></div>
      <details class="mas-datos"><summary>Más opciones</summary>
        <label class="campo" data-solo-repite hidden><span>Hasta <small>(opcional)</small></span><input type="date" name="hasta"></label>
        <label class="campo"><span>Nota</span><textarea name="nota" rows="3" maxlength="2000" placeholder="Algo que debas saber cuando te avise"></textarea></label></details>
      <p class="error" role="alert" hidden></p>
      <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit">${ico('check')}Guardar</button></div>
    </form>`, (h) => {
    const f = h.querySelector('form');
    const marcarGrupo = (sel, activo) => h.querySelectorAll(sel).forEach((x) => { x.classList.toggle('sel', activo(x)); x.setAttribute('aria-pressed', String(activo(x))); });
    const pintarRep = () => {
      marcarGrupo('[data-r]', (x) => x.dataset.r === v.repeticion);
      h.querySelectorAll('[data-solo]').forEach((x) => { x.hidden = x.dataset.solo !== v.repeticion; });
      h.querySelector('[data-solo-repite]').hidden = v.repeticion === 'ninguna';
      marcarGrupo('[data-d]', (x) => v.diasSemana.includes(Number(x.dataset.d)));
      const dia = Number(String(v.fecha).slice(8, 10));
      h.querySelector('[data-solo="mensual"]').textContent = dia ? `Te avisa el día ${dia} de cada mes.` : '';
      // Qué día y hora quedó, en palabras (para que no haya dudas).
      const [y, m, d] = String(v.fecha).split('-').map(Number);
      const [hh, mm] = String(v.hora).split(':').map(Number);
      h.querySelector('[data-cuando-texto]').textContent = y && hh >= 0 ? `Te avisa ${cuandoAviso(new Date(y, m - 1, d, hh, mm))}.` : '';
    };
    h.querySelectorAll('[data-q]').forEach((b) => {
      b.onclick = () => {
        const c = cuandos.find((x) => x.k === b.dataset.q);
        v.cuando = c.k;
        marcarGrupo('[data-q]', (x) => x.dataset.q === c.k);
        h.querySelector('[data-elegir]').hidden = c.k !== 'elegir';
        if (c.fecha) { v.fecha = c.fecha; v.hora = c.hora; f.fecha.value = c.fecha; f.hora.value = c.hora; } else f.fecha.focus();
        if (v.repeticion !== 'semanal') v.diasSemana = [diaIsoDe(v.fecha)];
        pintarRep();
      };
    });
    f.fecha.onchange = () => { v.fecha = f.fecha.value; if (v.repeticion !== 'semanal' && v.fecha) v.diasSemana = [diaIsoDe(v.fecha)]; pintarRep(); };
    f.hora.onchange = () => { v.hora = f.hora.value; pintarRep(); };
    h.querySelectorAll('[data-r]').forEach((b) => { b.onclick = () => { v.repeticion = b.dataset.r; if (v.repeticion === 'semanal' && !v.diasSemana.length && v.fecha) v.diasSemana = [diaIsoDe(v.fecha)]; pintarRep(); }; });
    h.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { const d = Number(b.dataset.d); v.diasSemana = v.diasSemana.includes(d) ? v.diasSemana.filter((x) => x !== d) : [...v.diasSemana, d]; pintarRep(); }; });
    pintarRep();

    // «Para quién», según el rol en el espacio elegido.
    const lugarPara = h.querySelector('.lugar-para');
    const pintarPara = async () => {
      const esp = app.espacios.find((e) => e.id === espacio);
      let equipos = [];
      if (esp && !esp.esPersonal) { try { equipos = await app.datos.equipos(esp.id); } catch { equipos = []; } }
      const yo = app.datos.miId();
      const misEquipos = (esp?.nivel ?? 0) >= 40 ? equipos : equipos.filter((q) => q.coordinador === yo);
      const ops = opcionesPara(esp, { coordinoEquipo: misEquipos.length > 0 });
      if (!ops.some(([k]) => k === v.para)) v.para = 'yo';
      if (ops.length <= 1) { lugarPara.innerHTML = ''; return; }
      lugarPara.innerHTML = `<div class="campo"><span>¿Para quién?</span><div class="chips elegir" data-para>${ops.map(([k, t]) => `<button type="button" class="chip-op${k === v.para ? ' sel' : ''}" data-p="${k}" aria-pressed="${k === v.para}">${t}</button>`).join('')}</div></div>
        <div class="campo" data-sub="personas" hidden><span>¿A quiénes?</span><div class="chips elegir" data-personas><p class="nota-suave">Cargando integrantes…</p></div></div>
        ${misEquipos.length ? `<label class="campo" data-sub="equipo" hidden><span>¿Qué equipo?</span><select name="equipo">${misEquipos.map((q) => `<option value="${esc(q.id)}">${esc(q.nombre)}</option>`).join('')}</select></label>` : ''}`;
      const sub = () => {
        marcarGrupo('[data-p]', (x) => x.dataset.p === v.para);
        lugarPara.querySelectorAll('[data-sub]').forEach((x) => { x.hidden = x.dataset.sub !== v.para; });
      };
      lugarPara.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { v.para = b.dataset.p; sub(); }; });
      sub();
      try {
        const gente = (await app.datos.integrantes(esp.id)).filter((g) => g.nivel >= 10);
        const cajaP = lugarPara.querySelector('[data-personas]');
        if (cajaP) {
          cajaP.innerHTML = gente.map((g) => `<button type="button" class="chip-op${v.personas.includes(g.usuarioId) ? ' sel' : ''}" data-u="${esc(g.usuarioId)}" aria-pressed="${v.personas.includes(g.usuarioId)}">${esc(g.usuarioId === yo ? 'Yo' : g.nombre)}</button>`).join('');
          cajaP.querySelectorAll('[data-u]').forEach((b) => {
            b.onclick = () => {
              const u = b.dataset.u;
              v.personas = v.personas.includes(u) ? v.personas.filter((x) => x !== u) : [...v.personas, u];
              b.classList.toggle('sel', v.personas.includes(u)); b.setAttribute('aria-pressed', String(v.personas.includes(u)));
            };
          });
        }
      } catch (e) { const cajaP = lugarPara.querySelector('[data-personas]'); if (cajaP) cajaP.innerHTML = `<p class="nota-suave">${esc(mensajeError(e))}</p>`; }
    };
    pintarPara();
    h.querySelector('[data-en]')?.addEventListener('change', (ev) => { espacio = ev.target.value; v.personas = []; pintarPara(); });

    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const err = f.querySelector('.error');
      err.hidden = true;
      let datos;
      try {
        datos = datosRecordatorio({ ...v, titulo: f.titulo.value, fecha: v.fecha, hora: v.hora, cadaN: f.cadaN.value, hasta: f.hasta.value,
          equipoId: f.equipo?.value ?? null, nota: f.nota.value });
      } catch (e) { err.textContent = e.message; err.hidden = false; return; }
      const boton = f.querySelector('[type=submit]');
      boton.disabled = true;
      try {
        await d3.crearRecordatorio({ espacioId: espacio, titulo: f.titulo.value, datos });
        app.cerrarHoja();
        avisoGuardado(app, `Listo: ${textoRepeticion(datos).toLowerCase()}, ${horaBonita(datos.hora)}`.replace(/\.?$/, '.'));
        if (location.hash.startsWith('#recordatorios')) app.refrescar?.(); else app.ir('recordatorios');
      } catch (e) { err.textContent = mensajeError(e); err.hidden = false; boton.disabled = false; }
    };
  });
}

