/**
 * Running a rule on one paragraph (AC-61, AC-62): the rule's `breakLines(p)` gives a list of end positions (with or
 * without `p.n`), which the same scorer as Worlds 2 and 3 scores. The worker (src/rules/worker.ts) calls this for each
 * paragraph; so do the tests, in Node.
 */
import { score, type PenaltyLevel, type PenaltyLine } from '../core/penalties';
import { compileRule, RuleStop, type CompiledRule, type StopKind } from './language';
import { RuleParagraph } from './paragraph';

export type ParagraphResult =
  | { readonly ok: true; readonly answer: number[]; readonly total: number; readonly steps: number }
  | {
      readonly ok: false;
      /** not_allowed: the answer sets a line the model does not allow; bad_answer: not a list of positions. */
      readonly kind: 'not_allowed' | 'bad_answer' | StopKind;
      readonly message: string;
      readonly steps: number;
      /** The rule's line for a run-time stop; for not_allowed, the setting's failing line (1-based). */
      readonly line: number | null;
      readonly answer?: number[];
    };

const numText = (n: number) => n.toLocaleString('en-US');

/** The longest message a paragraph's result carries to the page; a longer one is cut (R5.1-2's second guard). */
export const MAX_MESSAGE = 300;
const clipped = (m: string) => (m.length > MAX_MESSAGE ? `${m.slice(0, MAX_MESSAGE - 1)}…` : m);

/** A short description of a value a rule returned, for the message. */
function shape(v: unknown): string {
  if (Array.isArray(v)) return `a list of ${v.length}`;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v === undefined) return 'nothing';
  return 'a line or p';
}

/** Why a line of the setting is not allowed, in words. */
function lineWhy(line: PenaltyLine): string {
  if (line.state === 'over') return 'overfull';
  if (line.state === 'too_tight') return `too tight (badness ${numText(line.badness)})`;
  return `too loose (badness ${numText(line.badness)})`;
}

/** Runs a compiled rule on one paragraph with a step limit. */
export function runParagraph(rule: CompiledRule, level: PenaltyLevel, limit: number): ParagraphResult {
  const p = new RuleParagraph(level);
  let value: unknown;
  let steps: number;
  try {
    ({ value, steps } = rule.run(p, limit));
  } catch (e) {
    if (e instanceof RuleStop) return { ok: false, kind: e.kind, message: clipped(e.message), steps: (e as RuleStop & { steps?: number }).steps ?? 0, line: e.line };
    throw e;
  }
  const bad = (): ParagraphResult => ({
    ok: false,
    kind: 'bad_answer',
    message: `breakLines must return a list of rising whole numbers between 1 and p.n (here ${p.n}); it returned ${shape(value)}.`,
    steps,
    line: null,
  });
  if (!Array.isArray(value) || value.some((x) => typeof x !== 'number')) return bad();
  const answer = (value as number[]).slice();
  if (answer.length > 0 && answer[answer.length - 1] === p.n) answer.pop();
  const s = score(level, answer);
  if (!s.ok && s.reason === 'bad_answer') return bad();
  if (!s.ok) {
    const failing = s.lines[s.line];
    return { ok: false, kind: 'not_allowed', message: `Line ${s.line + 1} of the setting is ${lineWhy(failing)}, so the setting is not allowed.`, steps, line: s.line + 1, answer };
  }
  return { ok: true, answer, total: s.total, steps };
}

/** Parses a rule and runs it on each paragraph (the tests' way; the page runs it in a worker). */
export function runRule(source: string, levels: readonly PenaltyLevel[], limit: number): ParagraphResult[] {
  const rule = compileRule(source);
  return levels.map((l) => runParagraph(rule, l, limit));
}
