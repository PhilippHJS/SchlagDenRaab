// Datenpools aus data/pools/ (erzeugt von scripts/build-pools.mjs aus Wikidata).
// Im Browser lädt sie der Gastgeber per fetch, in den Tests werden sie direkt gesetzt.
import { clearCaches } from './generators.js';

export const DATA = {
  facts: { categories: [] },
  places: { places: [], countries: {} },
  pairs: { relations: [] },
  lists: { lists: [] },
};

export function setData(data) {
  Object.assign(DATA, data);
  clearCaches();
}

let loading = null;
/** Lädt alle Pools einmal (relativ zur Seite, funktioniert auch unter /SchlagDenRaab/ auf GitHub Pages) */
export function loadData(base = 'data/pools/') {
  loading ??= Promise.all(
    ['facts', 'places', 'pairs', 'lists'].map((name) =>
      fetch(`${base}${name}.json`).then((res) => {
        if (!res.ok) throw new Error(`${name}.json: HTTP ${res.status}`);
        return res.json();
      }),
    ),
  ).then(([facts, places, pairs, lists]) => setData({ facts, places, pairs, lists }));
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

export function dataSummary() {
  return {
    faktenKategorien: DATA.facts.categories.length,
    orte: DATA.places.places.length,
    zuordnungen: DATA.pairs.relations.length,
    listen: DATA.lists.lists.length,
  };
}
