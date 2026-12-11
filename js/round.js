// Gießrunde: nacheinander durch alle fälligen Pflanzen.
import { db, uid, requestPersistence } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import { emptyArt } from './art.js';
import { inWater } from './cuttings.js';
import { waterAmount, formatMl } from './water.js';
import * as Twin from './twin.js';
import { plantProgress, figureFor } from './progress.js';
import {
  esc, loadAll, plantStatus, statusText, photoUrl, coverPhotoId, topBar, shortText, plural, needsWater,
} from './app.js';

export async function viewRound(urls, params = null) {
  const data = await loadAll();
  const today = D.todayISO();
  const items = [];
  // Von der Startseite aus einem Reiter: nur drinnen oder nur draußen
  const where = params?.get?.('where');
  for (const p of data.plants) {
    const sp = data.speciesById.get(p.speciesId);
    if (!needsWater(p, sp)) continue;
    if (where === 'out' && !p.outdoor) continue;
    if (where === 'in' && p.outdoor) continue;
    const evs = data.eventsByPlant.get(p.id) || [];
    const st = plantStatus(p, sp, evs, today);
    if (!['overdue', 'today', 'unknown'].includes(st.state)) continue;
    const id = coverPhotoId(p, evs);
    items.push({ p, sp, st, evs, amt: waterAmount(p, sp, today), img: await photoUrl(id, 'full', urls) });
  }
  // Raum für Raum, innerhalb eines Raums die dringendsten zuerst
  const room = (x) => (x.p.location || '').trim();
  items.sort((a, b) => (!room(a)) - (!room(b)) || room(a).localeCompare(room(b), 'de') || a.st.daysLeft - b.st.daysLeft);

  const shell = topBar({ backTo: '/', backLabel: 'Beenden', title: where === 'out' ? 'Gießrunde draußen' : where === 'in' ? 'Gießrunde drinnen' : 'Gießrunde' }) + '<div id="round" class="round"></div>';
  if (!items.length) {
    return {
      html: shell,
      title: 'Gießrunde',
      bind() {
        document.getElementById('round').innerHTML = `<div class="empty"><div class="empty-art">${emptyArt}</div>
          <p>Heute ist nichts fällig. Deine Pflanzen sind versorgt.</p><a class="btn primary" href="#/">Zur Startseite</a></div>`;
      },
    };
  }

  return {
    html: shell,
    title: 'Gießrunde',
    bind() {
      const root = document.getElementById('round');
      let i = 0;
      const done = []; // { item, action: 'water'|'skip', eventId }

      const step = () => {
        if (i >= items.length) return finish();
        const { p, sp, st, img, amt } = items[i];
        const rest = items.slice(i).filter((x) => x.amt.ml && !x.amt.reservoir && x.amt.source !== 'ableger').reduce((sum, x) => sum + x.amt.ml, 0);
        const prevRoom = i > 0 ? (items[i - 1].p.location || '') : null;
        const roomChange = (p.location || '') !== prevRoom;
        const hint = sp?.short?.water || shortText(sp?.waterMethod, 60);
        const last = st.last ? `Zuletzt ${D.relativePast(D.diffDays(st.last, today))}` : 'Noch nie eingetragen';
        root.innerHTML = `
          <div class="round-progress" aria-label="Pflanze ${i + 1} von ${items.length}">
            <span style="--p:${((i) / items.length).toFixed(3)}"></span>
          </div>
          <p class="round-count">${i + 1} von ${items.length}${p.location && roomChange ? `, jetzt: <strong>${esc(p.location)}</strong>` : ''}</p>
          ${rest ? `<p class="round-can">${icon.drop}<span>${i === 0 ? 'Für die ganze Runde' : 'Für den Rest der Runde'}: <b>ca. ${esc(formatMl(rest))}</b> Wasser</span></p>` : ''}
          <article class="round-card ${Twin.applies(p) ? 'has-feel' : ''}">
            <div class="round-img">${img ? `<img src="${img}" alt="">` : `<span class="round-fig">${figureFor(plantProgress(p, sp, items[i].evs, today), sp)}</span>`}</div>
            <div class="round-body">
              <h2 class="round-name">${esc(p.name)}</h2>
              <p class="round-meta">${esc([sp?.name, p.location].filter(Boolean).join(', '))}</p>
              <p class="round-status is-${st.state}">${esc(statusText(st, p))}</p>
              <p class="round-ml">${icon.drop}<b>${esc(amt.reservoir ? 'Reservoir auffüllen' : amt.label)}</b></p>
              <p class="round-meta">${esc(last)}</p>
              ${hint ? `<p class="round-hint">${icon.drop}<span>${esc(hint)}</span></p>` : ''}
            </div>
          </article>
          ${Twin.applies(p) ? `<div class="round-feel">
            <p class="round-feel-q">Fühl kurz in die Erde:</p>
            <div class="seg">
              <button type="button" class="seg-btn" data-feel="feucht">Noch feucht</button>
              <button type="button" class="seg-btn" data-feel="richtig">Oben trocken</button>
              <button type="button" class="seg-btn" data-feel="trocken">Knochentrocken</button>
            </div>
            <p class="muted small">Noch feucht: nicht gießen, die App merkt es sich. Trocken: wird als gegossen eingetragen.</p>
          </div>` : ''}
          <div class="round-actions">
            <button type="button" class="btn ghost" id="r-skip">${icon.skip}<span>Überspringen</span></button>
            <button type="button" class="btn primary" id="r-water">${icon.check}<span>${inWater(p) ? 'Wasser gewechselt' : 'Gegossen'}</span></button>
          </div>
          ${done.length ? `<button type="button" class="text-link link-btn" id="r-undo">Letzten Schritt rückgängig</button>` : ''}`;
        root.querySelector('#r-water').addEventListener('click', async (e) => {
          e.currentTarget.disabled = true;
          const ev = { id: uid(), plantId: p.id, type: 'water', date: today, note: '', photoId: null, createdAt: Date.now() };
          await db.put('events', ev);
          requestPersistence();
          done.push({ item: items[i], action: 'water', eventId: ev.id });
          i += 1;
          step();
        });
        root.querySelectorAll('[data-feel]').forEach((b) => b.addEventListener('click', async () => {
          root.querySelectorAll('[data-feel]').forEach((x) => { x.disabled = true; });
          const feel = b.dataset.feel;
          const ev = feel === 'feucht'
            ? { id: uid(), plantId: p.id, type: 'soilcheck', moisture: 'feucht', date: today, note: '', photoId: null, createdAt: Date.now() }
            : { id: uid(), plantId: p.id, type: 'water', moisture: feel, date: today, note: '', photoId: null, createdAt: Date.now() };
          await db.put('events', ev);
          requestPersistence();
          done.push({ item: items[i], action: feel === 'feucht' ? 'moist' : 'water', eventId: ev.id });
          i += 1;
          step();
        }));
        root.querySelector('#r-skip').addEventListener('click', () => {
          done.push({ item: items[i], action: 'skip' });
          i += 1;
          step();
        });
        root.querySelector('#r-undo')?.addEventListener('click', async () => {
          const lastStep = done.pop();
          if (lastStep?.eventId) await db.del('events', lastStep.eventId);
          i -= 1;
          step();
        });
        window.scrollTo(0, 0);
      };

      const finish = () => {
        const watered = done.filter((d) => d.action === 'water');
        const skipped = done.filter((d) => d.action === 'skip');
        const moist = done.filter((d) => d.action === 'moist');
        root.innerHTML = `<div class="round-done">
          <div class="empty-art">${emptyArt}</div>
          <h2 class="round-name">Gießrunde fertig</h2>
          <p class="muted">${esc(plural(watered.length, 'Pflanze', 'Pflanzen'))} gegossen${moist.length ? `, ${moist.length} noch feucht` : ''}${skipped.length ? `, ${esc(plural(skipped.length, 'übersprungen', 'übersprungen'))}` : ''}.</p>
          <ul class="round-list">${done.map((d) => `<li class="is-${d.action}">${d.action === 'water' ? icon.check : d.action === 'moist' ? icon.drop : icon.skip}<span>${esc(d.item.p.name)}${d.action === 'moist' ? ' <small>noch feucht</small>' : ''}</span></li>`).join('')}</ul>
          <a class="btn primary block" href="#/">Zur Startseite</a>
        </div>`;
      };

      step();
    },
  };
}
