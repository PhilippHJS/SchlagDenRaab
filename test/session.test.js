// Gastgeber + zwei Spieler über eine Leitung, die Nachrichten verliert:
// Jeder Befehl muss trotzdem genau einmal ankommen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setData } from '../js/core/data.js';
import { createHost, createLoopback } from '../js/core/host.js';
import { createClient } from '../js/client.js';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../data/pools/${name}.json`, import.meta.url), 'utf8'));
setData({ facts: read('facts'), places: read('places'), pairs: read('pairs'), lists: read('lists') });

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup({ loss = 0 } = {}) {
  let clock = 0;
  const now = () => clock;
  const noTimers = { setInterval: () => null, clearInterval: () => {} };
  const host = createHost({ now, timers: noTimers });

  // Eigenes Fenster des Gastgebers
  const loop = createLoopback(host, now);
  let a = null;
  const linkA = loop.connect('A', (m) => a.receive(m));
  a = createClient({ id: 'A', name: 'Phil', link: linkA, now });

  // Gast über eine verlustbehaftete Leitung
  let rng = 12345;
  const drop = () => {
    rng = (rng * 1103515245 + 12345) % 2147483648;
    return rng / 2147483648 < loss;
  };
  let b = null;
  host.addLine({
    sendTo(id, msg) {
      if (id !== 'B') return false;
      if (!drop()) {
        const text = JSON.stringify(msg);
        queueMicrotask(() => b.receive(JSON.parse(text)));
      }
      return true;
    },
    broadcast(msg) {
      if (!drop()) {
        const text = JSON.stringify(msg);
        queueMicrotask(() => b.receive(JSON.parse(text)));
      }
    },
  });
  const linkB = {
    send(msg) {
      if (drop()) return;
      const text = JSON.stringify(msg);
      queueMicrotask(() => host.handle('B', JSON.parse(text), clock));
    },
  };
  b = createClient({ id: 'B', name: 'Stefan', link: linkB, now });

  async function run(ms) {
    for (let t = 0; t < ms; t += 250) {
      clock += 250;
      a.tick();
      b.tick();
      if (clock % 1000 === 0) host.upkeep(clock);
      await flush();
    }
  }
  return { host, a, b, run };
}

test('Beitreten und Lobby', async () => {
  const { a, b, run } = setup();
  await run(3000);
  assert.equal(a.status, 'in');
  assert.equal(b.status, 'in');
  assert.equal(a.state.room.players.length, 2);
  assert.equal(b.state.you, 1);
  assert.equal(b.state.room.players[0].name, 'Phil');
});

test('Befehle kommen bei 40 % Verlust genau einmal an', async () => {
  const { host, a, b, run } = setup({ loss: 0.4 });
  await run(15000);
  assert.equal(b.status, 'in');
  b.send({ t: 'settings', game: 'schaetzen', settings: { target: 2 } });
  await run(8000);
  assert.equal(host.room.settings.target, 2);
  a.send({ t: 'start' });
  await run(8000);
  assert.ok(host.room.match, 'Spiel läuft');
  const q = host.room.match.question;
  // Der Gast sieht die Lösung nicht
  assert.equal(b.state.match.question.value, undefined);
  b.send({ t: 'action', type: 'answer', value: q.value });
  a.send({ t: 'action', type: 'answer', value: q.value * 2 + 10 });
  await run(10000);
  assert.equal(host.room.match.phase, 'reveal');
  assert.deepEqual(host.room.match.scores, [0, 1]);
  assert.equal(b.state.match.question.value, q.value, 'nach der Auflösung sichtbar');
  // „Weiter“ zweimal geschickt (Wiederholung) zählt nur einmal
  b.send({ t: 'next' });
  a.send({ t: 'next' });
  await run(10000);
  assert.equal(host.room.match.round, 1);
  assert.equal(host.room.match.phase, 'play');
  assert.equal(b.waiting(), false, 'alles bestätigt');
});

test('Gast lädt neu und landet wieder auf seinem Platz', async () => {
  const { host, b, run } = setup();
  await run(3000);
  b.send({ t: 'rename', name: 'Stefan R.' });
  await run(2000);
  // „Neu laden“: neuer Client mit derselben Kennung, Zählung beginnt bei 1
  const lines = [];
  const b2 = createClient({
    id: 'B',
    name: 'Stefan',
    link: { send: (m) => lines.push(m) },
    now: () => 0,
  });
  b2.tick();
  host.handle('B', lines.pop(), 0);
  assert.equal(host.players.length, 2, 'kein dritter Platz');
  b2.receive({ t: 'welcome', h: host.epoch, you: 1 });
  b2.send({ t: 'rename', name: 'Neu' });
  host.handle('B', lines.pop(), 0);
  assert.equal(host.players[1].name, 'Neu');
});

test('Dritter Spieler wird abgewiesen', async () => {
  const { host, run } = setup();
  await run(3000);
  const got = [];
  host.addLine({ sendTo: (id, m) => (id === 'C' ? (got.push(m), true) : false), broadcast() {} });
  host.handle('C', { t: 'hello', name: 'X', v: 1, inst: 'x' }, 0);
  assert.equal(got[0].t, 'full');
});
