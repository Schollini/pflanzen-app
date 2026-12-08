// Digitaler Zwilling: simuliert pro Pflanze, wie die Erde Tag für Tag austrocknet.
//
// Zustand θ: Bodenfeuchte von 0 (knochentrocken) bis 1 (frisch gegossen). Gießen setzt θ auf 1.
// Jeden Tag sinkt θ um  c · base(Tag) · w(Tag).
//  - base: so gewählt, dass θ ohne Wetter und ohne Lernen genau nach dem bisherigen Gießabstand
//    den Gießpunkt THR erreicht. Das Modell ist also nie schlechter als der feste Abstand.
//  - w: Wetterfaktor (1 = für die Jahreszeit üblich). Mehr Sonne am Fenster trocknet schneller,
//    außerhalb der Heizzeit auch Wärme.
//  - c: gelernter Faktor dieser Pflanze aus deinen Rückmeldungen („noch feucht“, „genau richtig“,
//    „knochentrocken“). Er wird jedes Mal aus allen Einträgen neu berechnet, nichts geht verloren.
import * as D from './dates.js';
import * as Cut from './cuttings.js';
import * as Weather from './weather.js';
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
  const heating = m >= 10 || m <= 4;
  const warm = 1 + (heating ? 0.008 : 0.025) * (d.tmax - n.tmax);
  return clamp(light * warm, 0.6, 1.7);
}

// ---------- Rechnen

const memo = new Map();

// Kurzer Fingerabdruck aller Gieß- und Prüfeinträge, damit jede Änderung neu rechnet
function eventSig(events) {
  let h = 2166136261;
  const parts = events.filter((e) => e.type === 'water' || e.type === 'soilcheck')
    .map((e) => `${e.date}${e.type[0]}${e.moisture || ''}`).sort();
  for (const str of parts) {
    for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  }
  return `${parts.length}:${h >>> 0}`;
}

function keyOf(plant, species, events, today) {
  return [plant.id, today, eventSig(events), plant.customSummer, plant.customWinter, JSON.stringify(plant.context || {}),
    species?.waterSummer, species?.waterWinter, Weather.version, enabled()].join('|');
}

export function analyze(plant, species, events, today) {
  const key = keyOf(plant, species, events || [], today);
  if (memo.has(key)) return memo.get(key);
  const res = compute(plant, species, events || [], today);
  if (memo.size > 600) memo.clear();
  memo.set(key, res);
  return res;
}

function compute(plant, species, events, today) {
  const incCache = new Map();
  const base = (iso) => (1 - THR) / intervalFor(plant, species, iso);
  const inc = (iso) => {
    if (!incCache.has(iso)) incCache.set(iso, base(iso) * weatherFactor(plant, iso));
    return incCache.get(iso);
  };
  // Summe der Trocknung (ohne c) von „from“ (gegossen) bis einschließlich „to“
  const dryness = (from, to) => {
    let s = 0;
    for (let d = D.addDays(from, 1); d <= to; d = D.addDays(d, 1)) s += inc(d);
    return s;
  };
  // Erster Tag, an dem θ nach dem Gießen an „from“ den Gießpunkt erreicht
  const crossDay = (from, c) => {
    let s = 0;
    let d = from;
    for (let i = 0; i < CAP; i += 1) {
      d = D.addDays(d, 1);
      s += inc(d);
      if (c * s >= 1 - THR - 1e-9) return d;
    }
    return d;
  };

  const evs = [...events].filter((e) => e.date <= today)
    .sort((a, b) => (a.date === b.date ? (a.createdAt || 0) - (b.createdAt || 0) : a.date < b.date ? -1 : 1));

  let c = 1;
  let n = 0;
  let lastWater = null;
  let lastMoist = null;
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
      if (lastWater && e.date > lastWater) {
        gaps.set(e.date, D.diffDays(lastWater, crossDay(lastWater, c)));
        if (SOIL[e.moisture]) update(e.moisture, e.date, dryness(lastWater, e.date));
      }
      lastWater = e.date;
      lastMoist = null;
    } else if (e.type === 'soilcheck' && lastWater && SOIL[e.moisture]) {
      update(e.moisture, e.date, dryness(lastWater, e.date));
      if (e.moisture === 'feucht') lastMoist = e.date;
    }
  }

  if (!lastWater) {
    return { lastWater: null, theta: null, due: today, c, n, learned, gaps, curve: [], expectedGap: intervalFor(plant, species, today) };
  }
  const sNow = dryness(lastWater, today);
  const theta = clamp(1 - c * sNow, 0, 1);
  let due = crossDay(lastWater, c);
  // Wer heute „noch feucht“ gemeldet hat, soll nicht schon heute wieder gießen müssen
  if (lastMoist && due <= lastMoist) due = D.addDays(lastMoist, 1);
  const curve = [];
  let th = theta;
  for (let i = 0; i <= 10; i += 1) {
    const iso = D.addDays(today, i);
    if (i > 0) th = clamp(th - c * inc(iso), 0, 1);
    curve.push({ date: iso, theta: th, w: weatherFactor(plant, iso), sun: Weather.day(iso)?.sun ?? null });
  }
  return {
    lastWater,
    theta,
    due,
    c,
    n,
    learned,
    gaps,
    curve,
    expectedGap: D.diffDays(lastWater, due),
    lastMoist,
    weather: Weather.hasData(),
  };
}

// Abstand nach einem Gießen an „from“, z. B. für den Plan der nächsten 14 Tage
export function gapFrom(plant, species, from, c = 1) {
  let s = 0;
  let d = from;
  for (let i = 0; i < CAP; i += 1) {
    d = D.addDays(d, 1);
    s += ((1 - THR) / intervalFor(plant, species, d)) * weatherFactor(plant, d);
    if (c * s >= 1 - THR - 1e-9) return i + 1;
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
