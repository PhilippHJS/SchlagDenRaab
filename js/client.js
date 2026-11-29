// Die Seite eines Spielers: meldet sich beim Gastgeber an, schickt Befehle und
// empfängt den Spielzustand. Befehle werden durchnummeriert und so lange wiederholt,
// bis der Gastgeber sie bestätigt – über die Vermittler kann auch mal etwas verloren gehen.
import { PROTOCOL } from './core/host.js';

const HELLO_MS = 1000;
const PING_MS = 2000;
const RESEND_MS = 1500;
const LOST_MS = 7000;

export function createClient({ id, name, link, now = () => performance.now(), onChange = () => {} }) {
  const inst = Math.random().toString(36).slice(2, 10); // diese Seite (ändert sich beim Neuladen)
  const client = {
    id,
    name,
    status: 'joining', // joining | in | lost | full | old | closed
    epoch: null,
    you: null,
    state: null,
  };
  let seq = 0;
  let pending = []; // { s, c, at }
  let lastHeard = null;
  let lastEpoch = null;
  let lastHello = -Infinity;
  let lastPing = -Infinity;
  const started = now();

  const hello = () => {
    lastHello = now();
    link.send({ t: 'hello', name: client.name, v: PROTOCOL, inst });
  };
  const flush = () => {
    if (!pending.length || client.status !== 'in') return;
    const t = now();
    for (const p of pending) p.at = t;
    link.send({ t: 'cmds', list: pending.map(({ s, c }) => ({ s, c })) });
  };

  client.send = (c) => {
    seq += 1;
    pending.push({ s: seq, c, at: now() });
    flush();
  };

  client.receive = (msg) => {
    if (!msg || typeof msg !== 'object') return;
    lastHeard = now();
    if (msg.t === 'closed') {
      if (client.epoch === null || msg.h === client.epoch) {
        client.status = 'closed';
        onChange();
      }
      return;
    }
    // Der Gastgeber hat neu geladen: neu anmelden
    if (msg.h !== undefined && client.epoch !== null && msg.h !== client.epoch && client.status === 'in') {
      client.status = 'joining';
      client.epoch = null;
      client.state = null;
      pending = [];
      seq = 0;
      hello();
      onChange();
      return;
    }
    if (msg.t === 'welcome') {
      // Neuer Gastgeber (neu geladen): Befehlszählung beginnt dort bei null
      if (lastEpoch !== null && msg.h !== lastEpoch) {
        pending = [];
        seq = 0;
      }
      lastEpoch = msg.h;
      client.epoch = msg.h;
      client.you = msg.you;
      client.status = 'in';
      flush();
      onChange();
    } else if (msg.t === 'state') {
      if (client.status !== 'in' || msg.h !== client.epoch) return;
      pending = pending.filter((p) => p.s > msg.ack);
      client.state = msg;
      onChange();
    } else if (msg.t === 'full' || msg.t === 'old') {
      client.status = msg.t;
      onChange();
    } else if (msg.t === 'hb' && client.status === 'lost') {
      hello();
    }
  };

  /** Regelmäßig aufrufen (z. B. alle 250 ms) */
  client.tick = () => {
    const t = now();
    if (client.status === 'in' && lastHeard !== null && t - lastHeard > LOST_MS) {
      client.status = 'lost';
      onChange();
    }
    const knock = client.status === 'full' ? 4000 : HELLO_MS;
    if ((client.status === 'joining' || client.status === 'lost' || client.status === 'full') && t - lastHello > knock) hello();
    if (client.status === 'in' && t - lastPing > PING_MS) {
      lastPing = t;
      link.send({ t: 'ping' });
    }
    if (client.status === 'in' && pending.length && t - pending[0].at > RESEND_MS) flush();
  };

  client.leave = () => link.send({ t: 'bye' });
  client.waiting = () => pending.length > 0;
  client.since = () => now() - started;
  return client;
}
