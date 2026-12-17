// Server-Baustein für Firebase: Firestore als Ablage mit Live-Aktualisierung, anonyme Anmeldung statt Konto.
// Alles, was hochgeht, ist vorher auf dem iPhone verschlüsselt (crypto.js). Firebase sieht nur Zeichensalat,
// dazu die zufälligen Kennungen und wer mit wem verbunden ist.
//
// Ablage in Firestore:
//   users/{uid}                 { pub, friends: [uid], data: verschlüsselter Stand oder null, updatedAt }
//   users/{uid}/photos/{ref}    { data: verschlüsseltes Foto }
//   users/{uid}/inbox/{from}    Nachrichten an uid: hello (Einladung angenommen), welcome, move (neues iPhone), bye
//   users/{uid}/reactions/{id}  { from, data: verschlüsselt { itemId, emoji }, at }
//   invites/{hash}              { owner, data: mit dem Code verschlüsselt, expires }
// Wer was lesen darf, regeln die Sicherheitsregeln in firestore.rules.
import { db } from './db.js';
import * as C from './crypto.js';
import * as Share from './share.js';

const INVITE_DAYS = 7;
const PHOTO_SIDE = 900;
const UPLOADS_ID = 'social-uploads';
const PHOTO_CACHE = 'pflanzpate-freunde-fotos';

// App, Anmeldung und Datenbank gibt es nur einmal pro Seite, auch wenn neu verbunden wird
let base = null;
function setup(F, config) {
  if (base) return base;
  const app = F.initializeApp(config, 'pflanzpate');
  const auth = F.initializeAuth(app, { persistence: [F.indexedDBLocalPersistence, F.browserLocalPersistence] });
  let fs;
  try {
    fs = F.initializeFirestore(app, { localCache: F.persistentLocalCache() });
  } catch {
    fs = F.initializeFirestore(app, { localCache: F.memoryLocalCache() });
  }
  const emu = (() => { try { return localStorage.getItem('pflanzen.fbEmu'); } catch { return null; } })();
  if (emu) {
    // Nur für Tests: lokaler Firebase-Emulator (Firestore auf port, Anmeldung auf port + 1)
    const [host, port] = emu.split(':');
    F.connectAuthEmulator(auth, `http://${host}:${Number(port) + 1}`, { disableWarnings: true });
    F.connectFirestoreEmulator(fs, host, Number(port));
  }
  base = { app, auth, fs };
  return base;
}

export async function createFirebaseAdapter(config) {
  const F = await import('./vendor/firebase.mjs');
  let auth; let fs;
  let uid = null;
  let ident = null;
  let notify = () => {};
  let onPhoto = () => {};
  let connected = false;
  // Wo das Verbinden gerade steht (für die Anzeige, wenn es hängt) und welcher Versuch gilt (2.19.1)
  let step = 'start';
  let connectGen = 0;
  const friends = new Map(); // id → Freund (mit uid, key, pub, name, status)
  const snaps = new Map(); // id → entschlüsselter Stand (der für dich bestimmte, sonst der alte gemeinsame)
  const mainSnaps = new Map(); // id → Stand aus dem Hauptdokument (ältere App-Versionen) oder leer
  const forSnaps = new Map(); // id → Stand, den der Freund nur für dich abgelegt hat (ab 2.9.9)
  const lastFor = new Map(); // uid des Freundes → Fingerabdruck des zuletzt für ihn abgelegten Stands
  const photoKeys = new Map();
  let sharedCleared = false;
  const reactionsBy = new Map(); // owner ('me' oder Freundes-id) → Map(docId → Reaktion)
  const listeners = new Map(); // id → [unsubscribe]
  const ownUnsubs = [];
  const retryTimers = new Map();
  const handled = new Set();

  const Bytes = (u8) => F.Bytes.fromUint8Array(u8);
  const bytesOf = (b) => (b && typeof b.toUint8Array === 'function' ? b.toUint8Array() : new Uint8Array(b || []));
  const meRef = () => F.doc(fs, 'users', uid);
  const changed = (info) => notify(info);
  const byUid = (u) => [...friends.values()].find((f) => f.uid === u) || null;
  // Gehört dieser Eintrag noch dazu? Rückrufe, die erst nach dem Entfernen eintreffen, dürfen nichts mehr speichern
  const current = (rec) => friends.get(rec.id) === rec;
  const keep = (rec) => (current(rec) ? Share.saveFriend(rec) : Promise.resolve());

  async function waitForUser() {
    if (auth.currentUser) return auth.currentUser;
    const existing = await new Promise((resolve) => {
      const stop = F.onAuthStateChanged(auth, (u) => { stop(); resolve(u); });
    });
    if (existing) return existing;
    return (await F.signInAnonymously(auth)).user;
  }

  // ---------- Posteingang: Annahmen, Umzüge, Abschiede

  async function sendTo(friend, type, payload) {
    await F.setDoc(F.doc(fs, 'users', friend.uid, 'inbox', uid), {
      from: uid, pub: ident.pub, type, data: Bytes(await C.sealFor(ident.priv, friend.pub, payload)), at: F.serverTimestamp(),
    });
  }

  async function handleInbox(d) {
    const m = d.data();
    let info = null;
    try {
      const p = await C.openFrom(ident.priv, m.pub, bytesOf(m.data));
      if (m.type === 'hello') {
        // Nur wer eine Einladung hatte, kennt den Prüfwert
        if (p.proof !== await C.inviteProof(ident.key)) throw new Error('ohne Einladung');
        const known = friends.get(p.id) || [...friends.values()].find((f) => f.pub === m.pub);
        const rec = { ...(known || {}), id: p.id, uid: m.from, key: p.key, pub: m.pub, name: p.name || known?.name || '', since: known?.since || Date.now(), status: 'ok' };
        delete rec.lost;
        friends.set(rec.id, rec);
        await Share.saveFriend(rec);
        await F.updateDoc(meRef(), { friends: F.arrayUnion(m.from) });
        await sendTo(rec, 'welcome', { id: ident.id });
        listenFriend(rec);
        if (!known || known.status !== 'ok') info = { joined: rec.name || 'Jemand' };
      } else if (m.type === 'welcome' || m.type === 'move') {
        const rec = [...friends.values()].find((f) => f.pub === m.pub && f.id === p.id);
        if (rec) {
          const old = rec.uid;
          rec.uid = m.from;
          if (rec.status === 'pending') { rec.status = 'ok'; delete rec.lost; }
          await keep(rec);
          if (old !== m.from) await F.updateDoc(meRef(), { friends: F.arrayUnion(m.from) }).then(() => F.updateDoc(meRef(), { friends: F.arrayRemove(old) }));
          // Nach einem Umzug Bescheid geben, dass die neue Kennung freigeschaltet ist
          if (m.type === 'move') await sendTo(rec, 'welcome', { id: ident.id });
          listenFriend(rec);
        }
      } else if (m.type === 'bye') {
        const rec = [...friends.values()].find((f) => f.pub === m.pub && (f.id === p.id || f.uid === m.from));
        if (rec) await dropLocal(rec, true);
      }
    } catch (ex) {
      console.warn('Nachricht verworfen', ex);
    }
    await F.deleteDoc(d.ref).catch(() => {});
    if (info) changed(info); else changed();
  }

  // ---------- Freunde live verfolgen

  function stopFriend(id) {
    (listeners.get(id) || []).forEach((u) => u());
    listeners.delete(id);
    clearTimeout(retryTimers.get(id));
    retryTimers.delete(id);
  }

  function emptySnap(rec) {
    return {
      v: 1, id: rec.id, updatedAt: 0, sharing: false,
      profile: { name: rec.name || '', bio: '', title: '', level: 1, xp: 0, frame: 'schlicht', avatar: null, plantCount: 0, speciesCount: 0, since: '' },
      plants: [], activity: [],
    };
  }

  function listenFriend(rec) {
    stopFriend(rec.id);
    const subs = [];
    listeners.set(rec.id, subs);
    // Nach stopFriend oder dem Entfernen laufen noch angefangene Rückrufe weiter: die tun dann nichts mehr
    const live = () => listeners.get(rec.id) === subs && current(rec);
    subs.push(F.onSnapshot(F.doc(fs, 'users', rec.uid), async (snap) => {
      if (!live()) return;
      try {
        if (!snap.exists()) { mainSnaps.set(rec.id, emptySnap(rec)); await refresh(rec); return; }
        const d = snap.data();
        const s = d.data ? await C.openJson(rec.key, bytesOf(d.data)) : emptySnap(rec);
        if (!live()) return;
        mainSnaps.set(rec.id, s);
        if (rec.status !== 'ok') { rec.status = 'ok'; delete rec.lost; await keep(rec); }
        await refresh(rec);
      } catch (ex) { console.warn('Stand eines Freundes nicht lesbar', ex); }
    }, (err) => {
      if (!live()) return;
      // Noch nicht freigeschaltet: Einladung frisch angenommen, oder einer von beiden ist gerade auf ein neues iPhone umgezogen.
      // Nicht löschen (das geschieht nur auf ein ausdrückliches „bye“), sondern später erneut versuchen.
      if (err?.code !== 'permission-denied') {
        retryTimers.set(rec.id, setTimeout(() => { if (connected && current(rec)) listenFriend(rec); }, 60000));
        return;
      }
      snaps.delete(rec.id);
      if (rec.status === 'ok') { rec.status = 'pending'; rec.lost = true; keep(rec); changed(); }
      retryTimers.set(rec.id, setTimeout(() => { if (connected && current(rec)) listenFriend(rec); }, 30000));
    }));
    // Der Stand, den dieser Freund nur für dich ablegt (Teilen pro Freund)
    subs.push(F.onSnapshot(F.doc(fs, 'users', rec.uid, 'for', uid), async (snap) => {
      if (!live()) return;
      try {
        const s = snap.exists() && snap.data().data ? await C.openFrom(ident.priv, rec.pub, bytesOf(snap.data().data)) : null;
        if (!live()) return;
        if (s) forSnaps.set(rec.id, s); else forSnaps.delete(rec.id);
        await refresh(rec);
      } catch (ex) { console.warn('Stand eines Freundes nicht lesbar', ex); }
    }, () => {}));
    subs.push(F.onSnapshot(F.collection(fs, 'users', rec.uid, 'reactions'), (snap) => {
      if (live()) readReactions(rec.id, rec.key, snap.docs, live);
    }, () => {}));
  }

  // Neuerer Stand nur für dich vor dem alten gemeinsamen
  async function refresh(rec) {
    if (!current(rec)) return;
    const base = forSnaps.get(rec.id) || mainSnaps.get(rec.id);
    if (!base) return;
    const s = { ...base, id: rec.id };
    if (s.profile && !s.profile.name) s.profile = { ...s.profile, name: rec.name || '' };
    snaps.set(rec.id, s);
    if (s.profile?.name && s.profile.name !== rec.name) { rec.name = s.profile.name; await keep(rec); }
    changed();
  }

  // Schlüssel je Foto: aus deinem Geheimnis abgeleitet, also immer gleich, aber für Freunde nicht berechenbar
  async function photoKey(ref) {
    if (!photoKeys.has(ref)) photoKeys.set(ref, await C.deriveKey(ident.secret, `pflanzpate-foto:${ref}`));
    return photoKeys.get(ref);
  }

  async function readReactions(owner, key, docs, live = () => true) {
    const map = new Map();
    for (const d of docs) {
      try {
        const r = d.data();
        const p = await C.openJson(key, bytesOf(r.data));
        const from = r.from === uid ? 'me' : (byUid(r.from)?.id || `x:${r.from}`);
        const ts = r.at && typeof r.at.toMillis === 'function' ? r.at.toMillis() : Date.now();
        map.set(d.id, { owner, itemId: p.itemId, from, emoji: p.emoji, ts });
      } catch { /* nicht lesbar: weglassen */ }
    }
    if (!live()) return;
    reactionsBy.set(owner, map);
    changed();
  }

  // Auf dem iPhone sofort, auf dem Server im Hintergrund: ohne Netz bliebe das Entfernen sonst hängen.
  // Firestore schickt die Änderungen nach, sobald wieder Netz da ist.
  async function dropLocal(rec, remote) {
    stopFriend(rec.id);
    friends.delete(rec.id);
    snaps.delete(rec.id);
    mainSnaps.delete(rec.id);
    forSnaps.delete(rec.id);
    reactionsBy.delete(rec.id);
    await Share.dropFriend(rec.id);
    if (remote && uid && rec.uid) {
      lastFor.delete(rec.uid);
      // Nur austragen, wenn kein anderer Freund dieselbe Kennung hat
      if (!byUid(rec.uid)) F.updateDoc(meRef(), { friends: F.arrayRemove(rec.uid) }).catch(() => {});
      F.deleteDoc(F.doc(fs, 'users', uid, 'for', rec.uid)).catch(() => {});
    }
  }

  // ---------- Fotos

  const urlCache = new Map();
  const loading = new Map();
  async function shrink(blob) {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, PHOTO_SIDE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && blob.size < 260000) { bmp.close?.(); return new Uint8Array(await blob.arrayBuffer()); }
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    let out;
    if (typeof OffscreenCanvas === 'function') {
      const c = new OffscreenCanvas(w, h);
      c.getContext('2d').drawImage(bmp, 0, 0, w, h);
      out = await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    } else {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(bmp, 0, 0, w, h);
      out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
    }
    bmp.close?.();
    return new Uint8Array(await out.arrayBuffer());
  }

  async function loadPhoto(rec, ref) {
    const key = `${rec.uid}/${ref}`;
    const cacheUrl = `/__freunde/${encodeURIComponent(rec.uid)}/${encodeURIComponent(ref)}`;
    let blob = null;
    try {
      const cache = 'caches' in window ? await caches.open(PHOTO_CACHE) : null;
      const hit = cache ? await cache.match(cacheUrl) : null;
      if (hit) blob = await hit.blob();
      if (!blob) {
        const d = await F.getDoc(F.doc(fs, 'users', rec.uid, 'photos', ref));
        if (!d.exists()) return null;
        const raw = bytesOf(d.data().data);
        const k = forSnaps.get(rec.id)?.photoKeys?.[ref];
        let bytes = null;
        if (k) bytes = await C.open(k, raw).catch(() => null);
        if (!bytes) bytes = await C.open(rec.key, raw); // ältere App-Version des Freundes
        blob = new Blob([bytes], { type: 'image/jpeg' });
        if (cache) await cache.put(cacheUrl, new Response(blob, { headers: { 'Content-Type': 'image/jpeg' } }));
      }
    } catch { return null; }
    const url = URL.createObjectURL(blob);
    urlCache.set(key, url);
    onPhoto(rec.id, ref, url);
    return url;
  }

  // Eigene Fotos hochladen, nicht mehr geteilte entfernen. Läuft nacheinander im Hintergrund.
  let uploading = Promise.resolve();
  function syncPhotos(refs, getPhoto) {
    uploading = uploading.then(async () => {
      const rec = (await db.get('meta', UPLOADS_ID)) || {};
      // v 2: jedes Foto mit eigenem Schlüssel; ältere Uploads (gemeinsamer Schlüssel) werden einmal ersetzt
      const done = new Set(rec.uid === uid && rec.v === 2 ? rec.refs || [] : []);
      const stale = rec.uid === uid && rec.v !== 2 ? new Set(rec.refs || []) : new Set();
      const want = new Set(refs);
      for (const ref of want) {
        if (done.has(ref) || !connected) continue;
        const blob = await getPhoto(ref, 'full');
        if (!blob) continue;
        const bytes = await shrink(blob);
        await F.setDoc(F.doc(fs, 'users', uid, 'photos', ref), { data: Bytes(await C.seal(await photoKey(ref), bytes)) });
        done.add(ref);
        stale.delete(ref);
        await db.put('meta', { id: UPLOADS_ID, uid, v: 2, refs: [...done, ...stale] });
      }
      for (const ref of [...done, ...stale]) {
        if (want.has(ref) && done.has(ref)) continue;
        await F.deleteDoc(F.doc(fs, 'users', uid, 'photos', ref)).catch(() => {});
        done.delete(ref);
        stale.delete(ref);
      }
      await db.put('meta', { id: UPLOADS_ID, uid, v: 2, refs: [...done] });
    }).catch((ex) => console.warn('Fotos hochladen', ex));
    return uploading;
  }

  // Einladung lesen und mit dem Code entschlüsseln
  async function readInvite(code) {
    let snap;
    try {
      snap = await F.getDoc(F.doc(fs, 'invites', await C.inviteId(code)));
    } catch (ex) {
      if (ex?.code === 'permission-denied') throw new Error('Die Einladung ist abgelaufen. Bitte um eine neue.');
      throw new Error('Keine Verbindung. Versuch es gleich noch einmal.');
    }
    if (!snap.exists()) throw new Error('Diesen Code gibt es nicht. Prüf die Schreibweise.');
    const d = snap.data();
    if (d.expires?.toMillis && d.expires.toMillis() < Date.now()) throw new Error('Die Einladung ist abgelaufen. Bitte um eine neue.');
    return C.openJson(await C.codeKey(code), bytesOf(d.data));
  }

  // ---------- Der Adapter

  return {
    id: 'firebase',
    label: 'Firebase, verschlüsselt',

    step: () => step,

    async connect({ onUpdate, onPhoto: photoCb }) {
      const gen = ++connectGen;
      const stale = () => gen !== connectGen;
      notify = onUpdate || (() => {});
      onPhoto = photoCb || (() => {});
      step = 'auth';
      ({ auth, fs } = setup(F, config));
      const user = await waitForUser();
      if (stale()) return;
      uid = user.uid;
      step = 'identity';
      ident = await Share.identity();
      const movedFrom = ident.uid && ident.uid !== uid ? ident.uid : null;
      if (ident.uid !== uid) { ident = { ...ident, uid }; await Share.saveSocial({ identity: ident }); }
      for (const f of await Share.getFriends()) friends.set(f.id, f);
      if (stale()) return;
      // Eigenes Dokument im Hintergrund schreiben. Nicht auf die Bestätigung des Servers warten:
      // Antwortet er nicht (Netz, Tageskontingent), hing sonst „Verbinde …“ für immer (2.19.1).
      // Die Änderung liegt im Speicher auf dem iPhone und geht raus, sobald der Server wieder antwortet.
      step = 'online';
      F.setDoc(meRef(), { pub: ident.pub, friends: [...friends.values()].map((f) => f.uid) }, { merge: true })
        .catch((err) => console.warn('Eigenes Dokument', err));
      connected = true;
      // Neues iPhone mit eingespielter Sicherung: Freunden die neue Kennung mitteilen
      if (movedFrom) {
        for (const f of friends.values()) {
          f.status = 'pending';
          f.lost = true;
          await keep(f);
          sendTo(f, 'move', { id: ident.id, oldUid: movedFrom }).catch(() => {});
        }
      }
      ownUnsubs.push(F.onSnapshot(F.collection(fs, 'users', uid, 'inbox'), (snap) => {
        snap.docChanges().filter((c) => c.type === 'added' && !handled.has(c.doc.id + c.doc.data().type)).forEach((c) => {
          handled.add(c.doc.id + c.doc.data().type);
          handleInbox(c.doc).finally(() => handled.delete(c.doc.id + c.doc.data().type));
        });
      }, (err) => console.warn('Posteingang', err)));
      ownUnsubs.push(F.onSnapshot(F.collection(fs, 'users', uid, 'reactions'), (snap) => readReactions('me', ident.key, snap.docs), () => {}));
      for (const f of friends.values()) listenFriend(f);
    },

    disconnect() {
      connectGen += 1;
      connected = false;
      ownUnsubs.splice(0).forEach((u) => u());
      [...listeners.keys()].forEach(stopFriend);
    },

    async publish(snapshot, { photo } = {}) {
      if (!connected) return;
      if (!snapshot) {
        await F.setDoc(meRef(), { data: null, updatedAt: F.serverTimestamp() }, { merge: true });
        if (photo) await syncPhotos([], photo);
        return;
      }
      const { photoRefs = [], ...rest } = snapshot;
      await F.setDoc(meRef(), { data: Bytes(await C.sealJson(ident.key, rest)), updatedAt: F.serverTimestamp() }, { merge: true });
      if (photo) syncPhotos(photoRefs, photo);
    },

    // Teilen pro Freund: für jeden Freund ein eigener, nur für ihn lesbarer Stand (ECDH).
    // Er enthält die Schlüssel genau der Fotos, die dieser Freund sehen darf.
    async publishFor(list, { photo } = {}) {
      if (!connected) return;
      if (!sharedCleared) {
        // Den alten gemeinsamen Stand abschalten, sonst sähen alle Freunde mehr als für sie eingestellt
        await F.setDoc(meRef(), { data: null, updatedAt: F.serverTimestamp() }, { merge: true });
        sharedCleared = true;
      }
      const refs = new Set();
      for (const { friend, snap } of list) {
        const { photoRefs = [], ...rest } = snap;
        photoRefs.forEach((r) => refs.add(r));
        rest.photoKeys = {};
        for (const r of photoRefs) rest.photoKeys[r] = await photoKey(r);
        const print = JSON.stringify([friend.pub, { ...rest, updatedAt: 0 }]);
        if (lastFor.get(friend.uid) === print) continue;
        await F.setDoc(F.doc(fs, 'users', uid, 'for', friend.uid), { data: Bytes(await C.sealFor(ident.priv, friend.pub, rest)), at: F.serverTimestamp() });
        lastFor.set(friend.uid, print);
      }
      for (const u of [...lastFor.keys()]) {
        if (list.some((x) => x.friend.uid === u)) continue;
        await F.deleteDoc(F.doc(fs, 'users', uid, 'for', u)).catch(() => {});
        lastFor.delete(u);
      }
      if (photo) syncPhotos([...refs], photo);
    },

    async friends() {
      return [...friends.values()].filter((f) => f.status === 'ok' && snaps.has(f.id)).map((f) => snaps.get(f.id));
    },

    pending() {
      return [...friends.values()].filter((f) => f.status !== 'ok').map((f) => ({ id: f.id, name: f.name || '', since: f.since, lost: !!f.lost }));
    },

    async reactions() {
      return [...reactionsBy.values()].flatMap((m) => [...m.values()]);
    },

    async react(owner, itemId, emoji) {
      const rec = friends.get(owner);
      if (!rec) return;
      const ref = F.doc(fs, 'users', rec.uid, 'reactions', `${uid}_${await C.sha256hex(itemId, 20)}`);
      if (emoji) await F.setDoc(ref, { from: uid, data: Bytes(await C.sealJson(rec.key, { itemId, emoji })), at: F.serverTimestamp() });
      else await F.deleteDoc(ref);
    },

    async createInvite() {
      const code = C.newInviteCode();
      const payload = { uid, pub: ident.pub, key: ident.key, id: ident.id, name: await Share.profileName() };
      await F.setDoc(F.doc(fs, 'invites', await C.inviteId(code)), {
        owner: uid, data: Bytes(await C.sealJson(await C.codeKey(code), payload)), expires: F.Timestamp.fromMillis(Date.now() + INVITE_DAYS * 86400000),
      });
      return { code, days: INVITE_DAYS, name: payload.name };
    },

    // Vor dem Annehmen: von wem ist die Einladung? Freund oder gemeinsamer Haushalt (ab 2.20.0)
    async peekInvite(code) {
      const p = await readInvite(code);
      if (p.kind === 'household') return { kind: 'household', name: p.name || '', own: p.uid === uid || p.id === ident.id, hid: p.hid };
      return { kind: 'friend', name: p.name || '', own: p.uid === uid || p.id === ident.id, already: friends.get(p.id)?.status === 'ok', friendId: p.id };
    },

    // ---------- Gemeinsamer Haushalt (ab 2.20.0)
    // households/{hid}: Besitzer und Geheimnis; members/{uid}: wer das Geheimnis kennt, ist Mitglied;
    // recs/{rid}: je Datensatz ein verschlüsseltes Dokument; photos/{id}: verkleinerte Fotos, verschlüsselt.
    myUid: () => uid,
    async readInvitePayload(code) { return readInvite(code); },
    async createHouseholdInvite(payload) {
      const code = C.newInviteCode();
      const full = { ...payload, kind: 'household', uid, id: ident.id, name: await Share.profileName() };
      await F.setDoc(F.doc(fs, 'invites', await C.inviteId(code)), {
        owner: uid, data: Bytes(await C.sealJson(await C.codeKey(code), full)), expires: F.Timestamp.fromMillis(Date.now() + INVITE_DAYS * 86400000),
      });
      return { code, days: INVITE_DAYS, name: full.name };
    },
    async hhCreate(hid, secret) {
      await F.setDoc(F.doc(fs, 'households', hid), { owner: uid, secret, at: F.serverTimestamp() });
      await F.setDoc(F.doc(fs, 'households', hid, 'members', uid), { proof: secret, at: F.serverTimestamp() });
    },
    async hhIsMember(hid) {
      return (await F.getDoc(F.doc(fs, 'households', hid, 'members', uid))).exists();
    },
    async hhJoin(hid, secret) {
      await F.setDoc(F.doc(fs, 'households', hid, 'members', uid), { proof: secret, at: F.serverTimestamp() });
    },
    async hhRotateSecret(hid, secret) {
      await F.updateDoc(F.doc(fs, 'households', hid), { secret, at: F.serverTimestamp() });
      await F.setDoc(F.doc(fs, 'households', hid, 'members', uid), { proof: secret, at: F.serverTimestamp() });
    },
    async hhLeave(hid) {
      await F.deleteDoc(F.doc(fs, 'households', hid, 'members', uid));
    },
    hhWrite(hid, docId, bytes) {
      return F.setDoc(F.doc(fs, 'households', hid, 'recs', docId), { t: F.serverTimestamp(), by: uid, data: Bytes(bytes) });
    },
    // Nur, was seit „since“ (ms) angekommen ist; die Liste kommt in Teilen, wie Firestore sie liefert
    hhListen(hid, since, onDocs, onError) {
      const q = F.query(F.collection(fs, 'households', hid, 'recs'), F.where('t', '>', F.Timestamp.fromMillis(Math.max(0, since))));
      return F.onSnapshot(q, (snap) => {
        const out = [];
        for (const c of snap.docChanges()) {
          if (c.type === 'removed') continue;
          const d = c.doc.data();
          out.push({ id: c.doc.id, by: d.by, t: d.t && typeof d.t.toMillis === 'function' ? d.t.toMillis() : null, data: bytesOf(d.data) });
        }
        if (out.length) onDocs(out);
      }, (err) => { if (onError) onError(err); });
    },
    hhPhotoPut(hid, pid, bytes) {
      return F.setDoc(F.doc(fs, 'households', hid, 'photos', pid), { by: uid, data: Bytes(bytes) });
    },
    async hhPhotoGet(hid, pid) {
      const d = await F.getDoc(F.doc(fs, 'households', hid, 'photos', pid));
      return d.exists() ? bytesOf(d.data().data) : null;
    },
    hhPhotoDel(hid, pid) {
      return F.deleteDoc(F.doc(fs, 'households', hid, 'photos', pid));
    },

    async acceptInvite(code) {
      const p = await readInvite(code);
      if (p.kind === 'household') throw new Error('Das ist eine Einladung in einen gemeinsamen Haushalt.');
      if (p.uid === uid || p.id === ident.id) throw new Error('Das ist deine eigene Einladung. Schick sie an einen Freund.');
      const known = friends.get(p.id);
      if (known && known.status === 'ok') return { friendId: p.id, name: known.name || p.name, already: true };
      const rec = { id: p.id, uid: p.uid, key: p.key, pub: p.pub, name: p.name || '', since: Date.now(), status: 'pending' };
      friends.set(rec.id, rec);
      await Share.saveFriend(rec);
      await F.updateDoc(meRef(), { friends: F.arrayUnion(p.uid) });
      await sendTo(rec, 'hello', { id: ident.id, key: ident.key, name: await Share.profileName(), proof: await C.inviteProof(p.key) });
      listenFriend(rec);
      changed();
      return { friendId: rec.id, name: rec.name };
    },

    async removeFriend(id) {
      const rec = friends.get(id);
      if (!rec) { await Share.dropFriend(id); changed(); return; }
      await dropLocal(rec, true);
      // Dem anderen Bescheid geben, damit du auch bei ihm verschwindest. Im Hintergrund, damit nichts hängt.
      if (rec.uid && rec.pub) sendTo(rec, 'bye', { id: ident.id }).catch((ex) => console.warn('Abschied nicht zugestellt', ex));
      changed();
    },

    // Alles von dir auf dem Server löschen und alle Verbindungen beenden
    async deleteAll() {
      if (!connected) return;
      for (const f of [...friends.values()]) {
        await sendTo(f, 'bye', { id: ident.id }).catch(() => {});
        await dropLocal(f, false);
      }
      await Share.clearFriends();
      lastFor.clear();
      for (const sub of ['photos', 'reactions', 'inbox', 'for']) {
        const all = await F.getDocs(F.collection(fs, 'users', uid, sub)).catch(() => null);
        for (const d of all?.docs || []) await F.deleteDoc(d.ref).catch(() => {});
      }
      const inv = await F.getDocs(F.query(F.collection(fs, 'invites'), F.where('owner', '==', uid))).catch(() => null);
      for (const d of inv?.docs || []) await F.deleteDoc(d.ref).catch(() => {});
      await F.deleteDoc(meRef()).catch(() => {});
      await db.del('meta', UPLOADS_ID);
      // Für neue Verbindungen ein frisches Dokument
      await F.setDoc(meRef(), { pub: ident.pub, friends: [] });
      changed();
    },

    // Liegt das Foto schon auf dem iPhone? Dann gleich die Adresse, ohne erst die Figur zu zeigen
    async photoLocal(owner, ref) {
      const rec = friends.get(owner);
      if (!rec || !ref) return null;
      const key = `${rec.uid}/${ref}`;
      if (urlCache.has(key)) return urlCache.get(key);
      try {
        const cache = 'caches' in window ? await caches.open(PHOTO_CACHE) : null;
        const hit = cache ? await cache.match(`/__freunde/${encodeURIComponent(rec.uid)}/${encodeURIComponent(ref)}`) : null;
        if (!hit) return null;
        const blob = await hit.blob();
        if (!urlCache.has(key)) urlCache.set(key, URL.createObjectURL(blob));
        return urlCache.get(key);
      } catch { return null; }
    },

    photoUrl(owner, ref) {
      const rec = friends.get(owner);
      if (!rec || !ref) return null;
      const key = `${rec.uid}/${ref}`;
      if (urlCache.has(key)) return urlCache.get(key);
      if (!loading.has(key)) loading.set(key, loadPhoto(rec, ref).finally(() => loading.delete(key)));
      return null;
    },
  };
}
