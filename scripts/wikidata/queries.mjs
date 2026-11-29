// Definition aller Wikidata-Abfragen.
//
// Jeder Datensatz besteht aus
//   base          SPARQL-Muster, das die Elemente als ?i liefert (String oder Liste von Strings;
//                 eine Liste wird als mehrere einzelne Abfragen ausgeführt und vereinigt)
//   minSitelinks  Mindestzahl an Wikipedia-Sprachversionen (Maß für Bekanntheit)
//   props         Eigenschaften, die anschließend per VALUES-Abfrage nachgeladen werden
//   aliases       true = deutsche/englische Alternativnamen mitladen (für Freitext-Antworten)
//
// Eigenschafts-Arten:
//   quantity     Zahl, auf SI-Einheit normalisiert (m, m², …)
//   quantityRaw  Zahl ohne Einheit (Einwohner, Plätze, Ordnungszahl)
//   time         Datum mit Genauigkeit
//   entity       verknüpftes Element (mit deutschem Namen)
//   string       Zeichenkette
//   coord        Koordinate

// Städte über ihre direkten Klassen (Unterklassen-Pfade sind auf dem Wikidata-Server zu langsam)
const CITY_CLASSES = 'wd:Q515 wd:Q1549591 wd:Q1637706 wd:Q5119 wd:Q200250';

// Souveräne Staaten mit ISO-Code. Dänemark (Q35) und die Niederlande (Q55) sind in Wikidata
// nur „Land“ (das Königreich ist der Staat), deshalb explizit dabei.
const STATES = `
  { ?i wdt:P297 [] . { ?i wdt:P31 wd:Q3624078 } UNION { ?i wdt:P463 wd:Q1065 } }
  UNION { VALUES ?i { wd:Q35 wd:Q55 } }
  FILTER NOT EXISTS { ?i wdt:P576 [] }`;

const POP = { p: 'P1082', kind: 'quantityRaw' };
const AREA = { p: 'P2046', kind: 'quantity' };
const COORD = { p: 'P625', kind: 'coord' };
const COUNTRY = { p: 'P17', kind: 'entity' };
const CAPITAL = { p: 'P36', kind: 'entity' };

const occupation = (q) => `?i wdt:P106 wd:${q} ; wdt:P31 wd:Q5 .`;
// Mitgliedschaft ohne Enddatum; Königreich Dänemark/Niederlande werden später auf das Land abgebildet
const memberNow = (org) => `
  ?i p:P463 ?st . ?st ps:P463 wd:${org} .
  FILTER NOT EXISTS { ?st pq:P582 [] }
  FILTER(EXISTS { ?i wdt:P297 [] } || ?i IN (wd:Q756617, wd:Q29999, wd:Q35, wd:Q55))`;
const positionHeld = (pos) => `?i p:P39/ps:P39 wd:${pos} ; wdt:P31 wd:Q5 .`;

export const DATASETS = [
  // ---------- Länder & Regionen ----------
  {
    name: 'laender',
    base: STATES,
    minSitelinks: 0,
    aliases: true,
    props: {
      einwohner: POP,
      flaeche: AREA,
      hauptstadt: CAPITAL,
      kontinent: { p: 'P30', kind: 'entity' },
      iso2: { p: 'P297', kind: 'string' },
      isonum: { p: 'P299', kind: 'string' },
      tld: { p: 'P78', kind: 'entity' },
      kfz: { p: 'P395', kind: 'string' },
      waehrung: { p: 'P38', kind: 'entity' },
      nachbarn: { p: 'P47', kind: 'entity' },
      coord: COORD,
    },
  },
  {
    name: 'bundeslaender',
    base: '?i wdt:P31 wd:Q1221156 .',
    minSitelinks: 0,
    aliases: true,
    props: { einwohner: POP, flaeche: AREA, hauptstadt: CAPITAL, coord: COORD },
  },
  {
    name: 'us_staaten',
    base: '?i wdt:P31 wd:Q35657 .',
    minSitelinks: 0,
    aliases: true,
    props: { einwohner: POP, flaeche: AREA, hauptstadt: CAPITAL },
  },
  {
    name: 'kantone',
    base: '?i wdt:P31 wd:Q23058 .',
    minSitelinks: 0,
    aliases: true,
    props: { hauptstadt: CAPITAL },
  },
  {
    name: 'at_bundeslaender',
    base: '?i wdt:P31 wd:Q261543 .',
    minSitelinks: 0,
    aliases: true,
    props: { hauptstadt: CAPITAL },
  },

  // ---------- Städte ----------
  {
    name: 'staedte_welt',
    base: `VALUES ?cls { ${CITY_CLASSES} } ?i wdt:P31 ?cls ; wdt:P1082 ?p . FILTER(?p >= 250000)`,
    minSitelinks: 30,
    props: { einwohner: POP, coord: COORD, land: COUNTRY },
  },
  {
    name: 'staedte_de',
    // Stadt in Deutschland, kreisfreie Stadt, Großstadt
    base: 'VALUES ?cls { wd:Q42744322 wd:Q22865 wd:Q1549591 } ?i wdt:P31 ?cls ; wdt:P17 wd:Q183 ; wdt:P1082 ?p . FILTER(?p >= 20000)',
    minSitelinks: 0,
    aliases: true,
    props: { einwohner: POP, coord: COORD, kfz: { p: 'P395', kind: 'string' } },
  },
  {
    name: 'staedte_laender',
    // zusätzlich Gemeinde-Klassen von FR, IT, ES, US, AT, CH sowie „town“
    base: `VALUES ?c { wd:Q30 wd:Q142 wd:Q38 wd:Q29 wd:Q145 wd:Q40 wd:Q39 }
      VALUES ?cls { ${CITY_CLASSES} wd:Q3957 wd:Q484170 wd:Q747074 wd:Q2074737 wd:Q1093829 wd:Q70208 wd:Q667509 }
      ?i wdt:P31 ?cls ; wdt:P17 ?c ; wdt:P1082 ?p . FILTER(?p >= 60000)`,
    minSitelinks: 20,
    props: { einwohner: POP, coord: COORD, land: COUNTRY },
  },

  // ---------- Geografie ----------
  {
    name: 'berge',
    base: ['?i wdt:P31 wd:Q8502 .', '?i wdt:P31 wd:Q8072 .', '?i wdt:P31 wd:Q207326 .'],
    minSitelinks: 25,
    props: { hoehe: { p: 'P2044', kind: 'quantity' }, coord: COORD, land: COUNTRY, gebirge: { p: 'P4552', kind: 'entity' } },
  },
  {
    name: 'fluesse',
    base: '?i wdt:P31 wd:Q4022 .',
    minSitelinks: 30,
    props: { laenge: { p: 'P2043', kind: 'quantity' }, muendung: { p: 'P403', kind: 'entity' }, land: COUNTRY },
  },
  {
    name: 'seen',
    base: '?i wdt:P31 wd:Q23397 .',
    minSitelinks: 30,
    props: { flaeche: AREA, land: COUNTRY },
  },
  {
    name: 'inseln',
    base: '?i wdt:P31 wd:Q23442 .',
    minSitelinks: 40,
    props: { flaeche: AREA, land: COUNTRY },
  },

  // ---------- Bauwerke ----------
  {
    name: 'bauwerke_hoehe',
    base: ['?i wdt:P31 wd:Q11303 .', '?i wdt:P31 wd:Q12518 .', '?i wdt:P31 wd:Q11166728 .'],
    minSitelinks: 20,
    props: { hoehe: { p: 'P2048', kind: 'quantity' }, coord: COORD, land: COUNTRY, ort: { p: 'P131', kind: 'entity' } },
  },
  {
    name: 'sehenswuerdigkeiten',
    base: [
      '?i wdt:P31 wd:Q16970 .', '?i wdt:P31 wd:Q2977 .', '?i wdt:P31 wd:Q23413 .', '?i wdt:P31 wd:Q16560 .',
      '?i wdt:P31 wd:Q4989906 .', '?i wdt:P31 wd:Q12518 .', '?i wdt:P31 wd:Q12280 .', '?i wdt:P31 wd:Q179700 .',
      '?i wdt:P31 wd:Q839954 .', '?i wdt:P31 wd:Q44539 .', '?i wdt:P31 wd:Q32815 .', '?i wdt:P31 wd:Q33506 .',
      '?i wdt:P31 wd:Q11303 .', '?i wdt:P31 wd:Q153562 .', '?i wdt:P31 wd:Q483110 .',
    ],
    minSitelinks: 40,
    props: { coord: COORD, land: COUNTRY },
  },
  {
    name: 'stadien',
    base: '?i wdt:P31 wd:Q483110 .',
    minSitelinks: 25,
    props: { kapazitaet: { p: 'P1083', kind: 'quantityRaw' }, land: COUNTRY, coord: COORD },
  },

  // ---------- Kultur ----------
  {
    name: 'filme',
    base: '?i wdt:P31 wd:Q11424 .',
    minSitelinks: 60,
    props: { datum: { p: 'P577', kind: 'time' }, regie: { p: 'P57', kind: 'entity' } },
  },
  {
    name: 'buecher',
    base: ['?i wdt:P31 wd:Q7725634 .', '?i wdt:P31 wd:Q571 .', '?i wdt:P31 wd:Q8261 .'],
    minSitelinks: 45,
    props: { autor: { p: 'P50', kind: 'entity' }, datum: { p: 'P577', kind: 'time' }, entstehung: { p: 'P571', kind: 'time' } },
  },
  {
    name: 'gemaelde',
    base: '?i wdt:P31 wd:Q3305213 .',
    minSitelinks: 25,
    props: { maler: { p: 'P170', kind: 'entity' }, entstehung: { p: 'P571', kind: 'time' } },
  },
  {
    name: 'opern',
    // Opern sind „dramatisch-musikalisches Werk“ mit Genre Oper (oder Unterart)
    base: '?i wdt:P31 wd:Q58483083 . ?i wdt:P136/wdt:P279* wd:Q1344 .',
    minSitelinks: 25,
    props: { komponist: { p: 'P86', kind: 'entity' }, urauffuehrung: { p: 'P1191', kind: 'time' } },
  },
  {
    name: 'alben',
    base: '?i wdt:P31 wd:Q482994 .',
    minSitelinks: 30,
    props: { interpret: { p: 'P175', kind: 'entity' }, datum: { p: 'P577', kind: 'time' } },
  },
  {
    name: 'songs',
    base: ['?i wdt:P31 wd:Q134556 .', '?i wdt:P31 wd:Q7366 .', '?i wdt:P31 wd:Q55850593 .'],
    minSitelinks: 25,
    props: { interpret: { p: 'P175', kind: 'entity' }, datum: { p: 'P577', kind: 'time' } },
  },
  {
    name: 'bands',
    base: ['?i wdt:P31 wd:Q215380 .', '?i wdt:P31 wd:Q5741069 .', '?i wdt:P31 wd:Q9212979 .'],
    minSitelinks: 50,
    props: { gruendung: { p: 'P571', kind: 'time' }, herkunft: { p: 'P495', kind: 'entity' } },
  },

  // ---------- Personen ----------
  {
    name: 'personen',
    base: ['Q36834', 'Q1028181', 'Q169470', 'Q593644', 'Q4964182', 'Q36180', 'Q49757', 'Q170790', 'Q205375', 'Q1281618', 'Q11063'].map(occupation),
    minSitelinks: 90,
    props: { geburt: { p: 'P569', kind: 'time' }, tod: { p: 'P570', kind: 'time' } },
  },

  // ---------- Wirtschaft & Wissenschaft ----------
  {
    name: 'unternehmen',
    base: ['?i wdt:P31 wd:Q4830453 .', '?i wdt:P31 wd:Q891723 .', '?i wdt:P31 wd:Q6881511 .', '?i wdt:P31 wd:Q786820 .'],
    minSitelinks: 60,
    props: { gruendung: { p: 'P571', kind: 'time' }, land: COUNTRY, sitz: { p: 'P159', kind: 'entity' } },
  },
  {
    name: 'elemente',
    base: '?i wdt:P31 wd:Q11344 ; wdt:P1086 [] .',
    minSitelinks: 0,
    aliases: true,
    props: { ordnungszahl: { p: 'P1086', kind: 'quantityRaw' }, symbol: { p: 'P246', kind: 'string' } },
  },

  // ---------- Listen für „Wer weiß mehr?“ ----------
  { name: 'eu_mitglieder', base: memberNow('Q458'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'nato_mitglieder', base: memberNow('Q7184'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'bundeskanzler', base: positionHeld('Q4970706'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'bundespraesidenten', base: positionHeld('Q25223'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'us_praesidenten', base: positionHeld('Q11696'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'nationalparks_de', base: '?i wdt:P17 wd:Q183 ; wdt:P31 ?t . ?t wdt:P279* wd:Q46169 .', minSitelinks: 0, aliases: true, props: {} },
];
