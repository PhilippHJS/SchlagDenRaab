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

Pro Spiel einstellbar: Gewinnpunkte („wer zuerst X Punkte hat“), Zeitlimit und Themen. Wer anfängt, wechselt sich ab.

## Themen

Alle Fragen gehören zu einem von acht Themen. Beim Spielen wird zuerst ein Thema gezogen – jedes gleich oft –,
dann eine Kategorie daraus. In der Lobby lassen sich Themen an- und abwählen.

| Thema | Beispiele |
|---|---|
| Geografie | Berghöhen, Einwohner, Flüsse, Hauptstädte, Kfz-Kennzeichen, Bundesländer, Entfernungen |
| Geschichte & Allgemeinwissen | Kriege und Revolutionen, Erfindungen und Entdeckungen, Unternehmen, Währungen, Kanzler und Präsidenten, Sternzeichen |
| Wissenschaft & Natur | Chemische Elemente (Ordnungszahl, Symbol, Entdeckung), Himmelskörper, Raumfahrt, wissenschaftliche Namen, Planeten |
| Sport | Fußballvereine (Gründung, Stadion, Land), Fußballer, Sportler und Sportarten, Fußball-WMs, Olympische Spiele, Stadien |
| Popkultur & Gaming | Filme, Serien, Songs, Alben, Bands, Schauspieler, Musiker, Videospiele, Pokémon |
| Kunst & Literatur | Bücher und Autoren, Gemälde und Maler, Opern und Komponisten, berühmte Persönlichkeiten |
| Essen & Trinken | Herkunft von Gerichten, Käse und Getränken |
| Logik & Sprache | Kopfrechnen, Rechnungen sortieren und zuordnen, Primzahlen, Vokabeln (Englisch, Französisch, Spanisch, Italienisch), Amtssprachen |

Die Rechen- und Logikfragen werden erzeugt statt aus Wikidata geladen, sind also immer exakt richtig.

## Spielen

Die Seite ist eine reine statische Webseite (wie Hatz und Tank War) und läuft auf GitHub Pages:

**https://philipphjs.github.io/SchlagDenRaab/**

1. Seite öffnen, Namen eingeben, **Neuen Raum erstellen**.
2. Den Einladungslink an den Gegner schicken (oder ihm den fünfstelligen Raumcode sagen).
3. Spiel auswählen, Gewinnpunkte und Zeitlimit einstellen, starten.

Wer den Raum erstellt, ist Gastgeber: In seinem Browser läuft das Spiel, seine Seite muss also offen bleiben.
Wer neu lädt oder kurz die Verbindung verliert, landet wieder auf seinem Platz. Lädt der Gastgeber neu,
bleibt der Raum unter demselben Code offen, das laufende Spiel beginnt aber von vorn.

Die beiden Geräte finden sich über öffentliche, kostenlose Vermittler (MQTT, alles verschlüsselt) und bauen dann
nach Möglichkeit eine direkte Verbindung (WebRTC) auf – genau wie bei Hatz. Klappt die direkte Verbindung nicht
(manche Firmennetze), läuft das Spiel über die Vermittler weiter.

### GitHub Pages einschalten (einmalig)

*Settings → Pages → Build and deployment → Source: „Deploy from a branch“, Branch `main`, Ordner `/ (root)`*.
Nach ein bis zwei Minuten ist die Seite unter der Adresse oben erreichbar.

### Lokal ausprobieren

```bash
npm install
npm run serve      # http://localhost:8080
```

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
npm test           # Textabgleich, Fragengeneratoren, Spiellogik, Verbindungsprotokoll
npm run test:e2e   # zwei echte Browser (Laptop + Handy), direkt und über lokale Vermittler
npm run data:build # Pools aus den Rohdaten neu bauen
```

Aufbau:

- `index.html`, `css/`, `js/app.js` – Oberfläche, `js/views/` – Ansichten der Spiele und Karte
- `js/core/` – Spielleiter (`host.js`), Spiele (`games/`), Fragen aus den Datenpools (`generators.js`), Freitext-Abgleich (`text.js`)
- `js/client.js` – Seite eines Spielers (Befehle werden nummeriert und bis zur Bestätigung wiederholt)
- `js/net.js` – Verbindung über Vermittler und WebRTC (aus Hatz übernommen)
- `data/pools/` – Datenpools, `maps/` – Kartenumrisse, `vendor/` – Leaflet, TopoJSON, MQTT.js
- `scripts/` – Wikidata-Abruf, Pool-Aufbereitung, Kartenerzeugung, lokaler Webserver
