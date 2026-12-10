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
import * as Share from './share.js';
import * as Household from './household.js';
import { EMOJIS } from './demo-friends.js';
import { scrollLocked } from './keyboard.js';

const DAY = 86400000;
let frTab = 'feed';
let frLimit = 30;

// ---------- Zeit

const fmtTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const fmtDayLong = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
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
function dayLabel(ts, now = Date.now()) {
  if (dayKey(ts) === dayKey(now)) return 'Heute';
  if (dayKey(ts) === dayKey(now - DAY)) return 'Gestern';
  return fmtDayLong.format(ts);
}
const whenTag = (ts, kind = 'ago') => `<time class="fr-when" data-ts="${ts}" data-fmt="${kind}" datetime="${new Date(ts).toISOString()}">${esc(kind === 'clock' ? clock(ts) : ago(ts))}</time>`;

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

async function photoSrc(owner, ref, urls, kind = 'thumb') {
  if (!ref || ref.startsWith('fig:')) return null;
  if (owner === 'me') return photoUrl(ref, kind, urls);
  return Social.getAdapter()?.photoUrl?.(owner, ref, kind) || null;
}

function figHtml(level, kind, seed, tone = 0, label = '') {
  return `<span class="fr-fig tone-${tone}">${G.plantFigure({ level, kind, seed, label })}</span>`;
}

// Foto oder, wo keins da ist, die Pflanzenfigur
async function pic(owner, ref, urls, plant = null, kind = 'thumb') {
  if (ref && ref.startsWith('fig:')) {
    const [, lv, k, seed, tone] = ref.split(':');
    return figHtml(Number(lv) || 1, k || 'oval', seed || 'x', Number(tone) || 0);
  }
  const src = await photoSrc(owner, ref, urls, kind);
  if (src) return `<img src="${src}" alt="" loading="lazy">`;
  return figHtml(plant?.level || 1, plant?.kind || 'oval', plant?.id || 'x', 0);
}

async function avatar(owner, profile, urls, size = '') {
  const src = profile?.avatar ? await photoSrc(owner, profile.avatar, urls) : null;
  const name = (profile?.name || '').trim();
  const inner = src
    ? `<span class="avatar"><img src="${src}" alt=""></span>`
    : `<span class="avatar is-empty tone-${profile?.tone || 0}">${name ? esc(name.slice(0, 1).toUpperCase()) : icon.leaf}</span>`;
  return G.framed(inner, profile?.frame || 'schlicht', size);
}

const nameOf = (f) => (f?.profile?.name || '').trim() || 'Ohne Namen';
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
  const link = (p) => `<a class="fr-what" href="#/friends/u/${esc(owner)}/${esc(p.id)}">${esc(p.name)}</a>`;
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
  const n = p?.name || 'Pflanze';
  return {
    water: `${n} gegossen`, fertilize: `${n} gedüngt`, repot: `${n} umgetopft`, photo: `Foto von ${n}`, plant: `Neue Pflanze ${n}`,
    level: `Stufe ${a.level}`, cutting: `Ableger ${n}`, germ: `${a.name || 'Aussaat'} gekeimt`,
  }[a.type] || 'deinen Eintrag';
}

function reactRow(it, owner) {
  const entries = Object.entries(it.counts || {}).filter(([, n]) => n > 0);
  if (owner === 'me') {
    return entries.length ? `<div class="fr-react is-own">${entries.map(([e, n]) => `<span class="fr-rx">${e}<span>${n}</span></span>`).join('')}</div>` : '';
  }
  return `<div class="fr-react" data-owner="${esc(owner)}" data-item="${esc(it.id)}" data-mine="${esc(it.mine || '')}">
    ${entries.map(([e, n]) => `<button type="button" class="fr-rx" data-rx="${e}" aria-pressed="${it.mine === e}" aria-label="${e}, ${n}${it.mine === e ? ', deine Reaktion' : ''}">${e}<span>${n}</span></button>`).join('')}
    <button type="button" class="fr-rx-add" data-rx-open aria-expanded="false" aria-label="Reagieren">${icon.heart}</button>
    <span class="fr-pick" hidden>${EMOJIS.map((e) => `<button type="button" data-rx="${e}" aria-label="Mit ${e} reagieren">${e}</button>`).join('')}</span>
  </div>`;
}

async function itemHtml(it, urls, { own, seen = Infinity, fmt = 'ago', showAvatar = true, compact = false } = {}) {
  if (it.kind === 'reaction') {
    const owner = it.owner;
    const p = (own?.plants || []).find((x) => x.id === it.target.plantId);
    return `<li class="fr-item is-reaction ${it.ts > seen ? 'is-new' : ''}">
      ${showAvatar ? `<a class="fr-av" href="#/friends/u/${esc(owner)}" aria-hidden="true" tabindex="-1">${await avatar(owner, it.friend.profile, urls)}</a>` : ''}
      <div class="fr-body">
        <p class="fr-text"><a class="fr-who" href="#/friends/u/${esc(owner)}">${esc(nameOf(it.friend))}</a> hat mit <span class="fr-emoji">${it.emoji}</span> auf ${p ? `<a class="fr-what" href="#/friends/u/me/${esc(p.id)}">„${esc(shortTitle(it.target, own))}“</a>` : `„${esc(shortTitle(it.target, own))}“`} reagiert</p>
        ${whenTag(it.ts, fmt)}
      </div>
    </li>`;
  }
  const owner = ownerKey(it.friend, own);
  const plants = plantNames(it.friend, it.plantIds || []);
  const single = plants.length === 1 ? plants[0] : null;
  let media = '';
  if ((it.type === 'photo' || it.type === 'plant') && single && !compact) {
    media = `<a class="fr-media" href="#/friends/u/${esc(owner)}/${esc(single.id)}" aria-label="${esc(single.name)} ansehen">${await pic(owner, it.photo || single.cover, urls, single)}</a>`;
  }
  const thumb = !media && single ? `<a class="fr-thumb" href="#/friends/u/${esc(owner)}/${esc(single.id)}" aria-hidden="true" tabindex="-1">${await pic(owner, (compact && it.photo) || single.cover, urls, single)}</a>`
    : !media && it.type === 'level' ? `<span class="fr-thumb is-icon">${icon.spark}</span>`
      : !media && it.type === 'germ' ? `<span class="fr-thumb is-icon">${icon.sprout}</span>` : '';
  const sub = plants.length > 1 ? `<p class="fr-sub">${plants.map((p) => `<a href="#/friends/u/${esc(owner)}/${esc(p.id)}">${esc(p.name)}</a>`).join(', ')}</p>` : '';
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

async function feedList(items, urls, opts = {}) {
  const now = Date.now();
  const groups = [];
  for (const it of items) {
    const k = dayKey(it.ts);
    if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, ts: it.ts, items: [] });
    groups[groups.length - 1].items.push(it);
  }
  const parts = [];
  for (const g of groups) {
    const lis = [];
    for (const it of g.items) lis.push(await itemHtml(it, urls, { ...opts, fmt: 'clock' }));
    parts.push(`<h3 class="fr-day">${esc(dayLabel(g.ts, now))}</h3><ul class="fr-feed">${lis.join('')}</ul>`);
  }
  return parts.join('');
}

// Klicks auf Reaktionen, überall wo Einträge stehen
function bindReactions(root) {
  root.querySelectorAll('[data-rx-open]').forEach((b) => b.addEventListener('click', () => {
    const pick = b.parentElement.querySelector('.fr-pick');
    const open = pick.hidden;
    root.querySelectorAll('.fr-pick').forEach((x) => { x.hidden = true; });
    root.querySelectorAll('[data-rx-open]').forEach((x) => x.setAttribute('aria-expanded', 'false'));
    pick.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
  }));
  root.querySelectorAll('.fr-react [data-rx]').forEach((b) => b.addEventListener('click', async () => {
    const row = b.closest('.fr-react');
    const e = b.dataset.rx;
    const next = row.dataset.mine === e ? null : e;
    row.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    await Social.react(row.dataset.owner, row.dataset.item, next);
    await render();
  }));
}

// ---------- Reiter „Freunde“

function introHtml() {
  const figs = [['heart', 3, 'a'], ['long', 5, 'b'], ['round', 2, 'c']].map(([k, lv, s], i) => `<span class="fr-intro-fig tone-${i + 1}">${G.plantFigure({ level: lv, kind: k, seed: s })}</span>`).join('');
  return `<section class="fr-intro">
    <div class="fr-intro-art" aria-hidden="true">${figs}</div>
    <h2 class="fr-intro-title">Schau, was bei deinen Freunden wächst</h2>
    <ul class="fr-points">
      <li>${icon.eye}<span>Live dabei: neue Pflanzen, Fotos und Gießen erscheinen sofort.</span></li>
      <li>${icon.lock}<span>Du bestimmst, was du teilst. Am Anfang ist alles privat.</span></li>
      <li>${icon.user}<span>Kein Konto, kein Passwort.</span></li>
    </ul>
    <p class="muted small">Damit echte Freunde sich verbinden können, braucht die App einen Server. Der ist noch nicht eingerichtet. Bis dahin probierst du alles mit ausgedachten Beispiel-Freunden aus.</p>
    <button type="button" class="btn primary block" id="fr-demo-on">${icon.friends}<span>Vorschau mit Beispiel-Freunden</span></button>
    <a class="btn ghost block" href="#/friends/share">${icon.lock}<span>Teilen einrichten</span></a>
  </section>`;
}

function demoNote() {
  if (Social.getMode() !== 'demo') return '';
  return `<p class="fr-demo-note">${icon.spark}<span>Vorschau: Diese Freunde sind ausgedacht. Echte Freunde verbindest du, sobald ein Server eingerichtet ist.</span><a class="text-link" href="#/friends/share?open=server">Mehr</a></p>`;
}

function lastLine(f) {
  const a = (f.activity || []).find((x) => x.ts <= Date.now());
  return a ? `${shortTitle(a, f)}, ${ago(a.ts)}` : '';
}

async function friendRow(f, urls) {
  const live = (f.activity || [])[0] && Date.now() - f.activity[0].ts < 15 * 60000;
  return `<li><a class="fr-row" href="#/friends/u/${esc(f.id)}">
    <span class="fr-row-av ${live ? 'is-live' : ''}">${await avatar(f.id, f.profile, urls, 'is-mid')}</span>
    <span class="fr-row-text">
      <span class="fr-row-name">${esc(nameOf(f))}</span>
      <span class="fr-row-lv"><span class="lv-pill">Stufe ${esc(f.profile.level)}</span><span>${esc(f.profile.title || '')}</span></span>
      <span class="fr-row-last">${esc(plural(f.profile.plantCount || 0, 'Pflanze', 'Pflanzen'))}${lastLine(f) ? `. Zuletzt: ${esc(lastLine(f))}` : ''}</span>
    </span>
    <span class="row-chevron">${icon.chevron}</span>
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
  const mode = Social.getMode();
  const head = `<header class="hero fr-hero"><div><h1 class="display">Freunde</h1><p class="hero-date">${mode === 'off' ? 'Pflanzen teilen und anschauen' : 'Was bei deinen Freunden wächst'}</p></div>
    <div class="hero-actions">
      ${mode !== 'off' ? `<button type="button" class="round-btn ghost" id="fr-invite" aria-label="Freunde einladen">${icon.userPlus}</button>` : ''}
      <a class="round-btn ghost" href="#/friends/share" aria-label="Teilen und Privatsphäre">${icon.gear}</a>
    </div>
  </header>`;

  if (mode === 'off') {
    return {
      html: head + introHtml(),
      title: 'Freunde',
      bind() {
        app.querySelector('#fr-demo-on').addEventListener('click', async (e) => {
          e.currentTarget.disabled = true;
          await Social.setDemo(true);
          frTab = 'feed';
          await render();
          toast('Vorschau an: Lena, Tom, Mira und Jonas sind ausgedacht');
        });
      },
    };
  }

  const wanted = params?.get('tab');
  if (['feed', 'list', 'me'].includes(wanted)) frTab = wanted;
  const social = await Share.getSocial();
  const { friends, items, own, ownItems } = await Social.feed();
  const prevSeen = Social.seenAt();
  const window14 = items.filter((x) => Date.now() - x.ts < 14 * DAY && x.ts <= Date.now());
  const recent = window14.slice(0, frLimit);
  const panel = (k, inner) => `<section class="fr-panel" data-panel="${k}" ${frTab === k ? '' : 'hidden'}>${inner}</section>`;

  const feedInner = recent.length
    ? await feedList(recent, urls, { own, seen: prevSeen }) + (window14.length > recent.length ? '<button type="button" class="btn ghost block fr-more" id="fr-more">Ältere anzeigen</button>' : '')
    : `<div class="empty compact"><p>${friends.length ? 'In den letzten zwei Wochen ist nichts passiert.' : 'Noch keine Freunde. Lad jemanden ein, dann siehst du hier, was bei ihm wächst.'}</p></div>`;

  const rows = [];
  for (const f of friends) rows.push(await friendRow(f, urls));
  const listInner = `${rows.length ? `<ul class="fr-list">${rows.join('')}</ul>` : '<div class="empty compact"><p>Noch keine Freunde.</p></div>'}
    <button type="button" class="btn ghost block fr-invite-btn" data-invite>${icon.userPlus}<span>Freunde einladen</span></button>
    ${Social.getAdapter()?.hasRemoved?.() ? '<button type="button" class="link-btn small" id="fr-restore">Entfernte Beispiel-Freunde zurückholen</button>' : ''}`;

  const myReactions = items.filter((x) => x.kind === 'reaction').slice(0, 5);
  const rxLis = [];
  for (const it of myReactions) rxLis.push(await itemHtml(it, urls, { own }));
  const meInner = own
    ? `<section class="fr-me">
        <div class="fr-me-head">${await avatar('me', own.profile, urls, 'is-mid')}
          <div><p class="fr-me-name">${esc(own.profile.name || 'Ohne Namen')}</p><p class="muted small">${esc(plural(own.profile.plantCount, 'Pflanze', 'Pflanzen'))} sichtbar</p></div>
        </div>
        <p class="fr-me-what">${icon.eye}<span>${esc(sharedSummary(social.share))}</span></p>
        <div class="btn-row">
          <a class="btn primary" href="#/friends/u/me">${icon.eye}<span>So sehen dich Freunde</span></a>
          <a class="btn ghost" href="#/friends/share">${icon.gear}<span>Ändern</span></a>
        </div>
        ${!own.profile.name ? '<p class="muted small">Du hast noch keinen Namen. <a class="text-link" href="#/profile?edit=1">Im Profil eintragen</a></p>' : ''}
      </section>
      ${rxLis.length ? `<h2 class="sub-title">Reaktionen auf dich</h2><ul class="fr-feed">${rxLis.join('')}</ul>` : `<p class="muted small fr-me-hint">${Social.getMode() === 'demo' ? 'Trag etwas ein, zum Beispiel Gießen. Kurz darauf reagiert einer der Beispiel-Freunde.' : 'Reaktionen deiner Freunde erscheinen hier.'}</p>`}
      ${ownItems?.length ? `<h2 class="sub-title">Deine letzten Einträge</h2><ul class="fr-feed">${(await Promise.all(ownItems.slice(0, 5).map((it) => itemHtml(it, urls, { own })))).join('')}</ul>` : ''}`
    : `<section class="fr-me is-off">
        <p class="fr-me-name">Du teilst gerade nichts</p>
        <p class="muted">Deine Freunde sehen erst etwas von dir, wenn du es einschaltest. Du entscheidest pro Pflanze und was genau.</p>
        <a class="btn primary block" href="#/friends/share">${icon.lock}<span>Teilen einrichten</span></a>
      </section>`;

  const html = head + demoNote()
    + `<button type="button" class="fr-newpill" id="fr-newpill" hidden>${icon.back}<span>Neue Aktivität</span></button>
    <div class="ptabs fr-tabs" role="tablist">
      ${[['feed', 'Aktivitäten'], ['list', `Freunde${friends.length ? ` (${friends.length})` : ''}`], ['me', 'Du']].map(([k, l]) => `<button type="button" role="tab" class="ptab" data-frtab="${k}" aria-selected="${frTab === k}">${esc(l)}</button>`).join('')}
    </div>`
    + panel('feed', feedInner) + panel('list', listInner) + panel('me', meInner);

  return {
    html,
    title: 'Freunde',
    bind() {
      const show = (k) => {
        frTab = k;
        app.querySelectorAll('[data-frtab]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.frtab === k)));
        app.querySelectorAll('.fr-panel').forEach((p) => { p.hidden = p.dataset.panel !== k; });
        if (k === 'feed') { Social.markSeen(); updateTabDot(); }
      };
      app.querySelectorAll('[data-frtab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.frtab)));
      app.querySelector('#fr-invite')?.addEventListener('click', openInvite);
      app.querySelector('[data-invite]')?.addEventListener('click', openInvite);
      app.querySelector('#fr-restore')?.addEventListener('click', async () => { await Social.restoreDemo(); await render(); });
      app.querySelector('#fr-more')?.addEventListener('click', () => { frLimit += 30; render(); });
      app.querySelector('#fr-newpill').addEventListener('click', () => { window.scrollTo({ top: 0, behavior: 'smooth' }); render(); });
      bindReactions(app);
      if (frTab === 'feed') { Social.markSeen(); updateTabDot(); }
    },
  };
}

// ---------- Ein Freund

export async function viewFriend(urls, fid) {
  const isMe = fid === 'me';
  const { friends, items, own, ownItems } = await Social.feed();
  const f = isMe ? own : friends.find((x) => x.id === fid);
  const back = isMe ? '/friends?tab=me' : '/friends?tab=list';
  if (!f) {
    return {
      html: topBar({ backTo: back, backLabel: 'Freunde', title: '' }) + `<div class="empty"><p>${isMe ? 'Du teilst gerade nichts. Schalte das Teilen ein, dann siehst du hier, was deine Freunde von dir sehen.' : 'Diese Person ist nicht mehr in deiner Freundesliste.'}</p>
        <a class="btn primary" href="#${isMe ? '/friends/share' : '/friends'}">${isMe ? 'Teilen einrichten' : 'Zu den Freunden'}</a></div>`,
      title: 'Freunde',
    };
  }
  const owner = isMe ? 'me' : f.id;
  const p = f.profile;
  const plants = [...(f.plants || [])].sort((a, b) => !!a.archived - !!b.archived || a.name.localeCompare(b.name, 'de'));
  const tiles = [];
  for (const pl of plants) {
    tiles.push(`<li><a class="fr-tile ${pl.archived ? 'is-archived' : ''}" href="#/friends/u/${esc(owner)}/${esc(pl.id)}">
      <span class="fr-tile-img">${await pic(owner, pl.cover, urls, pl)}${pl.status ? `<span class="fr-st is-${esc(pl.status.state)}" aria-hidden="true"></span>` : ''}</span>
      <span class="fr-tile-name">${esc(pl.name)}</span>
      <span class="fr-tile-sp">${esc(pl.archived ? 'Im Archiv' : [pl.species?.name, pl.room].filter(Boolean).join(', '))}</span>
    </a></li>`);
  }
  const mine = isMe ? ownItems || [] : items.filter((x) => x.kind === 'activity' && x.owner === f.id);
  const recent = mine.filter((x) => Date.now() - x.ts < 30 * DAY).slice(0, 10);
  const lis = [];
  for (const it of recent) lis.push(await itemHtml(it, urls, { own, showAvatar: false }));

  const html = topBar({ backTo: back, backLabel: 'Freunde', title: isMe ? 'So sehen dich Freunde' : '' })
    + (isMe ? `<p class="fr-demo-note">${icon.eye}<span>Genau das sehen deine Freunde von dir. Ändern kannst du es unter „Teilen“.</span><a class="text-link" href="#/friends/share">Teilen</a></p>` : '')
    + `<section class="fr-head">
      ${await avatar(owner, p, urls, 'is-big')}
      <h1 class="fr-name">${esc(nameOf(f))}</h1>
      <p class="fr-lv"><span class="lv-pill">Stufe ${esc(p.level)}</span><span>${esc(p.title || '')}</span></p>
      ${p.bio ? `<p class="fr-bio">${esc(p.bio)}</p>` : ''}
    </section>
    <div class="kpis fr-kpis">
      <div class="kpi"><span class="kpi-v">${esc(p.plantCount || 0)}</span><span class="kpi-k">${p.plantCount === 1 ? 'Pflanze' : 'Pflanzen'}</span></div>
      <div class="kpi"><span class="kpi-v">${esc(p.speciesCount || 0)}</span><span class="kpi-k">${p.speciesCount === 1 ? 'Art' : 'Arten'}</span></div>
      <div class="kpi"><span class="kpi-v">${esc(p.xp || 0)}</span><span class="kpi-k">EP</span></div>
    </div>
    <p class="muted small fr-since">Pflanzenfreund seit ${esc(fmtMonthYear.format(D.parseISO(p.since || D.todayISO())))}</p>
    <h2 class="sub-title">Pflanzen <span class="count">${plants.length || ''}</span></h2>
    ${tiles.length ? `<ul class="fr-grid">${tiles.join('')}</ul>` : '<p class="muted">Noch keine Pflanzen sichtbar.</p>'}
    ${plants.some((x) => x.status) ? '<p class="fr-legend"><span><i class="fr-st is-ok"></i>Gut versorgt</span><span><i class="fr-st is-soon"></i>Bald gießen</span><span><i class="fr-st is-overdue"></i>Hat Durst</span></p>' : ''}
    ${lis.length ? `<h2 class="sub-title">Zuletzt</h2><ul class="fr-feed is-plain">${lis.join('')}</ul>` : ''}
    ${isMe ? '' : `<button type="button" class="link-btn danger-link fr-remove" id="fr-remove">${esc(nameOf(f))} entfernen</button>`}`;

  return {
    html,
    title: isMe ? 'So sehen dich Freunde' : nameOf(f),
    bind() {
      bindReactions(app);
      app.querySelector('#fr-remove')?.addEventListener('click', async () => {
        const ok = await confirmBox(`${nameOf(f)} aus deinen Freunden entfernen? Ihr seht dann beide nichts mehr voneinander.`, 'Entfernen');
        if (!ok) return;
        await Social.removeFriend(f.id);
        toast(`${nameOf(f)} entfernt`);
        go('/friends?tab=list');
      });
    },
  };
}

// ---------- Eine Pflanze eines Freundes

const STATUS_TEXT = { overdue: ['is-pest', 'Hat Durst'], today: ['is-mittel', 'Heute dran'], soon: ['is-season', 'Bald gießen'], ok: ['is-gut', 'Gut versorgt'] };
const CARE_TEXT = { water: 'Gegossen', fertilize: 'Gedüngt', repot: 'Umgetopft' };

export async function viewFriendPlant(urls, fid, pid) {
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
    strip.push(`<li><button type="button" class="fp-ph" data-ph="${i}" aria-label="Foto vom ${esc(D.formatFull(ph.date))} vergrößern">${await pic(owner, ph.ref, urls, pl)}<span class="fp-ph-date">${esc(D.formatDayMonth(ph.date))}</span></button></li>`);
  }
  const hero = await pic(owner, pl.cover, urls, pl, 'full');
  const care = (pl.care || []).slice(0, 12);

  const html = topBar({ backTo: `/friends/u/${owner}`, backLabel: isMe ? 'Du' : nameOf(f), title: '' })
    + `<div class="fp-hero">${hero}</div>
    <header class="fp-head">
      <h1 class="p-name">${esc(pl.name)}</h1>
      <p class="p-meta">${esc([sp.name, pl.room].filter(Boolean).join(', '))}</p>
      ${sp.sci ? `<p class="sci">${esc(sp.sci)}</p>` : ''}
      <p class="fp-owner">${isMe ? 'Bei dir' : `Bei ${esc(nameOf(f))}`} ${esc(sinceText(pl.since || today))}, Stufe ${esc(pl.level || 1)}</p>
    </header>
    ${chips.length ? `<div class="chips">${chips.map(([c, t]) => `<span class="chip-info ${c}">${esc(t)}</span>`).join('')}</div>` : ''}
    ${!isMe && hit.length && sp.toxShort ? `<p class="tox-warn" role="note">${icon.alert}<span>${esc(Household.warning(sp.tox, sp.toxShort, pl.name))}</span></p>` : ''}
    ${isMe ? '' : wishState === 'owned' ? `<p class="fp-wish muted">${icon.check}<span>Die Art hast du auch.</span></p>`
      : wishState === 'wish' ? `<p class="fp-wish muted">${icon.check}<span>Steht auf deiner Wunschliste.</span> <a class="text-link" href="#/discover">Ansehen</a></p>`
        : `<button type="button" class="btn ghost block fp-want" id="fp-want">${icon.plus}<span>Will ich auch</span></button>`}
    ${strip.length ? `<h2 class="sub-title">Fotos <span class="count">${strip.length}</span></h2><ul class="fp-strip">${strip.join('')}</ul>` : ''}
    ${care.length ? `<h2 class="sub-title">Pflege</h2><ul class="fp-care">${care.map((c) => `<li><span class="fp-care-ic is-${esc(c.type)}">${TYPE_ICON[c.type] || icon.drop}</span><span>${esc(CARE_TEXT[c.type] || c.type)}</span><span class="muted">${esc(D.relativePast(D.diffDays(c.date, today)))}</span></li>`).join('')}</ul>` : ''}`;

  return {
    html,
    title: pl.name,
    bind() {
      app.querySelector('#fp-want')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        const wish = (await db.get('meta', 'wishlist'))?.items || [];
        const why = [`Gesehen bei ${nameOf(f)}`, sp.toxShort].filter(Boolean).join('. ');
        await db.put('meta', { id: 'wishlist', items: [...wish, { id: uid(), name: sp.name || pl.name, scientificName: sp.sci || '', why, addedAt: today }] });
        toast(`${sp.name || pl.name} steht auf deiner Wunschliste`, { label: 'Ansehen', run: () => go('/discover') });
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

export async function viewShare(urls, params) {
  const social = await Share.getSocial();
  const share = social.share;
  const data = await loadAll();
  const mode = Social.getMode();
  const openServer = params?.get('open') === 'server';
  const plants = [...data.allPlants].filter((p) => !p.archived || share.archive).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const sharedCount = plants.filter((p) => Share.isShared(p, share)).length;
  const thumbs = await Promise.all(plants.map((p) => photoUrl(coverPhotoId(p, data.eventsByPlant.get(p.id) || []), 'thumb', urls)));
  const line = (id, label, hint, on, attr = '') => `<label class="look-line check-line"><span class="look-k">${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ''}</span><input type="checkbox" class="switch" id="${id}" ${attr} ${on ? 'checked' : ''}></label>`;

  const html = topBar({ backTo: '/friends', backLabel: 'Freunde', title: 'Teilen' })
    + `<div class="set-group sh-group"><div class="sh-body">
      ${line('sh-enabled', 'Mit Freunden teilen', share.enabled ? `${sharedCount} von ${plants.length} Pflanzen sind sichtbar` : 'Aus: Niemand sieht etwas von dir', share.enabled)}
      ${share.enabled && mode !== 'server' ? `<p class="muted small sh-note">${icon.lock}<span>Noch ist kein Server eingerichtet. Darum verlässt gerade nichts dein iPhone. Unter „So sehen dich Freunde“ siehst du, was später sichtbar wäre.</span></p>` : ''}
    </div></div>

    ${share.enabled ? `<h2 class="sub-title">Was Freunde sehen</h2>
    <div class="set-group sh-group"><div class="sh-body">
      <div class="look-line col"><span class="look-k">Fotos<small>${share.photos === 'marked' ? 'In der Fotogalerie einer Pflanze wählst du aus, welche Fotos sichtbar sind.' : share.photos === 'none' ? 'Freunde sehen statt Fotos die Pflanzenfigur.' : share.photos === 'cover' ? 'Pro Pflanze nur das Titelbild.' : 'Alle Fotos deiner geteilten Pflanzen.'}</small></span>
        <div class="mini-seg sh-seg" role="group" aria-label="Fotos">${[['all', 'Alle'], ['cover', 'Titelbild'], ['marked', 'Auswahl'], ['none', 'Keine']].map(([k, l]) => `<button type="button" data-photos="${k}" aria-pressed="${share.photos === k}">${esc(l)}</button>`).join('')}</div>
      </div>
      ${line('sh-care', 'Pflege-Verlauf', 'Gegossen, gedüngt, umgetopft, mit Datum', share.care)}
      ${line('sh-status', 'Pflegezustand', 'Ob eine Pflanze gerade Durst hat', share.status)}
      ${line('sh-rooms', 'Raumnamen', 'Zum Beispiel „Wohnzimmer“', share.rooms)}
      ${line('sh-archive', 'Archiv', 'Verschenkte und eingegangene Pflanzen', share.archive)}
      <div class="look-line col"><span class="look-k">Eine Zeile über dich<small>Name, Profilbild und Stufe kommen aus deinem <a class="text-link" href="#/profile?edit=1">Profil</a></small></span>
        <input id="sh-bio" maxlength="80" value="${esc(social.bio)}" placeholder="z. B. Monstera-Fan aus Duisburg" autocomplete="off">
      </div>
    </div></div>

    <h2 class="sub-title">Pflanzen <span class="count">${sharedCount}/${plants.length}</span></h2>
    <div class="set-group sh-group"><div class="sh-body">
      ${line('sh-auto', 'Neue Pflanzen automatisch teilen', '', share.autoShare)}
      ${plants.length ? `<ul class="sh-plants">${plants.map((p, i) => `<li><label class="sh-plant">
        <span class="sh-thumb">${thumbs[i] ? `<img src="${thumbs[i]}" alt="">` : icon.leaf}</span>
        <span class="sh-pname">${esc(p.name)}${p.archived ? ' <small>im Archiv</small>' : ''}</span>
        <input type="checkbox" class="switch" data-plant-share="${esc(p.id)}" aria-label="${esc(p.name)} teilen" ${Share.isShared(p, share) ? 'checked' : ''}>
      </label></li>`).join('')}</ul>
      <div class="btn-row"><button type="button" class="btn ghost" data-all="1">Alle teilen</button><button type="button" class="btn ghost" data-all="0">Keine teilen</button></div>` : '<p class="muted small">Noch keine Pflanzen.</p>'}
    </div></div>
    <a class="btn ghost block sh-preview" href="#/friends/u/me">${icon.eye}<span>So sehen dich Freunde</span></a>` : ''}

    <h2 class="sub-title">Bleibt immer privat</h2>
    <div class="set-group sh-group"><div class="sh-body">
      <ul class="sh-private">${Share.ALWAYS_PRIVATE.map((x) => `<li>${icon.lock}<span>${esc(x)}</span></li>`).join('')}</ul>
    </div></div>

    <h2 class="sub-title" id="server">Server</h2>
    <div class="set-group sh-group"><div class="sh-body">
      <p class="sh-server">${icon.server}<span><b>${mode === 'server' ? esc(Social.getAdapter()?.label || 'Verbunden') : 'Noch keiner eingerichtet'}</b>${mode === 'server' ? '' : '<small>Ohne Server bleibt alles auf diesem iPhone. Sobald einer eingerichtet ist, verbinden sich echte Freunde über Einladungen. Alles hier bleibt dabei gleich.</small>'}</span></p>
      ${mode !== 'server' ? line('sh-demo', 'Vorschau mit Beispiel-Freunden', 'Lena, Tom, Mira und Jonas sind ausgedacht', mode === 'demo') : ''}
      <details class="why" ${openServer ? 'open' : ''}><summary>Wie geht es weiter?</summary>
        <p class="muted small">Zur Wahl stehen Firebase von Google (kostenlos mit deinem Google-Konto) oder ein eigener kleiner Rechner wie ein Raspberry Pi bei dir zu Hause. Die App ist für beide vorbereitet: Es kommt nur ein Baustein dazu, der mit dem Server spricht.</p>
      </details>
    </div></div>

    <h2 class="sub-title">Wiederherstellen und löschen</h2>
    <div class="set-group sh-group"><div class="sh-body">
      <p class="muted small">Deine Freundes-Kennung steckt in der Datensicherung. Spielst du sie auf einem neuen iPhone ein, bist du wieder mit deinen Freunden verbunden. Ein Konto oder Passwort gibt es nicht.</p>
      <button type="button" class="btn danger block" id="sh-delete">${icon.trash}<span>Geteilte Daten löschen</span></button>
    </div></div>`;

  return {
    html,
    title: 'Teilen',
    bind() {
      if (openServer) setTimeout(() => app.querySelector('#server')?.scrollIntoView({ block: 'start' }), 50);
      const set = async (patch) => { await Share.saveSocial({ share: patch }); await render(); };
      app.querySelector('#sh-enabled').addEventListener('change', async (e) => {
        if (!e.target.checked) { await set({ enabled: false }); toast('Teilen ist aus'); return; }
        e.target.checked = false;
        openEnableSheet(plants.length);
      });
      app.querySelectorAll('[data-photos]').forEach((b) => b.addEventListener('click', () => set({ photos: b.dataset.photos })));
      [['sh-care', 'care'], ['sh-status', 'status'], ['sh-rooms', 'rooms'], ['sh-archive', 'archive'], ['sh-auto', 'autoShare']].forEach(([id, k]) => {
        app.querySelector(`#${id}`)?.addEventListener('change', (e) => set({ [k]: e.target.checked }));
      });
      const bio = app.querySelector('#sh-bio');
      bio?.addEventListener('change', async () => { await Share.saveSocial({ bio: bio.value.trim().slice(0, 80) }); toast('Gespeichert'); });
      app.querySelectorAll('[data-plant-share]').forEach((c) => c.addEventListener('change', async () => {
        await Share.setPlantShared(c.dataset.plantShare, c.checked);
        await render();
      }));
      app.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', async () => {
        const on = b.dataset.all === '1';
        const all = await db.all('plants');
        await db.putMany('plants', all.map((p) => ({ ...p, shared: on })));
        await render();
      }));
      app.querySelector('#sh-demo')?.addEventListener('change', async (e) => {
        await Social.setDemo(e.target.checked);
        toast(e.target.checked ? 'Vorschau an' : 'Vorschau aus');
        await render();
        updateTabDot();
      });
      app.querySelector('#sh-delete').addEventListener('click', async () => {
        if (Social.getMode() !== 'server') {
          const ok = await confirmBox('Ohne Server liegt nichts online. Teilen ausschalten und die Vorschau zurücksetzen? Deine Pflanzen bleiben, wie sie sind.', 'Zurücksetzen');
          if (!ok) return;
          await Social.deleteAll();
          await Share.saveSocial({ share: { enabled: false }, demo: false });
          toast('Zurückgesetzt');
        } else {
          const ok = await confirmBox('Alles, was du geteilt hast, vom Server löschen? Deine Freunde sehen danach nichts mehr von dir. Deine Pflanzen auf diesem iPhone bleiben.', 'Löschen');
          if (!ok) return;
          await Social.deleteAll();
          await Share.saveSocial({ share: { enabled: false } });
          toast('Geteilte Daten gelöscht');
        }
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

export async function openInvite() {
  const inv = await Social.createInvite();
  const demo = Social.getMode() === 'demo';
  const pretty = inv.code.replace(/(.{3})(?=.)/g, '$1 ');
  sheet.innerHTML = `<div class="sheet-form inv-form">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 class="sheet-title" tabindex="-1" autofocus>Freunde einladen</h2>
    ${inv.live ? '<p class="muted">Schick den Link oder lass den QR-Code scannen. Sobald dein Freund annimmt, seht ihr, was der andere teilt.</p>'
      : '<p class="sh-note">Einladungen funktionieren, sobald ein Server eingerichtet ist. So wird es aussehen:</p>'}
    <div class="qr-box ${inv.live ? '' : 'is-preview'}">${await qrSvg(inv.url)}</div>
    <p class="inv-code">Code <b>${esc(pretty)}</b></p>
    <div class="btn-row">
      <button type="button" class="btn primary" id="inv-share" ${inv.live ? '' : 'disabled'}>${icon.share}<span>Link teilen</span></button>
      <button type="button" class="btn ghost" id="inv-copy" ${inv.live ? '' : 'disabled'}>${icon.link}<span>Kopieren</span></button>
    </div>
    ${demo ? `<button type="button" class="btn ghost block" id="inv-sim">${icon.userPlus}<span>Beispiel: Sam nimmt an</span></button>` : ''}
    <details class="why"><summary>Code von einem Freund eingeben</summary>
      <div class="own-row"><input id="inv-in" placeholder="z. B. ABC DEF" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="btn ghost" id="inv-go">Verbinden</button></div>
      <p class="form-status" id="inv-status" role="status"></p>
    </details>
    <button type="button" class="link-btn" data-cancel>Schließen</button>
  </div>`;
  sheet.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
  sheet.querySelector('#inv-share').addEventListener('click', async () => {
    try { await navigator.share({ title: 'Pflanzpate', text: 'Lass uns unsere Pflanzen teilen:', url: inv.url }); } catch { /* abgebrochen */ }
  });
  sheet.querySelector('#inv-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(inv.url); toast('Link kopiert'); } catch { toast('Kopieren hat nicht geklappt'); }
  });
  sheet.querySelector('#inv-sim')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    const r = await Social.simulateAccept();
    sheet.close();
    toast(`${r?.name || 'Sam'} hat deine Einladung angenommen`);
    frTab = 'list';
    if ((location.hash.slice(1) || '/').split('?')[0] === '/friends') render(); else go('/friends?tab=list');
  });
  sheet.querySelector('#inv-go').addEventListener('click', async () => {
    const st = sheet.querySelector('#inv-status');
    const code = sheet.querySelector('#inv-in').value.replace(/\s+/g, '').toUpperCase();
    if (!code) { st.textContent = 'Gib den Code ein.'; return; }
    try {
      const r = await Social.acceptInvite(code);
      sheet.close();
      toast(`Verbunden mit ${r.name}`);
      go(`/friends/u/${r.friendId}`);
    } catch (ex) {
      st.textContent = ex.message;
    }
  });
  sheet.showModal();
}

// Einladungslink geöffnet
export async function viewJoin(urls, params) {
  const code = (params?.get('c') || '').toUpperCase();
  const live = Social.hasServer();
  return {
    html: topBar({ backTo: '/friends', backLabel: 'Freunde', title: 'Einladung' }) + `<div class="empty">
      <span class="empty-mark">${icon.userPlus}</span>
      <p>${live ? 'Jemand möchte seine Pflanzen mit dir teilen.' : 'Du hast eine Einladung bekommen. Damit ihr euch verbinden könnt, braucht die App einen Server, und der ist noch nicht eingerichtet.'}</p>
      ${live ? `<button type="button" class="btn primary" id="join-go">Einladung annehmen</button><p class="form-status" id="join-status" role="status"></p>` : '<a class="btn primary" href="#/friends">Zu den Freunden</a>'}
      ${code ? `<p class="muted small">Code ${esc(code)}</p>` : ''}
    </div>`,
    title: 'Einladung',
    bind() {
      app.querySelector('#join-go')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        try {
          const r = await Social.acceptInvite(code);
          toast(`Verbunden mit ${r.name}`);
          go(`/friends/u/${r.friendId}`);
        } catch (ex) {
          app.querySelector('#join-status').textContent = ex.message;
          e.currentTarget.disabled = false;
        }
      });
    },
  };
}

// ---------- Startseite

export async function homeCard(urls) {
  if (Social.getMode() === 'off') return '';
  const { items, own } = await Social.feed();
  const recent = items.filter((x) => x.ts <= Date.now() && Date.now() - x.ts < 7 * DAY).slice(0, 3);
  if (!recent.length) return '';
  const lis = [];
  for (const it of recent) lis.push(await itemHtml(it, urls, { own, compact: true }));
  const live = Date.now() - recent[0].ts < 15 * 60000;
  return `<section class="fr-home" id="fr-home">
    <h2 class="fr-home-title"><a href="#/friends?tab=feed">${icon.friends}<span>Freunde</span></a>${live ? '<span class="fr-live" aria-label="Gerade aktiv"></span>' : ''}${Social.getMode() === 'demo' ? '<span class="fr-home-demo">Vorschau</span>' : ''}</h2>
    <ul class="fr-feed is-compact">${lis.join('')}</ul>
    <a class="text-link fr-home-more" href="#/friends?tab=feed">Alle Aktivitäten</a>
  </section>`;
}

export function bindHome(root) {
  bindReactions(root.querySelector('#fr-home') || document.createElement('div'));
}

// ---------- Live: neu zeichnen, Punkt am Reiter, Zeiten weiterzählen

export async function updateTabDot() {
  const dot = document.querySelector('#tabbar [data-tab="friends"] .tab-dot');
  if (!dot) return;
  const onFeed = (location.hash.slice(1) || '/').split('?')[0] === '/friends' && frTab === 'feed';
  if (onFeed) Social.markSeen();
  const n = onFeed ? 0 : await Social.unseenCount();
  dot.hidden = n === 0;
  dot.textContent = n > 9 ? '9+' : String(n || '');
  const link = dot.closest('a');
  link.setAttribute('aria-label', n ? `Freunde, ${n} neue Aktivitäten` : 'Freunde');
}

const busy = () => sheet.open || document.getElementById('confirm')?.open || document.getElementById('viewer')?.open
  || scrollLocked() || !!document.querySelector('.fr-pick:not([hidden])') || document.activeElement?.matches?.('input, textarea, select');

let pendingLive = false;
async function onLive() {
  const path = (location.hash.slice(1) || '/').split('?')[0];
  if (path.startsWith('/friends') && path !== '/friends/share' && path !== '/friends/join') {
    if (busy()) { pendingLive = true; return; }
    if (path === '/friends' && window.scrollY > 140) {
      const pill = document.getElementById('fr-newpill');
      if (pill) { pill.hidden = false; updateTabDot(); return; }
    }
    pendingLive = false;
    await render();
  } else if (path === '/') {
    const slot = document.getElementById('fr-home');
    if (slot && !busy()) {
      const urls = [];
      const html = await homeCard(urls);
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      const fresh = tmp.firstElementChild;
      if (fresh) { slot.replaceWith(fresh); bindHome(document); }
    }
  }
  updateTabDot();
}

export function installLive() {
  Social.onUpdate(() => { onLive().catch((ex) => console.error(ex)); });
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
