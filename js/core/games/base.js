// Gemeinsame Grundlage aller Spiele: Punktestand, Runden, „Weiter“-Bestätigung, Zeitlimits.
//
// Phasen:  play     – Runde läuft
//          reveal   – Auflösung, beide klicken „Weiter“
//          finished – Spiel vorbei
//
// ctx: { settings: { target, ... }, starter, used (Set), update() }

export class Match {
  constructor(ctx) {
    this.ctx = ctx;
    this.target = ctx.settings.target;
    this.scores = [0, 0];
    this.round = 0;
    this.phase = 'play';
    this.winner = null;
    this.ready = [false, false];
    this.lastPoint = null; // Index des Spielers, der zuletzt gepunktet hat (oder 'beide' / null)
    this.timer = null;
    this.deadline = null;
    this.error = null;
  }

  /** Wer beginnt die aktuelle Runde (abwechselnd) */
  get roundStarter() {
    return (this.ctx.starter + this.round) % 2;
  }

  start() {
    this.startRound();
  }

  startRound() {}

  /** Punkte vergeben und ggf. Sieger feststellen. points: [a, b] */
  score(points) {
    this.scores[0] += points[0];
    this.scores[1] += points[1];
    this.lastPoint = points[0] && points[1] ? 'beide' : points[0] ? 0 : points[1] ? 1 : null;
    const [a, b] = this.scores;
    if (Math.max(a, b) >= this.target && a !== b) this.winner = a > b ? 0 : 1;
  }

  /** Runde beenden und in die Auflösung wechseln */
  reveal() {
    this.clearTimer();
    this.phase = 'reveal';
    this.ready = [false, false];
  }

  next(idx) {
    if (this.phase !== 'reveal') return;
    this.ready[idx] = true;
    if (this.ready[0] && this.ready[1]) {
      if (this.winner !== null) {
        this.phase = 'finished';
      } else {
        this.round++;
        this.phase = 'play';
        this.lastPoint = null;
        this.startRound();
      }
    }
  }

  fail(message) {
    this.clearTimer();
    this.error = message;
    this.phase = 'finished';
  }

  setTimer(seconds, fn) {
    this.clearTimer();
    if (!seconds) return;
    this.deadline = Date.now() + seconds * 1000;
    this.timerTotalMs = seconds * 1000;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.deadline = null;
      fn();
      this.ctx.update();
    }, seconds * 1000);
  }

  clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  dispose() {
    this.clearTimer();
  }

  baseView(idx) {
    return {
      scores: this.scores,
      target: this.target,
      round: this.round,
      phase: this.phase,
      winner: this.winner,
      ready: this.ready,
      you: idx,
      lastPoint: this.lastPoint,
      remainingMs: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      timerTotalMs: this.deadline ? this.timerTotalMs : null,
      error: this.error,
    };
  }
}
