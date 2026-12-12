// Eingewöhnung: frisch gekaufte Pflanzen in den ersten Wochen begleiten.
// Beim Eintragen sagt die Fingerprobe, wie feucht die Erde ist. Daraus setzt die App den Gießstand,
// ohne dass die Pflanze fälschlich unter „Heute gießen“ landet. Dazu gibt es einen Plan zum Abhaken,
// von der KI für Art, Platz und Raumklima geschrieben oder, ohne KI, ein allgemeiner Plan.
import { db, uid, requestPersistence } from './db.js';
import * as D from './dates.js';
import * as AI from './ai.js';
import { icon } from './icons.js';
import * as Cal from './calendar.js';
import * as Twin from './twin.js';
import * as Progress from './progress.js';
import {
  esc, render, sheet, toast, confirmBox, intervalFor, openCareSheet,
} from './app.js';

export const SOIL = {
  trocken: { label: 'Trocken', hint: 'Gieß sie gleich gründlich, bis unten etwas Wasser herausläuft. Die App trägt das Gießen für heute ein.' },
  feucht: { label: 'Leicht feucht', hint: 'Noch nicht gießen. Die App rechnet damit, dass sie in ein paar Tagen Wasser braucht, und fragt dann nach.' },
  nass: { label: 'Nass', hint: 'Nicht gießen. Die App zählt ab heute, als wäre sie gerade gegossen worden.' },
};

const KIND_ICON = { platz: 'window', kontrolle: 'bug', umtopfen: 'pot', duengen: 'bottle', pflege: 'leaf' };
const STRESS_DAYS = 28;

export const isActive = (plant) => plant?.settle?.status === 'active' && !plant.archived;

// Gilt eine Verschlechterung als normale Reaktion auf den Umzug ins neue Zuhause?
export function stressUntil(plant) {
  return plant?.settle?.start ? D.addDays(plant.settle.start, STRESS_DAYS) : null;
}

// In den ersten 4 Wochen nach dem Kauf nicht düngen, auch wenn der Plan schon abgehakt ist
export function fertilizePaused(plant, today) {
  return !!plant?.settle?.start && !plant.archived && D.diffDays(plant.settle.start, today) < STRESS_DAYS;
}

// ---------- Allgemeiner Plan (ohne KI oder wenn die KI scheitert)

function fertStep(species, start, roots) {
  const from = D.addDays(start, roots ? 52 : STRESS_DAYS);
  const months = species?.fertilizeMonths || [];
  let text;
  if (!months.length) {
    text = 'Im Steckbrief steht keine Düngezeit. Dünge frühestens jetzt und dann nur schwach, mit halber Dosis.';
  } else if (months.includes(Number(from.slice(5, 7)))) {
    text = `Ab ${D.formatDayMonth(from)} darfst du düngen. Die App erinnert dich dann in den Aufgaben.`;
  } else {
    const m0 = Number(from.slice(5, 7));
    const next = [...Array(12)].map((_, i) => ((m0 + i) % 12) + 1).find((m) => months.includes(m));
    text = `Jetzt ist keine Düngesaison. Gedüngt wird erst wieder ab ${D.MONTH_NAMES[next - 1]}. Bis dahin braucht sie keinen Dünger.`;
  }
  return { day: roots ? 42 : STRESS_DAYS, kind: 'duengen', title: 'Ans Düngen denken', text };
}

export function basePlan(plant, species, settle) {
  const name = species?.name || plant?.name || 'Deine Pflanze';
  const roots = !!settle?.roots;
  return {
    summary: `In den ersten Wochen gewöhnt sich ${name} an Licht, Luft und Wasser bei dir. Verändere wenig und schau genau hin.`,
    days: roots ? 42 : STRESS_DAYS,
    steps: [
      { day: 0, kind: 'platz', title: 'Festen Platz aussuchen', text: 'Stell sie gleich dorthin, wo sie bleiben soll: so hell, wie die Art es mag, ohne Zugluft und nicht direkt an der Heizung. Jeder Umzug kostet sie Kraft.' },
      { day: 0, kind: 'kontrolle', title: 'Auf Schädlinge prüfen', text: 'Schau unter die Blätter, an die Stiele und auf die Erde. Achte auf feine Gespinste, helle Pünktchen, klebrige Stellen oder kleine Tiere. Stell sie die ersten zwei Wochen mit etwas Abstand zu deinen anderen Pflanzen.' },
      { day: 7, kind: 'kontrolle', title: 'Zweite Schädlingskontrolle', text: 'Manche Schädlinge sieht man erst nach ein paar Tagen. Schau noch einmal genauso gründlich nach wie am ersten Tag.' },
      roots
        ? { day: 10, kind: 'umtopfen', title: 'Umtopfen', text: 'Die Wurzeln brauchen Platz. Nimm einen Topf, der nur etwa 2 cm größer ist, mit Abzugsloch und frischer Erde. Lass den Wurzelballen dabei ganz.' }
        : { day: 14, kind: 'kontrolle', title: 'Wurzeln prüfen', text: 'Schau unten in die Abzugslöcher. Wachsen dort Wurzeln heraus, topf sie in einen etwa 2 cm größeren Topf um. Sonst bleibt sie bis zum nächsten Frühjahr im alten Topf.' },
      { day: 14, kind: 'platz', title: 'Zu den anderen stellen', text: 'Keine Schädlinge gefunden? Dann darf sie jetzt zu deinen anderen Pflanzen.' },
      fertStep(species, settle?.start || D.todayISO(), roots),
    ],
    normal: [
      'Ein oder zwei gelbe Blätter in den ersten Tagen.',
      'Die Blätter hängen kurz oder rollen sich ein, bis sie sich an Licht und Luft gewöhnt hat.',
      'Erst einmal kommt kein neuer Trieb.',
    ],
    warn: [
      'Viele Blätter werden auf einmal gelb oder fallen ab: Platz und Gießen prüfen und im Tab „Fragen“ nachfragen.',
      'Klebrige Blätter, feine Gespinste oder kleine Tiere: von anderen Pflanzen wegstellen und Schädlinge eintragen.',
      'Die Erde riecht muffig oder bleibt tagelang nass: seltener gießen und die Wurzeln prüfen.',
    ],
    source: 'basis',
    createdAt: Date.now(),
  };
}

// ---------- Plan von der KI, pro Pflanze nur eine Anfrage gleichzeitig

const pending = new Map();

export function generate(plant, species) {
  if (pending.has(plant.id)) return pending.get(plant.id);
  const job = (async () => {
    const r = await AI.settlePlan({ plant, species, settle: plant.settle, today: D.todayISO() });
    const fresh = await db.get('plants', plant.id);
    if (!fresh?.settle) return;
    const { usedModel, fallbackFrom, ...plan } = r;
    fresh.settle = { ...fresh.settle, plan: { ...plan, source: 'ki', model: usedModel, createdAt: Date.now() }, done: {} };
    await db.put('plants', fresh);
  })();
  pending.set(plant.id, job);
  job.finally(() => pending.delete(plant.id)).catch(() => {});
  return job;
}

export const isGenerating = (plantId) => pending.has(plantId);

async function useBasePlan(plantId, species) {
  const p = await db.get('plants', plantId);
  if (!p?.settle) return;
  p.settle = { ...p.settle, plan: basePlan(p, species, p.settle), done: {} };
  await db.put('plants', p);
}

// ---------- Zustand

export function stepsOf(plant, events = []) {
  const s = plant?.settle;
  if (!s?.plan) return [];
  const repot = events.filter((e) => e.type === 'repot' && e.date >= s.start).map((e) => e.date).sort()[0] || null;
  return s.plan.steps.map((st, i) => {
    const date = D.addDays(s.start, st.day);
    const manual = s.done?.[i] || null;
    const auto = !manual && st.kind === 'umtopfen' && repot ? repot : null;
    return { ...st, i, date, doneAt: manual || auto, auto: !!auto };
  });
}

export function stateOf(plant, events, today) {
  const s = plant.settle;
  const steps = stepsOf(plant, events);
  const open = steps.filter((x) => !x.doneAt);
  return {
    day: D.diffDays(s.start, today),
    len: Math.max(s.plan?.days || STRESS_DAYS, ...steps.map((x) => x.day)),
    steps,
    due: open.filter((x) => x.date <= today),
    next: open.find((x) => x.date > today) || null,
    doneN: steps.length - open.length,
    all: steps.length > 0 && !open.length,
  };
}

async function toggleStep(plantId, i, on) {
  const p = await db.get('plants', plantId);
  if (!p?.settle) return null;
  const done = { ...(p.settle.done || {}) };
  if (on) done[i] = D.todayISO(); else delete done[i];
  p.settle = { ...p.settle, done };
  await db.put('plants', p);
  requestPersistence();
  return p;
}

async function finish(plantId) {
  const p = await db.get('plants', plantId);
  if (!p?.settle) return;
  p.settle = { ...p.settle, status: 'done', endedAt: D.todayISO() };
  await db.put('plants', p);
}

// ---------- Beim Eintragen: Gießen „Ich weiß, wann“ oder „Frisch gekauft“

export function startFieldHtml(today, lastWatered = '', fresh = false) {
  return `<fieldset class="seg-group ws-field">
    <legend>Gießen</legend>
    <div class="seg ws-mode">
      <button type="button" class="seg-btn" data-ws="date" aria-pressed="${!fresh}">Ich weiß, wann</button>
      <button type="button" class="seg-btn" data-ws="new" aria-pressed="${fresh}">Frisch gekauft</button>
    </div>
    <div class="ws-panel" data-ws-panel="date" ${fresh ? 'hidden' : ''}>
      <label class="field"><span>Zuletzt gegossen <em>optional</em></span><input type="date" name="lastWatered" value="${esc(lastWatered)}" max="${today}"><small>Leer lassen, wenn du es nicht weißt. Dann steht die Pflanze unter „Heute gießen“.</small></label>
    </div>
    <div class="ws-panel" data-ws-panel="new" ${fresh ? '' : 'hidden'}>
      ${soilPickHtml()}
      <label class="check"><input type="checkbox" name="wsRoots"><span>Unten wachsen Wurzeln aus dem Topf</span></label>
      <p class="ws-note">${icon.leaf}<span>Dazu bekommst du einen Plan für die ersten Wochen: Platz finden, auf Schädlinge achten, Umtopfen und ab wann du düngen darfst.</span></p>
    </div>
  </fieldset>`;
}

const soilPickHtml = () => `<p class="ws-q">Steck einen Finger etwa 2 cm tief in die Erde. Wie fühlt sie sich an?</p>
  <div class="seg ws-soil">${Object.entries(SOIL).map(([k, v]) => `<button type="button" class="seg-btn" data-soil="${k}" aria-pressed="false">${esc(v.label)}</button>`).join('')}</div>
  <p class="ws-hint" role="status"></p>`;

function bindSoilPick(scope, onPick) {
  scope.querySelectorAll('[data-soil]').forEach((b) => b.addEventListener('click', () => {
    scope.querySelectorAll('[data-soil]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    const hint = scope.querySelector('.ws-hint');
    hint.textContent = SOIL[b.dataset.soil].hint;
    hint.classList.toggle('is-water', b.dataset.soil === 'trocken');
    onPick(b.dataset.soil);
  }));
}

export function bindStartField(form) {
  const box = form.querySelector('.ws-field');
  if (!box) return () => ({ mode: 'date', date: '' });
  const state = { mode: box.querySelector('[data-ws="new"]').getAttribute('aria-pressed') === 'true' ? 'new' : 'date', soil: '' };
  box.querySelectorAll('[data-ws]').forEach((b) => b.addEventListener('click', () => {
    state.mode = b.dataset.ws;
    box.querySelectorAll('[data-ws]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    box.querySelectorAll('[data-ws-panel]').forEach((p) => { p.hidden = p.dataset.wsPanel !== state.mode; });
  }));
  bindSoilPick(box, (soil) => { state.soil = soil; });
  return () => ({ mode: state.mode, soil: state.soil, roots: !!form.wsRoots?.checked, date: form.lastWatered?.value || '' });
}

export function checkStart(ws, today) {
  if (ws.mode === 'new' && !SOIL[ws.soil]) return 'Wie fühlt sich die Erde an? Wähl trocken, leicht feucht oder nass.';
  if (ws.mode !== 'new' && ws.date && ws.date > today) return 'Das Datum „Zuletzt gegossen“ darf nicht in der Zukunft liegen.';
  return '';
}

export function newSettle(plant, species, ws, start) {
  const settle = { start, soil: ws.soil || '', roots: !!ws.roots, plan: null, done: {}, status: 'active', createdAt: Date.now() };
  if (!AI.hasKey()) settle.plan = basePlan(plant, species, settle);
  return settle;
}

// Gießstand am Start: echtes Gießen bei trockener Erde, sonst ein geschätzter Startwert
export function startEvents(plant, species, ws, today) {
  const ev = (date, extra) => ({ id: uid(), plantId: plant.id, type: 'water', date, note: '', photoId: null, createdAt: Date.now(), ...extra });
  if (ws.mode !== 'new') return ws.date ? [ev(ws.date, {})] : [];
  if (ws.soil === 'trocken') return [ev(today, { note: 'Nach dem Kauf angegossen' })];
  if (ws.soil === 'nass') return [ev(today, { estimated: true, note: 'Geschätzt: Erde beim Kauf nass' })];
  if (ws.soil === 'feucht') {
    // Leicht feucht: etwa zwei Drittel des Abstands sind schon vorbei, Gießen in ein paar Tagen
    const gap = Twin.applies(plant) ? Twin.gapFrom(plant, species, today) : intervalFor(plant, species, today);
    const back = Math.max(1, Math.round(gap * 0.65));
    return [ev(D.addDays(today, -back), { estimated: true, note: 'Geschätzt: Erde beim Kauf leicht feucht' })];
  }
  return [];
}

// ---------- Nachträglich starten, für Pflanzen, die schon eingetragen sind

export function canStart(plant, today) {
  if (!plant || plant.settle || plant.archived || plant.parentId || plant.fromSowing || plant.cutting) return false;
  const created = plant.createdAt ? D.toISO(new Date(plant.createdAt)) : null;
  return !!created && D.diffDays(created, today) <= 30;
}

export function openStartSheet(plant, species, events) {
  const today = D.todayISO();
  const created = plant.createdAt ? D.toISO(new Date(plant.createdAt)) : today;
  const hasWater = events.some((e) => e.type === 'water');
  sheet.innerHTML = `<form class="sheet-form settle-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Eingewöhnung starten</h2>
    <p class="sheet-sub">Für ${esc(plant.name)}: ein Plan für die ersten Wochen zum Abhaken.</p>
    <label class="field"><span>Gekauft am</span><input type="date" name="start" value="${created}" max="${today}"></label>
    ${hasWater ? '' : soilPickHtml()}
    <label class="check"><input type="checkbox" name="roots"><span>Unten wachsen Wurzeln aus dem Topf</span></label>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">Starten</button>
    </div>
  </form>`;
  const form = sheet.querySelector('form');
  let soil = '';
  bindSoilPick(form, (x) => { soil = x; });
  form.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const start = form.start.value || today;
    if (start > today) { err.textContent = 'Das Datum darf nicht in der Zukunft liegen.'; return; }
    if (!hasWater && !soil) { err.textContent = 'Wie fühlt sich die Erde an? Wähl trocken, leicht feucht oder nass.'; return; }
    const p = await db.get('plants', plant.id);
    if (!p) return;
    const ws = { mode: 'new', soil, roots: form.roots.checked };
    p.settle = newSettle(p, species, ws, start);
    await db.put('plants', p);
    if (!hasWater) for (const ev of startEvents(p, species, ws, today)) await db.put('events', ev);
    requestPersistence();
    sheet.close();
    toast('Eingewöhnung gestartet');
    render();
  });
  sheet.showModal();
}

// ---------- Karte auf der Pflanzenseite

const openDetails = new Set();
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function whenLabel(st, today) {
  if (st.auto) return `Umtopfen eingetragen am ${D.formatDayMonth(st.doneAt)}`;
  if (st.doneAt) return `Erledigt am ${D.formatDayMonth(st.doneAt)}`;
  const d = D.diffDays(today, st.date);
  if (d === 0) return 'Heute';
  if (d < 0) return `Seit ${-d} ${-d === 1 ? 'Tag' : 'Tagen'} dran`;
  return `${cap(D.relativeDue(d))}, ${D.formatShort(st.date)}`;
}

function stepHtml(st, today) {
  const done = !!st.doneAt;
  return `<li class="ss-item ${done ? 'is-done' : ''} ${!done && st.date <= today ? 'is-due' : ''}">
    <button type="button" class="guide-check settle-step" data-settle-step="${st.i}" aria-pressed="${done}" ${st.auto ? 'disabled' : ''}>
      <span class="gc-box">${icon.check}</span>
      <span class="ss-body">
        <span class="ss-title"><span class="ss-ic">${icon[KIND_ICON[st.kind]] || icon.leaf}</span>${esc(st.title)}</span>
        <span class="ss-text">${esc(st.text)}</span>
        <span class="ss-when">${esc(whenLabel(st, today))}</span>
      </span>
    </button>
    ${st.kind === 'umtopfen' && !done ? '<button type="button" class="link-btn small ss-log" data-settle-repot>Umtopfen eintragen</button>' : ''}
  </li>`;
}

const loadingHtml = `<div class="settle-loading" role="status"><span class="spinner small" aria-hidden="true"></span><span>Die KI schreibt deinen Plan für die ersten Wochen …</span></div>`;

export function card(plant, species, events, today) {
  if (!isActive(plant)) return '';
  const s = plant.settle;
  const head = (sub) => `<div class="settle-top">
      <span class="settle-ic">${icon.leaf}</span>
      <div class="settle-txt"><p class="settle-title">Eingewöhnung</p><p class="settle-sub">${esc(sub)}</p></div>
    </div>`;
  const day = Math.max(0, D.diffDays(s.start, today));
  if (!s.plan) {
    return `<section class="settle-card is-pending" id="settle-card">
      ${head(`Tag ${day + 1}, gekauft ${day === 0 ? 'heute' : `am ${D.formatDayMonth(s.start)}`}`)}
      <div class="settle-gen" data-settle-gen>${AI.hasKey() ? loadingHtml : ''}</div>
    </section>`;
  }
  const st = stateOf(plant, events, today);
  const n = st.steps.length;
  const p = s.plan;
  return `<section class="settle-card ${st.due.length ? 'has-due' : ''}" id="settle-card">
    ${head(st.all ? 'Alle Schritte erledigt' : `Tag ${Math.min(st.day + 1, st.len)} von ${st.len}`)}
    <div class="settle-progress"><div class="round-progress"><span style="--p:${(st.doneN / n).toFixed(3)}"></span></div><span class="settle-count">${st.doneN} von ${n}</span></div>
    ${p.summary ? `<p class="settle-sum">${esc(p.summary)}</p>` : ''}
    ${st.due.length ? `<div class="settle-now"><p class="settle-h">Jetzt dran</p><ul class="settle-steps">${st.due.map((x) => stepHtml(x, today)).join('')}</ul></div>` : ''}
    ${!st.due.length && st.next ? `<p class="settle-next">${icon.calendar}<span>Nächster Schritt ${esc(D.relativeDue(D.diffDays(today, st.next.date)))}: <b>${esc(st.next.title)}</b></span></p>` : ''}
    ${st.all ? `<p class="settle-fin">${icon.spark}<span>${esc(plant.name)} ist bei dir angekommen.</span></p>
      <button type="button" class="btn primary block" data-settle-finish>Eingewöhnung abschließen</button>` : ''}
    <details class="settle-more" data-settle-d="all" ${openDetails.has('all') ? 'open' : ''}>
      <summary><span>Alle Schritte</span><span class="crow-chev">${icon.chevDown}</span></summary>
      <ul class="settle-steps">${st.steps.map((x) => stepHtml(x, today)).join('')}</ul>
    </details>
    ${p.normal.length || p.warn.length ? `<details class="settle-more" data-settle-d="watch" ${openDetails.has('watch') ? 'open' : ''}>
      <summary><span>Was normal ist und wann du handeln solltest</span><span class="crow-chev">${icon.chevDown}</span></summary>
      ${p.normal.length ? `<p class="settle-h">Normal in den ersten Wochen</p><ul class="settle-list is-ok">${p.normal.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${p.warn.length ? `<p class="settle-h">Dann solltest du handeln</p><ul class="settle-list is-warn">${p.warn.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    </details>` : ''}
    ${st.steps.some((x) => !x.doneAt && x.date >= today) ? `<div class="settle-cal">
      <button type="button" class="btn ghost small-btn" data-settle-cal>${icon.calendar}<span>Erinnerungen in den Kalender</span></button>
      <button type="button" class="link-btn small" data-settle-cal-share>Klappt nicht? Als Datei teilen</button>
    </div>` : ''}
    <p class="settle-foot">${p.source === 'ki' ? `Von der KI für ${esc(plant.location ? `deinen Platz im Raum „${plant.location}“` : 'diese Pflanze')} geschrieben.` : 'Allgemeiner Plan.'}
      ${AI.hasKey() ? `<button type="button" class="link-btn small" data-settle-regen>${p.source === 'ki' ? 'Neu schreiben lassen' : 'Von der KI anpassen lassen'}</button>` : ''}
      ${st.all ? '' : '<button type="button" class="link-btn small" data-settle-stop>Eingewöhnung beenden</button>'}</p>
  </section>`;
}

export function bindCard(root, plant, species, events) {
  const box = root.querySelector('#settle-card');
  root.querySelector('[data-settle-start]')?.addEventListener('click', () => openStartSheet(plant, species, events));
  if (!box) return;
  const path = location.hash;
  const onPage = () => location.hash === path;

  const gen = box.querySelector('[data-settle-gen]');
  const runGen = () => {
    gen.innerHTML = loadingHtml;
    generate(plant, species).then(() => { if (onPage()) render(); }).catch((ex) => {
      if (!onPage()) return;
      gen.innerHTML = `<p class="settle-err">${esc(ex.message || 'Der Plan konnte nicht erstellt werden.')}</p>
        <div class="settle-err-actions">
          <button type="button" class="btn primary small-btn" data-settle-retry>${icon.refresh}<span>Nochmal versuchen</span></button>
          <button type="button" class="btn ghost small-btn" data-settle-base>Allgemeinen Plan nehmen</button>
        </div>`;
      gen.querySelector('[data-settle-retry]').addEventListener('click', runGen);
      gen.querySelector('[data-settle-base]').addEventListener('click', async () => { await useBasePlan(plant.id, species); render(); });
    });
  };
  if (gen) {
    if (AI.hasKey()) runGen();
    else useBasePlan(plant.id, species).then(render);
    return;
  }

  box.querySelectorAll('details[data-settle-d]').forEach((d) => d.addEventListener('toggle', () => {
    if (d.open) openDetails.add(d.dataset.settleD); else openDetails.delete(d.dataset.settleD);
  }));
  box.querySelectorAll('[data-settle-step]').forEach((b) => b.addEventListener('click', async () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.disabled = true;
    await toggleStep(plant.id, Number(b.dataset.settleStep), on);
    if (on) toast(`Erledigt${Progress.xpSuffix(5)}`);
    render();
  }));
  box.querySelectorAll('[data-settle-repot]').forEach((b) => b.addEventListener('click', () => openCareSheet(plant, 'repot')));
  // Offene Schritte ab heute als Termine mit Hinweis, zur Uhrzeit der Gieß-Erinnerung
  const calendar = async (mode) => {
    const today = D.todayISO();
    const open = stepsOf(plant, events).filter((x) => !x.doneAt && x.date >= today);
    if (!open.length) return;
    const time = Cal.getPrefs().time || '18:00';
    const res = await Cal.openIcs(Cal.settleIcs(plant, open, time), 'cultor-flora-eingewoehnung.ics', mode);
    if (res !== 'cancelled') toast(`${open.length} ${open.length === 1 ? 'Termin' : 'Termine'} für ${time} Uhr übergeben`);
  };
  box.querySelector('[data-settle-cal]')?.addEventListener('click', () => calendar('open'));
  box.querySelector('[data-settle-cal-share]')?.addEventListener('click', () => calendar('share'));
  box.querySelector('[data-settle-finish]')?.addEventListener('click', async () => {
    await finish(plant.id);
    toast(`${plant.name} ist eingewöhnt${Progress.xpSuffix(20)}`);
    render();
  });
  box.querySelector('[data-settle-stop]')?.addEventListener('click', async () => {
    const ok = await confirmBox('Eingewöhnung beenden? Der Plan verschwindet dann von der Startseite.', 'Beenden', 'danger', 'Weiter begleiten');
    if (!ok) return;
    await finish(plant.id);
    render();
  });
  box.querySelector('[data-settle-regen]')?.addEventListener('click', async () => {
    const p = await db.get('plants', plant.id);
    if (!p?.settle) return;
    p.settle = { ...p.settle, plan: null, done: {} };
    await db.put('plants', p);
    render();
  });
}

// ---------- Startseite

export function homeCard(plants, eventsByPlant, today) {
  const list = plants.filter(isActive).sort((a, b) => a.settle.start.localeCompare(b.settle.start) || a.name.localeCompare(b.name, 'de'));
  if (!list.length) return '';
  const rows = list.map((p) => {
    const day = Math.max(0, D.diffDays(p.settle.start, today));
    if (!p.settle.plan) {
      return `<li class="settle-row"><a class="settle-main" href="#/plant/${esc(p.id)}"><span class="settle-name">${esc(p.name)}</span><span class="settle-line">Tag ${day + 1}, ${isGenerating(p.id) ? 'der Plan wird geschrieben' : 'Plan noch nicht erstellt'}</span></a></li>`;
    }
    const st = stateOf(p, eventsByPlant.get(p.id) || [], today);
    const first = st.due[0];
    let line;
    if (first) line = `<span class="settle-line is-due">${esc(first.title)}${st.due.length > 1 ? ` und ${st.due.length - 1} mehr` : ''}</span>`;
    else if (st.next) line = `<span class="settle-line">${esc(cap(D.relativeDue(D.diffDays(today, st.next.date))))}: ${esc(st.next.title)}</span>`;
    else line = '<span class="settle-line">Alles erledigt, jetzt abschließen</span>';
    return `<li class="settle-row ${first ? 'is-due' : ''}">
      <a class="settle-main" href="#/plant/${esc(p.id)}">
        <span class="settle-name">${esc(p.name)}<small>Tag ${Math.min(st.day + 1, st.len)} von ${st.len}</small></span>
        ${line}
      </a>
      ${first ? `<button type="button" class="btn ghost small-btn" data-settle-home="${esc(p.id)}" data-i="${first.i}" aria-label="${esc(`${p.name}: ${first.title} erledigt`)}">${icon.check}<span>Erledigt</span></button>` : ''}
    </li>`;
  });
  return `<section class="block-sec settle-home">
    <div class="sec-head"><h2 class="sec-title">${icon.leaf}<span>Eingewöhnung</span></h2></div>
    <ul class="settle-rows">${rows.join('')}</ul>
  </section>`;
}

export function bindHome(root, data) {
  root.querySelectorAll('[data-settle-home]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    b.disabled = true;
    await toggleStep(b.dataset.settleHome, Number(b.dataset.i), true);
    toast(`Erledigt${Progress.xpSuffix(5)}`);
    render();
  }));
  // Fehlende Pläne im Hintergrund schreiben lassen, nach einem Fehler erst nach einer Pause wieder
  if (!AI.hasKey()) return;
  const path = location.hash;
  for (const p of data.plants) {
    if (isActive(p) && !p.settle.plan && !isGenerating(p.id) && Date.now() - (failedAt.get(p.id) || 0) > 10 * 60000) {
      generate(p, data.speciesById.get(p.speciesId))
        .then(() => { if (location.hash === path) render(); })
        .catch(() => { failedAt.set(p.id, Date.now()); });
    }
  }
}
const failedAt = new Map();

// ---------- Plan-Reiter: offene Schritte an ihrem Tag

export function planItems(plants, eventsByPlant, today) {
  const out = [];
  for (const p of plants) {
    if (!isActive(p) || !p.settle.plan) continue;
    for (const st of stepsOf(p, eventsByPlant.get(p.id) || [])) {
      if (st.doneAt) continue;
      out.push({ iso: st.date < today ? today : st.date, plant: p, title: st.title, kind: st.kind, late: st.date < today });
    }
  }
  return out;
}
