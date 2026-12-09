// Ableger-Anleitung: Schritt für Schritt für Anfänger, pro Art von der KI geschrieben und gespeichert.
import { db } from './db.js';
import * as D from './dates.js';
import * as AI from './ai.js';
import * as Cut from './cuttings.js';
import { icon } from './icons.js';
import { termsButton, bindTerms } from './terms.js';
import { app, esc, topBar, render, sheet, toast } from './app.js';

const LEVEL = {
  leicht: ['Klappt meist gut', 'is-easy'],
  mittel: ['Braucht etwas Geduld', 'is-mid'],
  schwer: ['Schwierig', 'is-hard'],
  kaum: ['Klappt kaum als Ableger', 'is-hard'],
};

// Abgehakte Schritte pro Pflanze, nur auf diesem Gerät
const PROGRESS_KEY = 'pflanzen.guideProgress';
const MAX_AGE = 21 * 86400000;
function readAll() {
  try { return JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}') || {}; } catch { return {}; }
}
function readProgress(plantId) {
  const p = readAll()[plantId];
  if (!p || Date.now() - (p.t || 0) > MAX_AGE) return { m: [], s: [] };
  return { m: p.m || [], s: p.s || [] };
}
function writeProgress(plantId, prog) {
  const all = readAll();
  for (const [k, v] of Object.entries(all)) if (Date.now() - (v.t || 0) > MAX_AGE) delete all[k];
  if (prog) all[plantId] = { ...prog, t: Date.now() };
  else delete all[plantId];
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(all)); } catch { /* privater Modus */ }
}

// Laufende KI-Anfragen pro Art, damit Hin- und Herwechseln keine zweite auslöst
const pending = new Map();

function generate(plant, species) {
  if (pending.has(species.id)) return pending.get(species.id);
  const job = (async () => {
    const g = await AI.propagationGuide({ plant, species });
    const fresh = await db.get('species', species.id);
    if (!fresh) return;
    const { usedModel, fallbackFrom, ...guide } = g;
    fresh.propGuide = { ...guide, model: usedModel, createdAt: Date.now() };
    await db.put('species', fresh);
  })();
  pending.set(species.id, job);
  job.finally(() => pending.delete(species.id)).catch(() => {});
  return job;
}

export const hasGuide = (species) => !!species?.propGuide?.steps?.length;

// Artspezifischer Tipp für ein Ableger-Stadium (Schlüssel wie in cuttings.js)
export function stageTip(species, stage) {
  const st = species?.propGuide?.stages;
  if (!st) return '';
  return { wasser: st.wasser, substrat: st.erde, bewurzelt: st.bewurzelt }[stage] || '';
}

function timing(species, today) {
  const months = species?.propagationMonths || [];
  if (!months.length) return '';
  const now = Number(today.slice(5, 7));
  const text = D.monthsText(months);
  if (months.includes(now)) return 'Jetzt ist eine gute Zeit';
  return `Am besten ${text.startsWith('ganz') ? text : `von ${text}`}. Jetzt dauert es länger.`;
}

// "2 bis 4 Wochen", "Nach etwa 3 Wochen", "Etwa 3 Wochen" -> "Wurzeln nach …"
function rootLine(t) {
  const rest = t.replace(/^(wurzeln\s+)?nach\s+/i, '').replace(/\.$/, '');
  return `Wurzeln nach ${rest.charAt(0).toLowerCase()}${rest.slice(1)}`;
}

const loadingHtml = (name) => `<div class="loading-plan guide-loading" role="status">
    <span class="spinner" aria-hidden="true"></span>
    <p class="status-big">Die KI schreibt deine Anleitung</p>
    <p class="muted">Für ${esc(name)}, Schritt für Schritt. Das dauert etwa eine halbe Minute.</p>
  </div>`;

function guideHtml(plant, species, g, today, prog) {
  const [levelText, levelCls] = LEVEL[g.difficulty] || LEVEL.mittel;
  const when = timing(species, today);
  const startText = g.startIn === 'erde' ? 'Start in Anzuchterde' : 'Start im Wasserglas';
  const doneSteps = new Set(prog.s);
  const doneMats = new Set(prog.m);
  const nowIdx = g.steps.findIndex((_, i) => !doneSteps.has(i));
  const canLog = !Cut.isActiveCutting(plant);
  const made = g.createdAt ? D.formatFull(D.toISO(new Date(g.createdAt))) : '';

  return `<section class="guide-hero">
      <p class="guide-kicker">${icon.scissors}<span>Ableger von ${esc(plant.name)}</span></p>
      <h1 class="guide-method">${esc(g.method || 'Ableger machen')}</h1>
      <p class="guide-level ${levelCls}">${esc(levelText)}</p>
      ${g.verdict ? `<p class="guide-verdict">${esc(g.verdict)}</p>` : ''}
      <ul class="guide-facts">
        ${when ? `<li>${icon.calendar}<span>${esc(when)}</span></li>` : ''}
        ${g.rootTime ? `<li>${icon.leaf}<span>${esc(rootLine(g.rootTime))}</span></li>` : ''}
        <li>${g.startIn === 'erde' ? icon.layers : icon.drop}<span>${startText}</span></li>
      </ul>
      ${canLog && g.difficulty !== 'kaum' ? '<button type="button" class="link-btn small guide-skip" data-log>Schon geschnitten? Direkt eintragen</button>' : ''}
    </section>
    ${g.warning ? `<p class="guide-warn">${icon.alert}<span>${esc(g.warning)}</span></p>` : ''}

    ${g.materials.length ? `<section class="block-sec">
      <h2 class="sec-title">Das brauchst du</h2>
      <ul class="guide-mats">${g.materials.map((m, i) => `<li><button type="button" class="guide-check" data-mat="${i}" aria-pressed="${doneMats.has(i)}"><span class="gc-box">${icon.check}</span><span>${esc(m)}</span></button></li>`).join('')}</ul>
    </section>` : ''}

    ${g.findSpot || g.terms.length ? `<section class="block-sec">
      <h2 class="sec-title">Die richtige Stelle finden</h2>
      ${g.findSpot ? `<p class="guide-text">${esc(g.findSpot)}</p>` : ''}
      ${g.terms.length ? `<dl class="guide-terms">${g.terms.map((t) => `<div><dt>${esc(t.term)}</dt><dd>${esc(t.explain)}</dd></div>`).join('')}</dl>` : ''}
    </section>` : ''}

    <section class="block-sec">
      <div class="sec-head"><h2 class="sec-title">Schritt für Schritt</h2><span class="muted small" id="guide-count">${doneSteps.size} von ${g.steps.length}</span></div>
      <p class="muted small sec-note">Tipp auf einen Schritt, sobald du ihn erledigt hast.</p>
      <div class="round-progress guide-bar"><span id="guide-bar" style="--p:${(doneSteps.size / g.steps.length).toFixed(3)}"></span></div>
      <ol class="guide-steps">${g.steps.map((st, i) => `<li class="${doneSteps.has(i) ? 'is-done' : ''} ${i === nowIdx ? 'is-now' : ''}" data-step-li="${i}">
        <button type="button" class="guide-step" data-step="${i}" aria-pressed="${doneSteps.has(i)}">
          <span class="gs-num"><b>${i + 1}</b>${icon.check}</span>
          <span class="gs-body"><span class="gs-title">${esc(st.title)}</span><span class="gs-text">${esc(st.text)}</span></span>
        </button>
      </li>`).join('')}</ol>
      <p class="guide-done" id="guide-done" ${doneSteps.size === g.steps.length ? '' : 'hidden'}>${icon.spark}<span>Geschafft. ${canLog ? 'Trag den Ableger jetzt ein, dann erinnert dich die App ans Wasserwechseln und fragt nach den Wurzeln.' : ''}</span></p>
    </section>

    ${g.mistakes.length ? `<section class="block-sec">
      <h2 class="sec-title">Häufige Fehler</h2>
      <ul class="guide-mistakes">${g.mistakes.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
    </section>` : ''}

    ${g.stages.wasser || g.stages.erde || g.stages.bewurzelt ? `<section class="block-sec">
      <h2 class="sec-title">So geht es weiter</h2>
      <ol class="guide-after">
        ${(g.startIn === 'erde' ? [['In Anzuchterde', g.stages.erde]] : [['Im Wasser', g.stages.wasser]])
          .concat([['Bewurzelt', g.stages.bewurzelt]])
          .filter(([, t]) => t)
          .map(([k, t]) => `<li><span class="ga-k">${esc(k)}</span><span>${esc(t)}</span></li>`).join('')}
      </ol>
    </section>` : ''}

    ${canLog ? `<button type="button" class="btn primary block guide-log" data-log>${icon.scissors}<span>Ableger eintragen</span></button>` : ''}
    <p class="muted small guide-foot">Geschrieben von der KI${g.model ? ` (${esc(AI.modelName(g.model))})` : ''}${made ? ` am ${esc(made)}` : ''}. Wenn etwas komisch klingt, frag im Tab „Fragen“ nach.
      ${AI.hasKey() ? '<button type="button" class="link-btn small" id="guide-regen">Neu schreiben lassen</button>' : ''}</p>
    ${termsButton(g.terms)}`;
}

function noKeyHtml(plant, species, today) {
  const when = timing(species, today);
  return `<section class="guide-hero">
      <p class="guide-kicker">${icon.scissors}<span>Ableger von ${esc(plant.name)}</span></p>
      <h1 class="guide-method">${esc(species?.short?.propagation || 'Ableger machen')}</h1>
      ${species?.propagation ? `<p class="guide-verdict">${esc(species.propagation)}</p>` : ''}
      ${when ? `<ul class="guide-facts"><li>${icon.calendar}<span>${esc(when)}</span></li></ul>` : ''}
    </section>
    <a class="hint-bar is-ai" href="#/settings?open=ai">${icon.scan}<span>Für die Schritt-für-Schritt-Anleitung braucht die App den KI-Schlüssel. Jetzt einrichten</span></a>
    ${Cut.isActiveCutting(plant) ? '' : `<button type="button" class="btn primary block guide-log" data-log>${icon.scissors}<span>Ableger eintragen</span></button>`}`;
}

// Eintragen geht auch, während die KI schreibt oder wenn sie scheitert
const directLink = (plant) => (Cut.isActiveCutting(plant) ? '' : '<button type="button" class="link-btn small guide-direct" data-log>Ohne Anleitung eintragen</button>');

export async function viewGuide(urls, id) {
  const plant = await db.get('plants', id);
  if (!plant) return { redirect: '/' };
  const species = plant.speciesId ? await db.get('species', plant.speciesId) : null;
  const today = D.todayISO();
  const head = topBar({ backTo: `/plant/${id}`, backLabel: plant.name.length > 14 ? 'Pflanze' : plant.name, title: 'Ableger' });
  const g = hasGuide(species) ? species.propGuide : null;
  const path = `/plant/${id}/ableger`;
  const needsGen = !g && species && AI.hasKey();

  let body;
  if (!species) body = '<div class="empty"><p>Für diese Pflanze ist noch keine Art hinterlegt. Leg zuerst die Art fest, dann kann die App eine Anleitung schreiben.</p></div>';
  else if (g) body = guideHtml(plant, species, g, today, readProgress(id));
  else if (needsGen) body = `<div id="guide-root">${loadingHtml(plant.name)}</div>${directLink(plant)}`;
  else body = noKeyHtml(plant, species, today);

  return {
    html: head + `<div class="guide ${g?.terms?.length ? 'has-fab' : ''}">${body}</div>`,
    title: 'Ableger',
    bind() {
      const root = app.querySelector('.guide');
      const onPage = () => decodeURI(location.hash.slice(1)).split('?')[0] === path;

      const runGen = () => {
        const box = root.querySelector('#guide-root') || root;
        box.innerHTML = loadingHtml(plant.name);
        generate(plant, species).then(() => { if (onPage()) render(); }).catch((ex) => {
          if (!onPage()) return;
          box.innerHTML = `<div class="empty guide-error"><p>${esc(ex.message || 'Die Anleitung konnte nicht erstellt werden.')}</p>
            <button type="button" class="btn primary" id="guide-retry">${icon.refresh}<span>Nochmal versuchen</span></button></div>`;
          box.querySelector('#guide-retry').addEventListener('click', runGen);
        });
      };
      if (needsGen) runGen();

      root.addEventListener('click', (e) => {
        if (!e.target.closest('[data-log]')) return;
        Cut.openCuttingSheet(sheet, plant, { start: g?.startIn === 'erde' ? 'substrat' : 'wasser', onCreated: () => writeProgress(id, null) });
      });
      root.querySelector('#guide-regen')?.addEventListener('click', () => {
        writeProgress(id, null);
        root.innerHTML = `<div id="guide-root"></div>${directLink(plant)}`;
        window.scrollTo(0, 0);
        runGen();
      });
      if (!g) return;
      bindTerms(root, g.terms);

      const prog = readProgress(id);
      const save = () => writeProgress(id, prog);
      root.querySelectorAll('[data-mat]').forEach((b) => b.addEventListener('click', () => {
        const i = Number(b.dataset.mat);
        prog.m = prog.m.includes(i) ? prog.m.filter((x) => x !== i) : [...prog.m, i];
        b.setAttribute('aria-pressed', String(prog.m.includes(i)));
        save();
      }));
      const steps = [...root.querySelectorAll('[data-step]')];
      const syncSteps = () => {
        const done = new Set(prog.s);
        const nowIdx = g.steps.findIndex((_, i) => !done.has(i));
        steps.forEach((b) => {
          const i = Number(b.dataset.step);
          b.setAttribute('aria-pressed', String(done.has(i)));
          const li = b.closest('li');
          li.classList.toggle('is-done', done.has(i));
          li.classList.toggle('is-now', i === nowIdx);
        });
        root.querySelector('#guide-count').textContent = `${done.size} von ${g.steps.length}`;
        root.querySelector('#guide-bar').style.setProperty('--p', (done.size / g.steps.length).toFixed(3));
        const fin = root.querySelector('#guide-done');
        const wasHidden = fin.hidden;
        fin.hidden = done.size !== g.steps.length;
        return wasHidden && !fin.hidden;
      };
      steps.forEach((b) => b.addEventListener('click', () => {
        const i = Number(b.dataset.step);
        const was = prog.s.includes(i);
        prog.s = was ? prog.s.filter((x) => x !== i) : [...prog.s, i];
        save();
        const finished = syncSteps();
        if (finished) {
          toast('Alle Schritte erledigt');
          root.querySelector('#guide-done').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
        } else if (!was) {
          const next = root.querySelector('.guide-steps li.is-now');
          const r = next?.getBoundingClientRect();
          if (r && (r.bottom > innerHeight - 90 || r.top < 60)) next.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
        }
      }));
    },
  };
}
