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
  return [
    {
      art: `<div class="tour-art">${emptyArt}</div>`,
      title: 'Willkommen bei Pflanzpate',
      text: 'Dein Pflanzen-Tagebuch: Gießplan, Pflege und Tipps für jede einzelne Pflanze. Deine Daten bleiben auf diesem iPhone.',
    },
    {
      art: `<div class="tour-icon">${icon.scan}</div>`,
      title: 'KI einrichten',
      text: hasKey
        ? 'Erkennung per Foto, Gesundheitschecks und Fragen laufen über Google Gemini. Dein Schlüssel ist schon eingetragen, du kannst direkt loslegen.'
        : 'Erkennung per Foto, Gesundheitschecks und Fragen laufen über Google Gemini. Dafür brauchst du einmalig einen kostenlosen Schlüssel von Google AI Studio. Er bleibt nur auf deinem iPhone, das Einrichten dauert etwa zwei Minuten.',
      action: hasKey ? null : { label: 'Jetzt einrichten', run: () => go('/settings?open=ai') },
      note: hasKey ? '' : 'Ohne Schlüssel funktionieren Gießplan, Erinnerung und Sicherung trotzdem.',
    },
    {
      art: `<div class="tour-icon">${icon.camera}</div>`,
      title: 'Pflanze hinzufügen',
      text: 'Tipp oben rechts auf das Plus und fotografier deine Pflanze. Die KI erkennt die Art und stellt einen Pflegeplan zusammen. Liegt sie falsch, gibst du die Art selbst an. Ist die Pflanze frisch gekauft, wähl beim Gießen „Frisch gekauft“: Dann begleitet dich ein Plan durch die ersten Wochen.',
    },
    {
      art: gaugeArt,
      title: 'Gießen eintragen',
      text: 'Der Wasserstand neben jeder Pflanze leert sich bis zum nächsten Gießtermin. Tipp darauf, wenn du gegossen hast. Sind mehrere fällig, führt dich die Gießrunde nacheinander durch alle.',
    },
    {
      art: `<div class="tour-icon">${icon.cloud}</div>`,
      title: 'Die App lernt mit',
      text: 'Pflanzpate simuliert, wie die Erde jeder Pflanze austrocknet, und sagt den Gießtag voraus. Fühl beim Gießen kurz in die Erde und tipp an, wie sie war. Mit deinem Ort in den Einstellungen rechnet die App auch mit Sonne und Temperatur.',
    },
    {
      art: `<div class="tour-icon">${icon.leaf}</div>`,
      title: 'Pflanzenseite',
      text: 'Unter Pflege, Gesundheit, Verlauf und Fragen findest du alles zu einer Pflanze. Über „Pflege“ trägst du Düngen, Umtopfen und Schädlinge ein, die KI zieht daraus Schlüsse. Trag dort auch die Luftfeuchte deines Raums ein und lass dir zeigen, wie du einen Ableger machst.',
    },
    {
      art: `<div class="tour-icon">${icon.calendar}</div>`,
      title: 'Plan und Entdecken',
      text: 'Unter „Plan“ siehst du, was in den nächsten 14 Tagen ansteht. Unter „Entdecken“ säst du Samen nach einer Anleitung zum Abhaken aus, und die KI schlägt dir Pflanzen für deine Räume vor. Dazu gibt es Wunschliste und Einkaufsliste.',
    },
    {
      art: `<div class="tour-icon">${icon.friends}</div>`,
      title: 'Freunde',
      text: 'Unter „Freunde“ siehst du live, was bei anderen wächst, und reagierst mit einem Herz. Du bestimmst pro Pflanze, was du zeigst, am Anfang ist alles privat. Bis ein Server eingerichtet ist, probierst du es mit Beispiel-Freunden aus.',
    },
    {
      art: `<div class="tour-icon">${icon.spark}</div>`,
      title: 'Level und Abzeichen',
      text: 'Oben auf der Startseite siehst du dein Profil mit Serie, Abzeichen und den Steckbriefen deiner Arten. Gute Pflege bringt Erfahrungspunkte, und jede Pflanze wächst als Figur mit. Aufgaben erscheinen nur, wenn sie wirklich anstehen.',
    },
    {
      art: `<div class="tour-icon">${icon.gear}</div>`,
      title: 'Einstellungen',
      text: 'Die Einstellungen erreichst du über das Zahnrad im Profil. Dort richtest du die Gieß-Erinnerung ein, wählst Farben und Schriftgröße, stellst die Startseite zusammen und sagst, ob Kinder oder Haustiere bei dir leben. Dann warnt die App bei giftigen Pflanzen. Sichere regelmäßig, damit nichts verloren geht.',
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
