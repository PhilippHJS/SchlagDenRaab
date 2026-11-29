// Ansichten der sechs Spiele. Jede Funktion bekommt den Spielzustand vom Server (match)
// und einen Kontext (ctx) mit action(), next(), local (Auswahl/Entwürfe) und rerender().
import { h, cls, timerBar } from './dom.js';
import { formatNumber, parseGermanNumber } from '../shared/format.js';
import { MAPS, KIND_LABEL } from '../shared/maps.js';
import { mapElement, showMap, resetView } from './map.js';

const pname = (ctx, i) => h(`b.p${i}`, i === ctx.you ? 'Du' : ctx.name(i));

export function renderMatch(match, ctx) {
  const fn = VIEWS[match.gameId];
  return fn ? fn(match, ctx) : h('div.panel', 'Unbekanntes Spiel');
}

// ------------------------------------------------------------------ gemeinsame Teile
function questionPanel({ cat, subject, hint, text, statement }) {
  return h(
    'div.panel.question',
    cat ? h('div.cat', cat) : null,
    subject ? h('div.subject', subject) : null,
    hint ? h('div.hint', hint) : null,
    text ? h('div.text', text) : null,
    statement ? h('div.statement', statement) : null,
  );
}

function verdict(match, ctx) {
  const lp = match.lastPoint;
  let text;
  if (lp === 'beide') text = 'Beide bekommen einen Punkt!';
  else if (lp === 0 || lp === 1) text = lp === ctx.you ? 'Punkt für dich!' : `Punkt für ${ctx.name(lp)}!`;
  else text = 'Kein Punkt in dieser Runde.';
  return h('div.verdict', text);
}

function nextButton(match, ctx) {
  const mine = match.ready[ctx.you];
  const other = match.ready[1 - ctx.you];
  const label = match.winner !== null ? 'Zum Ergebnis' : 'Weiter';
  return h(
    'div.next-row',
    mine
      ? h('div.status.waiting', `Warte auf ${ctx.name(1 - ctx.you)}`)
      : h('button.btn.primary.big', { onclick: ctx.next }, other ? `${label} (${ctx.name(1 - ctx.you)} ist bereit)` : label),
  );
}

function waitingStatus(match, ctx) {
  const me = match.answered[ctx.you];
  const other = match.answered[1 - ctx.you];
  if (me && !other) return h('div.status.waiting', `Warte auf ${ctx.name(1 - ctx.you)}`);
  if (!me && other) return h('div.status', pname(ctx, 1 - ctx.you), ' hat schon geantwortet.');
  return h('div.status', ' ');
}

function turnStatus(match, ctx, verb = 'ist dran') {
  return h('div.status', match.turn === ctx.you ? h('b.p' + ctx.you, 'Du bist dran!') : [pname(ctx, match.turn), ` ${verb}`, h('span.waiting')]);
}

const timer = (match) => (match.remainingMs != null && match.phase === 'play' ? timerBar(match.remainingMs, (match.timerTotalMs ?? match.remainingMs) / 1000) : null);

// ------------------------------------------------------------------ Schätzen
function schaetzen(match, ctx) {
  const q = match.question;
  const unitText = q.kind === 'year' ? 'Jahr' : q.unit;
  const parts = [questionPanel({ cat: q.category, subject: q.subject, hint: q.hint, text: q.text + (unitText && q.kind !== 'year' ? ` (in ${unitText})` : '') })];

  if (match.phase === 'play') {
    if (match.myAnswer === null) {
      const preview = h('div.preview');
      const updatePreview = () => {
        const n = parseGermanNumber(ctx.local.draft);
        preview.textContent = ctx.local.draft ? (n === null ? 'Bitte eine Zahl eingeben' : q.kind === 'year' ? (n < 0 ? `${-n} v. Chr.` : `Jahr ${n}`) : `= ${formatNumber(n, 3)} ${q.unit ?? ''}`) : '';
      };
      const submit = () => {
        const n = parseGermanNumber(ctx.local.draft);
        if (n !== null) ctx.action({ type: 'answer', value: n });
      };
      const input = h('input', {
        type: 'text',
        inputMode: q.kind === 'year' ? 'numeric' : 'decimal',
        placeholder: q.kind === 'year' ? 'Jahr' : 'Deine Schätzung',
        value: ctx.local.draft ?? '',
        dataset: { keep: 'guess' },
        autocomplete: 'off',
        oninput: (e) => {
          ctx.local.draft = e.target.value;
          updatePreview();
        },
        onkeydown: (e) => e.key === 'Enter' && submit(),
      });
      updatePreview();
      parts.push(h('div.answer-row', input, h('button.btn.primary.big', { onclick: submit }, 'Abgeben')), preview);
      if (!ctx.local.focused) {
        ctx.local.focused = true;
        setTimeout(() => input.focus(), 50);
      }
    } else {
      parts.push(h('div.status', 'Deine Schätzung: ', h('b', fmtAnswer(q, match.myAnswer))));
    }
    parts.push(waitingStatus(match, ctx), timer(match));
  } else {
    parts.push(
      h(
        'div.panel.reveal',
        h('div.solution', q.answerText, q.stand ? h('small', `Stand ${q.stand}`) : null),
        h(
          'div.guesses',
          ...[0, 1].map((i) =>
            h(
              cls(`div.guess.p${i}`, match.result.points[i] && 'win'),
              h('div.muted.small', i === ctx.you ? 'Du' : ctx.name(i)),
              h('div.val', match.answers[i] === null ? '–' : fmtAnswer(q, match.answers[i])),
              h('div.diff', match.result.diffs[i] === null ? 'keine Antwort' : `daneben: ${fmtDiff(q, match.result.diffs[i])}`),
            ),
          ),
        ),
        verdict(match, ctx),
        nextButton(match, ctx),
      ),
    );
  }
  return h('div', parts);
}
function fmtAnswer(q, v) {
  if (q.kind === 'year') return v < 0 ? `${-v} v. Chr.` : String(v);
  return `${formatNumber(v, 3)}${q.unit ? ' ' + q.unit : ''}`;
}
function fmtDiff(q, d) {
  if (q.kind === 'year') return d === 1 ? '1 Jahr' : `${formatNumber(d)} Jahre`;
  return `${formatNumber(d, 3)}${q.unit ? ' ' + q.unit : ''}`;
}

// ------------------------------------------------------------------ Stimmt's?
function stimmts(match, ctx) {
  const q = match.question;
  const parts = [questionPanel({ cat: q.category, statement: q.text })];
  if (match.phase === 'play') {
    const mine = match.myAnswer;
    parts.push(
      h(
        'div.yesno',
        h(cls('button.btn.yes', mine === true && 'chosen'), { disabled: mine !== null, onclick: () => ctx.action({ type: 'answer', value: true }) }, '✔ Stimmt'),
        h(cls('button.btn.no', mine === false && 'chosen'), { disabled: mine !== null, onclick: () => ctx.action({ type: 'answer', value: false }) }, '✘ Stimmt nicht'),
      ),
      waitingStatus(match, ctx),
      timer(match),
    );
  } else {
    parts.push(
      h(
        'div.panel.reveal',
        h(`div.truth.${q.truth}`, q.truth ? 'Das stimmt!' : 'Das stimmt nicht!'),
        q.explanation ? h('div.center.muted', { style: { marginTop: '6px' } }, q.explanation) : null,
        h(
          'div.guesses',
          ...[0, 1].map((i) =>
            h(
              cls(`div.guess.p${i}`, match.result.correct[i] && 'win'),
              h('div.muted.small', i === ctx.you ? 'Du' : ctx.name(i)),
              h('div.val', match.answers[i] === null ? '–' : match.answers[i] ? 'Stimmt' : 'Stimmt nicht'),
              h('div.diff', match.result.correct[i] ? 'richtig ✔' : 'falsch ✘'),
            ),
          ),
        ),
        verdict(match, ctx),
        nextButton(match, ctx),
      ),
    );
  }
  return h('div', parts);
}

// ------------------------------------------------------------------ Wo liegt das?
function woliegtdas(match, ctx) {
  const q = match.question;
  const def = MAPS[q.mapId];
  if (ctx.local.round !== match.round) {
    ctx.local.round = match.round;
    resetView();
  }
  const box = h('div.map-box', h('div.map-title', `Karte: ${def?.name ?? ''}`), mapElement());
  const parts = [questionPanel({ cat: `Wo liegt das? · ${KIND_LABEL[q.kind] ?? ''}`, subject: q.label, hint: q.hint })];
  parts.push(box);

  const markers = [];
  const lines = [];
  let onClick = null;
  if (match.phase === 'play') {
    const answered = match.myAnswer !== null;
    const pin = answered ? match.myAnswer : ctx.local.pin;
    if (pin) markers.push({ lat: pin.lat, lon: pin.lon, cls: `p${ctx.you}` });
    if (!answered) {
      onClick = (ll) => {
        ctx.local.pin = { lat: ll.lat, lon: ll.lng };
        ctx.rerender();
      };
      parts.push(
        h(
          'div.next-row',
          h('button.btn.primary.big', { disabled: !ctx.local.pin, onclick: () => ctx.action({ type: 'answer', value: ctx.local.pin }) }, ctx.local.pin ? 'Hier liegt’s!' : 'Tippe auf die Karte'),
        ),
      );
    }
    parts.push(waitingStatus(match, ctx), timer(match));
  } else {
    markers.push({ lat: q.lat, lon: q.lon, type: 'target', label: q.label });
    [0, 1].forEach((i) => {
      const a = match.answers[i];
      if (!a) return;
      markers.push({ lat: a.lat, lon: a.lon, cls: `p${i}` });
      lines.push({ points: [[a.lat, a.lon], [q.lat, q.lon]], color: i === 0 ? '#2f8cff' : '#ff4157' });
    });
    parts.push(
      h(
        'div.panel.reveal',
        h(
          'div.guesses',
          ...[0, 1].map((i) =>
            h(
              cls(`div.guess.p${i}`, match.result.points[i] && 'win'),
              h('div.muted.small', i === ctx.you ? 'Du' : ctx.name(i)),
              h('div.val', match.result.diffs[i] === null ? 'keine Antwort' : `${formatNumber(match.result.diffs[i], match.result.diffs[i] < 10 ? 1 : 0)} km`),
              h('div.diff', 'entfernt'),
            ),
          ),
        ),
        verdict(match, ctx),
        nextButton(match, ctx),
      ),
    );
  }
  requestAnimationFrame(() => showMap(q.mapId, { markers, lines, onClick, fitMarkers: match.phase !== 'play' }));
  return h('div', parts);
}

// ------------------------------------------------------------------ Sortieren
function sortieren(match, ctx) {
  if (!match.list) return h('div.panel', 'Keine Daten');
  const myTurn = match.phase === 'play' && match.turn === ctx.you;
  const sel = ctx.local.sel && match.pool.some((p) => p.id === ctx.local.sel) ? ctx.local.sel : null;
  const asc = match.direction === 'asc';

  const [lowEnd, highEnd] = match.kind === 'year' ? ['frühestes Jahr', 'spätestes Jahr'] : ['kleinster Wert', 'größter Wert'];
  const listEls = [h('div.sort-end', `▲ ${asc ? lowEnd : highEnd}`)];
  const slot = (pos) => {
    const wrong = match.wrong && match.phase !== 'play' && match.wrong.position === pos;
    if (wrong) return h('div.slot.wrong', `✘ hier einsortiert: ${match.pool.find((p) => p.id === match.wrong.id)?.label ?? ''}`);
    if (!myTurn || !sel) return null;
    return h('button.slot', { onclick: () => ctx.action({ type: 'place', id: sel, position: pos }) }, '➜ hier einsortieren');
  };
  match.list.forEach((it, pos) => {
    listEls.push(slot(pos));
    listEls.push(
      h(cls('div.sort-item', it.by === 0 && 'by0', it.by === 1 && 'by1'), h('div', it.label, it.hint ? h('span.h', it.hint) : null), h('div.v', it.valueText ?? '')),
    );
  });
  listEls.push(slot(match.list.length));
  listEls.push(h('div.sort-end', `▼ ${asc ? highEnd : lowEnd}`));

  const pool = h(
    'div.pool',
    ...match.pool.map((it) =>
      h(
        cls('button.chip', sel === it.id && 'sel'),
        {
          disabled: !myTurn,
          onclick: () => {
            ctx.local.sel = sel === it.id ? null : it.id;
            ctx.rerender();
          },
        },
        it.label,
        it.hint ? h('small', ` · ${it.hint}`) : null,
      ),
    ),
  );

  const parts = [h('div.panel.question', h('div.cat', match.category), h('div.text', { style: { fontWeight: 800 } }, match.prompt))];
  if (match.phase === 'play') {
    parts.push(turnStatus(match, ctx), timer(match));
    if (myTurn) parts.push(h('div.status.small', sel ? 'Jetzt die Stelle in der Liste antippen.' : 'Wähle einen Begriff aus „Noch einzusortieren“.'));
  }
  parts.push(
    h(
      'div.sort-wrap',
      h('div.panel', h('div.sort-list', listEls)),
      h(
        'div.panel.pool-panel',
        match.phase === 'play'
          ? [h('h2', `Noch einzusortieren (${match.pool.length})`), pool, myTurn ? h('div.next-row', h('button.btn.ghost.small', { onclick: () => confirm('Wirklich aufgeben? Dann bekommt dein Gegner den Punkt.') && ctx.action({ type: 'giveup' }) }, 'Aufgeben')) : null]
          : [
              h('h2', 'Richtige Reihenfolge'),
              h(
                'div.solution-list',
                ...match.solution.map((s) => h(cls('div', match.wrong?.id === s.id && 'wrong'), h('span', s.label), h('b', s.valueText))),
              ),
            ],
      ),
    ),
  );
  if (match.phase !== 'play') parts.push(h('div.panel.reveal', revealReason(match, ctx), verdict(match, ctx), nextButton(match, ctx)));
  return h('div', parts);
}

function revealReason(match, ctx) {
  if (match.loser === null) return h('div.center.muted', match.reason ?? '');
  return h('div.center', pname(ctx, match.loser), ` – ${match.reason}`);
}

// ------------------------------------------------------------------ Zuordnen
function zuordnen(match, ctx) {
  if (!match.left) return h('div.panel', 'Keine Daten');
  const myTurn = match.phase === 'play' && match.turn === ctx.you;
  const reveal = match.phase !== 'play';
  const byLeft = Object.fromEntries(match.matches.map((m) => [m.left, m]));
  const byRight = Object.fromEntries(match.matches.map((m) => [m.right, m]));
  const L = ctx.local;
  if (L.l && byLeft[L.l]) L.l = null;
  if (L.r && byRight[L.r]) L.r = null;

  const tryMatch = () => {
    if (L.l && L.r) {
      ctx.action({ type: 'match', left: L.l, right: L.r });
      L.l = null;
      L.r = null;
    }
    ctx.rerender();
  };
  const item = (side, it) => {
    const m = side === 'l' ? byLeft[it.id] : byRight[it.id];
    const wrong = reveal && match.wrong && (side === 'l' ? match.wrong.left === it.id : match.wrong.right === it.id);
    const isDistractor = reveal && side === 'r' && match.distractor === it.id;
    return h(
      cls('button.mitem', m && `by${m.by}`, L[side] === it.id && 'sel', wrong && 'wrong', isDistractor && 'distractor'),
      {
        dataset: { side, id: it.id },
        disabled: !myTurn || Boolean(m),
        onclick: () => {
          L[side] = L[side] === it.id ? null : it.id;
          tryMatch();
        },
      },
      it.label,
      it.hint ? h('small', it.hint) : null,
    );
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('match-lines');
  const wrap = h(
    'div.match-wrap',
    svg,
    h('div.match-col', h('h3', match.leftTitle), ...match.left.map((it) => item('l', it))),
    h('div.match-col', h('h3', match.rightTitle), ...match.right.map((it) => item('r', it))),
  );

  const lines = match.matches.map((m) => ({ l: m.left, r: m.right, color: m.by === 0 ? '#2f8cff' : '#ff4157', dash: '' }));
  if (reveal) {
    if (match.wrong) lines.push({ l: match.wrong.left, r: match.wrong.right, color: '#ff4d4d', dash: '5 4' });
    for (const [l, r] of Object.entries(match.solution)) if (!byLeft[l]) lines.push({ l, r, color: '#ffc247', dash: '2 4' });
  }
  const draw = () => drawLines(wrap, svg, lines);
  requestAnimationFrame(draw);
  currentLineDraw = draw;

  const parts = [h('div.panel.question', h('div.cat', match.category), h('div.text', { style: { fontWeight: 800 } }, match.prompt))];
  if (match.phase === 'play') {
    parts.push(turnStatus(match, ctx), timer(match));
    if (myTurn) parts.push(h('div.status.small', 'Tippe links und rechts je einen Begriff an, um sie zu verbinden.'));
  }
  parts.push(h('div.panel', wrap));
  if (match.phase === 'play' && myTurn)
    parts.push(h('div.next-row', h('button.btn.ghost.small', { onclick: () => confirm('Wirklich aufgeben? Dann bekommt dein Gegner den Punkt.') && ctx.action({ type: 'giveup' }) }, 'Aufgeben')));
  if (reveal) parts.push(h('div.panel.reveal', revealReason(match, ctx), h('div.center.muted.small', 'Gelb gestrichelt: die übrigen richtigen Paare · durchgestrichen: der Begriff ohne Partner'), verdict(match, ctx), nextButton(match, ctx)));
  return h('div', parts);
}

let currentLineDraw = null;
document.addEventListener('sdr:layout', () => currentLineDraw?.());

function drawLines(wrap, svg, lines) {
  if (!wrap.isConnected) return;
  const box = wrap.getBoundingClientRect();
  svg.setAttribute('width', box.width);
  svg.setAttribute('height', box.height);
  svg.replaceChildren();
  for (const ln of lines) {
    const a = wrap.querySelector(`[data-side="l"][data-id="${CSS.escape(ln.l)}"]`);
    const b = wrap.querySelector(`[data-side="r"][data-id="${CSS.escape(ln.r)}"]`);
    if (!a || !b) continue;
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', ra.right - box.left);
    line.setAttribute('y1', ra.top + ra.height / 2 - box.top);
    line.setAttribute('x2', rb.left - box.left);
    line.setAttribute('y2', rb.top + rb.height / 2 - box.top);
    line.setAttribute('stroke', ln.color);
    line.setAttribute('stroke-width', '3');
    line.setAttribute('stroke-linecap', 'round');
    if (ln.dash) line.setAttribute('stroke-dasharray', ln.dash);
    svg.append(line);
  }
}

// ------------------------------------------------------------------ Wer weiß mehr?
function werweissmehr(match, ctx) {
  if (!match.title) return h('div.panel', 'Keine Daten');
  const myTurn = match.phase === 'play' && match.turn === ctx.you && !match.pending;
  const parts = [
    h(
      'div.panel.question',
      h('div.cat', 'Wer weiß mehr?'),
      h('div.subject', match.title),
      h('div.text', match.prompt),
      h('div.counter', `${match.entries.length} von ${match.total} genannt`),
    ),
  ];

  if (match.phase === 'play') {
    if (match.pending) {
      const p = match.pending;
      if (p.by === ctx.you) {
        parts.push(h('div.panel.review', h('div.muted', 'Deine Antwort'), h('div.typed', `„${p.typed}“`), h('div', `wurde nicht akzeptiert (${p.reason}${p.dupLabel ? `: ${p.dupLabel}` : ''}).`), h('div.status.waiting', `${ctx.name(1 - ctx.you)} entscheidet, ob sie trotzdem zählt`), timer(match)));
      } else {
        parts.push(
          h(
            'div.panel.review',
            h('div', pname(ctx, p.by), ' hat geantwortet:'),
            h('div.typed', `„${p.typed}“`),
            h('div.muted', `Der Computer sagt: ${p.reason}${p.dupLabel ? ` (${p.dupLabel})` : ''}.`),
            h('div', { style: { marginTop: '10px', fontWeight: 700 } }, 'Soll die Antwort trotzdem zählen?'),
            h('div.yesno', h('button.btn.yes', { onclick: () => ctx.action({ type: 'review', accept: true }) }, 'Ja, zählt'), h('button.btn.no', { onclick: () => ctx.action({ type: 'review', accept: false }) }, 'Nein, falsch')),
            timer(match),
          ),
        );
      }
    } else {
      parts.push(turnStatus(match, ctx), timer(match));
      if (myTurn) {
        const submit = () => {
          const text = (ctx.local.draft ?? '').trim();
          if (!text) return;
          ctx.local.draft = '';
          ctx.action({ type: 'answer', text });
        };
        const input = h('input', {
          type: 'text',
          placeholder: 'Deine Antwort',
          value: ctx.local.draft ?? '',
          dataset: { keep: 'wwm' },
          autocomplete: 'off',
          autocapitalize: 'words',
          spellcheck: false,
          oninput: (e) => (ctx.local.draft = e.target.value),
          onkeydown: (e) => e.key === 'Enter' && submit(),
        });
        parts.push(
          h('div.answer-row', input, h('button.btn.primary.big', { onclick: submit }, 'Nennen')),
          h('div.next-row', h('button.btn.ghost.small', { onclick: () => confirm('Wirklich aufgeben? Dann bekommt dein Gegner den Punkt.') && ctx.action({ type: 'giveup' }) }, 'Mir fällt nichts mehr ein')),
        );
        if (ctx.local.focusTurn !== match.entries.length) {
          ctx.local.focusTurn = match.entries.length;
          setTimeout(() => input.focus(), 50);
        }
      }
    }
  }

  parts.push(
    h(
      'div.panel',
      h('h2', 'Genannt'),
      match.entries.length
        ? h('div.entries', ...match.entries.map((e) => h(cls(`span.chip.p${e.by}`, e.override && 'override'), { title: e.override ? 'per Einspruch akzeptiert' : e.typed }, e.label)))
        : h('div.muted.center', 'Noch nichts.'),
    ),
  );

  if (match.phase !== 'play') {
    parts.push(
      h(
        'div.panel.reveal',
        revealReason(match, ctx),
        match.missing?.length ? [h('div.center.muted.small', { style: { marginTop: '10px' } }, `Nicht genannt (${match.missing.length}):`), h('div.missing', ...match.missing.map((m) => h('span', m)))] : null,
        verdict(match, ctx),
        nextButton(match, ctx),
      ),
    );
  }
  return h('div', parts);
}

const VIEWS = { schaetzen, stimmts, woliegtdas, sortieren, zuordnen, werweissmehr };
