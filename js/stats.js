// Pflege-Statistik: Gießen pro Monat, Pünktlichkeit, Gesundheitsverlauf.
import * as D from './dates.js';
import { icon } from './icons.js';
import { esc, loadAll, topBar, HEALTH_LABEL, intervalFor } from './app.js';
import * as Twin from './twin.js';

const MONTH_ABBR = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

// Pünktlichkeit: Abstand zwischen zwei Gießvorgängen höchstens Sollabstand plus ein Tag
function punctuality(plant, species, events, sinceIso) {
  const tw = Twin.applies(plant) ? Twin.analyze(plant, species, events, D.todayISO()) : null;
  const water = events.filter((e) => e.type === 'water' && !e.estimated).map((e) => e.date).sort();
  let total = 0;
  let late = 0;
  for (let i = 1; i < water.length; i += 1) {
    if (water[i] < sinceIso) continue;
    const gap = D.diffDays(water[i - 1], water[i]);
    if (gap === 0) continue;
    total += 1;
    if (gap > (tw?.gaps.get(water[i]) || intervalFor(plant, species, water[i - 1])) + 1) late += 1;
  }
  return { total, late };
}

export function computeStats(data, today) {
  const monthKey = today.slice(0, 7);
  const since90 = D.addDays(today, -90);
  const allEvents = [...data.eventsByPlant.values()].flat();
  const waterThisMonth = allEvents.filter((e) => e.type === 'water' && !e.estimated && e.date.slice(0, 7) === monthKey).length;
  const checksThisMonth = allEvents.filter((e) => e.type === 'check' && e.date.slice(0, 7) === monthKey).length;

  let total = 0;
  let late = 0;
  const perPlant = data.plants.map((p) => {
    const sp = data.speciesById.get(p.speciesId);
    const evs = data.eventsByPlant.get(p.id) || [];
    const pu = punctuality(p, sp, evs, since90);
    total += pu.total;
    late += pu.late;
    const checks = evs.filter((e) => e.type === 'check' && e.health).sort((a, b) => (a.date < b.date ? -1 : 1));
    return { p, pu, checks };
  });

  // Gießen pro Monat, letzte 6 Monate
  const months = [];
  const [y, m] = today.split('-').map(Number);
  for (let i = 5; i >= 0; i -= 1) {
    const mm = ((m - 1 - i + 120) % 12) + 1;
    const yy = y + Math.floor((m - 1 - i) / 12);
    const key = `${yy}-${String(mm).padStart(2, '0')}`;
    months.push({ key, label: MONTH_ABBR[mm - 1], count: allEvents.filter((e) => e.type === 'water' && !e.estimated && e.date.slice(0, 7) === key).length });
  }

  const year = today.slice(0, 4);
  const yearCount = (type) => allEvents.filter((e) => e.type === type && !e.estimated && e.date.slice(0, 4) === year).length;

  return {
    waterThisMonth,
    checksThisMonth,
    onTimePct: total ? Math.round(((total - late) / total) * 100) : null,
    late,
    total,
    perPlant,
    months,
    year: {
      water: yearCount('water'), fertilize: yearCount('fertilize'), repot: yearCount('repot'), pest: yearCount('pest'), check: yearCount('check'), photo: yearCount('photo'),
    },
  };
}

export function statsCard(stats) {
  if (!stats.waterThisMonth && stats.onTimePct === null) return '';
  return `<a class="stats-card" href="#/stats">
    <span class="sc-item"><strong>${stats.waterThisMonth}</strong><span>gegossen diesen Monat</span></span>
    <span class="sc-item"><strong>${stats.onTimePct === null ? '–' : `${stats.onTimePct} %`}</strong><span>pünktlich</span></span>
    <span class="sc-go">${icon.chevron}</span>
  </a>`;
}

export async function viewStats() {
  const data = await loadAll();
  const today = D.todayISO();
  const st = computeStats(data, today);
  const max = Math.max(1, ...st.months.map((x) => x.count));

  const dots = (checks) => checks.slice(-8).map((c) => `<span class="hdot is-${esc(c.health.status)}" title="${esc(D.formatFull(c.date))}: ${esc(HEALTH_LABEL[c.health.status] || '')}"></span>`).join('');

  const plantsWithWater = st.perPlant.filter((x) => x.pu.total > 0).sort((a, b) => (b.pu.late / b.pu.total) - (a.pu.late / a.pu.total));
  const plantsWithChecks = st.perPlant.filter((x) => x.checks.length);

  const html = topBar({ backTo: '/', backLabel: 'Pflanzen', title: 'Statistik' })
    + `<div class="kpis">
      <div class="kpi"><span class="kpi-v">${st.waterThisMonth}</span><span class="kpi-k">gegossen im ${esc(D.MONTH_NAMES[Number(today.slice(5, 7)) - 1])}</span></div>
      <div class="kpi"><span class="kpi-v">${st.onTimePct === null ? '–' : `${st.onTimePct} %`}</span><span class="kpi-k">pünktlich, letzte 90 Tage</span></div>
      <div class="kpi"><span class="kpi-v">${st.checksThisMonth}</span><span class="kpi-k">Checks diesen Monat</span></div>
    </div>

    <section class="block-sec">
      <h2 class="sec-title">Gießen pro Monat</h2>
      <div class="sbars" role="img" aria-label="Gießvorgänge der letzten sechs Monate">
        ${st.months.map((x, i) => `<div class="sbar ${i === st.months.length - 1 ? 'now' : ''}">
          <span class="sbar-v">${x.count}</span>
          <span class="sbar-col"><span style="height:${Math.round((x.count / max) * 100)}%"></span></span>
          <span class="sbar-k">${x.label}</span>
        </div>`).join('')}
      </div>
    </section>

    <section class="block-sec">
      <h2 class="sec-title">Pünktlichkeit</h2>
      ${plantsWithWater.length ? `<p class="muted small sec-note">Als pünktlich zählt, wenn höchstens einen Tag nach dem Termin gegossen wurde.</p>
      <ul class="plist">${plantsWithWater.map(({ p, pu }) => {
        const pct = Math.round(((pu.total - pu.late) / pu.total) * 100);
        return `<li><a href="#/plant/${esc(p.id)}">
          <span class="pl-name">${esc(p.name)}</span>
          <span class="pl-bar"><span style="width:${pct}%"></span></span>
          <span class="pl-v">${pct} %</span>
        </a></li>`;
      }).join('')}</ul>` : '<p class="muted">Sobald eine Pflanze zweimal gegossen wurde, siehst du hier, wie pünktlich du warst.</p>'}
    </section>

    <section class="block-sec">
      <h2 class="sec-title">Gesundheit im Verlauf</h2>
      ${plantsWithChecks.length ? `<ul class="plist">${plantsWithChecks.map(({ p, checks }) => {
        const last = checks[checks.length - 1];
        return `<li><a href="#/plant/${esc(p.id)}">
          <span class="pl-name">${esc(p.name)}</span>
          <span class="hdots">${dots(checks)}</span>
          <span class="pl-v small">${esc(last.trend && last.trend !== 'erster Check' ? last.trend : HEALTH_LABEL[last.health.status] || '')}</span>
        </a></li>`;
      }).join('')}</ul>
      <p class="legend"><span class="hdot is-gut"></span>Gesund <span class="hdot is-mittel"></span>Aufmerksamkeit <span class="hdot is-kritisch"></span>Kritisch</p>`
        : '<p class="muted">Noch keine Gesundheitschecks. Mach beim Gießen ein Foto oder starte einen Check auf der Pflanzenseite.</p>'}
    </section>

    <section class="block-sec">
      <h2 class="sec-title">${esc(today.slice(0, 4))} bisher</h2>
      <div class="year-grid">
        <div><strong>${st.year.water}</strong><span>gegossen</span></div>
        <div><strong>${st.year.fertilize}</strong><span>gedüngt</span></div>
        <div><strong>${st.year.repot}</strong><span>umgetopft</span></div>
        <div><strong>${st.year.check}</strong><span>Checks</span></div>
        <div><strong>${st.year.photo}</strong><span>Fotos</span></div>
        <div><strong>${st.year.pest}</strong><span>Schädlinge</span></div>
      </div>
    </section>`;

  return { html, title: 'Statistik' };
}
