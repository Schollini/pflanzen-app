// Ableger-Tracker: Stecklinge als eigene Pflanzen mit Stadien.
import { db, uid, requestPersistence } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import { esc, go, toast, photoPicker, bindPhotoPicker, savePhoto, segRow } from './app.js';

export const STAGES = {
  wasser: 'Im Wasser',
  substrat: 'In Anzuchterde',
  bewurzelt: 'Bewurzelt',
  fertig: 'Eingetopft',
};

const HINTS = {
  wasser: 'Wasser alle 5 bis 7 Tage wechseln, hell ohne direkte Sonne. Wurzeln zeigen sich meist nach 2 bis 6 Wochen.',
  substrat: 'Erde gleichmäßig feucht halten, nicht nass. Eine Haube aus Folie oder ein Glas hält die Luftfeuchte hoch.',
  bewurzelt: 'Sind die Wurzeln 3 bis 5 cm lang oder treibt der Ableger neu aus, in einen kleinen Topf mit lockerer Erde setzen.',
};

export const isActiveCutting = (p) => !!(p?.cutting && p.cutting.stage !== 'fertig');
export const inWater = (p) => isActiveCutting(p) && p.cutting.stage === 'wasser';

// Pflegeabstand für Ableger: Wasser wechseln oder feucht halten
export function cuttingInterval(p) {
  if (!isActiveCutting(p)) return null;
  return { wasser: 7, substrat: 3, bewurzelt: 4 }[p.cutting.stage] || null;
}

const path = (c) => [c.start || 'wasser', 'bewurzelt', 'fertig'];

// Tipp zum Stadium: aus der Ableger-Anleitung der Art, sonst allgemein
function hintFor(stage, species) {
  const st = species?.propGuide?.stages || {};
  return { wasser: st.wasser, substrat: st.erde, bewurzelt: st.bewurzelt }[stage] || HINTS[stage] || '';
}

export function cuttingCard(plant, parent, today, species = null) {
  const c = plant.cutting;
  if (!c) return '';
  const steps = path(c);
  const idx = Math.max(0, steps.indexOf(c.stage));
  const days = D.diffDays(c.startedAt, today);
  const next = steps[idx + 1];
  return `<section class="cutting-card">
    <div class="cutting-top">
      <p class="cutting-title">${icon.scissors}<span>Ableger${parent ? ` von <a href="#/plant/${esc(parent.id)}">${esc(parent.name)}</a>` : ''}</span></p>
      <span class="muted small">seit ${days === 0 ? 'heute' : `${days} ${days === 1 ? 'Tag' : 'Tagen'}`}</span>
    </div>
    <ol class="stepper">${steps.map((k, i) => `<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}"><span class="dot"></span><span>${esc(STAGES[k])}</span></li>`).join('')}</ol>
    ${hintFor(c.stage, species) ? `<p class="cutting-hint">${esc(hintFor(c.stage, species))}</p>` : ''}
    ${next ? `<button type="button" class="btn ghost block" id="cutting-next" data-next="${next}">${icon.check}<span>Weiter: ${esc(STAGES[next])}</span></button>` : ''}
  </section>`;
}

export function bindCuttingCard(root, plant, rerender) {
  const btn = root.querySelector('#cutting-next');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const fresh = await db.get('plants', plant.id);
    const stage = btn.dataset.next;
    const today = D.todayISO();
    fresh.cutting = { ...fresh.cutting, stage, history: [...(fresh.cutting.history || []), { stage, date: today }] };
    await db.put('plants', fresh);
    await db.put('events', { id: uid(), plantId: fresh.id, type: 'stage', stage, stageLabel: STAGES[stage], date: today, note: '', photoId: null, createdAt: Date.now() });
    toast(stage === 'fertig' ? `${fresh.name} ist jetzt eine eigene Pflanze` : `Stadium: ${STAGES[stage]}`);
    rerender();
  });
}

export function childrenList(children) {
  if (!children.length) return '';
  return `<div class="children">
    <p class="steps-title">Ableger</p>
    <ul>${children.map((c) => `<li><a href="#/plant/${esc(c.id)}">${esc(c.name)}</a><span>${esc(STAGES[c.cutting?.stage] || '')}</span></li>`).join('')}</ul>
  </div>`;
}

export function openCuttingSheet(sheet, parent, { start: startIn = 'wasser', onCreated = null } = {}) {
  const today = D.todayISO();
  let start = startIn === 'substrat' ? 'substrat' : 'wasser';
  sheet.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Ableger anlegen</h2>
    <p class="sheet-sub">von ${esc(parent.name)}</p>
    <label class="field"><span>Name</span><input name="name" value="${esc(`Ableger von ${parent.name}`)}" autocomplete="off"></label>
    <fieldset class="seg-group"><legend>Start</legend>${segRow('start', [['Im Wasser', 'wasser'], ['In Anzuchterde', 'substrat']], start)}</fieldset>
    <label class="field"><span>Datum</span><input type="date" name="date" value="${today}" max="${today}"></label>
    ${photoPicker('aphoto', 'Foto hinzufügen')}
    <label class="field"><span>Notiz <em>optional</em></span><textarea name="note" rows="2" placeholder="z. B. Kopfsteckling mit zwei Knoten"></textarea></label>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">Ableger anlegen</button>
    </div>
  </form>`;
  const form = sheet.querySelector('form');
  const picker = bindPhotoPicker(sheet, 'aphoto');
  sheet.querySelectorAll('[data-seg="start"]').forEach((b) => b.addEventListener('click', () => {
    start = b.dataset.v;
    sheet.querySelectorAll('[data-seg="start"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === start)));
  }));
  const close = () => { picker.cleanup(); sheet.close(); };
  form.querySelector('[data-cancel]').addEventListener('click', close);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const name = form.name.value.trim();
    const date = form.date.value || today;
    if (!name) { err.textContent = 'Gib dem Ableger einen Namen.'; return; }
    if (date > today) { err.textContent = 'Das Datum darf nicht in der Zukunft liegen.'; return; }
    const ph = await picker.result();
    const child = {
      id: uid(),
      createdAt: Date.now(),
      name,
      speciesId: parent.speciesId,
      location: parent.location || '',
      photoId: await savePhoto(ph.blobs),
      parentId: parent.id,
      cutting: { start, stage: start, startedAt: date, history: [{ stage: start, date }] },
      notes: form.note.value.trim(),
      customSummer: null,
      customWinter: null,
    };
    await db.put('plants', child);
    await db.put('events', { id: uid(), plantId: child.id, type: 'water', date, note: start === 'wasser' ? 'Ins Wasser gestellt' : 'Eingesetzt und angegossen', photoId: null, createdAt: Date.now() });
    await db.put('events', { id: uid(), plantId: parent.id, type: 'propagate', childId: child.id, childName: name, date, note: '', photoId: null, createdAt: Date.now() });
    requestPersistence();
    onCreated?.(child);
    close();
    toast(`${name} angelegt`);
    go(`/plant/${child.id}`);
  });
  sheet.showModal();
}
