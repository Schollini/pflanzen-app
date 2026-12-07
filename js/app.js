import { db, uid, requestPersistence } from './db.js';
import * as D from './dates.js';
import { processPhoto } from './images.js';
import { icon } from './icons.js';

const app = document.getElementById('app');
const tabbar = document.getElementById('tabbar');
const sheet = document.getElementById('sheet');
const confirmDlg = document.getElementById('confirm');
const viewer = document.getElementById('viewer');
const toastEl = document.getElementById('toast');

const MONTH_LABELS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const LIGHT_OPTIONS = ['Sonnig', 'Hell, ohne direkte Sonne', 'Halbschatten', 'Schatten'];

// ---------- Hilfsfunktionen

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const go = (path) => { location.hash = '#' + path; };
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : null; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

let liveUrls = [];
function blobUrl(blob, list) {
  const u = URL.createObjectURL(blob);
  list.push(u);
  return u;
}

async function photoUrl(id, kind, list) {
  if (!id) return null;
  const p = await db.get('photos', id);
  if (!p) return null;
  return blobUrl(p[kind] || p.full, list);
}

async function savePhoto(blobs) {
  if (!blobs) return null;
  const id = uid();
  await db.put('photos', { id, full: blobs.full, thumb: blobs.thumb, createdAt: Date.now() });
  return id;
}

async function loadAll() {
  const [species, plants, events] = await Promise.all([db.all('species'), db.all('plants'), db.all('events')]);
  const speciesById = new Map(species.map((s) => [s.id, s]));
  const eventsByPlant = new Map();
  events
    .sort((a, b) => (b.date === a.date ? (b.createdAt || 0) - (a.createdAt || 0) : b.date < a.date ? -1 : 1))
    .forEach((e) => {
      if (!eventsByPlant.has(e.plantId)) eventsByPlant.set(e.plantId, []);
      eventsByPlant.get(e.plantId).push(e);
    });
  species.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { species, plants, speciesById, eventsByPlant };
}

// ---------- Gießlogik

function intervalFor(plant, species, iso) {
  const winter = D.isWinter(iso);
  const own = winter ? plant.customWinter : plant.customSummer;
  const base = winter ? species?.waterWinter : species?.waterSummer;
  return num(own) || num(base) || 7;
}

function plantStatus(plant, species, events, today) {
  const water = (events || []).filter((e) => e.type === 'water' && e.date <= today);
  const last = water.length ? water[0].date : null;
  if (!last) {
    return { state: 'unknown', last: null, next: today, daysLeft: 0, interval: intervalFor(plant, species, today), fill: 0 };
  }
  const interval = intervalFor(plant, species, last);
  const next = D.addDays(last, interval);
  const daysLeft = D.diffDays(today, next);
  const fill = Math.max(0, Math.min(1, daysLeft / interval));
  const state = daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : daysLeft <= 2 ? 'soon' : 'ok';
  return { state, last, next, daysLeft, interval, fill };
}

function statusText(st) {
  if (st.state === 'unknown') return 'Noch kein Gießen eingetragen';
  if (st.daysLeft === 0) return 'Heute gießen';
  if (st.daysLeft < 0) return `Gießen ${D.relativeDue(st.daysLeft)}`;
  return `Gießen ${D.relativeDue(st.daysLeft)}`;
}

function coverPhotoId(plant, events) {
  if (plant.photoId) return plant.photoId;
  const withPhoto = (events || []).find((e) => e.photoId);
  return withPhoto ? withPhoto.photoId : null;
}

function initials(name) {
  return esc((name || '?').trim().slice(0, 1).toUpperCase());
}

// ---------- Kleine Bausteine

function topBar({ backTo, backLabel = 'Zurück', title = '', action = '' }) {
  return `<header class="bar">
    ${backTo ? `<a class="bar-back" href="#${esc(backTo)}">${icon.back}<span>${esc(backLabel)}</span></a>` : '<span></span>'}
    <span class="bar-title">${esc(title)}</span>
    <span class="bar-action">${action}</span>
  </header>`;
}

function gauge(fill, state, extraClass = '') {
  return `<span class="gauge ${extraClass} is-${state}" style="--fill:${fill.toFixed(3)}"><i></i></span>`;
}

function emptyState(text, href, label) {
  return `<div class="empty">
    <div class="empty-mark">${icon.pot}</div>
    <p>${text}</p>
    <a class="btn primary" href="#${href}">${esc(label)}</a>
  </div>`;
}

// ---------- Ansicht: Startseite

let pendingFill = null;

async function viewHome(urls) {
  const data = await loadAll();
  const today = D.todayISO();
  const winter = D.isWinter(today);

  const head = `<header class="hero">
    <div>
      <h1 class="display">Pflanzen</h1>
      <p class="hero-date">${esc(D.formatLong(today))}</p>
    </div>
    ${data.species.length ? `<a class="round-btn" href="#/plant/new" aria-label="Pflanze hinzufügen">${icon.plus}</a>` : ''}
  </header>`;

  if (!data.species.length) {
    return { html: head + emptyState('Leg zuerst eine Pflanzenart an. Dort legst du fest, wie oft sie im Sommer und im Winter gegossen wird.', '/species/new?back=%2F', 'Art anlegen') };
  }
  if (!data.plants.length) {
    return { html: head + emptyState('Noch keine Pflanzen eingetragen. Füg deine erste Pflanze hinzu, dann siehst du hier, wann sie Wasser braucht.', '/plant/new', 'Pflanze hinzufügen') };
  }

  const items = await Promise.all(data.plants.map(async (p) => {
    const sp = data.speciesById.get(p.speciesId);
    const evs = data.eventsByPlant.get(p.id) || [];
    const st = plantStatus(p, sp, evs, today);
    const img = await photoUrl(coverPhotoId(p, evs), 'thumb', urls);
    return { p, sp, st, img };
  }));

  const due = items.filter((i) => ['overdue', 'today', 'unknown'].includes(i.st.state));
  const soon = items.filter((i) => i.st.state === 'soon');
  const later = items.filter((i) => i.st.state === 'ok');
  const byDue = (a, b) => a.st.daysLeft - b.st.daysLeft || a.p.name.localeCompare(b.p.name, 'de');
  [due, soon, later].forEach((g) => g.sort(byDue));

  const row = ({ p, sp, st, img }) => `<li class="row is-${st.state}">
    <a class="row-link" href="#/plant/${esc(p.id)}">
      <span class="thumb">${img ? `<img src="${img}" alt="">` : `<span class="thumb-empty">${initials(p.name)}</span>`}</span>
      <span class="row-text">
        <span class="row-name">${esc(p.name)}</span>
        <span class="row-meta">${esc([sp?.name, p.location].filter(Boolean).join(', '))}</span>
        <span class="row-due">${esc(statusText(st))}</span>
      </span>
    </a>
    <button class="water-btn" type="button" data-water="${esc(p.id)}" aria-label="Gießen eintragen: ${esc(p.name)}">
      ${gauge(st.fill, st.state)}
    </button>
  </li>`;

  const group = (title, list, note = '') => (list.length ? `<section class="group">
    <h2 class="group-title">${esc(title)} <span class="count">${list.length}</span></h2>
    ${note}
    <ul class="rows">${list.map(row).join('')}</ul>
  </section>` : '');

  const allDone = !due.length ? `<p class="calm">Heute ist nichts zu gießen.</p>` : '';

  const html = head
    + `<p class="season">${winter ? 'Winterzeit, Oktober bis März: Es gelten die Winter-Gießabstände.' : 'Sommerzeit, April bis September: Es gelten die Sommer-Gießabstände.'}</p>`
    + allDone
    + group('Heute gießen', due)
    + group('In den nächsten Tagen', soon)
    + group('Später', later)
    + `<p class="hint-small">Tipp auf den Wasserstand, um Gießen für heute einzutragen.</p>`;

  return {
    html,
    bind() {
      if (pendingFill) {
        const btn = app.querySelector(`[data-water="${CSS.escape(pendingFill)}"] .gauge`);
        pendingFill = null;
        if (btn && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const target = btn.style.getPropertyValue('--fill');
          btn.classList.add('no-anim');
          btn.style.setProperty('--fill', '0');
          btn.getBoundingClientRect();
          btn.classList.remove('no-anim');
          requestAnimationFrame(() => btn.style.setProperty('--fill', target));
        }
      }
    },
  };
}

async function quickWater(plantId, btn) {
  if (btn) btn.disabled = true;
  try {
    const plant = await db.get('plants', plantId);
    if (!plant) return;
    const ev = { id: uid(), plantId, type: 'water', date: D.todayISO(), note: '', photoId: null, createdAt: Date.now() };
    await db.put('events', ev);
    requestPersistence();
    pendingFill = plantId;
    await render();
    toast(`Gießen eingetragen: ${plant.name}`, {
      label: 'Rückgängig',
      run: async () => { await db.del('events', ev.id); render(); },
    });
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ---------- Ansicht: Pflanze

async function viewPlant(urls, id) {
  const plant = await db.get('plants', id);
  if (!plant) return { redirect: '/' };
  const species = await db.get('species', plant.speciesId);
  const events = ((await db.byIndex('events', 'plantId', id)) || [])
    .sort((a, b) => (b.date === a.date ? (b.createdAt || 0) - (a.createdAt || 0) : b.date < a.date ? -1 : 1));
  const today = D.todayISO();
  const st = plantStatus(plant, species, events, today);
  const cover = await photoUrl(coverPhotoId(plant, events), 'full', urls);

  const ownSummer = num(plant.customSummer);
  const ownWinter = num(plant.customWinter);
  const summer = ownSummer || num(species?.waterSummer) || 7;
  const winterDays = ownWinter || num(species?.waterWinter) || 7;

  const nextLine = st.state === 'unknown'
    ? 'Trag das letzte Gießen ein, dann wird der nächste Termin berechnet.'
    : st.daysLeft < 0
      ? `Fällig seit ${D.formatLong(st.next)}`
      : `Nächstes Gießen am ${D.formatLong(st.next)}`;

  const lastLine = st.last ? `Zuletzt gegossen ${D.relativePast(D.diffDays(st.last, today))}` : '';
  const currentInterval = `Jetzt alle ${st.interval} Tage, ${D.isWinter(today) ? 'Winterabstand' : 'Sommerabstand'}`;

  const care = [
    ['Gießen', `Sommer alle ${summer} Tage, Winter alle ${winterDays} Tage${ownSummer || ownWinter ? ' (eigene Werte für diese Pflanze)' : ''}`],
    ['Düngen', D.monthsText(species?.fertilizeMonths) || 'Nicht festgelegt'],
    ['Umtopfen', D.monthsText(species?.repotMonths) || 'Nicht festgelegt'],
    ['Licht', species?.light || ''],
    ['Erde', species?.soil || ''],
    ['Hinweise zur Art', species?.notes || ''],
    ['Notizen', plant.notes || ''],
  ].filter(([, v]) => v);

  const historyItems = await Promise.all(events.map(async (e) => {
    const thumb = await photoUrl(e.photoId, 'thumb', urls);
    return `<li class="tl-item">
      <div class="tl-dot">${icon.dropFilled}</div>
      <div class="tl-body">
        <p class="tl-date">${esc(D.formatFull(e.date))} <span>${esc(D.relativePast(D.diffDays(e.date, today)))}</span></p>
        ${e.note ? `<p class="tl-note">${esc(e.note)}</p>` : ''}
        ${thumb ? `<button class="tl-photo" type="button" data-photo="${esc(e.photoId)}" aria-label="Foto vergrößern"><img src="${thumb}" alt="Foto vom ${esc(D.formatFull(e.date))}"></button>` : ''}
      </div>
      <button class="tl-del" type="button" data-del-event="${esc(e.id)}" aria-label="Eintrag vom ${esc(D.formatFull(e.date))} löschen">${icon.trash}</button>
    </li>`;
  }));

  const html = topBar({ backTo: '/', backLabel: 'Pflanzen', action: `<a class="bar-link" href="#/plant/${esc(id)}/edit">Bearbeiten</a>` })
    + `<div class="cover ${cover ? '' : 'cover-empty'}">${cover ? `<button type="button" class="cover-btn" data-photo="${esc(coverPhotoId(plant, events))}" aria-label="Foto vergrößern"><img src="${cover}" alt=""></button>` : `<span>${initials(plant.name)}</span>`}</div>
    <div class="plant-head">
      <h1 class="display small">${esc(plant.name)}</h1>
      <p class="plant-meta">${esc([species?.name, plant.location].filter(Boolean).join(', '))}</p>
    </div>
    <section class="status-card is-${st.state}">
      <div class="status-top">
        <p class="status-big">${esc(statusText(st))}</p>
        ${gauge(st.fill, st.state, 'wide')}
      </div>
      <p class="status-line">${esc(nextLine)}</p>
      ${lastLine ? `<p class="status-line muted">${esc(lastLine)}. ${esc(currentInterval)}.</p>` : `<p class="status-line muted">${esc(currentInterval)}.</p>`}
      <button class="btn primary block" type="button" id="water-open">${icon.drop}<span>Gießen eintragen</span></button>
    </section>
    <section class="block-sec">
      <h2 class="sec-title">Pflege</h2>
      <dl class="care">${care.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${species ? `<a class="text-link" href="#/species/${esc(species.id)}/edit?back=${encodeURIComponent('/plant/' + id)}">Pflegewerte der Art ${esc(species.name)} bearbeiten</a>` : ''}
    </section>
    <section class="block-sec">
      <h2 class="sec-title">Verlauf</h2>
      ${events.length ? `<ol class="timeline">${historyItems.join('')}</ol>` : '<p class="muted">Noch kein Gießen eingetragen.</p>'}
    </section>`;

  return {
    html,
    title: plant.name,
    bind() {
      app.querySelector('#water-open').addEventListener('click', () => openWaterSheet(plant));
      app.querySelectorAll('[data-del-event]').forEach((b) => b.addEventListener('click', async () => {
        const ev = events.find((e) => e.id === b.dataset.delEvent);
        const ok = await confirmBox(`Eintrag vom ${D.formatFull(ev.date)} löschen?`, 'Eintrag löschen');
        if (!ok) return;
        await db.del('events', ev.id);
        if (ev.photoId) await db.del('photos', ev.photoId);
        render();
      }));
    },
  };
}

// ---------- Gießen eintragen (Blatt von unten)

function photoPicker(name, label) {
  return `<div class="photo-pick" data-picker="${name}">
    <input type="file" accept="image/*" id="${name}-input" class="visually-hidden">
    <div class="photo-preview" hidden><img alt="Vorschau"><button type="button" class="photo-remove">${icon.close}<span>Foto entfernen</span></button></div>
    <label for="${name}-input" class="btn ghost photo-add">${icon.camera}<span>${esc(label)}</span></label>
    <p class="photo-status" role="status"></p>
  </div>`;
}

// Verbindet einen Foto-Auswähler; gibt Funktionen zum Abfragen zurück.
function bindPhotoPicker(root, name, initialUrl = null, onClear = () => {}) {
  const wrap = root.querySelector(`[data-picker="${name}"]`);
  const input = wrap.querySelector('input');
  const preview = wrap.querySelector('.photo-preview');
  const img = preview.querySelector('img');
  const addLabel = wrap.querySelector('.photo-add span');
  const status = wrap.querySelector('.photo-status');
  const state = { blobs: null, removed: false, busy: null, url: null };
  const origLabel = addLabel.textContent;

  const show = (url) => {
    img.src = url;
    preview.hidden = !url;
    addLabel.textContent = url ? 'Anderes Foto wählen' : origLabel;
  };
  if (initialUrl) show(initialUrl);

  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    if (!file) return;
    status.textContent = 'Foto wird vorbereitet …';
    state.busy = processPhoto(file).then((blobs) => {
      if (state.url) URL.revokeObjectURL(state.url);
      state.blobs = blobs;
      state.removed = false;
      state.url = URL.createObjectURL(blobs.thumb);
      show(state.url);
      status.textContent = '';
    }).catch((err) => {
      status.textContent = err.message;
    }).finally(() => {
      state.busy = null;
      input.value = '';
    });
  });

  preview.querySelector('.photo-remove').addEventListener('click', () => {
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = null;
    state.blobs = null;
    state.removed = true;
    show(null);
    onClear();
  });

  return {
    async result() { if (state.busy) await state.busy; return state; },
    setBlobs(blobs) {
      state.blobs = blobs;
      state.url = URL.createObjectURL(blobs.thumb);
      show(state.url);
    },
    cleanup() { if (state.url) URL.revokeObjectURL(state.url); },
  };
}

function openWaterSheet(plant) {
  const today = D.todayISO();
  sheet.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Gießen eintragen</h2>
    <p class="sheet-sub">${esc(plant.name)}</p>
    <label class="field"><span>Datum</span><input type="date" name="date" value="${today}" max="${today}" required></label>
    ${photoPicker('wphoto', 'Foto hinzufügen')}
    <label class="field"><span>Notiz <em>optional</em></span><textarea name="note" rows="2" placeholder="z. B. Erde war sehr trocken"></textarea></label>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">Gießen eintragen</button>
    </div>
  </form>`;
  const form = sheet.querySelector('form');
  const picker = bindPhotoPicker(sheet, 'wphoto');
  const close = () => { picker.cleanup(); sheet.close(); };
  form.querySelector('[data-cancel]').addEventListener('click', close);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const date = form.date.value;
    const err = form.querySelector('.form-error');
    if (!date) { err.textContent = 'Wähl ein Datum aus.'; return; }
    if (date > today) { err.textContent = 'Das Datum darf nicht in der Zukunft liegen.'; return; }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const ph = await picker.result();
      const photoId = await savePhoto(ph.blobs);
      await db.put('events', { id: uid(), plantId: plant.id, type: 'water', date, note: form.note.value.trim(), photoId, createdAt: Date.now() });
      requestPersistence();
      close();
      await render();
      toast(`Gießen eingetragen: ${plant.name}`);
    } catch (ex) {
      err.textContent = `Speichern fehlgeschlagen: ${ex.message}`;
      submit.disabled = false;
    }
  });
  sheet.showModal();
}

// ---------- Ansicht: Pflanze anlegen oder bearbeiten

let plantDraft = null;
let lastCreatedSpeciesId = null;

async function viewPlantForm(urls, id, params, path) {
  const species = (await db.all('species')).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const plants = await db.all('plants');
  const plant = id ? await db.get('plants', id) : null;
  if (id && !plant) return { redirect: '/' };
  if (!species.length) return { redirect: `/species/new?back=${encodeURIComponent(path)}` };

  const draft = plantDraft && plantDraft.path === path ? plantDraft : null;
  plantDraft = null;
  const v = draft ? draft.values : {
    name: plant?.name || '',
    speciesId: plant?.speciesId || '',
    location: plant?.location || '',
    lastWatered: '',
    customSummer: plant?.customSummer || '',
    customWinter: plant?.customWinter || '',
    notes: plant?.notes || '',
  };
  if (lastCreatedSpeciesId && species.some((s) => s.id === lastCreatedSpeciesId)) v.speciesId = lastCreatedSpeciesId;
  lastCreatedSpeciesId = null;
  if (!v.speciesId && species.length === 1) v.speciesId = species[0].id;

  const currentPhoto = plant?.photoId && !(draft && draft.photoRemoved) ? await photoUrl(plant.photoId, 'thumb', urls) : null;
  const locations = [...new Set(plants.map((p) => p.location).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const sel = species.find((s) => s.id === v.speciesId);
  const today = D.todayISO();

  const html = topBar({ backTo: id ? `/plant/${id}` : '/', backLabel: id ? 'Pflanze' : 'Pflanzen', title: id ? 'Pflanze bearbeiten' : 'Neue Pflanze' })
    + `<form class="form" id="plant-form" novalidate>
      <label class="field"><span>Name</span><input name="name" value="${esc(v.name)}" placeholder="z. B. Palme Wohnzimmer" autocomplete="off" required></label>
      <div class="field">
        <label for="speciesId"><span>Pflanzenart</span></label>
        <select name="speciesId" id="speciesId" required>
          <option value="">Art auswählen</option>
          ${species.map((s) => `<option value="${esc(s.id)}" ${s.id === v.speciesId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
        <a href="#" class="text-link" id="new-species">Neue Art anlegen</a>
      </div>
      <label class="field"><span>Standort <em>optional</em></span><input name="location" value="${esc(v.location)}" list="locations" placeholder="z. B. Wohnzimmer, Fenster Süd" autocomplete="off"></label>
      <datalist id="locations">${locations.map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
      <div class="field"><span class="label">Foto <em>optional</em></span>${photoPicker('pphoto', 'Foto hinzufügen')}</div>
      ${id ? '' : `<label class="field"><span>Zuletzt gegossen <em>optional</em></span><input type="date" name="lastWatered" value="${esc(v.lastWatered)}" max="${today}"><small>Leer lassen, wenn du es nicht weißt. Dann steht die Pflanze unter „Heute gießen“.</small></label>`}
      <details class="more" ${v.customSummer || v.customWinter ? 'open' : ''}>
        <summary>Eigene Gießabstände für diese Pflanze</summary>
        <p class="muted small">Nur ausfüllen, wenn diese Pflanze anders gegossen wird als ihre Art, z. B. weil sie an einem wärmeren Platz steht.</p>
        <div class="two">
          <label class="field"><span>Sommer, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="customSummer" value="${esc(v.customSummer)}" placeholder="${esc(sel?.waterSummer || '')}"></label>
          <label class="field"><span>Winter, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="customWinter" value="${esc(v.customWinter)}" placeholder="${esc(sel?.waterWinter || '')}"></label>
        </div>
      </details>
      <label class="field"><span>Notizen <em>optional</em></span><textarea name="notes" rows="3" placeholder="z. B. gekauft im Dezember, verträgt keine Zugluft">${esc(v.notes)}</textarea></label>
      <p class="form-error" role="alert"></p>
      <button type="submit" class="btn primary block">Pflanze speichern</button>
      ${id ? `<button type="button" class="btn danger block" id="delete-plant">${icon.trash}<span>Pflanze löschen</span></button>` : ''}
    </form>`;

  return {
    html,
    title: id ? 'Pflanze bearbeiten' : 'Neue Pflanze',
    bind() {
      const form = app.querySelector('#plant-form');
      let photoRemoved = draft ? !!draft.photoRemoved : false;
      const picker = bindPhotoPicker(app, 'pphoto', currentPhoto, () => { photoRemoved = true; });
      if (draft && draft.photoBlobs) picker.setBlobs(draft.photoBlobs);
      const values = () => Object.fromEntries(['name', 'speciesId', 'location', 'lastWatered', 'customSummer', 'customWinter', 'notes']
        .map((k) => [k, form[k] ? form[k].value : '']));

      form.speciesId.addEventListener('change', () => {
        const s = species.find((x) => x.id === form.speciesId.value);
        form.customSummer.placeholder = s ? s.waterSummer : '';
        form.customWinter.placeholder = s ? s.waterWinter : '';
      });

      app.querySelector('#new-species').addEventListener('click', async (e) => {
        e.preventDefault();
        const ph = await picker.result();
        plantDraft = { path, values: values(), photoBlobs: ph.blobs, photoRemoved: photoRemoved || ph.removed };
        go(`/species/new?back=${encodeURIComponent(path)}`);
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = form.querySelector('.form-error');
        const val = values();
        if (!val.name.trim()) { err.textContent = 'Gib der Pflanze einen Namen.'; form.name.focus(); return; }
        if (!val.speciesId) { err.textContent = 'Wähl eine Pflanzenart aus.'; form.speciesId.focus(); return; }
        if (val.lastWatered && val.lastWatered > today) { err.textContent = 'Das Datum „Zuletzt gegossen“ darf nicht in der Zukunft liegen.'; return; }
        const submit = form.querySelector('[type="submit"]');
        submit.disabled = true;
        try {
          const ph = await picker.result();
          const record = plant ? { ...plant } : { id: uid(), createdAt: Date.now(), photoId: null };
          record.name = val.name.trim();
          record.speciesId = val.speciesId;
          record.location = val.location.trim();
          record.customSummer = num(val.customSummer);
          record.customWinter = num(val.customWinter);
          record.notes = val.notes.trim();
          if (ph.blobs) {
            if (record.photoId) await db.del('photos', record.photoId);
            record.photoId = await savePhoto(ph.blobs);
          } else if ((photoRemoved || ph.removed) && record.photoId) {
            await db.del('photos', record.photoId);
            record.photoId = null;
          }
          await db.put('plants', record);
          if (!plant && val.lastWatered) {
            await db.put('events', { id: uid(), plantId: record.id, type: 'water', date: val.lastWatered, note: '', photoId: null, createdAt: Date.now() });
          }
          requestPersistence();
          picker.cleanup();
          toast(plant ? 'Änderungen gespeichert' : `${record.name} hinzugefügt`);
          go(`/plant/${record.id}`);
        } catch (ex) {
          err.textContent = `Speichern fehlgeschlagen: ${ex.message}`;
          submit.disabled = false;
        }
      });

      const del = app.querySelector('#delete-plant');
      if (del) {
        del.addEventListener('click', async () => {
          const ok = await confirmBox(`${plant.name} mit allen Fotos und Einträgen löschen? Das lässt sich nicht rückgängig machen.`, 'Pflanze löschen');
          if (!ok) return;
          const evs = await db.byIndex('events', 'plantId', plant.id);
          for (const ev of evs) {
            if (ev.photoId) await db.del('photos', ev.photoId);
            await db.del('events', ev.id);
          }
          if (plant.photoId) await db.del('photos', plant.photoId);
          await db.del('plants', plant.id);
          toast(`${plant.name} gelöscht`);
          go('/');
        });
      }
    },
  };
}

// ---------- Ansicht: Arten

async function viewSpeciesList() {
  const { species, plants } = await loadAll();
  const counts = new Map();
  plants.forEach((p) => counts.set(p.speciesId, (counts.get(p.speciesId) || 0) + 1));

  const head = `<header class="hero">
    <div>
      <h1 class="display">Arten</h1>
      <p class="hero-date">Hier legst du fest, wie oft jede Art gegossen wird.</p>
    </div>
    ${species.length ? `<a class="round-btn" href="#/species/new" aria-label="Art anlegen">${icon.plus}</a>` : ''}
  </header>`;

  if (!species.length) {
    return { html: head + emptyState('Noch keine Pflanzenarten. Leg eine Art an, z. B. „Monstera“, mit ihren Gießabständen für Sommer und Winter.', '/species/new', 'Art anlegen') };
  }

  const html = head + `<ul class="rows species-rows">${species.map((s) => {
    const n = counts.get(s.id) || 0;
    return `<li class="row"><a class="row-link" href="#/species/${esc(s.id)}/edit">
      <span class="thumb thumb-leaf">${icon.leaf}</span>
      <span class="row-text">
        <span class="row-name">${esc(s.name)}</span>
        <span class="row-meta">Sommer alle ${esc(s.waterSummer)} Tage, Winter alle ${esc(s.waterWinter)} Tage</span>
        <span class="row-meta">${n ? plural(n, 'Pflanze', 'Pflanzen') : 'Noch keine Pflanze'}</span>
      </span>
      <span class="row-chevron">${icon.chevron}</span>
    </a></li>`;
  }).join('')}</ul>
  <p class="hint-small">Deine Daten bleiben auf diesem Gerät.</p>`;

  return { html };
}

function monthChips(name, selected) {
  const set = new Set(selected || []);
  return `<div class="months">${MONTH_LABELS.map((m, i) => `<label class="chip"><input type="checkbox" name="${name}" value="${i + 1}" ${set.has(i + 1) ? 'checked' : ''}><span>${m}</span></label>`).join('')}</div>`;
}

async function viewSpeciesForm(urls, id, params) {
  const sp = id ? await db.get('species', id) : null;
  if (id && !sp) return { redirect: '/species' };
  const backParam = params.get('back');
  const backTo = backParam || '/species';
  const plants = id ? (await db.all('plants')).filter((p) => p.speciesId === id) : [];

  const html = topBar({ backTo, title: id ? 'Art bearbeiten' : 'Neue Art' })
    + `<form class="form" id="species-form" novalidate>
      <label class="field"><span>Name der Art</span><input name="name" value="${esc(sp?.name || '')}" placeholder="z. B. Monstera" autocomplete="off" required></label>
      <fieldset class="field">
        <legend>Gießen</legend>
        <div class="two">
          <label class="field"><span>Sommer, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="waterSummer" value="${esc(sp?.waterSummer || '')}" placeholder="z. B. 7" required></label>
          <label class="field"><span>Winter, alle … Tage</span><input type="number" inputmode="numeric" min="1" max="365" name="waterWinter" value="${esc(sp?.waterWinter || '')}" placeholder="z. B. 14" required></label>
        </div>
        <small>Sommer ist April bis September, Winter Oktober bis März.</small>
      </fieldset>
      <fieldset class="field">
        <legend>Düngen <em>optional</em></legend>
        ${monthChips('fertilize', sp?.fertilizeMonths)}
        <small>Tipp die Monate an, in denen gedüngt wird.</small>
      </fieldset>
      <fieldset class="field">
        <legend>Umtopfen <em>optional</em></legend>
        ${monthChips('repot', sp?.repotMonths)}
        <small>Die besten Monate zum Umtopfen.</small>
      </fieldset>
      <label class="field"><span>Licht <em>optional</em></span>
        <select name="light">
          <option value="">Nicht festgelegt</option>
          ${LIGHT_OPTIONS.map((o) => `<option ${sp?.light === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
        </select>
      </label>
      <label class="field"><span>Erde <em>optional</em></span><textarea name="soil" rows="2" placeholder="z. B. 2 Teile Zimmerpflanzenerde, 1 Teil Bims">${esc(sp?.soil || '')}</textarea></label>
      <label class="field"><span>Hinweise <em>optional</em></span><textarea name="notes" rows="3" placeholder="z. B. mag hohe Luftfeuchtigkeit, kalkarmes Wasser">${esc(sp?.notes || '')}</textarea></label>
      <p class="form-error" role="alert"></p>
      <button type="submit" class="btn primary block">Art speichern</button>
      ${id ? `<button type="button" class="btn danger block" id="delete-species">${icon.trash}<span>Art löschen</span></button>` : ''}
    </form>`;

  return {
    html,
    title: id ? 'Art bearbeiten' : 'Neue Art',
    bind() {
      const form = app.querySelector('#species-form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = form.querySelector('.form-error');
        const name = form.name.value.trim();
        const summer = num(form.waterSummer.value);
        const winter = num(form.waterWinter.value);
        if (!name) { err.textContent = 'Gib der Art einen Namen.'; form.name.focus(); return; }
        if (!summer || summer > 365) { err.textContent = 'Trag für den Sommer eine Zahl zwischen 1 und 365 Tagen ein.'; form.waterSummer.focus(); return; }
        if (!winter || winter > 365) { err.textContent = 'Trag für den Winter eine Zahl zwischen 1 und 365 Tagen ein.'; form.waterWinter.focus(); return; }
        const months = (n) => [...form.querySelectorAll(`input[name="${n}"]:checked`)].map((c) => Number(c.value));
        const record = {
          ...(sp || { id: uid(), createdAt: Date.now() }),
          name,
          waterSummer: summer,
          waterWinter: winter,
          fertilizeMonths: months('fertilize'),
          repotMonths: months('repot'),
          light: form.light.value,
          soil: form.soil.value.trim(),
          notes: form.notes.value.trim(),
        };
        try {
          await db.put('species', record);
          requestPersistence();
          if (!sp) lastCreatedSpeciesId = record.id;
          toast(sp ? 'Änderungen gespeichert' : `Art ${name} angelegt`);
          go(backTo);
        } catch (ex) {
          err.textContent = `Speichern fehlgeschlagen: ${ex.message}`;
        }
      });

      const del = app.querySelector('#delete-species');
      if (del) {
        del.addEventListener('click', async () => {
          if (plants.length) {
            await confirmBox(`Diese Art wird noch von ${plural(plants.length, 'Pflanze', 'Pflanzen')} genutzt (${plants.map((p) => p.name).join(', ')}). Ordne sie zuerst einer anderen Art zu oder lösche sie.`, null);
            return;
          }
          const ok = await confirmBox(`Art ${sp.name} löschen?`, 'Art löschen');
          if (!ok) return;
          await db.del('species', sp.id);
          toast(`Art ${sp.name} gelöscht`);
          go('/species');
        });
      }
    },
  };
}

// ---------- Dialoge, Foto-Ansicht, Hinweise

function confirmBox(text, okLabel) {
  return new Promise((resolve) => {
    confirmDlg.innerHTML = `<form method="dialog" class="confirm-form">
      <p>${esc(text)}</p>
      <div class="confirm-actions">
        ${okLabel ? `<button value="no" class="btn ghost">Abbrechen</button><button value="yes" class="btn danger">${esc(okLabel)}</button>` : '<button value="no" class="btn primary">Verstanden</button>'}
      </div>
    </form>`;
    confirmDlg.addEventListener('close', () => resolve(confirmDlg.returnValue === 'yes'), { once: true });
    confirmDlg.returnValue = '';
    confirmDlg.showModal();
  });
}

let viewerUrl = null;
async function openPhoto(photoId) {
  const p = await db.get('photos', photoId);
  if (!p) return;
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = URL.createObjectURL(p.full);
  viewer.innerHTML = `<button type="button" class="viewer-close" aria-label="Schließen">${icon.close}</button><img src="${viewerUrl}" alt="">`;
  viewer.showModal();
}
viewer.addEventListener('click', () => viewer.close());
viewer.addEventListener('close', () => { if (viewerUrl) { URL.revokeObjectURL(viewerUrl); viewerUrl = null; } });

// Tippen neben das Blatt schließt es
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

let toastTimer;
function toast(text, action) {
  clearTimeout(toastTimer);
  toastEl.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  toastEl.classList.add('show');
  if (action) {
    toastEl.querySelector('button').addEventListener('click', () => {
      toastEl.classList.remove('show');
      action.run();
    }, { once: true });
  }
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), action ? 5000 : 2600);
}

// ---------- Navigation

const routes = [
  [/^\/$/, viewHome, 'home'],
  [/^\/plant\/new$/, (u, p, path) => viewPlantForm(u, null, p, path), null],
  [/^\/plant\/([^/]+)\/edit$/, (u, id, p, path) => viewPlantForm(u, id, p, path), null],
  [/^\/plant\/([^/]+)$/, (u, id) => viewPlant(u, id), null],
  [/^\/species$/, viewSpeciesList, 'species'],
  [/^\/species\/new$/, (u, p) => viewSpeciesForm(u, null, p), null],
  [/^\/species\/([^/]+)\/edit$/, (u, id, p) => viewSpeciesForm(u, id, p), null],
];

let renderToken = 0;
let lastPath = null;

async function render() {
  const token = ++renderToken;
  const raw = decodeURI(location.hash.slice(1)) || '/';
  const [path, qs] = raw.split('?');
  const params = new URLSearchParams(qs || '');
  const match = routes.map(([re, fn, tab]) => [path.match(re), fn, tab]).find(([m]) => m);
  if (!match) { go('/'); return; }
  const [m, fn, tab] = match;
  const urls = [];
  let view;
  try {
    view = await fn(urls, ...m.slice(1), params, raw);
  } catch (ex) {
    console.error(ex);
    view = { html: `<div class="empty"><p>Die Ansicht konnte nicht geladen werden: ${esc(ex.message)}</p><a class="btn primary" href="#/">Zur Startseite</a></div>` };
  }
  if (token !== renderToken) { urls.forEach(URL.revokeObjectURL); return; }
  if (view.redirect) { urls.forEach(URL.revokeObjectURL); go(view.redirect); return; }

  app.innerHTML = view.html;
  liveUrls.forEach(URL.revokeObjectURL);
  liveUrls = urls;
  document.title = view.title ? `${view.title} – Pflanzen` : 'Pflanzen';
  tabbar.hidden = !tab;
  tabbar.querySelectorAll('a').forEach((a) => a.setAttribute('aria-current', a.dataset.tab === tab ? 'page' : 'false'));
  document.body.classList.toggle('has-tabbar', !!tab);
  if (path !== lastPath) window.scrollTo(0, 0);
  lastPath = path;
  if (view.bind) view.bind();
}

app.addEventListener('click', (e) => {
  const w = e.target.closest('[data-water]');
  if (w) { e.preventDefault(); quickWater(w.dataset.water, w); return; }
  const p = e.target.closest('[data-photo]');
  if (p) { e.preventDefault(); openPhoto(p.dataset.photo); }
});

window.addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => {
  // Nach Mitternacht oder nach längerer Pause neu berechnen,
  // aber nie in einem Formular (die Kamera-App würde sonst Eingaben löschen).
  if (document.visibilityState !== 'visible' || sheet.open || confirmDlg.open) return;
  const path = (location.hash.slice(1) || '/').split('?')[0];
  if (path === '/' || path === '/species' || (/^\/plant\/[^/]+$/.test(path) && path !== '/plant/new')) render();
});

tabbar.innerHTML = `
  <a href="#/" data-tab="home">${icon.pot}<span>Pflanzen</span></a>
  <a href="#/species" data-tab="species">${icon.leaf}<span>Arten</span></a>`;

render();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
