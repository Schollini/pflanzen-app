// Haushalt: Wer lebt mit den Pflanzen zusammen? Danach warnt die App bei giftigen Pflanzen,
// schlägt in „Entdecken“ passende Pflanzen vor und sagt es der KI.
const KEY = 'pflanzen.household';

export const MEMBERS = [
  ['kinder', 'Kinder'],
  ['katzen', 'Katzen'],
  ['hunde', 'Hunde'],
  ['tiere', 'Andere Tiere'],
];
const NAME = Object.fromEntries(MEMBERS);
// Woran man im Steckbrief-Text erkennt, wen eine Giftigkeit betrifft
const WORDS = {
  kinder: /kind|mensch|baby/i,
  katzen: /katze|haustier|tiere/i,
  hunde: /hund|haustier|tiere/i,
  tiere: /tier|vögel|vogel|nager|kaninch|meerschw/i,
};

export function get() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((k) => NAME[k]) : [];
  } catch { return []; }
}
export function set(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.filter((k) => NAME[k]))); } catch { /* privater Modus */ }
}
export const hasPets = () => get().some((k) => k !== 'kinder');

export function label(list = get()) {
  const names = list.map((k) => NAME[k]);
  if (!names.length) return '';
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;
}

// 'giftig', 'ungiftig' oder '' (keine Angabe), aus dem Steckbrief-Text
export function toxicity(text) {
  const t = (text || '').toLowerCase();
  if (!t) return '';
  if (/ungiftig|nicht giftig|unbedenklich|harmlos/.test(t)) return 'ungiftig';
  if (/giftig|toxisch|reizend/.test(t)) return 'giftig';
  return '';
}

// Wen im eigenen Haushalt die Giftigkeit betrifft (leer, wenn niemanden oder nicht giftig)
export function affected(text, list = get()) {
  if (!list.length || toxicity(text) !== 'giftig') return [];
  const t = text || '';
  const named = Object.values(WORDS).some((re) => re.test(t));
  // Steht keine Gruppe dabei, gilt die Warnung für alle
  return named ? list.filter((k) => WORDS[k].test(t)) : list;
}

// Text für den Warnhinweis. full: ganzer Steckbrief-Text, short: Kurzform zum Anzeigen
export function warning(full, short = '', plantName = 'Diese Pflanze') {
  const who = affected(`${full || ''} ${short || ''}`);
  if (!who.length) return '';
  const what = (short || full || '').trim().replace(/\.$/, '');
  return `${plantName}: ${what}. Bei dir leben ${label(who)}. Stell sie außer Reichweite, zum Beispiel hoch oder hängend, oder nimm lieber eine ungiftige Pflanze.`;
}

// Für die KI
export function promptLine() {
  const list = get();
  if (!list.length) return '';
  return `Im Haushalt leben ${label(list)}. Weise auf Giftigkeit für sie hin und bevorzuge ungiftige Lösungen.`;
}
