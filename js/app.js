// Hauptlogik im Browser: Raum erstellen oder beitreten, Verbindung, Lobby,
// Weiterleitung an die Spielansichten.
//
// Wie bei Hatz gibt es keinen Server: Wer den Raum erstellt, ist Gastgeber, und in
// seinem Browser läuft das Spiel (js/core/host.js). Der Mitspieler verbindet sich über
// öffentliche Vermittler und – wenn möglich – direkt per WebRTC (js/net.js).
import { h, cls, tickTimers } from './views/dom.js';
import { renderMatch } from './views/games.js';
import { THEMES } from './shared/themes.js';
import { createHost, createLoopback } from './core/host.js';
import { loadData } from './core/data.js';
import { createClient } from './client.js';
import { createHostNet, createGuestNet, makeRoomCode, cleanCode, makeId, supported, DEFAULT_RELAYS } from './net.js';

function load(store, key) {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}
function save(store, key, value) {
  try {
    if (value === null) store.removeItem(key);
    else store.setItem(key, value);
  } catch {
    // Speicher gesperrt: dann eben ohne
  }
}

const params = new URLSearchParams(location.search);
const relays = params.get('relay') ? params.get('relay').split(',').filter(Boolean) : DEFAULT_RELAYS;
const useRtc = params.get('direkt') !== '0';
const now = () => performance.now();

// Kennung dieses Tabs (bleibt beim Neuladen gleich, zwei Tabs sind zwei Spieler)
const myId = load(sessionStorage, 'sdr-id') || makeId();
save(sessionStorage, 'sdr-id', myId);

const app = document.getElementById('app');
const S = {
  session: null, // { role, code, host, client, net, status, since }
  name: load(localStorage, 'sdr-name') ?? '',
  local: {}, // flüchtiger Zustand der Ansicht (Auswahl, Entwürfe), pro Runde
  localKey: null,
  prevScores: null,
  dataError: null,
};
const state = () => S.session?.client?.state ?? null;
const info = () => state()?.room?.info ?? null;

// ------------------------------------------------------------------ Raum öffnen / beitreten
function setUrl(code) {
  const next = new URLSearchParams(location.search);
  if (code) next.set('raum', code);
  else next.delete('raum');
  const query = next.toString();
  history.replaceState(null, '', location.pathname + (query ? `?${query}` : ''));
  document.title = code ? `Schlag den Raab – Raum ${code}` : 'Schlag den Raab – Spieleabend';
}

function openRoom(code) {
  const host = createHost({ now });
  const loop = createLoopback(host, now);
  let client = null;
  const link = loop.connect(myId, (msg) => client.receive(msg));
  client = createClient({ id: myId, name: S.name, link, now, onChange: render });
  const mine = { role: 'host', code, host, client, net: null, status: null, since: now() };
  loadData()
    .then(() => {
      S.dataError = null;
      host.refresh();
    })
    .catch((err) => {
      S.dataError = `Die Spieldaten konnten nicht geladen werden (${err.message}).`;
      render();
    });
  if (supported()) {
    mine.net = createHostNet({
      room: code,
      urls: relays,
      host,
      localId: myId,
      now,
      useRtc,
      onStatus: (status) => {
        mine.status = status;
      },
      onConflict: () => {
        // Jemand anderes führt unter diesem Code schon einen Raum: neuen Code nehmen
        if (S.session !== mine || host.players.length > 1) return;
        closeSession();
        openRoom(makeRoomCode());
      },
    });
  }
  S.session = mine;
  save(sessionStorage, 'sdr-room', JSON.stringify({ code, role: 'host' }));
  setUrl(code);
  render();
}

function joinRoom(code) {
  let client = null;
  const mine = { role: 'guest', code, host: null, client: null, net: null, status: null, since: now() };
  mine.net = createGuestNet({
    room: code,
    urls: relays,
    id: myId,
    now,
    useRtc,
    onMessage: (msg) => client.receive(msg),
    onStatus: (status) => {
      mine.status = status;
    },
  });
  client = createClient({ id: myId, name: S.name, link: mine.net.link, now, onChange: render });
  mine.client = client;
  S.session = mine;
  save(sessionStorage, 'sdr-room', JSON.stringify({ code, role: 'guest' }));
  setUrl(code);
  render();
}

function closeSession() {
  const s = S.session;
  if (!s) return;
  if (s.host) s.host.close();
  else s.client.leave();
  setTimeout(() => s.net?.stop(), 300);
  S.session = null;
  S.prevScores = null;
  save(sessionStorage, 'sdr-room', null);
  setUrl(null);
}

export function send(cmd) {
  S.session?.client?.send(cmd);
}
const action = (obj) => send({ t: 'action', ...obj });

// Verbindungshinweis (wie bei Hatz)
function netNote() {
  const s = S.session;
  const st = s.status;
  const age = now() - s.since;
  const status = s.client.status;
  if (s.role === 'host') {
    if (!supported() || (st && st.failed)) return ['Dieser Browser kann keine Verbindung aufbauen.', true];
    if (!st || st.up === 0) {
      if (st && st.everUp) return ['Verbindung zu den Vermittlern unterbrochen. Neuer Versuch läuft.', true];
      if (age > 8000) return ['Noch keine Verbindung zu den Vermittlern. Dein Gegner kann gerade nicht beitreten.', true];
      return ['Raum wird geöffnet …', false];
    }
    const guest = state()?.room?.players?.[1];
    if (guest && !guest.connected) return [`${guest.name} ist gerade nicht verbunden.`, true];
    return [st.direct?.length ? 'Gegner direkt verbunden.' : `Raum ist offen (${st.up} von ${st.total} Vermittlern erreichbar).`, false];
  }
  if (status === 'closed') return ['Der Gastgeber hat den Raum geschlossen.', true];
  if (status === 'full') return ['Der Raum ist schon voll (zwei Spieler).', true];
  if (status === 'old') return ['Diese Seite ist veraltet. Bitte neu laden.', true];
  if (!st || st.up === 0) {
    if (age > 8000) return ['Keine Verbindung zu den Vermittlern. Prüfe dein Internet.', true];
    return ['Verbinde …', false];
  }
  if (!st.hostSeen) {
    if (age > 7000) return ['Unter diesem Code ist gerade kein Raum offen. Es wird weiter gesucht.', true];
    return ['Suche den Raum …', false];
  }
  if (status === 'lost') return ['Verbindung zum Gastgeber verloren. Neuer Versuch läuft.', true];
  if (status === 'joining') return ['Trete bei …', false];
  return [st.direct ? 'Direkt verbunden.' : 'Über Vermittler verbunden. Eine direkte Leitung wird versucht.', false];
}

let toastTimer;
function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = h('div.toast', text);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

// ------------------------------------------------------------------ Rendern
let noteShown = '';
function render() {
  // Fokus und Eingaben über das Neuzeichnen retten
  const active = document.activeElement;
  const keep = active?.dataset?.keep ? { key: active.dataset.keep, start: active.selectionStart, end: active.selectionEnd } : null;

  const st = state();
  let view;
  if (!S.session) view = startView();
  else if (!st || ['closed', 'full', 'old'].includes(S.session.client.status)) view = waitingView();
  else if (!st.match) view = lobbyView();
  else view = matchView();
  const banners = [];
  if (S.dataError) banners.push(h('div.banner', S.dataError));
  app.replaceChildren(header(), ...banners, view);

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
  noteShown = '';
  updateNote();
  tickTimers();
}

// Nur den Verbindungshinweis auffrischen (ohne alles neu zu zeichnen)
function updateNote() {
  const els = app.querySelectorAll('.net-note');
  if (!els.length || !S.session) return;
  const [text, warn] = netNote();
  const key = `${warn}|${text}`;
  if (key === noteShown) return;
  noteShown = key;
  for (const el of els) {
    el.textContent = text;
    el.classList.toggle('warn', warn);
  }
}

function header() {
  return h(
    'div.brand',
    h('h1', 'Schlag den ', h('span', 'Raab')),
    S.session ? h('div.code', h('span.net-note'), ' · Raum ', h('b', S.session.code)) : null,
  );
}

// ------------------------------------------------------------------ Startseite
function startView() {
  const presetRoom = cleanCode(new URLSearchParams(location.search).get('raum'));
  const nameInput = h('input', { type: 'text', placeholder: 'Dein Name', value: S.name, maxLength: 20, autocomplete: 'nickname' });
  const codeInput = h('input', { type: 'text', placeholder: 'Raumcode', value: presetRoom, maxLength: 5, style: { textTransform: 'uppercase', width: '140px' } });
  const takeName = () => {
    S.name = nameInput.value.trim() || 'Spieler';
    save(localStorage, 'sdr-name', S.name);
  };
  const join = () => {
    const code = cleanCode(codeInput.value);
    if (!code) return toast('Der Raumcode hat fünf Buchstaben.');
    takeName();
    joinRoom(code);
  };
  const create = () => {
    takeName();
    openRoom(makeRoomCode());
  };
  return h(
    'div.start',
    h(
      'div.panel',
      h('h2', 'Willkommen!'),
      h('p.muted.small', 'Spiele aus „Schlag den Raab“ für zwei – jeder an seinem eigenen Gerät.'),
      h('label.field', 'Name', nameInput),
      presetRoom
        ? h('div', { style: { marginTop: '16px' } }, h('button.btn.primary.big', { style: { width: '100%' }, onclick: join }, `Raum ${presetRoom} beitreten`))
        : h('div', { style: { marginTop: '16px' } }, h('button.btn.primary.big', { style: { width: '100%' }, onclick: create }, 'Neuen Raum erstellen')),
      h('div.or', presetRoom ? 'oder' : 'oder einem Raum beitreten'),
      h(
        'div.row',
        codeInput,
        h('button.btn.grow', { onclick: join }, 'Beitreten'),
        presetRoom ? h('button.btn.ghost', { onclick: create }, 'Neuer Raum') : null,
      ),
      h('p.muted.small', { style: { marginTop: '14px' } }, 'Wer den Raum erstellt, ist Gastgeber: In seinem Browser läuft das Spiel, seine Seite muss also offen bleiben.'),
    ),
  );
}

function waitingView() {
  const status = S.session.client.status;
  const fatal = status === 'closed' || status === 'full' || status === 'old';
  return h(
    'div.start',
    h(
      'div.panel.center',
      h('h2', fatal ? 'Hoppla' : 'Einen Moment …'),
      h('p', h('span.net-note')),
      h('div.next-row', h('button.btn', { onclick: () => (closeSession(), render()) }, fatal ? 'Zur Startseite' : 'Abbrechen')),
    ),
  );
}

// ------------------------------------------------------------------ Lobby
function lobbyView() {
  const { room } = state();
  const games = info()?.games ?? [];
  const game = games.find((g) => g.id === room.gameId);
  const linkParams = new URLSearchParams({ raum: S.session.code });
  if (params.get('relay')) linkParams.set('relay', params.get('relay'));
  const link = `${location.origin}${location.pathname}?${linkParams}`;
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
  const available = info()?.themes ?? [];
  const themePicker =
    room.gameId === 'woliegtdas' || !available.length
      ? null
      : h(
          'div.themes',
          h('div.muted.small', 'Themen (gemischt, jedes Thema gleich oft)'),
          h(
            'div.pool',
            ...THEMES.filter((t) => available.includes(t.id)).map((t) => {
              const on = room.settings.themes.includes(t.id);
              return h(
                cls('button.chip.theme', on && 'sel'),
                {
                  onclick: () => {
                    const next = on ? room.settings.themes.filter((x) => x !== t.id) : [...room.settings.themes, t.id];
                    if (!next.some((x) => available.includes(x))) return toast('Mindestens ein Thema muss an sein.');
                    setSetting('themes', next);
                  },
                },
                on ? '✓ ' : '',
                t.name,
              );
            }),
            h('button.chip.ghost', { onclick: () => setSetting('themes', THEMES.map((t) => t.id)) }, 'Alle'),
          ),
          room.settings.themes.some((t) => available.includes(t)) ? null : h('div.muted.small', 'Für dieses Spiel gibt es zu den gewählten Themen nichts – es wird aus allen Themen gemischt.'),
        );
  if (room.gameId === 'woliegtdas') {
    settings.push(
      h('label.field', 'Karte', h('select', { onchange: (e) => setSetting('map', e.target.value) }, ...(info()?.maps ?? []).map((m) => h('option', { value: m.id, selected: room.settings.map === m.id }, m.name)))),
    );
  }

  const noData = !info()?.data?.faktenKategorien;
  return h(
    'div',
    noData && !S.dataError ? h('div.banner', 'Spieldaten werden geladen …') : null,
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
      themePicker,
      h(
        'div.next-row',
        h('button.btn.primary.big', { disabled: room.players.length < 2 || noData, onclick: () => send({ t: 'start' }) }, room.players.length < 2 ? 'Warte auf Mitspieler …' : `${game?.name ?? 'Spiel'} starten`),
        h('button.btn.ghost', { onclick: () => confirm(S.session.role === 'host' ? 'Raum schließen? Dein Gegner fliegt dann raus.' : 'Raum verlassen?') && (closeSession(), render()) }, S.session.role === 'host' ? 'Raum schließen' : 'Raum verlassen'),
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
  const { room, match } = state();
  const gameName = info()?.games.find((g) => g.id === match.gameId)?.name ?? '';
  const key = `${match.gameId}:${match.round}:${S.session.code}`;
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
  const { room } = state();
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
setInterval(() => {
  S.session?.client?.tick();
  tickTimers();
  if (S.session) updateNote();
}, 250);
window.addEventListener('resize', () => document.dispatchEvent(new Event('sdr:layout')));
window.addEventListener('pagehide', () => {
  // Beim Schließen des Tabs Bescheid geben (beim Neuladen kommt man auf denselben Platz zurück)
  if (S.session?.role === 'guest') S.session.client.leave();
});

// Nach dem Neuladen im selben Tab in den Raum zurück
let resumed = null;
try {
  resumed = JSON.parse(load(sessionStorage, 'sdr-room') || 'null');
} catch {
  resumed = null;
}
const urlCode = cleanCode(params.get('raum'));
if (resumed && resumed.code === urlCode && S.name) {
  if (resumed.role === 'host') openRoom(resumed.code);
  else joinRoom(resumed.code);
} else {
  render();
}
