/**
 * The browser's copy of the progress (AC-22), in `localStorage` under `nobody-said-that.progress`. Every tab of the
 * browser shares it, so nothing keeps a copy read at page load: each read goes to the storage, each solve reads,
 * applies one change and writes (knowledge, 2026-12-26, Line Break), and a list on screen redraws on the `storage`
 * event another tab's write sends.
 *
 * When the storage is blocked (a browser setting, a sandboxed frame) every call that touches it throws. The game goes
 * on: solves are then kept in the page's memory for as long as it is open (D-45).
 */
import { CASES } from '../core/cases';
import { mergeProgress, parseProgress, PROGRESS_KEY, serialiseProgress, withSolve, type Progress, type Solve } from '../core/progress';

export interface ProgressStore {
  /** The progress as stored now. */
  read(): Progress;
  /** Keeps a solve, if it is better than the case's record. */
  record(id: string, solve: Solve): void;
  /** Calls `listener` when another tab changes the progress; returns a function that stops it. */
  subscribe(listener: () => void): () => void;
}

const IDS: ReadonlySet<string> = new Set(CASES.map((c) => c.id));

/** The store over a window's `localStorage`, with the page's memory behind it when the storage cannot be used. */
export function browserStore(win: Window): ProgressStore {
  // Only what could not be written: empty while the storage works.
  let unsaved: Progress = {};
  const storage = (): Storage => win.localStorage;
  const stored = (): Progress => {
    try {
      return parseProgress(storage().getItem(PROGRESS_KEY), IDS);
    } catch {
      return {};
    }
  };
  return {
    read: () => mergeProgress(stored(), unsaved),
    record(id, solve) {
      try {
        const now = parseProgress(storage().getItem(PROGRESS_KEY), IDS);
        const next = withSolve(now, id, solve);
        if (next !== now) storage().setItem(PROGRESS_KEY, serialiseProgress(next));
      } catch {
        unsaved = withSolve(unsaved, id, solve);
      }
    },
    subscribe(listener) {
      const onStorage = (e: StorageEvent) => {
        if (e.key === PROGRESS_KEY || e.key === null) listener();
      };
      win.addEventListener('storage', onStorage);
      return () => win.removeEventListener('storage', onStorage);
    },
  };
}
