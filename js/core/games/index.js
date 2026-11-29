import { Schaetzen, Stimmts, WoLiegtDas } from './simultaneous.js';
import { Sortieren, Zuordnen, WerWeissMehr } from './turnbased.js';
import { THEME_IDS } from '../../shared/themes.js';

// timeLimit: Sekunden pro Frage bzw. Zug (0 = kein Limit)
export const GAMES = {
  schaetzen: {
    name: 'Schätzen',
    short: 'Beide schätzen eine Zahl – wer näher dran ist, bekommt den Punkt.',
    cls: Schaetzen,
    defaults: { target: 3, timeLimit: 0 },
  },
  sortieren: {
    name: 'Sortieren',
    short: 'Abwechselnd Begriffe in die richtige Reihenfolge einsortieren. Wer sich zuerst vertut, verliert die Runde.',
    cls: Sortieren,
    defaults: { target: 2, timeLimit: 0 },
  },
  woliegtdas: {
    name: 'Wo liegt das?',
    short: 'Beide markieren einen Ort auf der Karte – wer näher dran ist, bekommt den Punkt.',
    cls: WoLiegtDas,
    defaults: { target: 3, timeLimit: 0, map: 'mix' },
  },
  zuordnen: {
    name: 'Zuordnen',
    short: '10 Begriffe links, 11 rechts. Abwechselnd verbinden – wer zuerst falsch liegt, verliert die Runde.',
    cls: Zuordnen,
    defaults: { target: 2, timeLimit: 0 },
  },
  stimmts: {
    name: "Stimmt's?",
    short: 'Stimmt die Aussage oder nicht? Jede richtige Antwort gibt einen Punkt.',
    cls: Stimmts,
    defaults: { target: 5, timeLimit: 0 },
  },
  werweissmehr: {
    name: 'Wer weiß mehr?',
    short: 'Abwechselnd Begriffe einer Kategorie nennen. Wer nichts mehr weiß oder falsch liegt, verliert die Runde.',
    cls: WerWeissMehr,
    defaults: { target: 2, timeLimit: 30 },
  },
};

export function gameList() {
  return Object.entries(GAMES).map(([id, g]) => ({ id, name: g.name, short: g.short, defaults: g.defaults }));
}

export function sanitizeSettings(gameId, raw = {}) {
  const g = GAMES[gameId];
  if (!g) return null;
  const s = { ...g.defaults };
  const target = Number(raw.target);
  if (Number.isInteger(target) && target >= 1 && target <= 15) s.target = target;
  const t = Number(raw.timeLimit);
  if (Number.isInteger(t) && t >= 0 && t <= 300) s.timeLimit = t;
  if (gameId === 'woliegtdas' && typeof raw.map === 'string') s.map = raw.map;
  // Themen (bei „Wo liegt das?“ ohne Bedeutung)
  s.themes = Array.isArray(raw.themes) ? THEME_IDS.filter((t) => raw.themes.includes(t)) : [...THEME_IDS];
  if (!s.themes.length) s.themes = [...THEME_IDS];
  return s;
}
