// Katalog zum Stöbern: beliebte Zimmerpflanzen mit Beispielfoto, Licht, Gießen und Giftigkeit.
// Fotos kommen frei lizenziert von Wikimedia Commons oder iNaturalist (plantphotos.js).
import { icon } from './icons.js';
import { esc, sheet, toast } from './app.js';
import * as PP from './plantphotos.js';
import * as G from './game.js';

// [wissenschaftlicher Name, zweiter Name zum Suchen, deutscher Name, Licht, Gießen, Pflege, giftig für Haustiere, hängend]
// Giftigkeit nach gängigen Listen für Katzen und Hunde (zum Beispiel ASPCA)
const RAW = [
  ['Monstera deliciosa', '', 'Fensterblatt (Monstera)', 'hell', 'mittel', 'leicht', true, false],
  ['Epipremnum aureum', '', 'Efeutute', 'halbschattig', 'mittel', 'leicht', true, true],
  ['Dracaena trifasciata', 'Sansevieria trifasciata', 'Bogenhanf', 'schattig', 'wenig', 'leicht', true, false],
  ['Zamioculcas zamiifolia', '', 'Glücksfeder', 'schattig', 'wenig', 'leicht', true, false],
  ['Chlorophytum comosum', '', 'Grünlilie', 'hell', 'mittel', 'leicht', false, true],
  ['Ficus lyrata', '', 'Geigenfeige', 'hell', 'mittel', 'anspruchsvoll', true, false],
  ['Ficus elastica', '', 'Gummibaum', 'hell', 'mittel', 'leicht', true, false],
  ['Ficus benjamina', '', 'Birkenfeige', 'hell', 'mittel', 'mittel', true, false],
  ['Spathiphyllum wallisii', 'Spathiphyllum', 'Einblatt', 'halbschattig', 'viel', 'leicht', true, false],
  ['Goeppertia orbifolia', 'Calathea orbifolia', 'Korbmarante (Calathea)', 'halbschattig', 'viel', 'anspruchsvoll', false, false],
  ['Maranta leuconeura', '', 'Pfeilwurz (Marante)', 'halbschattig', 'viel', 'mittel', false, false],
  ['Pilea peperomioides', '', 'Ufopflanze (Pilea)', 'hell', 'mittel', 'leicht', false, false],
  ['Peperomia obtusifolia', '', 'Zwergpfeffer', 'halbschattig', 'wenig', 'leicht', false, false],
  ['Dracaena marginata', '', 'Drachenbaum', 'halbschattig', 'wenig', 'leicht', true, false],
  ['Dypsis lutescens', '', 'Goldfruchtpalme', 'hell', 'mittel', 'mittel', false, false],
  ['Chamaedorea elegans', '', 'Bergpalme', 'halbschattig', 'mittel', 'leicht', false, false],
  ['Howea forsteriana', '', 'Kentiapalme', 'halbschattig', 'mittel', 'leicht', false, false],
  ['Aloe vera', '', 'Echte Aloe', 'sonnig', 'wenig', 'leicht', true, false],
  ['Crassula ovata', '', 'Geldbaum', 'sonnig', 'wenig', 'leicht', true, false],
  ['Philodendron hederaceum', '', 'Kletter-Philodendron', 'halbschattig', 'mittel', 'leicht', true, true],
  ['Thaumatophyllum bipinnatifidum', 'Philodendron bipinnatifidum', 'Baumfreund (Philodendron)', 'hell', 'mittel', 'leicht', true, false],
  ['Alocasia × amazonica', 'Alocasia', 'Pfeilblatt (Alocasia)', 'hell', 'mittel', 'anspruchsvoll', true, false],
  ['Anthurium andraeanum', '', 'Flamingoblume', 'halbschattig', 'mittel', 'mittel', true, false],
  ['Strelitzia reginae', '', 'Paradiesvogelblume', 'sonnig', 'mittel', 'mittel', true, false],
  ['Schefflera arboricola', '', 'Strahlenaralie', 'hell', 'mittel', 'leicht', true, false],
  ['Aglaonema commutatum', '', 'Kolbenfaden', 'schattig', 'mittel', 'leicht', true, false],
  ['Dieffenbachia seguine', '', 'Dieffenbachie', 'halbschattig', 'mittel', 'leicht', true, false],
  ['Hedera helix', '', 'Efeu', 'halbschattig', 'mittel', 'leicht', true, true],
  ['Ceropegia woodii', '', 'Leuchterblume (Herzchenkette)', 'hell', 'wenig', 'leicht', false, true],
  ['Curio rowleyanus', 'Senecio rowleyanus', 'Erbsenpflanze', 'hell', 'wenig', 'mittel', true, true],
  ['Tradescantia zebrina', '', 'Zebrakraut', 'hell', 'mittel', 'leicht', true, true],
  ['Begonia maculata', '', 'Forellenbegonie', 'hell', 'mittel', 'mittel', true, false],
  ['Phalaenopsis', '', 'Schmetterlingsorchidee', 'hell', 'wenig', 'mittel', false, false],
  ['Streptocarpus ionanthus', 'Saintpaulia ionantha', 'Usambaraveilchen', 'hell', 'mittel', 'mittel', false, false],
  ['Nephrolepis exaltata', '', 'Schwertfarn', 'halbschattig', 'viel', 'mittel', false, false],
  ['Asplenium nidus', '', 'Nestfarn', 'halbschattig', 'mittel', 'leicht', false, false],
  ['Fittonia albivenis', '', 'Mosaikpflanze', 'halbschattig', 'viel', 'mittel', false, false],
  ['Hoya carnosa', '', 'Porzellanblume', 'hell', 'wenig', 'leicht', false, true],
  ['Beaucarnea recurvata', '', 'Elefantenfuß', 'sonnig', 'wenig', 'leicht', false, false],
  ['Yucca gigantea', 'Yucca elephantipes', 'Riesen-Palmlilie (Yucca)', 'sonnig', 'wenig', 'leicht', true, false],
  ['Echeveria elegans', 'Echeveria', 'Echeverie', 'sonnig', 'wenig', 'leicht', false, false],
  ['Haworthiopsis attenuata', 'Haworthia', 'Haworthie', 'hell', 'wenig', 'leicht', false, false],
  ['Schlumbergera truncata', '', 'Weihnachtskaktus', 'hell', 'mittel', 'leicht', false, false],
  ['Monstera adansonii', '', 'Monstera adansonii', 'halbschattig', 'mittel', 'leicht', true, true],
  ['Syngonium podophyllum', '', 'Purpurtute (Syngonium)', 'halbschattig', 'mittel', 'leicht', true, false],
  ['Oxalis triangularis', '', 'Glücksklee (Oxalis)', 'hell', 'mittel', 'mittel', true, false],
  ['Pachira aquatica', '', 'Glückskastanie', 'hell', 'mittel', 'leicht', false, false],
  ['Rhipsalis baccifera', '', 'Rutenkaktus', 'halbschattig', 'mittel', 'leicht', false, true],
];

export const CATALOG = RAW.map(([sci, alt, name, light, water, level, toxic, hanging], i) => ({ id: `c${i}`, sci, alt, name, light, water, level, toxic, hanging }));

const LIGHT = {
  sonnig: ['Sonnig', 'Verträgt auch direkte Sonne'],
  hell: ['Hell', 'Viel Licht, aber keine pralle Mittagssonne'],
  halbschattig: ['Halbschattig', 'Auch etwas weiter weg vom Fenster'],
  schattig: ['Wenig Licht', 'Kommt auch mit dunkleren Ecken zurecht'],
};
const WATER = {
  wenig: ['Wenig', 'Erst gießen, wenn die Erde ganz trocken ist'],
  mittel: ['Mittel', 'Gießen, wenn die obere Erdschicht trocken ist'],
  viel: ['Viel', 'Erde gleichmäßig leicht feucht halten'],
};
const LEVEL = { leicht: 'Pflegeleicht', mittel: 'Etwas Übung', anspruchsvoll: 'Anspruchsvoll' };

export const FILTERS = [
  ['easy', 'Pflegeleicht', (c) => c.level === 'leicht'],
  ['pet', 'Ungiftig für Tiere', (c) => !c.toxic],
  ['low', 'Wenig Licht', (c) => c.light === 'schattig' || c.light === 'halbschattig'],
  ['dry', 'Verzeiht Vergessen', (c) => c.water === 'wenig'],
  ['hang', 'Hängend', (c) => c.hanging],
];
const SHOW_FIRST = 6;

// Pflanzenfigur als Platzhalter, bis das Foto da ist
const fig = (c) => `<span class="pp-fig">${G.plantFigure({ level: 3, seed: c.id, kind: c.hanging ? 'heart' : 'oval' })}</span>`;

export function isOwned(c, species) {
  const names = [c.sci, c.alt, c.name].filter(Boolean).map((x) => x.toLowerCase());
  return species.some((s) => [s.name, s.scientificName].filter(Boolean).some((n) => names.includes(n.toLowerCase())));
}
export function isWished(c, wish) {
  const names = [c.sci, c.alt, c.name].filter(Boolean).map((x) => x.toLowerCase());
  return wish.some((w) => [w.name, w.scientificName].filter(Boolean).some((n) => names.includes(n.toLowerCase())));
}

let active = new Set();
let expanded = false;
// Suche im Katalog (2.18.0): Name, wissenschaftlicher Name oder zweiter Name
let query = '';
const norm = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const matches = (c, q) => !q || [c.name, c.sci, c.alt].some((n) => norm(n).includes(q));
let sortBy = 'popular';
const SORTS = [['popular', 'Beliebt'], ['az', 'A bis Z'], ['easy', 'Pflegeleicht zuerst']];
const LEVEL_RANK = { leicht: 0, mittel: 1, anspruchsvoll: 2 };
const sorted = (list) => {
  if (sortBy === 'az') return [...list].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  if (sortBy === 'easy') return [...list].sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || a.name.localeCompare(b.name, 'de'));
  return list;
};

export function sectionHtml({ species, wish, pets }) {
  if (!active.size && pets && !sectionHtml.inited) active.add('pet');
  sectionHtml.inited = true;
  const q = norm(query.trim());
  const list = sorted(CATALOG.filter((c) => FILTERS.every(([k, , test]) => !active.has(k) || test(c)) && matches(c, q)));
  const fold = !active.size && !q && !expanded && list.length > SHOW_FIRST;
  const cards = list.map((c, i) => `<li data-i="${i}" ${fold && i >= SHOW_FIRST ? 'hidden' : ''}><button type="button" class="cat-card" data-cat="${c.id}">
      <span class="cat-img" data-pp="${esc(c.sci)}" data-pp-alt="${esc(c.alt)}">${fig(c)}
        ${isOwned(c, species) ? `<span class="cat-badge">${icon.check}<span>Hast du</span></span>` : isWished(c, wish) ? `<span class="cat-badge is-wish">${icon.heart}<span>Wunsch</span></span>` : ''}</span>
      <span class="cat-name">${esc(c.name)}</span>
      <span class="cat-tags"><span title="Licht">${icon.sun}${esc(LIGHT[c.light][0])}</span><span title="Gießen">${icon.drop}${esc(WATER[c.water][0])}</span></span>
    </button></li>`).join('');
  return `<section class="block-sec disc-cat" id="catalog">
      <h2 class="visually-hidden">Katalog</h2>
      <label class="cat-search">${icon.search}<span class="visually-hidden">Pflanze suchen</span><input type="search" id="cat-search" value="${esc(query)}" placeholder="Pflanze suchen" autocomplete="off" enterkeyhint="search"></label>
      <div class="cat-head"><p class="cat-count">${list.length} ${list.length === 1 ? 'Pflanze' : 'Pflanzen'}</p>
        <label class="cat-sort"><span class="visually-hidden">Sortieren</span><select id="cat-sort">${SORTS.map(([k, l]) => `<option value="${k}" ${sortBy === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      </div>
      <div class="cat-filters" role="group" aria-label="Katalog filtern">${FILTERS.map(([k, l]) => `<button type="button" class="chip-btn" data-catf="${k}" aria-pressed="${active.has(k)}">${esc(l)}</button>`).join('')}</div>
      ${list.length ? `<ul class="cat-grid">${cards}</ul>` : `<p class="muted cat-none">${q ? 'Keine Pflanze mit diesem Namen im Katalog.' : 'Keine Pflanze passt zu allen Filtern. Nimm einen weg.'}</p>`}
      ${fold ? `<button type="button" class="btn ghost block cat-more" id="cat-more">Alle ${list.length} Pflanzen zeigen</button>` : ''}
      <p class="muted small cat-note">Fotos von Wikimedia Commons und iNaturalist. Giftigkeit nach gängigen Listen, im Zweifel den Tierarzt fragen.</p>
    </section>`;
}

export function bind(root, { onWish, rerender }) {
  const search = root.querySelector('#cat-search');
  let tmr = null;
  search?.addEventListener('input', () => {
    clearTimeout(tmr);
    tmr = setTimeout(async () => {
      query = search.value;
      const pos = search.selectionStart;
      await rerender();
      const again = document.querySelector('#cat-search');
      if (again) { again.focus({ preventScroll: true }); try { again.setSelectionRange(pos, pos); } catch { /* egal */ } }
    }, 220);
  });
  root.querySelectorAll('[data-catf]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.catf;
    if (active.has(k)) active.delete(k); else active.add(k);
    rerender();
  }));
  root.querySelector('#cat-sort')?.addEventListener('change', (e) => {
    sortBy = e.target.value;
    rerender();
  });
  root.querySelector('#cat-more')?.addEventListener('click', (e) => {
    expanded = true;
    root.querySelectorAll('.cat-grid li[hidden]').forEach((li) => { li.hidden = false; });
    e.currentTarget.remove();
    PP.hydrate(root);
  });
  root.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
    const c = CATALOG.find((x) => x.id === b.dataset.cat);
    if (c) openDetail(c, { onWish });
  }));
  PP.hydrate(root);
}

async function openDetail(c, { onWish }) {
  const { species, wish } = await onWish.state();
  const owned = isOwned(c, species);
  const wished = isWished(c, wish);
  sheet.innerHTML = `<div class="sheet-form cat-detail">
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="cat-hero" data-pp="${esc(c.sci)}" data-pp-alt="${esc(c.alt)}">${fig(c)}</div>
    <p class="cat-credit muted small" id="cat-credit"></p>
    <div><h2 class="sheet-title" tabindex="-1" autofocus>${esc(c.name)}</h2><p class="sci">${esc(c.sci)}</p></div>
    <ul class="cat-facts">
      <li>${icon.sun}<span><b>Licht: ${esc(LIGHT[c.light][0])}</b>${esc(LIGHT[c.light][1])}</span></li>
      <li>${icon.drop}<span><b>Gießen: ${esc(WATER[c.water][0])}</b>${esc(WATER[c.water][1])}</span></li>
      <li>${icon.leaf}<span><b>${esc(LEVEL[c.level])}</b>${c.hanging ? 'Wächst hängend oder rankend' : 'Wächst aufrecht'}</span></li>
      <li class="${c.toxic ? 'is-warn' : 'is-ok'}">${c.toxic ? icon.alert : icon.check}<span><b>${c.toxic ? 'Giftig für Katzen und Hunde' : 'Ungiftig für Katzen und Hunde'}</b>Nach gängigen Listen. Kleine Kinder sollten trotzdem nicht daran knabbern.</span></li>
    </ul>
    <p class="cat-extract muted" id="cat-extract" hidden></p>
    ${owned ? '<p class="muted small">Diese Art hast du schon.</p>'
    : wished ? '<p class="muted small">Steht auf deiner Wunschliste.</p>'
      : `<button type="button" class="btn primary block" id="cat-wish">${icon.heart}<span>Auf die Wunschliste</span></button>`}
    <button type="button" class="link-btn" data-cancel>Schließen</button>
  </div>`;
  sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  sheet.querySelector('#cat-wish')?.addEventListener('click', async () => {
    await onWish.add(c);
    sheet.close();
    toast(`${c.name} steht auf deiner Wunschliste`);
  });
  if (!sheet.open) sheet.showModal();
  // Quellenangabe zu genau dem Foto, das angezeigt wird (auch wenn eine zweite Quelle einspringen musste)
  sheet.querySelector('.cat-hero').addEventListener('pp:loaded', (e) => showCredit(e.detail));
  PP.hydrate(sheet);
}

function safeHttpUrl(u) {
  try {
    const p = new URL(String(u || ''));
    return p.protocol === 'https:' || p.protocol === 'http:' ? p.href : '';
  } catch { return ''; }
}

function showCredit(res) {
  if (res && sheet.open) {
    const cr = sheet.querySelector('#cat-credit');
    if (cr) {
      const licHref = safeHttpUrl(res.licenseUrl || res.page);
      const srcHref = safeHttpUrl(res.page);
      const licHtml = licHref ? `<a class="text-link" href="${esc(licHref)}" target="_blank" rel="noopener">${esc(res.license)}</a>` : esc(res.license);
      const srcHtml = srcHref ? `<a class="text-link" href="${esc(srcHref)}" target="_blank" rel="noopener">${esc(res.source)}</a>` : esc(res.source);
      cr.innerHTML = `Foto: ${esc(res.credit)}, ${licHtml}, ${srcHtml}`;
    }
    const ex = sheet.querySelector('#cat-extract');
    if (ex && res.extract) {
      const wikiHref = safeHttpUrl(res.wiki);
      ex.hidden = false;
      ex.innerHTML = `${esc(res.extract)}${wikiHref ? ` <a class="text-link" href="${esc(wikiHref)}" target="_blank" rel="noopener">Mehr bei Wikipedia</a>` : ''}`;
    }
  }
}
