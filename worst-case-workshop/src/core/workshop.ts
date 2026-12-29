/**
 * The workshop's state and its rules (SPEC section 4, "Best" and "Load"; AC-8, AC-9). Pure: every action returns a
 * new state, and the page (src/ui/workshop-view.ts) draws it and keeps it in storage.
 *
 * - A change is a swap, a button (Sorted, Reversed, Shuffle) or a load. Each one that changes the cards puts the cards
 *   it replaced on the Undo history (at most UNDO_LIMIT of them); one that leaves the cards as they were changes
 *   nothing and adds no Undo step.
 * - The best is the highest count among the arrangements a swap or a button made. A load never changes it, and Undo
 *   never does. It starts at the sorted cards (68). A tie keeps the arrangement that reached the count first.
 */
import { CARDS, reversedCards, sameCards, shuffled, sortedCards, type Random } from './arrangements';
import { countComparisons } from './sort';

export const UNDO_LIMIT = 100;

export interface Best {
  count: number;
  cards: number[];
}

export interface WorkshopState {
  cards: number[];
  count: number;
  best: Best;
  /** The cards before each change still undoable, oldest first. */
  undo: number[][];
}

export type ChangeKind = 'swap' | 'button' | 'load';

export const bestOf = (cards: number[]): Best => ({ count: countComparisons(cards), cards: [...cards] });

export function initialState(cards: number[] = sortedCards(), best: Best = bestOf(sortedCards())): WorkshopState {
  return { cards: [...cards], count: countComparisons(cards), best: { count: best.count, cards: [...best.cards] }, undo: [] };
}

/** Puts `cards` in the workshop as a change of the given kind. */
export function change(state: WorkshopState, cards: number[], kind: ChangeKind): WorkshopState {
  if (sameCards(cards, state.cards)) return state;
  const count = countComparisons(cards);
  const undo = [...state.undo, state.cards].slice(-UNDO_LIMIT);
  const best = kind !== 'load' && count > state.best.count ? { count, cards: [...cards] } : state.best;
  return { cards: [...cards], count, best, undo };
}

/** Swaps the cards at places `i` and `j` (0-based); the same place twice changes nothing. */
export function swap(state: WorkshopState, i: number, j: number): WorkshopState {
  if (i === j || i < 0 || j < 0 || i >= state.cards.length || j >= state.cards.length) return state;
  const cards = [...state.cards];
  [cards[i], cards[j]] = [cards[j], cards[i]];
  return change(state, cards, 'swap');
}

export const pressSorted = (state: WorkshopState): WorkshopState => change(state, sortedCards(CARDS), 'button');
export const pressReversed = (state: WorkshopState): WorkshopState => change(state, reversedCards(CARDS), 'button');
export const pressShuffle = (state: WorkshopState, r: Random): WorkshopState => change(state, shuffled(CARDS, r), 'button');

/** "Show it": loads the best's arrangement. */
export const showBest = (state: WorkshopState): WorkshopState => change(state, state.best.cards, 'load');

export const canUndo = (state: WorkshopState): boolean => state.undo.length > 0;

/** Puts back the cards before the last change; the best stays. */
export function undo(state: WorkshopState): WorkshopState {
  if (!canUndo(state)) return state;
  const cards = state.undo[state.undo.length - 1];
  return { cards: [...cards], count: countComparisons(cards), best: state.best, undo: state.undo.slice(0, -1) };
}
