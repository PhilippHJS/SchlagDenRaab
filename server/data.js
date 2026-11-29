// Lädt die Datenpools aus data/pools/ (erzeugt von scripts/build-pools.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const POOL_DIR = process.env.POOL_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/pools');

function load(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(POOL_DIR, name + '.json'), 'utf8'));
  } catch {
    console.warn(`Hinweis: data/pools/${name}.json fehlt oder ist ungültig.`);
    return fallback;
  }
}

export const DATA = {
  facts: load('facts', { categories: [] }),
  places: load('places', { places: [], countries: {} }),
  pairs: load('pairs', { relations: [] }),
  lists: load('lists', { lists: [] }),
};

export function dataSummary() {
  return {
    faktenKategorien: DATA.facts.categories.length,
    orte: DATA.places.places.length,
    zuordnungen: DATA.pairs.relations.length,
    listen: DATA.lists.lists.length,
  };
}
