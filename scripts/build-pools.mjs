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
const entries = (name) => Object.entries(ds[name] ?? {}).map(([id, it]) => ({ id, ...it }));
// Kuratierte Datensätze: je Name nur der bekannteste Treffer
const bestPerLabel = (list) => {
  const m = new Map();
  for (const r of list) if (!m.has(r.label) || m.get(r.label).sl < r.sl) m.set(r.label, r);
  return [...m.values()];
};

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

// ------------------------------------------------------------------ Themen
const THEME_OF = {
  wissen: ['bauwerk-hoehe', 'unternehmen-gruendung', 'unternehmen-land', 'land-waehrung', 'bauwerk-land', 'eu', 'nato', 'euro', 'kanzler', 'bundespraesidenten', 'us-praesidenten', 'ereignis-jahr', 'erfindung-jahr', 'erfindung-erfinder'],
  natur: ['element-ordnungszahl', 'element-symbol', 'elemente', 'element-entdeckung', 'himmelskoerper-durchmesser', 'tier-gewicht', 'tier-taxon', 'raumfahrt-jahr'],
  sport: ['stadion-plaetze', 'verein-gruendung', 'fussballer-geburt', 'sportler-geburt', 'olympia-jahr', 'wm-jahr', 'verein-stadion', 'verein-land', 'fussballer-land', 'sportler-sportart', 'wm-gastgeber', 'olympia-ort', 'fussball-weltmeister', 'olympia-staedte'],
  pop: ['film-jahr', 'film-regie', 'album-jahr', 'album-interpret', 'song-jahr', 'song-interpret', 'band-gruendung', 'band-land', 'serie-start', 'videospiel-jahr', 'konsole-jahr', 'schauspieler-geburt', 'musiker-geburt', 'pokedex', 'videospiel-entwickler', 'konsole-hersteller', 'serie-sender', 'pokemon-gen1', 'nintendo-konsolen'],
  kultur: ['buch-jahr', 'buch-autor', 'oper-urauffuehrung', 'oper-komponist', 'gemaelde-jahr', 'gemaelde-maler', 'person-geburt'],
  essen: ['gericht-herkunft', 'kaese-herkunft', 'getraenk-herkunft'],
  logik: ['wort-en', 'wort-fr', 'wort-es', 'wort-it', 'land-amtssprache', 'eu-sprachen'],
};
const themeOf = (id) => Object.entries(THEME_OF).find(([, ids]) => ids.includes(id))?.[0] ?? 'geo';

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
    theme: themeOf(cfg.id),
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

// Nur bekannte Berge/Bauwerke (kuratierte Namensliste); ohne diese Daten nur die bekanntesten aus den großen Abfragen.
const bergeBekannt = (() => {
  const curated = bestPerLabel(entries('berge_bekannt'));
  return curated.length ? curated : entries('berge').filter((m) => m.sl >= 60);
})();
// Nur Statue ohne Sockel eingetragen → die Höhe wäre irreführend
const HEIGHT_UNCLEAR = new Set(['Freiheitsstatue', 'Hermannsdenkmal', 'Notre-Dame de Paris']);
const bauwerkeBekannt = (() => {
  const curated = bestPerLabel(entries('bauwerke_bekannt'));
  return curated.length ? curated : entries('bauwerke_hoehe').filter((r) => r.sl >= 45);
})();
// Sehenswürdigkeiten nur die bekanntesten (sonst viele Ausgrabungsstätten, die kaum jemand kennt) + kuratierte Bauwerke
const bekannteBauwerke = (() => {
  const seen = new Set();
  return [...entries('sehenswuerdigkeiten').filter((r) => r.sl >= 65), ...bauwerkeBekannt].filter((r) => !seen.has(r.id) && seen.add(r.id));
})();

addCategory(
  {
    id: 'berg-hoehe', title: 'Berge', unit: 'm', kind: 'number', limit: 250, minGap: 0.015,
    schaetzen: 'Wie hoch ist dieser Berg?',
    sortieren: { subject: 'diese Berge', criterion: 'nach ihrer Höhe', asc: 'vom niedrigsten zum höchsten', desc: 'vom höchsten zum niedrigsten' },
    vergleich: { more: '{a} ist höher als {b}.', less: '{a} ist niedriger als {b}.' },
  },
  bergeBekannt.map((m) => ({ id: m.id, label: m.label, sl: m.sl, value: quantity(m.props.hoehe, 0.01), hint: countryHint(m.props.land) })).filter((m) => m.value > 200 && m.value < 9000),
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
  bauwerkeBekannt.filter((r) => !HEIGHT_UNCLEAR.has(r.label)).map((r) => {
    // Bei bekannten Bauwerken mit mehreren Angaben (Dach/Spitze) zählt die Gesamthöhe = größter Wert
    const v = quantity(r.props.hoehe, 0.02) ?? Math.max(0, ...bestRank(r.props.hoehe).map((x) => x.v).filter(Number.isFinite));
    const ort = firstLabel(r.props.ort);
    const land = countryHint(r.props.land, 1);
    return v && { id: r.id, label: r.label, sl: r.sl, value: Math.round(v), hint: [ort, land].filter(Boolean).join(', ') || null };
  }).filter((r) => r && r.value >= 20 && r.value < 1000),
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

const yearCat = (id, title, dsName, prop, mode, cfg, hintFn, limit = 250, minYear = -3000, { maxYear = now, filter = () => true } = {}) =>
  addCategory(
    { id, title, unit: '', kind: 'year', limit, minGap: 1, ...cfg },
    entries(dsName).filter(filter).map((r) => {
      const y = Array.isArray(prop) ? prop.map((p) => year(r.props[p], mode)).find((v) => v != null) : year(r.props[prop], mode);
      // Steht die Jahreszahl schon im Namen („… 2022“), wäre die Frage geschenkt
      if (y != null && new RegExp(`\\b${Math.abs(y)}\\b`).test(r.label)) return null;
      return y != null && y >= minYear && y <= maxYear && { id: r.id, label: r.label, sl: r.sl, value: y, hint: hintFn?.(r) ?? null };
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


// ---------- Sport
// Litauische Vereine haben durch Bot-Artikel viele Sitelinks, sind aber kaum bekannt.
const knownClub = (r) => !(r.props.land ?? []).some((l) => l.id === 'Q37');
yearCat('verein-gruendung', 'Fußballvereine', 'fussballvereine', 'gruendung', 'unique', {
  schaetzen: 'In welchem Jahr wurde dieser Verein gegründet?',
  sortieren: { subject: 'diese Vereine', criterion: 'nach ihrem Gründungsjahr', asc: 'vom ältesten zum jüngsten', desc: 'vom jüngsten zum ältesten' },
  vergleich: { more: '{a} wurde später gegründet als {b}.', less: '{a} wurde früher gegründet als {b}.' },
}, (r) => countryHint(r.props.land, 1), 200, 1850, { filter: knownClub });

// Berufe, die bei Sport-/Pop-Personen auf eine Fehlzuordnung hindeuten (z. B. Politiker mit Hobby)
const hasJob = (r, ids) => (r.props.beruf ?? []).some((b) => ids.includes(b.id));
const POLITICIAN = ['Q82955', 'Q1028181', 'Q4964182'];
const NOT_ATHLETE = ['Q82955', 'Q36180', 'Q4964182', 'Q1622272', 'Q49757', 'Q33999', 'Q10800557', 'Q177220', 'Q639669', 'Q2526255'];
const PERSON_YEARS = { asc: 'vom ältesten zum jüngsten', desc: 'vom jüngsten zum ältesten' };
const personMore = { more: '{a} ist jünger als {b}.', less: '{a} ist älter als {b}.' };
yearCat('fussballer-geburt', 'Fußballer', 'fussballspieler', 'geburt', 'unique', {
  schaetzen: 'In welchem Jahr wurde dieser Fußballer geboren?',
  sortieren: { subject: 'diese Fußballer', criterion: 'nach ihrem Alter', ...PERSON_YEARS },
  vergleich: personMore,
}, (r) => firstLabel(r.props.land), 200, 1900, { filter: (r) => !hasJob(r, NOT_ATHLETE) && named(r.props.land).length });
// Nur Personen, deren Beruf ein Sport ist (P641 haben auch Politiker mit Hobby, Schauspieler …).
const ATHLETE = /(spieler|sportler|athlet|fahrer|boxer|läufer|schwimmer|ringer|turner|golfer|großmeister|kämpfer|reiter|springer)/i;
const NOT_ATHLETE_LABEL = /(schau|darsteller|kommentator|funktionär|trainer|manager)/i;
// Personen, die zwar einen Sportberuf eingetragen haben, aber für etwas anderes bekannt sind.
const NOT_KNOWN_AS_ATHLETE = new Set([
  'George H. W. Bush', 'Gerald Ford', 'Vladimir Nabokov', 'Haruki Murakami', 'John Wayne', 'Georg VI.', 'Buzz Aldrin',
  'Dwayne Johnson', 'Chuck Norris', 'George C. Marshall', 'Michael Clarke Duncan', 'Marcel Duchamp', 'George S. Patton',
  'Michael Crichton', 'Dean Martin', 'Edi Rama', 'Bob Hope', 'Lester Pearson', 'Marcus cheung curry ll', 'Aleister Crowley',
  'Will Ferrell', 'Urho Kekkonen', 'Kurt Russell', 'Burt Reynolds', 'Bud Spencer', 'Sunita Lyn Williams', 'Nick Nolte',
  'Gustav V.', 'Mickey Rourke', 'Andrew Bonar Law', 'Mahershala Ali', 'Joseph Campbell', 'Nicholas Sparks', 'Stephen Crane',
  'Jüri Ratas', 'Terry Crews', 'O. J. Simpson', 'Billy Crystal', 'Ed O’Neill', 'Jack Palance', 'Joschka Fischer',
  'Demis Hassabis', 'James Naismith', 'Pete Hegseth', 'Philip Noel-Baker', 'Cory Booker', 'Paul-Henri Spaak',
  'Pompeu Fabra i Poch', 'Tom Selleck', 'Roy Scheider', 'Paul Robeson', 'Mark Harmon', 'Sakis Rouvas', 'Roland Garros',
  'J. Cole', 'Edward Higgins White', 'Konstantinos Stefanopoulos', 'Richard Dean Anderson', 'Charles M. Schulz', 'Redfoo',
  'Victor McLaglen', 'Timothy Olyphant', 'Katherine Langford', 'Viktor Dyk', 'Margherita Hack', 'John Turner',
  'Vytautas Landsbergis', 'Mario Cuomo', 'Thomas Kretschmann', 'Heinrich Harrer', 'Henry Thomas Buckle', 'Carl Weathers',
  'George Wallace', 'Magdalena Abakanowicz', 'Kathryn Newton', 'Carmen Kass', 'George Floyd', 'Glenn Jacobs',
]);
const isAthlete = (r) => (r.props.beruf ?? []).some((b) => b.label && ATHLETE.test(b.label) && !NOT_ATHLETE_LABEL.test(b.label))
  && !NOT_KNOWN_AS_ATHLETE.has(r.label) && !(r.props.sport ?? []).some((s) => s.id === 'Q2736');
yearCat('sportler-geburt', 'Sportler', 'sportler', 'geburt', 'unique', {
  schaetzen: 'In welchem Jahr wurde diese Person geboren?',
  sortieren: { subject: 'diese Sportler', criterion: 'nach ihrem Alter', ...PERSON_YEARS },
  vergleich: personMore,
}, (r) => firstLabel(r.props.sport), 200, 1900, { filter: isAthlete });

const olympiaEditions = entries('olympia').map((o) => {
  const y = year(o.props.start, 'min') ?? year(o.props.datum, 'min');
  const orte = named(o.props.ort);
  return { ...o, year: y, ort: orte.length === 1 ? orte[0] : null };
}).filter((o) => o.year && o.year <= now && o.ort);
const ortCount = {};
for (const o of olympiaEditions) ortCount[o.ort.label] = (ortCount[o.ort.label] ?? 0) + 1;
addCategory(
  {
    id: 'olympia-jahr', title: 'Olympische Spiele', unit: '', kind: 'year', minGap: 1,
    schaetzen: 'In welchem Jahr fanden diese Olympischen Sommerspiele statt?',
    sortieren: { subject: 'diese Olympischen Sommerspiele', criterion: 'chronologisch', asc: 'von den frühesten zu den spätesten', desc: 'von den spätesten zu den frühesten' },
    vergleich: { more: 'Die {a} waren später als die {b}.', less: 'Die {a} waren früher als die {b}.' },
  },
  olympiaEditions.filter((o) => ortCount[o.ort.label] === 1).map((o) => ({ id: o.id, label: `Sommerspiele in ${o.ort.label}`, sl: o.sl, value: o.year })),
);

const wmEditions = entries('wm_turniere').map((w) => {
  const y = year(w.props.start, 'min') ?? year(w.props.datum, 'min');
  const hosts = (w.props.gastgeber ?? []).map((g) => g.id).filter((id) => stateById[id]);
  return { ...w, year: y, hosts };
}).filter((w) => w.year && w.year <= now);
summary.push(`Fußball-WMs: ${wmEditions.length}`);

// ---------- Popkultur & Gaming
yearCat('serie-start', 'Fernsehserien', 'serien', 'start', 'min', {
  schaetzen: 'In welchem Jahr startete diese Serie?',
  sortieren: { subject: 'diese Serien', criterion: 'nach ihrem Start', asc: 'von der ältesten zur neuesten', desc: 'von der neuesten zur ältesten' },
  vergleich: { more: '„{a}“ startete später als „{b}“.', less: '„{a}“ startete früher als „{b}“.' },
}, (r) => firstLabel(r.props.sender), 200, 1950);
yearCat('videospiel-jahr', 'Videospiele', 'videospiele', 'datum', 'min', {
  schaetzen: 'In welchem Jahr erschien dieses Videospiel?',
  sortieren: { subject: 'diese Videospiele', criterion: 'nach ihrem Erscheinungsjahr', asc: 'vom ältesten zum neuesten', desc: 'vom neuesten zum ältesten' },
  vergleich: { more: '„{a}“ erschien später als „{b}“.', less: '„{a}“ erschien früher als „{b}“.' },
}, (r) => firstLabel(r.props.entwickler), 250, 1970);
yearCat('konsole-jahr', 'Spielkonsolen', 'konsolen', 'datum', 'min', {
  schaetzen: 'In welchem Jahr kam diese Konsole auf den Markt?',
  sortieren: { subject: 'diese Konsolen', criterion: 'nach ihrem Erscheinungsjahr', asc: 'von der ältesten zur neuesten', desc: 'von der neuesten zur ältesten' },
  vergleich: { more: 'Die {a} erschien später als die {b}.', less: 'Die {a} erschien früher als die {b}.' },
}, (r) => firstLabel(r.props.hersteller), 120, 1970);
yearCat('schauspieler-geburt', 'Schauspieler', 'schauspieler', 'geburt', 'unique', {
  schaetzen: 'In welchem Jahr wurde diese Person geboren?',
  sortieren: { subject: 'diese Schauspieler', criterion: 'nach ihrem Alter', ...PERSON_YEARS },
  vergleich: personMore,
}, null, 250, 1880, { filter: (r) => !hasJob(r, POLITICIAN) });
yearCat('musiker-geburt', 'Musiker', 'musiker', 'geburt', 'unique', {
  schaetzen: 'In welchem Jahr wurde diese Person geboren?',
  sortieren: { subject: 'diese Musiker', criterion: 'nach ihrem Alter', ...PERSON_YEARS },
  vergleich: personMore,
}, null, 250, 1880, { filter: (r) => !hasJob(r, POLITICIAN) });
// Regionalformen (Alola-Raichu …) teilen sich die Nummer mit dem Original – nur ein Pokémon je Nummer.
const pokemonByNr = new Map();
for (const p of entries('pokemon')
  .map((p) => ({ ...p, nr: [...new Set((p.props.nummer ?? []).map((n) => parseInt(n, 10)).filter(Number.isFinite))] }))
  .filter((p) => p.nr.length === 1 && !/^(Alola|Galar|Hisui|Paldea)-/i.test(p.label))) {
  const prev = pokemonByNr.get(p.nr[0]);
  if (!prev || p.sl > prev.sl) pokemonByNr.set(p.nr[0], p);
}
const pokemon = [...pokemonByNr.values()];
addCategory(
  {
    id: 'pokedex', title: 'Pokémon', unit: '', kind: 'number', minAbsGap: 1, limit: 250, weight: 0.6,
    schaetzen: 'Welche Nummer hat dieses Pokémon im nationalen Pokédex?',
    sortieren: { subject: 'diese Pokémon', criterion: 'nach ihrer Pokédex-Nummer', asc: 'von der kleinsten zur größten', desc: 'von der größten zur kleinsten' },
    vergleich: { more: '{a} hat eine höhere Pokédex-Nummer als {b}.', less: '{a} hat eine niedrigere Pokédex-Nummer als {b}.' },
  },
  pokemon.map((p) => ({ id: p.id, label: p.label, sl: p.sl, value: p.nr[0] })),
);

// ---------- Geschichte, Wissenschaft & Natur
yearCat('ereignis-jahr', 'Geschichte', 'ereignisse', ['start', 'datum'], 'min', {
  schaetzen: 'In welchem Jahr begann das?',
  sortieren: { subject: 'diese Ereignisse', criterion: 'chronologisch', asc: 'vom frühesten zum spätesten', desc: 'vom spätesten zum frühesten' },
  vergleich: { more: '„{a}“ begann später als „{b}“.', less: '„{a}“ begann früher als „{b}“.' },
}, null, 250, -1000, { maxYear: 1999 });
// Sternbilder (benannt von Lacaille, Plancius …) und Elemente (eigene Kategorie) sind keine Erfindungen;
// „Teleskop 1751“ wäre als Erfindungsjahr sogar falsch.
const CONSTELLATION_NAMERS = /Lacaille|Plancius|Hevelius|Molyneux|Keyser|Houtman|Bayer|Royer/;
const NOT_INVENTION = new Set(['Europa', 'Hammurapi I.', 'Kakaobaum', 'Drossel', 'Panama Papers', 'Selektion', 'Verbrennungsmotor']);
const elementIds = new Set(entries('elemente').map((e) => e.id));
const goodInvention = (r) => !r.props.coord?.length && !stateById[r.id] && !elementIds.has(r.id) && !NOT_INVENTION.has(r.label)
  && named(r.props.erfinder).length <= 3 && !named(r.props.erfinder).some((e) => CONSTELLATION_NAMERS.test(e.label));
yearCat('erfindung-jahr', 'Erfindungen & Entdeckungen', 'erfindungen', 'jahr', 'min', {
  schaetzen: 'In welchem Jahr wurde das erfunden bzw. entdeckt?',
  sortieren: { subject: 'diese Erfindungen und Entdeckungen', criterion: 'chronologisch', asc: 'von der frühesten zur spätesten', desc: 'von der spätesten zur frühesten' },
  vergleich: { more: '„{a}“ wurde später erfunden bzw. entdeckt als „{b}“.', less: '„{a}“ wurde früher erfunden bzw. entdeckt als „{b}“.' },
}, (r) => firstLabel(r.props.erfinder), 250, 1000, { filter: goodInvention });
yearCat('element-entdeckung', 'Chemische Elemente', 'elemente', 'entdeckung', 'min', {
  schaetzen: 'In welchem Jahr wurde dieses Element entdeckt?',
  sortieren: { subject: 'diese Elemente', criterion: 'nach ihrer Entdeckung', asc: 'vom frühesten zum spätesten', desc: 'vom spätesten zum frühesten' },
  vergleich: { more: '{a} wurde später entdeckt als {b}.', less: '{a} wurde früher entdeckt als {b}.' },
}, null, 120, 1600);
yearCat('raumfahrt-jahr', 'Raumfahrt', 'raumfahrt', 'start', 'min', {
  schaetzen: 'In welchem Jahr startete diese Mission?',
  sortieren: { subject: 'diese Raumfahrtmissionen', criterion: 'chronologisch', asc: 'von der frühesten zur spätesten', desc: 'von der spätesten zur frühesten' },
  vergleich: { more: '{a} startete später als {b}.', less: '{a} startete früher als {b}.' },
}, null, 150, 1950);
addCategory(
  {
    id: 'himmelskoerper-durchmesser', title: 'Himmelskörper', unit: 'km', kind: 'number', minGap: 0.05, limit: 80,
    schaetzen: 'Welchen Durchmesser hat dieser Himmelskörper?',
    sortieren: { subject: 'diese Himmelskörper', criterion: 'nach ihrem Durchmesser', asc: 'vom kleinsten zum größten', desc: 'vom größten zum kleinsten' },
    vergleich: { more: '{a} ist größer als {b}.', less: '{a} ist kleiner als {b}.' },
  },
  entries('himmelskoerper').map((b) => {
    const r = quantity(b.props.radius, 0.05);
    return r && { id: b.id, label: b.label, sl: b.sl, value: Math.round((2 * r) / 1000) };
  }).filter((b) => b && b.value >= 50),
);
addCategory(
  {
    id: 'tier-gewicht', title: 'Tiere', unit: 'kg', kind: 'number', decimals: 2, minGap: 0.15, limit: 150,
    schaetzen: 'Wie schwer wird dieses Tier ungefähr (ausgewachsen)?',
    sortieren: { subject: 'diese Tiere', criterion: 'nach ihrem Gewicht', asc: 'vom leichtesten zum schwersten', desc: 'vom schwersten zum leichtesten' },
    vergleich: { more: '{a} wird schwerer als {b}.', less: '{a} wird leichter als {b}.' },
  },
  entries('tiere').map((t) => {
    const m = quantity(t.props.masse, 0.6);
    return m && { id: t.id, label: t.label, sl: t.sl, value: m >= 10 ? Math.round(m) : Math.round(m * 100) / 100 };
  }).filter((t) => t && t.value > 0),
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
    theme: 'geo', id, title, unit: 'km', kind: 'distance', minGap: 0.04, minKm, weight: 1.5, cities: list,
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
for (const m of bergeBekannt) {
  const coord = m.props.coord?.[0];
  const country = m.props.land?.map((l) => l.id).find((id) => stateById[id]);
  if (coord && country) addPlace({ id: m.id, label: m.label, kind: 'berg', lat: coord.lat, lon: coord.lon, country, sl: m.sl });
}
{
  for (const s of bekannteBauwerke.filter(suitable)) {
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
    if (!r.length || (cfg.single && r.length !== 1)) continue;
    seenL.add(p.l.label);
    clean.push({ ...p, r });
    if (cfg.limit && clean.length >= cfg.limit) break;
  }
  summary.push(`- Zuordnung **${cfg.id}**: ${clean.length}${clean.length ? ` (z. B. ${clean.slice(0, 2).map((p) => `${p.l.label} → ${p.r.map((x) => x.label).join('/')}`).join('; ')})` : ''}`);
  if (clean.length < 14) {
    warn(`Zuordnung ${cfg.id} zu klein – ausgelassen`);
    return;
  }
  relations.push({ theme: themeOf(cfg.id), ...cfg, pairs: clean.map(({ l, r, sl, decoys }) => ({ l, r, sl, ...(decoys?.length ? { decoys } : {}) })) });
}
const ent = (v) => ({ id: v.id, label: v.label });
const str = (s) => ({ id: 's:' + s, label: s });
const countryEnt = (id) => (stateById[id] ? { id, label: stateById[id].label, dat: stateById[id].forms.dat, cont: stateById[id].continents[0] ?? null } : null);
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
addRelation(
  { id: 'berg-gebirge', title: 'Berge', leftTitle: 'Berg', rightTitle: 'Gebirge', prompt: 'Ordnet jedem Berg sein Gebirge zu.', stimmt: null, limit: 200 },
  bergeBekannt.map((r) => ({ l: { id: r.id, label: r.label }, r: named(r.props.gebirge).map(ent), sl: r.sl })),
);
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
    (Array.isArray(dsName) ? dsName : entries(dsName)).filter(filter ?? (() => true)).map((r) => {
      const ids = [...new Set((r.props[prop] ?? []).map((v) => v.id))].filter((id) => stateById[id]);
      return { l: { id: r.id, label: r.label }, r: ids.map(countryEnt), sl: r.sl };
    }),
  );
countryRel({ id: 'bauwerk-land', title: 'Bauwerke', leftTitle: 'Bauwerk', rightTitle: 'Land', prompt: 'Ordnet jedes Bauwerk dem Land zu, in dem es steht.', stimmt: '{l} steht in {r.dat}.' }, bekannteBauwerke, 'land', 250, (r) => suitable(r) && !named(r.props.land).some((l) => ['Q219060', 'Q801'].includes(l.id)));
countryRel({ id: 'unternehmen-land', title: 'Unternehmen', leftTitle: 'Unternehmen', rightTitle: 'Land', prompt: 'Ordnet jedes Unternehmen seinem Heimatland zu.', stimmt: '{l} ist ein Unternehmen aus {r.dat}.' }, 'unternehmen', 'land', 200);
countryRel({ id: 'band-land', title: 'Bands', leftTitle: 'Band', rightTitle: 'Herkunft', prompt: 'Ordnet jede Band ihrem Herkunftsland zu.', stimmt: 'Die Band {l} kommt aus {r.dat}.' }, 'bands', 'herkunft', 200);


// ---------- Neue Themen: Zuordnungen
const countryRelFrom = (cfg, list, getIds) =>
  addRelation(cfg, list.map((r) => {
    const ids = [...new Set(getIds(r))].filter((id) => stateById[id]);
    return { l: { id: r.id, label: r.label }, r: ids.map(countryEnt), sl: r.sl };
  }));
entityRel({ id: 'verein-stadion', title: 'Fußballvereine', leftTitle: 'Verein', rightTitle: 'Stadion', prompt: 'Ordnet jedem Verein sein Heimstadion zu.', stimmt: 'Das Heimstadion von {l} ist {r}.' }, 'fussballvereine', 'stadion', 200, knownClub);
countryRel({ id: 'verein-land', title: 'Fußballvereine', leftTitle: 'Verein', rightTitle: 'Land', prompt: 'Ordnet jeden Verein seinem Land zu.', stimmt: '{l} kommt aus {r.dat}.' }, 'fussballvereine', 'land', 200, knownClub);
countryRel({ id: 'fussballer-land', title: 'Fußballer', leftTitle: 'Fußballer', rightTitle: 'Nationalmannschaft', prompt: 'Ordnet jeden Fußballer seiner Nationalmannschaft zu.', stimmt: '{l} spielt bzw. spielte in der Nationalmannschaft von {r.dat}.', single: true }, 'fussballspieler', 'land', 200, (r) => !hasJob(r, NOT_ATHLETE));
// Hauptsportart = die eine Sportart aus der Abfrageliste (Formel 1 statt „Automobilsport/Kartsport“),
// je Sportart höchstens 22 Personen, damit Zuordnen genug verschiedene Sportarten hat.
{
  const MAIN_SPORTS = new Set(['Q847', 'Q1968', 'Q5372', 'Q32112', 'Q542', 'Q31920', 'Q53121', 'Q5377', 'Q41466', 'Q718', 'Q5369', 'Q41323', 'Q8418']);
  const perSport = {};
  const pairs = entries('sportler').filter(isAthlete).sort((a, b) => b.sl - a.sl).map((r) => {
    const main = named(r.props.sport).filter((x) => MAIN_SPORTS.has(x.id));
    if (main.length !== 1 || (perSport[main[0].id] = (perSport[main[0].id] ?? 0) + 1) > 22) return null;
    return { l: { id: r.id, label: r.label }, r: [ent(main[0])], sl: r.sl };
  }).filter(Boolean);
  addRelation({ id: 'sportler-sportart', title: 'Sportler', leftTitle: 'Sportler', rightTitle: 'Sportart', prompt: 'Ordnet jedem Sportler seine Sportart zu.', stimmt: 'Die Sportart von {l} ist {r}.', single: true, limit: 300 }, pairs);
}
addRelation(
  { id: 'wm-gastgeber', title: 'Fußball-WM', leftTitle: 'Turnier', rightTitle: 'Gastgeber', prompt: 'Ordnet jeder Fußball-WM ihr Gastgeberland zu.', stimmt: 'Die {l} fand in {r.dat} statt.' },
  wmEditions.map((w) => ({ l: { id: w.id, label: `Fußball-WM ${w.year}` }, r: w.hosts.map(countryEnt), sl: w.sl })),
);
addRelation(
  { id: 'olympia-ort', title: 'Olympische Spiele', leftTitle: 'Sommerspiele', rightTitle: 'Austragungsort', prompt: 'Ordnet den Olympischen Sommerspielen ihren Austragungsort zu.', stimmt: 'Die Olympischen Sommerspiele {l} fanden in {r} statt.' },
  olympiaEditions.map((o) => ({ l: { id: o.id, label: String(o.year) }, r: [ent(o.ort)], sl: o.sl })),
);
entityRel({ id: 'videospiel-entwickler', title: 'Videospiele', leftTitle: 'Spiel', rightTitle: 'Entwickler', prompt: 'Ordnet jedem Spiel seinen Entwickler zu.', stimmt: '„{l}“ wurde von {r} entwickelt.', single: true }, 'videospiele', 'entwickler', 250);
// Auftragsfertiger (Foxconn & Co.) sind keine „Hersteller“ im Quiz-Sinn
const CONTRACT = /Foxconn|Flex|Wistron|Celestica|Pegatron|Jabil|Sanmina|Hon Hai/;
addRelation(
  { id: 'konsole-hersteller', title: 'Spielkonsolen', leftTitle: 'Konsole', rightTitle: 'Hersteller', prompt: 'Ordnet jeder Konsole ihren Hersteller zu.', stimmt: 'Die {l} stammt von {r}.', limit: 120, single: true },
  entries('konsolen').map((k) => ({ l: { id: k.id, label: k.label }, r: named(k.props.hersteller).filter((h) => !CONTRACT.test(h.label)).map(ent), sl: k.sl })),
);
entityRel({ id: 'serie-sender', title: 'Fernsehserien', leftTitle: 'Serie', rightTitle: 'Sender', prompt: 'Ordnet jeder Serie ihren Sender bzw. Streamingdienst zu.', stimmt: '„{l}“ lief bei {r}.', single: true }, 'serien', 'sender', 200);
entityRel({ id: 'erfindung-erfinder', title: 'Erfindungen & Entdeckungen', leftTitle: 'Erfindung/Entdeckung', rightTitle: 'Erfinder/Entdecker', prompt: 'Ordnet jeder Erfindung oder Entdeckung ihren Urheber zu.', stimmt: '„{l}“ wurde von {r} erfunden bzw. entdeckt.', single: true }, 'erfindungen', 'erfinder', 250, goodInvention);
addRelation(
  { id: 'tier-taxon', title: 'Tiere & Pflanzen', leftTitle: 'Art', rightTitle: 'Wissenschaftlicher Name', prompt: 'Ordnet jeder Art ihren wissenschaftlichen Namen zu.', stimmt: 'Der wissenschaftliche Name von {l} ist „{r}“.', limit: 200 },
  entries('tiere').map((t) => ({ l: { id: t.id, label: t.label }, r: (t.props.taxon ?? []).slice(0, 1).map(str), sl: t.sl })),
);
// Allgemeine Begriffe mit fragwürdiger Herkunftsangabe in Wikidata
const FOOD_SKIP = new Set(['Keks', 'Pfannkuchen', 'Eintopf', 'Waffel', 'Pastete', 'Spaghetti alla carbonara', 'Ayran', 'Köfte', 'Salat', 'Suppe', 'Brot', 'Kuchen', 'Torte', 'Wurst', 'Sandwich', 'Omelett', 'Pudding', 'Eiscreme', 'Speiseeis', 'Bonbon', 'Gebäck', 'Kebab', 'Döner Kebab', 'Hamburger', 'Bier', 'Wein', 'Schnaps', 'Likör', 'Cocktail', 'Whisky', 'Apfelschaumwein', 'Palmwein', 'Boza']);
const foodOk = (r) => !FOOD_SKIP.has(r.label);
countryRel({ id: 'gericht-herkunft', title: 'Gerichte', leftTitle: 'Gericht', rightTitle: 'Herkunft', prompt: 'Ordnet jedem Gericht sein Herkunftsland zu.', stimmt: '{l} stammt ursprünglich aus {r.dat}.', single: true }, 'gerichte', 'herkunft', 250, foodOk);
countryRel({ id: 'kaese-herkunft', title: 'Käse', leftTitle: 'Käse', rightTitle: 'Herkunft', prompt: 'Ordnet jedem Käse sein Herkunftsland zu.', stimmt: '{l} stammt ursprünglich aus {r.dat}.', single: true }, 'kaese', 'herkunft', 150, foodOk);
countryRel({ id: 'getraenk-herkunft', title: 'Getränke', leftTitle: 'Getränk', rightTitle: 'Herkunft', prompt: 'Ordnet jedem Getränk sein Herkunftsland zu.', stimmt: '{l} stammt ursprünglich aus {r.dat}.', single: true }, 'getraenke', 'herkunft', 150, foodOk);

// Übersetzungen: pro deutschem Wort das bekannteste Element
const words = new Map();
for (const w of entries('woerter')) {
  if (!words.has(w.label) || words.get(w.label).sl < w.sl) words.set(w.label, w);
}
// Wörter, bei denen Wikidata ein unpassendes Element liefert (Fisch statt Ziege, Gericht statt Frosch …)
const WORD_BLACKLIST = new Set(['Ziege', 'Frosch', 'Pinguin', 'Kirche', 'Maus', 'Igel', 'Taube', 'Giraffe', 'Gurke', 'Zitrone', 'Knoblauch', 'Wolf', 'Huhn', 'Pilz', 'Nuss', 'Orange', 'Stern', 'Eis', 'Stein']);
for (const [lang, name, id] of [['en', 'Englisch', 'wort-en'], ['fr', 'Französisch', 'wort-fr'], ['es', 'Spanisch', 'wort-es'], ['it', 'Italienisch', 'wort-it']]) {
  addRelation(
    { id, title: `Vokabeln ${name}`, leftTitle: 'Deutsch', rightTitle: name, prompt: `Ordnet jedem deutschen Wort die ${name.toLowerCase().replace(/sch$/, 'sche')} Übersetzung zu.`, stimmt: `„{l}“ heißt auf ${name} „{r}“.` },
    [...words.values()].filter((w) => !WORD_BLACKLIST.has(w.label)).map((w) => {
      const t = (w.props.namen ?? []).find((n) => n.lang === lang)?.v;
      const mul = (w.props.namen ?? []).find((n) => n.lang === 'mul')?.v;
      // keine wissenschaftlichen Namen (stehen als „mul“), keine Mehrfachangaben
      const ok = t && t !== mul && t.toLowerCase() !== w.label.toLowerCase() && !/[()×]| ou | o | or /.test(t) && t.split(' ').length <= 2;
      return ok && { l: { id: w.id, label: w.label }, r: [{ id: `${lang}:${t.toLowerCase()}`, label: t.charAt(0) === t.charAt(0).toUpperCase() && lang !== 'de' ? t.charAt(0).toLowerCase() + t.slice(1) : t }], sl: w.sl };
    }),
  );
}
addRelation(
  { id: 'land-amtssprache', title: 'Amtssprachen', leftTitle: 'Land', rightTitle: 'Amtssprache', prompt: 'Ordnet jedem Land seine Amtssprache zu.', stimmt: 'In {l.dat} ist {r} Amtssprache.', limit: 150, single: true },
  states.map((s) => ({ l: { id: s.id, label: s.label, dat: s.forms.dat }, r: named(s.props.amtssprache).map(ent), sl: s.sl })),
);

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
  else lists.push({ theme: themeOf(cfg.id), ...cfg, items: clean.sort((a, b) => a.label.localeCompare(b.label, 'de')) });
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
addList({ id: 'kantone', title: 'Schweizer Kantone', prompt: 'Nennt Kantone der Schweiz!' }, entries('kantone').filter((b) => b.label !== 'Unterwalden').map((b) => withAliases(b, stripPrefix(b.label, /^Kanton /))), 26);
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
addList({ id: 'nationalparks-de', title: 'Nationalparks in Deutschland', prompt: 'Nennt Nationalparks in Deutschland!' }, // Elbtalaue war nur 1998/99 kurz Nationalpark (gerichtlich aufgehoben)
  entries('nationalparks_de').filter((p) => p.label !== 'Nationalpark Elbtalaue').map((p) => withAliases(p, stripPrefix(p.label, /^Nationalpark /))), 16);


// ---------- Neue Themen: Listen
addList({ id: 'fussball-weltmeister', title: 'Fußball-Weltmeister', prompt: 'Nennt Länder, die schon Fußball-Weltmeister (Männer) waren!' }, entries('weltmeister_laender').map((s) => withAliases(stateById[s.id] ?? s)), 8);
addList(
  { id: 'olympia-staedte', title: 'Olympische Sommerspiele', prompt: 'Nennt Städte, in denen schon Olympische Sommerspiele stattfanden!' },
  [...new Map(olympiaEditions.map((o) => [o.ort.id, { id: o.ort.id, label: o.ort.label, aliases: cityMap.get(o.ort.id)?.aliases ?? [] }])).values()],
);
addList(
  { id: 'pokemon-gen1', title: 'Pokémon der 1. Generation', prompt: 'Nennt Pokémon mit den Pokédex-Nummern 1 bis 151!' },
  pokemon.filter((p) => p.nr[0] >= 1 && p.nr[0] <= 151).map((p) => withAliases(p)),
  151,
);
addList(
  { id: 'nintendo-konsolen', title: 'Spielkonsolen von Nintendo', prompt: 'Nennt Spielkonsolen von Nintendo (auch Handhelds)!' },
  entries('konsolen').filter((k) => (k.props.hersteller ?? []).some((h) => h.id === 'Q8093')).map((k) => withAliases(k)),
);
addList({ id: 'eu-sprachen', title: 'Amtssprachen der EU', prompt: 'Nennt Amtssprachen der Europäischen Union!' }, entries('eu_sprachen').map((s) => withAliases(s)), 24);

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
