// Gemeinsamer Haushalt (ab 2.20.0): mehrere iPhones teilen Pflanzen, Gießen und Pflege, Fotos, Arten,
// Aussaaten, Wunsch- und Einkaufsliste und das Raumklima. Profil, Punkte, Freunde und Einstellungen bleiben bei jedem selbst.
//
// So läuft der Abgleich:
// - Jeder Datensatz liegt als eigenes, mit dem Haushaltsschlüssel verschlüsseltes Dokument in households/{hid}/recs.
// - Lokale Änderungen erkennt die App am Fingerabdruck (Hash) jedes Datensatzes und lädt nur Geändertes hoch.
//   Gelöschtes geht als leerer Datensatz raus, damit es auch beim anderen verschwindet.
// - Fremde Änderungen kommen über einen Beobachter herein, der nur Neues seit dem letzten Abgleich liest.
// - Ändern zwei gleichzeitig denselben Datensatz, gilt der zuletzt angekommene.
// - Fotos werden verkleinert geteilt (etwa 1080 px) und beim anderen wieder mit Vorschaubild abgelegt.
// - Gießen und Pflege tragen beim Hochladen ein, wer es war (by, byName). Punkte zählen nur eigene Einträge.
import { db, onChange } from './db.js';
import * as C from './crypto.js';
import * as Share from './share.js';
import * as Social from './social.js';
import * as Img from './images.js';
import { render } from './app.js';

const CFG = 'hh';
const STATE = 'hh-sync';
export const LOCAL_META = [CFG, STATE];
const STORES = ['species', 'plants', 'events'];
const ITEM_META = ['sowings', 'wishlist', 'shopping'];
const DOC_META = ['climate', 'photo-focus'];
const ALL_GROUPS = [...STORES, 'photos', ...ITEM_META.map((m) => `meta:${m}`), ...DOC_META.map((m) => `meta:${m}`)];
const OVERLAP = 10 * 60000;
export const SELF_KEY = 'pflanzen.selfId';
const LIMIT = 25000;

let cfg = null;
let state = null;
let adapter = null;
let unlisten = null;
let me = null;
let status = 'off'; // off | connecting | online | error
let lastError = '';
let lastSync = 0;
let installed = false;
let retryTimer = null;
const dirty = new Set();
let diffTimer = null;
let work = Promise.resolve();
let saveTimer = null;
let refreshTimer = null;
let memberTimer = null;
const listeners = new Set();
let pendingWrites = 0;
const outQ = [];
let outBusy = 0;
const photoUp = [];
const photoDown = [];
let photoBusy = false;

// ---------- Kleinkram

const enc = (x) => encodeURIComponent(String(x)).replace(/~/g, '%7E');
const dec = (x) => decodeURIComponent(x);
function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + str.length.toString(36);
}
const hashOf = (v) => (v == null ? '' : fnv(JSON.stringify(v)));
const ridS = (store, id) => `s~${store}~${enc(id)}`;
const ridI = (meta, id) => `i~${meta}~${enc(id)}`;
const ridD = (meta) => `d~${meta}`;
const ridP = (id) => `p~${enc(id)}`;
const ridM = (id) => `m~${enc(id)}`;
function groupOf(rid) {
  const [k, s] = rid.split('~');
  if (k === 's') return s;
  if (k === 'p') return 'photos';
  if (k === 'i' || k === 'd') return `meta:${s}`;
  return null;
}
function emit() { listeners.forEach((fn) => { try { fn(); } catch (ex) { console.error(ex); } }); }
function withLimit(promise, ms, text) {
  let t;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(t)),
    new Promise((_, reject) => { t = setTimeout(() => reject(new Error(text)), ms); }),
  ]);
}
function explain(ex) {
  if (ex?.code === 'permission-denied') return 'Der Server lässt den gemeinsamen Haushalt noch nicht zu. In Firebase müssen die neuen Regeln veröffentlicht werden.';
  if (navigator.onLine === false) return 'Keine Internetverbindung. Änderungen gehen raus, sobald du wieder online bist.';
  return 'Der Server ist gerade nicht erreichbar. Änderungen gehen raus, sobald er wieder antwortet.';
}
function fail(ex) {
  const text = explain(ex);
  if (status !== 'error' || lastError !== text) { status = 'error'; lastError = text; emit(); }
}

// ---------- Öffentlich

export const inHousehold = () => !!cfg;
export function onUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); }
// Name zu einer Kennung aus by (für „von Anna“)
export function nameOf(id) {
  if (!id) return '';
  return cfg?.members?.[id]?.name || '';
}
// Wer hat diesen Eintrag gemacht, wenn nicht ich? Sonst leer
export function whoOf(e) {
  if (!e?.by) return '';
  let self = me?.id;
  if (!self) { try { self = localStorage.getItem(SELF_KEY); } catch { self = null; } }
  if (e.by === self) return '';
  return nameOf(e.by) || e.byName || 'jemand anderem';
}
export function info() {
  const others = cfg ? Object.entries(cfg.members || {}).filter(([id]) => id !== me?.id).map(([, m]) => m.name || 'Ohne Namen') : [];
  return {
    on: !!cfg, owner: !!cfg?.owner, status, error: lastError, lastSync, others,
    pending: pendingWrites + outQ.length, photosUp: photoUp.length + (photoBusy ? 1 : 0), photosDown: photoDown.length,
  };
}

export async function init() {
  if (installed) return;
  installed = true;
  cfg = (await db.get('meta', CFG)) || null;
  onChange((store, id) => {
    if (!cfg) return;
    if (store === 'meta') {
      if (id === null || id === undefined) [...ITEM_META, ...DOC_META].forEach((m) => dirty.add(`meta:${m}`));
      else if (ITEM_META.includes(id) || DOC_META.includes(id)) dirty.add(`meta:${id}`);
      else if (id === 'profile') { memberSoon(); return; } else return;
    } else if (STORES.includes(store) || store === 'photos') dirty.add(store);
    else return;
    diffSoon();
  });
  Social.onUpdate(() => attach());
  window.addEventListener('online', () => {
    if (!cfg) return;
    ALL_GROUPS.forEach((g) => dirty.add(g));
    diffSoon(500);
  });
  if (cfg) {
    status = 'connecting';
    Social.enableServer().catch(() => {}).finally(() => attach());
  }
}

export async function reload() {
  detach();
  cfg = (await db.get('meta', CFG)) || null;
  state = null;
  outQ.length = 0;
  photoUp.length = 0;
  photoDown.length = 0;
  if (cfg) {
    status = 'connecting';
    lastError = '';
    emit();
    Social.enableServer().catch(() => {}).finally(() => attach());
  } else {
    status = 'off';
    lastError = '';
    emit();
  }
}

// Neuen Haushalt gründen. Alles, was auf diesem iPhone liegt, kommt hinein.
export async function create() {
  if (cfg) return cfg;
  if (!(await Social.enableServer())) throw new Error(Social.getError() || 'Der Server ist gerade nicht erreichbar.');
  const a = Social.getAdapter();
  if (!a?.hhCreate) throw new Error('Dieser Server kann keinen gemeinsamen Haushalt.');
  const hid = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}${Math.random()}`).replace(/[^a-z0-9]/gi, '').slice(0, 24);
  const key = C.newContentKey();
  const secret = C.b64(C.randomBytes(24));
  try {
    await withLimit(a.hhCreate(hid, secret), LIMIT, 'Der Server antwortet gerade nicht. Versuch es gleich noch einmal.');
  } catch (ex) {
    if (ex?.code) throw new Error(explain(ex));
    throw ex;
  }
  cfg = { id: CFG, hid, key, secret, owner: true, createdAt: Date.now(), members: {} };
  await db.put('meta', cfg);
  adapter = null;
  attach();
  return cfg;
}

// Einladung erstellen (Link und Code wie bei Freunden)
export async function invite() {
  if (!cfg) throw new Error('Noch kein Haushalt.');
  if (!(await Social.enableServer())) throw new Error(Social.getError() || 'Der Server ist gerade nicht erreichbar.');
  const a = Social.getAdapter();
  const res = await withLimit(a.createHouseholdInvite({ hid: cfg.hid, key: cfg.key, secret: cfg.secret }), LIMIT, 'Der Server antwortet gerade nicht. Versuch es gleich noch einmal.');
  return { ...res, url: Social.inviteLink(res.code, res.name, 'household') };
}

// Einladung annehmen: Mitglied werden, dann laufen beide Bestände zusammen
export async function join(code) {
  if (cfg) throw new Error('Du bist schon in einem gemeinsamen Haushalt. Verlass ihn zuerst in den Einstellungen.');
  if (!(await Social.enableServer())) throw new Error(Social.getError() || 'Der Server ist gerade nicht erreichbar.');
  const a = Social.getAdapter();
  const p = await a.readInvitePayload(code);
  if (p.kind !== 'household') throw new Error('Das ist keine Einladung in einen Haushalt.');
  if (p.uid === a.myUid()) throw new Error('Das ist deine eigene Einladung. Schick sie an die Person, mit der du zusammenwohnst.');
  try {
    await withLimit(a.hhJoin(p.hid, p.secret), LIMIT, 'Der Server antwortet gerade nicht. Versuch es gleich noch einmal.');
  } catch (ex) {
    if (ex?.code) throw new Error(explain(ex));
    throw ex;
  }
  cfg = { id: CFG, hid: p.hid, key: p.key, secret: p.secret, owner: false, joinedAt: Date.now(), members: { [p.id]: { name: p.name || '' } } };
  await db.put('meta', cfg);
  adapter = null;
  attach();
  return { name: p.name || '' };
}

// Alte Einladungen und entfernte Mitglieder durch neues Geheimnis sperren (nur Besitzer)
export async function rotateSecret() {
  if (!cfg || !cfg.owner) throw new Error('Nur wer den Haushalt gegründet hat, kann alte Einladungen sperren.');
  if (!(await Social.enableServer())) throw new Error(Social.getError() || 'Der Server ist gerade nicht erreichbar.');
  const a = Social.getAdapter();
  if (!a?.hhRotateSecret) throw new Error('Dieser Server unterstützt das Sperren alter Einladungen nicht.');
  const secret = C.b64(C.randomBytes(24));
  try {
    await withLimit(a.hhRotateSecret(cfg.hid, secret), LIMIT, 'Der Server antwortet gerade nicht. Versuch es gleich noch einmal.');
  } catch (ex) {
    if (ex?.code) throw new Error(explain(ex));
    throw ex;
  }
  cfg = { ...cfg, secret };
  await db.put('meta', cfg);
  emit();
}

// Haushalt verlassen: alles bleibt auf diesem iPhone, es wird nur nicht mehr abgeglichen
export async function leave() {
  if (!cfg) return;
  const a = adapter || Social.getAdapter();
  const hid = cfg.hid;
  detach();
  if (a?.hhLeave) await withLimit(a.hhLeave(hid), 8000, 'Zeit abgelaufen').catch(() => {});
  cfg = null;
  state = null;
  outQ.length = 0;
  photoUp.length = 0;
  photoDown.length = 0;
  await db.del('meta', CFG);
  await db.del('meta', STATE);
  status = 'off';
  lastError = '';
  emit();
}

// ---------- Verbinden

function attach() {
  if (!cfg) return;
  const a = Social.getAdapter();
  if (!a || !a.hhListen) {
    if (adapter) detach();
    const st = Social.getStatus();
    status = st === 'error' ? 'error' : 'connecting';
    if (st === 'error') lastError = Social.getError() || explain(null);
    emit();
    return;
  }
  if (a === adapter) return;
  detach();
  adapter = a;
  start().catch((ex) => { console.warn('Haushalt: Start fehlgeschlagen', ex); fail(ex); });
}

function detach() {
  clearTimeout(retryTimer);
  if (unlisten) { try { unlisten(); } catch { /* egal */ } }
  unlisten = null;
  adapter = null;
}

async function start() {
  const a = adapter;
  const ident = await Share.identity();
  me = { id: ident.id, name: (await Share.profileName()) || '' };
  try { localStorage.setItem(SELF_KEY, me.id); } catch { /* egal */ }
  state = await loadState();
  if (a !== adapter || !cfg) return;
  // Mitgliedschaft hängt an der Anmeldung. Nach einer Neuinstallation mit Sicherung ist die neu,
  // darum prüfen und nur bei Bedarf mit dem gespeicherten Geheimnis bestätigen (damit bestehende
  // Mitglieder nach einer Rotation des Geheimnisses verbunden bleiben, alte Codes aber scheitern).
  try {
    const already = a.hhIsMember ? await withLimit(a.hhIsMember(cfg.hid), 15000, 'Zeit abgelaufen').catch(() => false) : false;
    if (!already) await withLimit(a.hhJoin(cfg.hid, cfg.secret), 15000, 'Zeit abgelaufen');
  } catch (ex) {
    console.warn('Haushalt: Mitgliedschaft', ex);
    if (ex?.code) fail(ex);
  }
  if (a !== adapter || !cfg) return;
  status = 'online';
  lastError = '';
  emit();
  unlisten = a.hhListen(cfg.hid, (state.last || 0) - OVERLAP, (docs) => {
    work = work.then(() => applyDocs(docs, a)).catch((ex) => console.error(ex));
  }, (err) => {
    console.warn('Haushalt: Beobachter', err);
    fail(err);
    // Später neu verbinden
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { if (cfg && adapter === a) { detach(); attach(); } }, 60000);
  });
  memberSoon(0);
  ALL_GROUPS.forEach((g) => dirty.add(g));
  diffSoon(300);
  for (const id of state.need || []) queuePhotoDown(id);
}

async function loadState() {
  const st = await db.get('meta', STATE);
  if (st && st.hid === cfg.hid) return { need: [], ...st, h: st.h || {}, del: st.del || {} };
  return { id: STATE, hid: cfg.hid, last: 0, h: {}, need: [], del: {} };
}
function saveStateSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (state && cfg && state.hid === cfg.hid) db.put('meta', state).catch(() => {}); }, 600);
}

// ---------- Hochladen

function diffSoon(ms = 1500) {
  clearTimeout(diffTimer);
  diffTimer = setTimeout(() => { work = work.then(runDiff).catch((ex) => console.error(ex)); }, ms);
}

async function collect(group) {
  const out = new Map();
  if (STORES.includes(group)) {
    for (const v of await db.all(group)) if (v && v.id != null) out.set(ridS(group, v.id), { k: 's', s: group, i: v.id, v });
  } else if (group === 'photos') {
    for (const id of await db.keys('photos')) out.set(ridP(id), { k: 'p', i: id, hash: 'x' });
  } else if (group.startsWith('meta:')) {
    const m = group.slice(5);
    const doc = await db.get('meta', m);
    if (ITEM_META.includes(m)) {
      for (const it of doc?.items || []) if (it && it.id != null) out.set(ridI(m, it.id), { k: 'i', s: m, i: it.id, v: it });
    } else if (doc) out.set(ridD(m), { k: 'd', s: m, v: doc });
  }
  for (const x of out.values()) if (!x.hash) x.hash = hashOf(x.v);
  return out;
}

// Gießen und Pflege bekommen beim Hochladen den Namen dazu, damit der andere sieht, wer es war
function forUpload(x) {
  if (x.s === 'events' && x.v && !x.v.by && me) return { ...x.v, by: me.id, byName: me.name };
  return x.v;
}

async function runDiff() {
  if (!cfg || !adapter || !state) return;
  const groups = [...dirty];
  dirty.clear();
  state.del = state.del || {};
  for (const g of groups) {
    const local = await collect(g);
    if (!cfg || !state) return;
    for (const [rid, payload] of Object.entries(state.del)) {
      if (groupOf(rid) !== g) continue;
      if (local.has(rid)) { delete state.del[rid]; continue; }
      send(rid, payload);
      if (payload.k === 'p') adapter.hhPhotoDel(cfg.hid, rid).catch(() => {});
    }
    for (const [rid, x] of local) {
      if (state.h[rid] === x.hash) continue;
      if (x.k === 'p') { queuePhotoUp(x.i); continue; }
      state.h[rid] = x.hash;
      send(rid, { k: x.k, s: x.s, i: x.i, v: forUpload(x) });
    }
    for (const rid of Object.keys(state.h)) {
      if (groupOf(rid) !== g || local.has(rid)) continue;
      const [k, s, i] = rid.split('~');
      delete state.h[rid];
      const payload = k === 'p'
        ? { k: 'p', i: dec(s), v: null }
        : { k, s, i: i === undefined ? undefined : dec(i), v: null };
      state.del[rid] = payload;
      send(rid, payload);
      if (k === 'p') adapter.hhPhotoDel(cfg.hid, rid).catch(() => {});
    }
  }
  saveStateSoon();
  emit();
}

function send(rid, payload) {
  outQ.push([rid, payload]);
  pump();
}
function pump() {
  while (outBusy < 6 && outQ.length && cfg && adapter) {
    const [rid, payload] = outQ.shift();
    outBusy += 1;
    sendNow(rid, payload).finally(() => { outBusy -= 1; pump(); });
  }
}
async function sendNow(rid, payload) {
  const a = adapter;
  const c = cfg;
  if (!a || !c) return;
  const bytes = await C.sealJson(c.key, payload);
  pendingWrites += 1;
  // Nicht auf die Bestätigung warten: Firestore schickt in der richtigen Reihenfolge, auch nach einer Pause
  a.hhWrite(c.hid, rid, bytes).then(() => {
    pendingWrites -= 1;
    lastSync = Date.now();
    if (state && cfg?.hid === c.hid && payload.v == null && state.del?.[rid]) {
      delete state.del[rid];
      saveStateSoon();
    }
    if (status === 'error' && !outQ.length) { status = 'online'; lastError = ''; }
    emit();
  }, (ex) => {
    pendingWrites -= 1;
    console.warn('Haushalt: Hochladen fehlgeschlagen', rid, ex);
    // Beim nächsten Abgleich erneut versuchen
    if (state && cfg?.hid === c.hid) {
      if (payload.v != null) delete state.h[rid];
      else { state.del = state.del || {}; state.del[rid] = payload; }
      saveStateSoon();
    }
    fail(ex);
  });
}

// Eigener Name für die anderen (für „von …“)
function memberSoon(ms = 1500) {
  clearTimeout(memberTimer);
  memberTimer = setTimeout(async () => {
    if (!cfg || !adapter || !state || !me) return;
    me.name = (await Share.profileName()) || '';
    const v = { name: me.name };
    const rid = ridM(me.id);
    const h = hashOf(v);
    if (state.h[rid] === h) return;
    state.h[rid] = h;
    send(rid, { k: 'm', i: me.id, v });
    saveStateSoon();
  }, ms);
}

// ---------- Fotos

function queuePhotoUp(id) {
  if (!photoUp.includes(id)) photoUp.push(id);
  photoPump();
}
function queuePhotoDown(id) {
  if (!photoDown.includes(id)) photoDown.push(id);
  if (state && !(state.need || []).includes(id)) { state.need = [...(state.need || []), id]; saveStateSoon(); }
  photoPump();
}
async function photoPump() {
  if (photoBusy || !cfg || !adapter) return;
  const up = photoUp.shift();
  const down = up ? null : photoDown.shift();
  if (!up && !down) { emit(); return; }
  photoBusy = true;
  emit();
  try {
    if (up) await uploadPhoto(up);
    else await downloadPhoto(down);
  } catch (ex) {
    console.warn('Haushalt: Foto', ex);
    if (ex?.code === 'permission-denied') fail(ex);
  } finally {
    photoBusy = false;
    setTimeout(photoPump, 50);
  }
}
async function uploadPhoto(id) {
  const a = adapter;
  const c = cfg;
  const rid = ridP(id);
  if (state.h[rid] === 'x') return;
  const rec = await db.get('photos', id);
  if (!rec || !(rec.full || rec.thumb)) return;
  let blob;
  try { blob = await Img.shrinkBlob(rec.full || rec.thumb); } catch { blob = rec.thumb || rec.full; }
  const bytes = await C.seal(c.key, new Uint8Array(await blob.arrayBuffer()));
  pendingWrites += 1;
  // Erst das Foto, dann der Hinweis darauf; Firestore hält die Reihenfolge ein
  a.hhPhotoPut(c.hid, rid, bytes).then(() => { pendingWrites -= 1; emit(); }, (ex) => {
    pendingWrites -= 1;
    if (state && cfg?.hid === c.hid) { delete state.h[rid]; saveStateSoon(); }
    fail(ex);
  });
  state.h[rid] = 'x';
  send(rid, { k: 'p', i: id, v: { id, at: rec.createdAt || Date.now() } });
  saveStateSoon();
}
async function downloadPhoto(id) {
  const a = adapter;
  const c = cfg;
  const rid = ridP(id);
  const done = () => { state.h[rid] = 'x'; state.need = (state.need || []).filter((x) => x !== id); saveStateSoon(); };
  if (await db.get('photos', id)) { done(); return; }
  const bytes = await a.hhPhotoGet(c.hid, rid);
  if (!bytes) { done(); return; }
  const raw = await C.open(c.key, bytes);
  const { full, thumb } = await Img.photoFromShared(new Blob([raw], { type: 'image/jpeg' }));
  if (!cfg || cfg.hid !== c.hid) return;
  done();
  await db.put('photos', { id, full, thumb, createdAt: Date.now() });
  refreshSoon();
}

// ---------- Herunterladen und einspielen

async function applyDocs(docs, a) {
  if (!cfg || !state || a !== adapter) return;
  const c = cfg;
  const myUid = a.myUid();
  const puts = new Map();
  const dels = new Map();
  const items = new Map();
  const whole = new Map();
  let maxT = state.last || 0;
  let changed = false;
  let membersChanged = false;
  for (const d of docs) {
    if (d.t) maxT = Math.max(maxT, d.t);
    if (d.by === myUid) continue;
    let p;
    try { p = await C.openJson(c.key, d.data); } catch { continue; }
    if (!cfg || cfg.hid !== c.hid) return;
    if (!p || typeof p !== 'object' || typeof p.k !== 'string') continue;
    const rid = d.id;
    if (p.k === 'm') {
      if (typeof p.i === 'string' && p.i && p.v && typeof p.v === 'object' && !Array.isArray(p.v)) {
        const name = typeof p.v.name === 'string' ? p.v.name.slice(0, 60) : '';
        if (cfg.members?.[p.i]?.name !== name) { cfg.members = { ...(cfg.members || {}), [p.i]: { name } }; membersChanged = true; }
      }
      continue;
    }
    if (p.k === 'p') {
      if (typeof p.i !== 'string' || !p.i) continue;
      if (p.v) { if (state.h[rid] !== 'x') queuePhotoDown(p.i); } else if (state.h[rid]) {
        delete state.h[rid];
        if (!dels.has('photos')) dels.set('photos', new Set());
        dels.get('photos').add(p.i);
        changed = true;
      }
      continue;
    }
    if (p.v !== null && (typeof p.v !== 'object' || Array.isArray(p.v))) continue;
    const val = p.v && p.k === 'd' && p.s === 'photo-focus' && p.v.map && typeof p.v.map === 'object'
      ? {
        ...p.v,
        map: Object.fromEntries(Object.entries(p.v.map).map(([k, f]) => {
          if (Array.isArray(f) && f.length >= 2 && Number.isFinite(Number(f[0])) && Number.isFinite(Number(f[1]))) {
            return [k, [Math.max(0, Math.min(100, Math.round(Number(f[0])))), Math.max(0, Math.min(100, Math.round(Number(f[1]))))]];
          }
          return [k, 0];
        })),
      }
      : p.v;
    const h = hashOf(val);
    if (val == null ? !(rid in state.h) : state.h[rid] === h) continue;
    if (val == null) delete state.h[rid]; else state.h[rid] = h;
    changed = true;
    if (p.k === 's' && STORES.includes(p.s) && p.i != null) {
      if (val) { if (!puts.has(p.s)) puts.set(p.s, new Map()); puts.get(p.s).set(p.i, val); dels.get(p.s)?.delete(p.i); } else {
        if (!dels.has(p.s)) dels.set(p.s, new Set());
        dels.get(p.s).add(p.i);
        puts.get(p.s)?.delete(p.i);
      }
    } else if (p.k === 'i' && ITEM_META.includes(p.s) && p.i != null) {
      if (!items.has(p.s)) items.set(p.s, new Map());
      items.get(p.s).set(p.i, val ?? null);
    } else if (p.k === 'd' && DOC_META.includes(p.s)) {
      whole.set(p.s, val ?? null);
    }
  }
  for (const [s, m] of puts) if (m.size) await db.putMany(s, [...m.values()]);
  for (const [s, ids] of dels) for (const id of ids) await db.del(s, id);
  for (const [m, list] of items) {
    const doc = (await db.get('meta', m)) || { id: m, items: [] };
    const arr = [...(doc.items || [])];
    for (const [id, v] of list) {
      const i = arr.findIndex((x) => x && x.id === id);
      if (v == null) { if (i >= 0) arr.splice(i, 1); } else if (i >= 0) arr[i] = v; else arr.push(v);
    }
    await db.put('meta', { ...doc, id: m, items: arr });
  }
  for (const [m, v] of whole) { if (v) await db.put('meta', { ...v, id: m }); else await db.del('meta', m); }
  if (membersChanged) await db.put('meta', cfg);
  state.last = maxT;
  lastSync = Date.now();
  saveStateSoon();
  emit();
  if (changed || membersChanged) refreshSoon();
}

// Ansicht auffrischen, aber nicht mitten im Tippen oder bei offenem Fenster
function refreshSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const busy = document.querySelector('dialog[open]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (busy) { refreshSoon(); return; }
    render();
  }, 800);
}
