// Bildschirmtastatur (vor allem iPhone): Eingabefelder sichtbar halten und die Seite
// hinter offenen Fenstern festhalten, damit sie beim Tippen nicht nach unten springt.
const root = document.documentElement;
const vv = () => window.visualViewport;
const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=button]):not([type=submit]), textarea, select';
const isField = (el) => !!el?.matches?.(FIELD);

// Tastaturhöhe = was vom unteren Rand der Seite gerade verdeckt ist
function measure() {
  const v = vv();
  const h = v ? v.height : window.innerHeight;
  const kb = v ? Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop)) : 0;
  root.style.setProperty('--vvh', `${Math.round(h)}px`);
  root.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`);
}

// Feld in die Mitte holen, wenn es oben oder unter der Tastatur verschwunden ist
function reveal(el) {
  if (!isField(el) || !el.isConnected || document.activeElement !== el) return;
  const v = vv();
  const r = el.getBoundingClientRect();
  const top = (v ? v.offsetTop : 0) + 12;
  let bottom = (v ? v.offsetTop + v.height : window.innerHeight) - 12;
  // Die Knopfleiste unten im Fenster klebt fest und darf das Feld nicht verdecken
  const dlg = el.closest('dialog');
  const bar = dlg?.querySelector('.sheet-actions');
  if (bar && !bar.contains(el)) bottom = Math.min(bottom, bar.getBoundingClientRect().top - 8);
  if (r.top >= top && r.bottom <= bottom) return;
  // Im Fenster innerhalb des Fensters scrollen, auf der Seite mittig in den sichtbaren Bereich
  if (dlg) { el.scrollIntoView({ block: 'center', inline: 'nearest' }); return; }
  window.scrollBy(0, Math.round((r.top + r.bottom) / 2 - (top + bottom) / 2));
}

// Seite festhalten, solange ein Fenster offen ist
let lockedY = null;
export const scrollLocked = () => lockedY !== null;
function lock() {
  if (lockedY !== null) return;
  lockedY = window.scrollY;
  document.body.style.top = `-${lockedY}px`;
  document.body.classList.add('scroll-locked');
}
function unlock() {
  if (lockedY === null) return;
  const y = lockedY;
  lockedY = null;
  document.body.classList.remove('scroll-locked');
  document.body.style.top = '';
  window.scrollTo(0, y);
}

export function initKeyboard() {
  measure();
  const v = vv();
  if (v) {
    v.addEventListener('resize', () => {
      measure();
      const a = document.activeElement;
      if (isField(a)) requestAnimationFrame(() => reveal(a));
    });
    v.addEventListener('scroll', measure);
  }
  document.addEventListener('focusin', (e) => {
    if (isField(e.target)) setTimeout(() => reveal(e.target), 350);
  });
  const dialogs = [...document.querySelectorAll('dialog.sheet, dialog.confirm')];
  const sync = () => (dialogs.some((d) => d.open) ? lock() : unlock());
  const mo = new MutationObserver(sync);
  dialogs.forEach((d) => mo.observe(d, { attributes: true, attributeFilter: ['open'] }));
}
