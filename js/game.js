// Spiel-Elemente: mitwachsende Pflanzenfiguren, Profilrahmen und Titel.
// Die Figur zeichnet sich aus Level, Gesundheit und Art, immer gleich für dieselbe Pflanze.

// ---------- Zufall mit festem Startwert, damit jede Pflanze ihre eigene, gleichbleibende Figur hat

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed) {
  let a = seed || 1;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Blattform nach Art
const KIND_WORDS = [
  ['long', ['palm', 'palme', 'dracaena', 'drachen', 'yucca', 'strelitz', 'sansevieria', 'bogenhanf', 'chlorophytum', 'grünlilie', 'trachycarpus', 'aloe', 'gras']],
  ['heart', ['monstera', 'fensterblatt', 'philodendron', 'pothos', 'epipremnum', 'efeutute', 'alocasia', 'anthurium', 'colocasia']],
  ['round', ['pilea', 'ufopflanze', 'peperomia', 'crassula', 'geldbaum', 'pfennigbaum', 'calathea', 'maranta', 'korbmarante']],
  ['spiky', ['kaktus', 'cactus', 'opuntia', 'echeveria', 'sukkulent', 'haworthia', 'agave']],
];
export function leafKind(species) {
  const text = `${species?.name || ''} ${species?.scientificName || ''}`.toLowerCase();
  for (const [kind, words] of KIND_WORDS) if (words.some((w) => text.includes(w))) return kind;
  return ['oval', 'oval', 'round', 'heart'][hashStr(text || 'x') % 4];
}

function leafPath(kind, L, W) {
  const f = (n) => n.toFixed(1);
  if (kind === 'long') {
    const w = W * 0.5; const l = L * 1.35;
    return `M0 0 C${f(w)} ${f(-l * 0.25)} ${f(w * 0.9)} ${f(-l * 0.7)} 0 ${f(-l)} C${f(-w * 0.9)} ${f(-l * 0.7)} ${f(-w)} ${f(-l * 0.25)} 0 0Z`;
  }
  if (kind === 'heart') {
    const w = W * 1.35; const l = L * 0.95;
    return `M0 0 C${f(w * 0.6)} ${f(-l * 0.05)} ${f(w)} ${f(-l * 0.55)} ${f(w * 0.35)} ${f(-l * 0.95)} C${f(w * 0.15)} ${f(-l * 1.05)} 0 ${f(-l * 0.9)} 0 ${f(-l * 0.82)} C0 ${f(-l * 0.9)} ${f(-w * 0.15)} ${f(-l * 1.05)} ${f(-w * 0.35)} ${f(-l * 0.95)} C${f(-w)} ${f(-l * 0.55)} ${f(-w * 0.6)} ${f(-l * 0.05)} 0 0Z`;
  }
  if (kind === 'round') {
    const r = W * 1.15;
    return `M0 0 C${f(r * 1.5)} ${f(-r * 0.2)} ${f(r * 1.3)} ${f(-r * 2.1)} 0 ${f(-r * 2.1)} C${f(-r * 1.3)} ${f(-r * 2.1)} ${f(-r * 1.5)} ${f(-r * 0.2)} 0 0Z`;
  }
  if (kind === 'spiky') {
    const w = W * 0.85; const l = L * 0.9;
    return `M0 0 C${f(w)} ${f(-l * 0.2)} ${f(w * 0.8)} ${f(-l * 0.8)} 0 ${f(-l)} C${f(-w * 0.8)} ${f(-l * 0.8)} ${f(-w)} ${f(-l * 0.2)} 0 0Z`;
  }
  return `M0 0 C${f(W)} ${f(-L * 0.3)} ${f(W)} ${f(-L * 0.78)} 0 ${f(-L)} C${f(-W)} ${f(-L * 0.78)} ${f(-W)} ${f(-L * 0.3)} 0 0Z`;
}

const escAttr = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// level: ab 1; mood: 'gut' | 'mittel' | 'kritisch'
export function plantFigure({ level = 1, mood = 'gut', seed = 'x', kind = 'oval', label = '' } = {}) {
  const rand = rng(hashStr(String(seed)));
  const lv = Math.max(1, Math.min(Number(level) || 1, 12));
  const safeMood = ['gut', 'mittel', 'kritisch'].includes(mood) ? mood : 'gut';
  const safeKind = ['oval', 'long', 'heart', 'round', 'spiky'].includes(kind) ? kind : 'oval';
  const sick = safeMood === 'mittel';
  const bad = safeMood === 'kritisch';
  const height = Math.min(54, 10 + lv * 4.4);
  const baseY = 70;
  const leafLen = Math.min(23, 8 + lv * 1.5);
  const leafW = leafLen * 0.42;
  const out = [];

  const stems = [{ x: 50, sway: (rand() - 0.5) * 8, h: height, n: lv === 1 ? 2 : Math.min(2 + lv, 11) }];
  if (lv >= 4) stems.push({ x: 43, sway: -6 - rand() * 4, h: height * 0.62, n: Math.min(lv - 1, 6) });
  if (lv >= 7) stems.push({ x: 57, sway: 6 + rand() * 4, h: height * 0.75, n: Math.min(lv - 3, 6) });

  const leaves = [];
  const flowers = [];
  for (const s of stems) {
    const topX = s.x + s.sway;
    const topY = baseY - s.h;
    const cx = s.x + s.sway * 0.2;
    const cy = baseY - s.h * 0.55;
    out.push(`<path class="fig-stem" d="M${s.x} ${baseY} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${topX.toFixed(1)} ${topY.toFixed(1)}"/>`);
    for (let i = 0; i < s.n; i += 1) {
      const t = s.n === 1 ? 1 : 0.28 + (i / (s.n - 1)) * 0.72;
      // Punkt auf der Kurve
      const u = 1 - t;
      const px = u * u * s.x + 2 * u * t * cx + t * t * topX;
      const py = u * u * baseY + 2 * u * t * cy + t * t * topY;
      const side = i % 2 === 0 ? 1 : -1;
      const top = i === s.n - 1 && s === stems[0];
      let ang = top ? (rand() - 0.5) * 14 : side * (38 + rand() * 22 - t * 10);
      if (sick) ang = top ? side * 35 : side * (100 + rand() * 18);
      if (bad) ang = top ? side * 70 : side * (118 + rand() * 16);
      const size = (0.7 + t * 0.45) * (top ? 1.08 : 1);
      const cls = bad && rand() < 0.45 ? 'fig-leaf is-dead' : (sick || bad) ? 'fig-leaf is-sick' : (i % 3 === 1 ? 'fig-leaf is-light' : 'fig-leaf');
      leaves.push(`<path class="${cls}" transform="translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${ang.toFixed(0)})" d="${leafPath(safeKind, leafLen * size, leafW * size)}"/>`);
    }
    if (lv >= 6 && !sick && !bad && s === stems[0]) flowers.push([topX, topY - 3]);
    if (lv >= 9 && !sick && !bad && s !== stems[0]) flowers.push([topX, topY - 2]);
  }
  out.push(...leaves);
  for (const [fx, fy] of flowers) {
    const petals = [0, 72, 144, 216, 288].map((a) => `<ellipse class="fig-petal" cx="${fx.toFixed(1)}" cy="${(fy - 3.2).toFixed(1)}" rx="2.2" ry="3.4" transform="rotate(${a} ${fx.toFixed(1)} ${fy.toFixed(1)})"/>`).join('');
    out.push(`<g>${petals}<circle class="fig-heart" cx="${fx.toFixed(1)}" cy="${fy.toFixed(1)}" r="1.9"/></g>`);
  }
  if (lv >= 10 && !sick && !bad) {
    out.push('<path class="fig-spark" d="M80 18l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6z"/><path class="fig-spark" d="M20 30l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z"/>');
  }

  const pot = `<path class="fig-pot" d="M31 72h38l-4.5 22h-29z"/><rect class="fig-rim" x="28" y="67" width="44" height="7" rx="2"/><ellipse class="fig-soil" cx="50" cy="68.5" rx="19" ry="1.8"/>`;
  return `<svg class="figure mood-${safeMood}" viewBox="0 0 100 100" role="img" aria-label="${escAttr(label || `Figur auf Stufe ${lv}`)}">${out.join('')}${pot}</svg>`;
}

// ---------- Rahmen fürs Profilbild

export const FRAMES = [
  { id: 'schlicht', name: 'Schlicht', hint: 'Von Anfang an', need: (c) => true },
  { id: 'blatt', name: 'Blattkranz', hint: 'Stufe 2', need: (c) => c.level >= 2 },
  { id: 'wasser', name: 'Wasser', hint: 'Stufe 3', need: (c) => c.level >= 3 },
  { id: 'gold', name: 'Gold', hint: 'Stufe 4', need: (c) => c.level >= 4 },
  { id: 'ranke', name: 'Ranke', hint: 'Stufe 5', need: (c) => c.level >= 5 },
  { id: 'dschungel', name: 'Dschungel', hint: 'Stufe 6', need: (c) => c.level >= 6 },
  { id: 'frost', name: 'Frost', hint: 'Abzeichen Winterfest', need: (c) => c.badges.has('winterfest') },
  { id: 'flamme', name: 'Flamme', hint: '8 Wochen Serie', need: (c) => c.bestStreak >= 8 },
  { id: 'bluete', name: 'Blüte', hint: 'Verstecktes Abzeichen', need: (c) => c.badges.has('bluetezeit'), secret: true },
];

// Kleine Deko rund um den Rahmen: Blätter oder Punkte auf einem Kreis
function decor(frame) {
  const leaf = (deg, s = 1, cls = 'fd-leaf') => {
    const r = 49;
    const a = ((deg - 90) * Math.PI) / 180;
    const x = 50 + r * Math.cos(a);
    const y = 50 + r * Math.sin(a);
    return `<path class="${cls}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${deg + 60}) scale(${s})" d="M0 0 C5 -3 5 -10 0 -14 C-5 -10 -5 -3 0 0Z"/>`;
  };
  const dot = (deg, r0 = 5, cls = 'fd-dot') => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `<circle class="${cls}" cx="${(50 + 49 * Math.cos(a)).toFixed(1)}" cy="${(50 + 49 * Math.sin(a)).toFixed(1)}" r="${r0}"/>`;
  };
  let inner = '';
  if (frame === 'blatt') inner = [200, 225, 250].map((d) => leaf(d, 0.9)).join('');
  if (frame === 'ranke') inner = [150, 175, 200, 225, 250, 30, 55].map((d, i) => leaf(d, i % 2 ? 0.75 : 0.95)).join('');
  if (frame === 'dschungel') inner = [130, 160, 190, 220, 250, 280, 20, 50, 80].map((d, i) => leaf(d, i % 2 ? 0.8 : 1.05, i % 3 === 0 ? 'fd-leaf is-light' : 'fd-leaf')).join('');
  if (frame === 'frost') inner = [20, 140, 260].map((d) => dot(d, 4.2, 'fd-frost')).join('');
  if (frame === 'bluete') inner = [200, 240, 40].map((d) => `${dot(d, 6, 'fd-petal')}${dot(d, 2.4, 'fd-heart')}`).join('');
  return inner ? `<svg class="frame-decor" viewBox="-12 -12 124 124" aria-hidden="true">${inner}</svg>` : '';
}

export function framed(inner, frame = 'schlicht', size = '') {
  const f = FRAMES.some((x) => x.id === frame) ? frame : 'schlicht';
  const safeSize = ['is-strip', 'is-big', ''].includes(size) ? size : '';
  return `<span class="av-frame fr-${f} ${safeSize}">${inner}${decor(f)}</span>`;
}

// ---------- Titel

export function titleOptions(ctx) {
  // ctx: { levels: [[level, name]], level, badges: Set, speciesMasters: [{id, name}] }
  const list = [];
  for (const [lv, name] of ctx.levels) list.push({ id: `lv-${lv}`, name, hint: `Stufe ${lv}`, ok: ctx.level >= lv });
  const byBadge = [
    ['rettung', 'Pflanzenretter'],
    ['vermehrer', 'Ableger-Profi'],
    ['detektiv', 'Blattdetektiv'],
    ['sammler', 'Sammler'],
    ['routine', 'Uhrwerk'],
    ['winterfest', 'Winterheld'],
    ['nachteule', 'Nachtgärtner', true],
    ['grosseltern', 'Stammbaum-Hüter', true],
    ['bluetezeit', 'Blütenzauberer', true],
    ['dauerlaeufer', 'Dauerläufer', true],
  ];
  for (const [bid, name, secret] of byBadge) {
    const ok = ctx.badges.has(bid);
    if (secret && !ok) continue;
    list.push({ id: `b-${bid}`, name, hint: secret ? 'Verstecktes Abzeichen' : `Abzeichen ${ctx.badgeNames[bid] || ''}`.trim(), ok });
  }
  for (const sp of ctx.speciesMasters) list.push({ id: `sp-${sp.id}`, name: `${sp.name}-Flüsterer`, hint: 'Pflanze dieser Art auf Stufe 5', ok: true });
  return list;
}

// ---------- Feier-Moment: ein paar Blätter fallen über den Bildschirm
// Nur bei Aufstieg, Abzeichen und neuer Album-Karte. Bei „Bewegung reduzieren“ gar nicht.

let celebrating = false;
export function celebrate(kind = 'leaves') {
  if (celebrating) return;
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  celebrating = true;
  const layer = document.createElement('div');
  layer.className = `celebrate is-${kind}`;
  layer.setAttribute('aria-hidden', 'true');
  const shapes = ['M0 0 C6 -4 6 -12 0 -17 C-6 -12 -6 -4 0 0Z', 'M0 0 C8 -2 8 -14 0 -18 C-8 -14 -8 -2 0 0Z', 'M0 0 C4 -6 3 -13 0 -16 C-3 -13 -4 -6 0 0Z'];
  const colors = kind === 'gold' ? ['#F2C14E', '#E0A82E', '#F7DC8A', '#6DB37B'] : ['#3F8A5A', '#6DB37B', '#9FD39A', '#F0A1BC', '#F2C14E'];
  let html = '';
  for (let i = 0; i < 26; i += 1) {
    const left = Math.round(Math.random() * 100);
    const dur = (1.8 + Math.random() * 1.4).toFixed(2);
    const delay = (Math.random() * 0.6).toFixed(2);
    const rot = Math.round(Math.random() * 360);
    const spin = Math.round((Math.random() - 0.5) * 720);
    const drift = Math.round((Math.random() - 0.5) * 120);
    const scale = (0.8 + Math.random() * 0.9).toFixed(2);
    html += `<svg viewBox="-10 -20 20 22" style="left:${left}%;animation-duration:${dur}s;animation-delay:${delay}s;--rot:${rot}deg;--spin:${spin}deg;--drift:${drift}px;--scale:${scale}"><path d="${shapes[i % 3]}" fill="${colors[i % colors.length]}"/></svg>`;
  }
  layer.innerHTML = html;
  document.body.appendChild(layer);
  setTimeout(() => { layer.remove(); celebrating = false; }, 3600);
}
