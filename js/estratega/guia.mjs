// ESTRATEGA · 6. Guía de ejecución: pasos concretos desde plantillas por tipo de tarea, criterios de terminado
// y materiales. Las plantillas se pueden editar (se devuelve una copia nueva; nunca se modifica la original).
import { categoriaDe, CATEGORIAS } from './analista.mjs';
import { duracionTexto } from './util.mjs';

/** peso = parte relativa del tiempo total que toma ese paso. */
export const PLANTILLAS = {
  documentos: {
    pasos: [['Reunir la información y los datos que hacen falta', 2], ['Hacer un borrador', 3], ['Revisar ortografía, cifras y nombres', 1], ['Pasar en limpio y dar formato', 1], ['Entregar o enviar, y guardar una copia', 1]],
    criterios: ['El documento está completo y revisado', 'Se entregó a quien corresponde'],
    materiales: ['Datos de referencia', 'Computadora o teléfono', 'Impresora (si se entrega en papel)'],
  },
  evento: {
    pasos: [['Definir fecha, hora, lugar y cantidad de personas', 1], ['Hacer el presupuesto', 1], ['Reservar el lugar y confirmar', 1], ['Invitar y llevar la lista de confirmados', 1], ['Comprar comida, bebida y materiales', 2], ['Repartir tareas del día (montaje, recepción, limpieza)', 1], ['Montar el lugar', 2], ['Realizar el evento', 3], ['Recoger, limpiar y cuadrar los gastos', 1]],
    criterios: ['El evento se realizó', 'Los gastos están cuadrados', 'El lugar quedó entregado'],
    materiales: ['Lista de invitados', 'Presupuesto', 'Contactos de proveedores'],
  },
  compras: {
    pasos: [['Hacer la lista de lo que hace falta', 1], ['Revisar lo que ya hay en casa o en el almacén', 1], ['Confirmar el presupuesto', 1], ['Ir o pedir a domicilio', 3], ['Revisar que llegó todo y guardar el recibo', 1]],
    criterios: ['Se compró todo lo de la lista', 'El recibo está guardado'],
    materiales: ['Lista de compras', 'Dinero o tarjeta', 'Bolsas'],
  },
  pago: {
    pasos: [['Buscar la factura o el monto exacto', 1], ['Confirmar la fecha límite y si hay recargo', 1], ['Pagar (en línea, banco o punto de pago)', 2], ['Guardar el comprobante', 1]],
    criterios: ['El pago está hecho', 'El comprobante está guardado'],
    materiales: ['Factura o número de contrato', 'Dinero o tarjeta'],
  },
  tramite: {
    pasos: [['Averiguar los requisitos exactos', 1], ['Reunir los documentos (originales y copias)', 2], ['Sacar cita o confirmar horario de atención', 1], ['Ir a la oficina y hacer la solicitud', 4], ['Guardar el recibo o número de solicitud', 1], ['Dar seguimiento hasta recibir el resultado', 1]],
    criterios: ['La solicitud está hecha', 'Se tiene el recibo o número de seguimiento'],
    materiales: ['Cédula', 'Documentos requeridos y copias', 'Dinero para el pago del trámite'],
  },
  reparacion: {
    pasos: [['Revisar bien qué está dañado', 1], ['Decidir si se arregla en casa o se llama a un técnico', 1], ['Conseguir piezas, herramientas o cotización', 2], ['Hacer la reparación (o recibir al técnico)', 4], ['Probar que funciona', 1], ['Recoger y limpiar', 1]],
    criterios: ['Funciona como debe', 'Se probó después de arreglar'],
    materiales: ['Herramientas', 'Piezas o repuestos', 'Contacto del técnico'],
  },
  mudanza: {
    pasos: [['Hacer inventario de lo que se va a mudar', 1], ['Conseguir cajas, cinta y transporte', 1], ['Empacar por habitación y rotular las cajas', 4], ['Avisar cambio de dirección (luz, agua, banco)', 1], ['Cargar y trasladar', 3], ['Descargar y acomodar lo esencial primero', 2], ['Entregar el lugar anterior limpio', 1]],
    criterios: ['Todo llegó al nuevo lugar', 'El lugar anterior quedó entregado'],
    materiales: ['Cajas', 'Cinta adhesiva', 'Marcador', 'Transporte'],
  },
  limpieza: {
    pasos: [['Recoger y ordenar lo que está fuera de lugar', 1], ['Sacudir de arriba hacia abajo', 1], ['Barrer y trapear', 2], ['Limpiar baño y cocina', 2], ['Sacar la basura', 1]],
    criterios: ['El área quedó limpia y ordenada'],
    materiales: ['Escoba', 'Suape', 'Productos de limpieza', 'Fundas de basura'],
  },
  estudio: {
    pasos: [['Definir qué tema toca y hasta dónde', 1], ['Leer o ver el material', 3], ['Hacer un resumen o mapa con lo importante', 2], ['Practicar con ejercicios o preguntas', 2], ['Repasar lo que costó más', 1]],
    criterios: ['Se cubrió el tema completo', 'Se practicó con ejercicios'],
    materiales: ['Libro o material de clase', 'Cuaderno', 'Lápiz'],
  },
  generica: {
    pasos: [['Aclarar qué resultado se espera', 1], ['Preparar lo que hace falta', 1], ['Hacerla', 4], ['Revisar que quedó bien', 1]],
    criterios: ['Está hecha y revisada'],
    materiales: [],
  },
};

/**
 * Pasos para una tarea. Si la tarea ya trae sus pasos, se respetan.
 * @param {object} tarea
 * @param {{minutos?:number, plantillas?:object}} op  plantillas = las editadas por el usuario (opcional)
 */
export function generarPasos(tarea, { minutos = null, plantillas = PLANTILLAS } = {}) {
  const categoria = categoriaDe(tarea);
  const plantilla = plantillas[categoria] ?? PLANTILLAS[categoria] ?? PLANTILLAS.generica;
  const total = minutos ?? (Number(tarea.duracionEstimadaMin) > 0 ? Number(tarea.duracionEstimadaMin) : CATEGORIAS[categoria].minutos);
  const propios = (tarea.pasos ?? []).length > 0;
  const base = propios ? tarea.pasos.map((p) => [typeof p === 'string' ? p : p.texto, 1, Boolean(p?.hecho)]) : plantilla.pasos;
  const pesoTotal = base.reduce((s, p) => s + p[1], 0) || 1;
  let asignado = 0;
  const pasos = base.map(([texto, peso, hecho], i) => {
    const m = i === base.length - 1 ? Math.max(5, total - asignado) : Math.max(5, Math.round(((total * peso) / pesoTotal) / 5) * 5);
    asignado += m;
    return { n: i + 1, texto, minutos: m, hecho: Boolean(hecho) };
  });
  const criterios = (tarea.criteriosTerminado ?? []).length ? tarea.criteriosTerminado : plantilla.criterios;
  return {
    tareaId: tarea.id,
    categoria,
    origen: propios ? 'tarea' : 'plantilla',
    pasos,
    criterios,
    materiales: plantilla.materiales,
    editable: true,
    texto: pasos.map((p) => `${p.n}. ${p.texto} (${duracionTexto(p.minutos)})`),
  };
}

/** Siguiente paso pendiente (para el Centro de Ejecución). */
export function siguientePaso(tarea, op) {
  const g = generarPasos(tarea, op);
  return g.pasos.find((p) => !p.hecho) ?? null;
}

/**
 * Edita una plantilla y devuelve el juego de plantillas NUEVO.
 * @param {object} plantillas
 * @param {string} categoria
 * @param {{pasos?:(string|[string,number])[], criterios?:string[], materiales?:string[]}} cambios
 */
export function editarPlantilla(plantillas, categoria, cambios) {
  const actual = plantillas[categoria] ?? PLANTILLAS.generica;
  const pasos = cambios.pasos ? cambios.pasos.map((p) => (Array.isArray(p) ? [String(p[0]), Number(p[1]) || 1] : [String(p), 1])) : actual.pasos;
  return { ...plantillas, [categoria]: { pasos, criterios: cambios.criterios ?? actual.criterios, materiales: cambios.materiales ?? actual.materiales } };
}
