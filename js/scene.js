// Fensterbank-Szene: pro Raum ein Fenster mit Himmel nach Tageszeit und echtem Wetter,
// davor die Pflanzen als Figuren auf der Fensterbank. Ein Tipp auf eine Figur öffnet die Pflanze.
import * as Weather from './weather.js';
import { esc } from './app.js';
import * as Climate from './climate.js';

// Ungefähre Sonnenauf- und -untergänge in Deutschland je Monat (Ortszeit, mit Sommerzeit)
const SUNRISE = [8.3, 7.8, 7.0, 6.9, 6.0, 5.3, 5.5, 6.2, 7.0, 7.7, 7.4, 8.2];
const SUNSET = [16.6, 17.4, 18.2, 20.0, 20.7, 21.5, 21.4, 20.8, 19.8, 18.6, 16.8, 16.3];

export function skyState(date = new Date(), weatherDay = null) {
  const m = date.getMonth();
  const h = date.getHours() + date.getMinutes() / 60;
  const rise = SUNRISE[m];
  const set = SUNSET[m];
  let phase = 'day';
  if (h < rise - 0.6 || h > set + 0.8) phase = 'night';
  else if (h < rise + 0.8) phase = 'dawn';
  else if (h > set - 0.8) phase = 'dusk';
  let cover = 'partly';
  if (weatherDay) {
    const ratio = weatherDay.sun / Math.max(1, set - rise);
    cover = ratio >= 0.45 ? 'clear' : ratio >= 0.18 ? 'partly' : 'cloudy';
  }
  let fall = '';
  if (weatherDay && (weatherDay.snow ?? 0) >= 0.2) fall = 'snow';
  else if (weatherDay && (weatherDay.prec ?? 0) >= 1) fall = weatherDay.tmax !== null && weatherDay.tmax <= 1 ? 'snow' : 'rain';
  return { phase, cover, fall, hour: h, rise, set };
}

const SKY = {
  night: { clear: ['#0E1631', '#1F2C55'], partly: ['#111A33', '#27324F'], cloudy: ['#1A2130', '#2C3443'] },
  dawn: { clear: ['#F2A96E', '#A9CBEB'], partly: ['#E9B48C', '#B4C7D8'], cloudy: ['#B9B3B0', '#C9CFD6'] },
  day: { clear: ['#5FAEE6', '#BFE3F7'], partly: ['#7FB6DD', '#CFE2EE'], cloudy: ['#A3AFBB', '#CDD5DC'] },
  dusk: { clear: ['#5C5E9E', '#F0A06E'], partly: ['#6D6A93', '#D9A886'], cloudy: ['#6E7383', '#AFA9A8'] },
};

function cloud(x, y, s, cls) {
  return `<g class="sc-cloud ${cls}" transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="0" rx="18" ry="9"/><ellipse cx="-12" cy="3" rx="12" ry="7"/><ellipse cx="13" cy="3" rx="13" ry="7"/><ellipse cx="2" cy="-6" rx="11" ry="8"/></g>`;
}

// Wo steht die Sonne im Fensterausschnitt? Nach Fensterseite und Uhrzeit.
function sunPos(dir, sky, wx, wy, ww, wh) {
  if (sky.phase === 'night' || sky.cover === 'cloudy') return null;
  const t = (sky.hour - sky.rise) / Math.max(1, sky.set - sky.rise); // 0 Aufgang … 1 Untergang
  let vis = false;
  let fx = 0.5;
  if (dir === 'Osten') { vis = t < 0.5; fx = 0.25 + t; }
  else if (dir === 'Westen') { vis = t > 0.5; fx = t - 0.25; }
  else if (dir === 'Süden') { vis = t > 0.2 && t < 0.8; fx = (t - 0.2) / 0.6; }
  else if (!dir) { vis = t > 0.3 && t < 0.7; fx = (t - 0.3) / 0.4; }
  if (!vis) return null;
  const arc = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
  return { x: wx + 18 + fx * (ww - 36), y: wy + wh * (0.75 - 0.5 * arc) };
}

const DIR_LABEL = { Süden: 'Südfenster', Westen: 'Westfenster', Osten: 'Ostfenster', Norden: 'Nordfenster' };

function mainDir(items) {
  const count = new Map();
  for (const { p } of items) {
    const d = p.context?.windowDir;
    if (d) count.set(d, (count.get(d) || 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

let uid = 0;

// items: [{ p, sp, st, figure }] – figure ist das SVG der Pflanzenfigur
export function sceneSection(room, items, today, now = new Date()) {
  const n = items.length;
  const slot = 66;
  const W = Math.max(340, 44 + n * slot);
  const dir = mainDir(items);
  const sky = skyState(now, Weather.day(today));
  const id = `sc${uid += 1}`;
  const [top, bottom] = SKY[sky.phase][sky.cover];
  const wx = 26;
  const wy = 14;
  const ww = W - 52;
  const wh = 128;
  const sillY = wy + wh + 8;
  const H = sillY + 50;
  const sun = sunPos(dir, sky, wx, wy, ww, wh);
  const night = sky.phase === 'night';

  const parts = [];
  // Himmel
  parts.push(`<defs>
    <linearGradient id="${id}-sky" gradientUnits="userSpaceOnUse" x1="0" y1="${wy}" x2="0" y2="${wy + wh}"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
    <clipPath id="${id}-win"><rect x="${wx}" y="${wy}" width="${ww}" height="${wh}" rx="4"/></clipPath>
  </defs>`);
  parts.push(`<rect class="sc-wall ${night ? 'is-night' : ''}" x="0" y="0" width="${W}" height="${H}"/>`);
  const inner = [`<rect x="${wx}" y="${wy}" width="${ww}" height="${wh}" fill="url(#${id}-sky)"/>`];
  if (night && sky.cover !== 'cloudy') {
    for (let i = 0; i < Math.round(ww / 18); i += 1) {
      const sx = wx + ((i * 47) % ww);
      const sy = wy + 8 + ((i * 29) % (wh * 0.6));
      inner.push(`<circle class="sc-star" cx="${sx}" cy="${sy}" r="${(i % 3) * 0.4 + 0.7}"/>`);
    }
    inner.push(`<g class="sc-moon"><circle cx="${wx + ww - 34}" cy="${wy + 30}" r="11"/><circle class="sc-moon-cut" cx="${wx + ww - 29}" cy="${wy + 26}" r="9" fill="url(#${id}-sky)"/></g>`);
  }
  if (sun) inner.push(`<circle class="sc-sun-glow" cx="${sun.x.toFixed(1)}" cy="${sun.y.toFixed(1)}" r="20"/><circle class="sc-sun" cx="${sun.x.toFixed(1)}" cy="${sun.y.toFixed(1)}" r="11"/>`);
  // Häuser gegenüber, ganz unten im Fenster
  const roofs = [];
  for (let x = wx - 10; x < wx + ww; x += 46) roofs.push(`<path d="M${x} ${wy + wh} V${wy + wh - 22} l14 -10 l14 10 V${wy + wh} Z"/><rect x="${x + 30}" y="${wy + wh - 16}" width="14" height="16"/>`);
  inner.push(`<g class="sc-town ${night ? 'is-night' : ''}">${roofs.join('')}</g>`);
  if (night) for (let x = wx + 4; x < wx + ww; x += 46) inner.push(`<rect class="sc-lit" x="${x + 9}" y="${wy + wh - 15}" width="4" height="4"/>`);
  const clouds = sky.cover === 'clear' ? 1 : sky.cover === 'partly' ? 2 : 4;
  for (let i = 0; i < clouds; i += 1) {
    inner.push(cloud(wx + 30 + ((i * 97 + 20) % Math.max(40, ww - 60)), wy + 22 + (i % 2) * 22, 0.9 + (i % 3) * 0.25, sky.cover === 'cloudy' || sky.fall ? 'is-grey' : ''));
  }
  if (sky.fall === 'rain') {
    const drops = [];
    for (let i = 0; i < Math.round(ww / 9); i += 1) {
      const x = wx + ((i * 37) % ww);
      const y = wy + ((i * 53) % wh);
      drops.push(`<line x1="${x}" y1="${y}" x2="${x - 3}" y2="${y + 9}" style="animation-delay:${-(i % 7) * 0.13}s"/>`);
    }
    inner.push(`<g class="sc-rain">${drops.join('')}</g>`);
  }
  if (sky.fall === 'snow') {
    const flakes = [];
    for (let i = 0; i < Math.round(ww / 11); i += 1) {
      const x = wx + ((i * 41) % ww);
      const y = wy + ((i * 61) % wh);
      flakes.push(`<circle cx="${x}" cy="${y}" r="${1.2 + (i % 3) * 0.5}" style="animation-delay:${-(i % 9) * 0.7}s"/>`);
    }
    inner.push(`<g class="sc-snow">${flakes.join('')}</g>`);
  }
  parts.push(`<g clip-path="url(#${id}-win)">${inner.join('')}</g>`);
  // Fensterrahmen mit Sprossen
  parts.push(`<g class="sc-frame">
    <rect x="${wx - 6}" y="${wy - 6}" width="${ww + 12}" height="${wh + 12}" rx="6" fill="none" stroke-width="8"/>
    <line x1="${wx + ww / 2}" y1="${wy}" x2="${wx + ww / 2}" y2="${wy + wh}" stroke-width="5"/>
    <line x1="${wx}" y1="${wy + wh * 0.42}" x2="${wx + ww}" y2="${wy + wh * 0.42}" stroke-width="5"/>
  </g>`);
  if (sun && !night) parts.push(`<path class="sc-beam" d="M${wx + 10} ${wy + wh} L${wx + ww - 10} ${wy + wh} L${wx + ww + 10} ${sillY + 40} L${wx - 10} ${sillY + 40} Z"/>`);
  // Fensterbank
  parts.push(`<rect class="sc-sill" x="8" y="${sillY}" width="${W - 16}" height="12" rx="3"/><rect class="sc-sill-edge" x="8" y="${sillY + 12}" width="${W - 16}" height="5" rx="2"/>`);

  // Pflanzen
  const fig = 70;
  const span = W - 44;
  items.forEach((it, i) => {
    const cx = 22 + span * ((i + 0.5) / n);
    const x = cx - fig / 2;
    const y = sillY - fig * 0.94 + 1;
    const svg = it.figure.replace('<svg ', `<svg x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${fig}" height="${fig}" `);
    const st = it.st.state;
    const badge = st === 'overdue' || st === 'today'
      ? `<g class="sc-need is-${st}" transform="translate(${(cx + 18).toFixed(1)} ${(y + 8).toFixed(1)})"><circle r="9"/><path d="M0 -5c2.2 2.8 3.4 4.6 3.4 6.2a3.4 3.4 0 0 1-6.8 0c0-1.6 1.2-3.4 3.4-6.2z"/></g>` : '';
    const name = it.p.name.length > 11 ? `${it.p.name.slice(0, 10)}…` : it.p.name;
    parts.push(`<a href="#/plant/${esc(it.p.id)}" class="sc-plant" aria-label="${esc(`${it.p.name}: ${it.label}`)}">
      <rect class="sc-hit" x="${x.toFixed(1)}" y="${(y - 6).toFixed(1)}" width="${fig}" height="${(fig + 40).toFixed(1)}" fill="transparent"/>
      ${svg}${badge}
      <text class="sc-name" x="${cx.toFixed(1)}" y="${sillY + 34}">${esc(name)}</text>
    </a>`);
  });

  const wide = W > 360;
  const what = { night: 'Nacht', dawn: 'Morgen', day: 'Tag', dusk: 'Abend' }[sky.phase];
  const weatherWord = sky.fall === 'snow' ? 'Schnee' : sky.fall === 'rain' ? 'Regen' : { clear: 'sonnig', partly: 'wolkig', cloudy: 'bedeckt' }[sky.cover];
  return `<section class="scene">
    <h2 class="group-title">${esc(room)}${dir ? `<span class="scene-dir">${esc(DIR_LABEL[dir])}</span>` : ''} <span class="count">${n}</span>${Climate.badge(room)}</h2>
    <div class="scene-wrap ${wide ? 'is-wide' : ''}">
      <svg class="scene-svg ${night ? 'is-night' : ''}" viewBox="0 0 ${W} ${H}" ${wide ? `style="width:${W}px"` : ''} role="group" aria-label="${esc(`${room}: ${what}, ${Weather.hasData() ? weatherWord : 'ohne Wetterdaten'}`)}">${parts.join('')}</svg>
    </div>
  </section>`;
}
