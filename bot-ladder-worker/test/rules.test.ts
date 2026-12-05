/**
 * AC-46's tests with stub sandboxes (CR-10's (ii) and CR-13's (iii) beside S3-4's (i)): the void, the replay at
 * the end of the round, and who is rejected after a second void. The plays run on a clock of their own.
 */
import { describe, expect, it } from 'vitest';
import { TIME_LIMIT_REASON, TIME_RULES } from '../src/limits.ts';
import { rejectedBy, runRound, type RoundMatch } from '../src/round.ts';
import { Watch } from '../src/watch.ts';
import { scripted, stubPlay, ticks, type Call } from './stub.ts';

const MATCH: RoundMatch = { id: 'm1', entries: ['A', 'B'], match: { mapId: 'open-field', seed: 1, keepLogs: false, a: { name: 'A', source: '', house: null }, b: { name: 'B', source: '', house: null } } };
/** S3-4's rules before CR-13: no tick or load bound, so (i) shows alone. */
const NO_BOUND = { ...TIME_RULES, tickBoundMs: Infinity, loadBoundMs: Infinity };

async function round(plays: Call[][], rules = TIME_RULES) {
  const play = scripted(plays, rules);
  const lines: string[] = [];
  const out = await runRound([MATCH], { play, log: (l) => lines.push(l) });
  return { out, plays: play.count(), lines };
}

describe('AC-46: only deterministic limits decide a match; the wall clock voids, replays once, then rejects', () => {
  it('the constants: a 20 s backstop, (i) 5 s in one call, (ii) 12 s summed, (iii) 100 ms a tick and 100 ms times fuelAtLoad a load', () => {
    expect(TIME_RULES).toMatchObject({ backstopMs: 20_000, singleCallMs: 5_000, sumMs: 12_000, tickBoundMs: 100, loadBoundMs: 2_000 });
    expect(TIME_LIMIT_REASON).toBe("stopped by the server's time limit");
  });

  it('(i): a stub that ignores the fuel is void, played again at the end of the round, void again and rejected', async () => {
    const { out, plays, lines } = await round([[[0, 'load', 5], [1, 'load', 5], [0, 'tick', 60_000]]], NO_BOUND);
    expect(plays).toBe(2);
    expect(out.ends).toHaveLength(1);
    expect(out.ends[0].kind).toBe('void');
    const stops = (out.ends[0] as { stops: { reason: string; running: number | null; wallMs: number }[] }).stops;
    expect(stops.map((s) => [s.reason, s.running, s.wallMs])).toEqual([['backstop', 0, 20_000], ['backstop', 0, 20_000]]);
    expect([...out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
    expect(lines.join('\n')).toMatch(/void .*played again[\s\S]*void again[\s\S]*entry A rejected/);
  });

  it('(ii): slow on every call, never over a tick\'s bound, 14 s of the 20 in both plays: rejected after the second void', async () => {
    // A takes 90 ms a tick (under the 100 ms bound), B 30 ms: A's calls sum to 15 s by the backstop.
    const { out } = await round([ticks(1000, 90, 30)]);
    expect(out.ends[0].kind).toBe('void');
    expect([...out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
  });

  it('(ii): the worst legal bot\'s own time (6 s a play) opposite the slow one is not rejected, and the slow one is', async () => {
    const { out } = await round([ticks(1000, 70, 30)]);
    const s = (out.ends[0] as { stops: { callMs: number[] }[] }).stops[0];
    expect(s.callMs[0]).toBeGreaterThan(12_000);
    expect(s.callMs[1]).toBeGreaterThanOrEqual(5_900);
    expect(s.callMs[1]).toBeLessThan(12_000);
    expect([...out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
  });

  it('(ii): two stubs of 10 s each, void twice, reject neither; the match stays void and logged', async () => {
    const { out, plays, lines } = await round([ticks(1000, 50, 50)]);
    expect(plays).toBe(2);
    expect(out.ends[0].kind).toBe('void');
    expect(out.rejected.size).toBe(0);
    expect(lines.filter((l) => l.includes('void'))).toHaveLength(2);
  });

  it('(iii): one tick over the bound, every call under 5 s: stopped at the bound, void, played again, void again and rejected', async () => {
    const play = [...ticks(10, 2, 2), [0, 'tick', 4_000] as Call, ...ticks(10, 2, 2).slice(2)];
    const { out } = await round([play]);
    const stops = (out.ends[0] as { stops: { reason: string; wallMs: number; running: number | null }[] }).stops;
    expect(stops.map((s) => s.reason)).toEqual(['tick-bound', 'tick-bound']);
    // Stopped at the bound, not at the backstop or the call's end.
    expect(stops[0].wallMs).toBeLessThan(10 + 40 + 101);
    expect([...out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
  });

  it('(iii): a stub over the bound in the first play only gets the second play\'s result, and no one is rejected', async () => {
    const { out, plays } = await round([[...ticks(5, 2, 2), [1, 'tick', 300]], ticks(5, 2, 2)]);
    expect(plays).toBe(2);
    expect(out.ends[0]).toMatchObject({ kind: 'result', plays: 2 });
    expect(out.rejected.size).toBe(0);
  });

  it('(iii): a load over loadBoundMs is rejected the same way', async () => {
    const { out } = await round([[[0, 'load', 5], [1, 'load', 2_500]]]);
    const stops = (out.ends[0] as { stops: { reason: string; running: number | null }[] }).stops;
    expect(stops.map((s) => [s.reason, s.running])).toEqual([['load-bound', 1], ['load-bound', 1]]);
    expect([...out.rejected]).toEqual([['B', TIME_LIMIT_REASON]]);
  });

  it('(iii): a bot at the worst legal tick\'s time opposite one over the bound is not rejected', async () => {
    // B ticks at 25 ms (AC-59's largest legal tick at 0.5 CPU); A goes over the bound on its 50th tick.
    const play = [...ticks(49, 2, 25), [0, 'tick', 150] as Call];
    const { out } = await round([play]);
    expect([...out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
  });

  it('a play that ends inside every limit gives its own outcome, with each bot\'s call time and longest tick', () => {
    const r = stubPlay(ticks(100, 3, 7));
    expect(r.kind).toBe('done');
    if (r.kind !== 'done') return;
    expect(r.callMs).toEqual([305, 705]);
    expect(r.longestTickMs).toEqual([3, 7]);
  });

  it('rejectedBy: (i) in the second play; (ii) and (iii) only in both plays', () => {
    const stop = (c: Partial<Record<'single' | 'sum' | 'bound', boolean>>[]) => ({ reason: 'backstop' as const, running: null, callMs: [0, 0] as [number, number], runningMs: 0, wallMs: 0, counted: c.map((x) => ({ single: false, sum: false, bound: false, ...x })) as never });
    expect(rejectedBy(stop([{}, {}]), stop([{ single: true }, {}]))).toEqual([true, false]);
    expect(rejectedBy(stop([{ sum: true }, {}]), stop([{}, { sum: true }]))).toEqual([false, false]);
    expect(rejectedBy(stop([{}, { sum: true }]), stop([{}, { sum: true }]))).toEqual([false, true]);
    expect(rejectedBy(stop([{ bound: true }, {}]), stop([{}, {}]))).toEqual([false, false]);
  });

  it('the watch reads the thread\'s clock: the running call counts in the sums, and a stop between calls counts no one as running', () => {
    const w = new Watch(TIME_RULES);
    w.start(0);
    w.observe(1, 'tick', 100, [1_000, 11_950], [5, 9]);
    expect(w.callMs(200)).toEqual([1_000, 12_050]);
    expect(w.check(150)).toBeNull();
    expect(w.check(201)).toMatchObject({ reason: 'tick-bound', running: 1, counted: [{ sum: false, bound: false }, { sum: true, bound: true, single: false }] });
    w.observe(null, 'tick', 0, [1_000, 2_000], [5, 9]);
    expect(w.nextDeadline(500)).toBe(20_000);
    expect(w.check(20_000)).toMatchObject({ reason: 'backstop', running: null, counted: [{ single: false, sum: false, bound: false }, { single: false, sum: false, bound: false }] });
  });
});
