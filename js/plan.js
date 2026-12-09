// Reiter „Plan“: was in den nächsten 14 Tagen ansteht.
import * as D from './dates.js';
import * as Twin from './twin.js';
import { icon } from './icons.js';
import * as Cal from './calendar.js';
import { inWater } from './cuttings.js';
import * as Settle from './settle.js';
import * as Sow from './sowing.js';
import * as Tasks from './tasks.js';
import {
  esc, loadAll, plantStatus, intervalFor, needsWater, photoUrl, coverPhotoId,
} from './app.js';
import { computeProgress, figureFor } from './progress.js';

const DAYS = 14;
const fmtDow = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });

function dayLabel(iso, today) {
  const diff = D.diffDays(today, iso);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  return D.formatShort(iso);
}

export async function viewPlan(urls) {
  const data = await loadAll();
  const pr = computeProgress(data, D.todayISO());
  const today = D.todayISO();
  const end = D.addDays(today, DAYS - 1);
  const byDay = new Map();
  const add = (iso, item) => { if (!byDay.has(iso)) byDay.set(iso, []); byDay.get(iso).push(item); };
  const thumbs = new Map();

  for (const p of data.plants) {
    if (!needsWater(p)) continue;
    const sp = data.speciesById.get(p.speciesId);
    const evs = data.eventsByPlant.get(p.id) || [];
    const st = plantStatus(p, sp, evs, today);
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
  const strip = `<div class="plan-strip" role="list">${days.map((iso) => {
    const n = (byDay.get(iso) || []).length;
    return `<a role="listitem" class="ps-day ${iso === today ? 'is-today' : ''} ${n ? 'has' : ''}" href="#day-${iso}" data-day="${iso}">
      <span class="ps-dow">${esc(fmtDow.format(D.parseISO(iso)).replace('.', ''))}</span>
      <span class="ps-num">${D.parseISO(iso).getDate()}</span>
      <span class="ps-dots">${n ? '<i></i>'.repeat(Math.min(n, 3)) : ''}</span>
    </a>`;
  }).join('')}</div>`;

  const itemHtml = (it) => {
    if (it.kind === 'season') {
      return `<li class="pi is-season"><span class="pi-ic">${icon.spark}</span><span class="pi-text"><span class="pi-name">${esc(it.text)}</span><span class="pi-sub">${esc(it.sub)}</span></span></li>`;
    }
    if (it.kind === 'sow') {
      return `<li class="pi is-sow"><a class="pi-link" href="#/sow/${esc(it.sow.id)}">
        <span class="pi-ic">${it.what === 'timer' ? icon.clock : icon.sprout}</span>
        <span class="pi-text"><span class="pi-name">${esc(it.sow.name)}</span><span class="pi-sub">${esc(`Aussaat: ${it.text}`)}</span></span>
      </a></li>`;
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
    return `<li class="pi ${it.overdue ? 'is-overdue' : ''}">
      <a class="pi-link" href="#/plant/${esc(p.id)}">
        <span class="pi-img">${img ? `<img src="${img}" alt="">` : `<span class="thumb-fig">${figureFor(pr.byPlant.get(p.id), data.speciesById.get(p.speciesId))}</span>`}</span>
        <span class="pi-text"><span class="pi-name">${esc(p.name)}</span><span class="pi-sub">${esc([what, note, p.location].filter(Boolean).join(', '))}</span></span>
      </a>
      ${it.today ? `<button type="button" class="pi-water" data-water="${esc(p.id)}" aria-label="${esc(what)} eintragen: ${esc(p.name)}">${icon.check}</button>` : ''}
    </li>`;
  };

  const sections = days.filter((iso) => byDay.has(iso)).map((iso) => `<section class="plan-day" id="day-${iso}">
      <h2 class="group-title">${esc(dayLabel(iso, today))}${iso !== today && D.diffDays(today, iso) > 1 ? '' : ` <span class="count">${esc(D.formatShort(iso))}</span>`}</h2>
      <ul class="plan-items">${byDay.get(iso).map(itemHtml).join('')}</ul>
    </section>`).join('');

  const html = `<header class="hero"><div><h1 class="display">Plan</h1><p class="hero-date">Die nächsten 14 Tage</p></div></header>
    ${strip}
    ${aftercare.length ? `<section class="plan-after">
      <h2 class="group-title">Laufende Nachsorge</h2>
      <ul class="plan-items">${aftercare.map((p) => `<li class="pi"><a class="pi-link" href="#/plant/${esc(p.id)}">
        <span class="pi-ic">${icon.pot}</span>
        <span class="pi-text"><span class="pi-name">${esc(p.name)}</span><span class="pi-sub">${esc(p.aftercare.title || 'Nachsorge')}, bis ${esc(D.formatDayMonth(p.aftercare.until))}</span></span>
      </a></li>`).join('')}</ul>
    </section>` : ''}
    ${sections || '<p class="calm">In den nächsten 14 Tagen steht nichts an.</p>'}
    <p class="hint-small">Gießtermine sind hochgerechnet, als würdest du immer pünktlich gießen.</p>`;

  return {
    html,
    title: 'Plan',
    bind() {
      document.querySelectorAll('.ps-day').forEach((a) => a.addEventListener('click', (e) => {
        e.preventDefault();
        const target = document.getElementById(`day-${a.dataset.day}`);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }));
    },
  };
}
