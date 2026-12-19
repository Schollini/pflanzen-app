// Offline-Unterstützung.
// Normal gilt: erst das Netz, damit neue Versionen sofort ankommen. Antwortet das Netz beim Start
// nicht schnell genug (Funkloch, schwaches Netz im Laden), startet die App aus dem Zwischenspeicher,
// und zwar komplett aus einem Stand, damit keine alten und neuen Dateien gemischt werden.
const CACHE = 'pflanzen-2.22.2';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/boot.js',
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
  './js/guide.js',
  './js/sowing.js',
  './js/keyboard.js',
  './js/terms.js',
  './js/climate.js',
  './js/settle.js',
  './js/household.js',
  './js/share.js', './js/focus.js', './js/catalog.js', './js/plantphotos.js', './js/bulk.js', './js/outdoor.js', './js/mode.js', './js/swipe.js',
  './js/social.js',
  './js/friends.js',
  './js/fb-adapter.js',
  './js/hhsync.js',
  './js/crypto.js',
  './js/firebase-config.js',
  './js/vendor/firebase.mjs',
  './js/vendor/jsqr.mjs',
  './js/vendor/qrcode.mjs',
  './fonts/bricolage.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

const START_TIMEOUT = 2500; // so lange darf die Startseite aus dem Netz brauchen
const FILE_TIMEOUT = 6000; // einzelne Dateien, wenn der Start übers Netz lief
const CACHE_WINDOW = 60000; // so lange gelten nach einem Start aus dem Speicher auch die Dateien aus dem Speicher
let startedFromCache = 0;

self.addEventListener('install', (event) => {
  // cache: 'reload' holt jede Datei frisch vom Server, nicht aus dem Browser-Zwischenspeicher
  event.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Nur alte App-Stände löschen, nicht die Fotos der Freunde
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pflanzen-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
const fromCache = (req) => caches.match(req, { ignoreSearch: true });

// Beim Server nachfragen, ob es eine neuere Datei gibt, und den Zwischenspeicher auffrischen
function fromNet(req, key) {
  return fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key || req, copy));
    }
    return res;
  });
}

async function navigate(req) {
  const url = new URL(req.url);
  // „Jetzt laden“ beim Update: auf jeden Fall auf das Netz warten
  const update = url.searchParams.has('update');
  url.search = '';
  const net = fromNet(req, new Request(url.href)).catch(() => null);
  const res = update ? await net : await withTimeout(net, START_TIMEOUT);
  if (res && res.ok) {
    startedFromCache = 0;
    return res;
  }
  const hit = (await fromCache(req)) || (await caches.match('./index.html'));
  if (hit) {
    startedFromCache = Date.now();
    return hit;
  }
  return (await net) || Response.error();
}

async function asset(req) {
  if (startedFromCache && Date.now() - startedFromCache < CACHE_WINDOW) {
    const hit = await fromCache(req);
    if (hit) return hit;
  }
  const net = fromNet(req).catch(() => null);
  const res = await withTimeout(net, FILE_TIMEOUT);
  if (res && res.ok) return res;
  const hit = await fromCache(req);
  if (hit) return hit;
  return (await net) || res || Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/version.json')) return;
  event.respondWith(req.mode === 'navigate' ? navigate(req) : asset(req));
});
