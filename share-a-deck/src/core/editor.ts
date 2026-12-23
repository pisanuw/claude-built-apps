/**
 * The editor's model (AC-47, AC-48): the unsaved deck, its edits, "Undo" for the last 10 removals, the kid-safe marks
 * of every field, and what blocks "Play", "Save" and "Share". Pure apart from its own state; the page draws it.
 */
import { cardKey } from './parse';
import type { Draft, Source } from './deck';
import { CATEGORY_WORDS, checkText, drawable, type CardIn, type FlagCategory } from './kidsafe';
import { LIMITS } from './limits';

/** How many removals "Undo" can bring back. */
export const UNDO_DEPTH = 10;

const chars = (s: string) => Array.from(s).length;
const tidy = (s: string) => drawable(s).replace(/\s+/gu, ' ').trim();

export const EDIT_MESSAGES = {
  cardTooLong: (n: number) => `A card can be at most ${LIMITS.cardText} characters; this one has ${n}.`,
  clueTooLong: (n: number) => `A clue can be at most ${LIMITS.hintText} characters; this one has ${n}.`,
  titleTooLong: (n: number) => `A title can be at most ${LIMITS.deckTitle} characters; this one has ${n}.`,
  topicTooLong: (n: number) => `A topic note can be at most ${LIMITS.topicNote} characters; this one has ${n}.`,
  cardEmpty: 'Type the card first.',
  cardCleared: 'A card needs at least 1 character. Use "Remove" to take it out.',
  cardRepeated: 'That card is already in the deck.',
  deckFull: `A deck holds at most ${LIMITS.cardsPerDeck} cards.`,
  notBack: (n: number) => (n === 1 ? '1 card was not brought back: it is already in the deck.' : `${n} cards were not brought back: they are already in the deck.`),
  minCards: `At least ${LIMITS.minCardsToPlay} cards to play`,
  needTitle: 'Give the deck a title to save or share it.',
  markedText: 'Change or remove the marked title, topic note or clue to save or share the deck.',
} as const;

/** "Not kid-safe: rude words", the mark of a field (AC-47). */
export function markLine(categories: readonly FlagCategory[]): string {
  return `Not kid-safe: ${categories.map((c) => CATEGORY_WORDS[c]).join(', ')}`;
}

/** "28 cards, 2 not kid-safe", or "28 cards" when none is marked (AC-47). */
export function countLine(total: number, marked: number): string {
  const cards = `${total} ${total === 1 ? 'card' : 'cards'}`;
  return marked ? `${cards}, ${marked} not kid-safe` : cards;
}

export interface Marks {
  title: FlagCategory[];
  topic: FlagCategory[];
  cards: { t: FlagCategory[]; h: FlagCategory[] }[];
}

export function marksOf(d: Draft): Marks {
  return {
    title: d.title ? checkText(d.title) : [],
    topic: d.topic ? checkText(d.topic) : [],
    cards: d.cards.map((c) => ({ t: checkText(c.t), h: c.h ? checkText(c.h) : [] })),
  };
}

export interface Blockers {
  play: string[];
  save: string[];
  share: string[];
}

/**
 * What stops each action: fewer than 5 cards that pass the check stops all three; a marked title, topic note or clue
 * stops "Save" and "Share" (the marked cards are only left out); a deck with no title cannot be saved or shared.
 */
export function blockersOf(d: Draft, marks: Marks = marksOf(d)): Blockers {
  const playable = marks.cards.filter((m) => m.t.length === 0).length;
  const play: string[] = playable < LIMITS.minCardsToPlay ? [EDIT_MESSAGES.minCards] : [];
  const save = [...play];
  if (!d.title) save.push(EDIT_MESSAGES.needTitle);
  if (marks.title.length || marks.topic.length || marks.cards.some((m) => m.h.length)) save.push(EDIT_MESSAGES.markedText);
  return { play, save, share: [...save] };
}

type Removal = { index: number; card: CardIn }[];

/** The editor's state: the draft and the removals "Undo" can bring back. Every edit returns an error in words or null. */
export class DeckEditor {
  private d: Draft;
  private removals: Removal[] = [];

  constructor(draft: Draft) {
    this.d = { title: draft.title, topic: draft.topic, cards: draft.cards.map((c) => ({ ...c })), source: draft.source };
  }

  get draft(): Draft {
    return this.d;
  }

  /** How many removals "Undo" can bring back now. */
  get undoable(): number {
    return this.removals.length;
  }

  setSource(source: Source): void {
    this.d = { ...this.d, source };
  }

  setTitle(text: string): string | null {
    const t = tidy(text);
    if (chars(t) > LIMITS.deckTitle) return EDIT_MESSAGES.titleTooLong(chars(t));
    this.d = { ...this.d, title: t };
    return null;
  }

  setTopic(text: string): string | null {
    const t = tidy(text);
    if (chars(t) > LIMITS.topicNote) return EDIT_MESSAGES.topicTooLong(chars(t));
    this.d = { ...this.d, topic: t };
    return null;
  }

  /** Adds a card at the end; a clue is optional. */
  add(text: string, clue = ''): string | null {
    const t = tidy(text);
    const h = tidy(clue);
    if (t === '') return EDIT_MESSAGES.cardEmpty;
    if (chars(t) > LIMITS.cardText) return EDIT_MESSAGES.cardTooLong(chars(t));
    if (chars(h) > LIMITS.hintText) return EDIT_MESSAGES.clueTooLong(chars(h));
    if (this.d.cards.length >= LIMITS.cardsPerDeck) return EDIT_MESSAGES.deckFull;
    if (this.d.cards.some((c) => cardKey(c.t) === cardKey(t))) return EDIT_MESSAGES.cardRepeated;
    this.d = { ...this.d, cards: [...this.d.cards, h ? { t, h } : { t }] };
    return null;
  }

  /** Changes card `i`'s text in place. */
  editCard(i: number, text: string): string | null {
    const t = tidy(text);
    if (!this.d.cards[i]) return null;
    if (t === '') return EDIT_MESSAGES.cardCleared;
    if (chars(t) > LIMITS.cardText) return EDIT_MESSAGES.cardTooLong(chars(t));
    if (this.d.cards.some((c, j) => j !== i && cardKey(c.t) === cardKey(t))) return EDIT_MESSAGES.cardRepeated;
    this.d = { ...this.d, cards: this.d.cards.map((c, j) => (j === i ? (c.h ? { t, h: c.h } : { t }) : c)) };
    return null;
  }

  /** Changes card `i`'s clue in place; an empty clue removes it. */
  editClue(i: number, text: string): string | null {
    const h = tidy(text);
    if (!this.d.cards[i]) return null;
    if (chars(h) > LIMITS.hintText) return EDIT_MESSAGES.clueTooLong(chars(h));
    this.d = { ...this.d, cards: this.d.cards.map((c, j) => (j === i ? (h ? { t: c.t, h } : { t: c.t }) : c)) };
    return null;
  }

  private keep(removal: Removal): void {
    if (removal.length === 0) return;
    this.removals.push(removal);
    if (this.removals.length > UNDO_DEPTH) this.removals.shift();
  }

  /** Removes card `i`. */
  remove(i: number): void {
    const card = this.d.cards[i];
    if (!card) return;
    this.keep([{ index: i, card }]);
    this.d = { ...this.d, cards: this.d.cards.filter((_, j) => j !== i) };
  }

  /** "Remove not kid-safe cards": every card whose text the check marks, at once; one "Undo" brings them all back. */
  removeMarked(): number {
    const removal: Removal = [];
    this.d.cards.forEach((card, index) => {
      if (checkText(card.t).length) removal.push({ index, card });
    });
    this.keep(removal);
    const gone = new Set(removal.map((r) => r.index));
    this.d = { ...this.d, cards: this.d.cards.filter((_, j) => !gone.has(j)) };
    return removal.length;
  }

  /**
   * Brings back the last removal where it was: the indices it restored and how many cards it left out because a card
   * added or edited since repeats them (R4.1-3: the deck never holds one card twice), or null when there is nothing to
   * undo or no room (a deck filled to 200 since the removal keeps the removal for later).
   */
  undo(): { at: number[]; skipped: number } | null {
    const removal = this.removals[this.removals.length - 1];
    if (!removal) return null;
    const keys = new Set(this.d.cards.map((c) => cardKey(c.t)));
    const back = removal.filter(({ card }) => {
      const k = cardKey(card.t);
      if (keys.has(k)) return false;
      keys.add(k);
      return true;
    });
    if (this.d.cards.length + back.length > LIMITS.cardsPerDeck) return null;
    this.removals.pop();
    const cards = [...this.d.cards];
    const at: number[] = [];
    for (const { index, card } of back) {
      const i = Math.min(index, cards.length);
      cards.splice(i, 0, card);
      at.push(i);
    }
    this.d = { ...this.d, cards };
    return { at, skipped: removal.length - back.length };
  }
}
