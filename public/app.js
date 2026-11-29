// Hauptlogik im Browser: Verbindung, Start, Raum/Lobby, Weiterleitung an die Spielansichten.
import { h, cls, tickTimers } from './views/dom.js';
import { renderMatch } from './views/games.js';

const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ohne Speicher geht es auch */
    }
  },
};

// Spieler-Token pro Tab (sessionStorage), damit zwei Tabs im selben Browser zwei Spieler sein können
const session = {
  get(k) {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      sessionStorage.setItem(k, v);
    } catch {
      /* egal */
    }
  },
};

const app = document.getElementById('app');
const S = {
  ws: null,
  room: null, // Raumcode
  info: null, // Spiele, Karten, Datenumfang
  state: null, // letzter Zustand vom Server
  name: store.get('sdr:name') ?? '',
  online: false,
  local: {}, // flüchtiger Zustand der Ansicht (Auswahl, Entwürfe), pro Runde
  localKey: null,
  prevScores: null,
};

// ------------------------------------------------------------------ Verbindung
function connect(code) {
  S.room = code || null;
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  const ws = new WebSocket(url);
  S.ws = ws;
  ws.onopen = () => {
    S.online = true;
    ws.send(JSON.stringify({ t: 'join', room: S.room, name: S.name, token: S.room ? session.get('sdr:token:' + S.room) : null }));
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.t === 'joined') {
      S.room = msg.room;
      S.info = msg.info;
      session.set('sdr:token:' + msg.room, msg.token);
      history.replaceState(null, '', `?r=${msg.room}`);
    } else if (msg.t === 'state') {
      S.state = msg;
      render();
    } else if (msg.t === 'error') {
      toast(msg.msg);
      if (msg.fatal) {
        S.room = null;
        S.state = null;
        history.replaceState(null, '', location.pathname);
        ws.close();
        render();
      }
    }
  };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.online = false;
    if (S.room && S.state) {
      render();
      setTimeout(() => S.ws === ws && connect(S.room), 1500);
    }
  };
}

export function send(obj) {
  if (S.ws?.readyState === 1) S.ws.send(JSON.stringify(obj));
}
const action = (obj) => send({ t: 'action', ...obj });

let toastTimer;
function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = h('div.toast', text);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

// ------------------------------------------------------------------ Rendern
function render() {
  // Fokus und Eingaben über das Neuzeichnen retten
  const active = document.activeElement;
  const keep = active?.dataset?.keep ? { key: active.dataset.keep, start: active.selectionStart, end: active.selectionEnd } : null;

  const view = !S.state ? startView() : !S.state.match ? lobbyView() : matchView();
  app.replaceChildren(header(), ...(S.online || !S.state ? [] : [h('div.banner', 'Verbindung unterbrochen – verbinde neu …')]), view);

  if (keep) {
    const el = app.querySelector(`[data-keep="${keep.key}"]`);
    if (el && !el.disabled) {
      el.focus();
      try {
        el.setSelectionRange(keep.start, keep.end);
      } catch {
        /* nicht jedes Feld kann das */
      }
    }
  }
  tickTimers();
}

function header() {
  return h(
    'div.brand',
    h('h1', 'Schlag den ', h('span', 'Raab')),
    S.state ? h('div.code', 'Raum ', h('b', S.state.room.code)) : null,
  );
}

// ------------------------------------------------------------------ Startseite
function startView() {
  const params = new URLSearchParams(location.search);
  const presetRoom = (params.get('r') ?? '').toUpperCase();
  const nameInput = h('input', { type: 'text', placeholder: 'Dein Name', value: S.name, maxLength: 20, autocomplete: 'nickname' });
  const codeInput = h('input', { type: 'text', placeholder: 'Raumcode', value: presetRoom, maxLength: 4, style: { textTransform: 'uppercase', width: '130px' } });
  const go = (code) => {
    S.name = nameInput.value.trim() || 'Spieler';
    store.set('sdr:name', S.name);
    connect(code);
  };
  return h(
    'div.start',
    h(
      'div.panel',
      h('h2', 'Willkommen!'),
      h('p.muted.small', 'Spiele aus „Schlag den Raab“ für zwei – jeder an seinem eigenen Gerät.'),
      h('label.field', 'Name', nameInput),
      presetRoom
        ? h('div', { style: { marginTop: '16px' } }, h('button.btn.primary.big', { style: { width: '100%' }, onclick: () => go(codeInput.value.trim().toUpperCase()) }, `Raum ${presetRoom} beitreten`))
        : h('div', { style: { marginTop: '16px' } }, h('button.btn.primary.big', { style: { width: '100%' }, onclick: () => go(null) }, 'Neuen Raum erstellen')),
      h('div.or', presetRoom ? 'oder' : 'oder einem Raum beitreten'),
      h(
        'div.row',
        codeInput,
        h('button.btn.grow', { onclick: () => codeInput.value.trim() && go(codeInput.value.trim().toUpperCase()) }, 'Beitreten'),
        presetRoom ? h('button.btn.ghost', { onclick: () => go(null) }, 'Neuer Raum') : null,
      ),
    ),
  );
}

// ------------------------------------------------------------------ Lobby
function lobbyView() {
  const { room } = S.state;
  const games = S.info?.games ?? [];
  const game = games.find((g) => g.id === room.gameId);
  const link = `${location.origin}/?r=${room.code}`;
  const setSetting = (key, value) => send({ t: 'settings', settings: { [key]: value } });

  const playerCard = (i) => {
    const p = room.players[i];
    if (!p) return h('div.player-card.empty', 'Wartet auf zweiten Spieler …');
    return h(`div.player-card.p${i}`, h(cls('span.dot', !p.connected && 'off')), h('b', p.name), i === room.you ? h('span.muted.small', '(du)') : null, h('span.grow'), h('span.muted.small', `${room.wins[i]} Siege`));
  };

  const settings = [
    h(
      'label.field',
      'Gewonnen hat, wer zuerst … Punkte hat',
      h('select', { onchange: (e) => setSetting('target', Number(e.target.value)) }, ...[1, 2, 3, 4, 5, 6, 7, 8, 10].map((n) => h('option', { value: n, selected: room.settings.target === n }, String(n)))),
    ),
    h(
      'label.field',
      room.gameId === 'werweissmehr' || room.gameId === 'sortieren' || room.gameId === 'zuordnen' ? 'Zeitlimit pro Zug' : 'Zeitlimit pro Frage',
      h('select', { onchange: (e) => setSetting('timeLimit', Number(e.target.value)) }, ...[0, 10, 15, 20, 30, 45, 60, 90].map((n) => h('option', { value: n, selected: room.settings.timeLimit === n }, n ? `${n} Sekunden` : 'kein Limit'))),
    ),
  ];
  if (room.gameId === 'woliegtdas') {
    settings.push(
      h('label.field', 'Karte', h('select', { onchange: (e) => setSetting('map', e.target.value) }, ...(S.info?.maps ?? []).map((m) => h('option', { value: m.id, selected: room.settings.map === m.id }, m.name)))),
    );
  }

  const noData = S.info && !S.info.data.faktenKategorien;
  return h(
    'div',
    noData ? h('div.banner', 'Hinweis: Es sind noch keine Spieldaten vorhanden. Bitte zuerst den Wikidata-Abruf laufen lassen (siehe README).') : null,
    h(
      'div.panel',
      h('h2', 'Spieler'),
      h('div.players', playerCard(0), playerCard(1)),
      room.players.length < 2
        ? h('div.share', h('input', { type: 'text', readOnly: true, value: link, onclick: (e) => e.target.select() }), h('button.btn', { onclick: () => copy(link) }, 'Link kopieren'))
        : null,
    ),
    h(
      'div.panel',
      h('h2', 'Spiel auswählen'),
      h('div.games', ...games.map((g) => h(cls('button.game-card', g.id === room.gameId && 'active'), { onclick: () => send({ t: 'settings', game: g.id }) }, h('b', g.name), h('span', g.short)))),
      h('div.settings', ...settings),
      h(
        'div.next-row',
        h('button.btn.primary.big', { disabled: room.players.length < 2, onclick: () => send({ t: 'start' }) }, room.players.length < 2 ? 'Warte auf Mitspieler …' : `${game?.name ?? 'Spiel'} starten`),
      ),
    ),
  );
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Link kopiert – schick ihn deinem Gegner!');
  } catch {
    toast(text);
  }
}

// ------------------------------------------------------------------ Spiel
function matchView() {
  const { room, match } = S.state;
  const gameName = S.info?.games.find((g) => g.id === match.gameId)?.name ?? '';
  const key = `${match.gameId}:${match.round}:${S.state.room.code}`;
  if (S.localKey !== key) {
    S.localKey = key;
    S.local = {};
  }

  const flash = [false, false];
  if (S.prevScores && match.scores) match.scores.forEach((s, i) => (flash[i] = s > S.prevScores[i]));
  S.prevScores = [...match.scores];

  const turnIdx = match.phase === 'play' && match.turn !== undefined ? match.turn : null;
  const scorebar = h(
    'div.scorebar',
    ...[0, 1].flatMap((i) => {
      const p = room.players[i] ?? { name: '?' };
      const el = h(
        cls(`div.score.p${i}`, turnIdx === i && 'turn', flash[i] && 'flash'),
        h('div.pts', String(match.scores[i])),
        h('div.name', p.name, h('small', i === room.you ? 'du' : p.connected ? 'Gegner' : 'Gegner (getrennt)')),
      );
      return i === 0 ? [el, h('div.scoremid', h('div.game', gameName), h('div.tgt', `bis ${match.target}`))] : [el];
    }),
  );

  if (match.phase === 'finished') return h('div', scorebar, finalView(match));

  const ctx = {
    you: room.you,
    players: room.players,
    action,
    next: () => send({ t: 'next' }),
    local: S.local,
    rerender: render,
    name: (i) => room.players[i]?.name ?? '?',
  };
  return h(
    'div',
    scorebar,
    renderMatch(match, ctx),
    h(
      'div.footer-actions',
      h('button.btn.ghost.small', { onclick: () => confirm('Spiel abbrechen und zurück zur Auswahl?') && send({ t: 'lobby' }) }, '✕ Abbrechen'),
    ),
  );
}

function finalView(match) {
  const { room } = S.state;
  if (match.error) {
    return h('div.panel.final', h('h2', 'Hoppla'), h('p', match.error), h('div.next-row', h('button.btn.primary', { onclick: () => send({ t: 'lobby' }) }, 'Zurück zur Auswahl')));
  }
  const won = match.winner === room.you;
  return h(
    'div.panel.final',
    h('div.trophy', won ? '🏆' : '🥈'),
    h('h2', won ? 'Du hast gewonnen!' : `${room.players[match.winner]?.name ?? 'Gegner'} hat gewonnen`),
    h('div.res', `${match.scores[0]} : ${match.scores[1]}`),
    h('p.muted', `Spiele gewonnen in diesem Raum: ${room.players[0]?.name} ${room.wins[0]} – ${room.wins[1]} ${room.players[1]?.name}`),
    h('div.next-row', h('button.btn.primary.big', { onclick: () => send({ t: 'start' }) }, 'Revanche'), h('button.btn.big', { onclick: () => send({ t: 'lobby' }) }, 'Anderes Spiel')),
  );
}

// ------------------------------------------------------------------ Start
setInterval(tickTimers, 250);
window.addEventListener('resize', () => document.dispatchEvent(new Event('sdr:layout')));
const initial = new URLSearchParams(location.search).get('r');
if (initial && session.get('sdr:token:' + initial.toUpperCase()) && S.name) connect(initial.toUpperCase());
else render();
