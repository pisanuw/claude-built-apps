/**
 * The bank of puzzles that ships with the page (`src/data/bank.json`). At milestone 1a it is 15 hand-written
 * puzzles, ids 1 to 15, three in each tier (SPEC AC-5). Each holds its program, its tier and the referee's verdict
 * word; the page asks the referee for the certificate when the result shows.
 */
import raw from '../data/bank.json';
import { checkProgram, type Program } from './program';

export type BankVerdict = 'stops' | 'circle' | 'grows';

export interface Puzzle {
  id: number;
  tier: number;
  verdict: BankVerdict;
  program: Program;
}

/** Why `list` is not a well-formed bank, or null. The referee's agreement is the bank test's (test/bank.test.ts). */
export function bankProblem(list: unknown): string | null {
  if (!Array.isArray(list) || list.length === 0) return 'the bank is empty';
  const ids = new Set<number>();
  for (const item of list as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object') return 'a puzzle is not an object';
    const id = item.id;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 5000 || ids.has(id)) return `bad or repeated id ${String(id)}`;
    ids.add(id);
    if (typeof item.tier !== 'number' || !Number.isInteger(item.tier) || item.tier < 1 || item.tier > 5) return `puzzle ${id}: tier`;
    if (!['stops', 'circle', 'grows'].includes(item.verdict as string)) return `puzzle ${id}: verdict`;
    const p = checkProgram(item.program);
    if (p) return `puzzle ${id}: ${p}`;
  }
  return null;
}

/** The bank, checked; throws when it is not well formed (the page then says it could not read today's programs). */
export function loadBank(list: unknown = raw): Puzzle[] {
  const problem = bankProblem(list);
  if (problem) throw new Error(problem);
  return list as Puzzle[];
}
