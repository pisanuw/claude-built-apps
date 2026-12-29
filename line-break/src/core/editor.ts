/**
 * The paragraph editor's state, pure (AC-3 to AC-6): the breaks, the undo history and the move count. Every add, move
 * and removal of a break counts as a move, and so do "Undo" and "Clear" (AC-6). The page draws `rowsOf` and calls
 * these functions; nothing here touches the DOM.
 */
import { advance, allowed, endPosition, gapBefore, isBadnessLine, isHyphenPoint, linesOf, naturalWidth, type AnyLine, type Scoring } from './model';

export interface EditorState {
  readonly breaks: readonly number[];
  /** Earlier break lists, newest last, for "Undo". */
  readonly history: readonly (readonly number[])[];
  readonly moves: number;
}

/** How many earlier states "Undo" can go back through (and the page keeps). */
export const HISTORY_LIMIT = 300;

export const newEditor = (breaks: readonly number[] = [], moves = 0, history: readonly (readonly number[])[] = []): EditorState => ({
  breaks: [...breaks],
  history: history.slice(-HISTORY_LIMIT),
  moves,
});

const withBreaks = (s: EditorState, breaks: number[]): EditorState => ({
  breaks,
  history: [...s.history, s.breaks].slice(-HISTORY_LIMIT),
  moves: s.moves + 1,
});

/** Adds a break at position k, or removes it if it is there. Positions outside 1..n-1 change nothing. */
export function toggle(s: EditorState, level: Scoring, k: number): EditorState {
  if (!Number.isInteger(k) || k < 1 || k >= endPosition(level)) return s;
  const has = s.breaks.includes(k);
  const breaks = has ? s.breaks.filter((b) => b !== k) : [...s.breaks, k].sort((a, b) => a - b);
  return withBreaks(s, breaks);
}

/** The position a break at `from` may move to on its way to `to`: it stops before a neighbouring break (AC-4). */
export function clampMove(breaks: readonly number[], n: number, from: number, to: number): number {
  const i = breaks.indexOf(from);
  if (i < 0) return from;
  const lo = i > 0 ? breaks[i - 1] + 1 : 1;
  const hi = i + 1 < breaks.length ? breaks[i + 1] - 1 : n - 1;
  return Math.max(lo, Math.min(hi, to));
}

/** Moves the break at `from` towards `to` (clamped). A move that ends where it started changes nothing and is not counted. */
export function moveBreak(s: EditorState, level: Scoring, from: number, to: number): EditorState {
  const at = clampMove(s.breaks, endPosition(level), from, to);
  if (at === from || !s.breaks.includes(from)) return s;
  return withBreaks(s, s.breaks.map((b) => (b === from ? at : b)));
}

/** Reverses the last add, move, removal or clear. With nothing to undo it changes nothing. */
export function undo(s: EditorState): EditorState {
  if (!s.history.length) return s;
  return { breaks: [...s.history[s.history.length - 1]], history: s.history.slice(0, -1), moves: s.moves + 1 };
}

/** Removes every break (after the page's confirmation). With no break it changes nothing. */
export function clear(s: EditorState): EditorState {
  if (!s.breaks.length) return s;
  return withBreaks(s, []);
}

export type Readiness = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/** Why a line before the last is not allowed, in a sentence. */
function notAllowedWhy(line: AnyLine): string {
  const n = line.index + 1;
  if (!isBadnessLine(line)) return `Line ${n} is ${-line.slack} over the edge.`;
  if (line.state === 'over') return `Line ${n} is overfull: even with its spaces shrunk all the way it crosses the edge.`;
  const b = line.badness.toLocaleString('en-US');
  if (line.state === 'too_tight') return `Line ${n} is too tight: badness ${b} is over the tolerance.`;
  return `Line ${n} is too loose: badness ${b} is over the tolerance.`;
}

/**
 * AC-5 (and AC-44's tolerance rule): "Set it" is enabled exactly when every line before the last is allowed (not
 * overfull; in World 2 also not too loose or too tight) and the words after the last break fit on one line.
 */
export function readiness(level: Scoring, breaks: readonly number[]): Readiness {
  const lines = linesOf(level, breaks);
  const bad = lines.find((l) => !allowed(l) && l.to !== endPosition(level));
  if (bad) return { ok: false, reason: notAllowedWhy(bad) };
  const last = lines[lines.length - 1];
  if (!allowed(last)) {
    return {
      ok: false,
      reason: breaks.length ? 'The words after the last break do not fit on one line yet.' : 'Tap the word that should end the first line.',
    };
  }
  return { ok: true };
}

export interface Row {
  /** `set`: a line ended by a break; `last`: the words after the last break, fitting; `unset`: not yet set, wrapped. */
  readonly kind: 'set' | 'last' | 'unset';
  /** Word indices (0-based) in the row. */
  readonly words: readonly number[];
  /** For `set` and `last`, the scored line. */
  readonly line?: AnyLine;
}

/**
 * The rows the page draws: one per set line, then the rest: one `last` row when it is an allowed last line, else the
 * rest wrapped to the column at natural width as `unset` rows (a word wider than the column gets a row of its own; in
 * World 3 a row starts after a break at a hyphenation point, but wraps only between words).
 */
export function rowsOf(level: Scoring, breaks: readonly number[]): Row[] {
  const n = endPosition(level);
  const lines = linesOf(level, breaks);
  const rows: Row[] = [];
  const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);
  for (const line of lines.slice(0, -1)) rows.push({ kind: 'set', words: range(line.from, line.to), line });
  const last = lines[lines.length - 1];
  if (allowed(last)) {
    rows.push({ kind: 'last', words: range(last.from, n), line: last });
    return rows;
  }
  // Wrapped at spaces only: an unset row never breaks a word at a hyphenation point (World 3).
  const nextSpace = (k: number) => {
    let j = k + 1;
    while (j < n && isHyphenPoint(level, j)) j++;
    return j;
  };
  let from = last.from;
  while (from < n) {
    let to = nextSpace(from);
    while (to < n && naturalWidth(level, from, nextSpace(to)) <= level.width) to = nextSpace(to);
    rows.push({ kind: 'unset', words: range(from, to) });
    from = to;
  }
  return rows;
}

/** The offset of each word within its row at natural width, in the level's units (for the keyboard's Up and Down). */
export function offsetInRow(level: Scoring, row: Row, word: number): number {
  let x = 0;
  for (const w of row.words) {
    if (w !== row.words[0]) x += gapBefore(level, w);
    if (w === word) return x;
    x += advance(level, w);
  }
  return -1;
}

/** The word Up or Down moves the cursor to: in the row above or below, the one whose start is nearest. */
export function wordInNextRow(level: Scoring, rows: readonly Row[], word: number, dir: -1 | 1): number {
  const r = rows.findIndex((row) => row.words.includes(word));
  const target = rows[r + dir];
  if (r < 0 || !target) return word;
  const x = offsetInRow(level, rows[r], word);
  let best = target.words[0];
  let bestDist = Infinity;
  for (const w of target.words) {
    const d = Math.abs(offsetInRow(level, target, w) - x);
    if (d < bestDist) {
      best = w;
      bestDist = d;
    }
  }
  return best;
}
