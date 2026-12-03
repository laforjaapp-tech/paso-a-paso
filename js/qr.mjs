// Código QR hecho en el navegador, SIN internet: usa lib/qrcode-generator-1.4.4.js (cargada en index.html).
// El secreto del autenticador nunca sale del teléfono hacia un servicio de terceros.

/** Devuelve un <svg> (texto) con el QR del texto dado. `generador` = función qrcode (global en el navegador). */
export function qrSVG(texto, { generador = globalThis.qrcode, margen = 4, tam = 232 } = {}) {
  if (typeof generador !== 'function') throw new Error('No cargó el generador de códigos QR.');
  const q = generador(0, 'M');
  q.addData(String(texto));
  q.make();
  const n = q.getModuleCount();
  const total = n + margen * 2;
  let d = '';
  for (let f = 0; f < n; f++) {
    for (let c = 0; c < n; c++) if (q.isDark(f, c)) d += `M${c + margen} ${f + margen}h1v1h-1z`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${tam}" height="${tam}" role="img" aria-label="Código QR" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** 'JBSWY3DPEHPK3PXP…' → 'JBSW Y3DP EHPK …' para escribirlo a mano. */
export const secretoEnGrupos = (s) => String(s ?? '').replace(/\s/g, '').match(/.{1,4}/g)?.join(' ') ?? '';
