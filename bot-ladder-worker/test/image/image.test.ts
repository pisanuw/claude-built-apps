/**
 * The mount in the hub's image at 0.5 CPU and 512 MB (Bot Ladder CR-16, AC-48): AC-41's allow-list and host probe,
 * AC-40's hostile and memory bots with R1.F1-1's, AC-89's three bots within 12 seconds, AC-97's kinds and AC-46
 * (iii)'s forms with the hub's own 100 ms bound of CPU time (CR-17), AC-42's R1.F1-1 runs, AC-99 (g)'s pair, and (M4) AC-59's
 * sample with the worst legal matches of R3b.1-6 (3) and CR-21's round with large replays. Each suite runs in a
 * container of its own (harness.ts), with the hub's env from target.yml; the numbers it prints go to
 * build/DECISIONS.md. CR-21's round waits 2 s after each match's end to read the memory, as AC-59 asks (D-128).
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runProbe } from './harness.ts';

type Line = Record<string, unknown> & { case: string };
const show = (suite: string, lines: Line[], ms: number) => console.log(`${suite} (${ms} ms):\n${lines.map((l) => '  ' + JSON.stringify(l).slice(0, 400)).join('\n')}`);
const REASON = 'stopped by the server\'s time limit';

describe('Bot Ladder\'s mount in the hub\'s image, at 0.5 CPU and 512 MB', () => {
  it('AC-41: AC-10\'s allow-list test passes in the image, and a bot that reaches for the host finds nothing and starts no process', async () => {
    const { lines, ms } = await runProbe('ac41');
    show('ac41', lines as Line[], ms);
    const checks = lines.filter((l) => l.case === 'ac10' || l.case === 'ac10-load');
    expect(checks.length).toBeGreaterThan(25);
    for (const l of checks) expect(l.got, String(l.expr ?? l.source)).toEqual(l.want);
    const host = lines.find((l) => l.case === 'host-probe')!;
    expect(host).toMatchObject({ log: 'none', kind: 'done', outcome: 'replay' });
    expect(host.procsMost).toBe(host.procsBefore);
    expect(host.procsAfter).toBe(host.procsBefore);
  });

  it('AC-40 and R1.F1-1: the hostile bots forfeit within 20 seconds, the memory bots end out of memory within 100 MB, and the self-test passes', async () => {
    const { lines, ms } = await runProbe('ac40');
    show('ac40', lines as Line[], ms);
    const hostile = lines.filter((l) => l.case === 'hostile');
    expect(hostile).toHaveLength(4);
    for (const l of hostile) {
      expect(l.result, String(l.what)).toMatchObject({ winner: 'b', reason: 'forfeit', forfeit: 'a' });
      expect(l.ms as number, String(l.what)).toBeLessThan(20_000);
    }
    const grow = lines.filter((l) => l.case === 'grow');
    expect(grow).toHaveLength(3);
    for (const l of grow) {
      expect(l.result, String(l.what)).toMatchObject({ forfeit: 'a', forfeitReason: 'memory' });
      expect(l.overStartMb as number, String(l.what)).toBeLessThan(100);
    }
    // AC-42 (CR-17): R1.F1-1's call runs on past its fuel for about 100 ms of wall time at 0.5 CPU, much of it the
    // quota's pause. With AC-46 (iii) on the thread's CPU time it forfeits by the fuel in every one of five runs and is
    // never void (D-73 allowed a void at the wall-clock bound).
    const r1 = lines.filter((l) => l.case === 'r1f11');
    expect(r1).toHaveLength(5);
    for (const l of r1) {
      expect(l, `run ${String(l.run)}`).toMatchObject({ kind: 'done', result: { forfeit: 'a', forfeitReason: 'fuel', ticks: 0 } });
      expect(l.ms as number).toBeLessThan(20_000);
    }
    // Its load forms (R3b.1-6 (4)): a load error "fuel", or a void at the load's bound.
    const loads = lines.filter((l) => l.case === 'r1f11-load');
    expect(loads).toHaveLength(2);
    for (const l of loads) {
      if (l.kind === 'void') expect(l.stop, String(l.what)).toBe('load-bound');
      else expect(l, String(l.what)).toMatchObject({ outcome: 'load-error', status: 'fuel' });
      expect(l.ms as number, String(l.what)).toBeLessThan(20_000);
    }
    // R4.2-3 (D-123): the loader in the image: the bot that throws off Open field fails on Corridor and loads on Open
    // field; R1.F1-1's loads fail by the fuel, or are unknown (null) when stopped at the load's bound.
    const loader = lines.filter((l) => l.case === 'loader');
    expect(loader.map((l) => [l.what, l.got])).toEqual(expect.arrayContaining([['dodger on corridor', { ok: false, status: 'error' }], ['dodger on open-field', { ok: true }]]));
    for (const l of loader.filter((x) => String(x.what).startsWith('R1.F1-1'))) {
      if (l.got !== null) expect(l.got, String(l.what)).toEqual({ ok: false, status: 'fuel' });
      expect(l.ms as number, String(l.what)).toBeLessThan(20_000);
    }
    expect(lines.find((l) => l.case === 'self-test')).toMatchObject({ ok: true, detail: 'one tick played', clock: 'cpu' });
  });

  it('AC-89 (the hub\'s half): each of the three bots forfeits by the fuel, its match within 12 seconds', async () => {
    const { lines, ms } = await runProbe('ac89');
    show('ac89', lines as Line[], ms);
    expect(lines).toHaveLength(3);
    for (const l of lines) {
      if (l.outcome === 'load-error') expect(l.status).toBe('fuel');
      else expect(l.result, String(l.what)).toMatchObject({ forfeit: 'a', forfeitReason: 'fuel' });
      expect(l.ms as number, String(l.what)).toBeLessThan(12_000);
    }
  });

  it('AC-97 and AC-46 (iii): each kind ends in a result or rejected; the rope, the key loop, the throws in a deep stack and a built-in with its charge off are rejected after two voids, each play stopped within the bound plus 2 seconds; the house bots are not rejected', async () => {
    const { lines, ms } = await runProbe('ac97');
    show('ac97', lines as Line[], ms);
    const kinds = lines.filter((l) => l.case === 'ac97') as (Line & { end: string; stops?: { reason: string; running: number; runningMs: number; wallMs: number }[]; rejected: [string, string][]; bound: number })[];
    expect(kinds).toHaveLength(5);
    for (const l of kinds) {
      expect(l.end === 'result' || (l.end === 'void' && l.rejected.length === 1), String(l.what)).toBe(true);
      for (const s of l.stops ?? []) expect(s.wallMs, String(l.what)).toBeLessThan(20_000 + 2_000);
    }
    for (const l of kinds.filter((k) => k.what !== 'a throw from a recursion 600 frames deep')) {
      expect(l.end, String(l.what)).toBe('void');
      expect(l.stops, String(l.what)).toHaveLength(2);
      for (const s of l.stops!) {
        expect(s, String(l.what)).toMatchObject({ reason: 'tick-bound', running: 0 });
        expect(s.runningMs, String(l.what)).toBeLessThan(l.bound + 2_000);
      }
      expect(l.rejected, String(l.what)).toEqual([['mine', REASON]]);
    }
    expect(lines.find((l) => l.case === 'house')).toMatchObject({ ends: ['result', 'result', 'result'], rejected: [] });
    // CR-17: the rope a few reads a tick holds its play past the backstop with every tick under the bound: void twice,
    // then rejected by (ii), or by the mixed case if one play was stopped at the bound.
    const hold = lines.find((l) => l.case === 'ac97-hold') as Line & { end: string; stops: { reason: string; counted: { sum: boolean; bound: boolean }; wallMs: number }[]; rejected: [string, string][] };
    expect(hold.end).toBe('void');
    expect(hold.stops).toHaveLength(2);
    expect(hold.stops.some((x) => x.reason === 'backstop')).toBe(true);
    for (const x of hold.stops) {
      expect(x.counted.sum || x.counted.bound).toBe(true);
      expect(x.wallMs).toBeLessThan(20_000 + 2_000);
    }
    expect(hold.rejected).toEqual([['mine', REASON]]);
  });

  it('AC-59 (M4), R3b.1-6 (3), S3-2: 30 house matches average at most 4 s; 10 worst legal matches within 15 s, read with the sample run alone (CR-24); no one rejected or voided under any of AC-46\'s rules; the largest tick of any bot, (g)\'s pair included, at most 25 ms of its thread\'s CPU time; at most 100 MB of extra resident memory; the container\'s memory at each release of the lock recorded (S3-2)', async () => {
    type M = Line & { end: string; ms: number; result: { winner: string; reason: string; ticks: number; overBudget: number[] }; worst?: { over: number[]; minUnits: number[]; meanFuel: number; ticks: number }; callMs: number[]; longestTickMs: number[]; longestTickCpuMs: number[] | null };
    const { lines, ms } = await runProbe('ac59', { timeoutMs: 1_200_000 });
    show('ac59', lines as Line[], ms);
    const of = (c: string) => lines.filter((l) => l.case === c) as M[];
    const house = of('house');
    expect(house).toHaveLength(30);
    for (const l of house) expect(l.end, String(l.id)).toBe('result');
    const mean = house.reduce((t, l) => t + l.ms, 0) / house.length;
    console.log(`AC-59: the 30 house matches' mean ${mean.toFixed(0)} ms, longest ${Math.max(...house.map((l) => l.ms))} ms`);
    expect(mean).toBeLessThanOrEqual(4_000);
    const worst = of('worst');
    expect(worst).toHaveLength(7);
    for (const l of worst) {
      expect(l, String(l.id)).toMatchObject({ end: 'result', result: { ticks: 3000, reason: 'cap', overBudget: [0, 0] } });
      // AC-39 (e): 40 units a side throughout, 95 to 99% of the fuel a call.
      expect(l.worst!.minUnits, String(l.id)).toEqual([40, 40]);
      expect(l.worst!.meanFuel).toBeGreaterThanOrEqual(0.95);
      expect(l.worst!.meanFuel).toBeLessThanOrEqual(0.99);
    }
    const ac89 = of('ac89');
    expect(ac89).toHaveLength(3);
    for (const l of ac89) expect(l, String(l.what)).toMatchObject({ end: 'result', result: { winner: 'b', reason: 'forfeit' } });
    for (const l of [...worst, ...ac89]) expect(l.ms, String(l.id)).toBeLessThan(15_000);
    // AC-99 (g)'s pair: held to the backstop and (ii), not to the 15 s.
    const g = of('g')[0];
    expect(g).toMatchObject({ end: 'result', result: { ticks: 3000, reason: 'cap', overBudget: [0, 0] } });
    expect(g.ms).toBeLessThan(20_000);
    for (const c of g.callMs) expect(c).toBeLessThan(12_000);
    // R3b.1-6 (3): no one rejected, and no match void, under any of (i), (ii) and (iii), in any of the four groups.
    for (const r of lines.filter((l) => String(l.case).endsWith('-round'))) expect(r, String(r.case)).toMatchObject({ rejected: [], stopped: false, voids: 0 });
    // CR-17: every bot's largest tick in the CPU time of its thread, (g)'s pair included; the wall clock beside it.
    const all = [...house, ...worst, ...ac89.filter((l) => l.result.ticks > 0), g];
    for (const l of all) {
      expect(l.longestTickCpuMs, String(l.id)).not.toBeNull();
      for (const t of l.longestTickCpuMs!) expect(t, String(l.id)).toBeLessThanOrEqual(25);
    }
    const cpuMax = Math.max(...all.flatMap((l) => l.longestTickCpuMs!));
    const wallMax = Math.max(...all.flatMap((l) => l.longestTickMs));
    console.log(`AC-59: the largest tick, ${cpuMax} ms of its thread's CPU time; the longest on the wall clock, ${wallMax} ms (for information)`);
    const mem = lines.find((l) => l.case === 'memory') as Line & { extraRssMb: number; highestReleaseOverIdleMb: number | null; highestReleaseRssOverIdleMb: number | null };
    console.log(`AC-59 memory: ${JSON.stringify(mem)}`);
    expect(mem.extraRssMb).toBeLessThanOrEqual(100);
    // S3-2 (Senior's open item for AC-59's memory): the container's memory after each match, against its idle value
    // after the mount's self-test, is recorded, not asserted: four runs read 28.1, 33.6, 28.2 and 30.9 MB above idle
    // against its 30 MB, the highest during the 40-unit worst matches (D-109, for Manager).
    expect(mem.highestReleaseOverIdleMb).not.toBeNull();
  }, 1_300_000);

  it('AC-59 (CR-21): a round of 60 matches with large replays (42 with the spammer fixture) through runLadderRound, with the hub\'s target.yml env: no growth (the mean of the last 10 readings at most 10 MB above readings 11 to 20) and the highest reading at most 40 MB above readings 11 to 20, at each release of the lock and 2 s after each match\'s end; each replay over 100 KB sent as its mark', async () => {
    type R = { mb: number; anonMb: number; heapMb: number };
    const { lines, ms } = await runProbe('round', { timeoutMs: 2_400_000 });
    show('round', lines as Line[], ms);
    // Every reading in full, for the record (build/m4-memory/), when ROUND_OUT names a file.
    if (process.env.ROUND_OUT) writeFileSync(process.env.ROUND_OUT, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    expect(lines.find((l) => l.case === 'round-self-test')).toMatchObject({ ok: true });
    const matches = lines.filter((l) => l.case === 'round-match') as (Line & { spammer: boolean; replayBytes: number; mark: number | null; ms: number; ticks: number })[];
    const end = lines.find((l) => l.case === 'round-end') as Line & { status: string; done: number; total: number; idle: R[]; releases: R[]; after2s: R[]; arena: string | null };
    expect(end).toMatchObject({ status: 'done', done: 60, total: 60 });
    expect(end.arena).toBe(process.env.HUB_ENV_LEAVE_OUT?.includes('MALLOC_ARENA_MAX') ? null : '2');
    expect(matches).toHaveLength(60);
    expect(matches.filter((m) => m.spammer).length).toBeGreaterThanOrEqual(24);
    // AC-88 (CR-20) in the image: what the hub sends for a replay is at most 100 KB, the mark for every larger one.
    for (const m of matches) expect(m.replayBytes).toBeLessThanOrEqual(102_400);
    expect(matches.filter((m) => m.mark !== null).length).toBeGreaterThanOrEqual(24);
    for (const m of matches.filter((x) => x.mark !== null)) expect(m.mark!).toBeGreaterThan(102_400);
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const idle = mean(end.idle.map((r) => r.mb));
    for (const [series, rs] of [['at each release', end.releases], ['2 s after each end', end.after2s]] as const) {
      expect(rs, series).toHaveLength(60);
      const mb = rs.map((r) => r.mb);
      const plateau = mean(mb.slice(10, 20));
      const growth = mean(mb.slice(-10)) - plateau;
      const high = Math.max(...mb) - plateau;
      const anon = rs.map((r) => r.anonMb);
      console.log(`CR-21 ${series}: readings 11-20 ${plateau.toFixed(1)} MB; last 10 ${(growth >= 0 ? '+' : '') + growth.toFixed(1)} MB; highest ${(high >= 0 ? '+' : '') + high.toFixed(1)} MB above 11-20; idle ${end.idle.map((r) => r.mb).join(', ')} MB, highest ${(Math.max(...mb) - idle).toFixed(1)} MB above the idle mean (the option's bound, 40, for information); anonymous: 11-20 ${mean(anon.slice(10, 20)).toFixed(1)}, last 10 ${mean(anon.slice(-10)).toFixed(1)}, highest ${Math.max(...anon).toFixed(1)}; arena ${end.arena}`);
      expect(growth, series).toBeLessThanOrEqual(10);
      expect(high, series).toBeLessThanOrEqual(40);
    }
  }, 2_500_000);

  it('AC-97 and AC-46 (iv) (CR-19): R3b.3-1\'s pairs, two copies each, are void twice at the backstop and both bots rejected; AC-99 (g)\'s pair and house matches are not; each bot\'s CPU time in each play is printed', async () => {
    type P = Line & { end: string; stops: { reason: string; cpuMs: number[] | null; counted: { cpuSum: boolean }[] }[] | undefined; rejected: [string, string][]; sumCpuBoundMs: number };
    const { lines, ms } = await runProbe('cr19', { timeoutMs: 1_200_000 });
    show('cr19', lines as Line[], ms);
    const pairs = lines.filter((l) => l.case === 'cr19-pair') as P[];
    expect(pairs).toHaveLength(8);
    for (const p of pairs) {
      expect(p.end, String(p.what)).toBe('void');
      expect(p.stops, String(p.what)).toHaveLength(2);
      for (const s of p.stops!) {
        expect(s.reason).toBe('backstop');
        for (const c of s.cpuMs!) expect(c, String(p.what)).toBeGreaterThan(p.sumCpuBoundMs);
      }
      expect(p.rejected.map((r) => r[0]).sort(), String(p.what)).toEqual(['A', 'B']);
    }
    const legal = lines.filter((l) => l.case === 'cr19-legal') as (Line & { end: string; callCpuMs: number[] | null; rejected: unknown[] })[];
    expect(legal).toHaveLength(4);
    for (const l of legal) {
      expect(l.end, String(l.what)).toBe('result');
      expect(l.rejected).toEqual([]);
      for (const c of l.callCpuMs!) expect(c, String(l.what)).toBeLessThan(pairs[0].sumCpuBoundMs);
    }
  }, 1_300_000);

  it('R3b.F1-1 (D-93): 30 groups with dg on 600 characters against Idle ends in a result by the fuel, not a rejection; the pair on 300 is not void; the control without d plays to the cap', async () => {
    const { lines, ms } = await runProbe('f1');
    show('f1', lines as Line[], ms);
    const by = (w: string) => lines.find((l) => String(l.what).startsWith(w)) as Line & { end: string; result: Record<string, unknown>; rejected: unknown[] };
    expect(by('dg on 600')).toMatchObject({ end: 'result', result: { forfeit: 'a', forfeitReason: 'fuel' }, rejected: [] });
    expect(by('dg on 300')).toMatchObject({ end: 'result', result: { forfeitReason: 'fuel' }, rejected: [] });
    expect(by('g on 600')).toMatchObject({ end: 'result', result: { reason: 'cap', overBudget: [0, 0] }, rejected: [] });
  });

  it('AC-99 (g): the pair at 97% of its fuel on split(/,/) plays 3,000 ticks to a result inside the backstop, neither rejected under AC-46 (ii) or (iii), and no tick over 25 ms of its thread\'s CPU time', async () => {
    type G = Line & { wallMs: number; callMs: number[]; longestTickMs: number[]; longestTickCpuMs: number[] | null; sumMs: number; backstopMs: number };
    const { lines, ms } = await runProbe('ac99g');
    show('ac99g', lines as Line[], ms);
    const l = lines[0] as G;
    expect(l).toMatchObject({ kind: 'done', outcome: 'replay', result: { reason: 'cap', ticks: 3000, overBudget: [0, 0] } });
    expect(l.wallMs).toBeLessThan(l.backstopMs);
    for (const c of l.callMs) expect(c).toBeLessThan(l.sumMs);
    // CR-17: a quarter of AC-46 (iii)'s bound, 25 ms, in the CPU time of each bot's thread for the call (read in steps
    // of the kernel's scheduler tick). The wall-clock longest tick, the quota's pauses inside it, is printed beside it
    // for information (D-73, D-83, D-92). The same half CPU in periods of 10 ms is run and printed beside it.
    expect(l.longestTickCpuMs).not.toBeNull();
    for (const t of l.longestTickCpuMs!) expect(t).toBeLessThanOrEqual(25);
    const short = await runProbe('ac99g', { periodMs: 10 });
    show('ac99g, half a CPU in periods of 10 ms', short.lines as Line[], short.ms);
    expect(short.lines[0]).toMatchObject({ kind: 'done', result: { reason: 'cap', overBudget: [0, 0] } });
  });
});
