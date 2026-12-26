/**
 * The workshop in this browser (AC-9): the current cards and the best's arrangement, under `wcw.` keys in
 * localStorage. The best's count is computed from its arrangement, never stored. A blocked store, an unreadable value
 * or one that is not an arrangement of 1 to 20 is read as nothing, and the page works in memory; nothing here throws.
 */
import { isArrangement, sortedCards } from '../core/arrangements';
import { bestOf, initialState, type WorkshopState } from '../core/workshop';

export const KEYS = { cards: 'wcw.cards', best: 'wcw.best' } as const;

/** The part of `Storage` the page uses. */
export type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The page's localStorage, or null when even reaching it throws (some browsers with storage blocked). */
export function browserStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readCards(store: Store | null, key: string): number[] | null {
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    return isArrangement(value) ? value : null;
  } catch {
    return null;
  }
}

/** The workshop as this browser left it: each value read on its own; one that is missing or bad starts sorted. */
export function loadWorkshop(store: Store | null): WorkshopState {
  const cards = readCards(store, KEYS.cards) ?? sortedCards();
  const best = readCards(store, KEYS.best) ?? sortedCards();
  return initialState(cards, bestOf(best));
}

/** Keeps the cards and the best's arrangement; a refused write is ignored (the page goes on in memory). */
export function saveWorkshop(store: Store | null, state: WorkshopState): void {
  if (!store) return;
  try {
    store.setItem(KEYS.cards, JSON.stringify(state.cards));
    store.setItem(KEYS.best, JSON.stringify(state.best.cards));
  } catch {
    // Storage full or blocked: the workshop still works for this page.
  }
}
