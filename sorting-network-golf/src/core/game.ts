// The game's state: each hole's network and its history, the chosen wire and
// the current hole. No drawing here; src/ui draws it.
import { HOLES, MAX_COMPARATORS, OPENING_HOLE, holeByNumber, type Hole } from './course';
import { sorts, type Comparator, type Network } from './network';
import { randomList, type Random } from './numbers';
import type { Progress } from './progress';
import { chooseTraced } from './trace';

/**
 * One change to a hole's network, kept so that "Undo" can reverse it.
 * "Clear" is one change that "Undo" puts back whole (S3-1; D-3); "Remove"
 * is one change that "Undo" puts back in its place (AC-23).
 */
export type Change =
  | { readonly kind: 'add' }
  | { readonly kind: 'clear'; readonly removed: Network }
  | { readonly kind: 'remove'; readonly index: number; readonly comparator: Comparator };

interface HoleState {
  network: Comparator[];
  history: Change[];
  traced: number | null;
  solved: boolean;
  /** AC-19: the real numbers run through the hole since it last became sorted; null while it does not sort. */
  numbers: number[] | null;
  /** AC-25: the network with the fewest strokes that has sorted this hole, or null. */
  best: Comparator[] | null;
}

export type PressOutcome =
  | { readonly kind: 'chosen'; readonly wire: number }
  | { readonly kind: 'cleared' }
  | { readonly kind: 'added'; readonly comparator: Comparator; readonly solved: boolean }
  | { readonly kind: 'blocked'; readonly reason: 'solved' | 'limit' }
  | { readonly kind: 'ignored' };

export const NOTICE_SOLVED = 'This hole sorts. Undo or Clear to keep playing.';
export const NOTICE_LIMIT = `${MAX_COMPARATORS} comparators is the limit on a hole. Undo or Clear.`;

export class Game {
  private readonly holes: HoleState[];
  /** The hole shown at `#/`: the one last played, else the opening hole (CR-2). */
  private current = OPENING_HOLE;
  /** The chosen wire (0-based), waiting for its partner. */
  chosen: number | null = null;
  /** A message about the last press that added nothing (AC-8, AC-9). */
  notice: string | null = null;

  constructor(private readonly random: Random = Math.random) {
    this.holes = HOLES.map((h) => this.freshHole(h));
  }

  private freshHole(h: Hole, network: Comparator[] = [], best: Comparator[] | null = null): HoleState {
    // After a reload the stored comparators count as added in order (AC-23).
    const s: HoleState = { network, history: network.map(() => ({ kind: 'add' }) as const), traced: null, solved: false, numbers: null, best };
    this.refresh(s, h);
    return s;
  }

  /** "Reset all progress" (AC-28): every hole empty, no best, the opening hole, as on a first visit. */
  reset(): void {
    HOLES.forEach((h, i) => (this.holes[i] = this.freshHole(h)));
    this.current = OPENING_HOLE;
    this.chosen = null;
    this.notice = null;
  }

  /** What is saved (AC-26): each hole's network and best, and the hole last played. */
  snapshot(): Progress {
    return {
      last: this.current,
      holes: this.holes.map((s) => ({ network: s.network.slice(), best: s.best ? s.best.slice() : null })),
    };
  }

  /**
   * Puts saved progress back (AC-26). The networks and bests are taken as
   * given (src/core/progress.ts has checked them); a network that sorts with
   * fewer strokes than the stored best becomes the best.
   */
  restore(p: Progress): void {
    HOLES.forEach((h, i) => {
      const saved = p.holes[i];
      this.holes[i] = this.freshHole(h, saved ? saved.network.slice(0, MAX_COMPARATORS) : [], saved?.best ? saved.best.slice() : null);
    });
    this.current = p.last !== null && holeByNumber(p.last) ? p.last : OPENING_HOLE;
    this.chosen = null;
    this.notice = null;
  }

  get hole(): Hole {
    return HOLES[this.current - 1];
  }

  get network(): Network {
    return this.state().network;
  }

  /** The traced 0-1 input (AC-12), or null when the hole sorts. */
  get traced(): number | null {
    return this.state().traced;
  }

  get solved(): boolean {
    return this.state().solved;
  }

  /** The list of real numbers shown on a sorted hole (AC-19), or null. */
  get numbers(): readonly number[] | null {
    return this.state().numbers;
  }

  /** "Another list": a new list of real numbers for a sorted hole. */
  anotherList(): boolean {
    const s = this.state();
    if (!s.solved) return false;
    s.numbers = randomList(this.hole.wires, this.random);
    return true;
  }

  isSolved(hole: number): boolean {
    return this.holes[hole - 1]?.solved ?? false;
  }

  /**
   * Takes the bests another tab has saved (R3.1-2): for each hole, a stored
   * best with strictly fewer strokes replaces this tab's. Networks on the
   * board are never changed. Returns whether any best changed.
   */
  adoptBests(p: Progress): boolean {
    let changed = false;
    HOLES.forEach((_, i) => {
      const other = p.holes[i]?.best;
      const s = this.holes[i];
      if (other && other.length > 0 && (!s.best || other.length < s.best.length)) {
        s.best = other.slice();
        changed = true;
      }
    });
    return changed;
  }

  /**
   * Takes the networks another tab has saved (R3.1-2), for every hole but
   * `except` (the hole this tab has just changed, whose network it writes).
   * A hole whose network differs starts again from the stored one, its
   * comparators counted as added; the best is kept or improved. Returns
   * whether any network changed.
   */
  adoptNetworks(p: Progress, except: number | null): boolean {
    let changed = false;
    HOLES.forEach((h, i) => {
      if (h.number === except) return;
      const net = (p.holes[i]?.network ?? []).slice(0, MAX_COMPARATORS);
      const s = this.holes[i];
      if (net.length === s.network.length && net.every(([a, b], j) => s.network[j][0] === a && s.network[j][1] === b)) return;
      this.holes[i] = this.freshHole(h, net.slice(), s.best);
      changed = true;
      if (h.number === this.current) {
        this.chosen = null;
        this.notice = null;
      }
    });
    return changed;
  }

  /** Whether any hole holds a comparator or a best: what makes progress worth saving (R3.1-7). */
  get hasProgress(): boolean {
    return this.holes.some((s) => s.network.length > 0 || s.best !== null);
  }

  /** The best network of a hole (AC-25), or null when it has never sorted. */
  best(hole: number): Network | null {
    return this.holes[hole - 1]?.best ?? null;
  }

  get canUndo(): boolean {
    return this.state().history.length > 0;
  }

  get canClear(): boolean {
    return this.state().network.length > 0;
  }

  /** Opens another hole; each keeps its own network and history (AC-10). */
  setHole(hole: number): boolean {
    if (!holeByNumber(hole)) return false;
    this.current = hole;
    this.chosen = null;
    this.notice = null;
    return true;
  }

  /**
   * A press on a wire: by a click or tap on its row, its button, or its digit.
   * The first press chooses it; the chosen wire again clears the choice; any
   * other wire adds the comparator between the two (AC-4, AC-5).
   */
  press(wire: number): PressOutcome {
    if (!Number.isInteger(wire) || wire < 0 || wire >= this.hole.wires) return { kind: 'ignored' };
    const blocked = this.blocked();
    if (blocked) return blocked;
    this.notice = null;
    if (this.chosen === null) {
      this.chosen = wire;
      return { kind: 'chosen', wire };
    }
    if (this.chosen === wire) {
      this.chosen = null;
      return { kind: 'cleared' };
    }
    return this.add(this.chosen, wire);
  }

  /** Adds comparator a-b to the right of all others (a drag, or the second press). */
  add(a: number, b: number): PressOutcome {
    const n = this.hole.wires;
    if (a === b || ![a, b].every((w) => Number.isInteger(w) && w >= 0 && w < n)) return { kind: 'ignored' };
    const blocked = this.blocked();
    if (blocked) return blocked;
    const s = this.state();
    const comparator: Comparator = [Math.min(a, b), Math.max(a, b)];
    s.network.push(comparator);
    s.history.push({ kind: 'add' });
    this.chosen = null;
    this.notice = null;
    this.refresh(s, this.hole);
    return { kind: 'added', comparator, solved: s.solved };
  }

  /**
   * Reverses the last change: an added comparator goes, a cleared network comes
   * back (AC-6, S3-1). Returns the change reversed, or null with none.
   */
  undo(): Change | null {
    const s = this.state();
    const last = s.history.pop();
    this.chosen = null;
    this.notice = null;
    if (!last) return null;
    if (last.kind === 'add') s.network.pop();
    else if (last.kind === 'remove') s.network.splice(last.index, 0, last.comparator);
    else s.network = last.removed.slice();
    this.refresh(s, this.hole);
    return last;
  }

  /**
   * "Remove" (AC-23): takes out the comparator at `index`, the middle
   * included, as one change that "Undo" puts back in its place. A hole that
   * sorts may still lose a comparator. Returns the comparator, or null.
   */
  remove(index: number): Comparator | null {
    const s = this.state();
    this.chosen = null;
    this.notice = null;
    if (!Number.isInteger(index) || index < 0 || index >= s.network.length) return null;
    const [comparator] = s.network.splice(index, 1);
    s.history.push({ kind: 'remove', index, comparator });
    this.refresh(s, this.hole);
    return comparator;
  }

  /** Removes every comparator, as one change that "Undo" puts back. */
  clear(): boolean {
    const s = this.state();
    this.chosen = null;
    this.notice = null;
    if (s.network.length === 0) return false;
    s.history.push({ kind: 'clear', removed: s.network });
    s.network = [];
    this.refresh(s, this.hole);
    return true;
  }

  /** Escape: forgets the chosen wire. */
  cancelChoice(): boolean {
    const had = this.chosen !== null;
    this.chosen = null;
    return had;
  }

  private blocked(): PressOutcome | null {
    const s = this.state();
    let reason: 'solved' | 'limit' | null = null;
    if (s.solved) reason = 'solved';
    else if (s.network.length >= MAX_COMPARATORS) reason = 'limit';
    if (!reason) return null;
    this.chosen = null;
    this.notice = reason === 'solved' ? NOTICE_SOLVED : NOTICE_LIMIT;
    return { kind: 'blocked', reason };
  }

  private state(): HoleState {
    return this.holes[this.current - 1];
  }

  private refresh(s: HoleState, hole: Hole): void {
    const was = s.solved;
    s.solved = sorts(s.network, hole.wires);
    s.traced = s.solved ? null : chooseTraced(s.network, hole.wires, s.traced);
    // A hole that has just sorted runs a new list of real numbers (AC-19).
    if (!s.solved) s.numbers = null;
    else if (!was || !s.numbers) s.numbers = randomList(hole.wires, this.random);
    // AC-25: the best is the fewest strokes with which the hole has sorted.
    if (s.solved && (!s.best || s.network.length < s.best.length)) s.best = s.network.slice();
  }
}
