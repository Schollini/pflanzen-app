// Fragen an die KI: Fenster vom schwebenden Knopf „Fragen“ auf der Pflanzenseite und bei einer Aussaat.
// Ein Ziel (target) sagt, woher die gespeicherten Fragen kommen und wen die KI fragt:
//   load()                         frischer Datensatz mit name und qa
//   save(rec)                      Datensatz mit neuer qa-Liste speichern
//   ask(rec, question, photoBlob)  Antwort der KI { answer, steps, followUps, usedModel, fallbackFrom }
//   note(rec, q)                   wahlweise: Antwort als Notiz ablegen (nur bei Pflanzen)
//   defaults                       Vorschläge, solange es keine Folgefragen gibt
import { uid } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import * as AI from './ai.js';
import { esc, toast, confirmBox, photoPicker, bindPhotoPicker, sheet, go } from './app.js';

export const PLANT_QUESTIONS = [
  'Wie bekomme ich mehr neue Blätter?',
  'Warum bekommt sie braune Spitzen?',
  'Wann sollte ich sie umtopfen?',
];

const qaCard = (q, notes) => `<article class="qa" data-qa="${esc(q.id)}">
  <p class="qa-q">${esc(q.q)}</p>
  <p class="qa-a">${esc(q.a)}</p>
  ${q.steps?.length ? `<ol class="steps">${q.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
  <div class="qa-foot">
    <span class="muted small">${esc(D.formatFull(q.date))}${q.withPhoto ? ', mit Foto' : ''}</span>
    <span class="qa-actions">
      ${notes ? `<button type="button" class="link-btn small" data-note="${esc(q.id)}">${q.saved ? 'In Notizen' : 'Als Notiz speichern'}</button>` : ''}
      <button type="button" class="icon-btn" data-del-qa="${esc(q.id)}" aria-label="Frage löschen">${icon.trash}</button>
    </span>
  </div>
</article>`;

export function askFormHtml({ name, qa = [], defaults = PLANT_QUESTIONS, notes = true }) {
  if (!AI.hasKey()) return '<p class="muted panel-note">Für Fragen an die KI brauchst du den KI-Schlüssel unter „Einstellungen“.</p>';
  const suggestions = qa[0]?.followUps?.length ? qa[0].followUps : defaults;
  return `<form class="ask-form" id="ask-form" novalidate>
      <label class="field"><span class="visually-hidden">Deine Frage</span>
        <textarea name="q" rows="2" placeholder="Frag etwas zu ${esc(name)}"></textarea>
      </label>
      <div class="seg ask-suggest">${suggestions.map((s) => `<button type="button" class="seg-btn" data-suggest="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <details class="why ask-photo"><summary>Foto mitschicken</summary>${photoPicker('qphoto', 'Foto hinzufügen')}</details>
      <p class="form-error" role="alert"></p>
      <button type="submit" class="btn primary block">${icon.spark}<span>Fragen</span></button>
    </form>
    <div id="ask-answers">${qa.map((q) => qaCard(q, notes)).join('')}</div>`;
}

export function bindAsk(root, target, rerender) {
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
      const rec = await target.load();
      const res = await target.ask(rec, question, ph.blobs ? ph.blobs.full : null);
      const entry = { id: uid(), q: question, a: res.answer, steps: res.steps, followUps: res.followUps, date: D.todayISO(), withPhoto: !!ph.blobs };
      // Erst nach der Antwort frisch lesen: in der Zwischenzeit kann sich der Datensatz geändert haben
      const fresh = (await target.load()) || rec;
      fresh.qa = [entry, ...(fresh.qa || [])].slice(0, 20);
      await target.save(fresh);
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
    if (!target.note) return;
    const rec = await target.load();
    const q = (rec.qa || []).find((x) => x.id === b.dataset.note);
    if (!q || q.saved) return;
    target.note(rec, q);
    q.saved = true;
    await target.save(rec);
    toast('In den Notizen gespeichert');
    rerender();
  }));

  root.querySelectorAll('[data-del-qa]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmBox('Diese Frage und Antwort löschen?', 'Löschen');
    if (!ok) return;
    const rec = await target.load();
    rec.qa = (rec.qa || []).filter((x) => x.id !== b.dataset.delQa);
    await target.save(rec);
    rerender();
  }));
}

// Das Fenster. onChange läuft beim Schließen, wenn sich etwas geändert hat (Zahl am Knopf).
let dirty = false;
export async function openAsk(target, onChange) {
  const rec = await target.load();
  if (!rec) return;
  sheet.innerHTML = `<div class="sheet-form ask-sheet">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Frag etwas zu ${esc(rec.name)}</h2>
    ${askFormHtml({ name: rec.name, qa: rec.qa || [], defaults: target.defaults, notes: !!target.note })}
    <div class="sheet-actions ${AI.hasKey() ? 'single' : ''}">
      ${AI.hasKey() ? '' : '<button type="button" class="btn primary" data-ai-setup>KI einrichten</button>'}
      <button type="button" class="btn ghost" data-close>Schließen</button>
    </div>
  </div>`;
  sheet.querySelector('[data-close]').addEventListener('click', () => sheet.close());
  sheet.querySelector('[data-ai-setup]')?.addEventListener('click', () => { sheet.close(); go('/settings?open=ai'); });
  bindAsk(sheet, target, () => { dirty = true; openAsk(target, onChange); });
  if (!sheet.open) {
    dirty = false;
    sheet.addEventListener('close', () => { if (dirty) { dirty = false; onChange(); } }, { once: true });
    sheet.showModal();
  }
}

// Knopf „Fragen“ mit der Zahl gespeicherter Antworten
export const askButton = (count, id = 'ask-fab') => `<button type="button" class="terms-fab ask-fab" id="${id}" aria-haspopup="dialog">${icon.spark}<span>Fragen</span>${count ? `<span class="tf-n" aria-label="${count} gespeicherte Antworten">${count}</span>` : ''}</button>`;
