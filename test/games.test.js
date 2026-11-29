// Prüft Fragengeneratoren und Spiellogik mit den echten Datenpools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DATA, setData } from '../js/core/data.js';
import { schaetzenQuestion, sortierenQuestion, zuordnenQuestion, stimmtsQuestion, placeQuestion, listQuestion, availableMaps } from '../js/core/generators.js';
import { GAMES } from '../js/core/games/index.js';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../data/pools/${name}.json`, import.meta.url), 'utf8'));
setData({ facts: read('facts'), places: read('places'), pairs: read('pairs'), lists: read('lists') });

const hasData = DATA.facts.categories.length > 0;
const opts = { skip: !hasData && 'keine Datenpools vorhanden' };

test('Schätzen: 200 Fragen ohne Wiederholung', opts, () => {
  const used = new Set();
  const ids = new Set();
  for (let i = 0; i < 200; i++) {
    const q = schaetzenQuestion(used);
    assert.ok(q, 'Frage erzeugt');
    assert.ok(Number.isFinite(q.value));
    assert.ok(!ids.has(q.id));
    ids.add(q.id);
  }
});

test('Sortieren: 8–12 eindeutig sortierbare Begriffe', opts, () => {
  const used = new Set();
  for (let i = 0; i < 100; i++) {
    const q = sortierenQuestion(used);
    assert.ok(q);
    assert.ok(q.items.length >= 8 && q.items.length <= 12);
    const values = q.items.map((it) => it.value);
    assert.equal(new Set(values).size, values.length, 'keine gleichen Werte');
    assert.equal(new Set(q.items.map((it) => it.label)).size, q.items.length, 'keine gleichen Namen');
  }
});

test('Zuordnen: 10 eindeutige Paare + 1 Begriff ohne Partner', opts, () => {
  const used = new Set();
  for (let i = 0; i < 100; i++) {
    const q = zuordnenQuestion(used);
    assert.ok(q);
    assert.equal(q.left.length, 10);
    assert.equal(q.right.length, 11);
    const rights = Object.values(q.solution);
    assert.equal(new Set(rights).size, 10);
    assert.ok(!rights.includes(q.distractor));
    assert.equal(new Set(q.right.map((r) => r.label)).size, 11, 'rechte Namen eindeutig');
    // Kein linker Begriff darf laut Daten zu einem anderen rechten Begriff der Runde passen
    const rel = DATA.pairs.relations.find((r) => r.title === q.category && r.prompt === q.prompt);
    for (const l of q.left) {
      const pair = rel.pairs.find((p) => p.l.id === l.id);
      const valid = new Set(pair.r.map((x) => x.id));
      const others = q.right.filter((r) => r.id !== q.solution[l.id]);
      assert.ok(others.every((r) => !valid.has(r.id)), `eindeutig: ${l.label}`);
    }
  }
});

test("Stimmt's: Aussagen mit Wahrheitswert", opts, () => {
  const used = new Set();
  let wahr = 0;
  for (let i = 0; i < 200; i++) {
    const q = stimmtsQuestion(used);
    assert.ok(q);
    assert.equal(typeof q.truth, 'boolean');
    assert.ok(q.text.length > 5);
    assert.ok(!/\{|\}/.test(q.text), `Platzhalter übrig: ${q.text}`);
    if (q.truth) wahr++;
  }
  assert.ok(wahr > 50 && wahr < 150, `ausgewogen (${wahr}/200 wahr)`);
});

test('Wo liegt das: alle Karten haben Orte', opts, () => {
  const maps = availableMaps();
  assert.ok(maps.includes('welt') && maps.includes('deutschland') && maps.includes('europa'), maps.join(','));
  for (const m of maps) {
    const q = placeQuestion(m, new Set());
    assert.equal(q.mapId, m);
  }
});

test('Wer weiß mehr: Listen vorhanden', opts, () => {
  assert.ok(listQuestion(new Set()));
});

// ---------------------------------------------------------------- Spielabläufe
function makeMatch(id, settings = {}) {
  const ctx = { settings: { ...GAMES[id].defaults, ...settings }, starter: 0, used: new Set(), update() {} };
  const m = new GAMES[id].cls(ctx);
  m.start();
  return m;
}

test('Schätzen: näher dran gewinnt, Ziel 2', opts, () => {
  const m = makeMatch('schaetzen', { target: 2 });
  for (let r = 0; r < 2; r++) {
    const v = m.question.value;
    m.action(0, { type: 'answer', value: v });
    assert.equal(m.view(1).question.value, undefined, 'Lösung bleibt verdeckt');
    m.action(1, { type: 'answer', value: v * 3 + 100 });
    assert.equal(m.phase, 'reveal');
    m.next(0);
    m.next(1);
  }
  assert.equal(m.winner, 0);
  assert.equal(m.phase, 'finished');
});

test('Sortieren: falsche Position verliert die Runde', opts, () => {
  const m = makeMatch('sortieren');
  const starter = m.turn;
  const id = m.pool[0];
  const correct = m.correctPosition(id);
  const wrongPos = correct === 0 ? 1 : 0;
  m.action(starter, { type: 'place', id, position: wrongPos });
  assert.equal(m.phase, 'reveal');
  assert.equal(m.scores[1 - starter], 1);
});

test('Sortieren: alles richtig = Unentschieden', opts, () => {
  const m = makeMatch('sortieren');
  let guard = 0;
  while (m.phase === 'play' && guard++ < 20) {
    const id = m.pool[0];
    m.action(m.turn, { type: 'place', id, position: m.correctPosition(id) });
  }
  assert.equal(m.phase, 'reveal');
  assert.deepEqual(m.scores, [0, 0]);
});

test('Zuordnen: abwechselnd, Fehler verliert', opts, () => {
  const m = makeMatch('zuordnen');
  const [l1, l2] = m.q.left;
  const p = m.turn;
  m.action(p, { type: 'match', left: l1.id, right: m.q.solution[l1.id] });
  assert.equal(m.turn, 1 - p);
  m.action(p, { type: 'match', left: l2.id, right: m.q.solution[l2.id] });
  assert.equal(m.matches.length, 1, 'falscher Spieler darf nicht ziehen');
  m.action(1 - p, { type: 'match', left: l2.id, right: m.q.distractor });
  assert.equal(m.phase, 'reveal');
  assert.equal(m.scores[p], 1);
});

test('Wer weiß mehr: richtige Antwort, dann Einspruch', opts, () => {
  const m = makeMatch('werweissmehr', { timeLimit: 0 });
  const p = m.turn;
  m.action(p, { type: 'answer', text: m.list.items[0].label });
  assert.equal(m.entries.length, 1);
  assert.equal(m.turn, 1 - p);
  m.action(1 - p, { type: 'answer', text: 'Quatschantwort xyz' });
  assert.ok(m.pending);
  m.action(p, { type: 'review', accept: true });
  assert.equal(m.entries.length, 2);
  assert.equal(m.turn, p);
  m.action(p, { type: 'answer', text: m.list.items[0].label });
  m.action(1 - p, { type: 'review', accept: false });
  assert.equal(m.phase, 'reveal');
  assert.equal(m.scores[1 - p], 1);
  m.dispose();
});

test('Wo liegt das: näher dran gewinnt', opts, () => {
  const m = makeMatch('woliegtdas', { map: 'deutschland' });
  const q = m.question;
  m.action(0, { type: 'answer', value: { lat: q.lat + 0.1, lon: q.lon } });
  m.action(1, { type: 'answer', value: { lat: q.lat + 2, lon: q.lon } });
  assert.equal(m.scores[0], 1);
});
