/**
 * AC-79: the classroom screen, the imposter game, the print sheet and the admin page are chunks of their own, which the
 * home page does not request. Each is loaded the first time its route is drawn, and kept: a second visit draws at once.
 * `preloadModes` loads all four ahead (the unit tests await it, so their screens draw in the same turn as before).
 */
import type * as Admin from './admin';
import type * as Classroom from './classroom';
import type * as Imposter from './imposter';
import type * as Print from './print';

export interface Modes {
  admin: typeof Admin;
  classroom: typeof Classroom;
  imposter: typeof Imposter;
  print: typeof Print;
}
export type ModeName = keyof Modes;

/** How each mode's chunk is fetched. */
export type ModeImports = { [K in ModeName]: () => Promise<Modes[K]> };

const IMPORTS: ModeImports = {
  admin: () => import('./admin'),
  classroom: () => import('./classroom'),
  imposter: () => import('./imposter'),
  print: () => import('./print'),
};

const loaded: Partial<Modes> = {};

/** The module if it is loaded already, so its screen can be drawn in this turn. */
export function loadedMode<K extends ModeName>(name: K): Modes[K] | undefined {
  return loaded[name] as Modes[K] | undefined;
}

/** Loads the module (once) and keeps it. A failed load is not kept, so "Try again" loads it again. */
export async function loadMode<K extends ModeName>(name: K, imports: ModeImports = IMPORTS): Promise<Modes[K]> {
  const have = loaded[name] as Modes[K] | undefined;
  if (have) return have;
  const m = await imports[name]();
  (loaded as Record<string, unknown>)[name] = m;
  return m;
}

/** Loads every mode ahead. */
export async function preloadModes(): Promise<void> {
  await Promise.all((Object.keys(IMPORTS) as ModeName[]).map((n) => loadMode(n)));
}

/** Forgets what was loaded (tests of the first load). */
export function forgetModes(): void {
  for (const k of Object.keys(loaded)) delete (loaded as Record<string, unknown>)[k];
}
