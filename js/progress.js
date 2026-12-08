// Profil, Erfahrungspunkte (EP), Level und Abzeichen.
// Alles wird aus den gespeicherten Pflegeeinträgen berechnet, auch rückwirkend.
// Grundsatz: gute Pflege bringt EP, schlechte Pflege kostet EP.
// Ist eine Pflanze krank, bekommt sie weniger EP, bis sie wieder gesund ist.
import { db } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import * as Cut from './cuttings.js';
import {
  app, esc, go, loadAll, topBar, intervalFor, photoUrl, coverPhotoId, initials, toast, savePhoto,
  sheet, bindPhotoPicker, photoPicker, render, HEALTH_LABEL, num, shortText,
} from './app.js';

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
  ['Kranke Pflanze wieder gesund', '+40'],
  ['Jede Woche, die eine Pflanze bei dir ist', '+5'],
  ['Neue Art in der Sammlung', '+20'],
  ['Abzeichen', '+50'],
];
const RULES_BAD = [
  ['Viel zu früh gegossen (Gefahr von Staunässe)', '−5'],
  ['Viel zu spät gegossen oder Gießen überfällig (über 3 Tage)', '−10'],
  ['Gedüngt in der Ruhezeit oder kurz nach dem Umtopfen', '−10'],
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

export function plantProgress(plant, species, events, today) {
  const evs = [...(events || [])].sort((a, b) => (a.date === b.date ? (a.createdAt || 0) - (b.createdAt || 0) : a.date < b.date ? -1 : 1));
  const start = minIso(plant.createdAt ? isoOf(plant.createdAt) : null, evs[0]?.date) || today;

  // Zeitleiste: Einträge plus Wochen und Jahrestage
  const items = evs.filter((e) => e.date <= today).map((e) => ({ date: e.date, ev: e }));
  for (let d = D.addDays(start, 7); d <= today; d = D.addDays(d, 7)) items.push({ date: d, tick: 'week' });
  for (let y = 1; ; y += 1) {
    const d = D.addDays(start, 365 * y);
    if (d > today) break;
    items.push({ date: d, tick: 'year', years: y });
  }
  items.sort((a, b) => (a.date === b.date ? (a.tick ? 1 : 0) - (b.tick ? 1 : 0) : a.date < b.date ? -1 : 1));

  const log = [];
  const facts = {
    onTime: [], late: [], recoveries: [], rooted: [], repots: [], checks: [], seasonFert: [], healthObs: [], levelUps: [], start,
  };
  let total = 0;
  let status = null;
  let prevWater = null;
  let lastCheckXp = null;
  let lastFertXp = null;
  let lastRepot = null;
  let lastPhotoXp = null;
  let level = 1;
  let debuff = false; // nur nach einer Verschlechterung, die nicht durch Umtopfen oder Umzug erklärt ist
  let stressUntil = null;
  const ctxRepot = plant.context?.repotted;
  if (ctxRepot && ctxRepot !== 'vor mehr als einem Monat') stressUntil = D.addDays(start, 28);
  const mult = () => (debuff && status ? HEALTH_MULT[status] : 1);
  const add = (date, xp, text, opts = {}) => {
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

  for (const it of items) {
    const { date } = it;
    if (it.tick === 'week') { gain(date, 5, 'Eine Woche bei dir'); continue; }
    if (it.tick === 'year') { gain(date, 100, it.years === 1 ? 'Ein Jahr bei dir' : `${it.years} Jahre bei dir`); continue; }
    const e = it.ev;

    // Gesundheit: jede Beobachtung kann den Zustand ändern
    const hs = e.health?.status;
    if (hs && HEALTH_RANK[hs] !== undefined) {
      facts.healthObs.push({ date, status: hs });
      if (status !== null && HEALTH_RANK[hs] > HEALTH_RANK[status]) {
        if (stressUntil && date <= stressUntil) {
          add(date, 0, `${HEALTH_LABEL[hs]} nach Umtopfen oder Umzug, kein Abzug`);
        } else {
          lose(date, hs === 'kritisch' ? 30 : 20, `Gesundheit verschlechtert: ${HEALTH_LABEL[hs]}`);
          debuff = true;
        }
      } else if (status !== null && HEALTH_RANK[hs] < HEALTH_RANK[status]) {
        status = hs;
        if (hs === 'gut') { debuff = false; gain(date, 40, 'Wieder gesund'); facts.recoveries.push(date); } else gain(date, 15, 'Auf dem Weg der Besserung');
      }
      status = hs;
      if (hs === 'gut') debuff = false;
    }

    switch (e.type) {
      case 'water': {
        if (!prevWater) { gain(date, 5, 'Erstes Gießen eingetragen'); prevWater = date; break; }
        const gap = D.diffDays(prevWater, date);
        if (gap <= 0) break;
        const interval = intervalFor(plant, species, prevWater);
        const tooEarly = Math.max(1, Math.round(interval * 0.6));
        if (gap < tooEarly && interval >= 3 && !cuttingInWater) {
          lose(date, 5, 'Viel zu früh gegossen');
        } else if (gap < interval - 1) {
          add(date, 0, 'Etwas zu früh gegossen, keine EP');
        } else if (gap <= interval + 1) {
          gain(date, 10, 'Pünktlich gegossen');
          facts.onTime.push(date);
        } else if (gap <= interval + 3) {
          gain(date, 3, 'Etwas spät gegossen');
          facts.late.push(D.addDays(prevWater, interval + 2));
        } else {
          lose(date, 10, `${gap - interval} Tage zu spät gegossen`);
          facts.late.push(D.addDays(prevWater, interval + 2));
        }
        prevWater = date;
        break;
      }
      case 'check':
        facts.checks.push(date);
        if (!lastCheckXp || D.diffDays(lastCheckXp, date) >= 7) { gain(date, 15, 'Gesundheitscheck'); lastCheckXp = date; }
        break;
      case 'fertilize': {
        if (lastRepot && D.diffDays(lastRepot, date) < 42) { lose(date, 10, 'Zu früh nach dem Umtopfen gedüngt'); break; }
        if (fertMonths.length && !fertMonths.includes(monthOf(date))) { lose(date, 10, 'Gedüngt in der Ruhezeit'); break; }
        if (lastFertXp && D.diffDays(lastFertXp, date) < 14) { add(date, 0, 'Kurz hintereinander gedüngt, keine EP'); break; }
        gain(date, fertMonths.length ? 15 : 10, 'Gedüngt');
        lastFertXp = date;
        if (fertMonths.length) facts.seasonFert.push(date);
        break;
      }
      case 'repot':
        if (lastRepot && D.diffDays(lastRepot, date) < 60) add(date, 0, 'Erneut umgetopft, keine EP');
        else gain(date, 20, 'Umgetopft');
        lastRepot = date;
        stressUntil = D.addDays(date, 28);
        facts.repots.push(date);
        break;
      case 'pest':
        gain(date, 10, 'Schädlinge behandelt');
        break;
      case 'propagate':
        gain(date, 15, 'Ableger genommen');
        break;
      case 'stage':
        if (e.stage === 'bewurzelt') { gain(date, 40, 'Ableger hat Wurzeln'); facts.rooted.push(date); }
        if (e.stage === 'fertig') gain(date, 20, 'Ableger eingetopft');
        break;
      case 'move':
        stressUntil = D.addDays(date, 28);
        break;
      case 'photo':
        if (!lastPhotoXp || D.diffDays(lastPhotoXp, date) >= 7) { gain(date, 5, 'Fortschrittsfoto'); lastPhotoXp = date; }
        break;
      default:
        break;
    }
  }

  // Gießen gerade überfällig
  let overdueDays = 0;
  if (prevWater) {
    const interval = intervalFor(plant, species, prevWater);
    const since = D.diffDays(prevWater, today);
    if (since > interval + 1) facts.late.push(D.addDays(prevWater, interval + 2));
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
  { id: 'umtopfprofi', name: 'Umtopf-Profi', how: 'Umgetopft, 4 Wochen später nicht kritisch', icon: 'pot', tone: 'moss' },
  { id: 'saisonprofi', name: 'Saisonprofi', how: '5-mal in der Düngesaison gedüngt', icon: 'bottle', tone: 'moss' },
  { id: 'winterfest', name: 'Winterfest', how: 'Durch einen ganzen Winter ohne kritische Pflanze', icon: 'snow', tone: 'water' },
  { id: 'jahr', name: 'Ein Jahr zusammen', how: 'Eine Pflanze ist ein Jahr bei dir', icon: 'calendar', tone: 'ochre' },
  { id: 'topform', name: 'Topform', how: 'Eine Pflanze erreicht Stufe 5', icon: 'spark', tone: 'ochre' },
];

function nth(dates, n) {
  const s = [...dates].sort();
  return s.length >= n ? s[n - 1] : null;
}

function earnBadges(perPlant, today) {
  const all = (k) => perPlant.flatMap((r) => r.facts[k]);
  const earned = {};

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
  return earned;
}

// ---------- Gesamtfortschritt

export function computeProgress(data, today) {
  const perPlant = data.plants.map((p) => plantProgress(p, data.speciesById.get(p.speciesId), data.eventsByPlant.get(p.id) || [], today));
  const earnedDates = earnBadges(perPlant, today);
  const badges = BADGES.map((b) => ({ ...b, date: earnedDates[b.id] || null }));
  const earned = badges.filter((b) => b.date);

  const log = perPlant.flatMap((r) => r.log);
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

  const raw = perPlant.reduce((s, r) => s + r.raw, 0) + firstBySpecies.size * 20 + earned.length * 50;
  const xp = Math.max(0, raw);
  return {
    xp,
    lv: gardenerLevel(xp),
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
  return (await db.get('meta', 'profile')) || { id: 'profile', name: '', photoId: null };
}

async function avatarHtml(profile, urls, cls = '') {
  const url = profile.photoId ? await photoUrl(profile.photoId, 'thumb', urls) : null;
  return url
    ? `<span class="avatar ${cls}"><img src="${url}" alt=""></span>`
    : `<span class="avatar is-empty ${cls}">${profile.name ? esc(initials(profile.name)) : icon.leaf}</span>`;
}

const xpBar = (pct, cls = '') => `<span class="xp-bar ${cls}"><span style="width:${Math.round(Math.min(1, Math.max(0, pct)) * 100)}%"></span></span>`;

// Leiste oben auf der Startseite
export async function profileBar(data, today, urls) {
  const profile = await getProfile();
  const pr = computeProgress(data, today);
  const lv = pr.lv;
  return `<a class="me-bar" href="#/profile" aria-label="Dein Profil: Stufe ${lv.level}, ${esc(lv.name)}">
    ${await avatarHtml(profile, urls)}
    <span class="me-text">
      <span class="me-name">${esc(profile.name || 'Dein Profil')}</span>
      <span class="me-level"><b>Stufe ${lv.level}</b> ${esc(lv.name)}</span>
    </span>
    <span class="me-xp">${xpBar(lv.pct)}<span class="me-xp-v">${lv.xp} EP</span></span>
    ${icon.chevron}
  </a>`;
}

export function debuffText(r) {
  if (!r || !r.debuff || r.mult >= 1) return '';
  return r.status === 'kritisch' ? 'Kritisch: nur ein Viertel der EP, bis sie wieder gesund ist' : 'Angeschlagen: nur halbe EP, bis sie wieder gesund ist';
}

function sinceText(days) {
  if (days < 1) return 'seit heute bei dir';
  if (days < 14) return `seit ${days} ${days === 1 ? 'Tag' : 'Tagen'} bei dir`;
  if (days < 60) return `seit ${Math.floor(days / 7)} Wochen bei dir`;
  if (days < 365) return `seit ${Math.floor(days / 30)} Monaten bei dir`;
  const y = Math.floor(days / 365);
  return `seit ${y} ${y === 1 ? 'Jahr' : 'Jahren'} bei dir`;
}

const xpSign = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : '±0');

function logList(entries, { withPlant = true } = {}) {
  return `<ul class="xp-log">${entries.map((l) => `<li class="${l.xp > 0 ? 'is-plus' : l.xp < 0 ? 'is-minus' : 'is-zero'}">
    <span class="xl-v">${xpSign(l.xp)}</span>
    <span class="xl-t">${esc(l.text)}${withPlant && l.plantName ? `<small>${esc(l.plantName)}</small>` : ''}${l.debuff ? '<small class="xl-debuff">Krank, weniger EP</small>' : ''}</span>
    <span class="xl-d">${esc(D.formatDayMonth(l.date))}</span>
  </li>`).join('')}</ul>`;
}

// Level-Leiste auf der Pflanzenseite
export function plantLevelCard(r) {
  if (!r) return '';
  const dtext = debuffText(r);
  const recent = r.log.filter((l) => l.text !== 'Eine Woche bei dir').slice(-5).reverse();
  return `<details class="plv ${r.debuff ? 'is-sick' : ''}">
    <summary>
      <span class="plv-badge">${r.lv.level}</span>
      <span class="plv-text"><b>Stufe ${r.lv.level}</b><span>${esc(sinceText(r.sinceDays))}</span></span>
      <span class="plv-xp">${xpBar(r.lv.pct)}<span>${r.lv.xp} / ${r.lv.to} EP</span></span>
    </summary>
    ${dtext ? `<p class="plv-debuff">${icon.alert}<span>${esc(dtext)}</span></p>` : ''}
    ${recent.length ? logList(recent, { withPlant: false }) : '<p class="muted small">Noch keine EP.</p>'}
  </details>`;
}

function medal(b) {
  const ic = icon[b.icon] || icon.spark;
  return `<span class="medal tone-${b.tone} ${b.date ? 'is-earned' : 'is-locked'}">${ic}${b.date ? '' : `<span class="medal-lock">${icon.lock}</span>`}</span>`;
}

export async function viewProfile(urls) {
  const data = await loadAll();
  const today = D.todayISO();
  const profile = await getProfile();
  const pr = computeProgress(data, today);
  const lv = pr.lv;

  // Sammlung: ein Steckbrief pro Art, darin die eigenen Pflanzen mit Level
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
        <span class="spp-lv ${r.debuff ? 'is-sick' : ''}">${r.lv.level}</span>
        <span class="spp-text"><span class="spp-name">${esc(r.plant.name)}</span>${xpBar(r.lv.pct, 'small')}
          ${r.debuff ? `<span class="col-debuff">${icon.alert}${r.status === 'kritisch' ? 'Kritisch, ein Viertel EP' : 'Angeschlagen, halbe EP'}</span>` : ''}</span>
        <span class="spp-xp">${r.lv.xp} EP</span>
      </a></li>`).join('')}</ul>
    </article>`;
  }));

  const earnedFirst = [...pr.badges].sort((a, b) => (!!b.date - !!a.date) || (a.date && b.date ? (a.date < b.date ? -1 : 1) : 0));
  const nextName = lv.nextName && lv.nextName !== lv.name ? lv.nextName : `Stufe ${lv.level + 1}`;

  const html = topBar({ backTo: '/', backLabel: 'Pflanzen', title: 'Profil', action: '<button type="button" class="bar-link" id="profile-edit">Bearbeiten</button>' })
    + `<section class="me-card">
      <button type="button" class="me-photo" id="profile-photo" aria-label="Profilbild ändern">${await avatarHtml(profile, urls, 'is-big')}</button>
      <h1 class="me-big-name">${esc(profile.name || 'Dein Profil')}</h1>
      <p class="me-big-level"><span class="lv-pill">Stufe ${lv.level}</span>${esc(lv.name)}</p>
      ${xpBar(lv.pct, 'big')}
      <p class="me-big-xp"><b>${lv.xp} EP</b><span>noch ${Math.max(0, lv.to - lv.xp)} bis ${esc(nextName)}</span></p>
    </section>
    <div class="kpis">
      <div class="kpi"><span class="kpi-v">${data.plants.length}</span><span class="kpi-k">${data.plants.length === 1 ? 'Pflanze' : 'Pflanzen'}</span></div>
      <div class="kpi"><span class="kpi-v">${pr.speciesCount}</span><span class="kpi-k">${pr.speciesCount === 1 ? 'Art' : 'Arten'}</span></div>
      <div class="kpi"><span class="kpi-v">${pr.earnedCount}<small>/${pr.badges.length}</small></span><span class="kpi-k">Abzeichen</span></div>
    </div>

    <section class="block-sec">
      <div class="sec-head"><h2 class="sec-title">Sammlung</h2><a class="text-link" href="#/species">Alle Arten${unusedCount ? ` (${unusedCount} ohne Pflanze)` : ''}</a></div>
      <p class="muted small sec-note">Steckbriefe deiner Arten mit dem Level jeder Pflanze.</p>
      ${cards.length ? `<div class="sp-list">${cards.join('')}</div>` : '<p class="muted">Noch keine Pflanzen. Jede Pflanze sammelt eigene EP und steigt mit guter Pflege auf.</p>'}
    </section>

    <section class="block-sec">
      <h2 class="sec-title">Abzeichen <span class="count">${pr.earnedCount} von ${pr.badges.length}</span></h2>
      <ul class="badges">${earnedFirst.map((b) => `<li class="${b.date ? 'is-earned' : 'is-locked'}">
        ${medal(b)}
        <span class="b-name">${esc(b.name)}</span>
        <span class="b-sub">${b.date ? esc(D.formatFull(b.date)) : esc(b.how)}</span>
      </li>`).join('')}</ul>
    </section>

    <section class="block-sec">
      <h2 class="sec-title">Letzte Punkte</h2>
      ${pr.log.length ? logList(pr.log.filter((l) => l.text !== 'Eine Woche bei dir').slice(0, 15)) : '<p class="muted">Noch keine Punkte. Trag Gießen und Pflege ein, dann geht es los.</p>'}
    </section>

    <details class="more rules">
      <summary>So sammelst du EP</summary>
      <p class="muted small">Gute Pflege bringt EP, schlechte kostet welche. Wird eine gesunde Pflanze krank, bekommt sie nur die Hälfte der EP, bei „Kritisch“ nur ein Viertel, bis ein Gesundheitscheck sie wieder als gesund zeigt. Kein Abzug gibt es, wenn eine Pflanze schon krank zu dir kam oder in den 4 Wochen nach dem Umtopfen oder einem Umzug schwächelt. Alle EP der Pflanzen zählen auch für dein Gärtner-Level.</p>
      <h3>Bringt EP</h3>
      <ul class="rule-list">${RULES_GOOD.map(([t, v]) => `<li><span>${esc(t)}</span><b class="is-plus">${esc(v)}</b></li>`).join('')}</ul>
      <h3>Kostet EP</h3>
      <ul class="rule-list">${RULES_BAD.map(([t, v]) => `<li><span>${esc(t)}</span><b class="is-minus">${esc(v)}</b></li>`).join('')}</ul>
    </details>`;

  return {
    html,
    title: 'Profil',
    bind() {
      app.querySelector('#profile-edit').addEventListener('click', () => openProfileSheet(profile, urls));
      app.querySelector('#profile-photo').addEventListener('click', () => openProfileSheet(profile, urls));
    },
  };
}

async function openProfileSheet(profile, urls) {
  const current = profile.photoId ? await photoUrl(profile.photoId, 'thumb', urls) : null;
  sheet.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Profil bearbeiten</h2>
    <label class="field"><span>Dein Name</span><input name="name" value="${esc(profile.name || '')}" placeholder="z. B. Max" autocomplete="given-name" maxlength="30"></label>
    <div class="field"><span class="label">Profilbild</span>${photoPicker('avatar', 'Profilbild wählen')}</div>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">Speichern</button>
    </div>
  </form>`;
  const form = sheet.querySelector('form');
  let removed = false;
  const picker = bindPhotoPicker(sheet, 'avatar', current, () => { removed = true; });
  sheet.querySelector('[data-cancel]').addEventListener('click', () => { picker.cleanup?.(); sheet.close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const ph = await picker.result();
      const next = { ...profile, id: 'profile', name: form.name.value.trim() };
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

// ---------- Neuigkeiten: neues Abzeichen, Aufstieg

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
    };
    let seen = null;
    try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null'); } catch { seen = null; }
    const save = () => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(now)); } catch { /* egal */ } };
    if (!seen) {
      save();
      toast(`Dein Profil ist da: Stufe ${pr.lv.level}, ${pr.lv.name}`, { label: 'Ansehen', run: () => go('/profile') });
      return;
    }
    const newBadges = pr.badges.filter((b) => b.date && !(seen.badges || []).includes(b.id));
    const plantUps = pr.perPlant.filter((r) => seen.plants && seen.plants[r.plant.id] && r.lv.level > seen.plants[r.plant.id]);
    let msg = '';
    if (newBadges.length) msg = newBadges.length === 1 ? `Neues Abzeichen: ${newBadges[0].name}` : `${newBadges.length} neue Abzeichen`;
    else if (pr.lv.level > (seen.level || 1)) msg = `Aufgestiegen: Stufe ${pr.lv.level}, ${pr.lv.name}`;
    else if (plantUps.length) msg = `${plantUps[0].plant.name} ist jetzt Stufe ${plantUps[0].lv.level}`;
    save();
    if (msg) toast(msg, { label: 'Ansehen', run: () => go(plantUps.length && !newBadges.length && pr.lv.level <= (seen.level || 1) ? `/plant/${plantUps[0].plant.id}` : '/profile') });
  } catch (ex) {
    console.warn('Fortschritt:', ex);
  } finally {
    newsBusy = false;
  }
}
