// Einsteiger oder Profi: wie viel die Pflanzenseite auf einmal zeigt.
// Einsteiger: das Wichtigste, Gießen und die Pflege in Kurzform, kurze KI-Antworten.
// Profi: alle Details wie Erdfeuchte-Vorhersage, Gießmenge, Raumklima und ausführliche Texte.
// Wer die App schon vor 2.14.0 genutzt hat, bleibt Profi. Neue Nutzer fragt die Tour.
import * as Household from './household.js';

const KEY = 'pflanzen.mode';
const TOUR_KEY = 'pflanzen.tourDone';

let fresh = false;

function read() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
function write(v) {
  try { localStorage.setItem(KEY, v); } catch { /* egal */ }
}

// Einmal beim Start: bisherige Nutzer sind Profis, neue fangen als Einsteiger an
export function init() {
  if (read() !== 'simple' && read() !== 'pro') {
    let known = false;
    try { known = !!localStorage.getItem(TOUR_KEY); } catch { known = true; }
    write(known ? 'pro' : 'simple');
    fresh = !known;
  }
  apply();
}

export const mode = () => (read() === 'pro' ? 'pro' : 'simple');
export const simple = () => mode() === 'simple';
// Darf die Tour noch fragen? Nur beim allerersten Start
export const askable = () => fresh;

export function setMode(v) {
  write(v === 'pro' ? 'pro' : 'simple');
  fresh = false;
  apply();
}

export function apply() {
  document.documentElement.dataset.mode = mode();
}

// ---------- Das Wichtigste: höchstens drei kurze Sätze

const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const sentence = (t) => {
  const s = clean(t).replace(/[.;:,\s]+$/, '');
  return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}.` : '';
};
const shortOf = (t, max = 60) => {
  const s = clean(t).split(/(?<=[.;])\s/)[0].replace(/[.;]+$/, '');
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')} …` : s;
};

// Von der KI (ab 2.14.0 Teil des Steckbriefs), sonst aus dem Steckbrief abgeleitet
export function keyPoints(plant, species) {
  if (!species || species.incomplete) return [];
  const own = (Array.isArray(species.keyPoints) ? species.keyPoints : []).map(sentence).filter(Boolean);
  if (own.length) return own.slice(0, 3);
  const sh = species.short || {};
  const out = [];
  const add = (t) => { const s = sentence(t); if (s && !out.includes(s)) out.push(s); };
  const pets = Household.affected(`${species.toxicity || ''} ${sh.toxicity || ''}`);
  if (pets.length) add(`Giftig für ${Household.label(pets)}: außer Reichweite stellen`);
  const wt = clean(species.waterType);
  if (wt && /kalk|regen|zimmerwarm|abgestanden|gefiltert|weich/i.test(wt)) add(`Wasser: ${shortOf(wt, 48).toLowerCase()}`);
  if (/^in der nähe/i.test(clean(plant?.context?.heating)) && !plant?.outdoor) add('Steht nah an der Heizung: Erde öfter prüfen');
  if (Number.isFinite(species.tempMinC) && species.tempMinC >= 12 && !plant?.outdoor) add(`Nicht kälter als ${species.tempMinC} °C, keine kalte Zugluft`);
  if (sh.humidity && /hoch|60|70|80/i.test(sh.humidity)) add(`Luftfeuchte: ${clean(sh.humidity).toLowerCase()}`);
  if (out.length < 2 && sh.water) add(`Gießen: ${clean(sh.water).charAt(0).toLowerCase()}${clean(sh.water).slice(1)}`);
  if (out.length < 2 && (sh.light || species.light)) add(`Licht: ${clean(sh.light || species.light).toLowerCase()}`);
  return out.slice(0, 3);
}
