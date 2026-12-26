/**
 * Every sentence the page shows, in one place (SPEC sections 3 and 4). Words in quotation marks in a criterion are
 * written here exactly.
 */

export const APP_NAME = 'Nobody Said That';

export const CASE_TEXT = {
  heading: 'Nobody said that.',
  intro: 'This tiny AI has read only the lines below. Every line is true. What it just said is not.',
  task: 'Cross out the lines that made it say that, then press Retrain. Cross out as few as you can.',
  startWords: 'Asked to finish',
  itSaid: 'it said:',
  linesLabel: 'The notebook',
  crossedOut: 'crossed out',
  retrain: 'Retrain',
  startOver: 'Start over',
  nextCase: 'Next case',
  whyLabel: 'Why it was false:',
} as const;

/** AC-7's five messages after "Retrain", the first that applies. */
export const RETRAIN_MESSAGES = {
  solved: (line: number) => `Fixed. Now it says only what line ${line} says.`,
  unknown: 'It still has to answer. Put a line back.',
  same: 'It still says that.',
  crossedLine: (line: number) => `That is what line ${line} says, and you crossed it out.`,
  other: 'A new one. Nobody said that either.',
} as const;

/** AC-8's result, before milestone 2 adds the tries. */
export const resultLine = (crossed: number, best: number) => `You crossed out ${crossed}. Best possible: ${best}.`;

/** The case's label above the heading ("Case 1": no leading zero). */
export const caseLabel = (id: string) => `Case ${Number(id)}`;

/** Any other route (SPEC section 4). */
export const NOT_FOUND = {
  heading: 'Nothing here.',
  playCaseOne: 'Play case 1',
} as const;
