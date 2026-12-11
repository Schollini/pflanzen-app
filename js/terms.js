// Begriffe zum Nachschlagen: schwebender Knopf, der ein Fenster mit den Erklärungen öffnet.
import { icon } from './icons.js';
import { esc, sheet } from './app.js';

export const termsButton = (terms, cls = '') => (terms?.length
  ? `<button type="button" class="terms-fab ${cls}" data-terms aria-haspopup="dialog">${icon.note}<span>Begriffe</span><span class="tf-n">${terms.length}</span></button>`
  : '');

function openTerms(terms) {
  sheet.innerHTML = `<div class="sheet-form terms-sheet">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Begriffe einfach erklärt</h2>
    <div class="terms-list">${terms.map((t, i) => `<details class="term" ${terms.length <= 3 || i === 0 ? 'open' : ''}>
      <summary><span>${esc(t.term)}</span><span class="crow-chev">${icon.chevDown}</span></summary>
      <p>${esc(t.explain)}</p>
    </details>`).join('')}</div>
    <div class="sheet-actions single"><button type="button" class="btn primary" data-close>Schließen</button></div>
  </div>`;
  sheet.querySelector('[data-close]').addEventListener('click', () => sheet.close());
  sheet.showModal();
}

export function bindTerms(root, terms) {
  root.querySelector('[data-terms]')?.addEventListener('click', () => openTerms(terms));
}
