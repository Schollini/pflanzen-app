// Fragen zu einer Pflanze an die KI: Fenster vom schwebenden Knopf „Fragen“ auf der Pflanzenseite.
import { db, uid } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import * as AI from './ai.js';
import { esc, toast, confirmBox, photoPicker, bindPhotoPicker } from './app.js';

const DEFAULT_QUESTIONS = [
  'Wie bekomme ich mehr neue Blätter?',
  'Warum bekommt sie braune Spitzen?',
  'Wann sollte ich sie umtopfen?',
];

const qaCard = (q) => `<article class="qa" data-qa="${esc(q.id)}">
  <p class="qa-q">${esc(q.q)}</p>
  <p class="qa-a">${esc(q.a)}</p>
  ${q.steps?.length ? `<ol class="steps">${q.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
  <div class="qa-foot">
    <span class="muted small">${esc(D.formatFull(q.date))}${q.withPhoto ? ', mit Foto' : ''}</span>
    <span class="qa-actions">
      <button type="button" class="link-btn small" data-note="${esc(q.id)}">${q.saved ? 'In Notizen' : 'Als Notiz speichern'}</button>
      <button type="button" class="icon-btn" data-del-qa="${esc(q.id)}" aria-label="Frage löschen">${icon.trash}</button>
    </span>
  </div>
</article>`;

export function askPanelHtml(plant) {
  if (!AI.hasKey()) return '<p class="muted panel-note">Für Fragen an die KI brauchst du den KI-Schlüssel unter „Einstellungen“.</p>';
  const qa = plant.qa || [];
  const suggestions = qa[0]?.followUps?.length ? qa[0].followUps : DEFAULT_QUESTIONS;
  return `<form class="ask-form" id="ask-form" novalidate>
      <label class="field"><span class="visually-hidden">Deine Frage</span>
        <textarea name="q" rows="2" placeholder="Frag etwas zu ${esc(plant.name)}"></textarea>
      </label>
      <div class="seg ask-suggest">${suggestions.map((s) => `<button type="button" class="seg-btn" data-suggest="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <details class="why ask-photo"><summary>Foto mitschicken</summary>${photoPicker('qphoto', 'Foto hinzufügen')}</details>
      <p class="form-error" role="alert"></p>
      <button type="submit" class="btn primary block">${icon.spark}<span>Fragen</span></button>
    </form>
    <div id="ask-answers">${qa.map(qaCard).join('')}</div>`;
}

export function bindAskPanel(root, plant, species, events, rerender, { brief = false } = {}) {
  const form = root.querySelector('#ask-form');
  if (!form) return;
  const picker = bindPhotoPicker(root, 'qphoto');
  root.querySelectorAll('[data-suggest]').forEach((b) => b.addEventListener('click', () => {
    form.q.value = b.dataset.suggest;
    form.q.focus();
  }));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const question = form.q.value.trim();
    if (!question) { err.textContent = 'Schreib zuerst eine Frage.'; form.q.focus(); return; }
    err.textContent = '';
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    const answers = root.querySelector('#ask-answers');
    const wait = document.createElement('div');
    wait.className = 'qa qa-wait';
    wait.innerHTML = `<p class="qa-q">${esc(question)}</p><div class="advice-loading" role="status"><span class="spinner" aria-hidden="true"></span><p>Die KI denkt nach …</p></div>`;
    answers.prepend(wait);
    try {
      const ph = await picker.result();
      const fresh = await db.get('plants', plant.id);
      const res = await AI.askPlant({
        plant: fresh, species, history: events, question, photoBlob: ph.blobs ? ph.blobs.full : null, previous: fresh.qa || [], brief,
      });
      const entry = { id: uid(), q: question, a: res.answer, steps: res.steps, followUps: res.followUps, date: D.todayISO(), withPhoto: !!ph.blobs };
      fresh.qa = [entry, ...(fresh.qa || [])].slice(0, 20);
      await db.put('plants', fresh);
      picker.cleanup();
      if (res.fallbackFrom) toast(`${AI.modelName(res.fallbackFrom)} war nicht erreichbar, ${AI.modelName(res.usedModel)} hat übernommen.`);
      rerender();
    } catch (ex) {
      wait.remove();
      err.textContent = ex.message;
      submit.disabled = false;
    }
  });

  root.querySelectorAll('[data-note]').forEach((b) => b.addEventListener('click', async () => {
    const fresh = await db.get('plants', plant.id);
    const q = (fresh.qa || []).find((x) => x.id === b.dataset.note);
    if (!q || q.saved) return;
    const note = `${D.formatFull(q.date)}: ${q.q}\n${q.a}${q.steps?.length ? `\n${q.steps.map((s) => `- ${s}`).join('\n')}` : ''}`;
    fresh.notes = fresh.notes ? `${fresh.notes}\n\n${note}` : note;
    q.saved = true;
    await db.put('plants', fresh);
    toast('In den Notizen gespeichert');
    rerender();
  }));

  root.querySelectorAll('[data-del-qa]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmBox('Diese Frage und Antwort löschen?', 'Löschen');
    if (!ok) return;
    const fresh = await db.get('plants', plant.id);
    fresh.qa = (fresh.qa || []).filter((x) => x.id !== b.dataset.delQa);
    await db.put('plants', fresh);
    rerender();
  }));
}
