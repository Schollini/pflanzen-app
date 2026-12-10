// Kurze Willkommens-Tour beim ersten Start, später über die Einstellungen erneut aufrufbar.
import { icon } from './icons.js';
import { emptyArt } from './art.js';
import * as AI from './ai.js';
import { go } from './app.js';

const DONE_KEY = 'pflanzen.tourDone';

export function tourDone() {
  try { return !!localStorage.getItem(DONE_KEY); } catch { return true; }
}
function markDone() {
  try { localStorage.setItem(DONE_KEY, String(Date.now())); } catch { /* egal */ }
}

const gaugeArt = `<div class="tour-gauge"><span class="gauge is-ok" style="--fill:.35"><i></i></span><span class="tour-tap">${icon.drop}</span></div>`;

function cards() {
  const hasKey = AI.hasKey();
  // Nur das Nötigste. Alles andere erklärt die App dort, wo man es zum ersten Mal braucht.
  return [
    {
      art: `<div class="tour-art">${emptyArt}</div>`,
      title: 'Willkommen bei Pflanzpate',
      text: 'Pflanzpate sagt dir, wann jede Pflanze Wasser braucht. Deine Daten bleiben auf diesem iPhone.',
    },
    {
      art: `<div class="tour-icon">${icon.camera}</div>`,
      title: 'Pflanze hinzufügen',
      text: 'Fotografier deine Pflanze. Die KI erkennt die Art und macht dir einen Pflegeplan.',
      action: hasKey ? null : { label: 'KI einrichten', run: () => go('/settings?open=ai') },
      note: hasKey ? '' : 'Dafür brauchst du einen kostenlosen Schlüssel. Ohne geht es auch, dann gibst du die Art selbst ein.',
    },
    {
      art: gaugeArt,
      title: 'Gießen eintragen',
      text: 'Der Wasserstand neben jeder Pflanze leert sich bis zum nächsten Gießtag. Tipp darauf, wenn du gegossen hast.',
    },
  ];
}

export function startTour() {
  const dlg = document.getElementById('tour');
  if (!dlg || dlg.open) return;
  const list = cards();
  let i = 0;

  const close = () => { markDone(); dlg.close(); };

  const show = () => {
    const c = list[i];
    const last = i === list.length - 1;
    dlg.innerHTML = `<div class="tour-card">
      <button type="button" class="tour-skip" data-skip>${last ? '' : 'Überspringen'}</button>
      ${c.art}
      <h2 class="tour-title" tabindex="-1" autofocus>${c.title}</h2>
      <p class="tour-text">${c.text}</p>
      ${c.note ? `<p class="tour-note">${c.note}</p>` : ''}
      <div class="tour-dots" aria-label="Schritt ${i + 1} von ${list.length}">${list.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</div>
      <div class="tour-actions ${c.action ? 'two' : ''}">
        ${c.action ? `<button type="button" class="btn primary" data-action>${c.action.label}</button>` : ''}
        <button type="button" class="btn ${c.action ? 'ghost' : 'primary'}" data-next>${last ? 'Los geht’s' : c.action ? 'Später' : 'Weiter'}</button>
      </div>
    </div>`;
    dlg.querySelector('[data-skip]').addEventListener('click', close);
    dlg.querySelector('[data-next]').addEventListener('click', () => {
      if (last) { close(); return; }
      i += 1;
      show();
    });
    dlg.querySelector('.tour-title').focus();
    dlg.querySelector('[data-action]')?.addEventListener('click', () => { close(); c.action.run(); });
  };

  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); }, { once: true });
  show();
  dlg.showModal();
}
