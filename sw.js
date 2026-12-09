// Offline-Unterstützung: erst Netz, bei fehlender Verbindung der gespeicherte Stand.
const CACHE = 'pflanzen-2.6.1';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/dates.js',
  './js/images.js',
  './js/icons.js',
  './js/ai.js',
  './js/backup.js',
  './js/calendar.js',
  './js/art.js',
  './js/round.js',
  './js/cuttings.js',
  './js/ask.js',
  './js/gallery.js',
  './js/stats.js',
  './js/tour.js',
  './js/plan.js',
  './js/discover.js',
  './js/progress.js',
  './js/game.js',
  './js/tasks.js',
  './js/album.js',
  './js/look.js',
  './js/water.js',
  './js/weather.js',
  './js/twin.js',
  './js/scene.js',
  './js/guide.js',
  './js/sowing.js',
  './js/keyboard.js',
  './js/terms.js',
  './js/climate.js',
  './js/settle.js',
  './fonts/bricolage.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/version.json')) return;
  event.respondWith(
    // Beim Server nachfragen, ob es eine neuere Datei gibt (statt alten Zwischenspeicher zu nutzen)
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))),
  );
});
