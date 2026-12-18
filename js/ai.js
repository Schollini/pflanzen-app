// KI-Anbindung über Google Gemini. Der Schlüssel liegt nur auf diesem Gerät.
import { isWinter, todayISO, formatFull, addDays } from './dates.js';
import * as Climate from './climate.js';
import * as Household from './household.js';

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

export function cleanKey(raw) {
  const s = String(raw ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00A0]/g, '')
    .trim();
  const m = s.match(/AIza[0-9A-Za-z_-]{20,}/);
  if (m) return m[0];
  return s.replace(/["'`„“‚‘«»\s]+/g, '');
}
export const looksLikeKey = (k) => /^AIza[0-9A-Za-z_-]{25,}$/.test(cleanKey(k));

export const getKey = () => cleanKey(store.get(KEY_STORE));
export const setKey = (v) => store.set(KEY_STORE, cleanKey(v));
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
        features: {
          type: 'array',
          maxItems: 6,
          items: { type: 'string' },
          description: 'ZUERST ausfüllen: 3 bis 6 sichtbare Merkmale, je wenige Wörter, z. B. Blattform, Blattrand, Aderung oder Muster, Blattunterseite, Wuchsform, Stiel, Blüte',
        },
        reasoning: str('Danach: ein bis zwei Sätze, welche Merkmale zu welcher Art passen und warum nicht zu den Alternativen'),
        isPlant: { type: 'boolean', description: 'false, wenn auf dem Foto keine Pflanze zu erkennen ist' },
        commonName: str('Gebräuchlicher deutscher Name, z. B. "Fensterblatt"'),
        scientificName: str('Botanischer Name, z. B. "Monstera deliciosa"'),
        confidence: { type: 'number', minimum: 0, maximum: 1, description: 'Sicherheit der Bestimmung von 0 bis 1' },
        alternatives: {
          type: 'array',
          maxItems: 3,
          items: { type: 'object', properties: { commonName: str('Deutscher Name'), scientificName: str('Botanischer Name'), howToTell: str('Woran man sie von der Hauptvermutung unterscheidet, wenige Wörter') }, required: ['commonName', 'scientificName'] },
          description: 'Andere mögliche Arten, falls die Bestimmung nicht ganz sicher ist',
        },
      },
      required: ['features', 'reasoning', 'isPlant', 'commonName', 'scientificName', 'confidence', 'alternatives'],
    },
    clarify: {
      type: 'object',
      description: 'Nur bei confidence unter 0.7 füllen, sonst leere Liste und leerer Text',
      properties: {
        questions: {
          type: 'array',
          maxItems: 3,
          items: {
            type: 'object',
            properties: {
              question: str('Frage, die man ohne Fachwissen durch Hinschauen oder Anfassen beantworten kann'),
              options: { type: 'array', minItems: 2, maxItems: 4, items: { type: 'string' }, description: 'Kurze Antwortmöglichkeiten' },
            },
            required: ['question', 'options'],
          },
        },
        photo: { type: 'string', enum: ['', 'leaf', 'under', 'flower'], description: 'Welches Zusatzfoto am meisten helfen würde: leaf = Blatt nah, under = Blattunterseite oder Stiel, flower = Blüte oder Frucht. Leer, wenn keins nötig oder schon vorhanden.' },
        photoReason: str('Ein kurzer Satz, was auf dem Zusatzfoto zu sehen sein soll'),
      },
      required: ['questions', 'photo', 'photoReason'],
    },
    care: {
      type: 'object',
      properties: {
        waterSummerDays: int('Typischer Gießabstand der Art in Tagen von April bis September'),
        waterWinterDays: int('Typischer Gießabstand der Art in Tagen von Oktober bis März'),
        plantWaterSummerDays: int('Gießabstand in Tagen für genau diese Pflanze an ihrem Standort und in ihrem Topf, Sommer'),
        plantWaterWinterDays: int('Gießabstand in Tagen für genau diese Pflanze an ihrem Standort und in ihrem Topf, Winter'),
        intervalReason: str('Ein kurzer Satz, warum die Abstände für diese Pflanze so gewählt sind'),
        plantWaterMlSummer: int('Wassermenge in Millilitern pro Gießgang für genau diese Pflanze in ihrem Topf, Sommer'),
        plantWaterMlWinter: int('Wassermenge in Millilitern pro Gießgang für genau diese Pflanze in ihrem Topf, Winter'),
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
          maxItems: 3,
          items: { type: 'object', properties: { problem: str('Typisches Problem'), solution: str('Was hilft') }, required: ['problem', 'solution'] },
        },
        tips: str('Ein bis zwei Profi-Tipps in kurzen Sätzen'),
        keyPoints: {
          type: 'array',
          maxItems: 3,
          description: 'Die drei wichtigsten Pflegeregeln für Einsteiger, für genau diese Pflanze an ihrem Platz. Je ein kurzer Satz mit höchstens 8 Wörtern, einfache Worte, keine Gießabstände in Tagen. Z. B. "Nur kalkarmes, zimmerwarmes Wasser nehmen." oder "Nicht direkt an die Heizung stellen."',
          items: { type: 'string' },
        },
        fertilizePauseUntil: str('Datum JJJJ-MM-TT, bis zu dem nach dem Umtopfen nicht gedüngt wird, sonst leer'),
        short: {
          type: 'object',
          description: 'Kurzfassungen mit höchstens 5 Wörtern für die Übersicht',
          properties: {
            water: str('z. B. "Erde 2 cm antrocknen lassen"'),
            light: str('z. B. "Hell, keine Mittagssonne"'),
            temp: str('z. B. "18 bis 24 °C"'),
            humidity: str('z. B. "Hoch, ab 60 %"'),
            soil: str('z. B. "Erde, Rinde, Perlite"'),
            fertilize: str('z. B. "Alle 2 Wochen, halbe Dosis"'),
            repot: str('z. B. "Alle 2 Jahre"'),
            propagation: str('z. B. "Kopfsteckling in Wasser"'),
            toxicity: str('z. B. "Giftig für Katzen"'),
          },
          required: ['water', 'light', 'temp', 'humidity', 'soil', 'fertilize', 'repot', 'propagation', 'toxicity'],
        },
      },
      required: ['waterSummerDays', 'waterWinterDays', 'plantWaterSummerDays', 'plantWaterWinterDays', 'intervalReason', 'waterMethod', 'waterType', 'light', 'lightDetail', 'tempMinC', 'tempIdeal', 'humidity', 'soil', 'fertilizeMonths', 'fertilizeDetail', 'repotMonths', 'repotSigns', 'propagation', 'propagationMonths', 'toxicity', 'problems', 'tips', 'keyPoints', 'short'],
    },
    health: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['gut', 'mittel', 'kritisch'] },
        summary: str('Ein kurzer Satz zum sichtbaren Zustand'),
        issues: {
          type: 'array',
          maxItems: 3,
          items: {
            type: 'object',
            properties: { problem: str('Was ist zu sehen'), cause: str('Wahrscheinliche Ursache'), action: str('Was jetzt zu tun ist') },
            required: ['problem', 'cause', 'action'],
          },
        },
        nextSteps: { type: 'array', maxItems: 3, items: { type: 'string' }, description: 'Höchstens drei konkrete nächste Schritte, je ein kurzer Satz' },
      },
      required: ['status', 'summary', 'issues', 'nextSteps'],
    },
  },
  required: ['identification', 'clarify', 'care', 'health'],
};

// ---------- Anfrage

function buildPrompt(context, forcedSpecies, { noPhoto = false, photoLabels = [], answers = [], previous = null } = {}) {
  const today = todayISO();
  const lines = [
    'Du bist ein sehr erfahrener Zimmerpflanzen-Gärtner. Der Nutzer will das Bestmögliche aus seiner Pflanze herausholen.',
    noPhoto
      ? 'Es gibt kein Foto. Erstelle das Pflegeprofil für die unten festgelegte Art und antworte ausschließlich auf Deutsch im vorgegebenen JSON-Format.'
      : photoLabels.length > 1
        ? `Analysiere die ${photoLabels.length} Fotos derselben Pflanze (${photoLabels.join(', ')}) und antworte ausschließlich auf Deutsch im vorgegebenen JSON-Format. Nutze die Nahaufnahmen vor allem für die Bestimmung, das Foto der ganzen Pflanze für Größe, Zustand und Gesundheitscheck.`
        : 'Analysiere das Foto und antworte ausschließlich auf Deutsch im vorgegebenen JSON-Format.',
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
    `- Zuletzt umgetopft: ${context.repotted || 'unbekannt'}`,
    ...(context.soil ? [`- Aktuelle Erde: ${context.soil}`] : []),
    '',
  ];
  if (forcedSpecies && noPhoto) {
    const given = forcedSpecies.typed ? forcedSpecies.commonName : `${forcedSpecies.commonName} (${forcedSpecies.scientificName})`;
    lines.push(
      `Die Art ist vom Nutzer festgelegt: „${given}“. Bestimme keine andere Art.`,
      'Trag bei commonName den gebräuchlichen deutschen Namen und bei scientificName den korrekten botanischen Namen genau dieser Art ein. Korrigiere nur Schreibfehler. Wurde die Gattung umbenannt, nimm den im Handel bekannten Namen, z. B. Calathea statt Goeppertia.',
      'Setze isPlant auf true, confidence auf 1 und alternatives auf eine leere Liste.',
      '',
    );
  } else if (forcedSpecies?.typed) {
    lines.push(`Der Nutzer hat die Art selbst angegeben: „${forcedSpecies.commonName}“. Das Foto zeigt diese Pflanze. Verwende genau diese Art, ergänze den gebräuchlichen deutschen und den korrekten botanischen Namen (korrigiere Schreibfehler) und setze confidence auf 1. Gib keine Alternativen an.`, '');
  } else if (forcedSpecies) {
    lines.push(`Der Nutzer hat bestätigt, dass es sich um ${forcedSpecies.commonName} (${forcedSpecies.scientificName}) handelt. Verwende genau diese Art und setze confidence auf 1.`, '');
  }
  if (noPhoto) {
    lines.push(
      'Regeln:',
      '- waterSummerDays und waterWinterDays sind typische Werte für die Art.',
      '- plantWaterSummerDays und plantWaterWinterDays passt du an die Standortangaben an: Licht, Abstand zum Fenster, Topfgröße, Topfmaterial (Ton trocknet schneller, Selbstbewässerung langsamer) und Heizungsnähe.',
      '- plantWaterMlSummer und plantWaterMlWinter: Wassermenge pro Gießgang in Millilitern, passend zu Topfgröße, Topfmaterial, Art und Pflanzengröße. Faustregel: etwa ein Fünftel bis ein Viertel des Topfvolumens, Sukkulenten deutlich weniger. Runde auf 50 ml.',
      '- Nenne konkrete Zahlen, Monate und Mengen statt allgemeiner Aussagen.',
      '- Schreib knapp: höchstens zwei kurze Sätze pro Textfeld, keine Wiederholungen. Die Felder in short haben höchstens 5 Wörter.',
      '- Wurde die Pflanze kürzlich umgetopft, setze fertilizePauseUntil auf das Datum, bis zu dem nicht gedüngt werden soll, sonst auf einen leeren Text.',
    );
    return lines.join('\n');
  }
  if (previous) {
    const alts = (previous.alternatives || []).map((a) => a.commonName || a.scientificName).filter(Boolean);
    lines.push(`Deine erste Vermutung war ${previous.commonName || previous.scientificName}${alts.length ? `, als Alternativen kamen ${alts.join(', ')} infrage` : ''}. Du warst unsicher und hast nachgefragt.`);
  }
  if (answers?.length) {
    lines.push('Antworten des Nutzers auf deine Rückfragen:', ...answers.map((a) => `- ${a.question} Antwort: ${a.answer}`));
  }
  if (previous || answers?.length) lines.push('Bestimme die Art jetzt neu und berücksichtige diese Angaben. Stelle keine weiteren Rückfragen: lass clarify.questions leer und clarify.photo leer.', '');
  lines.push(
    'Regeln:',
    '- Fülle zuerst identification.features mit den Merkmalen, die du wirklich siehst, dann reasoning, erst danach legst du dich auf die Art fest.',
    '- Bestimme die Art so genau wie möglich. Bist du unsicher, gib eine niedrige confidence an und nenne Alternativen mit howToTell.',
    '- Liegt confidence unter 0.7, stelle in clarify.questions 1 bis 3 Fragen, die genau zwischen deinen Kandidaten unterscheiden und die man ohne Fachwissen durch Hinschauen, Anfassen oder Riechen beantworten kann. Setze clarify.photo auf das Zusatzfoto, das am meisten helfen würde und noch fehlt. Bei confidence ab 0.7 lass beides leer.',
    '- waterSummerDays und waterWinterDays sind typische Werte für die Art.',
    '- plantWaterSummerDays und plantWaterWinterDays passt du an diese Pflanze an: Licht, Abstand zum Fenster, Topfgröße, Topfmaterial (Ton trocknet schneller, Selbstbewässerung langsamer), Heizungsnähe und die Größe der Pflanze auf dem Foto.',
    '- plantWaterMlSummer und plantWaterMlWinter: Wassermenge pro Gießgang in Millilitern, passend zu Topfgröße, Topfmaterial, Art und Pflanzengröße. Faustregel: etwa ein Fünftel bis ein Viertel des Topfvolumens, Sukkulenten deutlich weniger. Runde auf 50 ml.',
    '- Nenne konkrete Zahlen, Monate und Mengen statt allgemeiner Aussagen.',
    '- Schreib knapp: höchstens zwei kurze Sätze pro Textfeld, keine Wiederholungen. Die Felder in short haben höchstens 5 Wörter.',
    '- Beim Gesundheitscheck bewertest du nur, was auf dem Foto wirklich zu sehen ist. Erfinde keine Probleme.',
    '- Wurde die Pflanze kürzlich umgetopft, berücksichtige das: frische Erde enthält Nährstoffe, die Wurzeln brauchen Ruhe, und die Gießabstände ändern sich mit Topf und Erde. Setze dann fertilizePauseUntil auf das Datum, bis zu dem nicht gedüngt werden soll, sonst auf einen leeren Text.',
    '- Ist keine Pflanze zu sehen, setze isPlant auf false und fülle die übrigen Felder mit leeren Werten oder 0.',
  );
  return lines.join('\n');
}

async function call(body, signal, model = getModel()) {
  const key = getKey();
  if (!key) throw new AiError('Es ist noch kein KI-Schlüssel eingetragen. Du findest die Einstellung unter „Einstellungen“.');
  if (!/^[\x21-\x7E]+$/.test(key)) throw new AiError('Der KI-Schlüssel enthält ungültige Zeichen. Bitte kopiere ihn erneut aus Google AI Studio.');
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
// Nur gültige Daten ab heute bis in einem Jahr
function futureDate(v) {
  const str = s(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return '';
  const today = todayISO();
  return str >= today && str <= addDays(today, 366) ? str : '';
}
const normHealth = (health) => ({
  status: ['gut', 'mittel', 'kritisch'].includes(health?.status) ? health.status : 'mittel',
  summary: s(health?.summary),
  issues: (Array.isArray(health?.issues) ? health.issues : [])
    .map((i) => ({ problem: s(i?.problem), cause: s(i?.cause), action: s(i?.action) }))
    .filter((i) => i.problem)
    .slice(0, 3),
  nextSteps: (Array.isArray(health?.nextSteps) ? health.nextSteps : []).map(s).filter(Boolean).slice(0, 3),
});

// Wassermenge: plausibel zwischen 20 ml und 5 Litern, auf 10 ml gerundet, sonst leer
function mlValue(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 20 && n <= 5000 ? Math.round(n / 10) * 10 : null;
}

function normClarify(c) {
  const questions = (Array.isArray(c?.questions) ? c.questions : [])
    .map((q) => ({ question: s(q?.question), options: (Array.isArray(q?.options) ? q.options : []).map(s).filter(Boolean).slice(0, 4) }))
    .filter((q) => q.question && q.options.length >= 2)
    .slice(0, 3);
  const photo = ['leaf', 'under', 'flower'].includes(c?.photo) ? c.photo : '';
  return { questions, photo, photoReason: photo ? s(c?.photoReason) : '' };
}

function normalize(raw) {
  const id = raw?.identification || {};
  const care = raw?.care || {};
  const health = raw?.health || {};
  const summer = clampDays(care.waterSummerDays, 7);
  const winter = clampDays(care.waterWinterDays, Math.max(summer, 10));
  return {
    identification: {
      features: (Array.isArray(id.features) ? id.features : []).map(s).filter(Boolean).slice(0, 6),
      reasoning: s(id.reasoning),
      isPlant: id.isPlant !== false,
      commonName: s(id.commonName),
      scientificName: s(id.scientificName),
      confidence: Math.max(0, Math.min(1, Number(id.confidence) || 0)),
      alternatives: (Array.isArray(id.alternatives) ? id.alternatives : [])
        .map((a) => ({ commonName: s(a?.commonName), scientificName: s(a?.scientificName), howToTell: s(a?.howToTell) }))
        .filter((a) => a.commonName || a.scientificName)
        .slice(0, 3),
    },
    care: {
      waterSummer: summer,
      waterWinter: winter,
      plantSummer: clampDays(care.plantWaterSummerDays, summer),
      plantWinter: clampDays(care.plantWaterWinterDays, winter),
      intervalReason: s(care.intervalReason),
      plantMlSummer: mlValue(care.plantWaterMlSummer),
      plantMlWinter: mlValue(care.plantWaterMlWinter),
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
        .slice(0, 3),
      tips: s(care.tips),
      keyPoints: (Array.isArray(care.keyPoints) ? care.keyPoints : []).map(s).filter(Boolean).slice(0, 3).map((x) => x.slice(0, 90)),
      fertilizePauseUntil: futureDate(care.fertilizePauseUntil),
      short: Object.fromEntries(['water', 'light', 'temp', 'humidity', 'soil', 'fertilize', 'repot', 'propagation', 'toxicity']
        .map((k) => [k, s(care.short?.[k]).slice(0, 48)])),
    },
    health: normHealth(health),
    clarify: normClarify(raw?.clarify),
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

// Schickt Text (und optional ein Foto) und erwartet JSON nach Schema.
async function generateJson({ prompt, schema, photoBlob = null, photos = null, timeoutMs = 150000 }) {
  // photos: [{ blob, label }] für mehrere Bilder mit Beschriftung, sonst ein einzelnes photoBlob
  const list = photos?.length ? photos : photoBlob ? [{ blob: photoBlob, label: '' }] : [];
  const imagePart = [];
  for (const [i, ph] of list.entries()) {
    if (list.length > 1) imagePart.push({ text: `Bild ${i + 1}: ${ph.label}` });
    imagePart.push({ inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(ph.blob) } });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const runModel = async (model) => {
    try {
      return await call({
        contents: [{ role: 'user', parts: [...imagePart, { text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0.4 },
      }, controller.signal, model);
    } catch (ex) {
      // Falls das Modell das Schema-Feld nicht kennt: Schema als Text mitgeben.
      if (!(ex instanceof AiError) || ex.status !== 400) throw ex;
      return call({
        contents: [{ role: 'user', parts: [...imagePart, { text: `${prompt}\n\nAntworte nur mit JSON nach diesem Schema:\n${JSON.stringify(schema)}` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
      }, controller.signal, model);
    }
  };
  try {
    const { data, model, fallback, requested } = await withFallback(runModel, controller.signal);
    return { json: parseJson(textOf(data)), usedModel: model, fallbackFrom: fallback ? requested : null };
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzePlant(photoOrPhotos, context = {}, forcedSpecies = null, extra = {}) {
  const photos = Array.isArray(photoOrPhotos) ? photoOrPhotos : [{ blob: photoOrPhotos, label: 'Ganze Pflanze' }];
  const prompt = buildPrompt(context, forcedSpecies, { photoLabels: photos.map((p) => p.label), answers: extra.answers, previous: extra.previous });
  const out = await generateJson({ prompt, schema: SCHEMA, photos });
  const result = normalize(out.json);
  result.usedModel = out.usedModel;
  result.fallbackFrom = out.fallbackFrom;
  return result;
}

// Pflegeprofil für eine vom Nutzer festgelegte Art, bewusst ohne Foto,
// damit die KI nicht wieder auf ihre eigene Bildbestimmung zurückfällt.
const PROFILE_SCHEMA = {
  type: 'object',
  properties: {
    identification: { ...SCHEMA.properties.identification, required: ['isPlant', 'commonName', 'scientificName', 'confidence', 'alternatives'] },
    care: SCHEMA.properties.care,
  },
  required: ['identification', 'care'],
};

export async function profileForSpecies(forced, context = {}) {
  const out = await generateJson({ prompt: buildPrompt(context, forced, { noPhoto: true }), schema: PROFILE_SCHEMA });
  const result = normalize(out.json);
  const idn = result.identification;
  idn.isPlant = true;
  idn.confidence = 1;
  idn.alternatives = [];
  if (!idn.scientificName) idn.scientificName = forced.scientificName || forced.commonName;
  if (!idn.commonName) idn.commonName = forced.typed ? '' : forced.commonName;
  result.health = null;
  result.usedModel = out.usedModel;
  result.fallbackFrom = out.fallbackFrom;
  return result;
}

// ---------- Empfehlung nach einem Pflegeeintrag

const HEALTH_SCHEMA = SCHEMA.properties.health;

const ADVICE_SCHEMA = {
  type: 'object',
  properties: {
    summary: str('Ein bis zwei kurze Sätze: Was bedeutet dieser Eintrag für die Pflanze?'),
    adjustIntervals: { type: 'boolean', description: 'true, wenn sich die Gießabstände ändern sollten' },
    plantWaterSummerDays: int('Neuer oder bisheriger Gießabstand in Tagen, Sommer'),
    plantWaterWinterDays: int('Neuer oder bisheriger Gießabstand in Tagen, Winter'),
    intervalReason: str('Begründung für die Gießabstände in einem kurzen Satz'),
    fertilizePauseUntil: str('Datum JJJJ-MM-TT, bis zu dem nicht gedüngt werden soll, sonst leer'),
    aftercareUntil: str('Datum JJJJ-MM-TT, bis zu dem die Nachsorge gilt, sonst leer'),
    aftercare: {
      type: 'array',
      maxItems: 4,
      items: { type: 'object', properties: { when: str('Zeitpunkt, z. B. "Heute", "Woche 1 bis 2", "Ab Woche 4"'), task: str('Was zu tun ist, ein kurzer Satz') }, required: ['when', 'task'] },
    },
    watchFor: { type: 'array', maxItems: 3, items: { type: 'string' }, description: 'Woran man erkennt, ob es gut oder schlecht läuft, je ein kurzer Satz' },
    health: HEALTH_SCHEMA,
    trend: { type: 'string', enum: ['besser', 'gleich', 'schlechter', 'erster Check'], description: 'Entwicklung im Vergleich zum letzten Gesundheitscheck' },
  },
  required: ['summary', 'adjustIntervals', 'plantWaterSummerDays', 'plantWaterWinterDays', 'intervalReason', 'fertilizePauseUntil', 'aftercareUntil', 'aftercare', 'watchFor'],
};

const FEEL_TEXT = { feucht: 'noch feucht', richtig: 'oben trocken', trocken: 'knochentrocken' };
const EVENT_TEXT = {
  water: (e) => (e.estimated
    ? 'kein echtes Gießen: geschätzter Gießstand beim Kauf'
    : `gegossen${FEEL_TEXT[e.moisture] ? `, Erde war vorher ${FEEL_TEXT[e.moisture]}` : ''}`),
  soilcheck: (e) => `Erde geprüft: ${FEEL_TEXT[e.moisture] || 'nachgeschaut'}, nicht gegossen`,
  fertilize: (e) => `gedüngt${e.product ? ` mit ${e.product}` : ''}`,
  repot: (e) => `umgetopft${e.potSize ? `, neuer Topf ${e.potSize}` : ''}${e.potMaterial ? `, Material ${e.potMaterial}` : ''}${e.soil ? `, Erde: ${e.soil}` : ''}`,
  pest: (e) => `Schädlinge behandelt${e.pest ? `: ${e.pest}` : ''}${e.treatment ? `, Behandlung: ${e.treatment}` : ''}`,
  photo: () => 'Fortschrittsfoto',
  propagate: (e) => `Ableger genommen${e.childName ? `: ${e.childName}` : ''}`,
  stage: (e) => `Ableger-Stadium: ${e.stageLabel || e.stage || ''}`,
  clean: () => 'Blätter abgestaubt',
  bloom: () => 'Blüte entdeckt',
  move: (e) => `an einen neuen Platz umgestellt. Vorher: ${e.fromText || 'unbekannt'}. Jetzt: ${e.toText || 'unbekannt'}`,
  check: (e) => `Gesundheitscheck${e.health?.status ? `: ${e.health.status}` : ''}${e.health?.summary ? ` (${e.health.summary})` : ''}`,
};
export const describeEvent = (e) => (EVENT_TEXT[e.type] || (() => e.type))(e) + (e.note ? ` (Notiz: ${e.note})` : '');

// Frisch gekauft: Die KI soll Umzugsreaktionen nicht für Pflegefehler halten
function settleLine(plant, today) {
  const st = plant?.settle;
  if (st?.status !== 'active' || !st.start) return '';
  const days = Math.max(0, Math.round((Date.parse(today) - Date.parse(st.start)) / 86400000));
  return `Die Pflanze ist frisch gekauft (seit dem ${st.start}, also seit ${days} ${days === 1 ? 'Tag' : 'Tagen'} beim Leser) und gewöhnt sich noch ein. Einzelne gelbe oder hängende Blätter können eine normale Reaktion auf den Umzug sein.`;
}

export async function adviseCare({ plant, species, event, history = [], photoBlob = null }) {
  const today = todayISO();
  const ctx = plant.context || {};
  const lines = [
    'Du bist ein sehr erfahrener Zimmerpflanzen-Gärtner. Der Nutzer will das Bestmögliche aus seiner Pflanze herausholen.',
    'Er hat gerade einen Pflegeschritt eingetragen. Leite daraus konkrete Folgen und Empfehlungen ab. Antworte ausschließlich auf Deutsch im vorgegebenen JSON-Format.',
    '',
    `Heute ist der ${formatFull(today)} (${today}). Es ist ${isWinter(today) ? 'Winterhalbjahr (Oktober bis März)' : 'Sommerhalbjahr (April bis September)'}.`,
    'Wohnung in Deutschland, im Winter trockene Heizungsluft und wenig Licht.',
    '',
    `Pflanze: ${plant.name}, Art: ${species?.name || 'unbekannt'}${species?.scientificName ? ` (${species.scientificName})` : ''}${plant.variety ? `, Sorte ‚${plant.variety}‘` : ''}${plant.outdoor ? `, steht draußen${plant.covered ? ' unter einem Dach' : ' im Freien, Regen kommt an'}` : ''}.`,
    `Bisherige Gießabstände dieser Pflanze: Sommer alle ${plant.customSummer || species?.waterSummer || '?'} Tage, Winter alle ${plant.customWinter || species?.waterWinter || '?'} Tage.`,
    `Typische Düngemonate der Art: ${(species?.fertilizeMonths || []).join(', ') || 'unbekannt'}.`,
    `Standort: ${plant.location ? `${plant.location}, ` : ''}Fenster ${ctx.windowDir || 'unbekannt'}, ${ctx.distance || 'Abstand unbekannt'}, Topf ${ctx.potSize || 'unbekannt'}, ${ctx.potMaterial || 'Material unbekannt'}, Heizung ${ctx.heating || 'unbekannt'}.`,
    Climate.promptLine(plant),
    settleLine(plant, today),
    Household.promptLine(),
    plant.soil ? `Aktuelle Erde: ${plant.soil}.` : '',
    '',
    `Neuer Eintrag vom ${event.date}: ${describeEvent(event)}.`,
    '',
    'Bisheriger Verlauf, neueste zuerst:',
    ...(history.length ? history.slice(0, 12).map((e) => `- ${e.date}: ${describeEvent(e)}`) : ['- keine Einträge']),
    '',
    'Regeln:',
    '- Setze adjustIntervals nur auf true, wenn sich die Gießabstände wirklich ändern sollten, z. B. durch neuen Topf, andere Erde, einen neuen Platz oder einen Schädlingsbefall. Gib sonst die bisherigen Werte zurück.',
    '- Nach dem Umtopfen: Düngepause setzen, Nachsorge für die nächsten Wochen planen, normale Reaktionen wie kurz hängende Blätter erwähnen.',
    '- Nach dem Umstellen an einen neuen Platz: Die Standort-Zeile oben beschreibt schon den neuen Platz. Passe die Gießabstände an Licht und Wärme des neuen Platzes an (mehr Sonne oder Heizungsnähe: kürzer; weniger Licht: länger). Bekommt die Pflanze deutlich mehr direkte Sonne als vorher, plane eine Eingewöhnung gegen Sonnenbrand. Bekommt sie deutlich weniger Licht, sag, worauf sie reagieren kann.',
    '- Nach dem Düngen: prüfen, ob Düngen in dieser Jahreszeit sinnvoll war, und den nächsten sinnvollen Zeitpunkt nennen.',
    '- Nach einer Schädlingsbehandlung: Wiederholungen der Behandlung mit Abständen planen und Quarantäne-Hinweise geben.',
    '- Nach dem Gießen mit Foto oder bei einem Gesundheitscheck: Zustand bewerten, mit früheren Gesundheitschecks im Verlauf vergleichen und trend setzen. Prüfen, ob der Gießabstand passt: schlaffe Blätter bei trockener Erde deuten auf zu seltenes Gießen, gelbe weiche Blätter bei nasser Erde auf zu häufiges. Nachsorge nur, wenn wirklich etwas zu tun ist, sonst leer lassen.',
    '- Nenne konkrete Tage, Daten und Mengen.',
    '- Schreib knapp: kurze Sätze, keine Wiederholungen, höchstens vier Nachsorge-Schritte.',
    photoBlob ? '- Ein aktuelles Foto ist dabei. Fülle health mit einem Gesundheitscheck, nur nach dem, was zu sehen ist.' : '- Es ist kein Foto dabei. Lass health weg.',
  ].filter((l) => l !== null);
  const out = await generateJson({ prompt: lines.join('\n'), schema: ADVICE_SCHEMA, photoBlob, timeoutMs: 120000 });
  const j = out.json || {};
  const oldSummer = num0(plant.customSummer) || num0(species?.waterSummer) || 7;
  const oldWinter = num0(plant.customWinter) || num0(species?.waterWinter) || 10;
  return {
    summary: s(j.summary),
    adjustIntervals: j.adjustIntervals === true,
    plantSummer: clampDays(j.plantWaterSummerDays, oldSummer),
    plantWinter: clampDays(j.plantWaterWinterDays, oldWinter),
    oldSummer,
    oldWinter,
    intervalReason: s(j.intervalReason),
    fertilizePauseUntil: futureDate(j.fertilizePauseUntil),
    aftercareUntil: futureDate(j.aftercareUntil),
    aftercare: (Array.isArray(j.aftercare) ? j.aftercare : []).map((a) => ({ when: s(a?.when), task: s(a?.task) })).filter((a) => a.task).slice(0, 4),
    watchFor: (Array.isArray(j.watchFor) ? j.watchFor : []).map(s).filter(Boolean).slice(0, 3),
    health: photoBlob && j.health ? normHealth(j.health) : null,
    trend: photoBlob && ['besser', 'gleich', 'schlechter', 'erster Check'].includes(j.trend) ? j.trend : '',
    usedModel: out.usedModel,
    fallbackFrom: out.fallbackFrom,
  };
}

const num0 = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : 0; };

// ---------- Gießmenge für eine bestehende Pflanze schätzen

const WATER_SCHEMA = {
  type: 'object',
  properties: {
    summerMl: int('Wassermenge in Millilitern pro Gießgang, Sommer'),
    winterMl: int('Wassermenge in Millilitern pro Gießgang, Winter'),
    reason: str('Ein kurzer Satz, wie die Menge zustande kommt'),
  },
  required: ['summerMl', 'winterMl', 'reason'],
};

export async function estimateWater({ plant, species }) {
  const ctx = plant.context || {};
  const prompt = [
    'Du bist ein erfahrener Zimmerpflanzen-Gärtner. Schätze, wie viel Wasser diese Pflanze pro Gießgang braucht. Antworte auf Deutsch im vorgegebenen JSON-Format.',
    '',
    `Pflanze: ${plant.name}, Art: ${species?.name || 'unbekannt'}${species?.scientificName ? ` (${species.scientificName})` : ''}${plant.variety ? `, Sorte ‚${plant.variety}‘` : ''}${plant.outdoor ? `, steht draußen${plant.covered ? ' unter einem Dach' : ' im Freien, Regen kommt an'}` : ''}.`,
    `Topf: ${ctx.potSize || 'Größe unbekannt'}, ${ctx.potMaterial || 'Material unbekannt'}.`,
    `Platz: ${plant.location ? `${plant.location}, ` : ''}Fenster ${ctx.windowDir || 'unbekannt'}, ${ctx.distance || 'Abstand unbekannt'}, Heizung ${ctx.heating || 'unbekannt'}.`,
    Climate.promptLine(plant),
    plant.soil ? `Erde: ${plant.soil}.` : '',
    `Gießabstände: Sommer alle ${plant.customSummer || species?.waterSummer || '?'} Tage, Winter alle ${plant.customWinter || species?.waterWinter || '?'} Tage.`,
    '',
    'Regeln: Faustregel etwa ein Fünftel bis ein Viertel des Topfvolumens, Sukkulenten deutlich weniger, im Winter etwas weniger. Runde auf 50 ml. Bei unbekannter Topfgröße gehe von einem mittleren Topf aus und sag das in reason.',
  ].filter(Boolean).join('\n');
  const out = await generateJson({ prompt, schema: WATER_SCHEMA });
  const j = out.json || {};
  const summer = mlValue(j.summerMl);
  const winter = mlValue(j.winterMl) || summer;
  if (!summer) throw new Error('Die KI hat keine brauchbare Menge geliefert. Versuch es noch einmal.');
  return { summer, winter, reason: s(j.reason), usedModel: out.usedModel, fallbackFrom: out.fallbackFrom };
}

// ---------- Ableger-Anleitung für Anfänger (einmal pro Art, wird gespeichert)

export const GUIDE_LEVELS = ['leicht', 'mittel', 'schwer', 'kaum'];

const GUIDE_SCHEMA = {
  type: 'object',
  properties: {
    difficulty: { type: 'string', enum: GUIDE_LEVELS, description: 'Wie gut klappt die Vermehrung zu Hause für einen Anfänger' },
    method: str('Empfohlene Methode in wenigen Wörtern, z. B. "Kopfsteckling im Wasserglas"'),
    verdict: str('Ein bis zwei Sätze: Klappt das bei dieser Art gut, und was ist der Plan? Ehrlich, auch wenn es schwierig ist'),
    startIn: { type: 'string', enum: ['wasser', 'erde'], description: 'Wo der Ableger zuerst Wurzeln bilden soll' },
    rootTime: str('Nur die Zeitspanne bis zu sichtbaren Wurzeln, z. B. "2 bis 4 Wochen"'),
    materials: { type: 'array', maxItems: 6, items: str('Ein Gegenstand, den man bereitlegt, kurz'), description: 'Was man vorher bereitlegt' },
    terms: {
      type: 'array',
      maxItems: 4,
      description: 'Jeder Fachbegriff aus der Anleitung, einfach erklärt',
      items: { type: 'object', properties: { term: str('Begriff, z. B. "Knoten"'), explain: str('Was das ist und woran man es mit bloßem Auge erkennt, ein bis zwei Sätze') }, required: ['term', 'explain'] },
    },
    findSpot: str('Woran man an der eigenen Pflanze den passenden Trieb und die Schnittstelle erkennt, zwei bis vier kurze Sätze'),
    steps: {
      type: 'array',
      minItems: 4,
      maxItems: 8,
      items: { type: 'object', properties: { title: str('Kurzer Titel, höchstens 5 Wörter'), text: str('Was genau zu tun ist, ein bis drei kurze Sätze mit Maßen und Zeiten') }, required: ['title', 'text'] },
    },
    mistakes: { type: 'array', maxItems: 4, items: str('Typischer Anfängerfehler und wie man es richtig macht, ein Satz') },
    warning: str('Sicherheitshinweis, z. B. zu giftigem oder reizendem Pflanzensaft, sonst leer'),
    stages: {
      type: 'object',
      description: 'Was in jeder Phase nach dem Schneiden zu tun und zu erwarten ist, je ein bis zwei Sätze',
      properties: {
        wasser: str('Phase im Wasserglas'),
        erde: str('Phase in Anzuchterde'),
        bewurzelt: str('Wann und wie man den bewurzelten Ableger eintopft'),
      },
      required: ['wasser', 'erde', 'bewurzelt'],
    },
  },
  required: ['difficulty', 'method', 'verdict', 'startIn', 'rootTime', 'materials', 'terms', 'findSpot', 'steps', 'mistakes', 'warning', 'stages'],
};

export function normGuide(j) {
  const list = (v, max) => (Array.isArray(v) ? v : []).map(s).filter(Boolean).slice(0, max);
  const steps = (Array.isArray(j?.steps) ? j.steps : [])
    .map((x) => ({ title: s(x?.title), text: s(x?.text) }))
    .filter((x) => x.text)
    .map((x) => ({ title: x.title || shortTitle(x.text), text: x.text }))
    .slice(0, 8);
  if (steps.length < 2) return null;
  const st = j?.stages || {};
  return {
    difficulty: GUIDE_LEVELS.includes(j?.difficulty) ? j.difficulty : 'mittel',
    method: s(j?.method),
    verdict: s(j?.verdict),
    startIn: j?.startIn === 'erde' ? 'erde' : 'wasser',
    rootTime: s(j?.rootTime),
    materials: list(j?.materials, 6),
    terms: (Array.isArray(j?.terms) ? j.terms : []).map((t) => ({ term: s(t?.term), explain: s(t?.explain) })).filter((t) => t.term && t.explain).slice(0, 4),
    findSpot: s(j?.findSpot),
    steps,
    mistakes: list(j?.mistakes, 4),
    warning: s(j?.warning).replace(/^(keine?|leer|-|–)\.?$/i, ''),
    stages: { wasser: s(st.wasser), erde: s(st.erde), bewurzelt: s(st.bewurzelt) },
  };
}

const shortTitle = (text) => text.split(/[.,:;]/)[0].split(' ').slice(0, 4).join(' ');

export async function propagationGuide({ plant, species }) {
  const ctx = plant?.context || {};
  const prompt = [
    'Du bist ein erfahrener Gärtner und erklärst einem kompletten Anfänger, wie er von seiner Zimmerpflanze einen Ableger macht. Der Leser hat das noch nie gemacht und kennt keine Fachbegriffe. Antworte auf Deutsch im vorgegebenen JSON-Format.',
    '',
    `Art: ${species?.name || 'unbekannt'}${species?.scientificName ? ` (${species.scientificName})` : ''}.`,
    species?.propagation ? `Bisherige Kurzinfo zur Vermehrung: ${species.propagation}` : '',
    species?.propagationMonths?.length ? `Beste Monate laut Steckbrief: ${species.propagationMonths.join(', ')}.` : '',
    species?.toxicity ? `Giftigkeit laut Steckbrief: ${species.toxicity}` : '',
    plant ? `Die Pflanze des Lesers: ${plant.name}${ctx.potSize ? `, Topf ${ctx.potSize}` : ''}.` : '',
    '',
    'Regeln:',
    '- Wähle die Methode, die für Anfänger zu Hause am sichersten klappt. Gibt es mehrere, nimm die einfachste.',
    '- Gelingen Ableger bei dieser Art kaum (zum Beispiel weil man sie meist aus Samen zieht oder veredelt), sag das ehrlich in verdict, setze difficulty auf "kaum" und beschreibe den besten machbaren Weg für zu Hause.',
    '- Jeder Schritt ist eine konkrete Handlung, die man sofort ausführen kann. Nenne Maße in Zentimetern, Anzahl der Blätter und Zeiten.',
    '- Erkläre in terms jeden Fachbegriff, den du in method, findSpot oder steps benutzt (zum Beispiel Knoten, Luftwurzel, Kindel, Abmoosen), so dass man ihn an der Pflanze mit bloßem Auge findet.',
    '- Kurze Sätze, Du-Form, freundlich und ruhig.',
    '- warning nur, wenn es wirklich etwas zu beachten gibt, etwa giftigen Milchsaft. Sonst leer lassen.',
    '- Erfinde nichts. Wenn du unsicher bist, wähle die vorsichtigere Variante.',
  ].filter(Boolean).join('\n');
  const out = await generateJson({ prompt, schema: GUIDE_SCHEMA });
  const guide = normGuide(out.json || {});
  if (!guide) throw new Error('Die KI hat keine brauchbare Anleitung geliefert. Versuch es noch einmal.');
  return { ...guide, usedModel: out.usedModel, fallbackFrom: out.fallbackFrom };
}

// ---------- Aussaat: Samen erkennen und Plan vom Samen bis zur Pflanze

export const SOW_PHASES = ['vorbereiten', 'aussaeen', 'keimen', 'keimling', 'pikieren', 'eintopfen'];
const stepList = (min, max) => ({
  type: 'array',
  minItems: min,
  maxItems: max,
  items: {
    type: 'object',
    properties: {
      title: str('Kurzer Titel, höchstens 5 Wörter'),
      text: str('Was genau zu tun ist, ein bis drei kurze Sätze mit Maßen und Zeiten'),
      waitHours: int('Wartezeit in Stunden, die nach diesem Schritt abgewartet wird, bevor der nächste Schritt kommt, z. B. 48 beim Vorquellen. Bei einer Spanne die kürzeste Zeit. 0, wenn es keine feste Wartezeit gibt'),
      waitHoursMax: int('Bei einer Spanne wie „24 bis 48 Stunden“ die längste Zeit in Stunden, hier 48. Sonst 0'),
      repeatDays: int('Bei Daueraufgaben, die während der ganzen Phase immer wieder anfallen (z. B. täglich lüften, Erde feucht halten): alle wie viele Tage, 1 für täglich. Bei Schritten, die man einmal erledigt: 0'),
    },
    required: ['title', 'text', 'waitHours', 'repeatDays'],
  },
});

const SOW_SCHEMA = {
  type: 'object',
  properties: {
    seed: {
      type: 'object',
      properties: {
        features: str('Was auf den Fotos zu sehen ist: Form, Größe, Farbe der Samen, Text auf der Tüte. Zuerst beschreiben, dann bestimmen'),
        name: str('Deutscher Name der Pflanze, z. B. "Tomate"'),
        variety: str('Sorte, falls auf der Tüte lesbar oder genannt, sonst leer'),
        scientificName: str('Wissenschaftlicher Name'),
        confidence: { type: 'string', enum: ['hoch', 'mittel', 'niedrig'], description: 'Wie sicher die Bestimmung ist' },
        candidates: {
          type: 'array',
          maxItems: 3,
          description: 'Andere Pflanzen, zu denen die Samen passen könnten, nur wenn die Bestimmung nicht sicher ist',
          items: { type: 'object', properties: { name: str('Deutscher Name'), scientificName: str('Wissenschaftlicher Name'), why: str('Woran man den Unterschied erkennt, ein Satz') }, required: ['name', 'scientificName', 'why'] },
        },
      },
      required: ['features', 'name', 'variety', 'scientificName', 'confidence', 'candidates'],
    },
    difficulty: { type: 'string', enum: GUIDE_LEVELS, description: 'Wie leicht die Anzucht zu Hause für einen Anfänger gelingt' },
    verdict: str('Ein bis zwei Sätze: Was wird das, und wie gut klappt die Anzucht zu Hause?'),
    sowMonths: months('Monate, in denen man drinnen aussäen oder vorziehen sollte'),
    seasonAdvice: str('Ein bis zwei Sätze zum heutigen Monat: jetzt säen oder lieber warten, und warum'),
    germDaysMin: int('Frühester Tag, an dem Keimlinge zu sehen sind, gezählt ab dem Säen'),
    germDaysMax: int('Spätester üblicher Tag für die Keimung, gezählt ab dem Säen'),
    germTemp: str('Keimtemperatur, z. B. "20 bis 25 °C"'),
    lightGerm: { type: 'string', enum: ['Lichtkeimer', 'Dunkelkeimer', 'egal'], description: 'Braucht der Samen zum Keimen Licht oder Dunkelheit' },
    moistEveryDays: int('Alle wie viele Tage man nach dem Säen die Erde prüft und feucht hält (meist 1 bis 3)'),
    coverDaily: { type: 'boolean', description: 'Ob eine Haube oder Folie drauf kommt, die täglich gelüftet wird' },
    terms: {
      type: 'array',
      maxItems: 5,
      description: 'Jeder Fachbegriff aus dem Plan, einfach erklärt',
      items: { type: 'object', properties: { term: str('Begriff, z. B. "Pikieren"'), explain: str('Was das ist, ein bis zwei einfache Sätze') }, required: ['term', 'explain'] },
    },
    phases: {
      type: 'array',
      minItems: 4,
      maxItems: 6,
      description: 'Die Phasen in dieser Reihenfolge; pikieren weglassen, wenn jeder Samen ohnehin einzeln in einen Topf kommt',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', enum: SOW_PHASES },
          title: str('Titel der Phase, z. B. "Keimen lassen"'),
          goal: str('Worum es in dieser Phase geht, ein Satz'),
          duration: str('Wie lange die Phase etwa dauert, z. B. "1 Tag" oder "1 bis 3 Wochen"'),
          steps: stepList(2, 6),
          next: str('Woran man erkennt, dass es mit der nächsten Phase weitergeht, ein Satz'),
        },
        required: ['key', 'title', 'goal', 'duration', 'steps', 'next'],
      },
    },
    mistakes: { type: 'array', maxItems: 4, items: str('Typischer Anfängerfehler und wie man es richtig macht, ein Satz') },
    noGerm: str('Was man tun kann, wenn nach der üblichen Keimzeit nichts kommt, zwei bis drei Sätze'),
    warning: str('Sicherheitshinweis, z. B. giftige Samen außer Reichweite von Kindern und Tieren, sonst leer'),
  },
  required: ['seed', 'difficulty', 'verdict', 'sowMonths', 'seasonAdvice', 'germDaysMin', 'germDaysMax', 'germTemp', 'lightGerm', 'moistEveryDays', 'coverDaily', 'terms', 'phases', 'mistakes', 'noGerm', 'warning'],
};

const clampInt = (v, lo, hi, fallback) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

export function normSowPlan(j) {
  const seed = j?.seed || {};
  const steps = (v) => (Array.isArray(v) ? v : [])
    .map((x) => ({ title: s(x?.title), text: s(x?.text), waitHours: clampInt(x?.waitHours, 0, 168, 0), waitHoursMax: clampInt(x?.waitHoursMax, 0, 168, 0), repeatDays: clampInt(x?.repeatDays, 0, 14, 0) }))
    .filter((x) => x.text)
    .map((x) => ({
      title: x.title || shortTitle(x.text), text: x.text, waitHours: x.waitHours,
      ...(x.waitHoursMax > x.waitHours && x.waitHours > 0 ? { waitHoursMax: x.waitHoursMax } : {}),
      ...(x.repeatDays > 0 && !x.waitHours ? { repeatDays: x.repeatDays } : {}),
    }))
    .slice(0, 6);
  const seen = new Set();
  const phases = (Array.isArray(j?.phases) ? j.phases : [])
    .map((p) => ({ key: SOW_PHASES.includes(p?.key) ? p.key : '', title: s(p?.title), goal: s(p?.goal), duration: s(p?.duration), steps: steps(p?.steps), next: s(p?.next) }))
    .filter((p) => p.key && p.steps.length && !seen.has(p.key) && seen.add(p.key))
    .sort((a, b) => SOW_PHASES.indexOf(a.key) - SOW_PHASES.indexOf(b.key));
  // Ohne Säen und Keimen ergibt der Plan keinen Sinn
  if (!phases.some((p) => p.key === 'aussaeen') || !phases.some((p) => p.key === 'keimen')) return null;
  const gMin = clampInt(j?.germDaysMin, 1, 365, 7);
  const gMax = Math.max(gMin, clampInt(j?.germDaysMax, 1, 365, gMin + 14));
  return {
    seed: {
      features: s(seed.features),
      name: s(seed.name) || 'Unbekannte Samen',
      variety: s(seed.variety).replace(/^(keine?|unbekannt|-|–)\.?$/i, ''),
      scientificName: s(seed.scientificName),
      confidence: ['hoch', 'mittel', 'niedrig'].includes(seed.confidence) ? seed.confidence : 'mittel',
      candidates: (Array.isArray(seed.candidates) ? seed.candidates : [])
        .map((c) => ({ name: s(c?.name), scientificName: s(c?.scientificName), why: s(c?.why) }))
        .filter((c) => c.name && c.name.toLowerCase() !== s(seed.name).toLowerCase())
        .slice(0, 3),
    },
    difficulty: GUIDE_LEVELS.includes(j?.difficulty) ? j.difficulty : 'mittel',
    verdict: s(j?.verdict),
    sowMonths: monthList(j?.sowMonths),
    seasonAdvice: s(j?.seasonAdvice),
    germDaysMin: gMin,
    germDaysMax: gMax,
    germTemp: s(j?.germTemp),
    lightGerm: ['Lichtkeimer', 'Dunkelkeimer'].includes(j?.lightGerm) ? j.lightGerm : '',
    moistEveryDays: clampInt(j?.moistEveryDays, 1, 7, 2),
    coverDaily: !!j?.coverDaily,
    terms: (Array.isArray(j?.terms) ? j.terms : []).map((t) => ({ term: s(t?.term), explain: s(t?.explain) })).filter((t) => t.term && t.explain).slice(0, 5),
    phases,
    // Die KI hat Daueraufgaben selbst markiert (repeatDays), die App muss nicht raten
    routines: true,
    mistakes: (Array.isArray(j?.mistakes) ? j.mistakes : []).map(s).filter(Boolean).slice(0, 4),
    noGerm: s(j?.noGerm),
    warning: s(j?.warning).replace(/^(keine?|leer|-|–)\.?$/i, ''),
  };
}

// photos: [{ blob, label }], typed: Name von Hand, forced: { name, scientificName } nach Auswahl
export async function sowingPlan({ photos = [], typed = '', forced = null, count = 0 }) {
  const month = new Date().toLocaleDateString('de-DE', { month: 'long' });
  const prompt = [
    'Du bist ein erfahrener Gärtner und hilfst einem kompletten Anfänger, Samen drinnen auf der Fensterbank anzuziehen, vom Samen bis zur eigenen kleinen Pflanze im Topf. Der Leser hat das noch nie gemacht und kennt keine Fachbegriffe. Antworte auf Deutsch im vorgegebenen JSON-Format.',
    '',
    forced?.scientificName ? `Die Samen sind sicher: ${forced.name} (${forced.scientificName}). Bestimme nicht neu, setze confidence auf "hoch" und candidates leer.`
      : forced ? `Der Leser sagt, was er säen möchte: „${forced.name}“. Das kann ein deutscher oder ein botanischer Name sein, auch mit Schreibfehlern. Trag in name den gebräuchlichen deutschen Namen und in scientificName den botanischen Namen genau dieser Pflanze ein. Setze confidence auf "hoch" und candidates leer.`
      : photos.length ? 'Bestimme zuerst die Samen auf den Fotos. Beschreibe in features, was du siehst. Steht eine Sorte auf einer Samentüte, übernimm sie. Bist du unsicher, setze confidence auf "mittel" oder "niedrig" und nenne in candidates bis zu drei andere passende Pflanzen.'
        : '',
    typed ? `Der Leser sagt dazu: ${typed}` : '',
    'In name gehört immer der gebräuchliche deutsche Name, auch wenn der Leser einen botanischen Namen nennt. Nur wenn es keinen deutschen Namen gibt, nimm den botanischen.',
    count ? `Er möchte etwa ${count} Samen säen.` : '',
    `Heute ist ${month} ${new Date().getFullYear()}, die Anzucht findet in Deutschland drinnen statt.`,
    '',
    'Regeln:',
    '- Plane in Phasen: vorbereiten, aussaeen, keimen, keimling, pikieren (nur wenn mehrere Samen zusammen in einer Schale stehen), eintopfen.',
    '- Jeder Schritt ist eine konkrete Handlung, die man sofort ausführen kann. Nenne Saattiefe in Zentimetern, Abstände, Temperaturen und Tage.',
    '- Erkläre in terms jeden Fachbegriff, den du benutzt, etwa Pikieren, Lichtkeimer, Keimblätter, Vorquellen oder Anzuchterde.',
    '- Aufgaben, die während einer Phase immer wieder anfallen (lüften, Erde feucht halten, nachsehen), sind Daueraufgaben: trag in repeatDays ein, alle wie viele Tage (1 für täglich). Einmalige Schritte haben 0. Die App hakt Daueraufgaben nicht ab, sondern erinnert daran.',
    '- Muss nach einem Schritt eine feste Zeit abgewartet werden (zum Beispiel Samen 48 Stunden vorquellen oder über Nacht einweichen), trag diese Zeit in waitHours ein. Sonst 0. Bei einer Spanne wie „24 bis 48 Stunden“ kommt die kürzeste Zeit in waitHours und die längste in waitHoursMax. Die App startet dafür einen Timer, dessen Dauer der Leser in der Spanne wählt.',
    '- seasonAdvice bezieht sich auf den heutigen Monat. Ist es zu früh oder zu spät, sag ehrlich, ab wann es besser klappt, und was passiert, wenn man trotzdem jetzt sät.',
    '- Ist es eine Pflanze für draußen, endet der Plan mit dem Eintopfen; das Auspflanzen erwähnst du nur im letzten Schritt.',
    '- Kurze Sätze, Du-Form, freundlich und ruhig. Erfinde nichts; wenn du unsicher bist, wähle die vorsichtigere Variante.',
  ].filter(Boolean).join('\n');
  const out = await generateJson({ prompt, schema: SOW_SCHEMA, photos: forced ? [] : photos });
  const plan = normSowPlan(out.json || {});
  if (!plan) throw new Error('Die KI hat keinen brauchbaren Plan geliefert. Versuch es noch einmal.');
  if (forced) {
    // Aus der Vorschlagsliste: beide Namen stehen fest. Selbst getippt: deutschen Namen von der KI nehmen.
    const known = !!forced.scientificName;
    plan.seed = {
      ...plan.seed,
      name: known ? forced.name : plan.seed.name || forced.name,
      scientificName: known ? forced.scientificName : plan.seed.scientificName,
      confidence: 'hoch',
      candidates: [],
    };
  }
  return { plan, usedModel: out.usedModel, fallbackFrom: out.fallbackFrom };
}

// Deutscher Name zu einem botanischen Namen (für ältere Aussaaten, die nur den botanischen Namen tragen)
const NAME_SCHEMA = {
  type: 'object',
  properties: {
    name: str('Gebräuchlicher deutscher Name der Pflanze, leer wenn es keinen gibt'),
    scientificName: str('Korrekter botanischer Name'),
  },
  required: ['name', 'scientificName'],
};

export async function germanName(text) {
  const out = await generateJson({
    prompt: `Wie heißt die Pflanze „${text}“ auf Deutsch? Antworte auf Deutsch im vorgegebenen JSON-Format. Gibt es keinen gebräuchlichen deutschen Namen, lass name leer.`,
    schema: NAME_SCHEMA,
    timeoutMs: 40000,
  });
  return { name: s(out.json?.name), scientificName: s(out.json?.scientificName) };
}

// ---------- Liste von Pflanzennamen erkennen (eine Anfrage für alle)

const LIST_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          input: str('Die Zeile genau so, wie sie in der Liste stand'),
          isPlant: { type: 'boolean', description: 'false, wenn die Zeile keine Pflanze ist (z. B. Überschrift, Notiz, Zubehör)' },
          commonName: str('Gebräuchlicher deutscher Name der Art, sonst der gängige Handelsname'),
          scientificName: str('Botanischer Name der Art ohne Sorte, z. B. Vaccinium corymbosum'),
          variety: str('Sortenname ohne Anführungszeichen, falls in der Zeile genannt, sonst leer'),
          confidence: { type: 'string', enum: ['hoch', 'mittel', 'niedrig'], description: 'Wie sicher die Zuordnung ist' },
          note: str('Nur bei mittel oder niedrig: kurzer Hinweis, was unklar ist, z. B. „Gummibaum kann auch Ficus lyrata sein“'),
        },
        required: ['input', 'isPlant', 'commonName', 'scientificName', 'variety', 'confidence', 'note'],
      },
    },
  },
  required: ['items'],
};

export async function identifyList(lines) {
  const out = await generateJson({
    prompt: [
      'Du bekommst eine Liste von Pflanzen, eine pro Zeile, so wie sie jemand aufgeschrieben hat: mit deutschen Trivialnamen, botanischen Namen, Sorten, Tippfehlern oder Abkürzungen.',
      'Ordne jeder Zeile die passende Pflanzenart zu. Gib für jede Zeile genau einen Eintrag zurück, in derselben Reihenfolge, ohne Zeilen zusammenzufassen oder wegzulassen.',
      'Steht eine Sorte in der Zeile (z. B. „Heidelbeere Bluecrop“, „Tomate Ochsenherz“, „Rose ‚Gloria Dei‘“), trenne sie als variety ab und nenne bei scientificName nur die Art.',
      'Ist eine Zeile keine Pflanze, setze isPlant auf false. Erkennst du eine Pflanze nicht sicher, rate nicht ins Blaue: confidence niedrig und ein kurzer Hinweis.',
      'Antworte auf Deutsch im vorgegebenen JSON-Format.',
      '',
      'Liste:',
      ...lines.map((l, i) => `${i + 1}. ${l}`),
    ].join('\n'),
    schema: LIST_SCHEMA,
    timeoutMs: 120000,
  });
  const items = Array.isArray(out.json?.items) ? out.json.items : [];
  // Auf die Eingabe abbilden: notfalls über die Position, falls die KI den Text leicht verändert
  return lines.map((line, i) => {
    const it = items.find((x) => s(x?.input).toLowerCase() === line.toLowerCase()) || items[i] || {};
    return {
      input: line,
      isPlant: it.isPlant !== false,
      commonName: s(it.commonName),
      scientificName: s(it.scientificName),
      variety: s(it.variety).replace(/^['‘’‚"„“]+|['‘’‚"„“]+$/g, ''),
      confidence: ['hoch', 'mittel', 'niedrig'].includes(it.confidence) ? it.confidence : 'niedrig',
      note: s(it.note),
    };
  });
}

// ---------- Raumklima: Messgerät vom Foto ablesen

const HYGRO_SCHEMA = {
  type: 'object',
  properties: {
    humidity: int('Aktuell angezeigte Luftfeuchte in Prozent, -1 wenn nicht sicher lesbar'),
    tempC: { type: 'number', description: 'Aktuell angezeigte Temperatur in Grad Celsius, -99 wenn nicht sicher lesbar' },
    note: str('Kurzer Hinweis, falls etwas unklar war, sonst leer'),
  },
  required: ['humidity', 'tempC', 'note'],
};

export async function readHygrometer(blob) {
  const prompt = [
    'Das Foto zeigt ein Messgerät für Luftfeuchte und Temperatur (Hygrometer, Thermometer oder Wetterstation). Lies die aktuell angezeigten Werte ab und antworte im vorgegebenen JSON-Format.',
    '- Nimm die großen, aktuellen Werte. Viele Geräte zeigen zusätzlich Min- und Max-Werte, eine Uhrzeit, Außenwerte oder ein Gesicht als Komfort-Anzeige. Die zählen nicht.',
    '- Zeigt das Gerät Innen- und Außenwerte, nimm die Innenwerte.',
    '- Steht die Temperatur in Fahrenheit, rechne in Grad Celsius um.',
    '- Bist du bei einem Wert nicht sicher, gib -1 bei der Luftfeuchte oder -99 bei der Temperatur an. Rate nicht.',
  ].join('\n');
  const out = await generateJson({ prompt, schema: HYGRO_SCHEMA, photos: [{ blob, label: 'Messgerät' }], timeoutMs: 45000 });
  const j = out.json || {};
  const rh = Number.isFinite(j.humidity) && j.humidity >= 1 && j.humidity <= 100 ? Math.round(j.humidity) : null;
  const t = Number.isFinite(j.tempC) && j.tempC > -40 && j.tempC < 60 ? Math.round(j.tempC * 2) / 2 : null;
  return { rh, t, note: s(j.note) };
}

// ---------- Eingewöhnung: Plan für frisch gekaufte Pflanzen

export const SETTLE_KINDS = ['platz', 'kontrolle', 'umtopfen', 'duengen', 'pflege'];
export const SOIL_TEXT = { trocken: 'oben trocken', feucht: 'leicht feucht', nass: 'nass' };

const SETTLE_SCHEMA = {
  type: 'object',
  properties: {
    summary: str('Ein bis zwei Sätze: Worauf es bei dieser Pflanze in den ersten Wochen ankommt'),
    days: int('Wie viele Tage die Eingewöhnung insgesamt dauert, zwischen 14 und 42'),
    steps: {
      type: 'array',
      minItems: 4,
      maxItems: 9,
      items: {
        type: 'object',
        properties: {
          day: int('An welchem Tag nach dem Kauf der Schritt dran ist. 0 = heute'),
          kind: { type: 'string', enum: SETTLE_KINDS, description: 'platz = Standort, kontrolle = nachschauen (Schädlinge, Wurzeln, Blätter), umtopfen, duengen, pflege = sonstige Handgriffe' },
          title: str('Kurzer Titel, höchstens 5 Wörter'),
          text: str('Was genau zu tun ist und woran man es erkennt, ein bis drei kurze Sätze'),
        },
        required: ['day', 'kind', 'title', 'text'],
      },
    },
    normal: { type: 'array', maxItems: 4, items: str('Eine Reaktion in den ersten Wochen, die normal ist und kein Grund zur Sorge, ein kurzer Satz') },
    warn: { type: 'array', maxItems: 4, items: str('Ein Anzeichen, bei dem man handeln sollte, und was dann zu tun ist, ein kurzer Satz') },
  },
  required: ['summary', 'days', 'steps', 'normal', 'warn'],
};

export function normSettle(j) {
  const list = (v, max) => (Array.isArray(v) ? v : []).map(s).filter(Boolean).slice(0, max);
  const steps = (Array.isArray(j?.steps) ? j.steps : [])
    .map((x) => ({
      day: clampInt(x?.day, 0, 60, 0),
      kind: SETTLE_KINDS.includes(x?.kind) ? x.kind : 'pflege',
      title: s(x?.title),
      text: s(x?.text),
    }))
    .filter((x) => x.text && !/^gie(ß|ss)en$/i.test(x.title))
    .map((x) => ({ ...x, title: x.title || shortTitle(x.text) }))
    .sort((a, b) => a.day - b.day)
    .slice(0, 9);
  if (steps.length < 3) return null;
  const last = steps[steps.length - 1].day;
  return {
    summary: s(j?.summary),
    days: Math.max(clampInt(j?.days, 14, 42, 21), last),
    steps,
    normal: list(j?.normal, 4),
    warn: list(j?.warn, 4),
  };
}

export async function settlePlan({ plant, species, settle, today }) {
  const ctx = plant?.context || {};
  const sh = species?.short || {};
  const month = Number(today.slice(5, 7));
  const prompt = [
    'Du bist ein erfahrener Gärtner. Der Leser hat gerade eine Zimmerpflanze gekauft und nach Hause gebracht. Schreib ihm einen Plan für die Eingewöhnung in den ersten Wochen. Er ist Anfänger. Antworte auf Deutsch im vorgegebenen JSON-Format.',
    '',
    `Art: ${species?.name || plant?.name || 'unbekannt'}${species?.scientificName ? ` (${species.scientificName})` : ''}${plant?.variety ? `, Sorte ‚${plant.variety}‘` : ''}${plant?.outdoor ? `, steht draußen${plant.covered ? ' unter einem Dach' : ' im Freien'}` : ''}.`,
    sh.light || species?.light ? `Licht laut Steckbrief: ${sh.light || species.light}` : '',
    sh.humidity || species?.humidity ? `Luftfeuchte laut Steckbrief: ${sh.humidity || species.humidity}` : '',
    sh.temp || species?.tempIdeal ? `Temperatur laut Steckbrief: ${sh.temp || species.tempIdeal}` : '',
    species?.repotMonths?.length ? `Umtopfen laut Steckbrief am besten in den Monaten ${species.repotMonths.join(', ')}.` : '',
    species?.fertilizeMonths?.length ? `Düngen laut Steckbrief in den Monaten ${species.fertilizeMonths.join(', ')}.` : 'Für das Düngen sind keine Monate hinterlegt.',
    species?.problems ? `Typische Probleme laut Steckbrief: ${species.problems.split('\n').slice(0, 3).join('; ')}` : '',
    '',
    `Heute ist der ${today}, also Monat ${month}.`,
    `Die Pflanze des Lesers: ${plant?.name || ''}${plant?.location ? `, steht im Raum „${plant.location}“` : ''}${ctx.windowDir ? `, Fenster nach ${ctx.windowDir}` : ''}${ctx.distance ? `, ${ctx.distance}` : ''}${ctx.heating ? `, ${ctx.heating}` : ''}${ctx.potSize ? `, Topf ${ctx.potSize}` : ''}.`,
    Climate.promptLine(plant),
    Household.promptLine(),
    `Die Erde war beim Nachhausekommen ${SOIL_TEXT[settle?.soil] || 'unbekannt'}.`,
    settle?.roots ? 'Unten wachsen schon Wurzeln aus den Löchern des Topfes. Der Topf ist also zu klein.' : 'Ob Wurzeln aus dem Topf wachsen, ist nicht bekannt.',
    '',
    'Regeln:',
    '- Die App erinnert schon ans Gießen. Schreib keine Gieß-Schritte. Einen kurzen Hinweis zum Gießen darfst du in summary geben.',
    '- Verteile die Schritte über die ersten 2 bis 6 Wochen. day 0 ist heute. Am ersten Tag: endgültigen Platz finden und gründlich auf Schädlinge kontrollieren (Blattunterseiten, Stiele, Erde).',
    '- Plane nach etwa einer Woche eine zweite Schädlingskontrolle ein. Rate, die Pflanze die ersten zwei Wochen mit etwas Abstand zu anderen Pflanzen zu stellen, falls das zur Art passt.',
    '- Umtopfen: nicht vor Tag 7. Wachsen Wurzeln aus dem Topf, plane das Umtopfen zwischen Tag 7 und 14 ein, auch im Winter, aber nur eine Topfgröße größer und ohne den Wurzelballen zu zerreißen. Sonst nur einen Schritt „Wurzeln prüfen“ und Umtopfen im nächsten passenden Frühjahr.',
    '- Düngen: frühestens nach 4 Wochen und nur, wenn dann Düngesaison ist. Nach dem Umtopfen 6 Wochen nicht düngen. Ist keine Düngesaison, sag im Schritt, ab wann wieder gedüngt wird.',
    '- Passe die Tipps an Raumklima und Platz an, wenn sie bekannt sind, zum Beispiel Abstand zur Heizung.',
    '- normal: was in den ersten Wochen passieren darf, zum Beispiel einzelne gelbe Blätter. warn: woran man echte Probleme erkennt und was dann zu tun ist.',
    '- Kurze Sätze, Du-Form, freundlich und ruhig. Erfinde nichts.',
  ].filter(Boolean).join('\n');
  const out = await generateJson({ prompt, schema: SETTLE_SCHEMA, timeoutMs: 90000 });
  const plan = normSettle(out.json || {});
  if (!plan) throw new Error('Die KI hat keinen brauchbaren Plan geliefert. Versuch es noch einmal.');
  return { ...plan, usedModel: out.usedModel, fallbackFrom: out.fallbackFrom };
}

export async function testConnection({ onStatus = null } = {}) {
  const key = getKey();
  if (!key) throw new AiError('Es ist noch kein KI-Schlüssel eingetragen. Du findest die Einstellung unter „Einstellungen“.');
  if (!/^[\x21-\x7E]+$/.test(key) || key.length < 20 || /^https?:\/\//i.test(key)) {
    throw new AiError('Das sieht nicht nach einem Gemini-Schlüssel aus. Er beginnt mit „AIza“ und hat etwa 39 Zeichen.');
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const delays = [1500, 2500, 3500];
  const maxAttempts = looksLikeKey(key) ? delays.length + 1 : 2;
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (attempt > 1) onStatus?.(attempt, maxAttempts);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=20', {
        method: 'GET',
        headers: { 'x-goog-api-key': key },
        signal: controller.signal,
      });
      if (res.ok || res.status === 429) {
        const requested = getModel();
        let model = requested;
        let fallbackFrom = null;
        if (res.ok) {
          try {
            const data = await res.json();
            const avail = new Set((data?.models || []).map((m) => String(m?.name || '').replace(/^models\//, '')));
            if (avail.size && !avail.has(requested)) {
              const alt = MODELS.find((m) => avail.has(m.id))?.id;
              if (alt) { model = alt; fallbackFrom = requested; }
            }
          } catch { /* egal */ }
        }
        return { model, fallbackFrom };
      }
      let data = null;
      try { data = await res.json(); } catch { /* leer */ }
      const msg = data?.error?.message || '';
      const friendly = explainError(res.status, msg, getModel());
      const err = new AiError(msg ? `${friendly}\nGoogle meldet: ${msg.slice(0, 220)}` : friendly);
      err.status = res.status;
      err.raw = msg;
      lastErr = err;
      const isLocation = res.status === 403 && /location/i.test(msg);
      const canRetry = !isLocation && (res.status >= 500 || (looksLikeKey(key) && (res.status === 400 || res.status === 401 || res.status === 403)));
      if (!canRetry || attempt >= maxAttempts) throw err;
    } catch (ex) {
      if (ex instanceof AiError) {
        lastErr = ex;
        if (attempt >= maxAttempts) throw ex;
      } else {
        lastErr = new AiError(ex?.name === 'AbortError'
          ? 'Google antwortet gerade langsam. Versuch es gleich noch einmal.'
          : 'Keine Verbindung zur KI. Prüf deine Internetverbindung.');
        if (attempt >= maxAttempts) throw lastErr;
      }
    } finally {
      clearTimeout(timer);
    }
    await wait(delays[attempt - 1] || 2000);
  }
  throw lastErr || new AiError('Der KI-Schlüssel konnte nicht geprüft werden.');
}

export function confidenceLabel(c) {
  if (c >= 0.85) return 'sehr sicher';
  if (c >= 0.6) return 'ziemlich sicher';
  return 'unsicher';
}

// ---------- Frag die KI: freie Frage zu einer Pflanze

const ASK_SCHEMA = {
  type: 'object',
  properties: {
    answer: str('Antwort in höchstens vier kurzen Sätzen, konkret für diese Pflanze'),
    steps: { type: 'array', maxItems: 3, items: { type: 'string' }, description: 'Bis zu drei konkrete Schritte, je ein kurzer Satz, sonst leer' },
    followUps: { type: 'array', maxItems: 3, items: { type: 'string' }, description: 'Bis zu drei sinnvolle Folgefragen, kurz und als Frage formuliert' },
  },
  required: ['answer', 'steps', 'followUps'],
};

export async function askPlant({ plant, species, history = [], question, photoBlob = null, previous = [], brief = false }) {
  const today = todayISO();
  const ctx = plant.context || {};
  const lines = [
    'Du bist ein sehr erfahrener Zimmerpflanzen-Gärtner und beantwortest eine Frage zu genau dieser Pflanze. Antworte ausschließlich auf Deutsch im vorgegebenen JSON-Format.',
    '',
    `Heute ist der ${formatFull(today)}. Es ist ${isWinter(today) ? 'Winterhalbjahr' : 'Sommerhalbjahr'}. Wohnung in Deutschland.`,
    `Pflanze: ${plant.name}, Art: ${species?.name || 'unbekannt'}${species?.scientificName ? ` (${species.scientificName})` : ''}${plant.variety ? `, Sorte ‚${plant.variety}‘` : ''}${plant.outdoor ? `, steht draußen${plant.covered ? ' unter einem Dach' : ' im Freien, Regen kommt an'}` : ''}.`,
    plant.cutting && !plant.cutting.done ? `Das ist ein Ableger, aktuelles Stadium: ${plant.cutting.stage}, seit ${plant.cutting.startedAt}.` : '',
    `Gießabstände: Sommer alle ${plant.customSummer || species?.waterSummer || '?'} Tage, Winter alle ${plant.customWinter || species?.waterWinter || '?'} Tage.`,
    `Standort: ${plant.location ? `${plant.location}, ` : ''}Fenster ${ctx.windowDir || 'unbekannt'}, ${ctx.distance || 'Abstand unbekannt'}, Topf ${ctx.potSize || 'unbekannt'}, ${ctx.potMaterial || 'Material unbekannt'}, Heizung ${ctx.heating || 'unbekannt'}.`,
    Climate.promptLine(plant),
    settleLine(plant, today),
    Household.promptLine(),
    plant.soil ? `Erde: ${plant.soil}.` : '',
    species?.light ? `Licht laut Profil: ${species.light}.` : '',
    '',
    'Verlauf, neueste zuerst:',
    ...(history.length ? history.slice(0, 12).map((e) => `- ${e.date}: ${describeEvent(e)}`) : ['- keine Einträge']),
    ...(previous.length ? ['', 'Frühere Fragen dazu:', ...previous.slice(0, 3).map((q) => `- Frage: ${q.q} Antwort: ${q.a}`)] : []),
    '',
    `Frage: ${question}`,
    '',
    'Regeln:',
    '- Beziehe dich auf diese Pflanze, ihren Standort und den Verlauf. Keine allgemeinen Textbausteine.',
    '- Sei ehrlich, wenn etwas aus der Ferne nicht sicher zu sagen ist, und sag, woran man es erkennt.',
    '- Hat ein Haustier oder Kind etwas von einer giftigen Pflanze gegessen, rate dazu, sofort Tierarzt oder Giftnotruf anzurufen.',
    photoBlob ? '- Ein aktuelles Foto ist dabei. Nutze, was darauf zu sehen ist.' : '',
    brief ? '- Die Person ist Einsteiger: Antworte kurz und einfach, höchstens drei kurze Sätze ohne Fachwörter, höchstens zwei Schritte.' : '',
  ].filter((l) => l !== '' || true);
  const out = await generateJson({ prompt: lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n'), schema: ASK_SCHEMA, photoBlob, timeoutMs: 90000 });
  const j = out.json || {};
  return {
    answer: s(j.answer),
    steps: (Array.isArray(j.steps) ? j.steps : []).map(s).filter(Boolean).slice(0, 3),
    followUps: (Array.isArray(j.followUps) ? j.followUps : []).map(s).filter(Boolean).slice(0, 3),
    usedModel: out.usedModel,
    fallbackFrom: out.fallbackFrom,
  };
}

// Frage zu einer Aussaat: kennt Samen, Plan, aktuelle Phase und Verlauf
const SOW_ASK_SCHEMA = {
  ...ASK_SCHEMA,
  properties: { ...ASK_SCHEMA.properties, answer: str('Antwort in höchstens vier kurzen Sätzen, konkret für diese Aussaat') },
};

export async function askSowing({ sow, question, photoBlob = null, previous = [], brief = false }) {
  const today = todayISO();
  const p = sow.plan;
  const pi = Math.min(sow.phaseIdx || 0, p.phases.length - 1);
  const ph = p.phases[pi];
  const day = sow.sownAt ? Math.round((Date.parse(today) - Date.parse(sow.sownAt)) / 864e5) : null;
  const lastMoist = [...(sow.moist || [])].sort().pop();
  const done = (sow.checks?.[pi] || []).length;
  const lines = [
    'Du bist ein erfahrener Gärtner und beantwortest eine Frage zu genau dieser Aussaat. Der Leser zieht Samen drinnen in Deutschland an und ist eher Anfänger. Antworte ausschließlich auf Deutsch im vorgegebenen JSON-Format.',
    '',
    `Heute ist der ${formatFull(today)}.`,
    `Samen: ${sow.name}${p.seed?.scientificName ? ` (${p.seed.scientificName})` : ''}${sow.count ? `, ${sow.count} Stück` : ''}.`,
    `Laut Plan: keimt nach ${p.germDaysMin} bis ${p.germDaysMax} Tagen${p.germTemp ? `, Keimtemperatur ${p.germTemp}` : ''}${p.lightGerm ? `, ${p.lightGerm}` : ''}${p.coverDaily ? ', mit Haube, täglich lüften' : ''}.`,
    sow.status === 'done' ? 'Die Aussaat ist abgeschlossen, die Pflanzen stehen in eigenen Töpfen.'
      : sow.status === 'failed' ? 'Die Aussaat wurde aufgegeben.'
        : sow.sownAt ? `Gesät am ${formatFull(sow.sownAt)}, heute ist Tag ${day}.` : 'Noch nicht gesät.',
    sow.germinatedAt ? `Erste Keimlinge am ${formatFull(sow.germinatedAt)}${sow.germinated ? `, ${sow.germinated} gekeimt` : ''}.` : sow.sownAt && sow.status === 'active' ? 'Noch keine Keimlinge eingetragen.' : '',
    lastMoist ? `Zuletzt feucht gehalten am ${formatFull(lastMoist)}.` : '',
    Array.isArray(sow.seeds) && sow.seeds.length ? `Jeder Samen einzeln: ${sow.seeds.map((x) => `Nr. ${x.n} ${{ waiting: 'liegt noch', up: `gekeimt${x.upAt ? ` am ${formatFull(x.upAt)}` : ''}`, gone: 'ist weg', plant: 'ist jetzt eine eigene Pflanze' }[x.state] || 'liegt noch'}${x.note ? ` (Notiz: ${x.note})` : ''}`).join('; ')}.` : '',
    Household.promptLine(),
    '',
    'Plan in Phasen:',
    ...p.phases.map((x, i) => `- ${i === pi && sow.status === 'active' ? '(JETZT) ' : ''}${x.title}, ${x.duration}: ${x.steps.map((st) => st.title || st.text).join('; ')}`),
    sow.status === 'active' && ph ? `Aktuelle Phase: ${ph.title}, ${done} von ${ph.steps.length} Schritten erledigt.` : '',
    ...(previous.length ? ['', 'Frühere Fragen dazu:', ...previous.slice(0, 3).map((q) => `- Frage: ${q.q} Antwort: ${q.a}`)] : []),
    '',
    `Frage: ${question}`,
    '',
    'Regeln:',
    '- Beziehe dich auf diese Samen, die aktuelle Phase und den Plan. Keine allgemeinen Textbausteine.',
    '- Fragt der Leser nach Erde, Töpfen oder Zubehör, sag klar, ob es passt und worauf er achten muss.',
    '- Sei ehrlich, wenn etwas aus der Ferne nicht sicher zu sagen ist, und sag, woran man es erkennt.',
    '- Haben Kinder oder Tiere Samen gegessen, rate dazu, sofort Tierarzt oder Giftnotruf anzurufen.',
    photoBlob ? '- Ein aktuelles Foto ist dabei. Nutze, was darauf zu sehen ist.' : '',
    brief ? '- Die Person ist Einsteiger: Antworte kurz und einfach, höchstens drei kurze Sätze ohne Fachwörter, höchstens zwei Schritte.' : '',
  ];
  const out = await generateJson({ prompt: lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n'), schema: SOW_ASK_SCHEMA, photoBlob, timeoutMs: 90000 });
  const j = out.json || {};
  return {
    answer: s(j.answer),
    steps: (Array.isArray(j.steps) ? j.steps : []).map(s).filter(Boolean).slice(0, 3),
    followUps: (Array.isArray(j.followUps) ? j.followUps : []).map(s).filter(Boolean).slice(0, 3),
    usedModel: out.usedModel,
    fallbackFrom: out.fallbackFrom,
  };
}

// ---------- Entdecken: Pflanzenvorschläge für einen Platz

const SUGGEST_SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      maxItems: 5,
      items: {
        type: 'object',
        properties: {
          commonName: str('Deutscher Name'),
          scientificName: str('Botanischer Name'),
          why: str('Ein kurzer Satz, warum sie zu diesem Platz und den Wünschen passt'),
          difficulty: { type: 'string', enum: ['leicht', 'mittel', 'anspruchsvoll'] },
          light: str('Lichtbedarf in höchstens 4 Wörtern'),
          petSafe: { type: 'boolean', description: 'true, wenn ungiftig für Katzen und Hunde' },
          size: str('Typische Größe in der Wohnung, z. B. "bis 1 m"'),
        },
        required: ['commonName', 'scientificName', 'why', 'difficulty', 'light', 'petSafe', 'size'],
      },
    },
  },
  required: ['suggestions'],
};

export async function suggestPlants({ room = '', windowDir = '', wishes = '', flags = [], owned = [] }) {
  const prompt = [
    'Du bist ein erfahrener Zimmerpflanzen-Berater. Schlag passende Zimmerpflanzen vor und antworte ausschließlich auf Deutsch im vorgegebenen JSON-Format.',
    `Wohnung in Deutschland. Heute ist der ${formatFull(todayISO())}.`,
    `Platz: ${room || 'nicht angegeben'}. Fensterrichtung: ${windowDir || 'unbekannt'}.`,
    flags.length ? `Muss erfüllen: ${flags.join(', ')}.` : '',
    wishes ? `Wünsche des Nutzers: ${wishes}` : '',
    owned.length ? `Der Nutzer hat schon: ${owned.join(', ')}. Schlag diese Arten nicht erneut vor, gern aber Pflanzen, die gut dazu passen.` : '',
    'Regeln:',
    '- Höchstens fünf Vorschläge, die in Deutschland im Handel gut erhältlich sind.',
    '- Nur Pflanzen, die zum Licht an diesem Platz passen. Bei Nordfenster keine Sonnenanbeter.',
    '- Ist „katzensicher“ gefordert, nur Pflanzen, die für Katzen und Hunde als ungiftig gelten.',
    Household.get().length ? `- Im Haushalt leben ${Household.label()}. Schlag nur Pflanzen vor, die für sie ungiftig sind, und setze petSafe nur, wenn das für Katzen und Hunde gilt.` : '',
  ].filter(Boolean).join('\n');
  const out = await generateJson({ prompt, schema: SUGGEST_SCHEMA, timeoutMs: 90000 });
  const list = Array.isArray(out.json?.suggestions) ? out.json.suggestions : [];
  return {
    suggestions: list.map((x) => ({
      commonName: s(x?.commonName), scientificName: s(x?.scientificName), why: s(x?.why),
      difficulty: ['leicht', 'mittel', 'anspruchsvoll'].includes(x?.difficulty) ? x.difficulty : '',
      light: s(x?.light), petSafe: x?.petSafe === true, size: s(x?.size),
    })).filter((x) => x.commonName || x.scientificName).slice(0, 5),
    usedModel: out.usedModel,
    fallbackFrom: out.fallbackFrom,
  };
}
