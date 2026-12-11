// Teilen mit Freunden: was du freigibst und wie daraus dein geteilter Stand wird.
// Ein Server bekommt nur diesen Stand (JSON plus die freigegebenen Fotos), nie die ganze Datenbank.
// Notizen, KI-Antworten, Haushalt, Raumklima, Wetter, Ort und der KI-Schlüssel kommen hier gar nicht erst vor.
import { db, uid } from './db.js';
import * as Focus from './focus.js';
import * as D from './dates.js';
import { loadAll, coverPhotoId, plantStatus, shortText } from './app.js';
import * as Progress from './progress.js';
import { plantPhotos } from './gallery.js';
import * as G from './game.js';
import * as Cut from './cuttings.js';

export const FORMAT_VERSION = 1;
const META_ID = 'social';

export const DEFAULT_SHARE = {
  enabled: false, // Teilen ist aus, bis du es einschaltest
  autoShare: true, // neue Pflanzen automatisch teilen
  photos: 'all', // 'all' | 'cover' | 'marked' | 'none'
  names: false, // eigene Pflanzennamen; sonst sehen Freunde Art und lateinischen Namen
  care: true, // Pflege-Verlauf: gegossen, gedüngt, umgetopft
  status: false, // Pflegezustand: ob gerade etwas überfällig ist
  rooms: false, // Raumnamen
  archive: false, // archivierte Pflanzen
};

export const PHOTO_MODES = [
  ['all', 'Alle Fotos'],
  ['cover', 'Nur Titelbild'],
  ['marked', 'Ausgewählte'],
  ['none', 'Keine'],
];

// Was nie geteilt wird, zum Anzeigen
export const ALWAYS_PRIVATE = ['KI-Schlüssel', 'Ort und Wetter', 'Haushalt', 'Notizen', 'KI-Fragen und Antworten', 'Raumklima', 'Gießmengen und Topfangaben'];

// ---------- Einstellungen

export async function getSocial() {
  const rec = (await db.get('meta', META_ID)) || {};
  return {
    id: META_ID,
    identity: rec.identity || null,
    share: { ...DEFAULT_SHARE, ...(rec.share || {}) },
    bio: rec.bio || '',
    marked: Array.isArray(rec.marked) ? rec.marked : [],
    server: rec.server || null,
    seen: rec.seen || 0,
    perFriend: rec.perFriend && typeof rec.perFriend === 'object' ? rec.perFriend : {},
  };
}

// ---------- Teilen pro Freund (2.9.9)
// Die Einstellungen unter „Teilen“ sind die Grundeinstellung. Pro Freund lässt sie sich überschreiben.
export const TIERS = [
  ['default', 'Wie Grundeinstellung', 'Was du unter „Teilen“ eingestellt hast'],
  ['all', 'Alles', 'Alle Pflanzen mit allen Fotos, Pflege-Verlauf, Zustand, Räumen, Archiv und deinen Namen für die Pflanzen'],
  ['basic', 'Nur das Wichtigste', 'Deine geteilten Pflanzen mit Titelbild, Art und lateinischem Namen'],
  ['custom', 'Eigene Auswahl', 'Die Schalter unten gelten nur für diesen Freund'],
  ['none', 'Nichts', 'Nur dein Name und dein Profilbild'],
];
export const CUSTOM_KEYS = ['photos', 'names', 'care', 'status', 'rooms', 'archive'];

export function effectiveShare(share, pf) {
  const tier = pf?.tier || 'default';
  if (tier === 'none') return { ...share, enabled: false };
  if (tier === 'all') return { ...share, enabled: true, allPlants: true, photos: 'all', names: true, care: true, status: true, rooms: true, archive: true };
  if (tier === 'basic') return { ...share, enabled: true, photos: 'cover', names: false, care: false, status: false, rooms: false, archive: false };
  if (tier === 'custom') {
    const c = pf.custom || {};
    const pick = Object.fromEntries(CUSTOM_KEYS.filter((k) => k in c).map((k) => [k, c[k]]));
    return { ...share, enabled: true, ...pick };
  }
  return share;
}

export async function setFriendShare(fid, pf) {
  const s = await getSocial();
  const next = { ...s.perFriend };
  if (!pf || pf.tier === 'default') delete next[fid]; else next[fid] = pf;
  await saveSocial({ perFriend: next });
}

// Teilt irgendwer überhaupt Pflanzen mit dir? (Grundeinstellung oder eine Ausnahme)
export function sharesAnything(s) {
  return !!s.share.enabled || Object.values(s.perFriend || {}).some((pf) => ['all', 'basic', 'custom'].includes(pf?.tier));
}

export async function saveSocial(patch) {
  const cur = await getSocial();
  const next = { ...cur, ...patch, share: { ...cur.share, ...(patch.share || {}) } };
  await db.put('meta', next);
  return next;
}

// Zufällige Kennung statt Konto, dazu die Schlüssel fürs verschlüsselte Teilen (crypto.js).
// Kommt mit in die Datensicherung: Auf einem neuen iPhone meldet sich die App damit bei den Freunden zurück.
export async function identity() {
  const s = await getSocial();
  const cur = s.identity || {};
  if (cur.id && cur.key && cur.pub && cur.priv) return cur;
  const C = await import('./crypto.js');
  const next = { ...cur };
  if (!next.id) next.id = uid();
  if (!next.secret) next.secret = C.b64(C.randomBytes(24));
  if (!next.createdAt) next.createdAt = Date.now();
  if (!next.key) next.key = C.newContentKey();
  if (!next.pub || !next.priv) Object.assign(next, await C.newKeyPair());
  await saveSocial({ identity: next });
  return next;
}

// ---------- Freunde (mit ihren Schlüsseln), unabhängig vom Server

const FRIENDS_ID = 'social-friends';
const selfId = () => { try { return localStorage.getItem('pflanzen.selfId') || ''; } catch { return ''; } };
export async function getFriends() {
  return ((await db.get('meta', FRIENDS_ID))?.items || []).filter((f) => f && f.id);
}
// Änderungen an der Freundesliste nacheinander: zwei gleichzeitige dürfen sich nicht überschreiben,
// sonst holt zum Beispiel ein Speichern während des Entfernens den Freund zurück
let friendsQueue = Promise.resolve();
function friendsWrite(fn) {
  const run = friendsQueue.then(fn);
  friendsQueue = run.catch(() => {});
  return run;
}
export function saveFriend(rec) {
  return friendsWrite(async () => {
    const items = await getFriends();
    const i = items.findIndex((f) => f.id === rec.id);
    if (i >= 0) items[i] = { ...items[i], ...rec }; else items.push(rec);
    await db.put('meta', { id: FRIENDS_ID, items });
    return rec;
  });
}
export function dropFriend(id) {
  return friendsWrite(async () => {
    const items = await getFriends();
    await db.put('meta', { id: FRIENDS_ID, items: items.filter((f) => f.id !== id) });
  });
}
export function clearFriends() {
  return friendsWrite(() => db.put('meta', { id: FRIENDS_ID, items: [] }));
}

export async function profileName() {
  return ((await Progress.getProfile()).name || '').trim();
}

export const isShared = (plant, share) => (share.allPlants ? true : typeof plant?.shared === 'boolean' ? plant.shared : !!share.autoShare);

export async function setPlantShared(plantId, on) {
  const p = await db.get('plants', plantId);
  if (!p) return;
  p.shared = !!on;
  await db.put('plants', p);
}

// Beim Einschalten: alle vorhandenen Pflanzen bekommen eine feste Angabe. Später gilt für neue Pflanzen „automatisch teilen“.
export async function enableSharing(shareAll) {
  const plants = await db.all('plants');
  await db.putMany('plants', plants.map((p) => ({ ...p, shared: shareAll })));
  await identity();
  return saveSocial({ share: { enabled: true, autoShare: shareAll } });
}

export async function setPhotoMarked(photoId, on) {
  const s = await getSocial();
  const set = new Set(s.marked);
  if (on) set.add(photoId); else set.delete(photoId);
  return saveSocial({ marked: [...set] });
}

// ---------- Fotos, die eine Pflanze zeigt

function sharedPhotos(plant, events, share, marked) {
  if (share.photos === 'none') return { cover: null, photos: [] };
  const all = plantPhotos(plant, events);
  const coverId = coverPhotoId(plant, events);
  if (share.photos === 'cover') {
    const c = all.find((x) => x.id === coverId);
    return { cover: coverId || null, photos: c ? [c] : [] };
  }
  const list = share.photos === 'marked' ? all.filter((x) => marked.has(x.id)) : all;
  const cover = list.some((x) => x.id === coverId) ? coverId : (list.length ? list[list.length - 1].id : null);
  return { cover, photos: list };
}

// Zeitpunkt eines Eintrags: Erstellzeit, wenn sie zum Datum passt, sonst Mittag des Tages
function tsOf(date, createdAt) {
  if (createdAt && D.toISO(new Date(createdAt)) === date) return createdAt;
  return D.parseISO(date).getTime() + 12 * 3600 * 1000;
}

// Stufenaufstiege aus dem Punkte-Verlauf
function levelUps(log) {
  const asc = [...log].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let xp = 0;
  let level = 1;
  const out = [];
  for (const l of asc) {
    xp += l.xp;
    const lv = Progress.gardenerLevel(Math.max(0, xp));
    if (lv.level > level) out.push({ date: l.date, level: lv.level, name: lv.name });
    level = Math.max(level, lv.level);
  }
  return out;
}

const CARE_TYPES = ['water', 'fertilize', 'repot'];

// ---------- Der geteilte Stand

// Liefert null, solange Teilen aus ist: dann geht nichts raus.
async function profileOnly(s) {
  const data = await loadAll();
  const today = D.todayISO();
  const pr = Progress.computeProgress(data, today);
  const profile = await Progress.getProfile();
  return {
    v: FORMAT_VERSION,
    id: (s.identity || { id: 'ich' }).id,
    updatedAt: Date.now(),
    sharing: false,
    profile: {
      name: (profile.name || '').trim(), bio: '', title: '', level: 1, xp: 0,
      frame: Progress.activeFrame(profile, pr), avatar: profile.photoId || null,
      plantCount: 0, speciesCount: 0, since: '',
    },
    plants: [],
    activity: [],
    photoRefs: profile.photoId ? [profile.photoId] : [],
  };
}

// share: abweichende Einstellungen für einen bestimmten Freund (effectiveShare), sonst die Grundeinstellung
export async function buildSnapshot({ force = false, share: forShare = null } = {}) {
  await Focus.ready();
  const s = await getSocial();
  const share = forShare || s.share;
  // Teilen aus: Freunde sehen trotzdem Name, Profilbild und Rahmen, damit sie wissen, wer du bist
  if (!share.enabled && !force) return profileOnly(s);
  const marked = new Set(s.marked);
  const data = await loadAll();
  const today = D.todayISO();
  const pr = Progress.computeProgress(data, today);
  const profile = await Progress.getProfile();
  const since = D.addDays(today, -30);
  const ident = s.identity || { id: 'ich' };

  const visible = data.allPlants.filter((p) => isShared(p, share) && (!p.archived || share.archive));
  const plants = [];
  const activity = [];
  const photoRefs = new Set();

  for (const p of visible) {
    const sp = data.speciesById.get(p.speciesId);
    const events = data.eventsByPlant.get(p.id) || [];
    const r = pr.byPlant.get(p.id);
    const start = r?.facts?.start || D.toISO(new Date(p.createdAt || Date.now()));
    const ph = sharedPhotos(p, events, share, marked);
    ph.photos.forEach((x) => photoRefs.add(x.id));
    if (ph.cover) photoRefs.add(ph.cover);
    const care = share.care
      ? events.filter((e) => CARE_TYPES.includes(e.type) && !e.estimated && e.date <= today).slice(0, 30).map((e) => ({ type: e.type, date: e.date }))
      : [];
    let status = null;
    if (share.status && !p.archived) {
      const st = plantStatus(p, sp, events, today);
      status = { state: st.state, daysLeft: st.daysLeft };
    }
    plants.push({
      id: p.id,
      name: share.names ? (p.name || '').trim() : '',
      variety: (p.variety || '').trim(),
      species: sp ? {
        name: sp.name || '',
        sci: sp.scientificName || '',
        tox: String(sp.toxicity || '').slice(0, 300),
        toxShort: sp.short?.toxicity || shortText(sp.toxicity, 40),
      } : null,
      kind: G.leafKind(sp),
      level: r ? r.lv.level : 1,
      mood: share.status && r?.status ? r.status : 'gut',
      since: start,
      room: share.rooms ? (p.location || '').trim() : '',
      cover: ph.cover,
      photos: ph.photos.map((x) => ({ ref: x.id, date: x.date, label: x.label || '' })),
      focus: Object.fromEntries([ph.cover, ...ph.photos.map((x) => x.id)].filter((x) => x && Focus.get(x)).map((x) => [x, Focus.get(x)])),
      care,
      status,
      archived: p.archived ? { date: p.archived.date, reason: p.archived.reason } : null,
      cutting: Cut.isActiveCutting(p) ? (Cut.STAGES[p.cutting.stage] || '') : '',
    });

    // Aktivitäten der letzten 30 Tage
    if (start >= since) activity.push({ id: `plant:${p.id}`, type: 'plant', plantId: p.id, date: start, ts: p.createdAt && D.toISO(new Date(p.createdAt)) === start ? p.createdAt : tsOf(start), photo: ph.cover || null });
    if (share.care) {
      for (const e of events) {
        if (e.date < since || e.date > today || e.estimated) continue;
        // Gemeinsamer Haushalt: Gießen und Pflege der anderen erscheinen nicht als deine Neuigkeit
        if (e.by && e.by !== selfId()) continue;
        if (CARE_TYPES.includes(e.type)) activity.push({ id: `ev:${e.id}`, type: e.type, plantId: p.id, date: e.date, ts: tsOf(e.date, e.createdAt) });
        if (e.type === 'stage' && ['bewurzelt', 'fertig'].includes(e.stage)) {
          activity.push({ id: `ev:${e.id}`, type: 'cutting', stage: e.stage, plantId: p.id, date: e.date, ts: tsOf(e.date, e.createdAt) });
        }
      }
    }
    const firstPhoto = p.photoId || null;
    for (const x of ph.photos) {
      if (x.date < since || x.id === firstPhoto) continue;
      const ev = events.find((e) => e.photoId === x.id);
      activity.push({ id: `photo:${x.id}`, type: 'photo', plantId: p.id, date: x.date, ts: tsOf(x.date, ev?.createdAt), photo: x.id });
    }
  }

  for (const l of levelUps(pr.log)) {
    if (l.date >= since) activity.push({ id: `level:${l.level}`, type: 'level', level: l.level, title: l.name, date: l.date, ts: tsOf(l.date) });
  }
  if (share.care) {
    for (const sw of data.sowings || []) {
      if (sw.germinatedAt && sw.germinatedAt >= since) activity.push({ id: `sow:${sw.id}`, type: 'germ', name: sw.name || 'Aussaat', date: sw.germinatedAt, ts: tsOf(sw.germinatedAt) });
    }
  }
  activity.sort((a, b) => b.ts - a.ts);

  const starts = plants.map((x) => x.since).filter(Boolean).sort();
  if (profile.photoId) photoRefs.add(profile.photoId);
  return {
    v: FORMAT_VERSION,
    id: ident.id,
    updatedAt: Date.now(),
    profile: {
      name: (profile.name || '').trim(),
      bio: s.bio,
      title: Progress.activeTitle(profile, pr),
      level: pr.lv.level,
      xp: pr.lv.xp,
      frame: Progress.activeFrame(profile, pr),
      avatar: profile.photoId || null,
      plantCount: plants.filter((x) => !x.archived).length,
      speciesCount: new Set(plants.map((x) => x.species?.sci || x.species?.name).filter(Boolean)).size,
      since: starts[0] || today,
    },
    plants,
    activity: activity.slice(0, 120),
    photoRefs: [...photoRefs],
  };
}

// Foto für den Server: Vorschaubild oder volle Größe
export async function photoBlob(ref, kind = 'thumb') {
  const p = await db.get('photos', ref);
  if (!p) return null;
  return kind === 'full' ? p.full || p.thumb : p.thumb || p.full;
}
