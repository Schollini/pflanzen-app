// Datumsrechnung auf Tagesbasis, immer in lokaler Zeit (Format JJJJ-MM-TT).

export const WINTER_MONTHS = [10, 11, 12, 1, 2, 3];
export const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const MONTH_SHORT = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function todayISO() {
  return toISO(new Date());
}

export function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

// Tage von a bis b (b minus a)
export function diffDays(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / 86400000);
}

export function isWinter(iso) {
  return WINTER_MONTHS.includes(parseISO(iso).getMonth() + 1);
}

const fmtLong = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtFull = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

export const formatLong = (iso) => fmtLong.format(parseISO(iso));
export const formatShort = (iso) => fmtShort.format(parseISO(iso));
export const formatFull = (iso) => fmtFull.format(parseISO(iso));

// "heute", "morgen", "in 4 Tagen", "seit 2 Tagen fällig"
export function relativeDue(days) {
  if (days === 0) return 'heute';
  if (days === 1) return 'morgen';
  if (days === 2) return 'übermorgen';
  if (days > 2) return `in ${days} Tagen`;
  if (days === -1) return 'seit gestern fällig';
  return `seit ${-days} Tagen fällig`;
}

// "vor 3 Tagen" für vergangene Ereignisse
export function relativePast(days) {
  if (days === 0) return 'heute';
  if (days === 1) return 'gestern';
  if (days === 2) return 'vorgestern';
  return `vor ${days} Tagen`;
}

// [3,4,5,6,7,8,9] -> "März bis September", auch über den Jahreswechsel
export function monthsText(months) {
  const set = [...new Set(months || [])].filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
  if (!set.length) return '';
  if (set.length === 12) return 'ganzjährig';
  const runs = [];
  for (const m of set) {
    const last = runs[runs.length - 1];
    if (last && m === last[1] + 1) last[1] = m;
    else runs.push([m, m]);
  }
  if (runs.length > 1 && runs[0][0] === 1 && runs[runs.length - 1][1] === 12) {
    const first = runs.shift();
    runs[runs.length - 1][1] = first[1];
  }
  const label = ([a, b]) => (a === b ? MONTH_NAMES[a - 1] : `${MONTH_NAMES[a - 1]} bis ${MONTH_NAMES[b - 1]}`);
  const parts = runs.map(label);
  if (parts.length === 1) return parts[0];
  return parts.slice(0, -1).join(', ') + ' und ' + parts[parts.length - 1];
}

const MONTH_ABBR = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

// [3,4,5,6,7,8,9] -> "Mär–Sep"
export function monthsShort(months) {
  const set = [...new Set(months || [])].filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
  if (!set.length) return '';
  if (set.length === 12) return 'Ganzjährig';
  const runs = [];
  for (const m of set) {
    const last = runs[runs.length - 1];
    if (last && m === last[1] + 1) last[1] = m;
    else runs.push([m, m]);
  }
  if (runs.length > 1 && runs[0][0] === 1 && runs[runs.length - 1][1] === 12) {
    const first = runs.shift();
    runs[runs.length - 1][1] = first[1];
  }
  return runs.map(([a, b]) => (a === b ? MONTH_ABBR[a - 1] : `${MONTH_ABBR[a - 1]}–${MONTH_ABBR[b - 1]}`)).join(', ');
}

const fmtDayMonth = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' });
export const formatDayMonth = (iso) => fmtDayMonth.format(parseISO(iso));
