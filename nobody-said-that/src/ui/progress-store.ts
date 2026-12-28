/**
 * The browser's copy of the progress (AC-22, AC-32), in `localStorage` under `nobody-said-that.progress`. Every tab of
 * the browser shares it, so nothing keeps a copy read at page load: each read goes to the storage, each change reads,
 * applies one change and writes (knowledge, 2026-12-26, Line Break), and a list on screen redraws on the `storage`
 * event another tab's write sends.
 *
 * When the storage is blocked (a browser setting, a sandboxed frame) every call that touches it throws. The game goes
 * on: from the first write that fails, the key is kept in the page's memory for as long as it is open (D-45).
 */
import { CASES } from '../core/cases';
import { EMPTY_KEY, parseKey, PROGRESS_KEY, serialiseKey, withSolve, type Progress, type Solve, type StoredKey } from '../core/progress';

export interface ProgressStore {
  /** This browser's own progress (the guest records) as stored now. */
  read(): Progress;
  /** Keeps a solve, if it is better than the case's record. */
  record(id: string, solve: Solve): void;
  /** Calls `listener` when another tab changes the progress; returns a function that stops it. */
  subscribe(listener: () => void): () => void;
}

/** The whole key, read and changed in one place. */
export interface LocalKey {
  read(): StoredKey;
  /** Reads the key, applies `change` and writes the result unless it is the same object (removing the key when nothing is left in it). */
  update(change: (key: StoredKey) => StoredKey): StoredKey;
  /** Removes the whole key ("Clear progress on this device", S3-1). */
  clear(): void;
  /** Calls `listener` when another tab changes the key; returns a function that stops it. */
  subscribe(listener: () => void): () => void;
}

const IDS: ReadonlySet<string> = new Set(CASES.map((c) => c.id));

/** The key over a window's `localStorage`, with the page's memory behind it once the storage cannot be written. */
export function localKey(win: Window): LocalKey {
  /** Set once a write failed: from then on this page keeps the key itself. */
  let memory: StoredKey | null = null;
  const read = (): StoredKey => {
    if (memory) return memory;
    try {
      return parseKey(win.localStorage.getItem(PROGRESS_KEY), IDS);
    } catch {
      return EMPTY_KEY;
    }
  };
  const write = (next: StoredKey): void => {
    if (memory) {
      memory = next;
      return;
    }
    try {
      const text = serialiseKey(next);
      if (text === null) win.localStorage.removeItem(PROGRESS_KEY);
      else win.localStorage.setItem(PROGRESS_KEY, text);
    } catch {
      memory = next;
    }
  };
  return {
    read,
    update(change) {
      const now = read();
      const next = change(now);
      // Nothing changed: no write, so other tabs get no storage event for nothing.
      if (next !== now) write(next);
      return next;
    },
    // Always tries the storage itself: after a refused write the page keeps the key in memory, but the stored copy
    // must still go, or it is back at the next load (R5.1-8). Removing never needs space.
    clear() {
      try {
        win.localStorage.removeItem(PROGRESS_KEY);
        if (memory) memory = EMPTY_KEY;
      } catch {
        memory = EMPTY_KEY;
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

/** The guest records of the key: what a signed-out page shows and adds to. */
export function browserStore(win: Window, key: LocalKey = localKey(win)): ProgressStore {
  return {
    read: () => key.read().solves,
    record(id, solve) {
      key.update((k) => {
        const solves = withSolve(k.solves, id, solve);
        return solves === k.solves ? k : { ...k, solves };
      });
    },
    subscribe: (listener) => key.subscribe(listener),
  };
}
