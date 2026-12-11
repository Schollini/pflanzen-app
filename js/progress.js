// Profil, Erfahrungspunkte (EP), Level und Abzeichen.
// Alles wird aus den gespeicherten Pflegeeinträgen berechnet, auch rückwirkend.
// Grundsatz: gute Pflege bringt EP, schlechte Pflege kostet EP.
// Ist eine Pflanze krank, bekommt sie weniger EP, bis sie wieder gesund ist.
import { db } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import * as Cut from './cuttings.js';
import * as G from './game.js';
import * as Twin from './twin.js';
import * as Weather from './weather.js';
import * as Settle from './settle.js';
import { albumTeaserHtml } from './album.js';
import {
  app, esc, go, loadAll, intervalFor, photoUrl, coverPhotoId, initials, toast, savePhoto,
  sheet, bindPhotoPicker, photoPicker, render, HEALTH_LABEL, num, shortText, topBar, ringSvg,
} from './app.js';

// ---------- Spielelemente: Punkte, Stufen, Abzeichen
// Neue Nutzer sehen sie erst, wenn das Gießen sitzt (7 Tage oder 10 Mal gegossen).
// In den Einstellungen lassen sie sich ganz an- oder abschalten.

const GAME_KEY = 'pflanzen.game';
const GAME_OPEN_KEY = 'pflanzen.gameOpen';
// Wer die Punkte schon kennt, behält sie
try {
  if (!localStorage.getItem(GAME_OPEN_KEY) && localStorage.getItem('pflanzen.progressSeen')) localStorage.setItem(GAME_OPEN_KEY, String(Date.now()));
} catch { /* egal */ }

export function gameMode() {
  try { const v = localStorage.getItem(GAME_KEY); return v === 'on' || v === 'off' ? v : 'auto'; } catch { return 'auto'; }
}
export function gameOn() {
  const m = gameMode();
  if (m !== 'auto') return m === 'on';
  try { return !!localStorage.getItem(GAME_OPEN_KEY); } catch { return true; }
}
export function applyGame() {
  document.documentElement.dataset.game = gameOn() ? 'on' : 'off';
}
export function setGameMode(v) {
  try {
    if (v === 'on' || v === 'off') localStorage.setItem(GAME_KEY, v); else localStorage.removeItem(GAME_KEY);
  } catch { /* egal */ }
  applyGame();
}
// „+5 EP“ und Ähnliches nur, wenn Punkte an sind
export function xpSuffix(n) {
  return gameOn() && n ? `, +${n} EP` : '';
}

// ---------- Regeln

export const HEALTH_MULT = { gut: 1, mittel: 0.5, kritisch: 0.25 };
const HEALTH_RANK = { gut: 0, mittel: 1, kritisch: 2 };

const GARDENER_LEVELS = [
  [0, 'Keimling'],
  [150, 'Setzling'],
  [400, 'Hobbygärtner'],
  [900, 'Grüner Daumen'],
  [1800, 'Pflanzenflüsterer'],
  [3500, 'Dschungel-Meister'],
];
const PLANT_LEVELS = [0, 50, 120, 220, 350, 520, 750, 1050, 1450, 2000];

const RULES_GOOD = [
  ['Pünktlich gegossen (bis 1 Tag nach dem Termin)', '+10'],
  ['Etwas spät gegossen (2 bis 3 Tage)', '+3'],
  ['Gesundheitscheck (einmal pro Woche und Pflanze)', '+15'],
  ['Gedüngt in der Düngesaison', '+15'],
  ['Umgetopft (egal wann, wenn es nötig war)', '+20'],
  ['Schädlinge behandelt', '+10'],
  ['Ableger genommen / bewurzelt / eingetopft', '+15 / +40 / +20'],
  ['Samen gesät / gekeimt / als Pflanze übernommen', '+10 / +40 / +20'],
  ['Eingewöhnung: Schritt abgehakt / ganz geschafft', '+5 / +20'],
  ['Kranke Pflanze wieder gesund', '+40'],
  ['Jede Woche, die eine Pflanze bei dir ist', '+5'],
  ['Blätter abgestaubt', '+5'],
  ['Blüte entdeckt', '+25'],
  ['Aufgabe erledigt (nur wenn sie ansteht)', '+10 extra'],
  ['Jede Woche ohne überfällige Pflanze (Serie)', '+10'],
  ['Alle 4 Wochen Serie', '+25 extra'],
  ['Neue Art in der Sammlung', '+20'],
  ['Abzeichen', '+50'],
];

// Aufgaben erscheinen nur, wenn sie wirklich anstehen. Wer sie dann erledigt, bekommt einen Bonus.
export const TASK_RULES = {
  check: { every: 30, first: 30, xp: 10 },
  photo: { every: 30, first: 7, xp: 10 },
  clean: { every: 28, first: 14, xp: 10 },
  fertilize: { every: 28, first: 0, xp: 10 },
};
export function isDue(kind, { last, start, date }) {
  const r = TASK_RULES[kind];
  return last ? D.diffDays(last, date) >= r.every : D.diffDays(start, date) >= r.first;
}
const RULES_BAD = [
  ['Viel zu früh gegossen (Gefahr von Staunässe)', '−5'],
  ['Viel zu spät gegossen oder Gießen überfällig (über 3 Tage)', '−10'],
  ['Gedüngt in der Ruhezeit oder kurz nach dem Um- oder Eintopfen', '−10'],
  ['Gesunde Pflanze wird krank: „Braucht Aufmerksamkeit“', '−20'],
  ['Gesunde Pflanze wird krank: „Kritisch“', '−30'],
];

const isoOf = (ms) => D.toISO(new Date(ms));
const monthOf = (iso) => Number(iso.slice(5, 7));
const minIso = (a, b) => (!a ? b : !b ? a : a < b ? a : b);

// ---------- Level

export function gardenerLevel(xp) {
  const v = Math.max(0, Math.round(xp));
  let idx = 0;
  for (let i = 0; i < GARDENER_LEVELS.length; i += 1) if (v >= GARDENER_LEVELS[i][0]) idx = i;
  const last = GARDENER_LEVELS.length - 1;
  if (idx < last) {
    const [from, name] = GARDENER_LEVELS[idx];
    const [to, nextName] = GARDENER_LEVELS[idx + 1];
    return { level: idx + 1, name, xp: v, from, to, nextName, pct: (v - from) / (to - from) };
  }
  // Über Dschungel-Meister hinaus: alle 2500 EP eine Stufe mehr
  const extra = Math.floor((v - GARDENER_LEVELS[last][0]) / 2500);
  const from = GARDENER_LEVELS[last][0] + extra * 2500;
  return { level: last + 1 + extra, name: GARDENER_LEVELS[last][1], xp: v, from, to: from + 2500, nextName: GARDENER_LEVELS[last][1], pct: (v - from) / 2500 };
}

export function plantLevel(xp) {
  const v = Math.max(0, Math.round(xp));
  let idx = 0;
  for (let i = 0; i < PLANT_LEVELS.length; i += 1) if (v >= PLANT_LEVELS[i]) idx = i;
  const last = PLANT_LEVELS.length - 1;
  if (idx < last) return { level: idx + 1, xp: v, from: PLANT_LEVELS[idx], to: PLANT_LEVELS[idx + 1], pct: (v - PLANT_LEVELS[idx]) / (PLANT_LEVELS[idx + 1] - PLANT_LEVELS[idx]) };
  const extra = Math.floor((v - PLANT_LEVELS[last]) / 600);
  const from = PLANT_LEVELS[last] + extra * 600;
  return { level: last + 1 + extra, xp: v, from, to: from + 600, pct: (v - from) / 600 };
}

// ---------- EP einer Pflanze

// Gemeinsamer Haushalt (ab 2.20.0): Einträge anderer Mitglieder (by ≠ ich) bringen mir keine Punkte und Abzeichen.
// Für den Zustand der Pflanze (wann zuletzt gegossen, überfällig, gesund) zählen sie trotzdem.
function selfId() {
  try { return localStorage.getItem('pflanzen.selfId') || ''; } catch { return ''; }
}

export function plantProgress(plant, species, events, today) {
  const self = selfId();
  const foreignOf = (e) => !!(e && e.by && e.by !== self);
  let muted = false;
  // Im Archiv: Verlauf und EP bleiben, ab dem Archivtag läuft nichts mehr weiter
  const archived = !!plant.archived;
  if (archived && plant.archived.date && plant.archived.date < today) today = plant.archived.date;
  const evs = [...(events || [])].sort((a, b) => (a.date === b.date ? (a.createdAt || 0) - (b.createdAt || 0) : a.date < b.date ? -1 : 1));
  // Seit wann die Pflanze da ist: geschätzte Gießstände beim Kauf zählen nicht, das Kaufdatum der Eingewöhnung schon
  const firstReal = evs.find((e) => !e.estimated)?.date || null;
  const start = minIso(minIso(plant.createdAt ? isoOf(plant.createdAt) : null, firstReal), plant.settle?.start || null) || today;

  // Zeitleiste: Einträge plus Wochen und Jahrestage
  const items = evs.filter((e) => e.date <= today).map((e) => ({ date: e.date, ev: e }));
  for (let d = D.addDays(start, 7); d <= today; d = D.addDays(d, 7)) items.push({ date: d, tick: 'week' });
  for (let y = 1; ; y += 1) {
    const d = D.addDays(start, 365 * y);
    if (d > today) break;
    items.push({ date: d, tick: 'year', years: y });
  }
  // Eingewöhnung: abgehakte Schritte und der vollständige Abschluss bringen EP
  const st = plant.settle;
  if (st?.plan?.steps?.length) {
    for (const [i, d] of Object.entries(st.done || {})) {
      if (d && d <= today && st.plan.steps[i]) items.push({ date: d, settle: 'step', title: st.plan.steps[i].title });
    }
    if (st.status === 'done' && st.endedAt && st.endedAt <= today && Settle.stepsOf(plant, evs).every((x) => x.doneAt)) {
      items.push({ date: st.endedAt, settle: 'done' });
    }
  }
  items.sort((a, b) => (a.date === b.date ? (a.tick ? 1 : 0) - (b.tick ? 1 : 0) : a.date < b.date ? -1 : 1));

  const log = [];
  const facts = {
    onTime: [], late: [], recoveries: [], rooted: [], repots: [], checks: [], seasonFert: [], healthObs: [], levelUps: [], start,
    overdueSpans: [], blooms: [], nightDates: [], comebacks: [], waterOutcomes: [], tasksDone: [], firstWater: null,
  };
  let lastClean = null;
  let lastPhotoEv = null;
  let lastCheckEv = null;
  let lastFertEv = null;
  let lastBloomXp = null;
  let worstSinceGut = null;
  const cutting = Cut.isActiveCutting(plant);
  const tw = Twin.applies(plant) ? Twin.analyze(plant, species, events || [], today) : null;
  let total = 0;
  let status = null;
  let prevWater = null;
  let lastCheckXp = null;
  let lastFertXp = null;
  // Eingetopft zählt wie Umtopfen: aus der Aussaat übernommene Pflanzen sind gerade frisch eingetopft
  let lastRepot = plant.fromSowing ? start : null;
  let lastPhotoXp = null;
  let level = 1;
  let debuff = false; // nur nach einer Verschlechterung, die nicht durch Umtopfen oder Umzug erklärt ist
  let stressUntil = null;
  let stressWhy = 'nach Umtopfen oder Umzug';
  const ctxRepot = plant.context?.repotted;
  if (['heute', 'in den letzten 7 Tagen', 'vor 1 bis 4 Wochen'].includes(ctxRepot)) stressUntil = D.addDays(start, 28);
  // Frisch gekauft: Verschlechterungen in den ersten Wochen sind normale Umzugsreaktionen
  const settleUntil = Settle.stressUntil(plant);
  if (settleUntil && (!stressUntil || settleUntil > stressUntil)) { stressUntil = settleUntil; stressWhy = 'in der Eingewöhnung'; }
  if (plant.fromSowing && (!stressUntil || D.addDays(start, 28) > stressUntil)) { stressUntil = D.addDays(start, 28); stressWhy = 'nach dem Eintopfen'; }
  const mult = () => (debuff && status ? HEALTH_MULT[status] : 1);
  const add = (date, xp, text, opts = {}) => {
    if (muted) return;
    total += xp;
    log.push({ date, xp, text, plantId: plant.id, plantName: plant.name, debuff: !!opts.debuff });
    const lv = plantLevel(total).level;
    if (lv > level) facts.levelUps.push({ date, level: lv });
    level = Math.max(level, lv);
  };
  const gain = (date, base, text) => {
    const m = mult();
    add(date, Math.round(base * m), text, { debuff: m < 1 });
  };
  const lose = (date, amount, text) => add(date, -Math.abs(amount), text);

  const fertMonths = species?.fertilizeMonths || [];
  const cuttingInWater = Cut.isActiveCutting(plant) && Cut.inWater(plant);
  const own = facts;
  const side = {
    onTime: [], recoveries: [], rooted: [], repots: [], checks: [], seasonFert: [], blooms: [], nightDates: [], comebacks: [], waterOutcomes: [], tasksDone: [],
  };

  for (const it of items) {
    const { date } = it;
    muted = !!it.ev && foreignOf(it.ev);
    const fx = muted ? side : own;
    if (it.tick === 'week') { gain(date, 5, 'Eine Woche bei dir'); continue; }
    if (it.tick === 'year') { gain(date, 100, it.years === 1 ? 'Ein Jahr bei dir' : `${it.years} Jahre bei dir`); continue; }
    if (it.settle === 'step') { gain(date, 5, `Eingewöhnung: ${it.title}`); continue; }
    if (it.settle === 'done') { gain(date, 20, 'Eingewöhnung geschafft'); facts.settled = date; continue; }
    const e = it.ev;
    if (e.createdAt && new Date(e.createdAt).getHours() < 4 && e.type !== 'move') fx.nightDates.push(date);

    // Gesundheit: jede Beobachtung kann den Zustand ändern
    const hs = e.health?.status;
    if (hs && HEALTH_RANK[hs] !== undefined) {
      facts.healthObs.push({ date, status: hs });
      if (status !== null && HEALTH_RANK[hs] > HEALTH_RANK[status]) {
        if (stressUntil && date <= stressUntil) {
          add(date, 0, `${HEALTH_LABEL[hs]} ${stressWhy}, kein Abzug`);
        } else {
          lose(date, hs === 'kritisch' ? 30 : 20, `Gesundheit verschlechtert: ${HEALTH_LABEL[hs]}`);
          debuff = true;
        }
      } else if (status !== null && HEALTH_RANK[hs] < HEALTH_RANK[status]) {
        status = hs;
        if (hs === 'gut') {
          debuff = false;
          gain(date, 40, 'Wieder gesund');
          fx.recoveries.push(date);
          if (worstSinceGut === 'kritisch') fx.comebacks.push(date);
        } else gain(date, 15, 'Auf dem Weg der Besserung');
      }
      status = hs;
      if (hs === 'gut') worstSinceGut = null;
      else if (!worstSinceGut || HEALTH_RANK[hs] > HEALTH_RANK[worstSinceGut]) worstSinceGut = hs;
      if (hs === 'gut') debuff = false;
    }

    switch (e.type) {
      case 'water': {
        // Geschätzter Gießstand beim Kauf: Ausgangspunkt für das nächste Gießen, aber keine EP
        if (e.estimated) { prevWater = date; break; }
        if (!prevWater) { gain(date, 5, 'Erstes Gießen eingetragen'); prevWater = date; facts.firstWater = date; break; }
        const gap = D.diffDays(prevWater, date);
        if (gap <= 0) break;
        const interval = tw?.gaps.get(date) || intervalFor(plant, species, prevWater);
        const tooEarly = Math.max(1, Math.round(interval * 0.6));
        let ok = false;
        const saidDry = e.moisture === 'richtig' || e.moisture === 'trocken';
        if (saidDry && gap < interval - 1) {
          // Du hast nachgefühlt und die Erde war trocken: dann lag die Vorhersage daneben, nicht du
          gain(date, 10, 'Gegossen, als die Erde trocken war');
          fx.onTime.push(date);
          ok = true;
        } else if (gap < tooEarly && interval >= 3 && !cuttingInWater) {
          lose(date, 5, 'Viel zu früh gegossen');
        } else if (gap < interval - 1) {
          add(date, 0, 'Etwas zu früh gegossen, keine EP');
        } else if (gap <= interval + 1) {
          gain(date, 10, 'Pünktlich gegossen');
          fx.onTime.push(date);
          ok = true;
        } else if (gap <= interval + 3) {
          gain(date, 3, 'Etwas spät gegossen');
          facts.late.push(D.addDays(prevWater, interval + 2));
        } else {
          lose(date, 10, `${gap - interval} Tage zu spät gegossen`);
          facts.late.push(D.addDays(prevWater, interval + 2));
        }
        if (gap > interval + 1) facts.overdueSpans.push([D.addDays(prevWater, interval + 2), D.addDays(date, -1)]);
        fx.waterOutcomes.push({ date, ok });
        prevWater = date;
        break;
      }
      case 'check':
        fx.checks.push(date);
        if (!lastCheckXp || D.diffDays(lastCheckXp, date) >= 7) { gain(date, 15, 'Gesundheitscheck'); lastCheckXp = date; }
        if (isDue('check', { last: lastCheckEv, start, date })) { gain(date, TASK_RULES.check.xp, 'Aufgabe erledigt: Gesundheitscheck'); fx.tasksDone.push(date); }
        lastCheckEv = date;
        break;
      case 'fertilize': {
        const prevFert = lastFertEv;
        lastFertEv = date;
        if (lastRepot && D.diffDays(lastRepot, date) < 42) { lose(date, 10, 'Zu früh nach dem Umtopfen gedüngt'); break; }
        if (fertMonths.length && !fertMonths.includes(monthOf(date))) { lose(date, 10, 'Gedüngt in der Ruhezeit'); break; }
        if (lastFertXp && D.diffDays(lastFertXp, date) < 14) { add(date, 0, 'Kurz hintereinander gedüngt, keine EP'); break; }
        gain(date, fertMonths.length ? 15 : 10, 'Gedüngt');
        lastFertXp = date;
        if (fertMonths.length) fx.seasonFert.push(date);
        if (fertMonths.length && !cutting && isDue('fertilize', { last: prevFert, start, date })) { gain(date, TASK_RULES.fertilize.xp, 'Aufgabe erledigt: Düngen'); fx.tasksDone.push(date); }
        break;
      }
      case 'repot':
        if (lastRepot && D.diffDays(lastRepot, date) < 60) add(date, 0, 'Erneut umgetopft, keine EP');
        else gain(date, 20, 'Umgetopft');
        lastRepot = date;
        if (!stressUntil || D.addDays(date, 28) > stressUntil) { stressUntil = D.addDays(date, 28); stressWhy = 'nach Umtopfen oder Umzug'; }
        fx.repots.push(date);
        break;
      case 'pest':
        gain(date, 10, 'Schädlinge behandelt');
        break;
      case 'propagate':
        gain(date, 15, 'Ableger genommen');
        break;
      case 'stage':
        if (e.stage === 'bewurzelt') { gain(date, 40, 'Ableger hat Wurzeln'); fx.rooted.push(date); }
        if (e.stage === 'fertig') {
          gain(date, 20, 'Ableger eingetopft');
          // Frisch eingetopft: wie nach dem Umtopfen erst einmal nicht düngen
          lastRepot = date;
          if (!stressUntil || D.addDays(date, 28) > stressUntil) { stressUntil = D.addDays(date, 28); stressWhy = 'nach dem Eintopfen'; }
        }
        break;
      case 'move':
        if (!stressUntil || D.addDays(date, 28) > stressUntil) { stressUntil = D.addDays(date, 28); stressWhy = 'nach Umtopfen oder Umzug'; }
        break;
      case 'photo':
        if (!lastPhotoXp || D.diffDays(lastPhotoXp, date) >= 7) { gain(date, 5, 'Fortschrittsfoto'); lastPhotoXp = date; }
        if (isDue('photo', { last: lastPhotoEv, start, date })) { gain(date, TASK_RULES.photo.xp, 'Aufgabe erledigt: Fortschrittsfoto'); fx.tasksDone.push(date); }
        lastPhotoEv = date;
        break;
      case 'clean':
        if (lastClean && D.diffDays(lastClean, date) < 14) add(date, 0, 'Kurz hintereinander abgestaubt, keine EP');
        else gain(date, 5, 'Blätter abgestaubt');
        if (!cutting && isDue('clean', { last: lastClean, start, date })) { gain(date, TASK_RULES.clean.xp, 'Aufgabe erledigt: Abstauben'); fx.tasksDone.push(date); }
        lastClean = date;
        break;
      case 'bloom':
        fx.blooms.push(date);
        if (!lastBloomXp || D.diffDays(lastBloomXp, date) >= 60) { gain(date, 25, 'Blüte entdeckt'); lastBloomXp = date; }
        break;
      default:
        break;
    }
  }
  muted = false;

  // Gießen gerade überfällig
  let overdueDays = 0;
  if (prevWater && !archived) {
    const interval = tw?.lastWater ? tw.expectedGap : intervalFor(plant, species, prevWater);
    const since = D.diffDays(prevWater, today);
    if (since > interval + 1) {
      facts.late.push(D.addDays(prevWater, interval + 2));
      facts.overdueSpans.push([D.addDays(prevWater, interval + 2), today]);
    }
    if (since > interval + 3) {
      overdueDays = since - interval;
      lose(today, 10, `Gießen seit ${overdueDays} Tagen überfällig`);
    }
  }

  const xp = Math.max(0, total);
  return {
    plant,
    raw: total,
    xp,
    lv: plantLevel(xp),
    status,
    debuff,
    mult: mult(),
    overdueDays,
    log,
    facts,
    sinceDays: D.diffDays(start, today),
    last: { clean: lastClean, photo: lastPhotoEv, check: lastCheckEv, fertilize: lastFertEv, repot: lastRepot },
  };
}

// ---------- Abzeichen

export const BADGES = [
  { id: 'erste-wurzeln', name: 'Erste Wurzeln', how: 'Erste Pflanze angelegt', icon: 'leaf', tone: 'moss' },
  { id: 'sammler', name: 'Sammler', how: '5 verschiedene Arten', icon: 'grid', tone: 'ochre' },
  { id: 'kenner', name: 'Kenner', how: '10 verschiedene Arten', icon: 'grid', tone: 'ochre' },
  { id: 'botaniker', name: 'Botaniker', how: '20 verschiedene Arten', icon: 'grid', tone: 'ochre' },
  { id: 'puenktlich', name: 'Pünktlich', how: '30 Tage lang kein Gießen verpasst', icon: 'drop', tone: 'water' },
  { id: 'routine', name: 'Gießroutine', how: '50-mal pünktlich gegossen', icon: 'dropFilled', tone: 'water' },
  { id: 'rettung', name: 'Erste Rettung', how: 'Eine kranke Pflanze wieder gesund gepflegt', icon: 'pulse', tone: 'alarm' },
  { id: 'detektiv', name: 'Detektiv', how: '10 Gesundheitschecks gemacht', icon: 'scan', tone: 'alarm' },
  { id: 'vermehrer', name: 'Vermehrer', how: 'Erster Ableger hat Wurzeln', icon: 'scissors', tone: 'moss' },
  { id: 'aussaat', name: 'Aus dem Samen', how: 'Erster Samen ist gekeimt', icon: 'sprout', tone: 'moss' },
  { id: 'umtopfprofi', name: 'Umtopf-Profi', how: 'Umgetopft, 4 Wochen später nicht kritisch', icon: 'pot', tone: 'moss' },
  { id: 'saisonprofi', name: 'Saisonprofi', how: '5-mal in der Düngesaison gedüngt', icon: 'bottle', tone: 'moss' },
  { id: 'winterfest', name: 'Winterfest', how: 'Durch einen ganzen Winter ohne kritische Pflanze', icon: 'snow', tone: 'water' },
  { id: 'jahr', name: 'Ein Jahr zusammen', how: 'Eine Pflanze ist ein Jahr bei dir', icon: 'calendar', tone: 'ochre' },
  { id: 'topform', name: 'Topform', how: 'Eine Pflanze erreicht Stufe 5', icon: 'spark', tone: 'ochre' },
  // Versteckt: erscheinen erst, wenn man sie hat
  { id: 'bluetezeit', name: 'Blütezeit', how: 'Eine deiner Pflanzen hat geblüht', icon: 'flower', tone: 'alarm', hidden: true },
  { id: 'grosseltern', name: 'Stammbaum', how: 'Ein Ableger von einem Ableger', icon: 'scissors', tone: 'ochre', hidden: true },
  { id: 'comeback', name: 'Comeback', how: 'Eine kritische Pflanze wieder gesund gepflegt', icon: 'pulse', tone: 'alarm', hidden: true },
  { id: 'nachteule', name: 'Nachteule', how: 'Pflege zwischen Mitternacht und 4 Uhr eingetragen', icon: 'moon', tone: 'water', hidden: true },
  { id: 'urwald', name: 'Urwald', how: '10 Pflanzen in einem Raum', icon: 'leaf', tone: 'moss', hidden: true },
  { id: 'perfektionist', name: 'Perfektionist', how: '20-mal hintereinander pünktlich gegossen', icon: 'check', tone: 'water', hidden: true },
  { id: 'dauerlaeufer', name: 'Dauerläufer', how: '12 Wochen Serie am Stück', icon: 'flame', tone: 'ochre', hidden: true },
  { id: 'legende', name: 'Legende', how: 'Eine Pflanze erreicht Stufe 10', icon: 'spark', tone: 'ochre', hidden: true },
  { id: 'saatprofi', name: 'Saatprofi', how: '5 Aussaaten gekeimt', icon: 'sprout', tone: 'ochre', hidden: true },
];

// ---------- Serie: Wochen am Stück, in denen keine Pflanze überfällig war

function mondayOf(iso) {
  const off = (D.parseISO(iso).getDay() + 6) % 7;
  return D.addDays(iso, -off);
}

export function computeStreak(perPlant, today) {
  const firsts = perPlant.map((r) => r.facts.firstWater).filter(Boolean).sort();
  const empty = { current: 0, run: 0, best: 0, weekOk: true, log: [], reach: {}, started: false };
  if (!firsts.length) return empty;
  const spans = perPlant.flatMap((r) => r.facts.overdueSpans);
  const lateNow = perPlant.filter((r) => r.overdueDays > 0 || r.facts.overdueSpans.some(([, b]) => b === today)).map((r) => r.plant.name);
  const log = [];
  const reach = {};
  let run = 0;
  let best = 0;
  let weekOk = true;
  for (let w = mondayOf(firsts[0]); w <= today; w = D.addDays(w, 7)) {
    const end = D.addDays(w, 6);
    const clean = !spans.some(([a, b]) => a <= end && b >= w);
    if (end < today) {
      if (clean) {
        run += 1;
        log.push({ date: end, xp: 10, text: `Serie: ${run}. Woche ohne Verspätung`, plantId: null, streak: true });
        if (run % 4 === 0) log.push({ date: end, xp: 25, text: `Serien-Bonus: ${run} Wochen am Stück`, plantId: null, streak: true });
        if (!reach[run]) reach[run] = end;
        best = Math.max(best, run);
      } else {
        if (run > 0) log.push({ date: end, xp: 0, text: `Serie nach ${run} ${run === 1 ? 'Woche' : 'Wochen'} gerissen`, plantId: null, streak: true });
        run = 0;
      }
    } else {
      weekOk = clean;
    }
  }
  return { current: weekOk ? run : 0, run, best, weekOk, log, reach, started: true, lateNow };
}

function nth(dates, n) {
  const s = [...dates].sort();
  return s.length >= n ? s[n - 1] : null;
}

// EP aus Aussaaten (gesät, gekeimt, als Pflanze übernommen)
function sowFacts(sowings) {
  const log = [];
  for (const sw of sowings || []) {
    if (sw.sownAt) log.push({ date: sw.sownAt, xp: 10, text: `Gesät: ${sw.name}`, plantId: null });
    if (sw.germinatedAt) log.push({ date: sw.germinatedAt, xp: 40, text: `Gekeimt: ${sw.name}`, plantId: null });
    if (sw.pottedAt && sw.status === 'done') log.push({ date: sw.pottedAt, xp: 20, text: `Aus Samen gezogen: ${sw.name}`, plantId: null });
  }
  return { log, germ: (sowings || []).map((x) => x.germinatedAt).filter(Boolean).sort() };
}

function earnBadges(perPlant, today, streak, sowGerm = []) {
  const all = (k) => perPlant.flatMap((r) => r.facts[k]);
  const earned = {};
  earned.aussaat = nth(sowGerm, 1);
  earned.saatprofi = nth(sowGerm, 5);

  // Sammlung: Datum, an dem die n-te Art dazukam
  const firstBySpecies = new Map();
  for (const r of perPlant) {
    const sid = r.plant.speciesId;
    if (!sid) continue;
    firstBySpecies.set(sid, minIso(firstBySpecies.get(sid), r.facts.start));
  }
  const speciesDates = [...firstBySpecies.values()];
  earned['erste-wurzeln'] = nth(perPlant.map((r) => r.facts.start), 1);
  earned.sammler = nth(speciesDates, 5);
  earned.kenner = nth(speciesDates, 10);
  earned.botaniker = nth(speciesDates, 20);

  // Pünktlich: 30 Tage am Stück ohne Verspätung, gemessen ab dem ersten Gießen
  const waterStart = perPlant.map((r) => r.log.find((l) => l.text === 'Erstes Gießen eingetragen')?.date).filter(Boolean).sort()[0];
  if (waterStart) {
    const marks = [waterStart, ...all('late').filter((d) => d >= waterStart && d <= today).sort(), today];
    for (let i = 0; i < marks.length - 1; i += 1) {
      if (D.diffDays(marks[i], marks[i + 1]) >= 30) { earned.puenktlich = D.addDays(marks[i], 30); break; }
    }
  }
  earned.routine = nth(all('onTime'), 50);
  earned.rettung = nth(all('recoveries'), 1);
  earned.detektiv = nth(all('checks'), 10);
  earned.vermehrer = nth(all('rooted'), 1);
  earned.saisonprofi = nth(all('seasonFert'), 5);

  const repotOk = [];
  for (const r of perPlant) {
    for (const d of r.facts.repots) {
      const end = D.addDays(d, 28);
      if (end > today) continue;
      if (!r.facts.healthObs.some((h) => h.date >= d && h.date <= end && h.status === 'kritisch')) repotOk.push(end);
    }
  }
  earned.umtopfprofi = nth(repotOk, 1);

  // Winterfest: Oktober bis März, mindestens eine Pflanze war den ganzen Winter da, keine war kritisch
  const year = Number(today.slice(0, 4));
  for (let y = year - 5; y <= year; y += 1) {
    const end = `${y}-04-01`;
    if (end > today) continue;
    const from = `${y - 1}-10-01`;
    const there = perPlant.filter((r) => r.facts.start <= from);
    if (!there.length) continue;
    const bad = there.some((r) => r.facts.healthObs.some((h) => h.date >= from && h.date < end && h.status === 'kritisch'));
    if (!bad) { earned.winterfest = end; break; }
  }

  earned.jahr = nth(perPlant.map((r) => D.addDays(r.facts.start, 365)).filter((d) => d <= today), 1);
  earned.topform = nth(perPlant.flatMap((r) => r.facts.levelUps.filter((u) => u.level >= 5).map((u) => u.date)), 1);

  // Versteckte
  earned.bluetezeit = nth(all('blooms'), 1);
  const byId = new Map(perPlant.map((r) => [r.plant.id, r.plant]));
  earned.grosseltern = nth(perPlant.filter((r) => {
    const parent = r.plant.parentId && byId.get(r.plant.parentId);
    return parent && parent.parentId;
  }).map((r) => r.facts.start), 1);
  earned.comeback = nth(all('comebacks'), 1);
  earned.nachteule = nth(all('nightDates'), 1);
  const rooms = new Map();
  for (const r of [...perPlant].sort((a, b) => (a.facts.start < b.facts.start ? -1 : 1))) {
    const key = (r.plant.location || '').trim().toLowerCase();
    if (!key) continue;
    rooms.set(key, [...(rooms.get(key) || []), r.facts.start]);
  }
  earned.urwald = [...rooms.values()].map((ds) => nth(ds, 10)).filter(Boolean).sort()[0] || null;
  const outcomes = all('waterOutcomes').sort((a, b) => (a.date < b.date ? -1 : 1));
  let row = 0;
  for (const o of outcomes) {
    row = o.ok ? row + 1 : 0;
    if (row >= 20) { earned.perfektionist = o.date; break; }
  }
  earned.dauerlaeufer = streak.reach[12] || null;
  earned.legende = nth(perPlant.flatMap((r) => r.facts.levelUps.filter((u) => u.level >= 10).map((u) => u.date)), 1);
  return earned;
}

// ---------- Gesamtfortschritt

// Ergebnis wiederverwenden, solange Daten, Datum, Wetter und Vorhersage-Schalter gleich bleiben
let progressMemo = { key: null, value: null };

export function computeProgress(data, today) {
  const key = data.stamp ? `${data.stamp}|${today}|${Weather.version}|${Twin.enabled()}` : null;
  if (key && progressMemo.key === key) return progressMemo.value;
  const value = computeProgressFresh(data, today);
  if (key) progressMemo = { key, value };
  return value;
}

function computeProgressFresh(data, today) {
  const perPlant = (data.allPlants || data.plants).map((p) => plantProgress(p, data.speciesById.get(p.speciesId), data.eventsByPlant.get(p.id) || [], today));
  const streak = computeStreak(perPlant, today);
  const sow = sowFacts(data.sowings);
  const earnedDates = earnBadges(perPlant, today, streak, sow.germ);
  const badges = BADGES.map((b) => ({ ...b, date: earnedDates[b.id] || null }));
  const earned = badges.filter((b) => b.date);

  const log = [...perPlant.flatMap((r) => r.log), ...streak.log, ...sow.log];
  const firstBySpecies = new Map();
  for (const r of perPlant) {
    const sid = r.plant.speciesId;
    if (!sid) continue;
    const prev = firstBySpecies.get(sid);
    if (!prev || r.facts.start < prev) firstBySpecies.set(sid, r.facts.start);
  }
  for (const [sid, date] of firstBySpecies) {
    log.push({ date, xp: 20, text: `Neue Art: ${data.speciesById.get(sid)?.name || 'Unbekannt'}`, plantId: null });
  }
  for (const b of earned) log.push({ date: b.date, xp: 50, text: `Abzeichen: ${b.name}`, plantId: null, badge: true });
  log.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));

  const raw = perPlant.reduce((s, r) => s + r.raw, 0) + firstBySpecies.size * 20 + earned.length * 50 + streak.log.reduce((s, l) => s + l.xp, 0) + sow.log.reduce((s, l) => s + l.xp, 0);
  const xp = Math.max(0, raw);
  const lv = gardenerLevel(xp);
  const badgeSet = new Set(earned.map((b) => b.id));
  const unlock = { level: lv.level, badges: badgeSet, bestStreak: streak.best };
  const speciesMasters = [...new Map(perPlant.filter((r) => r.lv.level >= 5 && data.speciesById.get(r.plant.speciesId))
    .map((r) => { const sp = data.speciesById.get(r.plant.speciesId); return [sp.id, { id: sp.id, name: sp.name }]; })).values()];
  const titles = G.titleOptions({
    levels: GARDENER_LEVELS.map(([, name], i) => [i + 1, name]),
    level: lv.level,
    badges: badgeSet,
    badgeNames: Object.fromEntries(BADGES.map((b) => [b.id, b.name])),
    speciesMasters,
  });
  const frames = G.FRAMES.filter((f) => !f.secret || f.need(unlock)).map((f) => ({ ...f, ok: f.need(unlock) }));
  return {
    xp,
    lv,
    streak,
    titles,
    frames,
    perPlant,
    byPlant: new Map(perPlant.map((r) => [r.plant.id, r])),
    badges,
    earnedCount: earned.length,
    speciesCount: firstBySpecies.size,
    log,
  };
}

// ---------- Profil

export async function getProfile() {
  return (await db.get('meta', 'profile')) || { id: 'profile', name: '', photoId: null, title: '', frame: 'schlicht' };
}

export function activeTitle(profile, pr) {
  const t = profile.title && pr.titles.find((x) => x.id === profile.title && x.ok);
  return t ? t.name : pr.lv.name;
}
export function activeFrame(profile, pr) {
  const f = profile.frame && pr.frames.find((x) => x.id === profile.frame && x.ok);
  return f ? f.id : 'schlicht';
}

async function avatarHtml(profile, urls, size = '', frame = 'schlicht') {
  const url = profile.photoId ? await photoUrl(profile.photoId, 'thumb', urls) : null;
  const inner = url
    ? `<span class="avatar"><img src="${url}" alt=""></span>`
    : `<span class="avatar is-empty">${profile.name ? esc(initials(profile.name)) : icon.leaf}</span>`;
  return G.framed(inner, frame, size);
}

const xpBar = (pct, cls = '') => `<span class="xp-bar ${cls}"><span style="width:${Math.round(Math.min(1, Math.max(0, pct)) * 100)}%"></span></span>`;

// Figur einer Pflanze aus ihrem Fortschritt
export function figureFor(r, species, label = '') {
  return G.plantFigure({
    level: r ? r.lv.level : 1,
    mood: r?.status && r.status !== 'gut' ? r.status : 'gut',
    seed: r?.plant.id || 'x',
    kind: G.leafKind(species),
    label,
  });
}

// Leiste oben auf der Startseite
// Kleines Profilbild oben rechts auf der Startseite, mit Stufe nur wenn Punkte an sind
export async function meButton(urls, pr) {
  const profile = await getProfile();
  const on = gameOn();
  const name = profile.name || 'Dein Profil';
  return `<a class="me-btn" href="#/profile" aria-label="${esc(on ? `${name}, Stufe ${pr.lv.level}` : name)}">
    ${await avatarHtml(profile, urls, 'is-small', on ? activeFrame(profile, pr) : 'schlicht')}
    ${on ? `<span class="me-btn-lv" aria-hidden="true">${pr.lv.level}</span>` : ''}
  </a>`;
}

export async function profileBar(data, today, urls, pr = null) {
  const profile = await getProfile();
  const p = pr || computeProgress(data, today);
  const lv = p.lv;
  const st = p.streak;
  return `<a class="me-bar" href="#/profile" aria-label="Dein Profil: Stufe ${lv.level}, ${esc(activeTitle(profile, p))}">
    ${await avatarHtml(profile, urls, '', activeFrame(profile, p))}
    <span class="me-text">
      <span class="me-name">${esc(profile.name || 'Dein Profil')}</span>
      <span class="me-level"><b>Stufe ${lv.level}</b> ${esc(activeTitle(profile, p))}</span>
    </span>
    <span class="me-xp">${xpBar(lv.pct)}<span class="me-xp-v">${st.current > 0 ? `<span class="me-streak" aria-label="Serie ${st.current} Wochen">${icon.flame}${st.current}</span>` : ''}${lv.xp} EP</span></span>
    ${icon.chevron}
  </a>`;
}

export function debuffText(r) {
  if (!r || !r.debuff || r.mult >= 1) return '';
  return r.status === 'kritisch' ? 'Kritisch: nur ein Viertel der EP, bis sie wieder gesund ist' : 'Angeschlagen: nur halbe EP, bis sie wieder gesund ist';
}

function sinceText(days, archived = false) {
  if (archived) {
    // Im Archiv: wie lange die Pflanze da war
    if (days < 14) return `war ${days} ${days === 1 ? 'Tag' : 'Tage'} bei dir`;
    if (days < 60) return `war ${Math.floor(days / 7)} Wochen bei dir`;
    if (days < 365) return `war ${Math.floor(days / 30)} ${Math.floor(days / 30) === 1 ? 'Monat' : 'Monate'} bei dir`;
    const y = Math.floor(days / 365);
    return `war ${y} ${y === 1 ? 'Jahr' : 'Jahre'} bei dir`;
  }
  if (days < 1) return 'seit heute bei dir';
  if (days < 14) return `seit ${days} ${days === 1 ? 'Tag' : 'Tagen'} bei dir`;
  if (days < 60) return `seit ${Math.floor(days / 7)} Wochen bei dir`;
  if (days < 365) return `seit ${Math.floor(days / 30)} Monaten bei dir`;
  const y = Math.floor(days / 365);
  return `seit ${y} ${y === 1 ? 'Jahr' : 'Jahren'} bei dir`;
}

const xpSign = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : '±0');
const isNoise = (l) => l.text === 'Eine Woche bei dir' || (l.streak && l.xp === 10);

function logList(entries, { withPlant = true } = {}) {
  return `<ul class="xp-log">${entries.map((l) => `<li class="${l.xp > 0 ? 'is-plus' : l.xp < 0 ? 'is-minus' : 'is-zero'}">
    <span class="xl-v">${xpSign(l.xp)}</span>
    <span class="xl-t">${esc(l.text)}${withPlant && l.plantName ? `<small>${esc(l.plantName)}</small>` : ''}${l.debuff ? '<small class="xl-debuff">Krank, weniger EP</small>' : ''}</span>
    <span class="xl-d">${esc(D.formatDayMonth(l.date))}</span>
  </li>`).join('')}</ul>`;
}

// Level-Karte auf der Pflanzenseite, mit mitwachsender Figur
export function plantLevelCard(r, species) {
  if (!r) return '';
  const dtext = debuffText(r);
  const recent = r.log.filter((l) => !isNoise(l)).slice(-5).reverse();
  const NEXT = { 4: 'zweiter Trieb', 6: 'erste Blüte', 7: 'dritter Trieb', 9: 'mehr Blüten', 10: 'Glanz' };
  const nextFig = `<span class="plv-next">Stufe ${r.lv.level + 1} bringt: ${NEXT[r.lv.level + 1] || 'mehr Blätter'}</span>`;
  return `<details class="plv ${r.debuff ? 'is-sick' : ''}">
    <summary>
      <span class="plv-fig">${figureFor(r, species, `Figur von ${r.plant.name}`)}<span class="plv-num">${r.lv.level}</span></span>
      <span class="plv-text"><b>Stufe ${r.lv.level}</b><span>${esc(sinceText(r.sinceDays, !!r.plant.archived))}</span></span>
      <span class="plv-xp">${xpBar(r.lv.pct)}<span>${r.lv.xp} / ${r.lv.to} EP</span></span>
    </summary>
    ${dtext ? `<p class="plv-debuff">${icon.alert}<span>${esc(dtext)}</span></p>` : ''}
    <div class="plv-big">${figureFor(r, species)}${nextFig}</div>
    ${recent.length ? logList(recent, { withPlant: false }) : '<p class="muted small">Noch keine EP.</p>'}
  </details>`;
}

function medal(b) {
  const ic = icon[b.icon] || icon.spark;
  return `<span class="medal tone-${b.tone} ${b.date ? 'is-earned' : 'is-locked'}">${ic}${b.date ? '' : `<span class="medal-lock">${icon.lock}</span>`}</span>`;
}

function streakCard(st) {
  if (!st.started) return '';
  const msg = !st.weekOk
    ? `Diese Woche ist ${st.lateNow?.length ? esc(st.lateNow.slice(0, 2).join(' und ')) : 'eine Pflanze'} überfällig. Ab nächster Woche beginnt eine neue Serie.`
    : st.current === 0 ? 'Bleib diese Woche pünktlich, dann startet deine Serie am Sonntag.'
      : `Noch ${4 - (st.current % 4)} ${4 - (st.current % 4) === 1 ? 'Woche' : 'Wochen'} bis zum nächsten Serien-Bonus.`;
  return `<section class="streak-card ${st.weekOk ? '' : 'is-broken'}">
    <span class="streak-flame">${icon.flame}</span>
    <span class="streak-text">
      <b>${st.current} ${st.current === 1 ? 'Woche' : 'Wochen'} Serie</b>
      <span>${msg}</span>
    </span>
    <span class="streak-best"><b>${st.best}</b><span>Rekord</span></span>
  </section>`;
}

let profileTab = 'overview';

export async function viewProfile(urls, params = null) {
  const data = await loadAll();
  const today = D.todayISO();
  const profile = await getProfile();
  const pr = computeProgress(data, today);
  const lv = pr.lv;
  const game = gameOn();

  // Sammlung: ein Steckbrief pro Art, darin die eigenen Pflanzen mit Figur und Level
  const groups = new Map();
  for (const r of pr.perPlant) {
    const sid = r.plant.speciesId || '';
    if (!groups.has(sid)) groups.set(sid, []);
    groups.get(sid).push(r);
  }
  const groupList = [...groups.entries()]
    .map(([sid, rs]) => ({ sp: data.speciesById.get(sid), rs: rs.sort((a, b) => b.xp - a.xp) }))
    .sort((a, b) => b.rs[0].xp - a.rs[0].xp);
  const unusedCount = data.species.filter((sp) => !groups.has(sp.id)).length;
  const cards = await Promise.all(groupList.map(async ({ sp, rs }) => {
    const cover = rs.map((r) => coverPhotoId(r.plant, data.eventsByPlant.get(r.plant.id))).find(Boolean);
    const img = await photoUrl(cover, 'thumb', urls);
    const sh = sp?.short || {};
    const facts = sp ? [
      [icon.drop, num(sp.waterSummer) === num(sp.waterWinter) ? `Alle ${sp.waterSummer} Tage` : `Alle ${sp.waterSummer} / ${sp.waterWinter} Tage`],
      [icon.sun, sh.light || shortText(sp.light)],
      [icon.alert, sh.toxicity || shortText(sp.toxicity)],
    ].filter(([, t]) => t) : [];
    return `<article class="sp-card">
      <a class="sp-main" href="${sp ? `#/species/${esc(sp.id)}/edit?back=${encodeURIComponent('/profile')}` : '#/profile'}">
        <span class="sp-img">${img ? `<img src="${img}" alt="">` : icon.leaf}</span>
        <span class="sp-text"><span class="sp-name">${esc(sp?.name || 'Ohne Art')}</span>${sp?.scientificName ? `<span class="sci">${esc(sp.scientificName)}</span>` : ''}</span>
        <span class="row-chevron">${icon.chevron}</span>
      </a>
      ${facts.length ? `<div class="sp-facts">${facts.map(([ic, t]) => `<span>${ic}${esc(t)}</span>`).join('')}</div>` : ''}
      <ul class="sp-plants">${rs.map((r) => `<li><a href="#/plant/${esc(r.plant.id)}">
        <span class="spp-fig ${r.debuff ? 'is-sick' : ''}">${figureFor(r, sp)}<span class="plv-num">${r.lv.level}</span></span>
        <span class="spp-text"><span class="spp-name">${esc(r.plant.name)}${r.plant.archived ? ' <small class="spp-arch">im Archiv</small>' : ''}</span>${xpBar(r.lv.pct, 'small')}
          ${r.debuff && game ? `<span class="col-debuff">${icon.alert}${r.status === 'kritisch' ? 'Kritisch, ein Viertel EP' : 'Angeschlagen, halbe EP'}</span>` : ''}</span>
        <span class="spp-xp">${r.lv.xp} EP</span>
      </a></li>`).join('')}</ul>
    </article>`;
  }));

  const visible = pr.badges.filter((b) => !b.hidden);
  const hidden = pr.badges.filter((b) => b.hidden);
  const hiddenEarned = hidden.filter((b) => b.date);
  const visibleSorted = [...visible].sort((a, b) => (!!b.date - !!a.date) || (a.date && b.date ? (a.date < b.date ? -1 : 1) : 0));
  const nextName = lv.nextName && lv.nextName !== lv.name ? lv.nextName : `Stufe ${lv.level + 1}`;
  const badgeLi = (b) => `<li class="${b.date ? 'is-earned' : 'is-locked'} ${b.hidden ? 'is-rare' : ''}">
    ${medal(b)}
    <span class="b-name">${esc(b.name)}</span>
    <span class="b-sub">${b.date ? esc(D.formatFull(b.date)) : esc(b.how)}</span>
    ${b.hidden ? '<span class="b-rare">Selten</span>' : ''}
  </li>`;
  const secretLi = '<li class="is-locked is-secret"><span class="medal is-locked tone-ochre"><span class="medal-q">?</span></span><span class="b-name">Verstecktes Abzeichen</span><span class="b-sub">Wird sichtbar, wenn du es hast</span></li>';

  // Punkte aus: nur die Sammlung, ohne Stufe, Abzeichen und Punkte
  const PTABS = game ? [['overview', 'Übersicht'], ['collection', 'Sammlung'], ['badges', 'Abzeichen'], ['xp', 'Punkte']] : [['collection', 'Sammlung']];
  const wanted = params?.get('tab');
  if (wanted && PTABS.some(([k]) => k === wanted)) profileTab = wanted;
  if (!PTABS.some(([k]) => k === profileTab)) profileTab = PTABS[0][0];
  const panel = (k, inner) => `<section class="ppanel pf-panel" data-panel="${k}" ${profileTab === k ? '' : 'hidden'}>${inner}</section>`;
  const nextBadges = visible.filter((b) => !b.date).slice(0, 2);
  const weekXp = pr.log.filter((l) => D.diffDays(l.date, today) < 7).reduce((sum, l) => sum + l.xp, 0);

  // Seit 2.16.0 kein eigener Reiter mehr: man kommt über das Profilbild auf „Pflanzen“ hierher
  // Deine Pflanzen gleich unter dem Namen (2.19.0): runde Bilder, mit Punkten der Ring als Weg zur nächsten Stufe
  const mine = pr.perPlant.filter((r) => !r.plant.archived).sort((a, b) => b.xp - a.xp || a.plant.name.localeCompare(b.plant.name, 'de'));
  const SHOW = 8;
  const plantRings = await Promise.all(mine.map(async (r, i) => {
    const sp = data.speciesById.get(r.plant.speciesId);
    const img = await photoUrl(coverPhotoId(r.plant, data.eventsByPlant.get(r.plant.id) || []), 'thumb', urls);
    const label = game ? `${r.plant.name}, Stufe ${r.lv.level}` : r.plant.name;
    return `<li class="ring-item is-ok" ${i >= SHOW ? 'hidden' : ''}>
      <a class="ring-link" href="#/plant/${esc(r.plant.id)}" aria-label="${esc(label)}">
        <span class="ring">${ringSvg(game ? r.lv.pct : 0)}${img ? `<img src="${img}" alt="">` : `<span class="ring-fig">${figureFor(r, sp)}</span>`}${game ? `<span class="ring-lv" aria-hidden="true">${r.lv.level}</span>` : ''}</span>
        <span class="ring-name">${esc(r.plant.name)}</span>
      </a>
    </li>`;
  }));
  const plantsHtml = mine.length ? `<section class="pf-plants">
      <h2 class="sub-title">Deine Pflanzen <span class="count">${mine.length}</span></h2>
      <ul class="rings">${plantRings.join('')}</ul>
      ${mine.length > SHOW ? `<button type="button" class="pf-more" id="pf-more">Alle ${mine.length} zeigen</button>` : ''}
    </section>` : '';

  // Neues Aussehen (2.18.0): Profilbild groß in der Mitte, Name darunter, ohne Kasten
  const actions = `<button type="button" class="round-btn" id="profile-edit" aria-label="Profil bearbeiten">${icon.edit}</button>
        <a class="round-btn" href="#/settings" aria-label="Einstellungen">${icon.gear}</a>`;
  const html = `${topBar({ backTo: '/', backLabel: 'Pflanzen', action: actions })}
    <section class="me-card pf-head">
      <button type="button" class="me-photo" id="profile-photo" aria-label="Profilbild und Rahmen ändern">${await avatarHtml(profile, urls, 'is-big', activeFrame(profile, pr))}</button>
      <h1 class="me-big-name">${esc(profile.name || 'Dein Profil')}</h1>
      ${game ? `<p class="me-big-level"><span class="lv-pill">Stufe ${lv.level}</span><span>${esc(activeTitle(profile, pr))}</span></p>` : `<p class="me-big-level"><span>${data.plants.length} ${data.plants.length === 1 ? 'Pflanze' : 'Pflanzen'}, ${pr.speciesCount} ${pr.speciesCount === 1 ? 'Art' : 'Arten'}</span></p>`}
      ${game ? `<div class="me-xp-line">${xpBar(lv.pct)}<p class="me-big-xp"><b>${lv.xp} EP</b><span>noch ${Math.max(0, lv.to - lv.xp)} bis ${esc(nextName)}</span></p></div>` : ''}
    </section>
    ${plantsHtml}
    ${PTABS.length > 1 ? `<div class="ptabs pf-tabs" role="tablist">${PTABS.map(([k, l]) => `<button type="button" role="tab" class="ptab" data-ptab="${k}" aria-selected="${profileTab === k}">${l}</button>`).join('')}</div>` : ''}`
    + panel('overview', `
      ${streakCard(pr.streak)}
      <div class="kpis">
        <button type="button" class="kpi" data-goto="collection"><span class="kpi-v">${data.plants.length}</span><span class="kpi-k">${data.plants.length === 1 ? 'Pflanze' : 'Pflanzen'}</span></button>
        <button type="button" class="kpi" data-goto="collection"><span class="kpi-v">${pr.speciesCount}</span><span class="kpi-k">${pr.speciesCount === 1 ? 'Art' : 'Arten'}</span></button>
        <button type="button" class="kpi" data-goto="badges"><span class="kpi-v">${pr.earnedCount}<small>/${pr.badges.length}</small></span><span class="kpi-k">Abzeichen</span></button>
      </div>
      <h2 class="sub-title">Nächste Ziele</h2>
      <ul class="goals">
        <li><span class="g-ic">${icon.spark}</span><span>Noch <b>${Math.max(0, lv.to - lv.xp)} EP</b> bis ${esc(nextName)}</span></li>
        ${nextBadges.map((b) => `<li><span class="g-ic">${icon[b.icon] || icon.spark}</span><span><b>${esc(b.name)}</b>: ${esc(b.how)}</span></li>`).join('')}
      </ul>`)
    + panel('collection', `
      ${await albumTeaserHtml(data, pr, urls)}
      <div class="sec-head pf-sec"><h2 class="sub-title">Steckbriefe</h2><a class="text-link" href="#/species">Alle Arten${unusedCount ? ` (${unusedCount} ohne Pflanze)` : ''}</a></div>
      ${cards.length ? `<div class="sp-list">${cards.join('')}</div>` : `<p class="muted">Noch keine Pflanzen.${game ? ' Jede Pflanze sammelt eigene EP und steigt mit guter Pflege auf.' : ''}</p>`}`)
    + panel('badges', `
      <h2 class="sub-title">Abzeichen <span class="count">${visible.filter((b) => b.date).length} von ${visible.length}</span></h2>
      <ul class="badges">${visibleSorted.map(badgeLi).join('')}</ul>
      <h2 class="sub-title">Seltene Abzeichen <span class="count">${hiddenEarned.length} von ${hidden.length} gefunden</span></h2>
      <ul class="badges">${hiddenEarned.map(badgeLi).join('')}${Array.from({ length: hidden.length - hiddenEarned.length }, () => secretLi).join('')}</ul>`)
    + panel('xp', `
      <div class="kpis two">
        <div class="kpi"><span class="kpi-v">${weekXp > 0 ? '+' : ''}${weekXp}</span><span class="kpi-k">EP in den letzten 7 Tagen</span></div>
        <div class="kpi"><span class="kpi-v">${lv.xp}</span><span class="kpi-k">EP insgesamt</span></div>
      </div>
      <h2 class="sub-title">Letzte Punkte</h2>
      ${pr.log.length ? logList(pr.log.filter((l) => !isNoise(l)).slice(0, 15)) : '<p class="muted">Noch keine Punkte. Trag Gießen und Pflege ein, dann geht es los.</p>'}
      <details class="more rules">
        <summary>So sammelst du EP</summary>
        <p class="muted small">Gute Pflege bringt EP, schlechte kostet welche. Wird eine gesunde Pflanze krank, bekommt sie nur die Hälfte der EP, bei „Kritisch“ nur ein Viertel, bis ein Gesundheitscheck sie wieder als gesund zeigt. Kein Abzug gibt es, wenn eine Pflanze schon krank zu dir kam oder in den 4 Wochen nach dem Kauf, nach dem Um- oder Eintopfen oder nach einem Umzug schwächelt. Ein geschätzter Gießstand beim Kauf zählt nicht als Gießen. Alle EP der Pflanzen zählen auch für dein Gärtner-Level.</p>
        <p class="muted small">Aufgaben erscheinen nur, wenn sie wirklich anstehen, zum Beispiel ein Fortschrittsfoto einmal im Monat oder Düngen nur in der Düngesaison. Eine Serie zählt Wochen am Stück, in denen keine Pflanze überfällig war.</p>
        <h3>Bringt EP</h3>
        <ul class="rule-list">${RULES_GOOD.map(([t, v]) => `<li><span>${esc(t)}</span><b class="is-plus">${esc(v)}</b></li>`).join('')}</ul>
        <h3>Kostet EP</h3>
        <ul class="rule-list">${RULES_BAD.map(([t, v]) => `<li><span>${esc(t)}</span><b class="is-minus">${esc(v)}</b></li>`).join('')}</ul>
      </details>`);

  return {
    html,
    title: 'Profil',
    bind() {
      const open = () => openProfileSheet(profile, pr, urls);
      app.querySelector('#profile-edit').addEventListener('click', open);
      app.querySelector('#profile-photo').addEventListener('click', open);
      app.querySelector('#pf-more')?.addEventListener('click', (e) => {
        app.querySelectorAll('.pf-plants li[hidden]').forEach((li) => { li.hidden = false; });
        e.currentTarget.remove();
      });
      const show = (k) => {
        profileTab = k;
        app.querySelectorAll('[data-ptab]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.ptab === k)));
        app.querySelectorAll('.pf-panel').forEach((p) => { p.hidden = p.dataset.panel !== k; });
      };
      app.querySelectorAll('[data-ptab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.ptab)));
      app.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => show(b.dataset.goto)));
      // Aus „Teilen“ kommend: gleich bearbeiten
      if (params?.get('edit') === '1') { history.replaceState(null, '', '#/profile'); open(); }
    },
  };
}

async function openProfileSheet(profile, pr, urls) {
  const current = profile.photoId ? await photoUrl(profile.photoId, 'thumb', urls) : null;
  const choice = { title: pr.titles.some((t) => t.id === profile.title && t.ok) ? profile.title : '', frame: activeFrame(profile, pr) };
  const previewInner = current ? `<span class="avatar"><img src="${current}" alt=""></span>` : `<span class="avatar is-empty">${profile.name ? esc(initials(profile.name)) : icon.leaf}</span>`;
  sheet.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Profil bearbeiten</h2>
    <label class="field"><span>Dein Name</span><input name="name" value="${esc(profile.name || '')}" placeholder="z. B. Max" autocomplete="given-name" maxlength="30"></label>
    <div class="field"><span class="label">Profilbild</span>${photoPicker('avatar', 'Profilbild wählen')}</div>
    <fieldset class="field pick-group"><legend>Rahmen</legend>
      <div class="frame-grid">${pr.frames.map((f) => `<button type="button" class="frame-opt" data-frame="${f.id}" aria-pressed="${choice.frame === f.id}" ${f.ok ? '' : 'disabled'}>
        ${G.framed(previewInner, f.id, 'is-mid')}
        <span class="fo-name">${esc(f.name)}</span>
        ${f.ok ? '' : `<span class="fo-lock">${icon.lock}${esc(f.hint)}</span>`}
      </button>`).join('')}</div>
    </fieldset>
    <fieldset class="field pick-group"><legend>Titel</legend>
      <div class="title-list">
        <button type="button" class="title-opt" data-title="" aria-pressed="${!choice.title}">Automatisch: ${esc(pr.lv.name)}</button>
        ${pr.titles.map((t) => `<button type="button" class="title-opt" data-title="${esc(t.id)}" aria-pressed="${choice.title === t.id}" ${t.ok ? '' : 'disabled'}>${t.ok ? '' : icon.lock}${esc(t.name)}${t.ok ? '' : `<small>${esc(t.hint)}</small>`}</button>`).join('')}
      </div>
    </fieldset>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">Speichern</button>
    </div>
  </form>`;
  const form = sheet.querySelector('form');
  let removed = false;
  const picker = bindPhotoPicker(sheet, 'avatar', current, () => { removed = true; });
  sheet.querySelectorAll('.frame-opt:not([disabled])').forEach((b) => b.addEventListener('click', () => {
    choice.frame = b.dataset.frame;
    sheet.querySelectorAll('.frame-opt').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.frame === choice.frame)));
  }));
  sheet.querySelectorAll('.title-opt:not([disabled])').forEach((b) => b.addEventListener('click', () => {
    choice.title = b.dataset.title;
    sheet.querySelectorAll('.title-opt').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.title === choice.title)));
  }));
  sheet.querySelector('[data-cancel]').addEventListener('click', () => { picker.cleanup?.(); sheet.close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const ph = await picker.result();
      const next = { ...profile, id: 'profile', name: form.name.value.trim(), title: choice.title, frame: choice.frame };
      if (ph.blobs) {
        if (next.photoId) await db.del('photos', next.photoId);
        next.photoId = await savePhoto(ph.blobs);
      } else if ((removed || ph.removed) && next.photoId) {
        await db.del('photos', next.photoId);
        next.photoId = null;
      }
      await db.put('meta', next);
      picker.cleanup?.();
      sheet.close();
      toast('Profil gespeichert');
      render();
    } catch (ex) {
      form.querySelector('.form-error').textContent = `Speichern fehlgeschlagen: ${ex.message}`;
      btn.disabled = false;
    }
  });
  sheet.showModal();
}

// ---------- Neuigkeiten: neues Abzeichen, Aufstieg, neuer Rahmen oder Titel

const SEEN_KEY = 'pflanzen.progressSeen';
let newsBusy = false;

export async function checkNews() {
  if (newsBusy) return;
  newsBusy = true;
  try {
    const data = await loadAll();
    if (!data.plants.length) return;
    const pr = computeProgress(data, D.todayISO());
    const now = {
      level: pr.lv.level,
      badges: pr.badges.filter((b) => b.date).map((b) => b.id),
      plants: Object.fromEntries(pr.perPlant.map((r) => [r.plant.id, r.lv.level])),
      unlocks: [...pr.frames.filter((f) => f.ok && f.id !== 'schlicht').map((f) => `f-${f.id}`), ...pr.titles.filter((t) => t.ok && t.id !== 'lv-1').map((t) => `t-${t.id}`)],
      species: [...new Set((data.allPlants || data.plants).map((p) => p.speciesId).filter(Boolean))],
    };
    let seen = null;
    try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null'); } catch { seen = null; }
    const save = () => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(now)); } catch { /* egal */ } };
    if (gameMode() === 'auto' && !gameOn()) {
      // Noch nicht freigeschaltet: still mitzählen, nach 7 Tagen oder 10 Mal Gießen vorstellen
      const all = data.allPlants || data.plants;
      const first = Math.min(...all.map((p) => p.createdAt || Date.now()));
      let waters = 0;
      for (const evs of data.eventsByPlant.values()) waters += evs.filter((e) => e.type === 'water' && !e.estimated).length;
      save();
      if (Date.now() - first >= 7 * 864e5 || waters >= 10) {
        try { localStorage.setItem(GAME_OPEN_KEY, String(Date.now())); } catch { /* egal */ }
        applyGame();
        toast(`Neu: Für gute Pflege sammelst du jetzt Punkte. Du bist auf Stufe ${pr.lv.level}. Abschalten kannst du das in den Einstellungen.`, { label: 'Ansehen', run: () => go('/profile') });
        G.celebrate('leaves');
      }
      return;
    }
    if (!gameOn()) { save(); return; }
    if (!seen) {
      save();
      toast(`Dein Profil ist da: Stufe ${pr.lv.level}, ${pr.lv.name}`, { label: 'Ansehen', run: () => go('/profile') });
      return;
    }
    const newBadges = pr.badges.filter((b) => b.date && !(seen.badges || []).includes(b.id));
    const plantUps = pr.perPlant.filter((r) => seen.plants && seen.plants[r.plant.id] && r.lv.level > seen.plants[r.plant.id]);
    const newUnlocks = seen.unlocks ? now.unlocks.filter((u) => !seen.unlocks.includes(u)) : [];
    let msg = '';
    let target = '/profile';
    if (newBadges.length) {
      const rare = newBadges.find((b) => b.hidden);
      msg = rare ? `Seltenes Abzeichen gefunden: ${rare.name}` : newBadges.length === 1 ? `Neues Abzeichen: ${newBadges[0].name}` : `${newBadges.length} neue Abzeichen`;
    } else if (pr.lv.level > (seen.level || 1)) {
      msg = `Aufgestiegen: Stufe ${pr.lv.level}, ${pr.lv.name}${newUnlocks.some((u) => u.startsWith('f-')) ? '. Neuer Rahmen frei' : ''}`;
    } else if (plantUps.length) {
      msg = `${plantUps[0].plant.name} ist gewachsen: Stufe ${plantUps[0].lv.level}`;
      target = `/plant/${plantUps[0].plant.id}`;
    } else if (seen.species && now.species.some((sid) => !seen.species.includes(sid))) {
      const sid = now.species.find((x) => !seen.species.includes(x));
      msg = `Neue Karte im Album: ${data.speciesById.get(sid)?.name || 'Neue Art'}`;
      target = '/album';
    } else if (newUnlocks.length) {
      const u = newUnlocks[0];
      const name = u.startsWith('f-') ? pr.frames.find((f) => `f-${f.id}` === u)?.name : pr.titles.find((t) => `t-${t.id}` === u)?.name;
      msg = u.startsWith('f-') ? `Neuer Rahmen frei: ${name}` : `Neuer Titel frei: ${name}`;
    }
    save();
    if (msg) {
      toast(msg, { label: 'Ansehen', run: () => go(target) });
      G.celebrate(pr.lv.level > (seen.level || 1) || newBadges.some((b) => b.hidden) ? 'gold' : 'leaves');
    }
  } catch (ex) {
    console.warn('Fortschritt:', ex);
  } finally {
    newsBusy = false;
  }
}
