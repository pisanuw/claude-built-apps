/**
 * What "Copy link to this pattern" and "Challenge a friend" copy (AC-36, AC-37). Pure functions: the page copies the
 * text and says so.
 */
import { exactForPattern } from './drift';
import { byDrift } from './list';
import { DEFAULT_SEED } from './rules';
import { BEST_DRIFT } from './goals';
import { formatDrift, verdictOf } from './verdict';

/** The app's home address, the one every link and challenge names. */
export const HOME = 'https://two-losing-games.hintwise.org/';

/** The challenge with no climbing pattern saved (AC-37), before the address. */
export const PLAIN_CHALLENGE = 'Two games that each lose chips. Can you mix them so they win?';

/** A run's address on the live site: the seed only when it is not 1 (AC-36). */
export function patternLink(pattern: string, seed: number = DEFAULT_SEED): string {
  return `${HOME}#/p/${pattern}${seed === DEFAULT_SEED ? '' : `/${seed}`}`;
}

/**
 * The challenge for a friend (AC-37): the best exact drift among the saved patterns, that each game alone loses, and
 * the home address at the end. It names no pattern, so the answer is not given away.
 */
export function challengeText(saved: readonly string[]): string {
  const best = byDrift(saved)[0];
  const drift = best === undefined ? null : exactForPattern(best).drift;
  if (drift === null || verdictOf(drift) !== 'Climbs') return `${PLAIN_CHALLENGE} ${HOME}`;
  // At the best drift there is (G6), nothing beats it, so the friend is asked to match it (Manager's note on M5).
  const ask = Math.abs(drift - BEST_DRIFT) <= 0.01 ? 'Can you match it?' : 'Can you beat that?';
  return `Two games that each lose chips when played alone. I mixed them and my chips climb by ${formatDrift(drift)} per 1,000 turns, exactly. ${ask} ${HOME}`;
}
