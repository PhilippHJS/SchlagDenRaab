// Baut aus den Rohdaten (data/raw/*.json) die Datenpools für die Spiele (data/pools/*.json).
//   node scripts/build-pools.mjs
//
// Zuverlässigkeits-Regeln:
//   - nur Einträge mit deutschem Namen
//   - widersprüchliche Werte (z. B. zwei verschiedene Höhen) -> Eintrag wird verworfen
//   - Bekanntheit über Anzahl Wikipedia-Sprachversionen (sl); pro Kategorie nur die bekanntesten
//   - Jahreszahlen nur bei mindestens jahresgenauer Angabe

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data/raw');
const OUT = path.join(ROOT, 'data/pools');
fs.mkdirSync(OUT, { recursive: true });

const summary = [`# Datenpools (${new Date().toISOString().slice(0, 10)})`, ''];
const warn = (msg) => summary.push(`- ⚠️ ${msg}`);

function load(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(RAW, name + '.json'), 'utf8')).items;
  } catch {
    warn(`Rohdaten fehlen: ${name}`);
    return {};
  }
}
const ds = new Proxy({}, { get: (cache, name) => (cache[name] ??= load(name)) });
const entries = (name) => Object.entries(ds[name]).map(([id, it]) => ({ id, ...it }));

// ------------------------------------------------------------------ Wert-Helfer
const RANK_ORDER = { Preferred: 0, Normal: 1 };
function bestRank(vals) {
  if (!vals?.length) return [];
  const best = Math.min(...vals.map((v) => RANK_ORDER[v.rank] ?? 1));
  return vals.filter((v) => (RANK_ORDER[v.rank] ?? 1) === best);
}

/** Eindeutige Zahl: mehrere Werte nur erlaubt, wenn sie höchstens `spread` voneinander abweichen */
function quantity(vals, spread = 0.02) {
  const vs = bestRank(vals).map((v) => v.v).filter((v) => Number.isFinite(v) && v > 0);
  if (!vs.length) return null;
  const min = Math.min(...vs);
  const max = Math.max(...vs);
  if ((max - min) / max > spread) return null;
  return vs.sort((a, b) => a - b)[Math.floor(vs.length / 2)];
}

/** Aktuellster Wert (z. B. Einwohner) – bevorzugt Preferred, dann jüngstes Datum */
function latest(vals) {
  const vs = bestRank(vals).filter((v) => Number.isFinite(v.v) && v.v > 0);
  if (!vs.length) return null;
  vs.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const top = vs[0];
  const sameDate = vs.filter((v) => (v.date ?? '') === (top.date ?? ''));
  if (sameDate.length > 1) {
    const mn = Math.min(...sameDate.map((v) => v.v));
    const mx = Math.max(...sameDate.map((v) => v.v));
    if ((mx - mn) / mx > 0.05) return null;
  }
  return { v: top.v, year: top.date ? Number(top.date.slice(0, 4)) : null };
}

function parseYear(t) {
  const m = /^([+-]?)(\d+)-/.exec(t ?? '');
  if (!m) return null;
  const y = Number(m[2]);
  return m[1] === '-' ? -y : y;
}

/** Jahreszahl. mode 'min': frühestes Jahr (z. B. Erstveröffentlichung), 'unique': nur wenn alle Angaben übereinstimmen */
function year(vals, mode = 'unique') {
  const ys = (vals ?? []).filter((v) => v.prec >= 9 && v.rank !== 'Deprecated').map((v) => parseYear(v.t)).filter((y) => y !== null);
  if (!ys.length) return null;
  const uniq = [...new Set(ys)];
  if (mode === 'min') return Math.min(...uniq);
  return uniq.length === 1 ? uniq[0] : null;
}

// Verknüpfte Elemente mit Namen, bekannteste zuerst
// Orte, die für ein Spiel unpassend (Gedenkstätten) oder mehrdeutig (Allerweltsnamen) sind
const UNSUITABLE = /\bKZ\b|Konzentrationslager|Vernichtungslager|Gedenkstätte|Mahnmal|Massaker|Gefängnis/i;
const GENERIC = new Set(['Frauenkirche', 'Dom', 'Rathaus', 'Marienkirche', 'Nikolaikirche', 'Stadtkirche', 'Neues Museum', 'Altes Museum', 'Zwinger', 'Residenz', 'Messeturm', 'Fernsehturm', 'Stadtschloss', 'Kathedrale', 'Münster', 'Hauptbahnhof', 'Olympiastadion', 'Nationalmuseum', 'Nationalstadion', 'Nationaltheater', 'Königspalast', 'Großer Basar', 'Schloss Montsoreau']);
const suitable = (it) => !UNSUITABLE.test(it.label) && !GENERIC.has(it.label);
const named = (vals) => (vals ?? []).filter((v) => v.label && !/^Q\d+$/.test(v.label)).sort((a, b) => (b.sl ?? 0) - (a.sl ?? 0));
const BAD_AUTHOR = /verschiedene|unbekannt|anonym|various|unknown/i;
const firstLabel = (vals) => named(vals)[0]?.label ?? null;
const now = new Date().getFullYear();

function topBySl(list, n) {
  return [...list].sort((a, b) => b.sl - a.sl).slice(0, n);
}

// ------------------------------------------------------------------ Ländernamen mit Artikel
const ARTICLE = {
  Schweiz: 'f', Türkei: 'f', Slowakei: 'f', Mongolei: 'f', Ukraine: 'f', Elfenbeinküste: 'f',
  'Dominikanische Republik': 'f', 'Zentralafrikanische Republik': 'f', 'Demokratische Republik Kongo': 'f',
  'Republik Kongo': 'f', 'Volksrepublik China': 'f', 'Republik Moldau': 'f', 'Tschechische Republik': 'f',
  Irak: 'm', Iran: 'm', Jemen: 'm', Libanon: 'm', Sudan: 'm', Südsudan: 'm', Tschad: 'm', Niger: 'm', Senegal: 'm', Oman: 'm', Vatikan: 'm',
  'Vereinigte Staaten': 'pl', 'Vereinigte Arabische Emirate': 'pl', Niederlande: 'pl', Philippinen: 'pl', Malediven: 'pl',
  Seychellen: 'pl', Komoren: 'pl', Salomonen: 'pl', Bahamas: 'pl', Marshallinseln: 'pl', 'Föderierte Staaten von Mikronesien': 'pl',
  'Vereinigtes Königreich': 'n',
};
function adjDecline(label, kasus) {
  // „Vereinigte Staaten“ -> „Vereinigten Staaten(n)“, „Vereinigtes Königreich“ -> „Vereinigte/Vereinigten Königreich“
  if (label === 'Vereinigtes Königreich') return kasus === 'nom' ? 'Vereinigte Königreich' : 'Vereinigten Königreich';
  let s = label
    .replace(/^Vereinigte /, 'Vereinigten ')
    .replace(/^Föderierte /, 'Föderierten ')
    .replace(/Arabische Emirate$/, kasus === 'dat' ? 'Arabischen Emiraten' : 'Arabischen Emirate')
    .replace(/^Dominikanische /, kasus === 'dat' ? 'Dominikanischen ' : 'Dominikanische ')
    .replace(/^Zentralafrikanische /, kasus === 'dat' ? 'Zentralafrikanischen ' : 'Zentralafrikanische ')
    .replace(/^Demokratische /, kasus === 'dat' ? 'Demokratischen ' : 'Demokratische ')
    .replace(/^Tschechische /, kasus === 'dat' ? 'Tschechischen ' : 'Tschechische ');
  if (kasus === 'dat' && ARTICLE[label] === 'pl' && !/[ns]$/.test(s)) s += 'n';
  return s;
}
function countryForms(label) {
  const g = ARTICLE[label];
  if (!g) return { nom: label, dat: label };
  const art = { f: ['die', 'der'], m: ['der', 'dem'], pl: ['die', 'den'], n: ['das', 'dem'] }[g];
  return { nom: `${art[0]} ${adjDecline(label, 'nom')}`, dat: `${art[1]} ${adjDecline(label, 'dat')}`, pl: g === 'pl' };
}

// ------------------------------------------------------------------ Länder
const states = entries('laender').map((c) => {
  const pop = latest(c.props.einwohner);
  return {
    ...c,
    pop,
    area: quantity(c.props.flaeche, 0.05),
    continents: (c.props.kontinent ?? []).map((k) => k.id),
    capitals: named(c.props.hauptstadt),
    iso2: c.props.iso2?.[0] ?? null,
    forms: countryForms(c.label),
  };
});
const stateById = Object.fromEntries(states.map((s) => [s.id, s]));
summary.push(`Staaten: ${states.length}`);
if (states.length < 180 || states.length > 215) warn(`ungewöhnliche Anzahl Staaten: ${states.length}`);
for (const must of ['Deutschland', 'Frankreich', 'Vereinigte Staaten', 'Volksrepublik China', 'Niederlande', 'Dänemark', 'Australien']) {
  if (!states.some((s) => s.label === must)) warn(`Staat fehlt: ${must}`);
}
const countryLabel = (id) => stateById[id]?.label ?? null;
const countryHint = (vals, max = 2) => {
  const ls = (vals ?? []).map((v) => countryLabel(v.id) ?? null).filter(Boolean);
  return ls.length ? [...new Set(ls)].slice(0, max).join(' / ') : null;
};

// ------------------------------------------------------------------ Fakten-Kategorien
const categories = [];
function addCategory(cfg, items) {
  const clean = items.filter((it) => it && it.value != null && Number.isFinite(it.value) && it.label);
  // gleiche Namen -> nur den bekanntesten behalten
  const byLabel = new Map();
  for (const it of clean.sort((a, b) => b.sl - a.sl)) if (!byLabel.has(it.label)) byLabel.set(it.label, it);
  let list = [...byLabel.values()];
  if (cfg.limit) list = list.slice(0, cfg.limit);
  summary.push(`- Fakten **${cfg.id}**: ${list.length}${list.length ? ` (z. B. ${list.slice(0, 3).map((i) => `${i.label}=${i.value}`).join(', ')})` : ''}`);
  if (list.length < 15) {
    warn(`Kategorie ${cfg.id} zu klein (${list.length}) – ausgelassen`);
    return;
  }
  categories.push({
    ...cfg,
    items: list.map(({ id, label, hint, value, sl, stand, nom, pl }) => ({ id, label, hint: hint ?? null, value, sl, stand: stand ?? null, ...(nom && nom !== label ? { nom } : {}), ...(pl ? { pl } : {}) })),
  });
}

const SORT_YEAR = (subject) => ({ subject, criterion: 'chronologisch', asc: 'vom ältesten zum neuesten', desc: 'vom neuesten zum ältesten' });
const SORT_BIG = (subject, criterion, unitWord) => ({
  subject,
  criterion,
  asc: `vom kleinsten zum größten ${unitWord}`.trim(),
  desc: `vom größten zum kleinsten ${unitWord}`.trim(),
});

addCategory(
  {
    id: 'berg-hoehe', title: 'Berge', unit: 'm', kind: 'number', limit: 250, minGap: 0.015,
    schaetzen: 'Wie hoch ist dieser Berg?',
    sortieren: { subject: 'diese Berge', criterion: 'nach ihrer Höhe', asc: 'vom niedrigsten zum höchsten', desc: 'vom höchsten zum niedrigsten' },
    vergleich: { more: '{a} ist höher als {b}.', less: '{a} ist niedriger als {b}.' },
  },
  entries('berge').map((m) => ({ id: m.id, label: m.label, sl: m.sl, value: quantity(m.props.hoehe, 0.01), hint: countryHint(m.props.land) })).filter((m) => m.value > 200 && m.value < 9000),
);

addCategory(
  {
    id: 'land-einwohner', title: 'Länder', unit: 'Einwohner', kind: 'number', limit: 160, minGap: 0.05,
    schaetzen: 'Wie viele Einwohner hat dieses Land?',
    sortieren: { subject: 'diese Länder', criterion: 'nach ihrer Einwohnerzahl', asc: 'von den wenigsten zu den meisten Einwohnern', desc: 'von den meisten zu den wenigsten Einwohnern' },
    vergleich: { more: '{a} hat mehr Einwohner als {b}.', less: '{a} hat weniger Einwohner als {b}.' },
  },
  states.filter((s) => s.pop && s.pop.year >= now - 12).map((s) => ({ id: s.id, label: s.label, nom: s.forms.nom, pl: s.forms.pl, sl: s.sl, value: s.pop.v, stand: s.pop.year })),
);

addCategory(
  {
    id: 'land-flaeche', title: 'Länder', unit: 'km²', kind: 'number', limit: 160, minGap: 0.05,
    schaetzen: 'Wie groß ist die Fläche dieses Landes?',
    sortieren: { subject: 'diese Länder', criterion: 'nach ihrer Fläche', asc: 'vom kleinsten zum größten', desc: 'vom größten zum kleinsten' },
    vergleich: { more: '{a} ist flächenmäßig größer als {b}.', less: '{a} ist flächenmäßig kleiner als {b}.' },
  },
  states.filter((s) => s.area).map((s) => ({ id: s.id, label: s.label, nom: s.forms.nom, pl: s.forms.pl, sl: s.sl, value: Math.round(s.area / 1e6) })),
);

// Städte (Welt + ausgewählte Länder + Deutschland)
const cityMap = new Map();
for (const name of ['staedte_welt', 'staedte_laender']) {
  for (const c of entries(name)) {
    const pop = latest(c.props.einwohner);
    const coord = c.props.coord?.[0];
    const country = c.props.land?.map((l) => l.id).find((id) => stateById[id]);
    if (!coord || !country) continue;
    cityMap.set(c.id, { id: c.id, label: c.label, sl: c.sl, pop, lat: coord.lat, lon: coord.lon, country });
  }
}
const citiesDe = [];
for (const c of entries('staedte_de')) {
  const pop = latest(c.props.einwohner);
  const coord = c.props.coord?.[0];
  if (!coord || !pop) continue;
  const city = { id: c.id, label: c.label, sl: c.sl, pop, lat: coord.lat, lon: coord.lon, country: 'Q183', kfz: c.props.kfz ?? [], aliases: c.aliases ?? [] };
  citiesDe.push(city);
  cityMap.set(c.id, { ...cityMap.get(c.id), ...city });
}
const cities = [...cityMap.values()];
summary.push(`Städte gesamt: ${cities.length} (davon Deutschland: ${citiesDe.length})`);

addCategory(
  {
    id: 'stadt-einwohner-welt', title: 'Städte der Welt', unit: 'Einwohner', kind: 'number', limit: 200, minGap: 0.05,
    schaetzen: 'Wie viele Einwohner hat diese Stadt?',
    sortieren: { subject: 'diese Städte', criterion: 'nach ihrer Einwohnerzahl', asc: 'von den wenigsten zu den meisten Einwohnern', desc: 'von den meisten zu den wenigsten Einwohnern' },
    vergleich: { more: '{a} hat mehr Einwohner als {b}.', less: '{a} hat weniger Einwohner als {b}.' },
  },
  cities.filter((c) => c.pop && c.pop.v >= 300000 && c.pop.year >= now - 15).map((c) => ({ id: c.id, label: c.label, sl: c.sl, value: c.pop.v, stand: c.pop.year, hint: countryLabel(c.country) })),
);

addCategory(
  {
    id: 'stadt-einwohner-de', title: 'Deutsche Städte', unit: 'Einwohner', kind: 'number', limit: 120, minGap: 0.04,
    schaetzen: 'Wie viele Einwohner hat diese Stadt?',
    sortieren: { subject: 'diese Städte', criterion: 'nach ihrer Einwohnerzahl', asc: 'von den wenigsten zu den meisten Einwohnern', desc: 'von den meisten zu den wenigsten Einwohnern' },
    vergleich: { more: '{a} hat mehr Einwohner als {b}.', less: '{a} hat weniger Einwohner als {b}.' },
  },
  citiesDe.filter((c) => c.pop.v >= 80000 && c.pop.year >= now - 10).map((c) => ({ id: c.id, label: c.label, sl: c.sl, value: c.pop.v, stand: c.pop.year })),
);

const bl = entries('bundeslaender').map((b) => {
  // Stadtstaaten Berlin und Hamburg haben in Wikidata keine eigene Hauptstadt
  if (!named(b.props.hauptstadt).length && ['Berlin', 'Hamburg'].includes(b.label)) b.props.hauptstadt = [{ id: b.id, label: b.label, sl: b.sl }];
  return b;
});
summary.push(`Bundesländer: ${bl.length}`);
if (bl.length !== 16) warn(`Bundesländer: ${bl.length} statt 16`);
addCategory(
  {
    id: 'bundesland-einwohner', title: 'Bundesländer', unit: 'Einwohner', kind: 'number', minGap: 0.04, weight: 0.7,
    schaetzen: 'Wie viele Einwohner hat dieses Bundesland?',
    sortieren: { subject: 'diese Bundesländer', criterion: 'nach ihrer Einwohnerzahl', asc: 'von den wenigsten zu den meisten Einwohnern', desc: 'von den meisten zu den wenigsten Einwohnern' },
    vergleich: { more: '{a} hat mehr Einwohner als {b}.', less: '{a} hat weniger Einwohner als {b}.' },
  },
  bl.map((b) => {
    const p = latest(b.props.einwohner);
    return p && { id: b.id, label: b.label, sl: b.sl, value: p.v, stand: p.year };
  }),
);
addCategory(
  {
    id: 'bundesland-flaeche', title: 'Bundesländer', unit: 'km²', kind: 'number', minGap: 0.04, weight: 0.7,
    schaetzen: 'Wie groß ist die Fläche dieses Bundeslandes?',
    sortieren: { subject: 'diese Bundesländer', criterion: 'nach ihrer Fläche', asc: 'vom kleinsten zum größten', desc: 'vom größten zum kleinsten' },
    vergleich: { more: '{a} ist flächenmäßig größer als {b}.', less: '{a} ist flächenmäßig kleiner als {b}.' },
  },
  bl.map((b) => {
    const a = quantity(b.props.flaeche, 0.03);
    return a && { id: b.id, label: b.label, sl: b.sl, value: Math.round(a / 1e6) };
  }),
);

addCategory(
  {
    id: 'fluss-laenge', title: 'Flüsse', unit: 'km', kind: 'number', limit: 200, minGap: 0.04,
    schaetzen: 'Wie lang ist dieser Fluss?',
    sortieren: { subject: 'diese Flüsse', criterion: 'nach ihrer Länge', asc: 'vom kürzesten zum längsten', desc: 'vom längsten zum kürzesten' },
    vergleich: { more: '{a} ist länger als {b}.', less: '{a} ist kürzer als {b}.' },
  },
  entries('fluesse').map((r) => {
    const l = quantity(r.props.laenge, 0.03);
    return l && { id: r.id, label: r.label, sl: r.sl, value: Math.round(l / 1000), hint: countryHint(r.props.land) };
  }).filter((r) => r && r.value >= 100),
);

addCategory(
  {
    id: 'see-flaeche', title: 'Seen', unit: 'km²', kind: 'number', limit: 150, minGap: 0.05,
    schaetzen: 'Wie groß ist die Fläche dieses Sees?',
    sortieren: { subject: 'diese Seen', criterion: 'nach ihrer Fläche', asc: 'vom kleinsten zum größten', desc: 'vom größten zum kleinsten' },
    vergleich: { more: '{a} ist größer als {b}.', less: '{a} ist kleiner als {b}.' },
  },
  entries('seen').map((r) => {
    const a = quantity(r.props.flaeche, 0.05);
    return a && { id: r.id, label: r.label, sl: r.sl, value: Math.round(a / 1e6), hint: countryHint(r.props.land) };
  }).filter((r) => r && r.value >= 5),
);

addCategory(
  {
    id: 'insel-flaeche', title: 'Inseln', unit: 'km²', kind: 'number', limit: 150, minGap: 0.05,
    schaetzen: 'Wie groß ist die Fläche dieser Insel?',
    sortieren: { subject: 'diese Inseln', criterion: 'nach ihrer Fläche', asc: 'von der kleinsten zur größten', desc: 'von der größten zur kleinsten' },
    vergleich: { more: '{a} ist größer als {b}.', less: '{a} ist kleiner als {b}.' },
  },
  entries('inseln').map((r) => {
    const a = quantity(r.props.flaeche, 0.05);
    return a && { id: r.id, label: r.label, sl: r.sl, value: Math.round(a / 1e6), hint: countryHint(r.props.land) };
  }).filter((r) => r && r.value >= 20),
);

addCategory(
  {
    id: 'bauwerk-hoehe', title: 'Bauwerke', unit: 'm', kind: 'number', limit: 150, minGap: 0.03,
    schaetzen: 'Wie hoch ist dieses Bauwerk?',
    sortieren: { subject: 'diese Bauwerke', criterion: 'nach ihrer Höhe', asc: 'vom niedrigsten zum höchsten', desc: 'vom höchsten zum niedrigsten' },
    vergleich: { more: '{a} ist höher als {b}.', less: '{a} ist niedriger als {b}.' },
  },
  entries('bauwerke_hoehe').map((r) => {
    const v = quantity(r.props.hoehe, 0.02);
    const ort = firstLabel(r.props.ort);
    const land = countryHint(r.props.land, 1);
    return v && { id: r.id, label: r.label, sl: r.sl, value: Math.round(v), hint: [ort, land].filter(Boolean).join(', ') || null };
  }).filter((r) => r && r.value >= 60 && r.value < 1000),
);

addCategory(
  {
    id: 'stadion-plaetze', title: 'Stadien', unit: 'Plätze', kind: 'number', limit: 120, minGap: 0.04,
    schaetzen: 'Wie viele Zuschauer passen in dieses Stadion?',
    sortieren: { subject: 'diese Stadien', criterion: 'nach ihrer Kapazität', asc: 'von den wenigsten zu den meisten Plätzen', desc: 'von den meisten zu den wenigsten Plätzen' },
    vergleich: { more: '{a} hat mehr Plätze als {b}.', less: '{a} hat weniger Plätze als {b}.' },
  },
  entries('stadien').map((r) => {
    const v = latest(r.props.kapazitaet);
    return v && { id: r.id, label: r.label, sl: r.sl, value: v.v, hint: countryHint(r.props.land, 1) };
  }).filter((r) => r && r.value >= 15000),
);

const yearCat = (id, title, dsName, prop, mode, cfg, hintFn, limit = 250, minYear = -3000) =>
  addCategory(
    { id, title, unit: '', kind: 'year', limit, minGap: 1, ...cfg },
    entries(dsName).map((r) => {
      const y = Array.isArray(prop) ? prop.map((p) => year(r.props[p], mode)).find((v) => v != null) : year(r.props[prop], mode);
      return y != null && y >= minYear && y <= now && { id: r.id, label: r.label, sl: r.sl, value: y, hint: hintFn?.(r) ?? null };
    }),
  );

yearCat('film-jahr', 'Filme', 'filme', 'datum', 'min', {
  schaetzen: 'In welchem Jahr kam dieser Film heraus?',
  sortieren: SORT_YEAR('diese Filme'),
  vergleich: { more: 'Der Film „{a}“ ist neuer als „{b}“.', less: 'Der Film „{a}“ ist älter als „{b}“.' },
}, (r) => (firstLabel(r.props.regie) ? `Regie: ${firstLabel(r.props.regie)}` : null), 300, 1890);

yearCat('buch-jahr', 'Bücher', 'buecher', ['datum', 'entstehung'], 'min', {
  schaetzen: 'In welchem Jahr erschien dieses Buch?',
  sortieren: SORT_YEAR('diese Bücher'),
  vergleich: { more: '„{a}“ erschien später als „{b}“.', less: '„{a}“ erschien früher als „{b}“.' },
}, (r) => (firstLabel(r.props.autor) ? `von ${firstLabel(r.props.autor)}` : null), 250, 1400);

yearCat('person-geburt', 'Berühmte Persönlichkeiten', 'personen', 'geburt', 'unique', {
  schaetzen: 'In welchem Jahr wurde diese Person geboren?',
  sortieren: { subject: 'diese Personen', criterion: 'nach ihrem Geburtsjahr', asc: 'vom frühesten zum spätesten', desc: 'vom spätesten zum frühesten' },
  vergleich: { more: '{a} wurde später geboren als {b}.', less: '{a} wurde früher geboren als {b}.' },
}, null, 300, 1000);

yearCat('band-gruendung', 'Bands', 'bands', 'gruendung', 'unique', {
  schaetzen: 'In welchem Jahr wurde diese Band gegründet?',
  sortieren: { subject: 'diese Bands', criterion: 'nach ihrem Gründungsjahr', asc: 'von der ältesten zur jüngsten', desc: 'von der jüngsten zur ältesten' },
  vergleich: { more: '{a} wurde später gegründet als {b}.', less: '{a} wurde früher gegründet als {b}.' },
}, (r) => countryHint(r.props.herkunft, 1), 200, 1900);

yearCat('unternehmen-gruendung', 'Unternehmen', 'unternehmen', 'gruendung', 'unique', {
  schaetzen: 'In welchem Jahr wurde dieses Unternehmen gegründet?',
  sortieren: SORT_YEAR('diese Unternehmen'),
  vergleich: { more: '{a} wurde später gegründet als {b}.', less: '{a} wurde früher gegründet als {b}.' },
}, (r) => countryHint(r.props.land, 1), 200, 1500);

yearCat('album-jahr', 'Alben', 'alben', 'datum', 'min', {
  schaetzen: 'In welchem Jahr erschien dieses Album?',
  sortieren: SORT_YEAR('diese Alben'),
  vergleich: { more: '„{a}“ erschien später als „{b}“.', less: '„{a}“ erschien früher als „{b}“.' },
  weight: 0.6,
}, (r) => firstLabel(r.props.interpret), 200, 1950);

yearCat('song-jahr', 'Songs', 'songs', 'datum', 'min', {
  schaetzen: 'In welchem Jahr erschien dieser Song?',
  sortieren: SORT_YEAR('diese Songs'),
  vergleich: { more: '„{a}“ erschien später als „{b}“.', less: '„{a}“ erschien früher als „{b}“.' },
  weight: 0.6,
}, (r) => firstLabel(r.props.interpret), 200, 1950);

yearCat('oper-urauffuehrung', 'Opern', 'opern', 'urauffuehrung', 'min', {
  schaetzen: 'In welchem Jahr wurde diese Oper uraufgeführt?',
  sortieren: SORT_YEAR('diese Opern'),
  vergleich: { more: '„{a}“ wurde später uraufgeführt als „{b}“.', less: '„{a}“ wurde früher uraufgeführt als „{b}“.' },
  weight: 0.6,
}, (r) => firstLabel(r.props.komponist), 120, 1600);

yearCat('gemaelde-jahr', 'Gemälde', 'gemaelde', 'entstehung', 'unique', {
  schaetzen: 'In welchem Jahr entstand dieses Gemälde?',
  sortieren: SORT_YEAR('diese Gemälde'),
  vergleich: { more: '„{a}“ ist jünger als „{b}“.', less: '„{a}“ ist älter als „{b}“.' },
  weight: 0.6,
}, (r) => firstLabel(r.props.maler), 150, 1200);

const elements = entries('elemente')
  .map((e) => ({ ...e, number: latest(e.props.ordnungszahl)?.v, symbol: e.props.symbol?.[0] }))
  .filter((e) => Number.isInteger(e.number) && e.number >= 1 && e.number <= 118);
summary.push(`Chemische Elemente: ${elements.length}`);
addCategory(
  {
    id: 'element-ordnungszahl', title: 'Chemische Elemente', unit: '', kind: 'number', minAbsGap: 1, weight: 0.5,
    schaetzen: 'Welche Ordnungszahl hat dieses chemische Element?',
    sortieren: { subject: 'diese Elemente', criterion: 'nach ihrer Ordnungszahl', asc: 'von der kleinsten zur größten', desc: 'von der größten zur kleinsten' },
    vergleich: { more: '{a} hat eine höhere Ordnungszahl als {b}.', less: '{a} hat eine niedrigere Ordnungszahl als {b}.' },
  },
  elements.map((e) => ({ id: e.id, label: e.label, sl: e.sl, value: e.number })),
);

// Entfernungen zwischen Städten (werden im Spiel berechnet)
const worldCities = topBySl(cities.filter((c) => c.pop?.v >= 500000), 120).map(({ id, label, lat, lon, sl }) => ({ id, label, lat, lon, sl }));
const deCities = topBySl(citiesDe.filter((c) => c.pop.v >= 100000), 60).map(({ id, label, lat, lon, sl }) => ({ id, label, lat, lon, sl }));
for (const [id, title, list, minKm] of [
  ['entfernung-welt', 'Entfernungen (Welt)', worldCities, 300],
  ['entfernung-de', 'Entfernungen (Deutschland)', deCities, 40],
]) {
  summary.push(`- Entfernungen **${id}**: ${list.length} Städte`);
  if (list.length < 15) {
    warn(`zu wenige Städte für ${id}`);
    continue;
  }
  categories.push({
    id, title, unit: 'km', kind: 'distance', minGap: 0.04, minKm, weight: 1.5, cities: list,
    schaetzen: 'Wie weit ist es Luftlinie von {a} nach {b}?',
    sortieren: { subject: 'diese Städtepaare', criterion: 'nach ihrer Entfernung (Luftlinie)', asc: 'von der kürzesten zur längsten', desc: 'von der längsten zur kürzesten' },
  });
}

// ------------------------------------------------------------------ Orte für „Wo liegt das?“
const places = [];
const placeSeen = new Set();
function addPlace(p) {
  if (!p.lat || placeSeen.has(p.id) || !stateById[p.country]) return;
  placeSeen.add(p.id);
  places.push(p);
}
for (const c of cities) addPlace({ id: c.id, label: c.label, kind: 'stadt', lat: c.lat, lon: c.lon, country: c.country, sl: c.sl, pop: c.pop?.v ?? null });
for (const m of entries('berge')) {
  const coord = m.props.coord?.[0];
  const country = m.props.land?.map((l) => l.id).find((id) => stateById[id]);
  if (coord && country) addPlace({ id: m.id, label: m.label, kind: 'berg', lat: coord.lat, lon: coord.lon, country, sl: m.sl });
}
for (const name of ['sehenswuerdigkeiten', 'bauwerke_hoehe']) {
  for (const s of entries(name).filter(suitable)) {
    const coord = s.props.coord?.[0];
    const country = s.props.land?.map((l) => l.id).find((id) => stateById[id]);
    if (coord && country) addPlace({ id: s.id, label: s.label, kind: 'bauwerk', lat: coord.lat, lon: coord.lon, country, sl: s.sl });
  }
}
const countryInfo = Object.fromEntries(states.map((s) => [s.id, { label: s.label, iso2: s.iso2, continents: s.continents }]));
summary.push(`Orte: ${places.length} (Städte ${places.filter((p) => p.kind === 'stadt').length}, Berge ${places.filter((p) => p.kind === 'berg').length}, Bauwerke ${places.filter((p) => p.kind === 'bauwerk').length})`);

// ------------------------------------------------------------------ Zuordnungen
const relations = [];
function addRelation(cfg, pairs) {
  const clean = [];
  const seenL = new Set();
  for (const p of pairs.sort((a, b) => b.sl - a.sl)) {
    if (!p || !p.l?.label || !p.r?.length || seenL.has(p.l.label)) continue;
    const r = p.r.filter((x) => x.label && !/^Q\d+$/.test(x.label) && x.label !== p.l.label);
    if (!r.length) continue;
    seenL.add(p.l.label);
    clean.push({ ...p, r });
    if (cfg.limit && clean.length >= cfg.limit) break;
  }
  summary.push(`- Zuordnung **${cfg.id}**: ${clean.length}${clean.length ? ` (z. B. ${clean.slice(0, 2).map((p) => `${p.l.label} → ${p.r.map((x) => x.label).join('/')}`).join('; ')})` : ''}`);
  if (clean.length < 14) {
    warn(`Zuordnung ${cfg.id} zu klein – ausgelassen`);
    return;
  }
  relations.push({ ...cfg, pairs: clean.map(({ l, r, sl, decoys }) => ({ l, r, sl, ...(decoys?.length ? { decoys } : {}) })) });
}
const ent = (v) => ({ id: v.id, label: v.label });
const str = (s) => ({ id: 's:' + s, label: s });
const countryEnt = (id) => (stateById[id] ? { id, label: stateById[id].label, dat: stateById[id].forms.dat } : null);
const cityByCountry = {};
for (const c of cities) (cityByCountry[c.country] ??= []).push(c);

addRelation(
  { id: 'land-hauptstadt', title: 'Hauptstädte', leftTitle: 'Land', rightTitle: 'Hauptstadt', prompt: 'Ordnet jedem Land seine Hauptstadt zu.', stimmt: 'Die Hauptstadt von {l.dat} ist {r}.', limit: 150, weight: 1.5 },
  states.map((s) => {
    const capIds = new Set(s.capitals.map((c) => c.id));
    const decoys = topBySl((cityByCountry[s.id] ?? []).filter((c) => !capIds.has(c.id)), 3).map(ent);
    return { l: { id: s.id, label: s.label, dat: s.forms.dat }, r: s.capitals.map(ent), sl: s.sl, decoys };
  }),
);
addRelation(
  { id: 'bundesland-hauptstadt', title: 'Landeshauptstädte', leftTitle: 'Bundesland', rightTitle: 'Landeshauptstadt', prompt: 'Ordnet jedem Bundesland seine Landeshauptstadt zu.', stimmt: 'Die Landeshauptstadt von {l} ist {r}.' },
  bl.map((b) => ({ l: { id: b.id, label: b.label }, r: named(b.props.hauptstadt).map(ent), sl: b.sl })),
);
addRelation(
  { id: 'usstaat-hauptstadt', title: 'US-Bundesstaaten', leftTitle: 'Bundesstaat', rightTitle: 'Hauptstadt', prompt: 'Ordnet jedem US-Bundesstaat seine Hauptstadt zu.', stimmt: 'Die Hauptstadt des US-Bundesstaats {l} ist {r}.' },
  entries('us_staaten').map((b) => ({ l: { id: b.id, label: b.label }, r: named(b.props.hauptstadt).map(ent), sl: b.sl })),
);
addRelation(
  { id: 'element-symbol', title: 'Chemische Elemente', leftTitle: 'Element', rightTitle: 'Symbol', prompt: 'Ordnet jedem Element sein chemisches Symbol zu.', stimmt: 'Das chemische Symbol von {l} ist „{r}“.', limit: 80 },
  elements.filter((e) => e.symbol).map((e) => ({ l: { id: e.id, label: e.label }, r: [str(e.symbol)], sl: e.sl })),
);
const entityRel = (cfg, dsName, prop, limit, filter) =>
  addRelation(
    { limit, ...cfg },
    entries(dsName).filter(filter ?? (() => true)).map((r) => ({ l: { id: r.id, label: r.label }, r: named(r.props[prop]).map(ent), sl: r.sl })),
  );
entityRel({ id: 'buch-autor', title: 'Bücher', leftTitle: 'Buch', rightTitle: 'Autor/in', prompt: 'Ordnet jedem Buch zu, wer es geschrieben hat.', stimmt: '„{l}“ wurde von {r} geschrieben.' }, 'buecher', 'autor', 200, (r) => !named(r.props.autor).some((a) => BAD_AUTHOR.test(a.label)));
entityRel({ id: 'film-regie', title: 'Filme', leftTitle: 'Film', rightTitle: 'Regie', prompt: 'Ordnet jedem Film zu, wer Regie geführt hat.', stimmt: 'Bei „{l}“ hat {r} Regie geführt.' }, 'filme', 'regie', 250);
entityRel({ id: 'gemaelde-maler', title: 'Gemälde', leftTitle: 'Gemälde', rightTitle: 'Maler/in', prompt: 'Ordnet jedem Gemälde zu, wer es gemalt hat.', stimmt: '„{l}“ wurde von {r} gemalt.' }, 'gemaelde', 'maler', 150);
entityRel({ id: 'oper-komponist', title: 'Opern', leftTitle: 'Oper', rightTitle: 'Komponist', prompt: 'Ordnet jeder Oper ihren Komponisten zu.', stimmt: 'Die Oper „{l}“ stammt von {r}.' }, 'opern', 'komponist', 120);
entityRel({ id: 'album-interpret', title: 'Alben', leftTitle: 'Album', rightTitle: 'Interpret', prompt: 'Ordnet jedem Album zu, von wem es ist.', stimmt: '„{l}“ ist ein Album von {r}.' }, 'alben', 'interpret', 200);
entityRel({ id: 'song-interpret', title: 'Songs', leftTitle: 'Song', rightTitle: 'Interpret', prompt: 'Ordnet jedem Song zu, von wem er ist.', stimmt: '„{l}“ ist ein Song von {r}.' }, 'songs', 'interpret', 200);
entityRel({ id: 'berg-gebirge', title: 'Berge', leftTitle: 'Berg', rightTitle: 'Gebirge', prompt: 'Ordnet jedem Berg sein Gebirge zu.', stimmt: null }, 'berge', 'gebirge', 200);
entityRel({ id: 'fluss-muendung', title: 'Flüsse', leftTitle: 'Fluss', rightTitle: 'mündet in', prompt: 'Ordnet jedem Fluss zu, wo er mündet.', stimmt: null }, 'fluesse', 'muendung', 200);

addRelation(
  { id: 'land-kfz', title: 'Kfz-Kennzeichen', leftTitle: 'Land', rightTitle: 'Kennzeichen', prompt: 'Ordnet jedem Land sein internationales Kfz-Kennzeichen zu.', stimmt: 'Das internationale Kfz-Kennzeichen von {l.dat} ist „{r}“.', limit: 130 },
  states.map((s) => ({ l: { id: s.id, label: s.label, dat: s.forms.dat }, r: (s.props.kfz ?? []).map(str), sl: s.sl })),
);
addRelation(
  { id: 'land-tld', title: 'Internet-Endungen', leftTitle: 'Land', rightTitle: 'Endung', prompt: 'Ordnet jedem Land seine Internet-Endung zu.', stimmt: 'Die Internet-Endung von {l.dat} ist „{r}“.', limit: 130 },
  states.map((s) => ({ l: { id: s.id, label: s.label, dat: s.forms.dat }, r: named(s.props.tld).filter((t) => /^\.[a-z]{2}$/.test(t.label)).map(ent), sl: s.sl })),
);
addRelation(
  { id: 'land-waehrung', title: 'Währungen', leftTitle: 'Land', rightTitle: 'Währung', prompt: 'Ordnet jedem Land seine Währung zu.', stimmt: 'Die Währung von {l.dat} ist {r}.', limit: 130 },
  states.filter((s) => named(s.props.waehrung).length === 1).map((s) => ({ l: { id: s.id, label: s.label, dat: s.forms.dat }, r: named(s.props.waehrung).map(ent), sl: s.sl })),
);
addRelation(
  { id: 'stadt-kfz', title: 'Kfz-Kennzeichen', leftTitle: 'Stadt', rightTitle: 'Kennzeichen', prompt: 'Ordnet jeder Stadt ihr Kfz-Kennzeichen zu.', stimmt: 'Das Kfz-Kennzeichen von {l} ist „{r}“.', limit: 120 },
  citiesDe.filter((c) => c.kfz.length).map((c) => ({ l: { id: c.id, label: c.label }, r: c.kfz.filter((k) => /^[A-ZÄÖÜ]{1,3}$/.test(k)).map(str), sl: c.sl })),
);
const countryRel = (cfg, dsName, prop, limit, filter) =>
  addRelation(
    { limit, ...cfg },
    entries(dsName).filter(filter ?? (() => true)).map((r) => {
      const ids = [...new Set((r.props[prop] ?? []).map((v) => v.id))].filter((id) => stateById[id]);
      return { l: { id: r.id, label: r.label }, r: ids.map(countryEnt), sl: r.sl };
    }),
  );
countryRel({ id: 'bauwerk-land', title: 'Bauwerke', leftTitle: 'Bauwerk', rightTitle: 'Land', prompt: 'Ordnet jedes Bauwerk dem Land zu, in dem es steht.', stimmt: '{l} steht in {r.dat}.' }, 'sehenswuerdigkeiten', 'land', 250, suitable);
countryRel({ id: 'unternehmen-land', title: 'Unternehmen', leftTitle: 'Unternehmen', rightTitle: 'Land', prompt: 'Ordnet jedes Unternehmen seinem Heimatland zu.', stimmt: '{l} ist ein Unternehmen aus {r.dat}.' }, 'unternehmen', 'land', 200);
countryRel({ id: 'band-land', title: 'Bands', leftTitle: 'Band', rightTitle: 'Herkunft', prompt: 'Ordnet jede Band ihrem Herkunftsland zu.', stimmt: '{l} kommt aus {r.dat}.' }, 'bands', 'herkunft', 200);

// ------------------------------------------------------------------ Listen für „Wer weiß mehr?“
const lists = [];
function addList(cfg, items, expect) {
  const seen = new Set();
  const clean = [];
  for (const it of items) {
    if (!it?.label || seen.has(it.label)) continue;
    seen.add(it.label);
    const aliases = [...new Set((it.aliases ?? []).filter((a) => a && a !== it.label && a.length <= 60))];
    clean.push({ id: it.id, label: it.label, aliases });
  }
  const note = expect ? ` (erwartet ${expect})` : '';
  summary.push(`- Liste **${cfg.id}**: ${clean.length}${note}`);
  if (expect && Math.abs(clean.length - expect) > Math.max(1, expect * 0.05)) warn(`Liste ${cfg.id}: ${clean.length} statt ${expect} – ausgelassen`);
  else if (clean.length < 8) warn(`Liste ${cfg.id} zu klein – ausgelassen`);
  else lists.push({ ...cfg, items: clean.sort((a, b) => a.label.localeCompare(b.label, 'de')) });
}
const withAliases = (it, extra = []) => ({ id: it.id, label: it.label, aliases: [...(it.aliases ?? []), ...extra] });
const stripPrefix = (label, re) => (re.test(label) ? [label.replace(re, '')] : []);
const surnames = (label) => {
  const parts = label.replace(/\s*\(.*\)$/, '').split(' ');
  const out = [];
  if (parts.length > 1) out.push(parts.at(-1));
  const vonIdx = parts.findIndex((p) => /^(von|van|de|zu)$/i.test(p));
  if (vonIdx > 0) out.push(parts.slice(vonIdx).join(' '), parts.slice(vonIdx + 1).join(' '));
  return out;
};

addList({ id: 'bundeslaender', title: 'Deutsche Bundesländer', prompt: 'Nennt deutsche Bundesländer!' }, bl.map((b) => withAliases(b, stripPrefix(b.label, /^Freistaat /))), 16);
addList(
  { id: 'landeshauptstaedte', title: 'Landeshauptstädte', prompt: 'Nennt die Landeshauptstädte der deutschen Bundesländer!' },
  bl.flatMap((b) => named(b.props.hauptstadt).map((c) => ({ id: c.id, label: c.label, aliases: cityMap.get(c.id)?.aliases ?? [] }))),
  16,
);
addList({ id: 'us-staaten', title: 'US-Bundesstaaten', prompt: 'Nennt Bundesstaaten der USA!' }, entries('us_staaten').map((b) => withAliases(b)), 50);
addList({ id: 'kantone', title: 'Schweizer Kantone', prompt: 'Nennt Kantone der Schweiz!' }, entries('kantone').map((b) => withAliases(b, stripPrefix(b.label, /^Kanton /))), 26);
addList({ id: 'at-bundeslaender', title: 'Österreichische Bundesländer', prompt: 'Nennt österreichische Bundesländer!' }, entries('at_bundeslaender').map((b) => withAliases(b)), 9);
const KINGDOM = { Q756617: 'Q35', Q29999: 'Q55' }; // Königreich Dänemark/Niederlande -> Land
const members = (name) => {
  const out = new Map();
  for (const b of entries(name)) {
    const s = stateById[KINGDOM[b.id] ?? b.id];
    const it = s ? withAliases(s) : withAliases(b);
    out.set(it.id, it);
  }
  return [...out.values()];
};
addList({ id: 'eu', title: 'EU-Mitgliedstaaten', prompt: 'Nennt Mitgliedstaaten der Europäischen Union!' }, members('eu_mitglieder'), 27);
addList({ id: 'nato', title: 'NATO-Mitglieder', prompt: 'Nennt Mitgliedstaaten der NATO!' }, members('nato_mitglieder'), 32);
const de = stateById.Q183;
addList(
  { id: 'nachbarn-de', title: 'Nachbarländer Deutschlands', prompt: 'Nennt Länder, die an Deutschland grenzen!' },
  (de?.props.nachbarn ?? []).map((n) => stateById[n.id]).filter(Boolean).map((s) => withAliases(s)),
  9,
);
const CONTINENTS = [
  ['Q46', 'europa', 'Staaten Europas', 'Nennt Staaten, die (zumindest teilweise) in Europa liegen!'],
  ['Q15', 'afrika', 'Staaten Afrikas', 'Nennt Staaten in Afrika!'],
  ['Q48', 'asien', 'Staaten Asiens', 'Nennt Staaten, die (zumindest teilweise) in Asien liegen!'],
  ['Q18', 'suedamerika', 'Staaten Südamerikas', 'Nennt Staaten in Südamerika!'],
  ['Q49', 'nordamerika', 'Staaten Nord- und Mittelamerikas', 'Nennt Staaten in Nord- und Mittelamerika (inkl. Karibik)!'],
];
for (const [q, id, title, prompt] of CONTINENTS) addList({ id: 'staaten-' + id, title, prompt }, states.filter((s) => s.continents.includes(q)).map((s) => withAliases(s)));
addList(
  { id: 'hauptstaedte-europa', title: 'Hauptstädte Europas', prompt: 'Nennt Hauptstädte europäischer Staaten!' },
  states.filter((s) => s.continents.includes('Q46')).flatMap((s) => s.capitals.map((c) => ({ id: c.id, label: c.label, aliases: [] }))),
);
addList({ id: 'euro', title: 'Länder mit dem Euro', prompt: 'Nennt Staaten, in denen der Euro offizielle Währung ist!' }, states.filter((s) => s.continents.includes('Q46') && (s.props.waehrung ?? []).some((w) => w.id === 'Q4916')).map((s) => withAliases(s)));
addList({ id: 'grosse-laender', title: 'Länder mit über 50 Mio. Einwohnern', prompt: 'Nennt Länder mit mehr als 50 Millionen Einwohnern!' }, states.filter((s) => s.pop?.v > 50e6).map((s) => withAliases(s)));
addList({ id: 'elemente', title: 'Chemische Elemente', prompt: 'Nennt chemische Elemente!' }, elements.map((e) => withAliases(e, e.symbol ? [e.symbol] : [])), 118);
addList({ id: 'grossstaedte-de', title: 'Deutsche Großstädte', prompt: 'Nennt deutsche Städte mit mehr als 100.000 Einwohnern!' }, citiesDe.filter((c) => c.pop.v >= 100000).map((c) => withAliases(c)));
addList({ id: 'kanzler', title: 'Bundeskanzler', prompt: 'Nennt Bundeskanzler der Bundesrepublik Deutschland!' }, entries('bundeskanzler').map((p) => withAliases(p, surnames(p.label))));
addList({ id: 'bundespraesidenten', title: 'Bundespräsidenten', prompt: 'Nennt Bundespräsidenten der Bundesrepublik Deutschland!' }, entries('bundespraesidenten').map((p) => withAliases(p, surnames(p.label))));
addList({ id: 'us-praesidenten', title: 'US-Präsidenten', prompt: 'Nennt Präsidenten der Vereinigten Staaten!' }, entries('us_praesidenten').map((p) => withAliases(p, surnames(p.label))));
addList({ id: 'nationalparks-de', title: 'Nationalparks in Deutschland', prompt: 'Nennt Nationalparks in Deutschland!' }, entries('nationalparks_de').map((p) => withAliases(p, stripPrefix(p.label, /^Nationalpark /))), 16);

// ------------------------------------------------------------------ Schreiben
const write = (name, obj) => fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(obj));
const generatedAt = new Date().toISOString();
write('facts', { generatedAt, categories });
write('places', { generatedAt, places, countries: countryInfo });
write('pairs', { generatedAt, relations });
write('lists', { generatedAt, lists });
summary.push('', `Fakten-Kategorien: ${categories.length}, Zuordnungen: ${relations.length}, Listen: ${lists.length}, Orte: ${places.length}`);
fs.writeFileSync(path.join(OUT, '_summary.md'), summary.join('\n') + '\n');
console.log(summary.filter((l) => l.includes('⚠️') || l.startsWith('Fakten-')).join('\n'));
