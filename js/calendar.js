// Kalender-Erinnerungen als .ics-Datei: ein täglicher Sammeltermin und Saison-Termine.
import { todayISO, addDays, parseISO, toISO } from './dates.js';
import { isActiveCutting } from './cuttings.js';

const PREF_KEY = 'pflanzen.reminder';
const UID_HOST = 'pflanzen-app.schollini.github.io';
export const WEEKDAYS = [['MO', 'Mo'], ['TU', 'Di'], ['WE', 'Mi'], ['TH', 'Do'], ['FR', 'Fr'], ['SA', 'Sa'], ['SU', 'So']];

export function getPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return { time: p.time || '09:00', days: Array.isArray(p.days) && p.days.length ? p.days : WEEKDAYS.map(([d]) => d), addedAt: p.addedAt || 0 };
  } catch {
    return { time: '09:00', days: WEEKDAYS.map(([d]) => d), addedAt: 0 };
  }
}
export function setPrefs(p) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* egal */ }
}

// ---------- iCalendar-Hilfen

const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');

// Zeilen über 75 Bytes umbrechen (RFC 5545)
function fold(line) {
  const bytes = new TextEncoder();
  if (bytes.encode(line).length <= 75) return line;
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (bytes.encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const dt = (iso, time) => `${iso.replace(/-/g, '')}T${time.replace(':', '')}00`;

function wrap(events) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cultor Flora//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events.flat(),
    'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}

function event({ uid, start, time, summary, description, rrule = null, alarm = true }) {
  return [
    'BEGIN:VEVENT',
    `UID:${uid}@${UID_HOST}`,
    `DTSTAMP:${stamp()}`,
    `DTSTART:${dt(start, time)}`,
    'DURATION:PT15M',
    ...(rrule ? [`RRULE:${rrule}`] : []),
    `SUMMARY:${esc(summary)}`,
    `DESCRIPTION:${esc(description)}`,
    'TRANSP:TRANSPARENT',
    ...(alarm ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(summary)}`, 'TRIGGER:PT0M', 'END:VALARM'] : []),
    'END:VEVENT',
  ];
}

// ---------- Einmalige Erinnerung, z. B. wenn ein Aussaat-Timer abläuft

export function timerIcs({ uid, whenMs, summary, description }) {
  const d = new Date(whenMs);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return wrap([event({ uid, start: iso, time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, summary, description })]);
}

// ---------- Eingewöhnung: offene Schritte als Termine, jeweils am Tag des Schritts

export function settleIcs(plant, steps, time = '18:00') {
  return wrap(steps.map((s) => event({
    uid: `eingewoehnung-${plant.id}-${s.i}`,
    start: s.date,
    time,
    summary: `${plant.name}: ${s.title}`,
    description: `${s.text}\n\nIn Cultor Flora bei ${plant.name} unter „Eingewöhnung“ abhaken.`,
  })));
}

// ---------- Täglicher Sammeltermin

const JS_DAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

export function dailyReminderIcs({ time, days }) {
  const now = new Date();
  const [h, m] = time.split(':').map(Number);
  // Erster passender Tag ab heute, dessen Uhrzeit noch nicht vorbei ist
  let start = todayISO();
  for (let i = 0; i < 8; i += 1) {
    const d = parseISO(addDays(todayISO(), i));
    const passed = i === 0 && (now.getHours() * 60 + now.getMinutes() >= h * 60 + m);
    if (!passed && days.some((k) => JS_DAY[k] === d.getDay())) { start = toISO(d); break; }
  }
  const all = days.length === 7;
  return wrap([event({
    uid: 'taegliche-erinnerung',
    start,
    time,
    summary: 'Pflanzen checken 🌱',
    description: 'Öffne die Pflanzen-App über das Icon auf dem Home-Bildschirm. Unter „Heute gießen“ steht, was dran ist.',
    rrule: all ? 'FREQ=DAILY' : `FREQ=WEEKLY;BYDAY=${days.join(',')}`,
  })]);
}

// ---------- Saison-Termine aus den Pflanzendaten

// Erster Tag einer zusammenhängenden Monatsfolge, der nach heute liegt (innerhalb von 12 Monaten)
function seasonStarts(months) {
  const set = new Set(months || []);
  if (!set.size || set.size === 12) return [];
  const today = todayISO();
  const [y, mo] = today.split('-').map(Number);
  const out = [];
  for (let i = 0; i <= 12; i += 1) {
    const month = ((mo - 1 + i) % 12) + 1;
    const year = y + Math.floor((mo - 1 + i) / 12);
    const prev = ((month + 10) % 12) + 1;
    if (set.has(month) && !set.has(prev)) {
      const iso = `${year}-${String(month).padStart(2, '0')}-01`;
      if (iso > today) out.push({ iso, month });
    }
  }
  return out;
}

function seasonEnds(months) {
  const set = new Set(months || []);
  if (!set.size || set.size === 12) return [];
  return seasonStarts([...Array(12)].map((_, i) => i + 1).filter((m) => !set.has(m)));
}

const list = (names) => {
  const n = [...new Set(names)];
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} und ${n[n.length - 1]}`;
};

export function seasonEvents(plants, speciesById) {
  const byKey = new Map();
  const add = (kind, iso, name, text) => {
    const key = `${kind}-${iso}`;
    if (!byKey.has(key)) byKey.set(key, { kind, iso, names: [], text });
    byKey.get(key).names.push(name);
  };
  for (const p of plants) {
    // Ableger im Wasser oder in Anzuchterde bekommen noch keine Saison-Termine, wie im Monatsüberblick
    if (isActiveCutting(p)) continue;
    const sp = speciesById.get(p.speciesId) || {};
    for (const s of seasonStarts(sp.fertilizeMonths)) add('duengen', s.iso, p.name);
    for (const s of seasonEnds(sp.fertilizeMonths)) add('duengepause', s.iso, p.name);
    for (const s of seasonStarts(sp.repotMonths)) add('umtopfen', s.iso, p.name);
    for (const s of seasonStarts(sp.propagationMonths)) add('ableger', s.iso, p.name);
    if (p.fertilizePauseUntil && p.fertilizePauseUntil > todayISO()) add('pauseende', addDays(p.fertilizePauseUntil, 1), p.name);
  }
  const LABEL = {
    duengen: (n) => [`Düngesaison beginnt: ${list(n)}`, 'Ab jetzt wieder regelmäßig düngen. Details stehen in der Pflanzen-App unter „Pflege“.'],
    duengepause: (n) => [`Düngepause: ${list(n)}`, 'Ab jetzt nicht mehr düngen, die Pflanzen gehen in die Winterruhe.'],
    umtopfen: (n) => [`Umtopfzeit: ${list(n)}`, 'Prüfen, ob Umtopfen nötig ist: Wurzeln unten aus dem Topf, Erde verdichtet, Pflanze zu groß.'],
    pauseende: (n) => [`Düngepause vorbei: ${list(n)}`, 'Nach dem Umtopfen darf jetzt wieder gedüngt werden.'],
    ableger: (n) => [`Ablegerzeit: ${list(n)}`, 'Gute Zeit für Stecklinge und Ableger. Die Schritt-für-Schritt-Anleitung findest du in Cultor Flora bei der Pflanze unter „Ableger machen“.'],
  };
  return [...byKey.values()]
    .sort((a, b) => (a.iso < b.iso ? -1 : 1))
    .map((e) => {
      const [summary, description] = LABEL[e.kind](e.names);
      return { ...e, summary, description };
    });
}

export function seasonIcs(items, time = '09:00') {
  return wrap(items.map((e) => event({ uid: `saison-${e.kind}-${e.iso}`, start: e.iso, time, summary: e.summary, description: e.description })));
}


// ---------- An den Kalender übergeben

// mode 'open': Datei direkt öffnen (iPhone zeigt „Zum Kalender hinzufügen“)
// mode 'share': Teilen-Menü, als Ausweg falls Öffnen nicht klappt
export async function openIcs(text, name, mode = 'open') {
  const file = new File([text], name, { type: 'text/calendar' });
  if (mode === 'open') {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'opened';
  }
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (ex) {
      if (ex.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'opened';
}
