// Hash routes (SPEC.md, section 4): the play screen, "How it works" and "not found".
import { holeByNumber } from '../core/course';

export type Route = { readonly kind: 'play'; readonly hole: number | null } | { readonly kind: 'how' } | { readonly kind: 'not-found' };

/** `#/` (or nothing) plays the hole last played, else the opening hole (hole 3); `#/hole/<h>` plays hole h; `#/how` explains; anything else is not found. */
export function parseRoute(hash: string): Route {
  if (hash === '' || hash === '#' || hash === '#/') return { kind: 'play', hole: null };
  if (hash === '#/how') return { kind: 'how' };
  const m = /^#\/hole\/([1-9])$/.exec(hash);
  if (m && holeByNumber(Number(m[1]))) return { kind: 'play', hole: Number(m[1]) };
  return { kind: 'not-found' };
}

export function holeHash(hole: number): string {
  return `#/hole/${hole}`;
}
