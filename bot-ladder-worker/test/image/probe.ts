/**
 * Runs inside the hub's image (`node /probe/probe.ts <suite>`, test/image/harness.ts mounts this folder read-only):
 * the mount's own code at BL_ROOT (default /app, the image's layout) plays the bots of AC-40, AC-41, AC-89, AC-97 and
 * AC-99 (g) in worker threads with the hub's rules, at the container's 0.5 CPU and 512 MB, and prints one JSON line a
 * case. The host's test reads the lines and holds them to the criteria. Not in the image: it is mounted at run time.
 */
import fs from 'node:fs';
import type * as Core from '../../../bot-ladder/src/core/index.ts';
import type * as Runner from '../../src/runner.ts';
import type * as Round from '../../src/round.ts';
import type * as Limits from '../../src/limits.ts';
import type * as Interp from '../../src/interpreter.ts';
import type * as Mount from '../../src/mount.ts';
import { AC10_CHECKS, AC10_LOADS, HOST_PROBE } from './ac10-checks.ts';
import { AC97_BOTS, AC89_BOTS, CR19_PAIRS, F1_BOT, G_BOT, GROW, HOSTILE, R1F11, R1F11_LOADS, ROPE_HOLD } from './bots.ts';

const ROOT = process.env.BL_ROOT ?? '/app';
const core = (await import(`${ROOT}/bot-ladder/src/core/index.ts`)) as typeof Core;
const runner = (await import(`${ROOT}/bot-ladder-worker/src/runner.ts`)) as typeof Runner;
const round = (await import(`${ROOT}/bot-ladder-worker/src/round.ts`)) as typeof Round;
const limits = (await import(`${ROOT}/bot-ladder-worker/src/limits.ts`)) as typeof Limits;
const interp = (await import(`${ROOT}/bot-ladder-worker/src/interpreter.ts`)) as typeof Interp;
const mount = (await import(`${ROOT}/bot-ladder-worker/src/mount.ts`)) as typeof Mount;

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
