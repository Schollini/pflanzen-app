// Mehrere Pflanzen auf einmal: Liste einfügen, die KI erkennt alle Arten mit einer Anfrage,
// man prüft kurz und legt sie in der Sammlung oder auf der Wunschliste an.
// Pflegewerte bleiben leer („Steckbrief fehlt“) und lassen sich später ergänzen, von der KI oder selbst.

import { db, uid } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import * as AI from './ai.js';
import { app, esc, go, toast, topBar, render, findSpeciesMatch, speciesFromResult } from './app.js';

const MAX = 80;
let st = null; // { to, text, rows }

// „2x Monstera“, „- Pilea“, „3. Ficus“: Aufzählungszeichen und Nummern weg, Anzahl merken
export function parseLines(text) {
  return String(text || '')
    .split(/\n|;|,(?![^(]*\))/)
    .map((raw) => {
      let l = raw.replace(/^\s*(?:[-*•–·]|\d+[.)])\s+/, '').trim();
      let count = 1;
      const m = l.match(/^(\d{1,2})\s*(?:x|×|stk\.?|stück)\s+(.+)$/i) || l.match(/^(.+?)\s+(?:x\s*|×\s*)(\d{1,2})$/i);
      if (m) {
        const n = Number(/^\d/.test(m[1]) ? m[1] : m[2]);
        l = (/^\d/.test(m[1]) ? m[2] : m[1]).trim();
        if (n >= 1 && n <= 20) count = n;
      }
      return { input: l, count };
    })
    .filter((x) => x.input.length > 1)
    .slice(0, MAX);
}

const back = (to) => (to === 'wish' ? '/discover?tab=lists' : '/');

export async function viewList(urls, params) {
  const wanted = params?.get('to') === 'wish' ? 'wish' : params?.get('to') === 'plants' ? 'plants' : null;
  if (!st || (wanted && st.to !== wanted && !st.rows)) st = { to: wanted || st?.to || 'plants', text: st?.text || '', rows: null, out: st?.out || false };
  const hasKey = AI.hasKey();
  const head = topBar({ backTo: back(st.to), backLabel: st.to === 'wish' ? 'Entdecken' : 'Pflanzen', title: 'Liste einfügen' });

  if (!st.rows) {
    const html = head + `<form class="form" id="bl-form" novalidate>
      <fieldset class="seg-group"><legend>Wohin?</legend>
        <div class="seg">
          <button type="button" class="seg-btn" data-to="plants" aria-pressed="${st.to === 'plants'}">In meine Sammlung</button>
          <button type="button" class="seg-btn" data-to="wish" aria-pressed="${st.to === 'wish'}">Auf die Wunschliste</button>
        </div>
      </fieldset>
      <fieldset class="seg-group bl-where" ${st.to === 'plants' ? '' : 'hidden'}><legend>Wo stehen sie?</legend>
        <div class="seg">
          <button type="button" class="seg-btn" data-out="0" aria-pressed="${!st.out}">Drinnen</button>
          <button type="button" class="seg-btn" data-out="1" aria-pressed="${!!st.out}">Draußen</button>
        </div>
      </fieldset>
      <label class="field"><span>Pflanzen, eine pro Zeile</span>
        <textarea name="list" rows="9" placeholder="Monstera&#10;Heidelbeere Bluecrop&#10;2x Bogenhanf&#10;Ficus lyrata">${esc(st.text)}</textarea>
        <small>Kommas gehen auch. „2x“ vor einem Namen legt zwei Pflanzen an. Höchstens ${MAX} Zeilen.</small>
      </label>
      ${hasKey ? '' : '<p class="note-box">Ohne KI-Schlüssel übernimmt die App die Namen so, wie sie dastehen. Den botanischen Namen kannst du im nächsten Schritt selbst eintragen.</p>'}
      <p class="form-error" role="alert"></p>
      <button type="submit" class="btn primary block">${hasKey ? `${icon.scan}<span>Arten erkennen</span>` : '<span>Weiter</span>'}</button>
    </form>`;
    return {
      html,
      title: 'Liste einfügen',
      bind() {
        const form = app.querySelector('#bl-form');
        form.querySelectorAll('[data-to]').forEach((b) => b.addEventListener('click', () => {
          st.to = b.dataset.to;
          form.querySelectorAll('[data-to]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          form.querySelector('.bl-where').hidden = st.to !== 'plants';
        }));
        form.querySelectorAll('[data-out]').forEach((b) => b.addEventListener('click', () => {
          st.out = b.dataset.out === '1';
          form.querySelectorAll('[data-out]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        }));
        form.list.addEventListener('input', () => { st.text = form.list.value; });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const err = form.querySelector('.form-error');
          st.text = form.list.value;
          const lines = parseLines(st.text);
          if (!lines.length) { err.textContent = 'Trag mindestens einen Pflanzennamen ein.'; form.list.focus(); return; }
          const btn = form.querySelector('[type="submit"]');
          btn.disabled = true;
          if (!hasKey) {
            st.rows = lines.map((l) => ({ ...l, use: true, name: l.input, sci: '', variety: '', confidence: '', note: '' }));
            render();
            return;
          }
          btn.innerHTML = `<span class="spinner small" aria-hidden="true"></span><span>Die KI erkennt ${lines.length} ${lines.length === 1 ? 'Pflanze' : 'Pflanzen'} …</span>`;
          try {
            const found = await AI.identifyList(lines.map((l) => l.input));
            st.rows = lines.map((l, i) => {
              const f = found[i];
              return { ...l, use: f.isPlant, name: f.commonName || l.input, sci: f.scientificName, variety: f.variety, confidence: f.isPlant ? f.confidence : 'keine', note: f.isPlant ? f.note : 'Sieht nicht nach einer Pflanze aus' };
            });
            render();
          } catch (ex) {
            err.textContent = `${ex.message} Du kannst es nochmal versuchen.`;
            btn.disabled = false;
            btn.innerHTML = `${icon.scan}<span>Arten erkennen</span>`;
          }
        });
      },
    };
  }

  // Prüfliste
  const species = await db.all('species');
  const plantsTo = st.to === 'plants';
  const rowHtml = (r, i) => {
    const match = plantsTo ? findSpeciesMatch(species, { scientificName: r.sci, commonName: r.name }) : null;
    const unsure = ['mittel', 'niedrig', 'keine'].includes(r.confidence);
    return `<li class="bl-row ${unsure ? 'is-unsure' : ''}" data-i="${i}">
      <input type="checkbox" class="bl-use" aria-label="${esc(r.input)} übernehmen" ${r.use ? 'checked' : ''}>
      <div class="bl-fields">
        <input class="bl-name" data-k="name" value="${esc(r.name)}" aria-label="Name" autocomplete="off">
        <input class="bl-sci" data-k="sci" value="${esc(r.sci)}" placeholder="Botanischer Name" aria-label="Botanischer Name" autocomplete="off">
        <div class="bl-two">
          <input class="bl-var" data-k="variety" value="${esc(r.variety)}" placeholder="Sorte" aria-label="Sorte" autocomplete="off">
          ${plantsTo ? `<label class="bl-count"><span>Anzahl</span><input type="number" inputmode="numeric" min="1" max="20" data-k="count" value="${r.count}"></label>` : ''}
        </div>
        ${r.input.toLowerCase() !== r.name.toLowerCase() ? `<small class="bl-src">Aus „${esc(r.input)}“</small>` : ''}
        ${r.note ? `<small class="bl-note">${esc(r.note)}</small>` : ''}
        ${match && !match.incomplete ? `<small class="bl-known">${icon.check}Art schon angelegt, Pflegewerte sind da</small>` : ''}
      </div>
    </li>`;
  };
  const unsureCount = st.rows.filter((r) => r.use && ['mittel', 'niedrig'].includes(r.confidence)).length;
  const html = head + `<p class="lead-small">${unsureCount ? `Bei ${unsureCount} ${unsureCount === 1 ? 'Zeile' : 'Zeilen'} ist die KI unsicher, die sind markiert. ` : ''}Prüf kurz die Namen und entferne Haken bei allem, was nicht dazugehört.</p>
    <ul class="bl-list">${st.rows.map(rowHtml).join('')}</ul>
    ${plantsTo ? `<p class="muted small">${st.out ? 'Alle kommen nach draußen. ' : ''}Raum, Gießabstände und Foto bleiben erst mal leer. Diese Pflanzen erinnern noch nicht ans Gießen, bis ihr Steckbrief ergänzt ist.</p>` : ''}
    <p class="form-error" role="alert"></p>
    <button type="button" class="btn primary block" id="bl-save"></button>
    <button type="button" class="btn ghost block" id="bl-back">Liste ändern</button>`;

  return {
    html,
    title: 'Liste prüfen',
    bind() {
      const save = app.querySelector('#bl-save');
      const label = () => {
        const used = st.rows.filter((r) => r.use);
        const n = plantsTo ? used.reduce((s, r) => s + (Number(r.count) || 1), 0) : used.length;
        save.disabled = !n;
        save.innerHTML = `${icon.check}<span>${plantsTo ? `${n} ${n === 1 ? 'Pflanze' : 'Pflanzen'} anlegen` : `${n} auf die Wunschliste`}</span>`;
      };
      label();
      app.querySelectorAll('.bl-row').forEach((li) => {
        const r = st.rows[Number(li.dataset.i)];
        li.querySelector('.bl-use').addEventListener('change', (e) => { r.use = e.target.checked; label(); });
        li.querySelectorAll('[data-k]').forEach((inp) => inp.addEventListener('input', () => {
          r[inp.dataset.k] = inp.dataset.k === 'count' ? Math.max(1, Math.min(20, Number(inp.value) || 1)) : inp.value;
          label();
        }));
      });
      app.querySelector('#bl-back').addEventListener('click', () => { st.rows = null; render(); });
      save.addEventListener('click', async () => {
        const used = st.rows.filter((r) => r.use && (r.name.trim() || r.sci.trim()));
        if (!used.length) return;
        save.disabled = true;
        try {
          const n = plantsTo ? await savePlants(used, st.out) : await saveWishes(used);
          const to = st.to;
          st = null;
          if (to === 'wish') {
            toast(`${n} ${n === 1 ? 'Pflanze steht' : 'Pflanzen stehen'} auf der Wunschliste`);
            go('/discover?tab=lists');
          } else {
            toast(`${n} ${n === 1 ? 'Pflanze' : 'Pflanzen'} angelegt`);
            go('/');
          }
        } catch (ex) {
          app.querySelector('.form-error').textContent = `Speichern fehlgeschlagen: ${ex.message}`;
          save.disabled = false;
        }
      });
    },
  };
}

const clean = (x) => String(x || '').trim().replace(/^['‘’‚"„“]+|['‘’‚"„“]+$/g, '').trim();

async function savePlants(rows, outdoor = false) {
  const species = await db.all('species');
  let made = 0;
  for (const r of rows) {
    const name = clean(r.name) || clean(r.sci);
    const sci = clean(r.sci);
    let sp = findSpeciesMatch(species, { scientificName: sci, commonName: name });
    if (!sp) {
      sp = { id: uid(), createdAt: Date.now(), name, scientificName: sci, incomplete: true, source: 'liste', updatedAt: Date.now() };
      await db.put('species', sp);
      species.push(sp);
    }
    const count = Math.max(1, Math.min(20, Number(r.count) || 1));
    const v = clean(r.variety).slice(0, 60);
    const base = v ? `${name} ${v}` : name;
    for (let i = 0; i < count; i += 1) {
      const plant = { id: uid(), createdAt: Date.now(), name: count > 1 ? `${base} ${i + 1}` : base, speciesId: sp.id, location: '', photoId: null, context: {} };
      if (v) plant.variety = v;
      if (outdoor) plant.outdoor = true;
      await db.put('plants', plant);
      made += 1;
    }
  }
  return made;
}

async function saveWishes(rows) {
  const cur = (await db.get('meta', 'wishlist'))?.items || [];
  const today = D.todayISO();
  const add = rows.map((r) => {
    const v = clean(r.variety);
    return { id: uid(), name: `${clean(r.name) || clean(r.sci)}${v ? ` ‚${v}‘` : ''}`, scientificName: clean(r.sci), why: 'Aus deiner Liste', addedAt: today };
  });
  await db.put('meta', { id: 'wishlist', items: [...cur, ...add] });
  return add.length;
}

// ---------- Steckbriefe nachträglich von der KI ergänzen, eine Art nach der anderen

let fill = null; // { total, done, failed, running, error }

export function filling() { return fill?.running ? fill : null; }

export function fillButton(speciesList) {
  const ids = [...new Set(speciesList.filter((s) => s?.incomplete).map((s) => s.id))];
  if (fill?.running) return `<p class="bl-progress" role="status"><span class="spinner small" aria-hidden="true"></span>Die KI ergänzt Steckbriefe: ${fill.done} von ${fill.total} …</p>`;
  if (!AI.hasKey() || !ids.length) return '';
  return `<button type="button" class="btn ghost block bl-fill" data-fill-profiles="${esc(ids.join(','))}">${icon.scan}<span>${ids.length === 1 ? 'Steckbrief' : `${ids.length} Steckbriefe`} mit KI ergänzen</span></button>`;
}

export function bindFill(root) {
  root.querySelectorAll('[data-fill-profiles]').forEach((b) => b.addEventListener('click', () => startFill(b.dataset.fillProfiles.split(','))));
}

const onRelevantPage = () => {
  const p = (location.hash.slice(1) || '/').split('?')[0];
  return p === '/' || /^\/plant\/[^/]+$/.test(p);
};

export async function startFill(ids) {
  if (fill?.running || !ids.length) return;
  fill = { total: ids.length, done: 0, failed: 0, running: true, error: '' };
  if (onRelevantPage()) render();
  for (const id of ids) {
    const sp = await db.get('species', id);
    if (sp?.incomplete) {
      try {
        const r = await AI.profileForSpecies({ commonName: sp.name, scientificName: sp.scientificName || sp.name });
        const prof = speciesFromResult(r);
        const now = await db.get('species', id);
        if (now?.incomplete) {
          const rec = { ...now, ...prof, id, createdAt: now.createdAt, name: now.name || prof.name, scientificName: now.scientificName || prof.scientificName };
          delete rec.incomplete;
          await db.put('species', rec);
        }
      } catch (ex) {
        fill.failed += 1;
        fill.error = ex.message;
        // Kontingent erschöpft: nicht weiter hämmern
        if (ex.status === 429) break;
      }
    }
    fill.done += 1;
    if (onRelevantPage()) render();
  }
  const { done, failed, error, total } = fill;
  fill = null;
  if (onRelevantPage()) render();
  const ok = done - failed;
  toast(failed
    ? `${ok} von ${total} Steckbriefen ergänzt. ${error}`
    : `${ok} ${ok === 1 ? 'Steckbrief' : 'Steckbriefe'} ergänzt`);
}
