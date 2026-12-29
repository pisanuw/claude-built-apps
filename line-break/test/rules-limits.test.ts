/**
 * AC-64: the step limit, per paragraph, set from the measurements of build/DECISIONS.md (D-121): at least 5 times the
 * reference rule's steps on every one of the ten paragraphs, never above 100,000,000, so that 10 times it is at most
 * the 1,000,000,000 steps `record_answer` takes, and a whole number of 100,000. No time is asserted. AC-66's backstop
 * is 5 times the 2 seconds the limit stands for.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { BACKSTOP_MS, MAX_ARRAY_ELEMENTS, MAX_CALL_DEPTH, STEP_LIMIT, STEP_LIMIT_CEILING } from '../src/rules/limits';
import { runRule } from '../src/rules/run';
import { RULE_PARAGRAPHS } from '../src/levels/world4';
import { LIMITS } from '../src/core/limits';

const DP_RULE = fs.readFileSync('test/rules/dp.rule', 'utf8');

describe('AC-64: the step limit', () => {
  it('is at least 5 times the reference rule’s steps on every one of the ten paragraphs', () => {
    const r = runRule(DP_RULE, RULE_PARAGRAPHS.map((p) => p.scoring), STEP_LIMIT);
    for (const [i, x] of r.entries()) {
      expect(x.ok, RULE_PARAGRAPHS[i].id).toBe(true);
      expect(STEP_LIMIT, RULE_PARAGRAPHS[i].id).toBeGreaterThanOrEqual(5 * x.steps);
    }
    // The steps the reference rule takes, pinned (they change only with the language or the paragraphs).
    expect(r.map((x) => x.steps)).toEqual([41121, 35193, 37147, 53300, 61337, 77318, 108261, 83287, 103521, 104990]);
  });

  it('10 times the limit is at most 1,000,000,000, record_answer’s steps; the limit is never above 100,000,000 and is rounded down to 100,000', () => {
    expect(10 * STEP_LIMIT).toBeLessThanOrEqual(LIMITS.maxSteps);
    expect(STEP_LIMIT).toBeLessThanOrEqual(STEP_LIMIT_CEILING);
    expect(STEP_LIMIT_CEILING).toBe(100_000_000);
    expect(STEP_LIMIT % 100_000).toBe(0);
  });

  it('the other limits: calls 1,000 deep, 200,000 array elements, and a backstop of 10 seconds a paragraph', () => {
    expect([MAX_CALL_DEPTH, MAX_ARRAY_ELEMENTS, BACKSTOP_MS]).toEqual([1000, 200_000, 10_000]);
  });
});
