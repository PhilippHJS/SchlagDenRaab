// Erzeugt Fragen aus den Datenpools. Jede Funktion bekommt ein Set `used`, in dem bereits
// gestellte Fragen eines Raums stehen, damit sich nichts wiederholt.
import { DATA } from './data.js';
import { MAPS, haversineKm, inBounds } from '../shared/maps.js';
import { formatValue, formatNumber } from '../shared/format.js';
import { THEME_IDS } from '../shared/themes.js';
import { LOGIC_SCHAETZEN, LOGIC_SORTIEREN, LOGIC_STIMMTS, LOGIC_ZUORDNEN, LOGIC_LISTS, STATIC_LISTS } from './logic.js';

export const rnd = (n) => Math.floor(Math.random() * n);
export const pick = (arr) => arr[rnd(arr.length)];
export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function weighted(entries) {
  const total = entries.reduce((s, e) => s + e.w, 0);
  let r = Math.random() * total;
  for (const e of entries) if ((r -= e.w) < 0) return e.v;
  return entries.at(-1)?.v;
}

const fmt = (cat, v) => formatValue(v, cat);

/**
 * Wählt ausgewogen nach Thema: erst ein Thema (gleich wahrscheinlich unter den erlaubten,
 * die für dieses Spiel etwas haben), dann einen Kandidaten daraus nach Gewicht.
 * candidates: [{ theme, weight, ... }]
 */
export function pickBalanced(candidates, themes) {
  const allowed = new Set(themes?.length ? themes : THEME_IDS);
  let pool = candidates.filter((c) => allowed.has(c.theme ?? 'geo'));
  if (!pool.length) pool = candidates; // Auswahl passt nicht zu diesem Spiel: alles erlauben
  if (!pool.length) return null;
  const present = [...new Set(pool.map((c) => c.theme ?? 'geo'))];
  const theme = pick(present);
  return weighted(pool.filter((c) => (c.theme ?? 'geo') === theme).map((c) => ({ v: c, w: c.weight ?? 1 })));
}
/** Welche Themen gibt es für ein Spiel überhaupt? (für die Anzeige in der Lobby) */
export function themesFor(gameId) {
  const facts = DATA.facts.categories;
  const lists = {
    schaetzen: [...facts.filter((c) => c.schaetzen), ...LOGIC_SCHAETZEN],
    sortieren: [...facts.filter((c) => c.sortieren), ...LOGIC_SORTIEREN],
    zuordnen: [...DATA.pairs.relations, ...LOGIC_ZUORDNEN],
    stimmts: [...facts.filter((c) => c.vergleich), ...DATA.pairs.relations.filter((r) => r.stimmt), LOGIC_STIMMTS, { theme: 'geo' }],
    werweissmehr: [...DATA.lists.lists, ...LOGIC_LISTS, ...STATIC_LISTS],
  }[gameId];
  return lists ? THEME_IDS.filter((t) => lists.some((c) => (c.theme ?? 'geo') === t)) : [];
}
const capitalize = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** Ersetzt {a}, {b}, {l}, {r}, {l.dat}, {r.dat} in Satzvorlagen */
function fill(template, vars) {
  let text = template.replace(/\{(\w)(?:\.(\w+))?\}/g, (_, key, form) => {
    const v = vars[key];
    if (!v) return '';
    return (form && v[form]) || v.nom || v.label;
  });
  // Plural-Subjekt am Satzanfang („Die Philippinen sind …“)
  if (template.startsWith('{a}') && vars.a?.pl) text = text.replace(/^(.+?) ist /, '$1 sind ').replace(/^(.+?) hat /, '$1 haben ');
  return capitalize(text.replace(/\bvon dem /g, 'vom ').replace(/\bin dem /g, 'im '));
}

/** Zwei Werte gelten als „verschieden genug“, um sie eindeutig zu sortieren/vergleichen. */
function distinct(cat, a, b, factor = 1) {
  if (cat.minAbsGap) return Math.abs(a - b) >= cat.minAbsGap * factor;
  if (cat.kind === 'year') return Math.abs(a - b) >= Math.max(1, cat.minGap ?? 1) * factor;
  const gap = cat.minGap ?? 0.03;
  return Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-9) >= gap * factor;
}

// ---------------------------------------------------------------- Städte-Entfernungen
function distanceCities(cat) {
  return cat.cities ?? [];
}
function cityPair(cat) {
  const cities = distanceCities(cat);
  for (let t = 0; t < 50; t++) {
    const a = pick(cities);
    const b = pick(cities);
    if (a.id === b.id) continue;
    const d = Math.round(haversineKm(a.lat, a.lon, b.lat, b.lon));
    if (d < (cat.minKm ?? 150)) continue;
    const [x, y] = [a, b].sort((p, q) => p.id.localeCompare(q.id));
    return { id: `${x.id}-${y.id}`, label: `${a.label} – ${b.label}`, a, b, value: d };
  }
  return null;
}

// ---------------------------------------------------------------- Schätzen
export function schaetzenQuestion(used, { themes } = {}) {
  const cats = [...DATA.facts.categories.filter((c) => c.schaetzen && (c.items?.length >= 10 || c.cities?.length >= 10)), ...LOGIC_SCHAETZEN];
  if (!cats.length) return null;
  for (let t = 0; t < 200; t++) {
    const cat = pickBalanced(cats, themes);
    if (cat.make) {
      const g = cat.make();
      const key = `s:${cat.id}:${g.key}`;
      if (used.has(key)) continue;
      used.add(key);
      return { id: key, category: g.category, subject: g.subject, hint: null, text: g.text, unit: '', kind: 'number', decimals: 0, value: g.value, stand: null, answerText: formatNumber(g.value) };
    }
    let item;
    if (cat.kind === 'distance') {
      item = cityPair(cat);
      if (!item) continue;
      item.text = cat.schaetzen.replace('{a}', item.a.label).replace('{b}', item.b.label);
    } else {
      item = pick(cat.items);
    }
    const key = `s:${cat.id}:${item.id}`;
    if (used.has(key)) continue;
    used.add(key);
    const kind = cat.kind === 'distance' ? 'number' : cat.kind;
    return {
      id: key,
      category: cat.title,
      subject: item.label,
      hint: item.hint ?? null,
      text: item.text ?? cat.schaetzen,
      unit: cat.unit,
      kind,
      decimals: cat.decimals ?? 0,
      value: item.value,
      stand: item.stand ?? null,
      answerText: fmt({ ...cat, kind }, item.value),
    };
  }
  return null;
}

// ---------------------------------------------------------------- Sortieren
export function sortierenQuestion(used, { themes } = {}) {
  const cats = [...DATA.facts.categories.filter((c) => c.sortieren && (c.items?.length >= 14 || c.cities?.length >= 10)), ...LOGIC_SORTIEREN];
  if (!cats.length) return null;
  for (let t = 0; t < 100; t++) {
    const cat = pickBalanced(cats, themes);
    const n = 8 + rnd(5);
    const direction = Math.random() < 0.5 ? 'asc' : 'desc';
    if (cat.make) {
      const g = cat.make(n);
      if (g.items.length < n) continue;
      return {
        id: `o:${cat.id}:${g.items.map((i) => i.label).join(',')}`,
        category: g.category,
        prompt: `Ordnet ${g.subjectText} ${g.criterion} – ${direction === 'asc' ? g.asc : g.desc}.`,
        direction,
        unit: '',
        kind: 'number',
        decimals: 0,
        items: g.items.map((it) => ({ ...it, hint: null })),
      };
    }
    let candidates;
    if (cat.kind === 'distance') {
      candidates = [];
      const seen = new Set();
      for (let k = 0; k < 300 && candidates.length < 80; k++) {
        const p = cityPair(cat);
        if (p && !seen.has(p.id)) {
          seen.add(p.id);
          candidates.push(p);
        }
      }
    } else {
      candidates = shuffle(cat.items);
    }
    const chosen = [];
    const labels = new Set();
    for (const it of candidates) {
      if (labels.has(it.label)) continue;
      if (chosen.every((c) => distinct(cat, c.value, it.value))) {
        chosen.push(it);
        labels.add(it.label);
        if (chosen.length === n) break;
      }
    }
    if (chosen.length < n) continue;
    const key = `o:${cat.id}:${chosen.map((c) => c.id).sort().join(',')}`;
    if (used.has(key)) continue;
    used.add(key);
    const s = cat.sortieren;
    const kind = cat.kind === 'distance' ? 'number' : cat.kind;
    return {
      id: key,
      category: cat.title,
      prompt: `Ordnet ${s.subject} ${s.criterion} – ${direction === 'asc' ? s.asc : s.desc}.`,
      direction,
      unit: cat.unit,
      kind,
      decimals: cat.decimals ?? 0,
      items: chosen.map((c) => ({
        id: c.id,
        label: c.label,
        hint: c.hint ?? null,
        value: c.value,
        valueText: fmt({ ...cat, kind }, c.value),
      })),
    };
  }
  return null;
}

// ---------------------------------------------------------------- Wo liegt das?
const mapPlaceCache = new Map();
export function clearCaches() {
  mapPlaceCache.clear();
}
export function placesForMap(mapId) {
  if (mapPlaceCache.has(mapId)) return mapPlaceCache.get(mapId);
  const map = MAPS[mapId];
  const { places, countries } = DATA.places;
  const list = places.filter((p) => {
    if (!inBounds(map, p.lat, p.lon)) return false;
    if (map.countries && !map.countries.includes(p.country)) return false;
    if (map.continents) {
      const conts = countries[p.country]?.continents ?? [];
      if (!conts.some((c) => map.continents.includes(c))) return false;
    }
    const minSl = map.minSl?.[p.kind] ?? 0;
    if ((p.sl ?? 0) < minSl) return false;
    if (p.kind === 'stadt' && map.minPop && (p.pop ?? 0) < map.minPop) return false;
    return true;
  });
  mapPlaceCache.set(mapId, list);
  return list;
}

export function availableMaps() {
  return Object.keys(MAPS).filter((id) => placesForMap(id).length >= 15);
}

export function placeQuestion(mapChoice, used) {
  const maps = availableMaps();
  if (!maps.length) return null;
  for (let t = 0; t < 200; t++) {
    const mapId =
      mapChoice && mapChoice !== 'mix' && maps.includes(mapChoice)
        ? mapChoice
        : weighted(maps.map((id) => ({ v: id, w: MAPS[id].weight ?? 1 })));
    const place = pick(placesForMap(mapId));
    const key = `w:${place.id}`;
    if (used.has(key)) continue;
    used.add(key);
    return { id: key, mapId, label: place.label, kind: place.kind, lat: place.lat, lon: place.lon, hint: place.hint ?? null };
  }
  return null;
}

// ---------------------------------------------------------------- Zuordnen
export function zuordnenQuestion(used, { themes } = {}) {
  const rels = [...DATA.pairs.relations.filter((r) => r.zuordnen !== false && r.pairs.length >= 14), ...LOGIC_ZUORDNEN];
  if (!rels.length) return null;
  for (let t = 0; t < 100; t++) {
    const rel = pickBalanced(rels, themes);
    if (rel.make) {
      const g = rel.make();
      if (!g) continue;
      return {
        id: `z:${rel.id}:${g.pairs.map((p) => p.l.label).join(',')}`,
        category: g.category,
        prompt: g.prompt,
        leftTitle: g.leftTitle,
        rightTitle: g.rightTitle,
        left: shuffle(g.pairs.map((p) => ({ id: p.l.id, label: p.l.label, hint: null }))),
        right: shuffle([...g.pairs.map((p) => p.r), g.distractor]),
        solution: Object.fromEntries(g.pairs.map((p) => [p.l.id, p.r.id])),
        distractor: g.distractor.id,
      };
    }
    const chosen = [];
    const leftLabels = new Set();
    const rightLabels = new Set();
    for (const p of shuffle(rel.pairs)) {
      const r = p.r[0]; // bekannteste richtige Antwort anzeigen, alle anderen gelten trotzdem
      if (leftLabels.has(p.l.label) || rightLabels.has(r.label)) continue;
      const rIds = new Set(p.r.map((x) => x.id));
      // Eindeutigkeit: kein bereits gewählter Begriff darf auch zu r passen und umgekehrt
      const conflict = chosen.some((c) => c.rIds.has(r.id) || rIds.has(c.right.id) || c.right.label === r.label);
      if (conflict) continue;
      chosen.push({ left: p.l, right: r, rIds });
      leftLabels.add(p.l.label);
      rightLabels.add(r.label);
      if (chosen.length === 10) break;
    }
    if (chosen.length < 10) continue;
    // elfter Begriff rechts, der zu keinem linken passt
    let distractor = null;
    for (const p of shuffle(rel.pairs)) {
      const r = p.r[0];
      if (rightLabels.has(r.label) || chosen.some((c) => c.rIds.has(r.id) || c.left.id === p.l.id)) continue;
      distractor = r;
      break;
    }
    if (!distractor) continue;
    const key = `z:${rel.id}:${chosen.map((c) => c.left.id).sort().join(',')}`;
    if (used.has(key)) continue;
    used.add(key);
    return {
      id: key,
      category: rel.title,
      prompt: rel.prompt,
      leftTitle: rel.leftTitle,
      rightTitle: rel.rightTitle,
      left: shuffle(chosen.map((c) => ({ id: c.left.id, label: c.left.label, hint: c.left.hint ?? null }))),
      right: shuffle([...chosen.map((c) => ({ id: c.right.id, label: c.right.label })), { id: distractor.id, label: distractor.label }]),
      solution: Object.fromEntries(chosen.map((c) => [c.left.id, c.right.id])),
      distractor: distractor.id,
    };
  }
  return null;
}

// ---------------------------------------------------------------- Stimmt's?
function compareStatement(used, cat) {
  for (let t = 0; t < 100; t++) {
    const a = pick(cat.items);
    const b = pick(cat.items);
    if (a.id === b.id || a.label === b.label) continue;
    if (!distinct(cat, a.value, b.value, 2)) continue;
    // Nicht zu offensichtlich: Abstand höchstens Faktor 3 bzw. 80 Jahre
    if (cat.kind === 'year' ? Math.abs(a.value - b.value) > 80 : Math.max(a.value, b.value) / Math.max(Math.min(a.value, b.value), 1e-9) > 3) continue;
    const key = `t:c:${cat.id}:${[a.id, b.id].sort().join(',')}`;
    if (used.has(key)) continue;
    used.add(key);
    const tmpl = Math.random() < 0.5 ? cat.vergleich.more : cat.vergleich.less;
    const isMore = tmpl === cat.vergleich.more;
    const truth = isMore ? a.value > b.value : a.value < b.value;
    return {
      id: key,
      category: cat.title,
      text: fill(tmpl, { a, b }),
      truth,
      explanation: `${a.label}: ${fmt(cat, a.value)} · ${b.label}: ${fmt(cat, b.value)}`,
    };
  }
  return null;
}

const DIRS = [
  { word: 'nördlicher', axis: 'lat', sign: 1 },
  { word: 'südlicher', axis: 'lat', sign: -1 },
  { word: 'östlicher', axis: 'lon', sign: 1 },
  { word: 'westlicher', axis: 'lon', sign: -1 },
];
function geoStatement(used) {
  const cities = DATA.places.places.filter((p) => p.kind === 'stadt' && (p.pop ?? 0) >= 800000 && (p.sl ?? 0) >= 100);
  if (cities.length < 20) return null;
  for (let t = 0; t < 200; t++) {
    const a = pick(cities);
    const b = pick(cities);
    if (a.id === b.id || a.country === b.country) continue;
    const dir = pick(DIRS);
    const diff = (a[dir.axis] - b[dir.axis]) * dir.sign;
    const absDiff = Math.abs(diff);
    // überraschend, aber eindeutig: 1–8 Grad Unterschied
    if (absDiff < 1 || absDiff > 8) continue;
    if (dir.axis === 'lon' && Math.abs(a.lon - b.lon) > 90) continue;
    const key = `t:g:${[a.id, b.id].sort().join(',')}:${dir.axis}`;
    if (used.has(key)) continue;
    used.add(key);
    const deg = (v, pos, neg) => `${Math.abs(v).toFixed(1).replace('.', ',')}° ${v >= 0 ? pos : neg}`;
    const coord = (p) => (dir.axis === 'lat' ? deg(p.lat, 'N', 'S') : deg(p.lon, 'O', 'W'));
    return {
      id: key,
      category: 'Lage',
      text: `${a.label} liegt ${dir.word} als ${b.label}.`,
      truth: diff > 0,
      explanation: `${a.label}: ${coord(a)} · ${b.label}: ${coord(b)}`,
    };
  }
  return null;
}

function relationStatement(used, rel) {
  for (let t = 0; t < 100; t++) {
    const p = pick(rel.pairs);
    const key = `t:r:${rel.id}:${p.l.id}`;
    if (used.has(key)) continue;
    let truth = Math.random() < 0.5;
    let r;
    if (truth) {
      r = p.r[0];
    } else {
      const validIds = new Set(p.r.map((x) => x.id));
      const decoys = (p.decoys ?? []).filter((d) => !validIds.has(d.id));
      if (decoys.length) {
        r = pick(decoys);
      } else {
        // Plausible falsche Antwort: möglichst aus demselben Kontinent
        const cont = p.r[0].cont;
        const near = cont ? rel.pairs.filter((q) => q.r[0].cont === cont && !validIds.has(q.r[0].id)) : [];
        const other = near.length && Math.random() < 0.85 ? pick(near) : pick(rel.pairs);
        r = other.r[0];
        if (validIds.has(r.id) || p.r.some((x) => x.label === r.label)) continue;
      }
    }
    used.add(key);
    return {
      id: key,
      category: rel.title,
      text: fill(rel.stimmt, { l: p.l, r }),
      truth,
      explanation: truth ? null : `Richtig: ${p.r.map((x) => x.label).join(' / ')}`,
    };
  }
  return null;
}

export function stimmtsQuestion(used, { themes } = {}) {
  const candidates = [
    ...DATA.facts.categories.filter((c) => c.vergleich && c.items?.length >= 10).map((c) => ({ theme: c.theme, weight: c.weight ?? 1, gen: () => compareStatement(used, c) })),
    ...DATA.pairs.relations.filter((r) => r.stimmt && r.pairs.length >= 10).map((r) => ({ theme: r.theme, weight: r.weight ?? 1, gen: () => relationStatement(used, r) })),
    { theme: 'geo', weight: 2, gen: () => geoStatement(used) },
    {
      theme: LOGIC_STIMMTS.theme,
      weight: 3,
      gen: () => {
        for (let t = 0; t < 20; t++) {
          const q = LOGIC_STIMMTS.make();
          if (!q || used.has(q.key)) continue;
          used.add(q.key);
          return { id: q.key, category: q.category, text: q.text, truth: q.truth, explanation: q.explanation };
        }
        return null;
      },
    },
  ];
  for (let t = 0; t < 30; t++) {
    const c = pickBalanced(candidates, themes);
    const q = c?.gen();
    if (q) return q;
  }
  return null;
}

// ---------------------------------------------------------------- Wer weiß mehr?
export function listQuestion(used, { themes } = {}) {
  const all = [...DATA.lists.lists, ...LOGIC_LISTS, ...STATIC_LISTS].filter((l) => l.items.length >= 8);
  if (!all.length) return null;
  const allowed = new Set(themes?.length ? themes : THEME_IDS);
  const lists = all.some((l) => allowed.has(l.theme)) ? all.filter((l) => allowed.has(l.theme)) : all;
  const fresh = lists.filter((l) => !used.has(`l:${l.id}`));
  const list = pickBalanced(fresh.length ? fresh : lists, themes);
  used.add(`l:${list.id}`);
  return list;
}
