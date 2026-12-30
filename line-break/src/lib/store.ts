/**
 * Progress kept in localStorage under one key (AC-7): the signed-out copy, or from milestone 3 a signed-in person's. Every read and write is in try/catch: with storage blocked or
 * throwing, the game still plays and keeps its progress for the open page only.
 *
 * Several tabs share the one key (R1a.1-1), so a tab never writes a copy it read earlier: `update` reads what is stored
 * now, applies the tab's one change, and writes the result straight back.
 *
 * The page's own copy (`memory`) is read only while storage cannot be used (R1a.2-1, AC-15): when there is no storage,
 * when reading throws, or since a write was refused (an item stored earlier can still be read, but it is older than
 * this page's progress). Otherwise what is stored wins, and a removed key reads as no progress, never as this page's
 * last copy (R1a.2-2): a tab's next write then holds only what changed after the removal.
 */
import { parseProgress, type Progress } from '../core/progress';

export const STORAGE_KEY = 'line-break:progress';
/** A signed-in person's copy on this device (AC-50): kept apart from the signed-out copy, removed at sign-out. */
export const PERSON_PREFIX = 'line-break:progress:u:';
export const personKey = (userId: string): string => `${PERSON_PREFIX}${userId}`;

export interface Store {
  load(): { progress: Progress; unreadable: boolean };
  save(progress: Progress): void;
  /** Reads the stored progress, applies `change` and writes the result; null from `change` writes nothing. */
  update(change: (progress: Progress) => Progress | null): Progress;
  /** Removes the stored copy (and the page's own), so it reads as no progress from now on. */
  remove(): void;
}

export function localStore(storage: () => Storage | null = () => window.localStorage, key: string = STORAGE_KEY): Store {
  let memory: string | null = null;
  let writeFailed = false;
  const store: Store = {
    load() {
      let text: string | null = memory;
      try {
        const s = storage();
        if (s && !writeFailed) text = s.getItem(key);
      } catch {
        text = memory;
      }
      return parseProgress(text);
    },
    save(progress) {
      memory = JSON.stringify(progress);
      try {
        const s = storage();
        if (!s) return;
        s.setItem(key, memory);
        writeFailed = false;
      } catch {
        // Storage is blocked or full: the page keeps the progress in memory and reads it from there from now on.
        writeFailed = true;
      }
    },
    remove() {
      memory = null;
      writeFailed = false;
      try {
        storage()?.removeItem(key);
      } catch {
        // Storage is blocked: there is nothing stored to remove.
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
