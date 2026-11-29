// Spiele mit abwechselnden Zügen: Sortieren, Zuordnen, Wer weiß mehr?
// Wer zuerst einen Fehler macht, verliert die Runde – der Gegner bekommt den Punkt.
import { Match } from './base.js';
import { sortierenQuestion, zuordnenQuestion, listQuestion, rnd } from '../generators.js';
import { buildIndex, matchAnswer, normalize } from '../text.js';

class TurnMatch extends Match {
  startRound() {
    this.turn = this.roundStarter;
    this.loser = null; // Wer den Fehler gemacht hat
    this.reason = null;
    this.setup();
    if (this.phase === 'play') this.armTurnTimer();
  }

  armTurnTimer() {
    const t = this.ctx.settings.timeLimit;
    if (t) this.setTimer(t, () => this.lose(this.turn, 'Zeit abgelaufen'));
    else this.clearTimer();
  }

  passTurn() {
    this.turn = 1 - this.turn;
    this.armTurnTimer();
  }

  lose(idx, reason) {
    this.loser = idx;
    this.reason = reason;
    const pts = [0, 0];
    pts[1 - idx] = 1;
    this.score(pts);
    this.reveal();
  }

  draw(reason) {
    this.loser = null;
    this.reason = reason;
    this.score([0, 0]);
    this.reveal();
  }

  action(idx, msg) {
    if (this.phase !== 'play') return;
    if (msg.type === 'giveup' && idx === this.turn) return this.lose(idx, 'aufgegeben');
    return this.move(idx, msg);
  }

  baseTurnView(idx) {
    return { ...this.baseView(idx), turn: this.turn, loser: this.loser, reason: this.reason };
  }
}

// ------------------------------------------------------------------ Sortieren
export class Sortieren extends TurnMatch {
  setup() {
    const q = sortierenQuestion(this.ctx.used, this.ctx.settings);
    if (!q) return this.fail('Für „Sortieren“ sind keine Daten verfügbar.');
    this.q = q;
    this.byId = Object.fromEntries(q.items.map((it) => [it.id, it]));
    const first = q.items[rnd(q.items.length)];
    this.list = [first.id];
    this.pool = q.items.filter((it) => it.id !== first.id).map((it) => it.id);
    this.placedBy = { [first.id]: null };
    this.wrong = null; // { id, position, correctPosition }
  }

  correctPosition(id) {
    const v = this.byId[id].value;
    const asc = this.q.direction === 'asc';
    let pos = 0;
    while (pos < this.list.length) {
      const w = this.byId[this.list[pos]].value;
      if (asc ? w > v : w < v) break;
      pos++;
    }
    return pos;
  }

  move(idx, msg) {
    if (msg.type !== 'place' || idx !== this.turn) return;
    const { id } = msg;
    const position = Number(msg.position);
    if (!this.pool.includes(id) || !Number.isInteger(position) || position < 0 || position > this.list.length) return;
    const correct = this.correctPosition(id);
    if (position !== correct) {
      this.wrong = { id, position, correctPosition: correct };
      return this.lose(idx, 'falsch einsortiert');
    }
    this.list.splice(position, 0, id);
    this.pool = this.pool.filter((x) => x !== id);
    this.placedBy[id] = idx;
    if (!this.pool.length) return this.draw('Alles richtig sortiert – keiner bekommt den Punkt');
    this.passTurn();
  }

  view(idx) {
    if (!this.q) return this.baseTurnView(idx);
    const reveal = this.phase !== 'play';
    const pub = (id) => {
      const it = this.byId[id];
      // Werte erst am Ende der Runde zeigen (falsch einsortiert oder alles richtig)
      const shown = reveal;
      return { id, label: it.label, hint: it.hint, valueText: shown ? it.valueText : null };
    };
    return {
      ...this.baseTurnView(idx),
      prompt: this.q.prompt,
      category: this.q.category,
      direction: this.q.direction,
      kind: this.q.kind,
      list: this.list.map((id) => ({ ...pub(id), by: this.placedBy[id] })),
      pool: this.pool.map(pub),
      wrong: this.wrong,
      solution: reveal
        ? [...this.q.items]
            .sort((a, b) => (this.q.direction === 'asc' ? a.value - b.value : b.value - a.value))
            .map((it) => ({ id: it.id, label: it.label, valueText: it.valueText }))
        : null,
    };
  }
}

// ------------------------------------------------------------------ Zuordnen
export class Zuordnen extends TurnMatch {
  setup() {
    const q = zuordnenQuestion(this.ctx.used, this.ctx.settings);
    if (!q) return this.fail('Für „Zuordnen“ sind keine Daten verfügbar.');
    this.q = q;
    this.matches = []; // { left, right, by }
    this.wrong = null;
  }

  move(idx, msg) {
    if (msg.type !== 'match' || idx !== this.turn) return;
    const { left, right } = msg;
    if (!this.q.left.some((l) => l.id === left) || !this.q.right.some((r) => r.id === right)) return;
    if (this.matches.some((m) => m.left === left || m.right === right)) return;
    if (this.q.solution[left] !== right) {
      this.wrong = { left, right };
      return this.lose(idx, 'falsch zugeordnet');
    }
    this.matches.push({ left, right, by: idx });
    if (this.matches.length === this.q.left.length) return this.draw('Alles richtig zugeordnet – keiner bekommt den Punkt');
    this.passTurn();
  }

  view(idx) {
    if (!this.q) return this.baseTurnView(idx);
    const reveal = this.phase !== 'play';
    return {
      ...this.baseTurnView(idx),
      prompt: this.q.prompt,
      category: this.q.category,
      leftTitle: this.q.leftTitle,
      rightTitle: this.q.rightTitle,
      left: this.q.left,
      right: this.q.right,
      matches: this.matches,
      wrong: this.wrong,
      solution: reveal ? this.q.solution : null,
      distractor: reveal ? this.q.distractor : null,
    };
  }
}

// ------------------------------------------------------------------ Wer weiß mehr?
const REASONS = {
  unknown: 'nicht in der Liste',
  duplicate: 'wurde schon genannt',
  ambiguous: 'nicht eindeutig',
};

export class WerWeissMehr extends TurnMatch {
  setup() {
    const list = listQuestion(this.ctx.used, this.ctx.settings);
    if (!list) return this.fail('Für „Wer weiß mehr?“ sind keine Listen verfügbar.');
    this.list = list;
    this.index = buildIndex(list.items);
    this.usedIdx = new Set();
    this.freeForms = new Set(); // per Einspruch akzeptierte Freitexte
    this.entries = []; // { label, typed, by, override }
    this.pending = null; // { by, typed, reason, match }
  }

  armTurnTimer() {
    if (this.pending) return;
    super.armTurnTimer();
  }

  move(idx, msg) {
    if (msg.type === 'answer' && idx === this.turn && !this.pending) {
      const typed = String(msg.text ?? '').trim().slice(0, 80);
      if (!typed) return;
      const norm = normalize(typed);
      const res = this.freeForms.has(norm) ? { status: 'duplicate' } : matchAnswer(this.index, typed, this.usedIdx);
      if (res.status === 'ok') {
        this.usedIdx.add(res.idx);
        this.entries.push({ label: this.list.items[res.idx].label, typed, by: idx, override: false });
        if (this.usedIdx.size >= this.list.items.length) return this.draw('Alle Begriffe genannt – keiner bekommt den Punkt');
        return this.passTurn();
      }
      // Abgelehnt: Gegner darf entscheiden (Einspruch), sonst Runde verloren
      const dupLabel = res.status === 'duplicate' && res.idx !== undefined ? this.list.items[res.idx].label : null;
      this.pending = { by: idx, typed, reason: REASONS[res.status] ?? 'nicht erkannt', dupLabel };
      this.setTimer(this.ctx.settings.reviewTime ?? 25, () => this.resolvePending(false));
      return;
    }
    if (msg.type === 'review' && this.pending && idx !== this.pending.by) {
      return this.resolvePending(Boolean(msg.accept));
    }
  }

  resolvePending(accept) {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    this.clearTimer();
    if (!accept) return this.lose(p.by, `„${p.typed}“ – ${p.reason}`);
    this.freeForms.add(normalize(p.typed));
    this.entries.push({ label: p.typed, typed: p.typed, by: p.by, override: true });
    this.passTurn();
  }

  view(idx) {
    if (!this.list) return this.baseTurnView(idx);
    const reveal = this.phase !== 'play';
    return {
      ...this.baseTurnView(idx),
      title: this.list.title,
      prompt: this.list.prompt,
      total: this.list.items.length,
      entries: this.entries,
      pending: this.pending,
      missing: reveal ? this.list.items.filter((_, i) => !this.usedIdx.has(i)).map((it) => it.label) : null,
    };
  }
}
