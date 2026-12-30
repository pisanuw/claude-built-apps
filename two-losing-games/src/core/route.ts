/**
 * The page's hash routes (SPEC section 5): `#/` home, `#/p/<pattern>` and `#/p/<pattern>/<seed>` (AC-16), `#/about`,
 * and from milestone 4 `#/data` (AC-33) and `#/admin` (AC-34, AC-35). Anything else is the home screen.
 */
import { DEFAULT_SEED } from './rules';

export type Route =
  | { kind: 'home' }
  | { kind: 'about' }
  | { kind: 'data' }
  | { kind: 'admin' }
  | { kind: 'pattern'; pattern: string; seed: number }
  | { kind: 'bad-link' };

export const BAD_LINK = "That link's pattern is not valid.";

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  if (path === '/about') return { kind: 'about' };
  if (path === '/data') return { kind: 'data' };
  if (path === '/admin') return { kind: 'admin' };
  const m = path.match(/^\/p\/([^/]*)(?:\/([^/]*))?$/);
  if (!m) return { kind: 'home' };
  const pattern = m[1].toUpperCase();
  if (!/^[AB]{1,20}$/.test(pattern)) return { kind: 'bad-link' };
  if (m[2] === undefined) return { kind: 'pattern', pattern, seed: DEFAULT_SEED };
  // A whole number from 1 to 999999, written without a sign, a decimal point or leading zeros.
  if (!/^[1-9]\d{0,5}$/.test(m[2])) return { kind: 'bad-link' };
  return { kind: 'pattern', pattern, seed: Number(m[2]) };
}

/** The address of a run: the seed is left out when it is 1. */
export function patternHash(pattern: string, seed: number): string {
  return seed === DEFAULT_SEED ? `#/p/${pattern}` : `#/p/${pattern}/${seed}`;
}
