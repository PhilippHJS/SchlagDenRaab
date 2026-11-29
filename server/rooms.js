// Räume mit genau zwei Spielern. Ein Raum hat einen 4-stelligen Code, über den der zweite
// Spieler beitritt. Spieler werden über ein Token wiedererkannt (Neuladen / Verbindungsabbruch).
import crypto from 'node:crypto';
import { GAMES, gameList, sanitizeSettings } from './games/index.js';
import { availableMaps } from './generators.js';
import { MAPS } from '../public/shared/maps.js';
import { dataSummary } from './data.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const rooms = new Map();

function newCode() {
  for (;;) {
    const code = Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
    if (!rooms.has(code)) return code;
  }
}

class Room {
  constructor() {
    this.code = newCode();
    this.players = []; // { token, name, ws, connected }
    this.gameId = 'schaetzen';
    this.settings = sanitizeSettings('schaetzen');
    this.match = null;
    this.matchCount = 0;
    this.used = new Set(); // bereits gestellte Fragen
    this.wins = [0, 0]; // gewonnene Spiele in diesem Raum
    this.lastActive = Date.now();
  }

  join(ws, { token, name }) {
    let idx = this.players.findIndex((p) => p.token && p.token === token);
    if (idx === -1) {
      if (this.players.length >= 2) return { error: 'Der Raum ist schon voll.' };
      token = crypto.randomUUID();
      this.players.push({ token, name, ws, connected: true });
      idx = this.players.length - 1;
    } else {
      const p = this.players[idx];
      if (p.ws && p.ws !== ws && p.ws.readyState === 1) p.ws.close(4000, 'Anderswo verbunden');
      p.ws = ws;
      p.connected = true;
      if (name) p.name = name;
    }
    this.lastActive = Date.now();
    return { idx, token: this.players[idx].token };
  }

  leave(ws) {
    for (const p of this.players) if (p.ws === ws) p.connected = false;
    this.broadcast();
  }

  handle(idx, msg) {
    this.lastActive = Date.now();
    switch (msg.t) {
      case 'settings': {
        if (this.match) return;
        if (msg.game && GAMES[msg.game] && msg.game !== this.gameId) {
          this.gameId = msg.game;
          this.settings = sanitizeSettings(this.gameId); // Standardwerte des neuen Spiels
        }
        this.settings = sanitizeSettings(this.gameId, { ...this.settings, ...(msg.settings ?? {}) });
        break;
      }
      case 'rename': {
        const name = String(msg.name ?? '').trim().slice(0, 20);
        if (name) this.players[idx].name = name;
        break;
      }
      case 'start': {
        if (this.players.length < 2 || (this.match && this.match.phase !== 'finished')) return;
        this.startMatch();
        break;
      }
      case 'lobby': {
        this.match?.dispose();
        this.match = null;
        break;
      }
      case 'next': {
        this.match?.next(idx);
        if (this.match?.phase === 'finished' && this.match.winner !== null && !this.match.counted) {
          this.match.counted = true;
          this.wins[this.match.winner]++;
        }
        break;
      }
      case 'action': {
        const res = this.match?.action(idx, msg);
        if (res?.error) this.send(idx, { t: 'error', msg: res.error });
        break;
      }
      default:
        return;
    }
    this.broadcast();
  }

  startMatch() {
    this.match?.dispose();
    const ctx = {
      settings: { ...this.settings },
      starter: this.matchCount % 2,
      used: this.used,
      update: () => this.broadcast(),
    };
    this.matchCount++;
    this.match = new GAMES[this.gameId].cls(ctx);
    this.match.gameId = this.gameId;
    this.match.start();
  }

  send(idx, obj) {
    const ws = this.players[idx]?.ws;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  stateFor(idx) {
    return {
      t: 'state',
      room: {
        code: this.code,
        you: idx,
        players: this.players.map((p) => ({ name: p.name, connected: p.connected })),
        gameId: this.gameId,
        settings: this.settings,
        wins: this.wins,
      },
      match: this.match ? { gameId: this.match.gameId, ...this.match.view(idx) } : null,
    };
  }

  broadcast() {
    this.players.forEach((_, i) => this.send(i, this.stateFor(i)));
  }
}

export function lobbyInfo() {
  return {
    games: gameList(),
    maps: [{ id: 'mix', name: 'Wechselnde Karten' }, ...availableMaps().map((id) => ({ id, name: MAPS[id].name }))],
    data: dataSummary(),
  };
}

export function connect(ws) {
  let room = null;
  let idx = -1;
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.t === 'join') {
      const name = String(msg.name ?? '').trim().slice(0, 20) || 'Spieler';
      const code = String(msg.room ?? '').toUpperCase();
      if (code) {
        room = rooms.get(code);
        if (!room) return ws.send(JSON.stringify({ t: 'error', msg: `Raum ${code} gibt es nicht (mehr).`, fatal: true }));
      } else {
        room = new Room();
        rooms.set(room.code, room);
      }
      const res = room.join(ws, { token: msg.token, name });
      if (res.error) {
        room = null;
        return ws.send(JSON.stringify({ t: 'error', msg: res.error, fatal: true }));
      }
      idx = res.idx;
      ws.send(JSON.stringify({ t: 'joined', room: room.code, token: res.token, you: idx, info: lobbyInfo() }));
      room.broadcast();
      return;
    }
    if (room && idx >= 0) {
      try {
        room.handle(idx, msg);
      } catch (err) {
        console.error('Fehler bei', msg, err);
      }
    }
  });
  ws.on('close', () => room?.leave(ws));
}

// Verwaiste Räume aufräumen
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = room.players.some((p) => p.connected);
    if (!anyone && now - room.lastActive > 2 * 60 * 60 * 1000) {
      room.match?.dispose();
      rooms.delete(code);
    }
  }
}, 10 * 60 * 1000).unref();
