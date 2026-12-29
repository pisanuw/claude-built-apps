/**
 * Arrangements saved in this browser (AC-30, milestone 5): the `wcw.saved` key of localStorage, a JSON list of
 * `{ cards, saved_at }`, newest first, at most 50, the same limit as an account. Every tab of the browser shares the
 * key, so each change reads the list, applies itself and writes it back (knowledge, 2026-12-26, Line Break): nothing
 * read at page load is written over a newer list. A value that cannot be read, or an entry that is not an arrangement
 * of 1 to 20, is left out; a write that throws is a failure the page reports.
 */
import { isArrangement, sameCards } from '../core/arrangements';
import type { Store } from './storage';

export const SAVED_KEY = 'wcw.saved';
export const BROWSER_LIMIT = 50;

export interface BrowserSave {
  cards: number[];
  saved_at: string;
}

export type BrowserAnswer = 'saved' | 'duplicate' | 'limit' | 'failed';

/** The browser's saved arrangements, newest first. */
export function readSaved(store: Store | null): BrowserSave[] {
  if (!store) return [];
  try {
    const raw = store.getItem(SAVED_KEY);
    const value: unknown = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const out: BrowserSave[] = [];
    for (const v of value as unknown[]) {
      const e = (v ?? {}) as { cards?: unknown; saved_at?: unknown };
      if (!isArrangement(e.cards) || typeof e.saved_at !== 'string' || Number.isNaN(Date.parse(e.saved_at))) continue;
      if (out.some((o) => sameCards(o.cards, e.cards as number[]))) continue;
      out.push({ cards: [...(e.cards as number[])], saved_at: e.saved_at });
    }
    return out.slice(0, BROWSER_LIMIT);
  } catch {
    return [];
  }
}

function write(store: Store, list: BrowserSave[]): boolean {
  try {
    store.setItem(SAVED_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Saves `cards` first in the list, unless they are there already or the list holds 50. */
export function addSaved(store: Store | null, cards: number[], now: Date): BrowserAnswer {
  if (!store) return 'failed';
  const list = readSaved(store);
  if (list.some((s) => sameCards(s.cards, cards))) return 'duplicate';
  if (list.length >= BROWSER_LIMIT) return 'limit';
  return write(store, [{ cards: [...cards], saved_at: now.toISOString() }, ...list]) ? 'saved' : 'failed';
}

/** Removes the save of `cards`; false when the write failed. */
export function removeSaved(store: Store | null, cards: number[]): boolean {
  if (!store) return false;
  return write(
    store,
    readSaved(store).filter((s) => !sameCards(s.cards, cards)),
  );
}

/**
 * Removes every save in this browser (AC-33, after the account's deletes succeeded). True when none is left: the write
 * succeeded, or there was nothing saved to remove (R5.1-2: a store that refuses writes with nothing in it holds no
 * save that "could not be removed").
 */
export function clearSaved(store: Store | null): boolean {
  if (!store) return true;
  const none = readSaved(store).length === 0;
  return write(store, []) || none;
}
