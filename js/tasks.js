// Aufgaben, die gerade wirklich anstehen. Keine festen Wochenaufgaben:
// Fortschrittsfoto einmal im Monat, Gesundheitscheck alle 30 Tage, Abstauben alle 4 Wochen,
// Düngen nur in der Düngesaison und nicht kurz nach dem Umtopfen.
import { db, uid, requestPersistence } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import * as AI from './ai.js';
import * as Cut from './cuttings.js';
import * as Settle from './settle.js';
import { app, esc, go, loadAll, topBar, toast, render, openCareSheet, openCheckSheet } from './app.js';
import { computeProgress, isDue, TASK_RULES, gameOn, xpSuffix } from './progress.js';

const KINDS = {
  photo: { label: 'Fortschrittsfoto', icon: 'camera', verb: 'Foto machen', why: 'Einmal im Monat, damit du Wachstum vergleichen kannst' },
  check: { label: 'Gesundheitscheck', icon: 'pulse', verb: 'Check starten', why: 'Alle 30 Tage, damit Probleme früh auffallen' },
  fertilize: { label: 'Düngen', icon: 'bottle', verb: 'Eintragen', why: 'In der Düngesaison etwa alle 4 Wochen' },
  clean: { label: 'Blätter abstauben', icon: 'mist', verb: 'Erledigt', why: 'Alle 4 Wochen, staubige Blätter bekommen weniger Licht' },
};
const ORDER = ['check', 'fertilize', 'photo', 'clean'];

// Welche Aufgaben überhaupt erscheinen: in den Einstellungen abschaltbar
const OFF_KEY = 'pflanzen.tasksOff';
export const TASK_KINDS = ORDER.map((k) => [k, KINDS[k].label]);
export function tasksOff() {
  try { const v = JSON.parse(localStorage.getItem(OFF_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function setTaskOn(kind, on) {
  const off = new Set(tasksOff());
  if (on) off.delete(kind); else off.add(kind);
  try { localStorage.setItem(OFF_KEY, JSON.stringify([...off])); } catch { /* egal */ }
}

export function computeTasks(data, pr, today) {
  const tasks = [];
  const hasKey = AI.hasKey();
  const month = Number(today.slice(5, 7));
  const off = new Set(tasksOff());
  for (const r of pr.perPlant) {
    const p = r.plant;
    if (p.archived) continue;
    const sp = data.speciesById.get(p.speciesId);
    // Ohne Steckbrief noch keine Aufgaben, sonst wird eine eingefügte Liste sofort zur Hausaufgabe
    if (sp?.incomplete && !p.customSummer) continue;
    const start = r.facts.start;
    const cutting = Cut.isActiveCutting(p);
    const add = (kind) => { if (!off.has(kind)) tasks.push({ id: `${kind}-${p.id}`, kind, plant: p, xp: TASK_RULES[kind].xp, ...KINDS[kind] }); };
    if (hasKey && isDue('check', { last: r.last.check, start, date: today })) add('check');
    if (isDue('photo', { last: r.last.photo, start, date: today })) add('photo');
    if (!cutting && isDue('clean', { last: r.last.clean, start, date: today })) add('clean');
    const inSeason = (sp?.fertilizeMonths || []).includes(month);
    const paused = (p.fertilizePauseUntil && p.fertilizePauseUntil >= today) || (r.last.repot && D.diffDays(r.last.repot, today) < 42) || Settle.fertilizePaused(p, today);
    if (!cutting && inSeason && !paused && isDue('fertilize', { last: r.last.fertilize, start, date: today })) add('fertilize');
  }
  return tasks.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.plant.name.localeCompare(b.plant.name, 'de'));
}

// Wann Aufgaben in den nächsten Tagen fällig werden, für den Plan-Reiter. Fällige stehen auf heute.
export function upcoming(data, pr, today, end) {
  const out = [];
  const hasKey = AI.hasKey();
  const off = new Set(tasksOff());
  const fertOk = (p, sp, r, iso) => (sp?.fertilizeMonths || []).includes(Number(iso.slice(5, 7)))
    && !(p.fertilizePauseUntil && p.fertilizePauseUntil >= iso)
    && !(r.last.repot && D.diffDays(r.last.repot, iso) < 42)
    && !Settle.fertilizePaused(p, iso);
  for (const r of pr.perPlant) {
    const p = r.plant;
    if (p.archived) continue;
    const sp = data.speciesById.get(p.speciesId);
    // Ohne Steckbrief noch keine Aufgaben, sonst wird eine eingefügte Liste sofort zur Hausaufgabe
    if (sp?.incomplete && !p.customSummer) continue;
    const start = r.facts.start;
    const cutting = Cut.isActiveCutting(p);
    const next = (kind) => {
      const rule = TASK_RULES[kind];
      const d = r.last[kind] ? D.addDays(r.last[kind], rule.every) : D.addDays(start, rule.first);
      return d < today ? today : d;
    };
    const push = (kind, iso) => { if (iso <= end && !off.has(kind)) out.push({ iso, kind, plant: p, ...KINDS[kind] }); };
    if (hasKey) push('check', next('check'));
    push('photo', next('photo'));
    if (!cutting) push('clean', next('clean'));
    if (!cutting) {
      // Erster Tag ab Fälligkeit, an dem Düngen auch erlaubt ist
      for (let d = next('fertilize'); d <= end; d = D.addDays(d, 1)) {
        if (fertOk(p, sp, r, d)) { push('fertilize', d); break; }
      }
    }
  }
  return out;
}

async function markClean(plantIds) {
  const today = D.todayISO();
  let i = 0;
  for (const id of plantIds) {
    await db.put('events', { id: uid(), plantId: id, type: 'clean', date: today, note: '', photoId: null, createdAt: Date.now() + (i += 1) });
  }
  requestPersistence();
}

export async function runTask(kind, plantId) {
  const plant = await db.get('plants', plantId);
  if (!plant) return;
  if (kind === 'check') openCheckSheet(plant);
  else if (kind === 'fertilize') openCareSheet(plant, 'fertilize');
  else if (kind === 'photo') go(`/plant/${plant.id}/photos?add=1`);
  else if (kind === 'clean') {
    await markClean([plant.id]);
    toast(`Abgestaubt: ${plant.name}${xpSuffix(TASK_RULES.clean.xp + 5)}`);
    render();
  }
}

// Kurze Karte auf der Startseite
export function tasksCard(tasks) {
  if (!tasks.length) return '';
  // Vorschau gemischt: erst je eine Aufgabe pro Art, dann auffüllen
  const top = [];
  for (const k of ORDER) { const t = tasks.find((x) => x.kind === k); if (t) top.push(t); }
  for (const t of tasks) if (top.length < 3 && !top.includes(t)) top.push(t);
  top.splice(3);
  return `<section class="task-card">
    <a class="task-head" href="#/tasks"><span><b>Als Nächstes</b></span>${tasks.length > top.length ? `<span class="task-all">Alle ${tasks.length}</span>` : ''}${icon.chevron}</a>
    <ul class="task-mini">${top.map((t) => `<li>
      <span class="tm-ic">${icon[t.icon]}</span>
      <span class="tm-t">${esc(t.label)}<small>${esc(t.plant.name)}</small></span>
      <button type="button" class="tm-btn" data-task="${t.kind}" data-plant="${esc(t.plant.id)}">${t.kind === 'clean' ? icon.check : esc(t.verb)}<span class="visually-hidden"> ${esc(t.label)} ${esc(t.plant.name)}</span></button>
    </li>`).join('')}</ul>
  </section>`;
}

export function bindTaskButtons(root) {
  root.querySelectorAll('[data-task]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    runTask(b.dataset.task, b.dataset.plant);
  }));
}

export async function viewTasks() {
  const data = await loadAll();
  const today = D.todayISO();
  const pr = computeProgress(data, today);
  const tasks = computeTasks(data, pr, today);
  const groups = ORDER.map((k) => [k, tasks.filter((t) => t.kind === k)]).filter(([, ts]) => ts.length);

  const html = topBar({ backTo: '/', backLabel: 'Pflanzen', title: 'Aufgaben' })
    + `<p class="muted small sec-note">Aufgaben erscheinen nur, wenn sie anstehen. Was du nicht brauchst, schaltest du in den <a class="text-link" href="#/settings?open=game">Einstellungen</a> ab.</p>`
    + (groups.length ? groups.map(([k, ts]) => `<section class="block-sec task-group">
      <div class="sec-head"><h2 class="sec-title">${icon[KINDS[k].icon]}${esc(KINDS[k].label)}</h2>${k === 'clean' && ts.length > 1 ? `<button type="button" class="text-link link-btn" id="clean-all">Alle erledigt</button>` : ''}</div>
      <p class="muted small sec-note">${esc(KINDS[k].why)}</p>
      <ul class="task-list">${ts.map((t) => `<li>
        <a class="tl-plant" href="#/plant/${esc(t.plant.id)}">${esc(t.plant.name)}</a>
        ${gameOn() ? `<span class="tl-xp">+${t.xp}</span>` : ''}
        <button type="button" class="btn ${k === 'clean' ? 'ghost' : 'primary'} small-btn" data-task="${k}" data-plant="${esc(t.plant.id)}">${k === 'clean' ? icon.check : ''}<span>${esc(t.verb)}</span></button>
      </li>`).join('')}</ul>
    </section>`).join('')
      : `<div class="empty"><p>Gerade steht nichts an. Neue Aufgaben kommen von allein, sobald etwas fällig wird.</p></div>`);

  return {
    html,
    title: 'Aufgaben',
    bind() {
      bindTaskButtons(app);
      app.querySelector('#clean-all')?.addEventListener('click', async () => {
        const ids = tasks.filter((t) => t.kind === 'clean').map((t) => t.plant.id);
        await markClean(ids);
        toast(`${ids.length} Pflanzen abgestaubt`);
        render();
      });
    },
  };
}
