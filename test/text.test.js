import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, levenshtein, buildIndex, matchAnswer } from '../server/text.js';
import { parseGermanNumber, formatValue } from '../public/shared/format.js';

test('normalize', () => {
  assert.equal(normalize('Baden-Württemberg'), 'badenwuerttemberg');
  assert.equal(normalize('  Die Niederlande '), 'niederlande');
  assert.equal(normalize('Côte d’Ivoire'), 'cotedivoire');
  assert.equal(normalize('Georgia (Bundesstaat)'), 'georgia');
  assert.equal(normalize('Straße'), 'strasse');
});

test('levenshtein', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(levenshtein('bayren', 'bayern'), 1);
  assert.equal(levenshtein('abc', 'abc'), 0);
  assert.equal(levenshtein('abcdef', 'xyz', 1), 2);
});

const index = buildIndex([
  { id: 'Q980', label: 'Bayern', aliases: ['Freistaat Bayern'] },
  { id: 'Q985', label: 'Baden-Württemberg', aliases: ['BW'] },
  { id: 'Q1055', label: 'Hamburg', aliases: [] },
  { id: 'Q1022', label: 'Niger', aliases: [] },
  { id: 'Q1033', label: 'Nigeria', aliases: [] },
  { id: 'Q8691', label: 'George Bush', aliases: ['Bush'] },
  { id: 'Q207', label: 'George W. Bush', aliases: ['Bush'] },
]);

test('exakte Treffer und Aliasse', () => {
  assert.deepEqual(matchAnswer(index, 'bayern'), { status: 'ok', idx: 0, distance: 0 });
  assert.equal(matchAnswer(index, 'Freistaat Bayern').idx, 0);
  assert.equal(matchAnswer(index, 'bw').idx, 1);
  assert.equal(matchAnswer(index, 'Niger').idx, 3);
  assert.equal(matchAnswer(index, 'Nigeria').idx, 4);
});

test('Tippfehler werden toleriert', () => {
  assert.equal(matchAnswer(index, 'Baden Wurttemberg').idx, 1);
  assert.equal(matchAnswer(index, 'Bayren').idx, 0);
  assert.equal(matchAnswer(index, 'Hambrug').idx, 2);
  assert.equal(matchAnswer(index, 'Bremen').status, 'unknown');
});

test('Doppelte Nennung', () => {
  const used = new Set([0]);
  assert.equal(matchAnswer(index, 'Bayern', used).status, 'duplicate');
});

test('Mehrdeutiger Alias wird nacheinander vergeben', () => {
  const used = new Set();
  const a = matchAnswer(index, 'Bush', used);
  assert.equal(a.status, 'ok');
  used.add(a.idx);
  const b = matchAnswer(index, 'Bush', used);
  assert.equal(b.status, 'ok');
  assert.notEqual(a.idx, b.idx);
  used.add(b.idx);
  assert.equal(matchAnswer(index, 'Bush', used).status, 'duplicate');
});

test('Zahlen deutsch einlesen', () => {
  assert.equal(parseGermanNumber('1.234'), 1234);
  assert.equal(parseGermanNumber('1.234.567'), 1234567);
  assert.equal(parseGermanNumber('3,5'), 3.5);
  assert.equal(parseGermanNumber('-300'), -300);
  assert.equal(parseGermanNumber('500 v. Chr.'), -500);
  assert.equal(parseGermanNumber('12 345'), 12345);
  assert.equal(parseGermanNumber('abc'), null);
  assert.equal(parseGermanNumber(''), null);
});

test('Werte formatieren', () => {
  assert.equal(formatValue(4806, { unit: 'm' }), '4.806 m');
  assert.equal(formatValue(1990, { kind: 'year' }), '1990');
  assert.equal(formatValue(-44, { kind: 'year' }), '44 v. Chr.');
});
