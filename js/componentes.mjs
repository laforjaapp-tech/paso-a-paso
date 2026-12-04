// Piezas de pantalla reutilizables (HTML en texto). Todo dato de la base pasa por esc().
import { esc, colorDeTarea, textoVence, ESTADO_TEXTO, PRIORIDAD_TEXTO, NIVEL_CLASE, iniciales, tonoDe, minutosTexto } from './util.mjs';

export const ico = (n, extra = '') => `<svg class="i" ${extra} aria-hidden="true"><use href="#i-${n}"/></svg>`;
const check = '<span><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span>';

export const avatar = (id, nombre, chico = false) => `<span class="av a${tonoDe(id)}${chico ? ' chico' : ''}" title="${esc(nombre)}">${esc(iniciales(nombre))}</span>`;

/** Estados: siempre color + icono + palabra (nunca solo color). */
const ESTADO_EXTRA = { vencida: ['Vencida', 'e-venc'], en_aprobacion: ['Pendiente de aprobación', 'e-aprob'] };
const ESTADO_ICONO = { 'e-pend': 'circulo', 'e-prog': 'play', 'e-esp': 'reloj', 'e-bloq': 'candado', 'e-comp': 'check', 'e-canc': 'cerrar', 'e-venc': 'aviso', 'e-aprob': 'sello' };
export function chipEstado(estado) {
  const [t, c] = ESTADO_TEXTO[estado] ?? ESTADO_EXTRA[estado] ?? [estado, 'e-pend'];
  return `<span class="estado ${c}">${ico(ESTADO_ICONO[c] ?? 'circulo')}${esc(t)}</span>`;
}
export const barritas = '<i><b></b><b></b><b></b></i>';
export function chipPrioridad(prioridad, conPalabra = '') {
  if (!prioridad || prioridad === 'normal') return '';
  const [t, c] = PRIORIDAD_TEXTO[prioridad] ?? [prioridad, 'media'];
  return `<span class="prio ${c}">${barritas}${conPalabra}${esc(t)}</span>`;
}
export function chipNivel(nivel) {
  if (!nivel) return '';
  const c = NIVEL_CLASE[nivel] ?? 'media';
  const t = nivel.charAt(0) + nivel.slice(1).toLowerCase();
  return `<span class="prio ${c}">${c === 'estrategica' ? '' : barritas}${esc(t)}</span>`;
}
/** Atributos de color por categoría (barra a la izquierda) + la etiqueta. */
export function colorCat(t) {
  const [clave, nombre] = colorDeTarea(t);
  return { attr: `data-cat="${clave}" style="--cat:var(--c-${clave})"`, chip: `<span class="chip-cat">${esc(nombre)}</span>` };
}
export function anillo(pct) {
  const L = 62.83, a = (Math.max(0, Math.min(100, pct)) / 100) * L;
  return `<span class="anillo" role="img" aria-label="Avance ${pct} %"><svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="10" class="fondo-an"/><circle cx="13" cy="13" r="10" class="arco" stroke-dasharray="${a.toFixed(2)} ${L}"/></svg></span>`;
}
export function miniMedidor(hechas, total, pct) {
  return `<div class="mini-medidor"><div class="barra-prog"><i style="width:${pct}%"></i></div><span>${total ? `${hechas} de ${total} · ` : ''}${pct} %</span></div>`;
}
export function medidor(hechas, total, unidad, nota = 'Avanza con cada parte. La tarea no se cierra sola.') {
  const pct = total ? Math.round((hechas / total) * 100) : 0;
  return `<div class="medidor" aria-live="polite"><div class="arriba"><span class="texto-avance">${hechas} de ${total} ${unidad} ${unidad === 'pasos' ? 'hechos' : 'hechas'}</span><b class="pct-grande">${pct} %</b></div>
    <div class="barra-prog"><i class="barra-avance" style="width:${pct}%"></i></div>${nota ? `<p class="nota">${esc(nota)}</p>` : ''}</div>`;
}

/**
 * Una tarea en las listas: tarjeta CERRADA COMO CARPETA (regla del dueño). Afuera solo el color de su categoría,
 * el título y el avance («3 de 9» con su barra); nunca el contenido. Si no tiene partes, se marca de un toque.
 * Lo demás (estado, prioridad, quién más la hace) está al abrirla. `t` viene de mis_responsabilidades (camelCase).
 */
export function filaBandeja(t, { espacios = new Map(), hoy = new Date(), sel = false } = {}) {
  const { attr } = colorCat(t);
  const [, nombreCat] = colorDeTarea(t);
  const conPartes = (t.partesTotal ?? 0) > 0;
  const hecha = t.estado === 'completada';
  const v = textoVence(t.fechaLimite, t.hora, hoy);
  const esp = espacios.get(t.espacioId);
  const derecha = conPartes
    ? `<span class="cosa-cuenta">${t.partesHechas ?? 0} de ${t.partesTotal}</span>`
    : `<button class="marcar" data-accion="completar" data-id="${esc(t.tareaId)}" data-version="${t.version ?? ''}" aria-label="${hecha ? 'Completada' : `Dar por terminada: ${esc(t.titulo)}`}" ${hecha ? 'disabled' : ''}>${check}</button>`;
  const sub = [v.texto && !hecha ? `<span class="${v.vencida ? 'rojo' : ''}">${esc(v.texto)}</span>` : '', esp && !esp.esPersonal ? `<span>${esc(esp.nombre)}</span>` : '',
    t.estado === 'bloqueada' ? '<span>Bloqueada</span>' : t.estado === 'en_espera' ? '<span>En espera</span>' : ''].filter(Boolean).join('');
  return `<div class="cosa${hecha ? ' hecha marcado' : ''}${sel ? ' sel' : ''}" ${attr} data-ir="tarea/${esc(t.tareaId)}" tabindex="0" role="link">
    <div class="cosa-arriba"><span class="pildora-cat" role="img" aria-label="${esc(nombreCat)}" title="${esc(nombreCat)}"></span><span class="cosa-titulo">${esc(t.titulo)}</span>${derecha}</div>
    ${sub ? `<div class="cosa-sub">${sub}</div>` : ''}
    ${conPartes ? `<div class="barra-prog" aria-hidden="true"><i style="width:${t.progreso ?? 0}%"></i></div>` : ''}</div>`;
}

/** Renglón compacto del Centro de Ejecución. `f` = {tarea, minutos, nivel, ...}. */
export function filaCentro(f, { derecha = null, meta = '' } = {}) {
  const t = f.tarea;
  const { attr, chip } = colorCat(t);
  return `<div class="fila-c" ${attr} data-ir="tarea/${esc(t.id)}" tabindex="0" role="link"><div class="cuerpo"><div class="titulo">${esc(t.titulo)}</div>
    <div class="meta">${chip}${meta}</div></div>${derecha ?? (f.minutos ? `<span class="dur">${esc(minutosTexto(f.minutos))}</span>` : '')}</div>`;
}

export function seccion(titulo, n, contenido, { roja = false, extra = '', compacta = true, pie = '' } = {}) {
  return `<div class="seccion${compacta ? ' compacta' : ''}"><div class="seccion-cab"><h2>${esc(titulo)}${n != null ? ` <span class="cuenta${roja ? ' roja' : ''}">${n}</span>` : ''}</h2>${extra}</div>
    <div class="grupo-filas">${contenido}</div>${pie}</div>`;
}

/** Estado vacío amable: invita a crear, nunca muestra datos inventados. */
export function vacio(icono, titulo, texto, boton = '') {
  return `<div class="vacio">${ico(icono)}<p class="vacio-t">${esc(titulo)}</p>${texto ? `<p class="vacio-x">${esc(texto)}</p>` : ''}${boton ? `<div class="vacio-b">${boton}</div>` : ''}</div>`;
}

export const cargando = (texto = 'Cargando…') => `<div class="cargando" role="status"><span class="girador"></span>${esc(texto)}</div>`;

export function errorCaja(mensaje, reintentar = true) {
  return `<div class="aviso error-caja">${ico('aviso')}<span>${esc(mensaje)}</span>${reintentar ? '<button class="btn" data-accion="reintentar">Reintentar</button>' : ''}</div>`;
}
