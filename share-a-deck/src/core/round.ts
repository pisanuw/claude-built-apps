/**
 * The round engine (AC-3): pure, with no clock and no random source of its own. A round deals the deck's cards in a
 * shuffled order, one at a time; each card is answered Correct or Pass once and never comes back. The round ends when
 * the time is up (the caller says so, from its clock) or when the last card is answered, whichever is first.
 */
import { shuffle, type Rng } from './random';

export type Answer = 'correct' | 'pass';

export interface RoundOptions {
  /** Points a pass costs: 0 or 1 (AC-27 sets it; 0 by default). */
  passCost?: 0 | 1;
}

export interface Round {
  readonly cards: readonly string[];
  /** The deal: indices into `cards`, in the order they are shown. */
  readonly order: readonly number[];
  /** How many cards of `order` have been answered. */
  readonly pos: number;
  readonly correct: readonly string[];
  readonly passed: readonly string[];
  /** Every answer in the order given, so the last one can be taken back (the classroom screen's "Back", AC-40). */
  readonly log: readonly Answer[];
  readonly passCost: 0 | 1;
  /** Why the round ended, or null while it runs. */
  readonly ended: null | 'time' | 'deck';
}

export function newRound(cards: readonly string[], rng: Rng, opts: RoundOptions = {}): Round {
  const order = shuffle(
    cards.map((_, i) => i),
    rng,
  );
  return { cards: cards.slice(), order, pos: 0, correct: [], passed: [], log: [], passCost: opts.passCost ?? 0, ended: cards.length === 0 ? 'deck' : null };
}

/** The card on screen, or null when the round has ended. */
export function currentCard(r: Round): string | null {
  if (r.ended) return null;
  return r.cards[r.order[r.pos]];
}

/** Answers the card on screen. An answer after the end changes nothing. */
export function answer(r: Round, a: Answer): Round {
  const card = currentCard(r);
  if (card === null) return r;
  const pos = r.pos + 1;
  const next: Round = {
    ...r,
    pos,
    correct: a === 'correct' ? [...r.correct, card] : r.correct,
    passed: a === 'pass' ? [...r.passed, card] : r.passed,
    log: [...r.log, a],
  };
  return pos >= r.order.length ? { ...next, ended: 'deck' } : next;
}

/** The index into `cards` of the card on screen, or null when the round has ended (a card's hint is found by it). */
export function currentIndex(r: Round): number | null {
  return r.ended ? null : r.order[r.pos];
}

/**
 * Takes back the last answer (AC-40, "Back"): its card is on screen again and leaves the correct or passed list. Does
 * nothing before the first answer or after the end.
 */
export function undo(r: Round): Round {
  if (r.ended || r.log.length === 0) return r;
  const last = r.log[r.log.length - 1];
  return {
    ...r,
    pos: r.pos - 1,
    correct: last === 'correct' ? r.correct.slice(0, -1) : r.correct,
    passed: last === 'pass' ? r.passed.slice(0, -1) : r.passed,
    log: r.log.slice(0, -1),
  };
}

/** The time is up: the card on screen is neither correct nor passed, and stays unseen in the count. */
export function timeUp(r: Round): Round {
  return r.ended ? r : { ...r, ended: 'time' };
}

/** Correct answers minus the pass cost for each pass. */
export function score(r: Round): number {
  return r.correct.length - r.passCost * r.passed.length;
}

/** The cards never answered: the one on screen when the time ran out, and those not yet dealt. */
export function unseen(r: Round): string[] {
  return r.order.slice(r.pos).map((i) => r.cards[i]);
}
