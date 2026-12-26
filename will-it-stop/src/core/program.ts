/**
 * The little language (SPEC section 2, "The game's rules"): one to three jars, a start, a stop rule, zero to three
 * "if" lines and the Otherwise line. Programs are plain JSON-friendly objects, so the bank and later the challenge
 * links hold them as they are. `checkProgram` is the one place that decides what a valid program is.
 */

export const JARS = ['red', 'blue', 'gold'] as const;
export type Jar = (typeof JARS)[number];

export type Condition =
  | { jar: Jar; op: 'eq'; k: number }
  | { jar: Jar; op: 'ge'; k: number }
  | { jar: Jar; op: 'lt'; k: number }
  | { jar: Jar; op: 'even' }
  | { jar: Jar; op: 'odd' };

export type Action =
  | { op: 'add'; jar: Jar; k: number }
  | { op: 'take'; jar: Jar; k: number }
  | { op: 'double'; jar: Jar }
  | { op: 'triple'; jar: Jar }
  | { op: 'halve'; jar: Jar }
  | { op: 'pour'; from: Jar; to: Jar };

export interface Line {
  if: Condition;
  do: Action[];
}

export interface Program {
  /** One value per jar, in the order red, blue, gold; its length is the number of jars. */
  start: number[];
  stop: Condition;
  lines: Line[];
  otherwise: Action[];
}

/** The index of a jar in a position (red 0, blue 1, gold 2). */
export const jarIndex = (jar: Jar): number => JARS.indexOf(jar);

/** The jars an action changes: one, or both of a pour's. */
export const changedJars = (a: Action): Jar[] => (a.op === 'pour' ? [a.from, a.to] : [a.jar]);

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** Why `c` is not a valid condition for a program of `jars` jars, or null. */
function conditionProblem(c: unknown, jars: number): string | null {
  if (!c || typeof c !== 'object') return 'a condition is missing';
  const cond = c as Record<string, unknown>;
  const jar = JARS.indexOf(cond.jar as Jar);
  if (jar < 0 || jar >= jars) return `no jar ${String(cond.jar)}`;
  const keys = Object.keys(cond).sort().join(',');
  switch (cond.op) {
    case 'eq':
      return keys === 'jar,k,op' && isInt(cond.k, 0, 9) ? null : '"is k" takes k from 0 to 9';
    case 'ge':
    case 'lt':
      return keys === 'jar,k,op' && isInt(cond.k, 1, 9) ? null : `"${cond.op}" takes k from 1 to 9`;
    case 'even':
    case 'odd':
      return keys === 'jar,op' ? null : `"${cond.op}" takes no number`;
    default:
      return `no condition ${String(cond.op)}`;
  }
}

function actionProblem(a: unknown, jars: number): string | null {
  if (!a || typeof a !== 'object') return 'an action is missing';
  const act = a as Record<string, unknown>;
  const has = (j: unknown) => JARS.indexOf(j as Jar) >= 0 && JARS.indexOf(j as Jar) < jars;
  const keys = Object.keys(act).sort().join(',');
  switch (act.op) {
    case 'add':
    case 'take':
      return keys === 'jar,k,op' && has(act.jar) && isInt(act.k, 1, 9) ? null : `"${act.op}" takes a jar and k from 1 to 9`;
    case 'double':
    case 'triple':
    case 'halve':
      return keys === 'jar,op' && has(act.jar) ? null : `"${act.op}" takes one jar`;
    case 'pour':
      return keys === 'from,op,to' && has(act.from) && has(act.to) && act.from !== act.to ? null : 'a pour takes two different jars';
    default:
      return `no action ${String(act.op)}`;
  }
}

function actionsProblem(list: unknown, jars: number): string | null {
  if (!Array.isArray(list) || list.length < 1 || list.length > 2) return 'a line has one or two actions';
  for (const a of list) {
    const p = actionProblem(a, jars);
    if (p) return p;
  }
  const changed = (list as Action[]).flatMap(changedJars);
  if (new Set(changed).size !== changed.length) return "the actions of one line change different jars";
  return null;
}

/** Why `p` is not a valid program, or null when it is. Extra keys are refused, so a program has one spelling. */
export function checkProgram(p: unknown): string | null {
  if (!p || typeof p !== 'object') return 'not a program';
  const prog = p as Record<string, unknown>;
  if (Object.keys(prog).sort().join(',') !== 'lines,otherwise,start,stop') return 'a program has start, stop, lines and otherwise';
  const start = prog.start;
  if (!Array.isArray(start) || start.length < 1 || start.length > 3) return 'one to three jars';
  if (!start.every((v) => isInt(v, 0, 99))) return 'each start is from 0 to 99';
  const jars = start.length;
  const stop = conditionProblem(prog.stop, jars);
  if (stop) return `stop rule: ${stop}`;
  if (!Array.isArray(prog.lines) || prog.lines.length > 3) return 'zero to three "if" lines';
  for (const line of prog.lines as unknown[]) {
    if (!line || typeof line !== 'object' || Object.keys(line).sort().join(',') !== 'do,if') return 'a line has if and do';
    const l = line as Record<string, unknown>;
    const c = conditionProblem(l.if, jars);
    if (c) return c;
    const a = actionsProblem(l.do, jars);
    if (a) return a;
  }
  return actionsProblem(prog.otherwise, jars);
}

/** The number of jars of a valid program. */
export const jarCount = (p: Program): number => p.start.length;

/** The jars of a program, in order. */
export const jarsOf = (p: Program): Jar[] => JARS.slice(0, p.start.length);
