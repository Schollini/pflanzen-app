// KI-Anbindung über Google Gemini. Der Schlüssel liegt nur auf diesem Gerät.
import { isWinter, todayISO, formatFull } from './dates.js';

const KEY_STORE = 'pflanzen.geminiKey';
const MODEL_STORE = 'pflanzen.geminiModel';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';

export const MODELS = [
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (empfohlen)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (neuer, öfter überlastet)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (schneller, einfacher)' },
];
export const modelName = (id) => (MODELS.find((m) => m.id === id)?.label || id).replace(/\s*\(.*\)$/, '');
export const LIGHT_OPTIONS = ['Sonnig', 'Hell, ohne direkte Sonne', 'Halbschatten', 'Schatten'];

const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* Speicher nicht verfügbar */ } },
};

export const getKey = () => store.get(KEY_STORE);
export const setKey = (v) => store.set(KEY_STORE, (v || '').trim());
export const getModel = () => store.get(MODEL_STORE) || MODELS[0].id;
export const setModel = (v) => store.set(MODEL_STORE, (v || '').trim());
export const hasKey = () => !!getKey();

export class AiError extends Error {}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new AiError('Das Foto konnte nicht gelesen werden.'));
    r.readAsDataURL(blob);
  });
}

// ---------- Antwortformat

const str = (description) => ({ type: 'string', description });
const int = (description) => ({ type: 'integer', description });
const months = (description) => ({ type: 'array', items: { type: 'integer', minimum: 1, maximum: 12 }, description });

const SCHEMA = {
  type: 'object',
  properties: {
    identification: {
      type: 'object',
      properties: {
        isPlant: { type: 'boolean', description: 'false, wenn auf dem Foto keine Pflanze zu erkennen ist' },
        commonName: str('Gebräuchlicher deutscher Name, z. B. "Fensterblatt"'),
        scientificName: str('Botanischer Name, z. B. "Monstera deliciosa"'),
        confidence: { type: 'number', minimum: 0, maximum: 1, description: 'Sicherheit der Bestimmung von 0 bis 1' },
        alternatives: {
          type: 'array',
          maxItems: 3,
          items: { type: 'object', properties: { commonName: str('Deutscher Name'), scientificName: str('Botanischer Name') }, required: ['commonName', 'scientificName'] },
          description: 'Andere mögliche Arten, falls die Bestimmung nicht ganz sicher ist',
        },
      },
      required: ['isPlant', 'commonName', 'scientificName', 'confidence', 'alternatives'],
    },
    care: {
      type: 'object',
      properties: {
        waterSummerDays: int('Typischer Gießabstand der Art in Tagen von April bis September'),
        waterWinterDays: int('Typischer Gießabstand der Art in Tagen von Oktober bis März'),
        plantWaterSummerDays: int('Gießabstand in Tagen für genau diese Pflanze an ihrem Standort und in ihrem Topf, Sommer'),
        plantWaterWinterDays: int('Gießabstand in Tagen für genau diese Pflanze an ihrem Standort und in ihrem Topf, Winter'),
        intervalReason: str('Ein bis zwei Sätze, warum die Abstände für diese Pflanze so gewählt sind'),
        waterMethod: str('Wie gießen, z. B. von oben bis Wasser unten austritt, Überschuss nach 15 Minuten abgießen'),
        waterType: str('Welches Wasser, z. B. kalkarm, zimmerwarm'),
        light: { type: 'string', enum: LIGHT_OPTIONS },
        lightDetail: str('Konkreter Standorthinweis'),
        tempMinC: int('Mindesttemperatur in Grad Celsius'),
        tempIdeal: str('Idealer Temperaturbereich, z. B. "18 bis 24 °C"'),
        humidity: str('Luftfeuchtigkeit und wie man sie erreicht'),
        soil: str('Konkrete Erdmischung mit Anteilen'),
        fertilizeMonths: months('Monate, in denen gedüngt wird'),
        fertilizeDetail: str('Welcher Dünger, wie oft, in welcher Dosierung'),
        repotMonths: months('Beste Monate zum Umtopfen'),
        repotSigns: str('Woran man erkennt, dass Umtopfen nötig ist, und wie oft'),
        propagation: str('Vermehrung: Methode und Vorgehen in Kurzform'),
        propagationMonths: months('Beste Monate für Ableger oder Stecklinge'),
        toxicity: str('Giftigkeit für Katzen, Hunde und Kinder'),
        problems: {
          type: 'array',
          maxItems: 5,
          items: { type: 'object', properties: { problem: str('Typisches Problem'), solution: str('Was hilft') }, required: ['problem', 'solution'] },
        },
        tips: str('Zwei bis drei Profi-Tipps, um das Beste aus dieser Art herauszuholen'),
      },
      required: ['waterSummerDays', 'waterWinterDays', 'plantWaterSummerDays', 'plantWaterWinterDays', 'intervalReason', 'waterMethod', 'waterType', 'light', 'lightDetail', 'tempMinC', 'tempIdeal', 'humidity', 'soil', 'fertilizeMonths', 'fertilizeDetail', 'repotMonths', 'repotSigns', 'propagation', 'propagationMonths', 'toxicity', 'problems', 'tips'],
    },
    health: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['gut', 'mittel', 'kritisch'] },
        summary: str('Ein bis zwei Sätze zum sichtbaren Zustand'),
        issues: {
          type: 'array',
          maxItems: 5,
          items: {
            type: 'object',
            properties: { problem: str('Was ist zu sehen'), cause: str('Wahrscheinliche Ursache'), action: str('Was jetzt zu tun ist') },
            required: ['problem', 'cause', 'action'],
          },
        },
        nextSteps: { type: 'array', maxItems: 4, items: { type: 'string' }, description: 'Konkrete nächste Schritte in sinnvoller Reihenfolge' },
      },
      required: ['status', 'summary', 'issues', 'nextSteps'],
    },
  },
  required: ['identification', 'care', 'health'],
};

// ---------- Anfrage

function buildPrompt(context, forcedSpecies) {
  const today = todayISO();
  const lines = [
    'Du bist ein sehr erfahrener Zimmerpflanzen-Gärtner. Der Nutzer will das Bestmögliche aus seiner Pflanze herausholen.',
    'Analysiere das Foto und antworte ausschließlich auf Deutsch im vorgegebenen JSON-Format.',
    '',
    `Heute ist der ${formatFull(today)}. Es ist ${isWinter(today) ? 'Winterhalbjahr (Oktober bis März)' : 'Sommerhalbjahr (April bis September)'}.`,
    'Die Pflanze steht in einer Wohnung in Deutschland. Im Winter ist die Heizungsluft trocken und das Licht schwach.',
    '',
    'Angaben des Nutzers zum Standort:',
    `- Fensterrichtung: ${context.windowDir || 'unbekannt'}`,
    `- Abstand zum Fenster: ${context.distance || 'unbekannt'}`,
    `- Topfgröße: ${context.potSize || 'unbekannt'}`,
    `- Topfmaterial: ${context.potMaterial || 'unbekannt'}`,
    `- Heizung: ${context.heating || 'unbekannt'}`,
    '',
  ];
  if (forcedSpecies) {
    lines.push(`Der Nutzer hat bestätigt, dass es sich um ${forcedSpecies.commonName} (${forcedSpecies.scientificName}) handelt. Verwende genau diese Art und setze confidence auf 1.`, '');
  }
  lines.push(
    'Regeln:',
    '- Bestimme die Art so genau wie möglich. Bist du unsicher, gib eine niedrige confidence an und nenne Alternativen.',
    '- waterSummerDays und waterWinterDays sind typische Werte für die Art.',
    '- plantWaterSummerDays und plantWaterWinterDays passt du an diese Pflanze an: Licht, Abstand zum Fenster, Topfgröße, Topfmaterial (Ton trocknet schneller, Selbstbewässerung langsamer), Heizungsnähe und die Größe der Pflanze auf dem Foto.',
    '- Nenne konkrete Zahlen, Monate und Mengen statt allgemeiner Aussagen.',
    '- Beim Gesundheitscheck bewertest du nur, was auf dem Foto wirklich zu sehen ist. Erfinde keine Probleme.',
    '- Ist keine Pflanze zu sehen, setze isPlant auf false und fülle die übrigen Felder mit leeren Werten oder 0.',
  );
  return lines.join('\n');
}

async function call(body, signal, model = getModel()) {
  const key = getKey();
  if (!key) throw new AiError('Es ist noch kein KI-Schlüssel eingetragen. Du findest die Einstellung unter „Einstellungen“.');
  let res;
  try {
    res = await fetch(`${ENDPOINT}${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal,
    });
  } catch (ex) {
    if (ex.name === 'AbortError') throw new AiError('Die KI hat zu lange gebraucht. Versuch es noch einmal.');
    throw new AiError('Keine Verbindung zur KI. Prüf deine Internetverbindung.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* leere Antwort */ }
  if (!res.ok) {
    const msg = data?.error?.message || '';
    const friendly = explainError(res.status, msg, model);
    const err = new AiError(msg ? `${friendly}\nGoogle meldet: ${msg.slice(0, 220)}` : friendly);
    err.status = res.status;
    err.raw = msg;
    throw err;
  }
  return data;
}

function explainError(status, msg, model) {
  const m = msg.toLowerCase();
  if (m.includes('api key not valid') || m.includes('api_key_invalid') || status === 401) return 'Der KI-Schlüssel ist ungültig. Prüf ihn unter „Einstellungen“.';
  if (status === 429) return 'Das kostenlose Kontingent ist gerade aufgebraucht. Versuch es in ein paar Minuten wieder oder wähl unter „Einstellungen“ ein anderes Modell.';
  if (status === 404) return `Das Modell „${model}“ ist nicht verfügbar. Wähl unter „Einstellungen“ ein anderes Modell.`;
  if (status === 403 && m.includes('location')) return 'Die KI ist von deinem Standort aus gerade nicht erreichbar.';
  if (status === 403) return 'Der KI-Schlüssel hat keine Berechtigung. Erstell unter aistudio.google.com einen neuen Schlüssel.';
  if (status >= 500) return 'Bei Google gibt es gerade eine Störung. Versuch es gleich noch einmal.';
  return `Die KI-Anfrage ist fehlgeschlagen (${status}). ${msg}`.trim();
}

function textOf(data) {
  const cand = data?.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text) {
    const reason = cand?.finishReason || data?.promptFeedback?.blockReason;
    throw new AiError(reason === 'SAFETY' ? 'Die KI hat dieses Foto abgelehnt. Versuch ein anderes Foto.' : 'Die KI hat keine Antwort geliefert. Versuch es noch einmal.');
  }
  return text;
}

function parseJson(text) {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(clean);
  } catch {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(clean.slice(start, end + 1)); } catch { /* unten */ }
    }
    throw new AiError('Die Antwort der KI war unvollständig. Versuch es noch einmal.');
  }
}

// ---------- Werte prüfen, damit nichts Unsinniges gespeichert wird

const clampDays = (v, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= 365 ? n : fallback;
};
const monthList = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b);
const s = (v) => (typeof v === 'string' ? v.trim() : '');

function normalize(raw) {
  const id = raw?.identification || {};
  const care = raw?.care || {};
  const health = raw?.health || {};
  const summer = clampDays(care.waterSummerDays, 7);
  const winter = clampDays(care.waterWinterDays, Math.max(summer, 10));
  return {
    identification: {
      isPlant: id.isPlant !== false,
      commonName: s(id.commonName),
      scientificName: s(id.scientificName),
      confidence: Math.max(0, Math.min(1, Number(id.confidence) || 0)),
      alternatives: (Array.isArray(id.alternatives) ? id.alternatives : [])
        .map((a) => ({ commonName: s(a?.commonName), scientificName: s(a?.scientificName) }))
        .filter((a) => a.commonName || a.scientificName)
        .slice(0, 3),
    },
    care: {
      waterSummer: summer,
      waterWinter: winter,
      plantSummer: clampDays(care.plantWaterSummerDays, summer),
      plantWinter: clampDays(care.plantWaterWinterDays, winter),
      intervalReason: s(care.intervalReason),
      waterMethod: s(care.waterMethod),
      waterType: s(care.waterType),
      light: LIGHT_OPTIONS.includes(care.light) ? care.light : '',
      lightDetail: s(care.lightDetail),
      tempMinC: Number.isFinite(Number(care.tempMinC)) && care.tempMinC !== '' ? Math.round(Number(care.tempMinC)) : null,
      tempIdeal: s(care.tempIdeal),
      humidity: s(care.humidity),
      soil: s(care.soil),
      fertilizeMonths: monthList(care.fertilizeMonths),
      fertilizeDetail: s(care.fertilizeDetail),
      repotMonths: monthList(care.repotMonths),
      repotSigns: s(care.repotSigns),
      propagation: s(care.propagation),
      propagationMonths: monthList(care.propagationMonths),
      toxicity: s(care.toxicity),
      problems: (Array.isArray(care.problems) ? care.problems : [])
        .map((p) => ({ problem: s(p?.problem), solution: s(p?.solution) }))
        .filter((p) => p.problem)
        .slice(0, 5),
      tips: s(care.tips),
    },
    health: {
      status: ['gut', 'mittel', 'kritisch'].includes(health.status) ? health.status : 'mittel',
      summary: s(health.summary),
      issues: (Array.isArray(health.issues) ? health.issues : [])
        .map((i) => ({ problem: s(i?.problem), cause: s(i?.cause), action: s(i?.action) }))
        .filter((i) => i.problem)
        .slice(0, 5),
      nextSteps: (Array.isArray(health.nextSteps) ? health.nextSteps : []).map(s).filter(Boolean).slice(0, 4),
    },
  };
}

// ---------- Wiederholen und auf andere Modelle ausweichen

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new AiError('Die KI hat zu lange gebraucht. Versuch es noch einmal.')); }, { once: true });
  });
}

const retryable = (ex) => ex instanceof AiError && (ex.status >= 500 || ex.status === 429 || ex.status === 404);

// Versucht das gewählte Modell (bei Serverfehler zweimal), danach die anderen Modelle.
async function withFallback(run, signal) {
  const first = getModel();
  const order = [first, ...MODELS.map((m) => m.id).filter((id) => id !== first)];
  let lastErr;
  for (const model of order) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const data = await run(model);
        return { data, model, fallback: model !== first, requested: first };
      } catch (ex) {
        lastErr = ex;
        if (!retryable(ex)) throw ex;
        if (ex.status === 404 || ex.status === 429) break;
        if (attempt === 0) await sleep(2500, signal);
      }
    }
  }
  if (lastErr instanceof AiError && order.length > 1) {
    lastErr.message = `Keines der KI-Modelle hat geantwortet. ${lastErr.message}`;
  }
  throw lastErr;
}

// ---------- Öffentliche Funktionen

export async function analyzePlant(photoBlob, context = {}, forcedSpecies = null) {
  const data64 = await blobToBase64(photoBlob);
  const prompt = buildPrompt(context, forcedSpecies);
  const parts = [{ inline_data: { mime_type: 'image/jpeg', data: data64 } }, { text: prompt }];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 150000);
  const runModel = async (model) => {
    try {
      return await call({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA, temperature: 0.4 },
      }, controller.signal, model);
    } catch (ex) {
      // Falls das Modell das Schema-Feld nicht kennt: Schema als Text mitgeben.
      if (!(ex instanceof AiError) || ex.status !== 400) throw ex;
      const withSchema = [parts[0], { text: `${prompt}\n\nAntworte nur mit JSON nach diesem Schema:\n${JSON.stringify(SCHEMA)}` }];
      return call({
        contents: [{ role: 'user', parts: withSchema }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
      }, controller.signal, model);
    }
  };
  try {
    const { data, model, fallback, requested } = await withFallback(runModel, controller.signal);
    const result = normalize(parseJson(textOf(data)));
    result.usedModel = model;
    result.fallbackFrom = fallback ? requested : null;
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export async function testConnection() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const out = await withFallback(
      (model) => call({ contents: [{ role: 'user', parts: [{ text: 'Antworte nur mit dem Wort: bereit' }] }] }, controller.signal, model),
      controller.signal,
    );
    textOf(out.data);
    return { model: out.model, fallbackFrom: out.fallback ? out.requested : null };
  } finally {
    clearTimeout(timer);
  }
}

export function confidenceLabel(c) {
  if (c >= 0.85) return 'sehr sicher';
  if (c >= 0.6) return 'ziemlich sicher';
  return 'unsicher';
}
