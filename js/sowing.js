// Aussaat: Samen per Foto erkennen, Plan in Phasen zum Abhaken, am Ende eine echte Pflanze.
import { db, uid, requestPersistence } from './db.js';
import * as D from './dates.js';
import * as AI from './ai.js';
import * as G from './game.js';
import { icon } from './icons.js';
import { termsButton, bindTerms } from './terms.js';
import * as Ask from './ask.js';
import * as Mode from './mode.js';
import * as Cal from './calendar.js';
import {
  app, esc, topBar, render, sheet, toast, go, confirmBox, photoUrl, savePhoto, photoPicker, bindPhotoPicker,
  speciesFromResult, findSpeciesMatch, ringSvg,
} from './app.js';

const KEY = 'sowings';
const LEVEL = {
  leicht: ['Klappt meist gut', 'is-easy'],
  mittel: ['Braucht etwas Geduld', 'is-mid'],
  schwer: ['Schwierig', 'is-hard'],
  kaum: ['Klappt drinnen kaum', 'is-hard'],
};
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Speicher: eine Liste im meta-Store, steckt damit automatisch in der Datensicherung

export async function allSowings() {
  return (await db.get('meta', KEY))?.items || [];
}
async function saveAll(items) {
  await db.put('meta', { id: KEY, items });
}
async function getSowing(id) {
  return (await allSowings()).find((x) => x.id === id) || null;
}
async function updateSowing(id, fn) {
  const items = await allSowings();
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return null;
  items[i] = fn(structuredClone(items[i])) || items[i];
  await saveAll(items);
  return items[i];
}

// ---------- Zustand berechnen

const phaseOf = (sw) => sw.plan.phases[Math.min(sw.phaseIdx, sw.plan.phases.length - 1)];
const lastIso = (list) => [...(list || [])].sort().pop() || null;
const maxIso = (...xs) => xs.filter(Boolean).sort().pop() || null;
export const isActive = (sw) => sw.status === 'active';

// ---------- Samen einzeln (ab 2.15.0): jeder Samen mit Zustand, Datum, Foto und Notiz
// state: waiting (liegt noch), up (gekeimt), gone (weg), plant (ist jetzt eine eigene Pflanze)

export const SEED_MAX = 24;
const SEED_LABEL = { waiting: 'Liegt', up: 'Gekeimt', gone: 'Weg', plant: 'Pflanze' };

// Gespeicherte Samen, sonst aus Anzahl und „x gekeimt“ älterer Aussaaten abgeleitet
export function seedsOf(sw) {
  if (Array.isArray(sw.seeds)) return sw.seeds;
  const n = sw.count || 0;
  if (!n || n > SEED_MAX || sw.status !== 'active') return [];
  const up = Math.min(n, sw.germinated || 0);
  return Array.from({ length: n }, (_, i) => (i < up ? { n: i + 1, state: 'up', upAt: sw.germinatedAt || null } : { n: i + 1, state: 'waiting' }));
}
const isUp = (x) => x.state === 'up' || x.state === 'plant';
const plainWaiting = (x) => x.state === 'waiting' && !x.note && !x.photoId;

// Anzahl ändern: neue Samen kommen hinten dazu, weg fallen nur unberührte liegende vom Ende
export function resizeSeeds(seeds, n, sownAt = null) {
  const list = seeds.map((x) => ({ ...x }));
  while (list.length < n) list.push({ n: (list.length ? Math.max(...list.map((x) => x.n)) : 0) + 1, state: 'waiting', ...(sownAt ? { sownAt } : {}) });
  for (let i = list.length - 1; i >= 0 && list.length > n; i -= 1) if (plainWaiting(list[i])) list.splice(i, 1);
  return list;
}

// Samen übernehmen und Anzahl, „x gekeimt“ und Keimdatum mitführen.
// Keimt der erste Samen während der Phase „Keimen lassen“, geht es mit dem Keimling weiter.
function applySeeds(x, seeds) {
  const ki = x.plan.phases.findIndex((q) => q.key === 'keimen');
  x.seeds = seeds;
  x.count = seeds.length || x.count;
  const ups = seeds.filter(isUp);
  x.germinated = ups.length || null;
  if (!ups.length) return null;
  const first = ups.map((q) => q.upAt).filter(Boolean).sort()[0] || x.germinatedAt || D.todayISO();
  const had = !!x.germinatedAt;
  x.germinatedAt = had && x.germinatedAt < first ? x.germinatedAt : first;
  if (!had && ki >= 0 && x.phaseIdx === ki && x.status === 'active') { x.phaseIdx = ki + 1; return 'germ'; }
  return null;
}

function seedSummary(seeds) {
  const up = seeds.filter(isUp).length;
  const waiting = seeds.filter((x) => x.state === 'waiting').length;
  const gone = seeds.filter((x) => x.state === 'gone').length;
  if (waiting === seeds.length) return 'Tipp auf einen Samen, um ihn einzeln zu dokumentieren.';
  return [up ? `${up} gekeimt` : '', waiting ? `${waiting} ${waiting === 1 ? 'liegt' : 'liegen'} noch` : '', gone ? `${gone} weg` : ''].filter(Boolean).join(', ');
}

// Kurz für Listen: „1 von 4 gekeimt“
function seedLine(seeds) {
  const up = seeds.filter(isUp).length;
  const gone = seeds.filter((x) => x.state === 'gone').length;
  return `${up} von ${seeds.length} gekeimt${gone ? `, ${gone} weg` : ''}`;
}

const seedIcon = (st) => ({ up: icon.sprout, gone: icon.close, plant: icon.pot }[st] || '<i class="seed-pip" aria-hidden="true"></i>');

function seedsHtml(sw, seeds, today) {
  const canEdit = sw.status === 'active';
  if (!seeds.length) {
    if (!canEdit || (sw.count || 0) > SEED_MAX) return '';
    return `<section class="sow-seeds is-empty">
      <h2 class="sec-title">Deine Samen</h2>
      <p class="muted small">Sag, wie viele Samen du säst. Dann dokumentierst du jeden einzeln: gekeimt, liegt noch oder weg.</p>
      <button type="button" class="btn ghost block" data-seeds-count>${icon.sprout}<span>Anzahl festlegen</span></button>
    </section>`;
  }
  const waiting = seeds.filter((x) => x.state === 'waiting').length;
  const day = sw.sownAt ? D.diffDays(sw.sownAt, today) : 0;
  const rest = canEdit && sw.germinatedAt && waiting && day > sw.plan.germDaysMax;
  const allGone = canEdit && seeds.every((x) => x.state === 'gone');
  return `<section class="sow-seeds" id="sow-seeds">
    <div class="sec-head"><h2 class="sec-title">Deine Samen</h2>
      ${canEdit ? `<div class="seed-stepper" role="group" aria-label="Anzahl der Samen">
        <button type="button" data-seeds-step="-1" aria-label="Einen Samen weniger" ${seeds.length > 1 && seeds.some(plainWaiting) ? '' : 'disabled'}>−</button>
        <span class="seed-n">${seeds.length}</span>
        <button type="button" data-seeds-step="1" aria-label="Einen Samen mehr" ${seeds.length < SEED_MAX ? '' : 'disabled'}>+</button>
      </div>` : `<span class="count">${seeds.length}</span>`}
    </div>
    <p class="muted small seed-sum">${esc(seedSummary(seeds))}</p>
    <ul class="seed-grid">${seeds.map((x) => `<li><button type="button" class="seed-card is-${x.state}" data-seed="${x.n}" aria-label="Samen ${x.n}: ${SEED_LABEL[x.state]}">
      <span class="seed-num">${x.n}</span><span class="seed-ic">${seedIcon(x.state)}</span><span class="seed-st">${SEED_LABEL[x.state]}</span>
      ${x.note || x.photoId ? '<span class="seed-dot" aria-label="mit Notiz oder Foto"></span>' : ''}
    </button></li>`).join('')}</ul>
    ${rest ? `<button type="button" class="link-btn small seed-rest" data-seeds-rest>${waiting === 1 ? 'Den übrigen Samen' : `Die übrigen ${waiting}`} als „weg“ markieren</button>` : ''}
    ${allGone ? `<p class="seed-allgone">Alle Samen sind weg. <button type="button" class="link-btn small" data-sow-act="fail">Aussaat beenden</button></p>` : ''}
  </section>`;
}

// ---------- Timer für Wartezeiten in Schritten, z. B. „48 Stunden vorquellen“

const WAIT_MAX_H = 24 * 7;
const HOUR = 3600000;
const WORDS = { ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7 };
const WAIT_HINT = /(quell|weich|leg|lass|wart|trockn|ruh|liegen|stehen|kühlschrank|stratifiz|antrockn|ziehen)/;

// Wartezeit eines Schritts in Stunden: von der KI angegeben, bei älteren Plänen aus dem Text gelesen
export function stepWaitHours(step, phaseKey) {
  if (phaseKey === 'keimen') return null;
  if (typeof step.waitHours === 'number') return step.waitHours > 0 ? Math.min(step.waitHours, WAIT_MAX_H) : null;
  const t = `${step.title} ${step.text}`.toLowerCase();
  if (!WAIT_HINT.test(t)) return null;
  if (/über nacht/.test(t)) return 12;
  const unit = (re, f) => {
    const m = re.exec(t);
    if (!m || /alle\s*$/.test(t.slice(0, m.index))) return null;
    const n = WORDS[m[1]] ?? parseFloat(m[1].replace(',', '.'));
    const h = n * f;
    return Number.isFinite(h) && h >= 1 && h <= WAIT_MAX_H ? h : null;
  };
  return unit(/(\d+(?:[.,]\d+)?|eine?n?|zwei|drei|vier|fünf|sechs|sieben)\s*(?:bis\s*\d+\s*)?(?:stunden|stunde|std\.?)(?![a-zäöü])/, 1)
    ?? unit(/(\d+|eine?n?|zwei|drei|vier|fünf|sechs|sieben)\s*(?:bis\s*\d+\s*)?(?:tagen|tage|tag)(?![a-zäöü])/, 24);
}

export function waitLabel(h) {
  if (h > 48 && h % 24 === 0) return `${h / 24} Tage`;
  return `${String(h).replace('.', ',')} Std.`;
}

// Spanne der Wartezeit, z. B. „24 bis 48 Stunden“: { min, max }. Ohne Spanne sind beide gleich.
export function stepWaitRange(step, phaseKey) {
  const min = stepWaitHours(step, phaseKey);
  if (!min) return null;
  let max = typeof step.waitHoursMax === 'number' && step.waitHoursMax > min ? step.waitHoursMax : min;
  // Auch im Text nachsehen, die KI nennt die Spanne oft nur dort
  const t = `${step.title} ${step.text}`.toLowerCase();
  const range = (re, f) => {
    const m = re.exec(t);
    if (!m) return null;
    const a = parseFloat(m[1].replace(',', '.')) * f;
    const b = parseFloat(m[2].replace(',', '.')) * f;
    return Number.isFinite(a) && Number.isFinite(b) && b > a && b <= WAIT_MAX_H ? [a, b] : null;
  };
  const r = range(/(\d+(?:[.,]\d+)?)\s*(?:bis|-|–)\s*(\d+(?:[.,]\d+)?)\s*(?:stunden|stunde|std\.?|h)(?![a-zäöü])/, 1)
    ?? range(/(\d+)\s*(?:bis|-|–)\s*(\d+)\s*(?:tagen|tage|tag)(?![a-zäöü])/, 24);
  if (r && r[1] > max) max = r[1];
  const lo = r && r[0] < min ? r[0] : min;
  return { min: lo, max };
}

export function rangeLabel(r) {
  if (r.max === r.min) return waitLabel(r.min);
  if (r.max > 48 && r.max % 24 === 0 && r.min % 24 === 0) return `${r.min / 24} bis ${r.max / 24} Tage`;
  return `${String(r.min).replace('.', ',')} bis ${String(r.max).replace('.', ',')} Std.`;
}

// Auswahl im Timer-Blatt: kürzeste, mittlere und längste Zeit der Spanne
function durationChoices(r) {
  if (r.max === r.min) return [r.min];
  const mid = Math.round((r.min + r.max) / 2);
  return [...new Set([r.min, mid, r.max])];
}

const timerEnd = (tm) => tm.start + tm.hours * HOUR;

export function remainText(ms) {
  const min = Math.max(0, Math.ceil(ms / 60000));
  if (min < 60) return `noch ${min} Min.`;
  const h = Math.floor(min / 60);
  if (h < 48) return `noch ${h} Std.${min % 60 ? ` ${min % 60} Min.` : ''}`;
  return `noch ${Math.floor(h / 24)} Tage${h % 24 ? ` ${h % 24} Std.` : ''}`;
}

const endText = (ms) => new Date(ms).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

// Laufende und abgelaufene Timer dieser Aussaat
function timersOf(sw, now = Date.now()) {
  return Object.entries(sw.timers || {}).map(([key, tm]) => {
    const [pi, si] = key.split(':').map(Number);
    const step = sw.plan.phases[pi]?.steps[si];
    return step ? { key, pi, si, step, ...tm, end: timerEnd(tm), over: timerEnd(tm) <= now } : null;
  }).filter(Boolean);
}

// Abgelaufene Timer haken ihren Schritt ab (einmal speichern)
async function settle(sw, now = Date.now()) {
  const due = timersOf(sw, now).filter((t) => t.over && !(sw.checks?.[t.pi] || []).includes(t.si));
  if (!due.length) return sw;
  return (await updateSowing(sw.id, (x) => {
    for (const t of due) x.checks = { ...(x.checks || {}), [t.pi]: [...new Set([...(x.checks?.[t.pi] || []), t.si])] };
    return x;
  })) || sw;
}

function timerInfo(sw, now = Date.now()) {
  const list = timersOf(sw, now);
  const fresh = list.filter((t) => t.over && !t.seen).sort((a, b) => b.end - a.end)[0];
  if (fresh) {
    const ph = sw.plan.phases[fresh.pi];
    const next = ph.steps[fresh.si + 1] || sw.plan.phases[fresh.pi + 1]?.steps[0];
    return { state: 'over', t: fresh, next };
  }
  const run = list.filter((t) => !t.over).sort((a, b) => a.end - b.end)[0];
  return run ? { state: 'running', t: run } : null;
}

// ---------- Punkt am Reiter „Aussaat“, wenn heute etwas zu tun ist

export async function updateTabDot() {
  const dot = document.querySelector('#tabbar a[data-tab="sow"] .tab-dot');
  if (!dot) return;
  const today = D.todayISO();
  const due = (await allSowings()).filter(isActive).some((sw) => todayTasks(sw, today).length || timerInfo(sw)?.state === 'over');
  dot.hidden = !due;
}

// ---------- Daueraufgaben (ab 2.16.0): Schritte, die während einer Phase immer wieder anfallen,
// etwa täglich lüften oder die Erde feucht halten. Sie werden nicht abgehakt, sondern täglich erledigt.
// Neue Pläne bekommen repeatDays von der KI (plan.routines), ältere werden am Text erkannt.

const NUMW = { zwei: 2, drei: 3, vier: 4, fünf: 5 };
export function repeatOf(step, plan, phaseKey = '') {
  if (stepWaitHours(step, phaseKey)) return 0;
  if (plan.routines) return step.repeatDays || 0;
  const t = `${step.title || ''} ${step.text || ''}`.toLowerCase();
  const every = t.match(/alle\s+(\d+|zwei|drei|vier|fünf)\s+tage/);
  if (every) return Math.min(14, Number(every[1]) || NUMW[every[1]] || 2);
  if (/täglich|jeden tag|morgens und abends/.test(t)) return 1;
  if (/feucht halten|feucht hältst|gleichmäßig feucht|nicht austrocknen|regelmäßig/.test(t)) return plan.moistEveryDays || 2;
  return 0;
}
const isMoistStep = (st) => /feucht|gieß|sprüh|befeucht|wasser/i.test(`${st.title || ''} ${st.text || ''}`);
const rKey = (pi, si) => `${pi}:${si}`;
const repeatLabel = (n) => (n === 1 ? 'täglich' : `alle ${n} Tage`);

export function routinesOf(sw, pi = Math.min(sw.phaseIdx, sw.plan.phases.length - 1)) {
  const ph = sw.plan.phases[pi];
  if (!ph) return [];
  return ph.steps.map((st, si) => ({ st, si, pi, key: rKey(pi, si), every: repeatOf(st, sw.plan, ph.key), moist: isMoistStep(st) })).filter((r) => r.every > 0);
}
// Ab wann die Phase läuft: nach dem Säen, nach dem Keimen
function phaseStart(sw) {
  const ki = sw.plan.phases.findIndex((q) => q.key === 'keimen');
  return maxIso(sw.sownAt, sw.phaseIdx > ki ? sw.germinatedAt : null);
}
function routineLast(sw, r) {
  return maxIso(lastIso(sw.routine?.[r.key]), r.moist ? lastIso(sw.moist) : null);
}
function routineNext(sw, r) {
  return D.addDays(maxIso(routineLast(sw, r), phaseStart(sw)) || D.todayISO(), r.every);
}

// Was heute zu tun ist: fällige Daueraufgaben, sonst das allgemeine Feuchthalten
export function todayTasks(sw, today) {
  if (!isActive(sw) || !sw.sownAt || sw.pottedAt) return [];
  const p = sw.plan;
  const ph = phaseOf(sw);
  const rs = routinesOf(sw);
  const out = rs.filter((r) => routineNext(sw, r) <= today).map((r) => ({ key: r.key, text: r.st.title, moist: r.moist }));
  if (!rs.some((r) => r.moist)) {
    const lastMoist = maxIso(lastIso(sw.moist), sw.sownAt);
    if (D.diffDays(lastMoist, today) >= p.moistEveryDays) {
      const airing = rs.some((r) => /lüft/i.test(`${r.st.title} ${r.st.text}`));
      out.unshift({ key: 'moist', text: p.coverDaily && ph.key === 'keimen' && !airing ? 'Erde prüfen, feucht halten und Haube lüften' : 'Erde prüfen und feucht halten', moist: true });
    }
  }
  return out;
}

// Für die Aussaat-Seite: fällige und heute schon erledigte Aufgaben (erledigte lassen sich zurücknehmen)
export function dayTasks(sw, today) {
  const open = todayTasks(sw, today).map((t) => ({ ...t, done: false }));
  if (!isActive(sw) || !sw.sownAt || sw.pottedAt) return open;
  const rs = routinesOf(sw);
  const done = rs.filter((r) => routineLast(sw, r) === today).map((r) => ({ key: r.key, text: r.st.title, moist: r.moist, done: true }));
  if (!rs.some((r) => r.moist) && lastIso(sw.moist) === today) done.unshift({ key: 'moist', text: 'Erde prüfen und feucht halten', moist: true, done: true });
  return [...open, ...done.filter((d) => !open.some((o) => o.key === d.key))];
}

// Eine Aufgabe als erledigt eintragen (key 'moist' oder 'pi:si'), wieder austragen mit undo
function markTask(x, key, today, undo = false) {
  const add = (list) => [...(list || []).filter((d) => d !== today), ...(undo ? [] : [today])].slice(-60);
  if (key === 'moist') { x.moist = add(x.moist); return x; }
  x.routine = { ...(x.routine || {}), [key]: add(x.routine?.[key]) };
  const [pi, si] = key.split(':').map(Number);
  const st = x.plan.phases[pi]?.steps[si];
  // Feucht-Aufgaben zählen auch als Feuchthalten; zurücknehmen nimmt das mit zurück (2.18.2)
  if (st && isMoistStep(st)) x.moist = add(x.moist);
  return x;
}

export function sowState(sw, today) {
  const p = sw.plan;
  const ph = phaseOf(sw);
  const day = sw.sownAt ? D.diffDays(sw.sownAt, today) : null;
  const tasks = todayTasks(sw, today);
  const moistDue = tasks.length > 0;
  let germ = null;
  if (ph.key === 'keimen' && sw.sownAt && !sw.germinatedAt) {
    germ = day < p.germDaysMin ? 'early' : day <= p.germDaysMax ? 'window' : 'late';
  }
  const lateShown = germ === 'late' && !(sw.waitUntil && sw.waitUntil > today);
  let line;
  if (sw.status === 'done') line = 'Ist jetzt eine eigene Pflanze';
  else if (sw.status === 'failed') line = 'Aufgegeben';
  else if (!sw.sownAt) line = ph.key === 'vorbereiten' ? 'Vorbereiten' : 'Bereit zum Säen';
  else if (germ === 'early') line = `Tag ${day}, Keimlinge ab Tag ${p.germDaysMin} möglich`;
  else if (germ === 'window') line = `Tag ${day}, jetzt können Keimlinge kommen`;
  else if (germ === 'late') line = `Tag ${day}, noch nichts gekeimt?`;
  else line = `${ph.title}, Tag ${day}`;
  const moistText = tasks.map((t) => t.text).join(', ');
  const timer = isActive(sw) ? timerInfo(sw) : null;
  if (timer?.state === 'running') line = `${timer.t.step.title}: ${remainText(timer.t.end - Date.now())}`;
  return { ph, day, moistDue, moistText, tasks, germ, lateShown, line, timer };
}

const seasonOk = (sw, today) => !sw.plan.sowMonths.length || sw.plan.sowMonths.includes(Number(today.slice(5, 7)));

async function sowThumb(sw, urls, cls = 'sow-thumb') {
  const id = lastIso((sw.photos || []).map((x) => `${x.date}|${x.id}`))?.split('|')[1];
  const url = id ? await photoUrl(id, 'thumb', urls) : null;
  return `<span class="${cls}">${url ? `<img src="${url}" alt="">` : G.plantFigure({ level: sw.germinatedAt ? 2 : 1, seed: sw.id, kind: 'round' })}</span>`;
}

// ---------- Plan-Reiter: was bei den Aussaaten in den nächsten Tagen ansteht

export function planItems(sowings, today, end) {
  const out = [];
  const localIso = (ms) => { const d = new Date(ms); return D.toISO(d); };
  for (const sw of (sowings || []).filter(isActive)) {
    const st = sowState(sw, today);
    const p = sw.plan;
    if (sw.sownAt && !sw.pottedAt) {
      const rs = routinesOf(sw);
      const series = rs.map((r) => ({ every: r.every, from: routineNext(sw, r), text: r.st.title }));
      if (!rs.some((r) => r.moist)) {
        const every = Math.max(1, p.moistEveryDays || 2);
        series.unshift({ every, from: D.addDays(maxIso(lastIso(sw.moist), sw.sownAt), every), text: 'Erde prüfen und feucht halten' });
      }
      // Alles, was an einem Tag anfällt, steht in einer Zeile
      const byDay = new Map();
      for (const se of series) {
        let d = se.from < today ? today : se.from;
        for (let guard = 0; d <= end && guard < 40; d = D.addDays(d, se.every), guard += 1) {
          if (!byDay.has(d)) byDay.set(d, []);
          byDay.get(d).push(se.text);
        }
      }
      for (const [d, texts] of byDay) out.push({ iso: d, sow: sw, text: d === today && st.moistText ? st.moistText : texts.join(', '), what: 'moist' });
    }
    if (st.ph.key === 'keimen' && sw.sownAt && !sw.germinatedAt) {
      const from = D.addDays(sw.sownAt, p.germDaysMin);
      if (from > today && from <= end) out.push({ iso: from, sow: sw, text: 'Ab heute können Keimlinge kommen', what: 'germ' });
    }
    for (const t of timersOf(sw)) {
      if (t.over) continue;
      const iso = localIso(t.end);
      if (iso <= end) {
        const time = new Date(t.end).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        out.push({ iso, sow: sw, text: `${t.step.title}: fertig um ${time} Uhr`, what: 'timer' });
      }
    }
  }
  return out;
}

// ---------- Liste für Startseite und Entdecken

export async function sowListHtml(list, today, urls) {
  const rows = await Promise.all(list.map(async (sw) => {
    const st = sowState(sw, today);
    const over = st.timer?.state === 'over' ? st.timer : null;
    const run = st.timer?.state === 'running' ? st.timer.t : null;
    return `<li class="sow-row ${st.moistDue || over ? 'is-due' : ''} ${over ? 'is-ready' : ''}">
      <a class="sow-main" href="#/sow/${esc(sw.id)}">
        ${await sowThumb(sw, urls)}
        <span class="sow-text"><span class="sow-name">${esc(sw.name)}</span>
          ${over ? `<span class="sow-ready">${icon.check}${esc(waitLabel(over.t.hours))} sind um</span><span class="sow-line">Jetzt: ${esc(over.next?.title || 'weiter im Plan')}</span>`
            : run ? `<span class="sow-line sow-timer">${icon.clock}<span>${esc(run.step.title)}: </span><span data-until="${run.end}">${esc(remainText(run.end - Date.now()))}</span></span>`
              : `<span class="sow-line">${esc(st.line)}</span>`}
          ${seedsOf(sw).length && sw.sownAt ? `<span class="sow-seedline">${esc(seedLine(seedsOf(sw)))}</span>` : ''}
          ${st.moistDue ? `<span class="sow-due">Heute: ${esc(st.moistText)}</span>` : ''}</span>
      </a>
      ${st.moistDue ? `<button type="button" class="btn ghost small-btn" data-sow-moist="${esc(sw.id)}" aria-label="${esc(`${sw.name}: feucht gehalten`)}">${icon.drop}<span>Erledigt</span></button>` : ''}
    </li>`;
  }));
  return `<ul class="sow-list">${rows.join('')}</ul>`;
}

// ---------- Reiter „Aussaat“ (ab 2.16.0 unten in der Leiste)

// Ansicht der laufenden Aussaaten (2.19.0): große Karten zum Wischen, kleine Karten im Raster oder Kreise
const SOW_VIEW = 'pflanzen.sowView';
const SOW_VIEWS = [
  ['cards', 'Große Karten', '<rect x="3" y="5" width="13" height="14" rx="3"/><path d="M19 7v10"/>'],
  ['grid', 'Kleine Karten', '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>'],
  ['rings', 'Kreise', '<circle cx="8" cy="8" r="4"/><circle cx="16" cy="8" r="4"/><circle cx="8" cy="16" r="4"/><circle cx="16" cy="16" r="4"/>'],
];
function sowView() {
  try { const v = localStorage.getItem(SOW_VIEW); return SOW_VIEWS.some(([k]) => k === v) ? v : 'cards'; } catch { return 'cards'; }
}

export async function viewSowList(urls) {
  const all = await Promise.all((await allSowings()).map((sw) => (isActive(sw) ? settle(sw) : sw)));
  const today = D.todayISO();
  const active = all.filter(isActive);
  const ended = all.filter((x) => !isActive(x)).sort((a, b) => ((b.endedAt || '') < (a.endedAt || '') ? -1 : 1));
  if (active.length) startTicker();
  const days = active.map((sw) => ({ sw, tasks: dayTasks(sw, today) }));
  const open = days.some((x) => x.tasks.some((t) => !t.done)) || active.some((sw) => timerInfo(sw)?.state === 'over');
  const n = active.length;
  const view = sowView();
  // Neues Aussehen (2.18.0): große Karte je Aussaat, darunter die Aufgaben von heute zum Abhaken.
  // Ab 2.19.0 wählbar; im Raster und bei Kreisen steht „Heute“ zuerst, damit es nicht unter vielen Karten verschwindet.
  const openIds = new Set(days.filter((x) => x.tasks.some((t) => !t.done)).map((x) => x.sw.id));
  const head = n ? `<div class="plants-head sow-head"><h2 class="group-title">Laufend <span class="count">${n}</span></h2>
      <div class="mini-seg icons" role="group" aria-label="Ansicht">${SOW_VIEWS.map(([k, l, path]) => `<button type="button" data-sow-view="${k}" aria-pressed="${view === k}" aria-label="${l}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${path}</svg></button>`).join('')}</div>
    </div>` : '';
  const collection = !n ? '' : view === 'rings' ? await sowRingsHtml(active, today, urls, openIds)
    : await sowCardsHtml(active, today, urls, view === 'grid' ? 'sow-grid' : 'sow-cards');
  const html = `<header class="hero page-hero">
      <div><h1 class="display">Aussaat</h1>
        <p class="hero-sub">${n ? `${n} ${n === 1 ? 'läuft' : 'laufen'}${open ? ', heute ist etwas zu tun' : ''}` : 'Vom Samen zur eigenen Pflanze'}</p></div>
      <div class="hero-actions"><a class="round-btn" href="#/sow/new?back=/sow" aria-label="Samen aussäen">${icon.plus}</a></div>
    </header>
    ${n ? (view === 'cards' ? head + collection + sowDayHtml(days) : sowDayHtml(days) + head + collection) : `<div class="empty sow-empty">
      <span class="empty-mark">${icon.sprout}</span>
      <p>Hast du Samen oder einen Kern? Die KI erkennt sie per Foto und führt dich Schritt für Schritt bis zur eigenen Pflanze.</p>
      <a class="btn primary" href="#/sow/new?back=/sow">${icon.sprout}<span>Samen aussäen</span></a>
    </div>`}
    ${n ? `<a class="pill-line sow-new-btn" href="#/sow/new?back=/sow">${icon.sprout}<span>Samen aussäen</span></a>` : ''}
    ${ended.length ? `<details class="sow-ended">
      <summary><span>Abgeschlossen</span><span class="count">${ended.length}</span><span class="crow-chev">${icon.chevDown}</span></summary>
      ${await sowListHtml(ended, today, urls)}
    </details>` : ''}`;
  return {
    html,
    title: 'Aussaat',
    bind() {
      bindSowButtons(app);
      app.querySelectorAll('[data-sow-view]').forEach((b) => b.addEventListener('click', () => {
        try { localStorage.setItem(SOW_VIEW, b.dataset.sowView); } catch { /* egal */ }
        render();
      }));
    },
  };
}

// Kreise: rundes Foto oder Keimling, der Ring zeigt, wie weit die Aussaat im Plan ist
async function sowRingsHtml(list, today, urls, openIds) {
  const items = await Promise.all(list.map(async (sw) => {
    const st = sowState(sw, today);
    const phases = sw.plan.phases.length;
    const at = Math.min(sw.phaseIdx, phases - 1) + 1;
    const id = lastIso((sw.photos || []).map((x) => `${x.date}|${x.id}`))?.split('|')[1];
    const img = id ? await photoUrl(id, 'thumb', urls) : null;
    const due = openIds.has(sw.id) || st.timer?.state === 'over';
    return `<li class="ring-item sow-ring ${due ? 'is-today' : 'is-ok'}">
      <a class="ring-link" href="#/sow/${esc(sw.id)}" aria-label="${esc(`${sw.name}: Phase ${at} von ${phases}${due ? ', heute ist etwas zu tun' : ''}`)}">
        <span class="ring">${ringSvg(at / phases)}${img ? `<img src="${img}" alt="">` : `<span class="ring-fig">${G.plantFigure({ level: sw.germinatedAt ? 2 : 1, seed: sw.id, kind: 'round' })}</span>`}</span>
        <span class="ring-name">${esc(sw.name)}</span>
      </a>
    </li>`;
  }));
  return `<ul class="rings sow-rings">${items.join('')}</ul>`;
}

// Große Karten der laufenden Aussaaten: Foto oder Keimling, Phase, Tag und jeder Samen als Punkt
const SPROUT_ART = '<svg class="sc-art" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 56h44"/><path d="M32 56V30"/><path d="M32 34c-10 0-16-6-16-16 10 0 16 6 16 16z"/><path d="M32 38c8 0 13-5 13-13-8 0-13 5-13 13z"/><path d="M24 56c2-3 5-4 8-4s6 1 8 4"/></svg>';

function seedDots(seeds) {
  if (!seeds.length) return '';
  const label = seedLine(seeds);
  const dot = (x) => (x.state === 'up' ? `<i class="sd is-up">${icon.sprout}</i>`
    : x.state === 'plant' ? `<i class="sd is-up">${icon.pot}</i>`
      : x.state === 'gone' ? '<i class="sd is-gone"></i>' : '<i class="sd"></i>');
  return `<span class="sc-seeds ${seeds.length > 12 ? 'is-many' : ''}" aria-hidden="true">${seeds.map(dot).join('')}</span><span class="sc-seedtext">${esc(label)}</span>`;
}

async function sowCardsHtml(list, today, urls, cls = 'sow-cards') {
  const cards = await Promise.all(list.map(async (sw) => {
    const st = sowState(sw, today);
    const over = st.timer?.state === 'over' ? st.timer : null;
    const run = st.timer?.state === 'running' ? st.timer.t : null;
    const id = lastIso((sw.photos || []).map((x) => `${x.date}|${x.id}`))?.split('|')[1];
    // Im Raster reicht das Vorschaubild, bei vielen Aussaaten sonst viele große Fotos auf einmal
    const img = id ? await photoUrl(id, cls === 'sow-grid' ? 'thumb' : 'cover', urls) : null;
    const phases = sw.plan.phases.length;
    const chip = over ? `${waitLabel(over.t.hours)} sind um` : `Phase ${Math.min(sw.phaseIdx, phases - 1) + 1} von ${phases}`;
    const line = over ? `Jetzt: ${esc(over.next?.title || 'weiter im Plan')}`
      : run ? `${esc(run.step.title)}: <span data-until="${run.end}">${esc(remainText(run.end - Date.now()))}</span>`
        : esc(st.line);
    const seeds = sw.sownAt ? seedsOf(sw) : [];
    return `<li class="sow-card ${img ? 'has-img' : 'no-img'} ${over ? 'is-ready' : ''}">
      <a class="sc-link" href="#/sow/${esc(sw.id)}" aria-label="${esc(sw.name)} öffnen">
        ${img ? `<img src="${img}" alt="">` : SPROUT_ART}
        <span class="sc-chip">${over ? icon.check : ''}${esc(chip)}</span>
        <span class="sc-info">
          <span class="sc-name">${esc(sw.name)}</span>
          <span class="sc-line">${line}</span>
          ${seedDots(seeds)}
        </span>
      </a>
    </li>`;
  }));
  return `<ul class="${cls}">${cards.join('')}</ul>`;
}

// Heute: jede Aufgabe einzeln mit rundem Haken; bei mehreren Aussaaten steht der Name darunter
function sowDayHtml(days) {
  // Gleiche Aufgaben mehrerer Aussaaten stehen in einer Zeile (2.19.0), ein Haken gilt für alle darin.
  // Erledigte und offene getrennt, offene zuerst.
  const groups = new Map();
  for (const { sw, tasks } of days) {
    for (const t of tasks) {
      const k = `${t.done ? 1 : 0}|${t.text}`;
      if (!groups.has(k)) groups.set(k, { text: t.text, done: t.done, moist: t.moist, items: [] });
      groups.get(k).items.push({ id: sw.id, key: t.key, name: sw.name });
    }
  }
  if (!groups.size) return '';
  const many = days.length > 1;
  const names = (list) => (list.length <= 3 ? list.join(', ') : `${list.slice(0, 2).join(', ')} und ${list.length - 2} weitere`);
  const rows = [...groups.values()].sort((a, b) => a.done - b.done).map((g) => {
    const who = g.items.map((x) => x.name);
    const label = `${g.text}${many ? ` (${who.join(', ')})` : ''}`;
    return `<li class="sd-row ${g.done ? 'is-done' : ''}">
      <span class="sd-ic">${g.moist ? icon.drop : icon.refresh}</span>
      <span class="sd-t">${esc(g.text)}${many ? `<small>${esc(names(who))}</small>` : ''}</span>
      <button type="button" class="tick-btn" data-sow-group="${esc(JSON.stringify(g.items.map((x) => [x.id, x.key])))}" aria-pressed="${g.done}" aria-label="${esc(`${label}: ${g.done ? 'erledigt, zurücknehmen' : 'erledigt'}`)}">${icon.check}</button>
    </li>`;
  });
  return `<section class="sow-todo"><h2 class="sub-title">Heute</h2><ul class="sd-list">${rows.join('')}</ul></section>`;
}

// „Heute“ auf der Aussaat-Seite neu aufbauen, ohne die Karten mit den Fotos anzufassen
async function refreshSowToday(root) {
  const today = D.todayISO();
  const active = (await allSowings()).filter(isActive);
  const days = active.map((sw) => ({ sw, tasks: dayTasks(sw, today) }));
  const old = root.querySelector('.sow-todo');
  if (old) {
    const tpl = document.createElement('template');
    tpl.innerHTML = sowDayHtml(days).trim();
    const fresh = tpl.content.firstElementChild;
    if (fresh) { old.replaceWith(fresh); bindSowButtons(fresh); } else old.remove();
  }
  const sub = root.querySelector('.page-hero .hero-sub');
  const n = active.length;
  if (sub && n) {
    const open = days.some((x) => x.tasks.some((t) => !t.done)) || active.some((sw) => timerInfo(sw)?.state === 'over');
    sub.textContent = `${n} ${n === 1 ? 'läuft' : 'laufen'}${open ? ', heute ist etwas zu tun' : ''}`;
  }
}

export async function markMoistSow(id, key = null, undo = false) {
  const today = D.todayISO();
  await updateSowing(id, (sw) => {
    const keys = key ? [key] : todayTasks(sw, today).map((t) => t.key);
    for (const k of keys.length ? keys : ['moist']) markTask(sw, k, today, undo);
    return sw;
  });
  updateTabDot();
}

// Ein Klick-Handler für alle „Feucht gehalten“-Knöpfe
export function bindSowButtons(root) {
  // Aussaat-Seite: jede Aufgabe einzeln abhaken, nochmal tippen nimmt es zurück
  // Die Seite wird dabei nicht neu gezeichnet, nur „Heute“ und die Zeile oben (2.18.2), sonst flackern die Fotos
  root.querySelectorAll('[data-sow-group]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    if (b.disabled) return;
    b.disabled = true;
    const undo = b.getAttribute('aria-pressed') === 'true';
    let items = [];
    try { items = JSON.parse(b.dataset.sowGroup); } catch { items = []; }
    try {
      for (const [id, key] of items) await markMoistSow(id, key, undo);
      await refreshSowToday(app);
      toast(undo ? 'Zurückgenommen' : items.length > 1 ? `Bei ${items.length} Aussaaten eingetragen` : 'Eingetragen');
    } finally {
      b.disabled = false;
    }
  }));
  root.querySelectorAll('[data-sow-moist]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    b.disabled = true;
    await markMoistSow(b.dataset.sowMoist);
    toast('Eingetragen');
    render();
  }));
}

// ---------- Neue Aussaat

export async function viewSowNew(urls, params) {
  const back = params.get('back') || '/sow';
  const fromScan = back === '/';
  const head = topBar({ backTo: back, backLabel: fromScan ? 'Pflanzen' : back.startsWith('/discover') ? 'Entdecken' : 'Aussaat', title: 'Samen aussäen' });
  const modeSwitch = fromScan ? `<div class="mode-switch" role="group" aria-label="Was möchtest du hinzufügen?"><a href="#/plant/scan">${icon.leaf}<span>Pflanze</span></a><span aria-current="true">${icon.sprout}<span>Samen</span></span></div>` : '';
  if (!AI.hasKey()) {
    return {
      html: head + modeSwitch + `<div class="empty">
        <div class="empty-mark">${icon.sprout}</div>
        <p>Für den Aussaat-Plan braucht die App einen kostenlosen KI-Schlüssel von Google. Das Einrichten dauert etwa zwei Minuten.</p>
        <a class="btn primary" href="#/settings?open=ai">KI einrichten</a>
      </div>`,
      title: 'Samen aussäen',
    };
  }
  return {
    html: head + modeSwitch + `<form class="form sow-new" id="sow-form" novalidate>
      <p class="sow-intro">Fotografier die Samen oder die Samentüte. Die KI erkennt die Pflanze und schreibt dir einen Plan vom Samen bis zur kleinen Pflanze im Topf, Schritt für Schritt zum Abhaken.</p>
      <div class="sow-shots">
        <div class="sow-shot">${photoPicker('sw1', 'Samen oder Tüte')}</div>
        <div class="sow-shot">${photoPicker('sw2', 'Rückseite der Tüte')}</div>
      </div>
      <p class="muted small">Mit Tüte klappt die Erkennung am besten, weil Sorte und Hinweise draufstehen. Die Rückseite ist freiwillig.</p>
      <label class="field"><span>Was weißt du darüber? <em>optional</em></span><input name="typed" placeholder="z. B. Cherrytomate, Kern aus einer Mango" autocomplete="off"></label>
      <label class="field"><span>Wie viele Samen möchtest du säen? <em>optional</em></span><input name="count" type="number" inputmode="numeric" min="1" max="200" placeholder="z. B. 6"></label>
      <p class="form-error" role="alert"></p>
      <button type="submit" class="btn primary block">${icon.spark}<span>Plan erstellen</span></button>
    </form>
    <div id="sow-wait" hidden></div>`,
    title: 'Samen aussäen',
    bind() {
      const form = app.querySelector('#sow-form');
      const p1 = bindPhotoPicker(form, 'sw1');
      const p2 = bindPhotoPicker(form, 'sw2');
      const wait = app.querySelector('#sow-wait');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = form.querySelector('.form-error');
        const [a, b] = [await p1.result(), await p2.result()];
        const typed = form.typed.value.trim();
        const count = Math.min(200, Math.max(0, parseInt(form.count.value, 10) || 0));
        if (!a.blobs && !b.blobs && !typed) { err.textContent = 'Mach ein Foto oder schreib dazu, was du säen möchtest.'; return; }
        err.textContent = '';
        const photos = [[a.blobs, 'Samen oder Vorderseite der Samentüte'], [b.blobs, 'Rückseite der Samentüte']].filter(([bl]) => bl);
        form.hidden = true;
        wait.hidden = false;
        wait.innerHTML = `<div class="loading-plan" role="status">
          <span class="spinner" aria-hidden="true"></span>
          <p class="status-big">Die KI schaut sich deine Samen an</p>
          <p class="muted">Danach schreibt sie deinen Plan. Das dauert etwa eine halbe Minute.</p>
        </div>`;
        window.scrollTo(0, 0);
        try {
          const { plan, usedModel } = await AI.sowingPlan({ photos: photos.map(([bl, label]) => ({ blob: bl.full, label })), typed, count });
          const today = D.todayISO();
          const photoIds = [];
          for (const [bl, label] of photos) photoIds.push({ id: await savePhoto(bl), date: today, label });
          const sw = {
            id: uid(),
            createdAt: Date.now(),
            name: [plan.seed.name, plan.seed.variety ? `„${plan.seed.variety}“` : ''].filter(Boolean).join(' '),
            typed,
            count: count || null,
            plan,
            model: usedModel,
            status: 'active',
            phaseIdx: 0,
            checks: {},
            sownAt: null,
            germinatedAt: null,
            germinated: null,
            moist: [],
            photos: photoIds,
            plantIds: [],
          };
          await saveAll([...(await allSowings()), sw]);
          requestPersistence();
          p1.cleanup(); p2.cleanup();
          go(`/sow/${sw.id}`);
        } catch (ex) {
          wait.hidden = true;
          form.hidden = false;
          err.textContent = ex.message || 'Der Plan konnte nicht erstellt werden.';
        }
      });
    },
  };
}

// ---------- Plan-Seite

function timerHtml(sw, pi, si, step, done, open, now) {
  const r = stepWaitRange(step, sw.plan.phases[pi].key);
  if (!r) return '';
  const tm = sw.timers?.[`${pi}:${si}`];
  if (tm) {
    const end = timerEnd(tm);
    if (end <= now) {
      return `<div class="step-timer is-over"><p>${icon.check}<span>${esc(waitLabel(tm.hours))} vorbei, fertig seit ${esc(endText(end))} Uhr</span></p>
        <button type="button" class="link-btn small" data-timer-edit="${pi}:${si}">Doch länger? Timer verlängern</button></div>`;
    }
    const pct = Math.min(100, Math.max(0, ((now - tm.start) / (tm.hours * HOUR)) * 100));
    return `<div class="step-timer is-running">
      <p class="st-big">${icon.clock}<span data-until="${end}">${esc(remainText(end - now))}</span></p>
      <div class="st-bar"><span style="width:${pct.toFixed(1)}%"></span></div>
      <p class="st-end">Fertig ${esc(endText(end))} Uhr. Die App erinnert dich dann auf der Startseite.</p>
      <div class="st-btns">
        <button type="button" class="btn ghost small-btn" data-timer-cal="${pi}:${si}">${icon.calendar}<span>Erinnerung aufs Handy</span></button>
        <button type="button" class="link-btn small" data-timer-edit="${pi}:${si}">Dauer ändern</button>
        <button type="button" class="link-btn small" data-timer-stop="${pi}:${si}">Timer abbrechen</button>
      </div>
    </div>`;
  }
  if (done || !open) return '';
  return `<button type="button" class="btn primary small-btn step-timer-start" data-timer-start="${pi}:${si}">${icon.clock}<span>Erledigt, Timer starten (${esc(rangeLabel(r))})</span></button>`;
}

function routineHtml(sw, r, open, today) {
  const last = routineLast(sw, r);
  const doneToday = last === today;
  const next = routineNext(sw, r);
  let act = '';
  if (open && sw.sownAt && isActive(sw)) {
    act = doneToday ? `<button type="button" class="gs-done-btn is-done" data-routine="${r.key}" aria-pressed="true">${icon.check}<span>Heute erledigt</span></button>`
      : next <= today ? `<button type="button" class="gs-done-btn" data-routine="${r.key}" aria-pressed="false">${icon.check}<span>Heute erledigen</span></button>`
        : `<span class="gs-next">${last ? `Erledigt ${esc(D.relativePast(D.diffDays(last, today)))}, wieder ${esc(D.relativeDue(D.diffDays(today, next)))}` : `Zum ersten Mal ${esc(D.relativeDue(D.diffDays(today, next)))}`}</span>`;
  }
  return `<li class="is-routine ${open && sw.sownAt && !doneToday && next <= today ? 'is-due' : ''}">
    <div class="guide-step is-routine">
      <span class="gs-num">${icon.refresh}</span>
      <span class="gs-body"><span class="gs-title">${esc(r.st.title)}<span class="gs-repeat">${repeatLabel(r.every)}</span></span><span class="gs-text">${esc(r.st.text)}</span></span>
    </div>
    ${act ? `<div class="gs-routine">${act}</div>` : ''}
  </li>`;
}

function stepsHtml(sw, pi, done, open, now = Date.now()) {
  const ph = sw.plan.phases[pi];
  const today = D.todayISO();
  const rs = new Map(routinesOf(sw, pi).map((r) => [r.si, r]));
  const nowIdx = open ? ph.steps.findIndex((_, i) => !done.has(i) && !rs.has(i)) : -1;
  return `<ol class="guide-steps">${ph.steps.map((st, i) => {
    if (rs.has(i)) return routineHtml(sw, rs.get(i), open, today);
    const running = sw.timers?.[`${pi}:${i}`] && timerEnd(sw.timers[`${pi}:${i}`]) > now;
    return `<li class="${done.has(i) ? 'is-done' : ''} ${i === nowIdx ? 'is-now' : ''} ${running ? 'has-timer' : ''}">
    <button type="button" class="guide-step" data-sstep="${pi}:${i}" aria-pressed="${done.has(i)}" ${open ? '' : 'disabled'}>
      <span class="gs-num"><b>${i + 1}</b>${icon.check}</span>
      <span class="gs-body"><span class="gs-title">${esc(st.title)}</span><span class="gs-text">${esc(st.text)}</span></span>
    </button>
    ${timerHtml(sw, pi, i, st, done.has(i), open, now)}
  </li>`;
  }).join('')}</ol>`;
}

function phaseAction(sw, pi, allDone) {
  const ph = sw.plan.phases[pi];
  const next = sw.plan.phases[pi + 1];
  const last = !next;
  if (ph.key === 'keimen') {
    return `<button type="button" class="btn primary block" data-sow-act="germ">${icon.sprout}<span>Gekeimt!</span></button>
      <p class="muted small sow-act-note">Tipp darauf, sobald die ersten Keimlinge aus der Erde schauen.</p>`;
  }
  if (last) return `<button type="button" class="btn ${allDone ? 'primary' : 'ghost'} block" data-sow-act="adopt">${icon.pot}<span>Als Pflanze übernehmen</span></button>
    <p class="muted small sow-act-note">Danach steht sie mit eigenem Gießplan bei deinen Pflanzen.</p>`;
  if (ph.key === 'aussaeen') return `<button type="button" class="btn ${allDone ? 'primary' : 'ghost'} block" data-sow-act="sown">${icon.check}<span>Gesät! Weiter: ${esc(next.title)}</span></button>`;
  return `<button type="button" class="btn ${allDone ? 'primary' : 'ghost'} block" data-sow-act="next">${icon.check}<span>Weiter: ${esc(next.title)}</span></button>`;
}

function phasesHtml(sw) {
  const cur = sw.status === 'active' ? sw.phaseIdx : sw.status === 'done' ? sw.plan.phases.length : sw.phaseIdx;
  return `<ol class="sow-phases">${sw.plan.phases.map((ph, pi) => {
    const done = new Set(sw.checks?.[pi] || []);
    const state = pi < cur ? 'is-past' : pi === cur && sw.status === 'active' ? 'is-current' : 'is-future';
    const head = `<span class="sp-dot">${pi < cur ? icon.check : `<b>${pi + 1}</b>`}</span>
      <span class="sp-head"><span class="sp-title">${esc(ph.title)}</span><span class="sp-dur">${esc(ph.duration)}</span></span>`;
    if (state === 'is-current') {
      const once = ph.steps.map((_, i) => i).filter((i) => !routinesOf(sw, pi).some((r) => r.si === i));
      const doneOnce = once.filter((i) => done.has(i)).length;
      const allDone = doneOnce === once.length;
      return `<li class="sow-phase is-current" id="sow-current">
        <div class="sp-top">${head}</div>
        ${ph.goal ? `<p class="sp-goal">${esc(ph.goal)}</p>` : ''}
        ${once.length ? `<p class="muted small sp-count"><span data-scount="${pi}">${doneOnce} von ${once.length}</span> erledigt. Tipp auf einen Schritt, sobald du ihn erledigt hast.${once.length < ph.steps.length ? ' Aufgaben mit Pfeilkreis wiederholen sich.' : ''}</p>` : '<p class="muted small sp-count">Diese Aufgaben wiederholen sich, bis es weitergeht.</p>'}
        ${stepsHtml(sw, pi, done, true)}
        ${ph.next ? `<p class="sp-next">${icon.chevron}<span>${esc(ph.next)}</span></p>` : ''}
        <div class="sp-act">${phaseAction(sw, pi, allDone)}</div>
      </li>`;
    }
    return `<li class="sow-phase ${state}">
      <details>
        <summary>${head}<span class="crow-chev">${icon.chevDown}</span></summary>
        ${ph.goal ? `<p class="sp-goal">${esc(ph.goal)}</p>` : ''}
        ${stepsHtml(sw, pi, state === 'is-past' ? new Set(ph.steps.map((_, i) => i)) : done, false)}
      </details>
    </li>`;
  }).join('')}</ol>`;
}

export async function viewSow(urls, id) {
  let sw = await getSowing(id);
  if (!sw) return { redirect: '/sow' };
  sw = await settle(sw);
  // Wer die Seite öffnet, hat den Hinweis „Zeit ist um“ gesehen
  if (timersOf(sw).some((t) => t.over && !t.seen)) {
    sw = (await updateSowing(id, (x) => {
      for (const [k, tm] of Object.entries(x.timers || {})) if (timerEnd(tm) <= Date.now()) x.timers[k] = { ...tm, seen: true };
      return x;
    })) || sw;
  }
  const today = D.todayISO();
  const p = sw.plan;
  const st = sowState(sw, today);
  const [levelText, levelCls] = LEVEL[p.difficulty] || LEVEL.mittel;
  const beforeSown = !sw.sownAt && sw.status === 'active';
  const head = topBar({ backTo: '/sow', backLabel: 'Aussaat', title: '' });

  const plants = sw.plantIds?.length ? (await Promise.all(sw.plantIds.map((pid) => db.get('plants', pid)))).filter(Boolean) : [];

  const unsure = beforeSown && p.seed.confidence !== 'hoch';
  const seeds = seedsOf(sw);
  const facts = [
    [icon.calendar, `Keimt nach ${p.germDaysMin === p.germDaysMax ? p.germDaysMin : `${p.germDaysMin} bis ${p.germDaysMax}`} Tagen`],
    p.germTemp ? [icon.thermo, `Keimtemperatur ${p.germTemp}`] : null,
    p.lightGerm ? [p.lightGerm === 'Lichtkeimer' ? icon.sun : icon.moon, p.lightGerm === 'Lichtkeimer' ? 'Lichtkeimer: Samen nicht mit Erde bedecken' : 'Dunkelkeimer: Samen mit Erde bedecken'] : null,
    seeds.length ? null : sw.count ? [icon.sprout, sw.germinated ? `${sw.germinated} von ${sw.count} Samen gekeimt` : `${sw.count} Samen`] : sw.germinated ? [icon.sprout, `${sw.germinated} gekeimt`] : null,
  ].filter(Boolean);

  const today_ = [];
  for (const t of st.tasks) today_.push(`<div class="sow-today-row"><span>${t.moist ? icon.drop : icon.refresh}<span>${esc(t.text)}</span></span><button type="button" class="btn primary small-btn" data-sow-task="${esc(t.key)}">Erledigt</button></div>`);
  if (sw.status === 'active' && st.germ === 'early') today_.push(`<p class="sow-today-line">${icon.calendar}<span>Die ersten Keimlinge zeigen sich ab Tag ${p.germDaysMin}, also ab ${esc(D.formatDayMonth(D.addDays(sw.sownAt, p.germDaysMin)).replace(/\.$/, ''))}. Bis dahin nur feucht halten.</span></p>`);
  if (sw.status === 'active' && st.timer?.state === 'running') {
    const t = st.timer.t;
    today_.push(`<p class="sow-today-line">${icon.clock}<span>${esc(t.step.title)}: <span data-until="${t.end}">${esc(remainText(t.end - Date.now()))}</span>, fertig ${esc(endText(t.end))} Uhr.</span></p>`);
  }
  if (sw.status === 'active' && st.germ === 'window') today_.push(`<p class="sow-today-line">${icon.sprout}<span>Jetzt können die ersten Keimlinge kommen. Schau jeden Tag nach.</span></p>`);

  const html = head + `<div class="sow-page has-fab">
    <section class="sow-hero">
      ${await sowThumb(sw, urls, 'sow-hero-img')}
      <div>
        <p class="guide-kicker">${icon.sprout}<span>${sw.status === 'active' ? `Phase ${Math.min(sw.phaseIdx + 1, p.phases.length)} von ${p.phases.length}` : sw.status === 'done' ? 'Abgeschlossen' : 'Aufgegeben'}</span></p>
        <h1 class="guide-method">${esc(sw.name)}</h1>
        ${p.seed.scientificName ? `<p class="sci">${esc(p.seed.scientificName)}</p>` : ''}
      </div>
    </section>
    ${sw.status === 'active' && sw.sownAt ? `<p class="sow-day">${esc(st.line)}</p>` : ''}

    ${unsure ? `<section class="sow-unsure">
      <p class="sow-unsure-t">${icon.alert}<span>Die KI ist sich nicht ganz sicher.</span></p>
      ${p.seed.features ? `<p class="muted small">Gesehen: ${esc(p.seed.features)}</p>` : ''}
      ${p.seed.candidates.length ? `<p class="small">Es könnte auch sein:</p><div class="sow-cands">${p.seed.candidates.map((c, i) => `<button type="button" class="sow-cand" data-cand="${i}"><b>${esc(c.name)}</b>${c.why ? `<span>${esc(c.why)}</span>` : ''}</button>`).join('')}</div>` : ''}
      <form class="sow-rename" id="sow-rename"><label class="field"><span>Oder sag, was es ist</span><input name="name" placeholder="z. B. Paprika" autocomplete="off"></label><button type="submit" class="btn ghost">Plan neu erstellen</button></form>
      <p class="form-error" role="alert"></p>
    </section>` : ''}

    ${today_.length ? `<section class="sow-today"><h2 class="sow-today-h">Heute</h2>${today_.join('')}</section>` : ''}

    ${sw.status === 'active' && st.lateShown ? `<section class="sow-late">
      <p class="sow-late-t">${icon.alert}<span>Nach ${st.day} Tagen ist noch nichts zu sehen?</span></p>
      ${p.noGerm ? `<p>${esc(p.noGerm)}</p>` : ''}
      <div class="sow-late-btns"><button type="button" class="btn ghost" data-sow-act="wait">Noch eine Woche warten</button><button type="button" class="btn ghost danger" data-sow-act="fail">Aufgeben</button></div>
    </section>` : ''}

    ${beforeSown && !seasonOk(sw, today) && p.seasonAdvice ? `<p class="guide-warn is-season">${icon.calendar}<span>${esc(p.seasonAdvice)}</span></p>` : ''}
    ${beforeSown && seasonOk(sw, today) && p.seasonAdvice ? `<p class="sow-season-ok">${icon.calendar}<span>${esc(p.seasonAdvice)}</span></p>` : ''}

    ${sw.status === 'done' ? `<section class="sow-result">
      <p class="sow-result-t">${icon.spark}<span>Aus deinen Samen ${plants.length === 1 ? 'ist eine Pflanze' : `sind ${plants.length} Pflanzen`} geworden.</span></p>
      <ul>${plants.map((pl) => `<li><a href="#/plant/${esc(pl.id)}">${esc(pl.name)}${icon.chevron}</a></li>`).join('')}</ul>
    </section>` : ''}
    ${sw.status === 'failed' ? `<section class="sow-result is-failed">
      <p>Diese Aussaat hast du ${sw.endedAt ? `am ${esc(D.formatFull(sw.endedAt))} ` : ''}aufgegeben. Das passiert auch Profis, alte Samen keimen oft schlechter.</p>
      <button type="button" class="btn primary block" data-sow-act="again">${icon.refresh}<span>Nochmal säen</span></button>
    </section>` : ''}

    ${seedsHtml(sw, seeds, today)}

    <section class="sow-about">
      <p class="guide-level ${levelCls}">${esc(levelText)}</p>
      ${p.verdict ? `<p class="guide-verdict">${esc(p.verdict)}</p>` : ''}
      <ul class="guide-facts">${facts.map(([ic, t]) => `<li>${ic}<span>${esc(t)}</span></li>`).join('')}</ul>
    </section>
    ${p.warning ? `<p class="guide-warn">${icon.alert}<span>${esc(p.warning)}</span></p>` : ''}

    <section class="block-sec">
      <h2 class="sec-title">Dein Plan</h2>
      ${phasesHtml(sw)}
    </section>

    ${p.mistakes.length ? `<section class="block-sec">
      <h2 class="sec-title">Häufige Fehler</h2>
      <ul class="guide-mistakes">${p.mistakes.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
    </section>` : ''}

    <p class="muted small guide-foot">Plan von der KI${sw.model ? ` (${esc(AI.modelName(sw.model))})` : ''}, erstellt am ${esc(D.formatFull(D.toISO(new Date(sw.createdAt))))}.
      <button type="button" class="link-btn small danger-link" data-sow-act="delete">Aussaat löschen</button></p>
    <div class="fab-row">${termsButton(p.terms, 'is-second')}${Ask.askButton((sw.qa || []).length, 'sow-ask')}</div>
  </div>`;

  return {
    html,
    title: sw.name,
    bind() {
      const root = app.querySelector('.sow-page');
      bindSowButtons(root);
      bindTerms(root, p.terms);
      root.querySelector('#sow-ask').addEventListener('click', () => openSowAsk(sw.id));
      root.querySelectorAll('[data-seed]').forEach((b) => b.addEventListener('click', () => openSeedSheet(sw, Number(b.dataset.seed))));
      root.querySelectorAll('[data-sow-task]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        await markMoistSow(id, b.dataset.sowTask);
        toast('Erledigt');
        render();
      }));
      root.querySelectorAll('[data-routine]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        const undo = b.getAttribute('aria-pressed') === 'true';
        await updateSowing(id, (x) => markTask(x, b.dataset.routine, today, undo));
        updateTabDot();
        toast(undo ? 'Zurückgenommen' : 'Für heute erledigt');
        render();
      }));
      root.querySelector('[data-seeds-count]')?.addEventListener('click', () => openCountSheet(sw));
      root.querySelectorAll('[data-seeds-step]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        const later = sw.sownAt && today > sw.sownAt ? today : null;
        await updateSowing(id, (x) => {
          const cur = seedsOf(x);
          applySeeds(x, resizeSeeds(cur, Math.min(SEED_MAX, Math.max(1, cur.length + Number(b.dataset.seedsStep))), later));
          return x;
        });
        render();
      }));
      root.querySelector('[data-seeds-rest]')?.addEventListener('click', async () => {
        const n = seeds.filter((x) => x.state === 'waiting').length;
        if (!(await confirmBox(`${n === 1 ? 'Den übrigen Samen' : `Die übrigen ${n} Samen`} als „weg“ markieren? Du kannst das bei jedem Samen wieder ändern.`, 'Als weg markieren'))) return;
        await updateSowing(id, (x) => {
          applySeeds(x, seedsOf(x).map((q) => (q.state === 'waiting' ? { ...q, state: 'gone', goneAt: today } : { ...q })));
          return x;
        });
        render();
      });
      startTicker();
      root.querySelectorAll('[data-timer-start]').forEach((b) => b.addEventListener('click', () => {
        const [pi, si] = b.dataset.timerStart.split(':').map(Number);
        openTimerSheet(sw, pi, si);
      }));
      root.querySelectorAll('[data-timer-edit]').forEach((b) => b.addEventListener('click', () => {
        const [pi, si] = b.dataset.timerEdit.split(':').map(Number);
        openTimerSheet(sw, pi, si, sw.timers?.[b.dataset.timerEdit]);
      }));
      root.querySelectorAll('[data-timer-stop]').forEach((b) => b.addEventListener('click', async () => {
        if (!(await confirmBox('Timer abbrechen? Der Schritt bleibt offen.', 'Timer stoppen'))) return;
        await updateSowing(id, (x) => { delete x.timers?.[b.dataset.timerStop]; return x; });
        render();
      }));
      root.querySelectorAll('[data-timer-cal]').forEach((b) => b.addEventListener('click', () => {
        const key = b.dataset.timerCal;
        const tm = sw.timers?.[key];
        if (!tm) return;
        const [pi, si] = key.split(':').map(Number);
        const step = p.phases[pi].steps[si];
        const next = p.phases[pi].steps[si + 1] || p.phases[pi + 1]?.steps[0];
        Cal.openIcs(Cal.timerIcs({
          uid: `sow-${sw.id}-${key}-${tm.start}`,
          whenMs: timerEnd(tm),
          summary: `${sw.name}: ${waitLabel(tm.hours)} sind um`,
          description: `${step.title} ist fertig.${next ? ` Weiter mit: ${next.title}.` : ''} Öffne Cultor Flora für den nächsten Schritt.`,
        }), 'cultor-flora-timer.ics');
      }));
      fixLatinName(sw);

      // Schritte abhaken, ohne die Seite neu aufzubauen
      root.querySelectorAll('[data-sstep]').forEach((b) => b.addEventListener('click', async () => {
        const [pi, si] = b.dataset.sstep.split(':').map(Number);
        let hadTimer = false;
        const fresh = await updateSowing(id, (x) => {
          const set = new Set(x.checks?.[pi] || []);
          if (set.has(si)) set.delete(si); else set.add(si);
          x.checks = { ...(x.checks || {}), [pi]: [...set] };
          // Von Hand abgehakt oder zurückgenommen: ein Timer dazu fällt weg
          if (x.timers?.[`${pi}:${si}`]) { delete x.timers[`${pi}:${si}`]; hadTimer = true; }
          return x;
        });
        if (hadTimer || stepWaitHours(p.phases[pi].steps[si], p.phases[pi].key)) { render(); return; }
        const done = new Set(fresh.checks[pi]);
        const steps = p.phases[pi].steps;
        const rset = new Set(routinesOf(fresh, pi).map((r) => r.si));
        const once = steps.map((_, i) => i).filter((i) => !rset.has(i));
        const doneOnce = once.filter((i) => done.has(i)).length;
        const nowIdx = steps.findIndex((_, i) => !done.has(i) && !rset.has(i));
        root.querySelectorAll(`[data-sstep^="${pi}:"]`).forEach((x) => {
          const i = Number(x.dataset.sstep.split(':')[1]);
          x.setAttribute('aria-pressed', String(done.has(i)));
          x.closest('li').classList.toggle('is-done', done.has(i));
          x.closest('li').classList.toggle('is-now', i === nowIdx);
        });
        const cnt = root.querySelector(`[data-scount="${pi}"]`);
        if (cnt) cnt.textContent = `${doneOnce} von ${once.length}`;
        const act = root.querySelector('#sow-current .sp-act .btn');
        if (act && p.phases[pi].key !== 'keimen') {
          act.classList.toggle('primary', doneOnce === once.length);
          act.classList.toggle('ghost', doneOnce !== once.length);
        }
        if (doneOnce === once.length && done.has(si)) {
          root.querySelector('#sow-current .sp-act')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
        } else if (done.has(si)) {
          const next = root.querySelector('#sow-current li.is-now');
          const r = next?.getBoundingClientRect();
          if (r && (r.bottom > innerHeight - 90 || r.top < 60)) next.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
        }
      }));

      // Unsichere Bestimmung: andere Art wählen oder Namen eingeben
      const regen = async (forced) => {
        const box = root.querySelector('.sow-unsure');
        const err = box.querySelector('.form-error');
        box.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        err.textContent = '';
        box.insertAdjacentHTML('beforeend', '<div class="advice-loading" role="status"><span class="spinner" aria-hidden="true"></span><p>Die KI schreibt den Plan neu …</p></div>');
        try {
          const { plan, usedModel } = await AI.sowingPlan({ forced, count: sw.count || 0 });
          await updateSowing(id, (x) => ({ ...x, plan, model: usedModel, name: plan.seed.name, phaseIdx: 0, checks: {} }));
          toast(`Plan für ${plan.seed.name} erstellt`);
          render();
        } catch (ex) {
          box.querySelector('.advice-loading')?.remove();
          box.querySelectorAll('button').forEach((x) => { x.disabled = false; });
          err.textContent = ex.message;
        }
      };
      root.querySelectorAll('[data-cand]').forEach((b) => b.addEventListener('click', () => {
        const c = p.seed.candidates[Number(b.dataset.cand)];
        regen({ name: c.name, scientificName: c.scientificName });
      }));
      root.querySelector('#sow-rename')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = e.target.name.value.trim();
        if (!name) { e.target.name.focus(); return; }
        regen({ name, scientificName: '' });
      });

      root.querySelectorAll('[data-sow-act]').forEach((b) => b.addEventListener('click', async () => {
        const act = b.dataset.sowAct;
        if (act === 'next') {
          await updateSowing(id, (x) => ({ ...x, phaseIdx: x.phaseIdx + 1 }));
          render();
          setTimeout(() => app.querySelector('#sow-current')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }), 60);
        } else if (act === 'sown') openSownSheet(sw);
        else if (act === 'germ') openGermSheet(sw);
        else if (act === 'adopt') openAdoptSheet(sw);
        else if (act === 'wait') {
          await updateSowing(id, (x) => ({ ...x, waitUntil: D.addDays(today, 7) }));
          toast('In einer Woche fragt die App nochmal nach');
          render();
        } else if (act === 'fail') {
          if (!(await confirmBox(`Aussaat ${sw.name} aufgeben? Du findest sie danach unter „Abgeschlossen“ und kannst neu säen.`, 'Aufgeben'))) return;
          await updateSowing(id, (x) => ({ ...x, status: 'failed', endedAt: today }));
          render();
        } else if (act === 'again') {
          const copy = {
            ...structuredClone(sw), id: uid(), createdAt: Date.now(), status: 'active', phaseIdx: 0, checks: {}, sownAt: null,
            germinatedAt: null, germinated: null, moist: [], plantIds: [], endedAt: null, waitUntil: null, qa: [],
            seeds: seedsOf(sw).length || Array.isArray(sw.seeds) ? (sw.seeds || seedsOf(sw)).map((_, i) => ({ n: i + 1, state: 'waiting' })) : undefined,
            photos: (sw.photos || []).filter((x) => x.label !== 'Gekeimt'),
          };
          await saveAll([...(await allSowings()), copy]);
          go(`/sow/${copy.id}`);
        } else if (act === 'delete') {
          if (!(await confirmBox(`Aussaat ${sw.name} löschen? Der Plan und die Fotos dieser Aussaat sind dann weg.`, 'Löschen'))) return;
          const items = (await allSowings()).filter((x) => x.id !== id);
          await saveAll(items);
          const keep = new Set(items.flatMap((x) => [...(x.photos || []).map((ph) => ph.id), ...(x.seeds || []).map((q) => q.photoId)]));
          for (const pl of await db.all('plants')) { keep.add(pl.photoId); keep.add(pl.coverPhotoId); }
          const mine = [...(sw.photos || []).map((ph) => ph.id), ...(sw.seeds || []).map((q) => q.photoId)].filter(Boolean);
          for (const pid of mine) if (!keep.has(pid)) await db.del('photos', pid);
          toast('Aussaat gelöscht');
          go('/sow');
        }
      }));
    },
  };
}

// Ältere Aussaaten, die nur den botanischen Namen tragen: deutschen Namen einmal nachholen
const looksLatin = (sw) => {
  const n = (sw.name || '').trim().toLowerCase();
  const sci = (sw.plan.seed.scientificName || '').trim().toLowerCase();
  return !!n && (n === sci || /^[a-z]+ [a-z-]+$/.test(n) && /[a-z]+(um|us|a|is|ii|ae|ensis|ii)$/.test(n.split(' ')[1]));
};
// Fragen zu dieser Aussaat: die KI kennt Samen, Plan, Phase und Verlauf
const SOW_QUESTIONS = [
  'Ist meine Erde dafür geeignet?',
  'Ist das Schimmel oder normal?',
  'Wann setze ich die Keimlinge um?',
];
function openSowAsk(id) {
  return Ask.openAsk({
    load: () => getSowing(id),
    save: (rec) => updateSowing(id, (x) => { x.qa = rec.qa; return x; }),
    ask: (rec, question, photoBlob) => AI.askSowing({ sow: rec, question, photoBlob, previous: rec.qa || [], brief: Mode.simple() }),
    defaults: SOW_QUESTIONS,
  }, render);
}

async function fixLatinName(sw) {
  if (sw.nameChecked || !AI.hasKey() || !looksLatin(sw)) return;
  const id = sw.id;
  try {
    const r = await AI.germanName(sw.plan.seed.scientificName || sw.name);
    const fresh = await updateSowing(id, (x) => {
      x.nameChecked = true;
      if (r.name && x.name === sw.name) {
        x.name = r.name;
        x.plan.seed.name = r.name;
        if (r.scientificName) x.plan.seed.scientificName = r.scientificName;
      }
      return x;
    });
    if (fresh && fresh.name !== sw.name && decodeURI(location.hash.slice(1)) === `/sow/${id}`) render();
  } catch {
    // Später nochmal versuchen; nichts kaputt
  }
}

// Countdown auf der Seite weiterzählen; ist ein Timer um, neu aufbauen
let ticker = null;
function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => {
    const els = document.querySelectorAll('[data-until]');
    if (!els.length) { clearInterval(ticker); ticker = null; return; }
    const now = Date.now();
    let ended = false;
    els.forEach((el) => {
      const end = Number(el.dataset.until);
      if (end <= now) ended = true;
      else el.textContent = remainText(end - now);
    });
    if (ended) render();
  }, 20000);
}

// Timer starten oder, bei laufendem bzw. abgelaufenem Timer, die Dauer ändern
function openTimerSheet(sw, pi, si, current = null) {
  const step = sw.plan.phases[pi].steps[si];
  const r = stepWaitRange(step, sw.plan.phases[pi].key) || { min: current?.hours || 24, max: current?.hours || 24 };
  const choices = durationChoices(r);
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const now = new Date();
  let hours = current?.hours || choices[0];
  const custom = !choices.includes(hours);
  sheet.innerHTML = sheetShell(current ? 'Dauer ändern' : 'Timer starten', step.title, `
    <fieldset class="seg-group"><legend>Wie lange?</legend>
      ${r.max > r.min ? `<p class="muted small">Laut Anleitung ${esc(rangeLabel(r))}</p>` : ''}
      <div class="seg timer-choices">${choices.map((h) => `<button type="button" class="seg-btn" data-hours="${h}" aria-pressed="${!custom && h === hours}">${esc(waitLabel(h))}</button>`).join('')}</div>
      <label class="field timer-custom"><span>Andere Dauer in Stunden</span><input type="text" inputmode="numeric" name="hours" value="${custom ? hours : ''}" placeholder="z. B. 36" autocomplete="off"></label>
    </fieldset>
    ${current ? `<p class="muted">Gestartet ${esc(endText(current.start))} Uhr. Die neue Dauer zählt ab dann.</p>`
    : `<label class="field"><span>Gestartet um</span><input type="datetime-local" name="start" value="${local(now)}" max="${local(now)}"></label>
    <p class="muted small">Schon früher gemacht? Dann stell die Uhrzeit einfach zurück.</p>`}
    <p class="muted timer-end" role="status"></p>`, current ? 'Speichern' : 'Timer starten');
  const form = sheet.querySelector('form');
  const startMs = () => (current ? current.start : (form.start.value ? new Date(form.start.value).getTime() : Date.now()));
  const showEnd = () => {
    const st = startMs();
    form.querySelector('.timer-end').textContent = Number.isFinite(st) && hours ? `Fertig ${endText(st + hours * HOUR)} Uhr.` : '';
  };
  form.querySelectorAll('[data-hours]').forEach((b) => b.addEventListener('click', () => {
    hours = Number(b.dataset.hours);
    form.hours.value = '';
    form.querySelectorAll('[data-hours]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    showEnd();
  }));
  form.hours.addEventListener('input', () => {
    const v = parseFloat(form.hours.value.replace(',', '.'));
    if (Number.isFinite(v) && v > 0) {
      hours = Math.round(v * 2) / 2;
      form.querySelectorAll('[data-hours]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
    }
    showEnd();
  });
  form.start?.addEventListener('input', showEnd);
  showEnd();
  form.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const typed = form.hours.value.trim();
    if (typed) {
      const v = parseFloat(typed.replace(',', '.'));
      if (!Number.isFinite(v) || v <= 0 || v > WAIT_MAX_H) { err.textContent = 'Gib die Dauer in Stunden an, höchstens 168 (eine Woche).'; return; }
      hours = Math.round(v * 2) / 2;
    }
    const start = startMs();
    if (!Number.isFinite(start) || start > Date.now() + 60000) { err.textContent = 'Die Startzeit darf nicht in der Zukunft liegen.'; return; }
    const end = start + hours * HOUR;
    await updateSowing(sw.id, (x) => {
      x.timers = { ...(x.timers || {}), [`${pi}:${si}`]: { start, hours, seen: false } };
      // Läuft die Zeit noch, ist der Schritt wieder offen
      if (end > Date.now()) x.checks = { ...(x.checks || {}), [pi]: (x.checks?.[pi] || []).filter((i) => i !== si) };
      return x;
    });
    sheet.close();
    toast(end <= Date.now() ? 'Die Zeit ist schon um' : `Timer läuft: ${waitLabel(hours)}, fertig ${endText(end)} Uhr`);
    render();
  });
  sheet.showModal();
}

// ---------- Dialoge

function sheetShell(title, sub, body, submit) {
  return `<form class="sheet-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>${esc(title)}</h2>
    ${sub ? `<p class="sheet-sub">${esc(sub)}</p>` : ''}
    ${body}
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">${esc(submit)}</button>
    </div>
  </form>`;
}

function openSownSheet(sw) {
  const today = D.todayISO();
  sheet.innerHTML = sheetShell('Gesät!', sw.name, `
    <label class="field"><span>Wann hast du gesät?</span><input type="date" name="date" value="${today}" max="${today}"></label>
    <label class="field"><span>Wie viele Samen? <em>optional</em></span><input type="number" name="count" inputmode="numeric" min="1" max="200" value="${sw.count || ''}"></label>
    <p class="muted small">Ab jetzt zählt die App die Tage bis zur Keimung und erinnert dich alle ${sw.plan.moistEveryDays === 1 ? 'Tage' : `${sw.plan.moistEveryDays} Tage`} ans Feuchthalten.</p>`, 'Speichern');
  const form = sheet.querySelector('form');
  form.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const date = form.date.value || today;
    if (date > today) { form.querySelector('.form-error').textContent = 'Das Datum darf nicht in der Zukunft liegen.'; return; }
    const count = Math.min(200, parseInt(form.count.value, 10) || 0) || null;
    await updateSowing(sw.id, (x) => {
      const y = { ...x, sownAt: date, count: count || x.count, phaseIdx: x.phaseIdx + 1, moist: [date] };
      if (y.count && y.count <= SEED_MAX) applySeeds(y, resizeSeeds(seedsOf(x), y.count));
      else if (y.count > SEED_MAX && !(x.seeds || []).some((q) => q.state !== 'waiting')) delete y.seeds;
      return y;
    });
    sheet.close();
    toast('Gesät. Jetzt heißt es warten');
    render();
  });
  sheet.showModal();
}

function openGermSheet(sw) {
  const today = D.todayISO();
  const seeds = seedsOf(sw).filter((x) => x.state === 'waiting' || x.state === 'up');
  sheet.innerHTML = sheetShell('Gekeimt!', sw.name, `
    ${seeds.length ? `<fieldset class="field seed-pick"><legend>Welche sind aufgegangen?</legend>
      <div class="seed-pick-row">${seeds.map((x) => `<button type="button" class="seed-chip" data-pick="${x.n}" aria-pressed="${x.state === 'up'}">${icon.sprout}<span>${x.n}</span></button>`).join('')}</div>
    </fieldset>` : `<label class="field"><span>Wie viele sind aufgegangen? <em>optional</em></span><input type="number" name="n" inputmode="numeric" min="1" max="${sw.count || 200}" placeholder="${sw.count ? `von ${sw.count}` : 'z. B. 4'}"></label>`}
    <label class="field"><span>Seit wann?</span><input type="date" name="date" value="${today}" min="${sw.sownAt || ''}" max="${today}"></label>
    ${photoPicker('gphoto', 'Foto vom Keimling')}`, 'Speichern');
  const form = sheet.querySelector('form');
  const picker = bindPhotoPicker(sheet, 'gphoto');
  const close = () => { picker.cleanup(); sheet.close(); };
  form.querySelector('[data-cancel]').addEventListener('click', close);
  form.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const date = form.date.value || today;
    const picked = new Set([...form.querySelectorAll('[data-pick][aria-pressed="true"]')].map((b) => Number(b.dataset.pick)));
    const n = seeds.length ? picked.size : parseInt(form.n.value, 10) || null;
    if (date > today || (sw.sownAt && date < sw.sownAt)) { err.textContent = 'Das Datum muss zwischen Säen und heute liegen.'; return; }
    if (seeds.length && !picked.size) { err.textContent = 'Tipp auf die Samen, die aufgegangen sind.'; return; }
    if (!seeds.length && n && sw.count && n > sw.count) { err.textContent = `Du hast ${sw.count} Samen gesät.`; return; }
    const ph = await picker.result();
    const photoId = await savePhoto(ph.blobs);
    await updateSowing(sw.id, (x) => {
      const ki = x.plan.phases.findIndex((q) => q.key === 'keimen');
      const y = { ...x, germinatedAt: x.germinatedAt && x.germinatedAt < date ? x.germinatedAt : date, germinated: n, phaseIdx: Math.max(x.phaseIdx, ki + 1), photos: [...(x.photos || []), ...(photoId ? [{ id: photoId, date, label: 'Gekeimt' }] : [])] };
      if (seeds.length) {
        applySeeds(y, seedsOf(x).map((q) => (picked.has(q.n) && q.state !== 'up' ? { ...q, state: 'up', upAt: date } : !picked.has(q.n) && q.state === 'up' ? (({ upAt, ...rest }) => ({ ...rest, state: 'waiting' }))(q) : { ...q })));
      }
      return y;
    });
    close();
    toast('Gekeimt! Weiter geht es mit dem Keimling');
    G.celebrate('leaves');
    render();
  });
  sheet.showModal();
}

// Anzahl zum ersten Mal festlegen (laufende Aussaat ohne Anzahl)
function openCountSheet(sw) {
  sheet.innerHTML = sheetShell('Wie viele Samen?', sw.name, `
    <label class="field"><span>Anzahl</span><input type="number" name="n" inputmode="numeric" min="1" max="200" value="${sw.count || ''}" placeholder="z. B. 4"></label>
    <p class="muted small">Bis ${SEED_MAX} Samen dokumentierst du jeden einzeln. Ändern geht später mit Plus und Minus.</p>`, 'Speichern');
  const form = sheet.querySelector('form');
  form.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = Math.min(200, parseInt(form.n.value, 10) || 0);
    if (n < 1) { form.querySelector('.form-error').textContent = 'Trag mindestens einen Samen ein.'; return; }
    await updateSowing(sw.id, (x) => {
      x.count = n;
      if (n <= SEED_MAX) applySeeds(x, resizeSeeds(seedsOf(x), n));
      return x;
    });
    sheet.close();
    toast(n <= SEED_MAX ? `${n} ${n === 1 ? 'Samen' : 'Samen'}, jeder einzeln` : `${n} Samen`);
    render();
  });
  sheet.showModal();
}

// Ein Samen: Zustand, Datum, Foto und Notiz
async function openSeedSheet(sw, n) {
  const today = D.todayISO();
  const s0 = seedsOf(sw).find((x) => x.n === n);
  if (!s0) return;
  const urls = [];
  const photo = s0.photoId ? await photoUrl(s0.photoId, 'full', urls) : null;
  const plant = s0.plantId ? await db.get('plants', s0.plantId) : null;
  const dateOf = (st) => (st === 'gone' ? s0.goneAt : s0.upAt) || today;
  const min = s0.sownAt || sw.sownAt || '';
  sheet.innerHTML = sheetShell(`Samen ${n}`, sw.name, `
    ${s0.state === 'plant' ? `<p class="seed-plant">${icon.pot}<span>Ist jetzt eine eigene Pflanze${plant ? `: <a class="text-link" href="#/plant/${esc(plant.id)}">${esc(plant.name)}</a>` : ''}</span></p>`
    : `<div class="seg seed-seg" role="group" aria-label="Zustand">${[['waiting', 'Liegt noch'], ['up', 'Gekeimt'], ['gone', 'Weg']].map(([k, l]) => `<button type="button" class="seg-btn" data-state="${k}" aria-pressed="${s0.state === k}">${l}</button>`).join('')}</div>
    <label class="field seed-date" ${s0.state === 'waiting' ? 'hidden' : ''}><span data-date-label>${s0.state === 'gone' ? 'Weg seit' : 'Gekeimt am'}</span><input type="date" name="date" value="${dateOf(s0.state)}" min="${min}" max="${today}"></label>`}
    ${s0.upAt && s0.state !== 'up' ? `<p class="muted small">Gekeimt am ${esc(D.formatFull(s0.upAt))}.</p>` : ''}
    ${s0.sownAt ? `<p class="muted small">Später dazugekommen, gesät am ${esc(D.formatFull(s0.sownAt))}.</p>` : ''}
    ${photoPicker('sdphoto', 'Foto hinzufügen')}
    <label class="field"><span>Notiz <em>optional</em></span><textarea name="note" rows="2" placeholder="z. B. schwimmt oben, Keimling wirkt kräftig">${esc(s0.note || '')}</textarea></label>`, 'Speichern');
  const form = sheet.querySelector('form');
  const picker = bindPhotoPicker(sheet, 'sdphoto', photo);
  const close = () => { picker.cleanup(); urls.forEach(URL.revokeObjectURL); sheet.close(); };
  let state = s0.state;
  form.querySelector('[data-cancel]').addEventListener('click', close);
  form.querySelectorAll('[data-state]').forEach((b) => b.addEventListener('click', () => {
    state = b.dataset.state;
    form.querySelectorAll('[data-state]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    const box = form.querySelector('.seed-date');
    box.hidden = state === 'waiting';
    box.querySelector('[data-date-label]').textContent = state === 'gone' ? 'Weg seit' : 'Gekeimt am';
    form.date.value = dateOf(state);
  }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const date = form.date?.value || today;
    if (state !== 'waiting' && state !== 'plant' && (date > today || (min && date < min))) { err.textContent = 'Das Datum muss zwischen Säen und heute liegen.'; return; }
    const ph = await picker.result();
    let photoId = s0.photoId || null;
    if (ph.blobs) photoId = await savePhoto(ph.blobs);
    else if (ph.removed) photoId = null;
    const note = form.note.value.trim();
    let event = null;
    await updateSowing(sw.id, (x) => {
      const list = seedsOf(x).map((q) => ({ ...q }));
      const t = list.find((q) => q.n === n);
      if (!t) return x;
      const prev = t.state;
      t.state = state;
      if (state === 'up') t.upAt = date;
      else if (state === 'waiting') delete t.upAt;
      if (state === 'gone') t.goneAt = date; else delete t.goneAt;
      if (note) t.note = note; else delete t.note;
      if (photoId) t.photoId = photoId; else delete t.photoId;
      event = applySeeds(x, list);
      // Versehentlich „Gekeimt“ getippt und zurückgenommen: wieder zurück zum Keimen
      const ki = x.plan.phases.findIndex((q) => q.key === 'keimen');
      if (prev === 'up' && state !== 'up' && !list.some(isUp) && x.status === 'active' && ki >= 0 && x.phaseIdx === ki + 1) {
        x.phaseIdx = ki;
        x.germinatedAt = null;
        event = 'back';
      }
      return x;
    });
    if (s0.photoId && photoId !== s0.photoId) {
      const used = (await db.all('plants')).some((pl) => pl.photoId === s0.photoId || pl.coverPhotoId === s0.photoId);
      if (!used) await db.del('photos', s0.photoId);
    }
    close();
    if (event === 'germ') { toast('Gekeimt! Weiter geht es mit dem Keimling'); G.celebrate('leaves'); }
    else if (event === 'back') toast('Zurück bei „Keimen lassen“');
    else toast(`Samen ${n} gespeichert`);
    render();
  });
  sheet.showModal();
}

function openAdoptSheet(sw) {
  const max = Math.max(1, Math.min(12, sw.germinated || sw.count || 12));
  const ups = seedsOf(sw).filter((x) => x.state === 'up');
  sheet.innerHTML = sheetShell('Als Pflanze übernehmen', sw.name, `
    <label class="field"><span>Name</span><input name="name" value="${esc(sw.name.replace(/[„“]/g, ''))}" autocomplete="off"></label>
    ${ups.length ? `<fieldset class="field seed-pick"><legend>Welche Samen kommen in die App?</legend>
      <div class="seed-pick-row">${ups.map((x) => `<button type="button" class="seed-chip" data-pick="${x.n}" aria-pressed="true">${icon.sprout}<span>${x.n}</span></button>`).join('')}</div>
    </fieldset>` : `<label class="field"><span>Wie viele Pflanzen sollen in die App?</span><input type="number" name="n" inputmode="numeric" min="1" max="${max}" value="1"></label>`}
    <p class="muted small">Bei mehr als einer bekommen sie Nummern, zum Beispiel „Tomate 1“ und „Tomate 2“.</p>
    <label class="field"><span>Standort <em>optional</em></span><input name="location" placeholder="z. B. Küche" autocomplete="off"></label>
    <p class="muted small sow-adopt-status" role="status"></p>`, 'Übernehmen');
  const form = sheet.querySelector('form');
  form.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  form.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const status = form.querySelector('.sow-adopt-status');
    const name = form.name.value.trim();
    const chosen = ups.filter((x) => form.querySelector(`[data-pick="${x.n}"]`)?.getAttribute('aria-pressed') === 'true');
    const n = ups.length ? chosen.length : Math.min(max, Math.max(1, parseInt(form.n.value, 10) || 1));
    if (!name) { err.textContent = 'Gib der Pflanze einen Namen.'; return; }
    if (!n) { err.textContent = 'Tipp auf die Samen, die in die App sollen.'; return; }
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    err.textContent = '';
    try {
      const today = D.todayISO();
      const idn = { commonName: sw.plan.seed.name, scientificName: sw.plan.seed.scientificName };
      let species = findSpeciesMatch(await db.all('species'), idn);
      let plantCare = null;
      if (!species) {
        status.textContent = 'Die KI erstellt den Pflegeplan für die junge Pflanze …';
        const res = await AI.profileForSpecies({ commonName: idn.commonName, scientificName: idn.scientificName || idn.commonName }, { potSize: 'klein, bis 12 cm Durchmesser' });
        species = { id: uid(), createdAt: Date.now(), ...speciesFromResult(res) };
        await db.put('species', species);
        plantCare = res.care;
      }
      const photo = [...(sw.photos || [])].reverse().find((x) => x.label === 'Gekeimt');
      const ids = [];
      for (let i = 0; i < n; i += 1) {
        const seed = chosen[i] || null;
        const plant = {
          id: uid(),
          createdAt: Date.now() + i,
          name: n > 1 ? `${name} ${i + 1}` : name,
          speciesId: species.id,
          location: form.location.value.trim(),
          photoId: seed?.photoId || (i === 0 && photo ? photo.id : null),
          customSummer: plantCare && plantCare.plantSummer !== species.waterSummer ? plantCare.plantSummer : null,
          customWinter: plantCare && plantCare.plantWinter !== species.waterWinter ? plantCare.plantWinter : null,
          intervalReason: plantCare?.intervalReason || '',
          context: { potSize: 'klein, bis 12 cm Durchmesser' },
          soil: '',
          notes: [`Aus Samen gezogen${seed ? ` (Samen ${seed.n})` : ''}, gesät am ${D.formatFull(seed?.sownAt || sw.sownAt || today)}${seed?.upAt ? `, gekeimt am ${D.formatFull(seed.upAt)}` : ''}.`, seed?.note || ''].filter(Boolean).join('\n'),
          fromSowing: sw.id,
        };
        if (seed) seed.plantId = plant.id;
        await db.put('plants', plant);
        await db.put('events', { id: uid(), plantId: plant.id, type: 'water', date: today, note: 'Eingetopft und angegossen', photoId: null, createdAt: Date.now() + i });
        ids.push(plant.id);
      }
      await updateSowing(sw.id, (x) => {
        const y = { ...x, status: 'done', pottedAt: today, endedAt: today, plantIds: ids, phaseIdx: x.plan.phases.length - 1, checks: { ...x.checks, [x.plan.phases.length - 1]: x.plan.phases[x.plan.phases.length - 1].steps.map((_, i) => i) } };
        if (chosen.length) {
          const by = new Map(chosen.map((q) => [q.n, q.plantId]));
          y.seeds = seedsOf(x).map((q) => (by.has(q.n) ? { ...q, state: 'plant', plantId: by.get(q.n) } : { ...q }));
        }
        return y;
      });
      requestPersistence();
      sheet.close();
      toast(n > 1 ? `${n} Pflanzen übernommen` : `${name} übernommen`);
      G.celebrate('leaves');
      go(`/plant/${ids[0]}`);
    } catch (ex) {
      status.textContent = '';
      err.textContent = `Das hat nicht geklappt: ${ex.message}`;
      submit.disabled = false;
    }
  });
  sheet.showModal();
}
