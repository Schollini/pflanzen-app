// Wo steht die Pflanze auf dem Foto? Damit schneiden Rahmen um die Pflanze herum zu statt um die Bildmitte.
// Läuft auf dem iPhone, ohne KI: sucht im kleinen Vorschaubild die grünen Bereiche (Blätter).
// Ergebnis je Foto: [x, y] in Prozent, 0 = nichts Eindeutiges gefunden (dann Bildmitte).
import { db, onChange } from './db.js';

const META = 'photo-focus';
const V = 1;
let map = {};
let loaded = null;
let running = null;
let timer = null;

export function ready() {
  if (!loaded) loaded = db.get('meta', META).then((rec) => { map = rec && rec.v === V ? rec.map || {} : {}; }).catch(() => {});
  return loaded;
}

export const get = (id) => (id && Array.isArray(map[id]) ? map[id] : null);
export const css = (f) => {
  if (!Array.isArray(f) || f.length < 2) return '';
  const x = Number(f[0]);
  const y = Number(f[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return '';
  return `object-position:${Math.max(0, Math.min(100, Math.round(x)))}% ${Math.max(0, Math.min(100, Math.round(y)))}%`;
};
export const style = (id) => (get(id) ? ` style="${css(get(id))}"` : '');

export async function compute(blob) {
  const bmp = await createImageBitmap(blob);
  const S = 72;
  const sc = S / Math.max(bmp.width, bmp.height);
  const w = Math.max(1, Math.round(bmp.width * sc));
  const h = Math.max(1, Math.round(bmp.height * sc));
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const d = ctx.getImageData(0, 0, w, h).data;
  const xs = [];
  const ys = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const r = d[i]; const g = d[i + 1]; const b = d[i + 2];
      const mx = Math.max(r, g, b); const mn = Math.min(r, g, b);
      if (mx < 28 || mx - mn < 0.16 * mx) continue; // zu dunkel oder grau
      let hue;
      if (mx === r) hue = 60 * (((g - b) / (mx - mn)) % 6);
      else if (mx === g) hue = 60 * ((b - r) / (mx - mn) + 2);
      else hue = 60 * ((r - g) / (mx - mn) + 4);
      if (hue < 0) hue += 360;
      if (hue >= 55 && hue <= 175) { xs.push(x); ys.push(y); }
    }
  }
  if (xs.length < 0.03 * w * h) return 0;
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))];
  const fx = (q(xs, 0.1) + q(xs, 0.9) + 1) / 2 / w;
  const fy = (q(ys, 0.1) + q(ys, 0.9) + 1) / 2 / h;
  return [Math.round(fx * 100), Math.round(fy * 100)];
}

const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 300 }) : setTimeout(r, 16)));

// Fehlende Fotos nachrechnen, gelöschte vergessen; ein einziger Schreibvorgang am Ende
export function ensure() {
  if (running) return running;
  running = (async () => {
    await ready();
    const photos = await db.all('photos');
    const ids = new Set(photos.map((p) => p.id));
    let changed = false;
    for (const k of Object.keys(map)) if (!ids.has(k)) { delete map[k]; changed = true; }
    for (const p of photos) {
      if (p.id in map || !(p.thumb || p.full)) continue;
      try { map[p.id] = await compute(p.thumb || p.full); } catch { map[p.id] = 0; }
      changed = true;
      await idle();
    }
    if (changed) await db.put('meta', { id: META, v: V, map });
  })().catch(() => {}).finally(() => { running = null; });
  return running;
}

export function install() {
  onChange((store) => {
    if (store !== 'photos') return;
    clearTimeout(timer);
    timer = setTimeout(ensure, 800);
  });
  setTimeout(ensure, 1500);
}
