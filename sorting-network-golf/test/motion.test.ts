import { describe, expect, it } from 'vitest';
import { ADD_MAX, REPLAY_MAX, REPLAY_STEP, addPlan, replayPlan, replayStep } from '../src/ui/motion';

describe('Replay (AC-18)', () => {
  it('goes at 250 ms per comparator while the whole trace fits in 3 s', () => {
    for (const length of [0, 1, 5, 9]) expect(replayStep(length)).toBe(REPLAY_STEP);
  });

  it('goes faster for a long network, so that it takes at most 3 s, for every length up to the limit', () => {
    for (let length = 0; length <= 40; length++) {
      const plan = replayPlan(length);
      expect(plan.end, `length ${length}`).toBeLessThanOrEqual(REPLAY_MAX);
      // Every segment and step ends by then too.
      for (let c = 0; c <= length; c++) {
        const t = plan.segment(c)!;
        expect(t.delay + t.duration).toBeLessThanOrEqual(plan.end);
      }
      for (let j = 0; j < length; j++) {
        const t = plan.step(j)!;
        expect(t.delay + t.duration).toBeLessThanOrEqual(plan.end);
      }
    }
    expect(replayStep(40)).toBeLessThan(REPLAY_STEP);
  });

  it('moves column by column, the input first and the outputs last', () => {
    const plan = replayPlan(5);
    expect([0, 1, 2, 5].map((c) => plan.segment(c)!.delay)).toEqual([0, 250, 500, 1250]);
    expect(plan.step(0)!.delay).toBe(250);
    expect(plan.outputs.delay).toBe(1500);
    expect(plan.comparator(0)).toBeNull();
  });
});

describe('an add (AC-18)', () => {
  it('draws the trace up to the new comparator at once; only its step, the segment after it and the outputs move', () => {
    const plan = addPlan(4);
    for (const c of [0, 1, 2, 3]) expect(plan.segment(c), `segment ${c}`).toBeNull();
    expect(plan.segment(4)).not.toBeNull();
    for (const j of [0, 1, 2]) {
      expect(plan.step(j)).toBeNull();
      expect(plan.comparator(j)).toBeNull();
    }
    expect(plan.step(3)).not.toBeNull();
    expect(plan.comparator(3)).not.toBeNull();
  });

  it('shows the outputs and their circles within 0.5 s of the press', () => {
    for (let length = 1; length <= 40; length++) {
      const plan = addPlan(length);
      expect(plan.outputs.delay + plan.outputs.duration).toBeLessThanOrEqual(ADD_MAX);
      expect(plan.end).toBeLessThanOrEqual(ADD_MAX);
      const seg = plan.segment(length)!;
      expect(seg.delay + seg.duration).toBeLessThanOrEqual(ADD_MAX);
    }
  });
});
