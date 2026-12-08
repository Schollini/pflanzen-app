// Pflanzen-Album: eine Sammelkarte für jede Art, die du hast,
// und Silhouetten für Arten auf deiner Wunschliste, die noch fehlen.
import { db } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import { esc, loadAll, topBar, photoUrl, coverPhotoId } from './app.js';
import { computeProgress, figureFor } from './progress.js';
import * as G from './game.js';

const norm = (x) => (x || '').trim().toLowerCase();

export async function albumData(data, pr) {
  const wish = (await db.get('meta', 'wishlist'))?.items || [];
  const groups = new Map();
  for (const r of pr.perPlant) {
    const sp = data.speciesById.get(r.plant.speciesId);
    if (!sp) continue;
    if (!groups.has(sp.id)) groups.set(sp.id, { sp, rs: [], since: r.facts.start });
    const g = groups.get(sp.id);
    g.rs.push(r);
    if (r.facts.start < g.since) g.since = r.facts.start;
  }
  const owned = [...groups.values()]
    .sort((a, b) => (a.since === b.since ? a.sp.name.localeCompare(b.sp.name, 'de') : a.since < b.since ? -1 : 1))
    .map((g, i) => {
      const best = g.rs.reduce((m, r) => (r.lv.level > m.lv.level ? r : m), g.rs[0]);
      const top = best.lv.level;
      return {
        no: i + 1,
        sp: g.sp,
        rs: g.rs,
        best,
        since: g.since,
        rarity: top >= 10 ? 'gold' : top >= 5 ? 'glanz' : '',
        bloomed: g.rs.some((r) => r.facts.blooms.length),
      };
    });
  const names = new Set(owned.flatMap((o) => [norm(o.sp.name), norm(o.sp.scientificName)]).filter(Boolean));
  const missing = wish.filter((w) => !names.has(norm(w.name)) && !(w.scientificName && names.has(norm(w.scientificName))));
  return { owned, missing, total: owned.length + missing.length };
}

const pad = (n) => String(n).padStart(2, '0');

async function ownedCard(o, data, urls) {
  const cover = o.rs.map((r) => coverPhotoId(r.plant, data.eventsByPlant.get(r.plant.id))).find(Boolean);
  const img = await photoUrl(cover, 'thumb', urls);
  const art = img ? `<img src="${img}" alt="">` : figureFor(o.best, o.sp);
  return `<li class="acard ${o.rarity ? `rar-${o.rarity}` : ''}">
    <a href="#/species/${esc(o.sp.id)}/edit?back=${encodeURIComponent('/album')}">
      <span class="ac-top"><span class="ac-no">#${pad(o.no)}</span>${o.bloomed ? `<span class="ac-stamp" title="Hat geblüht">${icon.flower}</span>` : ''}${o.rarity ? `<span class="ac-rar">${o.rarity === 'gold' ? 'Gold' : 'Glanz'}</span>` : ''}</span>
      <span class="ac-art ${img ? 'is-photo' : ''}">${art}</span>
      <span class="ac-name">${esc(o.sp.name)}</span>
      ${o.sp.scientificName ? `<span class="ac-sci">${esc(o.sp.scientificName)}</span>` : ''}
      <span class="ac-foot"><span>${o.rs.length} ${o.rs.length === 1 ? 'Pflanze' : 'Pflanzen'}</span><span>Stufe ${o.best.lv.level}</span></span>
    </a>
  </li>`;
}

function missingCard(w) {
  const fig = G.plantFigure({ level: 5, seed: w.id || w.name, kind: G.leafKind({ name: w.name, scientificName: w.scientificName }), label: `Silhouette ${w.name}` });
  return `<li class="acard is-missing">
    <a href="#/discover">
      <span class="ac-top"><span class="ac-no">#??</span></span>
      <span class="ac-art is-silhouette">${fig}</span>
      <span class="ac-name">${esc(w.name)}</span>
      <span class="ac-sci">Noch nicht gesammelt</span>
    </a>
  </li>`;
}

const emptySlot = `<li class="acard is-slot"><a href="#/discover"><span class="ac-art">${icon.plus}</span><span class="ac-name">Wunsch hinzufügen</span><span class="ac-sci">In „Entdecken“</span></a></li>`;

// Kleine Karte im Profil
export function albumTeaser(album, urlsFor = []) {
  const pct = album.total ? album.owned.length / album.total : 0;
  return `<a class="album-teaser" href="#/album">
    <span class="at-fan">${urlsFor.slice(0, 3).map((x, i) => `<span class="at-card c${i}">${x}</span>`).join('')}</span>
    <span class="at-text"><b>Pflanzen-Album</b><span>${album.owned.length} von ${album.total || album.owned.length} Karten gesammelt</span>
      <span class="xp-bar small"><span style="width:${Math.round(pct * 100)}%"></span></span></span>
    ${icon.chevron}
  </a>`;
}

export async function albumTeaserHtml(data, pr, urls) {
  const album = await albumData(data, pr);
  if (!album.owned.length && !album.missing.length) return '';
  const minis = await Promise.all(album.owned.slice(-3).reverse().map(async (o) => {
    const cover = o.rs.map((r) => coverPhotoId(r.plant, data.eventsByPlant.get(r.plant.id))).find(Boolean);
    const img = await photoUrl(cover, 'thumb', urls);
    return img ? `<img src="${img}" alt="">` : figureFor(o.best, o.sp);
  }));
  return albumTeaser(album, minis);
}

export async function viewAlbum(urls) {
  const data = await loadAll();
  const today = D.todayISO();
  const pr = computeProgress(data, today);
  const album = await albumData(data, pr);
  const cards = await Promise.all(album.owned.map((o) => ownedCard(o, data, urls)));
  const total = album.total || 0;
  const pct = total ? album.owned.length / total : 0;
  const shiny = album.owned.filter((o) => o.rarity).length;

  const html = topBar({ backTo: '/profile', backLabel: 'Profil', title: 'Pflanzen-Album' })
    + `<section class="album-head">
      <p class="album-count"><b>${album.owned.length}</b><span>von ${total} Karten</span></p>
      <span class="xp-bar big"><span style="width:${Math.round(pct * 100)}%"></span></span>
      <p class="muted small">Jede Art, die du hast, ist eine Karte, nummeriert in der Reihenfolge, in der sie dazukam. Silhouetten sind Arten von deiner Wunschliste. Erreicht eine Pflanze Stufe 5, glänzt ihre Karte, ab Stufe 10 wird sie golden.${shiny ? ` Glänzende Karten: ${shiny}.` : ''}</p>
    </section>
    <ul class="album">${cards.join('')}${album.missing.map(missingCard).join('')}${emptySlot}</ul>`;
  return { html, title: 'Pflanzen-Album' };
}
