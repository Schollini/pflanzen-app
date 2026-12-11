// Wetter für die Vorhersage: Sonnenstunden und Höchsttemperatur pro Tag von Open-Meteo.
// Kostenlos, ohne Konto und ohne Schlüssel. An Open-Meteo geht nur der gewählte Ort (gerundet).
// Die Tageswerte bleiben auf dem Gerät (IndexedDB, meta „weather“), damit die App auch offline rechnet
// und vergangene Tage für das Lernen behält.
import { db } from './db.js';
import * as D from './dates.js';

const PLACE_KEY = 'pflanzen.place';
const KEEP_DAYS = 400;
const STALE_MS = 6 * 60 * 60 * 1000;

let days = new Map(); // iso -> { sun: Stunden, tmax: °C, prec: mm, snow: cm, tmin: °C }
let norms = new Map(); // iso -> { sun, tmax } gleitender Mittelwert über ±15 Tage
let fetchedAt = 0;
export let version = 0;

export function place() {
  try {
    const p = JSON.parse(localStorage.getItem(PLACE_KEY) || 'null');
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) ? p : null;
  } catch {
    return null;
  }
}

export async function setPlace(p) {
  const rounded = { name: p.name, lat: Math.round(p.lat * 100) / 100, lon: Math.round(p.lon * 100) / 100 };
  try { localStorage.setItem(PLACE_KEY, JSON.stringify(rounded)); } catch { /* egal */ }
  // Neuer Ort: alte Tageswerte gelten nicht mehr
  days = new Map();
  norms = new Map();
  fetchedAt = 0;
  version += 1;
  await db.put('meta', { id: 'weather', lat: rounded.lat, lon: rounded.lon, fetchedAt: 0, days: {} });
  return refresh(true);
}

export async function clearPlace() {
  try { localStorage.removeItem(PLACE_KEY); } catch { /* egal */ }
  days = new Map();
  norms = new Map();
  fetchedAt = 0;
  version += 1;
  await db.del('meta', 'weather').catch(() => {});
}

function rebuildNorms() {
  norms = new Map();
  const keys = [...days.keys()].sort();
  for (const iso of keys) {
    let sSun = 0;
    let sT = 0;
    let n = 0;
    for (let k = -15; k <= 15; k += 1) {
      const d = days.get(D.addDays(iso, k));
      if (!d) continue;
      sSun += d.sun;
      sT += d.tmax;
      n += 1;
    }
    if (n >= 7) norms.set(iso, { sun: sSun / n, tmax: sT / n });
  }
}

function load(rec) {
  const p = place();
  days = new Map();
  if (rec && p && Math.abs(rec.lat - p.lat) < 0.02 && Math.abs(rec.lon - p.lon) < 0.02) {
    for (const [iso, v] of Object.entries(rec.days || {})) {
      if (Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1])) days.set(iso, { sun: v[0], tmax: v[1], prec: Number.isFinite(v[2]) ? v[2] : null, snow: Number.isFinite(v[3]) ? v[3] : null, tmin: Number.isFinite(v[4]) ? v[4] : null });
    }
    fetchedAt = rec.fetchedAt || 0;
    // Gespeichert vor 2.13 ohne Tiefstwerte: bald neu laden, damit die Frostwarnung greift
    const today = D.todayISO();
    if ([...days].some(([iso, v]) => iso >= today && v.tmin === null)) fetchedAt = 0;
  }
  rebuildNorms();
  version += 1;
}

export async function init() {
  try {
    load(await db.get('meta', 'weather'));
  } catch {
    days = new Map();
  }
}

export function stale() {
  return !!place() && Date.now() - fetchedAt > STALE_MS;
}

// Lädt 92 vergangene und 16 kommende Tage. Gibt true zurück, wenn sich etwas geändert hat.
export async function refresh(force = false) {
  const p = place();
  if (!p || (!force && !stale())) return false;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&daily=sunshine_duration,temperature_2m_max,precipitation_sum,snowfall_sum,temperature_2m_min&timezone=Europe%2FBerlin&past_days=92&forecast_days=16`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Wetterdienst antwortet mit ${res.status}`);
    const j = await res.json();
    const t = j?.daily?.time || [];
    const sun = j?.daily?.sunshine_duration || [];
    const tmax = j?.daily?.temperature_2m_max || [];
    const prec = j?.daily?.precipitation_sum || [];
    const snow = j?.daily?.snowfall_sum || [];
    const tmin = j?.daily?.temperature_2m_min || [];
    const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : null);
    for (let i = 0; i < t.length; i += 1) {
      if (Number.isFinite(sun[i]) && Number.isFinite(tmax[i])) {
        days.set(t[i], { sun: Math.round((sun[i] / 3600) * 10) / 10, tmax: r1(tmax[i]), prec: r1(prec[i]), snow: r1(snow[i]), tmin: r1(tmin[i]) });
      }
    }
    // Alte Tage begrenzen
    const keys = [...days.keys()].sort();
    while (keys.length > KEEP_DAYS) days.delete(keys.shift());
    fetchedAt = Date.now();
    rebuildNorms();
    version += 1;
    await db.put('meta', {
      id: 'weather', lat: p.lat, lon: p.lon, fetchedAt,
      days: Object.fromEntries([...days].map(([iso, v]) => [iso, [v.sun, v.tmax, v.prec, v.snow, v.tmin]])),
    });
    return true;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchPlace(q) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=de&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Die Ortssuche ist gerade nicht erreichbar.');
  const j = await res.json();
  return (j.results || []).map((r) => ({
    name: [r.name, r.admin1, r.country_code === 'DE' ? '' : r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

export function day(iso) { return days.get(iso) || null; }
export function norm(iso) { return norms.get(iso) || null; }
export function hasData() { return days.size > 0; }
