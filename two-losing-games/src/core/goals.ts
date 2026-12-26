/**
 * The six goals (SPEC section 3). A goal is judged on a strategy form, and it is solved while the list of patterns
 * tried holds a form that meets it. The words and hints are the spec's, word for word.
 */
import { exactForPattern } from './drift';
import { verdictOf } from './verdict';

export type GoalId = 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6';

export interface Goal {
  id: GoalId;
  words: string;
  hint: string;
  met(form: string): boolean;
}

const drift = (form: string) => exactForPattern(form).drift;
const count = (form: string, letter: string) => [...form].filter((c) => c === letter).length;

/** ABB's exact drift: G5 asks for more than this by more than 0.01. */
export const ABB_DRIFT = drift('ABB');
/** The highest exact drift of all patterns of up to 20 letters: ABABB's (test/goals.test.ts checks every form). */
export const BEST_DRIFT = drift('ABABB');

/** No two B's next to each other, reading round the loop (the last letter is next to the first). */
export function noTwoBs(form: string): boolean {
  return !(form + form[0]).includes('BB');
}

export const GOALS: readonly Goal[] = [
  {
    id: 'G1',
    words: 'Make your chips climb',
    hint: 'Use both games: two turns of one for each turn of the other is a good start.',
    met: (f) => verdictOf(drift(f)) === 'Climbs',
  },
  {
    id: 'G2',
    words: 'Use more A than B, and still climb',
    hint: 'Game A can take most of the turns, as long as game B still gets a regular one.',
    met: (f) => count(f, 'A') > count(f, 'B') && verdictOf(drift(f)) === 'Climbs',
  },
  {
    id: 'G3',
    words: 'Order matters: three A and three B in six letters, +20 or better',
    hint: 'Neither strict taking turns nor two solid blocks of three works. Try something in between.',
    met: (f) => f.length === 6 && count(f, 'A') === 3 && drift(f) >= 20,
  },
  {
    id: 'G4',
    words: "Never two B's in a row, +20 or better",
    hint: 'Game B cannot repeat here, so decide where game A takes two turns in a row.',
    met: (f) => f.includes('B') && noTwoBs(f) && drift(f) >= 20,
  },
  {
    id: 'G5',
    words: 'Beat ABB',
    hint: 'Longer can beat shorter. Try five letters, with game B taking a little more than half.',
    met: (f) => drift(f) > ABB_DRIFT + 0.01,
  },
  {
    id: 'G6',
    words: 'The best there is: +65.2',
    hint: 'The best mix is shorter than you might think: at most six letters.',
    met: (f) => Math.abs(drift(f) - BEST_DRIFT) <= 0.01,
  },
];

/** The goals a strategy form meets. */
export function goalsMet(form: string): GoalId[] {
  return GOALS.filter((g) => g.met(form)).map((g) => g.id);
}

/** For each solved goal, the first form in the list (in the order added) that meets it. */
export function solvedBy(list: readonly string[]): Map<GoalId, string> {
  const out = new Map<GoalId, string>();
  for (const form of list) for (const id of goalsMet(form)) if (!out.has(id)) out.set(id, form);
  return out;
}
