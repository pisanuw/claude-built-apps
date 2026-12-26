/**
 * Progress kept in localStorage under one key (AC-7). Every read and write is in try/catch: with storage blocked or
 * throwing, the game still plays and keeps its progress for the open page only.
 */
import { parseProgress, type Progress } from '../core/progress';

export const STORAGE_KEY = 'line-break:progress';

export interface Store {
  load(): { progress: Progress; unreadable: boolean };
  save(progress: Progress): void;
}

export function localStore(storage: () => Storage | null = () => window.localStorage): Store {
  let memory: string | null = null;
  return {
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
  };
}
