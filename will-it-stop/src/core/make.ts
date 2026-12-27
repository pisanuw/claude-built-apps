/**
 * "Make your own" (SPEC AC-34): what the builder offers and how a change keeps the program valid. The form offers only
 * section 2's words and ranges; when one choice makes another impossible (fewer jars, a pour that takes the jar of
 * the second action), `fixProgram` moves the other choice to the nearest valid one, or drops a second action that
 * has no free jar left. Everything it returns passes checkProgram.
 */
import { JARS, changedJars, type Action, type Condition, type Jar, type Line, type Program } from './program';

/** The working example the form opens with: F6 (two jars, one "if" line; it stops after 17 turns). */
export const EXAMPLE: Program = {
  start: [5, 0],
  stop: { jar: 'red', op: 'eq', k: 0 },
  lines: [
    {
      if: { jar: 'blue', op: 'ge', k: 3 },
      do: [
        { op: 'take', jar: 'blue', k: 3 },
        { op: 'add', jar: 'red', k: 1 },
      ],
    },
  ],
  otherwise: [
    { op: 'take', jar: 'red', k: 1 },
    { op: 'add', jar: 'blue', k: 2 },
  ],
};

export type ConditionOp = Condition['op'];
export type ActionOp = Action['op'];

/** The condition words, as the form lists them (SPEC section 2). */
export const CONDITION_OPS: readonly [ConditionOp, string][] = [
  ['eq', 'is'],
  ['ge', 'is … or more'],
  ['lt', 'is less than'],
  ['even', 'is even'],
  ['odd', 'is odd'],
];

/** The action words. */
export const ACTION_OPS: readonly [ActionOp, string][] = [
  ['add', 'add'],
  ['take', 'take'],
  ['double', 'double'],
  ['triple', 'triple and add 1 to'],
  ['halve', 'halve'],
  ['pour', 'pour all of'],
];

const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);

/** The numbers a condition takes: 0 to 9 for "is", 1 to 9 for "or more" and "less than", none for even and odd. */
export const conditionKs = (op: ConditionOp): number[] => (op === 'eq' ? range(0, 9) : op === 'ge' || op === 'lt' ? range(1, 9) : []);
/** The numbers an action takes: 1 to 9 for add and take. */
export const actionKs = (op: ActionOp): number[] => (op === 'add' || op === 'take' ? range(1, 9) : []);
export const STARTS = range(0, 99);

export const jarsOf = (p: Program): Jar[] => JARS.slice(0, p.start.length) as Jar[];

/** A condition with a new word, keeping its jar and, where it still fits, its number. */
export function withConditionOp(c: Condition, op: ConditionOp): Condition {
  if (op === 'even' || op === 'odd') return { jar: c.jar, op };
  const ks = conditionKs(op);
  const k = 'k' in c && ks.includes(c.k) ? c.k : ks[0];
  return { jar: c.jar, op, k };
}

/** An action with a new word on the jar `jar`, keeping its number where it still fits; a pour goes into `into`. */
export function withActionOp(a: Action, op: ActionOp, into: Jar): Action {
  const jar = a.op === 'pour' ? a.from : a.jar;
  if (op === 'pour') return { op, from: jar, to: into };
  if (op === 'add' || op === 'take') return { op, jar, k: 'k' in a ? a.k : 1 };
  return { op, jar };
}

/** The action ops a line's action can take when only the jars `free` may change: a pour needs two of them. */
export const opsFor = (free: readonly Jar[]): ActionOp[] => ACTION_OPS.map(([op]) => op).filter((op) => op !== 'pour' || free.length >= 2);

function fixCondition(c: Condition, jars: Jar[]): Condition {
  return jars.includes(c.jar) ? c : { ...c, jar: jars[0] };
}

/** An action moved onto the jars in `free` (its own first, if it may), or null when it cannot be. */
function fixAction(a: Action, free: Jar[]): Action | null {
  if (a.op === 'pour') {
    if (free.length < 2) return free.length === 1 ? { op: 'add', jar: free[0], k: 1 } : null;
    const from = free.includes(a.from) ? a.from : free.find((j) => j !== a.to)!;
    const to = free.includes(a.to) && a.to !== from ? a.to : free.find((j) => j !== from)!;
    return { op: 'pour', from, to };
  }
  if (free.length === 0) return null;
  return free.includes(a.jar) ? a : { ...a, jar: free[0] };
}

/** A line's actions made valid: the first on the program's jars, the second on a jar the first does not change. */
export function fixActions(list: Action[], jars: Jar[]): Action[] {
  const first = fixAction(list[0], jars)!;
  if (list.length < 2) return [first];
  const used = changedJars(first);
  const second = fixAction(list[1], jars.filter((j) => !used.includes(j)));
  return second ? [first, second] : [first];
}

/** The program with each choice moved to the nearest valid one (see the module comment). */
export function fixProgram(p: Program): Program {
  const n = Math.min(3, Math.max(1, p.start.length));
  const start = Array.from({ length: n }, (_, i) => Math.min(99, Math.max(0, Math.trunc(p.start[i] ?? 0))));
  const jars = JARS.slice(0, n) as Jar[];
  const lines: Line[] = p.lines.slice(0, 3).map((l) => ({ if: fixCondition(l.if, jars), do: fixActions(l.do, jars) }));
  return { start, stop: fixCondition(p.stop, jars), lines, otherwise: fixActions(p.otherwise, jars) };
}

/** The program with `n` jars: new jars start at 0; actions and conditions on a jar that is gone move to one that is not. */
export const withJars = (p: Program, n: number): Program => fixProgram({ ...p, start: Array.from({ length: n }, (_, i) => p.start[i] ?? 0) });

/** A new "if" line, as the form adds it: "If red is 0: add 1 to red." */
export const NEW_LINE: Line = { if: { jar: 'red', op: 'eq', k: 0 }, do: [{ op: 'add', jar: 'red', k: 1 }] };

/** A second action for a line, on the first jar its first action leaves free, or null when none is. */
export function secondAction(list: Action[], jars: Jar[]): Action | null {
  const used = changedJars(list[0]);
  const free = jars.find((j) => !used.includes(j));
  return free ? { op: 'add', jar: free, k: 1 } : null;
}
