// Guardado local de la FASE 3 (listas, notas y recordatorios) en el teléfono, para usarlas sin internet.
// Es una base de IndexedDB APARTE («paso-a-paso-fase3») para no tocar la de las tareas (js/local.mjs):
// así no hay que subir la versión de aquella ni se arriesga lo que ya funciona.
// Mismos cajones que local.mjs:
//   copias     → lo último que se vio (listas, productos, notas, recordatorios próximos…), por clave.
//   cola       → cambios hechos sin conexión, en orden (la clave es el id UUIDv7 del cambio).
//   conflictos → cambios que el servidor no aceptó porque otra persona cambió lo mismo antes (PT409).
// Si IndexedDB no existe (pruebas en Node) o falla (modo privado), se guarda en memoria y la app sigue igual.

const BASE = 'paso-a-paso-fase3';
const VERSION_BASE = 1;
const CAJONES = ['copias', 'cola', 'conflictos'];

let abrir = null;
const memoria = new Map(CAJONES.map((c) => [c, new Map()]));
const copiar = (v) => (v === undefined ? undefined : globalThis.structuredClone ? globalThis.structuredClone(v) : JSON.parse(JSON.stringify(v)));

function base() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  if (!abrir) {
    abrir = new Promise((ok) => {
      let pedido;
      try { pedido = globalThis.indexedDB.open(BASE, VERSION_BASE); } catch { ok(null); return; }
      pedido.onupgradeneeded = () => {
        const db = pedido.result;
        for (const c of CAJONES) if (!db.objectStoreNames.contains(c)) db.createObjectStore(c);
      };
      pedido.onsuccess = () => {
        const db = pedido.result;
        db.onversionchange = () => { db.close(); abrir = null; };
        ok(db);
      };
      pedido.onerror = () => ok(null);
      pedido.onblocked = () => ok(null);
    });
  }
  return abrir;
}

/** Corre una operación en un cajón; si IndexedDB no está, usa la memoria. */
async function conCajon(cajon, modo, fn, enMemoria) {
  const db = await base();
  if (!db) return enMemoria(memoria.get(cajon));
  return new Promise((ok, mal) => {
    let resultado;
    let tx;
    try { tx = db.transaction(cajon, modo); } catch { ok(enMemoria(memoria.get(cajon))); return; }
    const pedido = fn(tx.objectStore(cajon));
    if (pedido) pedido.onsuccess = () => { resultado = pedido.result; };
    tx.oncomplete = () => ok(resultado);
    tx.onerror = () => mal(tx.error);
    tx.onabort = () => mal(tx.error);
  });
}

export const leer = (cajon, clave) => conCajon(cajon, 'readonly', (s) => s.get(clave), (m) => copiar(m.get(clave)));
export const guardar = (cajon, clave, valor) => conCajon(cajon, 'readwrite', (s) => s.put(valor, clave), (m) => { m.set(clave, copiar(valor)); });
export const borrar = (cajon, clave) => conCajon(cajon, 'readwrite', (s) => s.delete(clave), (m) => { m.delete(clave); });
export const vaciar = (cajon) => conCajon(cajon, 'readwrite', (s) => s.clear(), (m) => { m.clear(); });

/** Todas las parejas [clave, valor] de un cajón, ordenadas por clave (la cola queda en orden de creación). */
export async function todas(cajon) {
  const db = await base();
  if (!db) return [...memoria.get(cajon).entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => [k, copiar(v)]);
  return new Promise((ok, mal) => {
    const tx = db.transaction(cajon, 'readonly');
    const s = tx.objectStore(cajon);
    const claves = s.getAllKeys();
    const valores = s.getAll();
    tx.oncomplete = () => ok(claves.result.map((k, i) => [k, valores.result[i]]));
    tx.onerror = () => mal(tx.error);
  });
}

/** Solo para pruebas: vuelve a empezar con la memoria vacía. */
export function reiniciarMemoria() {
  for (const m of memoria.values()) m.clear();
}
