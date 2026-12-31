import type { BoardDeps } from './board';

/**
 * What a page of the app needs from the shell in src/ui/app.ts: the view generation (a reply for a view no longer on
 * screen is thrown away, S2-5), the person, the clock (AC-23: one function the tests replace) and the way to draw.
 */
export interface Ctx {
  /** True while the view started at `v` is still the one on screen (same person, same route). */
  live(v: number): boolean;
  show(...nodes: (Node | string)[]): void;
  go(hash: string): void;
  render(): void;
  retry(sentence: string, again: () => void): HTMLElement;
  personId(): string | null;
  personGen(): number;
  now(): number;
  zones(): string[];
  random?: (a: Uint32Array) => Uint32Array;
  /** Per-tab storage (sessionStorage), for an unfinished save's form (R2.2-1); null when blocked or absent. */
  storage?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } | null;
  /** What the board's organiser tools need from the shell: a download, a copy and the share link's address (AC-32, AC-33). */
  board?: BoardDeps;
}
