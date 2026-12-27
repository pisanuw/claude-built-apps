/**
 * The current game in this browser (AC-27; SPEC section 5.6): `localStorage` key `tangle.current.v1` holds the puzzle,
 * the replay text of the line and the hints taken, and the quarter turn of the drawing shown (D-30). Every access is guarded: with storage blocked (a getter that
 * throws, a full or refused store) the game works and starts fresh, and a stored value that cannot be read is dropped.
 */
import { readLine, type Game } from './game';

export const KEY = 'tangle.current.v1';
/** A kept line longer than this is not kept: reading it back would hold up the first drawing. */
export const KEEP_MOVES = 5000;

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface Kept {
  game: Game;
  hints: number;
}

/** The browser's localStorage, or null when even reaching it throws (blocked cookies and site data). */
export function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Keeps the game; at 0 moves (the start, or after Start again) the key is removed. Never throws. */
export function save(store: Store | null, game: Game, hints: number): void {
  if (!store) return;
  try {
    if (game.moves === 0 && hints === 0) store.removeItem(KEY);
    else if (game.moves <= KEEP_MOVES) {
      // the quarter turn of the drawing shown, so that a reload draws it as it was without laying out the line (D-30)
      const turn = game.current.isDrawn ? game.current.drawn.frame.turn : 0;
      store.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: game.tokens.join('-'), hints, turn }));
    }
    else store.removeItem(KEY);
  } catch {
    // blocked or full: the game goes on, and a reload starts fresh
  }
}

/** The kept game, or null (nothing kept, storage blocked, or a value that is not a playable line, which is dropped). */
export function load(store: Store | null): Kept | null {
  if (!store) return null;
  let text: string | null;
  try {
    text = store.getItem(KEY);
  } catch {
    return null;
  }
  if (text === null) return null;
  const kept = parse(text);
  if (!kept) {
    try {
      store.removeItem(KEY);
    } catch {
      // nothing more to do
    }
  }
  return kept;
}

function parse(text: string): Kept | null {
  if (text.length > 64 + KEEP_MOVES * 14) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const { puzzle, replay, hints, turn = 0 } = v as Record<string, unknown>;
  if (puzzle !== 'goeritz' || typeof replay !== 'string' || !Number.isSafeInteger(hints) || (hints as number) < 0) return null;
  if (turn !== 0 && turn !== 1 && turn !== 2 && turn !== 3) return null;
  const game = readLine(replay, KEEP_MOVES);
  if (!game) return null;
  game.current.pin(turn, game.line);
  return { game, hints: hints as number };
}
