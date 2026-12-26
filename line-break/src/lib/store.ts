/**
 * Progress kept in localStorage under one key (AC-7). Every read and write is in try/catch: with storage blocked or
 * throwing, the game still plays and keeps its progress for the open page only.
 *
 * Several tabs share the one key (R1a.1-1), so a tab never writes a copy it read earlier: `update` reads what is stored
 * now, applies the tab's one change, and writes the result straight back.
 */
import { parseProgress, type Progress } from '../core/progress';

export const STORAGE_KEY = 'line-break:progress';

export interface Store {
  load(): { progress: Progress; unreadable: boolean };
  save(progress: Progress): void;
  /** Reads the stored progress, applies `change` and writes the result; null from `change` writes nothing. */
  update(change: (progress: Progress) => Progress | null): Progress;
}

export function localStore(storage: () => Storage | null = () => window.localStorage): Store {
  let memory: string | null = null;
  const store: Store = {
    load() {
      let text: string | null = memory;
      try {
        text = storage()?.getItem(STORAGE_KEY) ?? memory;
      } catch {
        text = memory;
      }
      return parseProgress(text);
    },
    save(progress) {
      memory = JSON.stringify(progress);
      try {
        storage()?.setItem(STORAGE_KEY, memory);
      } catch {
        // Storage is blocked or full: the page keeps the progress in memory.
      }
    },
    update(change) {
      const now = store.load().progress;
      const next = change(now);
      if (!next) return now;
      store.save(next);
      return next;
    },
  };
  return store;
}
