import { db, uid, requestPersistence, cachedAll, versions as dbVersions } from './db.js';
import * as D from './dates.js';
import { processPhoto } from './images.js';
import { icon } from './icons.js';
import * as AI from './ai.js';
import * as Backup from './backup.js';
import * as Cal from './calendar.js';
import { emptyArt, seasonInfo } from './art.js';
import { viewRound } from './round.js';
import * as Cut from './cuttings.js';
import * as Ask from './ask.js';
import { viewPhotos, plantPhotos } from './gallery.js';
import { viewStats, computeStats, statsCard } from './stats.js';
import { startTour, tourDone } from './tour.js';
import { viewPlan } from './plan.js';
import { viewDiscover } from './discover.js';
import * as Progress from './progress.js';
import * as G from './game.js';
import * as Tasks from './tasks.js';
import { viewAlbum } from './album.js';
import * as Look from './look.js';
import * as Water from './water.js';
import * as Weather from './weather.js';
import * as Twin from './twin.js';
import { viewGuide } from './guide.js';
import * as Sow from './sowing.js';
import { initKeyboard, scrollLocked } from './keyboard.js';
import * as Climate from './climate.js';
import * as Settle from './settle.js';
import * as Household from './household.js';
import * as Focus from './focus.js';
import * as Social from './social.js';
import * as Share from './share.js';
import * as Friends from './friends.js';
import * as Together from './hhsync.js';
import * as Bulk from './bulk.js';
import * as Out from './outdoor.js';
import * as Mode from './mode.js';
import { installSheetSwipe } from './swipe.js';

export const APP_VERSION = '2.22.2';

const app = document.getElementById('app');
const tabbar = document.getElementById('tabbar');
const sheet = document.getElementById('sheet');
const confirmDlg = document.getElementById('confirm');
const viewer = document.getElementById('viewer');
const toastEl = document.getElementById('toast');

const MONTH_LABELS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const LIGHT_OPTIONS = AI.LIGHT_OPTIONS;
const HEALTH_LABEL = { gut: 'Gesund', mittel: 'Braucht Aufmerksamkeit', kritisch: 'Kritisch' };

// ---------- Hilfsfunktionen

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const go = (path) => { location.hash = '#' + path; };
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : null; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

let liveUrls = [];
function blobUrl(blob, list) {
  const u = URL.createObjectURL(blob);
  list.push(u);
  return u;
}

// Vorschaubilder ändern sich nie (neues Foto = neue ID). Darum bleiben sie über Seitenwechsel hinweg im Speicher.
const thumbCache = new Map();
// Große Titelfotos (Startseite, Pflanzenseite, Aussaat-Karten) bleiben zwischen zwei Ansichten im Speicher,
// damit sie beim Aktualisieren der Seite nicht kurz schwarz werden (2.18.2). Aufgeräumt wird nach dem Zeichnen.
const coverCache = new Map();
function trimCovers() {
  if (coverCache.size <= 16) return;
  for (const [k, u] of coverCache) {
    if (coverCache.size <= 16) break;
    if (!document.querySelector(`img[src="${u}"]`)) { URL.revokeObjectURL(u); coverCache.delete(k); }
  }
}

async function photoUrl(id, kind, list) {
  if (!id) return null;
  if (kind === 'cover') {
    if (coverCache.has(id)) {
      const url = coverCache.get(id);
      coverCache.delete(id);
      coverCache.set(id, url);
      return url;
    }
    const p = await db.get('photos', id);
    if (!p) return null;
    const url = URL.createObjectURL(p.full || p.thumb);
    coverCache.set(id, url);
    return url;
  }
  if (kind === 'thumb' && thumbCache.has(id)) {
    const url = thumbCache.get(id);
    thumbCache.delete(id);
    thumbCache.set(id, url);
    return url;
  }
  const p = await db.get('photos', id);
  if (!p) return null;
  if (kind !== 'thumb') return blobUrl(p[kind] || p.full, list);
  const url = URL.createObjectURL(p.thumb || p.full);
  thumbCache.set(id, url);
  if (thumbCache.size > 400) {
    // Älteste freigeben, aber nichts, was gerade angezeigt wird
    for (const [k, u] of thumbCache) {
      if (thumbCache.size <= 300) break;
      if (!document.querySelector(`img[src="${u}"]`)) { URL.revokeObjectURL(u); thumbCache.delete(k); }
    }
  }
  return url;
}

async function savePhoto(blobs) {
  if (!blobs) return null;
  const id = uid();
  await db.put('photos', { id, full: blobs.full, thumb: blobs.thumb, createdAt: Date.now() });
  return id;
}

// Foto nur löschen, wenn es nirgendwo sonst genutzt wird (z. B. gemeinsame Aussaat-Fotos)
async function deletePhotoIfUnused(photoId, { skipPlantId = null, skipEventIds = new Set() } = {}) {
  if (!photoId) return;
  const [plants, events, sowingsDoc, profileDoc] = await Promise.all([
    db.all('plants'),
    db.all('events'),
    db.get('meta', 'sowings'),
    db.get('meta', 'profile'),
  ]);
  if (plants.some((pl) => pl.id !== skipPlantId && (pl.photoId === photoId || pl.coverPhotoId === photoId))) return;
  if (events.some((ev) => !skipEventIds.has(ev.id) && ev.photoId === photoId)) return;
  const sowings = sowingsDoc?.items || [];
  if (sowings.some((sw) => (sw.photos || []).some((ph) => ph?.id === photoId) || (sw.seeds || []).some((s) => s?.photoId === photoId))) return;
  if (profileDoc?.photoId === photoId) return;
  await db.del('photos', photoId);
}

async function loadAll() {
  const v = `${dbVersions.species}.${dbVersions.plants}.${dbVersions.events}.${dbVersions.meta}`;
  const [allSpecies, allPlants, allEvents, allMeta] = await Promise.all([cachedAll('species'), cachedAll('plants'), cachedAll('events'), cachedAll('meta')]);
  const sowings = allMeta.find((m) => m.id === 'sowings')?.items || [];
  Climate.sync(allMeta);
  // Neue Listen, gemeinsame Objekte: Ansichten dürfen sortieren und filtern, aber Objekte nicht verändern
  const species = [...allSpecies];
  // Archivierte Pflanzen zählen für Verlauf, EP und Sammlung, aber nicht mehr für Gießen, Aufgaben und Listen
  const everyPlant = [...allPlants];
  const plants = everyPlant.filter((p) => !p.archived);
  const events = [...allEvents];
  const speciesById = new Map(species.map((s) => [s.id, s]));
  const eventsByPlant = new Map();
  events
    .sort((a, b) => (b.date === a.date ? (b.createdAt || 0) - (a.createdAt || 0) : b.date < a.date ? -1 : 1))
    .forEach((e) => {
      if (!eventsByPlant.has(e.plantId)) eventsByPlant.set(e.plantId, []);
      eventsByPlant.get(e.plantId).push(e);
    });
  species.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { species, plants, allPlants: everyPlant, speciesById, eventsByPlant, sowings, stamp: v };
}

// ---------- Gießlogik

function intervalFor(plant, species, iso) {
  const cut = Cut.cuttingInterval(plant);
  if (cut) return cut;
  const winter = D.isWinter(iso);
  const own = winter ? plant.customWinter : plant.customSummer;
  const base = winter ? species?.waterWinter : species?.waterSummer;
  return num(own) || num(base) || 7;
}

function plantStatus(plant, species, rawEvents, today) {
  if (lacksProfile(plant, species)) {
    const w = (rawEvents || []).find((e) => e.type === 'water' && e.date <= today);
    return { state: 'nodata', last: w ? w.date : null, next: null, daysLeft: 9999, interval: null, fill: 0 };
  }
  // Draußen und nicht überdacht: kräftiger Regen zählt als Gießen
  const events = Out.withRain(plant, rawEvents, today);
  const lastEv = (events || []).find((e) => e.type === 'water' && e.date <= today);
  const rain = lastEv?.rain ? { date: lastEv.date, mm: lastEv.rain } : null;
  if (Twin.applies(plant)) {
    const a = Twin.analyze(plant, species, events, today);
    if (!a.lastWater) return { state: 'unknown', last: null, next: today, daysLeft: 0, interval: a.expectedGap, fill: 0, twin: a };
    const daysLeft = D.diffDays(today, a.due);
    const fill = Math.max(0, Math.min(1, (a.theta - Twin.THR) / (1 - Twin.THR)));
    const state = daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : daysLeft <= 2 ? 'soon' : 'ok';
    return { state, last: a.lastWater, next: a.due, daysLeft, interval: a.expectedGap, fill, twin: a, rain };
  }
  const water = (events || []).filter((e) => e.type === 'water' && e.date <= today);
  const last = water.length ? water[0].date : null;
  if (!last) {
    return { state: 'unknown', last: null, next: today, daysLeft: 0, interval: intervalFor(plant, species, today), fill: 0 };
  }
  const interval = intervalFor(plant, species, last);
  const next = D.addDays(last, interval);
  const daysLeft = D.diffDays(today, next);
  const fill = Math.max(0, Math.min(1, daysLeft / interval));
  const state = daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : daysLeft <= 2 ? 'soon' : 'ok';
  return { state, last, next, daysLeft, interval, fill, rain };
}

function statusText(st, p = null) {
  if (Cut.inWater(p)) {
    if (st.state === 'unknown') return 'Noch kein Wasserwechsel eingetragen';
    if (st.daysLeft === 0) return 'Heute Wasser wechseln';
    return `Wasser wechseln ${D.relativeDue(st.daysLeft)}`;
  }
  if (st.state === 'nodata') return 'Steckbrief fehlt';
  if (st.state === 'unknown') return 'Noch kein Gießen eingetragen';
  if (st.daysLeft === 0) return 'Heute gießen';
  return `Gießen ${D.relativeDue(st.daysLeft)}`;
}

const fmtDow2 = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });

function twinCard(a) {
  const pct = Math.round(a.theta * 100);
  const W = 300;
  const H = 96;
  const pad = 14;
  const bw = (W - pad * 2) / a.curve.length;
  const y = (t) => H - 18 - t * (H - 30);
  const thrY = y(Twin.THR);
  const bars = a.curve.map((p, i) => {
    const h = Math.max(2, (H - 18) - y(p.theta));
    const x = pad + i * bw + 3;
    const dry = p.theta <= Twin.THR + 1e-6;
    const dow = fmtDow2.format(D.parseISO(p.date)).replace('.', '');
    return `<rect class="tw-bar ${dry ? 'is-dry' : ''} ${i === 0 ? 'is-today' : ''}" x="${x.toFixed(1)}" y="${y(p.theta).toFixed(1)}" width="${(bw - 6).toFixed(1)}" height="${h.toFixed(1)}" rx="3"/>
      <text class="tw-dow" x="${(x + (bw - 6) / 2).toFixed(1)}" y="${H - 4}">${i === 0 ? 'Heute' : esc(dow)}</text>
      ${p.sun !== null && p.sun >= 3 ? `<circle class="tw-sun" cx="${(x + (bw - 6) / 2).toFixed(1)}" cy="7" r="${Math.min(5, 1.5 + p.sun / 3).toFixed(1)}"/>` : ''}`;
  }).join('');
  const place = Weather.place();
  const dueTxt = a.due <= D.todayISO() ? 'jetzt' : D.relativeDue(D.diffDays(D.todayISO(), a.due));
  return `<details class="twin-card">
    <summary>
      <span class="tw-moist"><b>${pct} %</b><small>Erdfeuchte</small></span>
      <span class="tw-sum"><b>Erdfeuchte-Vorhersage</b><small>${esc(a.n ? `lernt seit ${a.n} ${a.n === 1 ? 'Rückmeldung' : 'Rückmeldungen'}` : 'aus Gießabstand und Wetter')}</small></span>
      <span class="crow-chev">${icon.chevDown}</span>
    </summary>
    <svg class="tw-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Vorhersage der Erdfeuchte für die nächsten 10 Tage">
      <line class="tw-thr" x1="${pad}" x2="${W - pad}" y1="${thrY.toFixed(1)}" y2="${thrY.toFixed(1)}"/>
      ${bars}
    </svg>
    <p class="tw-legend"><span><i class="tw-key"></i>Feuchte</span><span><i class="tw-key thr"></i>Gießpunkt: obere Erde trocken</span>${Weather.hasData() ? '<span><i class="tw-key sun"></i>Sonnige Tage</span>' : ''}</p>
    <p class="muted small">${esc(Twin.learnedText(a))}</p>
    <p class="muted small">${place && Weather.hasData()
      ? `Rechnet mit dem Wetter in ${esc(place.name)}: Sonnenstunden und Temperatur, je nach Fensterseite. Wetterdaten: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0).`
      : `Noch ohne Wetter. <a href="#/settings?open=twin">Ort festlegen</a>, dann rechnet die App mit Sonne und Temperatur.`}</p>
  </details>`;
}

function coverPhotoId(plant, events) {
  // Selbst gewähltes Titelbild, solange es das Foto noch gibt
  const own = plant.coverPhotoId;
  if (own && (own === plant.photoId || (events || []).some((e) => e.photoId === own))) return own;
  if (plant.photoId) return plant.photoId;
  const withPhoto = (events || []).find((e) => e.photoId);
  return withPhoto ? withPhoto.photoId : null;
}

function initials(name) {
  return esc((name || '?').trim().slice(0, 1).toUpperCase());
}

// ---------- Kleine Bausteine

function topBar({ backTo, backLabel = 'Zurück', title = '', action = '' }) {
  return `<header class="bar">
    ${backTo ? `<a class="bar-back" href="#${esc(backTo)}">${icon.back}<span>${esc(backLabel)}</span></a>` : '<span></span>'}
    <span class="bar-title">${esc(title)}</span>
    <span class="bar-action">${action}</span>
  </header>`;
}

// Wasserstand als Ring um ein rundes Bild (2.17.0); Umfang bei r = 34: 213,6
export function ringSvg(fill) {
  const off = (213.6 * (1 - Math.max(0, Math.min(1, fill || 0)))).toFixed(1);
  return `<svg class="ring-svg" viewBox="0 0 74 74" aria-hidden="true"><circle class="ring-track" cx="37" cy="37" r="34"/><circle class="ring-val" cx="37" cy="37" r="34" style="stroke-dashoffset:${off}"/></svg>`;
}

function gauge(fill, state, extraClass = '') {
  return `<span class="gauge ${extraClass} is-${state}" style="--fill:${fill.toFixed(3)}"><i></i></span>`;
}

const joinLines = (...parts) => parts.filter(Boolean).join('\n');


// Kurzfassung aus einem längeren Text: erster Satzteil, höchstens ~30 Zeichen
function shortText(text, max = 30) {
  const t = String(text || '').trim();
  if (!t) return '';
  let first = t.split(/[.;:\n(]/)[0].trim() || t;
  if (first.length <= max) return first;
  first = first.slice(0, max);
  const cut = first.lastIndexOf(' ');
  return `${(cut > 12 ? first.slice(0, cut) : first).replace(/[,\s]+$/, '')} …`;
}

// Pflegezeilen: { icon, label, short, body }
function careRows(sp, plant = null, water = null) {
  const sh = sp.short || {};
  const rows = [];
  if (water) {
    rows.push({
      icon: icon.drop,
      label: 'Gießen',
      short: water.summer === water.winter ? `Alle ${water.summer} Tage` : `Alle ${water.summer} / ${water.winter} Tage`,
      body: joinLines(
        `Sommer alle ${water.summer} Tage, Winter alle ${water.winter} Tage${water.own ? ' (eigene Werte)' : ''}.`,
        water.amount ? `Menge pro Gießgang: ${water.amount.label}. ${Water.amountNote(water.amount)}` : '',
        water.reason,
        sp.waterMethod,
        sp.waterType ? `Wasser: ${sp.waterType}` : '',
      ),
    });
  }
  const add = (ic, label, shortVal, body) => { if (shortVal || body) rows.push({ icon: ic, label, short: shortVal || shortText(body), body }); };
  if (plant) {
    const ctx = plant.context || {};
    const shortPlace = [ctx.windowDir ? ctxLabel('windowDir', ctx.windowDir) : '', ctx.distance ? ctxLabel('distance', ctx.distance) : ''].filter(Boolean).join(', ');
    rows.push({
      icon: icon.window,
      label: 'Platz',
      short: shortPlace || 'nicht angegeben',
      body: joinLines(
        plant.location ? `Raum: ${plant.location}` : '',
        ctx.windowDir ? `Fenster: ${ctx.windowDir}` : 'Fensterrichtung: nicht angegeben',
        ctx.distance ? `Abstand: ${ctx.distance}` : '',
        ctx.heating ? `Heizung: ${ctx.heating}` : '',
        ctx.potSize ? `Topf: ${ctx.potSize}${ctx.potMaterial ? `, ${ctx.potMaterial}` : ''}` : (ctx.potMaterial ? `Topf: ${ctx.potMaterial}` : ''),
        'Die KI richtet sich nach diesen Angaben. Ändern kannst du sie unter „Bearbeiten“.',
      ),
    });
  }
  add(icon.sun, 'Licht', sh.light || sp.light, joinLines(sp.light, sp.lightDetail));
  add(icon.thermo, 'Temperatur', sh.temp || sp.tempIdeal, joinLines(sp.tempIdeal ? `Ideal ${sp.tempIdeal}` : '', Number.isFinite(sp.tempMinC) ? `Nicht unter ${sp.tempMinC} °C` : ''));
  add(icon.mist, 'Luftfeuchte', sh.humidity, sp.humidity);
  add(icon.layers, 'Erde', plant?.soil ? shortText(plant.soil) : (sh.soil || shortText(sp.soil)),
    joinLines(plant?.soil ? `Aktuell: ${plant.soil}` : '', sp.soil && sp.soil !== plant?.soil ? `Empfohlen: ${sp.soil}` : ''));
  add(icon.bottle, 'Düngen', D.monthsShort(sp.fertilizeMonths) || sh.fertilize, joinLines(D.monthsText(sp.fertilizeMonths), sp.fertilizeDetail));
  add(icon.pot, 'Umtopfen', D.monthsShort(sp.repotMonths) || sh.repot, joinLines(D.monthsText(sp.repotMonths), sp.repotSigns));
  add(icon.scissors, 'Vermehrung', sh.propagation, joinLines(sp.propagation, D.monthsText(sp.propagationMonths) ? `Beste Zeit: ${D.monthsText(sp.propagationMonths)}` : ''));
  if (plant?.id && !Cut.isActiveCutting(plant) && rows.length && rows[rows.length - 1].label === 'Vermehrung') {
    rows[rows.length - 1].link = { href: `/plant/${plant.id}/ableger`, text: 'Schritt-für-Schritt-Anleitung' };
  }
  add(icon.alert, 'Giftig', sh.toxicity, sp.toxicity);
  if (sp.problems) {
    const n = String(sp.problems).split('\n').filter(Boolean).length;
    rows.push({ icon: icon.bug, label: 'Probleme', short: n > 1 ? `${n} typische` : shortText(sp.problems), body: sp.problems });
  }
  add(icon.spark, 'Profi-Tipps', '', sp.notes);
  if (plant?.notes) add(icon.note, 'Notizen', '', plant.notes);
  return rows;
}

// Platz einer Pflanze (Fenster, Abstand, Heizung, Topf) als Text
const PLACE_KEYS = ['windowDir', 'distance', 'heating'];
const POT_KEYS = ['potSize', 'potMaterial'];
const ctxLabel = (key, val) => {
  const q = CONTEXT_QUESTIONS.find(([k]) => k === key);
  const hit = q && q[2].find(([, v]) => v === val);
  return hit ? hit[0] : (val || '');
};
function placeText(ctx = {}, location = '') {
  return [
    location,
    ctx.windowDir ? `Fenster ${ctx.windowDir}` : '',
    ctx.distance || '',
    ctx.heating || '',
  ].filter(Boolean).join(', ');
}

const careAccordion = (rows) => `<div class="crows">${rows.map((r) => `<details class="crow">
    <summary><span class="crow-k">${r.icon}<span>${esc(r.label)}</span></span><span class="crow-v">${esc(r.short)}</span><span class="crow-chev">${icon.chevDown}</span></summary>
    <div class="crow-body">${esc(r.body)}${r.link ? `<a class="crow-link" href="#${esc(r.link.href)}">${esc(r.link.text)}${icon.chevron}</a>` : ''}</div>
  </details>`).join('')}</div>`;

function healthCard(h, { compact = false } = {}) {
  if (!h) return '';
  return `<div class="health is-${esc(h.status)}">
    <p class="health-head"><span class="health-pill">${esc(HEALTH_LABEL[h.status] || h.status)}</span>${h.summary ? `<span class="health-summary">${esc(h.summary)}</span>` : ''}</p>
    ${h.issues?.length ? `<div class="issues">${h.issues.map((i) => `<details class="issue">
      <summary><span>${esc(i.problem)}</span><span class="crow-chev">${icon.chevDown}</span></summary>
      <div class="issue-body">
        ${i.cause ? `<p class="issue-line"><span>Ursache</span>${esc(i.cause)}</p>` : ''}
        ${i.action ? `<p class="issue-line"><span>Tun</span>${esc(i.action)}</p>` : ''}
      </div>
    </details>`).join('')}</div>` : ''}
    ${h.nextSteps?.length && !compact ? `<ol class="steps">${h.nextSteps.map((st) => `<li>${esc(st)}</li>`).join('')}</ol>` : ''}
  </div>`;
}

function emptyState(text, href, label) {
  return `<div class="empty">
    <div class="empty-art">${emptyArt}</div>
    <p>${text}</p>
    <a class="btn primary" href="#${href}">${esc(label)}</a>
  </div>`;
}

// ---------- Ansicht: Startseite

let pendingFill = null;

const HOME_PREF_KEY = 'pflanzen.home';
function homePrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(HOME_PREF_KEY) || '{}');
    // Seit 2.17.0 sind Kreise mit Wasserstand-Ring die Standardansicht
    return { group: p.group === 'room' ? 'room' : 'due', layout: ['grid', 'list'].includes(p.layout) ? p.layout : 'rings' };
  } catch { return { group: 'due', layout: 'rings' }; }
}
function setHomePrefs(p) {
  try { localStorage.setItem(HOME_PREF_KEY, JSON.stringify(p)); } catch { /* egal */ }
}

// Ob eine Pflanze in Gießrunde und Fälligkeiten zählt
// Steckbrief fehlt: Art ohne Pflegewerte (z. B. aus einer eingefügten Liste) und keine eigenen Abstände.
// Solche Pflanzen erinnern nicht ans Gießen, bis der Steckbrief ergänzt ist.
function lacksProfile(plant, species) {
  return !!species?.incomplete && !num(plant?.customSummer) && !Cut.isActiveCutting(plant);
}
function needsWater(p, sp) { return !p.archived && !lacksProfile(p, sp); }

// Sorte in deutschen einfachen Anführungszeichen hinter der Art, z. B. Heidelbeere ‚Bluecrop‘
// Steckt die Sorte schon im eigenen Namen der Pflanze, nicht doppelt nennen
export const withVariety = (name, p) => [name, p?.variety && !String(p.name || '').toLowerCase().includes(p.variety.toLowerCase()) ? `‚${p.variety}‘` : ''].filter(Boolean).join(' ');
const cleanVariety = (x) => String(x || '').trim().replace(/^['‘’‚"„“`´]+|['‘’‚"„“`´]+$/g, '').trim().slice(0, 60);
// Drinnen oder draußen, für Formulare
function whereField(out, covered) {
  return `<fieldset class="seg-group where-field"><legend>Standort</legend>
      <div class="seg">
        <button type="button" class="seg-btn" data-where-set="in" aria-pressed="${!out}">Drinnen</button>
        <button type="button" class="seg-btn" data-where-set="out" aria-pressed="${!!out}">Draußen</button>
      </div>
    </fieldset>
    <label class="look-line check-line covered-line" ${out ? '' : 'hidden'}><span class="look-k">Überdacht<small>Kein Regen, z. B. Balkon unter dem Dach. Sonst zählt kräftiger Regen als Gießen.</small></span><input type="checkbox" class="switch" name="covered" ${covered ? 'checked' : ''}></label>`;
}
function bindWhereField(root, start) {
  let out = !!start;
  root.querySelectorAll('[data-where-set]').forEach((b) => b.addEventListener('click', () => {
    out = b.dataset.whereSet === 'out';
    root.querySelectorAll('[data-where-set]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    const cov = root.querySelector('.covered-line');
    if (cov) cov.hidden = !out;
  }));
  return () => ({ outdoor: out, covered: out && !!root.querySelector('input[name="covered"]')?.checked });
}
function applyWhere(record, w) {
  if (w.outdoor) record.outdoor = true; else delete record.outdoor;
  if (w.outdoor && w.covered) record.covered = true; else delete record.covered;
}

const rowMeta = (p, sp, group) => [
  Cut.isActiveCutting(p) ? `Ableger, ${Cut.STAGES[p.cutting.stage]}` : withVariety(sp?.name, p),
  group === 'room' ? '' : p.location || (Out.isOut(p) ? 'draußen' : ''),
].filter(Boolean).join(', ');
const waterLabel = (p) => (Cut.inWater(p) ? 'Wasserwechsel eintragen' : 'Gießen eintragen');

function tileStatus(st, p) {
  if (st.state === 'nodata') return 'Steckbrief fehlt';
  if (st.state === 'unknown') return Cut.inWater(p) ? 'Wasser wechseln' : 'Noch nie gegossen';
  if (st.daysLeft < 0) return `${-st.daysLeft} ${st.daysLeft === -1 ? 'Tag' : 'Tage'} überfällig`;
  if (st.daysLeft === 0) return Cut.inWater(p) ? 'Heute Wasser wechseln' : 'Heute gießen';
  const r = D.relativeDue(st.daysLeft);
  return r.charAt(0).toUpperCase() + r.slice(1);
}

async function viewHome(urls) {
  const [data] = await Promise.all([loadAll(), Focus.ready()]);
  const today = D.todayISO();
  const winter = D.isWinter(today);

  const pr = Progress.computeProgress(data, today);
  const cards = Look.getHomeCards();
  // Jahreszeit als eine Zeile unter dem Datum statt eigener Karte
  const seasonLine = data.plants.length && !cards.hidden.includes('season') ? `<p class="season-line">${esc(seasonInfo(today).short)}</p>` : '';
  // Kopf: Datum klein, darunter groß „Heute“ und wie viele Pflanzen Wasser brauchen (2.17.0)
  const meBtn = await Progress.meButton(urls, pr);
  const homeHead = (title, sub) => `<header class="hero home-hero">
    <div class="hh-text">
      <p class="hero-date">${esc(D.formatLong(today))}</p>
      <h1 class="display">${esc(title)}</h1>
      ${sub ? `<p class="hero-sub">${esc(sub)}</p>` : ''}
    </div>
    <div class="hero-actions">
      ${meBtn}
      ${data.plants.length ? `<a class="round-btn" href="#/plant/scan" aria-label="Pflanze hinzufügen">${icon.plus}</a>` : ''}
    </div>
  </header>${seasonLine}`;
  const head = homeHead('Pflanzen', '');

  const friendsHtml = cards.hidden.includes('friends') ? '' : await Friends.homeCard(urls).catch(() => '');
  if (!data.plants.length) {
    return {
      html: Look.seasonFx() + head + friendsHtml + `<div class="empty">
        <div class="empty-art">${emptyArt}</div>
        <p>Mach ein Foto deiner ersten Pflanze. Die KI erkennt die Art und stellt dir einen Pflegeplan zusammen.</p>
        <a class="btn primary" href="#/plant/scan">${icon.camera}<span>Pflanze per Foto hinzufügen</span></a>
        <a class="text-link" href="#/sow/new?back=/">Oder Samen aussäen</a>
        <a class="text-link" href="#/plant/new">Ohne KI von Hand anlegen</a>
        <a class="text-link" href="#/plant/list">Viele Pflanzen? Liste einfügen</a>
        ${data.allPlants.length ? `<a class="text-link" href="#/archive">Archiv ansehen</a>` : ''}
      </div>`,
      bind() { Sow.bindSowButtons(app); Friends.bindHome(app); meHint(); },
    };
  }

  const items = await Promise.all(data.plants.map(async (p) => {
    const sp = data.speciesById.get(p.speciesId);
    const evs = data.eventsByPlant.get(p.id) || [];
    const st = plantStatus(p, sp, evs, today);
    const cid = coverPhotoId(p, evs);
    const img = await photoUrl(cid, 'thumb', urls);
    return { p, sp, st, img, pos: Focus.style(cid) };
  }));

  const prefs = homePrefs();
  // Drinnen und Draußen als zwei Reiter, wenn es beides gibt (in den Einstellungen zusammenlegbar)
  const outItems = items.filter((i) => Out.isOut(i.p));
  const split = outItems.length > 0 && outItems.length < items.length && Out.splitOn();
  const where = split ? Out.tab() : null;
  const shown = split ? items.filter((i) => Out.isOut(i.p) === (where === 'out')) : items;
  const isDue = (i) => ['overdue', 'today', 'unknown'].includes(i.st.state);
  const due = shown.filter(isDue);
  const soon = shown.filter((i) => i.st.state === 'soon');
  const later = shown.filter((i) => i.st.state === 'ok');
  const noData = shown.filter((i) => i.st.state === 'nodata').sort((a, b) => a.p.name.localeCompare(b.p.name, 'de'));
  const whereTabs = split ? `<div class="ptabs where-tabs" role="tablist" aria-label="Drinnen oder draußen">${[['in', 'Drinnen', items.length - outItems.length], ['out', 'Draußen', outItems.length]].map(([k, l, n]) => {
    const dueHere = items.filter((i) => Out.isOut(i.p) === (k === 'out') && isDue(i)).length;
    return `<button type="button" role="tab" class="ptab" data-where="${k}" aria-selected="${where === k}">${l} <span class="count">${n}</span>${dueHere && where !== k ? `<span class="tab-dot" aria-label="${dueHere} fällig"></span>` : ''}</button>`;
  }).join('')}</div>` : '';
  const byDue = (a, b) => a.st.daysLeft - b.st.daysLeft || a.p.name.localeCompare(b.p.name, 'de');
  [due, soon, later].forEach((g) => g.sort(byDue));

  const row = ({ p, sp, st, img, pos }) => `<li class="row is-${st.state}">
    <a class="row-link" href="#/plant/${esc(p.id)}">
      <span class="thumb">${img ? `<img src="${img}" alt=""${pos}>` : `<span class="thumb-fig">${Progress.figureFor(pr.byPlant.get(p.id), sp)}</span>`}</span>
      <span class="row-text">
        <span class="row-name">${esc(p.name)}</span>
        <span class="row-meta">${esc(rowMeta(p, sp, prefs.group))}</span>
        <span class="row-due">${esc(statusText(st, p))}</span>
      </span>
    </a>
    <button class="water-btn" type="button" data-water="${esc(p.id)}" aria-label="${esc(waterLabel(p))}: ${esc(p.name)}">
      ${gauge(st.fill, st.state)}
    </button>
  </li>`;

  const tile = ({ p, sp, st, img, pos }) => `<li class="tile is-${st.state}">
    <a class="tile-link" href="#/plant/${esc(p.id)}">
      <span class="tile-img">${img ? `<img src="${img}" alt=""${pos}>` : `<span class="thumb-fig">${Progress.figureFor(pr.byPlant.get(p.id), sp)}</span>`}</span>
      <span class="tile-name">${esc(p.name)}</span>
      <span class="tile-due">${esc(tileStatus(st, p))}</span>
    </a>
    <button class="tile-water" type="button" data-water="${esc(p.id)}" aria-label="${esc(waterLabel(p))}: ${esc(p.name)}">${gauge(st.fill, st.state, 'mini')}</button>
  </li>`;

  // Kreise: rundes Foto, der Ring darum ist der Wasserstand
  const ring = ({ p, sp, st, img, pos }) => `<li class="ring-item is-${st.state}">
    <a class="ring-link" href="#/plant/${esc(p.id)}" aria-label="${esc(`${p.name}: ${statusText(st, p)}`)}">
      <span class="ring">${ringSvg(st.state === 'nodata' ? 0 : st.fill)}${img ? `<img src="${img}" alt=""${pos}>` : `<span class="ring-fig">${Progress.figureFor(pr.byPlant.get(p.id), sp)}</span>`}</span>
      <span class="ring-name">${esc(p.name)}</span>
    </a>
  </li>`;

  const list = (arr) => (prefs.layout === 'rings'
    ? `<ul class="rings">${arr.map(ring).join('')}</ul>`
    : prefs.layout === 'grid'
      ? `<ul class="tiles">${arr.map(tile).join('')}</ul>`
      : `<ul class="rows">${arr.map(row).join('')}</ul>`);

  const group = (title, arr) => (arr.length ? `<section class="group">
    <h2 class="group-title">${esc(title)} <span class="count">${arr.length}</span>${prefs.group === 'room' ? Climate.badge(title) : ''}</h2>
    ${list(arr)}
  </section>` : '');

  let groupsHtml;
  if (prefs.group === 'room') {
    const rooms = new Map();
    shown.forEach((i) => {
      const key = (i.p.location || '').trim() || 'Ohne Raum';
      if (!rooms.has(key)) rooms.set(key, []);
      rooms.get(key).push(i);
    });
    groupsHtml = [...rooms.entries()]
      .sort(([a], [b]) => (a === 'Ohne Raum') - (b === 'Ohne Raum') || a.localeCompare(b, 'de'))
      .map(([room, arr]) => group(room, arr.sort(byDue)))
      .join('');
  } else if (prefs.layout === 'rings') {
    // Fällige stehen oben groß; hier alle in einer Reihe nach Fälligkeit
    const all = [...due, ...soon, ...later];
    groupsHtml = all.length ? `<section class="group rings-group"><ul class="rings">${all.map(ring).join('')}</ul></section>` : '';
  } else {
    groupsHtml = group('Heute gießen', due) + group('In den nächsten Tagen', soon) + group('Später', later);
  }
  // Pflanzen ohne Steckbrief: eigene Gruppe am Ende (in der Raum-Ansicht stehen sie bei ihrem Raum)
  if (noData.length && prefs.group !== 'room') {
    groupsHtml += `<section class="group nodata-group">
      <h2 class="group-title">Steckbrief fehlt <span class="count">${noData.length}</span></h2>
      <p class="muted small group-note">Diese Pflanzen erinnern noch nicht ans Gießen.${AI.hasKey() ? ' Die KI kann die Steckbriefe ergänzen.' : ''}</p>
      ${Bulk.fillButton(noData.map((i) => i.sp))}
      ${list(noData)}
    </section>`;
  }

  // Heute: die fälligen Pflanzen als große Fotos zum Durchwischen, mit Tropfen zum Gießen
  const heroImgs = new Map();
  for (const i of due) {
    const cid = coverPhotoId(i.p, data.eventsByPlant.get(i.p.id) || []);
    heroImgs.set(i.p.id, cid ? await photoUrl(cid, 'cover', urls) : null);
  }
  const heroCard = ({ p, sp, st, pos }) => {
    const img = heroImgs.get(p.id);
    return `<li class="th-card is-${st.state} ${img ? 'has-img' : 'no-img'}">
      <a class="th-link" href="#/plant/${esc(p.id)}" aria-label="${esc(p.name)} öffnen">${img ? `<img src="${img}" alt=""${pos}>` : `<span class="th-fig">${Progress.figureFor(pr.byPlant.get(p.id), sp)}</span>`}</a>
      <div class="th-info"><span class="th-chip">${esc(tileStatus(st, p))}</span><span class="th-name">${esc(p.name)}</span></div>
      <button class="th-water" type="button" data-water="${esc(p.id)}" aria-label="${esc(waterLabel(p))}: ${esc(p.name)}">${icon.dropFilled}</button>
    </li>`;
  };
  const nextUp = [...soon, ...later][0];
  // Ist nirgends etwas fällig, sagt das der Titel („Alles versorgt“); dann kein zweiter Satz darunter
  const dueAll = items.filter(isDue).length;
  const nextAll = items.filter((i) => i.st.state === 'soon' || i.st.state === 'ok').sort(byDue)[0];
  const roundBtn = !dueAll ? '' : due.length
    ? `<section class="today"><ul class="th-cards">${due.map(heroCard).join('')}</ul>
      ${due.length > 1 ? `<a class="round-start" href="#/round${split ? `?where=${where}` : ''}">${icon.drop}<span>${split ? `Gießrunde ${where === 'out' ? 'draußen' : 'drinnen'}` : 'Gießrunde starten'}</span><span class="badge">${due.length}</span></a>` : ''}</section>`
    : `<section class="today is-calm"><p class="calm">${where === 'out' ? 'Draußen' : 'Drinnen'} ist alles versorgt.</p>
      ${nextUp ? `<p class="calm-next">Als Nächstes: ${esc(nextUp.p.name)} ${esc(D.relativeDue(nextUp.st.daysLeft))}</p>` : ''}</section>`;
  const tools = `<div class="home-tools">
    <div class="mini-seg" role="group" aria-label="Sortierung">
      <button type="button" data-pref="group" data-v="due" aria-pressed="${prefs.group === 'due'}">Fällig</button>
      <button type="button" data-pref="group" data-v="room" aria-pressed="${prefs.group === 'room'}">Räume</button>
    </div>
    <div class="mini-seg icons" role="group" aria-label="Ansicht">
      <button type="button" data-pref="layout" data-v="rings" aria-pressed="${prefs.layout === 'rings'}" aria-label="Kreise"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="8" cy="8" r="4"/><circle cx="16" cy="8" r="4"/><circle cx="8" cy="16" r="4"/><circle cx="16" cy="16" r="4"/></svg></button>
      <button type="button" data-pref="layout" data-v="list" aria-pressed="${prefs.layout === 'list'}" aria-label="Liste">${icon.list}</button>
      <button type="button" data-pref="layout" data-v="grid" aria-pressed="${prefs.layout === 'grid'}" aria-label="Regal">${icon.grid}</button>
    </div>
  </div>`;

  const lb = Backup.lastBackup();
  const bk = backupAmpelInfo(data.allPlants, data.events);
  const friendsUnsaved = bk.friendsUnsaved;
  // Erst nach einer Woche an die erste Sicherung erinnern, vorher gibt es kaum etwas zu verlieren
  const firstAt = Math.min(...data.allPlants.map((p) => p.createdAt || Date.now()));
  const settled = Date.now() - firstAt >= 7 * 864e5;
  const backupDue = (bk.days === null && settled) || bk.days >= 30 || bk.newCount >= 15 || friendsUnsaved;
  const msg = friendsUnsaved
    ? 'Neue Freunde sind noch nicht in deiner Sicherung.'
    : bk.days === null
      ? 'Noch keine Datensicherung.'
      : bk.days >= 30 && bk.newCount > 0
        ? `Letzte Sicherung vor ${bk.days} Tagen (${bk.newCount} neue Einträge).`
        : bk.days >= 30
          ? `Letzte Sicherung vor ${bk.days} Tagen.`
          : `${bk.newCount} neue Einträge seit der letzten Sicherung.`;
  const backupHint = backupDue
    ? `<a class="hint-bar" href="#/settings?open=backup">${icon.download}<span>${esc(msg)} Mit 1 Tipp sichern</span></a>`
    : '';

  const aiHint = AI.hasKey() ? '' : `<a class="hint-bar is-ai" href="#/settings?open=ai">${icon.scan}<span>KI noch nicht eingerichtet. Jetzt einrichten</span></a>`;
  // Frost für Pflanzen draußen: wichtiger als alles andere
  const frosty = items.map((i) => ({ i, f: Out.frostFor(i.p, i.sp, today) })).filter((x) => x.f);
  const frostHint = frosty.length ? (() => {
    const first = frosty.reduce((a, b) => (b.f.date < a.f.date || (b.f.date === a.f.date && b.f.tmin < a.f.tmin) ? b : a));
    const n = frosty.length;
    return `<button type="button" class="hint-bar is-frost" ${split ? 'data-where="out"' : ''}>${icon.alert}<span><b>Frost ${esc(Out.nightText(first.f.date, today))}: bis ${esc(Out.deg(first.f.tmin))}.</b> ${n === 1 ? `${esc(first.i.p.name)} draußen` : `${n} Pflanzen draußen`} reinholen oder abdecken.</span></button>`;
  })() : '';
  // Höchstens ein Hinweis auf einmal: Frost, neue Freunde sichern, dann KI, dann Sicherung
  const hint = frostHint || (friendsUnsaved ? backupHint : aiHint || backupHint);
  // Gieß-Tipp nur, bis man es ein paar Mal gemacht hat
  let waterCount = 0;
  for (const evs of data.eventsByPlant.values()) waterCount += evs.filter((e) => e.type === 'water' && !e.estimated).length;

  const parts = {
    season: () => '',
    month: () => monthCard(monthTasks(data.plants, data.speciesById, today, pr), today),
    tasks: () => Tasks.tasksCard(Tasks.computeTasks(data, pr, today)),
    settle: () => Settle.homeCard(data.plants, data.eventsByPlant, today),
    friends: () => friendsHtml,
    round: () => whereTabs + roundBtn,
    plants: () => (cards.hidden.includes('round') ? whereTabs : '')
      + `<div class="plants-head"><h2 class="group-title">Alle Pflanzen <span class="count">${shown.length}</span></h2>${tools}</div>` + groupsHtml,
    stats: () => statsCard(computeStats(data, today)),
    tip: () => (waterCount < 3 ? `<p class="hint-small">${prefs.layout === 'rings' ? 'Tipp auf den Tropfen, um Gießen für heute einzutragen.' : 'Tipp auf den Wasserstand, um Gießen für heute einzutragen.'}</p>` : ''),
  };
  const html = Look.seasonFx()
    + (dueAll
      ? homeHead('Heute', `${dueAll} ${dueAll === 1 ? 'Pflanze braucht' : 'Pflanzen brauchen'} Wasser`)
      : homeHead('Alles versorgt', nextAll ? `Als Nächstes: ${nextAll.p.name} ${D.relativeDue(nextAll.st.daysLeft)}` : ''))
    + hint
    + cards.order.filter((k) => !cards.hidden.includes(k)).map((k) => parts[k]()).join('')
    + `<p class="home-links">${data.allPlants.length > data.plants.length ? `<a class="text-link" href="#/archive">${icon.archive}<span>Archiv, ${data.allPlants.length - data.plants.length}</span></a>` : ''}<a class="text-link home-custom" href="#/settings?open=look">Startseite anpassen</a></p>`;

  return {
    html,
    bind() {
      Tasks.bindTaskButtons(app);
      Sow.bindSowButtons(app);
      meHint();
      Settle.bindHome(app, data);
      Friends.bindHome(app);
      Bulk.bindFill(app);
      app.querySelectorAll('[data-pref]').forEach((b) => b.addEventListener('click', () => {
        setHomePrefs({ ...homePrefs(), [b.dataset.pref]: b.dataset.v });
        render();
      }));
      app.querySelectorAll('[data-where]').forEach((b) => b.addEventListener('click', () => {
        Out.setTab(b.dataset.where);
        render();
      }));
      if (pendingFill) {
        const btn = app.querySelector(`[data-water="${CSS.escape(pendingFill)}"] .gauge`);
        pendingFill = null;
        if (btn && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const target = btn.style.getPropertyValue('--fill');
          btn.classList.add('no-anim');
          btn.style.setProperty('--fill', '0');
          btn.getBoundingClientRect();
          btn.classList.remove('no-anim');
          requestAnimationFrame(() => btn.style.setProperty('--fill', target));
        }
      }
    },
  };
}

// Was steht diesen Monat an? Aus den Monatsangaben der Arten.
function monthTasks(plants, speciesById, today, pr) {
  const month = Number(today.slice(5, 7));
  const has = (arr) => Array.isArray(arr) && arr.includes(month);
  const rows = { fertilize: [], repot: [], propagate: [], pause: [] };
  for (const p of plants) {
    if (Cut.isActiveCutting(p)) continue;
    const sp = speciesById.get(p.speciesId) || {};
    // Gleiche Regeln wie bei den Aufgaben: keine Düngung kurz nach dem Umtopfen oder in der Eingewöhnung
    const lastRepot = pr.byPlant.get(p.id)?.last.repot || null;
    const ownPause = !!p.fertilizePauseUntil && p.fertilizePauseUntil >= today;
    const paused = ownPause || (lastRepot && D.diffDays(lastRepot, today) < 42) || Settle.fertilizePaused(p, today);
    if (has(sp.fertilizeMonths)) rows[paused ? 'pause' : 'fertilize'].push(p.name);
    else if (ownPause) rows.pause.push(p.name);
    // Wer in den letzten Monaten umgetopft wurde, muss nicht schon wieder
    if (has(sp.repotMonths) && !(lastRepot && D.diffDays(lastRepot, today) < 180)) rows.repot.push(p.name);
    if (has(sp.propagationMonths)) rows.propagate.push(p.name);
  }
  return rows;
}

const nameList = (names, max = 3) => (names.length <= max
  ? names.join(', ')
  : `${names.slice(0, max).join(', ')} und ${names.length - max} weitere`);

function monthCard(tasks, today) {
  const items = [
    [icon.bottle, 'Düngen', tasks.fertilize],
    [icon.pot, 'Umtopfen prüfen', tasks.repot],
    [icon.scissors, 'Ableger möglich', tasks.propagate],
    [icon.alert, 'Düngepause', tasks.pause],
  ].filter(([, , n]) => n.length);
  if (!items.length) return '';
  return `<section class="month-card">
    <h2 class="month-title">Im ${esc(D.MONTH_NAMES[Number(today.slice(5, 7)) - 1])}</h2>
    <ul>${items.map(([ic, label, names]) => `<li><span class="m-ic">${ic}</span><span class="m-body"><span class="m-k">${esc(label)}<span class="m-n">${names.length}</span></span><span class="m-v">${esc(nameList(names))}</span></span></li>`).join('')}</ul>
  </section>`;
}

async function markMoist(plantId, btn) {
  if (btn) btn.disabled = true;
  try {
    const plant = await db.get('plants', plantId);
    if (!plant) return;
    const ev = { id: uid(), plantId, type: 'soilcheck', moisture: 'feucht', date: D.todayISO(), note: '', photoId: null, createdAt: Date.now() };
    await db.put('events', ev);
    requestPersistence();
    await render();
    toast(`Gemerkt: ${plant.name} ist noch feucht`, {
      label: 'Rückgängig',
      run: async () => { await db.del('events', ev.id); render(); },
    });
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function quickWater(plantId, btn) {
  if (btn) btn.disabled = true;
  try {
    const plant = await db.get('plants', plantId);
    if (!plant) return;
    const ev = { id: uid(), plantId, type: 'water', date: D.todayISO(), note: '', photoId: null, createdAt: Date.now() };
    await db.put('events', ev);
    requestPersistence();
    pendingFill = plantId;
    await render();
    toast(`${Cut.inWater(plant) ? 'Wasserwechsel' : 'Gießen'} eingetragen: ${plant.name}`, {
      label: 'Rückgängig',
      run: async () => { await db.del('events', ev.id); render(); },
    });
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ---------- Ansicht: Pflanze

let plantTab = 'care';
// Einsteiger: „Alles anzeigen“ gilt nur für diese eine Pflanze, bis man sie verlässt
let showAllFor = null;

async function viewPlant(urls, id) {
  await Focus.ready();
  const plant = await db.get('plants', id);
  if (!plant) return { redirect: '/' };
  Climate.sync(await cachedAll('meta'));
  const species = await db.get('species', plant.speciesId);
  const events = ((await db.byIndex('events', 'plantId', id)) || [])
    .sort((a, b) => (b.date === a.date ? (b.createdAt || 0) - (a.createdAt || 0) : b.date < a.date ? -1 : 1));
  const today = D.todayISO();
  const st = plantStatus(plant, species, events, today);
  const prog = Progress.plantProgress(plant, species, events, today);
  if (showAllFor && showAllFor !== id) showAllFor = null;
  const simpleView = Mode.simple() && showAllFor !== id;
  const allPlants = await db.all('plants');
  const parent = plant.parentId ? allPlants.find((x) => x.id === plant.parentId) : null;
  const children = allPlants.filter((x) => x.parentId === plant.id);
  const photoCount = plantPhotos(plant, events).length;
  const coverId = coverPhotoId(plant, events);
  const social = await Share.getSocial();
  const sharedNow = social.share.enabled && !plant.archived && Share.isShared(plant, social.share);
  const thumb = await photoUrl(coverId, 'thumb', urls);
  const full = coverId ? await photoUrl(coverId, 'cover', urls) : null;

  const ownSummer = num(plant.customSummer);
  const ownWinter = num(plant.customWinter);
  const water = {
    summer: ownSummer || num(species?.waterSummer) || 7,
    winter: ownWinter || num(species?.waterWinter) || 7,
    own: !!(ownSummer || ownWinter),
    reason: plant.intervalReason,
    amount: Water.waterAmount(plant, species, today),
  };
  if (Cut.isActiveCutting(plant)) {
    const ci = Cut.cuttingInterval(plant);
    Object.assign(water, { summer: ci, winter: ci, own: false, reason: Cut.inWater(plant) ? 'Ableger im Wasser: Wasser wechseln statt gießen.' : 'Ableger: Erde gleichmäßig feucht halten.' });
  }

  const lastWaterEv = events.find((e) => e.type === 'water' && e.date <= today);
  const guessed = !!lastWaterEv?.estimated && lastWaterEv.date === st.last;
  const nextLine = st.state === 'nodata' ? ''
    : st.state === 'unknown'
    ? 'Trag das letzte Gießen ein, dann wird der Termin berechnet.'
    : `${st.daysLeft < 0 ? 'Fällig seit' : 'Nächstes Mal'} ${D.formatShort(st.next)}, ${st.rain ? `zuletzt Regen ${D.relativePast(D.diffDays(st.rain.date, today))} (${String(st.rain.mm).replace('.', ',')} mm)` : guessed ? 'geschätzt aus der Fingerprobe beim Kauf' : `zuletzt ${D.relativePast(D.diffDays(st.last, today))}`}`;

  const lastOf = (type) => events.find((e) => e.type === type);
  const lastCheck = events.find((e) => e.type === 'check' && e.health);
  // Höchstens drei Merkmale oben: Warnungen zuerst, Nebensachen stehen im Verlauf
  const frost = Out.frostFor(plant, species, today);
  const chips = [
    frost ? ['is-pest', `Frost ${Out.nightText(frost.date, today)}: bis ${Out.deg(frost.tmin)}`] : null,
    lastOf('pest') && D.diffDays(lastOf('pest').date, today) <= 30 ? ['is-pest', `Schädlinge ${D.relativePast(D.diffDays(lastOf('pest').date, today))}`] : null,
    Household.affected(`${species?.toxicity || ''} ${species?.short?.toxicity || ''}`).length ? ['is-pest', `Giftig für ${Household.label(Household.affected(`${species?.toxicity || ''} ${species?.short?.toxicity || ''}`))}`] : null,
    lastCheck ? [`is-${lastCheck.health.status}`, HEALTH_LABEL[lastCheck.health.status]] : null,
    plant.fertilizePauseUntil && plant.fertilizePauseUntil >= today ? ['', `Düngepause bis ${D.formatDayMonth(plant.fertilizePauseUntil)}`] : null,
    sharedNow ? ['is-shared', 'Für Freunde sichtbar'] : null,
    !Cut.isActiveCutting(plant) && (species?.propagationMonths || []).includes(Number(today.slice(5, 7))) ? ['is-season', 'Ablegerzeit'] : null,
  ].filter(Boolean);
  if (simpleView) chipsFilter(chips);
  const aftercare = plant.aftercare && plant.aftercare.until >= today ? plant.aftercare : null;

  // Verlauf
  const TL_ICON = { water: icon.dropFilled, check: icon.pulse, fertilize: icon.bottle, repot: icon.pot, pest: icon.bug, photo: icon.camera, propagate: icon.scissors, stage: icon.scissors, move: icon.window, clean: icon.mist, bloom: icon.flower, soilcheck: icon.check };
  const tlTitle = (e) => {
    if (e.type === 'check') return e.health ? `Gesundheitscheck: ${HEALTH_LABEL[e.health.status] || ''}` : 'Gesundheitscheck';
    if (e.type === 'fertilize') return `Gedüngt${e.product ? `: ${e.product}` : ''}`;
    if (e.type === 'repot') return 'Umgetopft';
    if (e.type === 'pest') return `Schädlinge: ${e.pest || ''}`;
    if (e.type === 'photo') return 'Fortschrittsfoto';
    if (e.type === 'propagate') return `Ableger genommen${e.childName ? `: ${e.childName}` : ''}`;
    if (e.type === 'stage') return `Ableger: ${e.stageLabel || ''}`;
    if (e.type === 'move') return 'Platz gewechselt';
    if (e.type === 'clean') return 'Blätter abgestaubt';
    if (e.type === 'soilcheck') return `Erde geprüft: ${Twin.SOIL[e.moisture] || 'nachgeschaut'}`;
    if (e.type === 'bloom') return 'Blüte entdeckt';
    if (e.estimated) return 'Gießstand beim Kauf';
    return Cut.isActiveCutting(plant) && plant.cutting.stage === 'wasser' ? 'Wasser gewechselt' : 'Gegossen';
  };
  const historyItems = await Promise.all(events.map(async (e) => {
    const tn = await photoUrl(e.photoId, 'thumb', urls);
    const details = [
      e.type === 'check' && e.trend && e.trend !== 'erster Check' ? `Entwicklung: ${e.trend}` : '',
      e.type === 'check' && e.health ? e.health.summary : '',
      e.type === 'repot' ? [e.potSize, e.potMaterial, e.soil].filter(Boolean).join(', ') : '',
      e.type === 'pest' && e.treatment ? e.treatment : '',
      e.type === 'move' ? `Vorher: ${e.fromText || 'unbekannt'}\nJetzt: ${e.toText || 'unbekannt'}` : '',
      e.type === 'water' && e.moisture ? `Erde war vorher: ${Twin.SOIL[e.moisture] || e.moisture}` : '',
      e.note,
      e.advice?.summary ? `KI: ${e.advice.summary}` : '',
    ].filter(Boolean);
    return `<li class="tl-item is-${esc(e.type)}">
      <div class="tl-dot">${TL_ICON[e.type] || icon.dropFilled}</div>
      <div class="tl-body">
        <p class="tl-head"><span class="tl-title">${esc(tlTitle(e))}${Together.whoOf(e) ? `<small class="tl-who">von ${esc(Together.whoOf(e))}</small>` : ''}</span><span class="tl-when">${esc(D.formatDayMonth(e.date))}</span></p>
        ${details.length ? `<p class="tl-note">${esc(details.join('\n'))}</p>` : ''}
        ${tn ? `<button class="tl-photo" type="button" data-photo="${esc(e.photoId)}" aria-label="Foto vergrößern"><img src="${tn}" alt="Foto vom ${esc(D.formatFull(e.date))}"></button>` : ''}
      </div>
      <button class="tl-del" type="button" data-del-event="${esc(e.id)}" aria-label="Eintrag vom ${esc(D.formatFull(e.date))} löschen">${icon.trash}</button>
    </li>`;
  }));

  // Neu geöffnet: immer Pflege (dort steht das Gießen). Der Reiter bleibt nur beim Auffrischen
  // und beim Zurückkommen aus einer Unterseite dieser Pflanze (z. B. Fotos).
  const from = lastPath || '';
  if (from !== `/plant/${id}` && !from.startsWith(`/plant/${id}/`)) plantTab = 'care';
  // Fragen ist ein schwebender Knopf, kein Reiter mehr
  if (!['care', 'health', 'history'].includes(plantTab)) plantTab = 'care';
  const tabs = [['care', 'Pflege'], ['health', 'Gesundheit'], ['history', 'Verlauf']];

  const titles = `<div class="p-text">
        <h1 class="p-name">${esc(plant.name)}</h1>
        <p class="p-meta">${esc([withVariety(species?.name, plant), plant.location].filter(Boolean).join(', '))}</p>
        ${species?.scientificName ? `<p class="sci">${esc(species.scientificName)}</p>` : ''}
      </div>`;
  // Kopf: Foto (oder Figur) über die ganze Breite, läuft unten weich in den Hintergrund aus, Name darauf (2.17.0)
  const figure = Progress.figureFor(prog, species, `Figur von ${plant.name}`);
  const headHtml = `<div class="hero-photo ${full ? '' : 'is-fig'}" id="hero">
      ${full ? `<button type="button" class="hero-img" data-photo="${esc(coverId)}" aria-label="Foto vergrößern"><img src="${full}" alt=""${Focus.style(coverId)}></button>`
    : `<div class="hero-figbg"><span class="hero-fig">${figure}</span></div>`}
      <div class="hero-bar">
        <a class="glass-btn" href="#/" aria-label="Zurück zu den Pflanzen">${icon.back}</a>
        <a class="glass-btn" href="#/plant/${esc(id)}/edit" aria-label="Bearbeiten">${icon.edit}</a>
      </div>
      <header class="p-head no-thumb on-photo">${titles}</header>
    </div>
    <div class="mini-head" id="mini-head" aria-hidden="true">
      <a class="mini-back" href="#/" aria-label="Zurück zu den Pflanzen" tabindex="-1">${icon.back}</a>
      ${thumb || full ? `<img src="${thumb || full}" alt="">` : `<span class="mini-fig">${figure}</span>`}
      <span>${esc(plant.name)}</span>
    </div>`;

  const arch = plant.archived || null;
  const points = arch || st.state === 'nodata' ? [] : Mode.keyPoints(plant, species);
  const rows = careRows(species || {}, plant, water);
  const qaCount = (plant.qa || []).length;
  const html = headHtml + (arch ? `<section class="arch-card">
      <p class="arch-title">${icon.archive}<span>Im Archiv seit ${esc(D.formatFull(arch.date))}</span></p>
      <p class="arch-why">${esc(ARCHIVE_REASON[arch.reason] || 'Archiviert')}${arch.note ? `: ${esc(arch.note)}` : ''}</p>
      <p class="muted small">Verlauf, Fotos und EP bleiben erhalten. Gießen, Aufgaben und Erinnerungen ruhen.</p>
      <button type="button" class="btn ghost" id="unarchive">${icon.undo}<span>Zurückholen</span></button>
    </section>` : '') + `
    <div class="ptabs-mark" id="ptabs-mark" aria-hidden="true"></div>
    <div class="ptabs-wrap below-mini" id="ptabs-wrap">
      <div class="ptabs plant-tabs" role="tablist" aria-label="Bereiche">${tabs.map(([k, l]) => `<button type="button" role="tab" class="ptab" data-tab="${k}" aria-selected="${plantTab === k}">${l}</button>`).join('')}</div>
    </div>
    <section class="ppanel" data-panel="care" ${plantTab === 'care' ? '' : 'hidden'}>
    ${arch || st.state !== 'nodata' ? '' : `<section class="status-card is-nodata">
      <p class="status-big">Steckbrief fehlt</p>
      <p class="status-line">Ohne Gießabstände erinnert ${esc(plant.name)} noch nicht ans Gießen. Ergänze den Steckbrief, dann rechnet die App mit.</p>
      ${Bulk.filling() ? Bulk.fillButton([species]) : `<div class="care-buttons">
        ${AI.hasKey() ? `<button class="btn primary" type="button" data-fill-profiles="${esc(species.id)}">${icon.scan}<span>Mit KI ergänzen</span></button>` : ''}
        <a class="btn ${AI.hasKey() ? 'ghost' : 'primary'}" href="#/species/${esc(species.id)}/edit">${icon.edit}<span>Selbst eintragen</span></a>
      </div>`}
      <div class="care-buttons">
        <button class="btn ghost" type="button" id="water-open">${icon.drop}<span>Gießen eintragen</span></button>
        <button class="btn ghost" type="button" id="care-open">${icon.plus}<span>Pflege</span></button>
      </div>
    </section>`}
    ${arch || st.state === 'nodata' ? '' : `<section class="status-card is-${st.state}">
      <div class="status-row">
        <span class="status-ring">${ringSvg(st.fill)}<span class="sr-ic">${icon.dropFilled}</span></span>
        <div class="status-text">
          <p class="status-big">${esc(statusText(st, plant))}</p>
          <p class="status-line">${esc(nextLine)}</p>
        </div>
      </div>
      ${simpleView ? '' : `<span class="status-int"><span class="status-pill">${icon.calendar}${st.twin ? `diesmal ${st.interval} Tage` : `alle ${st.interval} Tage`}</span><b class="status-ml">${icon.drop}${esc(water.amount.label)}</b></span>`}
      ${!simpleView && st.twin?.lastWater && st.state !== 'ok' ? `<button type="button" class="text-link link-btn moist-btn" id="moist-btn">${icon.check}<span>Nachgeschaut: Erde ist noch feucht</span></button>` : ''}
      <div class="care-buttons">
        <button class="btn primary" type="button" id="water-open">${icon.drop}<span>${Cut.inWater(plant) ? 'Wasserwechsel' : 'Gießen eintragen'}</span></button>
        <button class="btn ghost" type="button" id="care-open">${icon.plus}<span>Pflege</span></button>
      </div>
    </section>`}
    ${Settle.card(plant, species, events, today)}
    ${chips.length ? `<div class="chips">${chips.slice(0, 3).map(([cls, t]) => `<span class="chip-info ${cls}">${esc(t)}</span>`).join('')}</div>` : ''}
    ${aftercare ? `<details class="aftercare-card">
      <summary><span><strong>Nachsorge</strong> bis ${esc(D.formatDayMonth(aftercare.until))}</span><span class="crow-chev">${icon.chevDown}</span></summary>
      ${aftercare.items?.length ? `<ul class="aftercare">${aftercare.items.map((a) => `<li><span>${esc(a.when)}</span>${esc(a.task)}</li>`).join('')}</ul>` : ''}
      ${aftercare.watchFor?.length ? `<ul class="watch">${aftercare.watchFor.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    </details>` : ''}
    ${plant.cutting ? Cut.cuttingCard(plant, parent, today, species) : ''}
    ${points.length ? `<section class="key-card">
      <h2 class="key-title">${icon.leaf}<span>Das Wichtigste</span></h2>
      <ul class="key-list">${points.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </section>` : ''}
      ${!simpleView && !arch && st.twin?.lastWater ? twinCard(st.twin) : ''}
      ${simpleView ? `<h2 class="sub-title care-sub">Pflege kurz</h2>${careAccordion(rows.filter((r) => SIMPLE_ROWS.includes(r.label)))}` : careAccordion(rows)}
      ${arch || simpleView ? '' : Climate.card(plant, species, today)}
      ${Cut.childrenList(children)}
      <div class="care-links">
        ${!simpleView && species ? `<a class="text-link" href="#/species/${esc(species.id)}/edit?back=${encodeURIComponent('/plant/' + id)}">Pflegewerte der Art bearbeiten</a>` : ''}
        ${simpleView || Cut.isActiveCutting(plant) || arch ? '' : `<a class="btn ghost block" href="#/plant/${esc(id)}/ableger">${icon.scissors}<span>Ableger machen</span></a>`}
        ${Settle.canStart(plant, today) ? `<button type="button" class="btn ghost block" data-settle-start>${icon.leaf}<span>Frisch gekauft? Eingewöhnung starten</span></button>` : ''}
      </div>
      ${!simpleView && Progress.gameOn() ? Progress.plantLevelCard(prog, species) : ''}
      ${Mode.simple() ? `<button type="button" class="link-btn show-all" id="show-all" data-all="${simpleView ? 'more' : 'less'}">${simpleView ? 'Alles anzeigen' : 'Weniger anzeigen'}<span class="crow-chev ${simpleView ? '' : 'up'}">${icon.chevDown}</span></button>` : ''}
    </section>
    <section class="ppanel" data-panel="health" ${plantTab === 'health' ? '' : 'hidden'}>
      ${AI.hasKey() ? `<button type="button" class="btn ghost block check-btn" id="check-open">${icon.camera}<span>Neuer Check mit Foto</span></button>` : '<p class="muted small panel-note">Für Gesundheitschecks brauchst du den KI-Schlüssel unter „Einstellungen“.</p>'}
      ${lastCheck ? `<p class="muted small panel-note">Letzter Check: ${esc(D.formatFull(lastCheck.date))}</p>${healthCard(lastCheck.health)}`
        : '<p class="muted panel-note">Noch kein Gesundheitscheck.</p>'}
    </section>
    <section class="ppanel" data-panel="history" ${plantTab === 'history' ? '' : 'hidden'}>
      <a class="gallery-link" href="#/plant/${esc(id)}/photos">${icon.image}<span>${photoCount ? `${photoCount} ${photoCount === 1 ? 'Foto' : 'Fotos'} ansehen und vergleichen` : 'Fotos und Vergleich'}</span>${icon.chevron}</a>
      ${events.length ? `<ol class="timeline">${historyItems.join('')}</ol>` : '<p class="muted panel-note">Noch keine Einträge.</p>'}
    </section>
    <div class="fab-space" aria-hidden="true"></div>
    ${Ask.askButton(qaCount)}`;

  return {
    html,
    title: plant.name,
    bind() {
      const hero = app.querySelector('#hero');
      if (hero) {
        const img = hero.querySelector('.hero-img img, .hero-fig');
        const mini = app.querySelector('#mini-head');
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        setScrollHandler(() => {
          const y = window.scrollY;
          const h = hero.offsetHeight;
          if (!reduce && img && y < h) img.style.transform = `translateY(${(y * 0.35).toFixed(1)}px) scale(${(1 + y / h * 0.06).toFixed(3)})`;
          mini.classList.toggle('show', y > h - 70);
        });
      }
      app.querySelector('#water-open')?.addEventListener('click', () => openCareSheet(plant, 'water'));
      Bulk.bindFill(app);
      app.querySelector('#moist-btn')?.addEventListener('click', (e) => markMoist(plant.id, e.currentTarget));
      app.querySelector('#care-open')?.addEventListener('click', () => openCareSheet(plant, 'fertilize'));
      app.querySelector('#unarchive')?.addEventListener('click', async () => {
        const fresh = await db.get('plants', plant.id);
        if (!fresh) return;
        delete fresh.archived;
        await db.put('plants', fresh);
        toast(`${fresh.name} ist zurück`);
        render();
      });
      app.querySelector('#check-open')?.addEventListener('click', () => openCheckSheet(plant));
      Cut.bindCuttingCard(app, plant, render);
      Climate.bindCard(app, plant, [...new Set(allPlants.map((p) => p.location).filter(Boolean))]);
      Settle.bindCard(app, plant, species, events);
      const wrap = app.querySelector('#ptabs-wrap');
      const mark = app.querySelector('#ptabs-mark');
      app.querySelectorAll('.plant-tabs .ptab').forEach((b) => b.addEventListener('click', () => {
        // Kleben die Reiter oben, beginnt der neue Bereich direkt darunter
        const stickTop = parseFloat(getComputedStyle(wrap).top) || 0;
        const stuck = mark.getBoundingClientRect().top < stickTop - 1;
        plantTab = b.dataset.tab;
        app.querySelectorAll('.plant-tabs .ptab').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
        app.querySelectorAll('.ppanel').forEach((p) => { p.hidden = p.dataset.panel !== plantTab; });
        if (stuck) window.scrollTo(0, mark.getBoundingClientRect().top + window.scrollY - stickTop);
      }));
      app.querySelector('#ask-fab').addEventListener('click', () => openAskSheet(plant.id, species, events));
      app.querySelector('#show-all')?.addEventListener('click', (e) => {
        showAllFor = e.currentTarget.dataset.all === 'more' ? plant.id : null;
        render();
      });
      app.querySelectorAll('[data-del-event]').forEach((b) => b.addEventListener('click', async () => {
        const ev = events.find((e) => e.id === b.dataset.delEvent);
        const ok = await confirmBox(`Eintrag vom ${D.formatFull(ev.date)} löschen?`, 'Eintrag löschen');
        if (!ok) return;
        await db.del('events', ev.id);
        if (ev.photoId) await deletePhotoIfUnused(ev.photoId, { skipEventIds: new Set([ev.id]) });
        if (ev.photoId && plant.coverPhotoId === ev.photoId) {
          const fresh = await db.get('plants', plant.id);
          if (fresh) { delete fresh.coverPhotoId; await db.put('plants', fresh); }
        }
        render();
      }));
    },
  };
}

// Einsteiger: Pflege nur in Kurzform, oben nur Warnungen und der Zustand aus dem letzten Check
const SIMPLE_ROWS = ['Gießen', 'Licht', 'Düngen'];
function chipsFilter(list) {
  const keep = list.filter(([cls]) => cls === 'is-pest' || /^is-(gut|mittel|kritisch)$/.test(cls));
  list.splice(0, list.length, ...keep);
}

// ---------- Fragen an die KI (schwebender Knopf auf der Pflanzenseite)

function openAskSheet(plantId, species, events) {
  return Ask.openAsk({
    load: () => db.get('plants', plantId),
    save: (rec) => db.put('plants', rec),
    ask: (rec, question, photoBlob) => AI.askPlant({ plant: rec, species, history: events, question, photoBlob, previous: rec.qa || [], brief: Mode.simple() }),
    note: (rec, q) => {
      const note = `${D.formatFull(q.date)}: ${q.q}\n${q.a}${q.steps?.length ? `\n${q.steps.map((x) => `- ${x}`).join('\n')}` : ''}`;
      rec.notes = rec.notes ? `${rec.notes}\n\n${note}` : note;
    },
  }, render);
}

// ---------- Gießen eintragen (Blatt von unten)

function photoPicker(name, label) {
  return `<div class="photo-pick" data-picker="${name}">
    <input type="file" accept="image/*" id="${name}-input" class="visually-hidden">
    <div class="photo-preview" hidden><img alt="Vorschau"><button type="button" class="photo-remove">${icon.close}<span>Foto entfernen</span></button></div>
    <label for="${name}-input" class="btn ghost photo-add">${icon.camera}<span>${esc(label)}</span></label>
    <p class="photo-status" role="status"></p>
  </div>`;
}

// Verbindet einen Foto-Auswähler; gibt Funktionen zum Abfragen zurück.
function bindPhotoPicker(root, name, initialUrl = null, onClear = () => {}) {
  const wrap = root.querySelector(`[data-picker="${name}"]`);
  const input = wrap.querySelector('input');
  const preview = wrap.querySelector('.photo-preview');
  const img = preview.querySelector('img');
  const addLabel = wrap.querySelector('.photo-add span');
  const status = wrap.querySelector('.photo-status');
  const state = { blobs: null, removed: false, busy: null, url: null };
  const origLabel = addLabel.textContent;

  const show = (url) => {
    img.src = url;
    preview.hidden = !url;
    addLabel.textContent = url ? 'Anderes Foto wählen' : origLabel;
  };
  if (initialUrl) show(initialUrl);

  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    if (!file) return;
    status.textContent = 'Foto wird vorbereitet …';
    state.busy = processPhoto(file).then((blobs) => {
      if (state.url) URL.revokeObjectURL(state.url);
      state.blobs = blobs;
      state.removed = false;
      state.url = URL.createObjectURL(blobs.thumb);
      show(state.url);
      status.textContent = '';
      wrap.dispatchEvent(new CustomEvent('photochange', { detail: true }));
    }).catch((err) => {
      status.textContent = err.message;
    }).finally(() => {
      state.busy = null;
      input.value = '';
    });
  });

  preview.querySelector('.photo-remove').addEventListener('click', () => {
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = null;
    state.blobs = null;
    state.removed = true;
    show(null);
    onClear();
    wrap.dispatchEvent(new CustomEvent('photochange', { detail: false }));
  });

  return {
    async result() { if (state.busy) await state.busy; return state; },
    setBlobs(blobs) {
      state.blobs = blobs;
      state.url = URL.createObjectURL(blobs.thumb);
      show(state.url);
    },
    cleanup() { if (state.url) URL.revokeObjectURL(state.url); },
  };
}

const CARE_TYPES = {
  water: { label: 'Gießen', action: 'Gießen eintragen', done: 'Gießen eingetragen', note: 'z. B. Erde war sehr trocken' },
  fertilize: { label: 'Düngen', action: 'Düngen eintragen', done: 'Düngen eingetragen', note: 'z. B. halbe Dosis' },
  repot: { label: 'Umtopfen', action: 'Umtopfen eintragen', done: 'Umtopfen eingetragen', note: 'z. B. Wurzeln waren stark verfilzt' },
  pest: { label: 'Schädlinge', action: 'Behandlung eintragen', done: 'Behandlung eingetragen', note: 'z. B. nur Blattunterseiten betroffen' },
  clean: { label: 'Abstauben', action: 'Abstauben eintragen', done: 'Abstauben eingetragen', note: 'z. B. mit feuchtem Tuch, auch Unterseiten' },
  bloom: { label: 'Blüte', action: 'Blüte eintragen', done: 'Blüte eingetragen', note: 'z. B. drei Knospen, weiße Blüten' },
};

const shortEvent = (e) => `${e.type === 'check' ? 'Gesundheitscheck' : e.type === 'photo' ? 'Fortschrittsfoto' : e.type === 'move' ? 'Platz gewechselt' : (CARE_TYPES[e.type]?.label || 'Eintrag')} am ${D.formatFull(e.date)}`;

const segRow = (name, opts, selected) => `<div class="seg">${opts.map(([lab, val]) => `<button type="button" class="seg-btn" data-seg="${name}" data-v="${esc(val)}" aria-pressed="${selected === val}">${esc(lab)}</button>`).join('')}</div>`;

function openCareSheet(plant, startType = 'water') {
  const today = D.todayISO();
  const pot = (key) => CONTEXT_QUESTIONS.find(([k]) => k === key)[2];
  const ctx = plant.context || {};
  const aiOn = AI.hasKey();
  const seg = { type: startType, potSize: '', potMaterial: ctx.potMaterial || '' };

  sheet.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Pflege eintragen</h2>
    <p class="sheet-sub">${esc(plant.name)}</p>
    <div class="type-tabs" role="tablist">${Object.entries(CARE_TYPES).map(([k, t]) => `<button type="button" role="tab" class="type-tab" data-type="${k}" aria-selected="${k === startType}">${esc(t.label)}</button>`).join('')}</div>
    <label class="field"><span>Datum</span><input type="date" name="date" value="${today}" max="${today}" required></label>
    <div class="type-fields" data-for="water"><p class="ml-hint" id="ml-hint" hidden></p>
      ${Twin.applies(plant) ? `<fieldset class="seg-group soil-q"><legend>Wie war die Erde vorher? <em>optional, damit lernt die App</em></legend>
        <div class="seg">${[['feucht', 'Noch feucht'], ['richtig', 'Oben trocken'], ['trocken', 'Knochentrocken']].map(([k, l]) => `<button type="button" class="seg-btn" data-moist="${k}" aria-pressed="false">${l}</button>`).join('')}</div>
      </fieldset>` : ''}
    </div>
    <div class="type-fields" data-for="fertilize">
      ${plant.fertilizePauseUntil && plant.fertilizePauseUntil >= today ? `<p class="pause-note">Für diese Pflanze gilt eine Düngepause bis ${esc(D.formatFull(plant.fertilizePauseUntil))}.</p>` : ''}
      <label class="field"><span>Dünger <em>optional</em></span><input name="product" placeholder="z. B. COMPO Grünpflanzendünger" autocomplete="off"></label>
    </div>
    <div class="type-fields" data-for="repot">
      <fieldset class="seg-group"><legend>Neue Topfgröße</legend>${segRow('potSize', pot('potSize'), '')}</fieldset>
      <fieldset class="seg-group"><legend>Topf</legend>${segRow('potMaterial', pot('potMaterial'), seg.potMaterial)}</fieldset>
      <label class="field"><span>Erde <em>optional</em></span><input name="soil" value="${esc(plant.soil || '')}" placeholder="z. B. 2 Teile Pflanzerde, 1 Teil PON" autocomplete="off"></label>
    </div>
    <div class="type-fields" data-for="pest">
      <label class="field"><span>Was war los?</span><input name="pest" placeholder="z. B. Spinnmilben, Trauermücken" autocomplete="off"></label>
      <label class="field"><span>Behandlung <em>optional</em></span><input name="treatment" placeholder="z. B. abgeduscht, Neemöl gesprüht" autocomplete="off"></label>
    </div>
    ${photoPicker('cphoto', 'Foto hinzufügen')}
    <label class="field"><span>Notiz <em>optional</em></span><textarea name="note" rows="2"></textarea></label>
    <label class="check ai-check" ${aiOn ? '' : 'hidden'}><input type="checkbox" name="ask" checked><span class="ai-label">Danach KI-Empfehlung holen</span></label>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary"></button>
    </div>
  </form>`;

  const form = sheet.querySelector('form');
  const picker = bindPhotoPicker(sheet, 'cphoto');
  const submit = form.querySelector('[type="submit"]');
  let hasPhoto = false;
  const updateAi = () => {
    const water = seg.type === 'water';
    sheet.querySelector('.ai-check').hidden = !aiOn || (water && !hasPhoto);
    sheet.querySelector('.ai-label').textContent = water ? 'Foto von der KI prüfen lassen' : 'Danach KI-Empfehlung holen';
  };
  sheet.querySelector('[data-picker="cphoto"]').addEventListener('photochange', (e) => { hasPhoto = e.detail; updateAi(); });
  const showType = (type) => {
    seg.type = type;
    sheet.querySelectorAll('.type-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.type === type)));
    sheet.querySelectorAll('.type-fields').forEach((f) => { f.hidden = f.dataset.for !== type; });
    updateAi();
    form.note.placeholder = CARE_TYPES[type].note;
    submit.textContent = CARE_TYPES[type].action;
  };
  sheet.querySelectorAll('.type-tab').forEach((b) => b.addEventListener('click', () => showType(b.dataset.type)));
  let moistSel = '';
  sheet.querySelectorAll('[data-moist]').forEach((b) => b.addEventListener('click', () => {
    moistSel = moistSel === b.dataset.moist ? '' : b.dataset.moist;
    sheet.querySelectorAll('[data-moist]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.moist === moistSel)));
  }));
  db.get('species', plant.speciesId).then((sp) => {
    const a = Water.waterAmount(plant, sp, today);
    const el = sheet.querySelector('#ml-hint');
    if (!el || a.source === 'ableger' && !a.ml) return;
    el.innerHTML = `${icon.drop}<span><b>${esc(a.reservoir ? 'Reservoir auffüllen' : `Empfohlen: ${a.label}`)}</b>${a.reservoir ? '' : ` ${esc(a.source === 'schaetzung' ? '(grobe Schätzung)' : a.source === 'ki' ? '(Schätzung der KI)' : '(eigener Wert)')}`}</span>`;
    el.hidden = false;
  }).catch(() => {});
  sheet.querySelectorAll('.seg-btn[data-seg]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.seg;
    seg[k] = seg[k] === b.dataset.v ? '' : b.dataset.v;
    sheet.querySelectorAll(`.seg-btn[data-seg="${k}"]`).forEach((x) => x.setAttribute('aria-pressed', String(seg[k] === x.dataset.v)));
  }));
  showType(startType);

  const close = () => { picker.cleanup(); sheet.close(); };
  form.querySelector('[data-cancel]').addEventListener('click', close);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const date = form.date.value;
    const err = form.querySelector('.form-error');
    const type = seg.type;
    if (!date) { err.textContent = 'Wähl ein Datum aus.'; return; }
    if (date > today) { err.textContent = 'Das Datum darf nicht in der Zukunft liegen.'; return; }
    if (type === 'pest' && !form.pest.value.trim()) { err.textContent = 'Trag ein, welche Schädlinge oder welches Problem es war.'; form.pest.focus(); return; }
    submit.disabled = true;
    try {
      const ph = await picker.result();
      const photoId = await savePhoto(ph.blobs);
      const ev = { id: uid(), plantId: plant.id, type, date, note: form.note.value.trim(), photoId, createdAt: Date.now() };
      if (type === 'water' && moistSel) ev.moisture = moistSel;
      if (type === 'fertilize') ev.product = form.product.value.trim();
      if (type === 'repot') {
        ev.potSize = seg.potSize;
        ev.potMaterial = seg.potMaterial;
        ev.soil = form.soil.value.trim();
      }
      if (type === 'pest') {
        ev.pest = form.pest.value.trim();
        ev.treatment = form.treatment.value.trim();
      }
      await db.put('events', ev);
      if (type === 'repot') {
        // Der Topf ist jetzt ein anderer: Angaben an der Pflanze aktualisieren
        const fresh = await db.get('plants', plant.id);
        fresh.context = { ...(fresh.context || {}), ...(ev.potSize ? { potSize: ev.potSize } : {}), ...(ev.potMaterial ? { potMaterial: ev.potMaterial } : {}) };
        if (ev.soil) fresh.soil = ev.soil;
        if (ev.potSize && fresh.waterMl?.source === 'ki') delete fresh.waterMl;
        await db.put('plants', fresh);
      }
      requestPersistence();
      const ask = aiOn && form.ask.checked && (type !== 'water' || !!ph.blobs);
      close();
      await render();
      toast(`${CARE_TYPES[type].done}: ${plant.name}`);
      if (ask) openAdviceSheet(plant.id, ev.id, ph.blobs ? ph.blobs.full : null);
    } catch (ex) {
      err.textContent = `Speichern fehlgeschlagen: ${ex.message}`;
      submit.disabled = false;
    }
  });
  sheet.showModal();
}

function openCheckSheet(plant) {
  const today = D.todayISO();
  sheet.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Gesundheitscheck</h2>
    <p class="sheet-sub">${esc(plant.name)}</p>
    <p class="muted small">Fotografier die ganze Pflanze bei Tageslicht. Bei Problemen hilft ein zweites Foto von nahem bei einem weiteren Check.</p>
    ${photoPicker('kphoto', 'Foto aufnehmen')}
    <label class="field"><span>Was ist dir aufgefallen? <em>optional</em></span><textarea name="note" rows="2" placeholder="z. B. untere Blätter werden gelb"></textarea></label>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">Prüfen lassen</button>
    </div>
  </form>`;
  const form = sheet.querySelector('form');
  const picker = bindPhotoPicker(sheet, 'kphoto');
  const close = () => { picker.cleanup(); sheet.close(); };
  form.querySelector('[data-cancel]').addEventListener('click', close);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const ph = await picker.result();
    if (!ph.blobs) { err.textContent = 'Mach zuerst ein Foto von der Pflanze.'; return; }
    const photoId = await savePhoto(ph.blobs);
    const ev = { id: uid(), plantId: plant.id, type: 'check', date: today, note: form.note.value.trim(), photoId, createdAt: Date.now() };
    picker.cleanup();
    openAdviceSheet(plant.id, ev, ph.blobs.full);
  });
  sheet.showModal();
}

// eventOrId: gespeicherter Eintrag (id) oder neuer Gesundheitscheck (Objekt, wird erst beim Speichern angelegt)
async function openAdviceSheet(plantId, eventOrId, photoBlob) {
  const transient = typeof eventOrId === 'object';
  const eventId = transient ? eventOrId.id : eventOrId;
  const plant = await db.get('plants', plantId);
  const event = transient ? eventOrId : await db.get('events', eventId);
  if (!plant || !event) return;
  const discard = async () => { if (transient && event.photoId) await db.del('photos', event.photoId); };
  const species = await db.get('species', plant.speciesId);
  const history = ((await db.byIndex('events', 'plantId', plantId)) || [])
    .filter((e) => e.id !== eventId)
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  const shell = (inner) => `<div class="sheet-form">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>KI-Empfehlung</h2>
    <p class="sheet-sub">${esc(plant.name)}, ${esc(shortEvent(event))}</p>
    ${inner}
  </div>`;

  const run = async () => {
    sheet.innerHTML = shell(`<div class="advice-loading" role="status"><span class="spinner" aria-hidden="true"></span><p>${transient ? 'Die KI prüft dein Foto …' : 'Die KI wertet deinen Eintrag aus …'}</p></div>
      <div class="sheet-actions single"><button type="button" class="btn ghost" data-close>Im Hintergrund lassen</button></div>`);
    sheet.querySelector('[data-close]').addEventListener('click', () => sheet.close());
    if (!sheet.open) sheet.showModal();
    try {
      const adv = await AI.adviseCare({ plant, species, event, history, photoBlob });
      if (!sheet.open) sheet.showModal();
      showAdvice(adv);
    } catch (ex) {
      if (!sheet.open) sheet.showModal();
      sheet.innerHTML = shell(`<p class="form-error" role="alert">${esc(ex.message)}</p>
        <div class="sheet-actions"><button type="button" class="btn ghost" data-close>Schließen</button><button type="button" class="btn primary" data-retry>Noch einmal</button></div>`);
      sheet.querySelector('[data-close]').addEventListener('click', async () => { await discard(); sheet.close(); });
      sheet.querySelector('[data-retry]').addEventListener('click', run);
    }
  };

  const showAdvice = (adv) => {
    const changed = adv.adjustIntervals && (adv.plantSummer !== adv.oldSummer || adv.plantWinter !== adv.oldWinter);
    sheet.innerHTML = shell(`<form class="advice" novalidate>
      ${adv.trend && adv.trend !== 'erster Check' ? `<p class="trend is-${esc(adv.trend)}">${adv.trend === 'besser' ? 'Besser als beim letzten Check' : adv.trend === 'schlechter' ? 'Schlechter als beim letzten Check' : 'Unverändert seit dem letzten Check'}</p>` : ''}
      ${adv.summary ? `<p class="advice-summary">${esc(adv.summary)}</p>` : ''}
      ${adv.health ? healthCard(adv.health, { compact: true }) : ''}
      ${changed ? `<section class="advice-block">
        <h3>Neue Gießabstände <span class="muted small">bisher ${adv.oldSummer} / ${adv.oldWinter} Tage</span></h3>
        <div class="two">
          <label class="field"><span>Sommer, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="summer" value="${adv.plantSummer}"></label>
          <label class="field"><span>Winter, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="winter" value="${adv.plantWinter}"></label>
        </div>
        ${adv.intervalReason ? `<details class="why"><summary>Warum?</summary><p>${esc(adv.intervalReason)}</p></details>` : ''}
        <label class="check"><input type="checkbox" name="takeIntervals" checked><span>Übernehmen</span></label>
      </section>` : ''}
      ${adv.fertilizePauseUntil ? `<p class="pause-note">Düngepause bis ${esc(D.formatFull(adv.fertilizePauseUntil))}</p>` : ''}
      ${adv.aftercare.length ? `<section class="advice-block"><h3>Nachsorge</h3><ul class="aftercare">${adv.aftercare.map((a) => `<li><span>${esc(a.when)}</span>${esc(a.task)}</li>`).join('')}</ul></section>` : ''}
      ${adv.watchFor.length ? `<details class="why"><summary>Darauf achten</summary><ul class="watch">${adv.watchFor.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}
      <p class="form-error" role="alert"></p>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-close>Verwerfen</button>
        <button type="submit" class="btn primary">Speichern</button>
      </div>
    </form>`);
    if (adv.fallbackFrom) toast(`${AI.modelName(adv.fallbackFrom)} war nicht erreichbar, ${AI.modelName(adv.usedModel)} hat übernommen.`);
    const form = sheet.querySelector('form');
    sheet.querySelector('[data-close]').addEventListener('click', async () => { await discard(); sheet.close(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = form.querySelector('.form-error');
      try {
        const p = await db.get('plants', plantId);
        const sp = await db.get('species', p.speciesId);
        if (changed && form.takeIntervals.checked) {
          const su = num(form.summer.value);
          const wi = num(form.winter.value);
          if (!su || !wi || su > 365 || wi > 365) { err.textContent = 'Trag für Sommer und Winter eine Zahl zwischen 1 und 365 Tagen ein.'; return; }
          p.customSummer = su !== num(sp?.waterSummer) ? su : null;
          p.customWinter = wi !== num(sp?.waterWinter) ? wi : null;
          if (adv.intervalReason) p.intervalReason = adv.intervalReason;
        }
        if (adv.fertilizePauseUntil) p.fertilizePauseUntil = adv.fertilizePauseUntil;
        if (adv.aftercare.length || adv.watchFor.length) {
          p.aftercare = {
            from: event.date,
            until: adv.aftercareUntil || D.addDays(D.todayISO(), 42),
            title: shortEvent(event),
            items: adv.aftercare,
            watchFor: adv.watchFor,
          };
        }
        await db.put('plants', p);
        if (transient) {
          await db.put('events', { ...event, health: adv.health, trend: adv.trend, advice: { summary: adv.summary, at: Date.now() } });
        } else {
          const ev = await db.get('events', eventId);
          if (ev) {
            ev.advice = { summary: adv.summary, at: Date.now() };
            await db.put('events', ev);
          }
          if (adv.health) {
            await db.put('events', { id: uid(), plantId, type: 'check', date: D.todayISO(), health: adv.health, trend: adv.trend, note: '', photoId: null, createdAt: Date.now() });
          }
        }
        sheet.close();
        await render();
        toast('Empfehlung gespeichert');
      } catch (ex) {
        err.textContent = `Speichern fehlgeschlagen: ${ex.message}`;
      }
    });
  };

  run();
}

// ---------- Ansicht: Pflanze anlegen oder bearbeiten

let plantDraft = null;
let lastCreatedSpeciesId = null;

// ---------- Archiv: eingegangene oder abgegebene Pflanzen mit Verlauf behalten

const ARCHIVE_REASON = { eingegangen: 'Eingegangen', verschenkt: 'Verschenkt oder abgegeben', anderes: 'Aus einem anderen Grund' };

function openArchiveSheet(plant) {
  const today = D.todayISO();
  sheet.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>${esc(plant.name)} ins Archiv</h2>
    <p class="sheet-sub">Verlauf, Fotos und EP bleiben erhalten. Die Pflanze verschwindet aus Gießplan, Aufgaben und Erinnerungen. Du kannst sie jederzeit zurückholen.</p>
    <fieldset class="seg-group"><legend>Warum?</legend>
      <div class="seg">${Object.entries(ARCHIVE_REASON).map(([k, l]) => `<button type="button" class="seg-btn" data-reason="${k}" aria-pressed="false">${esc(l)}</button>`).join('')}</div>
    </fieldset>
    <label class="field"><span>Seit wann?</span><input type="date" name="date" value="${today}" max="${today}"></label>
    <label class="field"><span>Notiz <em>optional</em></span><input name="note" autocomplete="off" placeholder="z. B. Wurzelfäule im Winter"></label>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">${icon.archive}<span>Ins Archiv</span></button>
    </div>
  </form>`;
  const form = sheet.querySelector('form');
  let reason = '';
  form.querySelectorAll('[data-reason]').forEach((b) => b.addEventListener('click', () => {
    reason = b.dataset.reason;
    form.querySelectorAll('[data-reason]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  form.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    if (!reason) { err.textContent = 'Wähl einen Grund aus.'; return; }
    const date = form.date.value || today;
    if (date > today) { err.textContent = 'Das Datum darf nicht in der Zukunft liegen.'; return; }
    const fresh = await db.get('plants', plant.id);
    if (!fresh) return;
    fresh.archived = { date, reason, note: form.note.value.trim() };
    await db.put('plants', fresh);
    requestPersistence();
    sheet.close();
    toast(`${fresh.name} ist im Archiv`);
    go(`/plant/${fresh.id}`);
  });
  sheet.showModal();
}

async function viewArchive(urls) {
  const data = await loadAll();
  const list = data.allPlants.filter((p) => p.archived).sort((a, b) => (a.archived.date < b.archived.date ? 1 : -1));
  const rows = await Promise.all(list.map(async (p) => {
    const sp = data.speciesById.get(p.speciesId);
    const img = await photoUrl(coverPhotoId(p, data.eventsByPlant.get(p.id)), 'thumb', urls);
    return `<li class="row"><a class="row-link" href="#/plant/${esc(p.id)}">
      <span class="thumb">${img ? `<img src="${img}" alt="">` : `<span class="thumb-fig">${G.plantFigure({ level: 2, seed: p.id, kind: G.leafKind(sp) })}</span>`}</span>
      <span class="row-text">
        <span class="row-name">${esc(p.name)}</span>
        <span class="row-meta">${esc([withVariety(sp?.name, p), ARCHIVE_REASON[p.archived.reason]].filter(Boolean).join(', '))}</span>
        <span class="row-due">Seit ${esc(D.formatFull(p.archived.date))}</span>
      </span>
    </a></li>`;
  }));
  return {
    html: topBar({ backTo: '/', backLabel: 'Pflanzen', title: 'Archiv' })
      + (list.length ? `<p class="muted small sec-note">Eingegangene und abgegebene Pflanzen mit ihrem Verlauf. Zurückholen kannst du sie auf ihrer Seite.</p><ul class="rows arch-list">${rows.join('')}</ul>`
        : '<div class="empty"><p>Das Archiv ist leer. Pflanzen, die eingehen oder die du abgibst, kannst du unter „Bearbeiten“ ins Archiv legen, statt sie zu löschen.</p></div>'),
    title: 'Archiv',
  };
}

async function viewPlantForm(urls, id, params, path) {
  const species = (await db.all('species')).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const plants = await db.all('plants');
  const plant = id ? await db.get('plants', id) : null;
  if (id && !plant) return { redirect: '/' };
  if (!species.length) return { redirect: `/species/new?back=${encodeURIComponent(path)}` };

  const draft = plantDraft && plantDraft.path === path ? plantDraft : null;
  plantDraft = null;
  const v = draft ? draft.values : {
    name: plant?.name || '',
    speciesId: plant?.speciesId || '',
    variety: plant?.variety || '',
    location: plant?.location || '',
    lastWatered: '',
    customSummer: plant?.customSummer || '',
    customWinter: plant?.customWinter || '',
    mlSummer: plant?.waterMl?.summer || '',
    mlWinter: plant?.waterMl?.winter || '',
    notes: plant?.notes || '',
  };
  const ctxNow = draft?.ctx || { ...(plant?.context || {}) };
  if (lastCreatedSpeciesId && species.some((s) => s.id === lastCreatedSpeciesId)) v.speciesId = lastCreatedSpeciesId;
  lastCreatedSpeciesId = null;
  if (!v.speciesId && species.length === 1) v.speciesId = species[0].id;

  const currentPhoto = plant?.photoId && !(draft && draft.photoRemoved) ? await photoUrl(plant.photoId, 'thumb', urls) : null;
  const social = await Share.getSocial();
  const shareOn = social.share.enabled ? (draft && typeof draft.shared === 'boolean' ? draft.shared : plant ? Share.isShared(plant, social.share) : social.share.autoShare) : null;
  const photoCount = plant ? plantPhotos(plant, (await db.byIndex('events', 'plantId', plant.id)) || []).length : 0;
  const locations = [...new Set(plants.map((p) => p.location).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const sel = species.find((s) => s.id === v.speciesId);
  const today = D.todayISO();
  const estBase = { ...(plant || {}), waterMl: null, context: plant?.context || {} };
  const estSummer = Water.estimateMl(estBase, sel, `${today.slice(0, 4)}-07-01`).ml;
  const estWinter = Water.estimateMl(estBase, sel, `${today.slice(0, 4)}-01-15`).ml;

  const html = topBar({ backTo: id ? `/plant/${id}` : '/', backLabel: id ? 'Pflanze' : 'Pflanzen', title: id ? 'Pflanze bearbeiten' : 'Neue Pflanze' })
    + `<form class="form" id="plant-form" novalidate>
      <label class="field"><span>Name</span><input name="name" value="${esc(v.name)}" placeholder="z. B. Palme Wohnzimmer" autocomplete="off" required></label>
      <div class="field">
        <label for="speciesId"><span>Pflanzenart</span></label>
        <select name="speciesId" id="speciesId" required>
          <option value="">Art auswählen</option>
          ${species.map((s) => `<option value="${esc(s.id)}" ${s.id === v.speciesId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
        <a href="#" class="text-link" id="new-species">Neue Art anlegen</a>
      </div>
      <label class="field"><span>Sorte <em>optional</em></span><input name="variety" value="${esc(v.variety)}" placeholder="z. B. Bluecrop" autocomplete="off" autocapitalize="words"><small>Steht oft auf dem Etikett, vor allem bei Obst, Gemüse und Rosen.</small></label>
      ${whereField(draft ? draft.where?.outdoor : plant?.outdoor, draft ? draft.where?.covered : plant?.covered)}
      <label class="field"><span>Raum oder Platz <em>optional</em></span><input name="location" value="${esc(v.location)}" list="locations" placeholder="z. B. Wohnzimmer oder Balkon" autocomplete="off"><small>Pflanzen am selben Ort teilen sich das Raumklima. Fenster und Abstand stehen weiter unten.</small></label>
      <datalist id="locations">${locations.map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
      <details class="more place-more" ${[...PLACE_KEYS, ...POT_KEYS].some((k) => ctxNow[k]) ? 'open' : ''}>
        <summary>Fenster, Abstand und Topf</summary>
        <p class="muted small">Danach richtet die KI Gießabstände und Tipps. Tipp eine Auswahl noch einmal an, um sie zu entfernen.</p>
        ${CONTEXT_QUESTIONS.filter(([k]) => PLACE_KEYS.includes(k) || POT_KEYS.includes(k)).map(([key, label, opts]) => `<fieldset class="seg-group"><legend>${esc(label)}</legend>
          <div class="seg">${opts.map(([lab, val]) => `<button type="button" class="seg-btn" data-ctx="${key}" data-v="${esc(val)}" aria-pressed="${ctxNow[key] === val}">${esc(lab)}</button>`).join('')}</div>
        </fieldset>`).join('')}
      </details>
      <div class="field"><span class="label">Foto <em>optional</em></span>${photoPicker('pphoto', 'Foto hinzufügen')}${photoCount >= 2 ? `<a class="text-link" href="#/plant/${esc(id)}/photos?cover=1">Titelbild aus allen ${photoCount} Fotos wählen</a>` : ''}</div>
      ${id ? '' : Settle.startFieldHtml(today, v.lastWatered, params?.get('fresh') === '1')}
      <details class="more" ${v.customSummer || v.customWinter ? 'open' : ''}>
        <summary>Eigene Gießabstände für diese Pflanze</summary>
        <p class="muted small">Nur ausfüllen, wenn diese Pflanze anders gegossen wird als ihre Art, z. B. weil sie an einem wärmeren Platz steht.</p>
        <div class="two">
          <label class="field"><span>Sommer, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="customSummer" value="${esc(v.customSummer)}" placeholder="${esc(sel?.waterSummer || '')}"></label>
          <label class="field"><span>Winter, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="customWinter" value="${esc(v.customWinter)}" placeholder="${esc(sel?.waterWinter || '')}"></label>
        </div>
      </details>
      <details class="more ml-more" ${v.mlSummer || v.mlWinter ? 'open' : ''}>
        <summary>Gießmenge</summary>
        <p class="muted small">Wie viel Wasser pro Gießgang. Leer lassen, dann schätzt die App aus Topf, Art und Platz${estSummer ? ` (gerade ca. ${esc(Water.formatMl(estSummer))} im Sommer, ${esc(Water.formatMl(estWinter))} im Winter)` : ''}.</p>
        <div class="two">
          <label class="field"><span>Sommer, ml</span><input type="number" inputmode="numeric" min="20" max="5000" step="10" name="mlSummer" value="${esc(v.mlSummer)}" placeholder="${esc(estSummer || '')}"></label>
          <label class="field"><span>Winter, ml</span><input type="number" inputmode="numeric" min="20" max="5000" step="10" name="mlWinter" value="${esc(v.mlWinter)}" placeholder="${esc(estWinter || '')}"></label>
        </div>
        ${AI.hasKey() && id ? `<button type="button" class="btn ghost block" id="ml-ai">${icon.scan}<span>Von der KI schätzen lassen</span></button><p class="muted small" id="ml-ai-note" role="status"></p>` : ''}
      </details>
      <label class="field"><span>Notizen <em>optional</em></span><textarea name="notes" rows="3" placeholder="z. B. gekauft im Dezember, verträgt keine Zugluft">${esc(v.notes)}</textarea><small>Notizen bleiben privat.</small></label>
      ${shareOn === null ? '' : `<label class="look-line check-line share-line"><span class="look-k">Mit Freunden teilen<small>Name, Art, Fotos und Pflege, so wie unter „Teilen“ eingestellt</small></span><input type="checkbox" class="switch" name="shared" ${shareOn ? 'checked' : ''}></label>`}
      <p class="form-error" role="alert"></p>
      <button type="submit" class="btn primary block">Pflanze speichern</button>
      ${id && !plant.archived ? `<button type="button" class="btn ghost block" id="archive-plant">${icon.archive}<span>Ins Archiv</span></button>` : ''}
      ${id ? `<button type="button" class="btn danger block" id="delete-plant">${icon.trash}<span>Pflanze löschen</span></button>` : ''}
    </form>`;

  return {
    html,
    title: id ? 'Pflanze bearbeiten' : 'Neue Pflanze',
    bind() {
      const form = app.querySelector('#plant-form');
      let photoRemoved = draft ? !!draft.photoRemoved : false;
      const picker = bindPhotoPicker(app, 'pphoto', currentPhoto, () => { photoRemoved = true; });
      if (draft && draft.photoBlobs) picker.setBlobs(draft.photoBlobs);
      const getStart = Settle.bindStartField(form);
      const getWhere = bindWhereField(form, draft ? draft.where?.outdoor : plant?.outdoor);
      const values = () => Object.fromEntries(['name', 'speciesId', 'variety', 'location', 'lastWatered', 'customSummer', 'customWinter', 'mlSummer', 'mlWinter', 'notes']
        .map((k) => [k, form[k] ? form[k].value : '']));

      let kiMl = plant?.waterMl?.source === 'ki' ? { ...plant.waterMl } : null;
      form.querySelector('#ml-ai')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const note = form.querySelector('#ml-ai-note');
        btn.disabled = true;
        note.textContent = 'Die KI schätzt …';
        try {
          const draftPlant = { ...plant, location: form.location.value.trim(), context: { ...(plant?.context || {}), ...Object.fromEntries(Object.entries(ctxNow).filter(([, x]) => x)) } };
          const r = await AI.estimateWater({ plant: draftPlant, species: species.find((x) => x.id === form.speciesId.value) });
          form.mlSummer.value = r.summer;
          form.mlWinter.value = r.winter;
          kiMl = { summer: r.summer, winter: r.winter, source: 'ki', reason: r.reason };
          note.textContent = r.reason || 'Übernommen. Speichern nicht vergessen.';
        } catch (ex) {
          note.textContent = ex.message;
        } finally {
          btn.disabled = false;
        }
      });

      form.querySelectorAll('.seg-btn[data-ctx]').forEach((b) => b.addEventListener('click', () => {
        const k = b.dataset.ctx;
        ctxNow[k] = ctxNow[k] === b.dataset.v ? undefined : b.dataset.v;
        form.querySelectorAll(`.seg-btn[data-ctx="${k}"]`).forEach((x) => x.setAttribute('aria-pressed', String(ctxNow[k] === x.dataset.v)));
      }));

      form.speciesId.addEventListener('change', () => {
        const s = species.find((x) => x.id === form.speciesId.value);
        form.customSummer.placeholder = s ? s.waterSummer : '';
        form.customWinter.placeholder = s ? s.waterWinter : '';
      });

      app.querySelector('#new-species').addEventListener('click', async (e) => {
        e.preventDefault();
        const ph = await picker.result();
        plantDraft = { path, values: values(), ctx: { ...ctxNow }, photoBlobs: ph.blobs, photoRemoved: photoRemoved || ph.removed, shared: form.shared ? form.shared.checked : undefined, where: getWhere() };
        go(`/species/new?back=${encodeURIComponent(path)}`);
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = form.querySelector('.form-error');
        const val = values();
        if (!val.name.trim()) { err.textContent = 'Gib der Pflanze einen Namen.'; form.name.focus(); return; }
        if (!val.speciesId) { err.textContent = 'Wähl eine Pflanzenart aus.'; form.speciesId.focus(); return; }
        const ws = getStart();
        const wsErr = plant ? '' : Settle.checkStart(ws, today);
        if (wsErr) { err.textContent = wsErr; return; }
        const badMl = [val.mlSummer, val.mlWinter].some((x) => x && (Number(x) < 20 || Number(x) > 5000));
        if (badMl) { err.textContent = 'Trag als Gießmenge einen Wert zwischen 20 und 5000 ml ein.'; return; }
        const submit = form.querySelector('[type="submit"]');
        submit.disabled = true;
        try {
          const ph = await picker.result();
          const record = plant ? { ...plant } : { id: uid(), createdAt: Date.now(), photoId: null };
          record.name = val.name.trim();
          record.speciesId = val.speciesId;
          record.variety = cleanVariety(val.variety);
          if (!record.variety) delete record.variety;
          record.location = val.location.trim();
          applyWhere(record, getWhere());
          record.customSummer = num(val.customSummer);
          record.customWinter = num(val.customWinter);
          record.notes = val.notes.trim();
          if (form.shared) record.shared = form.shared.checked;
          const mlS = num(val.mlSummer);
          const mlW = num(val.mlWinter);
          if (mlS || mlW) {
            const sum = mlS || mlW;
            const win = mlW || mlS;
            const fromKi = kiMl && kiMl.summer === sum && kiMl.winter === win;
            record.waterMl = fromKi ? { ...kiMl } : { summer: sum, winter: win, source: 'eigen' };
          } else {
            delete record.waterMl;
          }
          const oldCtx = plant?.context || {};
          const newCtx = { ...oldCtx };
          for (const k of [...PLACE_KEYS, ...POT_KEYS]) { if (ctxNow[k]) newCtx[k] = ctxNow[k]; else delete newCtx[k]; }
          record.context = newCtx;
          const placeChanged = !!plant && PLACE_KEYS.some((k) => (oldCtx[k] || '') !== (newCtx[k] || ''));
          if (ph.blobs) {
            const oldPhotoId = record.photoId;
            record.photoId = await savePhoto(ph.blobs);
            if (oldPhotoId) await deletePhotoIfUnused(oldPhotoId, { skipPlantId: record.id });
            // Neues Foto hier gewählt: das wird auch das Titelbild
            delete record.coverPhotoId;
          } else if ((photoRemoved || ph.removed) && record.photoId) {
            const oldPhotoId = record.photoId;
            if (record.coverPhotoId === oldPhotoId) delete record.coverPhotoId;
            record.photoId = null;
            await deletePhotoIfUnused(oldPhotoId, { skipPlantId: record.id });
          }
          const selSpecies = species.find((x) => x.id === record.speciesId);
          if (!plant && ws.mode === 'new') record.settle = Settle.newSettle(record, selSpecies, ws, today);
          await db.put('plants', record);
          if (!plant) for (const ev of Settle.startEvents(record, selSpecies, ws, today)) await db.put('events', ev);
          let moveEvent = null;
          if (placeChanged) {
            moveEvent = {
              id: uid(), plantId: record.id, type: 'move', date: today, note: '', photoId: null, createdAt: Date.now(),
              fromText: placeText(oldCtx, plant.location) || 'nicht angegeben',
              toText: placeText(newCtx, record.location) || 'nicht angegeben',
            };
            await db.put('events', moveEvent);
          }
          requestPersistence();
          picker.cleanup();
          if (moveEvent && AI.hasKey() && !Cut.isActiveCutting(record)) {
            go(`/plant/${record.id}`);
            const ok = await confirmBox('Neuer Platz gespeichert. Soll die KI Gießabstände und Tipps an den neuen Platz anpassen?', 'Anpassen lassen', 'primary', 'Nein danke');
            if (ok) openAdviceSheet(record.id, moveEvent.id, null);
            return;
          }
          toast(plant ? (moveEvent ? 'Neuer Platz gespeichert' : 'Änderungen gespeichert') : `${record.name} hinzugefügt`);
          go(`/plant/${record.id}`);
        } catch (ex) {
          err.textContent = `Speichern fehlgeschlagen: ${ex.message}`;
          submit.disabled = false;
        }
      });

      app.querySelector('#archive-plant')?.addEventListener('click', () => openArchiveSheet(plant));
      const del = app.querySelector('#delete-plant');
      if (del) {
        del.addEventListener('click', async () => {
          const ok = await confirmBox(`${plant.name} mit allen Fotos und Einträgen löschen? Das lässt sich nicht rückgängig machen.${plant.archived ? '' : ' Mit „Ins Archiv“ bleibt der Verlauf dagegen erhalten.'}`, 'Pflanze löschen');
          if (!ok) return;
          const evs = await db.byIndex('events', 'plantId', plant.id);
          const skipEventIds = new Set(evs.map((e) => e.id));
          for (const ev of evs) {
            await db.del('events', ev.id);
            if (ev.photoId) await deletePhotoIfUnused(ev.photoId, { skipPlantId: plant.id, skipEventIds });
          }
          await db.del('plants', plant.id);
          if (plant.photoId) await deletePhotoIfUnused(plant.photoId, { skipPlantId: plant.id, skipEventIds });
          const rest = (await db.all('plants')).filter((x) => x.speciesId === plant.speciesId);
          const sp = await db.get('species', plant.speciesId);
          if (sp && !rest.length) {
            const alsoSpecies = await confirmBox(`Die Art ${sp.name} wird jetzt von keiner Pflanze mehr genutzt. Auch löschen?`, 'Art löschen');
            if (alsoSpecies) await db.del('species', sp.id);
          }
          toast(`${plant.name} gelöscht`);
          go('/');
        });
      }
    },
  };
}

// ---------- Ansicht: Arten

async function viewSpeciesList(urls) {
  const all = await loadAll();
  const { species, allPlants: plants, eventsByPlant } = all;
  const pr = plants.length ? Progress.computeProgress(all, D.todayISO()) : null;
  const byS = new Map();
  // Archivierte Pflanzen gehören weiter zur Art, damit sie nicht als unbenutzt gelöscht wird
  plants.forEach((p) => { if (!byS.has(p.speciesId)) byS.set(p.speciesId, []); byS.get(p.speciesId).push(p); });
  const unused = species.filter((sp) => !byS.has(sp.id));

  const head = topBar({ backTo: '/profile', backLabel: 'Profil', title: 'Arten', action: `<a class="bar-link" href="#/species/new">Neu</a>` });
  if (!species.length) {
    return { html: head + emptyState('Noch keine Arten. Sie entstehen automatisch, wenn du eine Pflanze per Foto hinzufügst.', '/species/new', 'Art von Hand anlegen'), title: 'Arten' };
  }

  const cards = await Promise.all(species.map(async (sp) => {
    const ps = byS.get(sp.id) || [];
    const cover = ps.map((p) => coverPhotoId(p, eventsByPlant.get(p.id))).find(Boolean);
    const img = await photoUrl(cover, 'thumb', urls);
    const sh = sp.short || {};
    const facts = [
      [icon.drop, num(sp.waterSummer) === num(sp.waterWinter) ? `Alle ${sp.waterSummer} Tage` : `Alle ${sp.waterSummer} / ${sp.waterWinter} Tage`],
      [icon.sun, sh.light || shortText(sp.light)],
      [icon.alert, sh.toxicity || shortText(sp.toxicity)],
    ].filter(([, t]) => t);
    return `<article class="sp-card ${ps.length ? '' : 'is-unused'}">
      <a class="sp-main" href="#/species/${esc(sp.id)}/edit">
        <span class="sp-img">${img ? `<img src="${img}" alt="">` : `<span class="sp-fig">${ps.length && pr ? Progress.figureFor(pr.byPlant.get(ps[0].id), sp) : G.plantFigure({ level: 3, seed: sp.id, kind: G.leafKind(sp) })}</span>`}</span>
        <span class="sp-text"><span class="sp-name">${esc(sp.name)}</span>${sp.scientificName ? `<span class="sci">${esc(sp.scientificName)}</span>` : ''}</span>
        <span class="row-chevron">${icon.chevron}</span>
      </a>
      <div class="sp-facts">${facts.map(([ic, t]) => `<span>${ic}${esc(t)}</span>`).join('')}</div>
      <div class="sp-foot">
        ${ps.length
          ? `<span class="muted small">${esc(nameList(ps.map((p) => (p.archived ? `${p.name} (Archiv)` : p.name)), 3))}</span>`
          : `<span class="muted small">Keine Pflanze</span><button type="button" class="link-btn danger-link small" data-del-species="${esc(sp.id)}">Löschen</button>`}
      </div>
    </article>`;
  }));

  const html = head
    + `<p class="muted small sec-note sp-intro">Steckbriefe deiner Arten. Antippen zum Bearbeiten.</p>`
    + (unused.length > 1 ? `<button type="button" class="btn ghost block" id="del-unused">${icon.trash}<span>${unused.length} unbenutzte Arten löschen</span></button>` : '')
    + `<div class="sp-list">${cards.join('')}</div>`;

  return {
    html,
    title: 'Arten',
    bind() {
      app.querySelectorAll('[data-del-species]').forEach((b) => b.addEventListener('click', async () => {
        const sp = species.find((x) => x.id === b.dataset.delSpecies);
        if (!sp || !(await confirmBox(`Art ${sp.name} löschen?`, 'Art löschen'))) return;
        await db.del('species', sp.id);
        toast(`Art ${sp.name} gelöscht`);
        render();
      }));
      app.querySelector('#del-unused')?.addEventListener('click', async () => {
        if (!(await confirmBox(`${unused.length} Arten ohne Pflanze löschen? (${unused.map((x) => x.name).join(', ')})`, 'Alle löschen'))) return;
        for (const sp of unused) await db.del('species', sp.id);
        toast(`${unused.length} Arten gelöscht`);
        render();
      });
    },
  };
}

function monthChips(name, selected) {
  const set = new Set(selected || []);
  return `<div class="months">${MONTH_LABELS.map((m, i) => `<label class="chip"><input type="checkbox" name="${name}" value="${i + 1}" ${set.has(i + 1) ? 'checked' : ''}><span>${m}</span></label>`).join('')}</div>`;
}

async function viewSpeciesForm(urls, id, params) {
  const sp = id ? await db.get('species', id) : null;
  if (id && !sp) return { redirect: '/species' };
  const backParam = params.get('back');
  const backTo = backParam || '/species';
  const plants = id ? (await db.all('plants')).filter((p) => p.speciesId === id) : [];

  const html = topBar({ backTo, title: id ? 'Art bearbeiten' : 'Neue Art' })
    + `<form class="form" id="species-form" novalidate>
      <label class="field"><span>Name der Art</span><input name="name" value="${esc(sp?.name || '')}" placeholder="z. B. Monstera" autocomplete="off" required></label>
      <fieldset class="field">
        <legend>Gießen</legend>
        <div class="two">
          <label class="field"><span>Sommer, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="waterSummer" value="${esc(sp?.waterSummer || '')}" placeholder="z. B. 7" required></label>
          <label class="field"><span>Winter, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="waterWinter" value="${esc(sp?.waterWinter || '')}" placeholder="z. B. 14" required></label>
        </div>
        <small>Sommer ist April bis September, Winter Oktober bis März.</small>
      </fieldset>
      <fieldset class="field">
        <legend>Düngen <em>optional</em></legend>
        ${monthChips('fertilize', sp?.fertilizeMonths)}
        <small>Tipp die Monate an, in denen gedüngt wird.</small>
      </fieldset>
      <fieldset class="field">
        <legend>Umtopfen <em>optional</em></legend>
        ${monthChips('repot', sp?.repotMonths)}
        <small>Die besten Monate zum Umtopfen.</small>
      </fieldset>
      <label class="field"><span>Licht <em>optional</em></span>
        <select name="light">
          <option value="">Nicht festgelegt</option>
          ${LIGHT_OPTIONS.map((o) => `<option ${sp?.light === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
        </select>
      </label>
      <label class="field"><span>Erde <em>optional</em></span><textarea name="soil" rows="2" placeholder="z. B. 2 Teile Zimmerpflanzenerde, 1 Teil Bims">${esc(sp?.soil || '')}</textarea></label>
      <label class="field"><span>Profi-Tipps und Hinweise <em>optional</em></span><textarea name="notes" rows="3" placeholder="z. B. mag hohe Luftfeuchtigkeit, kalkarmes Wasser">${esc(sp?.notes || '')}</textarea></label>
      <details class="more">
        <summary>Weitere Pflegeinfos</summary>
        <div class="more-fields">
          <label class="field"><span>Botanischer Name</span><input name="scientificName" value="${esc(sp?.scientificName || '')}" placeholder="z. B. Monstera deliciosa" autocomplete="off"></label>
          <label class="field"><span>So gießen</span><textarea name="waterMethod" rows="2">${esc(sp?.waterMethod || '')}</textarea></label>
          <label class="field"><span>Wasser</span><input name="waterType" value="${esc(sp?.waterType || '')}" placeholder="z. B. kalkarm, zimmerwarm"></label>
          <label class="field"><span>Standort im Detail</span><textarea name="lightDetail" rows="2">${esc(sp?.lightDetail || '')}</textarea></label>
          <div class="two">
            <label class="field"><span>Ideale Temperatur</span><input name="tempIdeal" value="${esc(sp?.tempIdeal || '')}" placeholder="18 bis 24 °C"></label>
            <label class="field"><span>Nicht unter … °C</span><input type="number" inputmode="numeric" name="tempMinC" value="${esc(Number.isFinite(sp?.tempMinC) ? sp.tempMinC : '')}" placeholder="12"></label>
          </div>
          <label class="field"><span>Luftfeuchte</span><textarea name="humidity" rows="2">${esc(sp?.humidity || '')}</textarea></label>
          <label class="field"><span>Dünger und Dosierung</span><textarea name="fertilizeDetail" rows="2">${esc(sp?.fertilizeDetail || '')}</textarea></label>
          <label class="field"><span>Woran erkenne ich, dass Umtopfen nötig ist?</span><textarea name="repotSigns" rows="2">${esc(sp?.repotSigns || '')}</textarea></label>
          <label class="field"><span>Vermehrung</span><textarea name="propagation" rows="2">${esc(sp?.propagation || '')}</textarea></label>
          <fieldset class="field"><legend>Beste Monate für Ableger</legend>${monthChips('propagate', sp?.propagationMonths)}</fieldset>
          <label class="field"><span>Giftigkeit</span><input name="toxicity" value="${esc(sp?.toxicity || '')}" placeholder="z. B. giftig für Katzen"></label>
          <label class="field"><span>Typische Probleme</span><textarea name="problems" rows="4">${esc(sp?.problems || '')}</textarea></label>
        </div>
      </details>
      <p class="form-error" role="alert"></p>
      <button type="submit" class="btn primary block">Art speichern</button>
      ${id ? `<button type="button" class="btn danger block" id="delete-species">${icon.trash}<span>Art löschen</span></button>` : ''}
    </form>`;

  return {
    html,
    title: id ? 'Art bearbeiten' : 'Neue Art',
    bind() {
      const form = app.querySelector('#species-form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = form.querySelector('.form-error');
        const name = form.name.value.trim();
        const summer = num(form.waterSummer.value);
        const winter = num(form.waterWinter.value);
        if (!name) { err.textContent = 'Gib der Art einen Namen.'; form.name.focus(); return; }
        if (!summer || summer > 365) { err.textContent = 'Trag für den Sommer eine Zahl zwischen 1 und 365 Tagen ein.'; form.waterSummer.focus(); return; }
        if (!winter || winter > 365) { err.textContent = 'Trag für den Winter eine Zahl zwischen 1 und 365 Tagen ein.'; form.waterWinter.focus(); return; }
        const months = (n) => [...form.querySelectorAll(`input[name="${n}"]:checked`)].map((c) => Number(c.value));
        const record = {
          ...(sp || { id: uid(), createdAt: Date.now() }),
          name,
          waterSummer: summer,
          waterWinter: winter,
          fertilizeMonths: months('fertilize'),
          repotMonths: months('repot'),
          light: form.light.value,
          soil: form.soil.value.trim(),
          notes: form.notes.value.trim(),
          scientificName: form.scientificName.value.trim(),
          waterMethod: form.waterMethod.value.trim(),
          waterType: form.waterType.value.trim(),
          lightDetail: form.lightDetail.value.trim(),
          tempIdeal: form.tempIdeal.value.trim(),
          tempMinC: form.tempMinC.value.trim() === '' ? null : Math.round(Number(form.tempMinC.value)),
          humidity: form.humidity.value.trim(),
          fertilizeDetail: form.fertilizeDetail.value.trim(),
          repotSigns: form.repotSigns.value.trim(),
          propagation: form.propagation.value.trim(),
          propagationMonths: months('propagate'),
          toxicity: form.toxicity.value.trim(),
          problems: form.problems.value.trim(),
        };
        if (!Number.isFinite(record.tempMinC)) record.tempMinC = null;
        delete record.incomplete;
        try {
          await db.put('species', record);
          requestPersistence();
          if (!sp) lastCreatedSpeciesId = record.id;
          toast(sp ? 'Änderungen gespeichert' : `Art ${name} angelegt`);
          go(backTo);
        } catch (ex) {
          err.textContent = `Speichern fehlgeschlagen: ${ex.message}`;
        }
      });

      const del = app.querySelector('#delete-species');
      if (del) {
        del.addEventListener('click', async () => {
          if (plants.length) {
            await confirmBox(`Diese Art wird noch von ${plural(plants.length, 'Pflanze', 'Pflanzen')} genutzt (${plants.map((p) => p.name).join(', ')}). Ordne sie zuerst einer anderen Art zu oder lösche sie.`, null);
            return;
          }
          const ok = await confirmBox(`Art ${sp.name} löschen?`, 'Art löschen');
          if (!ok) return;
          await db.del('species', sp.id);
          toast(`Art ${sp.name} gelöscht`);
          go('/species');
        });
      }
    },
  };
}

// ---------- Gemeinsamer Haushalt in den Einstellungen (ab 2.20.0)

function togetherShort() {
  const t = Together.info();
  if (!t.on) return 'Aus';
  return t.others.length ? `Mit ${t.others.join(', ')}` : 'Wartet auf Mitglieder';
}
function togetherStatus() {
  const t = Together.info();
  if (t.status === 'error') return { text: t.error, error: true };
  if (t.status === 'connecting' || t.status === 'off') return { text: 'Verbinde …' };
  const parts = [];
  if (t.pending) parts.push(`${t.pending} ${t.pending === 1 ? 'Änderung' : 'Änderungen'}`);
  if (t.photosUp) parts.push(`${t.photosUp} ${t.photosUp === 1 ? 'Foto' : 'Fotos'} hochladen`);
  if (t.photosDown) parts.push(`${t.photosDown} ${t.photosDown === 1 ? 'Foto' : 'Fotos'} laden`);
  if (parts.length) return { text: `Wird abgeglichen: ${parts.join(', ')}` };
  if (!t.lastSync) return { text: 'Verbunden, alles abgeglichen' };
  const min = Math.round((Date.now() - t.lastSync) / 60000);
  return { text: `Abgeglichen ${min < 1 ? 'gerade eben' : min < 60 ? `vor ${min} Min.` : `vor ${Math.round(min / 60)} Std.`}` };
}
function togetherBody() {
  const t = Together.info();
  if (!t.on) {
    return `<p class="prose small">Teile alles mit jemandem, mit dem du zusammenwohnst: Pflanzen, Gießen und Pflege, Fotos, Aussaaten, Wunsch- und Einkaufsliste. Ihr seht beide dasselbe und könnt beide eintragen. Profil, Punkte, Abzeichen, Freunde und Einstellungen bleiben bei jedem selbst.</p>
      <button type="button" class="btn primary block" id="tg-create">${icon.userPlus}<span>Haushalt gründen</span></button>
      <button type="button" class="btn ghost block" id="tg-accept">${icon.link}<span>Einladung annehmen</span></button>
      <p class="muted small">Alles ist verschlüsselt, der Server kann nichts lesen. Fotos werden verkleinert geteilt.</p>`;
  }
  const st = togetherStatus();
  return `<p class="tg-who">${t.others.length ? `Gemeinsam mit <b>${esc(t.others.join(', '))}</b>` : 'Noch niemand beigetreten. Schick eine Einladung.'}</p>
    <p class="tg-status ${st.error ? 'is-error' : ''}" id="tg-status" role="status">${esc(st.text)}</p>
    <button type="button" class="btn primary block" id="tg-invite">${icon.userPlus}<span>Jemanden einladen</span></button>
    ${t.owner ? `<button type="button" class="btn ghost block" id="tg-rotate">${icon.lock}<span>Alte Einladungen sperren</span></button>` : ''}
    <button type="button" class="btn ghost block" id="tg-leave">Haushalt verlassen</button>
    <p class="muted small">Beim Verlassen bleibt alles auf deinem iPhone, es wird nur nicht mehr abgeglichen.</p>`;
}
let togetherOff = null;
function bindTogether(root) {
  togetherOff?.();
  togetherOff = Together.onUpdate(() => {
    const el = document.getElementById('tg-status');
    const v = document.getElementById('tg-v');
    if (!el && !v) { togetherOff?.(); togetherOff = null; return; }
    if (el) { const st = togetherStatus(); el.textContent = st.text; el.classList.toggle('is-error', !!st.error); }
    if (v) v.textContent = togetherShort();
  });
  root.querySelector('#tg-create')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await Together.create();
      toast('Haushalt gegründet');
      await render();
      Friends.openHouseholdInvite();
    } catch (ex) {
      toast(ex.message);
      btn.disabled = false;
    }
  });
  root.querySelector('#tg-accept')?.addEventListener('click', () => Friends.openAccept());
  root.querySelector('#tg-invite')?.addEventListener('click', () => Friends.openHouseholdInvite());
  root.querySelector('#tg-rotate')?.addEventListener('click', async (e) => {
    const ok = await confirmBox('Alle alten Haushalts-Einladungen sperren? Aktuelle Mitglieder bleiben verbunden, aber alte Einladungscodes und entfernte Personen können nicht mehr beitreten.', 'Sperren', 'primary');
    if (!ok) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await Together.rotateSecret();
      toast('Alte Einladungen gesperrt');
    } catch (ex) {
      toast(ex.message || 'Sperren hat nicht geklappt.');
    } finally {
      btn.disabled = false;
    }
  });
  root.querySelector('#tg-leave')?.addEventListener('click', async () => {
    const t = Together.info();
    const ok = await confirmBox(`Haushalt verlassen? Alles bleibt auf deinem iPhone, wird aber nicht mehr${t.others.length ? ` mit ${t.others.join(', ')}` : ''} abgeglichen.`, 'Verlassen', 'danger');
    if (!ok) return;
    await Together.leave();
    toast('Haushalt verlassen');
    render();
  });
}

// ---------- Ansicht: Einstellungen

async function viewSettings(urls, params) {
  const openParam = params?.get('open');
  if (openParam) openSettings.add(openParam);
  const reminder = Cal.getPrefs();
  const all = await loadAll();
  const seasonItems = Cal.seasonEvents(all.plants, all.speciesById);
  const hasKey = AI.hasKey();
  const model = AI.getModel();
  const known = AI.MODELS.some((m) => m.id === model);

  const theme = getTheme();
  const open = (k) => (openSettings.has(k) ? 'open' : '');
  const row = (k, ic, label, value, body, idV = '') => `<details class="set-row" data-sec="${k}" ${open(k)}>
      <summary><span class="set-k">${ic}<span>${label}</span></span><span class="set-v"${idV ? ` id="${idV}"` : ''}>${value}</span><span class="crow-chev">${icon.chevDown}</span></summary>
      <div class="set-body">${body}</div>
    </details>`;

  const look = Look.getLook();
  const homeCards = Look.getHomeCards();
  const cardName = Object.fromEntries(Look.HOME_CARDS.map(([k, l]) => [k, l]));
  const accentName = Look.ACCENTS.find(([k]) => k === look.accent)?.[1] || 'Moos';
  const html = topBar({ backTo: '/profile', backLabel: 'Profil', title: 'Einstellungen' }) + `
    <div class="set-group">
      ${row('mode', icon.leaf, 'Ansicht', Mode.simple() ? 'Einsteiger' : 'Profi', `
        <div class="look-line col"><span class="look-k">Wie viel die Pflanzenseite zeigt<small>Einsteiger: das Wichtigste, Gießen und Pflege in Kurzform, kurze KI-Antworten. Profi: alle Details wie Erdfeuchte-Vorhersage, Gießmenge und Raumklima.</small></span>
          <div class="mini-seg" role="group" aria-label="Ansicht">
            ${[['simple', 'Einsteiger'], ['pro', 'Profi']].map(([k, l]) => `<button type="button" data-mode-set="${k}" aria-pressed="${Mode.mode() === k}">${l}</button>`).join('')}
          </div>
        </div>`, 'mode-v')}
      ${row('look', icon.sun, 'Darstellung', `${theme === 'auto' ? 'Auto' : theme === 'dark' ? 'Dunkel' : 'Hell'}, ${esc(accentName)}`, `
        <div class="look-line"><span class="look-k">Modus</span>
          <div class="mini-seg" role="group" aria-label="Modus">
            ${[['auto', 'Auto'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([k, l]) => `<button type="button" data-theme-set="${k}" aria-pressed="${theme === k}">${l}</button>`).join('')}
          </div>
        </div>
        <div class="look-line col"><span class="look-k">Akzentfarbe</span>
          <div class="swatches" role="group" aria-label="Akzentfarbe">${Look.ACCENTS.map(([k, l, c]) => `<button type="button" class="swatch" data-accent="${k}" aria-pressed="${look.accent === k}" style="--sw:${c}"><span class="sw-dot"></span><span>${esc(l)}</span></button>`).join('')}</div>
        </div>
        <div class="look-line"><span class="look-k">Schriftgröße</span>
          <div class="mini-seg" role="group" aria-label="Schriftgröße">
            ${[['normal', 'Normal'], ['large', 'Groß']].map(([k, l]) => `<button type="button" data-size-set="${k}" aria-pressed="${look.size === k}">${l}</button>`).join('')}
          </div>
        </div>
        <label class="look-line check-line"><span class="look-k">Saison-Look<small>Farbton nach Jahreszeit, im Winter ein paar Schneeflocken</small></span><input type="checkbox" class="switch" id="season-set" ${look.season ? 'checked' : ''}></label>
        <label class="look-line check-line"><span class="look-k">Drinnen und Draußen getrennt<small>Zwei Reiter auf der Startseite, sobald Pflanzen draußen stehen. Aus: alles in einer Liste.</small></span><input type="checkbox" class="switch" id="split-set" ${Out.splitOn() ? 'checked' : ''}></label>
        <div class="look-line col"><span class="look-k">Startseite<small>Ein- und ausblenden, mit den Pfeilen sortieren</small></span>
          <ul class="card-order">${homeCards.order.map((k, i) => `<li data-card="${k}">
            <span class="co-name">${esc(cardName[k])}</span>
            ${k === 'plants' ? '<span class="co-fixed">immer an</span>' : `<input type="checkbox" class="switch" data-card-show="${k}" aria-label="${esc(cardName[k])} anzeigen" ${homeCards.hidden.includes(k) ? '' : 'checked'}>`}
            <button type="button" class="co-move" data-move="-1" aria-label="${esc(cardName[k])} nach oben" ${i === 0 ? 'disabled' : ''}>${icon.chevDown}</button>
            <button type="button" class="co-move down" data-move="1" aria-label="${esc(cardName[k])} nach unten" ${i === homeCards.order.length - 1 ? 'disabled' : ''}>${icon.chevDown}</button>
          </li>`).join('')}</ul>
        </div>
      `)}
    </div>

    <div class="set-group">
      ${row('game', icon.spark, 'Aufgaben und Punkte', esc(`Punkte ${{ auto: 'automatisch', on: 'an', off: 'aus' }[Progress.gameMode()]}`), `
        <div class="look-line col"><span class="look-k">Punkte, Stufen und Abzeichen<small>Automatisch: erscheinen nach der ersten Woche, wenn das Gießen sitzt</small></span>
          <div class="mini-seg" role="group" aria-label="Punkte, Stufen und Abzeichen">
            ${[['auto', 'Automatisch'], ['on', 'An'], ['off', 'Aus']].map(([k, l]) => `<button type="button" data-game-set="${k}" aria-pressed="${Progress.gameMode() === k}">${l}</button>`).join('')}
          </div>
        </div>
        <p class="look-k set-sub">Welche Aufgaben erscheinen</p>
        ${Tasks.TASK_KINDS.map(([k, l]) => `<label class="look-line check-line"><span class="look-k">${esc(l)}${k === 'check' && !hasKey ? '<small>Braucht den KI-Schlüssel</small>' : ''}</span><input type="checkbox" class="switch" data-task-kind="${k}" ${Tasks.tasksOff().includes(k) ? '' : 'checked'}></label>`).join('')}
      `)}
      ${row('twin', icon.cloud, 'Vorhersage und Wetter', esc(!Twin.enabled() ? 'Aus' : Weather.place() ? Weather.place().name : 'Ohne Wetter'), `
        <p class="muted small">Die App simuliert für jede Pflanze, wie die Erde austrocknet, und lernt aus deinen Rückmeldungen beim Gießen. Mit deinem Ort rechnet sie zusätzlich mit Sonnenstunden und Temperatur. Das Wetter kommt von Open-Meteo, kostenlos und ohne Konto. Übertragen wird nur der auf etwa einen Kilometer gerundete Ort. Wetterdaten: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0).</p>
        <label class="look-line check-line"><span class="look-k">Intelligente Vorhersage<small>Aus: feste Gießabstände wie früher</small></span><input type="checkbox" class="switch" id="twin-set" ${Twin.enabled() ? 'checked' : ''}></label>
        <div class="look-line col"><span class="look-k">Ort für das Wetter<small>${Weather.place() ? esc(Weather.place().name) : 'Noch keiner festgelegt'}</small></span>
          <div class="own-row"><input id="place-q" placeholder="z. B. Köln" autocomplete="off" enterkeyhint="search"><button type="button" class="btn ghost" id="place-go">Suchen</button></div>
          <ul class="place-results" id="place-results"></ul>
          <button type="button" class="text-link link-btn" id="place-gps">Aktuellen Standort verwenden</button>
          ${Weather.place() ? '<button type="button" class="text-link link-btn" id="place-clear">Ort entfernen</button>' : ''}
          <p class="form-status" id="place-status" role="status"></p>
        </div>`)}
      ${row('reminder', icon.calendar, 'Gieß-Erinnerung', esc(reminder.addedAt ? reminderShort(reminder) : 'Aus'), `
        <p class="muted small">Ein wiederkehrender Kalendertermin erinnert dich, in die App zu schauen.</p>
        <div class="rem-grid">
          <label class="field"><span>Uhrzeit</span><input type="time" id="rem-time" value="${esc(reminder.time)}"></label>
          <div class="seg days">${Cal.WEEKDAYS.map(([k, l]) => `<button type="button" class="seg-btn" data-day="${k}" aria-pressed="${reminder.days.includes(k)}">${l}</button>`).join('')}</div>
        </div>
        <button type="button" class="btn primary block" id="rem-add">${icon.calendar}<span>Zum Kalender hinzufügen</span></button>
        <button type="button" class="text-link link-btn" id="rem-share">Klappt nicht? Als Datei teilen</button>
        <p class="form-status" id="rem-status" role="status"></p>`, 'rem-state')}
      ${row('season', icon.spark, 'Saison-Termine', seasonItems.length ? `${seasonItems.length} ${seasonItems.length === 1 ? 'Termin' : 'Termine'}` : 'Keine', seasonItems.length
        ? `<ul class="season-list">${seasonItems.map((e) => `<li><span>${esc(D.formatDayMonth(e.iso))}</span>${esc(e.summary)}</li>`).join('')}</ul>
          <button type="button" class="btn ghost block" id="season-add">${icon.calendar}<span>Saison-Termine hinzufügen</span></button>`
        : '<p class="muted small">Sie entstehen, sobald deine Arten Dünge-, Umtopf- oder Ablegermonate haben.</p>')}
    </div>

    <div class="set-group">
      ${row('ai', icon.scan, 'KI', esc(hasKey ? AI.modelName(model) : 'Kein Schlüssel'), `
        <form class="form compact" id="ai-form" novalidate>
          <label class="field"><span>${hasKey ? 'Neuer Schlüssel' : 'Schlüssel'}</span>
            <input name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${hasKey ? 'Gespeichert, nur zum Ändern ausfüllen' : 'AIza…'}">
          </label>
          <label class="field"><span>Modell</span>
            <select name="model">
              ${AI.MODELS.map((m) => `<option value="${esc(m.id)}" ${m.id === model ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}
              <option value="custom" ${known ? '' : 'selected'}>Anderes Modell</option>
            </select>
          </label>
          <label class="field" id="custom-model" ${known ? 'hidden' : ''}><span>Modellname</span>
            <input name="customModel" value="${esc(known ? '' : model)}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="z. B. gemini-3.6-flash">
          </label>
          <p class="form-status" role="status"></p>
          <div class="btn-row">
            <button type="button" class="btn ghost" id="ai-test">Testen</button>
            <button type="submit" class="btn primary">Speichern</button>
          </div>
          ${hasKey ? '<button type="button" class="link-btn danger-link" id="ai-delete">Schlüssel löschen</button>' : ''}
        </form>
        <details class="why"><summary>So bekommst du einen Schlüssel</summary>
          <ol class="steps">
            <li>Öffne <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> und melde dich mit Google an.</li>
            <li>Tipp auf „Create API key“ und kopier den Schlüssel.</li>
            <li>Füg ihn oben ein, dann „Speichern“ und „Testen“.</li>
          </ol>
          <p class="muted small">Kostenlos. Hinterlege bei Google keine Zahlungsdaten, dann entstehen auch keine Kosten.</p>
        </details>`, 'ai-state')}
      ${(() => { const bk = backupAmpelInfo(all.allPlants, all.events); return row('backup', icon.download, 'Datensicherung', `<span class="ampel-dot ${bk.level}" aria-hidden="true"></span>${esc(bk.short)}`, `
        <p class="muted small">Alle Arten, Pflanzen, Einträge und Fotos, dazu Aussaaten, Raumklima und deine Listen, in einer Datei. Am besten in iCloud Drive über „In Dateien sichern“. Beim Import bleibt alles erhalten, was schon auf dem Gerät ist.</p>
        <div class="storage-box" id="flora-storage"><b>Speicher-Wächter</b><span>Speicherbedarf wird berechnet …</span></div>
        <div class="btn-row backup-actions">
          <button type="button" class="btn primary" id="backup-make">${icon.download}<span>Sichern</span></button>
          <button type="button" class="btn primary" id="backup-save" hidden>${icon.download}<span>Speichern</span></button>
          <label class="btn ghost" for="backup-file">${icon.upload}<span>Importieren</span></label>
        </div>
        <input type="file" id="backup-file" accept=".json,application/json" class="visually-hidden">
        <p class="form-status" id="backup-status" role="status"></p>`, 'backup-state'); })()}
    </div>

    <div class="set-group">
      ${row('together', icon.friends, 'Gemeinsamer Haushalt', esc(togetherShort()), togetherBody(), 'tg-v')}
      ${row('household', icon.user, 'Haushalt', esc(Household.label() || 'Keine Angabe'), `
        <p class="muted small">Wer lebt bei dir? Dann warnt die App bei giftigen Pflanzen, schlägt unter „Entdecken“ ungiftige vor und die KI achtet bei Antworten darauf.</p>
        <div class="seg" role="group" aria-label="Im Haushalt">${Household.MEMBERS.map(([k, l]) => `<button type="button" class="seg-btn" data-hh="${k}" aria-pressed="${Household.get().includes(k)}">${esc(l)}</button>`).join('')}</div>`, 'hh-state')}
    </div>

    <div class="set-group">
      ${row('privacy', icon.lock, 'Datenschutz', 'Auf dem Gerät', `<div class="priv-list">
        <p><strong>Auf deinem Gerät:</strong> Pflanzen, Fotos, Pflegetagebuch, Aussaaten, Raumklima und dein Gemini-Schlüssel bleiben lokal auf diesem Gerät – ohne Konto oder Werbung.</p>
        <p><strong>Google Gemini (KI):</strong> Nur wenn du eine Pflanze erkennst oder um Rat fragst, wird das Foto mit den nötigen Angaben direkt über deinen Schlüssel an Google Gemini gesendet.</p>
        <p><strong>Wetter (Open-Meteo):</strong> Für Frostwarnungen und Pflege-Tipps wird nur der eingestellte Ort (ohne Namen oder Geräte-ID) abgefragt.</p>
        <p><strong>Artenbilder (Wikimedia / iNaturalist):</strong> Optional zum Nachladen von Beispielbildern bei der Erkennung neuer Arten.</p>
        <p><strong>Haushalt &amp; Freunde (optional):</strong> Wenn aktiv, verlassen Daten dein Gerät nur verschlüsselt mit deinem eigenen geheimen Schlüssel über Firebase – der Server kann sie nicht lesen.</p>
      </div>`)}
      <div class="set-row static"><span class="set-k">${icon.spark}<span>Anleitung</span></span><button type="button" class="link-btn small" id="tour-again">Erneut anzeigen</button></div>
      <div class="set-row static"><span class="set-k">${icon.leaf}<span>Version</span></span><span class="set-v">${APP_VERSION}</span></div>
    </div>
    <p class="set-copy">© 2026 Schollini. Alle Rechte vorbehalten. Cultor Flora darf ohne Erlaubnis nicht kopiert oder als eigene App weitergegeben werden.</p>`;

  return {
    html,
    title: 'Einstellungen',
    bind() {
      // Haushalt
      app.querySelectorAll('[data-hh]').forEach((b) => b.addEventListener('click', () => {
        const now = Household.get();
        const k = b.dataset.hh;
        Household.set(now.includes(k) ? now.filter((x) => x !== k) : [...now, k]);
        app.querySelectorAll('[data-hh]').forEach((x) => x.setAttribute('aria-pressed', String(Household.get().includes(x.dataset.hh))));
        app.querySelector('#hh-state').textContent = Household.label() || 'Keine Angabe';
      }));

      // Vorhersage und Wetter
      app.querySelector('#twin-set')?.addEventListener('change', (e) => { Twin.setEnabled(e.target.checked); render(); });
      const placeStatus = app.querySelector('#place-status');
      const usePlace = async (p) => {
        placeStatus.textContent = 'Wetter wird geladen …';
        try {
          await Weather.setPlace(p);
          Twin.clearMemo();
          placeStatus.textContent = '';
          toast(`Ort gespeichert: ${p.name}`);
          render();
        } catch (ex) {
          placeStatus.textContent = `Ort gespeichert, aber das Wetter kam nicht an (${ex.message}). Die App versucht es später noch einmal.`;
        }
      };
      const placeGo = async () => {
        const q = app.querySelector('#place-q').value.trim();
        const list = app.querySelector('#place-results');
        if (q.length < 2) { placeStatus.textContent = 'Gib mindestens zwei Buchstaben ein.'; return; }
        placeStatus.textContent = 'Suche …';
        try {
          const found = await Weather.searchPlace(q);
          placeStatus.textContent = found.length ? '' : 'Nichts gefunden. Versuch es mit der nächsten größeren Stadt.';
          list.innerHTML = found.map((f, i) => `<li><button type="button" class="place-opt" data-pi="${i}">${esc(f.name)}</button></li>`).join('');
          list.querySelectorAll('[data-pi]').forEach((b) => b.addEventListener('click', () => usePlace(found[Number(b.dataset.pi)])));
        } catch (ex) {
          placeStatus.textContent = ex.message;
        }
      };
      app.querySelector('#place-go')?.addEventListener('click', placeGo);
      app.querySelector('#place-q')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); placeGo(); } });
      app.querySelector('#place-gps')?.addEventListener('click', () => {
        if (!navigator.geolocation) { placeStatus.textContent = 'Dein Gerät gibt keinen Standort heraus. Such den Ort stattdessen.'; return; }
        placeStatus.textContent = 'Standort wird bestimmt …';
        navigator.geolocation.getCurrentPosition(
          (pos) => usePlace({ name: 'Aktueller Standort', lat: pos.coords.latitude, lon: pos.coords.longitude }),
          () => { placeStatus.textContent = 'Kein Zugriff auf den Standort. Such den Ort stattdessen.'; },
          { maximumAge: 3600000, timeout: 15000 },
        );
      });
      app.querySelector('#place-clear')?.addEventListener('click', async () => { await Weather.clearPlace(); Twin.clearMemo(); render(); });

      const form = app.querySelector('#ai-form');
      const status = form.querySelector('.form-status');
      const customWrap = app.querySelector('#custom-model');
      form.model.addEventListener('change', () => { customWrap.hidden = form.model.value !== 'custom'; });

      const saveValues = () => {
        const newKey = AI.cleanKey(form.key.value);
        if (newKey) AI.setKey(newKey);
        const m = form.model.value === 'custom' ? form.customModel.value.trim() : form.model.value;
        AI.setModel(m || AI.MODELS[0].id);
        return !!newKey;
      };

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (form.model.value === 'custom' && !form.customModel.value.trim()) {
          status.textContent = 'Trag einen Modellnamen ein oder wähl ein Modell aus der Liste.';
          return;
        }
        const keyChanged = saveValues();
        toast(keyChanged ? 'Schlüssel gespeichert' : 'Einstellungen gespeichert');
        render();
      });

      app.querySelector('#ai-test').addEventListener('click', async (e) => {
        saveValues();
        form.key.value = '';
        if (!AI.hasKey()) { status.textContent = 'Trag zuerst einen Schlüssel ein.'; return; }
        const btn = e.currentTarget;
        btn.disabled = true;
        status.textContent = 'Verbindung wird getestet …';
        try {
          const t = await AI.testConnection({
            onStatus: (n, max) => { status.textContent = `Schlüssel wird aktiviert … (${n}/${max})`; },
          });
          status.textContent = t.fallbackFrom
            ? `${AI.modelName(t.fallbackFrom)} ist gerade nicht erreichbar. ${AI.modelName(t.model)} funktioniert und wird bei Bedarf automatisch verwendet.`
            : 'Verbindung klappt. Die KI ist bereit.';
          status.classList.add('ok');
          app.querySelector('#ai-state').textContent = AI.modelName(t.model);
        } catch (ex) {
          status.classList.remove('ok');
          status.textContent = ex.message;
        } finally {
          btn.disabled = false;
        }
      });

      bindBackup();
      bindReminder(reminder, seasonItems);
      app.querySelector('#tour-again').addEventListener('click', startTour);
      if (openParam) app.querySelector(`.set-row[data-sec="${CSS.escape(openParam)}"]`)?.scrollIntoView({ block: 'start' });
      bindTogether(app);
      app.querySelectorAll('.set-row[data-sec]').forEach((d) => d.addEventListener('toggle', () => {
        if (d.open) openSettings.add(d.dataset.sec); else openSettings.delete(d.dataset.sec);
      }));
      app.querySelectorAll('[data-theme-set]').forEach((b) => b.addEventListener('click', () => {
        setTheme(b.dataset.themeSet);
        app.querySelectorAll('[data-theme-set]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      }));
      app.querySelectorAll('[data-accent]').forEach((b) => b.addEventListener('click', () => {
        Look.setLook({ accent: b.dataset.accent });
        render();
      }));
      app.querySelectorAll('[data-size-set]').forEach((b) => b.addEventListener('click', () => {
        Look.setLook({ size: b.dataset.sizeSet });
        app.querySelectorAll('[data-size-set]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      }));
      app.querySelector('#season-set')?.addEventListener('change', (e) => Look.setLook({ season: e.target.checked }));
      app.querySelector('#split-set')?.addEventListener('change', (e) => {
        Out.setSplit(e.target.checked);
        toast(e.target.checked ? 'Drinnen und Draußen getrennt' : 'Alle Pflanzen in einer Liste');
      });
      app.querySelectorAll('[data-mode-set]').forEach((b) => b.addEventListener('click', () => {
        Mode.setMode(b.dataset.modeSet);
        app.querySelectorAll('[data-mode-set]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        app.querySelector('#mode-v').textContent = Mode.simple() ? 'Einsteiger' : 'Profi';
        toast(Mode.simple() ? 'Einsteiger: Pflanzenseiten zeigen das Wichtigste' : 'Profi: Pflanzenseiten zeigen alle Details');
      }));
      app.querySelectorAll('[data-game-set]').forEach((b) => b.addEventListener('click', () => {
        Progress.setGameMode(b.dataset.gameSet);
        app.querySelectorAll('[data-game-set]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        toast(Progress.gameOn() ? 'Punkte und Abzeichen sind an' : 'Punkte und Abzeichen sind aus');
      }));
      app.querySelectorAll('[data-task-kind]').forEach((c) => c.addEventListener('change', () => Tasks.setTaskOn(c.dataset.taskKind, c.checked)));
      app.querySelectorAll('[data-card-show]').forEach((c) => c.addEventListener('change', () => {
        const cfg = Look.getHomeCards();
        const k = c.dataset.cardShow;
        cfg.hidden = c.checked ? cfg.hidden.filter((x) => x !== k) : [...new Set([...cfg.hidden, k])];
        Look.setHomeCards(cfg);
      }));
      app.querySelectorAll('.co-move').forEach((b) => b.addEventListener('click', () => {
        const cfg = Look.getHomeCards();
        const k = b.closest('li').dataset.card;
        const i = cfg.order.indexOf(k);
        const j = i + Number(b.dataset.move);
        if (j < 0 || j >= cfg.order.length) return;
        [cfg.order[i], cfg.order[j]] = [cfg.order[j], cfg.order[i]];
        Look.setHomeCards(cfg);
        render();
      }));

      const del = app.querySelector('#ai-delete');
      if (del) {
        del.addEventListener('click', async () => {
          const ok = await confirmBox('KI-Schlüssel von diesem Gerät löschen? Die Erkennung per Foto funktioniert dann erst wieder mit neuem Schlüssel.', 'Schlüssel löschen');
          if (!ok) return;
          AI.setKey('');
          toast('Schlüssel gelöscht');
          render();
        });
      }
    },
  };
}

// ---------- Darstellung

const THEME_KEY = 'pflanzen.theme';
const openSettings = new Set();

function getTheme() {
  try { const t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'auto'; } catch { return 'auto'; }
}

function applyTheme(t) {
  const root = document.documentElement;
  if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t;
  const [light, dark] = document.querySelectorAll('meta[name="theme-color"]');
  if (light && dark) {
    if (t === 'auto') {
      light.setAttribute('media', '(prefers-color-scheme: light)'); light.content = '#F5F3EE';
      dark.setAttribute('media', '(prefers-color-scheme: dark)'); dark.content = '#0D1310';
    } else {
      const c = t === 'dark' ? '#0D1310' : '#F5F3EE';
      light.removeAttribute('media'); dark.removeAttribute('media');
      light.content = c; dark.content = c;
    }
  }
}

function setTheme(t) {
  try { if (t === 'auto') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch { /* egal */ }
  applyTheme(t);
}

// ---------- Gieß-Erinnerung im Kalender

function reminderShort(r) {
  const k = r.days.join(',');
  const days = r.days.length === 7 ? 'Täglich'
    : k === 'MO,TU,WE,TH,FR' ? 'Mo–Fr'
      : k === 'SA,SU' ? 'Sa und So'
        : Cal.WEEKDAYS.filter(([d]) => r.days.includes(d)).map(([, l]) => l).join(', ');
  return `${days}, ${r.time}`;
}

function backupAmpelInfo(plants = [], events = []) {
  const t = Backup.lastBackup();
  const days = t ? Math.max(0, Math.floor((Date.now() - t) / 86400000)) : null;
  let friendsAt = 0;
  try { friendsAt = Number(localStorage.getItem('pflanzen.friendsChangedAt') || 0); } catch { /* egal */ }
  const friendsUnsaved = !!friendsAt && (!t || t < friendsAt);
  const newCount = t
    ? plants.filter((p) => (p.createdAt || 0) > t).length + events.filter((e) => (e.createdAt || 0) > t).length
    : plants.length + events.length;
  if (!plants.length && !events.length && !friendsUnsaved) {
    return { level: 'empty', days, newCount: 0, friendsUnsaved, short: 'Noch keine Daten' };
  }
  if (!t) {
    return { level: (plants.length >= 3 || friendsUnsaved) ? 'bad' : 'warn', days: null, newCount, friendsUnsaved, short: 'Noch nie' };
  }
  let level = 'ok';
  if (friendsUnsaved || days >= 30 || newCount >= 15) level = 'bad';
  else if (days >= 14 || newCount >= 5) level = 'warn';
  const short = level === 'ok'
    ? (days === 0 ? 'Heute' : days === 1 ? 'Gestern' : `Vor ${days} Tagen`)
    : friendsUnsaved
      ? 'Freunde ungesichert'
      : newCount >= 5
        ? `${newCount} neu seit Sicherung`
        : `Vor ${days} Tagen`;
  return { level, days, newCount, friendsUnsaved, short };
}

function backupShort() {
  const t = Backup.lastBackup();
  if (!t) return 'Noch nie';
  const days = Math.floor((Date.now() - t) / 86400000);
  return days === 0 ? 'Heute' : days === 1 ? 'Gestern' : `Vor ${days} Tagen`;
}

function bindReminder(reminder, seasonItems) {
  const state = { ...reminder, days: [...reminder.days] };
  const status = app.querySelector('#rem-status');
  app.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.day;
    state.days = state.days.includes(k) ? state.days.filter((d) => d !== k) : [...state.days, k];
    state.days.sort((a, c) => Cal.WEEKDAYS.findIndex(([x]) => x === a) - Cal.WEEKDAYS.findIndex(([x]) => x === c));
    b.setAttribute('aria-pressed', String(state.days.includes(k)));
  }));
  const send = async (mode) => {
    state.time = app.querySelector('#rem-time').value || '09:00';
    status.classList.remove('ok');
    if (!state.days.length) { status.textContent = 'Wähl mindestens einen Tag aus.'; return; }
    const res = await Cal.openIcs(Cal.dailyReminderIcs(state), 'Pflanzen-Erinnerung.ics', mode);
    if (res === 'cancelled') return;
    Cal.setPrefs({ time: state.time, days: state.days, addedAt: Date.now() });
    app.querySelector('#rem-state').textContent = reminderShort(state);
    status.textContent = mode === 'share'
      ? 'Wähl im Menü „Kalender“ oder sichere die Datei und öffne sie in der Dateien-App. Ändern kannst du den Termin später direkt im Kalender.'
      : 'Tipp im Kalender-Fenster auf „Hinzufügen“. Ändern kannst du den Termin später direkt im Kalender.';
    status.classList.add('ok');
  };
  app.querySelector('#rem-add').addEventListener('click', () => send('open'));
  app.querySelector('#rem-share').addEventListener('click', () => send('share'));
  const seasonBtn = app.querySelector('#season-add');
  if (seasonBtn) {
    seasonBtn.addEventListener('click', () => Cal.openIcs(Cal.seasonIcs(seasonItems, state.time), 'Pflanzen-Saison.ics', 'open'));
  }
}

// ---------- Datensicherung

function bindBackup() {
  const make = app.querySelector('#backup-make');
  const save = app.querySelector('#backup-save');
  const status = app.querySelector('#backup-status');
  const fileInput = app.querySelector('#backup-file');
  const storageEl = app.querySelector('#flora-storage');
  let prepared = null;

  if (storageEl) {
    (async () => {
      try {
        const photos = await db.getAll('photos').catch(() => []);
        let bytes = 0;
        for (const p of photos) bytes += (p?.blob?.size || 0) + (p?.thumb?.size || 0);
        const mb = (bytes / 1048576).toFixed(1).replace('.', ',');
        const est = await navigator.storage?.estimate?.().catch(() => null);
        const persisted = await navigator.storage?.persisted?.().catch(() => null);
        let extra = persisted === true ? ' · Speicher geschützt' : persisted === false ? ' · Tipp: regelmäßig sichern' : '';
        if (est?.quota && Number.isFinite(est.usage)) {
          const pct = Math.max(0.1, (est.usage / est.quota) * 100).toFixed(1).replace('.', ',');
          extra += ` (${pct} % genutzt)`;
        }
        if (storageEl.isConnected) {
          storageEl.innerHTML = `<b>Speicher-Wächter</b><span>${plural(photos.length, 'Foto', 'Fotos')} · ca. ${mb} MB lokal${esc(extra)}</span>`;
        }
      } catch {
        if (storageEl.isConnected) storageEl.innerHTML = '<b>Speicher-Wächter</b><span>Lokal auf diesem Gerät gespeichert</span>';
      }
    })();
  }

  make.addEventListener('click', async () => {
    make.disabled = true;
    status.classList.remove('ok');
    status.textContent = 'Sicherung wird erstellt …';
    try {
      prepared = await Backup.createBackup(APP_VERSION);
      const mb = (prepared.blob.size / 1048576).toFixed(1).replace('.', ',');
      status.textContent = `Fertig: ${plural(prepared.counts.plants, 'Pflanze', 'Pflanzen')}, ${plural(prepared.counts.events, 'Eintrag', 'Einträge')}, ${plural(prepared.counts.photos, 'Foto', 'Fotos')}, ${mb} MB. Tipp auf „Sicherung speichern“ und wähl „In Dateien sichern“.`;
      make.hidden = true;
      save.hidden = false;
    } catch (ex) {
      status.textContent = `Die Sicherung ist fehlgeschlagen: ${ex.message}`;
    } finally {
      make.disabled = false;
    }
  });

  save.addEventListener('click', async () => {
    if (!prepared) return;
    const res = await Backup.saveBackupFile(prepared);
    if (res === 'cancelled') { status.textContent = 'Speichern abgebrochen. Du kannst es noch einmal versuchen.'; return; }
    status.textContent = res === 'shared' ? 'Sicherung gespeichert.' : 'Sicherung heruntergeladen.';
    status.classList.add('ok');
    app.querySelector('#backup-state').innerHTML = `<span class="ampel-dot ok" aria-hidden="true"></span>${esc(backupShort())}`;
    save.hidden = true;
    make.hidden = false;
    prepared = null;
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    status.classList.remove('ok');
    try {
      const data = await Backup.readBackup(file);
      const when = data.exportedAt ? D.formatFull(data.exportedAt.slice(0, 10)) : 'unbekanntem Datum';
      const ok = await confirmBox(`Sicherung vom ${when} übernehmen? Sie enthält ${plural(data.plants.length, 'Pflanze', 'Pflanzen')}. Was schon auf diesem Gerät ist, bleibt erhalten. Gleiche Einträge werden durch die Sicherung ersetzt.${data.settings ? ' Deine Einstellungen wie Farben, Startseite, Wetter-Ort und Haushalt kommen aus der Sicherung. Den KI-Schlüssel trägst du selbst ein.' : ''}`, 'Übernehmen', 'primary');
      if (!ok) return;
      status.textContent = 'Sicherung wird übernommen …';
      const n = await Backup.importBackup(data);
      requestPersistence();
      if (n.settings) {
        // Übernommene Einstellungen gleich anwenden
        applyTheme(getTheme());
        Look.applyLook();
        Twin.clearMemo();
        await Weather.init().catch(() => {});
        refreshWeather();
      }
      await Social.reload();
      await Together.reload();
      toast('Sicherung übernommen');
      await render();
      const st = app.querySelector('#backup-status');
      if (st) {
        st.textContent = `Übernommen: ${plural(n.plants, 'Pflanze', 'Pflanzen')}, ${plural(n.events, 'Eintrag', 'Einträge')}, ${plural(n.photos, 'Foto', 'Fotos')}${n.settings ? ' und deine Einstellungen' : ''}.`;
        st.classList.add('ok');
      }
    } catch (ex) {
      status.textContent = ex.message;
    }
  });
}

// ---------- Ansicht: Pflanze per Foto hinzufügen

const CONTEXT_QUESTIONS = [
  ['windowDir', 'Fensterrichtung', [['Nord', 'Norden'], ['Ost', 'Osten'], ['Süd', 'Süden'], ['West', 'Westen']]],
  ['distance', 'Abstand zum Fenster', [['Direkt am Fenster', 'direkt am Fenster'], ['1 bis 2 m', '1 bis 2 m vom Fenster entfernt'], ['Weiter weg', 'mehr als 2 m vom Fenster entfernt']]],
  ['potSize', 'Topfgröße', [['Klein, bis 12 cm', 'klein, bis 12 cm Durchmesser'], ['Mittel, 12 bis 20 cm', 'mittel, 12 bis 20 cm Durchmesser'], ['Groß, 20 bis 30 cm', 'groß, 20 bis 30 cm Durchmesser'], ['Sehr groß', 'sehr groß, über 30 cm Durchmesser']]],
  ['potMaterial', 'Topf', [['Plastik', 'Plastik'], ['Ton', 'Ton oder Terrakotta, unglasiert'], ['Keramik', 'Keramik, glasiert'], ['Selbstbewässerung', 'Selbstbewässerungstopf mit Wasserreservoir']]],
  ['heating', 'Heizung', [['In der Nähe', 'steht nah an einer Heizung'], ['Nicht in der Nähe', 'steht nicht nah an einer Heizung']]],
  ['repotted', 'Kürzlich umgetopft?', [['Heute', 'heute'], ['Diese Woche', 'in den letzten 7 Tagen'], ['Vor 1 bis 4 Wochen', 'vor 1 bis 4 Wochen'], ['Länger her', 'vor mehr als einem Monat'], ['Noch im Kauftopf', 'noch nicht, steht noch im Topf vom Händler'], ['Weiß ich nicht', 'unbekannt']]],
];

function findSpeciesMatch(list, idn) {
  const norm = (x) => (x || '').trim().toLowerCase();
  const sci = norm(idn.scientificName);
  const common = norm(idn.commonName);
  return list.find((s) => (sci && norm(s.scientificName) === sci) || (common && norm(s.name) === common) || (sci && norm(s.name) === sci)) || null;
}

function speciesFromResult(result) {
  const c = result.care;
  const idn = result.identification;
  return {
    name: idn.commonName || idn.scientificName || 'Unbekannte Pflanze',
    scientificName: idn.scientificName,
    waterSummer: c.waterSummer,
    waterWinter: c.waterWinter,
    waterMethod: c.waterMethod,
    waterType: c.waterType,
    light: c.light,
    lightDetail: c.lightDetail,
    tempMinC: c.tempMinC,
    tempIdeal: c.tempIdeal,
    humidity: c.humidity,
    soil: c.soil,
    fertilizeMonths: c.fertilizeMonths,
    fertilizeDetail: c.fertilizeDetail,
    repotMonths: c.repotMonths,
    repotSigns: c.repotSigns,
    propagation: c.propagation,
    propagationMonths: c.propagationMonths,
    toxicity: c.toxicity,
    problems: c.problems.map((p) => `${p.problem}: ${p.solution}`).join('\n'),
    notes: c.tips,
    keyPoints: c.keyPoints || [],
    short: c.short,
    source: 'ki',
    updatedAt: Date.now(),
  };
}

// Zusatzfotos für eine genauere Bestimmung
const SHOT_SLOTS = [
  ['leaf', 'Blatt nah', 'Ein einzelnes Blatt, nah und scharf'],
  ['under', 'Unterseite oder Stiel', 'Blattunterseite, Stiel oder Stamm'],
  ['flower', 'Blüte oder Frucht', 'Nur falls vorhanden'],
];

const scanModeSwitch = `<div class="mode-switch" role="group" aria-label="Was möchtest du hinzufügen?"><span aria-current="true">${icon.leaf}<span>Pflanze</span></span><a href="#/sow/new?back=/">${icon.sprout}<span>Samen</span></a></div>`;

async function viewScan(urls, params = new URLSearchParams()) {
  const fresh = params.get('fresh') === '1';
  if (!AI.hasKey()) {
    return {
      html: topBar({ backTo: '/', backLabel: 'Pflanzen', title: 'Neue Pflanze' }) + scanModeSwitch + `<div class="empty">
        <div class="empty-mark">${icon.scan}</div>
        <p>Für die Erkennung per Foto braucht die App einen kostenlosen KI-Schlüssel von Google. Das Einrichten dauert etwa zwei Minuten.</p>
        <a class="btn primary" href="#/settings">KI einrichten</a>
        <a class="text-link" href="#/plant/new${fresh ? '?fresh=1' : ''}">Ohne KI von Hand anlegen</a>
        <a class="text-link" href="#/plant/list">Viele Pflanzen auf einmal? Liste einfügen</a>
      </div>`,
      title: 'Neue Pflanze',
    };
  }
  const [speciesList, plants] = await Promise.all([db.all('species'), db.all('plants')]);
  const locations = [...new Set(plants.map((p) => p.location).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));

  return {
    html: topBar({ backTo: '/', backLabel: 'Pflanzen', title: 'Neue Pflanze' }) + scanModeSwitch + '<div id="scan" class="scan"></div>',
    title: 'Neue Pflanze',
    bind() {
      const root = app.querySelector('#scan');
      const state = { blobs: null, previewUrl: null, context: {}, result: null, error: '', extras: {}, clarified: false, answers: {} };
      // Beim Verlassen erst freigeben, wenn die neue Seite steht, sonst lädt die alte Ansicht ins Leere
      const cleanup = () => {
        const urls = [state.previewUrl, ...Object.values(state.extras).map((x) => x.url)].filter(Boolean);
        setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 1500);
      };
      const photoList = () => [
        { blob: state.blobs.full, label: 'Ganze Pflanze' },
        ...SHOT_SLOTS.filter(([k]) => state.extras[k]).map(([k, l]) => ({ blob: state.extras[k].blob, label: l })),
      ];
      const shotTile = ([k, label, hint], extraClass = '') => {
        const x = state.extras[k];
        return `<div class="shot ${x ? 'is-filled' : ''} ${extraClass}">
          ${x ? `<img src="${x.url}" alt="${esc(label)}"><button type="button" class="shot-x" data-x="${k}" aria-label="${esc(label)} entfernen">${icon.close}</button>`
            : `<label class="shot-add" for="shot-${k}">${icon.camera}<span class="visually-hidden">${esc(label)} aufnehmen</span></label>`}
          <span class="shot-label">${esc(label)}</span>
          <span class="shot-hint">${esc(hint)}</span>
          <input type="file" accept="image/*" id="shot-${k}" data-shot="${k}" class="visually-hidden">
        </div>`;
      };
      const bindShots = (scope, onChange) => {
        scope.querySelectorAll('input[data-shot]').forEach((input) => input.addEventListener('change', async () => {
          const file = input.files && input.files[0];
          if (!file) return;
          const k = input.dataset.shot;
          const st = scope.querySelector('.shot-status');
          if (st) st.textContent = 'Foto wird vorbereitet …';
          try {
            const blobs = await processPhoto(file);
            const oldUrl = state.extras[k]?.url;
            state.extras[k] = { blob: blobs.full, url: URL.createObjectURL(blobs.full) };
            if (oldUrl) setTimeout(() => URL.revokeObjectURL(oldUrl), 1500);
            onChange();
          } catch (ex) {
            if (st) st.textContent = ex.message;
          }
        }));
        scope.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', () => {
          const k = b.dataset.x;
          const oldUrl = state.extras[k]?.url;
          delete state.extras[k];
          if (oldUrl) setTimeout(() => URL.revokeObjectURL(oldUrl), 1500);
          onChange();
        }));
      };
      window.addEventListener('hashchange', cleanup, { once: true });

      const showCapture = () => {
        root.innerHTML = `
          <div class="scan-frame ${state.previewUrl ? 'has-photo' : ''}">
            ${state.previewUrl ? `<img src="${state.previewUrl}" alt="Dein Foto">` : `<div class="scan-hint">${icon.camera}<p>Fotografier die ganze Pflanze mit Topf, bei Tageslicht und möglichst scharf.</p></div>`}
          </div>
          <div class="scan-buttons">
            <label class="btn ${state.previewUrl ? 'ghost' : 'primary'}" for="scan-cam">${icon.camera}<span>${state.previewUrl ? 'Neu aufnehmen' : 'Foto aufnehmen'}</span></label>
            <label class="btn ghost" for="scan-lib">${icon.image}<span>Aus Fotos</span></label>
            <input type="file" accept="image/*" capture="environment" id="scan-cam" class="visually-hidden">
            <input type="file" accept="image/*" id="scan-lib" class="visually-hidden">
          </div>
          <p class="photo-status" role="status"></p>
          ${state.previewUrl ? `<section class="extra-shots">
            <h2 class="sec-title">Genauer bestimmen <em>optional</em></h2>
            <p class="muted small">Bei schwer erkennbaren Pflanzen helfen Nahaufnahmen. Die KI schaut sich dann alle Fotos zusammen an.</p>
            <div class="shot-grid">${SHOT_SLOTS.map((slot) => shotTile(slot)).join('')}</div>
            <p class="shot-status muted small" role="status"></p>
          </section>` : ''}
          <section class="questions">
            <h2 class="sec-title">Wo steht die Pflanze?</h2>
            <p class="muted small">Damit passt die KI die Gießabstände an deinen Platz an. Alles ist freiwillig.</p>
            ${CONTEXT_QUESTIONS.map(([key, label, opts]) => `<fieldset class="seg-group">
              <legend>${esc(label)}</legend>
              <div class="seg">${opts.map(([lab, val]) => `<button type="button" class="seg-btn" data-q="${key}" data-v="${esc(val)}" aria-pressed="${state.context[key] === val}">${esc(lab)}</button>`).join('')}</div>
            </fieldset>`).join('')}
            <label class="field"><span>Aktuelle Erde <em>optional</em></span><input id="scan-soil" value="${esc(state.context.soil || '')}" placeholder="z. B. 2 Teile Pflanzerde, 1 Teil PON" autocomplete="off"></label>
          </section>
          <p class="form-error" role="alert">${esc(state.error)}</p>
          <button type="button" class="btn primary block" id="analyze" ${state.blobs ? '' : 'disabled'}>${icon.scan}<span>Pflanze analysieren</span></button>
          <a class="text-link center" href="#/plant/new${fresh ? '?fresh=1' : ''}">Ohne KI von Hand anlegen</a>
          <a class="text-link center" href="#/plant/list">Viele Pflanzen auf einmal? Liste einfügen</a>`;

        const status = root.querySelector('.photo-status');
        // Nur die beiden Knöpfe fürs Hauptfoto. Die Zusatzfotos (Blatt, Unterseite, Blüte) haben eigene Felder
        // und dürfen das Hauptfoto, das später Titelbild wird, nicht ersetzen.
        root.querySelectorAll('#scan-cam, #scan-lib').forEach((input) => input.addEventListener('change', async () => {
          const file = input.files && input.files[0];
          if (!file) return;
          status.textContent = 'Foto wird vorbereitet …';
          try {
            const blobs = await processPhoto(file);
            const oldUrl = state.previewUrl;
            state.blobs = blobs;
            state.previewUrl = URL.createObjectURL(blobs.full);
            if (oldUrl) setTimeout(() => URL.revokeObjectURL(oldUrl), 1500);
            state.error = '';
            showCapture();
          } catch (ex) {
            status.textContent = ex.message;
          }
        }));
        root.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
          const { q, v } = b.dataset;
          state.context[q] = state.context[q] === v ? undefined : v;
          root.querySelectorAll(`.seg-btn[data-q="${q}"]`).forEach((x) => x.setAttribute('aria-pressed', String(state.context[q] === x.dataset.v)));
        }));
        const soilInput = root.querySelector('#scan-soil');
        soilInput.addEventListener('input', () => { state.context.soil = soilInput.value.trim() || undefined; });
        bindShots(root, () => { const y = window.scrollY; showCapture(); window.scrollTo(0, y); });
        root.querySelector('#analyze').addEventListener('click', () => { state.clarified = false; state.answers = {}; analyze(null); });
      };

      const showLoading = (forced) => {
        if (forced) {
          root.innerHTML = `<div class="loading-plan" role="status">
              <img src="${state.previewUrl}" alt="">
              <span class="spinner" aria-hidden="true"></span>
              <p class="status-big">Pflegeplan für ${esc(forced.commonName)} wird erstellt …</p>
              <p class="muted">Ohne neue Bildanalyse. Der Gesundheitscheck von deinem Foto bleibt erhalten.</p>
            </div>`;
          return;
        }
        root.innerHTML = `<div class="scan-frame has-photo is-scanning">
            <img src="${state.previewUrl}" alt="">
            <span class="scan-line" aria-hidden="true"></span>
          </div>
          <div class="loading-text" role="status">
            <p class="status-big">${forced ? `Pflegeplan für ${esc(forced.commonName)} wird erstellt …` : state.clarified ? 'Die KI bestimmt neu, mit deinen Antworten …' : Object.keys(state.extras).length ? `Die KI schaut sich deine ${Object.keys(state.extras).length + 1} Fotos an …` : 'Die KI schaut sich deine Pflanze an …'}</p>
            <p class="muted">Das dauert meist 10 bis 30 Sekunden.</p>
          </div>`;
      };

      const analyze = async (forced) => {
        showLoading(forced);
        window.scrollTo(0, 0);
        try {
          if (forced) {
            const res = await AI.profileForSpecies(forced, state.context);
            res.health = state.baseHealth || null;
            state.result = res;
          } else {
            const previous = state.clarified ? state.firstId : null;
            const answers = state.clarified ? Object.entries(state.answers).map(([i, a]) => ({ question: state.questions[Number(i)].question, answer: a })) : [];
            state.result = await AI.analyzePlant(photoList(), state.context, null, { previous, answers });
            state.baseHealth = state.result.health;
          }
          state.error = '';
          const idn0 = state.result.identification;
          const cl = state.result.clarify;
          if (!forced && !state.clarified && idn0.isPlant && idn0.confidence < 0.7 && cl && (cl.questions.length || (cl.photo && !state.extras[cl.photo]))) {
            state.firstId = idn0;
            state.questions = cl.questions;
            showClarify();
            if (state.result.fallbackFrom) toast(`${AI.modelName(state.result.fallbackFrom)} war nicht erreichbar, ${AI.modelName(state.result.usedModel)} hat übernommen.`);
            return;
          }
          showReview();
          if (state.result.fallbackFrom) toast(`${AI.modelName(state.result.fallbackFrom)} war nicht erreichbar, ${AI.modelName(state.result.usedModel)} hat übernommen.`);
        } catch (ex) {
          state.error = ex.message;
          if (state.result && forced) showReview(ex.message);
          else showCapture();
        }
        window.scrollTo(0, 0);
      };

      const showClarify = () => {
        const r = state.result;
        const idn = r.identification;
        const cl = r.clarify;
        const cands = [idn.commonName || idn.scientificName, ...idn.alternatives.map((a) => a.commonName || a.scientificName)].filter(Boolean);
        const wantPhoto = cl.photo ? SHOT_SLOTS.find(([k]) => k === cl.photo) : null;
        root.innerHTML = `
          <section class="id-card">
            <img src="${state.previewUrl}" alt="">
            <div>
              <p class="id-name">${esc(idn.commonName || idn.scientificName)}?</p>
              <p class="conf is-low">KI ist unsicher</p>
            </div>
          </section>
          <section class="clarify">
            <h2 class="sec-title">Kurze Rückfragen</h2>
            <p class="muted small">Infrage kommen ${esc(cands.join(', '))}. Mit deinen Antworten kann die KI das besser unterscheiden.</p>
            ${cl.questions.map((q, i) => `<fieldset class="seg-group">
              <legend>${esc(q.question)}</legend>
              <div class="seg">${[...q.options, 'Weiß nicht'].map((o) => `<button type="button" class="seg-btn" data-qi="${i}" data-a="${esc(o)}" aria-pressed="${state.answers[i] === o}">${esc(o)}</button>`).join('')}</div>
            </fieldset>`).join('')}
            ${wantPhoto ? `<div class="clarify-photo">
              <p>${state.extras[cl.photo] ? `<b>Danke, das Foto ist dabei.</b> Die KI schaut es sich beim Neu-Bestimmen an.` : `<b>Ein Foto würde helfen:</b> ${esc(cl.photoReason || wantPhoto[2])}`}</p>
              <div class="shot-grid one">${shotTile(wantPhoto, 'is-wanted')}</div>
              <p class="shot-status muted small" role="status"></p>
            </div>` : ''}
            ${idn.features.length ? `<details class="why"><summary>Was die KI bisher erkennt</summary><ul class="feat-list">${idn.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></details>` : ''}
          </section>
          <button type="button" class="btn primary block" id="re-analyze">${icon.scan}<span>Neu bestimmen</span></button>
          <button type="button" class="btn ghost block" id="skip-clarify">Ergebnis trotzdem ansehen</button>`;
        root.querySelectorAll('[data-qi]').forEach((b) => b.addEventListener('click', () => {
          const i = Number(b.dataset.qi);
          state.answers[i] = state.answers[i] === b.dataset.a ? undefined : b.dataset.a;
          if (state.answers[i] === undefined) delete state.answers[i];
          root.querySelectorAll(`[data-qi="${i}"]`).forEach((x) => x.setAttribute('aria-pressed', String(state.answers[i] === x.dataset.a)));
        }));
        bindShots(root, () => { const y = window.scrollY; showClarify(); window.scrollTo(0, y); });
        root.querySelector('#re-analyze').addEventListener('click', () => {
          state.clarified = true;
          analyze(null);
        });
        root.querySelector('#skip-clarify').addEventListener('click', () => { state.clarified = true; showReview(); window.scrollTo(0, 0); });
      };

      const showReview = (errorText = '') => {
        const r = state.result;
        const idn = r.identification;
        if (!idn.isPlant) {
          root.innerHTML = `<div class="scan-frame has-photo"><img src="${state.previewUrl}" alt=""></div>
            <div class="empty compact"><p>Auf dem Foto ist keine Pflanze zu erkennen. Versuch es mit einem anderen Foto.</p>
            <button type="button" class="btn primary" id="retry">${icon.camera}<span>Anderes Foto</span></button></div>`;
          root.querySelector('#retry').addEventListener('click', () => { state.result = null; showCapture(); });
          return;
        }
        const c = r.care;
        const match = findSpeciesMatch(speciesList, idn);
        const conf = AI.confidenceLabel(idn.confidence);
        const preview = { ...speciesFromResult(r) };
        const today = D.todayISO();

        root.innerHTML = `
          <section class="id-card">
            <img src="${state.previewUrl}" alt="">
            <div>
              <p class="id-name">${esc(idn.commonName || idn.scientificName)}</p>
              ${idn.scientificName && idn.commonName ? `<p class="sci">${esc(idn.scientificName)}</p>` : ''}
              <p class="conf is-${conf === 'unsicher' ? 'low' : conf === 'ziemlich sicher' ? 'mid' : 'high'}">KI ist ${esc(conf)}</p>
            </div>
          </section>
          ${errorText ? `<p class="form-error" role="alert">${esc(errorText)}</p>` : ''}
          ${idn.features.length || idn.reasoning ? `<details class="why id-why">
            <summary>Woran die KI das erkennt</summary>
            ${idn.features.length ? `<ul class="feat-list">${idn.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
            ${idn.reasoning ? `<p>${esc(idn.reasoning)}</p>` : ''}
          </details>` : ''}
          ${idn.alternatives.length ? `<div class="alts">
            <p class="muted small">Doch eine andere Art? Tipp sie an, dann wird der Pflegeplan neu erstellt.</p>
            <div class="seg">${idn.alternatives.map((a, i) => `<button type="button" class="seg-btn alt-btn" data-alt="${i}">${esc(a.commonName || a.scientificName)}${a.howToTell ? `<small>${esc(a.howToTell)}</small>` : ''}</button>`).join('')}</div>
          </div>` : ''}
          <details class="why own-species">
            <summary>Falsche Art? Selbst angeben</summary>
            <div class="own-row">
              <input id="own-name" list="own-list" placeholder="z. B. Ficus lyrata" autocomplete="off" autocapitalize="off" spellcheck="false">
              <button type="button" class="btn ghost" id="own-go">Übernehmen</button>
            </div>
            <datalist id="own-list">${speciesList.flatMap((sp) => [sp.name, sp.scientificName]).filter(Boolean).map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
            ${speciesList.length ? `<div class="seg own-existing">${speciesList.slice(0, 8).map((sp) => `<button type="button" class="seg-btn" data-own="${esc(sp.id)}">${esc(sp.name)}</button>`).join('')}</div>` : ''}
            <p class="muted small">Lateinischer oder deutscher Name. Die KI erstellt den Pflegeplan dann mit deinem Foto für genau diese Art.</p>
            <p class="form-error own-error" role="alert"></p>
          </details>

          <div class="glance">
            <div class="g-item"><span class="g-k">${icon.drop}Gießen</span><span class="g-v">Alle ${c.plantSummer} / ${c.plantWinter} Tage</span></div>
            <div class="g-item"><span class="g-k">${icon.sun}Licht</span><span class="g-v">${esc(c.short.light || shortText(c.light) || 'Keine Angabe')}</span></div>
            <div class="g-item"><span class="g-k">${icon.thermo}Temperatur</span><span class="g-v">${esc(c.short.temp || shortText(c.tempIdeal) || 'Keine Angabe')}</span></div>
            <div class="g-item"><span class="g-k">${icon.alert}Giftig</span><span class="g-v">${esc(c.short.toxicity || shortText(c.toxicity) || 'Keine Angabe')}</span></div>
          </div>

          ${(() => { const w = Household.warning(c.toxicity, c.short?.toxicity, idn.commonName || idn.scientificName); return w ? `<p class="tox-warn" role="note">${icon.alert}<span>${esc(w)}</span></p>` : ''; })()}
          ${healthCard(r.health)}

          <form id="scan-save" class="form" novalidate>
            <section class="plan">
              <h2 class="sec-title">Gießplan</h2>
              <div class="two">
                <label class="field"><span>Sommer, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="plantSummer" value="${c.plantSummer}"></label>
                <label class="field"><span>Winter, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="plantWinter" value="${c.plantWinter}"></label>
              </div>
              ${c.intervalReason ? `<details class="why"><summary>Warum diese Abstände?</summary><p>${esc(c.intervalReason)} Typisch für die Art sind ${c.waterSummer} / ${c.waterWinter} Tage.</p></details>` : ''}
              ${c.fertilizePauseUntil ? `<p class="pause-note">Düngepause bis ${esc(D.formatFull(c.fertilizePauseUntil))}</p>` : ''}
            </section>

            <section>
              <h2 class="sec-title">Pflegeprofil</h2>
              ${careAccordion(careRows(preview, { soil: state.context.soil || '' }))}
            </section>

            ${match ? `<div class="match">
              <p>Du hast die Art <strong>${esc(match.name)}</strong> schon angelegt. Die neue Pflanze wird ihr zugeordnet.</p>
              <label class="check"><input type="checkbox" name="overwrite"><span>Pflegewerte der Art mit dieser Analyse aktualisieren</span></label>
            </div>` : ''}

            <label class="field"><span>Name</span><input name="name" value="${esc(idn.commonName || idn.scientificName)}" autocomplete="off" required></label>
            <label class="field"><span>Sorte <em>optional</em></span><input name="variety" placeholder="z. B. Bluecrop" autocomplete="off" autocapitalize="words"></label>
            ${whereField(false, false)}
            <label class="field"><span>Raum oder Platz <em>optional</em></span><input name="location" list="scan-locations" placeholder="z. B. Wohnzimmer oder Balkon" autocomplete="off"></label>
            <datalist id="scan-locations">${locations.map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
            ${Settle.startFieldHtml(today, '', fresh)}
            <p class="form-error" role="alert"></p>
            <button type="submit" class="btn primary block">Pflanze speichern</button>
            <button type="button" class="btn ghost block" id="new-photo">${icon.camera}<span>Neues Foto</span></button>
          </form>`;

        root.querySelectorAll('[data-alt]').forEach((b) => b.addEventListener('click', () => analyze(idn.alternatives[Number(b.dataset.alt)])));
        const ownInput = root.querySelector('#own-name');
        const useOwn = (sp) => analyze(sp
          ? { commonName: sp.name, scientificName: sp.scientificName || sp.name }
          : { commonName: ownInput.value.trim(), scientificName: ownInput.value.trim(), typed: true });
        root.querySelector('#own-go').addEventListener('click', () => {
          const name = ownInput.value.trim();
          if (!name) { root.querySelector('.own-error').textContent = 'Gib einen Namen ein, z. B. Monstera deliciosa.'; ownInput.focus(); return; }
          const norm = name.toLowerCase();
          useOwn(speciesList.find((sp) => sp.name.toLowerCase() === norm || (sp.scientificName || '').toLowerCase() === norm) || null);
        });
        ownInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); root.querySelector('#own-go').click(); } });
        root.querySelectorAll('[data-own]').forEach((b) => b.addEventListener('click', () => useOwn(speciesList.find((sp) => sp.id === b.dataset.own))));
        root.querySelector('#new-photo').addEventListener('click', () => { state.result = null; state.clarified = false; state.answers = {}; showCapture(); window.scrollTo(0, 0); });

        const form = root.querySelector('#scan-save');
        const getStart = Settle.bindStartField(form);
        const getWhere = bindWhereField(form, false);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const err = form.querySelectorAll('.form-error');
          const errEl = err[err.length - 1];
          const name = form.name.value.trim();
          const pSummer = num(form.plantSummer.value);
          const pWinter = num(form.plantWinter.value);
          if (!name) { errEl.textContent = 'Gib der Pflanze einen Namen.'; form.name.focus(); return; }
          if (!pSummer || !pWinter || pSummer > 365 || pWinter > 365) { errEl.textContent = 'Trag für Sommer und Winter eine Zahl zwischen 1 und 365 Tagen ein.'; return; }
          const ws = getStart();
          const wsErr = Settle.checkStart(ws, today);
          if (wsErr) { errEl.textContent = wsErr; return; }
          const submit = form.querySelector('[type="submit"]');
          submit.disabled = true;
          try {
            const profile = speciesFromResult(r);
            let species;
            if (match) {
              species = form.overwrite?.checked ? { ...match, ...profile, name: match.name } : match;
              if (form.overwrite?.checked) await db.put('species', species);
            } else {
              species = { id: uid(), createdAt: Date.now(), ...profile };
              await db.put('species', species);
            }
            const plant = {
              id: uid(),
              createdAt: Date.now(),
              name,
              speciesId: species.id,
              ...(cleanVariety(form.variety?.value) ? { variety: cleanVariety(form.variety.value) } : {}),
              ...(getWhere().outdoor ? { outdoor: true, ...(getWhere().covered ? { covered: true } : {}) } : {}),
              location: form.location.value.trim(),
              photoId: await savePhoto(state.blobs),
              customSummer: pSummer !== num(species.waterSummer) ? pSummer : null,
              customWinter: pWinter !== num(species.waterWinter) ? pWinter : null,
              intervalReason: c.intervalReason,
              context: { ...state.context },
              soil: state.context.soil || '',
              fertilizePauseUntil: c.fertilizePauseUntil || null,
              ...(c.plantMlSummer ? { waterMl: { summer: c.plantMlSummer, winter: c.plantMlWinter || c.plantMlSummer, source: 'ki' } } : {}),
              notes: '',
            };
            if (ws.mode === 'new') plant.settle = Settle.newSettle(plant, species, ws, today);
            await db.put('plants', plant);
            if (r.health) await db.put('events', { id: uid(), plantId: plant.id, type: 'check', date: today, health: r.health, note: '', photoId: null, createdAt: Date.now() });
            for (const ev of Settle.startEvents(plant, species, ws, today)) await db.put('events', { ...ev, createdAt: Date.now() - 1 });
            if (state.context.repotted === 'heute') {
              await db.put('events', { id: uid(), plantId: plant.id, type: 'repot', date: today, potSize: state.context.potSize || '', potMaterial: state.context.potMaterial || '', soil: state.context.soil || '', note: '', photoId: null, createdAt: Date.now() - 2 });
            }
            requestPersistence();
            toast(`${plant.name} hinzugefügt`);
            go(`/plant/${plant.id}`);
          } catch (ex) {
            errEl.textContent = `Speichern fehlgeschlagen: ${ex.message}`;
            submit.disabled = false;
          }
        });
      };

      showCapture();
    },
  };
}

// ---------- Dialoge, Foto-Ansicht, Hinweise

function confirmBox(text, okLabel, okStyle = 'danger', cancelLabel = 'Abbrechen') {
  return new Promise((resolve) => {
    confirmDlg.innerHTML = `<form method="dialog" class="confirm-form">
      <p>${esc(text)}</p>
      <div class="confirm-actions">
        ${okLabel ? `<button value="no" class="btn ghost">${esc(cancelLabel)}</button><button value="yes" class="btn ${okStyle}">${esc(okLabel)}</button>` : '<button value="no" class="btn primary">Verstanden</button>'}
      </div>
    </form>`;
    confirmDlg.addEventListener('close', () => resolve(confirmDlg.returnValue === 'yes'), { once: true });
    confirmDlg.returnValue = '';
    confirmDlg.showModal();
  });
}

let viewerUrl = null;
async function openPhoto(photoId) {
  const p = await db.get('photos', photoId);
  if (!p) return;
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = URL.createObjectURL(p.full);
  viewer.innerHTML = `<button type="button" class="viewer-close" aria-label="Schließen">${icon.close}</button><img src="${viewerUrl}" alt="">`;
  viewer.showModal();
}
viewer.addEventListener('click', () => viewer.close());
viewer.addEventListener('close', () => { if (viewerUrl) { URL.revokeObjectURL(viewerUrl); viewerUrl = null; } });

// Tippen neben das Blatt schließt es
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
// Nach unten wischen schließt es auch
installSheetSwipe(sheet);

let toastTimer;
function toast(text, action) {
  clearTimeout(toastTimer);
  toastEl.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  toastEl.classList.add('show');
  if (action) {
    toastEl.querySelector('button').addEventListener('click', () => {
      toastEl.classList.remove('show');
      action.run();
    }, { once: true });
  }
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), action ? Math.min(9000, Math.max(5000, text.length * 60)) : 2600);
}

// Einmal für alle, die die App schon kannten: Profil steckt jetzt hinter dem Profilbild (2.16.0)
const ME_HINT = 'pflanzen.meHint';
function meHint() {
  try {
    if (localStorage.getItem(ME_HINT)) return;
    localStorage.setItem(ME_HINT, '1');
  } catch { return; }
  const btn = app.querySelector('.me-btn');
  if (!btn) return;
  btn.classList.add('is-new');
  setTimeout(() => btn.classList.remove('is-new'), 6000);
  toast('Neu: Dein Profil und die Einstellungen erreichst du jetzt über dein Profilbild oben rechts.', { label: 'Ansehen', run: () => go('/profile') });
}

// ---------- Navigation

const routes = [
  [/^\/$/, viewHome, 'home'],
  [/^\/plant\/new$/, (u, p, path) => viewPlantForm(u, null, p, path), null],
  [/^\/plant\/scan$/, (u, p) => viewScan(u, p), null],
  [/^\/plant\/list$/, (u, p) => Bulk.viewList(u, p), null],
  [/^\/plant\/([^/]+)\/photos$/, (u, id, p) => viewPhotos(u, id, p), null],
  [/^\/plant\/([^/]+)\/ableger$/, (u, id) => viewGuide(u, id), null],
  [/^\/plant\/([^/]+)\/edit$/, (u, id, p, path) => viewPlantForm(u, id, p, path), null],
  [/^\/plant\/([^/]+)$/, (u, id) => viewPlant(u, id), null],
  [/^\/species$/, viewSpeciesList, null],
  [/^\/plan$/, viewPlan, 'plan'],
  [/^\/discover$/, viewDiscover, 'discover'],
  [/^\/species\/new$/, (u, p) => viewSpeciesForm(u, null, p), null],
  [/^\/species\/([^/]+)\/edit$/, (u, id, p) => viewSpeciesForm(u, id, p), null],
  [/^\/settings$/, viewSettings, 'home'],
  [/^\/round$/, (u, p) => viewRound(u, p), null],
  [/^\/stats$/, viewStats, null],
  [/^\/profile$/, (u, p) => Progress.viewProfile(u, p), 'home'],
  [/^\/tasks$/, Tasks.viewTasks, null],
  [/^\/album$/, (u) => viewAlbum(u), null],
  [/^\/archive$/, (u) => viewArchive(u), null],
  [/^\/sow$/, (u) => Sow.viewSowList(u), 'sow'],
  [/^\/sow\/new$/, (u, p) => Sow.viewSowNew(u, p), null],
  [/^\/sow\/([^/]+)$/, (u, id) => Sow.viewSow(u, id), null],
  [/^\/friends$/, (u, p) => Friends.viewFriends(u, p), 'friends'],
  [/^\/friends\/share$/, (u, p) => Friends.viewShare(u, p), null],
  [/^\/friends\/news$/, (u) => Friends.viewNews(u), null],
  [/^\/friends\/join$/, (u, p) => Friends.viewJoin(u, p), null],
  [/^\/friends\/u\/([^/]+)\/([^/]+)$/, (u, fid, pid) => Friends.viewFriendPlant(u, fid, pid), null],
  [/^\/friends\/u\/([^/]+)$/, (u, fid) => Friends.viewFriend(u, fid), null],
  [/^\/friends\/as\/([^/]+)$/, (u, fid) => Friends.viewFriend(u, 'me', fid), null],
];

let renderToken = 0;
let lastPath = null;
let scrollHandler = null;

function setScrollHandler(fn) {
  if (scrollHandler) window.removeEventListener('scroll', scrollHandler);
  // Solange ein Fenster offen ist, steht die Seite fest; dann nichts nachführen
  scrollHandler = fn ? () => { if (!scrollLocked()) fn(); } : null;
  if (scrollHandler) {
    window.addEventListener('scroll', scrollHandler, { passive: true });
    scrollHandler();
  }
}

function hideSplash() {
  const el = document.getElementById('splash');
  if (!el || el.classList.contains('out')) return;
  el.classList.add('out');
  setTimeout(() => el.remove(), 450);
}

async function render() {
  const token = ++renderToken;
  const raw = decodeURI(location.hash.slice(1)) || '/';
  const [path, qs] = raw.split('?');
  const params = new URLSearchParams(qs || '');
  const match = routes.map(([re, fn, tab]) => [path.match(re), fn, tab]).find(([m]) => m);
  if (!match) { go('/'); return; }
  const [m, fn, tab] = match;
  const urls = [];
  let view;
  try {
    view = await fn(urls, ...m.slice(1), params, raw);
  } catch (ex) {
    console.error(ex);
    view = { html: `<div class="empty"><p>Die Ansicht konnte nicht geladen werden: ${esc(ex.message)}</p><a class="btn primary" href="#/">Zur Startseite</a></div>` };
  }
  if (token !== renderToken) { urls.forEach(URL.revokeObjectURL); return; }
  // Umleitung ersetzt den Eintrag im Verlauf, sonst führte „Zurück“ immer wieder hierher
  if (view.redirect) { urls.forEach(URL.revokeObjectURL); Friends.markReplace(); location.replace(`${location.pathname}${location.search}#${view.redirect}`); return; }

  setScrollHandler(null);
  app.innerHTML = view.html;
  // Beim Seitenwechsel kurz weich einblenden, nicht beim Aktualisieren derselben Seite
  if (path !== lastPath) {
    app.classList.remove('is-entering');
    void app.offsetWidth;
    app.classList.add('is-entering');
  }
  hideSplash();
  liveUrls.forEach(URL.revokeObjectURL);
  liveUrls = urls;
  trimCovers();
  document.title = view.title ? `${view.title} – Cultor Flora` : 'Cultor Flora';
  tabbar.hidden = !tab;
  tabbar.querySelectorAll('a').forEach((a) => a.setAttribute('aria-current', a.dataset.tab === tab ? 'page' : 'false'));
  document.body.classList.toggle('has-tabbar', !!tab);
  if (path !== lastPath) window.scrollTo(0, 0);
  lastPath = path;
  if (view.bind) view.bind();
  Sow.updateTabDot().catch(() => {});
  if (tab || path.startsWith('/plant/') || path.startsWith('/sow/') || path === '/profile' || path === '/tasks' || path === '/album') setTimeout(() => Progress.checkNews(), 400);
}

app.addEventListener('click', (e) => {
  const w = e.target.closest('[data-water]');
  if (w) { e.preventDefault(); quickWater(w.dataset.water, w); return; }
  const p = e.target.closest('[data-photo]');
  if (p) { e.preventDefault(); openPhoto(p.dataset.photo); }
});

// ---------- Update-Hinweis

const updateBanner = document.getElementById('update-banner');
let lastUpdateCheck = 0;

async function checkForUpdate(force = false) {
  if (!force && Date.now() - lastUpdateCheck < 60000) return;
  lastUpdateCheck = Date.now();
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = await res.json();
    if (version && version !== APP_VERSION) showUpdateBanner(version);
  } catch { /* offline: kein Hinweis */ }
}

function showUpdateBanner(version) {
  updateBanner.innerHTML = `<span>Neue Version ${esc(version)} verfügbar</span><button type="button">${icon.refresh}<span>Jetzt laden</span></button>`;
  updateBanner.hidden = false;
  document.body.classList.add('has-update');
  updateBanner.querySelector('button').addEventListener('click', async () => {
    updateBanner.querySelector('button').disabled = true;
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) await reg.update();
    } catch { /* egal, neu laden reicht */ }
    // Mit Kennzeichen neu laden: Der Service Worker wartet dann auf das Netz statt auf den Zwischenspeicher
    location.replace(`${location.pathname}?update=${Date.now()}${location.hash}`);
  }, { once: true });
}

document.addEventListener('open-photo', (e) => openPhoto(e.detail));
window.addEventListener('hashchange', render);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  checkForUpdate();
  if (Weather.stale()) refreshWeather();
  // Nur nach längerer Pause neu zeichnen (z. B. über Mitternacht), nicht nach kurzem Kamera-Ausflug
  if (Date.now() - hiddenAt < 5 * 60 * 1000) return;
  // Nach Mitternacht oder nach längerer Pause neu berechnen,
  // aber nie in einem Formular (die Kamera-App würde sonst Eingaben löschen).
  if (document.visibilityState !== 'visible' || sheet.open || confirmDlg.open) return;
  const path = (location.hash.slice(1) || '/').split('?')[0];
  if (path === '/' || path === '/species' || path === '/plan' || (/^\/plant\/[^/]+$/.test(path) && !['/plant/new', '/plant/scan', '/plant/list'].includes(path))) render();
});

// Profil gibt es seit 2.16.0 nur noch über das Profilbild oben rechts auf „Pflanzen“
tabbar.innerHTML = `
  <a href="#/" data-tab="home">${icon.pot}<span>Pflanzen</span></a>
  <a href="#/sow" data-tab="sow">${icon.sprout}<span>Aussaat</span><span class="tab-dot" hidden></span></a>
  <a href="#/discover" data-tab="discover">${icon.spark}<span>Entdecken</span></a>
  <a href="#/plan" data-tab="plan">${icon.calendar}<span>Plan</span></a>
  <a href="#/friends" data-tab="friends">${icon.friends}<span>Freunde</span><span class="tab-dot" hidden></span></a>`;

applyTheme(getTheme());
Look.applyLook();
Progress.applyGame();
Mode.init();
// Neue Nutzer erfahren es in der Tour
if (!tourDone()) { try { localStorage.setItem(ME_HINT, '1'); } catch { /* egal */ } }

// Wetter im Hintergrund nachladen, ohne Formulare zu stören
const calmPath = () => {
  if (sheet.open || confirmDlg.open) return false;
  const path = (location.hash.slice(1) || '/').split('?')[0];
  return path === '/' || path === '/plan' || path === '/profile' || (/^\/plant\/[^/]+$/.test(path) && !['/plant/new', '/plant/scan', '/plant/list'].includes(path));
};
async function refreshWeather() {
  try {
    if (await Weather.refresh()) { Twin.clearMemo(); if (calmPath()) render(); }
  } catch { /* offline: mit den gespeicherten Werten weiterrechnen */ }
}

// Kennzeichen vom Update-Neuladen wieder aus der Adresse nehmen
if (location.search.includes('update=')) history.replaceState(null, '', `${location.pathname}${location.hash}`);
initKeyboard();
Climate.init();
Friends.installLive();
// Freunde im Hintergrund verbinden, ohne den Start aufzuhalten
Social.init().catch((ex) => console.error(ex));
// Gemeinsamer Haushalt: Abgleich im Hintergrund (ab 2.20.0)
Together.init().catch((ex) => console.error(ex));
Focus.install();
Weather.init().catch(() => {}).then(() => render()).then(() => {
  if (!tourDone()) setTimeout(startTour, 500);
  refreshWeather();
  Friends.updateTabDot();
});
checkForUpdate(true);

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

export {
  app, esc, go, num, plural, photoUrl, savePhoto, loadAll, plantStatus, statusText, coverPhotoId, initials, topBar, gauge,
  shortText, joinLines, careRows, careAccordion, healthCard, toast, confirmBox, openCareSheet, bindPhotoPicker, photoPicker,
  HEALTH_LABEL, segRow, needsWater, render, setScrollHandler, sheet, intervalFor, openCheckSheet, markMoist,
  speciesFromResult, findSpeciesMatch,
};
