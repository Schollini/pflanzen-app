// Digitaler Zwilling: simuliert pro Pflanze, wie die Erde Tag für Tag austrocknet.
//
// Zustand θ: Bodenfeuchte von 0 (knochentrocken) bis 1 (frisch gegossen). Gießen setzt θ auf 1.
// Jeden Tag sinkt θ um  c · base(Tag) · w(Tag).
//  - base: so gewählt, dass θ ohne Wetter und ohne Lernen genau nach dem bisherigen Gießabstand
//    den Gießpunkt THR erreicht. Das Modell ist also nie schlechter als der feste Abstand.
//  - w: Wetterfaktor (1 = für die Jahreszeit üblich). Mehr Sonne am Fenster trocknet schneller,
//    außerhalb der Heizzeit auch Wärme.
//  - Raumklima: Hat der Nutzer Luftfeuchte und Temperatur für den Raum gemessen, trocknet die Erde
//    bei feuchter, kühler Luft etwas langsamer und bei trockener, warmer Luft etwas schneller.
//  - c: gelernter Faktor dieser Pflanze aus deinen Rückmeldungen („noch feucht“, „genau richtig“,
//    „knochentrocken“). Er wird jedes Mal aus allen Einträgen neu berechnet, nichts geht verloren.
import * as Cut from './cuttings.js';
import * as Weather from './weather.js';
import * as Climate from './climate.js';
import { intervalFor } from './app.js';

export const THR = 0.3; // Gießpunkt: obere Erdschicht trocken
const MOIST = 0.5; // „noch feucht“ heißt: mindestens so feucht
const DRY = 0.12; // „knochentrocken“ heißt: höchstens so feucht
const C_MIN = 0.4;
const C_MAX = 2.5;
const CAP = 180;
const TWIN_KEY = 'pflanzen.twin';

export const SOIL = {
  feucht: 'noch feucht',
  richtig: 'oben trocken, genau richtig',
  trocken: 'knochentrocken',
};

export function enabled() {
  try { return localStorage.getItem(TWIN_KEY) !== 'off'; } catch { return true; }
}
export function setEnabled(on) {
  try { localStorage.setItem(TWIN_KEY, on ? 'on' : 'off'); } catch { /* egal */ }
  memo.clear();
}

export function applies(plant) {
  return enabled() && !!plant && !Cut.isActiveCutting(plant);
}

// Wie stark das Wetter draußen am Platz ankommt
function exposure(plant) {
  if (plant.outdoor) return 1;
  const ctx = plant.context || {};
  const dir = { Süden: 0.6, Westen: 0.5, Osten: 0.4, Norden: 0.15 }[ctx.windowDir] ?? 0.35;
  const dist = (ctx.distance || '').startsWith('direkt') ? 1 : (ctx.distance || '').startsWith('1') ? 0.6 : ctx.distance ? 0.35 : 0.8;
  return dir * dist;
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function weatherFactor(plant, iso) {
  const d = Weather.day(iso);
  const n = Weather.norm(iso);
  if (!d || !n) return 1;
  const light = 1 + exposure(plant) * ((d.sun + 1) / (n.sun + 1) - 1);
  const m = Number(iso.slice(5, 7));
  const heating = !plant.outdoor && (m >= 10 || m <= 4);
  const warm = 1 + (heating ? 0.008 : 0.025) * (d.tmax - n.tmax);
  return clamp(light * warm, 0.6, 1.7);
}

// ---------- Rechnen

const memo = new Map();

// Kurzer Fingerabdruck aller Gieß- und Prüfeinträge, damit jede Änderung neu rechnet
function eventSig(events) {
  let h = 2166136261;
  const parts = events.filter((e) => e.type === 'water' || e.type === 'soilcheck')
    .map((e) => `${e.date}${e.type[0]}${e.moisture || ''}${e.estimated ? 'g' : ''}`).sort();
  for (const str of parts) {
    for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  }
  return `${parts.length}:${h >>> 0}`;
}

function keyOf(plant, species, events, today) {
  return [plant.id, today, eventSig(events), plant.customSummer, plant.customWinter, JSON.stringify(plant.context || {}),
    species?.waterSummer, species?.waterWinter, Weather.version, Climate.version, plant.location || '', enabled(), plant.outdoor ? (plant.covered ? 'ou' : 'o') : ''].join('|');
}

export function analyze(plant, species, events, today) {
  const key = keyOf(plant, species, events || [], today);
  if (memo.has(key)) return memo.get(key);
  const res = compute(plant, species, events || [], today);
  if (memo.size > 600) memo.clear();
  memo.set(key, res);
  return res;
}

// Tage als fortlaufende Zahlen: viel schneller als Datumstexte in den Schleifen
const DAY = 86400000;
const dnOf = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY;
const isoCache = new Map();
function isoOf(dn) {
  let s = isoCache.get(dn);
  if (!s) {
    s = new Date(dn * DAY).toISOString().slice(0, 10);
    if (isoCache.size > 5000) isoCache.clear();
    isoCache.set(dn, s);
  }
  return s;
}

// Trocknung pro Tag (ohne gelernten Faktor) für diese Pflanze
function makeInc(plant, species) {
  const perMonth = [];
  for (let m = 1; m <= 12; m += 1) perMonth[m] = (1 - THR) / intervalFor(plant, species, `2000-${String(m).padStart(2, '0')}-15`);
  const cache = new Map();
  return (dn) => {
    let v = cache.get(dn);
    if (v === undefined) {
      const iso = isoOf(dn);
      v = perMonth[+iso.slice(5, 7)] * weatherFactor(plant, iso) * Climate.dryFactor(plant, iso);
      cache.set(dn, v);
    }
    return v;
  };
}

function compute(plant, species, events, today) {
  const inc = makeInc(plant, species);
  const todayN = dnOf(today);
  // Summe der Trocknung (ohne c) vom Gießtag „from“ bis einschließlich „to“
  const dryness = (from, to) => {
    let s = 0;
    for (let d = from + 1; d <= to; d += 1) s += inc(d);
    return s;
  };
  // Erster Tag, an dem θ nach dem Gießen an „from“ den Gießpunkt erreicht
  const crossDay = (from, c) => {
    let s = 0;
    for (let i = 1; i <= CAP; i += 1) {
      s += inc(from + i);
      if (c * s >= 1 - THR - 1e-9) return from + i;
    }
    return from + CAP;
  };

  const evs = [...events].filter((e) => e.date <= today)
    .sort((a, b) => (a.date === b.date ? (a.createdAt || 0) - (b.createdAt || 0) : a.date < b.date ? -1 : 1));

  let c = 1;
  let n = 0;
  let lastWater = null;
  let lastMoist = null;
  let guessed = false; // letzter Gießstand nur geschätzt (frisch gekauft): daraus nichts lernen
  const learned = [];
  const gaps = new Map(); // Gießdatum -> erwarteter Abstand vom vorigen Gießen (mit dem Wissen von damals)

  const update = (kind, date, s) => {
    if (s <= 0.05) return;
    let target = null;
    if (kind === 'richtig') target = (1 - THR) / s;
    else if (kind === 'feucht') { const bound = (1 - MOIST) / s; if (c > bound) target = bound * 0.95; }
    else if (kind === 'trocken') { const bound = (1 - DRY) / s; if (c < bound) target = bound * 1.05; }
    const before = c;
    // Eindeutige Grenzen („noch feucht“, „knochentrocken“) zählen stärker als „genau richtig“
    const rate = kind === 'richtig' ? (n < 2 ? 0.5 : 0.4) : (n < 2 ? 0.8 : 0.6);
    if (target !== null) c = clamp(c + rate * (target - c), C_MIN, C_MAX);
    n += 1;
    learned.push({ date, kind, before, after: c });
  };

  for (const e of evs) {
    if (e.type === 'water') {
      const dn = dnOf(e.date);
      if (lastWater !== null && dn > lastWater) {
        gaps.set(e.date, crossDay(lastWater, c) - lastWater);
        if (SOIL[e.moisture] && !guessed) update(e.moisture, e.date, dryness(lastWater, dn));
      }
      lastWater = dn;
      lastMoist = null;
      guessed = !!e.estimated;
    } else if (e.type === 'soilcheck' && lastWater !== null && SOIL[e.moisture]) {
      const dn = dnOf(e.date);
      if (!guessed) update(e.moisture, e.date, dryness(lastWater, dn));
      if (e.moisture === 'feucht') lastMoist = dn;
    }
  }

  if (lastWater === null) {
    return { lastWater: null, theta: null, due: today, c, n, learned, gaps, curve: [], expectedGap: intervalFor(plant, species, today) };
  }
  const sNow = dryness(lastWater, todayN);
  const theta = clamp(1 - c * sNow, 0, 1);
  let dueN = crossDay(lastWater, c);
  // Wer „noch feucht“ gemeldet hat, soll nicht am selben Tag schon wieder gießen müssen
  if (lastMoist !== null && dueN <= lastMoist) dueN = lastMoist + 1;
  const curve = [];
  let th = theta;
  for (let i = 0; i <= 10; i += 1) {
    const dn = todayN + i;
    const iso = isoOf(dn);
    if (i > 0) th = clamp(th - c * inc(dn), 0, 1);
    curve.push({ date: iso, theta: th, w: weatherFactor(plant, iso), sun: Weather.day(iso)?.sun ?? null });
  }
  return {
    lastWater: isoOf(lastWater),
    theta,
    due: isoOf(dueN),
    c,
    n,
    learned,
    gaps,
    curve,
    expectedGap: dueN - lastWater,
    lastMoist: lastMoist !== null ? isoOf(lastMoist) : null,
    weather: Weather.hasData(),
  };
}

// Abstand nach einem Gießen an „from“, z. B. für den Plan der nächsten 14 Tage
export function gapFrom(plant, species, from, c = 1) {
  const inc = makeInc(plant, species);
  const f = dnOf(from);
  let s = 0;
  for (let i = 1; i <= CAP; i += 1) {
    s += inc(f + i);
    if (c * s >= 1 - THR - 1e-9) return i;
  }
  return CAP;
}

// Für Menschen: was die App über diese Pflanze gelernt hat
export function learnedText(a) {
  if (!a || !a.n) return 'Noch keine Rückmeldung. Sag beim Gießen, wie die Erde war, dann lernt die App diese Pflanze kennen.';
  const pct = Math.round((a.c - 1) * 100);
  const speed = Math.abs(pct) < 8 ? 'trocknet etwa so schnell wie typisch für die Art'
    : pct > 0 ? `trocknet etwa ${pct} % schneller als typisch` : `trocknet etwa ${Math.abs(pct)} % langsamer als typisch`;
  return `${a.n} ${a.n === 1 ? 'Rückmeldung' : 'Rückmeldungen'}: ${speed}.`;
}

export function clearMemo() { memo.clear(); }
