// Rechen- und Logikfragen (Thema „Logik & Sprache“). Werden erzeugt statt aus Wikidata
// geladen – die Antworten sind also immer exakt richtig.
import { formatNumber } from '../shared/format.js';

const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const sup = (n) => String(n).split('').map((d) => SUP[d]).join('');
const fmt = (n) => formatNumber(n);

function isPrime(n) {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}
const digitSum = (n) => String(n).split('').reduce((s, d) => s + Number(d), 0);

/** Ein zufälliger Rechenausdruck mit ganzzahligem Ergebnis */
function expression(level = 1) {
  const kinds = [
    () => {
      const a = rnd(6, 19 + level * 10);
      const b = rnd(6, 19 + level * 5);
      return { text: `${a} × ${b}`, value: a * b };
    },
    () => {
      const a = rnd(11, 40 + level * 20);
      return { text: `${a}²`, value: a * a };
    },
    () => {
      const n = rnd(5, 11 + level * 3);
      return { text: `2${sup(n)}`, value: 2 ** n };
    },
    () => {
      const r = rnd(12, 35);
      return { text: `√${fmt(r * r)}`, value: r };
    },
    () => {
      const p = pick([5, 10, 15, 20, 25, 30, 40, 50, 75]);
      const base = rnd(2, 40) * 20;
      return { text: `${p} % von ${fmt(base)}`, value: (p * base) / 100 };
    },
    () => {
      const [z, n] = pick([[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [2, 5], [3, 5], [5, 8], [7, 10]]);
      const base = n * rnd(4, 40);
      return { text: `${z}/${n} von ${fmt(base)}`, value: (z * base) / n };
    },
    () => {
      const a = rnd(120, 999);
      const b = rnd(120, 999);
      return { text: `${fmt(a)} + ${fmt(b)}`, value: a + b };
    },
    () => {
      const a = rnd(500, 2000);
      const b = rnd(100, a - 50);
      return { text: `${fmt(a)} − ${fmt(b)}`, value: a - b };
    },
  ];
  return pick(kinds)();
}

const TIME_FACTS = [
  { subject: 'Sekunden an einem Tag', value: 86400 },
  { subject: 'Minuten in einer Woche', value: 10080 },
  { subject: 'Stunden in einem Jahr (365 Tage)', value: 8760 },
  { subject: 'Minuten in einem Jahr (365 Tage)', value: 525600 },
  { subject: 'Sekunden in einer Stunde', value: 3600 },
  { subject: 'Minuten an einem Tag', value: 1440 },
  { subject: 'Tage in 10 Jahren (mit Schaltjahren, z. B. 2001–2010)', value: 3652 },
  { subject: 'Sekunden in einer Woche', value: 604800 },
];

// ------------------------------------------------------------------ Schätzen
export const LOGIC_SCHAETZEN = [
  {
    id: 'logik-kopfrechnen',
    theme: 'logik',
    weight: 2,
    make() {
      const e = expression(2);
      return { key: `k:${e.text}`, category: 'Kopfrechnen', subject: e.text, text: 'Wie viel ist das?', value: e.value };
    },
  },
  {
    id: 'logik-zeit',
    theme: 'logik',
    weight: 1,
    make() {
      const f = pick(TIME_FACTS);
      return { key: `z:${f.subject}`, category: 'Zeit', subject: f.subject, text: 'Wie viele sind das?', value: f.value };
    },
  },
];

// ------------------------------------------------------------------ Sortieren
export const LOGIC_SORTIEREN = [
  {
    id: 'logik-rechnungen',
    theme: 'logik',
    weight: 2,
    make(n) {
      const items = [];
      const values = new Set();
      for (let t = 0; t < 200 && items.length < n; t++) {
        const e = expression(1);
        if (values.has(e.value) || items.some((it) => it.label === e.text)) continue;
        values.add(e.value);
        items.push({ id: `e${items.length}:${e.text}`, label: e.text, value: e.value, valueText: fmt(e.value) });
      }
      return { category: 'Rechnen', subjectText: 'diese Rechnungen', criterion: 'nach ihrem Ergebnis', asc: 'vom kleinsten zum größten', desc: 'vom größten zum kleinsten', items };
    },
  },
];

// ------------------------------------------------------------------ Stimmt's?
const STATEMENTS = [
  () => {
    const n = pick([rnd(11, 199) | 1, rnd(3, 30) * 2 + 1, pick([91, 51, 57, 87, 119, 133, 143, 161, 187, 209, 221, 247, 97, 89, 101, 113, 127, 131, 137, 149, 151, 157, 163, 167, 173, 179, 181, 191, 193, 197, 199])]);
    return { text: `${n} ist eine Primzahl.`, truth: isPrime(n), explanation: isPrime(n) ? `${n} ist nur durch 1 und sich selbst teilbar.` : `${n} = ${smallestFactor(n)} × ${n / smallestFactor(n)}` };
  },
  () => {
    const d = pick([3, 4, 6, 7, 8, 9, 11, 12, 13]);
    const n = Math.random() < 0.5 ? d * rnd(12, 150) : d * rnd(12, 150) + rnd(1, d - 1);
    return { text: `${fmt(n)} ist durch ${d} teilbar.`, truth: n % d === 0, explanation: `${fmt(n)} : ${d} = ${fmt(Math.floor(n / d))} Rest ${n % d}` };
  },
  () => {
    const [a, x, b, y] = pick([[2, 10, 10, 3], [3, 5, 5, 3], [2, 7, 5, 3], [4, 4, 3, 5], [2, 9, 3, 6], [5, 4, 4, 5], [2, 20, 10, 6], [6, 3, 3, 4], [7, 2, 2, 6], [9, 3, 3, 6]]);
    const left = a ** x;
    const right = b ** y;
    if (left === right) return null;
    return { text: `${a}${sup(x)} ist größer als ${b}${sup(y)}.`, truth: left > right, explanation: `${a}${sup(x)} = ${fmt(left)} · ${b}${sup(y)} = ${fmt(right)}` };
  },
  () => {
    const n = rnd(1000, 99999);
    const real = digitSum(n);
    const shown = Math.random() < 0.5 ? real : real + pick([-2, -1, 1, 2]);
    return { text: `Die Quersumme von ${fmt(n)} ist ${shown}.`, truth: shown === real, explanation: `Quersumme: ${real}` };
  },
  () => {
    const f = pick(TIME_FACTS);
    const factor = pick([0.8, 0.9, 1.1, 1.25]);
    const limit = Math.round((f.value * factor) / 100) * 100;
    return { text: `Es gibt mehr als ${fmt(limit)} ${f.subject}.`, truth: f.value > limit, explanation: `Es sind ${fmt(f.value)}.` };
  },
  () => {
    const e = expression(1);
    const shown = Math.random() < 0.5 ? e.value : e.value + pick([-10, -2, -1, 1, 2, 10]);
    return { text: `${e.text} = ${fmt(shown)}`, truth: shown === e.value, explanation: `Richtig ist ${fmt(e.value)}.` };
  },
];
function smallestFactor(n) {
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return d;
  return n;
}

export const LOGIC_STIMMTS = {
  id: 'logik-aussagen',
  theme: 'logik',
  weight: 1,
  make() {
    for (let t = 0; t < 20; t++) {
      const s = pick(STATEMENTS)();
      if (s) return { key: `t:l:${s.text}`, category: 'Mathe', ...s };
    }
    return null;
  },
};

// ------------------------------------------------------------------ Zuordnen
export const LOGIC_ZUORDNEN = [
  {
    id: 'logik-ergebnisse',
    theme: 'logik',
    weight: 1,
    make() {
      const pairs = [];
      const values = new Set();
      for (let t = 0; t < 300 && pairs.length < 11; t++) {
        const e = expression(1);
        if (values.has(e.value) || pairs.some((p) => p.text === e.text)) continue;
        values.add(e.value);
        pairs.push(e);
      }
      if (pairs.length < 11) return null;
      const [extra, ...ten] = pairs;
      return {
        category: 'Rechnen',
        prompt: 'Ordnet jeder Rechnung ihr Ergebnis zu.',
        leftTitle: 'Rechnung',
        rightTitle: 'Ergebnis',
        pairs: ten.map((e, i) => ({ l: { id: `l${i}`, label: e.text }, r: { id: `v${e.value}`, label: fmt(e.value) } })),
        distractor: { id: `v${extra.value}`, label: fmt(extra.value) },
      };
    },
  },
];

// ------------------------------------------------------------------ Wer weiß mehr?
const primes = [];
for (let n = 2; n < 100; n++) if (isPrime(n)) primes.push(n);
export const LOGIC_LISTS = [
  {
    id: 'primzahlen',
    theme: 'logik',
    title: 'Primzahlen unter 100',
    prompt: 'Nennt Primzahlen, die kleiner als 100 sind!',
    items: primes.map((p) => ({ id: `p${p}`, label: String(p), aliases: [] })),
  },
  {
    id: 'quadratzahlen',
    theme: 'logik',
    title: 'Quadratzahlen bis 400',
    prompt: 'Nennt Quadratzahlen von 1 bis 400 (1, 4, 9, …)!',
    items: Array.from({ length: 20 }, (_, i) => (i + 1) ** 2).map((q) => ({ id: `q${q}`, label: String(q), aliases: [] })),
  },
];

// Feste Listen mit eindeutigem Inhalt
export const STATIC_LISTS = [
  {
    id: 'planeten',
    theme: 'natur',
    title: 'Planeten des Sonnensystems',
    prompt: 'Nennt die Planeten unseres Sonnensystems!',
    items: ['Merkur', 'Venus', 'Erde', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptun'].map((p) => ({
      id: `pl:${p}`,
      label: p,
      aliases: { Merkur: ['Mercury'], Erde: ['Earth'], Neptun: ['Neptune'] }[p] ?? [],
    })),
  },
  {
    id: 'sternzeichen',
    theme: 'wissen',
    title: 'Sternzeichen',
    prompt: 'Nennt die zwölf Sternzeichen (Tierkreiszeichen)!',
    items: ['Widder', 'Stier', 'Zwillinge', 'Krebs', 'Löwe', 'Jungfrau', 'Waage', 'Skorpion', 'Schütze', 'Steinbock', 'Wassermann', 'Fische'].map((z) => ({
      id: `sz:${z}`,
      label: z,
      aliases: [],
    })),
  },
];
