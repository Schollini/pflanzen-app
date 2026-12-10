// Freunde: eine Schicht zwischen den Ansichten und einem Server.
// Solange kein Server eingerichtet ist, läuft hier die Vorschau mit Beispiel-Freunden (demo-friends.js).
// Ein echter Server (Firebase, PocketBase auf einem Raspberry Pi …) kommt als weiterer Adapter in SERVERS dazu.
// An den Ansichten ändert sich dabei nichts.
//
// Ein Adapter ist ein Objekt mit:
//   id, label                          Kennung und Anzeigename
//   connect({ identity, onUpdate })    verbinden, Live-Änderungen abonnieren und bei jeder Änderung onUpdate() aufrufen
//   disconnect()                       trennen
//   publish(snapshot, { photo })       eigenen geteilten Stand hochladen (Format: share.js, buildSnapshot);
//                                      null heißt: nichts mehr teilen. photo(ref, 'thumb' | 'full') liefert ein Foto als Blob.
//   friends()                          Stände aller Freunde im selben Format, offline der zuletzt bekannte
//   reactions()                        [{ owner, itemId, from, emoji, ts }]; owner 'me' sind deine Einträge, from 'me' deine Reaktionen
//   react(owner, itemId, emoji|null)   eigene Reaktion setzen oder entfernen
//   createInvite()                     { code }  (den Link baut social.js)
//   acceptInvite(code)                 { friendId, name }
//   removeFriend(friendId)
//   deleteAll()                        alles von dir auf dem Server löschen
//   photoUrl(owner, ref)               Adresse eines Fotos eines Freundes (ohne await), null wenn keins
import { onChange, versions } from './db.js';
import * as Share from './share.js';
import { createDemoAdapter } from './demo-friends.js';

// Hier kommen echte Server dazu, z. B. pocketbase: (config) => createPocketBaseAdapter(config)
const SERVERS = {};

const SEEN_KEY = 'pflanzen.friendsSeen';
const listeners = new Set();
let adapter = null;
let mode = 'off'; // 'off' | 'demo' | 'server'
let started = false;

export const getMode = () => mode;
export const getAdapter = () => adapter;
export const hasServer = () => mode === 'server';
export const serverNames = () => Object.keys(SERVERS);

export function onUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function notify() {
  feedMemo = null;
  listeners.forEach((fn) => { try { fn(); } catch (ex) { console.error(ex); } });
}

// ---------- Start und Umschalten

// Nacheinander ausführen, damit schnelles Umschalten nicht zwei Verbindungen öffnet
let applying = Promise.resolve();
function apply(force = false) {
  applying = applying.then(() => applyNow(force)).catch((ex) => console.error(ex));
  return applying;
}

async function applyNow(force) {
  const s = await Share.getSocial();
  const want = s.server && SERVERS[s.server.type] ? 'server' : s.demo ? 'demo' : 'off';
  if (!force && want === mode && (adapter || want === 'off')) return;
  if (adapter) adapter.disconnect();
  adapter = null;
  mode = 'off';
  lastHash = '';
  if (want === 'demo') adapter = createDemoAdapter();
  if (want === 'server') adapter = SERVERS[s.server.type](s.server);
  if (adapter) {
    mode = want;
    await adapter.connect({ identity: s.identity || (want === 'server' ? await Share.identity() : null), onUpdate: notify });
    publishSoon(0);
  }
  notify();
}

export async function init() {
  if (started) return;
  started = true;
  // Eigene Änderungen nach kurzer Pause hochladen. Der Vorschau-Speicher selbst zählt nicht.
  onChange((store, id) => {
    if (store === 'meta' && id === 'social-cache') return;
    if (store === 'meta' && id === 'social') apply();
    if (mode !== 'off') publishSoon();
  });
  await apply();
}

// Nach dem Einspielen einer Sicherung: Einstellungen neu lesen
export async function reload() {
  await apply(true);
}

export async function setDemo(on) {
  if (!on && adapter?.isDemo) await adapter.deleteAll();
  // Was die Beispiel-Freunde früher getan haben, zählt nicht als neu
  if (on) markSeen();
  await Share.saveSocial({ demo: !!on });
  await apply();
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

function publishSoon(ms = 1500) {
  clearTimeout(publishTimer);
  publishTimer = setTimeout(async () => {
    if (!adapter) return;
    try {
      const snap = await ownSnapshot();
      const hash = snap ? JSON.stringify({ ...snap, updatedAt: 0 }) : 'null';
      if (hash === lastHash) return;
      await adapter.publish(snap, { photo: Share.photoBlob });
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

export async function friend(id) {
  if (id === 'me') return ownSnapshot();
  return (await friends()).find((f) => f.id === id) || null;
}

const GROUPABLE = ['water', 'fertilize'];
const GROUP_GAP = 90 * 60000;

// Mehrere Gießeinträge kurz hintereinander werden ein Eintrag. Kennung ist der älteste, damit Reaktionen dranbleiben.
function groupActivity(owner, activity) {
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
export async function unseenCount() {
  if (!adapter) return 0;
  const { items } = await feed();
  const seen = seenAt();
  return items.filter((x) => x.ts > seen && x.ts <= Date.now()).length;
}

// ---------- Einladen, entfernen, löschen

export function inviteLink(code) {
  return `${location.origin}${location.pathname}#/friends/join?c=${encodeURIComponent(code)}`;
}

export async function createInvite() {
  const code = adapter ? (await adapter.createInvite()).code : 'XXXXXX';
  return { code, url: inviteLink(code), live: mode === 'server' };
}

export async function acceptInvite(code) {
  if (mode !== 'server') throw new Error('Für Einladungen braucht die App einen Server. Der ist noch nicht eingerichtet.');
  const res = await adapter.acceptInvite(code);
  notify();
  return res;
}

export async function removeFriend(id) {
  if (!adapter) return;
  await adapter.removeFriend(id);
  notify();
}

// Vorschau: Sam nimmt eine Einladung an
export async function simulateAccept() {
  if (!adapter?.simulateAccept) return null;
  return adapter.simulateAccept();
}

export async function restoreDemo() {
  if (adapter?.restore) await adapter.restore();
}

export async function deleteAll() {
  if (adapter) await adapter.deleteAll();
  lastHash = '';
  feedMemo = null;
  notify();
}
