/**
 * AC-46's stub sandboxes: a play as a list of bot calls with their times, run against the host's watch on a clock
 * of its own, so a test of a 20-second backstop takes no 20 seconds. A play that ends without a stop gives the
 * stub's own outcome.
 */
import type { MatchOutcome } from '../../bot-ladder/src/core/index.ts';
import { TIME_RULES, type TimeRules } from '../src/limits.ts';
import type { Player, PlayResult } from '../src/runner.ts';
import { Watch, type CallKind, type Side } from '../src/watch.ts';

export type Call = [Side, CallKind, number];

export const STUB_OUTCOME = { kind: 'replay', replay: { result: { winner: 'a', reason: 'base' } } } as unknown as MatchOutcome;

export function stubPlay(calls: Call[], rules: TimeRules = TIME_RULES): PlayResult {
  const w = new Watch(rules);
  let t = 0;
  w.start(t);
  for (const [side, kind, ms] of calls) {
    w.callStarted(side, kind, t);
    const deadline = w.nextDeadline(t);
    if (deadline <= t + ms) {
      const stop = w.check(deadline);
      if (stop) return { kind: 'void', stop };
    }
    t += ms;
    w.callEnded(side, t);
    const stop = w.check(t);
    if (stop) return { kind: 'void', stop };
  }
  return { kind: 'done', outcome: STUB_OUTCOME, callMs: w.callMs(t), longestTickMs: [w.longest[0], w.longest[1]], wallMs: t };
}

/** Loads of 5 ms each, then `ticks` ticks: side A's tick takes `a` ms, side B's `b` ms. */
export function ticks(n: number, a: number, b: number): Call[] {
  const out: Call[] = [[0, 'load', 5], [1, 'load', 5]];
  for (let i = 0; i < n; i++) out.push([0, 'tick', a], [1, 'tick', b]);
  return out;
}

/** A player whose plays are given in order (the first play, then the replay), each a list of calls. */
export function scripted(plays: Call[][], rules: TimeRules = TIME_RULES): Player & { count: () => number } {
  let i = 0;
  const p = (async () => stubPlay(plays[Math.min(i++, plays.length - 1)], rules)) as unknown as Player & { count: () => number };
  p.count = () => i;
  return p;
}
