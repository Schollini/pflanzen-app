// Kleine gezeichnete Motive: Jahreszeiten und leere Zustände.
// Farben kommen aus CSS-Variablen, damit sie im Dunkelmodus mitwechseln.

const pot = `
  <path class="a-soft" d="M19 41h26l-3.2 15.5a2 2 0 0 1-2 1.5H24.2a2 2 0 0 1-2-1.5z"/>
  <rect class="a-line a-soft" x="17" y="37" width="30" height="5" rx="2"/>`;

const plantSmall = `
  <path class="a-line" d="M32 37V25"/>
  <path class="a-line a-leaf" d="M32 29c-7 1-11-3-12-9 7-1 11 3 12 9z"/>
  <path class="a-line a-leaf" d="M32 26c5-.5 9-4 9-10-6 0-9 4-9 10z"/>`;

const plantFull = `
  <path class="a-line" d="M32 37V21M32 30l-7-6M32 27l7-7"/>
  <path class="a-line a-leaf" d="M25 24c-7 0-11-4-11-10 7 0 11 4 11 10z"/>
  <path class="a-line a-leaf" d="M39 20c1-6 6-9 12-8-1 6-6 9-12 8z"/>
  <path class="a-line a-leaf" d="M32 21c-3-5-1-11 4-14 3 5 1 11-4 14z"/>`;

const snow = (x, y, r = 3.2) => `<path class="a-snow" d="M${x - r} ${y}h${2 * r}M${x} ${y - r}v${2 * r}M${x - r * 0.7} ${y - r * 0.7}l${r * 1.4} ${r * 1.4}M${x - r * 0.7} ${y + r * 0.7}l${r * 1.4} ${-r * 1.4}"/>`;
const sun = (x, y, r) => `<circle class="a-sun a-sunfill" cx="${x}" cy="${y}" r="${r}"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
  const rad = (a * Math.PI) / 180;
  return `<path class="a-sun" d="M${(x + Math.cos(rad) * (r + 2.5)).toFixed(1)} ${(y + Math.sin(rad) * (r + 2.5)).toFixed(1)}L${(x + Math.cos(rad) * (r + 5.5)).toFixed(1)} ${(y + Math.sin(rad) * (r + 5.5)).toFixed(1)}"/>`;
}).join('')}`;

const svg = (body, label) => `<svg class="art" viewBox="0 0 64 64" role="img" aria-label="${label}">${body}</svg>`;

export const seasonArt = {
  winter: svg(`${pot}${plantSmall}${snow(12, 14)}${snow(52, 10, 2.6)}${snow(55, 28)}${snow(9, 32, 2.4)}`, 'Pflanze im Winter'),
  spring: svg(`${pot}${plantSmall}${sun(51, 13, 4.5)}<path class="a-line" d="M10 52c3-2 5-2 8 0"/>`, 'Pflanze im Frühling'),
  summer: svg(`${pot}${plantFull}${sun(52, 12, 6)}`, 'Pflanze im Sommer'),
  autumn: svg(`${pot}${plantFull}<path class="a-fall" d="M52 30c3 0 5 2 5 5-3 0-5-2-5-5zM52 30l5 5"/><path class="a-fall" d="M11 44c2-1 4 0 4 3-2 1-4 0-4-3z"/>`, 'Pflanze im Herbst'),
};

export const emptyArt = svg(`
  <circle class="a-water" cx="32" cy="34" r="27"/>
  ${pot}${plantFull}`, 'Pflanze im Topf');

export function seasonInfo(iso) {
  const m = Number(iso.slice(5, 7));
  if (m === 12 || m <= 2) return { key: 'winter', title: 'Winterruhe', short: 'Winterruhe: sparsam gießen, nicht düngen', text: 'Sparsam gießen, nicht düngen. Bis Ende März gelten die Winterabstände.' };
  if (m === 3) return { key: 'spring', title: 'Frühlingsstart', short: 'Frühlingsstart: gute Zeit zum Umtopfen', text: 'Gute Zeit zum Umtopfen. Ab April gelten die Sommerabstände.' };
  if (m <= 5) return { key: 'spring', title: 'Wachstumszeit', short: 'Wachstumszeit: die Düngesaison läuft', text: 'Sommer-Gießabstände gelten, die Düngesaison läuft.' };
  if (m <= 8) return { key: 'summer', title: 'Sommer', short: 'Sommer: mehr Licht, mehr Durst', text: 'Mehr Licht, mehr Durst. Vor praller Mittagssonne schützen.' };
  if (m === 9) return { key: 'autumn', title: 'Spätsommer', short: 'Spätsommer: letzte Düngungen', text: 'Letzte Düngungen. Ab Oktober gelten die Winterabstände.' };
  return { key: 'autumn', title: 'Herbst', short: 'Herbst: weniger gießen, nicht mehr düngen', text: 'Winter-Gießabstände gelten, die Düngepause beginnt.' };
}
