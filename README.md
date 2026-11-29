# Schlag den Raab – Spieleabend im Browser

Sechs Spiele aus „Schlag den Raab“ / „Schlag den Star“ für **zwei Spieler**, jeder an seinem eigenen Gerät (PC oder Handy):

| Spiel | Ablauf |
|---|---|
| **Schätzen** | Beide geben verdeckt eine Zahl ein. Wer näher dran ist, bekommt den Punkt. |
| **Sortieren** | 8–12 Begriffe, einer liegt schon in der Liste. Abwechselnd wird einsortiert. Wer zuerst falsch einsortiert, verliert die Runde. |
| **Wo liegt das?** | Beide markieren einen Ort auf einer Karte ohne Beschriftung. Wer näher dran ist, bekommt den Punkt. Es gibt Karten für Welt, Europa, Deutschland, die Kontinente, USA, Frankreich, Italien, Spanien und Großbritannien oder wechselnde Karten. |
| **Zuordnen** | 10 Begriffe links, 11 rechts (einer bleibt übrig). Abwechselnd verbinden, wer zuerst falsch liegt, verliert die Runde. |
| **Stimmt's?** | Stimmt die Aussage oder nicht? Jede richtige Antwort gibt einen Punkt. |
| **Wer weiß mehr?** | Abwechselnd Begriffe einer Kategorie nennen (z. B. Bundesländer, EU-Staaten, chemische Elemente). Wer falsch liegt, etwas doppelt nennt oder zu lange braucht, verliert die Runde. |

Pro Spiel einstellbar: Gewinnpunkte („wer zuerst X Punkte hat“) und Zeitlimit. Wer anfängt, wechselt sich ab.

## Starten

Voraussetzung: [Node.js](https://nodejs.org) ab Version 20.

```bash
npm install
npm start
```

Dann im Browser <http://localhost:3000> öffnen, einen Raum erstellen und den Link an den Gegner schicken.
Damit ihr übers Internet spielen könnt, muss der Server online laufen, z. B. bei [Render](https://render.com)
(„Web Service“, Build-Befehl `npm install`, Start-Befehl `npm start`). WebSockets werden dort unterstützt.

## Woher kommen die Fragen?

Alle Fakten stammen aus **Wikidata**. Die Fragen werden beim Spielen aus Datenpools zusammengesetzt,
die Antwort kommt immer direkt aus den Daten (keine KI, nichts ausgedacht).

1. **Abruf** – `scripts/wikidata/fetch.mjs` holt die Rohdaten nach `data/raw/`.
   Das läuft automatisch als GitHub Action („Wikidata-Daten abrufen“), sobald sich etwas unter `scripts/wikidata/` ändert,
   oder manuell unter *Actions → Wikidata-Daten abrufen → Run workflow*. Ein Bericht landet in `data/raw/_report.md`.
2. **Aufbereitung** – `scripts/build-pools.mjs` baut daraus die Pools in `data/pools/`
   (`facts.json`, `places.json`, `pairs.json`, `lists.json`). Eine Übersicht steht in `data/pools/_summary.md`.

Regeln für zuverlässige Antworten:

- Nur bekannte Einträge (gefiltert nach der Zahl der Wikipedia-Sprachversionen)
- Einträge mit widersprüchlichen Werten werden verworfen
- Veränderliche Werte (Einwohner) mit Stand-Jahr; Jahreszahlen nur bei jahresgenauer Angabe
- Beim Sortieren und bei Vergleichen nur Werte, die sich deutlich unterscheiden
- Beim Zuordnen wird geprüft, dass jede Verbindung eindeutig ist

Bei **Wer weiß mehr?** werden Freitext-Antworten mit Aliasnamen aus Wikidata (deutsch + englisch) und
Tippfehler-Toleranz geprüft. Lehnt der Computer eine Antwort ab, entscheidet der Gegner per Einspruch, ob sie trotzdem zählt.

Nur einzelne Datensätze neu laden: Namen (eine Zeile je Datensatz) in `scripts/wikidata/ONLY` eintragen und pushen.
Ein manueller Start über *Run workflow* lädt immer alle Datensätze.

## Karten

Die Karten zeigen nur Umrisse (Länder, Bundesländer bzw. Regionen, Seen, große Flüsse) ohne Beschriftung.
Quelle: [Natural Earth](https://www.naturalearthdata.com) (gemeinfrei). Neu erzeugen:

```bash
node scripts/build-maps.mjs <ordner-mit-natural-earth-geojson>
```

## Entwicklung

```bash
npm test          # Tests für Textabgleich, Fragengeneratoren und Spiellogik
npm run data:build
```

Aufbau:

- `server/` – HTTP + WebSocket (`index.js`), Räume (`rooms.js`), Spiele (`games/`), Fragen (`generators.js`)
- `public/` – Oberfläche (`app.js`, `views/`), gemeinsam genutzter Code (`shared/`), Karten (`maps/`)
- `scripts/` – Wikidata-Abruf, Pool-Aufbereitung, Kartenerzeugung
