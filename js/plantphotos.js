// Beispielfotos von Pflanzenarten für Katalog, KI-Ideen und Wunschliste.
// Nur frei lizenzierte Fotos: zuerst Wikimedia Commons (über das Titelbild des Wikipedia-Artikels),
// sonst iNaturalist. Urheber und Lizenz werden mitgespeichert und angezeigt.
// Eigene Pflanzen behalten ihre eigenen Fotos; hiervon wird nichts geteilt oder gesichert.

const STORE_KEY = 'pflanzen.plantPhotos3'; // 3: Fehltreffer durch Wikipedias neue Bildadressen verwerfen
const TTL_MISS = 7 * 86400000; // ohne Treffer nach einer Woche erneut suchen
const INAT_OK = ['cc0', 'cc-by', 'cc-by-sa', 'cc-by-nc', 'cc-by-nc-sa'];
const pending = new Map();
let cache = null;
let saveTimer = null;

function load() {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch { cache = {}; }
  return cache;
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(cache)); } catch { /* voll: dann eben nicht merken */ }
  }, 500);
}

const safeHttpUrl = (u) => {
  try {
    const parsed = new URL(String(u || ''));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
  } catch { return ''; }
};

const text = (html) => {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  return (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
};

// Merkt sich, ob das Netz überhaupt erreichbar war; offline oder bei „zu viele Anfragen“
// wird kein „kein Foto“ gespeichert, sondern beim nächsten Mal neu gesucht
async function getJson(url, net) {
  let r;
  try { r = await fetch(url, { headers: { Accept: 'application/json' } }); } catch { net.failed = true; return null; }
  if (!r.ok) { if (r.status !== 404) net.failed = true; return null; }
  try { return await r.json(); } catch { return null; }
}

async function fromWikipedia(lang, title, net) {
  const s = await getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, net);
  if (!s || s.type === 'disambiguation' || !s.originalimage?.source) return null;
  // Wikipedia hängt inzwischen ?utm_source=… an; nur der Dateiname zählt
  let file;
  try { file = decodeURIComponent(new URL(s.originalimage.source).pathname.split('/').pop()); } catch { return null; }
  // Urheber und Lizenz stehen bei Commons; Dateien, die nicht dort liegen, sind nicht frei
  const j = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=500&titles=${encodeURIComponent(`File:${file}`)}`, net);
  const page = Object.values(j?.query?.pages || {})[0];
  const info = page?.imageinfo?.[0];
  if (!info || 'missing' in page) return null;
  const m = info.extmetadata || {};
  const license = text(m.LicenseShortName?.value);
  if (!/^(cc|public domain|pd)/i.test(license)) return null;
  const extract = (String(s.extract || '').match(/[^.!?]+[.!?]+/g) || []).slice(0, 2).join('').trim().slice(0, 320);
  // Urheber: „Artist“, sonst „Attribution“ oder „Credit“; Commons-Floskeln kürzen
  let credit = text(m.Artist?.value) || text(m.Attribution?.value) || text(m.Credit?.value);
  const assumed = credit.match(/^No machine-readable author provided\.\s*(.+?)\s+assumed/i);
  if (assumed) credit = assumed[1];
  credit = credit.replace(/^User:/i, '').trim();
  const src = safeHttpUrl(info.thumburl || info.url);
  if (!src) return null;
  return {
    src,
    credit: credit.slice(0, 80) || 'unbekannt',
    license,
    licenseUrl: safeHttpUrl(m.LicenseUrl?.value),
    page: safeHttpUrl(info.descriptionurl),
    source: 'Wikimedia Commons',
    extract,
    wiki: safeHttpUrl(s.content_urls?.mobile?.page || s.content_urls?.desktop?.page),
    lang,
  };
}

async function fromINat(name, net) {
  const j = await getJson(`https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(name)}&per_page=5&locale=de`, net);
  const results = j?.results || [];
  let t = results.find((x) => x.default_photo?.medium_url && INAT_OK.includes(x.default_photo.license_code));
  let p = t?.default_photo;
  // Titelbild nicht frei: unter den weiteren Fotos der Art ein frei lizenziertes suchen
  if (!t && results[0]?.id) {
    const d = await getJson(`https://api.inaturalist.org/v1/taxa/${results[0].id}`, net);
    const tx = d?.results?.[0];
    const ph = (tx?.taxon_photos || []).map((x) => x.photo).find((x) => x?.medium_url && INAT_OK.includes(x.license_code));
    if (ph) { t = tx; p = ph; }
  }
  if (!t || !p) return null;
  const code = p.license_code;
  const license = code === 'cc0' ? 'CC0' : `CC ${code.slice(3).toUpperCase()}`;
  const src = safeHttpUrl(p.medium_url);
  if (!src) return null;
  return {
    src,
    credit: String(p.attribution_name || String(p.attribution || '').replace(/^\(c\)\s*/i, '').split(/,\s*(some|no|all) rights reserved/i)[0]).slice(0, 80) || 'unbekannt',
    license,
    licenseUrl: code === 'cc0' ? 'https://creativecommons.org/publicdomain/zero/1.0/' : `https://creativecommons.org/licenses/${code.slice(3)}/4.0/`,
    page: `https://www.inaturalist.org/taxa/${t.id}`,
    source: 'iNaturalist',
    extract: '',
    wiki: safeHttpUrl(t.wikipedia_url),
  };
}

const keyOf = (name, alt) => String(name || alt || '').trim().toLowerCase();

// Foto zu einer Art suchen (wissenschaftlicher Name, sonst ein zweiter Name)
export function get(name, alt = '') {
  const key = keyOf(name, alt);
  if (!key) return Promise.resolve(null);
  const c = load();
  const hit = c[key];
  if (hit && (hit.src || Date.now() - (hit.at || 0) < TTL_MISS)) return Promise.resolve(hit.src ? hit : null);
  if (pending.has(key)) return pending.get(key);
  const skip = new Set(hit?.broken || []);
  const p = (async () => {
    const net = { failed: false };
    let res = null;
    for (const t of [name, alt].map((x) => String(x || '').trim()).filter(Boolean)) {
      if (!skip.has('Wikimedia Commons')) res = await fromWikipedia('de', t, net) || await fromWikipedia('en', t, net);
      if (!res && !skip.has('iNaturalist')) res = await fromINat(t, net);
      if (res) break;
    }
    if (res) c[key] = { ...res, at: Date.now(), broken: [...skip] };
    else if (!net.failed) c[key] = { at: Date.now(), broken: [...skip] };
    save();
    return res;
  })().catch(() => null).finally(() => pending.delete(key));
  pending.set(key, p);
  return p;
}

// Ein gefundenes Bild ließ sich nicht laden: diese Quelle für die Art meiden und die andere versuchen
export function broken(name, alt, res) {
  const key = keyOf(name, alt);
  const c = load();
  const prev = c[key]?.broken || [];
  c[key] = { at: 0, broken: [...new Set([...prev, res?.source].filter(Boolean))] };
  save();
  return c[key].broken.length < 2 ? get(name, alt) : Promise.resolve(null);
}

// Platzhalter mit data-pp="Name" (und data-pp-alt) mit Fotos füllen, sobald sie sichtbar werden
let io = null;
function fill(el) {
  if (el.dataset.ppDone) return;
  el.dataset.ppDone = '1';
  const name = el.dataset.pp;
  const alt = el.dataset.ppAlt || '';
  const show = (res, retry) => {
    if (!res || !el.isConnected) return;
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.className = 'pp-img';
    img.onload = () => {
      if (!el.isConnected) return;
      el.classList.add('has-photo');
      el.prepend(img);
      el.dispatchEvent(new CustomEvent('pp:loaded', { detail: res }));
    };
    // Bild lädt nicht (z. B. von Wikimedia abgelehnt): einmal die andere Quelle versuchen
    img.onerror = () => { if (retry) broken(name, alt, res).then((next) => show(next, false)); };
    img.src = res.src;
  };
  get(name, alt).then((res) => show(res, true));
}
export function hydrate(root = document) {
  const els = root.querySelectorAll('[data-pp]:not([data-pp-done])');
  if (!('IntersectionObserver' in window)) { els.forEach(fill); return; }
  io = io || new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { io.unobserve(e.target); fill(e.target); }
  }), { rootMargin: '300px' });
  els.forEach((el) => io.observe(el));
}

// Kurze Quellenangabe für ein Foto
export const creditLine = (res) => (res ? `Foto: ${res.credit}, ${res.license}, ${res.source}` : '');
