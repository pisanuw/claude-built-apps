/**
 * The list of patterns tried (AC-20): strategy forms, in the order they were added, at most 500. Pure functions; the
 * page keeps the list on the device (src/lib/device-list.ts) and, from milestone 4, in the account.
 */
import { exactForPattern } from './drift';
import { strategyForm } from './strategy';

export const MAX_LIST = 500;
export const FULL_MESSAGE = 'Your list is full. Remove some to save more.';

/** `skipped`: the page chose not to add (a run of an address that already ran in this history entry, D-31). */
export type AddResult = { list: string[]; outcome: 'added' | 'known' | 'full' | 'skipped'; form: string };

/** Adds the strategy form of `pattern`: a form already there changes nothing, and a 501st form is refused. */
export function addPattern(list: readonly string[], pattern: string): AddResult {
  const form = strategyForm(pattern);
  if (list.includes(form)) return { list: [...list], outcome: 'known', form };
  if (list.length >= MAX_LIST) return { list: [...list], outcome: 'full', form };
  return { list: [...list, form], outcome: 'added', form };
}

export function removeForm(list: readonly string[], form: string): string[] {
  return list.filter((f) => f !== form);
}

/** Highest exact drift first; equal drifts alphabetically. */
export function byDrift(list: readonly string[]): string[] {
  const d = new Map(list.map((f) => [f, exactForPattern(f).drift]));
  return [...list].sort((a, b) => d.get(b)! - d.get(a)! || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * A list read back from storage, made safe: only strings that are patterns, each turned into its strategy form, each
 * form once, in the order first seen, at most 500. Anything else gives an empty list.
 */
export function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== 'string' || !/^[AB]{1,20}$/.test(v)) continue;
    const form = strategyForm(v);
    if (!out.includes(form)) out.push(form);
    if (out.length === MAX_LIST) break;
  }
  return out;
}
