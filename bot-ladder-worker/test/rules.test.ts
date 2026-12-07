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
const NO_BOUND = { ...TIME_RULES, tickBoundMs: Infinity, loadBoundMs: Infinity, wallTickBoundMs: Infinity, wallLoadBoundMs: Infinity };

async function round(plays: Call[][], rules = TIME_RULES, clock: 'cpu' | 'wall' = 'cpu') {
  const play = scripted(plays, rules, clock);
  const lines: string[] = [];
  const out = await runRound([MATCH], { play, log: (l) => lines.push(l) });
  return { out, plays: play.count(), lines };
}

describe('AC-46: only deterministic limits decide a match; the wall clock voids, replays once, then rejects', () => {
  it('the constants: a 20 s backstop, (i) 5 s in one call, (ii) 12 s summed, (iii) 100 ms of CPU a tick and 100 ms times fuelAtLoad a load; the wall-clock fallback 250 ms (CR-17); (iv) 3.5 s of CPU summed, 8 s of wall time on the fallback (CR-19)', () => {
    expect(TIME_RULES).toMatchObject({ backstopMs: 20_000, singleCallMs: 5_000, sumMs: 12_000, tickBoundMs: 100, loadBoundMs: 2_000, wallTickBoundMs: 250, wallLoadBoundMs: 5_000, sumCpuBoundMs: 3_500, sumWallBoundMs: 8_000 });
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
    // B is a legal bot: 30 ms of wall time a tick, 5 ms of it on a CPU (CR-19: under sumCpuBoundMs).
    const { out } = await round([ticks(1000, 90, 30, 90, 5)]);
    expect(out.ends[0].kind).toBe('void');
    expect([...out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
  });

  it('(ii): the worst legal bot\'s own time (6 s a play) opposite the slow one is not rejected, and the slow one is', async () => {
    const { out } = await round([ticks(1000, 70, 30, 70, 5)]);
    const s = (out.ends[0] as { stops: { callMs: number[] }[] }).stops[0];
    expect(s.callMs[0]).toBeGreaterThan(12_000);
    expect(s.callMs[1]).toBeGreaterThanOrEqual(5_900);
    expect(s.callMs[1]).toBeLessThan(12_000);
    expect([...out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
  });

  // CR-19 replaces S3-4's "two stubs of 10 s each, void twice, reject neither": that pair is now rejected by (iv) when
  // the 10 s are their own CPU time, and kept when the host's slowness made them (wall time high, CPU time low).
  it('(iv) CR-19: two stubs whose own CPU time is over sumCpuBoundMs in both plays (10 s each), void twice, both rejected', async () => {
    const { out, plays, lines } = await round([ticks(1000, 50, 50)]);
    expect(plays).toBe(2);
    expect(out.ends[0].kind).toBe('void');
    const stops = (out.ends[0] as { stops: { reason: string; counted: { cpuSum: boolean; sum: boolean }[]; cpuMs: number[] }[] }).stops;
    for (const st of stops) {
      expect(st.reason).toBe('backstop');
      expect(st.counted.map((c) => [c.cpuSum, c.sum])).toEqual([[true, false], [true, false]]);
      expect(st.cpuMs[0]).toBeGreaterThan(TIME_RULES.sumCpuBoundMs);
    }
    expect([...out.rejected].sort()).toEqual([['A', TIME_LIMIT_REASON], ['B', TIME_LIMIT_REASON]]);
    expect(lines.filter((l) => l.includes('void'))).toHaveLength(2);
    expect(lines.find((l) => l.includes('void again'))).toMatch(/ms of CPU \(bound on the thread's CPU time\)/);
  });
  it('(iv) CR-19: a stub at the worst legal bot\'s CPU time (1.2 s a play) opposite one over the bound: only the second is rejected', async () => {
    // B: 10 ms of wall time a tick, 1.2 ms of CPU (a legal bot slowed by the quota); A: 10 ms on a CPU.
    const { out } = await round([ticks(1000, 10, 10, 10, 1.2)]);
    const stops = (out.ends[0] as { stops: { counted: { cpuSum: boolean }[] }[] }).stops;
    expect(stops.map((st) => st.counted.map((c) => c.cpuSum))).toEqual([[true, false], [true, false]]);
    expect([...out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
  });
  it('(iv) CR-19: two stubs at the worst legal bot\'s CPU time whose plays reach the backstop because the host is slow (wall time high, CPU time low): void twice, neither rejected', async () => {
    const { out, plays } = await round([ticks(1000, 10, 10, 1.2, 1.2)]);
    expect(plays).toBe(2);
    expect(out.ends[0].kind).toBe('void');
    expect(out.rejected.size).toBe(0);
  });
  it('(iv) CR-19: counted by (iii) in one play and by (iv) in the other: rejected, in either order; (iv) in one play only rejects no one', async () => {
    const bound: Call[] = [...ticks(5, 2, 2), [0, 'tick', 400]];
    const heavy = ticks(1000, 10, 10, 10, 1.2);
    for (const plays of [[bound, heavy], [heavy, bound]]) expect([...(await round(plays)).out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
    expect((await round([heavy, ticks(1000, 10, 10, 1.2, 1.2)])).out.rejected.size).toBe(0);
  });
  it('(iv) CR-19: the call running at the kill counts when its CPU time can be read; on the wall clock (iv) reads 8 s of the bot\'s own calls', async () => {
    // A: 2.4 s of CPU in finished calls (under the bound), then a call at a tenth of a CPU, killed at the backstop.
    const running: Call[] = [...ticks(240, 10, 1), [0, 'tick', 20_000, 2_000]];
    const big = { ...TIME_RULES, tickBoundMs: Infinity };
    const st = (stubPlay(running, big) as { stop: { counted: { cpuSum: boolean }[]; cpuMs: number[] } }).stop;
    expect(st.cpuMs[0]).toBeGreaterThan(TIME_RULES.sumCpuBoundMs);
    expect(st.counted.map((c) => c.cpuSum)).toEqual([true, false]);
    // The wall clock: 8 s of its own calls (under (ii)'s 12 s) is counted; 7 s is not.
    const wall = (a: number) => stubPlay(ticks(1000, a, 20 - a, 0, 0), NO_BOUND, 'wall') as { stop: { counted: { cpuSum: boolean; sum: boolean }[]; cpuMs: null } };
    expect(wall(9).stop.counted.map((c) => [c.cpuSum, c.sum])).toEqual([[true, false], [true, false]]);
    expect(wall(7).stop.counted.map((c) => c.cpuSum)).toEqual([false, true]);
    expect(wall(7).stop.cpuMs).toBeNull();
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

  it('rejectedBy: (i) in the second play; (ii) or (iii) in both plays, the same rule or (CR-17) one in each', () => {
    const stop = (c: Partial<Record<'single' | 'sum' | 'bound' | 'cpuSum', boolean>>[]) => ({ reason: 'backstop' as const, running: null, callMs: [0, 0] as [number, number], runningMs: 0, runningCpuMs: null, clock: 'cpu' as const, cpuMs: null, wallMs: 0, counted: c.map((x) => ({ single: false, sum: false, bound: false, cpuSum: false, ...x })) as never });
    expect(rejectedBy(stop([{}, {}]), stop([{ single: true }, {}]))).toEqual([true, false]);
    expect(rejectedBy(stop([{ single: true }, {}]), stop([{}, {}]))).toEqual([false, false]);
    expect(rejectedBy(stop([{ sum: true }, {}]), stop([{}, { sum: true }]))).toEqual([false, false]);
    expect(rejectedBy(stop([{}, { sum: true }]), stop([{}, { sum: true }]))).toEqual([false, true]);
    expect(rejectedBy(stop([{ bound: true }, {}]), stop([{}, {}]))).toEqual([false, false]);
    expect(rejectedBy(stop([{ bound: true }, {}]), stop([{ bound: true }, {}]))).toEqual([true, false]);
    // CR-17's mixed case, both orders; and each rule in one play only, still no one.
    expect(rejectedBy(stop([{ bound: true }, {}]), stop([{ sum: true }, {}]))).toEqual([true, false]);
    expect(rejectedBy(stop([{}, { sum: true }]), stop([{}, { bound: true }]))).toEqual([false, true]);
    expect(rejectedBy(stop([{ bound: true }, {}]), stop([{}, { sum: true }]))).toEqual([false, false]);
    // CR-19's (iv): in both plays, or with (ii) or (iii) in the other; once alone, no one.
    expect(rejectedBy(stop([{ cpuSum: true }, { cpuSum: true }]), stop([{ cpuSum: true }, { cpuSum: true }]))).toEqual([true, true]);
    expect(rejectedBy(stop([{ bound: true }, {}]), stop([{ cpuSum: true }, {}]))).toEqual([true, false]);
    expect(rejectedBy(stop([{}, { cpuSum: true }]), stop([{}, { sum: true }]))).toEqual([false, true]);
    expect(rejectedBy(stop([{ cpuSum: true }, {}]), stop([{}, {}]))).toEqual([false, false]);
  });

  it('the watch reads the thread\'s clock: the running call counts in the sums, and a stop between calls counts no one as running', () => {
    const w = new Watch(TIME_RULES);
    w.start(0);
    w.observe(1, 'tick', 100, [1_000, 11_950], [5, 9], 40, [2, 3]);
    expect(w.callMs(200)).toEqual([1_000, 12_050]);
    expect(w.check(150, 90)).toBeNull();
    expect(w.check(201, 141)).toMatchObject({ reason: 'tick-bound', running: 1, runningCpuMs: 101, clock: 'cpu', counted: [{ sum: false, bound: false }, { sum: true, bound: true, single: false }] });
    // A reading that failed (the thread has gone) checks no bound at that poll.
    expect(w.check(5_000, null)).toBeNull();
    w.observe(null, 'tick', 0, [1_000, 2_000], [5, 9], 0, [2, 3]);
    expect(w.nextDeadline(500)).toBe(20_000);
    expect(w.check(20_000, null)).toMatchObject({ reason: 'backstop', running: null, runningCpuMs: null, counted: [{ single: false, sum: false, bound: false }, { single: false, sum: false, bound: false }] });
    expect(w.longestCpu).toEqual([2, 3]);
  });
});

describe('CR-17: AC-46 (iii) on the CPU time of the bot\'s own thread, the wall clock only as a fallback, and the mixed case', () => {
  // At 0.5 CPU Docker pauses the container when a period's quota runs out: a legal tick of 4 ms of CPU has taken 55 to
  // 90 ms of wall time in the hub's image (D-73), and a pause can be longer when other threads ran first.
  it('a legal bot paused by the quota (4 ms of CPU, 90 ms of wall time a tick, one tick of 300 ms) is never stopped; its longest tick is recorded in both clocks', () => {
    const play: Call[] = [[0, 'load', 5], [1, 'load', 5]];
    for (let i = 0; i < 100; i++) play.push([0, 'tick', 90, 4], [1, 'tick', 2]);
    play.push([0, 'tick', 300, 4]);
    const r = stubPlay(play);
    expect(r.kind).toBe('done');
    if (r.kind !== 'done') return;
    expect(r.longestTickCpuMs).toEqual([4, 2]);
    expect(r.longestTickMs).toEqual([300, 2]);
  });
  it('on the CPU clock a tick is stopped when its CPU time passes 100 ms, however short or long its wall time', () => {
    const fast = stubPlay([[0, 'load', 5], [1, 'load', 5], [0, 'tick', 150]]);
    expect(fast).toMatchObject({ kind: 'void', stop: { reason: 'tick-bound', running: 0, clock: 'cpu' } });
    expect((fast as { stop: { runningCpuMs: number } }).stop.runningCpuMs).toBeCloseTo(100, 3);
    // Half its wall time on a CPU: stopped at 200 ms of wall time, 100 of CPU.
    const paused = stubPlay([[0, 'load', 5], [1, 'load', 5], [0, 'tick', 1_000, 500]]);
    expect(paused).toMatchObject({ kind: 'void', stop: { reason: 'tick-bound', clock: 'cpu' } });
    expect((paused as { stop: { runningMs: number } }).stop.runningMs).toBeCloseTo(200, 3);
    // A load: 2,000 ms of CPU.
    expect(stubPlay([[0, 'load', 3_000, 2_100]])).toMatchObject({ kind: 'void', stop: { reason: 'load-bound', clock: 'cpu' } });
    expect(stubPlay([[0, 'load', 3_000, 1_900], [1, 'load', 5]])).toMatchObject({ kind: 'done' });
  });
  it('on the wall-clock fallback the bound is 250 ms: a tick of 200 ms of wall time is not stopped, one of 260 ms is', () => {
    expect(stubPlay([[0, 'load', 5], [1, 'load', 5], [0, 'tick', 200]], TIME_RULES, 'wall')).toMatchObject({ kind: 'done', longestTickCpuMs: null });
    const r = stubPlay([[0, 'load', 5], [1, 'load', 5], [0, 'tick', 260, 4]], TIME_RULES, 'wall');
    expect(r).toMatchObject({ kind: 'void', stop: { reason: 'tick-bound', clock: 'wall', runningCpuMs: null } });
    expect((r as { stop: { runningMs: number } }).stop.runningMs).toBeCloseTo(250, 3);
    expect(stubPlay([[0, 'load', 5_100, 10]], TIME_RULES, 'wall')).toMatchObject({ kind: 'void', stop: { reason: 'load-bound', clock: 'wall' } });
  });
  it('the mixed case: a stub stopped by (iii) in one play and by the backstop with (ii) counted in the other is rejected, in either order', async () => {
    const bound: Call[] = [...ticks(5, 2, 2), [0, 'tick', 400]];
    const slow = ticks(1000, 90, 30);
    for (const plays of [[bound, slow], [slow, bound]]) {
      const { out } = await round(plays);
      const stops = (out.ends[0] as { stops: { reason: string }[] }).stops;
      expect(stops.map((x) => x.reason).sort()).toEqual(['backstop', 'tick-bound']);
      expect([...out.rejected]).toEqual([['A', TIME_LIMIT_REASON]]);
    }
  });
  it('the mixed case\'s nearest cases: (iii) in one play and a backstop where its calls did not pass 12 s rejects no one; (ii) for one bot and (iii) for the other rejects no one', async () => {
    const bound: Call[] = [...ticks(5, 2, 2), [0, 'tick', 400]];
    expect((await round([bound, ticks(1000, 50, 50, 1, 1)])).out.rejected.size).toBe(0);
    const boundB: Call[] = [...ticks(5, 2, 2), [1, 'tick', 400]];
    expect((await round([boundB, ticks(1000, 90, 30, 90, 1)])).out.rejected.size).toBe(0);
  });
});

describe('CR-21 (D-119): a round with onEnd keeps no match\'s end', () => {
  /** The engine's collector, for a test that a dropped replay is freed: vitest.config.ts starts the workers with --expose-gc. */
  const collect = () => {
    const gc = (globalThis as { gc?: () => void }).gc;
    if (!gc) throw new Error('run with --expose-gc (vitest.config.ts)');
    gc();
  };
  const tick = () => new Promise<void>((r) => setImmediate(r));
  const matches = (n: number): RoundMatch[] => Array.from({ length: n }, (_, i) => ({ ...MATCH, id: `m${i}` }));

  it('hands each end to onEnd and keeps none: the earlier matches\' replays are freed while the round still runs', async () => {
    const refs: WeakRef<object>[] = [];
    const play = (async () => {
      await tick();
      // A replay of about 1 MB, as a long match's is.
      const outcome = { kind: 'replay', replay: { ticks: Array.from({ length: 30_000 }, (_, t) => [t, 'move']), result: { winner: 'a' } }, final: { units: new Array(1000).fill(0) } };
      refs.push(new WeakRef(outcome));
      return { kind: 'done', outcome, callMs: [1, 1], longestTickMs: [1, 1], longestTickCpuMs: [1, 1], wallMs: 2 };
    }) as unknown as Parameters<typeof runRound>[1]['play'];
    let seen = 0;
    let freedMidway = -1;
    const out = await runRound(matches(12), {
      play,
      onEnd: async () => {
        seen++;
        if (seen === 10) {
          await tick();
          collect();
          freedMidway = refs.slice(0, 9).filter((r) => r.deref() === undefined).length;
        }
      },
    });
    expect(seen).toBe(12);
    expect(out).toMatchObject({ ends: [], stopped: false });
    // The first 9 matches' outcomes are gone by the 10th match's end.
    expect(freedMidway).toBe(9);
  });

  it('the nearest case the old code got right: with no onEnd (the mount\'s askRound) every end is kept and returned', async () => {
    const out = await runRound(matches(3), { play: scripted([ticks(3, 1, 1)]) });
    expect(out.ends.map((e) => [e.id, e.kind])).toEqual([['m0', 'result'], ['m1', 'result'], ['m2', 'result']]);
  });

  it('another form: a void match\'s end goes to onEnd after its second play, and is not kept either', async () => {
    const got: string[] = [];
    const over: Call[] = [...ticks(5, 2, 2), [0, 'tick', 400]];
    const out = await runRound(matches(2), { play: scripted([ticks(3, 1, 1), over, over]), onEnd: async (e) => void got.push(`${e.id} ${e.kind}`) });
    expect(got).toEqual(['m0 result', 'm1 void']);
    expect(out.ends).toEqual([]);
    expect(out.rejected.get('A')).toBe(TIME_LIMIT_REASON);
  });
});
