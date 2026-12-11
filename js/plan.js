// Reiter „Plan“: was in den nächsten 14 Tagen ansteht.
// Oben die 14 Tage als Leiste, darunter nur der gewählte Tag (anfangs heute).
import * as D from './dates.js';
import * as Twin from './twin.js';
import { icon } from './icons.js';
import * as Cal from './calendar.js';
import { inWater } from './cuttings.js';
import * as Settle from './settle.js';
import * as Sow from './sowing.js';
import * as Tasks from './tasks.js';
import {
  esc, loadAll, plantStatus, intervalFor, needsWater, photoUrl, coverPhotoId, ringSvg, app,
} from './app.js';
import { computeProgress, figureFor } from './progress.js';

const DAYS = 14;
const fmtDow = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const fmtLong = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
let selDay = null;

function dayLabel(iso, today) {
  const diff = D.diffDays(today, iso);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  return fmtLong.format(D.parseISO(iso));
}
// Gießen zuerst, dann Eingewöhnung, Aussaat, Aufgaben, Saison
const KIND_ORDER = { water: 0, change: 0, settle: 1, sow: 2, task: 3, season: 4 };
const isWater = (it) => it.kind === 'water' || it.kind === 'change';

export async function viewPlan(urls) {
  const data = await loadAll();
  const pr = computeProgress(data, D.todayISO());
  const today = D.todayISO();
  const end = D.addDays(today, DAYS - 1);
  const byDay = new Map();
  const add = (iso, item) => { if (!byDay.has(iso)) byDay.set(iso, []); byDay.get(iso).push(item); };
  const thumbs = new Map();
  const states = new Map();

  for (const p of data.plants) {
    const sp = data.speciesById.get(p.speciesId);
    if (!needsWater(p, sp)) continue;
    const evs = data.eventsByPlant.get(p.id) || [];
    const st = plantStatus(p, sp, evs, today);
    states.set(p.id, st);
    thumbs.set(p.id, await photoUrl(coverPhotoId(p, evs), 'thumb', urls));
    let next = st.state === 'unknown' || st.next < today ? today : st.next;
    const overdue = st.state === 'overdue' ? -st.daysLeft : 0;
    let first = true;
    let guard = 0;
    while (next <= end && guard < 40) {
      add(next, { kind: inWater(p) ? 'change' : 'water', plant: p, overdue: first ? overdue : 0, unknown: first && st.state === 'unknown', today: next === today });
      next = D.addDays(next, st.twin ? Twin.gapFrom(p, sp, next, st.twin.c) : intervalFor(p, sp, next));
      first = false;
      guard += 1;
    }
  }
  for (const e of Cal.seasonEvents(data.plants, data.speciesById)) {
    if (e.iso >= today && e.iso <= end) add(e.iso, { kind: 'season', text: e.summary, sub: e.description });
  }

  for (const it of Settle.planItems(data.plants, data.eventsByPlant, today)) {
    if (it.iso <= end) add(it.iso, { ...it, stepKind: it.kind, kind: 'settle' });
  }
  for (const it of Sow.planItems(data.sowings, today, end)) add(it.iso, { ...it, kind: 'sow' });
  // Aufgaben pro Tag und Art zusammengefasst, damit der Plan übersichtlich bleibt
  const taskGroups = new Map();
  for (const t of Tasks.upcoming(data, pr, today, end)) {
    const key = `${t.iso}|${t.kind}`;
    if (!taskGroups.has(key)) taskGroups.set(key, { iso: t.iso, kind: 'task', task: t.kind, label: t.label, icon: t.icon, names: [] });
    taskGroups.get(key).names.push(t.plant.name);
  }
  for (const g of taskGroups.values()) add(g.iso, g);

  const aftercare = data.plants.filter((p) => p.aftercare && p.aftercare.until >= today);

  const days = [...Array(DAYS)].map((_, i) => D.addDays(today, i));
  if (!selDay || selDay < today || selDay > end) selDay = today;
  for (const list of byDay.values()) list.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  // Punkte unter dem Tag: blau für Gießen, grün für alles andere
  const dots = (list) => {
    const w = list.filter(isWater).length;
    const o = list.length - w;
    const blue = Math.min(w, o ? 2 : 3);
    return '<i class="is-water"></i>'.repeat(blue) + '<i class="is-other"></i>'.repeat(Math.min(o, 3 - blue));
  };
  const strip = `<div class="plan-strip" role="tablist" aria-label="Tag wählen">${days.map((iso) => {
    const list = byDay.get(iso) || [];
    return `<button type="button" role="tab" class="ps-day ${iso === today ? 'is-today' : ''} ${list.length ? 'has' : ''}" data-day="${iso}" aria-selected="${iso === selDay}" aria-label="${esc(dayLabel(iso, today))}${list.length ? `, ${list.length} ${list.length === 1 ? 'Eintrag' : 'Einträge'}` : ', nichts geplant'}">
      <span class="ps-dow">${esc(fmtDow.format(D.parseISO(iso)).replace('.', ''))}</span>
      <span class="ps-num">${D.parseISO(iso).getDate()}</span>
      <span class="ps-dots">${dots(list)}</span>
    </button>`;
  }).join('')}</div>`;

  const itemHtml = (it) => {
    if (it.kind === 'season') {
      return `<li class="pi is-season"><span class="pi-ic">${icon.spark}</span><span class="pi-text"><span class="pi-name">${esc(it.text)}</span><span class="pi-sub">${esc(it.sub)}</span></span></li>`;
    }
    if (it.kind === 'sow') {
      const tick = it.what === 'moist' && it.iso === today;
      return `<li class="pi is-sow"><a class="pi-link" href="#/sow/${esc(it.sow.id)}">
        <span class="pi-ic">${it.what === 'timer' ? icon.clock : icon.sprout}</span>
        <span class="pi-text"><span class="pi-name">${esc(it.sow.name)}</span><span class="pi-sub">${esc(`Aussaat: ${it.text}`)}</span></span>
      </a>${tick ? `<button type="button" class="tick-btn" data-sow-moist="${esc(it.sow.id)}" aria-label="${esc(`${it.sow.name}: ${it.text} erledigt`)}">${icon.check}</button>` : ''}</li>`;
    }
    if (it.kind === 'task') {
      const names = it.names.sort((a, b) => a.localeCompare(b, 'de'));
      const list = names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} und ${names.length - 3} weitere`;
      return `<li class="pi is-task"><a class="pi-link" href="#/tasks">
        <span class="pi-ic">${icon[it.icon] || icon.check}</span>
        <span class="pi-text"><span class="pi-name">${esc(it.label)}</span><span class="pi-sub">${esc(`Aufgabe: ${list}`)}</span></span>
      </a></li>`;
    }
    if (it.kind === 'settle') {
      return `<li class="pi is-settle ${it.late ? 'is-overdue' : ''}"><a class="pi-link" href="#/plant/${esc(it.plant.id)}">
        <span class="pi-ic">${icon.leaf}</span>
        <span class="pi-text"><span class="pi-name">${esc(it.plant.name)}</span><span class="pi-sub">${esc(`Eingewöhnung: ${it.title}${it.late ? ', schon fällig' : ''}`)}</span></span>
      </a></li>`;
    }
    const p = it.plant;
    const img = thumbs.get(p.id);
    const what = it.kind === 'change' ? 'Wasser wechseln' : 'Gießen';
    const note = it.unknown ? 'noch nie eingetragen' : it.overdue ? `seit ${it.overdue} ${it.overdue === 1 ? 'Tag' : 'Tagen'} fällig` : '';
    // Rundes Foto mit Wasserstand-Ring wie auf der Startseite (2.18.0)
    const st = states.get(p.id);
    return `<li class="pi is-plant is-${st?.state || 'ok'} ${it.overdue ? 'is-overdue' : ''}">
      <a class="pi-link" href="#/plant/${esc(p.id)}">
        <span class="pi-ring">${ringSvg(st?.fill || 0)}${img ? `<img src="${img}" alt="">` : `<span class="pi-fig">${figureFor(pr.byPlant.get(p.id), data.speciesById.get(p.speciesId))}</span>`}</span>
        <span class="pi-text"><span class="pi-name">${esc(p.name)}</span><span class="pi-sub">${esc([what, note, p.location].filter(Boolean).join(', '))}</span></span>
      </a>
      ${it.today ? `<button type="button" class="tick-btn pi-water" data-water="${esc(p.id)}" aria-label="${esc(what)} eintragen: ${esc(p.name)}">${icon.check}</button>` : ''}
    </li>`;
  };

  // Kurz in Worten, was ansteht (für „Morgen: …“ unter heute)
  const shortText = (it) => {
    if (it.kind === 'water') return `${it.plant.name} gießen`;
    if (it.kind === 'change') return `${it.plant.name}: Wasser wechseln`;
    if (it.kind === 'sow') return `${it.sow.name}: ${it.text}`;
    if (it.kind === 'task') return `${it.label}: ${it.names.join(', ')}`;
    if (it.kind === 'settle') return `${it.plant.name}: ${it.title}`;
    return it.text;
  };
  const tomorrow = byDay.get(D.addDays(today, 1));
  const preview = tomorrow ? `${tomorrow.slice(0, 3).map(shortText).join(', ')}${tomorrow.length > 3 ? ` und ${tomorrow.length - 3} mehr` : ''}` : '';

  // Jeder Tag als eigener Abschnitt, sichtbar ist nur der gewählte
  const nextBusy = (iso) => days.find((d) => d > iso && byDay.has(d));
  const sections = days.map((iso) => {
    const list = byDay.get(iso);
    const nb = list ? null : nextBusy(iso);
    const diff = D.diffDays(today, iso);
    return `<section class="plan-day" id="day-${iso}" data-dpanel="${iso}" ${iso === selDay ? '' : 'hidden'}>
      <h2 class="group-title plan-title">${esc(dayLabel(iso, today))}${diff <= 1 ? ` <span class="count">${esc(D.formatShort(iso))}</span>` : ''}</h2>
      ${list ? `<ul class="plan-items">${list.map(itemHtml).join('')}</ul>`
        : `<p class="plan-empty">${diff === 0 ? 'Heute steht nichts an.' : 'An diesem Tag steht nichts an.'}</p>
          ${nb ? `<button type="button" class="btn ghost block" data-goday="${nb}">Nächster Termin: ${esc(dayLabel(nb, today))}</button>` : ''}`}
      ${diff > 0 && list?.some(isWater) ? '<p class="hint-small">Gießtermine sind hochgerechnet, als würdest du immer pünktlich gießen.</p>' : ''}
      ${diff === 0 && preview ? `<button type="button" class="plan-next" data-goday="${D.addDays(today, 1)}">Morgen: ${esc(preview)}</button>` : ''}
    </section>`;
  }).join('');

  const week = days.slice(0, 7).reduce((n, iso) => n + (byDay.get(iso)?.length || 0), 0);
  const html = `<header class="hero page-hero"><div><h1 class="display">Plan</h1><p class="hero-sub">${week ? `${week} ${week === 1 ? 'Aufgabe' : 'Aufgaben'} in den nächsten 7 Tagen` : 'Die nächsten 14 Tage'}</p></div></header>
    ${strip}
    ${sections}
    ${aftercare.length ? `<section class="plan-after">
      <h2 class="group-title">Laufende Nachsorge</h2>
      <ul class="plan-items">${aftercare.map((p) => `<li class="pi"><a class="pi-link" href="#/plant/${esc(p.id)}">
        <span class="pi-ic">${icon.pot}</span>
        <span class="pi-text"><span class="pi-name">${esc(p.name)}</span><span class="pi-sub">${esc(p.aftercare.title || 'Nachsorge')}, bis ${esc(D.formatDayMonth(p.aftercare.until))}</span></span>
      </a></li>`).join('')}</ul>
    </section>` : ''}`;

  return {
    html,
    title: 'Plan',
    bind() {
      const show = (iso) => {
        selDay = iso;
        document.querySelectorAll('.ps-day').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.day === iso)));
        document.querySelectorAll('.plan-day').forEach((sec) => { sec.hidden = sec.dataset.dpanel !== iso; });
        document.querySelector(`.ps-day[data-day="${iso}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      };
      document.querySelectorAll('.ps-day').forEach((b) => b.addEventListener('click', () => show(b.dataset.day)));
      document.querySelectorAll('[data-goday]').forEach((b) => b.addEventListener('click', () => show(b.dataset.goday)));
      Sow.bindSowButtons(app);
    },
  };
}
