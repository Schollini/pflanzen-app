// Freunde: eine Schicht zwischen den Ansichten und einem Server.
// Eingebaut ist Firebase (fb-adapter.js), sobald js/firebase-config.js ausgefüllt ist. Ein anderer Server
// (zum Beispiel PocketBase auf einem Raspberry Pi) kommt als weiterer Adapter dazu. An den Ansichten ändert sich nichts.
// Verbunden wird erst, wenn jemand den Freunde-Bereich wirklich nutzt (einlädt oder eine Einladung annimmt).
//
// Ein Adapter ist ein Objekt mit:
//   id, label                          Kennung und Anzeigename
//   connect({ onUpdate, onPhoto })     verbinden, Live-Änderungen abonnieren und bei jeder Änderung onUpdate(info?) aufrufen;
//                                      onPhoto(owner, ref, url), wenn ein Foto eines Freundes nachgeladen ist
//   disconnect()                       trennen
//   publish(snapshot, { photo })       eigenen geteilten Stand hochladen (Format: share.js, buildSnapshot);
//                                      null heißt: nichts mehr teilen. photo(ref, 'thumb' | 'full') liefert ein Foto als Blob.
//   publishFor([{ friend, snap }], …)  wahlweise: je Freund ein eigener Stand (Teilen pro Freund); dann statt publish
//   friends()                          Stände aller Freunde im selben Format, offline der zuletzt bekannte
//   pending()                          Freunde, die noch bestätigen müssen: [{ id, name, since }]
//   reactions()                        [{ owner, itemId, from, emoji, ts }]; owner 'me' sind deine Einträge, from 'me' deine Reaktionen
//   react(owner, itemId, emoji|null)   eigene Reaktion setzen oder entfernen
//   createInvite()                     { code, days }  (den Link baut social.js)
//   acceptInvite(code)                 { friendId, name }
//   removeFriend(friendId)
//   deleteAll()                        alles von dir auf dem Server löschen
//   photoUrl(owner, ref)               Adresse eines Fotos eines Freundes (ohne await), null solange es noch lädt
import { onChange, versions, db } from './db.js';
import * as Share from './share.js';
import { FIREBASE } from './firebase-config.js';

export const EMOJIS = ['💚', '🌱', '😍', '💧', '👏'];

// Gewählt wird der Server über meta 'social' → server: { type }.
const SERVERS = {};
export function registerServer(type, factory) { SERVERS[type] = factory; }
if (FIREBASE) registerServer('firebase', async () => (await import('./fb-adapter.js')).createFirebaseAdapter(FIREBASE));
const DEFAULT_SERVER = FIREBASE ? 'firebase' : null;

const SEEN_KEY = 'pflanzen.friendsSeen';
const listeners = new Set();
const photoListeners = new Set();
let adapter = null;
let mode = 'off'; // 'off' | 'server'
let status = 'off'; // 'off' | 'connecting' | 'online' | 'error'
let lastError = '';
let started = false;

export const getMode = () => mode;
export const getStatus = () => status;
export const getError = () => lastError;
export const getAdapter = () => adapter;
export const hasServer = () => mode === 'server';
// Ist ein Server eingebaut, den man einschalten kann?
export const available = () => !!(DEFAULT_SERVER && SERVERS[DEFAULT_SERVER]) || Object.keys(SERVERS).length > 0;

export function onUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function onPhoto(fn) { photoListeners.add(fn); return () => photoListeners.delete(fn); }
function notify(info) {
  feedMemo = null;
  listeners.forEach((fn) => { try { fn(info); } catch (ex) { console.error(ex); } });
}

// ---------- Start und Umschalten

// Nacheinander ausführen, damit schnelles Umschalten nicht zwei Verbindungen öffnet
let applying = Promise.resolve();
function apply(force = false) {
  applying = applying.then(() => applyNow(force)).catch((ex) => console.error(ex));
  return applying;
}

let retryTimer = null;
// Verbinden darf nicht ewig hängen (2.19.1): nach 20 Sekunden gilt es als fehlgeschlagen und wird später neu versucht
const CONNECT_LIMIT = 20000;
const STEP_TEXT = { start: 'beim Laden', load: 'beim Laden', auth: 'bei der Anmeldung', identity: 'beim Schlüssel' };
let connecting = null;
export const connectStep = () => (connecting?.step ? connecting.step() : 'load');
function withLimit(promise, ms, onLimit) {
  let t;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(t)),
    new Promise((_, reject) => { t = setTimeout(() => { onLimit(); reject(Object.assign(new Error('Zeit abgelaufen'), { limit: true })); }, ms); }),
  ]);
}

async function applyNow(force) {
  const s = await Share.getSocial();
  const want = s.server && SERVERS[s.server.type] ? 'server' : 'off';
  if (!force && want === mode && (adapter || want === 'off')) return;
  if (adapter) adapter.disconnect();
  adapter = null;
  mode = 'off';
  status = 'off';
  lastHash = '';
  clearTimeout(retryTimer);
  if (want === 'server') {
    status = 'connecting';
    notify();
    let a = null;
    let where = 'load';
    try {
      a = await withLimit(Promise.resolve(SERVERS[s.server.type](s.server)), CONNECT_LIMIT, () => {});
      connecting = a;
      await withLimit(a.connect({ onUpdate: (info) => { notify(info); friendsMaybeChanged(); }, onPhoto: (owner, ref, url) => photoListeners.forEach((fn) => fn(owner, ref, url)) }),
        CONNECT_LIMIT, () => { where = connectStep(); a.disconnect(); });
      connecting = null;
      adapter = a;
      mode = 'server';
      status = 'online';
      lastError = '';
      publishSoon(0);
    } catch (ex) {
      console.warn('Server nicht erreichbar', ex);
      connecting = null;
      status = 'error';
      lastError = navigator.onLine === false ? 'Keine Internetverbindung.'
        : ex?.limit ? `Der Server antwortet gerade nicht (${STEP_TEXT[where] || 'beim Verbinden'}). Neuer Versuch in einer Minute.`
          : 'Der Server ist gerade nicht erreichbar.';
      // Später erneut versuchen
      retryTimer = setTimeout(() => apply(true), 60000);
    }
  }
  notify();
}

export async function init() {
  if (started) return;
  started = true;
  // Reste der früheren Vorschau mit Beispiel-Freunden (2.8.0) entfernen
  const rec = await db.get('meta', 'social');
  if (rec && 'demo' in rec) { const { demo, ...rest } = rec; await db.put('meta', rest); }
  if (await db.get('meta', 'social-cache')) await db.del('meta', 'social-cache');
  // Eigene Änderungen nach kurzer Pause hochladen. Freundesliste und Foto-Merkliste zählen nicht.
  onChange((store, id) => {
    if (store === 'meta' && ['social-friends', 'social-uploads', 'hh', 'hh-sync'].includes(id)) return;
    if (store === 'meta' && id === 'social') apply();
    if (mode !== 'off') publishSoon();
  });
  window.addEventListener('online', () => { if (status === 'error') apply(true); });
  await apply();
}

// Server einschalten (beim ersten Einladen oder Annehmen)
export async function enableServer() {
  if (mode === 'server') return true;
  if (!DEFAULT_SERVER) return false;
  const s = await Share.getSocial();
  if (!s.server) await Share.saveSocial({ server: { type: DEFAULT_SERVER } });
  await apply(true);
  return mode === 'server';
}

// Nach dem Einspielen einer Sicherung: Einstellungen neu lesen
export async function reload() {
  await apply(true);
}

// ---------- Eigenen Stand hochladen

let publishTimer = null;
let lastHash = '';
let ownMemo = { key: '', snap: null };

export async function ownSnapshot({ force = false } = {}) {
  const key = `${versions.species}.${versions.plants}.${versions.events}.${versions.photos}.${versions.meta}|${force}`;
  if (ownMemo.key === key) return ownMemo.snap;
  const snap = await Share.buildSnapshot({ force });
  ownMemo = { key, snap };
  return snap;
}

// Stand mit abweichenden Einstellungen (Teilen pro Freund); gleiche Einstellungen werden nur einmal gebaut
const forMemo = new Map();
export async function ownSnapshotFor(share) {
  const key = `${versions.species}.${versions.plants}.${versions.events}.${versions.photos}.${versions.meta}|${JSON.stringify(share)}`;
  if (forMemo.has(key)) return forMemo.get(key);
  const snap = await Share.buildSnapshot({ share });
  if (forMemo.size > 20) forMemo.clear();
  forMemo.set(key, snap);
  return snap;
}

// Was ein bestimmter Freund von dir sieht
export async function snapshotForFriend(fid) {
  const s = await Share.getSocial();
  return ownSnapshotFor(Share.effectiveShare(s.share, s.perFriend[fid]));
}

// Neuer Freund, Umzug oder Abschied: dann braucht es einen eigenen Stand für ihn
let friendsSig = '';
function friendsMaybeChanged() {
  Share.getFriends().then((list) => {
    const sig = list.map((f) => `${f.id}:${f.uid}:${f.pub}`).sort().join('|');
    if (sig !== friendsSig) { friendsSig = sig; publishSoon(400); }
  }).catch(() => {});
}

function publishSoon(ms = 1500) {
  clearTimeout(publishTimer);
  publishTimer = setTimeout(async () => {
    const a = adapter;
    if (!a) return;
    try {
      if (a.publishFor) {
        // Je Freund ein eigener Stand, so wie es für ihn eingestellt ist
        const s = await Share.getSocial();
        const list = (await Share.getFriends()).filter((f) => f.uid && f.pub);
        const per = [];
        for (const f of list) per.push({ friend: f, snap: await ownSnapshotFor(Share.effectiveShare(s.share, s.perFriend[f.id])) });
        const hash = JSON.stringify(per.map((x) => [x.friend.uid, x.friend.pub, { ...x.snap, updatedAt: 0 }]));
        if (hash === lastHash || a !== adapter) return;
        await a.publishFor(per, { photo: Share.photoBlob });
        lastHash = hash;
        feedMemo = null;
        return;
      }
      let snap = await ownSnapshot();
      if (snap?.sharing === false && !(await Share.getFriends()).length) snap = null;
      const hash = snap ? JSON.stringify({ ...snap, updatedAt: 0 }) : 'null';
      if (hash === lastHash || a !== adapter) return;
      await a.publish(snap, { photo: Share.photoBlob });
      lastHash = hash;
      feedMemo = null;
    } catch (ex) {
      // Offline oder Server nicht erreichbar: beim nächsten Mal erneut
      console.warn('Teilen fehlgeschlagen', ex);
    }
  }, ms);
}

// ---------- Freunde und Aktivitäten

export async function friends() {
  if (!adapter) return [];
  const list = await adapter.friends();
  return [...list].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function pending() {
  return adapter?.pending ? adapter.pending() : [];
}

export async function friend(id) {
  if (id === 'me') return ownSnapshot();
  return (await friends()).find((f) => f.id === id) || null;
}

const GROUPABLE = ['water', 'fertilize'];
const GROUP_GAP = 90 * 60000;

// Mehrere Gießeinträge kurz hintereinander werden ein Eintrag. Kennung ist der älteste, damit Reaktionen dranbleiben.
export function groupActivity(owner, activity) {
  const out = [];
  for (const a of activity) {
    const g = out[out.length - 1];
    if (g && g.type === a.type && GROUPABLE.includes(a.type) && g.last - a.ts <= GROUP_GAP) {
      g.ids.push(a.id);
      g.plantIds.push(a.plantId);
      g.id = a.id;
      g.last = a.ts;
      continue;
    }
    out.push({ ...a, owner, ids: [a.id], plantIds: a.plantId ? [a.plantId] : [], last: a.ts });
  }
  return out;
}

function reactionIndex(reactions) {
  const map = new Map();
  for (const r of reactions) {
    const key = `${r.owner}|${r.itemId}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  }
  return map;
}

function attachReactions(item, index) {
  const all = item.ids.flatMap((id) => index.get(`${item.owner}|${id}`) || []);
  const counts = {};
  let mine = null;
  for (const r of all) {
    if (typeof r?.emoji !== 'string' || !r.emoji || r.emoji.length > 16) continue;
    if (r.from === 'me' && item.owner !== 'me') { mine = r.emoji; continue; }
    counts[r.emoji] = (counts[r.emoji] || 0) + 1;
  }
  if (mine) counts[mine] = (counts[mine] || 0) + 1;
  return { ...item, counts, mine };
}

let feedMemo = null;

// Alles für die Ansichten: Freunde, gruppierte Aktivitäten mit Reaktionen, Reaktionen auf deine Einträge
export async function feed() {
  if (!adapter) {
    // Ohne Freunde: nur der eigene Stand, für „So sehen dich Freunde“
    const own = await ownSnapshot();
    const ownItems = own ? groupActivity('me', own.activity || []).map((g) => attachReactions({ ...g, kind: 'activity', friend: own }, new Map())) : [];
    return { friends: [], items: [], own, ownItems };
  }
  const stamp = `${Math.floor(Date.now() / 20000)}|${versions.meta}|${versions.events}|${versions.plants}`;
  if (feedMemo && feedMemo.stamp === stamp) return feedMemo.value;
  const [list, reactions, own] = await Promise.all([friends(), adapter.reactions(), ownSnapshot()]);
  const index = reactionIndex(reactions);
  const byId = new Map(list.map((f) => [f.id, f]));
  const items = [];
  for (const f of list) {
    for (const g of groupActivity(f.id, f.activity || [])) items.push(attachReactions({ ...g, kind: 'activity', friend: f }, index));
  }
  const ownItems = own ? groupActivity('me', own.activity || []).map((g) => attachReactions({ ...g, kind: 'activity', friend: own }, index)) : [];
  // Reaktionen deiner Freunde auf deine Einträge
  const ownById = new Map((own?.activity || []).map((a) => [a.id, a]));
  for (const r of reactions) {
    if (r.owner !== 'me' || r.from === 'me' || !byId.has(r.from)) continue;
    if (typeof r.emoji !== 'string' || !r.emoji || r.emoji.length > 16) continue;
    const target = ownById.get(r.itemId);
    if (!target) continue;
    items.push({ kind: 'reaction', id: `rx:${r.from}:${r.itemId}:${r.emoji}`, owner: r.from, friend: byId.get(r.from), emoji: r.emoji, ts: r.ts, target, own });
  }
  items.sort((a, b) => b.ts - a.ts);
  const value = { friends: list, items, own, ownItems };
  feedMemo = { stamp, value };
  return value;
}

export async function react(owner, itemId, emoji) {
  if (!adapter) return;
  feedMemo = null;
  await adapter.react(owner, itemId, emoji);
}

// ---------- Gesehen-Markierung für den Punkt am Reiter

export function seenAt() {
  try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; }
}
export function markSeen(ts = Date.now()) {
  try { localStorage.setItem(SEEN_KEY, String(ts)); } catch { /* egal */ }
}
// Neuigkeiten: neue Pflanzen und neue Fotos, dazu Reaktionen darauf. Gießen und Co. bleiben still.
export const NEWS = ['plant', 'photo'];
export function isNews(it) {
  if (it.kind === 'reaction') return NEWS.includes(it.target?.type);
  return NEWS.includes(it.type);
}

export async function unseenCount() {
  if (!adapter) return 0;
  const { items } = await feed();
  const seen = seenAt();
  return items.filter((x) => isNews(x) && x.ts > seen && x.ts <= Date.now()).length;
}

// ---------- Einladen, entfernen, löschen

// Der Name steht nur zur Anzeige im Link. Vor dem Annehmen zeigt die App den Namen aus der verschlüsselten Einladung.
export function inviteLink(code, name = '', kind = '') {
  const n = String(name || '').trim().slice(0, 40);
  return `${location.origin}${location.pathname}#/friends/join?c=${encodeURIComponent(code)}${n ? `&n=${encodeURIComponent(n)}` : ''}${kind === 'household' ? '&k=h' : ''}`;
}

export async function createInvite() {
  if (!await enableServer()) throw new Error(lastError || 'Für Einladungen braucht die App einen Server. Der ist noch nicht eingerichtet.');
  const res = await adapter.createInvite();
  return { ...res, url: inviteLink(res.code, res.name), live: true };
}

export async function peekInvite(code) {
  if (!await enableServer()) throw new Error(lastError || 'Für Einladungen braucht die App einen Server. Der ist noch nicht eingerichtet.');
  if (!adapter.peekInvite) return { name: '', own: false, already: false };
  return adapter.peekInvite(code);
}

export async function acceptInvite(code) {
  if (!await enableServer()) throw new Error(lastError || 'Für Einladungen braucht die App einen Server. Der ist noch nicht eingerichtet.');
  const res = await adapter.acceptInvite(code);
  notify();
  return res;
}

export async function removeFriend(id) {
  // Ohne Verbindung trotzdem aus der Liste nehmen. Beim nächsten Verbinden schreibt die App
  // die Freundesliste neu, dann hat die Person auch keinen Zugriff mehr.
  if (adapter) await adapter.removeFriend(id);
  else await Share.dropFriend(id);
  feedMemo = null;
  notify();
}

export async function deleteAll() {
  if (adapter) await adapter.deleteAll();
  lastHash = '';
  feedMemo = null;
  notify();
}
