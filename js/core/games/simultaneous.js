// Spiele, bei denen beide gleichzeitig (verdeckt) antworten: Schätzen, Stimmt's?, Wo liegt das?
import { Match } from './base.js';
import { schaetzenQuestion, stimmtsQuestion, placeQuestion } from '../generators.js';
import { parseGermanNumber } from '../../shared/format.js';
import { haversineKm } from '../../shared/maps.js';

class SimultaneousMatch extends Match {
  startRound() {
    this.question = this.makeQuestion();
    if (!this.question) return this.fail('Für dieses Spiel sind keine Fragen verfügbar. Wurden die Daten schon erzeugt?');
    this.answers = [null, null];
    this.result = null;
    const t = this.ctx.settings.timeLimit;
    if (t) this.setTimer(t, () => this.evaluate());
  }

  action(idx, msg) {
    if (this.phase !== 'play' || msg.type !== 'answer' || this.answers[idx] !== null) return;
    const ans = this.parseAnswer(msg.value);
    if (ans === null) return { error: 'Ungültige Eingabe' };
    this.answers[idx] = ans;
    if (this.answers[0] !== null && this.answers[1] !== null) this.evaluate();
  }

  evaluate() {
    this.result = this.judge();
    this.score(this.result.points);
    this.reveal();
  }

  view(idx) {
    const showAll = this.phase !== 'play';
    return {
      ...this.baseView(idx),
      question: this.publicQuestion(showAll),
      answered: this.answers?.map((a) => a !== null) ?? [false, false],
      myAnswer: this.answers?.[idx] ?? null,
      answers: showAll ? this.answers : null,
      result: showAll ? this.result : null,
    };
  }
}

// ------------------------------------------------------------------ Schätzen
export class Schaetzen extends SimultaneousMatch {
  makeQuestion() {
    return schaetzenQuestion(this.ctx.used, this.ctx.settings);
  }
  parseAnswer(v) {
    const n = typeof v === 'number' ? v : parseGermanNumber(v);
    return Number.isFinite(n) ? n : null;
  }
  judge() {
    const q = this.question;
    const diffs = this.answers.map((a) => (a === null ? Infinity : Math.abs(a - q.value)));
    const points = diffs[0] < diffs[1] ? [1, 0] : diffs[1] < diffs[0] ? [0, 1] : [0, 0];
    return { diffs: diffs.map((d) => (Number.isFinite(d) ? d : null)), points };
  }
  publicQuestion(showAll) {
    const { value, answerText, ...rest } = this.question ?? {};
    return showAll ? { ...rest, value, answerText } : rest;
  }
}

// ------------------------------------------------------------------ Stimmt's?
export class Stimmts extends SimultaneousMatch {
  makeQuestion() {
    return stimmtsQuestion(this.ctx.used, this.ctx.settings);
  }
  parseAnswer(v) {
    return v === true || v === false ? v : null;
  }
  judge() {
    const truth = this.question.truth;
    const points = this.answers.map((a) => (a === truth ? 1 : 0));
    return { correct: points.map(Boolean), points };
  }
  publicQuestion(showAll) {
    const { truth, explanation, ...rest } = this.question ?? {};
    return showAll ? { ...rest, truth, explanation } : rest;
  }
}

// ------------------------------------------------------------------ Wo liegt das?
export class WoLiegtDas extends SimultaneousMatch {
  makeQuestion() {
    return placeQuestion(this.ctx.settings.map, this.ctx.used);
  }
  parseAnswer(v) {
    const lat = Number(v?.lat);
    const lon = Number(v?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90) return null;
    // Längengrad normalisieren (Karte kann über ±180° hinausgehen)
    return { lat, lon: ((((lon + 180) % 360) + 360) % 360) - 180 };
  }
  judge() {
    const q = this.question;
    const diffs = this.answers.map((a) => (a ? haversineKm(a.lat, a.lon, q.lat, q.lon) : Infinity));
    const points = diffs[0] < diffs[1] ? [1, 0] : diffs[1] < diffs[0] ? [0, 1] : [0, 0];
    return { diffs: diffs.map((d) => (Number.isFinite(d) ? Math.round(d * 10) / 10 : null)), points };
  }
  publicQuestion(showAll) {
    const { lat, lon, ...rest } = this.question ?? {};
    return showAll ? { ...rest, lat, lon } : rest;
  }
}
