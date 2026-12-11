// Speicher auf dem Gerät (IndexedDB). Nichts davon verlässt das Handy,
// außer dem, was du ausdrücklich mit Freunden teilst (share.js), und das auch nur, wenn ein Server eingerichtet ist.
const DB_NAME = 'pflanzen-app';
const DB_VERSION = 2;

let dbPromise;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('species')) db.createObjectStore('species', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('plants')) db.createObjectStore('plants', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('events')) {
        const ev = db.createObjectStore('events', { keyPath: 'id' });
        ev.createIndex('plantId', 'plantId');
      }
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
      // Version 2: Listen wie Wunschliste und Einkaufsliste
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    let result;
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

// Änderungszähler pro Speicher: jede Schreibaktion erhöht ihn. Zwischenspeicher prüfen damit, ob sie noch gelten.
export const versions = { species: 0, plants: 0, events: 0, photos: 0, meta: 0 };
// Wer wissen will, wann sich etwas ändert (z. B. das Teilen mit Freunden)
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const bump = (store, id = null) => {
  versions[store] = (versions[store] || 0) + 1;
  listeners.forEach((fn) => { try { fn(store, id); } catch { /* Zuhörer darf nichts kaputt machen */ } });
};
const after = (store, id = null) => (r) => { bump(store, id); return r; };

export const db = {
  all: (store) => run(store, 'readonly', (s) => s.getAll()),
  get: (store, id) => run(store, 'readonly', (s) => s.get(id)),
  // Nur die Schlüssel, ohne die Daten (für Fotos: keine Bilder in den Speicher laden)
  keys: (store) => run(store, 'readonly', (s) => s.getAllKeys()),
  put: (store, value) => run(store, 'readwrite', (s) => s.put(value)).then(after(store, value?.id ?? null)).then(() => value),
  del: (store, id) => run(store, 'readwrite', (s) => s.delete(id)).then(after(store, id)),
  byIndex: (store, index, value) => run(store, 'readonly', (s) => s.index(index).getAll(value)),
  putMany: (store, values) => run(store, 'readwrite', (s) => { values.forEach((v) => s.put(v)); return null; }).then(after(store)),
};

// Alle Einträge eines Speichers, zwischengespeichert bis zur nächsten Änderung.
// Liefert dieselben Objekte wie beim letzten Mal: nur lesen, zum Ändern immer frisch mit db.get holen.
const allCache = new Map();
export async function cachedAll(store) {
  const v = versions[store];
  const hit = allCache.get(store);
  if (hit && hit.v === v) return hit.rows;
  const rows = await db.all(store);
  if (versions[store] === v) allCache.set(store, { v, rows });
  return rows;
}

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

// Bittet den Browser, die Daten nicht automatisch zu löschen.
export function requestPersistence() {
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then((ok) => { if (!ok) navigator.storage.persist(); }).catch(() => {});
  }
}
