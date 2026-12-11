// Reiter „Entdecken“: Katalog, KI-Vorschläge, Aussaat, Wunsch- und Einkaufsliste.
// Jeweils nur ein Bereich sichtbar, damit nicht alles auf einmal kommt.
import { db, uid } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import * as AI from './ai.js';
import { esc, loadAll, toast, render, go } from './app.js';
import * as Sow from './sowing.js';
import * as Household from './household.js';
import * as Catalog from './catalog.js';
import * as PP from './plantphotos.js';
import * as G from './game.js';

const DIRS = [['Nord', 'Norden'], ['Ost', 'Osten'], ['Süd', 'Süden'], ['West', 'Westen']];
const FLAGS = ['Pflegeleicht', 'Katzensicher', 'Hängend', 'Groß'];
const SHOP_QUICK = ['Zimmerpflanzenerde', 'Lechuza PON', 'Grünpflanzendünger', 'Blähton', 'Neuer Topf'];

let lastSuggestions = null;
const DTABS = [['catalog', 'Katalog'], ['ideas', 'Ideen'], ['lists', 'Listen']];
let discTab = 'catalog';
const form = { room: '', dir: '', flags: [], wishes: '', init: false };

async function getList(id) {
  return (await db.get('meta', id))?.items || [];
}
async function setList(id, items) {
  await db.put('meta', { id, items });
}

export async function viewDiscover(urls = [], params = null) {
  const wanted = params?.get?.('tab');
  // Aussaat hat seit 2.16.0 einen eigenen Reiter unten
  if (wanted === 'sow') return { redirect: '/sow' };
  if (wanted && DTABS.some(([k]) => k === wanted)) discTab = wanted;
  const { plants, species } = await loadAll();
  const wish = await getList('wishlist');
  const shop = await getList('shopping');
  const rooms = [...new Set(plants.map((p) => (p.location || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const ownedNames = species.map((s) => s.scientificName || s.name);
  const hasKey = AI.hasKey();
  // Mit Haustieren im Haushalt ist „Katzensicher“ von Anfang an gewählt
  if (!form.init) { form.init = true; if (Household.hasPets()) form.flags = ['Katzensicher']; }
  const hh = Household.label();

  const owned = (sug) => species.some((sp) => [sp.name, sp.scientificName].filter(Boolean)
    .some((n) => n.toLowerCase() === (sug.scientificName || '').toLowerCase() || n.toLowerCase() === (sug.commonName || '').toLowerCase()));
  const onWish = (sug) => wish.some((w) => (w.scientificName || w.name) === (sug.scientificName || sug.commonName));

  // Beispielfoto der Art (wird nachgeladen), bis dahin die Pflanzenfigur
  const ppSlot = (cls, name, alt, seed) => `<span class="${cls}" data-pp="${esc(name || alt || '')}" data-pp-alt="${esc(name && alt && name !== alt ? alt : '')}"><span class="pp-fig">${G.plantFigure({ level: 3, seed: seed || name || 'x' })}</span></span>`;

  const sugHtml = lastSuggestions ? `<div class="sug-list">${lastSuggestions.map((sg, i) => `<article class="sug">
      ${ppSlot('sug-img', sg.scientificName, sg.commonName, sg.commonName)}
      <div class="sug-head"><p class="sug-name">${esc(sg.commonName)}</p>${sg.scientificName ? `<p class="sci">${esc(sg.scientificName)}</p>` : ''}</div>
      <p class="sug-why">${esc(sg.why)}</p>
      <div class="sug-tags">
        ${sg.difficulty ? `<span class="tag d-${esc(sg.difficulty)}">${esc(sg.difficulty)}</span>` : ''}
        ${sg.light ? `<span class="tag">${icon.sun}${esc(sg.light)}</span>` : ''}
        ${sg.size ? `<span class="tag">${esc(sg.size)}</span>` : ''}
        <span class="tag ${sg.petSafe ? 'ok' : 'warn'}">${sg.petSafe ? 'Katzensicher' : 'Giftig für Tiere'}</span>
      </div>
      ${owned(sg) ? '<p class="muted small">Hast du schon.</p>'
        : onWish(sg) ? '<p class="muted small">Auf der Wunschliste.</p>'
          : `<button type="button" class="btn ghost block" data-wish="${i}">${icon.plus}<span>Auf die Wunschliste</span></button>`}
    </article>`).join('')}</div>` : '';

  const panel = (k, inner) => `<div class="ppanel disc-panel" data-dpanel="${k}" ${discTab === k ? '' : 'hidden'}>${inner}</div>`;
  const html = `<header class="hero page-hero"><div><h1 class="display">Entdecken</h1></div></header>
    <div class="ptabs disc-tabs" role="tablist">${DTABS.map(([k, l]) => `<button type="button" role="tab" class="ptab" data-dtab="${k}" aria-selected="${discTab === k}">${l}</button>`).join('')}</div>
    ${panel('catalog', Catalog.sectionHtml({ species, wish, pets: Household.hasPets() }))}
    ${panel('ideas', `<section class="block-sec disc-ideas">
      <h2 class="sec-title">Pflanzen-Ideen</h2>
      ${hasKey ? `<div class="form compact">
        ${rooms.length ? `<fieldset class="seg-group"><legend>Für welchen Raum?</legend><div class="seg">${rooms.map((r) => `<button type="button" class="seg-btn" data-room="${esc(r)}" aria-pressed="${form.room === r}">${esc(r)}</button>`).join('')}</div></fieldset>` : ''}
        <fieldset class="seg-group"><legend>Fenster</legend><div class="seg">${DIRS.map(([l, v]) => `<button type="button" class="seg-btn" data-dir="${v}" aria-pressed="${form.dir === v}">${l}</button>`).join('')}</div></fieldset>
        <fieldset class="seg-group"><legend>Wünsche</legend><div class="seg">${FLAGS.map((f) => `<button type="button" class="seg-btn" data-flag="${f}" aria-pressed="${form.flags.includes(f)}">${f}</button>`).join('')}</div></fieldset>
        <label class="field"><span class="visually-hidden">Weitere Wünsche</span><input id="disc-wishes" value="${esc(form.wishes)}" placeholder="z. B. blüht im Winter, für das Bad" autocomplete="off"></label>
        <p class="muted small disc-hh">${hh ? `Bei dir leben ${esc(hh)}: Die KI schlägt nur Pflanzen vor, die für sie ungiftig sind. <a class="text-link" href="#/settings?open=household">Ändern</a>` : `Kinder oder Haustiere zu Hause? <a class="text-link" href="#/settings?open=household">Im Haushalt eintragen</a>, dann gibt es nur ungiftige Vorschläge.`}</p>
        <p class="form-error" role="alert"></p>
        <button type="button" class="btn primary block" id="disc-go">${icon.spark}<span>Vorschläge holen</span></button>
      </div>
      <div id="disc-out">${sugHtml}</div>`
      : '<p class="muted">Für Vorschläge brauchst du den KI-Schlüssel. <a class="text-link" href="#/settings?open=ai">Jetzt einrichten</a></p>'}
    </section>`)}

    ${panel('lists', `<section class="block-sec">
      <h2 class="sec-title">Wunschliste <span class="count">${wish.length || ''}</span></h2>
      ${wish.length ? `<ul class="wish">${wish.map((w) => `<li>
        ${ppSlot('wish-img', w.scientificName, w.name, w.id)}
        <div class="wish-text"><span class="wish-name">${esc(w.name)}</span>${w.scientificName ? `<span class="sci">${esc(w.scientificName)}</span>` : ''}${w.why ? `<span class="muted small">${esc(w.why)}</span>` : ''}</div>
        <div class="wish-actions">
          <button type="button" class="link-btn small" data-bought="${esc(w.id)}">Gekauft</button>
          <button type="button" class="icon-btn" data-unwish="${esc(w.id)}" aria-label="${esc(w.name)} entfernen">${icon.trash}</button>
        </div>
      </li>`).join('')}</ul>` : '<p class="muted">Noch leer. Leg Vorschläge hier ab oder trag selbst etwas ein.</p>'}
      <div class="add-row"><input id="wish-new" placeholder="Pflanze hinzufügen" autocomplete="off"><button type="button" class="btn ghost" id="wish-add">${icon.plus}</button></div>
      <a class="text-link small wish-list-link" href="#/plant/list?to=wish">Mehrere auf einmal? Liste einfügen</a>
    </section>

    <section class="block-sec">
      <h2 class="sec-title">Einkaufsliste <span class="count">${shop.filter((x) => !x.done).length || ''}</span></h2>
      ${shop.length ? `<ul class="shop">${shop.map((x) => `<li class="${x.done ? 'done' : ''}">
        <label class="check"><input type="checkbox" data-shop="${esc(x.id)}" ${x.done ? 'checked' : ''}><span>${esc(x.text)}</span></label>
        <button type="button" class="icon-btn" data-unshop="${esc(x.id)}" aria-label="${esc(x.text)} entfernen">${icon.trash}</button>
      </li>`).join('')}</ul>` : ''}
      <div class="add-row"><input id="shop-new" placeholder="z. B. Kakteenerde" autocomplete="off"><button type="button" class="btn ghost" id="shop-add">${icon.plus}</button></div>
      <div class="seg shop-quick">${SHOP_QUICK.filter((q) => !shop.some((x) => x.text === q && !x.done)).map((q) => `<button type="button" class="seg-btn" data-quick="${esc(q)}">${icon.plus}${esc(q)}</button>`).join('')}</div>
      ${shop.some((x) => x.done) ? '<button type="button" class="link-btn small" id="shop-clear">Erledigte entfernen</button>' : ''}
    </section>`)}`;

  return {
    html,
    title: 'Entdecken',
    bind() {
      const app = document.getElementById('app');
      app.querySelectorAll('[data-dtab]').forEach((b) => b.addEventListener('click', () => {
        discTab = b.dataset.dtab;
        app.querySelectorAll('[data-dtab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
        app.querySelectorAll('[data-dpanel]').forEach((p) => { p.hidden = p.dataset.dpanel !== discTab; });
        history.replaceState(null, '', `#/discover?tab=${discTab}`);
        PP.hydrate(app);
      }));
      Sow.bindSowButtons(app);
      Catalog.bind(app, {
        rerender: async () => { const y = window.scrollY; await render(); window.scrollTo(0, y); },
        onWish: {
          state: async () => ({ species: (await loadAll()).species, wish: await getList('wishlist') }),
          add: async (c) => {
            const cur = await getList('wishlist');
            await setList('wishlist', [...cur, { id: uid(), name: c.name, scientificName: c.sci, why: 'Aus dem Katalog', addedAt: D.todayISO() }]);
            const y = window.scrollY; await render(); window.scrollTo(0, y);
            toast(`${c.name} steht auf der Wunschliste`, { label: 'Ansehen', run: () => go('/discover?tab=lists') });
          },
        },
      });
      PP.hydrate(app);
      const toggle = (attr, key, multi) => app.querySelectorAll(`[${attr}]`).forEach((b) => b.addEventListener('click', () => {
        const v = b.getAttribute(attr);
        if (multi) form[key] = form[key].includes(v) ? form[key].filter((x) => x !== v) : [...form[key], v];
        else form[key] = form[key] === v ? '' : v;
        app.querySelectorAll(`[${attr}]`).forEach((x) => {
          const xv = x.getAttribute(attr);
          x.setAttribute('aria-pressed', String(multi ? form[key].includes(xv) : form[key] === xv));
        });
      }));
      toggle('data-room', 'room', false);
      toggle('data-dir', 'dir', false);
      toggle('data-flag', 'flags', true);

      app.querySelector('#disc-go')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const err = app.querySelector('.disc-ideas .form-error');
        form.wishes = app.querySelector('#disc-wishes').value.trim();
        btn.disabled = true;
        err.textContent = '';
        app.querySelector('#disc-out').innerHTML = '<div class="advice-loading" role="status"><span class="spinner" aria-hidden="true"></span><p>Die KI sucht passende Pflanzen …</p></div>';
        try {
          const res = await AI.suggestPlants({ room: form.room, windowDir: form.dir, wishes: form.wishes, flags: form.flags, owned: ownedNames });
          lastSuggestions = res.suggestions;
          if (res.fallbackFrom) toast(`${AI.modelName(res.fallbackFrom)} war nicht erreichbar, ${AI.modelName(res.usedModel)} hat übernommen.`);
          await render();
          document.getElementById('disc-out')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (ex) {
          app.querySelector('#disc-out').innerHTML = '';
          err.textContent = ex.message;
          btn.disabled = false;
        }
      });

      app.querySelectorAll('[data-wish]').forEach((b) => b.addEventListener('click', async () => {
        const sg = lastSuggestions[Number(b.dataset.wish)];
        await setList('wishlist', [...wish, { id: uid(), name: sg.commonName || sg.scientificName, scientificName: sg.scientificName, why: sg.why, addedAt: D.todayISO() }]);
        toast(`${sg.commonName} steht auf der Wunschliste`, { label: 'Ansehen', run: () => go('/discover?tab=lists') });
        render();
      }));
      const addWish = async () => {
        const input = app.querySelector('#wish-new');
        const name = input.value.trim();
        if (!name) return;
        await setList('wishlist', [...wish, { id: uid(), name, scientificName: '', why: '', addedAt: D.todayISO() }]);
        render();
      };
      app.querySelector('#wish-add').addEventListener('click', addWish);
      app.querySelector('#wish-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addWish(); } });
      app.querySelectorAll('[data-unwish]').forEach((b) => b.addEventListener('click', async () => {
        await setList('wishlist', wish.filter((w) => w.id !== b.dataset.unwish));
        render();
      }));
      app.querySelectorAll('[data-bought]').forEach((b) => b.addEventListener('click', async () => {
        const w = wish.find((x) => x.id === b.dataset.bought);
        await setList('wishlist', wish.filter((x) => x.id !== b.dataset.bought));
        toast(`Glückwunsch! Mach jetzt ein Foto von ${w.name}.`);
        go('/plant/scan?fresh=1');
      }));

      const addShop = async (text) => {
        if (!text) return;
        await setList('shopping', [...shop, { id: uid(), text, done: false }]);
        render();
      };
      app.querySelector('#shop-add').addEventListener('click', () => addShop(app.querySelector('#shop-new').value.trim()));
      app.querySelector('#shop-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addShop(e.target.value.trim()); } });
      app.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => addShop(b.dataset.quick)));
      app.querySelectorAll('[data-shop]').forEach((c) => c.addEventListener('change', async () => {
        await setList('shopping', shop.map((x) => (x.id === c.dataset.shop ? { ...x, done: c.checked } : x)));
        render();
      }));
      app.querySelectorAll('[data-unshop]').forEach((b) => b.addEventListener('click', async () => {
        await setList('shopping', shop.filter((x) => x.id !== b.dataset.unshop));
        render();
      }));
      app.querySelector('#shop-clear')?.addEventListener('click', async () => {
        await setList('shopping', shop.filter((x) => !x.done));
        render();
      });
    },
  };
}
