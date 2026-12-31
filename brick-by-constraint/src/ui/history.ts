/**
 * Undo and Redo (AC-28): a pure history of states. The page's state is the
 * pair (the model and its tiling, or no tiling) with the saved row it was
 * opened from; this class does not look inside it.
 *
 * `record(before)` is called with the state as it was before a change; Undo
 * gives back the state before the last change and keeps the current one for
 * Redo; a new change clears the redo list. At most `limit` changes are kept
 * (100, `limits.json`), the oldest going first.
 *
 * Two ways in for a change of person and a first Save (spec review r3, S3-2;
 * the behaviour is milestone 5's): `clear()` empties both lists, and `update`
 * rewrites every kept state, so the page can set the saved row on the states
 * of the model it belongs to.
 */
export class History<S> {
  private past: S[] = [];
  private future: S[] = [];

  constructor(private readonly limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError(`Not a history limit: ${limit}`);
  }

  /** Keeps the state before a change, and clears the redo list. */
  record(before: S): void {
    this.past.push(before);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  /** The state before the last change, keeping `current` for Redo; null when there is none. */
  undo(current: S): S | null {
    const s = this.past.pop();
    if (s === undefined) return null;
    this.future.push(current);
    return s;
  }

  /** The state Undo left, keeping `current` for Undo; null when there is none. */
  redo(current: S): S | null {
    const s = this.future.pop();
    if (s === undefined) return null;
    this.past.push(current);
    return s;
  }

  /** Empties both lists (a change of person, "Start over"). */
  clear(): void {
    this.past = [];
    this.future = [];
  }

  /** Rewrites every kept state (S3-2: the saved row set on the states of its model). */
  update(f: (s: S) => S): void {
    this.past = this.past.map(f);
    this.future = this.future.map(f);
  }

  /** Where a state that `p` matches is kept: 'undo' (Undo reaches it), 'redo', or null when neither list holds one. */
  find(p: (s: S) => boolean): 'undo' | 'redo' | null {
    if (this.past.some(p)) return 'undo';
    if (this.future.some(p)) return 'redo';
    return null;
  }

  /** How many changes Undo and Redo can go through (tests). */
  sizes(): { undo: number; redo: number } {
    return { undo: this.past.length, redo: this.future.length };
  }
}
