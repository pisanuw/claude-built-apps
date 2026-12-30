/**
 * The bonus guess (SPEC AC-8): after "It stops", how long ("Within 10 turns", "11 to 50 turns", "More than 50
 * turns"); after "It never stops", how ("It goes round in circles", "It never repeats"); or "Just run it". A right
 * bonus on a right call adds 10 chips; a wrong or skipped bonus, or any bonus on a wrong call, adds nothing. The names
 * are the `bonus` column's values in SPEC section 5.
 */
import type { Verdict } from './referee';

export type Bonus = 'short' | 'middle' | 'long' | 'circle' | 'grows';
export const BONUSES: readonly Bonus[] = ['short', 'middle', 'long', 'circle', 'grows'];

export const BONUS_WORDS: Record<Bonus, string> = {
  short: 'Within 10 turns',
  middle: '11 to 50 turns',
  long: 'More than 50 turns',
  circle: 'It goes round in circles',
  grows: 'It never repeats',
};

/** The bonus guesses offered after a side. */
export const bonusesFor = (side: 'stops' | 'forever'): Bonus[] => (side === 'stops' ? ['short', 'middle', 'long'] : ['circle', 'grows']);

/** The bonus guess that is right for a verdict ("It never repeats" for both kinds of proof that it never repeats). */
export function rightBonus(v: Verdict): Bonus | null {
  switch (v.kind) {
    case 'stops':
      return v.turns <= 10 ? 'short' : v.turns <= 50 ? 'middle' : 'long';
    case 'circle':
      return 'circle';
    case 'grows':
    case 'trapped':
      return 'grows';
    case 'unknown':
      return null;
  }
}
