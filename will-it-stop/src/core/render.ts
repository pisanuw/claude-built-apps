/**
 * The renderer (SPEC section 2): a program in the page's words. Every sentence the program card shows comes from
 * here, so the game, and later the maker's preview, read the same.
 */
import type { Action, Condition, Line, Program } from './program';
import { JARS } from './program';

export function conditionWords(c: Condition): string {
  switch (c.op) {
    case 'eq':
      return `${c.jar} is ${c.k}`;
    case 'ge':
      return `${c.jar} is ${c.k} or more`;
    case 'lt':
      return `${c.jar} is less than ${c.k}`;
    case 'even':
      return `${c.jar} is even`;
    case 'odd':
      return `${c.jar} is odd`;
  }
}

export function actionWords(a: Action): string {
  switch (a.op) {
    case 'add':
      return `add ${a.k} to ${a.jar}`;
    case 'take':
      return `take ${a.k} from ${a.jar}`;
    case 'double':
      return `double ${a.jar}`;
    case 'triple':
      return `triple ${a.jar} and add 1`;
    case 'halve':
      return `halve ${a.jar}`;
    case 'pour':
      return `pour all of ${a.from} into ${a.to}`;
  }
}

const actionsWords = (list: Action[]) => list.map(actionWords).join(', ');

export const startWords = (p: Program): string => `Start: ${p.start.map((v, i) => `${JARS[i]} ${v}`).join(', ')}.`;
export const stopWords = (p: Program): string => `Stop when ${conditionWords(p.stop)}.`;
export const lineWords = (l: Line, n: number): string => `${n}. If ${conditionWords(l.if)}: ${actionsWords(l.do)}.`;
export const otherwiseWords = (p: Program): string => `Otherwise: ${actionsWords(p.otherwise)}.`;

export const CARD_NOTE = 'Before each turn, check the stop rule. Each turn, do the first line that fits.';
export const WORDS_TITLE = 'What do these words mean?';
/** The three rules of the actions table's last column. */
export const WORD_RULES: readonly [string, string][] = [
  ['take', 'Taking more than there is empties the jar.'],
  ['halve', 'Any half is dropped.'],
  ['pour all of blue into red', 'Blue is added to red, then blue is 0.'],
];

/** The program card's sentences, in order: start, stop rule, the numbered lines, Otherwise. */
export function programSentences(p: Program): string[] {
  return [startWords(p), stopWords(p), ...p.lines.map((l, i) => lineWords(l, i + 1)), otherwiseWords(p)];
}

