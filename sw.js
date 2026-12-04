// Trabajador de servicio de Paso a Paso.
// - Guarda la app en el teléfono para que abra sin internet.
// - Siempre busca primero lo nuevo en la red: al publicar una versión, el teléfono la toma solo.
// - Al cambiar VERSION se borra la caché vieja. Súbela en cada publicación.
// - Nunca guarda las respuestas del servidor de datos (Supabase): solo los archivos de la app.
const VERSION = 'paso-a-paso-2026-12-04-093826';
const ARCHIVOS = [
  './', 'index.html', 'css/tokens.css', 'css/componentes.css', 'css/p-tareas.css', 'css/p-grupos.css', 'css/p-fase3.css', 'estilos.css', 'manifest.json', 'icono-192.png', 'icono-512.png',
  'lib/supabase-2.119.0.js', 'lib/qrcode-generator-1.4.4.js',
  'js/app.mjs', 'js/cliente.mjs', 'js/componentes.mjs', 'js/config.mjs', 'js/datos.mjs', 'js/estratega-app.mjs',
  'js/propuesta-ui.mjs', 'js/qr.mjs', 'js/util.mjs', 'js/local.mjs', 'js/sincronizar.mjs', 'js/tema.mjs',
  'js/datos-fase3.mjs', 'js/local-fase3.mjs',
  'js/pantallas/ajustes.mjs', 'js/pantallas/calendario.mjs', 'js/pantallas/centro.mjs', 'js/pantallas/crear.mjs',
  'js/pantallas/detalle.mjs', 'js/pantallas/ejecucion.mjs', 'js/pantallas/entrada.mjs', 'js/pantallas/grupos.mjs', 'js/pantallas/invitacion.mjs',
  'js/pantallas/listas.mjs', 'js/pantallas/notas.mjs', 'js/pantallas/recordatorios.mjs', 'js/pantallas/tareas.mjs',
  'js/estratega/analista.mjs', 'js/estratega/calidad.mjs', 'js/estratega/contexto.mjs', 'js/estratega/delegador.mjs',
  'js/estratega/dependencias.mjs', 'js/estratega/estratega.mjs', 'js/estratega/guia.mjs', 'js/estratega/index.mjs',
  'js/estratega/interprete.mjs', 'js/estratega/optimizador.mjs', 'js/estratega/planificador.mjs',
  'js/estratega/priorizador.mjs', 'js/estratega/propuestas.mjs', 'js/estratega/riesgos.mjs',
  'js/estratega/supervisor.mjs', 'js/estratega/tipos.mjs', 'js/estratega/util.mjs',
];

self.addEventListener('install', (e) => {
  // Uno por uno: si faltara un archivo, los demás igual quedan guardados.
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(ARCHIVOS.map((a) => c.add(a).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((claves) => Promise.all(claves.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const pedido = e.request;
  if (pedido.method !== 'GET') return;
  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin) return; // Supabase y demás: directo a la red, nunca a la caché
  e.respondWith(
    fetch(pedido, { cache: 'no-cache' })
      .then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(pedido, copia)); }
        return r;
      })
      .catch(() => caches.match(pedido, { ignoreSearch: true }).then((r) => r ?? caches.match('index.html'))),
  );
});
