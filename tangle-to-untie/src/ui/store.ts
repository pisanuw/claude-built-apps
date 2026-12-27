/**
 * The current game in this browser (AC-27; SPEC section 5.6): `localStorage` key `tangle.current.v1` holds the puzzle,
 * the replay text of the line and the hints taken, and the quarter turn of the drawing shown (D-30). The warm-up
 * (AC-35) keeps its own line the same way under `tangle.warmup.v1`, so that opening it never replaces the game in
 * progress (D-41). Every access is guarded: with storage blocked (a getter that throws, a full or refused store) the
 * game works and starts fresh, and a stored value that cannot be read is dropped.
 */
import { START, WARM_UP } from '../engine/engine';
import { readLine, type Game } from './game';

export const KEY = 'tangle.current.v1';
export const WARM_KEY = 'tangle.warmup.v1';
/** A kept line longer than this is not kept: reading it back would hold up the first drawing. */
export const KEEP_MOVES = 5000;

export type Puzzle = 'goeritz' | 'warmup';
export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface Kept {
  game: Game;
  hints: number;
}

export const puzzleOf = (game: Game): Puzzle => (game.start === WARM_UP ? 'warmup' : 'goeritz');
export const keyOf = (puzzle: Puzzle) => (puzzle === 'warmup' ? WARM_KEY : KEY);
export const startOf = (puzzle: Puzzle) => (puzzle === 'warmup' ? WARM_UP : START);

/** The browser's localStorage, or null when even reaching it throws (blocked cookies and site data). */
export function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Keeps the game under its puzzle's key. At 0 moves with no hint taken (the start, or after Start again, which sets the
 * hints to 0: R2.1-3) the key is removed; hints taken stay kept after Undo back to the start (AC-34). Never throws.
 */
export function save(store: Store | null, game: Game, hints: number): void {
  if (!store) return;
  const puzzle = puzzleOf(game);
  const key = keyOf(puzzle);
  try {
    if (game.moves === 0 && hints === 0) store.removeItem(key);
    else if (game.moves <= KEEP_MOVES) {
      // the quarter turn of the drawing shown, so that a reload draws it as it was without laying out the line (D-30)
      const turn = game.current.isDrawn ? game.current.drawn.frame.turn : 0;
      store.setItem(key, JSON.stringify({ puzzle, replay: game.tokens.join('-'), hints, turn }));
    } else store.removeItem(key);
  } catch {
    // blocked or full: the game goes on, and a reload starts fresh
  }
}

/** Removes a puzzle's kept game (the warm-up, once finished and left). Never throws. */
export function forget(store: Store | null, puzzle: Puzzle): void {
  try {
    store?.removeItem(keyOf(puzzle));
  } catch {
    // nothing more to do
  }
}

/** The kept game, or null (nothing kept, storage blocked, or a value that is not a playable line, which is dropped). */
export function load(store: Store | null, puzzle: Puzzle = 'goeritz'): Kept | null {
  if (!store) return null;
  let text: string | null;
  try {
    text = store.getItem(keyOf(puzzle));
  } catch {
    return null;
  }
  if (text === null) return null;
  const kept = parse(text, puzzle);
  if (!kept) forget(store, puzzle);
  return kept;
}

function parse(text: string, want: Puzzle): Kept | null {
  if (text.length > 64 + KEEP_MOVES * 14) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const { puzzle, replay, hints, turn = 0 } = v as Record<string, unknown>;
  if (puzzle !== want || typeof replay !== 'string' || !Number.isSafeInteger(hints) || (hints as number) < 0) return null;
  if (turn !== 0 && turn !== 1 && turn !== 2 && turn !== 3) return null;
  const game = readLine(replay, KEEP_MOVES, startOf(want));
  if (!game) return null;
  game.current.pin(turn, game.line);
  return { game, hints: hints as number };
}
