// Listas de compras (Fase 3): «Mis listas» (#listas) y una lista abierta (#lista/<id>).
// Datos: js/datos-fase3.mjs (ver js/CONTRATO-fase3.md). Lo marcado con ★ allí funciona sin internet:
// crear lista, agregar producto, comprado / no hay / desmarcar. Lo hecho sin internet se ve con «Por enviar».
// También exporta las piezas que comparten Notas y Recordatorios (selector «Compras · Notas · Recordatorios»
// y el selector de espacio).
import { ico, vacio, cargando, avatar } from '../componentes.mjs';
import { esc, mensajeError, plural, DIAS_CORTOS, MESES_CORTOS } from '../util.mjs';
import * as d3 from '../datos-fase3.mjs';

// ───────────────────────────── Piezas compartidas (Listas · Notas · Recordatorios) ─────────────────────────────

/** Selector compacto entre las tres partes (píldoras, nunca pestañas cuadradas). */
export function selectorF3(activo) {
  const ops = [['listas', 'Compras'], ['notas', 'Notas'], ['recordatorios', 'Recordatorios']];
  return `<nav class="segmento selector-f3" aria-label="Compras, notas y recordatorios">${ops.map(([r, t]) => `<a href="#${r}"${r === activo ? ' class="sel" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
}

// Espacio elegido para filtrar (se comparte entre las tres pantallas mientras la app está abierta). null = todos.
let espacioFiltro = null;
export const filtroEspacio = (app) => (app.espacios.some((e) => e.id === espacioFiltro) ? espacioFiltro : null);
export const ponerFiltroEspacio = (id) => { espacioFiltro = id || null; };
export const nombreEspacio = (e) => (e ? (e.esPersonal ? 'Personal' : e.nombre) : '');

/** Selector de espacio en píldora. `todos`: ofrece «Todos mis espacios». `minimo`: nivel mínimo para aparecer. */
export function selectorEspacio(app, elegido, { todos = true, minimo = 0, etiqueta = 'Espacio', atributo = 'data-espacio' } = {}) {
  const esps = app.espacios.filter((e) => e.nivel >= minimo);
  if (!todos && esps.length <= 1) return '';
  const ops = `${todos ? `<option value="">Todos mis espacios</option>` : ''}${esps.map((e) => `<option value="${esc(e.id)}"${e.id === elegido ? ' selected' : ''}>${esc(nombreEspacio(e))}</option>`).join('')}`;
  return `<label class="chip selector"><select ${atributo} aria-label="${esc(etiqueta)}">${ops}</select>${ico('abajo')}</label>`;
}

/** Marca discreta para lo hecho sin internet que todavía no llega al servidor. */
export const porEnviar = (x) => (x?.pendiente ? `<span class="etq-discreta por-enviar" title="Se guardó en este teléfono y se enviará al volver el internet">${ico('reloj')}Por enviar</span>` : '');

/** Aviso tras guardar: dice si quedó en el teléfono (sin internet). */
export const avisoGuardado = (app, texto) => app.aviso(app.datos.hayConexion() ? texto : `${texto} Se enviará cuando vuelva el internet.`);

/** Primer espacio donde puedo hacer algo (para crear): el filtrado si sirve, si no el personal, si no el primero. */
export function espacioParaCrear(app, minimo) {
  const ok = app.espacios.filter((e) => e.nivel >= minimo);
  const f = filtroEspacio(app);
  return (ok.find((e) => e.id === f) ?? ok.find((e) => e.esPersonal) ?? ok[0])?.id ?? null;
}

/** Hora corta (es-DO). */
export const horaCorta = (iso) => { try { return new Date(iso).toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
/** «hoy 3:40 p. m.», «ayer», «2 dic». */
export function cuandoCorto(iso, ahora = new Date()) {
  if (!iso) return '';
  const d = new Date(iso);
  const dia = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dif = Math.round((dia(ahora) - dia(d)) / 86_400_000);
  if (dif === 0) return `hoy ${horaCorta(iso)}`;
  if (dif === 1) return 'ayer';
  return d.toLocaleDateString('es-DO', { day: 'numeric', month: 'short' }).replace('.', '');
}

// ───────────────────────────── Lógica pura (con pruebas en pruebas/fase3-ui.test.mjs) ─────────────────────────────

const FORMATO = new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP', minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** Dinero en pesos dominicanos (RD$). */
export const dinero = (n) => FORMATO.format(Number(n) || 0);

/** «3 de 8 comprados» (los «no hay» no cuentan como por comprar). */
export function textoAvance(t) {
  if (!t?.productos) return 'Sin productos';
  const base = t.productos - (t.noHay ?? 0);
  return base > 0 ? `${t.comprados} de ${base} comprados` : `${plural(t.noHay, 'producto', 'productos')} sin conseguir`;
}
export const pctAvance = (t) => { const base = (t?.productos ?? 0) - (t?.noHay ?? 0); return base > 0 ? Math.round((t.comprados / base) * 100) : 0; };

/** Lee «2», «1.5», «2,5 lb», «3 paquetes» → { cantidad, unidad }. Vacío → nada. */
export function leerCantidad(texto) {
  const s = String(texto ?? '').trim();
  if (!s) return { cantidad: null, unidad: null };
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!m) return { cantidad: null, unidad: s.slice(0, 30) };
  const n = Number(m[1].replace(',', '.'));
  return { cantidad: n > 0 ? n : null, unidad: m[2].trim().slice(0, 30) || null };
}
/** «2 lb», «3», «» (1 sin unidad no se muestra). */
export function textoCantidad(p) {
  const n = Number(p?.cantidad ?? 1);
  const num = Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
  if (p?.unidad) return `${num} ${p.unidad}`;
  return n === 1 ? '' : num;
}

/** Separa por estado: por comprar arriba, «no hay» en medio, comprados abajo (cada uno en su orden). */
export function separarProductos(productos) {
  const r = { pendientes: [], noHay: [], comprados: [] };
  for (const p of productos ?? []) (p.estado === 'comprado' ? r.comprados : p.estado === 'no_hay' ? r.noHay : r.pendientes).push(p);
  return r;
}

// ── Casi todo con un toque (regla del dueño): la persona solo escribe el nombre del producto ──
export const CANTIDADES = [1, 2, 3];
export const UNIDADES = [['', 'unidad'], ['lb', 'lb'], ['paquete', 'paquete'], ['litro', 'litro']];
const sinTildes = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
// Palabras (o comienzos de palabra) → categoría del producto. Gana la coincidencia más larga.
const CATEGORIAS_PRODUCTO = {
  'Frutas y vegetales': ['platano', 'guineo', 'yuca', 'papa', 'cebolla', 'ajo', 'tomate', 'aguacate', 'limon', 'naranja', 'manzana', 'lechuga', 'zanahoria',
    'aji', 'pina', 'lechosa', 'fruta', 'vegetal', 'auyama', 'batata', 'cilantro', 'apio', 'mango', 'pepino', 'repollo', 'name', 'uva', 'sandia', 'melon'],
  'Carnes y pescados': ['pollo', 'carne', 'res', 'cerdo', 'salami', 'jamon', 'pescado', 'chuleta', 'longaniza', 'camaron', 'chivo', 'pechuga', 'muslo', 'tocino'],
  'Lácteos y huevos': ['lech', 'queso', 'yogur', 'mantequilla', 'huevo', 'crema'],
  'Panadería': ['pan', 'galleta', 'bizcocho', 'pastel'],
  'Víveres': ['arro', 'habichuela', 'azucar', 'sal', 'aceite', 'pasta', 'espagueti', 'harina', 'caf', 'avena', 'sardina', 'atun', 'salsa', 'sopita',
    'maiz', 'lenteja', 'gandul', 'cereal', 'vinagre', 'oregano', 'sazon', 'chocolate', 'mayonesa', 'ketchup', 'molondron'],
  Bebidas: ['agua', 'refresco', 'jugo', 'cerveza', 'malta', 'soda', 'te '],
  Limpieza: ['deterg', 'cloro', 'jabon de cuaba', 'jabon de fregar', 'suavizante', 'desinfectante', 'mistolin', 'escoba', 'suape', 'funda', 'esponja',
    'lavaplatos', 'papel toalla', 'servilleta', 'insecticida', 'ambientador'],
  'Higiene personal': ['jabon', 'champu', 'shampoo', 'pasta dental', 'crema dental', 'cepillo de diente', 'desodorante', 'papel higienico', 'toalla sanitaria',
    'panal', 'afeitar', 'hilo dental', 'acondicionador'],
  Farmacia: ['pastilla', 'acetaminofen', 'alcohol', 'curita', 'vitamina', 'jarabe', 'gasa', 'ibuprofeno', 'medicina', 'medicamento', 'termometro', 'suero', 'algodon'],
  'Ferretería': ['tornillo', 'clavo', 'pintura', 'brocha', 'cemento', 'tubo', 'cable', 'bombillo', 'cinta', 'lija', 'pegamento', 'tuerca', 'llave', 'manguera'],
  Oficina: ['papel bond', 'lapiz', 'boligrafo', 'cuaderno', 'grapa', 'folder', 'tinta', 'toner', 'sobre', 'marcador'],
};
/** Categoría sugerida por el nombre del producto. null si no se reconoce. */
export function categoriaProducto(nombre) {
  const t = ` ${sinTildes(nombre).replace(/[^a-z0-9ñ ]+/g, ' ')} `;
  let mejor = null;
  for (const [cat, palabras] of Object.entries(CATEGORIAS_PRODUCTO)) {
    for (const w of palabras) {
      if (t.includes(` ${w.trim()}`) && (!mejor || w.length > mejor[1].length)) mejor = [cat, w];
    }
  }
  return mejor?.[0] ?? null;
}
const NOMBRE_TIPO = { supermercado: 'Compra del súper', farmacia: 'Farmacia', hogar: 'Cosas de la casa', materiales: 'Materiales', repuestos: 'Repuestos', oficina: 'Oficina', otra: 'Lista' };
/** Nombre sugerido para una lista nueva: «Compra del súper · vie 4 dic» (se puede cambiar). */
export const nombreSugeridoLista = (tipo, fecha = new Date()) => `${NOMBRE_TIPO[tipo] ?? 'Lista'} · ${DIAS_CORTOS[fecha.getDay()]} ${fecha.getDate()} ${MESES_CORTOS[fecha.getMonth()]}`;
/** Lo que se guarda al agregar con solo el nombre (lo demás, de los chips o por defecto). */
export function datosNuevoProducto(nombre, { cantidad = 1, unidad = '', responsable = null } = {}) {
  const d = {};
  if (cantidad && cantidad !== 1) d.cantidad = cantidad;
  if (unidad) d.unidad = unidad;
  if (responsable) d.responsable = responsable;
  const c = categoriaProducto(nombre);
  if (c) d.categoria = c;
  return d;
}
/**
 * Productos frecuentes: `nombres` = [[nombre, peso]…]. Se suman sin importar mayúsculas ni tildes, se quitan los que ya están
 * por comprar (`excluir`) y quedan los `n` más usados, con el nombre como se escribió la última vez.
 */
export function frecuentesDe(nombres, excluir = [], n = 8) {
  const fuera = new Set(excluir.map(sinTildes));
  const cuenta = new Map();
  for (const [nombre, peso = 1] of nombres) {
    const k = sinTildes(nombre);
    if (!k || fuera.has(k)) continue;
    const x = cuenta.get(k) ?? { nombre, n: 0 };
    x.n += peso; x.nombre = nombre;
    cuenta.set(k, x);
  }
  return [...cuenta.values()].sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, 'es')).slice(0, n).map((x) => x.nombre);
}
// Lo que esta persona agrega en cada espacio (en este teléfono), para sugerirlo después.
const CLAVE_FREC = (esp) => `paso-a-paso-frecuentes:${esp}`;
function leerFrecLocal(esp) { try { return JSON.parse(globalThis.localStorage?.getItem(CLAVE_FREC(esp)) ?? '[]'); } catch { return []; } }
function anotarFrecuente(esp, nombre) {
  try {
    const xs = leerFrecLocal(esp).filter(([x]) => sinTildes(x) !== sinTildes(nombre));
    const antes = leerFrecLocal(esp).find(([x]) => sinTildes(x) === sinTildes(nombre))?.[1] ?? 0;
    globalThis.localStorage?.setItem(CLAVE_FREC(esp), JSON.stringify([[nombre, antes + 1], ...xs].slice(0, 60)));
  } catch { /* sin almacenamiento: no pasa nada */ }
}

/** Chips de cantidad (1 · 2 · 3 · +) y unidad (unidad · lb · paquete · litro). `extraUnidad`: una unidad escrita antes que no está en la lista. */
export function chipsCantidad(cantidad, unidad, extraUnidad = null) {
  const op = (attr, sel, texto, extra = '') => `<button type="button" class="chip-op" ${attr} aria-pressed="${sel}"${sel ? ' data-sel' : ''}${extra}>${esc(texto)}</button>`;
  const mas = cantidad > 3 || (cantidad && !Number.isInteger(cantidad));
  const unis = [...UNIDADES, ...(extraUnidad && !UNIDADES.some(([k]) => k === extraUnidad) ? [[extraUnidad, extraUnidad]] : [])];
  return `${CANTIDADES.map((n) => op(`data-cant="${n}"`, n === cantidad, String(n))).join('')}${op('data-cant="mas"', mas, mas ? String(cantidad).replace('.', ',') : '+', ' aria-label="Más cantidad"')}
    <span class="sep-chips" aria-hidden="true"></span>${unis.map(([k, t]) => op(`data-uni="${esc(k)}"`, k === (unidad ?? ''), t)).join('')}`;
}
/** Conecta los chips de cantidad/unidad dentro de `caja` sobre `v` ({cantidad, unidad}); vuelve a pintarlos al tocar. */
function conectarCantidad(caja, v, extraUnidad = null) {
  const pintarChips = () => {
    caja.innerHTML = chipsCantidad(v.cantidad, v.unidad, extraUnidad);
    caja.querySelectorAll('[data-sel]').forEach((b) => b.classList.add('sel'));
    caja.querySelectorAll('[data-cant]').forEach((b) => {
      b.onclick = () => { v.cantidad = b.dataset.cant === 'mas' ? (v.cantidad >= 3 ? Math.floor(v.cantidad) + 1 : 4) : Number(b.dataset.cant); pintarChips(); caja.querySelector('[data-cant="mas"]').focus?.(); if (b.dataset.cant !== 'mas') caja.querySelector(`[data-cant="${b.dataset.cant}"]`)?.focus?.(); };
    });
    caja.querySelectorAll('[data-uni]').forEach((b) => { b.onclick = () => { v.unidad = b.dataset.uni; pintarChips(); caja.querySelector(`[data-uni="${CSS.escape(b.dataset.uni)}"]`)?.focus?.(); }; });
  };
  pintarChips();
}
/** Chips de personas con «Yo» primero; tocar la elegida otra vez la quita. */
export function chipsPersonas(gente, elegido, yo) {
  const orden = [...gente].sort((a, b) => (b.usuarioId === yo) - (a.usuarioId === yo));
  return orden.map((g) => `<button type="button" class="chip-op${g.usuarioId === elegido ? ' sel' : ''}" data-u="${esc(g.usuarioId)}" aria-pressed="${g.usuarioId === elegido}">${avatar(g.usuarioId, g.nombre, true)}${esc(g.usuarioId === yo ? 'Yo' : g.nombre)}</button>`).join('');
}

const TIPO_TEXTO = Object.fromEntries(d3.TIPOS_LISTA);
export const textoTipo = (t) => TIPO_TEXTO[t] ?? 'Otra';

// ───────────────────────────── Pantalla ─────────────────────────────

const estado = { archivadas: false };

export async function mostrar(cont, app, param) {
  if (param) return pintarLista(cont, app, param);
  return pintarMisListas(cont, app);
}
export const pintar = mostrar;

async function pintarMisListas(cont, app) {
  const espacio = filtroEspacio(app);
  const puedeCrear = app.espacios.some((e) => e.nivel >= 30);
  cont.innerHTML = `<header class="banda"><div class="cabeza"><div class="titulos"><h1>Listas de compras</h1></div>${app.botonPerfil()}</div>
    ${selectorF3('listas')}</header>
    <div class="herramientas-f3">${selectorEspacio(app, espacio)}
      ${puedeCrear ? `<button class="btn prim" type="button" data-nueva>${ico('mas')}Nueva lista</button>` : ''}</div>
    <div class="lugar-listas">${cargando()}</div>`;
  cont.querySelector('[data-espacio]')?.addEventListener('change', (ev) => { ponerFiltroEspacio(ev.target.value); pintarMisListas(cont, app); });
  cont.querySelector('[data-nueva]')?.addEventListener('click', () => abrirNuevaLista(app));

  const listas = await d3.misListas(espacio, { archivadas: estado.archivadas });
  const totales = await Promise.all(listas.map((l) => (l.pendiente ? Promise.resolve(null) : d3.totalesLista(l.id).catch(() => null))));
  const lugar = cont.querySelector('.lugar-listas');
  const esps = app.espaciosPorId();

  if (!listas.length) {
    lugar.innerHTML = estado.archivadas
      ? vacio('caja', 'No hay listas archivadas', 'Cuando archives una lista terminada, la encontrarás aquí.', '<button class="btn sec" type="button" data-activas>Ver mis listas</button>')
      : vacio('bolsa', 'Todavía no tienes listas de compras', puedeCrear
        ? 'Crea una lista para el súper, la farmacia o la ferretería. Si es de un grupo, todos ven lo que falta y quién lo compró.'
        : 'Cuando alguien de tu grupo cree una lista, la verás aquí.', puedeCrear ? `<button class="btn prim" type="button" data-nueva>${ico('mas')}Crear mi primera lista</button>` : '')
      + (estado.archivadas ? '' : '<div class="pie-listas"><button class="btn fantasma" type="button" data-archivadas>Ver archivadas</button></div>');
  } else {
    const filas = listas.map((l, i) => {
      const t = totales[i];
      const e = esps.get(l.espacioId);
      const pct = pctAvance(t);
      // Cerrada como carpeta: tipo, nombre y avance («2 de 6»); los productos se ven al abrirla.
      return `<div class="cosa lista-fila" data-ir="lista/${esc(l.id)}" tabindex="0" role="link">
        <div class="cosa-arriba"><span class="ico-f3">${ico('bolsa')}</span><span class="cosa-titulo">${esc(l.nombre)}</span>
          ${t ? `<span class="cosa-cuenta${t.productos && t.pendientes === 0 ? ' listo' : ''}">${esc(textoAvance(t).replace(/ comprados$/, ''))}</span>` : ''}</div>
        <div class="cosa-sub"><span>${esc(textoTipo(l.tipo))}</span>${e && !e.esPersonal ? `<span>${esc(e.nombre)}</span>` : ''}${porEnviar(l)}</div>
        ${t?.productos ? `<div class="barra-prog" aria-hidden="true"><i style="width:${pct}%"></i></div>` : ''}</div>`;
    }).join('');
    lugar.innerHTML = `<div class="seccion compacta"><div class="seccion-cab"><h2>${estado.archivadas ? 'Archivadas' : 'Mis listas'} <span class="cuenta">${listas.length}</span></h2></div>
      <div class="pila">${filas}</div></div>
      <div class="pie-listas">${estado.archivadas ? '<button class="btn fantasma" type="button" data-activas>Volver a mis listas</button>' : '<button class="btn fantasma" type="button" data-archivadas>Ver archivadas</button>'}</div>`;
  }
  lugar.querySelector('[data-nueva]')?.addEventListener('click', () => abrirNuevaLista(app));
  lugar.querySelector('[data-archivadas]')?.addEventListener('click', () => { estado.archivadas = true; pintarMisListas(cont, app); });
  lugar.querySelector('[data-activas]')?.addEventListener('click', () => { estado.archivadas = false; pintarMisListas(cont, app); });
}

/** Hoja «Nueva lista» (también se puede abrir desde el botón +): se elige el tipo y el nombre ya viene puesto. */
export function abrirNuevaLista(app, nombreInicial = '') {
  let espacio = espacioParaCrear(app, 30);
  if (!espacio) { app.aviso('Para crear listas necesitas rol de responsable o mayor en algún espacio.', 'error'); return; }
  let tipo = 'supermercado';
  let escrito = Boolean(nombreInicial.trim()); // si la persona cambia el nombre, ya no se sugiere otro
  app.hoja(`<div class="hoja-cab"><h2>Nueva lista</h2>${selectorEspacio(app, espacio, { todos: false, minimo: 30, etiqueta: 'Espacio de la lista', atributo: 'data-en' })}</div>
    <form class="form-hoja" novalidate>
      <div class="campo"><span>¿Para qué es?</span><div class="chips elegir" data-tipos>
        ${d3.TIPOS_LISTA.map(([k, v]) => `<button type="button" class="chip-op${k === tipo ? ' sel' : ''}" data-t="${k}" aria-pressed="${k === tipo}">${esc(v)}</button>`).join('')}</div></div>
      <label class="campo"><span>Nombre <small>(ya viene puesto; cámbialo si quieres)</small></span><input name="nombre" maxlength="120" required enterkeyhint="done" value="${esc(escrito ? nombreInicial : nombreSugeridoLista(tipo))}"></label>
      <p class="error" role="alert" hidden></p>
      <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit" autofocus>${ico('check')}Crear lista</button></div>
    </form>`, (h) => {
    const f = h.querySelector('form');
    h.querySelector('[data-en]')?.addEventListener('change', (ev) => { espacio = ev.target.value; });
    f.nombre.addEventListener('input', () => { escrito = Boolean(f.nombre.value.trim()); });
    h.querySelectorAll('[data-t]').forEach((b) => {
      b.onclick = () => {
        tipo = b.dataset.t;
        h.querySelectorAll('[data-t]').forEach((x) => { x.classList.toggle('sel', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        if (!escrito) f.nombre.value = nombreSugeridoLista(tipo);
      };
    });
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const err = f.querySelector('.error');
      err.hidden = true;
      const nombre = f.nombre.value.trim() || nombreSugeridoLista(tipo);
      const boton = f.querySelector('[type=submit]');
      boton.disabled = true;
      try {
        const id = await d3.crearLista({ espacioId: espacio, nombre, tipo });
        app.cerrarHoja();
        avisoGuardado(app, 'Lista creada.');
        app.ir(`lista/${id}`);
      } catch (e) { err.textContent = mensajeError(e); err.hidden = false; boton.disabled = false; }
    };
  });
}

// ───────────────────────────── Una lista abierta ─────────────────────────────

const POR_PAGINA = 50;
// Páginas abiertas por lista y estado (se conservan al refrescar en vivo).
const paginas = new Map();
const comprasAbiertas = new Set(); // listas con «Ver los comprados» abierto (se respeta al refrescar)
const llavePag = (id, est) => `${id}:${est}`;

async function leerProductos(id, est) {
  const n = paginas.get(llavePag(id, est)) ?? 1;
  let despuesDe = null;
  let r = null;
  const productos = [];
  for (let i = 0; i < n; i++) {
    r = await d3.abrirLista(id, { estado: est, despuesDe, limite: POR_PAGINA });
    productos.push(...r.productos);
    despuesDe = r.siguiente;
    if (despuesDe == null) break;
  }
  return { ...r, productos, siguiente: despuesDe };
}

function permisosLista(app, l) {
  const e = app.espaciosPorId().get(l?.espacioId);
  const nivel = e?.nivel ?? 0;
  const mia = l?.creadaPor === app.datos.miId();
  const archivada = Boolean(l?.archivadaEn);
  return {
    espacio: e, nivel, archivada,
    marcar: nivel >= 20 && !archivada,
    agregar: nivel >= 30 && !archivada,
    editarProducto: nivel >= 30 && !archivada,
    responsable: nivel >= 40 && !archivada && e && !e.esPersonal,
    editarLista: (mia && nivel >= 30) || nivel >= 40,
    duplicar: nivel >= 30,
  };
}

// Frecuentes del espacio: lo que esta persona agrega seguido (en este teléfono) y lo de las otras listas recientes del espacio.
const frecServidor = new Map(); // espacioId → [[nombre, peso]…] (se lee una vez por sesión)
async function nombresDelEspacio(espacioId, listaActual) {
  if (frecServidor.has(espacioId)) return frecServidor.get(espacioId);
  const nombres = [];
  try {
    const otras = (await d3.misListas(espacioId)).filter((x) => x.id !== listaActual && !x.pendiente).slice(0, 3);
    for (const o of otras) {
      const r = await d3.abrirLista(o.id, { limite: 100 });
      for (const pr of r.productos) nombres.push([pr.nombre, 1]);
    }
  } catch { /* sin internet ni copia: solo los de este teléfono */ }
  frecServidor.set(espacioId, nombres);
  return nombres;
}
async function pintarFrecuentes(cont, app, l, agregar, pendientes = null) {
  const caja = cont.querySelector('[data-frecuentes]');
  if (!caja) return;
  let porComprar = pendientes;
  if (!porComprar) { try { porComprar = (await d3.abrirLista(l.id, { estado: 'pendiente', limite: 500 })).productos; } catch { porComprar = []; } }
  const deServidor = await nombresDelEspacio(l.espacioId, l.id);
  const locales = leerFrecLocal(l.espacioId).map(([nombre, n]) => [nombre, n * 2]); // lo mío pesa más
  const xs = frecuentesDe([...deServidor, ...locales], porComprar.map((x) => x.nombre), 8);
  caja.hidden = !xs.length;
  caja.innerHTML = xs.length ? `<span class="etq-chips">Frecuentes:</span>${xs.map((n) => `<button type="button" class="chip-op frecuente" data-frec="${esc(n)}" aria-label="Agregar ${esc(n)}">${ico('mas')}${esc(n)}</button>`).join('')}` : '';
  caja.querySelectorAll('[data-frec]').forEach((b) => { b.onclick = () => { b.disabled = true; agregar(b.dataset.frec); }; });
}

// `real`: el contenedor que queda a la vista (al armar escondido en `cont`, los botones deben actuar sobre `real`).
async function pintarLista(cont, app, id, real = cont) {
  cont.innerHTML = `<div class="barra-sup"><a class="btn-icono" href="#listas" aria-label="Volver a mis listas">${ico('atras')}</a><span class="medio"></span></div>${cargando()}`;
  const [pend, nohay, comp] = await Promise.all(['pendiente', 'no_hay', 'comprado'].map((est) => leerProductos(id, est)));
  const l = pend.lista ?? nohay.lista ?? comp.lista;
  if (!l) {
    cont.innerHTML = `<div class="barra-sup"><a class="btn-icono" href="#listas" aria-label="Volver a mis listas">${ico('atras')}</a></div>
      ${vacio('bolsa', 'Esta lista no está disponible', 'Puede que la hayan archivado o que ya no tengas acceso a ella.', '<a class="btn sec" href="#listas">Ver mis listas</a>')}`;
    return;
  }
  const t = comp.totales ?? pend.totales;
  const p = permisosLista(app, l);
  const e = p.espacio;
  // Abierta por dentro (estilo C): cabecera azul con nombre, «2 de 6» y su barra; debajo UNA tarjeta con el campo
  // «Escribe y pulsa Enter» (uno por uno) y lo que falta por comprar; lo comprado queda plegado.
  cont.innerHTML = `<div class="banda solapa banda-lista"><div class="barra-sup"><a class="btn fantasma" href="#listas" aria-label="Volver a mis listas">${ico('atras')}<span>Listas</span></a>
      <span class="medio">${e ? esc(nombreEspacio(e)) : ''}</span>
      <button class="btn-icono" type="button" data-opciones-lista aria-label="Opciones de la lista">${ico('mas-opc')}</button></div>
    <header class="cabeza-lista"><h1>${esc(l.nombre)}</h1>
      <div class="meta-lista"><span>${esc(textoTipo(l.tipo))}</span><b>${esc(textoAvance(t))}</b>${porEnviar(l)}</div>
      ${t.productos ? `<div class="barra-prog" role="progressbar" aria-label="Comprado" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctAvance(t)}"><i style="width:${pctAvance(t)}%"></i></div>` : ''}</header></div>
    <section class="tarjeta dentro-lista" aria-label="Productos">
    ${p.archivada ? `<div class="aviso info">${ico('caja')}<span>Esta lista está archivada: solo se puede ver.</span>${p.editarLista ? '<button class="btn" type="button" data-desarchivar>Desarchivar</button>' : ''}</div>` : ''}
    ${p.agregar ? `<form class="agregar agregar-producto" data-agregar autocomplete="off">
      <input name="nombre" maxlength="200" placeholder="Escribe y pulsa Enter" aria-label="Producto que hay que comprar" enterkeyhint="enter">
      <button class="btn-redondo" type="submit" aria-label="Agregar producto">${ico('mas')}</button></form>
      <div class="rapidos-f3">
        <div class="chips chips-rapidos" role="group" aria-label="Cantidad y unidad" data-cantidad></div>
        ${p.responsable ? '<div class="chips chips-rapidos" role="group" aria-label="¿Quién lo compra?" data-quien hidden></div>' : ''}
        <div class="chips chips-rapidos frecuentes-f3" role="group" aria-label="Agregar de un toque" data-frecuentes hidden></div>
      </div>` : ''}
    <div class="lugar-productos"></div></section>`;

  const lugar = cont.querySelector('.lugar-productos');
  const productos = { pendientes: pend.productos, noHay: nohay.productos, comprados: comp.productos };
  pintarProductos(lugar, app, l, t, productos, { pend: pend.siguiente, nohay: nohay.siguiente, comp: comp.siguiente }, p, real);

  const recargar = () => pintarListaSilencio(real, app, id);
  // Agregar: la persona solo escribe el nombre (o toca un frecuente). Cantidad, unidad y quién lo compra son chips
  // (por defecto 1, unidad, nadie); la categoría se pone sola por el nombre. El campo queda listo para el siguiente.
  const f = cont.querySelector('[data-agregar]');
  if (f) {
    const v = { cantidad: 1, unidad: '', responsable: null };
    const cajaCant = cont.querySelector('[data-cantidad]');
    conectarCantidad(cajaCant, v);
    const cajaQuien = cont.querySelector('[data-quien]');
    const pintarQuien = (gente) => {
      cajaQuien.innerHTML = `<span class="etq-chips">Lo compra:</span>${chipsPersonas(gente, v.responsable, app.datos.miId())}`;
      cajaQuien.hidden = false;
      cajaQuien.querySelectorAll('[data-u]').forEach((b) => { b.onclick = () => { v.responsable = v.responsable === b.dataset.u ? null : b.dataset.u; pintarQuien(gente); }; });
    };
    if (cajaQuien) app.datos.integrantes(l.espacioId).then((g) => pintarQuien(g.filter((x) => x.nivel >= 20))).catch(() => {});
    const agregar = async (nombre) => {
      const datosP = datosNuevoProducto(nombre, v);
      Object.assign(v, { cantidad: 1, unidad: '' }); // la cantidad vuelve a 1 para el siguiente; quién lo compra se mantiene
      conectarCantidad(cajaCant, v);
      try {
        await d3.agregarProducto(l.id, nombre, datosP);
        anotarFrecuente(l.espacioId, nombre);
        if (!app.datos.hayConexion()) app.aviso(`«${nombre}» quedó en el teléfono. Se enviará al volver el internet.`);
        await recargarProductos(real, app, id);
        pintarFrecuentes(real, app, l, agregar);
      } catch (e) { app.aviso(e, 'error'); }
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const nombre = f.nombre.value.trim();
      if (!nombre) { f.nombre.focus(); return; }
      f.nombre.value = '';
      f.nombre.focus();
      await agregar(nombre);
    };
    pintarFrecuentes(cont, app, l, agregar, pend.productos);
  }
  cont.querySelector('[data-opciones-lista]').onclick = () => opcionesLista(app, l, p, recargar);
  cont.querySelector('[data-desarchivar]')?.addEventListener('click', async () => {
    try { await d3.archivarLista(l.id, { archivar: false, version: l.version }); app.aviso('La lista volvió a tus listas.'); recargar(); } catch (e) { app.aviso(e, 'error'); if (e.code === 'PT409') recargar(); }
  });
}

/** Vuelve a pintar la lista sin «Cargando…» (después de una acción propia). */
async function pintarListaSilencio(cont, app, id) {
  const temp = document.createElement('div');
  try { await pintarLista(temp, app, id, cont); } catch (e) { app.aviso(e, 'error'); return; }
  if (!cont.isConnected) return;
  const y = window.scrollY;
  cont.replaceChildren(...temp.childNodes);
  window.scrollTo(0, y);
}
/** Solo la parte de productos y el encabezado (deja el campo de agregar con el foco). */
async function recargarProductos(cont, app, id) {
  const temp = document.createElement('div');
  try { await pintarLista(temp, app, id, cont); } catch (e) { app.aviso(e, 'error'); return; }
  if (!cont.isConnected) return;
  const y = window.scrollY;
  for (const sel of ['.barra-sup', '.cabeza-lista', '.lugar-productos']) {
    const viejo = cont.querySelector(sel);
    const nuevo = temp.querySelector(sel);
    if (viejo && nuevo) viejo.replaceWith(nuevo);
  }
  // La parte nueva trae sus propios oyentes (los pone pintarProductos dentro de temp).
  window.scrollTo(0, y);
}

function filaProducto(pr, p) {
  const cant = textoCantidad(pr);
  const comprado = pr.estado === 'comprado';
  const noHay = pr.estado === 'no_hay';
  const meta = [];
  if (comprado) {
    meta.push(`<span class="quien-compro">${ico('check')}Lo compró ${esc(pr.compradoPorNombre ?? 'alguien')}${pr.compradoEn ? ` · ${esc(cuandoCorto(pr.compradoEn))}` : ''}</span>`);
    if (pr.precioReal != null) meta.push(`<span>${esc(dinero(pr.precioReal * (pr.cantidad ?? 1)))}${pr.precioEstimado != null ? ` <small>(est. ${esc(dinero(pr.precioEstimado * (pr.cantidad ?? 1)))})</small>` : ''}</span>`);
  } else {
    if (noHay) meta.push(`<span class="estado e-canc">${ico('cerrar')}No hay</span>`);
    if (pr.responsableNombre) meta.push(`<span>Lo compra: <b>${esc(pr.responsableNombre)}</b></span>`);
    if (pr.precioEstimado != null) meta.push(`<span>Est. ${esc(dinero(pr.precioEstimado * (pr.cantidad ?? 1)))}</span>`);
  }
  if (pr.observaciones) meta.push(`<span class="obs">${esc(pr.observaciones)}</span>`);
  const porEnv = porEnviar(pr);
  const accionMarcar = comprado ? 'desmarcar' : 'comprar';
  const etiquetaMarcar = comprado ? `Desmarcar «${pr.nombre}» (volver a por comprar)` : `Marcar «${pr.nombre}» como comprado`;
  return `<div class="fila producto${comprado ? ' hecha marcado' : ''}${noHay ? ' no-hay' : ''}" data-prod="${esc(pr.id)}">
    <button class="marcar" type="button" data-accion="${accionMarcar}" aria-label="${esc(etiquetaMarcar)}"${p.marcar ? '' : ' disabled'}><span><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span></button>
    <div class="cuerpo"><div class="titulo">${esc(pr.nombre)}${cant ? ` <span class="cant">${esc(cant)}</span>` : ''}</div>
      ${meta.length || porEnv ? `<div class="meta">${meta.join('')}${porEnv}</div>` : ''}</div>
    ${!comprado && !noHay && p.marcar ? `<button class="btn fantasma no-hay-btn" type="button" data-accion="no-hay" aria-label="No hay «${esc(pr.nombre)}»">No hay</button>` : ''}
    <button class="btn-icono" type="button" data-accion="opciones" aria-label="Más opciones de «${esc(pr.nombre)}»">${ico('mas-opc')}</button></div>`;
}

function pintarProductos(lugar, app, l, t, ps, siguiente, p, real) {
  const cont = () => real;
  const filasDe = (lista, clave) => `<div class="dt-filas">${lista.map((x) => filaProducto(x, p)).join('')}</div>
    ${siguiente[clave] != null ? `<div class="mas-paginas"><button class="btn sec" type="button" data-mas="${clave}">Ver más</button></div>` : ''}`;
  const verComp = comprasAbiertas.has(l.id);
  const sec = (titulo, lista, clave) => {
    if (!lista.length) return '';
    if (clave === 'pend') return filasDe(lista, clave);
    if (clave === 'nohay') return `<h3 class="sub-dentro">${titulo} <span class="cuenta">${t.noHay}</span></h3>${filasDe(lista, clave)}`;
    // Lo comprado, plegado: «Ver los 3 comprados».
    return `<div class="ver-hechas"><button type="button" data-ver-comprados aria-expanded="${verComp}" aria-controls="comprados-${esc(l.id)}">${verComp ? 'Ocultar lo comprado' : `Ver ${t.comprados === 1 ? 'el comprado' : `los ${t.comprados} comprados`}`}${ico('abajo')}</button></div>
      <div class="lista-comprados" id="comprados-${esc(l.id)}" ${verComp ? '' : 'hidden'}>${filasDe(lista, clave)}</div>`;
  };

  const total = ps.pendientes.length + ps.noHay.length + ps.comprados.length;
  const vacioHTML = !total ? vacio('bolsa', 'La lista está vacía', p.agregar ? 'Escribe arriba lo que hay que comprar. Cada quien marca lo que compra y todos lo ven.' : 'Todavía no hay productos en esta lista.')
    .replace('class="vacio"', 'class="vacio chico"') : '';
  const listo = total && !ps.pendientes.length && t.pendientes === 0
    ? `<div class="aviso ok">${ico('check')}<span>¡Todo comprado!</span>${p.editarLista && !p.archivada ? '<button class="btn" type="button" data-archivar-listo>Archivar la lista</button>' : ''}</div>` : '';

  // Totales discretos (solo si hay precios).
  const conPrecios = t.totalEstimado > 0 || t.totalReal > 0;
  const totales = conPrecios ? `<dl class="totales-lista">
      <div><dt>Estimado</dt><dd>${esc(dinero(t.totalEstimado))}</dd></div>
      <div><dt>Gastado</dt><dd>${esc(dinero(t.totalReal))}</dd></div>
      ${t.estimadoPendiente > 0 ? `<div><dt>Falta (est.)</dt><dd>${esc(dinero(t.estimadoPendiente))}</dd></div>` : ''}
      ${t.diferencia ? `<div><dt>Diferencia</dt><dd class="${t.diferencia > 0 ? 'rojo' : 'verde'}">${t.diferencia > 0 ? '+' : '−'}${esc(dinero(Math.abs(t.diferencia)))}</dd></div>` : ''}
    </dl>${t.compradosSinPrecio ? `<p class="nota">${esc(plural(t.compradosSinPrecio, 'comprado', 'comprados'))} sin precio anotado.</p>` : ''}` : '';

  lugar.innerHTML = `${listo}${vacioHTML}${sec('Por comprar', ps.pendientes, 'pend')}${sec('No hay', ps.noHay, 'nohay')}${sec('Comprados', ps.comprados, 'comp')}${totales}`;

  lugar.querySelector('[data-ver-comprados]')?.addEventListener('click', (ev) => {
    if (comprasAbiertas.has(l.id)) comprasAbiertas.delete(l.id); else comprasAbiertas.add(l.id);
    const abrir = comprasAbiertas.has(l.id);
    const b = ev.currentTarget;
    b.setAttribute('aria-expanded', String(abrir));
    b.firstChild.textContent = abrir ? 'Ocultar lo comprado' : `Ver ${t.comprados === 1 ? 'el comprado' : `los ${t.comprados} comprados`}`;
    lugar.querySelector('.lista-comprados').hidden = !abrir;
  });
  lugar.querySelectorAll('[data-mas]').forEach((b) => {
    b.onclick = async () => {
      const est = { pend: 'pendiente', nohay: 'no_hay', comp: 'comprado' }[b.dataset.mas];
      const k = llavePag(l.id, est);
      paginas.set(k, (paginas.get(k) ?? 1) + 1);
      b.disabled = true;
      await recargarProductos(cont(), app, l.id);
    };
  });
  lugar.querySelector('[data-archivar-listo]')?.addEventListener('click', async () => {
    try { await d3.archivarLista(l.id, { archivar: true, version: l.version }); app.aviso('Lista archivada.'); app.ir('listas'); } catch (e) { app.aviso(e, 'error'); }
  });
  const todos = [...ps.pendientes, ...ps.noHay, ...ps.comprados];
  lugar.querySelectorAll('.producto').forEach((fila) => {
    const pr = todos.find((x) => x.id === fila.dataset.prod);
    fila.querySelectorAll('[data-accion]').forEach((b) => {
      b.onclick = async () => {
        const acc = b.dataset.accion;
        if (acc === 'opciones') { opcionesProducto(app, l, pr, p, () => recargarProductos(cont(), app, l.id)); return; }
        b.disabled = true;
        // Se ve al instante; luego se confirma con lo del servidor.
        if (acc === 'comprar') fila.classList.add('hecha', 'marcado');
        if (acc === 'desmarcar') fila.classList.remove('hecha', 'marcado');
        try {
          if (acc === 'comprar') await d3.marcarComprado(pr.id, { version: pr.version });
          else if (acc === 'desmarcar') await d3.desmarcarProducto(pr.id, { version: pr.version });
          else if (acc === 'no-hay') await d3.marcarNoHay(pr.id, { version: pr.version });
        } catch (e) {
          if (e.code !== 'CONFLICTO') app.aviso(e, 'error'); // el conflicto abre su propia hoja
        }
        await recargarProductos(cont(), app, l.id);
      };
    });
  });
}

function opcionesLista(app, l, p, recargar) {
  const ops = [];
  if (p.editarLista && !p.archivada) ops.push(['editar', 'listas', 'ic-prod', 'Cambiar nombre o tipo', 'Para que todos la reconozcan']);
  if (p.duplicar) ops.push(['duplicar', 'refrescar', 'ic-nota', 'Duplicar lista', 'Copia los productos, todos por comprar']);
  if (p.editarLista) ops.push(p.archivada ? ['desarchivar', 'caja', 'ic-rec', 'Desarchivar', 'Vuelve a tus listas'] : ['archivar', 'caja', 'ic-rec', 'Archivar', 'Se guarda aparte; se puede volver a abrir']);
  if (!ops.length) { app.aviso('Tu rol solo permite ver esta lista.'); return; }
  app.hoja(`<div class="hoja-cab"><h2>${esc(l.nombre)}</h2></div>
    <div class="opciones">${ops.map(([k, i, c, t, s]) => `<button class="opcion" type="button" data-op="${k}"><span class="ico ${c}">${ico(i)}</span><span><b>${esc(t)}</b><small>${esc(s)}</small></span></button>`).join('')}</div>
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cerrar</button></div>`, (h) => {
    h.querySelectorAll('[data-op]').forEach((b) => {
      b.onclick = async () => {
        const op = b.dataset.op;
        if (op === 'editar') { editarLista(app, l, recargar); return; }
        b.disabled = true;
        try {
          if (op === 'duplicar') {
            const nuevo = await d3.duplicarLista(l.id);
            app.cerrarHoja(); app.aviso('Lista duplicada: todo quedó por comprar.'); app.ir(`lista/${nuevo}`);
          } else {
            await d3.archivarLista(l.id, { archivar: op === 'archivar', version: l.version });
            app.cerrarHoja();
            app.aviso(op === 'archivar' ? 'Lista archivada.' : 'La lista volvió a tus listas.');
            if (op === 'archivar') app.ir('listas'); else recargar();
          }
        } catch (e) { app.cerrarHoja(); app.aviso(e, 'error'); if (e.code === 'PT409') recargar(); }
      };
    });
  });
}

function editarLista(app, l, recargar) {
  let tipo = l.tipo;
  app.hoja(`<div class="hoja-cab"><h2>Cambiar nombre o tipo</h2></div>
    <form class="form-hoja" novalidate>
      <label class="campo"><span>Nombre</span><input name="nombre" maxlength="120" required autofocus value="${esc(l.nombre)}"></label>
      <div class="campo"><span>Tipo</span><div class="chips elegir">${d3.TIPOS_LISTA.map(([k, v]) => `<button type="button" class="chip-op${k === tipo ? ' sel' : ''}" data-t="${k}" aria-pressed="${k === tipo}">${esc(v)}</button>`).join('')}</div></div>
      <p class="error" role="alert" hidden></p>
      <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit">${ico('check')}Guardar</button></div></form>`, (h) => {
    const f = h.querySelector('form');
    h.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { tipo = b.dataset.t; h.querySelectorAll('[data-t]').forEach((x) => { x.classList.toggle('sel', x === b); x.setAttribute('aria-pressed', String(x === b)); }); }; });
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const err = f.querySelector('.error');
      if (!f.nombre.value.trim()) { err.textContent = 'Escribe el nombre.'; err.hidden = false; return; }
      try { await d3.editarLista(l.id, l.version, { nombre: f.nombre.value.trim(), tipo }); app.cerrarHoja(); app.aviso('Lista actualizada.'); recargar(); } catch (e) {
        err.textContent = mensajeError(e); err.hidden = false;
        if (e.code === 'PT409') recargar();
      }
    };
  });
}

async function opcionesProducto(app, l, pr, p, recargar) {
  const comprado = pr.estado === 'comprado';
  const noHay = pr.estado === 'no_hay';
  const precioReal = pr.precioReal ?? '';
  app.hoja(`<div class="hoja-cab"><h2>${esc(pr.nombre)}${textoCantidad(pr) ? ` <span class="cant">${esc(textoCantidad(pr))}</span>` : ''}</h2></div>
    ${comprado ? `<p class="nota">Lo compró ${esc(pr.compradoPorNombre ?? 'alguien')}${pr.compradoEn ? ` · ${esc(cuandoCorto(pr.compradoEn))}` : ''}.</p>` : ''}
    <form class="form-hoja" data-precio novalidate>
      ${p.marcar && !noHay ? `<label class="campo"><span>Precio real por unidad <small>(opcional)</small></span><input name="precio" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(precioReal)}" placeholder="RD$"></label>` : ''}
      <p class="error" role="alert" hidden></p>
      <div class="acciones-form">
        ${p.marcar && !comprado && !noHay ? '<button class="btn sec" type="button" data-a="no-hay">No hay</button>' : ''}
        ${p.marcar && (comprado || noHay) ? `<button class="btn sec" type="button" data-a="desmarcar">${noHay ? 'Volver a por comprar' : 'Desmarcar'}</button>` : ''}
        ${p.marcar && !noHay ? `<button class="btn prim" type="submit">${ico('check')}${comprado ? 'Guardar precio' : 'Comprado'}</button>` : ''}
      </div>
    </form>
    ${p.responsable ? '<div class="lugar-responsable"></div>' : ''}
    ${p.editarProducto ? `<details class="mas-datos"><summary>Editar producto</summary>
      <form class="form-hoja" data-editar novalidate>
        <label class="campo"><span>Nombre</span><input name="nombre" maxlength="200" value="${esc(pr.nombre)}"></label>
        <div class="campo"><span>Cantidad y unidad</span><div class="chips chips-rapidos envolver" role="group" aria-label="Cantidad y unidad" data-cant-editar></div></div>
        <label class="campo"><span>Precio estimado por unidad</span><input name="estimado" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(pr.precioEstimado ?? '')}" placeholder="RD$"></label>
        <label class="campo"><span>Observaciones</span><input name="obs" maxlength="500" value="${esc(pr.observaciones ?? '')}" placeholder="Marca, tamaño…"></label>
        <div class="acciones-form"><button class="btn peligro" type="button" data-quitar>Quitar de la lista</button><button class="btn prim" type="submit">Guardar</button></div>
      </form></details>` : ''}
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cerrar</button></div>`, (h) => {
    const err = h.querySelector('.error');
    const fallo = (e) => { err.textContent = mensajeError(e); err.hidden = false; if (e.code === 'PT409') recargar(); };
    const hecho = (texto) => { app.cerrarHoja(); avisoGuardado(app, texto); recargar(); };
    const fp = h.querySelector('[data-precio]');
    fp.onsubmit = async (ev) => {
      ev.preventDefault();
      const v = fp.precio?.value === '' ? null : Number(fp.precio?.value);
      if (v != null && !(v >= 0)) { err.textContent = 'El precio no es válido.'; err.hidden = false; return; }
      try {
        if (comprado) { await d3.editarProducto(pr.id, pr.version, { precioReal: v }); hecho('Precio guardado.'); } else { await d3.marcarComprado(pr.id, { precioReal: v, version: pr.version }); hecho('Marcado como comprado.'); }
      } catch (e) { if (e.code === 'CONFLICTO') app.cerrarHoja(); else fallo(e); }
    };
    h.querySelector('[data-a="no-hay"]')?.addEventListener('click', async () => { try { await d3.marcarNoHay(pr.id, { version: pr.version }); hecho('Marcado: no hay.'); } catch (e) { if (e.code === 'CONFLICTO') app.cerrarHoja(); else fallo(e); } });
    h.querySelector('[data-a="desmarcar"]')?.addEventListener('click', async () => { try { await d3.desmarcarProducto(pr.id, { version: pr.version }); hecho('Volvió a por comprar.'); } catch (e) { if (e.code === 'CONFLICTO') app.cerrarHoja(); else fallo(e); } });
    const fe = h.querySelector('[data-editar]');
    const vCant = { cantidad: Number(pr.cantidad ?? 1), unidad: pr.unidad ?? '' };
    if (fe) {
      conectarCantidad(fe.querySelector('[data-cant-editar]'), vCant, pr.unidad);
      fe.onsubmit = async (ev) => {
        ev.preventDefault();
        if (!fe.nombre.value.trim()) { err.textContent = 'El producto necesita un nombre.'; err.hidden = false; return; }
        const cambios = { nombre: fe.nombre.value.trim(), cantidad: vCant.cantidad > 0 ? vCant.cantidad : 1, unidad: vCant.unidad || null,
          precioEstimado: fe.estimado.value === '' ? null : Number(fe.estimado.value), observaciones: fe.obs.value.trim() || null };
        try { await d3.editarProducto(pr.id, pr.version, cambios); hecho('Producto guardado.'); } catch (e) { fallo(e); }
      };
      const quitar = fe.querySelector('[data-quitar]');
      quitar.onclick = async () => {
        if (quitar.dataset.seguro !== '1') { quitar.dataset.seguro = '1'; quitar.textContent = 'Toca otra vez para quitar'; return; }
        try { await d3.quitarProducto(pr.id, pr.version); hecho(`Se quitó «${pr.nombre}».`); } catch (e) { fallo(e); }
      };
    }
    const lugarR = h.querySelector('.lugar-responsable');
    if (lugarR) {
      lugarR.innerHTML = '<p class="nota-suave">Cargando integrantes…</p>';
      app.datos.integrantes(l.espacioId).then((gente) => {
        const yo = app.datos.miId();
        lugarR.innerHTML = `<div class="campo"><span>¿Quién lo compra?</span><div class="chips elegir">
          ${chipsPersonas(gente.filter((g) => g.nivel >= 20), pr.responsable, yo)}
          ${pr.responsable ? '<button type="button" class="chip-op" data-u="" aria-pressed="false">Nadie en especial</button>' : ''}</div></div>`;
        lugarR.querySelectorAll('[data-u]').forEach((b) => {
          b.onclick = async () => {
            const u = b.dataset.u && b.dataset.u !== pr.responsable ? b.dataset.u : null;
            try { await d3.asignarResponsableProducto(pr.id, u, pr.version); hecho(u ? 'Listo: ya sabe que lo compra.' : 'Quitado el responsable.'); } catch (e) { fallo(e); }
          };
        });
      }).catch((e) => { lugarR.innerHTML = `<p class="nota-suave">${esc(mensajeError(e))}</p>`; });
    }
  });
}
