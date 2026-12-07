/**
 * AC-46's stub sandboxes: a play as a list of bot calls with their times, run against the host's watch on a clock
 * of its own, so a test of a 20-second backstop takes no 20 seconds. A play that ends without a stop gives the
 * stub's own outcome.
 */
import type { MatchOutcome } from '../../bot-ladder/src/core/index.ts';
import { TIME_RULES, type TimeRules } from '../src/limits.ts';
import type { Player, PlayResult } from '../src/runner.ts';
import { Watch, type BoundClock, type CallKind, type Side } from '../src/watch.ts';

/**
 * A bot call: its side, kind and wall time, and (CR-17) its thread's CPU time, the wall time when not given. A call
 * whose CPU time is less than its wall time was paused (the 0.5 CPU quota); its CPU time grows evenly over the call.
 */
export type Call = [Side, CallKind, number, number?];

export const STUB_OUTCOME = { kind: 'replay', replay: { result: { winner: 'a', reason: 'base' } } } as unknown as MatchOutcome;

export function stubPlay(calls: Call[], rules: TimeRules = TIME_RULES, clock: BoundClock = 'cpu'): PlayResult {
  const w = new Watch(rules);
  w.useClock(clock);
  let t = 0;
  let c = 0;
  w.start(t);
  for (const [side, kind, ms, cpuMs = ms] of calls) {
    const rate = ms > 0 ? cpuMs / ms : 1;
    w.callStarted(side, kind, t, c);
    const deadline = w.nextDeadline(t, rate);
    if (deadline <= t + ms) {
      const stop = w.check(deadline, c + (deadline - t) * rate);
      if (stop) return { kind: 'void', stop };
    }
    t += ms;
    c += cpuMs;
    w.callEnded(side, t, c);
    const stop = w.check(t, c);
    if (stop) return { kind: 'void', stop };
  }
  return { kind: 'done', outcome: STUB_OUTCOME, callMs: w.callMs(t), longestTickMs: [w.longest[0], w.longest[1]], longestTickCpuMs: clock === 'cpu' ? [w.longestCpu[0], w.longestCpu[1]] : null, callCpuMs: clock === 'cpu' ? w.cpuCallMs : null, clock, wallMs: t };
}

/**
 * Loads of 5 ms each, then `ticks` ticks: side A's tick takes `a` ms, side B's `b` ms, and (CR-19) `aCpu` and `bCpu`
 * ms of their threads' CPU time (the wall time when not given; less when the host is slow or the quota paused them).
 */
export function ticks(n: number, a: number, b: number, aCpu = a, bCpu = b): Call[] {
  const out: Call[] = [[0, 'load', 5], [1, 'load', 5]];
  for (let i = 0; i < n; i++) out.push([0, 'tick', a, aCpu], [1, 'tick', b, bCpu]);
  return out;
}

/** A player whose plays are given in order (the first play, then the replay), each a list of calls. */
export function scripted(plays: Call[][], rules: TimeRules = TIME_RULES, clock: BoundClock = 'cpu'): Player & { count: () => number } {
  let i = 0;
  const p = (async () => stubPlay(plays[Math.min(i++, plays.length - 1)], rules, clock)) as unknown as Player & { count: () => number };
  p.count = () => i;
  return p;
}
