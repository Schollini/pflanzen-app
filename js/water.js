// Gießmenge pro Pflanze.
// Grundschätzung ohne KI aus Topfgröße, Topfmaterial, Art, Platz und Jahreszeit.
// Eine Schätzung der KI oder ein eigener Wert (plant.waterMl) hat Vorrang.
import * as D from './dates.js';
import * as Cut from './cuttings.js';

// Faustregel: pro Gießgang etwa ein Fünftel bis ein Viertel des Topfvolumens
const BASE = [
  ['klein', 120, 'kleiner Topf'],
  ['mittel', 300, 'mittlerer Topf'],
  ['sehr groß', 1000, 'sehr großer Topf'],
  ['groß', 600, 'großer Topf'],
];

const DRY_WORDS = ['kaktus', 'cactus', 'sukkulent', 'echeveria', 'haworthia', 'aloe', 'crassula', 'geldbaum', 'sansevieria', 'bogenhanf', 'zamioculcas', 'glücksfeder', 'yucca', 'agave'];
const THIRSTY_WORDS = ['farn', 'calathea', 'maranta', 'korbmarante', 'alocasia', 'zyperngras', 'cyperus', 'spathiphyllum', 'einblatt', 'hortensie'];

const round50 = (n) => Math.max(50, Math.round(n / 50) * 50);

export function formatMl(ml) {
  if (!ml) return '';
  if (ml >= 1000) return `${(ml / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} l`;
  return `${ml} ml`;
}

export function estimateMl(plant, species, iso = D.todayISO()) {
  const ctx = plant.context || {};
  const pot = (ctx.potSize || '').toLowerCase();
  const hit = BASE.find(([k]) => pot.startsWith(k));
  let ml = hit ? hit[1] : 250;
  const why = [hit ? hit[2] : 'Topfgröße unbekannt, mittlerer Topf angenommen'];
  const text = `${species?.name || ''} ${species?.scientificName || ''}`.toLowerCase();
  if (DRY_WORDS.some((w) => text.includes(w))) { ml *= 0.5; why.push('mag es trocken'); }
  else if (THIRSTY_WORDS.some((w) => text.includes(w))) { ml *= 1.1; why.push('mag es gleichmäßig feucht'); }
  const mat = (ctx.potMaterial || '').toLowerCase();
  if (mat.startsWith('ton')) { ml *= 1.15; why.push('Ton verdunstet mehr'); }
  if ((ctx.heating || '').includes('nah an')) { ml *= 1.1; why.push('nah an der Heizung'); }
  if ((ctx.windowDir || '') === 'Süden' && (ctx.distance || '').startsWith('direkt')) { ml *= 1.1; why.push('sonniger Platz'); }
  if (D.isWinter(iso)) { ml *= 0.8; why.push('Winter'); }
  return { ml: round50(ml), why };
}

// Was die App beim Gießen anzeigt
export function waterAmount(plant, species, iso = D.todayISO()) {
  if (Cut.isActiveCutting(plant) && Cut.inWater(plant)) {
    return { ml: 0, label: 'Wasser wechseln', source: 'ableger', reservoir: false, why: [] };
  }
  if (Cut.isActiveCutting(plant)) {
    return { ml: 50, label: 'ca. 50 ml', source: 'ableger', reservoir: false, why: ['Ableger: Erde nur feucht halten'] };
  }
  const reservoir = (plant.context?.potMaterial || '').startsWith('Selbstbewässerung');
  const own = plant.waterMl;
  const winter = D.isWinter(iso);
  const ownMl = own ? Number(winter ? own.winter : own.summer) || 0 : 0;
  if (ownMl) {
    return { ml: ownMl, label: reservoir ? 'Reservoir auffüllen' : `ca. ${formatMl(ownMl)}`, source: own.source || 'eigen', reservoir, why: own.reason ? [own.reason] : [] };
  }
  const est = estimateMl(plant, species, iso);
  return { ml: est.ml, label: reservoir ? 'Reservoir auffüllen' : `ca. ${formatMl(est.ml)}`, source: 'schaetzung', reservoir, why: est.why };
}

export function amountNote(a) {
  if (a.source === 'ableger') return a.why.join('. ');
  if (a.reservoir) return 'Selbstbewässerungstopf: Wasserstand prüfen und bis zur Markierung auffüllen.';
  const src = a.source === 'ki' ? 'Schätzung der KI' : a.source === 'eigen' ? 'Eigener Wert' : `Grobe Schätzung: ${a.why.join(', ')}`;
  return `${src}. Gieß lieber in zwei Portionen und hör auf, sobald unten Wasser herausläuft.`;
}
