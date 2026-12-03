// Listas de compras y notas: la base todavía no las tiene (Fase 3). Se muestran sin inventar datos.
import { ico } from '../componentes.mjs';

export async function pintar(cont, app) {
  cont.innerHTML = `<header class="cabeza"><div class="titulos"><h1>Listas</h1></div>${app.botonPerfil()}</header>
    <div class="vacio">${ico('listas')}<p class="vacio-t">Listas de compras y notas</p>
      <p class="vacio-x">Llega en la próxima versión: listas compartidas con «Lo compra…», «Comprado por…», y notas que se vuelven tareas.</p>
      <div class="vacio-b"><span class="etq-proxima">Próxima versión</span></div></div>`;
}
