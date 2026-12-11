// Fenster von unten: nach unten wischen schließt sie, wie „Abbrechen“ oder „Schließen“.
// Gezogen wird nur, wenn der Inhalt ganz oben steht; sonst scrollt der Finger wie gewohnt.
// Felder zum Tippen (Eingaben, Textfelder, Auswahl) und [data-noswipe] starten kein Wischen.

const SKIP = 'input, textarea, select, [contenteditable], [data-noswipe]';

// Steht zwischen Finger und Fenster etwas, das schon nach unten gescrollt ist?
function scrolledAbove(el, dlg) {
  for (let n = el; n; n = n.parentElement) {
    if (n.scrollTop > 0) return true;
    if (n === dlg) break;
  }
  return false;
}

// Schließen wie mit dem Knopf, damit Aufräumarbeiten (Fotos, Zähler) laufen
function dismiss(dlg) {
  const btn = [...dlg.querySelectorAll('[data-cancel], [data-close]')].find((b) => b.offsetParent !== null && !b.disabled);
  if (btn) btn.click();
  if (dlg.open) dlg.close();
}

export function installSheetSwipe(dlg) {
  let startY = 0; let startX = 0; let lastY = 0; let lastT = 0; let vel = 0; let dy = 0;
  let mode = null; // null: noch offen, 'drag': Fenster folgt dem Finger, 'skip': normal scrollen

  const clear = () => {
    dlg.style.transform = '';
    dlg.style.transition = '';
    dlg.classList.remove('is-dragging');
  };
  dlg.addEventListener('close', () => { clear(); dlg.style.animation = ''; });

  dlg.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || e.target.closest?.(SKIP) || scrolledAbove(e.target, dlg)) { mode = 'skip'; return; }
    const t = e.touches[0];
    startY = t.clientY; startX = t.clientX; lastY = t.clientY; lastT = e.timeStamp; vel = 0; dy = 0;
    mode = null;
  }, { passive: true });

  dlg.addEventListener('touchmove', (e) => {
    if (mode === 'skip') return;
    if (e.touches.length !== 1) { mode = 'skip'; return; }
    const t = e.touches[0];
    const y = t.clientY - startY;
    const x = t.clientX - startX;
    if (mode === null) {
      if (Math.abs(y) < 8 && Math.abs(x) < 8) return;
      // Nach oben oder zur Seite: normales Scrollen
      if (y <= 0 || Math.abs(x) > Math.abs(y)) { mode = 'skip'; return; }
      mode = 'drag';
      dlg.style.animation = 'none';
      dlg.style.transition = 'none';
      dlg.classList.add('is-dragging');
    }
    e.preventDefault();
    if (e.timeStamp > lastT) vel = (t.clientY - lastY) / (e.timeStamp - lastT);
    lastY = t.clientY; lastT = e.timeStamp;
    dy = Math.max(0, y);
    dlg.style.transform = `translateY(${dy}px)`;
  }, { passive: false });

  const end = () => {
    if (mode !== 'drag') { mode = null; return; }
    mode = null;
    const h = dlg.getBoundingClientRect().height || 1;
    const away = dy > Math.min(140, h * 0.3) || (vel > 0.5 && dy > 30);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (away) {
      dlg.style.transition = reduce ? 'none' : 'transform .18s ease-in';
      dlg.style.transform = 'translateY(100%)';
      setTimeout(() => { dismiss(dlg); clear(); }, reduce ? 0 : 170);
    } else {
      dlg.style.transition = reduce ? 'none' : 'transform .2s ease-out';
      dlg.style.transform = '';
      setTimeout(clear, 220);
    }
  };
  dlg.addEventListener('touchend', end);
  dlg.addEventListener('touchcancel', end);
}
