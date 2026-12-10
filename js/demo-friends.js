// Vorschau-Modus: ausgedachte Freunde, solange kein Server eingerichtet ist.
// Spielt dieselbe Rolle wie ein echter Server (siehe social.js) und liefert Daten im selben Format.
// Was die Freunde tun, ergibt sich aus festen Zufallszahlen: Gießen, Fotos und Stufen laufen mit der Uhr weiter,
// solange die App offen ist, kommen ab und zu spontane Aktivitäten dazu.
import { db } from './db.js';
import * as Progress from './progress.js';
import * as G from './game.js';

const CACHE_ID = 'social-cache';
const DAY = 86400000;
const EPOCH = new Date(2026, 0, 1).getTime();
export const EMOJIS = ['💚', '🌱', '😍', '💧', '👏'];

const SPECIES = {
  monstera: { name: 'Fensterblatt', sci: 'Monstera deliciosa', tox: 'Giftig für Katzen, Hunde und Kinder: Oxalatkristalle reizen Mund und Magen.', toxShort: 'Giftig für Tiere und Kinder' },
  calathea: { name: 'Korbmarante', sci: 'Calathea orbifolia', tox: 'Ungiftig für Menschen und Haustiere.', toxShort: 'Ungiftig' },
  pilea: { name: 'Ufopflanze', sci: 'Pilea peperomioides', tox: 'Ungiftig für Menschen und Haustiere.', toxShort: 'Ungiftig' },
  pothos: { name: 'Efeutute', sci: 'Epipremnum aureum', tox: 'Giftig für Katzen, Hunde und Kinder.', toxShort: 'Giftig' },
  maranta: { name: 'Pfeilwurz', sci: 'Maranta leuconeura', tox: 'Ungiftig für Menschen und Haustiere.', toxShort: 'Ungiftig' },
  strelitzia: { name: 'Baumstrelitzie', sci: 'Strelitzia nicolai', tox: 'Leicht giftig für Katzen und Hunde.', toxShort: 'Leicht giftig für Tiere' },
  ficus: { name: 'Geigenfeige', sci: 'Ficus lyrata', tox: 'Der Milchsaft reizt die Haut, giftig für Katzen und Hunde.', toxShort: 'Giftig für Tiere' },
  zz: { name: 'Glücksfeder', sci: 'Zamioculcas zamiifolia', tox: 'Giftig für Katzen, Hunde und Kinder.', toxShort: 'Giftig' },
  chloro: { name: 'Grünlilie', sci: 'Chlorophytum comosum', tox: 'Ungiftig für Menschen und Haustiere.', toxShort: 'Ungiftig' },
  echeveria: { name: 'Echeverie', sci: 'Echeveria elegans', tox: 'Ungiftig für Menschen und Haustiere.', toxShort: 'Ungiftig' },
  opuntia: { name: 'Feigenkaktus', sci: 'Opuntia microdasys', tox: 'Ungiftig, aber mit feinen Stacheln.', toxShort: 'Ungiftig, Stacheln' },
  aloe: { name: 'Echte Aloe', sci: 'Aloe vera', tox: 'Giftig für Katzen und Hunde.', toxShort: 'Giftig für Tiere' },
  haworthia: { name: 'Zebra-Haworthie', sci: 'Haworthiopsis attenuata', tox: 'Ungiftig für Menschen und Haustiere.', toxShort: 'Ungiftig' },
  sanse: { name: 'Bogenhanf', sci: 'Dracaena trifasciata', tox: 'Leicht giftig für Katzen und Hunde.', toxShort: 'Leicht giftig für Tiere' },
  hoya: { name: 'Wachsblume', sci: 'Hoya carnosa', tox: 'Ungiftig für Menschen und Haustiere.', toxShort: 'Ungiftig' },
  alocasia: { name: 'Pfeilblatt', sci: 'Alocasia zebrina', tox: 'Giftig für Katzen, Hunde und Kinder.', toxShort: 'Giftig' },
  peperomia: { name: 'Zwergpfeffer', sci: 'Peperomia obtusifolia', tox: 'Ungiftig für Menschen und Haustiere.', toxShort: 'Ungiftig' },
  philo: { name: 'Kletter-Philodendron', sci: 'Philodendron hederaceum', tox: 'Giftig für Katzen, Hunde und Kinder.', toxShort: 'Giftig' },
  palme: { name: 'Goldfruchtpalme', sci: 'Dypsis lutescens', tox: 'Ungiftig für Menschen und Haustiere.', toxShort: 'Ungiftig' },
};

// Pflanzen: [Schlüssel, Name, Art, Gießabstand in Tagen, Alter in Tagen beim Start der Vorschau, Raum, Extras]
const FRIENDS = [
  {
    id: 'demo-lena', name: 'Lena', bio: 'Altbau mit Nordfenstern und trotzdem ein kleiner Dschungel', frame: 'ranke', tone: 1,
    xp: 2650, rate: 9, share: { status: true, rooms: true, care: true }, hours: [7, 22],
    plants: [
      ['monty', 'Monty', 'monstera', 7, 420, 'Wohnzimmer'],
      ['ola', 'Ola', 'calathea', 5, 260, 'Schlafzimmer', { mood: 'mittel' }],
      ['pip', 'Pip', 'pilea', 7, 190, 'Küche'],
      ['ranke', 'Rankelinde', 'pothos', 8, 520, 'Wohnzimmer'],
      ['maja', 'Maja', 'maranta', 5, 11, 'Schlafzimmer'],
      ['herz', 'Herzchen', 'hoya', 12, 300, 'Bad'],
    ],
  },
  {
    id: 'demo-tom', name: 'Tom', bio: 'Kakteen, weil ich das Gießen vergesse', frame: 'schlicht', tone: 2,
    xp: 382, rate: 4, share: { status: false, rooms: false, care: true }, hours: [9, 23],
    plants: [
      ['stachel', 'Stachelfreund', 'opuntia', 21, 200],
      ['rosette', 'Rosette', 'echeveria', 14, 150],
      ['aloe', 'Aloe Erste Hilfe', 'aloe', 18, 330],
      ['zebra', 'Zebra', 'haworthia', 16, 90],
    ],
  },
  {
    id: 'demo-mira', name: 'Mira', bio: 'Jede Fensterbank ist belegt, der Balkon ist als Nächstes dran', frame: 'dschungel', tone: 3,
    xp: 4480, rate: 14, share: { status: true, rooms: true, care: true }, hours: [6, 21],
    sowings: [['basil', 'Basilikum', 3]],
    plants: [
      ['strelli', 'Strelli', 'strelitzia', 8, 700, 'Wohnzimmer'],
      ['fiona', 'Fiona', 'ficus', 9, 540, 'Wohnzimmer'],
      ['zamio', 'Zamio', 'zz', 20, 800, 'Flur'],
      ['gruenli', 'Grünli', 'chloro', 6, 380, 'Küche'],
      ['zebrina', 'Zebrina', 'alocasia', 6, 140, 'Bad'],
      ['pepe', 'Pepe', 'peperomia', 10, 260, 'Arbeitszimmer'],
      ['philo', 'Philo', 'philo', 7, 610, 'Schlafzimmer'],
      ['palmi', 'Palmi', 'palme', 6, 450, 'Wohnzimmer'],
      ['coco', 'Coco', 'calathea', 5, 75, 'Schlafzimmer'],
    ],
  },
  {
    id: 'demo-jonas', name: 'Jonas', bio: 'Fängt gerade erst an', frame: 'schlicht', tone: 4,
    xp: 171, rate: 6, share: { status: true, rooms: false, care: true }, hours: [8, 23],
    plants: [
      ['bogi', 'Bogi', 'sanse', 14, 25],
      ['ableger', 'Lenas Ableger', 'pothos', 5, 19, '', { cutting: ['Bewurzelt', 4] }],
      ['baby', 'Pilea-Baby', 'pilea', 7, 8],
    ],
  },
];

// Kommt dazu, wenn du in der Vorschau eine Einladung annehmen lässt
const EXTRA = {
  id: 'demo-sam', name: 'Sam', bio: 'Neu hier, hat Lust auf Ableger', frame: 'schlicht', tone: 5,
  xp: 95, rate: 5, share: { status: false, rooms: false, care: true }, hours: [8, 22],
  plants: [
    ['efi', 'Efi', 'pothos', 7, 60],
    ['gruen', 'Grüne Lilly', 'chloro', 6, 140],
  ],
};

// ---------- Zufall mit festem Startwert

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const rnd = (key) => hash(key) / 4294967296;
const pick = (arr, key) => arr[hash(key) % arr.length];

// Tag als Zahl seit dem 1.1.2026 (Ortszeit), und zurück zu einem Zeitpunkt
const dayIndex = (ts) => { const d = new Date(ts); return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - EPOCH) / DAY); };
const atDay = (n, hour) => new Date(2026, 0, 1 + n, Math.floor(hour), Math.round((hour % 1) * 60)).getTime();
const isoOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---------- Zwischenspeicher der Vorschau (kommt nicht in die Datensicherung)

let cache = null;
let version = 0;
async function loadCache() {
  if (cache) return cache;
  const rec = await db.get('meta', CACHE_ID);
  cache = {
    id: CACHE_ID,
    startedAt: rec?.startedAt || Date.now(),
    removed: rec?.removed || [],
    extra: rec?.extra || [],
    live: rec?.live || [],
    liveReactions: rec?.liveReactions || [],
    mine: rec?.mine || {},
    knownMine: rec?.knownMine || [],
  };
  if (!rec) await db.put('meta', cache);
  return cache;
}
async function saveCache() {
  const now = Date.now();
  // Altes aufräumen
  cache.live = cache.live.filter((x) => now - x.ts < 21 * DAY).slice(-200);
  cache.liveReactions = cache.liveReactions.filter((x) => now - x.ts < 21 * DAY).slice(-200);
  cache.knownMine = cache.knownMine.slice(-300);
  version += 1;
  await db.put('meta', { ...cache });
}

// ---------- Freund aus der Beschreibung zum Zeitpunkt now

function plantInfo(def, row, start) {
  const [key, name, sp, interval, age, room = '', extra = {}] = row;
  const pid = `${def.id}-${key}`;
  return { pid, key, name, sp: SPECIES[sp], interval, since: start - age * DAY, room, extra, kind: G.leafKind({ name: SPECIES[sp].name, scientificName: SPECIES[sp].sci }) };
}

// Figuren wachsen mit dem Alter der Pflanze, aber ohne Blüten (die gibt es erst ab Stufe 6)
const levelAt = (p, ts) => Math.max(1, Math.min(5, 1 + Math.floor((ts - p.since) / DAY / 60)));
const figRef = (p, ts) => `fig:${levelAt(p, ts)}:${p.kind}:${p.pid}:${hash(p.pid) % 4}`;

// Gießen, Düngen, Fotos einer Pflanze zwischen from und to (only: nur diese Arten)
function plantEvents(def, p, from, to, only = null) {
  const out = [];
  const [h0, h1] = def.hours;
  const hourOf = (key) => h0 + rnd(key) * (h1 - h0);
  const series = (type, every, phaseKey, filter) => {
    const phase = rnd(phaseKey) * every;
    const k0 = Math.floor((dayIndex(from) - phase) / every) - 1;
    const k1 = Math.ceil((dayIndex(to) - phase) / every) + 1;
    for (let k = k0; k <= k1; k += 1) {
      const jitter = Math.round((rnd(`${phaseKey}:${k}:j`) - 0.5) * Math.min(2, every * 0.25));
      const ts = atDay(Math.round(phase + k * every) + jitter, hourOf(`${phaseKey}:${k}:h`));
      if (ts < from || ts > to || ts < p.since + 3600000) continue;
      if (filter && !filter(ts)) continue;
      out.push({ k, ts });
    }
  };
  const want = (t) => !only || only.includes(t);
  if (want('water')) series('water', p.interval, `${p.pid}:w`);
  const water = out.splice(0).map(({ k, ts }) => ({ id: `w:${p.pid}:${k}`, type: 'water', plantId: p.pid, ts }));
  // Düngen nur von März bis September
  if (want('fertilize')) series('fertilize', 24, `${p.pid}:f`, (ts) => { const m = new Date(ts).getMonth() + 1; return m >= 3 && m <= 9; });
  const fert = out.splice(0).map(({ k, ts }) => ({ id: `f:${p.pid}:${k}`, type: 'fertilize', plantId: p.pid, ts }));
  if (want('photo')) series('photo', 11 + Math.floor(rnd(`${p.pid}:pe`) * 12), `${p.pid}:p`);
  const photos = out.splice(0).map(({ k, ts }) => ({ id: `p:${p.pid}:${k}`, type: 'photo', plantId: p.pid, ts, photo: figRef(p, ts) }));
  const list = [...water, ...fert, ...photos];
  // Einmal umgetopft, bei älteren Pflanzen
  if (want('repot') && (Date.now() - p.since) / DAY > 100) {
    const ts = atDay(dayIndex(p.since) + 50 + Math.floor(rnd(`${p.pid}:r`) * 200), hourOf(`${p.pid}:rh`));
    if (ts >= from && ts <= to) list.push({ id: `r:${p.pid}`, type: 'repot', plantId: p.pid, ts });
  }
  return list;
}

function friendSnapshot(def, now, joinedAt) {
  const start = joinedAt || cache.startedAt;
  const plants = def.plants.map((row) => plantInfo(def, row, start)).filter((p) => p.since <= now);
  const from60 = now - 60 * DAY;
  const from30 = now - 30 * DAY;
  const live = cache.live.filter((x) => x.friend === def.id && x.ts <= now);
  const activity = [];
  const outPlants = plants.map((p) => {
    const events = [...plantEvents(def, p, Math.max(from60, p.since), now), ...live.filter((x) => x.plantId === p.pid)]
      .sort((a, b) => b.ts - a.ts);
    // Fotoverlauf: erstes Foto plus Fortschrittsfotos
    const photoEvents = [...plantEvents(def, p, p.since, now, ['photo']), ...live.filter((x) => x.plantId === p.pid && x.type === 'photo')]
      .sort((a, b) => a.ts - b.ts);
    const photos = [{ ref: figRef(p, p.since), date: isoOf(p.since), label: 'Erstes Foto' }, ...photoEvents.slice(-8).map((e) => ({ ref: e.photo, date: isoOf(e.ts), label: '' }))];
    const care = events.filter((e) => ['water', 'fertilize', 'repot'].includes(e.type)).slice(0, 30).map((e) => ({ type: e.type, date: isoOf(e.ts) }));
    let status = null;
    if (def.share.status) {
      const lastW = events.find((e) => e.type === 'water');
      const daysSince = lastW ? Math.floor((now - lastW.ts) / DAY) : p.interval;
      const daysLeft = p.interval - daysSince;
      status = { state: daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : daysLeft <= 2 ? 'soon' : 'ok', daysLeft };
    }
    for (const e of events) if (e.ts >= from30 && def.share.care) activity.push({ ...e, date: isoOf(e.ts) });
    if (!def.share.care) for (const e of events) if (e.ts >= from30 && e.type === 'photo') activity.push({ ...e, date: isoOf(e.ts) });
    if (p.since >= from30) activity.push({ id: `n:${p.pid}`, type: 'plant', plantId: p.pid, ts: p.since, date: isoOf(p.since), photo: figRef(p, p.since) });
    let cutting = '';
    if (p.extra.cutting) {
      const [label, daysAgo] = p.extra.cutting;
      const ts = atDay(dayIndex(start) - daysAgo, 18.5);
      if (ts >= from30 && ts <= now) activity.push({ id: `c:${p.pid}`, type: 'cutting', stage: 'bewurzelt', plantId: p.pid, ts, date: isoOf(ts) });
      cutting = label;
    }
    return {
      id: p.pid,
      name: p.name,
      species: { ...p.sp },
      kind: p.kind,
      level: levelAt(p, now),
      mood: def.share.status ? (p.extra.mood || 'gut') : 'gut',
      since: isoOf(p.since),
      room: def.share.rooms ? p.room : '',
      cover: photos[photos.length - 1].ref,
      photos,
      care: def.share.care ? care : [],
      status,
      archived: null,
      cutting,
    };
  });

  // Stufen: EP wachsen jeden Tag ein Stück
  const xpAt = (ts) => def.xp + def.rate * ((ts - start) / DAY);
  for (let d = 30; d >= 0; d -= 1) {
    const ts = atDay(dayIndex(now) - d, 20);
    const prev = Progress.gardenerLevel(xpAt(ts - DAY));
    const cur = Progress.gardenerLevel(xpAt(ts));
    if (cur.level > prev.level && ts <= now) activity.push({ id: `l:${def.id}:${cur.level}`, type: 'level', level: cur.level, title: cur.name, ts, date: isoOf(ts) });
  }
  for (const [key, name, daysAgo] of def.sowings || []) {
    const ts = atDay(dayIndex(start) - daysAgo, 9.25);
    if (ts >= from30 && ts <= now) activity.push({ id: `g:${def.id}:${key}`, type: 'germ', name, ts, date: isoOf(ts) });
  }
  for (const x of live) if (!x.plantId && x.ts >= from30) activity.push({ ...x, date: isoOf(x.ts) });
  activity.sort((a, b) => b.ts - a.ts);

  const lv = Progress.gardenerLevel(xpAt(now));
  const species = new Set(outPlants.map((x) => x.species.sci));
  return {
    v: 1,
    id: def.id,
    demo: true,
    updatedAt: activity[0]?.ts || now,
    profile: {
      name: def.name,
      bio: def.bio,
      title: lv.name,
      level: lv.level,
      xp: Math.round(lv.xp),
      frame: def.frame,
      avatar: null,
      tone: def.tone,
      plantCount: outPlants.length,
      speciesCount: species.size,
      since: outPlants.map((x) => x.since).sort()[0] || isoOf(now),
    },
    plants: outPlants,
    activity: activity.slice(0, 120),
  };
}

function activeDefs() {
  const extra = cache.extra.map((x) => (x.id === EXTRA.id ? { def: EXTRA, at: x.at } : null)).filter(Boolean);
  return [...FRIENDS.map((def) => ({ def, at: null })), ...extra].filter(({ def }) => !cache.removed.includes(def.id));
}

// ---------- Reaktionen

function friendReactions(snaps, now) {
  const out = [];
  const ids = snaps.map((s) => s.id);
  for (const s of snaps) {
    for (const a of s.activity) {
      if (now - a.ts < 4 * 60000) continue;
      const h = hash(a.id);
      const n = [0, 0, 1, 1, 1, 2, 2, 3][h % 8];
      const others = ids.filter((x) => x !== s.id);
      for (let i = 0; i < n && i < others.length; i += 1) {
        const ts = a.ts + ((h >>> (i + 3)) % 180 + 3) * 60000;
        if (ts > now) continue;
        out.push({ owner: s.id, itemId: a.id, from: others[(h + i * 7) % others.length], emoji: EMOJIS[(h >>> (i * 2)) % EMOJIS.length], ts });
      }
    }
  }
  return out;
}

function reactionsToMe(own, snaps, now) {
  if (!own || !snaps.length) return [];
  const out = [];
  // Erst seit es die Beispiel-Freunde gibt, und nur für Einträge der letzten zwei Tage davor
  const start = cache.startedAt;
  for (const a of own.activity || []) {
    if (a.ts < start - 2 * DAY) continue;
    const h = hash(`${a.id}:me`);
    if (h % 10 >= 4) continue;
    const ts = Math.max(a.ts, start) + ((h >>> 4) % 90 + 5) * 60000;
    if (ts > now) continue;
    out.push({ owner: 'me', itemId: a.id, from: snaps[(h >>> 8) % snaps.length].id, emoji: EMOJIS[(h >>> 12) % EMOJIS.length], ts });
  }
  return out;
}

// ---------- Der Adapter

export function createDemoAdapter() {
  let onUpdate = () => {};
  let timer = null;
  let own = null;
  let connected = false;
  let memo = { key: '', snaps: [] };

  const snapshots = () => {
    const now = Date.now();
    const key = `${Math.floor(now / 30000)}|${version}`;
    if (memo.key === key) return memo.snaps;
    const snaps = activeDefs().map(({ def, at }) => friendSnapshot(def, now, at));
    memo = { key, snaps };
    return snaps;
  };
  const changed = () => { memo.key = ''; onUpdate(); };

  // Spontane Aktivität, solange die App offen ist
  async function tick() {
    timer = null;
    if (!connected) return;
    if (document.visibilityState === 'visible') {
      const now = Date.now();
      const snaps = snapshots();
      const r = Math.random();
      const myRecent = (own?.activity || []).filter((a) => now - a.ts < 3 * DAY && !cache.liveReactions.some((x) => x.itemId === a.id));
      if (r < 0.22 && myRecent.length && snaps.length) {
        const a = myRecent[Math.floor(Math.random() * myRecent.length)];
        const from = snaps[Math.floor(Math.random() * snaps.length)].id;
        cache.liveReactions.push({ owner: 'me', itemId: a.id, from, emoji: EMOJIS[Math.floor(Math.random() * EMOJIS.length)], ts: now });
      } else if (snaps.length) {
        const s = snaps[Math.floor(Math.random() * snaps.length)];
        const def = activeDefs().find((x) => x.def.id === s.id);
        const p = s.plants[Math.floor(Math.random() * s.plants.length)];
        if (def && p) {
          const m = new Date(now).getMonth() + 1;
          const roll = Math.random();
          const type = roll < 0.62 ? 'water' : roll < 0.86 ? 'photo' : (m >= 3 && m <= 9 ? 'fertilize' : 'water');
          const info = plantInfo(def.def, def.def.plants.find((row) => `${def.def.id}-${row[0]}` === p.id), def.at || cache.startedAt);
          cache.live.push({ friend: s.id, id: `live:${now.toString(36)}`, type, plantId: p.id, ts: now, ...(type === 'photo' ? { photo: figRef(info, now) } : {}) });
        }
      }
      await saveCache();
      changed();
    }
    schedule(30000 + Math.random() * 45000);
  }
  function schedule(ms) {
    if (timer || !connected) return;
    timer = setTimeout(tick, ms);
  }

  return {
    id: 'demo',
    label: 'Vorschau mit Beispiel-Freunden',
    isDemo: true,
    async connect({ onUpdate: fn }) {
      await loadCache();
      onUpdate = fn || (() => {});
      connected = true;
      schedule(9000 + Math.random() * 6000);
    },
    disconnect() {
      connected = false;
      if (timer) clearTimeout(timer);
      timer = null;
    },
    // Eigener Stand: Neue Einträge bekommen kurz darauf eine Reaktion, wie bei echten Freunden
    async publish(snapshot) {
      await loadCache();
      own = snapshot;
      if (!snapshot) return;
      const now = Date.now();
      const fresh = snapshot.activity.filter((a) => now - a.ts < 20 * 60000 && !cache.knownMine.includes(a.id));
      if (!fresh.length) return;
      cache.knownMine.push(...fresh.map((a) => a.id));
      await saveCache();
      const a = fresh[0];
      setTimeout(async () => {
        if (!connected) return;
        const snaps = snapshots();
        if (!snaps.length) return;
        cache.liveReactions.push({ owner: 'me', itemId: a.id, from: snaps[Math.floor(Math.random() * snaps.length)].id, emoji: EMOJIS[Math.floor(Math.random() * 3)], ts: Date.now() });
        await saveCache();
        changed();
      }, 6000 + Math.random() * 9000);
    },
    async friends() {
      await loadCache();
      return snapshots();
    },
    async reactions() {
      await loadCache();
      const now = Date.now();
      const snaps = snapshots();
      const mine = Object.entries(cache.mine).map(([key, v]) => {
        const [owner, itemId] = key.split('|');
        return { owner, itemId, from: 'me', emoji: v.emoji, ts: v.ts };
      });
      const valid = new Set(snaps.map((s) => s.id));
      return [
        ...friendReactions(snaps, now),
        ...reactionsToMe(own, snaps, now),
        ...cache.liveReactions.filter((x) => valid.has(x.from)),
        ...mine,
      ];
    },
    async react(owner, itemId, emoji) {
      await loadCache();
      const key = `${owner}|${itemId}`;
      if (emoji) cache.mine[key] = { emoji, ts: Date.now() }; else delete cache.mine[key];
      await saveCache();
      changed();
    },
    async createInvite() {
      const bytes = new Uint8Array(6);
      crypto.getRandomValues(bytes);
      const code = [...bytes].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
      return { code, demo: true };
    },
    // In der Vorschau: Sam nimmt die Einladung an
    async simulateAccept() {
      await loadCache();
      cache.removed = cache.removed.filter((x) => x !== EXTRA.id);
      if (!cache.extra.some((x) => x.id === EXTRA.id)) cache.extra.push({ id: EXTRA.id, at: Date.now() });
      await saveCache();
      changed();
      return { friendId: EXTRA.id, name: EXTRA.name };
    },
    async acceptInvite() {
      throw new Error('In der Vorschau kann keine echte Einladung angenommen werden. Dafür braucht es einen Server.');
    },
    async removeFriend(friendId) {
      await loadCache();
      if (!cache.removed.includes(friendId)) cache.removed.push(friendId);
      cache.extra = cache.extra.filter((x) => x.id !== friendId);
      await saveCache();
      changed();
    },
    async deleteAll() {
      own = null;
      cache = null;
      await db.del('meta', CACHE_ID);
      memo.key = '';
    },
    hasRemoved() {
      return !!cache?.removed.length;
    },
    async restore() {
      await loadCache();
      cache.removed = [];
      await saveCache();
      changed();
    },
  };
}
