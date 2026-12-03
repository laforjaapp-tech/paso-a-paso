// Modo oscuro: «Automático» sigue la configuración del teléfono; «Claro» y «Oscuro» la fijan.
// La elección se guarda en este teléfono. index.html aplica lo guardado ANTES de pintar (sin destello blanco).
const CLAVE = 'paso-a-paso-tema';
export const OPCIONES_TEMA = [['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']];
const COLOR_BARRA = { claro: '#23395B', oscuro: '#0E131B' };

const consulta = () => globalThis.matchMedia?.('(prefers-color-scheme: dark)');

/** 'auto' | 'claro' | 'oscuro' */
export function temaElegido() {
  try {
    const t = globalThis.localStorage?.getItem(CLAVE);
    return OPCIONES_TEMA.some(([k]) => k === t) ? t : 'auto';
  } catch { return 'auto'; }
}

/** Lo que se ve de verdad: 'claro' u 'oscuro'. */
export function temaEfectivo(eleccion = temaElegido(), telefonoOscuro = Boolean(consulta()?.matches)) {
  if (eleccion === 'oscuro' || eleccion === 'claro') return eleccion;
  return telefonoOscuro ? 'oscuro' : 'claro';
}

export function aplicarTema() {
  const t = temaEfectivo();
  document.documentElement.dataset.tema = t;
  document.documentElement.style.colorScheme = t === 'oscuro' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLOR_BARRA[t]);
}

export function elegirTema(eleccion) {
  try { globalThis.localStorage?.setItem(CLAVE, eleccion); } catch { /* sin guardar: igual se aplica */ }
  aplicarTema();
}

let escuchando = false;
/** Si el teléfono cambia de claro a oscuro (o al revés) y está en «Automático», la app cambia sola. */
export function seguirAlTelefono() {
  aplicarTema();
  if (escuchando) return;
  escuchando = true;
  const c = consulta();
  const alCambiar = () => { if (temaElegido() === 'auto') aplicarTema(); };
  if (c?.addEventListener) c.addEventListener('change', alCambiar); else c?.addListener?.(alCambiar);
}
