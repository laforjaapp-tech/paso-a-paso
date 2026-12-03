// ESTRATEGA · 4. Dependencias: orden antes/después, ciclos, qué está bloqueado y por qué, qué va en paralelo.
import { esAbierta, comillas, listaTexto } from './util.mjs';

/**
 * Ciclos con el algoritmo de Tarjan (sin recursión, aguanta miles de tareas).
 * @returns {string[][]} cada ciclo como lista de ids
 */
export function detectarCiclos(tareas, porId = new Map(tareas.map((t) => [String(t.id), t]))) {
  let indice = 0;
  const idx = new Map(), bajo = new Map(), enPila = new Set(), pila = [], ciclos = [];
  const vecinos = (v) => (porId.get(v)?.dependeDe ?? []).map(String).filter((w) => porId.has(w));
  for (const t0 of tareas) {
    const raiz = String(t0.id);
    if (idx.has(raiz)) continue;
    const trabajo = [{ v: raiz, i: 0, vec: null }];
    while (trabajo.length) {
      const marco = trabajo[trabajo.length - 1];
      const v = marco.v;
      if (marco.vec === null) {
        marco.vec = vecinos(v);
        idx.set(v, indice); bajo.set(v, indice); indice++;
        pila.push(v); enPila.add(v);
      }
      if (marco.i < marco.vec.length) {
        const w = marco.vec[marco.i++];
        if (!idx.has(w)) trabajo.push({ v: w, i: 0, vec: null });
        else if (enPila.has(w)) bajo.set(v, Math.min(bajo.get(v), idx.get(w)));
        continue;
      }
      trabajo.pop();
      if (trabajo.length) {
        const p = trabajo[trabajo.length - 1].v;
        bajo.set(p, Math.min(bajo.get(p), bajo.get(v)));
      }
      if (bajo.get(v) === idx.get(v)) {
        const comp = [];
        let w;
        do { w = pila.pop(); enPila.delete(w); comp.push(w); } while (w !== v);
        if (comp.length > 1 || marco.vec.includes(v)) ciclos.push(comp.reverse());
      }
    }
  }
  return ciclos;
}

/** Explica un ciclo: «A» espera a «B», que espera a «A». */
export function explicarCiclo(ciclo, porId) {
  const nombres = ciclo.map((id) => comillas(porId.get(id) ?? id));
  return `Hay un ciclo de dependencias: ${nombres.join(' → ')} → ${nombres[0]}. Ninguna puede empezar; hay que quitar una de esas dependencias.`;
}

/**
 * Análisis completo: quién depende de quién, ciclos y bloqueos.
 * @returns {{dependientes:Map<string,string[]>, ciclos:string[][], enCiclo:Set<string>, bloqueo:Map<string,{bloqueada:boolean,tipo:string,por:string[],razon:string}>}}
 */
export function analizarDependencias(tareas, porId) {
  const dependientes = new Map();
  for (const t of tareas) {
    for (const d of t.dependeDe) {
      if (!porId.has(d)) continue;
      if (!dependientes.has(d)) dependientes.set(d, []);
      dependientes.get(d).push(t.id);
    }
  }
  const ciclos = detectarCiclos(tareas, porId);
  const enCiclo = new Set(ciclos.flat());
  const cicloDe = new Map();
  for (const c of ciclos) for (const id of c) cicloDe.set(id, c);
  const bloqueo = new Map();
  for (const t of tareas) {
    if (!esAbierta(t)) continue;
    if (enCiclo.has(t.id)) {
      bloqueo.set(t.id, { bloqueada: true, tipo: 'ciclo', por: cicloDe.get(t.id).filter((x) => x !== t.id), razon: explicarCiclo(cicloDe.get(t.id), porId) });
      continue;
    }
    const por = t.dependeDe.filter((d) => porId.has(d) && esAbierta(porId.get(d)));
    if (por.length) {
      bloqueo.set(t.id, { bloqueada: true, tipo: 'dependencia', por, razon: `Espera a que se termine ${listaTexto(por.map((d) => comillas(porId.get(d))))}` });
    } else if (t.estado === 'bloqueada') {
      bloqueo.set(t.id, { bloqueada: true, tipo: 'manual', por: [], razon: t.motivoEstado ? `Marcada como bloqueada: ${t.motivoEstado}` : 'Marcada como bloqueada' });
    }
  }
  return { dependientes, ciclos, enCiclo, bloqueo };
}

/** Cuántas tareas abiertas esperan directamente por esta. */
export function cuantasDesbloquea(id, dep, porId) {
  return (dep.dependientes.get(id) ?? []).filter((x) => esAbierta(porId.get(x))).length;
}

/**
 * Qué adelantar para destrabar una tarea: las tareas previas abiertas que YA se pueden hacer (sin bloqueos propios),
 * buscando hacia atrás en toda la cadena.
 */
export function queAdelantar(id, dep, porId) {
  const visto = new Set([id]);
  const cola = [id];
  const listas = [];
  while (cola.length) {
    const actual = cola.shift();
    for (const d of porId.get(actual)?.dependeDe ?? []) {
      if (visto.has(d) || !porId.has(d)) continue;
      visto.add(d);
      const t = porId.get(d);
      if (!esAbierta(t)) continue;
      if (dep.bloqueo.get(d)?.bloqueada) cola.push(d);
      else listas.push(t);
    }
  }
  return listas.map((t) => ({ tareaId: t.id, titulo: t.titulo, responsables: t.responsables }));
}

/**
 * ¿Se puede agregar «tareaId depende de nuevaId» sin crear un ciclo?
 * @returns {{valida:boolean, camino?:string[], razon:string}}
 */
export function validarDependencia(porId, tareaId, nuevaId) {
  if (tareaId === nuevaId) return { valida: false, camino: [tareaId], razon: 'Una tarea no puede depender de sí misma.' };
  // Si desde nuevaId se llega a tareaId siguiendo «depende de», cerraríamos un ciclo.
  const previo = new Map([[nuevaId, null]]);
  const cola = [nuevaId];
  while (cola.length) {
    const v = cola.shift();
    if (v === tareaId) {
      const camino = [];
      for (let x = v; x != null; x = previo.get(x)) camino.push(x);
      const nombres = camino.reverse().map((x) => comillas(porId.get(x) ?? x));
      return { valida: false, camino, razon: `Se formaría un ciclo: ${nombres.join(' espera a ')} y ahora ${comillas(porId.get(tareaId) ?? tareaId)} esperaría a ${comillas(porId.get(nuevaId) ?? nuevaId)}.` };
    }
    for (const w of porId.get(v)?.dependeDe ?? []) if (!previo.has(w)) { previo.set(w, v); cola.push(w); }
  }
  return { valida: true, razon: 'Se puede agregar sin crear ciclos.' };
}

/**
 * Niveles de trabajo en paralelo: todo lo de un nivel se puede hacer a la vez (por personas distintas).
 * @param {string[]} ids tareas abiertas a considerar
 */
export function nivelesParalelos(ids, porId) {
  const dentro = new Set(ids);
  const faltan = new Map(ids.map((id) => [id, (porId.get(id)?.dependeDe ?? []).filter((d) => dentro.has(d)).length]));
  const deps = new Map();
  for (const id of ids) for (const d of porId.get(id)?.dependeDe ?? []) if (dentro.has(d)) {
    if (!deps.has(d)) deps.set(d, []);
    deps.get(d).push(id);
  }
  const niveles = [];
  let actual = ids.filter((id) => faltan.get(id) === 0).sort();
  const hecho = new Set();
  while (actual.length) {
    niveles.push(actual);
    const sig = [];
    for (const id of actual) {
      hecho.add(id);
      for (const x of deps.get(id) ?? []) {
        faltan.set(x, faltan.get(x) - 1);
        if (faltan.get(x) === 0) sig.push(x);
      }
    }
    actual = sig.sort();
  }
  const enCiclo = ids.filter((id) => !hecho.has(id));
  return { niveles, enCiclo };
}
