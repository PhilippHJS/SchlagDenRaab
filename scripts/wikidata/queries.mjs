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
      amtssprache: { p: 'P37', kind: 'entity' },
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
  // Bekannte Berge und Bauwerke für Höhenfragen – geschätzt werden soll die Höhe, nicht geraten, was ein Berg ist.
  {
    name: 'berge_bekannt',
    base: `VALUES ?lbl { "Mount Everest"@de "Mount Everest"@mul "K2"@de "K2"@mul "Kangchendzönga"@de "Kangchendzönga"@mul "Lhotse"@de "Lhotse"@mul "Makalu"@de "Makalu"@mul "Cho Oyu"@de "Cho Oyu"@mul "Nanga Parbat"@de "Nanga Parbat"@mul "Annapurna"@de "Annapurna"@mul "Annapurna I"@de "Annapurna I"@mul "Mont Blanc"@de "Mont Blanc"@mul "Matterhorn"@de "Matterhorn"@mul "Zugspitze"@de "Zugspitze"@mul "Großglockner"@de "Großglockner"@mul "Watzmann"@de "Watzmann"@mul "Eiger"@de "Eiger"@mul "Mönch"@de "Mönch"@mul "Jungfrau"@de "Jungfrau"@mul "Dufourspitze"@de "Dufourspitze"@mul "Ortler"@de "Ortler"@mul "Wildspitze"@de "Wildspitze"@mul "Piz Bernina"@de "Piz Bernina"@mul "Piz Palü"@de "Piz Palü"@mul "Großvenediger"@de "Großvenediger"@mul "Hoher Dachstein"@de "Hoher Dachstein"@mul "Hochkönig"@de "Hochkönig"@mul "Säntis"@de "Säntis"@mul "Pilatus"@de "Pilatus"@mul "Rigi"@de "Rigi"@mul "Titlis"@de "Titlis"@mul "Nebelhorn"@de "Nebelhorn"@mul "Brocken"@de "Brocken"@mul "Feldberg"@de "Feldberg"@mul "Feldberg (Schwarzwald)"@de "Feldberg (Schwarzwald)"@mul "Fichtelberg"@de "Fichtelberg"@mul "Großer Arber"@de "Großer Arber"@mul "Wasserkuppe"@de "Wasserkuppe"@mul "Großer Feldberg"@de "Großer Feldberg"@mul "Kahler Asten"@de "Kahler Asten"@mul "Schneekoppe"@de "Schneekoppe"@mul "Kilimandscharo"@de "Kilimandscharo"@mul "Aconcagua"@de "Aconcagua"@mul "Denali"@de "Denali"@mul "Elbrus"@de "Elbrus"@mul "Mount Kosciuszko"@de "Mount Kosciuszko"@mul "Carstensz-Pyramide"@de "Carstensz-Pyramide"@mul "Mount Vinson"@de "Mount Vinson"@mul "Vinson-Massiv"@de "Vinson-Massiv"@mul "Vesuv"@de "Vesuv"@mul "Ätna"@de "Ätna"@mul "Stromboli"@de "Stromboli"@mul "Fuji"@de "Fuji"@mul "Teide"@de "Teide"@mul "Ararat"@de "Ararat"@mul "Olymp"@de "Olymp"@mul "Tafelberg"@de "Tafelberg"@mul "Zuckerhut"@de "Zuckerhut"@mul "Mount St. Helens"@de "Mount St. Helens"@mul "Mount Rainier"@de "Mount Rainier"@mul "Mauna Kea"@de "Mauna Kea"@mul "Mauna Loa"@de "Mauna Loa"@mul "Popocatépetl"@de "Popocatépetl"@mul "Chimborazo"@de "Chimborazo"@mul "Cotopaxi"@de "Cotopaxi"@mul "Ben Nevis"@de "Ben Nevis"@mul "Snowdon"@de "Snowdon"@mul "Mount Kenya"@de "Mount Kenya"@mul "Aoraki / Mount Cook"@de "Aoraki / Mount Cook"@mul "Mount Cook"@de "Mount Cook"@mul "Mount Whitney"@de "Mount Whitney"@mul "Hekla"@de "Hekla"@mul "Eyjafjallajökull"@de "Eyjafjallajökull"@mul "Krakatau"@de "Krakatau"@mul "Pinatubo"@de "Pinatubo"@mul "Triglav"@de "Triglav"@mul "Kebnekaise"@de "Kebnekaise"@mul "Galdhøpiggen"@de "Galdhøpiggen"@mul "Mulhacén"@de "Mulhacén"@mul "Aneto"@de "Aneto"@mul "Huascarán"@de "Huascarán"@mul "Nevado Ojos del Salado"@de "Nevado Ojos del Salado"@mul "Merapi"@de "Merapi"@mul "Mount Erebus"@de "Mount Erebus"@mul "Mont Ventoux"@de "Mont Ventoux"@mul "Puy de Dôme"@de "Puy de Dôme"@mul "Kinabalu"@de "Kinabalu"@mul "Uluru"@de "Uluru"@mul "Kailash"@de "Kailash"@mul "Damavand"@de "Damavand"@mul "Kasbek"@de "Kasbek"@mul "Gran Paradiso"@de "Gran Paradiso"@mul "Citlaltépetl"@de "Citlaltépetl"@mul "Montserrat"@de "Montserrat"@mul "Monte Rosa"@de "Monte Rosa"@mul "Grand Combin"@de "Grand Combin"@mul "Weisshorn"@de "Weisshorn"@mul "Piz Buin"@de "Piz Buin"@mul "Hohe Acht"@de "Hohe Acht"@mul "Großer Inselsberg"@de "Großer Inselsberg"@mul "Hermannskogel"@de "Hermannskogel"@mul }
      ?i rdfs:label ?lbl .
      { ?i wdt:P31/wdt:P279* wd:Q8502 } UNION { ?i wdt:P31/wdt:P279* wd:Q8072 } UNION { ?i wdt:P31/wdt:P279* wd:Q207326 } UNION { ?i wdt:P31/wdt:P279* wd:Q1062185 }`,
    minSitelinks: 15,
    props: { hoehe: { p: 'P2044', kind: 'quantity' }, coord: COORD, land: COUNTRY, gebirge: { p: 'P4552', kind: 'entity' } },
  },
  {
    name: 'bauwerke_bekannt',
    base: `VALUES ?lbl { "Eiffelturm"@de "Eiffelturm"@mul "Kölner Dom"@de "Kölner Dom"@mul "Ulmer Münster"@de "Ulmer Münster"@mul "Berliner Fernsehturm"@de "Berliner Fernsehturm"@mul "Freiheitsstatue"@de "Freiheitsstatue"@mul "Elizabeth Tower"@de "Elizabeth Tower"@mul "Big Ben"@de "Big Ben"@mul "Schiefer Turm von Pisa"@de "Schiefer Turm von Pisa"@mul "Cheops-Pyramide"@de "Cheops-Pyramide"@mul "Chephren-Pyramide"@de "Chephren-Pyramide"@mul "CN Tower"@de "CN Tower"@mul "Burj Khalifa"@de "Burj Khalifa"@mul "Empire State Building"@de "Empire State Building"@mul "Chrysler Building"@de "Chrysler Building"@mul "One World Trade Center"@de "One World Trade Center"@mul "Taipei 101"@de "Taipei 101"@mul "Petronas Towers"@de "Petronas Towers"@mul "Shanghai Tower"@de "Shanghai Tower"@mul "Tokyo Skytree"@de "Tokyo Skytree"@mul "Tokyo Tower"@de "Tokyo Tower"@mul "The Shard"@de "The Shard"@mul "Sears-Tower"@de "Sears-Tower"@mul "Willis Tower"@de "Willis Tower"@mul "Space Needle"@de "Space Needle"@mul "Burj al Arab"@de "Burj al Arab"@mul "Burj Al Arab"@de "Burj Al Arab"@mul "Messeturm"@de "Messeturm"@mul "Commerzbank Tower"@de "Commerzbank Tower"@mul "Olympiaturm"@de "Olympiaturm"@mul "Rheinturm"@de "Rheinturm"@mul "Heinrich-Hertz-Turm"@de "Heinrich-Hertz-Turm"@mul "Fernsehturm Stuttgart"@de "Fernsehturm Stuttgart"@mul "Colonius"@de "Colonius"@mul "Hauptkirche Sankt Michaelis"@de "Hauptkirche Sankt Michaelis"@mul "Frauenkirche (Dresden)"@de "Frauenkirche (Dresden)"@mul "Dresdner Frauenkirche"@de "Dresdner Frauenkirche"@mul "Stephansdom"@de "Stephansdom"@mul "Petersdom"@de "Petersdom"@mul "Notre-Dame de Paris"@de "Notre-Dame de Paris"@mul "Sagrada Família"@de "Sagrada Família"@mul "Mailänder Dom"@de "Mailänder Dom"@mul "Kathedrale von Florenz"@de "Kathedrale von Florenz"@mul "Washington Monument"@de "Washington Monument"@mul "Gateway Arch"@de "Gateway Arch"@mul "Golden Gate Bridge"@de "Golden Gate Bridge"@mul "Cristo Redentor"@de "Cristo Redentor"@mul "Statue der Einheit"@de "Statue der Einheit"@mul "Atomium"@de "Atomium"@mul "Arc de Triomphe"@de "Arc de Triomphe"@mul "Arc de Triomphe de l’Étoile"@de "Arc de Triomphe de l’Étoile"@mul "Brandenburger Tor"@de "Brandenburger Tor"@mul "Hermannsdenkmal"@de "Hermannsdenkmal"@mul "Völkerschlachtdenkmal"@de "Völkerschlachtdenkmal"@mul "Siegessäule"@de "Siegessäule"@mul "Tour Montparnasse"@de "Tour Montparnasse"@mul "Sydney Tower"@de "Sydney Tower"@mul "Oriental Pearl Tower"@de "Oriental Pearl Tower"@mul "Fernsehturm Ostankino"@de "Fernsehturm Ostankino"@mul "Lakhta Center"@de "Lakhta Center"@mul "Merdeka 118"@de "Merdeka 118"@mul "Lotte World Tower"@de "Lotte World Tower"@mul "Abradsch al-Bait"@de "Abradsch al-Bait"@mul "Turning Torso"@de "Turning Torso"@mul "Galataturm"@de "Galataturm"@mul "Tower Bridge"@de "Tower Bridge"@mul "London Eye"@de "London Eye"@mul "Wiener Riesenrad"@de "Wiener Riesenrad"@mul "Campanile di San Marco"@de "Campanile di San Marco"@mul "Markusturm"@de "Markusturm"@mul "Giralda"@de "Giralda"@mul "Hagia Sophia"@de "Hagia Sophia"@mul "Taj Mahal"@de "Taj Mahal"@mul "Elbphilharmonie"@de "Elbphilharmonie"@mul "Straßburger Münster"@de "Straßburger Münster"@mul "Freiburger Münster"@de "Freiburger Münster"@mul "Berliner Dom"@de "Berliner Dom"@mul "Reichstagsgebäude"@de "Reichstagsgebäude"@mul "Mole Antonelliana"@de "Mole Antonelliana"@mul "Main Tower"@de "Main Tower"@mul "Europaturm"@de "Europaturm"@mul "Sydney Opera House"@de "Sydney Opera House"@mul "Euromast"@de "Euromast"@mul "Jin Mao Tower"@de "Jin Mao Tower"@mul "Canton Tower"@de "Canton Tower"@mul "Kaiser-Wilhelm-Gedächtniskirche"@de "Kaiser-Wilhelm-Gedächtniskirche"@mul "Berliner Funkturm"@de "Berliner Funkturm"@mul "Funkturm Berlin"@de "Funkturm Berlin"@mul "Grande Arche"@de "Grande Arche"@mul "30 St Mary Axe"@de "30 St Mary Axe"@mul "Shanghai World Financial Center"@de "Shanghai World Financial Center"@mul "International Commerce Centre"@de "International Commerce Centre"@mul "Burj Al-Arab"@de "Burj Al-Arab"@mul "Allianz Arena"@de "Allianz Arena"@mul "Neuschwansteiner Schloss"@de "Neuschwansteiner Schloss"@mul "Schloss Neuschwanstein"@de "Schloss Neuschwanstein"@mul "Kolosseum"@de "Kolosseum"@mul "Pyramide des Louvre"@de "Pyramide des Louvre"@mul "Christusstatue"@de "Christusstatue"@mul "Leuchtturm von Alexandria"@de "Leuchtturm von Alexandria"@mul "Petronas Twin Towers"@de "Petronas Twin Towers"@mul "Münchner Frauenkirche"@de "Münchner Frauenkirche"@mul "Frauenkirche (München)"@de "Frauenkirche (München)"@mul "St. Peter (München)"@de "St. Peter (München)"@mul "Hamburger Rathaus"@de "Hamburger Rathaus"@mul "Rotes Rathaus"@de "Rotes Rathaus"@mul "Neues Rathaus (München)"@de "Neues Rathaus (München)"@mul "Uniturm"@de "Uniturm"@mul "City-Hochhaus Leipzig"@de "City-Hochhaus Leipzig"@mul "Post Tower"@de "Post Tower"@mul "Kölntriangle"@de "Kölntriangle"@mul "Fernsehturm Dresden"@de "Fernsehturm Dresden"@mul "Florianturm"@de "Florianturm"@mul "Fernmeldeturm Nürnberg"@de "Fernmeldeturm Nürnberg"@mul "Europaturm (Frankfurt am Main)"@de "Europaturm (Frankfurt am Main)"@mul "Ginnheimer Spargel"@de "Ginnheimer Spargel"@mul "Torre Glòries"@de "Torre Glòries"@mul "Torre Agbar"@de "Torre Agbar"@mul "Gherkin"@de "Gherkin"@mul "Walt Disney Concert Hall"@de "Walt Disney Concert Hall"@mul "Seattle Space Needle"@de "Seattle Space Needle"@mul "Kreml"@de "Kreml"@mul "Iwan-der-Große-Glockenturm"@de "Iwan-der-Große-Glockenturm"@mul "Lotus-Tempel"@de "Lotus-Tempel"@mul "Petrus-Dom"@de "Petrus-Dom"@mul "Sacré-Cœur"@de "Sacré-Cœur"@mul "Basilika Sacré-Cœur de Montmartre"@de "Basilika Sacré-Cœur de Montmartre"@mul "Dom zu Speyer"@de "Dom zu Speyer"@mul "Aachener Dom"@de "Aachener Dom"@mul "Magdeburger Dom"@de "Magdeburger Dom"@mul "Regensburger Dom"@de "Regensburger Dom"@mul "Bamberger Dom"@de "Bamberger Dom"@mul "Wormser Dom"@de "Wormser Dom"@mul }
      ?i rdfs:label ?lbl ; wdt:P2048 [] .`,
    minSitelinks: 15,
    props: { hoehe: { p: 'P2048', kind: 'quantity' }, coord: COORD, land: COUNTRY, ort: { p: 'P131', kind: 'entity' } },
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
    props: { ordnungszahl: { p: 'P1086', kind: 'quantityRaw' }, symbol: { p: 'P246', kind: 'string' }, entdeckung: { p: 'P575', kind: 'time' } },
  },

  // ---------- Sport ----------
  {
    name: 'fussballvereine',
    base: '?i wdt:P31 wd:Q476028 .',
    minSitelinks: 50,
    props: { gruendung: { p: 'P571', kind: 'time' }, land: COUNTRY, stadion: { p: 'P115', kind: 'entity' } },
  },
  {
    name: 'fussballspieler',
    base: occupation('Q937857'),
    minSitelinks: 65,
    props: { geburt: { p: 'P569', kind: 'time' }, land: { p: 'P1532', kind: 'entity' }, beruf: { p: 'P106', kind: 'entity' } },
  },
  {
    name: 'sportler',
    // Nach Sportart aufgeteilt (eine Abfrage über alle wäre für den Server zu langsam).
    // Nicht-Sportler (Politiker mit Hobby …) filtert build-pools über den Beruf.
    // Tennis, Formel 1, Basketball, Boxen, Leichtathletik, Schwimmen, Radsport, Golf,
    // Eishockey, Schach, Baseball, American Football, Handball (Fußball hat einen eigenen Datensatz)
    base: ['Q847', 'Q1968', 'Q5372', 'Q32112', 'Q542', 'Q31920', 'Q53121', 'Q5377', 'Q41466', 'Q718', 'Q5369', 'Q41323', 'Q8418'].map(
      (sport) => `?i wdt:P641 wd:${sport} ; wdt:P31 wd:Q5 .`,
    ),
    minSitelinks: 45,
    props: { sport: { p: 'P641', kind: 'entity' }, geburt: { p: 'P569', kind: 'time' }, beruf: { p: 'P106', kind: 'entity' } },
  },
  {
    name: 'wm_turniere',
    base: '?i wdt:P3450 wd:Q19317 .',
    minSitelinks: 0,
    props: { gastgeber: COUNTRY, sieger: { p: 'P1346', kind: 'entity' }, start: { p: 'P580', kind: 'time' }, datum: { p: 'P585', kind: 'time' } },
  },
  {
    name: 'weltmeister_laender',
    base: '?wc wdt:P3450 wd:Q19317 ; wdt:P1346 ?team . ?team wdt:P17 ?i . ?i wdt:P297 [] .',
    minSitelinks: 0,
    aliases: true,
    props: {},
  },
  {
    name: 'olympia',
    base: '?i wdt:P31 wd:Q135976384 .',
    minSitelinks: 0,
    props: { ort: { p: 'P276', kind: 'entity' }, land: COUNTRY, start: { p: 'P580', kind: 'time' }, datum: { p: 'P585', kind: 'time' } },
  },

  // ---------- Popkultur & Gaming ----------
  {
    name: 'videospiele',
    base: '?i wdt:P31 wd:Q7889 .',
    minSitelinks: 45,
    props: { datum: { p: 'P577', kind: 'time' }, entwickler: { p: 'P178', kind: 'entity' } },
  },
  {
    name: 'konsolen',
    // Konsolen sind in Wikidata meist Unterklassen („PlayStation 2“ ist eine Art Heimkonsole)
    base: ['?i wdt:P279+ wd:Q8076 .', '?i wdt:P31/wdt:P279* wd:Q8076 .'],
    minSitelinks: 15,
    aliases: true,
    props: { datum: { p: 'P577', kind: 'time' }, hersteller: { p: 'P176', kind: 'entity' } },
  },
  {
    name: 'serien',
    base: '?i wdt:P31 wd:Q5398426 .',
    minSitelinks: 45,
    props: { start: { p: 'P580', kind: 'time' }, sender: { p: 'P449', kind: 'entity' }, land: { p: 'P495', kind: 'entity' } },
  },
  {
    name: 'pokemon',
    base: '?i p:P1685 ?st . ?st pq:P972 wd:Q20005020 .',
    minSitelinks: 0,
    aliases: true,
    props: { nummer: { kind: 'pokedex' } },
  },
  {
    name: 'schauspieler',
    base: occupation('Q33999'),
    minSitelinks: 100,
    props: { geburt: { p: 'P569', kind: 'time' }, beruf: { p: 'P106', kind: 'entity' } },
  },
  {
    name: 'musiker',
    base: [occupation('Q177220'), occupation('Q639669')],
    minSitelinks: 100,
    props: { geburt: { p: 'P569', kind: 'time' }, beruf: { p: 'P106', kind: 'entity' } },
  },

  // ---------- Geschichte, Wissenschaft & Natur ----------
  {
    name: 'erfindungen',
    base: '?i wdt:P61 [] ; wdt:P575 [] .',
    minSitelinks: 50,
    props: { erfinder: { p: 'P61', kind: 'entity' }, jahr: { p: 'P575', kind: 'time' }, coord: COORD },
  },
  {
    name: 'ereignisse',
    base: ['?i wdt:P31 wd:Q198 .', '?i wdt:P31 wd:Q178561 .', '?i wdt:P31 wd:Q10931 .'],
    minSitelinks: 60,
    props: { start: { p: 'P580', kind: 'time' }, datum: { p: 'P585', kind: 'time' } },
  },
  {
    name: 'raumfahrt',
    base: ['?i wdt:P31 wd:Q752783 .', '?i wdt:P31 wd:Q2133344 .'],
    minSitelinks: 35,
    props: { start: { p: 'P619', kind: 'time' } },
  },
  {
    name: 'himmelskoerper',
    base: '{ ?i wdt:P397 wd:Q525 } UNION { ?i wdt:P397/wdt:P397 wd:Q525 }',
    minSitelinks: 40,
    props: { radius: { p: 'P2120', kind: 'quantity' } },
  },
  {
    name: 'tiere',
    base: '?i wdt:P105 wd:Q7432 ; wdt:P1843 [] .',
    minSitelinks: 110,
    props: { taxon: { p: 'P225', kind: 'string' }, masse: { p: 'P2067', kind: 'quantity' } },
  },

  // ---------- Essen & Trinken ----------
  {
    name: 'gerichte',
    base: ['?i wdt:P31 wd:Q19861951 .', '?i wdt:P31 wd:Q1391582 .', '?i wdt:P279 wd:Q746549 .', '?i wdt:P31 wd:Q746549 .'],
    minSitelinks: 25,
    props: { herkunft: { p: 'P495', kind: 'entity' } },
  },
  {
    name: 'kaese',
    base: '?i wdt:P279+ wd:Q10943 .',
    minSitelinks: 8,
    props: { herkunft: { p: 'P495', kind: 'entity' } },
  },
  {
    name: 'getraenke',
    base: '?i wdt:P279+ wd:Q154 .',
    minSitelinks: 25,
    props: { herkunft: { p: 'P495', kind: 'entity' } },
  },

  // ---------- Sprache ----------
  {
    name: 'woerter',
    // Alltagswörter: Element mit genau diesem deutschen Namen (das bekannteste wird später gewählt)
    base: `VALUES ?w { "Hund"@de "Katze"@de "Pferd"@de "Kuh"@de "Schwein"@de "Schaf"@de "Ziege"@de "Huhn"@de "Ente"@de "Gans"@de "Maus"@de "Ratte"@de "Kaninchen"@de "Wolf"@de "Fuchs"@de "Löwe"@de "Tiger"@de "Elefant"@de "Giraffe"@de "Affe"@de "Schlange"@de "Frosch"@de "Schildkröte"@de "Biene"@de "Ameise"@de "Schmetterling"@de "Spinne"@de "Eule"@de "Adler"@de "Taube"@de "Wal"@de "Delfin"@de "Hai"@de "Krokodil"@de "Igel"@de "Eichhörnchen"@de "Hirsch"@de "Pinguin"@de "Kamel"@de "Esel"@de "Apfel"@de "Birne"@de "Banane"@de "Erdbeere"@de "Kirsche"@de "Zitrone"@de "Orange"@de "Weintraube"@de "Kartoffel"@de "Tomate"@de "Gurke"@de "Möhre"@de "Zwiebel"@de "Knoblauch"@de "Brot"@de "Käse"@de "Butter"@de "Milch"@de "Reis"@de "Honig"@de "Zucker"@de "Salz"@de "Pfeffer"@de "Kaffee"@de "Tee"@de "Wein"@de "Bier"@de "Wasser"@de "Schokolade"@de "Nuss"@de "Pilz"@de "Mehl"@de "Sonne"@de "Mond"@de "Stern"@de "Baum"@de "Blume"@de "Rose"@de "Wald"@de "Berg"@de "Fluss"@de "Meer"@de "Insel"@de "Regen"@de "Schnee"@de "Wind"@de "Wolke"@de "Feuer"@de "Eis"@de "Sand"@de "Stein"@de "Gold"@de "Silber"@de "Eisen"@de "Regenbogen"@de "Blitz"@de "Erdbeben"@de "Vulkan"@de "Wüste"@de "Höhle"@de "Haus"@de "Tür"@de "Fenster"@de "Tisch"@de "Stuhl"@de "Bett"@de "Schlüssel"@de "Buch"@de "Brief"@de "Uhr"@de "Brille"@de "Schuh"@de "Hut"@de "Messer"@de "Gabel"@de "Löffel"@de "Teller"@de "Tasse"@de "Flasche"@de "Kerze"@de "Spiegel"@de "Regenschirm"@de "Ball"@de "Auto"@de "Fahrrad"@de "Zug"@de "Schiff"@de "Flugzeug"@de "Brücke"@de "Kirche"@de "Schule"@de "Krankenhaus"@de "Geld"@de "Musik"@de "Herz"@de "Hand"@de "Auge"@de "Ohr"@de "Nase"@de "Mund"@de "Zahn"@de "Blut"@de "Schere"@de "Kissen"@de "Leiter"@de } ?i rdfs:label ?w . FILTER NOT EXISTS { ?i wdt:P31 wd:Q4167410 }`,
    minSitelinks: 30,
    props: { namen: { kind: 'labels', langs: ['en', 'fr', 'es', 'it'] } },
  },
  { name: 'eu_sprachen', base: 'wd:Q458 wdt:P37 ?i .', minSitelinks: 0, aliases: true, props: {} },

  // ---------- Listen für „Wer weiß mehr?“ ----------
  { name: 'eu_mitglieder', base: memberNow('Q458'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'nato_mitglieder', base: memberNow('Q7184'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'bundeskanzler', base: positionHeld('Q4970706'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'bundespraesidenten', base: positionHeld('Q25223'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'us_praesidenten', base: positionHeld('Q11696'), minSitelinks: 0, aliases: true, props: {} },
  { name: 'nationalparks_de', base: '?i wdt:P17 wd:Q183 ; wdt:P31 ?t . ?t wdt:P279* wd:Q46169 .', minSitelinks: 0, aliases: true, props: {} },
];
