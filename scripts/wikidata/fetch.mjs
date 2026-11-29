// Lädt alle Datensätze aus queries.mjs von Wikidata und legt sie roh unter data/raw/ ab.
// Läuft im GitHub-Actions-Workflow (.github/workflows/wikidata.yml), kann aber auch lokal
// gestartet werden:  node scripts/wikidata/fetch.mjs [datensatz …]
//
// Pro Datensatz:
//   1. Basisabfrage   -> Element-IDs + Sitelinks (Bekanntheit)
//   2. Namen (de)     -> per VALUES in Blöcken
//   3. Eigenschaften  -> per VALUES in Blöcken
//   4. Aliasnamen     -> optional
// Ein Bericht landet in data/raw/_report.md (auch bei Fehlern).

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATASETS } from './queries.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RAW_DIR = path.join(ROOT, 'data/raw');
const ENDPOINT = 'https://query.wikidata.org/sparql';
const USER_AGENT = 'SchlagDenRaab-Datenabruf/1.0 (https://github.com/PhilippHJS/SchlagDenRaab; privates Spieleprojekt)';
const CHUNK = 250;
const ENTITY = 'http://www.wikidata.org/entity/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let queryCount = 0;

function simplify(binding) {
  const out = {};
  for (const [k, v] of Object.entries(binding)) {
    out[k] = v.type === 'uri' && v.value.startsWith(ENTITY) ? v.value.slice(ENTITY.length) : v.value;
  }
  return out;
}

async function sparql(query, label) {
  let lastErr;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 95_000);
    const started = Date.now();
    try {
      queryCount++;
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/sparql-results+json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ query }),
        signal: ctrl.signal,
      });
      if (res.status === 429 || res.status >= 500) {
        const text = (await res.text()).slice(0, 400).replace(/\s+/g, ' ');
        const retryAfter = Number(res.headers.get('retry-after')) || 10 * attempt;
        lastErr = new Error(`HTTP ${res.status} nach ${Date.now() - started} ms: ${text}`);
        if (/TimeoutException|timeout/i.test(text) && attempt >= 2) break; // Zeitüberschreitung wiederholt sich meist
        await sleep(retryAfter * 1000);
        continue;
      }
      if (!res.ok) {
        const text = (await res.text()).slice(0, 600).replace(/\s+/g, ' ');
        throw Object.assign(new Error(`HTTP ${res.status}: ${text}`), { fatal: true });
      }
      const json = await res.json();
      return json.results.bindings.map(simplify);
    } catch (err) {
      if (err.fatal) throw err;
      lastErr = err.name === 'AbortError' ? new Error('Zeitüberschreitung (95 s)') : err;
      await sleep(5000 * attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`${label}: ${lastErr?.message}`);
}

// Wikidata-API (Hauptdatenbank) – ergänzt Namen/Aliase, die im Abfragedienst manchmal fehlen
const API = 'https://www.wikidata.org/w/api.php';
async function apiEntities(ids, props) {
  const out = {};
  for (let k = 0; k < ids.length; k += 50) {
    const chunk = ids.slice(k, k + 50);
    const url = `${API}?action=wbgetentities&format=json&props=${props}&languages=de%7Cmul%7Cen&ids=${chunk.join('%7C')}`;
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        queryCount++;
        const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
        const json = await res.json();
        if (json.error) throw new Error(json.error.info);
        for (const [id, ent] of Object.entries(json.entities ?? {})) out[id] = ent;
        break;
      } catch (err) {
        if (attempt === 4) throw new Error(`API: ${err.message}`);
        await sleep(3000 * attempt);
      }
    }
  }
  return out;
}

const values = (ids) => `VALUES ?i { ${ids.map((id) => 'wd:' + id).join(' ')} }`;

function propQuery(ids, prop) {
  const v = values(ids);
  switch (prop.kind) {
    case 'quantity':
      return `SELECT ?i ?v ?rank ?date WHERE { ${v}
        ?i p:${prop.p} ?st . ?st psn:${prop.p}/wikibase:quantityAmount ?v ; wikibase:rank ?rank .
        FILTER(?rank != wikibase:DeprecatedRank)
        OPTIONAL { ?st pq:P585 ?date } }`;
    case 'quantityRaw':
      return `SELECT ?i ?v ?rank ?date WHERE { ${v}
        ?i p:${prop.p} ?st . ?st ps:${prop.p} ?v ; wikibase:rank ?rank .
        FILTER(?rank != wikibase:DeprecatedRank)
        OPTIONAL { ?st pq:P585 ?date } }`;
    case 'time':
      return `SELECT ?i ?t ?prec ?rank WHERE { ${v}
        ?i p:${prop.p} ?st . ?st psv:${prop.p} ?tv ; wikibase:rank ?rank .
        ?tv wikibase:timeValue ?t ; wikibase:timePrecision ?prec .
        FILTER(?rank != wikibase:DeprecatedRank) }`;
    case 'entity':
      return `SELECT ?i ?o ?oLabel ?oMul ?osl WHERE { ${v}
        ?i wdt:${prop.p} ?o .
        OPTIONAL { ?o rdfs:label ?oLabel . FILTER(LANG(?oLabel) = "de") }
        OPTIONAL { ?o rdfs:label ?oMul . FILTER(LANG(?oMul) = "mul") }
        OPTIONAL { ?o wikibase:sitelinks ?osl } }`;
    case 'string':
      return `SELECT ?i ?v WHERE { ${v} ?i wdt:${prop.p} ?v . }`;
    case 'labels':
      return `SELECT ?i ?v ?lang WHERE { ${v} ?i rdfs:label ?v . BIND(LANG(?v) AS ?lang)
        FILTER(?lang IN (${prop.langs.map((l) => `"${l}"`).join(', ')}, "mul")) }`;
    case 'pokedex':
      return `SELECT ?i ?v WHERE { ${v} ?i p:P1685 ?st . ?st ps:P1685 ?v ; pq:P972 wd:Q20005020 . }`;
    case 'coord':
      return `SELECT ?i ?v WHERE { ${v} ?i wdt:${prop.p} ?v . }`;
    default:
      throw new Error('Unbekannte Eigenschafts-Art ' + prop.kind);
  }
}

function parseCoord(s) {
  const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(s);
  if (!m) return null;
  return { lat: Number(Number(m[2]).toFixed(4)), lon: Number(Number(m[1]).toFixed(4)) };
}

function convertRow(kind, row) {
  switch (kind) {
    case 'quantity':
    case 'quantityRaw':
      return { v: Number(row.v), rank: row.rank?.split('#')[1]?.replace('Rank', ''), date: row.date?.slice(0, 10) };
    case 'time':
      return { t: row.t, prec: Number(row.prec), rank: row.rank?.split('#')[1]?.replace('Rank', '') };
    case 'entity':
      return row.o.startsWith('Q') ? { id: row.o, label: row.oLabel ?? row.oMul ?? null, sl: row.osl ? Number(row.osl) : 0 } : null;
    case 'coord':
      return /^Point/.test(row.v) && !/<http/.test(row.v) ? parseCoord(row.v) : null; // nur Erde
    case 'labels':
      return { lang: row.lang, v: row.v };
    default:
      return row.v;
  }
}

async function fetchDataset(ds, log) {
  const t0 = Date.now();
  const bases = Array.isArray(ds.base) ? ds.base : [ds.base];
  const items = {};
  for (const [n, base] of bases.entries()) {
    const q = `SELECT DISTINCT ?i ?sl WHERE { ${base}
      ?i wikibase:sitelinks ?sl . FILTER(?sl >= ${ds.minSitelinks ?? 0}) }`;
    const rows = await sparql(q, `${ds.name} Basis ${n + 1}/${bases.length}`);
    for (const r of rows) {
      if (!r.i?.startsWith('Q')) continue;
      const sl = Number(r.sl);
      if (!items[r.i] || items[r.i].sl < sl) items[r.i] = { sl, label: null, props: {} };
    }
  }
  const ids = Object.keys(items);
  log.push(`- Basis: ${ids.length} Elemente`);

  const chunks = [];
  for (let k = 0; k < ids.length; k += CHUNK) chunks.push(ids.slice(k, k + CHUNK));

  for (const chunk of chunks) {
    // Seit 2024 stehen sprachübergreifend gleiche Namen unter „mul“ statt unter „de“
    const rows = await sparql(
      `SELECT ?i ?label (LANG(?label) AS ?lang) WHERE { ${values(chunk)} ?i rdfs:label ?label . FILTER(LANG(?label) IN ("de", "mul")) }`,
      `${ds.name} Namen`,
    );
    for (const r of rows) if (r.lang === 'de' || !items[r.i].label) items[r.i].label = r.label;
  }
  const unlabeled = ids.filter((id) => !items[id].label);
  if (unlabeled.length) {
    const ents = await apiEntities(unlabeled, 'labels');
    let fixed = 0;
    for (const id of unlabeled) {
      const label = ents[id]?.labels?.de?.value ?? ents[id]?.labels?.mul?.value;
      if (label) {
        items[id].label = label;
        fixed++;
      }
    }
    log.push(`- Namen über die Wikidata-API ergänzt: ${fixed}`);
  }
  for (const id of ids) if (!items[id].label) delete items[id];
  const named = Object.keys(items);
  log.push(`- mit deutschem Namen: ${named.length}`);

  const namedChunks = [];
  for (let k = 0; k < named.length; k += CHUNK) namedChunks.push(named.slice(k, k + CHUNK));

  for (const [key, prop] of Object.entries(ds.props ?? {})) {
    let filled = 0;
    for (const chunk of namedChunks) {
      const rows = await sparql(propQuery(chunk, prop), `${ds.name}.${key}`);
      for (const r of rows) {
        const val = convertRow(prop.kind, r);
        if (val == null) continue;
        const it = items[r.i];
        if (!it) continue;
        (it.props[key] ??= []).push(val);
      }
    }
    for (const id of named) if (items[id].props[key]) filled++;
    log.push(`- ${key} (${prop.p ?? prop.kind}): ${filled}`);
  }

  // Fehlende Namen verknüpfter Elemente (z. B. Hauptstadt) über die API ergänzen
  const missingEnt = new Set();
  for (const it of Object.values(items)) {
    for (const [k, arr] of Object.entries(it.props)) {
      if (ds.props[k]?.kind !== 'entity') continue;
      for (const v of arr) if (!v.label) missingEnt.add(v.id);
    }
  }
  if (missingEnt.size) {
    const ents = await apiEntities([...missingEnt], 'labels');
    for (const it of Object.values(items)) {
      for (const [k, arr] of Object.entries(it.props)) {
        if (ds.props[k]?.kind !== 'entity') continue;
        for (const v of arr) if (!v.label) v.label = ents[v.id]?.labels?.de?.value ?? ents[v.id]?.labels?.mul?.value ?? null;
      }
    }
    log.push(`- Namen verknüpfter Elemente über die API ergänzt: ${missingEnt.size}`);
  }

  if (ds.aliases) {
    const ents = await apiEntities(named, 'labels|aliases');
    for (const id of named) {
      const ent = ents[id];
      if (!ent) continue;
      const it = items[id];
      const forms = [ent.labels?.en?.value, ent.labels?.mul?.value, ...['de', 'mul', 'en'].flatMap((l) => (ent.aliases?.[l] ?? []).map((a) => a.value))];
      it.aliases = [...new Set(forms.filter((f) => f && f !== it.label))];
    }
  }

  // Doppelte Eigenschaftswerte entfernen
  for (const it of Object.values(items)) {
    for (const [k, arr] of Object.entries(it.props)) {
      const seen = new Set();
      it.props[k] = arr.filter((x) => {
        const key = JSON.stringify(x);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
  }

  log.push(`- Dauer: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { name: ds.name, fetchedAt: new Date().toISOString(), items };
}

async function main() {
  await fs.mkdir(RAW_DIR, { recursive: true });
  let only = process.argv.slice(2);
  // Bei manuellem Start in GitHub („Run workflow“) immer alles laden, sonst ONLY beachten
  if (!only.length && process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch') {
    try {
      only = (await fs.readFile(path.join(ROOT, 'scripts/wikidata/ONLY'), 'utf8'))
        .split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
    } catch { /* keine Einschränkung */ }
  }
  const selected = only.length ? DATASETS.filter((d) => only.includes(d.name)) : DATASETS;

  const report = [`# Wikidata-Abruf ${new Date().toISOString()}`, ''];
  if (only.length) report.push(`Nur: ${only.join(', ')}`, '');
  let failed = 0;
  for (const ds of selected) {
    const log = [];
    report.push(`## ${ds.name}`);
    try {
      const data = await fetchDataset(ds, log);
      await fs.writeFile(path.join(RAW_DIR, `${ds.name}.json`), JSON.stringify(data));
      report.push(...log, '');
      console.log(`✓ ${ds.name}: ${Object.keys(data.items).length}`);
    } catch (err) {
      failed++;
      report.push(...log, `- **FEHLER:** ${err.message}`, '');
      console.error(`✗ ${ds.name}: ${err.message}`);
    }
  }
  report.push(`Abfragen insgesamt: ${queryCount}, fehlgeschlagene Datensätze: ${failed}`);
  await fs.writeFile(path.join(RAW_DIR, '_report.md'), report.join('\n') + '\n');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
