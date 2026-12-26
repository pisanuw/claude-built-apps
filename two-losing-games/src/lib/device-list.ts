/**
 * The list of patterns tried, kept on this device for a signed-out player (AC-21): `localStorage` under
 * `two-losing-games.patterns`, as a JSON array of strategy forms. When the browser will not keep it (storage blocked,
 * full, or throwing), the list lives in page memory and `persistent` is false, so the page can say so.
 */
import { cleanList } from '../core/list';

export const LIST_KEY = 'two-losing-games.patterns';
export const NOT_KEPT_LINE = 'This browser is not keeping your list; it goes when you close the page.';

export interface ListStore {
  load(): string[];
  save(list: readonly string[]): void;
  /** False once the browser has refused to keep the list. */
  readonly persistent: boolean;
}

/** A store on `getStorage()` (the page passes `() => window.localStorage`, which itself may throw). */
export function deviceListStore(getStorage: () => Storage | null): ListStore {
  let storage: Storage | null = null;
  let memory: string[] = [];
  try {
    storage = getStorage();
    if (storage) {
      // A write and a remove prove the browser keeps things (Safari's private mode used to throw here).
      storage.setItem(`${LIST_KEY}.probe`, '1');
      storage.removeItem(`${LIST_KEY}.probe`);
    }
  } catch {
    storage = null;
  }
  return {
    get persistent() {
      return storage !== null;
    },
    load() {
      if (!storage) return [...memory];
      try {
        const text = storage.getItem(LIST_KEY);
        memory = text === null ? [] : cleanList(JSON.parse(text));
      } catch {
        memory = [];
      }
      return [...memory];
    },
    save(list) {
      memory = [...list];
      if (!storage) return;
      try {
        if (list.length === 0) storage.removeItem(LIST_KEY);
        else storage.setItem(LIST_KEY, JSON.stringify(list));
      } catch {
        storage = null;
      }
    },
  };
}
