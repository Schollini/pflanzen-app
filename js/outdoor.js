// Drinnen und Draußen: Pflanzen auf Balkon, Terrasse oder im Garten.
// - Regen zählt als Gießen, wenn die Pflanze nicht überdacht ist (ab RAIN_MM am Tag).
// - Frostwarnung, wenn die Nacht kälter wird, als die Art verträgt (ohne Angabe: 0 °C).
// - Auf der Startseite zwei Reiter, in den Einstellungen zusammenlegbar.
import * as D from './dates.js';
import * as Weather from './weather.js';

export const RAIN_MM = 5;
const SPLIT_KEY = 'pflanzen.split';
const TAB_KEY = 'pflanzen.whereTab';

export const isOut = (p) => !!p?.outdoor;

// Getrennt anzeigen? Standard: ja, sobald es Pflanzen draußen gibt
export function splitOn() {
  try { return localStorage.getItem(SPLIT_KEY) !== 'off'; } catch { return true; }
}
export function setSplit(on) {
  try { localStorage.setItem(SPLIT_KEY, on ? 'on' : 'off'); } catch { /* egal */ }
}
export function tab() {
  try { return localStorage.getItem(TAB_KEY) === 'out' ? 'out' : 'in'; } catch { return 'in'; }
}
export function setTab(t) {
  try { localStorage.setItem(TAB_KEY, t === 'out' ? 'out' : 'in'); } catch { /* egal */ }
}

// Regentage seit dem letzten echten Gießen als gedachte Gießeinträge
export function withRain(plant, events, today) {
  if (!isOut(plant) || plant.covered || !Weather.hasData()) return events;
  const list = events || [];
  const lastReal = list.find((e) => e.type === 'water' && e.date <= today);
  const from = lastReal ? lastReal.date : D.addDays(today, -21);
  const rain = [];
  for (let iso = D.addDays(from, 1); iso <= today; iso = D.addDays(iso, 1)) {
    const d = Weather.day(iso);
    if (d && (d.prec ?? 0) >= RAIN_MM) rain.push({ id: `rain:${iso}`, plantId: plant.id, type: 'water', date: iso, rain: d.prec, estimated: true, createdAt: 0 });
  }
  if (!rain.length) return list;
  return [...rain.reverse(), ...list].sort((a, b) => (b.date === a.date ? (b.createdAt || 0) - (a.createdAt || 0) : b.date < a.date ? -1 : 1));
}

// Erste Frostnacht in den nächsten drei Nächten für diese Pflanze, sonst null.
// Der Tiefstwert eines Tages fällt meist in den frühen Morgen, gehört also zur Nacht davor.
export function frostFor(plant, species, today) {
  if (!isOut(plant) || !Weather.hasData()) return null;
  const limit = Number.isFinite(species?.tempMinC) ? species.tempMinC : 0;
  for (let i = 1; i <= 3; i += 1) {
    const iso = D.addDays(today, i);
    const d = Weather.day(iso);
    if (d && Number.isFinite(d.tmin) && d.tmin <= limit) return { date: iso, tmin: d.tmin, limit };
  }
  return null;
}

const fmtDow = new Intl.DateTimeFormat('de-DE', { weekday: 'long' });
export function nightText(iso, today) {
  const diff = D.diffDays(today, iso);
  if (diff <= 1) return 'heute Nacht';
  if (diff === 2) return 'morgen Nacht';
  return `in der Nacht zum ${fmtDow.format(D.parseISO(iso))}`;
}
export const deg = (t) => `${String(Math.round(t)).replace('-', '−')} °C`;
