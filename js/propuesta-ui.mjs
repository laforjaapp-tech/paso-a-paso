// Tarjeta «El Estratega sugiere»: Aceptar plan · Modificar · Rechazar · Otra alternativa. Nada cambia sin tu aprobación.
import { ico } from './componentes.mjs';
import { esc, PRIORIDAD_TEXTO, uuidDesdeTexto } from './util.mjs';
import { decidir } from './estratega-app.mjs';

/**
 * Pinta la tarjeta en `cont` con la lista de propuestas (se recorren con «Otra alternativa»).
 * @param {{propuestas:object[], estado:object, alTerminar?:Function, titulo?:string}} op
 */
export async function tarjetaPropuesta(cont, app, { propuestas, estado, alTerminar, titulo = 'El Estratega sugiere' }) {
  // No volver a mostrar lo que ya se decidió.
  let lista = propuestas;
  try {
    const ids = await Promise.all(propuestas.map((p) => uuidDesdeTexto(p.id)));
    const decididas = await app.datos.propuestasDecididas(ids);
    lista = propuestas.filter((_, i) => !decididas.has(ids[i]));
  } catch { /* si no se puede consultar, se muestran todas */ }
  let i = 0;
  const pintar = () => {
    const p = lista[i];
    if (!p) { cont.innerHTML = ''; return; }
    cont.innerHTML = `<div class="estratega">
      <div class="cab">${ico('estratega')}${esc(titulo)}</div>
      <p><b>${esc(p.titulo)}</b></p>
      ${resumenCambios(p, estado)}
      ${p.razones?.length ? `<p class="porque">Por qué: ${esc(p.razones.join('; '))}.</p>` : ''}
      ${p.requiereAutorizacion ? `<p class="porque">${ico('aviso', 'style="width:16px;height:16px;vertical-align:-3px"')} Pide autorización: ${esc(p.motivosAutorizacion.join('; '))}.</p>` : ''}
      <div class="botones">
        <button class="btn prim" data-p="aceptar">Aceptar plan</button>
        <button class="btn sec" data-p="modificar">Modificar</button>
        <button class="btn sec" data-p="rechazar">Rechazar</button>
        ${lista.length > 1 ? '<button class="btn sec" data-p="otra">Otra alternativa</button>' : ''}
      </div>
      <p class="control">Nada cambia sin tu aprobación.</p></div>`;
    cont.querySelector('[data-p=aceptar]').onclick = () => ejecutar('aceptada');
    cont.querySelector('[data-p=rechazar]').onclick = () => ejecutar('rechazada');
    cont.querySelector('[data-p=modificar]').onclick = () => modificar(app, p, estado, (mod) => ejecutar('modificada', mod));
    const otra = cont.querySelector('[data-p=otra]');
    if (otra) otra.onclick = () => { i = (i + 1) % lista.length; pintar(); };
  };
  const ejecutar = async (decision, modificada = null) => {
    const p = lista[i];
    cont.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      const r = await decidir(p, estado, decision, modificada);
      app.aviso(r.mensaje);
      lista = lista.filter((x) => x !== p);
      i = 0;
      await app.cambio();
      if (alTerminar) await alTerminar(r); else pintar();
    } catch (e) {
      app.aviso(e, 'error');
      cont.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  };
  pintar();
}

function nombrePersona(estado, id) {
  return estado.personas?.find((p) => p.id === id)?.nombre ?? 'alguien';
}

/** Lista corta de lo que cambiaría (en palabras). */
export function resumenCambios(p, estado) {
  const items = p.cambios.slice(0, 8).map((c) => {
    const t = estado.tareas.find((x) => x.id === String(c.tareaId));
    if (c.accion === 'crear') return `Nueva subtarea: «${c.tarea.titulo}»`;
    if (c.campo === 'pasos') return c.despues.map((x, n) => `Paso ${n + 1}: ${x}`).join('<br>');
    if (c.campo === 'responsables') return `«${t?.titulo ?? ''}» → ${c.despues.map((id) => nombrePersona(estado, id)).join(', ')}`;
    if (c.campo === 'fechaLimite') return `«${t?.titulo ?? ''}»: nueva fecha ${c.despues}`;
    if (c.campo === 'prioridad') return `«${t?.titulo ?? ''}»: prioridad ${PRIORIDAD_TEXTO[c.despues]?.[0] ?? c.despues}`;
    return `«${t?.titulo ?? ''}»: ${c.campo} → ${c.despues}`;
  });
  return `<ul class="cambios">${items.map((x) => `<li>${x.includes('<br>') ? x.split('<br>').map(esc).join('<br>') : esc(x)}</li>`).join('')}${p.cambios.length > 8 ? `<li>y ${p.cambios.length - 8} más</li>` : ''}</ul>`;
}

/** «Modificar»: la persona ajusta la propuesta antes de aplicarla. */
function modificar(app, p, estado, aplicar) {
  const campos = p.cambios.map((c, n) => {
    const t = estado.tareas.find((x) => x.id === String(c.tareaId));
    if (c.accion === 'crear') {
      return `<label class="campo"><span>Subtarea ${n + 1}</span><input name="c${n}" value="${esc(c.tarea.titulo)}" maxlength="200"></label>`;
    }
    if (c.campo === 'pasos') {
      return `<label class="campo"><span>Pasos (uno por renglón)</span><textarea name="c${n}" rows="${Math.min(10, c.despues.length + 1)}">${esc(c.despues.join('\n'))}</textarea></label>`;
    }
    if (c.campo === 'responsables') {
      const gente = estado.personas.filter((x) => !t || (x.espacios ?? []).includes(t.espacioId) || x.id === estado.usuarioId);
      return `<label class="campo"><span>¿Quién hace «${esc(t?.titulo ?? '')}»?</span><select name="c${n}">${gente.map((x) => `<option value="${esc(x.id)}" ${x.id === c.despues[0] ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select></label>`;
    }
    if (c.campo === 'fechaLimite') return `<label class="campo"><span>Nueva fecha de «${esc(t?.titulo ?? '')}»</span><input type="date" name="c${n}" value="${esc(c.despues)}"></label>`;
    if (c.campo === 'prioridad') {
      return `<label class="campo"><span>Prioridad</span><select name="c${n}">${Object.entries(PRIORIDAD_TEXTO).map(([k, [v]]) => `<option value="${k}" ${k === c.despues ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
    }
    return '';
  }).join('');
  app.hoja(`<div class="hoja-cab"><h2>Modificar la propuesta</h2></div>
    <form class="form-hoja">${campos || '<p class="nota">Esta propuesta no tiene nada que se pueda ajustar.</p>'}
    <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit">Aplicar con mis cambios</button></div></form>`, (h) => {
    h.querySelector('form').onsubmit = (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const cambios = p.cambios.map((c, n) => {
        const v = f.elements[`c${n}`]?.value;
        if (v == null) return c;
        if (c.accion === 'crear') return v.trim() ? { ...c, tarea: { ...c.tarea, titulo: v.trim() } } : null;
        if (c.campo === 'pasos') return { ...c, despues: v.split('\n').map((x) => x.trim()).filter(Boolean) };
        if (c.campo === 'responsables') return { ...c, despues: [v] };
        return { ...c, despues: v };
      }).filter(Boolean);
      app.cerrarHoja();
      aplicar({ ...p, cambios });
    };
  });
}
