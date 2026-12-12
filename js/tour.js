// Kurze Willkommens-Tour beim ersten Start, später über die Einstellungen erneut aufrufbar.
import { icon } from './icons.js';
import { emptyArt } from './art.js';
import * as AI from './ai.js';
import { go } from './app.js';
import * as Mode from './mode.js';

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
      title: 'Willkommen bei Cultor Flora',
      text: 'Cultor Flora sagt dir, wann jede Pflanze Wasser braucht. Deine Daten bleiben auf diesem iPhone.',
      // Nur beim allerersten Start: Einsteiger sehen erst mal nur das Wichtigste
      choice: Mode.askable(),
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
    {
      art: `<div class="tour-icon tour-me">${icon.user}</div>`,
      title: 'Dein Profil',
      text: 'Tipp auf „Pflanzen“ oben rechts auf dein Profilbild. Nur dort findest du dein Profil, deine Sammlung und die Einstellungen.',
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
      ${c.choice ? '<p class="tour-q">Bist du neu bei Pflanzen?</p>' : ''}
      <div class="tour-dots" aria-label="Schritt ${i + 1} von ${list.length}">${list.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</div>
      ${c.choice ? `<div class="tour-actions two">
        <button type="button" class="btn primary" data-next data-mode="simple">Ja, ich bin neu</button>
        <button type="button" class="btn ghost" data-mode="pro">Nein, ich kenne mich aus</button>
      </div>
      <p class="tour-note">Umstellen geht jederzeit in den Einstellungen.</p>` : `<div class="tour-actions ${c.action ? 'two' : ''}">
        ${c.action ? `<button type="button" class="btn primary" data-action>${c.action.label}</button>` : ''}
        <button type="button" class="btn ${c.action ? 'ghost' : 'primary'}" data-next>${last ? 'Los geht’s' : c.action ? 'Später' : 'Weiter'}</button>
      </div>`}
    </div>`;
    dlg.querySelector('[data-skip]').addEventListener('click', close);
    dlg.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => Mode.setMode(b.dataset.mode)));
    dlg.querySelector('[data-mode="pro"]')?.addEventListener('click', () => { i += 1; show(); });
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
