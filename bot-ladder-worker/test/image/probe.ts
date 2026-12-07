/**
 * Runs inside the hub's image (`node /probe/probe.ts <suite>`, test/image/harness.ts mounts this folder read-only):
 * the mount's own code at BL_ROOT (default /app, the image's layout) plays the bots of AC-40, AC-41, AC-89, AC-97,
 * AC-99 (g) and M4's AC-59 sample in worker threads with the hub's rules, at the container's 0.5 CPU and 512 MB, and prints one JSON line a
 * case. The host's test reads the lines and holds them to the criteria. Not in the image: it is mounted at run time.
 */
import fs from 'node:fs';
import type * as Core from '../../../bot-ladder/src/core/index.ts';
import type * as Runner from '../../src/runner.ts';
import type * as Round from '../../src/round.ts';
import type * as Limits from '../../src/limits.ts';
import type * as Interp from '../../src/interpreter.ts';
import type * as Mount from '../../src/mount.ts';
import type * as Ladder from '../../src/ladder.ts';
import type * as Db from '../../src/db.ts';
import type * as Lock from '../../src/lock.ts';
import { AC10_CHECKS, AC10_LOADS, HOST_PROBE } from './ac10-checks.ts';
import { AC97_BOTS, AC89_BOTS, CR19_PAIRS, F1_BOT, G_BOT, GROW, HOSTILE, R1F11, R1F11_LOADS, ROPE_HOLD, SPAMMER } from './bots.ts';
import { playWorst, WORST_BURN, worstBot } from './worst.ts';

const ROOT = process.env.BL_ROOT ?? '/app';
const core = (await import(`${ROOT}/bot-ladder/src/core/index.ts`)) as typeof Core;
const runner = (await import(`${ROOT}/bot-ladder-worker/src/runner.ts`)) as typeof Runner;
const round = (await import(`${ROOT}/bot-ladder-worker/src/round.ts`)) as typeof Round;
const limits = (await import(`${ROOT}/bot-ladder-worker/src/limits.ts`)) as typeof Limits;
const interp = (await import(`${ROOT}/bot-ladder-worker/src/interpreter.ts`)) as typeof Interp;
const mount = (await import(`${ROOT}/bot-ladder-worker/src/mount.ts`)) as typeof Mount;
const ladderMod = (await import(`${ROOT}/bot-ladder-worker/src/ladder.ts`)) as typeof Ladder;
const dbMod = (await import(`${ROOT}/bot-ladder-worker/src/db.ts`)) as typeof Db;
const lockMod = (await import(`${ROOT}/bot-ladder-worker/src/lock.ts`)) as typeof Lock;

const out = (o: Record<string, unknown>) => process.stdout.write(JSON.stringify(o) + '\n');
const house = (key: string): Core.BotSpec => {
  const b = core.houseBot(key)!;
  return { name: b.name, source: b.source, house: b.key };
};
const mine = (source: string): Core.BotSpec => ({ name: 'Your bot', source, house: null });
const spec = (a: Core.BotSpec, b: Core.BotSpec, mapId = 'open-field') => ({ mapId, seed: 1, keepLogs: false, a, b });
/** The processes of the container (its own pid namespace): the numbered entries of /proc. */
const procs = () => fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).length;
function result(r: Runner.PlayResult) {
  if (r.kind !== 'done') return { kind: r.kind, stop: r.kind === 'void' ? r.stop.reason : undefined, clock: r.kind === 'void' ? r.stop.clock : undefined, runningMs: r.kind === 'void' ? Math.round(r.stop.runningMs) : undefined, runningCpuMs: r.kind === 'void' && r.stop.runningCpuMs !== null ? Math.round(r.stop.runningCpuMs) : undefined, cpuMs: r.kind === 'void' ? r.stop.cpuMs?.map(Math.round) ?? null : undefined };
  const o = r.outcome;
  return { kind: 'done', outcome: o.kind, result: o.kind === 'replay' ? o.replay.result : undefined, status: o.kind === 'load-error' ? o.status : undefined, wallMs: Math.round(r.wallMs), callMs: r.callMs.map(Math.round), longestTickMs: r.longestTickMs.map((m) => +m.toFixed(1)), longestTickCpuMs: r.longestTickCpuMs?.map((m) => +m.toFixed(1)) ?? null, callCpuMs: r.callCpuMs?.map(Math.round) ?? null, clock: r.clock };
}

// The container's memory: cgroup v2's memory.current, or v1's memory.usage_in_bytes (Docker here mounts v1).
const cgroup = () => {
  for (const f of ['/sys/fs/cgroup/memory.current', '/sys/fs/cgroup/memory/memory.usage_in_bytes']) {
    try {
      return Number(fs.readFileSync(f, 'utf8').trim());
    } catch {
      // not this cgroup version
    }
  }
  return null;
};
// v1's memory.stat splits the usage: total_rss (anonymous memory) and total_cache (files read, reclaimable).
const cgroupRss = () => {
  try {
    const m = /^total_rss (\d+)$/m.exec(fs.readFileSync('/sys/fs/cgroup/memory/memory.stat', 'utf8'));
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
};
const MB = (n: number) => +(n / 1048576).toFixed(1);

const SUITES: Record<string, () => Promise<void>> = {
  async ac41() {
    const factory = interp.hubSandboxes();
    for (const [expr, want] of AC10_CHECKS) {
      const l = core.BotSandbox.load(await factory(), 'function onTick(view, api) {}', { seed: 1, side: 0, info: {} });
      if (!l.ok) throw new Error(JSON.stringify(l));
      const r = l.sandbox.evalForTest(expr);
      l.sandbox.dispose();
      out({ case: 'ac10', expr, got: r.ok ? JSON.parse(r.json) : { error: r }, want });
    }
    for (const [source, status] of AC10_LOADS) {
      const l = core.BotSandbox.load(await factory(), source, { seed: 1, side: 0, info: {} });
      if (l.ok) l.sandbox.dispose();
      out({ case: 'ac10-load', source, got: l.ok ? 'loaded' : l.status, want: status });
    }
    const before = procs();
    let most = before;
    const timer = setInterval(() => (most = Math.max(most, procs())), 2);
    const r = await runner.threadPlayer()({ ...spec(mine(HOST_PROBE), house('idle')), keepLogs: true });
    clearInterval(timer);
    const log = r.kind === 'done' && r.outcome.kind === 'replay' ? r.outcome.replay.logs?.[0]?.[2] : null;
    out({ case: 'host-probe', log, procsBefore: before, procsMost: most, procsAfter: procs(), ...result(r) });
  },
  async ac40() {
    for (const [what, source] of HOSTILE) {
      const t0 = Date.now();
      const r = await runner.threadPlayer()(spec(mine(source), house('idle')));
      out({ case: 'hostile', what, ms: Date.now() - t0, ...result(r) });
    }
    for (const [what, source] of GROW) {
      global.gc?.();
      const start = process.memoryUsage().rss;
      let most = start;
      const timer = setInterval(() => (most = Math.max(most, process.memoryUsage().rss)), 5);
      const r = await runner.threadPlayer()(spec(mine(source), house('idle')));
      clearInterval(timer);
      out({ case: 'grow', what, overStartMb: +((Math.max(most, process.memoryUsage().rss) - start) / 1048576).toFixed(1), ...result(r) });
    }
    // AC-42 (CR-17): R1.F1-1's bot at 150 levels, five runs at 0.5 CPU; each must forfeit by the fuel, never void.
    for (let run = 0; run < 5; run++) {
      const t0 = Date.now();
      const r = await runner.threadPlayer()(spec(mine(R1F11), house('idle')));
      out({ case: 'r1f11', run, ms: Date.now() - t0, ...result(r) });
    }
    for (const [what, source] of R1F11_LOADS) {
      const t1 = Date.now();
      const rl = await runner.threadPlayer()(spec(mine(source), house('idle')));
      out({ case: 'r1f11-load', what, ms: Date.now() - t1, ...result(rl) });
    }
    // R4.2-3 (D-123): the loader in the image, on a bot that throws in onStart off Open field, and R1.F1-1's loads.
    const DODGER = "function onStart(info) { if (info.map.id !== 'open-field') throw new Error('not this map'); }\nfunction onTick(view) { return []; }";
    for (const mapId of ['corridor', 'open-field']) {
      const t2 = Date.now();
      const got = await runner.threadLoader()({ ...spec(house('idle'), mine(DODGER)), mapId }, 1);
      out({ case: 'loader', what: `dodger on ${mapId}`, ms: Date.now() - t2, got });
    }
    for (const [what, source] of R1F11_LOADS) {
      const t3 = Date.now();
      const got = await runner.threadLoader()(spec(house('idle'), mine(source)), 1);
      out({ case: 'loader', what: `R1.F1-1 ${what}`, ms: Date.now() - t3, got });
    }
    out({ case: 'self-test', ...(await mount.threadSelfTest()) });
  },
  async ac89() {
    for (const [what, source] of AC89_BOTS) {
      const t0 = Date.now();
      const r = await runner.threadPlayer()(spec(mine(source), house('idle')));
      out({ case: 'ac89', what, ms: Date.now() - t0, ...result(r) });
    }
  },
  async ac97() {
    const IDLE = house('idle');
    for (const [what, source, uncharged] of AC97_BOTS) {
      const t0 = Date.now();
      const play = runner.threadPlayer(uncharged ? { threadUrl: new URL('./thread-uncharged.ts', import.meta.url) } : {});
      const o = await round.runRound([{ id: 'm', entries: ['mine', 'idle'], match: spec(mine(source), IDLE) }], { play });
      const end = o.ends[0] as { kind: string; stops?: { reason: string; running: number | null; runningMs: number; wallMs: number }[] };
      out({ case: 'ac97', what, ms: Date.now() - t0, end: end.kind, stops: end.stops?.map((s) => ({ reason: s.reason, running: s.running, runningMs: Math.round(s.runningMs), wallMs: Math.round(s.wallMs) })), rejected: [...o.rejected], bound: limits.TIME_RULES.tickBoundMs });
    }
    // CR-17: the rope a few reads a tick, every tick under the bound, the play held past the backstop.
    {
      const reads = Number(process.env.ROPE_READS ?? 8);
      const t0 = Date.now();
      const o = await round.runRound([{ id: 'hold', entries: ['mine', 'idle'], match: spec(mine(ROPE_HOLD(reads)), IDLE) }], { play: runner.threadPlayer() });
      const end = o.ends[0] as { kind: string; stops?: { reason: string; running: number | null; runningMs: number; runningCpuMs: number | null; callMs: number[]; wallMs: number; counted: { sum: boolean; bound: boolean }[] }[] };
      out({ case: 'ac97-hold', reads, ms: Date.now() - t0, end: end.kind, stops: end.stops?.map((s) => ({ reason: s.reason, running: s.running, runningMs: Math.round(s.runningMs), runningCpuMs: s.runningCpuMs === null ? null : Math.round(s.runningCpuMs), callMs: s.callMs.map(Math.round), wallMs: Math.round(s.wallMs), counted: s.counted[0] })), rejected: [...o.rejected] });
    }
    const H = [house('rusher'), house('turtler')];
    const o = await round.runRound([{ id: 'h', entries: ['rusher', 'turtler'], match: spec(H[0], H[1], 'corridor') }, { id: 'i', entries: ['idle', 'rusher'], match: spec(IDLE, H[0]) }, { id: 'j', entries: ['turtler', 'idle'], match: spec(H[1], IDLE, 'corridor') }], { play: runner.threadPlayer() });
    out({ case: 'house', ends: o.ends.map((e) => e.kind), rejected: [...o.rejected] });
  },
  // AC-59 (M4), with R3b.1-6 (3) and S3-2: 30 matches among the house bots, then 10 worst legal matches (AC-39 (e)'s
  // 40-unit match on seven maps and seeds, and the three bots of AC-89), and AC-99 (g)'s pair, each through the
  // runner's own round (threads, watch, TIME_RULES, rejectedBy). Prints each match, then the memory: the process's
  // resident memory over the run against its start, and the container's memory at each release of the lock (after the
  // match's thread has exited) against its idle value before the sample.
  async ac59() {
    // The hub's idle value: the mount as the hub holds it between rounds, after its self-test at start (a one-tick match
    // in a thread of its own, AC-43), before the sample.
    out({ case: 'idle-self-test', ...(await mount.threadSelfTest()) });
    const idleCg = cgroup();
    const idleCgRss = cgroupRss();
    const startRss = process.memoryUsage().rss;
    let most = startRss;
    const timer = setInterval(() => (most = Math.max(most, process.memoryUsage().rss)), 5);
    const releases: number[] = [];
    const releasesRss: number[] = [];
    const afterMatch = () => {
      const c = cgroup();
      if (c !== null) releases.push(c);
      const r = cgroupRss();
      if (r !== null) releasesRss.push(r);
    };
    const show = (group: string, o: Round.RoundOutcome, what: (id: string) => Record<string, unknown>) => {
      for (const e of o.ends) {
        if (e.kind !== 'result') {
          out({ case: group, ...what(e.id), end: e.kind });
          continue;
        }
        const res = (e.outcome as { replay?: { result: { winner: string; reason: string; ticks: number; overBudget: number[] } }; worst?: unknown });
        out({ case: group, ...what(e.id), end: 'result', ms: Math.round(e.wallMs), result: res.replay?.result ? { winner: res.replay.result.winner, reason: res.replay.result.reason, ticks: res.replay.result.ticks, overBudget: res.replay.result.overBudget } : e.outcome.kind, worst: res.worst, callMs: e.callMs.map(Math.round), longestTickMs: e.longestTickMs.map((m) => +m.toFixed(1)), longestTickCpuMs: e.longestTickCpuMs?.map((m) => +m.toFixed(1)) ?? null });
      }
      out({ case: `${group}-round`, rejected: [...o.rejected], stopped: o.stopped, voids: o.ends.filter((e) => e.kind === 'void').length });
    };
    // 30 house matches: the anchors' three pairs on the three maps with sides swapped (18), each anchor against Idle
    // on the three maps (9), and each anchor against itself on Open field (3).
    const anchors = ['rusher', 'turtler', 'scout'];
    const maps = ['open-field', 'corridor', 'ore-rush'];
    const house30: Round.RoundMatch[] = [];
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) for (const m of maps) for (const swap of [false, true]) {
      const [a, b] = swap ? [anchors[j], anchors[i]] : [anchors[i], anchors[j]];
      house30.push({ id: `${a}-${b}-${m}`, entries: [a, b], match: { ...spec(house(a), house(b), m), seed: 3 } });
    }
    for (const a of anchors) for (const m of maps) house30.push({ id: `${a}-idle-${m}`, entries: [a, 'idle'], match: { ...spec(house(a), house('idle'), m), seed: 4 } });
    for (const a of anchors) house30.push({ id: `${a}-${a}-open-field`, entries: [a, `${a}-2`], match: { ...spec(house(a), house(a)), seed: 5 } });
    const byId = new Map(house30.map((m) => [m.id, m]));
    show('house', await round.runRound(house30, { play: runner.threadPlayer(), afterMatch }), (id) => ({ id, map: byId.get(id)!.match.mapId }));
    // The worst bot's burn (suite worst-burn finds it; fuel is counted, so it is the same on every machine). The
    // matches' 0 over-budget calls and their mean fuel of 95 to 99% a call check it on every run.
    const lo = WORST_BURN;
    const worst: Round.RoundMatch[] = [['open-field', 7], ['open-field', 8], ['open-field', 9], ['ore-rush', 7], ['ore-rush', 8], ['corridor', 7], ['corridor', 8]].map(([m, seed]) => ({ id: `worst-${m}-${seed}`, entries: ['A', 'B'], match: { mapId: m as string, seed: seed as number, keepLogs: false, a: mine(worstBot(lo)), b: mine(worstBot(lo)) } }));
    show('worst', await round.runRound(worst, { play: runner.threadPlayer({ threadUrl: new URL('./thread-worst.ts', import.meta.url) }), afterMatch }), (id) => ({ id }));
    const ac89 = AC89_BOTS.map(([what, source], i) => ({ id: `ac89-${i}`, what, entries: ['mine', 'idle'] as [string, string], match: spec(mine(source), house('idle')) }));
    show('ac89', await round.runRound(ac89, { play: runner.threadPlayer(), afterMatch }), (id) => ({ id, what: ac89.find((m) => m.id === id)!.what }));
    show('g', await round.runRound([{ id: 'g', entries: ['A', 'B'], match: spec({ name: 'A', source: G_BOT, house: null }, { name: 'B', source: G_BOT, house: null }) }], { play: runner.threadPlayer(), afterMatch }), (id) => ({ id }));
    clearInterval(timer);
    out({ case: 'memory', startRssMb: MB(startRss), mostRssMb: MB(Math.max(most, process.memoryUsage().rss)), extraRssMb: MB(Math.max(most, process.memoryUsage().rss) - startRss), idleCgroupMb: idleCg === null ? null : MB(idleCg), releasesMb: releases.map(MB), highestReleaseOverIdleMb: idleCg === null || !releases.length ? null : MB(Math.max(...releases) - idleCg), idleCgroupRssMb: idleCgRss === null ? null : MB(idleCgRss), releasesRssMb: releasesRss.map(MB), highestReleaseRssOverIdleMb: idleCgRss === null || !releasesRss.length ? null : MB(Math.max(...releasesRss) - idleCgRss) });
  },
  // CR-21 (AC-59's round sample with large replays): one ladder round of 60 matches through the mount's own round
  // code, `runLadderRound` (which plays `runRound` with `onEnd`), with the runner's thread player and loader, the
  // mount's lock (`MatchLock`, with its rests) and the real database client on a stand-in for the Data API that keeps
  // only the size of what it is sent. The entries: the three anchors and two entries of the spammer fixture, so 42 of
  // the 60 matches have the spammer on one side or both. The container's memory is read at each release of the lock
  // (S3-2) and 2 s after each match's end (the lock rests 6 s after a match, so nothing runs between the two); three
  // idle readings after the self-test come first. Each match's wall time and what was sent for its replay are printed.
  async round() {
    const reading = () => ({ mb: MB(cgroup() ?? 0), anonMb: MB(cgroupRss() ?? 0), heapMb: MB(process.memoryUsage().heapUsed) });
    out({ case: 'round-self-test', ...(await mount.threadSelfTest()) });
    const idle: ReturnType<typeof reading>[] = [];
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      idle.push(reading());
    }
    out({ case: 'round-idle', idle });
    const id = (n: number, p: string) => `00000000-0000-4000-${p}-${String(n).padStart(12, '0')}`;
    const row = (n: number, house: string | null, source: string | null) => ({ entry_id: id(n, '8000'), version_id: id(n, '9000'), rating: 1000, wins: 0, draws: 0, losses: 0, rounds: 0, house_key: house, source });
    const entries = [row(1, 'rusher', null), row(2, 'turtler', null), row(3, 'scout', null), row(4, null, SPAMMER), row(5, null, SPAMMER)];
    const LADDER = id(1, 'a000');
    const sent: { spammer: boolean; replayBytes: number; mark: number | null; winner: string; ticks: number; forfeit: string | null }[] = [];
    const spammers = new Set([id(4, '9000'), id(5, '9000')]);
    const answer = (fn: string, body: Record<string, unknown>): unknown => {
      if (fn === 'due_ladders_with_key') return [{ ladder_id: LADDER, kind: 'class', non_house_entries: 2, last_change: null, last_round: null, day_matches: 0, last_round_status: null }];
      if (fn === 'start_round_with_key') return { round_id: id(1, 'b000'), entries };
      if (fn === 'record_match_with_key') {
        const r = body.p_replay as Record<string, unknown> | null;
        sent.push({ spammer: spammers.has(String(body.p_a_version)) || spammers.has(String(body.p_b_version)), replayBytes: r === null ? 0 : Buffer.byteLength(JSON.stringify(r)), mark: dbMod.isTooLargeMark(r) ? r.bytes : null, winner: String(body.p_winner), ticks: Number(body.p_ticks), forfeit: (body.p_forfeit as string | null) ?? null });
        return 'stored';
      }
      return null;
    };
    const fetchStub = (async (url: string, init: RequestInit) => {
      const fn = String(url).split('/').pop()!;
      return new Response(JSON.stringify(answer(fn, JSON.parse(String(init.body)) as Record<string, unknown>)), { status: 200 });
    }) as unknown as typeof fetch;
    const db = dbMod.createDb({ url: 'http://db.invalid', anonKey: 'anon', fetch: fetchStub });
    // The hub's heavy-job lock, as a stand-in that is always free (no other app's job runs in this container).
    let holder: string | null = null;
    const heavy: Lock.HeavyLockLike = { acquire: async (owner) => ((holder = owner), { ok: true, release: () => void (holder = null) }), holder: () => holder };
    const lock = new lockMod.MatchLock(heavy);
    const releases: ReturnType<typeof reading>[] = [];
    const after2s: ReturnType<typeof reading>[] = [];
    const pending: Promise<void>[] = [];
    const ends: number[] = [];
    let started = 0;
    const p: Ladder.RoundProgress = { id: 'hub-probe', ladderId: LADDER, by: 'admin', status: 'queued', roundId: null, done: 0, total: 0, note: null };
    const t0 = Date.now();
    await ladderMod.runLadderRound(p, {
      db,
      key: 'k'.repeat(32),
      play: runner.threadPlayer(),
      loads: runner.threadLoader(),
      log: () => {},
      beforeMatch: async (beat) => {
        const ok = await lock.take(beat);
        started = Date.now();
        return ok;
      },
      afterMatch: () => {
        lock.free();
        ends.push(Date.now() - started);
        releases.push(reading());
        pending.push(new Promise((r) => setTimeout(() => r(void after2s.push(reading())), 2000)));
      },
    });
    await Promise.all(pending);
    for (let i = 0; i < sent.length; i++) out({ case: 'round-match', i, ms: ends[i], ...sent[i] });
    out({ case: 'round-end', status: p.status, done: p.done, total: p.total, note: p.note, ms: Date.now() - t0, idle, releases, after2s, arena: process.env.MALLOC_ARENA_MAX ?? null });
  },
  // The worst bot's burn for AC-59's worst legal matches: the largest with no call over the fuel in 600 ticks.
  async 'worst-burn'() {
    let lo = 0;
    let hi = 60_000;
    while (hi - lo > 250) {
      const mid = Math.floor((lo + hi) / 2);
      const r = await playWorst(interp.hubSandboxes(), [worstBot(mid), worstBot(mid)], 'open-field', 7, 600);
      if (r.over[0] === 0 && r.over[1] === 0) lo = mid;
      else hi = mid;
    }
    out({ case: 'worst-burn', burn: lo });
  },
  /** CR-19 (D-94): each bot's own CPU time in each play, for R3b.3-1's pairs (two copies each) and the legal matches. */
  async cr19() {
    const stops = (e: Round.MatchEnd) => (e.kind === 'void' ? e.stops.map((s) => ({ reason: s.reason, wallMs: Math.round(s.wallMs), callMs: s.callMs.map(Math.round), cpuMs: s.cpuMs?.map(Math.round) ?? null, counted: s.counted, clock: s.clock })) : undefined);
    const only = process.env.CR19_ONLY;
    for (const [what, source] of CR19_PAIRS) {
      if (only && !what.includes(only)) continue;
      for (let copy = 1; copy <= Number(process.env.CR19_COPIES ?? 2); copy++) {
        const t0 = Date.now();
        const o = await round.runRound([{ id: 'p', entries: ['A', 'B'], match: spec(mine(source), mine(source)) }], { play: runner.threadPlayer() });
        const e = o.ends[0];
        out({ case: 'cr19-pair', what, copy, ms: Date.now() - t0, end: e.kind, stops: stops(e), rejected: [...o.rejected], sumCpuBoundMs: limits.TIME_RULES.sumCpuBoundMs });
      }
    }
    if (only) return;
    for (let run = 1; run <= 2; run++) {
      const o = await round.runRound([{ id: 'g', entries: ['A', 'B'], match: spec({ name: 'A', source: G_BOT, house: null }, { name: 'B', source: G_BOT, house: null }) }], { play: runner.threadPlayer() });
      const e = o.ends[0];
      out({ case: 'cr19-legal', what: "AC-99 (g)'s pair", run, end: e.kind, callMs: e.kind === 'result' ? e.callMs.map(Math.round) : undefined, callCpuMs: e.kind === 'result' ? e.callCpuMs?.map(Math.round) ?? null : undefined, stops: stops(e), rejected: [...o.rejected] });
    }
    const H = [house('rusher'), house('turtler')];
    const o = await round.runRound([{ id: 'h', entries: ['rusher', 'turtler'], match: spec(H[0], H[1], 'corridor') }, { id: 't', entries: ['turtler', 'turtler2'], match: spec(H[1], H[1], 'corridor') }], { play: runner.threadPlayer() });
    for (const e of o.ends) out({ case: 'cr19-legal', what: `house ${e.id}`, end: e.kind, callMs: e.kind === 'result' ? e.callMs.map(Math.round) : undefined, callCpuMs: e.kind === 'result' ? e.callCpuMs?.map(Math.round) ?? null : undefined, rejected: [...o.rejected] });
  },
  /** R3b.F1-1 (D-93): the Reviewer's whole bots, priced now, and their controls without d. */
  async f1() {
    const IDLE = house('idle');
    for (const [what, a, b] of [['dg on 600 against Idle', F1_BOT('dg', 600), null], ['g on 600 against Idle (control)', F1_BOT('g', 600), null], ['dg on 300, a pair', F1_BOT('dg', 300), F1_BOT('dg', 300)]] as const) {
      const t0 = Date.now();
      const o = await round.runRound([{ id: 'f', entries: ['A', 'B'], match: spec(mine(a), b === null ? IDLE : mine(b)) }], { play: runner.threadPlayer() });
      const e = o.ends[0];
      out({ case: 'f1', what, ms: Date.now() - t0, end: e.kind, plays: e.kind === 'result' ? e.plays : undefined, result: e.kind === 'result' && e.outcome.kind === 'replay' ? e.outcome.replay.result : undefined, stops: e.kind === 'void' ? e.stops.map((s) => s.reason) : undefined, rejected: [...o.rejected] });
    }
  },
  async ac99g() {
    const r = await runner.threadPlayer()(spec({ name: 'A', source: G_BOT, house: null }, { name: 'B', source: G_BOT, house: null }));
    out({ case: 'ac99g', sumMs: limits.TIME_RULES.sumMs, backstopMs: limits.TIME_RULES.backstopMs, ...result(r) });
  },
};

const name = process.argv[2];
if (!SUITES[name]) throw new Error(`no suite ${name}`);
await SUITES[name]();
process.exit(0);
