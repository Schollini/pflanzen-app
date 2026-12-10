// Aussehen: Akzentfarbe, Schriftgröße, Saison-Look und welche Karten die Startseite zeigt.
// Alles bleibt nur auf diesem Gerät (localStorage).

const LOOK_KEY = 'pflanzen.look';
const CARDS_KEY = 'pflanzen.homeCards';

export const ACCENTS = [
  ['moos', 'Moos', '#2D5B44'],
  ['ozean', 'Ozean', '#17707A'],
  ['terrakotta', 'Terrakotta', '#9C5528'],
  ['lavendel', 'Lavendel', '#6A4FA3'],
  ['nacht', 'Nacht', '#2E3E5C'],
];

export function getLook() {
  let v = {};
  try { v = JSON.parse(localStorage.getItem(LOOK_KEY) || '{}') || {}; } catch { v = {}; }
  return {
    accent: ACCENTS.some(([k]) => k === v.accent) ? v.accent : 'moos',
    size: v.size === 'large' ? 'large' : 'normal',
    season: v.season !== false,
  };
}

export function seasonOf(date = new Date()) {
  const m = date.getMonth() + 1;
  if (m === 12 || m <= 2) return 'winter';
  if (m <= 5) return 'spring';
  if (m <= 8) return 'summer';
  return 'autumn';
}

export function applyLook(look = getLook()) {
  const root = document.documentElement;
  if (look.accent === 'moos') delete root.dataset.accent; else root.dataset.accent = look.accent;
  if (look.size === 'large') root.dataset.size = 'large'; else delete root.dataset.size;
  if (look.season) root.dataset.season = seasonOf(); else delete root.dataset.season;
}

export function setLook(patch) {
  const next = { ...getLook(), ...patch };
  try { localStorage.setItem(LOOK_KEY, JSON.stringify(next)); } catch { /* egal */ }
  applyLook(next);
  return next;
}

// ---------- Startseite: Karten ein- und ausblenden, Reihenfolge

// Pflanzen zuerst, alles andere danach
export const HOME_CARDS = [
  ['round', 'Gießrunde-Knopf', true],
  ['plants', 'Pflanzenliste', false],
  ['settle', 'Eingewöhnung', true],
  ['tasks', 'Aufgaben', true],
  ['month', 'Diesen Monat', true],
  ['sow', 'Aussaat', true],
  ['friends', 'Freunde', true],
  ['season', 'Jahreszeit-Hinweis', true],
  ['stats', 'Statistik', true],
  ['tip', 'Tipp zum Gießen', true],
];
// Reihenfolge bis 2.9: wer sie nie geändert hat, bekommt die neue
const OLD_ORDER = ['round', 'season', 'month', 'tasks', 'settle', 'sow', 'friends', 'plants', 'stats', 'tip'];

export function getHomeCards() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(CARDS_KEY) || 'null'); } catch { v = null; }
  const known = HOME_CARDS.map(([k]) => k);
  const stored = Array.isArray(v?.order) && v.order.join() !== OLD_ORDER.join() ? v.order : [];
  const order = stored.filter((k) => known.includes(k));
  for (const k of known) if (!order.includes(k)) order.splice(known.indexOf(k), 0, k);
  const hidden = Array.isArray(v?.hidden) ? v.hidden.filter((k) => k !== 'plants' && known.includes(k)) : [];
  return { order, hidden };
}

export function setHomeCards(cfg) {
  try { localStorage.setItem(CARDS_KEY, JSON.stringify(cfg)); } catch { /* egal */ }
}

// ---------- Schnee im Winter, nur auf der Startseite, nur ein paar Flocken

export function seasonFx() {
  const root = document.documentElement;
  if (root.dataset.season !== 'winter') return '';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return '';
  const flakes = Array.from({ length: 16 }, (_, i) => {
    const left = (i * 61) % 100;
    const size = 3 + ((i * 7) % 4);
    const dur = 7 + ((i * 3) % 6);
    const delay = -((i * 13) % 11);
    const drift = ((i % 2) ? 1 : -1) * (8 + (i % 5) * 4);
    return `<i style="left:${left}%;width:${size}px;height:${size}px;animation-duration:${dur}s;animation-delay:${delay}s;--drift:${drift}px"></i>`;
  }).join('');
  return `<div class="season-fx" aria-hidden="true">${flakes}</div>`;
}
