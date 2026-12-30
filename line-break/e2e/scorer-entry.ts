/**
 * The scorer as the browser runs it (AC-42): built by e2e/m2.spec.ts with Vite into one script and run in Chromium.
 * It scores answers with the page's own modules and returns, for each, every line's badness and cost, the total or
 * "not allowed" with the failing line.
 */
import { score } from '../src/core/model';
import { levelById } from '../src/levels';

export interface Scored {
  readonly ok: boolean;
  readonly total: number | null;
  readonly line: number | null;
  readonly badness: readonly number[];
  /** Each line's cost (World 3: its demerits and terms), -1 for a line not allowed. */
  readonly costs: readonly number[];
}

export function scoreAll(id: string, answers: readonly (readonly number[])[]): Scored[] {
  const level = levelById(id);
  if (!level) throw new Error(id);
  return answers.map((a) => {
    const s = score(level.scoring, a);
    const costs = (lines: readonly { cost: number }[]) => lines.map((l) => (l.cost === Infinity ? -1 : l.cost));
    if (s.ok) return { ok: true, total: s.total, line: null, badness: s.lines.map((l) => ('badness' in l ? l.badness : -1)), costs: costs(s.lines) };
    if (s.reason === 'not_allowed') return { ok: false, total: null, line: s.line, badness: s.lines.map((l) => ('badness' in l ? l.badness : -1)), costs: costs(s.lines) };
    return { ok: false, total: null, line: null, badness: [], costs: [] };
  });
}
