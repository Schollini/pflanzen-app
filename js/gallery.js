// Foto-Galerie einer Pflanze mit Vorher-nachher-Vergleich.
import { db, uid, requestPersistence } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import {
  esc, topBar, photoUrl, toast, photoPicker, bindPhotoPicker, savePhoto, render,
} from './app.js';

const LABEL = { water: 'Gießen', fertilize: 'Düngen', repot: 'Umtopfen', pest: 'Schädlinge', check: 'Check', photo: 'Fortschritt', stage: 'Ableger' };

// Alle Fotos einer Pflanze, älteste zuerst
export function plantPhotos(plant, events) {
  const list = [];
  if (plant.photoId) list.push({ id: plant.photoId, date: D.toISO(new Date(plant.createdAt || Date.now())), label: 'Erstes Foto' });
  for (const e of events) {
    if (e.photoId && e.photoId !== plant.photoId) list.push({ id: e.photoId, date: e.date, label: LABEL[e.type] || '' });
  }
  return list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export async function viewPhotos(urls, id, params = null) {
  const plant = await db.get('plants', id);
  if (!plant) return { redirect: '/' };
  const events = (await db.byIndex('events', 'plantId', id)) || [];
  const photos = plantPhotos(plant, events);
  const thumbs = await Promise.all(photos.map((p) => photoUrl(p.id, 'thumb', urls)));
  const fulls = photos.length >= 2 ? await Promise.all(photos.map((p) => photoUrl(p.id, 'full', urls))) : [];

  const html = topBar({ backTo: `/plant/${id}`, backLabel: plant.name.length > 14 ? 'Pflanze' : plant.name, title: 'Fotos' })
    + `<div class="gallery-head">
      <p class="muted">${photos.length ? `${photos.length} ${photos.length === 1 ? 'Foto' : 'Fotos'} seit ${esc(D.formatFull(photos[0].date))}` : 'Noch keine Fotos.'}</p>
      <button type="button" class="btn ghost" id="add-photo">${icon.camera}<span>Foto</span></button>
    </div>
    ${photos.length >= 2 ? `<section class="compare" id="compare">
      <div class="cmp-stage">
        <img class="cmp-b" src="${fulls[fulls.length - 1]}" alt="Neueres Foto">
        <img class="cmp-a" src="${fulls[0]}" alt="Älteres Foto">
        <span class="cmp-line" aria-hidden="true"></span>
        <span class="cmp-tag left" id="tag-a">${esc(D.formatDayMonth(photos[0].date))}</span>
        <span class="cmp-tag right" id="tag-b">${esc(D.formatDayMonth(photos[photos.length - 1].date))}</span>
      </div>
      <input type="range" min="0" max="100" value="50" id="cmp-range" aria-label="Vergleich verschieben">
      <p class="muted small">Tipp unten auf ein Foto, um es links oder rechts in den Vergleich zu holen.</p>
      <div class="seg cmp-side"><button type="button" class="seg-btn" data-side="a" aria-pressed="true">Links wählen</button><button type="button" class="seg-btn" data-side="b" aria-pressed="false">Rechts wählen</button></div>
    </section>` : ''}
    <ul class="photo-grid">${photos.map((p, i) => `<li>
      <button type="button" class="pg-item" data-i="${i}" aria-label="Foto vom ${esc(D.formatFull(p.date))}">
        <img src="${thumbs[i]}" alt="">
        <span class="pg-date">${esc(D.formatDayMonth(p.date))}${p.label ? `, ${esc(p.label)}` : ''}</span>
      </button>
    </li>`).join('')}</ul>
    <div id="add-wrap" hidden>${photoPicker('gphoto', 'Fortschrittsfoto aufnehmen')}<button type="button" class="btn primary block" id="save-photo">Foto speichern</button></div>`;

  return {
    html,
    title: `Fotos ${plant.name}`,
    bind() {
      const app = document.getElementById('app');
      const range = app.querySelector('#cmp-range');
      let side = 'a';
      if (range) {
        const imgA = app.querySelector('.cmp-a');
        const line = app.querySelector('.cmp-line');
        const set = () => { imgA.style.clipPath = `inset(0 ${100 - range.value}% 0 0)`; line.style.left = `${range.value}%`; };
        range.addEventListener('input', set);
        set();
        app.querySelectorAll('[data-side]').forEach((b) => b.addEventListener('click', () => {
          side = b.dataset.side;
          app.querySelectorAll('[data-side]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        }));
      }
      app.querySelectorAll('.pg-item').forEach((b) => b.addEventListener('click', () => {
        const i = Number(b.dataset.i);
        if (!range) { document.dispatchEvent(new CustomEvent('open-photo', { detail: photos[i].id })); return; }
        app.querySelector(side === 'a' ? '.cmp-a' : '.cmp-b').src = fulls[i];
        app.querySelector(side === 'a' ? '#tag-a' : '#tag-b').textContent = D.formatDayMonth(photos[i].date);
        app.querySelectorAll('.pg-item').forEach((x) => x.classList.toggle(`sel-${side}`, x === b));
        app.querySelector('#compare').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }));

      const addWrap = app.querySelector('#add-wrap');
      const picker = bindPhotoPicker(app, 'gphoto');
      const openAdd = () => {
        addWrap.hidden = false;
        addWrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      app.querySelector('#add-photo').addEventListener('click', openAdd);
      if (params && params.get('add')) openAdd();
      app.querySelector('#save-photo').addEventListener('click', async () => {
        const ph = await picker.result();
        if (!ph.blobs) { toast('Mach zuerst ein Foto.'); return; }
        const photoId = await savePhoto(ph.blobs);
        await db.put('events', { id: uid(), plantId: id, type: 'photo', date: D.todayISO(), note: '', photoId, createdAt: Date.now() });
        requestPersistence();
        picker.cleanup();
        toast('Foto gespeichert');
        render();
      });
    },
  };
}

// Neuestes Fotodatum einer Pflanze (für die Erinnerung an Fortschrittsfotos)
export function lastPhotoDate(plant, events) {
  const list = plantPhotos(plant, events || []);
  return list.length ? list[list.length - 1].date : null;
}
