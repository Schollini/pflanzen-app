// Reiter „Freunde“: Aktivitäten, Freundesliste, Sammlungen, Einladen und was du teilst.
// Alle Daten kommen über social.js; ob dahinter die Vorschau oder ein Server steckt, spielt hier keine Rolle.
import { db, uid } from './db.js';
import * as D from './dates.js';
import { icon } from './icons.js';
import * as G from './game.js';
import {
  app, esc, go, toast, render, confirmBox, topBar, photoUrl, sheet, loadAll, plural, coverPhotoId,
} from './app.js';
import * as Social from './social.js';
import { EMOJIS } from './social.js';
import { cleanCode, prettyCode } from './crypto.js';
import * as Share from './share.js';
import * as Progress from './progress.js';
import * as Focus from './focus.js';
import * as Household from './household.js';
import * as Together from './hhsync.js';
import { scrollLocked } from './keyboard.js';

const DAY = 86400000;
let frLimit = 20;

// ---------- Zeit

const fmtTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const fmtDayShort = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtMonthYear = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
const dayKey = (ts) => D.toISO(new Date(ts));

// Relativ, für überall: „vor 5 Min.“, „heute, 18:20 Uhr“, „gestern, 9:05 Uhr“
function ago(ts, now = Date.now()) {
  const m = Math.floor((now - ts) / 60000);
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  const today = dayKey(now);
  if (dayKey(ts) === today && m < 6 * 60) return `vor ${Math.floor(m / 60)} Std.`;
  if (dayKey(ts) === today) return `heute, ${fmtTime.format(ts)} Uhr`;
  if (dayKey(ts) === dayKey(now - DAY)) return `gestern, ${fmtTime.format(ts)} Uhr`;
  return `${fmtDayShort.format(ts)}, ${fmtTime.format(ts)} Uhr`;
}
// Innerhalb einer Tagesgruppe: „vor 5 Min.“ oder „18:20 Uhr“
function clock(ts, now = Date.now()) {
  const m = Math.floor((now - ts) / 60000);
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  return `${fmtTime.format(ts)} Uhr`;
}
const safeTone = (v) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= 0 && n <= 5 ? n : 0; };
const safeTs = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const safeIso = (v, fallback) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : fallback);
const safeImgSrc = (u) => {
  const s = String(u || '');
  return s.startsWith('blob:') || /^data:image\/(?!svg\+xml)[a-z0-9.+-]+;base64,/i.test(s) ? s : '';
};
const whenTag = (ts, kind = 'ago') => {
  const t = safeTs(ts);
  if (!t) return '';
  const k = kind === 'clock' ? 'clock' : 'ago';
  return `<time class="fr-when" data-ts="${t}" data-fmt="${k}" datetime="${new Date(t).toISOString()}">${esc(k === 'clock' ? clock(t) : ago(t))}</time>`;
};

function sinceText(iso) {
  const days = D.diffDays(iso, D.todayISO());
  if (days < 1) return 'seit heute';
  if (days === 1) return 'seit gestern';
  if (days < 45) return `seit ${days} Tagen`;
  const months = Math.round(days / 30.4);
  if (months < 24) return `seit ${months} Monaten`;
  return `seit ${Math.floor(months / 12)} Jahren`;
}

// ---------- Bilder und Profilbilder

const ownerKey = (f, own) => (own && f === own ? 'me' : f.id);

const ownUrls = new Map();
async function photoSrc(owner, ref, urls, kind = 'thumb') {
  if (!ref || ref.startsWith('fig:')) return null;
  if (owner === 'me') {
    // Gleiche Adresse bei jedem Neuzeichnen: dann lädt das Bild nicht neu und flackert nicht
    const k = `${ref}|${kind}`;
    if (!ownUrls.has(k)) { const u = await photoUrl(ref, kind, []); if (!u) return null; ownUrls.set(k, u); }
    return ownUrls.get(k);
  }
  const a = Social.getAdapter();
  return a?.photoUrl?.(owner, ref, kind) || (await a?.photoLocal?.(owner, ref)) || a?.photoUrl?.(owner, ref, kind) || null;
}

function figHtml(level, kind, seed, tone = 0, label = '') {
  return `<span class="fr-fig tone-${safeTone(tone)}">${G.plantFigure({ level, kind, seed, label })}</span>`;
}

// Foto oder, wo keins da ist, die Pflanzenfigur
async function pic(owner, ref, urls, plant = null, kind = 'thumb') {
  if (ref && ref.startsWith('fig:')) {
    const [, lv, k, seed, tone] = ref.split(':');
    return figHtml(Number(lv) || 1, k || 'oval', seed || 'x', Number(tone) || 0);
  }
  const src = safeImgSrc(await photoSrc(owner, ref, urls, kind));
  const pos = owner === 'me' ? Focus.css(Focus.get(ref)) : Focus.css(plant?.focus?.[ref]);
  if (src) return `<img src="${esc(src)}" alt="" loading="lazy"${pos ? ` style="${pos}"` : ''}>`;
  const fig = figHtml(plant?.level || 1, plant?.kind || 'oval', plant?.id || 'x', 0);
  // Foto eines Freundes lädt noch: Figur zeigen, später austauschen (Social.onPhoto)
  return ref && owner !== 'me' ? `<span class="fr-wait" data-frp="${esc(owner)}|${esc(ref)}" data-pos="${esc(pos)}">${fig}</span>` : fig;
}

async function avatar(owner, profile, urls, size = '') {
  const src = profile?.avatar ? safeImgSrc(await photoSrc(owner, profile.avatar, urls)) : '';
  const name = (profile?.name || '').trim();
  const wait = !src && profile?.avatar && owner !== 'me' ? ` data-frp-av="${esc(owner)}|${esc(profile.avatar)}"` : '';
  const inner = src
    ? `<span class="avatar"><img src="${esc(src)}" alt=""></span>`
    : `<span class="avatar is-empty tone-${safeTone(profile?.tone)}"${wait}>${name ? esc(name.slice(0, 1).toUpperCase()) : icon.leaf}</span>`;
  return G.framed(inner, profile?.frame || 'schlicht', size);
}

const nameOf = (f) => (f?.profile?.name || '').trim() || 'Ohne Namen';
// Name einer geteilten Pflanze: den eigenen Namen nur, wenn der Besitzer ihn teilt, sonst die Art
const ownName = (p) => (p?.name || '').trim();
const withVariety = (name, p) => [name, p?.variety ? `‚${p.variety}‘` : ''].filter(Boolean).join(' ');
const plantTitle = (p) => ownName(p) || withVariety(p?.species?.name || p?.species?.sci, p) || 'Pflanze';
// „Lenas“, aber „Jonas’“
const genitive = (name) => (/[sßxz]$/i.test(name) ? `${name}’` : `${name}s`);

// ---------- Text eines Eintrags

const TYPE_ICON = { water: icon.dropFilled, fertilize: icon.bottle, repot: icon.pot, photo: icon.camera, plant: icon.plus, level: icon.spark, cutting: icon.scissors, germ: icon.sprout };

function plantNames(f, ids) {
  const byId = new Map((f.plants || []).map((p) => [p.id, p]));
  return [...new Set(ids)].map((id) => byId.get(id)).filter(Boolean);
}

function itemSentence(it, owner, own) {
  const f = it.friend;
  const isMe = owner === 'me';
  const who = isMe ? 'Du' : `<a class="fr-who" href="#/friends/u/${esc(owner)}">${esc(nameOf(f))}</a>`;
  const whose = `<a class="fr-who" href="#/friends/u/${esc(owner)}">${esc(genitive(nameOf(f)))}</a>`;
  const has = isMe ? 'hast' : 'hat';
  const plants = plantNames(f, it.plantIds || []);
  const link = (p) => `<a class="fr-what" href="#/friends/u/${esc(owner)}/${esc(p.id)}">${esc(plantTitle(p))}</a>`;
  const one = plants[0] ? link(plants[0]) : 'eine Pflanze';
  const many = plants.length > 1;
  const verb = { water: 'gegossen', fertilize: 'gedüngt', repot: 'umgetopft' }[it.type];
  if (verb) return many ? `${who} ${has} <b>${plants.length} Pflanzen</b> ${verb}` : `${who} ${has} ${one} ${verb}`;
  if (it.type === 'photo') return `${who} ${has} ein neues Foto von ${one}`;
  if (it.type === 'plant') return `${who} ${has} eine neue Pflanze: ${one}`;
  if (it.type === 'level') return `${who} ${isMe ? 'bist' : 'ist'} jetzt auf <b>Stufe ${esc(it.level)}</b>, ${esc(it.title || '')}`;
  if (it.type === 'cutting') return `${isMe ? 'Dein' : whose} Ableger ${one} ist ${it.stage === 'fertig' ? 'eingetopft' : 'bewurzelt'}`;
  if (it.type === 'germ') return `${isMe ? 'Deine' : whose} Aussaat <b>${esc(it.name || '')}</b> ist gekeimt`;
  return `${who} ${has} etwas Neues`;
}

// Kurzer Titel eines Eintrags, z. B. für „reagiert auf …“. snap: der Stand, zu dem der Eintrag gehört
function shortTitle(a, snap) {
  const p = (snap?.plants || []).find((x) => x.id === a.plantId);
  const n = plantTitle(p);
  return {
    water: `${n} gegossen`, fertilize: `${n} gedüngt`, repot: `${n} umgetopft`, photo: `Foto von ${n}`, plant: `Neue Pflanze ${n}`,
    level: `Stufe ${a.level}`, cutting: `Ableger ${n}`, germ: `${a.name || 'Aussaat'} gekeimt`,
  }[a.type] || 'deinen Eintrag';
}

function reactRow(it, owner) {
  const entries = Object.entries(it.counts || {}).filter(([e, n]) => typeof e === 'string' && e && e.length <= 16 && Number(n) > 0);
  if (owner === 'me') {
    return entries.length ? `<div class="fr-react is-own">${entries.map(([e, n]) => `<span class="fr-rx">${esc(e)}<span>${Number(n) || 0}</span></span>`).join('')}</div>` : '';
  }
  return `<div class="fr-react" data-owner="${esc(owner)}" data-item="${esc(it.id)}" data-mine="${esc(it.mine || '')}">
    ${entries.map(([e, n]) => {
      const cnt = Number(n) || 0;
      const ee = esc(e);
      return `<button type="button" class="fr-rx" data-rx="${ee}" aria-pressed="${it.mine === e}" aria-label="${ee}, ${cnt}${it.mine === e ? ', deine Reaktion' : ''}">${ee}<span>${cnt}</span></button>`;
    }).join('')}
    <button type="button" class="fr-rx-add" data-rx-open aria-expanded="false" aria-label="Reagieren">${icon.heart}</button>
    <span class="fr-pick" hidden>${EMOJIS.map((e) => `<button type="button" data-rx="${esc(e)}" aria-label="Mit ${esc(e)} reagieren">${esc(e)}</button>`).join('')}</span>
  </div>`;
}

async function itemHtml(it, urls, { own, seen = Infinity, fmt = 'ago', showAvatar = true, compact = false } = {}) {
  if (it.kind === 'reaction') {
    const owner = it.owner;
    const p = (own?.plants || []).find((x) => x.id === it.target.plantId);
    return `<li class="fr-item is-reaction ${it.ts > seen ? 'is-new' : ''}">
      ${showAvatar ? `<a class="fr-av" href="#/friends/u/${esc(owner)}" aria-hidden="true" tabindex="-1">${await avatar(owner, it.friend.profile, urls)}</a>` : ''}
      <div class="fr-body">
        <p class="fr-text"><a class="fr-who" href="#/friends/u/${esc(owner)}">${esc(nameOf(it.friend))}</a> hat mit <span class="fr-emoji">${esc(it.emoji)}</span> auf ${p ? `<a class="fr-what" href="#/friends/u/me/${esc(p.id)}">„${esc(shortTitle(it.target, own))}“</a>` : `„${esc(shortTitle(it.target, own))}“`} reagiert</p>
        ${whenTag(it.ts, fmt)}
      </div>
    </li>`;
  }
  const owner = ownerKey(it.friend, own);
  const plants = plantNames(it.friend, it.plantIds || []);
  const single = plants.length === 1 ? plants[0] : null;
  let media = '';
  if ((it.type === 'photo' || it.type === 'plant') && single && !compact) {
    media = `<a class="fr-media" href="#/friends/u/${esc(owner)}/${esc(single.id)}" aria-label="${esc(plantTitle(single))} ansehen">${await pic(owner, it.photo || single.cover, urls, single)}</a>`;
  }
  const thumb = !media && single ? `<a class="fr-thumb" href="#/friends/u/${esc(owner)}/${esc(single.id)}" aria-hidden="true" tabindex="-1">${await pic(owner, (compact && it.photo) || single.cover, urls, single)}</a>`
    : !media && it.type === 'level' ? `<span class="fr-thumb is-icon">${icon.spark}</span>`
      : !media && it.type === 'germ' ? `<span class="fr-thumb is-icon">${icon.sprout}</span>` : '';
  const sub = plants.length > 1 ? `<p class="fr-sub">${plants.map((p) => `<a href="#/friends/u/${esc(owner)}/${esc(p.id)}">${esc(plantTitle(p))}</a>`).join(', ')}</p>` : '';
  return `<li class="fr-item is-${esc(it.type)} ${it.ts > seen ? 'is-new' : ''}">
    ${showAvatar ? `<a class="fr-av" href="#/friends/u/${esc(owner)}" aria-hidden="true" tabindex="-1">${await avatar(owner, it.friend.profile, urls)}<span class="fr-type">${TYPE_ICON[it.type] || icon.leaf}</span></a>` : `<span class="fr-av is-type">${TYPE_ICON[it.type] || icon.leaf}</span>`}
    <div class="fr-body">
      <p class="fr-text">${itemSentence(it, owner, own)}</p>
      ${sub}
      ${whenTag(it.ts, fmt)}
      ${media}
      ${reactRow(it, owner)}
    </div>
    ${thumb}
  </li>`;
}

// ---------- Zurück dorthin, wo man herkam
// Ein kleiner Verlauf der Adressen innerhalb der App. Der Zurück-Pfeil auf Freundesseiten geht damit
// an die Stelle zurück, von der man kam (Aktivitäten, Startseite, Profil), samt Scrollstand.
const navStack = [location.hash || '#/'];
const scrollMemo = new Map();
let cameBack = false;
let replacing = false;
export function markReplace() { replacing = true; }

function trackNav() {
  window.addEventListener('hashchange', (e) => {
    const oldH = new URL(e.oldURL).hash || '#/';
    const now = location.hash || '#/';
    scrollMemo.set(oldH, window.scrollY);
    if (replacing) { replacing = false; navStack[navStack.length - 1] = now; cameBack = false; return; }
    cameBack = navStack.length > 1 && navStack[navStack.length - 2] === now;
    if (cameBack) navStack.pop();
    else if (navStack[navStack.length - 1] !== now) { navStack.push(now); if (navStack.length > 40) navStack.shift(); }
  });
}

const BACK_LABEL = (path, names) => {
  if (path === '/') return 'Pflanzen';
  if (path === '/friends') return 'Freunde';
  if (path === '/friends/u/me') return 'Du';
  if (path === '/friends/news') return 'Neuigkeiten';
  const m = path.match(/^\/friends\/u\/([^/]+)$/);
  if (m) return names?.(m[1]) || 'Zurück';
  return 'Zurück';
};

// Ziel für den Zurück-Pfeil: die vorige Seite, wenn sie im Freundesbereich oder die Startseite war
function backTarget(fallback, fallbackLabel, names) {
  const prev = navStack.length > 1 ? navStack[navStack.length - 2].slice(1) : '';
  const path = prev.split('?')[0];
  if (prev && (path === '/' || path.startsWith('/friends')) && path !== '/friends/share' && path !== '/friends/join') {
    return { to: prev, label: BACK_LABEL(path, names), history: true };
  }
  return { to: fallback, label: fallbackLabel, history: false };
}

// Zurück-Pfeil über den Browserverlauf, damit Wischgeste und Pfeil dasselbe tun und der Scrollstand bleibt
function bindBack(nav) {
  const a = app.querySelector('.bar-back');
  if (!a || !nav.history) return;
  a.addEventListener('click', (e) => { e.preventDefault(); history.back(); });
}

// Nach „Zurück“ wieder an die alte Stelle scrollen
function restoreScroll() {
  if (!cameBack) return;
  cameBack = false; // nur einmal, spätere Aktualisierungen derselben Seite nicht
  const y = scrollMemo.get(location.hash || '#/');
  if (y) requestAnimationFrame(() => window.scrollTo(0, y));
}

// ---------- Neuigkeiten
// Nur neue Pflanzen und neue Fotos. Mehrere Fotos einer Person am selben Tag werden ein Eintrag.

function newsEntries(items, own) {
  const out = [];
  const photoGroups = new Map();
  for (const it of items) {
    if (it.kind === 'activity' && it.type === 'photo') {
      const owner = ownerKey(it.friend, own);
      const key = `${owner}|${dayKey(it.ts)}`;
      if (!photoGroups.has(key)) { const g = { kind: 'photos', owner, friend: it.friend, items: [], ts: it.ts }; photoGroups.set(key, g); out.push(g); }
      photoGroups.get(key).items.push(it);
    } else out.push({ kind: 'item', it, ts: it.ts });
  }
  return out.map((e) => (e.kind === 'photos' && e.items.length === 1 ? { kind: 'item', it: e.items[0], ts: e.ts } : e));
}

async function photosHtml(e, urls, opts) {
  const owner = e.owner;
  const isMe = owner === 'me';
  const f = e.friend;
  const who = isMe ? 'Du' : `<a class="fr-who" href="#/friends/u/${esc(owner)}">${esc(nameOf(f))}</a>`;
  const thumbs = [];
  for (const it of e.items.slice(0, 4)) {
    const pl = plantNames(f, it.plantIds || [])[0];
    if (!pl) continue;
    thumbs.push(`<a class="fr-pthumb" href="#/friends/u/${esc(owner)}/${esc(pl.id)}" aria-label="${esc(plantTitle(pl))} ansehen">${await pic(owner, it.photo || pl.cover, urls, pl)}</a>`);
  }
  const extra = e.items.length - thumbs.length;
  const fresh = e.items.some((x) => x.ts > (opts.seen ?? Infinity));
  return `<li class="fr-item is-photo ${fresh ? 'is-new' : ''}">
    ${opts.showAvatar === false ? `<span class="fr-av is-type">${TYPE_ICON.photo}</span>` : `<a class="fr-av" href="#/friends/u/${esc(owner)}" aria-hidden="true" tabindex="-1">${await avatar(owner, f.profile, urls)}<span class="fr-type">${TYPE_ICON.photo}</span></a>`}
    <div class="fr-body">
      <p class="fr-text">${who} ${isMe ? 'hast' : 'hat'} <b>${e.items.length} neue Fotos</b></p>
      ${whenTag(e.ts)}
      <div class="fr-pstrip">${thumbs.join('')}${extra > 0 ? `<span class="fr-pthumb is-more">+${extra}</span>` : ''}</div>
      ${reactRow(e.items[0], owner)}
    </div>
  </li>`;
}

async function newsHtmlList(entries, urls, opts) {
  const lis = [];
  // Kompakt: kleines Bild rechts statt großem Foto, damit die Liste kurz bleibt
  for (const e of entries) lis.push(e.kind === 'photos' ? await photosHtml(e, urls, opts) : await itemHtml(e.it, urls, { ...opts, compact: true }));
  return lis.join('');
}

// ---------- Reaktionen

function bindReactions(root) {
  root.querySelectorAll('.fr-react[data-item]').forEach(bindRow);
}

function swapRow(row, it, owner) {
  const tpl = document.createElement('template');
  tpl.innerHTML = reactRow(it, owner).trim();
  const el = tpl.content.firstElementChild;
  if (!el) return;
  row.replaceWith(el);
  bindRow(el);
}

const rowState = (row) => {
  const counts = {};
  row.querySelectorAll('.fr-rx[data-rx]').forEach((x) => { counts[x.dataset.rx] = Number(x.querySelector('span')?.textContent || 0); });
  return { counts, mine: row.dataset.mine || null };
};

function bindRow(row) {
  const add = row.querySelector('[data-rx-open]');
  add?.addEventListener('click', () => {
    const pick = row.querySelector('.fr-pick');
    const open = pick.hidden;
    document.querySelectorAll('.fr-pick').forEach((x) => { x.hidden = true; });
    document.querySelectorAll('[data-rx-open]').forEach((x) => x.setAttribute('aria-expanded', 'false'));
    pick.hidden = !open;
    add.setAttribute('aria-expanded', String(open));
  });
  row.querySelectorAll('[data-rx]').forEach((b) => b.addEventListener('click', async () => {
    const { owner, item } = row.dataset;
    const { counts, mine } = rowState(row);
    const next = mine === b.dataset.rx ? null : b.dataset.rx;
    if (mine) counts[mine] = Math.max(0, (counts[mine] || 0) - 1);
    if (next) counts[next] = (counts[next] || 0) + 1;
    swapRow(row, { id: item, counts, mine: next }, owner);
    try {
      await Social.react(owner, item, next);
    } catch {
      toast('Reagieren hat nicht geklappt');
      await patchReactions();
    }
  }));
}

// Nur Reaktionen haben sich geändert: Zeilen anpassen, Bilder und Scrollstand bleiben
async function patchReactions() {
  const { items, own } = await Social.feed();
  const byKey = new Map(items.filter((x) => x.kind === 'activity').map((x) => [`${ownerKey(x.friend, own)}|${x.id}`, x]));
  document.querySelectorAll('#app .fr-react[data-item]').forEach((row) => {
    const it = byKey.get(`${row.dataset.owner}|${row.dataset.item}`);
    if (!it) return;
    const now = rowState(row);
    const want = Object.entries(it.counts || {}).filter(([, n]) => n > 0);
    const same = (it.mine || null) === now.mine && want.length === Object.values(now.counts).filter((n) => n > 0).length && want.every(([e, n]) => now.counts[e] === n);
    if (!same) swapRow(row, it, row.dataset.owner);
  });
}

// Fingerabdruck dessen, was die Freundesseiten zeigen, ohne die Reaktionen auf Einträge von Freunden
let renderedSig = '';
async function contentSig() {
  const { friends, items, own } = await Social.feed();
  return JSON.stringify([
    // Verbindungsstand gehört dazu, sonst bliebe „Verbinde …“ stehen, obwohl es längst einen Fehler gibt (2.19.1)
    [Social.getMode(), Social.getStatus(), Social.getError()],
    friends.map((f) => [f.id, f.updatedAt, f.status, f.sharing]),
    Social.pending().map((w) => w.id),
    own ? [own.updatedAt, own.sharing] : null,
    items.filter((x) => x.kind !== 'activity').map((x) => x.id),
    items.filter((x) => x.kind === 'activity' && ownerKey(x.friend, own) === 'me').map((x) => [x.id, JSON.stringify(x.counts || {})]),
  ]);
}
const noteRendered = () => { contentSig().then((s) => { renderedSig = s; }).catch(() => {}); };

// ---------- Reiter „Freunde“

function serverIntro(sharing) {
  const st = Social.getStatus();
  return `<section class="fr-intro">
    <div class="fr-intro-art" aria-hidden="true">${[['heart', 3, 'a'], ['long', 5, 'b'], ['round', 2, 'c']].map(([k, lv, sd], i) => `<span class="fr-intro-fig tone-${i + 1}">${G.plantFigure({ level: lv, kind: k, seed: sd })}</span>`).join('')}</div>
    <h2 class="fr-intro-title">Schau, was bei deinen Freunden wächst</h2>
    <ul class="fr-points">
      <li>${icon.eye}<span>Live dabei: neue Pflanzen, Fotos und Gießen erscheinen sofort.</span></li>
      <li>${icon.lock}<span>Du bestimmst, was du teilst. Alles ist verschlüsselt, nur deine Freunde können es lesen.</span></li>
      <li>${icon.user}<span>Kein Konto, kein Passwort. Ihr verbindet euch mit einem Code.</span></li>
    </ul>
    ${st === 'connecting' ? '<p class="fr-status" role="status"><span class="spinner" aria-hidden="true"></span>Verbinde …</p>' : ''}
    ${st === 'error' ? `<p class="fr-status is-error" role="alert">${icon.alert}<span>${esc(Social.getError())}</span></p>
      <button type="button" class="btn ghost block" data-retry>${icon.refresh}<span>Nochmal versuchen</span></button>` : ''}
    <button type="button" class="btn primary block" data-invite>${icon.userPlus}<span>Freunde einladen</span></button>
    <button type="button" class="btn ghost block" data-accept>${icon.link}<span>Einladung annehmen</span></button>
    <a class="text-link fr-intro-share" href="#/friends/share">${sharing ? 'Was du teilst, ändern' : 'Erst festlegen, was du teilst'}</a>
  </section>`;
}

function introHtml(sharing) {
  const figs = [['heart', 3, 'a'], ['long', 5, 'b'], ['round', 2, 'c']].map(([k, lv, s], i) => `<span class="fr-intro-fig tone-${i + 1}">${G.plantFigure({ level: lv, kind: k, seed: s })}</span>`).join('');
  return `<section class="fr-intro">
    <div class="fr-intro-art" aria-hidden="true">${figs}</div>
    <h2 class="fr-intro-title">Schau, was bei deinen Freunden wächst</h2>
    <ul class="fr-points">
      <li>${icon.eye}<span>Live dabei: neue Pflanzen, Fotos und Gießen erscheinen sofort.</span></li>
      <li>${icon.lock}<span>Du bestimmst, was du teilst. Am Anfang ist alles privat.</span></li>
      <li>${icon.user}<span>Kein Konto, kein Passwort.</span></li>
    </ul>
    <p class="muted small">Damit Freunde sich verbinden können, braucht die App einen Server. Der ist noch nicht eingerichtet. Schon jetzt kannst du festlegen, was du teilen möchtest, und dir ansehen, wie es für andere aussieht.</p>
    <a class="btn primary block" href="#/friends/share">${icon.lock}<span>${sharing ? 'Teilen ändern' : 'Teilen einrichten'}</span></a>
    ${sharing ? `<a class="btn ghost block" href="#/friends/u/me">${icon.eye}<span>So sehen dich Freunde</span></a>` : ''}
  </section>`;
}

function lastLine(f) {
  const game = Progress.gameOn();
  const a = (f.activity || []).find((x) => x.ts <= Date.now() && (game || x.type !== 'level'));
  return a ? `${shortTitle(a, f)}, ${ago(a.ts)}` : '';
}

// Freunde als Reihe runder Profilbilder (2.18.0); Stufe und Letztes stehen für Vorlesehilfen dabei
async function friendRow(f, urls) {
  const live = (f.activity || [])[0] && Date.now() - f.activity[0].ts < 15 * 60000;
  const game = Progress.gameOn();
  return `<li><a class="fr-row" href="#/friends/u/${esc(f.id)}">
    <span class="fr-row-av ${live ? 'is-live' : ''}">${await avatar(f.id, f.profile, urls, 'is-strip')}</span>
    <span class="fr-row-name">${esc(nameOf(f))}</span>
    <span class="visually-hidden">${game ? `, Stufe ${esc(f.profile.level)} ${esc(f.profile.title || '')}` : ''}, ${esc(plural(f.profile.plantCount || 0, 'Pflanze', 'Pflanzen'))}${lastLine(f) ? `. Zuletzt: ${esc(lastLine(f))}` : ''}</span>
  </a></li>`;
}

function sharedSummary(share) {
  if (!share.enabled) return 'Du teilst gerade nichts.';
  const parts = [Share.PHOTO_MODES.find(([k]) => k === share.photos)?.[1] || 'Fotos'];
  if (share.care) parts.push('Pflege-Verlauf');
  if (share.status) parts.push('Pflegezustand');
  if (share.rooms) parts.push('Räume');
  if (share.archive) parts.push('Archiv');
  return parts.join(', ');
}

export async function viewFriends(urls, params) {
  noteRendered();
  const mode = Social.getMode();
  const head = `<header class="hero page-hero fr-hero"><div><h1 class="display">Freunde</h1>${mode === 'off' ? '<p class="hero-sub">Pflanzen teilen und anschauen</p>' : ''}</div>
    <div class="hero-actions">
      ${mode !== 'off' ? `<button type="button" class="round-btn" data-accept aria-label="Einladung annehmen">${icon.link}</button>
        <button type="button" class="round-btn" id="fr-invite" aria-label="Freunde einladen">${icon.userPlus}</button>` : ''}
    </div>
  </header>`;

  if (mode === 'off') {
    const { share } = await Share.getSocial();
    const withServer = Social.available();
    return {
      html: head + (withServer ? serverIntro(share.enabled) : introHtml(share.enabled)),
      title: 'Freunde',
      bind() {
        app.querySelector('[data-invite]')?.addEventListener('click', openInvite);
        app.querySelector('[data-accept]')?.addEventListener('click', () => openAccept());
        app.querySelector('[data-retry]')?.addEventListener('click', async (e) => {
          e.currentTarget.disabled = true;
          const r = Social.reload();
          await render();
          await r;
          render();
        });
      },
    };
  }

  const social = await Share.getSocial();
  const { friends, items, own } = await Social.feed();
  const noName = Social.getMode() !== 'off' && own && !(own.profile?.name || '').trim();
  const nameNote = noName ? `<button type="button" class="fr-off fr-noname" id="fr-setname">${icon.user}<span><b>Deine Freunde sehen dich als „Ohne Namen“</b><small>Tipp hier und trag deinen Namen ein, damit sie wissen, wer du bist.</small></span></button>` : '';
  const sharing = Share.sharesAnything(social);

  // 1. Solange nichts geteilt wird: schmaler, aber deutlicher Hinweis ganz oben
  const setupCard = sharing ? '' : `<a class="fr-setup" href="#/friends/share?enable=1">
      <span class="fr-setup-ic">${icon.lock}</span>
      <span class="fr-setup-t"><b>Du teilst noch keine Pflanzen</b><small>Deine Freunde sehen nur Name und Profilbild.</small></span>
      <span class="btn primary fr-setup-btn">Einrichten</span>
    </a>`;

  // 2. Freundesliste
  const rows = [];
  for (const f of friends) rows.push(await friendRow(f, urls));
  const waiting = Social.pending();
  const pendRows = waiting.map((w) => `<li><a class="fr-row is-pending" href="#/friends/u/${esc(w.id)}">
    <span class="fr-row-av"><span class="av-frame is-strip"><span class="avatar is-empty">${w.name ? esc(w.name.slice(0, 1).toUpperCase()) : icon.user}</span></span></span>
    <span class="fr-row-name">${esc(w.name || 'Neuer Freund')}</span>
    <span class="fr-row-last" aria-hidden="true">${w.lost ? 'Getrennt' : 'Wartet'}</span>
    <span class="visually-hidden">: ${w.lost ? 'Gerade nicht verbunden' : 'Wartet auf Bestätigung'}</span>
  </a></li>`).join('');
  const listHtml = `<section class="fr-sec">
      <h2 class="sub-title">Deine Freunde <span class="count">${friends.length || ''}</span></h2>
      ${rows.length || pendRows ? `<ul class="fr-list">${rows.join('')}${pendRows}<li><button type="button" class="fr-add" data-invite><span class="fr-add-ic">${icon.plus}</span><span>Einladen</span></button></li></ul>` : `<p class="muted fr-none">Noch keine Freunde. Lad jemanden ein oder nimm eine Einladung an.</p>
        <div class="btn-row fr-list-actions">
          <button type="button" class="btn primary" data-invite>${icon.userPlus}<span>Einladen</span></button>
          <button type="button" class="btn ghost" data-accept>${icon.link}<span>Annehmen</span></button>
        </div>`}
    </section>`;

  // 3. Neuigkeiten: höchstens 3, der Rest auf eigener Seite
  const prevSeen = Social.seenAt();
  const news = newsEntries(items.filter((x) => Social.isNews(x) && x.ts <= Date.now() && Date.now() - x.ts < 14 * DAY), own);
  const newsHtml = news.length ? `<section class="fr-sec fr-news" id="fr-news">
      <div class="sec-head"><h2 class="sub-title">Neu bei deinen Freunden</h2>${news.length > 3 ? '<a class="text-link" href="#/friends/news">Alle</a>' : ''}</div>
      <ul class="fr-feed">${await newsHtmlList(news.slice(0, 3), urls, { own, seen: prevSeen })}</ul>
    </section>` : '';

  // 4. Was du teilst: eine Zeile, führt zu den Einstellungen
  const exceptions = friends.filter((f) => (social.perFriend[f.id]?.tier || 'default') !== 'default').length;
  const shareHtml = sharing ? `<a class="fr-tier-row fr-myshare" href="#/friends/share">
      <span class="fr-tier-ic">${icon.eye}</span>
      <span class="fr-tier-t"><b>Du teilst</b><small>${esc(sharedSummary(social.share))}${exceptions ? `. Für ${exceptions} ${exceptions === 1 ? 'Freund' : 'Freunde'} gilt etwas anderes` : ''}</small></span>
      ${icon.chevron}
    </a>` : '';

  const html = head + nameNote + setupCard
    + `<button type="button" class="fr-newpill" id="fr-newpill" hidden>${icon.back}<span>Neuigkeiten</span></button>`
    + listHtml + newsHtml + shareHtml;

  return {
    html,
    title: 'Freunde',
    bind() {
      app.querySelector('#fr-invite')?.addEventListener('click', openInvite);
      app.querySelectorAll('[data-invite]').forEach((b) => b.addEventListener('click', openInvite));
      app.querySelectorAll('[data-accept]').forEach((b) => b.addEventListener('click', () => openAccept()));
      app.querySelector('#fr-newpill').addEventListener('click', async () => {
        await render();
        document.getElementById('fr-news')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      bindReactions(app);
      restoreScroll();
      app.querySelector('#fr-setname')?.addEventListener('click', async () => {
        if (await ensureName({ force: true })) { sheet.close(); toast('Name gespeichert'); await render(); }
      });
      Social.markSeen();
      updateTabDot();
    },
  };
}

// ---------- Alle Neuigkeiten der letzten zwei Wochen

export async function viewNews(urls) {
  noteRendered();
  const { items, own } = await Social.feed();
  const prevSeen = Social.seenAt();
  const news = newsEntries(items.filter((x) => Social.isNews(x) && x.ts <= Date.now() && Date.now() - x.ts < 14 * DAY), own);
  const shown = news.slice(0, frLimit);
  const nav = backTarget('/friends', 'Freunde');
  const html = topBar({ backTo: nav.to, backLabel: nav.label, title: 'Neuigkeiten' })
    + (shown.length ? `<ul class="fr-feed fr-news-all">${await newsHtmlList(shown, urls, { own, seen: prevSeen })}</ul>
      ${news.length > shown.length ? '<button type="button" class="btn ghost block fr-more" id="fr-more">Ältere anzeigen</button>' : ''}`
      : '<div class="empty compact"><p>In den letzten zwei Wochen gab es nichts Neues.</p></div>')
    + '<p class="hint-small">Neue Pflanzen und Fotos der letzten zwei Wochen.</p>';
  return {
    html,
    title: 'Neuigkeiten',
    bind() {
      bindReactions(app);
      bindBack(nav);
      restoreScroll();
      app.querySelector('#fr-more')?.addEventListener('click', () => { frLimit += 20; render(); });
      Social.markSeen();
      updateTabDot();
    },
  };
}

// ---------- Ein Freund

// asFid: Vorschau „So sieht Lena dich“ mit den Einstellungen für diesen Freund
export async function viewFriend(urls, fid, asFid = null) {
  noteRendered();
  const isMe = fid === 'me';
  const { friends, items, own, ownItems } = await Social.feed();
  const asName = asFid ? (friends.find((x) => x.id === asFid)?.profile?.name || 'dein Freund') : '';
  const f = isMe ? (asFid ? await Social.snapshotForFriend(asFid) : own) : friends.find((x) => x.id === fid);
  const nameById = (id) => friends.find((x) => x.id === id)?.profile?.name || '';
  const nav = backTarget(asFid ? `/friends/u/${asFid}` : '/friends', asFid ? asName : 'Freunde', nameById);
  const back = nav.to;
  const waiting = !isMe && !f ? Social.pending().find((w) => w.id === fid) : null;
  if (waiting) {
    const who = waiting.name || 'die andere Person';
    return {
      html: topBar({ backTo: back, backLabel: 'Freunde', title: '' }) + `<div class="empty">
        <span class="empty-mark">${icon.clock}</span>
        <p>${waiting.lost
    ? `Gerade keine Verbindung zu ${esc(who)}. Meist klappt es wieder, sobald ${esc(who)} Cultor Flora öffnet.`
    : `Du hast die Einladung${waiting.name ? ` von ${esc(waiting.name)}` : ''} angenommen. Sobald ${esc(who)} Cultor Flora öffnet, seid ihr verbunden und seht gegenseitig, was ihr teilt.`}</p>
        <a class="btn primary" href="#/friends">Zu den Freunden</a></div>
        <button type="button" class="link-btn danger-link fr-remove" id="fr-remove">${esc(waiting.name || 'Eintrag')} entfernen</button>`,
      title: 'Freunde',
      bind() { bindRemove(waiting.id, waiting.name || 'Eintrag'); },
    };
  }
  if (!f) {
    return {
      html: topBar({ backTo: back, backLabel: 'Freunde', title: '' }) + `<div class="empty"><p>${isMe ? 'Du teilst gerade nichts. Schalte das Teilen ein, dann siehst du hier, was deine Freunde von dir sehen.' : 'Diese Person ist nicht mehr in deiner Freundesliste.'}</p>
        <a class="btn primary" href="#${isMe ? '/friends/share' : '/friends'}">${isMe ? 'Teilen einrichten' : 'Zu den Freunden'}</a></div>`,
      title: 'Freunde',
    };
  }
  const owner = isMe ? 'me' : f.id;
  const p = f.profile;
  const plants = [...(f.plants || [])].sort((a, b) => !!a.archived - !!b.archived || plantTitle(a).localeCompare(plantTitle(b), 'de'));
  const tiles = [];
  for (const pl of plants) {
    const stClass = ['ok', 'soon', 'today', 'overdue'].includes(pl.status?.state) ? pl.status.state : '';
    tiles.push(`<li><a class="fr-tile ${pl.archived ? 'is-archived' : ''}" href="#/friends/u/${esc(owner)}/${esc(pl.id)}">
      <span class="fr-tile-img">${await pic(owner, pl.cover, urls, pl)}${stClass ? `<span class="fr-st is-${stClass}" aria-hidden="true"></span>` : ''}</span>
      <span class="fr-tile-name">${esc(plantTitle(pl))}</span>
      ${pl.archived ? '<span class="fr-tile-sp">Im Archiv</span>'
    : ownName(pl) ? `<span class="fr-tile-sp">${esc([withVariety(pl.species?.name, pl), pl.room].filter(Boolean).join(', '))}</span>`
      : `${pl.species?.sci ? `<span class="fr-tile-sp is-sci">${esc(pl.species.sci)}</span>` : ''}${pl.room ? `<span class="fr-tile-sp">${esc(pl.room)}</span>` : ''}`}
    </a></li>`);
  }
  const mine = asFid ? Social.groupActivity('me', f.activity || []).map((g) => ({ ...g, kind: 'activity', friend: f })) : isMe ? ownItems || [] : items.filter((x) => x.kind === 'activity' && x.owner === f.id);
  const recent = newsEntries(mine.filter((x) => Social.isNews(x) && Date.now() - x.ts < 30 * DAY), asFid ? f : own).slice(0, 6);
  const lis = recent.length ? [await newsHtmlList(recent, urls, { own: asFid ? f : own, showAvatar: false })] : [];

  const social = await Share.getSocial();
  // Was dieser Freund von dir sieht: nur eine Zeile, die Einstellung öffnet sich in einem Fenster
  const tierHtml = isMe ? '' : tierRow(f, social);
  const html = topBar({ backTo: back, backLabel: nav.label, title: asFid ? `So sieht ${asName} dich` : isMe ? 'So sehen dich Freunde' : '' })
    + (asFid ? `<p class="fr-note">${icon.eye}<span>Genau das sieht ${esc(asName)} von dir.</span><a class="text-link" href="#/friends/u/${esc(asFid)}">Ändern</a></p>` : isMe ? `<p class="fr-note">${icon.eye}<span>Genau das sehen deine Freunde von dir, wenn du für niemanden etwas anderes eingestellt hast. Ändern kannst du es unter „Teilen“.</span><a class="text-link" href="#/friends/share">Teilen</a></p>` : '')
    + `<section class="fr-head">
      ${await avatar(owner, p, urls, 'is-big')}
      <h1 class="fr-name">${esc(nameOf(f))}</h1>
      <p class="fr-lv"><span class="lv-pill">Stufe ${esc(p.level)}</span><span>${esc(p.title || '')}</span></p>
      ${p.bio ? `<p class="fr-bio">${esc(p.bio)}</p>` : ''}
    </section>
    <div class="kpis fr-kpis">
      <div class="kpi"><span class="kpi-v">${esc(p.plantCount || 0)}</span><span class="kpi-k">${p.plantCount === 1 ? 'Pflanze' : 'Pflanzen'}</span></div>
      <div class="kpi"><span class="kpi-v">${esc(p.speciesCount || 0)}</span><span class="kpi-k">${p.speciesCount === 1 ? 'Art' : 'Arten'}</span></div>
      ${Progress.gameOn() ? `<div class="kpi"><span class="kpi-v">${esc(p.xp || 0)}</span><span class="kpi-k">EP</span></div>` : ''}
    </div>
    <p class="muted small fr-since">Pflanzenfreund seit ${esc(fmtMonthYear.format(D.parseISO(safeIso(p.since, D.todayISO()))))}</p>
    <h2 class="sub-title">Pflanzen <span class="count">${plants.length || ''}</span></h2>
    ${tiles.length ? `<ul class="fr-grid">${tiles.join('')}</ul>` : (f.sharing === false ? (isMe ? '<p class="muted">Du teilst gerade keine Pflanzen. <a class="text-link" href="#/friends/share?enable=1">Teilen einschalten</a></p>' : `<p class="muted">${esc(nameOf(f))} teilt noch keine Pflanzen. Das lässt sich in Cultor Flora unter Freunde → Teilen einschalten.</p>`) : '<p class="muted">Noch keine Pflanzen sichtbar.</p>')}
    ${plants.some((x) => x.status) ? '<p class="fr-legend"><span><i class="fr-st is-ok"></i>Gut versorgt</span><span><i class="fr-st is-soon"></i>Bald gießen</span><span><i class="fr-st is-overdue"></i>Hat Durst</span></p>' : ''}
    ${lis.length ? `<h2 class="sub-title">Neu</h2><ul class="fr-feed is-plain">${lis.join('')}</ul>` : ''}
    ${tierHtml}
    ${isMe ? '' : `<button type="button" class="link-btn danger-link fr-remove" id="fr-remove">${esc(nameOf(f))} entfernen</button>`}`;

  return {
    html,
    title: asFid ? `So sieht ${asName} dich` : isMe ? 'So sehen dich Freunde' : nameOf(f),
    bind() {
      bindReactions(app);
      bindBack(nav);
      restoreScroll();
      app.querySelector('#fr-tier-open')?.addEventListener('click', () => openTierSheet(f));
      if (!isMe) bindRemove(f.id, nameOf(f));
    },
  };
}

function bindRemove(id, name) {
  const btn = app.querySelector('#fr-remove');
  btn?.addEventListener('click', async () => {
    const ok = await confirmBox(`${name} aus deinen Freunden entfernen? Ihr seht dann beide nichts mehr voneinander.`, 'Entfernen');
    if (!ok) return;
    btn.disabled = true;
    try {
      await Social.removeFriend(id);
      toast(`${name} entfernt`);
      go('/friends');
    } catch (ex) {
      console.warn('Entfernen fehlgeschlagen', ex);
      btn.disabled = false;
      toast('Entfernen hat nicht geklappt. Versuch es gleich noch einmal.');
    }
  });
}

// ---------- Eine Pflanze eines Freundes

const STATUS_TEXT = { overdue: ['is-pest', 'Hat Durst'], today: ['is-mittel', 'Heute dran'], soon: ['is-season', 'Bald gießen'], ok: ['is-gut', 'Gut versorgt'] };
const CARE_TEXT = { water: 'Gegossen', fertilize: 'Gedüngt', repot: 'Umgetopft' };

export async function viewFriendPlant(urls, fid, pid) {
  noteRendered();
  const isMe = fid === 'me';
  const f = await Social.friend(fid);
  const pl = f?.plants?.find((x) => x.id === pid);
  if (!f || !pl) return { redirect: isMe ? '/friends/u/me' : `/friends/u/${fid}` };
  const owner = isMe ? 'me' : f.id;
  const today = D.todayISO();
  const sp = pl.species || {};
  const toxText = `${sp.tox || ''} ${sp.toxShort || ''}`;
  const hit = Household.affected(toxText);
  const hh = Household.get();
  const chips = [
    pl.status ? STATUS_TEXT[pl.status.state] : null,
    pl.mood === 'mittel' ? ['is-mittel', 'Etwas angeschlagen'] : pl.mood === 'kritisch' ? ['is-kritisch', 'Geht ihr nicht gut'] : null,
    pl.cutting ? ['', `Ableger: ${pl.cutting}`] : null,
    pl.archived ? ['', `Im Archiv, ${pl.archived.reason === 'verschenkt' ? 'verschenkt' : 'nicht mehr da'}`] : null,
    !isMe && hit.length ? ['is-pest', `Giftig für ${Household.label(hit)}`] : null,
    !isMe && !hit.length && hh.length && Household.toxicity(toxText) === 'ungiftig' ? ['is-gut', `Ungiftig für ${Household.label(hh)}`] : null,
  ].filter(Boolean);

  // Wunschliste und eigene Arten
  let wishState = '';
  if (!isMe) {
    const { species } = await loadAll();
    const names = [sp.name, sp.sci].filter(Boolean).map((x) => x.toLowerCase());
    const owned = species.some((s) => [s.name, s.scientificName].filter(Boolean).some((n) => names.includes(n.toLowerCase())));
    const wish = (await db.get('meta', 'wishlist'))?.items || [];
    const onWish = wish.some((w) => [w.name, w.scientificName].filter(Boolean).some((n) => names.includes(n.toLowerCase())));
    wishState = owned ? 'owned' : onWish ? 'wish' : 'none';
  }

  const photos = [...(pl.photos || [])].reverse();
  const strip = [];
  for (const [i, ph] of photos.entries()) {
    const phDate = safeIso(ph?.date, today);
    strip.push(`<li><button type="button" class="fp-ph" data-ph="${i}" aria-label="Foto vom ${esc(D.formatFull(phDate))} vergrößern">${await pic(owner, ph.ref, urls, pl)}<span class="fp-ph-date">${esc(D.formatDayMonth(phDate))}</span></button></li>`);
  }
  const hero = await pic(owner, pl.cover, urls, pl, 'full');
  const care = (pl.care || []).slice(0, 12);

  const plantNav = backTarget(`/friends/u/${owner}`, isMe ? 'Du' : nameOf(f), (id) => (id === f.id ? nameOf(f) : ''));
  const html = topBar({ backTo: plantNav.to, backLabel: plantNav.label, title: '' })
    + `<div class="fp-hero">${hero}</div>
    <header class="fp-head">
      <h1 class="p-name">${esc(plantTitle(pl))}</h1>
      ${ownName(pl) && sp.name ? `<p class="p-meta">${esc(withVariety(sp.name, pl))}</p>` : ''}
      ${sp.sci ? `<p class="sci">${esc(sp.sci)}</p>` : ''}
      ${pl.room ? `<p class="p-meta">${esc(pl.room)}</p>` : ''}
      <p class="fp-owner">${isMe ? 'Bei dir' : `Bei ${esc(nameOf(f))}`} ${esc(sinceText(safeIso(pl.since, today)))}${Progress.gameOn() ? `, Stufe ${esc(pl.level || 1)}` : ''}</p>
    </header>
    ${chips.length ? `<div class="chips">${chips.map(([c, t]) => `<span class="chip-info ${esc(c)}">${esc(t)}</span>`).join('')}</div>` : ''}
    ${!isMe && hit.length && sp.toxShort ? `<p class="tox-warn" role="note">${icon.alert}<span>${esc(Household.warning(sp.tox, sp.toxShort, plantTitle(pl)))}</span></p>` : ''}
    ${isMe ? '' : wishState === 'owned' ? `<p class="fp-wish muted">${icon.check}<span>Die Art hast du auch.</span></p>`
      : wishState === 'wish' ? `<p class="fp-wish muted">${icon.check}<span>Steht auf deiner Wunschliste.</span> <a class="text-link" href="#/discover?tab=lists">Ansehen</a></p>`
        : `<button type="button" class="btn ghost block fp-want" id="fp-want">${icon.plus}<span>Will ich auch</span></button>`}
    ${strip.length ? `<h2 class="sub-title">Fotos <span class="count">${strip.length}</span></h2><ul class="fp-strip">${strip.join('')}</ul>` : ''}
    ${care.length ? `<h2 class="sub-title">Pflege</h2><ul class="fp-care">${care.map((c) => `<li><span class="fp-care-ic is-${esc(c.type)}">${TYPE_ICON[c.type] || icon.drop}</span><span>${esc(CARE_TEXT[c.type] || c.type)}</span><span class="muted">${esc(D.relativePast(D.diffDays(safeIso(c.date, today), today)))}</span></li>`).join('')}</ul>` : ''}`;

  return {
    html,
    title: plantTitle(pl),
    bind() {
      bindBack(plantNav);
      restoreScroll();
      app.querySelector('#fp-want')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        const wish = (await db.get('meta', 'wishlist'))?.items || [];
        const why = [`Gesehen bei ${nameOf(f)}`, sp.toxShort].filter(Boolean).join('. ');
        await db.put('meta', { id: 'wishlist', items: [...wish, { id: uid(), name: sp.name || plantTitle(pl), scientificName: sp.sci || '', why, addedAt: today }] });
        toast(`${sp.name || plantTitle(pl)} steht auf deiner Wunschliste`, { label: 'Ansehen', run: () => go('/discover?tab=lists') });
        render();
      });
      app.querySelectorAll('[data-ph]').forEach((b) => b.addEventListener('click', async () => {
        const ph = photos[Number(b.dataset.ph)];
        const viewer = document.getElementById('viewer');
        const big = await pic(owner, ph.ref, urls, pl, 'full');
        viewer.innerHTML = `<button type="button" class="viewer-close" aria-label="Schließen">${icon.close}</button><div class="fr-viewer">${big}<p>${esc(D.formatFull(ph.date))}</p></div>`;
        viewer.showModal();
      }));
    },
  };
}

// ---------- Teilen-Einstellungen

// Kachel zum Ein- und Ausschalten: die ganze Fläche ist der Schalter (unsichtbare Checkbox darüber)
const shTile = (id, ic, label, on, attr = '') => `<label class="sh-tile ${on ? 'is-on' : ''}">
    <input type="checkbox" id="${id}" ${attr} ${on ? 'checked' : ''} aria-label="${esc(label)}">
    <span class="sh-tile-ic">${ic}</span>
    <span class="sh-tile-k">${esc(label)}</span>
    <span class="sh-tile-v">${on ? 'Sichtbar' : 'Privat'}</span>
  </label>`;

const PHOTO_OPTS = [['all', 'Alle', 'layers', 'Alle Fotos deiner geteilten Pflanzen'], ['cover', 'Titelbild', 'image', 'Pro Pflanze nur das Titelbild'], ['marked', 'Auswahl', 'check', 'Nur Fotos, die du in der Galerie einer Pflanze freigibst'], ['none', 'Keine', 'leaf', 'Statt Fotos die gezeichnete Pflanzenfigur']];
const photoPicker = (cur, attr = 'data-photos', label = 'Fotos') => `<div class="sh-photos" role="group" aria-label="${esc(label)}">
    ${PHOTO_OPTS.map(([k, l, ic]) => `<button type="button" class="sh-photo" ${attr}="${k}" aria-pressed="${cur === k}">${icon[ic]}<span>${esc(l)}</span></button>`).join('')}
  </div>
  <p class="sh-photo-hint">${esc(PHOTO_OPTS.find(([k]) => k === cur)?.[3] || '')}</p>`;

export async function viewShare(urls, params) {
  const social = await Share.getSocial();
  const share = social.share;
  const data = await loadAll();
  const mode = Social.getMode();
  const openServer = params?.get('open') === 'server';
  const plants = [...data.allPlants].filter((p) => !p.archived || share.archive).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const sharedCount = plants.filter((p) => Share.isShared(p, share)).length;
  const covers = plants.map((p) => coverPhotoId(p, data.eventsByPlant.get(p.id) || []));
  const thumbs = await Promise.all(covers.map((id) => photoUrl(id, 'thumb', urls)));

  // Freunde mit eigener Einstellung
  const tierName = Object.fromEntries(Share.TIERS.map(([k, l]) => [k, l]));
  const local = await Share.getFriends();
  const snaps = mode === 'server' ? await Social.friends() : [];
  const friendRows = [];
  for (const x of local) {
    const snap = snaps.find((f) => f.id === x.id);
    const tier = social.perFriend[x.id]?.tier || 'default';
    friendRows.push(`<li><a class="sh-friend" href="#/friends/u/${esc(x.id)}">
      ${await avatar(x.id, snap?.profile || { name: x.name }, urls)}
      <span class="sh-friend-name">${esc(snap?.profile?.name || x.name || 'Ohne Namen')}</span>
      <span class="sh-pill is-${esc(tier)}">${esc(tier === 'default' ? 'Grundeinstellung' : tierName[tier])}</span>
      ${icon.chevron}
    </a></li>`);
  }

  // Oben: drei Pflanzen als kleiner Stapel
  const stack = thumbs.map((t, i) => [t, plants[i]]).filter(([, p]) => Share.isShared(p, share)).slice(0, 3);
  const stackHtml = `<span class="sh-stack ${share.enabled ? '' : 'is-off'}">${(stack.length ? stack : [[null, null]]).map(([t]) => `<span>${t ? `<img src="${t}" alt="">` : icon.leaf}</span>`).join('')}</span>`;
  const heroTitle = share.enabled ? `Du teilst ${plural(sharedCount, 'Pflanze', 'Pflanzen')}` : 'Teilen ist aus';
  const heroSub = share.enabled
    ? 'Deine Freunde sehen nur, was unten grün markiert ist. Alles andere bleibt auf deinem iPhone.'
    : 'Deine Freunde sehen nur deinen Namen und dein Profilbild. Schalte ein, um ihnen Pflanzen zu zeigen.';
  let guideDone = false;
  try { guideDone = localStorage.getItem('pflanzen.shareGuide') === '1'; } catch { /* dann zeigen */ }
  // Beim ersten Mal: in drei Schritten, was Teilen bewirkt
  const guide = `<section class="sh-guide" id="sh-guide" ${guideDone ? 'hidden' : ''}>
      <h2 class="sh-guide-title">So funktioniert Teilen</h2>
      <ol class="sh-steps">
        <li><span class="sh-step-n">1</span><span><b>Einschalten</b>Der Schalter oben entscheidet, ob deine Freunde überhaupt Pflanzen von dir sehen. Ist er aus, sehen sie nur deinen Namen und dein Profilbild.</span></li>
        <li><span class="sh-step-n">2</span><span><b>Auswählen</b>Alles Grüne ist sichtbar: die Kacheln für Fotos, Pflege und mehr und die Pflanzen mit Häkchen. Antippen schaltet um.</span></li>
        <li><span class="sh-step-n">3</span><span><b>Für einzelne Freunde anpassen</b>Auf der Seite eines Freundes legst du fest, ob er mehr oder weniger sieht als die anderen.</span></li>
      </ol>
      <p class="sh-guide-note">${icon.lock}<span>Notizen, dein KI-Schlüssel, Ort und Wetter verlassen dein iPhone nie. Alles Geteilte ist verschlüsselt, nur deine Freunde können es lesen.</span></p>
      <button type="button" class="btn primary block" id="sh-guide-ok">Verstanden</button>
    </section>`;

  const html = topBar({ backTo: '/friends', backLabel: 'Freunde', title: 'Teilen' })
    + `<section class="sh-hero ${share.enabled ? 'is-on' : ''}">
      <div class="sh-hero-top">
        ${stackHtml}
        <input type="checkbox" class="switch" id="sh-enabled" aria-label="Mit Freunden teilen" ${share.enabled ? 'checked' : ''}>
      </div>
      <div class="sh-hero-text"><p class="sh-hero-title">${esc(heroTitle)}</p><p class="sh-hero-sub">${esc(heroSub)}</p></div>
      ${share.enabled && mode !== 'server' ? `<p class="muted small sh-note">${icon.lock}<span>Noch ist kein Server eingerichtet. Darum verlässt gerade nichts dein iPhone.</span></p>` : ''}
      <div class="sh-hero-links">
        <a class="btn ghost sh-preview" href="#/friends/u/me">${icon.eye}<span>So sehen dich Freunde</span></a>
        <button type="button" class="btn ghost sh-help" id="sh-help" ${guideDone ? '' : 'hidden'}>So funktioniert's</button>
      </div>
    </section>
    ${guide}

    ${share.enabled ? `<h2 class="sub-title">Was Freunde sehen</h2>
    <p class="sh-lead">Das gilt für alle Freunde. Für einzelne stellst du es auf ihrer Seite anders ein.</p>
    <div class="sh-card">
      <p class="sh-card-k">${icon.camera}<span>Fotos</span></p>
      ${photoPicker(share.photos)}
    </div>
    <div class="sh-tiles">
      ${shTile('sh-names', icon.edit, 'Eigene Namen', share.names)}
      ${shTile('sh-care', icon.dropFilled, 'Pflege-Verlauf', share.care)}
      ${shTile('sh-status', icon.pulse, 'Pflege\u00adzustand', share.status)}
      ${shTile('sh-rooms', icon.window, 'Räume', share.rooms)}
      ${shTile('sh-archive', icon.archive, 'Archiv', share.archive)}
    </div>
    <p class="sh-lead small">Ohne eigene Namen sehen Freunde die Art und den lateinischen Namen.</p>

    <h2 class="sub-title">Pflanzen <span class="count">${sharedCount} von ${plants.length}</span></h2>
    <div class="sh-plantbar">
      <label class="sh-auto"><input type="checkbox" class="switch" id="sh-auto" ${share.autoShare ? 'checked' : ''}><span>Neue automatisch teilen</span></label>
      <span class="sh-allnone"><button type="button" class="chip-btn" data-all="1">Alle</button><button type="button" class="chip-btn" data-all="0">Keine</button></span>
    </div>
    ${plants.length ? `<ul class="sh-pgrid ${plants.length > 12 ? 'is-folded' : ''}">${plants.map((p, i) => {
    const on = Share.isShared(p, share);
    return `<li><label class="sh-p ${on ? 'is-on' : ''}">
        <input type="checkbox" data-plant-share="${esc(p.id)}" aria-label="${esc(p.name)} teilen" ${on ? 'checked' : ''}>
        <span class="sh-p-img">${thumbs[i] ? `<img src="${thumbs[i]}" alt=""${Focus.style(covers[i])}>` : icon.leaf}<span class="sh-p-check" aria-hidden="true">${icon.check}</span></span>
        <span class="sh-p-name">${esc(p.name)}</span>
      </label></li>`;
  }).join('')}</ul>
    ${plants.length > 12 ? `<button type="button" class="btn ghost block sh-more" id="sh-more">Alle ${plants.length} Pflanzen zeigen</button>` : ''}` : '<p class="muted small">Noch keine Pflanzen.</p>'}` : ''}

    ${friendRows.length ? `<h2 class="sub-title">Für einzelne Freunde</h2>
    <ul class="sh-friends">${friendRows.join('')}</ul>` : ''}

    <h2 class="sub-title">Über dich</h2>
    <div class="sh-card">
      <label class="field sh-bio"><span>Eine Zeile über dich</span><input id="sh-bio" maxlength="80" value="${esc(social.bio)}" placeholder="z. B. Monstera-Fan aus Duisburg" autocomplete="off"></label>
      <p class="muted small">Name, Profilbild und Stufe kommen aus deinem <a class="text-link" href="#/profile?edit=1">Profil</a>.</p>
    </div>

    <h2 class="sub-title">Bleibt immer privat</h2>
    <ul class="sh-chips">${Share.ALWAYS_PRIVATE.map((x) => `<li>${icon.lock}<span>${esc(x)}</span></li>`).join('')}</ul>

    <h2 class="sub-title" id="server">Server und Sicherung</h2>
    <div class="sh-card">
      <p class="sh-server">${icon.server}<span><b>${mode === 'server' ? `${esc(Social.getAdapter()?.label || 'Verbunden')}, verbunden` : Social.available() ? (Social.getStatus() === 'error' ? 'Gerade nicht erreichbar' : 'Firebase, noch nicht verbunden') : 'Noch keiner eingerichtet'}</b>
        <small>${mode === 'server' || Social.available()
    ? `Alles wird auf diesem iPhone verschlüsselt, bevor es hochgeht. Jeder Freund kann nur lesen, was für ihn bestimmt ist.${mode === 'server' ? '' : ' Verbunden wird erst, wenn du einlädst oder eine Einladung annimmst.'}`
    : 'Ohne Server bleibt alles auf diesem iPhone. Sobald einer eingerichtet ist, verbinden sich Freunde über Einladungen.'}</small></span></p>
      <p class="sh-server">${icon.download}<span><b>Neues iPhone</b><small>Deine Freundes-Kennung steckt in der Datensicherung. Spielst du sie ein, bist du wieder mit deinen Freunden verbunden. Ein Konto gibt es nicht.</small></span></p>
      ${mode === 'server' ? `<button type="button" class="btn danger block" id="sh-delete">${icon.trash}<span>Geteilte Daten löschen</span></button>` : ''}
    </div>`;

  return {
    html,
    title: 'Teilen',
    bind() {
      if (openServer) setTimeout(() => app.querySelector('#server')?.scrollIntoView({ block: 'start' }), 50);
      app.querySelector('#sh-guide-ok')?.addEventListener('click', () => {
        try { localStorage.setItem('pflanzen.shareGuide', '1'); } catch { /* egal */ }
        app.querySelector('#sh-guide').hidden = true;
        app.querySelector('#sh-help').hidden = false;
      });
      app.querySelector('#sh-help')?.addEventListener('click', () => {
        const g = app.querySelector('#sh-guide');
        g.hidden = false;
        app.querySelector('#sh-help').hidden = true;
        g.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
      const set = async (patch) => { const y = window.scrollY; await Share.saveSocial({ share: patch }); await render(); window.scrollTo(0, y); };
      if (params?.get('enable') === '1' && !share.enabled) setTimeout(() => openEnableSheet(plants.length), 150);
      app.querySelector('#sh-enabled').addEventListener('change', async (e) => {
        if (!e.target.checked) { await set({ enabled: false }); toast('Teilen ist aus'); return; }
        e.target.checked = false;
        openEnableSheet(plants.length);
      });
      app.querySelectorAll('[data-photos]').forEach((b) => b.addEventListener('click', () => set({ photos: b.dataset.photos })));
      [['sh-names', 'names'], ['sh-care', 'care'], ['sh-status', 'status'], ['sh-rooms', 'rooms'], ['sh-archive', 'archive'], ['sh-auto', 'autoShare']].forEach(([id, k]) => {
        app.querySelector(`#${id}`)?.addEventListener('change', (e) => set({ [k]: e.target.checked }));
      });
      const bio = app.querySelector('#sh-bio');
      bio?.addEventListener('change', async () => { await Share.saveSocial({ bio: bio.value.trim().slice(0, 80) }); toast('Gespeichert'); });
      // Pflanzen an Ort und Stelle umschalten, ohne die Seite neu zu zeichnen
      app.querySelectorAll('[data-plant-share]').forEach((c) => c.addEventListener('change', async () => {
        c.closest('.sh-p').classList.toggle('is-on', c.checked);
        await Share.setPlantShared(c.dataset.plantShare, c.checked);
        const n = app.querySelectorAll('[data-plant-share]:checked').length;
        const count = app.querySelector('.sub-title .count');
        if (count) count.textContent = `${n} von ${plants.length}`;
        const t = app.querySelector('.sh-hero-title');
        if (t) t.textContent = `Du teilst ${plural(n, 'Pflanze', 'Pflanzen')}`;
      }));
      app.querySelector('#sh-more')?.addEventListener('click', (e) => { app.querySelector('.sh-pgrid').classList.remove('is-folded'); e.currentTarget.remove(); });
      app.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', async () => {
        const on = b.dataset.all === '1';
        const all = await db.all('plants');
        await db.putMany('plants', all.map((p) => ({ ...p, shared: on })));
        const y = window.scrollY;
        await render();
        window.scrollTo(0, y);
      }));
      app.querySelector('#sh-delete')?.addEventListener('click', async () => {
        const ok = await confirmBox('Alles, was du geteilt hast, vom Server löschen? Dabei enden auch alle Freundschaften, für neue braucht es neue Einladungen. Deine Pflanzen auf diesem iPhone bleiben.', 'Löschen');
        if (!ok) return;
        await Social.deleteAll();
        await Share.saveSocial({ share: { enabled: false } });
        toast('Geteilte Daten gelöscht');
        await render();
        updateTabDot();
      });
    },
  };
}

function openEnableSheet(count) {
  sheet.innerHTML = `<div class="sheet-form">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Was möchtest du teilen?</h2>
    <p class="muted">Du kannst das jederzeit pro Pflanze ändern. Notizen, KI-Antworten, Haushalt und dein Ort bleiben immer privat.</p>
    <button type="button" class="btn primary block" data-enable="1">Alle ${esc(plural(count, 'Pflanze', 'Pflanzen'))} teilen</button>
    <button type="button" class="btn ghost block" data-enable="0">Erst mal keine, ich wähle selbst</button>
    <button type="button" class="link-btn" data-cancel>Abbrechen</button>
  </div>`;
  sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  sheet.querySelectorAll('[data-enable]').forEach((b) => b.addEventListener('click', async () => {
    await Share.enableSharing(b.dataset.enable === '1');
    sheet.close();
    toast('Teilen ist an');
    await render();
  }));
  sheet.showModal();
}

// ---------- Einladen

async function qrSvg(text) {
  const { qrcode } = await import('./vendor/qrcode.mjs');
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="QR-Code mit dem Einladungslink" shape-rendering="crispEdges"><rect width="${n + 8}" height="${n + 8}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// Ohne Namen wissen Freunde nicht, wer du bist: vor dem Verbinden einmal fragen.
// Liefert true, sobald ein Name da ist; false, wenn abgebrochen.
export async function ensureName({ force = false } = {}) {
  const cur = await Share.profileName();
  if (cur && !force) return true;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    sheet.innerHTML = `<form class="sheet-form name-form" novalidate>
      <div class="sheet-grip" aria-hidden="true"></div>
      <span class="name-mark" aria-hidden="true">${icon.user}</span>
      <h2 class="sheet-title" tabindex="-1">Wie heißt du?</h2>
      <p class="muted">Deine Freunde sehen diesen Namen, damit sie wissen, wer du bist. Ändern kannst du ihn jederzeit im Profil.</p>
      <label class="field"><span>Dein Name</span><input name="name" maxlength="30" autocomplete="given-name" autocapitalize="words" placeholder="z. B. Alex" value="${esc(cur)}"></label>
      <p class="form-error" role="alert"></p>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
        <button type="submit" class="btn primary">Weiter</button>
      </div>
    </form>`;
    const form = sheet.querySelector('form');
    form.querySelector('[data-cancel]').addEventListener('click', () => { finish(false); sheet.close(); });
    sheet.addEventListener('close', () => finish(false), { once: true });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = form.name.value.trim().slice(0, 30);
      if (!name) { form.querySelector('.form-error').textContent = 'Trag bitte einen Namen ein, zum Beispiel deinen Vornamen.'; form.name.focus(); return; }
      const p = await Progress.getProfile();
      await db.put('meta', { ...p, id: 'profile', name });
      finish(true);
    });
    if (!sheet.open) sheet.showModal();
    setTimeout(() => form.name.focus(), 80);
  });
}

export async function openInvite() {
  if (!(await ensureName())) return;
  sheet.innerHTML = `<div class="sheet-form inv-form">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Freunde einladen</h2>
    <div class="advice-loading" role="status"><span class="spinner" aria-hidden="true"></span><p>Einladung wird erstellt …</p></div>
  </div>`;
  if (!sheet.open) sheet.showModal();
  let inv;
  try {
    inv = await Social.createInvite();
  } catch (ex) {
    sheet.querySelector('.advice-loading').outerHTML = `<p class="form-error" role="alert">${esc(ex.message)}</p><button type="button" class="btn ghost block" data-cancel>Schließen</button>`;
    sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
    return;
  }
  const { share } = await Share.getSocial();
  const pretty = prettyCode(inv.code);
  const text = `Lass uns unsere Pflanzen in Cultor Flora teilen! Tipp auf den Link und dann auf „In Cultor Flora annehmen“. Falls nötig, der Code: ${pretty}`;
  sheet.innerHTML = `<div class="sheet-form inv-form">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Freunde einladen</h2>
    <p class="muted">Schick den Link per WhatsApp. Sitzt ihr zusammen, scannt dein Freund den QR-Code in Cultor Flora unter „Einladung annehmen“. Die Einladung gilt ${esc(inv.days || 7)} Tage und für mehrere Freunde.</p>
    ${share.enabled ? '' : `<p class="sh-note">${icon.lock}<span>Du teilst gerade nichts. Deine Freunde sehen erst etwas, wenn du es unter <a class="text-link" href="#/friends/share">Teilen</a> einschaltest.</span></p>`}
    <div class="qr-box">${await qrSvg(inv.url)}</div>
    <p class="inv-code">Code <b>${esc(pretty)}</b></p>
    <div class="btn-row">
      <button type="button" class="btn primary" id="inv-share">${icon.share}<span>Teilen</span></button>
      <button type="button" class="btn ghost" id="inv-copy">${icon.link}<span>Kopieren</span></button>
    </div>
    <button type="button" class="link-btn" data-cancel>Schließen</button>
  </div>`;
  sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  sheet.querySelector('#inv-share').addEventListener('click', async () => {
    if (navigator.share) {
      try { await navigator.share({ title: 'Cultor Flora', text, url: inv.url }); } catch { /* abgebrochen */ }
    } else {
      try { await navigator.clipboard.writeText(`${text} ${inv.url}`); toast('Einladung kopiert'); } catch { toast('Kopieren hat nicht geklappt'); }
    }
  });
  sheet.querySelector('#inv-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(`${text} ${inv.url}`); toast('Einladung kopiert'); } catch { toast('Kopieren hat nicht geklappt'); }
  });
}

// Einladung in den gemeinsamen Haushalt (ab 2.20.0): Link, QR-Code und Code wie bei Freunden
export async function openHouseholdInvite() {
  if (!(await ensureName())) return;
  sheet.innerHTML = `<div class="sheet-form inv-form">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>In den Haushalt einladen</h2>
    <div class="advice-loading" role="status"><span class="spinner" aria-hidden="true"></span><p>Einladung wird erstellt …</p></div>
  </div>`;
  if (!sheet.open) sheet.showModal();
  let inv;
  try {
    inv = await Together.invite();
  } catch (ex) {
    sheet.querySelector('.advice-loading').outerHTML = `<p class="form-error" role="alert">${esc(ex.message)}</p><button type="button" class="btn ghost block" data-cancel>Schließen</button>`;
    sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
    return;
  }
  const pretty = prettyCode(inv.code);
  const text = `Lass uns unsere Pflanzen zusammen in Cultor Flora pflegen! Tipp auf den Link und dann auf „Beitreten“. Falls nötig, der Code: ${pretty}`;
  sheet.innerHTML = `<div class="sheet-form inv-form">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>In den Haushalt einladen</h2>
    <p class="muted">Schick den Link an die Person, mit der du zusammenwohnst, oder lass sie den QR-Code in Cultor Flora unter „Einladung annehmen“ scannen. Danach seht ihr beide alle Pflanzen. Die Einladung gilt ${esc(inv.days || 7)} Tage.</p>
    <div class="qr-box">${await qrSvg(inv.url)}</div>
    <p class="inv-code">Code <b>${esc(pretty)}</b></p>
    <div class="btn-row">
      <button type="button" class="btn primary" id="inv-share">${icon.share}<span>Teilen</span></button>
      <button type="button" class="btn ghost" id="inv-copy">${icon.link}<span>Kopieren</span></button>
    </div>
    <button type="button" class="link-btn" data-cancel>Schließen</button>
  </div>`;
  sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${text} ${inv.url}`); toast('Einladung kopiert'); } catch { toast('Kopieren hat nicht geklappt'); }
  };
  sheet.querySelector('#inv-share').addEventListener('click', async () => {
    if (navigator.share) {
      try { await navigator.share({ title: 'Cultor Flora', text, url: inv.url }); } catch { /* abgebrochen */ }
    } else copy();
  });
  sheet.querySelector('#inv-copy').addEventListener('click', copy);
}

// Neue Verbindung: Sie steckt erst nach der nächsten Sicherung in der Sicherungsdatei.
// Beim ersten Freund einmal deutlich fragen, danach erinnert der Hinweis auf der Startseite.
function friendsChanged() {
  try { localStorage.setItem('pflanzen.friendsChangedAt', String(Date.now())); } catch { return; }
  let asked = true;
  try { asked = !!localStorage.getItem('pflanzen.friendsBackupAsked'); } catch { /* dann nicht fragen */ }
  if (asked) return;
  setTimeout(async () => {
    if (document.querySelector('dialog[open]')) return; // später, beim nächsten Freund
    try { localStorage.setItem('pflanzen.friendsBackupAsked', '1'); } catch { /* egal */ }
    const ok = await confirmBox('Mach jetzt eine Datensicherung. Darin stecken deine Schlüssel und deine Freundesliste. Ohne Sicherung sind die Verbindungen weg, wenn du ein neues iPhone bekommst.', 'Jetzt sichern', 'primary', 'Später');
    if (ok) go('/settings?open=backup');
  }, 1500);
}

// ---------- Teilen pro Freund: „Was Lena von dir sieht“

function tierSection(f, social) {
  const name = nameOf(f);
  const pf = social.perFriend[f.id] || { tier: 'default' };
  const tier = pf.tier || 'default';
  const eff = Share.effectiveShare(social.share, pf);
  const baseText = social.share.enabled ? 'Was du unter „Teilen“ für alle eingestellt hast' : 'Teilen ist gerade aus: nur Name und Profilbild';
  const custom = tier !== 'custom' ? '' : `<div class="fr-custom">
      <div class="sh-card"><p class="sh-card-k">${icon.camera}<span>Fotos</span></p>${photoPicker(eff.photos, 'data-tier-photos', `Fotos für ${name}`)}</div>
      <div class="sh-tiles">
        ${shTile('tier-names', icon.edit, 'Eigene Namen', eff.names, 'data-tier-key="names"')}
        ${shTile('tier-care', icon.dropFilled, 'Pflege-Verlauf', eff.care, 'data-tier-key="care"')}
        ${shTile('tier-status', icon.pulse, 'Pflege\u00adzustand', eff.status, 'data-tier-key="status"')}
        ${shTile('tier-rooms', icon.window, 'Räume', eff.rooms, 'data-tier-key="rooms"')}
        ${shTile('tier-archive', icon.archive, 'Archiv', eff.archive, 'data-tier-key="archive"')}
      </div>
      <p class="sh-lead small">Welche Pflanzen sichtbar sind, stellst du unter <a class="text-link" href="#/friends/share">Teilen</a> ein.</p>
    </div>`;
  return `<div class="set-group fr-tiers" role="radiogroup" aria-label="Was ${esc(name)} von dir sieht">
      ${Share.TIERS.map(([k, l, d]) => `<label class="fr-tier"><input type="radio" name="fr-tier" value="${k}" ${tier === k ? 'checked' : ''}><span><b>${esc(l)}</b><small>${esc(k === 'default' ? baseText : d)}</small></span></label>`).join('')}
    </div>
    ${custom}
    <a class="btn ghost block fr-asme" href="#/friends/as/${esc(f.id)}" data-close>${icon.eye}<span>So sieht ${esc(name)} dich</span></a>`;
}

// Kurz, was ein Freund von dir sieht, für die Zeile im Profil
function tierShort(f, social) {
  const tier = social.perFriend[f.id]?.tier || 'default';
  if (tier === 'default') return social.share.enabled ? `Wie für alle: ${sharedSummary(social.share)}` : 'Nur Name und Profilbild';
  if (tier === 'none') return 'Nur Name und Profilbild';
  return Share.TIERS.find(([k]) => k === tier)?.[1] || 'Eigene Auswahl';
}

function tierRow(f, social) {
  return `<button type="button" class="fr-tier-row" id="fr-tier-open">
      <span class="fr-tier-ic">${icon.eye}</span>
      <span class="fr-tier-t"><b>${esc(nameOf(f))} sieht von dir</b><small>${esc(tierShort(f, social))}</small></span>
      ${icon.chevron}
    </button>`;
}

async function openTierSheet(f) {
  const draw = async () => {
    const social = await Share.getSocial();
    sheet.innerHTML = `<div class="sheet-form fr-tier-sheet">
      <div class="sheet-grip" aria-hidden="true"></div>
      <h2 class="sheet-title" tabindex="-1" autofocus>Was ${esc(nameOf(f))} von dir sieht</h2>
      ${tierSection(f, social)}
      <button type="button" class="btn primary block" data-done>Fertig</button>
    </div>`;
    sheet.querySelector('[data-done]').addEventListener('click', () => sheet.close());
    sheet.querySelectorAll('[data-close]').forEach((a) => a.addEventListener('click', () => sheet.close()));
    bindTiers(sheet, f.id, social, draw);
  };
  await draw();
  if (!sheet.open) sheet.showModal();
  sheet.addEventListener('close', () => render(), { once: true });
}

function bindTiers(root, fid, social, redraw) {
  const save = async (pf) => {
    await Share.setFriendShare(fid, pf);
    await redraw();
  };
  const cur = () => social.perFriend[fid] || { tier: 'default' };
  // Eigene Auswahl beginnt mit dem, was der Freund gerade sieht
  const startCustom = () => {
    const eff = Share.effectiveShare(social.share, cur());
    return Object.fromEntries(Share.CUSTOM_KEYS.map((k) => [k, eff[k]]));
  };
  root.querySelectorAll('input[name="fr-tier"]').forEach((r) => r.addEventListener('change', () => {
    const tier = r.value;
    save(tier === 'custom' ? { tier, custom: cur().custom || startCustom() } : { tier });
  }));
  root.querySelectorAll('[data-tier-key]').forEach((x) => x.addEventListener('change', () => {
    save({ tier: 'custom', custom: { ...(cur().custom || startCustom()), [x.dataset.tierKey]: x.checked } });
  }));
  root.querySelectorAll('[data-tier-photos]').forEach((b) => b.addEventListener('click', () => {
    save({ tier: 'custom', custom: { ...(cur().custom || startCustom()), photos: b.dataset.tierPhotos } });
  }));
}

// ---------- Einladung annehmen

const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
// webapp:// gibt es erst mit Safari 26; ältere zeigen sonst eine Fehlermeldung
const canOpenWebApp = () => isIOS() && Number((navigator.userAgent.match(/Version\/(\d+)/) || [])[1] || 0) >= 26;

// Schritt 2: zeigen, von wem die Einladung ist, dann annehmen
async function confirmInvite(code) {
  sheet.innerHTML = `<div class="sheet-form acc-form">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Einladung annehmen</h2>
    <div class="advice-loading" role="status"><span class="spinner" aria-hidden="true"></span><p>Einladung wird geprüft …</p></div>
  </div>`;
  if (!sheet.open) sheet.showModal();
  let info;
  try {
    info = await Social.peekInvite(code);
  } catch (ex) {
    sheet.querySelector('.advice-loading').outerHTML = `<p class="form-error" role="alert">${esc(ex.message)}</p>
      <div class="sheet-actions"><button type="button" class="btn ghost" data-cancel>Schließen</button><button type="button" class="btn primary" data-again>Anderen Code</button></div>`;
    sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
    sheet.querySelector('[data-again]').addEventListener('click', () => openAccept('', { skipClipboard: true }));
    return;
  }
  const who = info.name || 'Jemand';
  if (info.kind === 'household') { confirmHousehold(code, info, who); return; }
  const body = info.own
    ? '<p class="form-error" role="alert">Das ist deine eigene Einladung. Schick sie an einen Freund.</p>'
    : info.already
      ? `<p class="acc-who">Mit ${esc(who)} bist du schon verbunden.</p>`
      : `<p class="acc-who"><b>${esc(who)}</b> möchte mit dir Pflanzen teilen.</p>
         <p class="muted small">Ihr seht dann gegenseitig, was jeder unter „Teilen“ freigibt. Du kannst die Verbindung jederzeit wieder trennen.</p>`;
  sheet.querySelector('.advice-loading').outerHTML = `${body}
    <p class="form-error" role="alert" id="acc-err"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>${info.own || info.already ? 'Schließen' : 'Abbrechen'}</button>
      ${info.own ? '' : info.already ? `<a class="btn primary" href="#/friends/u/${esc(info.friendId)}" data-close>Ansehen</a>` : '<button type="button" class="btn primary" id="acc-yes">Annehmen</button>'}
    </div>`;
  sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  sheet.querySelector('[data-close]')?.addEventListener('click', () => sheet.close());
  sheet.querySelector('#acc-yes')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    if (!(await Share.profileName()) && !(await ensureName())) return;
    try {
      const r = await Social.acceptInvite(code);
      sheet.close();
      friendsChanged();
      toast(`Einladung von ${r.name || who} angenommen`);
      go(`/friends/u/${r.friendId}`);
    } catch (ex) {
      const err = sheet.querySelector('#acc-err');
      if (err) err.textContent = ex.message; else toast(ex.message);
      btn.disabled = false;
    }
  });
}

// Einladung in einen gemeinsamen Haushalt annehmen
function confirmHousehold(code, info, who) {
  const blocked = info.own ? 'Das ist deine eigene Einladung. Schick sie an die Person, mit der du zusammenwohnst.'
    : Together.inHousehold() ? 'Du bist schon in einem gemeinsamen Haushalt. Verlass ihn zuerst unter Einstellungen → Gemeinsamer Haushalt.' : '';
  const body = blocked ? `<p class="form-error" role="alert">${esc(blocked)}</p>`
    : `<p class="acc-who"><b>${esc(who)}</b> lädt dich in einen gemeinsamen Haushalt ein.</p>
       <p class="muted small">Ihr seht dann beide dieselben Pflanzen und könnt beide gießen und eintragen, auch Fotos, Aussaaten und Listen. Deine eigenen Pflanzen kommen dazu, nichts geht verloren. Profil, Punkte, Freunde und Einstellungen bleiben bei dir.</p>`;
  sheet.querySelector('.advice-loading').outerHTML = `${body}
    <p class="form-error" role="alert" id="acc-err"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>${blocked ? 'Schließen' : 'Abbrechen'}</button>
      ${blocked ? '' : '<button type="button" class="btn primary" id="acc-yes">Beitreten</button>'}
    </div>`;
  sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  sheet.querySelector('#acc-yes')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    if (!(await Share.profileName()) && !(await ensureName())) { btn.disabled = false; return; }
    try {
      const r = await Together.join(code);
      sheet.close();
      toast(`Du bist jetzt im Haushalt mit ${r.name || who}. Die Pflanzen kommen gleich.`);
      go('/');
    } catch (ex) {
      const err = sheet.querySelector('#acc-err');
      if (err) err.textContent = ex.message; else toast(ex.message);
      btn.disabled = false;
    }
  });
}

// Schritt 1: Code aus der Zwischenablage, eingetippt oder per QR-Code
export function openAccept(prefill = '', { skipClipboard = false } = {}) {
  const pre = cleanCode(prefill);
  if (pre) { confirmInvite(pre); return; }
  // Gleich beim Antippen die Zwischenablage anbieten (iOS fragt „Einsetzen?“); muss im selben Tipp passieren
  const clip = !skipClipboard && navigator.clipboard?.readText ? navigator.clipboard.readText().catch(() => '') : Promise.resolve('');
  sheet.innerHTML = `<form class="sheet-form acc-form" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Einladung annehmen</h2>
    <button type="button" class="btn primary block" id="acc-scan">${icon.camera}<span>QR-Code scannen</span></button>
    <p class="acc-or muted small">oder den Code aus der Einladung eingeben</p>
    <label class="field"><span>Code oder Link</span><input name="code" placeholder="z. B. ABCD EFGH" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
    ${navigator.clipboard?.readText ? `<button type="button" class="btn ghost block" id="acc-paste">${icon.link}<span>Einladung einfügen</span></button>` : ''}
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
      <button type="submit" class="btn primary">Weiter</button>
    </div>
  </form>`;
  const form = sheet.querySelector('form');
  const err = form.querySelector('.form-error');
  form.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  form.querySelector('#acc-scan').addEventListener('click', () => openScanner());
  form.querySelector('#acc-paste')?.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      const code = cleanCode(text);
      if (code) confirmInvite(code); else { form.code.value = text.slice(0, 200); err.textContent = 'In der Zwischenablage ist keine Einladung.'; }
    } catch { err.textContent = 'Einfügen hat nicht geklappt. Halt den Finger ins Feld und wähle „Einsetzen“.'; }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = cleanCode(form.code.value);
    if (!code) { err.textContent = 'Das sieht nicht nach einem Einladungscode aus. Er hat 8 Zeichen, zum Beispiel ABCD EFGH.'; return; }
    confirmInvite(code);
  });
  if (!sheet.open) sheet.showModal();
  // Liegt schon eine Einladung in der Zwischenablage, gleich weiter
  clip.then((text) => {
    const code = cleanCode(text);
    if (code && sheet.open && sheet.contains(form) && !form.code.value) confirmInvite(code);
  });
}

// ---------- QR-Code scannen (Kamera, sonst ein Foto vom Code)

let stopScan = null;
async function decodeFrom(source, w, h) {
  const { default: jsQR } = await import('./vendor/jsqr.mjs');
  const scale = Math.min(1, 720 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, cw, ch);
  const img = ctx.getImageData(0, 0, cw, ch);
  const res = jsQR(img.data, cw, ch, { inversionAttempts: 'attemptBoth' });
  return res?.data || '';
}

export async function openScanner() {
  if (stopScan) stopScan();
  sheet.innerHTML = `<div class="sheet-form qrscan-form">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>QR-Code scannen</h2>
    <div class="qrscan-box"><video playsinline muted autoplay aria-label="Kamerabild"></video><span class="qrscan-aim" aria-hidden="true"></span></div>
    <p class="qrscan-status muted small" role="status">Kamera wird gestartet …</p>
    <label class="btn ghost block qrscan-photo">${icon.image}<span>Foto vom QR-Code wählen</span><input type="file" accept="image/*" hidden></label>
    <button type="button" class="link-btn" data-cancel>Abbrechen</button>
  </div>`;
  if (!sheet.open) sheet.showModal();
  const video = sheet.querySelector('video');
  const status = sheet.querySelector('.qrscan-status');
  let stream = null;
  let timer = null;
  let done = false;
  const stop = () => {
    done = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    stopScan = null;
  };
  stopScan = stop;
  sheet.addEventListener('close', stop, { once: true });
  const found = (text) => {
    const code = cleanCode(text);
    if (!code) { status.textContent = 'Das ist kein Code von Cultor Flora. Halt die Kamera auf den QR-Code aus der Einladung.'; return false; }
    stop();
    confirmInvite(code);
    return true;
  };
  sheet.querySelector('[data-cancel]').addEventListener('click', () => { stop(); sheet.close(); });
  sheet.querySelector('.qrscan-photo input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    status.textContent = 'Foto wird gelesen …';
    try {
      const bmp = await createImageBitmap(file);
      const text = await decodeFrom(bmp, bmp.width, bmp.height);
      bmp.close?.();
      if (!text) { status.textContent = 'Auf dem Foto ist kein QR-Code zu erkennen.'; return; }
      found(text);
    } catch { status.textContent = 'Das Foto ließ sich nicht lesen.'; }
  });
  if (!navigator.mediaDevices?.getUserMedia) { status.textContent = 'Die Kamera ist hier nicht verfügbar. Wähle ein Foto vom QR-Code.'; return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  } catch {
    status.textContent = 'Ohne Kamera-Zugriff geht es nicht. Erlaube ihn in den Einstellungen oder wähle ein Foto vom QR-Code.';
    return;
  }
  if (done) { stream.getTracks().forEach((t) => t.stop()); return; }
  video.srcObject = stream;
  try { await video.play(); } catch { /* startet von selbst */ }
  status.textContent = 'Halt die Kamera auf den QR-Code.';
  const tick = async () => {
    if (done) return;
    if (video.readyState >= 2 && video.videoWidth) {
      try {
        const text = await decodeFrom(video, video.videoWidth, video.videoHeight);
        if (text && found(text)) return;
      } catch { /* nächstes Bild */ }
    }
    timer = setTimeout(tick, 250);
  };
  tick();
}

// ---------- Einladungslink geöffnet
// Auf dem iPhone landet ein Link aus WhatsApp in Safari, nicht in der App vom Home-Bildschirm.
// Der Knopf kopiert die Einladung und öffnet Cultor Flora (webapp://, ab iOS 26). Dort genügt „Einladung annehmen“.

export async function viewJoin(urls, params) {
  const code = cleanCode(params?.get('c') || '');
  const name = String(params?.get('n') || '').trim().slice(0, 40);
  const head = topBar({ backTo: '/friends', backLabel: 'Freunde', title: 'Einladung' });
  if (!code) {
    return { html: head + '<div class="empty"><p>Dieser Einladungslink ist unvollständig. Bitte um einen neuen.</p><a class="btn primary" href="#/friends">Zu den Freunden</a></div>', title: 'Einladung' };
  }
  if (!Social.available()) {
    return { html: head + `<div class="empty"><span class="empty-mark">${icon.userPlus}</span><p>Du hast eine Einladung bekommen. Damit ihr euch verbinden könnt, braucht diese Version der App noch ihren Server. Lade die App neu, wenn ein Hinweis auf eine neue Version erscheint.</p><a class="btn primary" href="#/friends">Zu den Freunden</a></div>`, title: 'Einladung' };
  }
  const inApp = standalone();
  const ios = isIOS();
  const title = params?.get('k') === 'h' ? `${esc(name || 'Jemand')} lädt dich in einen gemeinsamen Haushalt ein` : `${esc(name || 'Jemand')} möchte mit dir Pflanzen teilen`;
  const html = head + `<section class="join">
    <span class="empty-mark">${icon.userPlus}</span>
    <h1 class="join-title">${title}</h1>
    ${inApp ? `<button type="button" class="btn primary block" id="join-go">Einladung ansehen</button>`
    : ios ? `
      <button type="button" class="btn primary block" id="join-open">${icon.share}<span>In Cultor Flora annehmen</span></button>
      <p class="join-hint" id="join-hint" hidden>${icon.check}<span>Einladung kopiert</span></p>
      <p class="muted small">${canOpenWebApp() ? 'Cultor Flora öffnet sich. Zeigt es die Einladung nicht gleich, tippe dort unter „Freunde“ auf „Einladung annehmen“ und dann auf „Einsetzen“.' : 'Die Einladung wird kopiert. Öffne danach Cultor Flora vom Home-Bildschirm, tippe unter „Freunde“ auf „Einladung annehmen“ und dann auf „Einsetzen“.'}</p>
      <p class="join-code">Code <b>${esc(prettyCode(code))}</b></p>
      <div class="join-new">
        <p class="muted small">Noch nicht auf dem Home-Bildschirm? Tippe unten in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Oder nimm die Einladung gleich hier an.</p>
        <button type="button" class="btn ghost block" id="join-go">Hier im Browser annehmen</button>
      </div>`
      : `
      <button type="button" class="btn primary block" id="join-go">Einladung annehmen</button>
      <p class="join-code">Code <b>${esc(prettyCode(code))}</b></p>`}
  </section>`;
  return {
    html,
    title: 'Einladung',
    bind() {
      app.querySelector('#join-go').addEventListener('click', () => confirmInvite(code));
      app.querySelector('#join-open')?.addEventListener('click', async () => {
        const link = Social.inviteLink(code, name);
        try { await navigator.clipboard.writeText(link); } catch { /* dann eben abtippen */ }
        app.querySelector('#join-hint').hidden = false;
        // Öffnet die installierte Web-App (iOS 26). Ob der Pfad mitkommt, entscheidet iOS.
        if (!canOpenWebApp()) return;
        const target = `webapp://${location.host}${location.pathname}${location.hash}`;
        setTimeout(() => { location.href = target; }, 60);
      });
      // In der App geöffnet (Android, oder iOS hat den Pfad mitgegeben): gleich zeigen, von wem
      if (inApp) setTimeout(() => confirmInvite(code), 150);
    },
  };
}

// ---------- Startseite

let lastHome = '';
export async function homeCard(urls) {
  lastHome = await homeCardHtml(urls);
  return lastHome;
}

async function homeCardHtml(urls) {
  if (Social.getMode() === 'off') return '';
  const { items, own } = await Social.feed();
  const recent = items.filter((x) => Social.isNews(x) && x.ts <= Date.now() && Date.now() - x.ts < 7 * DAY).slice(0, 3);
  if (!recent.length) return '';
  const lis = [];
  for (const it of recent) lis.push(await itemHtml(it, urls, { own, compact: true }));
  const live = Date.now() - recent[0].ts < 15 * 60000;
  return `<section class="fr-home" id="fr-home">
    <h2 class="fr-home-title"><a href="#/friends">${icon.friends}<span>Freunde</span></a>${live ? '<span class="fr-live" aria-label="Gerade aktiv"></span>' : ''}</h2>
    <ul class="fr-feed is-compact">${lis.join('')}</ul>
    <a class="text-link fr-home-more" href="#/friends">Zu den Freunden</a>
  </section>`;
}

export function bindHome(root) {
  bindReactions(root.querySelector('#fr-home') || document.createElement('div'));
}

// ---------- Live: neu zeichnen, Punkt am Reiter, Zeiten weiterzählen

export async function updateTabDot() {
  const dot = document.querySelector('#tabbar [data-tab="friends"] .tab-dot');
  if (!dot) return;
  const onFeed = (location.hash.slice(1) || '/').split('?')[0] === '/friends';
  if (onFeed) Social.markSeen();
  const n = onFeed ? 0 : await Social.unseenCount();
  dot.hidden = n === 0;
  dot.textContent = n > 9 ? '9+' : String(n || '');
  const link = dot.closest('a');
  link.setAttribute('aria-label', n ? `Freunde, ${n} Neuigkeiten` : 'Freunde');
}

const busy = () => sheet.open || document.getElementById('confirm')?.open || document.getElementById('viewer')?.open
  || scrollLocked() || !!document.querySelector('.fr-pick:not([hidden])') || document.activeElement?.matches?.('input, textarea, select');

let pendingLive = false;
async function onLive(info) {
  if (info?.joined) { toast(`${info.joined} ist jetzt mit dir verbunden`); friendsChanged(); }
  const path = (location.hash.slice(1) || '/').split('?')[0];
  if (path.startsWith('/friends') && path !== '/friends/share' && path !== '/friends/join') {
    if (busy()) { pendingLive = true; return; }
    if (path === '/friends' && window.scrollY > 140) {
      const pill = document.getElementById('fr-newpill');
      if (pill) { pill.hidden = false; updateTabDot(); return; }
    }
    pendingLive = false;
    const sig = await contentSig();
    if (sig === renderedSig) { await patchReactions(); return; }
    renderedSig = sig;
    await render();
  } else if (path === '/') {
    const slot = document.getElementById('fr-home');
    if (slot && !busy()) {
      const urls = [];
      const prev = lastHome;
      const html = await homeCard(urls);
      if (html === prev) return; // nichts Neues: nicht neu zeichnen, sonst flackern die Bilder
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      const fresh = tmp.firstElementChild;
      if (fresh) { slot.replaceWith(fresh); bindHome(document); }
    }
  }
  updateTabDot();
}

export function installLive() {
  trackNav();
  Social.onUpdate((info) => { onLive(info).catch((ex) => console.error(ex)); });
  // Nachgeladene Fotos an Ort und Stelle einsetzen, ohne die Seite neu zu zeichnen
  Social.onPhoto((owner, ref, url) => {
    const safeUrl = safeImgSrc(url);
    if (!safeUrl) return;
    const key = `${owner}|${ref}`;
    document.querySelectorAll('[data-frp]').forEach((el) => {
      if (el.dataset.frp !== key) return;
      const img = document.createElement('img');
      img.className = 'fr-in';
      img.src = safeUrl;
      img.alt = '';
      const posMatch = /^object-position:(\d{1,3}%\s+\d{1,3}%)$/.exec(el.dataset.pos || '');
      if (posMatch) img.style.objectPosition = posMatch[1];
      el.replaceWith(img);
    });
    document.querySelectorAll('[data-frp-av]').forEach((el) => {
      if (el.dataset.frpAv !== key) return;
      el.classList.remove('is-empty');
      el.removeAttribute('data-frp-av');
      const img = document.createElement('img');
      img.src = safeUrl;
      img.alt = '';
      el.replaceChildren(img);
    });
  });
  // Liegengebliebene Aktualisierung nachholen, sobald nichts mehr offen ist
  document.addEventListener('close', () => { if (pendingLive) setTimeout(() => onLive(), 300); }, true);
  setInterval(() => {
    const now = Date.now();
    document.querySelectorAll('time.fr-when[data-ts]').forEach((t) => {
      const ts = Number(t.dataset.ts);
      t.textContent = t.dataset.fmt === 'clock' ? clock(ts, now) : ago(ts, now);
    });
  }, 30000);
}
