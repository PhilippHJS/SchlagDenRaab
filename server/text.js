// Freitext-Abgleich für „Wer weiß mehr?“
//
// Strategie:
//   1. Normalisieren: Kleinschreibung, ä→ae, ß→ss, Akzente weg, Artikel und Satzzeichen weg.
//   2. Exakter Treffer auf Namen oder Alias (aus Wikidata + abgeleitete Kurzformen).
//   3. Sonst Tippfehler-Toleranz per Levenshtein-Distanz, abhängig von der Wortlänge.
//   Mehrdeutige unscharfe Treffer werden abgelehnt (der Gegner kann per Einspruch trotzdem zählen lassen).

const ARTICLES = /^(der|die|das|the|le|la|les|el|il)\s+/;

export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(ARTICLES, '')
    .replace(/\s+/g, '');
}

/** Tippfehler-Abstand (Levenshtein inkl. vertauschter Nachbarbuchstaben), bricht ab, sobald > max */
export function levenshtein(a, b, max = Infinity) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur[j] = d;
      if (d < rowMin) rowMin = d;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** Erlaubte Tippfehler abhängig von der Länge des normalisierten Worts. */
export function tolerance(len) {
  if (len <= 3) return 0;
  if (len <= 6) return 1;
  if (len <= 11) return 2;
  return 3;
}

/**
 * Baut einen Suchindex für eine Liste.
 * items: [{ id, label, aliases: [] }]
 */
export function buildIndex(items) {
  const entries = [];
  items.forEach((item, idx) => {
    const forms = new Set();
    for (const s of [item.label, ...(item.aliases ?? [])]) {
      const n = normalize(s);
      if (n.length >= 1) forms.add(n);
    }
    for (const form of forms) entries.push({ idx, form, exactOnly: form.length <= 3 });
  });
  return { items, entries };
}

/**
 * Sucht eine Eingabe im Index.
 * used: Set der bereits genannten Element-Indizes.
 * Rückgabe: { status: 'ok' | 'duplicate' | 'unknown' | 'ambiguous', idx?, distance? }
 */
export function matchAnswer(index, input, used = new Set()) {
  const q = normalize(input);
  if (!q) return { status: 'unknown' };

  // 1. exakte Treffer
  const exact = [...new Set(index.entries.filter((e) => e.form === q).map((e) => e.idx))];
  if (exact.length) {
    const free = exact.find((i) => !used.has(i));
    return free !== undefined ? { status: 'ok', idx: free, distance: 0 } : { status: 'duplicate', idx: exact[0], distance: 0 };
  }

  // 2. unscharfe Treffer
  const max = tolerance(q.length);
  if (max === 0) return { status: 'unknown' };
  let best = Infinity;
  let bestIdx = new Set();
  for (const e of index.entries) {
    if (e.exactOnly) continue;
    const allowed = Math.min(max, tolerance(e.form.length));
    if (allowed === 0) continue;
    const d = levenshtein(q, e.form, allowed);
    if (d > allowed) continue;
    if (d < best) {
      best = d;
      bestIdx = new Set([e.idx]);
    } else if (d === best) {
      bestIdx.add(e.idx);
    }
  }
  if (!bestIdx.size) return { status: 'unknown' };
  const candidates = [...bestIdx];
  const free = candidates.filter((i) => !used.has(i));
  if (free.length === 1) return { status: 'ok', idx: free[0], distance: best };
  if (free.length > 1) return { status: 'ambiguous', distance: best };
  return { status: 'duplicate', idx: candidates[0], distance: best };
}
