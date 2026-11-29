// Der Spielleiter. Läuft im Browser dessen, der den Raum erstellt hat (wie bei Hatz):
// Er verwaltet die beiden Plätze, die Einstellungen und das laufende Spiel und schickt
// jedem Spieler seine eigene Sicht (verdeckte Antworten bleiben verdeckt).
//
// Nachrichten der Spieler:
//   { t: 'hello', name, v }            beitreten / nach Verbindungsabbruch wieder melden
//   { t: 'cmds', list: [{ s, c }] }    Befehle mit fortlaufender Nummer s (werden bestätigt)
//   { t: 'ping' }                      Lebenszeichen
//   { t: 'bye' }                       verlassen
// Nachrichten an die Spieler:
//   { t: 'welcome', h, you }  { t: 'state', h, ack, room, match }  { t: 'full' }  { t: 'old' }
//   { t: 'hb', h } (an alle, regelmäßig)   { t: 'closed', h }

import { GAMES, gameList, sanitizeSettings } from './games/index.js';
import { availableMaps, themesFor } from './generators.js';
import { dataSummary } from './data.js';
import { MAPS } from '../shared/maps.js';

export const PROTOCOL = 1;
const OFFLINE_MS = 9000;
const RESEND_MS = 2500;

export function createHost({ now = () => Date.now(), timers = globalThis } = {}) {
  const lines = [];
  const epoch = Math.floor(Math.random() * 2147483647) + 1; // erkennt, wenn der Gastgeber neu geladen hat
  const players = []; // { id, name, online, heard, lastSeq }
  const room = {
    gameId: 'schaetzen',
    settings: sanitizeSettings('schaetzen'),
    match: null,
    matchCount: 0,
    used: new Set(), // bereits gestellte Fragen
    wins: [0, 0],
  };
  let dirty = false;
  let closed = false;

  const sendTo = (id, msg) => {
    for (const line of lines) if (line.sendTo(id, msg)) return;
  };
  const broadcast = (msg) => {
    for (const line of lines) line.broadcast(msg);
  };

  function info() {
    return {
      games: gameList(),
      maps: [{ id: 'mix', name: 'Wechselnde Karten' }, ...availableMaps().map((id) => ({ id, name: MAPS[id].name }))],
      themes: themesFor(room.gameId),
      data: dataSummary(),
    };
  }

  function stateFor(idx) {
    const p = players[idx];
    return {
      t: 'state',
      h: epoch,
      ack: p.lastSeq,
      you: idx,
      room: {
        you: idx,
        players: players.map((q) => ({ name: q.name, connected: q.online })),
        gameId: room.gameId,
        settings: room.settings,
        wins: room.wins,
        info: info(),
      },
      match: room.match ? { gameId: room.match.gameId, ...room.match.view(idx) } : null,
    };
  }

  function sendState(idx) {
    const p = players[idx];
    if (!p || closed) return;
    p.sentAt = now();
    sendTo(p.id, stateFor(idx));
  }
  function update() {
    dirty = false;
    players.forEach((_, i) => sendState(i));
  }
  // Mehrere Änderungen in einem Zug nur einmal verschicken
  function changed() {
    if (dirty) return;
    dirty = true;
    Promise.resolve().then(() => dirty && update());
  }

  function startMatch() {
    room.match?.dispose();
    const ctx = {
      settings: { ...room.settings },
      starter: room.matchCount % 2,
      used: room.used,
      update: changed,
    };
    room.matchCount++;
    room.match = new GAMES[room.gameId].cls(ctx);
    room.match.gameId = room.gameId;
    room.match.start();
  }

  function command(idx, c) {
    if (!c || typeof c !== 'object') return;
    const match = room.match;
    switch (c.t) {
      case 'settings': {
        if (match && match.phase !== 'finished') return;
        if (match) {
          match.dispose();
          room.match = null;
        }
        if (c.game && GAMES[c.game] && c.game !== room.gameId) {
          room.gameId = c.game;
          room.settings = sanitizeSettings(room.gameId, { themes: room.settings.themes }); // Themen bleiben
        }
        room.settings = sanitizeSettings(room.gameId, { ...room.settings, ...(c.settings ?? {}) });
        break;
      }
      case 'start':
        if (players.length < 2 || (match && match.phase !== 'finished')) return;
        startMatch();
        break;
      case 'lobby':
        match?.dispose();
        room.match = null;
        break;
      case 'next':
        if (!match) return;
        match.next(idx);
        if (match.phase === 'finished' && match.winner !== null && !match.counted) {
          match.counted = true;
          room.wins[match.winner]++;
        }
        break;
      case 'action':
        match?.action(idx, c);
        break;
      case 'rename': {
        const name = String(c.name ?? '').trim().slice(0, 20);
        if (name) players[idx].name = name;
        break;
      }
      default:
        return;
    }
  }

  const host = {
    epoch,
    players,
    room,
    addLine: (line) => lines.push(line),
    /** z. B. nachdem die Daten geladen sind */
    refresh: () => changed(),

    /** Nachricht eines Spielers (id = Geräte-Kennung) */
    handle(id, msg, t = now()) {
      if (!msg || typeof msg !== 'object' || closed) return;
      let idx = players.findIndex((p) => p.id === id);
      const p = players[idx];
      if (p) {
        p.heard = t;
        if (!p.online) {
          p.online = true;
          changed();
        }
      }

      if (msg.t === 'hello') {
        if (msg.v !== PROTOCOL) return sendTo(id, { t: 'old' });
        const name = String(msg.name ?? '').trim().slice(0, 20) || 'Spieler';
        if (idx === -1) {
          if (players.length >= 2) return sendTo(id, { t: 'full' });
          players.push({ id, name, online: true, heard: t, lastSeq: 0, inst: msg.inst });
          idx = players.length - 1;
        } else {
          players[idx].name = name;
          // Seite neu geladen: Zählung der Befehle beginnt von vorn
          if (players[idx].inst !== msg.inst) {
            players[idx].inst = msg.inst;
            players[idx].lastSeq = 0;
          }
        }
        sendTo(id, { t: 'welcome', h: epoch, you: idx });
        changed();
        return;
      }
      if (idx === -1) return;

      if (msg.t === 'cmds' && Array.isArray(msg.list)) {
        let any = false;
        for (const { s, c } of msg.list) {
          if (s !== players[idx].lastSeq + 1) continue; // schon erledigt oder Lücke
          players[idx].lastSeq = s;
          any = true;
          try {
            command(idx, c);
          } catch (err) {
            console.error('Fehler bei Befehl', c, err);
          }
        }
        // Immer antworten, damit der Spieler die Bestätigung bekommt
        if (any) changed();
        else sendState(idx);
      } else if (msg.t === 'bye') {
        players[idx].online = false;
        changed();
      }
    },

    /** Regelmäßig aufrufen: Lebenszeichen, Zustand erneut senden, Abwesende markieren */
    upkeep(t = now()) {
      if (closed) return;
      broadcast({ t: 'hb', h: epoch });
      players.forEach((p, i) => {
        if (p.online && t - p.heard > OFFLINE_MS) {
          p.online = false;
          changed();
        }
        if (p.online && t - (p.sentAt ?? 0) > RESEND_MS) sendState(i);
      });
    },

    /** Raum schließen: allen Bescheid geben */
    close() {
      broadcast({ t: 'closed', h: epoch });
      room.match?.dispose();
      closed = true;
    },
  };

  const interval = timers.setInterval(() => host.upkeep(), 1000);
  interval?.unref?.();
  const originalClose = host.close;
  host.close = () => {
    timers.clearInterval(interval);
    originalClose();
  };
  return host;
}

// Leitung ohne Netz: verbindet den Gastgeber mit dem Spiel im selben Fenster.
// Nachrichten gehen als Text hin und her, genau wie über das Netz.
export function createLoopback(host, now = () => Date.now()) {
  const ends = new Map();
  host.addLine({
    sendTo(id, msg) {
      const deliver = ends.get(id);
      if (!deliver) return false;
      const text = JSON.stringify(msg);
      queueMicrotask(() => deliver(JSON.parse(text)));
      return true;
    },
    broadcast(msg) {
      const text = JSON.stringify(msg);
      for (const deliver of ends.values()) queueMicrotask(() => deliver(JSON.parse(text)));
    },
    isDirect: (id) => ends.has(id),
  });
  return {
    connect(id, deliver) {
      ends.set(id, deliver);
      return {
        send: (msg) => {
          const text = JSON.stringify(msg);
          queueMicrotask(() => host.handle(id, JSON.parse(text), now()));
        },
        close: () => ends.delete(id),
        direct: () => true,
        local: true,
      };
    },
  };
}
