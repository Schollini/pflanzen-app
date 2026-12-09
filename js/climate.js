// Raumklima: Luftfeuchte und Temperatur pro Raum, vom Nutzer gemessen.
// Fließt in die KI-Ratschläge, in die Erdfeuchte-Vorhersage und in den Abgleich mit dem Bedarf der Art ein.
import { db, uid } from './db.js';
import * as D from './dates.js';
import * as AI from './ai.js';
import { processPhoto } from './images.js';
import { icon } from './icons.js';
import { esc, render, sheet, toast } from './app.js';

const KEY = 'climate';
const STALE_DAYS = 35;
const MAX_READINGS = 60;

let rooms = {};
let rec = null;
export let version = 0;

export const roomKey = (name) => (name || '').trim().toLowerCase().replace(/\s+/g, ' ');

export async function init() {
  try { setFrom(await db.get('meta', KEY)); } catch { /* noch nichts gespeichert */ }
}

// Aus loadAll: neue Daten übernehmen, z. B. nach dem Einspielen einer Sicherung
export function sync(metaRows) {
  const r = (metaRows || []).find((m) => m.id === KEY) || null;
  if (r !== rec) setFrom(r);
}

function setFrom(r) {
  rec = r;
  rooms = r?.rooms && typeof r.rooms === 'object' ? structuredClone(r.rooms) : {};
  version += 1;
}

async function save() {
  const next = { id: KEY, rooms };
  await db.put('meta', next);
  rec = null;
  version += 1;
}

const readingsOf = (name) => rooms[roomKey(name)]?.readings || [];

export function latest(name) {
  const list = readingsOf(name);
  return list.length ? list[list.length - 1] : null;
}
export const forPlant = (plant) => (plant?.location ? latest(plant.location) : null);

// Gültige Messung an einem Tag: die letzte davor, sonst die erste überhaupt
function at(name, iso) {
  const list = readingsOf(name);
  if (!list.length) return null;
  let r = list[0];
  for (const x of list) { if (x.date <= iso) r = x; else break; }
  return r;
}

export async function addReading(name, { rh, t, date, source }) {
  const key = roomKey(name);
  if (!key) return;
  const room = rooms[key] || { name: name.trim(), readings: [] };
  room.name = name.trim();
  room.readings = [...room.readings.filter((x) => x.date !== date), { id: uid(), date, rh, t, source }]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(-MAX_READINGS);
  rooms[key] = room;
  await save();
}

export async function removeReading(name, id) {
  const key = roomKey(name);
  const room = rooms[key];
  if (!room) return;
  room.readings = room.readings.filter((x) => x.id !== id);
  if (!room.readings.length) delete rooms[key];
  await save();
}

// ---------- Text

const num = (x) => String(x).replace('.', ',');
export const valsText = (r) => `${r.rh} % Luftfeuchte${r.t != null ? `, ${num(r.t)} °C` : ''}`;

function whenText(r, today) {
  const d = D.diffDays(r.date, today);
  if (d <= 0) return 'heute gemessen';
  if (d === 1) return 'gestern gemessen';
  if (d < 14) return `vor ${d} Tagen gemessen`;
  if (d < 60) return `vor ${Math.round(d / 7)} Wochen gemessen`;
  return `gemessen am ${D.formatFull(r.date)}`;
}
export const isStale = (r, today) => D.diffDays(r.date, today) > STALE_DAYS;

// Für die KI: eine Zeile, die in jede Pflanzen-Anfrage kommt
export function promptLine(plant) {
  const r = forPlant(plant);
  if (!r) return '';
  return `Raumklima am Standort laut Messgerät des Nutzers (gemessen am ${D.formatFull(r.date)}): ${valsText(r)}. Berücksichtige das bei deiner Einschätzung, zum Beispiel bei trockenen Blattspitzen, beim Gießabstand und bei der Wassermenge.`;
}

// ---------- Erdfeuchte-Vorhersage: wie schnell die Erde bei diesem Raumklima austrocknet
// Grundlage ist das Sättigungsdefizit der Luft, verglichen mit typischer Wohnungsluft (21 °C, 50 %).
// Stark gedämpft, weil Licht und Wurzeln den größeren Teil ausmachen.
const vpd = (t, rh) => 0.6108 * Math.exp((17.27 * t) / (t + 237.3)) * (1 - rh / 100);
const REF = vpd(21, 50);

export function dryFactor(plant, iso) {
  if (!plant?.location) return 1;
  const r = at(plant.location, iso);
  if (!r) return 1;
  const v = Math.max(0.05, vpd(r.t ?? 20, r.rh));
  return Math.min(1.3, Math.max(0.75, (v / REF) ** 0.35));
}

// ---------- Abgleich mit dem Bedarf der Art

export function needOf(species) {
  const text = [species?.short?.humidity, species?.humidity].filter(Boolean).join(' ').toLowerCase();
  if (!text) return null;
  const range = text.match(/(\d{2})\s*(?:–|-|bis)\s*(\d{2})\s*%/);
  if (range) return { min: +range[1], max: +range[2], text: `${range[1]} bis ${range[2]} %` };
  const from = text.match(/(?:ab|über|mindestens|mind\.|min\.|>)\s*(\d{2})\s*%/);
  if (from) return { min: +from[1], max: null, text: `ab ${from[1]} %` };
  const one = text.match(/(\d{2})\s*%/);
  if (one) return { min: +one[1] - 5, max: null, text: `um ${one[1]} %` };
  if (/sehr hoch/.test(text)) return { min: 70, max: null, text: 'sehr feuchte Luft' };
  if (/hoch/.test(text)) return { min: 60, max: null, text: 'feuchte Luft' };
  if (/niedrig|gering|trocken|anspruchslos/.test(text)) return { min: 25, max: 50, text: 'eher trockene Luft' };
  if (/mittel|normal|durchschnitt/.test(text)) return { min: 40, max: null, text: 'normale Raumluft' };
  return null;
}

function tempRange(species) {
  const min = Number.isFinite(+species?.tempMinC) && species?.tempMinC !== '' && species?.tempMinC != null ? +species.tempMinC : null;
  const m = String(species?.tempIdeal || '').match(/(\d{1,2})\s*(?:–|-|bis)\s*(\d{1,2})/);
  return { min, idealMax: m ? +m[2] : null };
}

const TIPS = {
  dry: [
    'Stell den Topf auf eine Schale mit Kies und Wasser. Der Topf selbst darf nicht im Wasser stehen.',
    'Stell mehrere Pflanzen zusammen, sie halten die Luft gegenseitig etwas feuchter.',
    'Nicht direkt über oder neben die Heizung stellen.',
  ],
  veryDry: 'Bei so trockener Luft hilft im Winter ein Luftbefeuchter am meisten. Ein helles Bad oder die Küche sind oft feuchter.',
  cold: [
    'Etwas Abstand zum kalten Fenster halten und nachts nicht hinter den Vorhang klemmen.',
    'Auf kalter Fensterbank eine Kork- oder Styroporplatte unter den Topf legen.',
  ],
  humid: [
    'Nur gießen, wenn die Erde ganz durchgetrocknet ist.',
    'Regelmäßig lüften, damit nichts fault.',
  ],
};

export function assess(r, species) {
  const name = species?.name || 'diese Pflanze';
  const need = needOf(species);
  const temp = tempRange(species);
  const lines = [];
  let level = 'ok';
  let tips = [];
  if (r.t != null && temp.min != null && r.t < temp.min) {
    level = 'bad';
    lines.push(`Zu kalt: ${name} verträgt nicht unter ${temp.min} °C.`);
    tips = tips.concat(TIPS.cold);
  } else if (r.t != null && temp.min != null && r.t < temp.min + 2) {
    level = 'warn';
    lines.push(`Knapp an der Grenze, unter ${temp.min} °C wird es für ${name} kritisch.`);
    tips = tips.concat(TIPS.cold.slice(0, 1));
  }
  if (need) {
    if (r.rh < need.min - 10) {
      level = 'bad';
      lines.push(`Deutlich zu trocken für ${name}. Ideal: ${need.text}.`);
      tips = tips.concat(TIPS.dry, [TIPS.veryDry]);
    } else if (r.rh < need.min) {
      if (level === 'ok') level = 'warn';
      lines.push(`Etwas trocken für ${name}. Ideal: ${need.text}.`);
      tips = tips.concat(TIPS.dry);
    } else if (need.max && need.max <= 50 && r.rh > need.max + 10) {
      if (level === 'ok') level = 'warn';
      lines.push(`Recht feucht für ${name}. Ideal: ${need.text}.`);
      tips = tips.concat(TIPS.humid);
    } else if (level === 'ok') {
      lines.push(`Passt gut für ${name}. Ideal: ${need.text}.`);
    }
  } else if (level === 'ok') {
    lines.push(`Für ${name} ist kein Bedarf an Luftfeuchte hinterlegt. Die KI berücksichtigt die Werte trotzdem.`);
  }
  if (r.t != null && temp.idealMax != null && r.t > temp.idealMax + 4) {
    lines.push('Recht warm. Dann trocknet die Erde schneller.');
  }
  return { level, text: lines.join(' '), tips: [...new Set(tips)].slice(0, 4) };
}

// ---------- Anzeige

export function badge(room) {
  const r = room ? latest(room) : null;
  return r ? `<span class="room-clim" title="${esc(valsText(r))}">${icon.mist}${r.rh} %</span>` : '';
}

export function card(plant, species, today) {
  if (!plant) return '';
  const room = (plant.location || '').trim();
  const r = room ? latest(room) : null;
  if (!r) {
    return `<section class="clim-card is-empty">
      <div class="clim-top">
        <span class="clim-ic">${icon.mist}</span>
        <div class="clim-txt">
          <p class="clim-title">Raumklima${room ? `<span class="clim-room">${esc(room)}</span>` : ''}</p>
        </div>
      </div>
      <p class="clim-sub">Trag Luftfeuchte und Temperatur von deinem Messgerät ein. Dann berücksichtigt die KI sie bei Ratschlägen und beim Gießen.</p>
      <button type="button" class="btn ghost block" data-clim-open>${icon.camera}<span>Raumklima eintragen</span></button>
    </section>`;
  }
  const a = assess(r, species);
  const stale = isStale(r, today);
  return `<section class="clim-card is-${a.level}">
    <div class="clim-top">
      <span class="clim-ic">${icon.mist}</span>
      <div class="clim-txt">
        <p class="clim-title">Raumklima<span class="clim-room">${esc(room)}</span></p>
        <p class="clim-when ${stale ? 'is-stale' : ''}">${esc(whenText(r, today))}${stale ? '. Zeit, neu zu messen.' : ''}</p>
      </div>
      <button type="button" class="btn ghost small-btn" data-clim-open aria-label="Raumklima für ${esc(room)} neu eintragen">${stale ? 'Messen' : 'Ändern'}</button>
    </div>
    <p class="clim-vals"><b>${r.rh} %</b><span>Luftfeuchte</span>${r.t != null ? `<b>${esc(num(r.t))} °C</b>` : ''}</p>
    <p class="clim-verdict">${esc(a.text)}</p>
    ${a.tips.length ? `<details class="clim-tips"><summary><span>Was du tun kannst</span><span class="crow-chev">${icon.chevDown}</span></summary><ul>${a.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></details>` : ''}
  </section>`;
}

export function bindCard(root, plant, locations = []) {
  root.querySelectorAll('[data-clim-open]').forEach((b) => b.addEventListener('click', () => openSheet(plant, locations)));
}

// ---------- Fenster zum Eintragen

function historyHtml(room) {
  const list = readingsOf(room).slice().reverse().slice(0, 6);
  if (!list.length) return '';
  return `<div class="clim-hist">
    <p class="clim-hist-h">Bisherige Messungen</p>
    <ul>${list.map((r) => `<li><span>${esc(D.formatFull(r.date))}</span><b>${esc(valsText(r))}</b><button type="button" class="icon-btn" data-clim-del="${esc(r.id)}" aria-label="Messung vom ${esc(D.formatFull(r.date))} löschen">${icon.trash}</button></li>`).join('')}</ul>
  </div>`;
}

export function openSheet(plant, locations = []) {
  const today = D.todayISO();
  const startRoom = (plant?.location || '').trim();
  const cur = startRoom ? latest(startRoom) : null;
  sheet.innerHTML = `<form class="sheet-form clim-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Raumklima</h2>
    <p class="sheet-sub">Luftfeuchte und Temperatur dort, wo die Pflanzen stehen. Gilt für alle Pflanzen im selben Raum.</p>
    <label class="field"><span>Raum</span><input name="room" value="${esc(startRoom)}" list="clim-rooms" placeholder="z. B. Wohnzimmer" autocomplete="off"></label>
    <datalist id="clim-rooms">${[...new Set(locations.filter(Boolean))].map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
    ${AI.hasKey() ? `<label class="btn ghost block clim-shot">${icon.camera}<span>Messgerät fotografieren</span><input type="file" accept="image/*" capture="environment" class="visually-hidden" id="clim-file"></label>
    <p class="muted small clim-read" role="status"></p>` : ''}
    <div class="clim-row">
      <label class="field"><span>Luftfeuchte in %</span><input name="rh" type="text" inputmode="numeric" autocomplete="off" value="${cur ? cur.rh : ''}" placeholder="z. B. 55"></label>
      <label class="field"><span>Temperatur in °C <em>optional</em></span><input name="t" type="text" inputmode="decimal" autocomplete="off" value="${cur?.t != null ? num(cur.t) : ''}" placeholder="z. B. 21"></label>
    </div>
    <label class="field"><span>Gemessen am</span><input name="date" type="date" value="${today}" max="${today}"></label>
    <div class="clim-hist-wrap">${startRoom ? historyHtml(startRoom) : ''}</div>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">Speichern</button>
    </div>
  </form>`;
  const form = sheet.querySelector('form');
  let source = 'manual';
  form.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());

  const refreshHist = () => {
    form.querySelector('.clim-hist-wrap').innerHTML = historyHtml(form.room.value);
    bindDel();
  };
  const bindDel = () => form.querySelectorAll('[data-clim-del]').forEach((b) => b.addEventListener('click', async () => {
    await removeReading(form.room.value, b.dataset.climDel);
    refreshHist();
    render();
  }));
  bindDel();
  form.room.addEventListener('change', refreshHist);

  const file = form.querySelector('#clim-file');
  file?.addEventListener('change', async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    const st = form.querySelector('.clim-read');
    const label = form.querySelector('.clim-shot');
    label.classList.add('is-busy');
    st.classList.remove('is-error');
    st.innerHTML = '<span class="spinner small" aria-hidden="true"></span> Die KI liest die Werte ab …';
    try {
      const { full } = await processPhoto(f);
      const r = await AI.readHygrometer(full);
      if (r.rh == null && r.t == null) throw new Error(r.note || 'Auf dem Foto waren keine Werte zu erkennen. Versuch es etwas näher und ohne Spiegelung.');
      if (r.rh != null) form.rh.value = r.rh;
      if (r.t != null) form.t.value = num(r.t);
      source = 'photo';
      st.textContent = `Abgelesen: ${[r.rh != null ? `${r.rh} %` : '', r.t != null ? `${num(r.t)} °C` : ''].filter(Boolean).join(' und ')}. Bitte kurz mit dem Display vergleichen.${r.note ? ` ${r.note}` : ''}`;
    } catch (ex) {
      st.classList.add('is-error');
      st.textContent = ex.message || 'Das Ablesen hat nicht geklappt. Trag die Werte einfach von Hand ein.';
    } finally {
      label.classList.remove('is-busy');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const room = form.room.value.trim();
    const rhRaw = String(form.rh.value).trim().replace('%', '').replace(',', '.');
    const rh = rhRaw === '' ? NaN : Math.round(Number(rhRaw));
    const tRaw = String(form.t.value).trim().replace('°', '').replace(/c$/i, '').trim().replace(',', '.');
    const t = tRaw === '' ? null : Math.round(Number(tRaw) * 2) / 2;
    const date = form.date.value || today;
    if (!room) { err.textContent = 'Gib den Raum an, zum Beispiel Wohnzimmer.'; form.room.focus(); return; }
    if (!Number.isFinite(rh) || rh < 5 || rh > 100) { err.textContent = 'Die Luftfeuchte muss zwischen 5 und 100 % liegen.'; form.rh.focus(); return; }
    if (t != null && (!Number.isFinite(t) || t < -10 || t > 45)) { err.textContent = 'Die Temperatur sieht nicht richtig aus.'; form.t.focus(); return; }
    if (date > today) { err.textContent = 'Das Datum darf nicht in der Zukunft liegen.'; return; }
    await addReading(room, { rh, t, date, source });
    // Pflanze ohne Raum bekommt den Raum gleich mit
    if (plant?.id && !(plant.location || '').trim()) {
      const fresh = await db.get('plants', plant.id);
      if (fresh) { fresh.location = room; await db.put('plants', fresh); }
    }
    sheet.close();
    toast(`Raumklima für ${room} gespeichert`);
    render();
  });
  sheet.showModal();
}

// Für Tests und die Einstellungen: alle Räume mit letzter Messung
export function allRooms() {
  return Object.values(rooms).map((r) => ({ name: r.name, last: r.readings[r.readings.length - 1] })).filter((r) => r.last);
}
