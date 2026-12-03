# Contrato de datos · Fase 3 (listas de compras, notas y recordatorios)

Para quien escribe las pantallas de listas, notas y recordatorios (y js/sincronizar.mjs).
Todo sale de `js/datos-fase3.mjs` (`import * as d3 from './datos-fase3.mjs'`). Usa la sesión y el cliente de datos.mjs:
no hay que iniciar nada aparte, salvo:

- `d3.iniciarFase3()` una vez después de entrar (p. ej. dentro de `sincronizar.iniciar`): engancha el envío de la cola a la red.
- `await d3.vaciarFase3()` al cerrar sesión, junto a `datos.salir()` (borra las copias de esta parte).

## Funciones para las pantallas

Listas de compras
| función | para qué |
|---|---|
| `misListas(espacioId?, { archivadas })` | listas de un espacio (o de todos), las más recientes primero |
| `abrirLista(id, { estado, despuesDe, limite })` | `{ lista, productos, totales, siguiente }`; página siguiente con `despuesDe: siguiente` |
| `totalesLista(id)` | solo los totales (estimado vs real) |
| `crearLista({ espacioId, nombre, tipo })` ★ | devuelve el id (UUIDv7 del teléfono) |
| `editarLista(id, version, { nombre, tipo })`, `archivarLista(id, { archivar, version })`, `duplicarLista(id, { nombre })` | con internet |
| `agregarProducto(listaId, nombre, { cantidad, unidad, precioEstimado, categoria, observaciones, responsable })` ★ | devuelve el id |
| `marcarComprado(id, { precioReal, version })` ★, `marcarNoHay(id, { version })` ★, `desmarcarProducto(id, { version })` ★ | el servidor registra quién y cuándo compró |
| `editarProducto(id, version, cambios)`, `quitarProducto(id, version)`, `asignarResponsableProducto(id, usuarioId, version)` | con internet |

Producto: `{ id, orden, nombre, cantidad, unidad, precioEstimado, precioReal, categoria, responsable, responsableNombre, estado, observaciones, compradoPor, compradoPorNombre ('Tú' si fui yo), compradoEn, version }`.
Totales: `{ productos, pendientes, comprados, noHay, totalEstimado, estimadoPendiente, estimadoComprados, totalReal, diferencia, compradosSinPrecio }` (precios por unidad × cantidad).
Constantes: `TIPOS_LISTA` ([valor, texto]) y `ESTADO_PRODUCTO`.

Notas
| función | para qué |
|---|---|
| `notas(espacioId?, { buscar, etiqueta, limite })` | fijadas primero; `buscar` = parte del título; `etiqueta` = exacta. Sin internet busca dentro de la copia |
| `nota(id)` | `{ nota, comentarios }` con `autorNombre`, `responsableNombre` |
| `crearNota({ espacioId, titulo, datos: { contenido, etiquetas, categoria, responsable, fijada } })` ★ | |
| `editarNota(id, version, cambios)` ★ | conflicto si otra persona la cambió antes |
| `comentarNota(notaId, texto)` ★, `editarComentarioNota`, `eliminarComentarioNota`, `eliminarNota` | |
| `notaATarea(notaId, datosDeTarea)` | crea la tarea UNA vez (repetir devuelve la misma); necesita internet |

Recordatorios
| función | para qué |
|---|---|
| `recordatoriosProximos({ ventana: '24h' \| '7d', desde, espacioId, cursor, limite })` | `{ filas, cursor }` con las repeticiones ya calculadas; solo lo que YO recibo |
| `misRecordatorios(espacioId?)` | los recordatorios (para administrarlos) |
| `crearRecordatorio({ espacioId, titulo, datos: { fecha, hora, repeticion, diasSemana, diaMes, cadaN, hasta, para, personas, equipoId, nota, tareaId, listaId, notaId } })` ★ | zona por defecto America/Santo_Domingo |
| `completarOcurrencia(recordatorioId, fila.ocurrencia)` ★, `posponerOcurrencia(id, fila.ocurrencia, hasta)` ★, `posponerPor(fila, minutos)` ★ | solo para mí; usar `ocurrencia`, no `momento` |
| `editarRecordatorio`, `desactivarRecordatorio`, `reactivarRecordatorio`, `eliminarRecordatorio` | con internet |

★ = funciona sin internet (va a la cola y se envía sola, en orden, al volver la red; las tareas pendientes salen primero).
Lo hecho sin internet aparece en las copias con `pendiente: true` (para un indicador discreto «por enviar»).

## Errores (ya en español; mostrar con `app.aviso(e.message, 'error')`)
- `e.code === 'CONFLICTO'` (cambios de la cola: marcar producto, editar nota): «Otra persona cambió este producto / esta nota».
  El conflicto queda guardado y avisa por `d3.alConflictoFase3(fn)`.
- `e.code === 'PT409'` + `e.versionActual` (ediciones solo con internet): recargar y pedir que lo intente otra vez.
- `e.sinRed`: sin conexión (y sin copia guardada, o una acción que necesita internet como `notaATarea`).
- `42501` permiso; `22023` dato inválido: el mensaje del servidor ya lo explica.

## Sin conexión y conflictos (para js/sincronizar.mjs)
- Barra «Sin conexión / Enviando…»: sumar `await d3.cuantosEnColaFase3()` a los pendientes y escuchar `d3.alCambiarColaFase3(info)`
  igual que `datos.alCambiarCola` (`info.errores[0].descripcion` y `.mensaje` para el aviso de error).
- Hoja de conflicto: `d3.alConflictoFase3(c)` y `d3.conflictosFase3()` (los que quedaron sin elegir).
  `c.que` = 'producto' | 'nota'; `c.actual` = cómo está ahora (estado / título); `c.quien` = quién lo cambió (si se sabe);
  `d3.describirCambioFase3(c.op)` = «tu cambio». Elegir: `await d3.resolverConflictoFase3(c.id, 'mio' | 'suyo')`.
- Reintento: además de lo que ya hace con `datos.enviarCola()`, llamar `d3.enviarColaFase3()` al volver a la app.

## Avisos en vivo: cómo refrescar las pantallas
El canal privado `espacio:<id>` (evento `cambio`, ya existe desde 0005) trae solo ids:
`{ tabla, id, lista_id, nota_id, version }` con `tabla` en listas | productos_lista | notas | comentarios_nota | recordatorios.

1. En `avisoDeCambio(payload)` de sincronizar.mjs: si `d3.esAvisoFase3(payload)`, juntarlo en una lista (además de `tarea_id`).
2. Pasada la espera de 700 ms: `app.refrescar({ tareas, fase3: d3.queRefrescar(avisosJuntados) })`.
   `queRefrescar` devuelve `{ listas, listaIds:Set, notas, notaIds:Set, recordatorios }`.
3. Cada pantalla decide, sin «Cargando…» (pinta escondido y cambia de golpe, como el resto):
   - «Mis listas»: si `fase3.listas` → `misListas(espacioId)` otra vez.
   - Una lista abierta: si `fase3.listaIds.has(id)` → `abrirLista(id, mismos filtros)`; conservar el scroll y las páginas ya abiertas.
   - «Notas»: si `fase3.notas` → `notas(espacioId, mismos filtros)`. Una nota abierta: si `fase3.notaIds.has(id)` → `nota(id)`.
   - «Recordatorios»: si `fase3.recordatorios` → `recordatoriosProximos(misma ventana)`.
4. Los recordatorios PRIVADOS («para mí» o «para personas») no se anuncian por el canal (nadie más debe saber que existen):
   la pantalla de recordatorios se refresca también al volver a la app (visibilitychange) y una vez por minuto mientras está
   abierta (así además pasan de «próximo» a «ahora» a su hora).
5. Respaldo si el tiempo real se cae (el mismo sondeo de 60 s): además de `datos.cambiosDesde`, llamar
   `d3.ponerseAlDiaFase3(desde)` → `{ filas, refrescar, ultimo }` y pasar `refrescar` como `fase3` al `app.refrescar`.
   Necesita la migración **0006_sincronizar_fase3.sql** (función `cambios_desde_fase3`); sin ella da un error
   «El servidor todavía no tiene esta función…» que el sondeo debe tragarse en silencio.
   Las filas con `eliminado: true` (borrado, lista archivada o recordatorio que ya no es para mí) significan: quitarlo de la pantalla.
