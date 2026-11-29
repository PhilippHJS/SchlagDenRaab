// Erzeugt die Kartendaten (ohne jede Beschriftung) aus Natural Earth (gemeinfrei).
//
//   node scripts/build-maps.mjs <ordner-mit-natural-earth-geojson>
//
// Benötigte Dateien (aus github.com/nvkelso/natural-earth-vector/tree/master/geojson):
//   ne_50m_admin_0_countries.geojson, ne_50m_lakes.geojson,
//   ne_50m_rivers_lake_centerlines.geojson, ne_10m_admin_1_states_provinces.geojson
//
// Ergebnis: public/maps/world.json und public/maps/admin1.json (TopoJSON)

import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import mapshaper from 'mapshaper';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.resolve(process.argv[2] ?? 'natural-earth');
const out = path.join(ROOT, 'public/maps');
await fs.mkdir(out, { recursive: true });

const f = (name) => JSON.stringify(path.join(src, name + '.geojson'));

// Weltkarte: Länder, Seen, große Flüsse
await mapshaper.runCommands(`
  -i ${f('ne_50m_admin_0_countries')} name=countries
  -filter-fields ADM0_A3
  -rename-fields id=ADM0_A3
  -i ${f('ne_50m_lakes')} name=lakes
  -filter 'scalerank <= 4' target=lakes
  -filter-fields scalerank target=lakes
  -i ${f('ne_50m_rivers_lake_centerlines')} name=rivers
  -filter 'scalerank <= 5' target=rivers
  -filter-fields scalerank target=rivers
  -simplify 35% keep-shapes target=countries
  -simplify 35% keep-shapes target=lakes
  -simplify 35% keep-shapes target=rivers
  -o ${JSON.stringify(path.join(out, 'world.json'))} format=topojson target=countries,lakes,rivers combine-layers quantization=100000
`);

// Verwaltungsgrenzen ausgewählter Länder
const admin = [
  { iso: 'DEU', by: 'iso_3166_2' },
  { iso: 'USA', by: 'iso_3166_2' },
  { iso: 'FRA', by: 'region', exclude: ['Guyane française', 'Martinique', 'Guadeloupe', 'La Réunion', 'Mayotte'] },
  { iso: 'ITA', by: 'region' },
  { iso: 'ESP', by: 'region' },
  { iso: 'GBR', by: 'geonunit' },
];
const cmds = [`-i ${f('ne_10m_admin_1_states_provinces')} name=all`];
for (const a of admin) {
  const excl = a.exclude ? ` && ${JSON.stringify(a.exclude)}.indexOf(region) === -1` : '';
  cmds.push(`
    -filter 'adm0_a3 === "${a.iso}"${excl}' target=all + name=t${a.iso}
    -dissolve ${a.by} target=t${a.iso} + name=${a.iso}`);
}
cmds.push(`-simplify 12% keep-shapes target=${admin.map((a) => a.iso).join(',')}`);
await mapshaper.runCommands(`${cmds.join('\n')}
  -o ${JSON.stringify(path.join(out, 'admin1.json'))} format=topojson target=${admin.map((a) => a.iso).join(',')} combine-layers quantization=100000
`);

for (const file of ['world.json', 'admin1.json']) {
  const st = await fs.stat(path.join(out, file));
  console.log(file, Math.round(st.size / 1024), 'KB');
}
