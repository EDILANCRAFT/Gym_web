// Service worker: guarda la app para que abra sin internet.
// Cuando cambies cualquier archivo, sube el número de VERSION para que
// los celulares descarguen la versión nueva.

const VERSION = 'serie-v30';
const IMG_CACHE = 'serie-img';
const IMG_MAX = 400;

const SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/app.js',
  './js/db.js',
  './js/wger.js',
  './js/vault.js',
  './js/guia.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/apple-touch-icon.png',
  './icons/icon-512.png',
  './icons/carga.jpg',
  './icons/fondo-gym.jpg',
  './icons/musculos.webp',
];

// En la APK (sw.js?native=1) solo se guardan imágenes: la app ya viene instalada
// y así una APK nueva nunca muestra archivos viejos.
const NATIVE = new URL(self.location.href).searchParams.has('native');

self.addEventListener('install', (event) => {
  if (NATIVE) {
    event.waitUntil(self.skipWaiting());
    return;
  }
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== IMG_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Archivos de la app: responde desde la caché y actualiza en segundo plano.
  if (url.origin === self.location.origin) {
    if (NATIVE) return;
    event.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const cached = await cache.match(req, { ignoreSearch: true });
        const network = fetch(req)
          .then((res) => {
            if (res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(() => null);
        if (cached) return cached;
        const res = await network;
        if (res) return res;
        if (req.mode === 'navigate') return cache.match('./index.html');
        return Response.error();
      })
    );
    return;
  }

  // Imágenes de ejercicios (wger y Free Exercise DB): se guardan las últimas que viste.
  const isWgerImg = url.hostname.endsWith('wger.de') && url.pathname.startsWith('/media/');
  const isFedbImg = url.hostname === 'raw.githubusercontent.com' && url.pathname.startsWith('/yuhonas/free-exercise-db/') && /\.(jpe?g|png|gif|webp)$/i.test(url.pathname);
  const isEdbGif = url.hostname.endsWith('exercisedb.dev') && url.pathname.startsWith('/media/');
  if (isWgerImg || isFedbImg || isEdbGif) {
    event.respondWith(
      caches.open(IMG_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          // Primero con CORS (respuesta normal); si el servidor no lo permite, como la pide el navegador.
          let res;
          try {
            res = await fetch(url.href, { mode: 'cors', credentials: 'omit' });
          } catch {
            res = await fetch(req);
          }
          if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).then(() => trim(IMG_CACHE, IMG_MAX));
          return res;
        } catch {
          return Response.error();
        }
      })
    );
  }
  // La API de wger va siempre a la red (solo se usa al descargar el catálogo).
});

// Notificación del descanso:
// · «Omitir descanso» termina el descanso sin abrir la app.
// · «Omitir» solo la quita.
// · Tocarla en otro sitio vuelve a la app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const all = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (event.action === 'dismiss') return;
  if (event.action === 'skip-rest') {
    event.waitUntil(all().then((list) => list.forEach((c) => c.postMessage({ type: 'gym-skip-rest' }))));
    return;
  }
  event.waitUntil(
    all().then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow ? self.clients.openWindow('./') : null;
    })
  );
});
