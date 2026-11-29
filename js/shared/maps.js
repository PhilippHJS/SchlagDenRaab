// Kartendefinitionen für „Wo liegt das?“ – wird von Server und Browser gemeinsam genutzt.
//
// bounds:     [[Süd, West], [Nord, Ost]]
// countries:  nur Orte aus diesen Ländern (Wikidata-IDs)
// continents: nur Orte aus Ländern dieser Kontinente
// minSl:      Mindest-Bekanntheit (Wikipedia-Sprachversionen) je Ortsart
// minPop:     Mindest-Einwohnerzahl für Städte (Sprachversionen allein sind bei Städten wenig aussagekräftig)
// admin:      Verwaltungsgrenzen aus maps/admin1.json einblenden
// focus:      dieses Land hervorheben (ISO-3-Code), Nachbarn ausgrauen
// weight:     Häufigkeit bei „Wechselnde Karten“

export const MAPS = {
  welt: {
    name: 'Welt',
    bounds: [[-56, -170], [75, 190]],
    minSl: { stadt: 100, berg: 60, bauwerk: 80 },
    minPop: 1500000,
    weight: 3,
  },
  europa: {
    name: 'Europa',
    bounds: [[34.5, -25], [71.5, 45]],
    continents: ['Q46'],
    minSl: { stadt: 40, berg: 45, bauwerk: 70 },
    minPop: 400000,
    weight: 3,
  },
  deutschland: {
    name: 'Deutschland',
    bounds: [[47.2, 5.8], [55.1, 15.1]],
    countries: ['Q183'],
    minSl: { stadt: 0, berg: 15, bauwerk: 40 },
    minPop: 50000,
    admin: 'DEU',
    focus: 'DEU',
    weight: 3,
  },
  afrika: {
    name: 'Afrika',
    bounds: [[-35.5, -18.5], [37.6, 52]],
    continents: ['Q15'],
    minSl: { stadt: 30, berg: 40, bauwerk: 60 },
    minPop: 700000,
    weight: 1,
  },
  asien: {
    name: 'Asien',
    bounds: [[-11, 25], [56, 150]],
    continents: ['Q48'],
    minSl: { stadt: 80, berg: 50, bauwerk: 70 },
    minPop: 1000000,
    weight: 1,
  },
  nordamerika: {
    name: 'Nordamerika',
    bounds: [[7, -168], [72, -52]],
    continents: ['Q49'],
    minSl: { stadt: 40, berg: 45, bauwerk: 60 },
    minPop: 700000,
    weight: 1,
  },
  suedamerika: {
    name: 'Südamerika',
    bounds: [[-56, -82], [13, -34]],
    continents: ['Q18'],
    minSl: { stadt: 30, berg: 35, bauwerk: 45 },
    minPop: 500000,
    weight: 1,
  },
  ozeanien: {
    name: 'Australien & Ozeanien',
    bounds: [[-48, 110], [0, 180]],
    continents: ['Q538', 'Q3960', 'Q55643'],
    minSl: { stadt: 0, berg: 20, bauwerk: 40 },
    minPop: 80000,
    weight: 1,
  },
  usa: {
    name: 'USA',
    bounds: [[24, -125], [49.6, -66.5]],
    countries: ['Q30'],
    minSl: { stadt: 40, berg: 30, bauwerk: 50 },
    minPop: 350000,
    admin: 'USA',
    focus: 'USA',
    weight: 1,
  },
  frankreich: {
    name: 'Frankreich',
    bounds: [[41.3, -5.2], [51.2, 9.6]],
    countries: ['Q142'],
    minSl: { stadt: 20, berg: 25, bauwerk: 45 },
    minPop: 100000,
    admin: 'FRA',
    focus: 'FRA',
    weight: 1,
  },
  italien: {
    name: 'Italien',
    bounds: [[36.6, 6.6], [47.1, 18.6]],
    countries: ['Q38'],
    minSl: { stadt: 20, berg: 25, bauwerk: 45 },
    minPop: 100000,
    admin: 'ITA',
    focus: 'ITA',
    weight: 1,
  },
  spanien: {
    name: 'Spanien',
    bounds: [[35.9, -9.4], [43.9, 3.4]],
    countries: ['Q29'],
    minSl: { stadt: 20, berg: 25, bauwerk: 45 },
    minPop: 150000,
    admin: 'ESP',
    focus: 'ESP',
    weight: 1,
  },
  grossbritannien: {
    name: 'Großbritannien',
    bounds: [[49.9, -8.2], [58.7, 1.8]],
    countries: ['Q145'],
    minSl: { stadt: 20, berg: 25, bauwerk: 45 },
    minPop: 150000,
    admin: 'GBR',
    focus: 'GBR',
    weight: 1,
  },
};

export const KIND_LABEL = { stadt: 'Stadt', berg: 'Berg', bauwerk: 'Bauwerk' };

export function inBounds(map, lat, lon) {
  const [[s, w], [n, e]] = map.bounds;
  return lat >= s && lat <= n && lon >= w && lon <= e;
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
