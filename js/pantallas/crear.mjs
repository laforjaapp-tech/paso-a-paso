// Botón «+»: hoja para crear. Tarea funciona ya (con responsables). Producto, Nota y Recordatorio quedan
// visibles con «Llega en la próxima versión» (la base todavía no tiene listas, notas ni recordatorios).
import { ico } from '../componentes.mjs';
import { esc, CATEGORIAS_COLOR, PRIORIDAD_TEXTO, fechaLocalISO, sumarDias, mensajeError } from '../util.mjs';

let espacioElegido = null;

const selectorEspacio = (app) => {
  const esps = app.espacios.filter((e) => e.nivel >= 30);
  if (!esps.find((e) => e.id === espacioElegido)) espacioElegido = esps[0]?.id ?? null;
  if (esps.length <= 1) return '';
  return `<label class="chip selector"><span class="punto">En:</span><select data-en aria-label="Espacio donde se crea">${esps.map((e) => `<option value="${esc(e.id)}" ${e.id === espacioElegido ? 'selected' : ''}>${esc(e.esPersonal ? 'Personal' : e.nombre)}</option>`).join('')}</select>${ico('abajo')}</label>`;
};

export function abrir(app, tipo = null, textoInicial = '') {
  if (tipo === 'tarea') return formTarea(app, textoInicial);
  app.hoja(`<div class="hoja-cab"><h2>Crear</h2>${selectorEspacio(app)}</div>
    <div class="captura"><input type="text" name="rapido" placeholder="Escribe aquí… luego elige qué es" aria-label="Texto rápido" autofocus maxlength="200"></div>
    <div class="opciones">
      <button class="opcion" data-tipo="tarea"><span class="ico ic-tarea">${ico('tarea')}</span><span><b>Tarea</b><small>Algo que alguien debe hacer</small></span>${ico('chev', 'class="i chev"')}</button>
      ${['Producto|bolsa|ic-prod|Para una lista de compras', 'Nota|nota|ic-nota|Apuntar algo para no olvidarlo', 'Recordatorio|campana|ic-rec|Que te avise el día y la hora'].map((x) => {
        const [n, i, c, s] = x.split('|');
        return `<button class="opcion proxima" data-proxima="${n}"><span class="ico ${c}">${ico(i)}</span><span><b>${n}</b><small>${s}</small></span><span class="etq-proxima">Próxima versión</span></button>`;
      }).join('')}
    </div>
    <div class="hoja-pie"><button class="btn sec" data-cerrar-hoja>Cancelar</button></div>`, (h) => {
    h.querySelector('[data-en]')?.addEventListener('change', (ev) => { espacioElegido = ev.target.value; });
    const rapido = h.querySelector('[name=rapido]');
    rapido.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && rapido.value.trim()) formTarea(app, rapido.value); });
    h.querySelector('[data-tipo=tarea]').onclick = () => formTarea(app, rapido.value);
    h.querySelectorAll('[data-proxima]').forEach((b) => { b.onclick = () => app.aviso(`${b.dataset.proxima}: llega en la próxima versión.`); });
  });
}

async function formTarea(app, texto = '') {
  const hoy = new Date();
  app.hoja(`<div class="hoja-cab"><h2>Nueva tarea</h2>${selectorEspacio(app)}</div>
    <form class="form-hoja" novalidate>
      <label class="campo"><span>¿Qué hay que hacer?</span><input name="titulo" value="${esc(texto)}" maxlength="200" required autofocus placeholder="Escribe la tarea"></label>
      <div class="campo"><span>¿Para cuándo?</span><div class="chips elegir" data-fechas>
        <button type="button" class="chip-op" data-f="">Sin fecha</button>
        <button type="button" class="chip-op" data-f="${fechaLocalISO(hoy)}">Hoy</button>
        <button type="button" class="chip-op" data-f="${fechaLocalISO(sumarDias(hoy, 1))}">Mañana</button>
        <input type="date" name="fecha" aria-label="Otra fecha"></div></div>
      <label class="campo campo-hora" hidden><span>Hora (opcional)</span><input type="time" name="hora"></label>
      <div class="campo"><span>Prioridad</span><div class="chips elegir" data-prioridad>
        ${['baja', 'normal', 'alta', 'urgente'].map((k) => `<button type="button" class="chip-op${k === 'normal' ? ' sel' : ''}" data-p="${k}">${PRIORIDAD_TEXTO[k][0]}</button>`).join('')}</div></div>
      <div class="campo"><span>Categoría (su color)</span><div class="chips elegir" data-categoria>
        <button type="button" class="chip-op sel" data-c="">Automática</button>
        ${CATEGORIAS_COLOR.map(([k, v]) => `<button type="button" class="chip-op con-color" data-c="${k}" style="--cat:var(--c-${k})">${v}</button>`).join('')}</div></div>
      <div class="lugar-responsables"></div>
      <details class="mas-datos"><summary>Más datos</summary>
        <label class="campo"><span>Descripción</span><textarea name="descripcion" rows="3" maxlength="10000"></textarea></label>
        <label class="campo"><span>¿Cuánto tiempo toma? (minutos)</span><input type="number" name="duracion" min="1" max="10000" inputmode="numeric"></label>
        <label class="casilla"><input type="checkbox" name="obligatoria"> Fecha obligatoria (no se puede mover)</label>
      </details>
      <p class="error" role="alert" hidden></p>
      <div class="hoja-pie"><button class="btn sec" type="button" data-cerrar-hoja>Cancelar</button><button class="btn prim" type="submit">${ico('check')}Guardar</button></div>
    </form>`, (h) => {
    const f = h.querySelector('form');
    let fecha = '', prioridad = 'normal', categoria = '';
    const marcar = (grupo, b) => { grupo.querySelectorAll('.chip-op').forEach((x) => x.classList.toggle('sel', x === b)); };
    const fechas = h.querySelector('[data-fechas]');
    marcar(fechas, fechas.querySelector('[data-f=""]'));
    fechas.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { fecha = b.dataset.f; f.fecha.value = ''; marcar(fechas, b); h.querySelector('.campo-hora').hidden = !fecha; }; });
    f.fecha.onchange = () => { fecha = f.fecha.value; marcar(fechas, null); h.querySelector('.campo-hora').hidden = !fecha; };
    h.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { prioridad = b.dataset.p; marcar(h.querySelector('[data-prioridad]'), b); }; });
    h.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { categoria = b.dataset.c; marcar(h.querySelector('[data-categoria]'), b); }; });

    const lugarResp = h.querySelector('.lugar-responsables');
    const pintarResp = async () => {
      const esp = app.espacios.find((e) => e.id === espacioElegido);
      if (!esp || esp.esPersonal) { lugarResp.innerHTML = ''; return; }
      lugarResp.innerHTML = '<p class="nota-suave">Cargando integrantes…</p>';
      try {
        const gente = (await app.datos.integrantes(esp.id)).filter((g) => g.nivel >= 20);
        lugarResp.innerHTML = `<div class="campo"><span>Responsables <small>(el primero es el principal; si no eliges, quedas tú)</small></span>
          <div class="chips elegir" data-resp>${gente.map((g) => `<button type="button" class="chip-op" data-u="${esc(g.usuarioId)}">${esc(g.usuarioId === app.datos.miId() ? 'Yo' : g.nombre)}</button>`).join('')}</div></div>`;
        lugarResp.querySelectorAll('[data-u]').forEach((b) => { b.onclick = () => b.classList.toggle('sel'); });
      } catch (e) { lugarResp.innerHTML = `<p class="nota-suave">${esc(e.message)}</p>`; }
    };
    pintarResp();
    h.querySelector('[data-en]')?.addEventListener('change', (ev) => { espacioElegido = ev.target.value; pintarResp(); });

    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const error = f.querySelector('.error');
      error.hidden = true;
      if (!f.titulo.value.trim()) { error.textContent = 'Escribe qué hay que hacer.'; error.hidden = false; return; }
      if (!espacioElegido) { error.textContent = 'No tienes un espacio donde crear tareas.'; error.hidden = false; return; }
      const boton = f.querySelector('[type=submit]');
      boton.disabled = true;
      const esp = app.espacios.find((e) => e.id === espacioElegido);
      const responsables = [...h.querySelectorAll('[data-resp] .chip-op.sel')].map((b) => b.dataset.u);
      try {
        const id = await app.datos.crearTarea({
          espacioId: espacioElegido, titulo: f.titulo.value, esPersonal: esp.esPersonal, responsables,
          datos: {
            fechaLimite: fecha || undefined, hora: fecha && f.hora.value ? `${f.hora.value}:00` : undefined, prioridad,
            categoria: categoria || undefined, descripcion: f.descripcion.value.trim() || undefined,
            duracionEstimadaMin: Number(f.duracion.value) > 0 ? Number(f.duracion.value) : undefined,
            esObligatoria: f.obligatoria.checked || undefined,
          },
        });
        app.cerrarHoja();
        app.aviso('Tarea creada.');
        await app.cambio();
        app.ir(`tarea/${id}`);
      } catch (e) {
        error.textContent = mensajeError(e);
        error.hidden = false;
        boton.disabled = false;
      }
    };
  });
}
