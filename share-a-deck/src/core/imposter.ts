/**
 * The imposter word game (AC-34, AC-35, AC-37): pure, with the random source passed in. Every player but the
 * imposters gets the same word, a card of the deck; the imposters get none. A session deals each card once before any
 * card comes back: when the deck is used up it says so and shuffles again.
 */
import type { CardIn } from './kidsafe';
import { LIMITS } from './limits';
import { shuffle, type Rng } from './random';

/** What an imposter sees instead of the word (AC-37). */
export type ImposterClue = 'none' | 'title' | 'hint';

export const IMPOSTER = {
  players: LIMITS.imposterPlayers,
  defaultPlayers: 4,
  defaultImposters: 1,
  defaultClue: 'title' as ImposterClue,
  /** The discussion timer in minutes: 0 is off. */
  minutes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const,
  defaultMinutes: 5,
  /** A word on show hides by itself after this long with no action (AC-38). */
  autoHideMs: 15_000,
  /** "Show my word" ignores a press this soon after its screen is drawn, so a double tap on "Hide and pass on" does
   * not show the next player's word to the one who passes the phone. */
  showGuardMs: 500,
} as const;

/** The most imposters for a number of players: fewer than half of them (1 for 3 or 4 players, 5 for 12). */
export function maxImposters(players: number): number {
  return Math.max(0, Math.floor((players - 1) / 2));
}

export type SetupCheck = { ok: true } | { ok: false; field: 'players' | 'imposters'; message: string };

/** AC-34: 3 to 12 players and 1 to `maxImposters` imposters, whole numbers; anything else is refused in words. */
export function checkSetup(players: number, imposters: number): SetupCheck {
  const { min, max } = IMPOSTER.players;
  if (!Number.isInteger(players) || players < min || players > max) {
    return { ok: false, field: 'players', message: `Choose from ${min} to ${max} players.` };
  }
  const most = maxImposters(players);
  if (!Number.isInteger(imposters) || imposters < 1 || imposters > most) {
    return {
      ok: false,
      field: 'imposters',
      message: most === 1 ? `With ${players} players, choose 1 imposter.` : `With ${players} players, choose from 1 to ${most} imposters.`,
    };
  }
  return { ok: true };
}

/** A number typed in a box: a whole number, or NaN ("", "3.5", "four", "1e1" are not). */
export function parseCount(text: string): number {
  const t = text.trim();
  return /^\d{1,3}$/.test(t) ? Number(t) : Number.NaN;
}

/** A player's name as shown: trimmed, at most 20 characters (not halving a character), or "Player <n>". */
export function playerName(raw: string, index: number): string {
  const cut = Array.from(raw.trim()).slice(0, LIMITS.teamName).join('').trim();
  return cut === '' ? `Player ${index + 1}` : cut;
}

export interface Deal {
  /** The index of the word's card in the deck. */
  card: number;
  /** The imposters' seats (0-based), in order. */
  imposters: number[];
  /** The seat of the player who starts the talk. */
  first: number;
  /** True when this deal began a new shuffle because every card had been dealt. */
  reshuffled: boolean;
}

/** A game's dealer: the cards in a shuffled order, each dealt once before any comes back. */
export class Dealer {
  private order: number[];
  private pos = 0;
  private last: number | null = null;

  constructor(
    readonly cardCount: number,
    private readonly rng: Rng,
  ) {
    this.order = this.shuffled();
  }

  private shuffled(): number[] {
    return shuffle(
      Array.from({ length: this.cardCount }, (_, i) => i),
      this.rng,
    );
  }

  /** How many cards have not been dealt since the last shuffle. */
  remaining(): number {
    return this.order.length - this.pos;
  }

  /** Deals one game: the word, the imposters chosen at random, and who starts. */
  deal(players: number, imposters: number): Deal {
    const check = checkSetup(players, imposters);
    if (!check.ok) throw new RangeError(check.message);
    if (this.cardCount === 0) throw new RangeError('The deck has no cards.');
    let reshuffled = false;
    if (this.pos >= this.order.length) {
      this.order = this.shuffled();
      this.pos = 0;
      reshuffled = true;
      // The first word of the new shuffle is not the word just played.
      if (this.order.length > 1 && this.order[0] === this.last) [this.order[0], this.order[1]] = [this.order[1], this.order[0]];
    }
    const card = this.order[this.pos++];
    this.last = card;
    // A partial Fisher-Yates over the seats: each seat is an imposter in imposters / players of the deals.
    const seats = Array.from({ length: players }, (_, i) => i);
    for (let i = 0; i < imposters; i++) {
      const j = i + Math.floor(this.rng() * (players - i));
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
    const chosen = seats.slice(0, imposters).sort((a, b) => a - b);
    const first = Math.floor(this.rng() * players);
    return { card, imposters: chosen, first, reshuffled };
  }
}

/** What an imposter's screen says under "You are the imposter", or null for nothing (AC-37). */
export function imposterClue(clue: ImposterClue, deckTitle: string, card: CardIn): { label: string; text: string } | null {
  if (clue === 'none') return null;
  const hint = card.h?.trim();
  if (clue === 'hint' && hint) return { label: 'Clue', text: hint };
  return { label: 'The deck', text: deckTitle };
}
