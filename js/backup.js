// Datensicherung: alles in eine JSON-Datei und zurück.
import { db } from './db.js';
import { todayISO } from './dates.js';

const FORMAT = 'pflanzen-sicherung';
const LAST_KEY = 'pflanzen.lastBackup';
// Einstellungen, die mit in die Sicherung kommen. Der KI-Schlüssel bleibt bewusst draußen.
const SETTING_KEYS = ['pflanzen.theme', 'pflanzen.look', 'pflanzen.homeCards', 'pflanzen.home', 'pflanzen.place', 'pflanzen.reminder',
  'pflanzen.twin', 'pflanzen.household', 'pflanzen.geminiModel', 'pflanzen.progressSeen', 'pflanzen.tourDone',
  'pflanzen.split', 'pflanzen.mode', 'pflanzen.whereTab', 'pflanzen.game', 'pflanzen.gameOpen', 'pflanzen.tasksOff',
  'pflanzen.sowView', 'pflanzen.selfId'];

function readSettings() {
  const out = {};
  for (const k of SETTING_KEYS) {
    try { const v = localStorage.getItem(k); if (v !== null) out[k] = v; } catch { /* privater Modus */ }
  }
  return out;
}
function writeSettings(settings) {
  let n = 0;
  for (const k of SETTING_KEYS) {
    if (typeof settings?.[k] !== 'string') continue;
    try { localStorage.setItem(k, settings[k]); n += 1; } catch { /* privater Modus */ }
  }
  return n;
}

export function lastBackup() {
  try { return Number(localStorage.getItem(LAST_KEY)) || 0; } catch { return 0; }
}
function markBackup() {
  try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch { /* egal */ }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Ein Foto konnte nicht gelesen werden.'));
    r.readAsDataURL(blob);
  });
}

function dataUrlToBlob(url) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url || '');
  if (!m) throw new Error('Ein Foto in der Sicherung ist beschädigt.');
  const bin = atob(m[3]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] || 'image/jpeg' });
}

export async function createBackup(appVersion) {
  const [species, plants, events, photos, meta] = await Promise.all([db.all('species'), db.all('plants'), db.all('events'), db.all('photos'), db.all('meta')]);
  const photoData = [];
  for (const p of photos) {
    photoData.push({
      id: p.id,
      createdAt: p.createdAt || null,
      full: p.full ? await blobToDataUrl(p.full) : null,
      thumb: p.thumb ? await blobToDataUrl(p.thumb) : null,
    });
  }
  // Die Freundes-Kennung (meta 'social') kommt mit, damit ein neues iPhone sie übernimmt
  const data = { format: FORMAT, formatVersion: 1, appVersion, exportedAt: new Date().toISOString(), species, plants, events, photos: photoData, meta, settings: readSettings() };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const name = `Pflanzen-Sicherung ${todayISO()}.json`;
  return { blob, name, counts: { plants: plants.length, events: events.length, photos: photos.length } };
}

// Teilen-Menü (iPhone: „In Dateien sichern“), sonst normaler Download.
export async function saveBackupFile({ blob, name }) {
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      markBackup();
      return 'shared';
    } catch (ex) {
      if (ex.name === 'AbortError') return 'cancelled';
      // sonst unten herunterladen
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  markBackup();
  return 'downloaded';
}

export async function readBackup(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('Die Datei ist keine Pflanzen-Sicherung oder ist beschädigt.');
  }
  if (!data || data.format !== FORMAT || !Array.isArray(data.plants)) {
    throw new Error('Die Datei ist keine Pflanzen-Sicherung.');
  }
  return data;
}

// Listen (Aussaaten, Wunsch- und Einkaufsliste) und Raumklima Eintrag für Eintrag zusammenführen,
// damit eine ältere Sicherung keine neueren Einträge auf diesem Gerät löscht.
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
function mergeMeta(rec, cur) {
  if (!cur) return rec;
  if (Array.isArray(rec.items) && Array.isArray(cur.items)) {
    const map = new Map(cur.items.filter((x) => x?.id).map((x) => [x.id, x]));
    for (const x of rec.items) if (x?.id) map.set(x.id, x);
    return { ...cur, ...rec, items: [...map.values()] };
  }
  if (rec.id === 'climate' && rec.rooms && cur.rooms) {
    const rooms = { ...cur.rooms };
    for (const [key, room] of Object.entries(rec.rooms)) {
      const mine = rooms[key];
      if (!mine) { rooms[key] = room; continue; }
      // Pro Tag gilt eine Messung, wie beim Eintragen
      const map = new Map((mine.readings || []).map((r) => [r.date, r]));
      for (const r of room.readings || []) map.set(r.date, r);
      rooms[key] = { ...mine, ...room, readings: [...map.values()].sort(byDate).slice(-60) };
    }
    return { ...cur, ...rec, rooms };
  }
  if (rec.id === 'weather') return (cur.fetchedAt || 0) >= (rec.fetchedAt || 0) ? cur : rec;
  return rec;
}

// Zusammenführen: gleiche Einträge werden überschrieben, alles andere bleibt.
export async function importBackup(data) {
  const species = Array.isArray(data.species) ? data.species : [];
  const plants = Array.isArray(data.plants) ? data.plants : [];
  const events = Array.isArray(data.events) ? data.events : [];
  const photos = Array.isArray(data.photos) ? data.photos : [];
  for (const p of photos) {
    if (!p?.id) continue;
    await db.put('photos', {
      id: p.id,
      createdAt: p.createdAt || Date.now(),
      full: p.full ? dataUrlToBlob(p.full) : null,
      thumb: p.thumb ? dataUrlToBlob(p.thumb) : (p.full ? dataUrlToBlob(p.full) : null),
    });
  }
  await db.putMany('species', species.filter((x) => x?.id));
  await db.putMany('plants', plants.filter((x) => x?.id));
  await db.putMany('events', events.filter((x) => x?.id && x?.plantId));
  if (Array.isArray(data.meta)) {
    for (const rec of data.meta.filter((x) => x?.id)) await db.put('meta', mergeMeta(rec, await db.get('meta', rec.id)));
  }
  // Die Daten sind auf dem Stand dieser Sicherung gesichert: deren Datum als letzte Sicherung merken,
  // damit nach einer Neuinstallation nicht „Noch keine Datensicherung“ erscheint.
  const exported = Date.parse(data.exportedAt || '');
  const when = Number.isFinite(exported) && exported <= Date.now() ? exported : Date.now();
  if (when > lastBackup()) {
    try { localStorage.setItem(LAST_KEY, String(when)); } catch { /* egal */ }
  }
  const settings = data.settings && typeof data.settings === 'object' ? writeSettings(data.settings) : 0;
  return { plants: plants.length, events: events.length, photos: photos.length, settings };
}
