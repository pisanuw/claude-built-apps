/**
 * The workshop in this browser (AC-9): the current cards and the best's arrangement, under `wcw.` keys in
 * localStorage. The best's count is computed from its arrangement, never stored. A blocked store, an unreadable value
 * or one that is not an arrangement of 1 to 20 is read as nothing, and the page works in memory; nothing here throws.
 *
 * The best is the device's (AC-9; review m1 r1, R1.1-1): every tab of the app shares the two keys, so before a tab
 * writes its best it reads the stored one and keeps whichever counts more. The cards are each tab's own: the last
 * writer wins.
 */
import { isArrangement, sortedCards } from '../core/arrangements';
import { bestOf, initialState, type Best, type WorkshopState } from '../core/workshop';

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

/** The best another tab stored, when it counts more than `state`'s; otherwise null. */
export function higherStoredBest(store: Store | null, state: WorkshopState): Best | null {
  const stored = readCards(store, KEYS.best);
  if (!stored) return null;
  const best = bestOf(stored);
  return best.count > state.best.count ? best : null;
}

/** `state` with the stored best when that counts more (another tab raised it); the same object otherwise. */
export function withStoredBest(store: Store | null, state: WorkshopState): WorkshopState {
  const best = higherStoredBest(store, state);
  return best ? { ...state, best } : state;
}

/**
 * Keeps the cards and the best's arrangement; a refused write is ignored (the page goes on in memory). The best goes
 * first, so a write refused part way never leaves the stored cards ahead of the stored best (R1.1-2). Pass a state
 * that has already taken the stored best (`withStoredBest`), so a lower best never replaces a higher one.
 */
export function saveWorkshop(store: Store | null, state: WorkshopState): void {
  if (!store) return;
  try {
    store.setItem(KEYS.best, JSON.stringify(state.best.cards));
    store.setItem(KEYS.cards, JSON.stringify(state.cards));
  } catch {
    // Storage full or blocked: the workshop still works for this page.
  }
}
