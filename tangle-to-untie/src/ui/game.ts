/**
 * A line of play (AC-14, AC-15, AC-17 to AC-21): the positions from the start, each with its stable crossing ids
 * (section 5.1) and its drawing, so that Undo shows a position exactly as it was drawn.
 */
import { apply, faceOf, litMoves, removedCrossings, size, START, type Diagram, type Move, type MoveError } from '../engine/engine';
import { place, type Drawn } from '../draw/board';

/** The longest line that can be shared or replayed (AC-19, AC-21). */
export const MAX_MOVES = 600;
/** The replay text's version (section 5.3). */
export const VERSION = '1';

/**
 * A position of the line. Its drawing is made the first time it is asked for, after the positions before it (each
 * turns to follow the one before), so reading a long replay link does the engine's work only (R1.1-3).
 */
export class Position {
  private laid: Drawn | null = null;
  /** For a line brought back after a reload (AC-27): the quarter turn its last drawing had. */
  private pinned: number | null = null;
  /** For a line brought back after a reload: the position after this one, which this one's drawing follows. */
  private next: Position | null = null;

  constructor(
    readonly diagram: Diagram,
    /** Stable crossing ids (section 5.1): survivors keep theirs. */
    readonly ids: readonly number[],
    /** The move that led here (null at the start). */
    readonly move: Move | null,
    /** The next stable id to give a new crossing. */
    readonly nextId: number,
    readonly before: Position | null,
  ) {}

  /** True once the drawing has been made. */
  get isDrawn(): boolean {
    return this.laid !== null;
  }

  /**
   * The drawing. In play each position turns to follow the one before, and drawing one lays out any earlier ones not
   * yet laid out (a loop, not recursion). In a line brought back after a reload the last position is drawn by its
   * kept turn and each earlier one, when Undo reaches it, follows the one after it: one layout a step (AC-27, D-30).
   */
  get drawn(): Drawn {
    if (this.laid) return this.laid;
    if (this.pinned !== null) return (this.laid = place(this.diagram, this.ids, null, this.pinned));
    if (this.next?.laid) return (this.laid = place(this.diagram, this.ids, this.next.laid));
    const todo: Position[] = [this];
    let p: Position | null = this.before;
    while (p && !p.laid) {
      todo.push(p);
      p = p.before;
    }
    let previous = p ? p.laid : null;
    for (let i = todo.length - 1; i >= 0; i--) {
      todo[i].laid = place(todo[i].diagram, todo[i].ids, previous);
      previous = todo[i].laid;
    }
    return previous as Drawn; // todo[0], this position
  }

  /** Marks this position as the last of a line brought back, drawn by the turn it had (AC-27). */
  pin(turn: number, line: readonly Position[]): void {
    this.pinned = turn;
    for (let i = 0; i + 1 < line.length; i++) line[i].next = line[i + 1];
  }
}

export const TWIST_OPENED = 'A new move lit up.';
export const TWIST_NOTHING = 'That twist opens nothing. Undo it, or try another strand.';
export const TWIST_TIP =
  'Tip: twist a strand beside a region with two crossings, with the loop away from it. The region then has three, and you can slide across it if the new crossing goes the right way.';

export function startPosition(d: Diagram = START): Position {
  const ids = Array.from({ length: size(d) }, (_, i) => i);
  return new Position(d, ids, null, ids.length, null);
}

/** The position after a move, its ids carried over: survivors keep theirs, new crossings get the next ones. */
export function follow(from: Position, move: Move): Position {
  const gone = removedCrossings(from.diagram, move);
  let ids = from.ids.filter((_, c) => !gone.has(c));
  let nextId = from.nextId;
  const added = size(move.result) - ids.length;
  if (added > 0) {
    ids = [...ids];
    for (let i = 0; i < added; i++) ids.push(nextId++);
  }
  return new Position(move.result, ids, move, nextId, from);
}

/** True when a twist lit a move other than untwisting its own new loop (AC-14). */
export function twistOpened(after: Diagram, newCrossing: number): boolean {
  return litMoves(after).some((m) => {
    const region = m.kind === 'R3' ? [...(m.where as number[])] : faceOf(after.theta, m.where as number);
    const touches = region.some((x) => Math.floor(x / 4) === newCrossing);
    const ownLoop = m.kind === 'R1-' && region.length === 1;
    return touches && !ownLoop;
  });
}

export class Game {
  line: Position[];
  /** How many twists from the start in a row opened nothing (AC-14's tip). */
  private emptyStartTwists = 0;

  constructor(readonly start: Diagram = START) {
    this.line = [startPosition(start)];
  }

  get current(): Position {
    return this.line[this.line.length - 1];
  }
  get diagram(): Diagram {
    return this.current.diagram;
  }
  get moves(): number {
    return this.line.length - 1;
  }
  get tokens(): string[] {
    return this.line.slice(1).map((p) => (p.move as Move).token);
  }
  get counts(): number[] {
    return this.line.map((p) => size(p.diagram));
  }
  get peak(): number {
    return Math.max(...this.counts);
  }
  get solved(): boolean {
    return size(this.diagram) === 0;
  }

  /** Applies one token; returns the message for a twist (AC-14), or an error and nothing changed. */
  play(token: string): { ok: true; move: Move; message: string | null } | { ok: false; error: MoveError } {
    const before = this.diagram;
    const r = apply(before, token);
    if (!r.ok) return r;
    const fromStart = size(before) === size(this.start) && this.line.length === 1;
    this.line.push(follow(this.current, r.move));
    let message: string | null = null;
    if (r.move.kind === 'R1+') {
      if (twistOpened(r.diagram, size(before))) {
        message = TWIST_OPENED;
        this.emptyStartTwists = 0;
      } else {
        message = TWIST_NOTHING;
        if (fromStart) {
          this.emptyStartTwists++;
          if (this.emptyStartTwists >= 2) message = `${TWIST_NOTHING} ${TWIST_TIP}`;
        } else this.emptyStartTwists = 0;
      }
    } else this.emptyStartTwists = 0;
    return { ok: true, move: r.move, message };
  }

  undo(): boolean {
    if (this.line.length < 2) return false;
    this.line.pop();
    return true;
  }

  restart(): void {
    this.line = [this.line[0]];
  }

  /** Keeps the first k moves (Play from here, AC-20). */
  truncate(k: number): void {
    this.line = this.line.slice(0, k + 1);
  }
}

// ------------------------------------------------------------------------------------------------- replay text

export function replayText(tokens: readonly string[]): string {
  return `r=${VERSION}:${tokens.join('-')}`;
}

export function shareLink(origin: string, tokens: readonly string[]): string | null {
  if (tokens.length > MAX_MOVES) return null;
  return `${origin}/#${replayText(tokens)}`;
}

/** The longest replay text worth reading: 600 tokens of at most 13 characters and their dashes. */
const MAX_TEXT = 'r=1:'.length + MAX_MOVES * 14;

/** Reads `#r=...`: null when the hash is not a replay, 'damaged' when it is one that cannot be played (AC-21). */
export function readReplay(hash: string): Game | 'damaged' | null {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!h.startsWith('r=')) return null;
  if (h.length > MAX_TEXT) return 'damaged';
  const m = /^r=([^:]*):(.*)$/.exec(h);
  if (!m || m[1] !== VERSION) return 'damaged';
  let text = m[2];
  try {
    text = decodeURIComponent(text);
  } catch {
    return 'damaged';
  }
  return readLine(text, MAX_MOVES) ?? 'damaged';
}

/** Plays a line of tokens joined by '-' from a start (Goeritz's loop by default): the game, or null when a token cannot be played or there are
 * more than maxMoves of them, or a move comes after the circle. */
export function readLine(text: string, maxMoves: number, start: Diagram = START): Game | null {
  const tokens = text === '' ? [] : text.split('-');
  if (tokens.length > maxMoves) return null;
  const game = new Game(start);
  for (const t of tokens) {
    if (game.solved) return null;
    if (!game.play(t).ok) return null;
  }
  return game;
}
