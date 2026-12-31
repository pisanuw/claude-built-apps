/**
 * The hub's runner with real worker threads and the hub's own sandboxes (AC-40, AC-41, AC-42's hub half, AC-46
 * (iii) on a real bot, AC-89's hub half, AC-90's hub half, AC-43's self-test). These run in Node at full CPU in the
 * test process; the same on the hub's image at 0.5 CPU is the image test's (HANDOFF.md, what is left).
 */
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import { HOUSE_BOTS, playMatch, RULES, sha256, type BotSpec, type MatchOutcome } from '../../bot-ladder/src/core/index.ts';
import { hubInterpreter, hubSandboxes } from '../src/interpreter.ts';
import { TIME_RULES } from '../src/limits.ts';
import { threadSelfTest } from '../src/mount.ts';
import { runRound } from '../src/round.ts';
import { runThread, THREAD_LIMITS, threadLoader, threadPlayer, type PlayResult } from '../src/runner.ts';
import { selfTestMatch } from '../src/selftest-match.ts';

const house = (key: string): BotSpec => {
  const b = HOUSE_BOTS.find((h) => h.key === key)!;
  return { name: b.name, source: b.source, house: b.key };
};
const visitor = (source: string): BotSpec => ({ name: 'Your bot', source, house: null });
const spec = (a: BotSpec, b: BotSpec, mapId = 'open-field', seed = 1) => ({ mapId, seed, keepLogs: false, a, b });

function replayOf(r: PlayResult) {
  expect(r.kind).toBe('done');
  const out = (r as { outcome: MatchOutcome }).outcome;
  expect(out.kind).toBe('replay');
  return (out as Extract<MatchOutcome, { kind: 'replay' }>).replay;
}

interface Proc { pid: number; ppid: number; pgid: number; args: string }
/** Every process on the machine, without the `ps` that lists them. */
function processes(): Proc[] {
  const ps = spawnSync('ps', ['-e', '-o', 'pid=,ppid=,pgid=,args='], { encoding: 'utf8' });
  if (ps.status !== 0) throw new Error(`ps failed: ${ps.error?.message ?? ps.stderr}`);
  return ps.stdout.trim().split('\n').map((line) => {
    const [, pid, ppid, pgid, args] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s*(.*)$/.exec(line)!;
    return { pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid), args };
  }).filter((p) => p.pid !== ps.pid);
}
/**
 * The processes of the runner under test: it runs in threads of this process, so what it starts is a child of this
 * process, or a child's child. One whose parent has ended is no longer in that tree but is still in this process's
 * group, with a parent outside the group. Nothing else on the machine counts.
 */
function ownProcesses(): Proc[] {
  const all = processes();
  const self = all.find((p) => p.pid === process.pid)!;
  const group = new Set(all.filter((p) => p.pgid === self.pgid).map((p) => p.pid));
  const own = new Set([self.pid, ...all.filter((p) => group.has(p.pid) && p.pid !== p.pgid && !group.has(p.ppid)).map((p) => p.pid)]);
  for (let size = 0; size !== own.size;) {
    size = own.size;
    for (const p of all) if (own.has(p.ppid)) own.add(p.pid);
  }
  own.delete(self.pid);
  return all.filter((p) => own.has(p.pid));
}
/** The runner's processes that were not there `before`. */
const startedSince = (before: Proc[]) => ownProcesses().filter((p) => !before.some((b) => b.pid === p.pid));

describe('the hub\'s runner, in worker threads', () => {
  it('AC-42 (the hub\'s half): a match in the runner\'s thread gives the same replay, byte for byte, as playMatch in this process', async () => {
    const play = threadPlayer();
    for (const [a, b, map] of [['rusher', 'turtler', 'open-field'], ['turtler', 'idle', 'corridor'], ['rusher', 'rusher', 'corridor']] as const) {
      const r = await play(spec(house(a), house(b), map));
      const here = await playMatch(hubSandboxes(), spec(house(a), house(b), map));
      expect(here.kind).toBe('replay');
      const there = replayOf(r);
      expect(sha256(JSON.stringify(there)), `${a} v ${b} on ${map}`).toBe(sha256(JSON.stringify((here as Extract<MatchOutcome, { kind: 'replay' }>).replay)));
      if (r.kind === 'done') {
        expect(r.callMs[0]).toBeGreaterThan(0);
        expect(r.longestTickMs[0]).toBeGreaterThan(0);
      }
    }
  });

  const HOSTILE: [string, string][] = [
    ['an endless loop', 'function onTick() { for (;;) {} }'],
    ['a deep recursion, caught and repeated', 'function d(n) { return d(n + 1) + 1; }\nfunction onTick() { for (;;) { try { d(0); } catch (e) {} } }'],
    ['a regular expression with catastrophic backtracking', 'function onTick() { /^(a+)+$/.test("a".repeat(40) + "b"); }'],
    ['a huge string concatenation', 'var s = "x";\nfunction onTick() { for (;;) { s = s + s; s.charCodeAt(0); } }'],
  ];
  for (const [what, source] of HOSTILE) {
    it(`AC-40: ${what} is stopped by the fuel, and the match ends with that bot's forfeit within 20 seconds`, async () => {
      const t0 = Date.now();
      const r = await threadPlayer()(spec(visitor(source), house('idle')));
      const replay = replayOf(r);
      expect(replay.result).toMatchObject({ winner: 'b', reason: 'forfeit', forfeit: 'a' });
      expect(Date.now() - t0).toBeLessThan(20_000);
    }, 30_000);
  }

  const GROW: [string, string][] = [
    ['arrays', 'var keep = [];\nfunction onTick() { for (var i = 0; i < 100; i++) keep[keep.length] = [i, i, i, i, i, i, i, i, i, i, i, i, i, i, i, i]; }'],
    ['strings', 'var keep = [], s = "x"; for (var i = 0; i < 18; i++) s = s + s; s.charCodeAt(0);\nfunction onTick() { var t = s + keep.length; t.charCodeAt(0); keep[keep.length] = t; }'],
    ['Map entries', 'var m = new Map(), n = 0;\nfunction onTick() { for (var i = 0; i < 2000; i++) m.set(n++, "v" + n); }'],
  ];
  for (const [what, source] of GROW) {
    it(`AC-40 and AC-90: an allocation toward 1 GB as ${what} ends in the out-of-memory result, the process's memory at most 100 MB over its start`, async () => {
      global.gc?.();
      const start = process.memoryUsage().rss;
      let most = start;
      const timer = setInterval(() => (most = Math.max(most, process.memoryUsage().rss)), 5);
      const r = await threadPlayer()(spec(visitor(source), house('idle')));
      clearInterval(timer);
      most = Math.max(most, process.memoryUsage().rss);
      expect(replayOf(r).result).toMatchObject({ forfeit: 'a', forfeitReason: 'memory' });
      expect(most - start).toBeLessThan(100 * 1024 * 1024);
    }, 30_000);
  }

  it('AC-90: the hub builds its sandboxes through createSandbox, with the rules\' cap', async () => {
    const mod = await hubSandboxes()();
    expect(mod.memoryMaxBytes).toBe(Math.max(256, RULES.sandboxMemoryMaxBytes >>> 16) * 65536);
    expect(hubInterpreter().variant).toBeDefined();
    // Without the cap the self-test fails: a module that says nothing of its maximum.
    expect(await selfTestMatch(async () => ({ ...(await hubSandboxes()()), memoryMaxBytes: undefined }) as never)).toEqual({ ok: false, detail: 'the sandbox has no memory cap' });
  });

  it('AC-41: a bot that reaches for the host gets no host object, and the runner starts no process', async () => {
    const probe = `function onTick(view, api) {
      var found = [];
      function t(name, f) { try { var v = f(); if (v !== undefined && v !== null) found.push(name + ":" + typeof v); } catch (e) {} }
      t("process", function () { return process; });
      t("require", function () { return require; });
      t("fetch", function () { return fetch; });
      t("WebAssembly", function () { return WebAssembly; });
      t("ctor", function () { return globalThis.constructor.constructor("return process")(); });
      t("Function", function () { return Function("return this")().process; });
      t("BigInt", function () { return BigInt; });
      t("eval", function () { return eval("1"); });
      t("Promise", function () { return Promise; });
      t("import", function () { return import("fs"); });
      if (found.length) api.log(found.join(","));
      if (found.length === 0 && view.tick === 0) api.log("none");
    }`;
    const before = ownProcesses();
    const r = await threadPlayer()({ ...spec(visitor(probe), house('idle')), keepLogs: true });
    const replay = replayOf(r);
    expect(replay.logs?.[0]?.[2]).toBe('none');
    expect(startedSince(before)).toEqual([]);
  });

  it('AC-41, the check itself: a process this one starts is counted, and so is one whose parent has ended', async () => {
    const before = ownProcesses();
    const child = spawn('sleep', ['300'], { stdio: 'ignore' });
    const orphan = Number(spawnSync('sh', ['-c', 'sleep 300 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).stdout);
    try {
      expect(orphan).toBeGreaterThan(0);
      expect(startedSince(before).map((p) => p.pid).sort((a, b) => a - b)).toEqual([child.pid!, orphan].sort((a, b) => a - b));
    } finally {
      const gone = once(child, 'exit');
      child.kill();
      if (orphan > 0) process.kill(orphan);
      await gone;
    }
  });

  it('AC-46 (iii) on a real bot: a tick that runs past the bound with its fuel unspent (CR-10\'s throw from a deep stack) stops the play at once', async () => {
    // Reviewer's form: a throw caught inside a 300-deep stack builds its backtrace from every frame, unfueled.
    const source = 'function deep(n) { if (n === 0) { for (var i = 0; i < 200; i++) { try { null.x; } catch (e) {} } return 0; } return deep(n - 1) + 1; }\nfunction onTick() { deep(300); }';
    const rules = { ...TIME_RULES, tickBoundMs: 3 };
    const t0 = Date.now();
    const r = await threadPlayer({ rules })(spec(visitor(source), house('idle')));
    expect(r.kind).toBe('void');
    if (r.kind !== 'void') return;
    expect(r.stop).toMatchObject({ reason: 'tick-bound', running: 0, counted: [{ bound: true }, { bound: false }] });
    expect(Date.now() - t0).toBeLessThan(2_000 + rules.tickBoundMs + 1_000);
  });

  it('CR-17: the bound is read on the thread\'s CPU time while the call runs: a tick that waits 400 ms with no CPU (a paused container) is not stopped, one that spins 400 ms is stopped near 100 ms of CPU', async () => {
    const threadUrl = new URL('./thread-pause.ts', import.meta.url);
    const waited = await threadPlayer({ threadUrl })(spec(visitor(''), house('idle'), 'wait'));
    expect(waited.kind).toBe('done');
    if (waited.kind !== 'done') return;
    expect(waited.longestTickMs[0]).toBeGreaterThan(390);
    expect(waited.longestTickCpuMs![0]).toBeLessThan(50);
    // R3b.F1-3: the spin has no end of its own; the test waits for the host's stop (the backstop would end it too).
    const spun = await threadPlayer({ threadUrl })(spec(visitor(''), house('idle'), 'spin'));
    expect(spun).toMatchObject({ kind: 'void', stop: { reason: 'tick-bound', running: 0, clock: 'cpu' } });
    if (spun.kind !== 'void') return;
    expect(spun.stop.runningCpuMs!).toBeGreaterThan(100);
  }, 30_000);
  it('CR-17: where the thread\'s CPU time cannot be read, the bound falls back to the wall clock at 250 ms: the same waiting tick is then stopped', async () => {
    const threadUrl = new URL('./thread-pause.ts', import.meta.url);
    // R3b.F1-3 (D-93): the tick waits 5 s, so only a poll late by more than 4.75 s could miss the bound; the fallback's
    // bound is itself a wall time, the one wall-time condition this test keeps.
    const r = await threadPlayer({ threadUrl, cpuOf: () => null })(spec(visitor(''), house('idle'), 'wait5'));
    expect(r).toMatchObject({ kind: 'void', stop: { reason: 'tick-bound', running: 0, clock: 'wall', runningCpuMs: null } });
    if (r.kind !== 'void') return;
    expect(r.stop.runningMs).toBeGreaterThan(250);
    expect(r.stop.runningMs).toBeLessThan(5_000);
  }, 30_000);
  it('R3b.F1-2: a counter that opens and reads 0 is no clock: the play falls back to the wall clock at 250 ms', async () => {
    const threadUrl = new URL('./thread-pause.ts', import.meta.url);
    let closed = 0;
    const zero = () => ({ read: () => 0, close: () => void closed++ });
    const r = await threadPlayer({ threadUrl, cpuOf: zero })(spec(visitor(''), house('idle'), 'wait5'));
    expect(r).toMatchObject({ kind: 'void', stop: { reason: 'tick-bound', clock: 'wall', runningCpuMs: null } });
    expect(closed).toBe(1);
    // The nearest case: a counter that counts is the clock, and the same tick (5 s with no CPU) is never stopped by (iii).
    const ok = await threadPlayer({ threadUrl, rules: { ...TIME_RULES, backstopMs: 2_000 } })(spec(visitor(''), house('idle'), 'wait5'));
    expect(ok).toMatchObject({ kind: 'void', stop: { reason: 'backstop', clock: 'cpu' } });
  }, 30_000);
  it('R3b.F1-2: a counter that stops moving mid-play (a 100 ms tick that left it where it was) sends the rest of the play to the wall clock', async () => {
    const threadUrl = new URL('./thread-pause.ts', import.meta.url);
    const r = await threadPlayer({ threadUrl })(spec(visitor(''), house('idle'), 'still'));
    expect(r).toMatchObject({ kind: 'void', stop: { reason: 'tick-bound', running: 0, clock: 'wall', runningCpuMs: null } });
    if (r.kind !== 'void') return;
    expect(r.stop.runningMs).toBeGreaterThan(250);
  }, 30_000);
  it('R3b.F3-3 (D-148): an answer names the wall clock when its play fell back to it, and the CPU time when it did not', async () => {
    const threadUrl = new URL('./thread-pause.ts', import.meta.url);
    const ask = (mapId: string) => runThread((clock) => ({ kind: 'match', match: { ...spec(visitor(''), house('idle'), mapId) }, clock }), { threadUrl });
    expect(await ask('still-answer')).toMatchObject({ threadClock: 'wall' });
    expect(await ask('wait')).toMatchObject({ threadClock: 'cpu' });
  }, 30_000);
  it('CR-17: a real match records each bot\'s longest tick in its thread\'s CPU time beside the wall time', async () => {
    const r = await threadPlayer()(spec(house('rusher'), house('turtler'), 'corridor'));
    expect(r.kind).toBe('done');
    if (r.kind !== 'done') return;
    expect(r.longestTickCpuMs).not.toBeNull();
    for (const side of [0, 1]) {
      expect(r.longestTickCpuMs![side]).toBeGreaterThan(0);
      // CPU time is never more than the wall time it ran in (one thread), give or take the reading's grain: the kernel
      // adds a running thread's time to the counter at its scheduler tick, 4 ms here (CONFIG_HZ=250; D-92).
      expect(r.longestTickCpuMs![side]).toBeLessThan(r.longestTickMs[side] + 4.1);
    }
  }, 60_000);
  it('AC-46: the backstop terminates a thread that runs on, and the round replays it and rejects the bot', async () => {
    // A bound and backstop scaled down: a tick of 20 ms is over a bound of 5 ms in both plays.
    const source = 'function deep(n) { if (n === 0) { for (var i = 0; i < 400; i++) { try { null.x; } catch (e) {} } return 0; } return deep(n - 1) + 1; }\nfunction onTick() { deep(300); }';
    const rules = { ...TIME_RULES, tickBoundMs: 5, backstopMs: 1_500 };
    const out = await runRound([{ id: 'm1', entries: ['mine', 'idle'], match: spec(visitor(source), house('idle')) }], { play: threadPlayer({ rules }) });
    expect(out.ends[0].kind).toBe('void');
    expect([...out.rejected.keys()]).toEqual(['mine']);
    const backstop = await threadPlayer({ rules: { ...TIME_RULES, tickBoundMs: Infinity, backstopMs: 300 } })(spec(house('turtler'), house('rusher')));
    expect(backstop).toMatchObject({ kind: 'void', stop: { reason: 'backstop' } });
  }, 30_000);

  it('AC-89 (the hub\'s half): the three bots of AC-89 forfeit by the 100-tick rule in the runner, each within 12 seconds', async () => {
    const AC89 = [
      'var list = []; for (var i = 0; i < 20000; i++) list[i] = { id: i, name: "unit" + i };\nfunction onTick(v, api) { JSON.stringify(list); }',
      'function onTick(v, api) { "x".repeat(4000000); }',
      'function onTick(v, api) { new Array(200000).fill(1); }',
    ];
    for (const source of AC89) {
      const t0 = Date.now();
      const r = await threadPlayer()(spec(visitor(source), house('idle')));
      // The first bot's list is built at load: the load's fuel may stop it before a match starts.
      if (r.kind === 'done' && r.outcome.kind === 'load-error') expect(r.outcome.status).toBe('fuel');
      else expect(replayOf(r).result).toMatchObject({ forfeit: 'a', forfeitReason: 'fuel' });
      expect(Date.now() - t0).toBeLessThan(12_000);
    }
  }, 60_000);

  it('AC-43: the self-test plays one tick in a thread of its own and passes', async () => {
    // R3b.F1-2: the stored result names the clock the time bound reads here.
    expect(await threadSelfTest()).toEqual({ ok: true, detail: 'one tick played', clock: 'cpu' });
  });

  it('R3b.1-3: the match thread starts with no environment and with a heap limit of its own', async () => {
    process.env.BOT_LADDER_TEST_SECRET = 'not for the thread';
    try {
      const r = await runThread((clock) => ({ kind: 'self-test', clock }), { threadUrl: new URL('./thread-env.ts', import.meta.url) });
      expect('answer' in r).toBe(true);
      const out = (r as { answer: { env: string[]; limits: Record<string, number> } }).answer;
      expect(out.env).toEqual([]);
      expect(out.limits).toMatchObject(THREAD_LIMITS);
    } finally {
      delete process.env.BOT_LADDER_TEST_SECRET;
    }
  });

  it('R3b.1-4 (3), S3-2: a play resolves only after its thread has exited, so the lock is freed after the exit', async () => {
    let w: import('node:worker_threads').Worker | null = null;
    let exited = false;
    const r = await threadPlayer({ onThread: (t) => { w = t; t.once('exit', () => (exited = true)); } })(spec(house('idle'), house('idle')));
    expect(r.kind).toBe('done');
    expect(w).not.toBeNull();
    expect(exited).toBe(true);
  }, 30_000);

  it('R3b.2-3 (3), S3-2: a thread that throws is a failed play, which also resolves only after the thread has exited', async () => {
    let exited = false;
    const r = await threadPlayer({ threadUrl: new URL('./thread-throw.ts', import.meta.url), onThread: (t) => { t.once('exit', () => (exited = true)); } })(spec(house('idle'), house('idle')));
    expect(r).toMatchObject({ kind: 'failed', message: 'the thread threw before it answered' });
    expect(exited).toBe(true);
  }, 30_000);

  it('a thread that cannot run its match is a failed play, not a void', async () => {
    const r = await threadPlayer()({ ...spec(house('idle'), house('idle')), mapId: 'no-such-map' });
    expect(r.kind).toBe('failed');
  });

  it('R4.2-3 (D-123): the loader loads one side alone as the match would: a bot that throws in onStart on Corridor fails there and loads on Open field, as side A or B; a syntax error fails everywhere; a load stopped, or a thread that fails, is unknown (null)', async () => {
    const dodger = visitor("function onStart(info) { if (info.map.id !== 'open-field') throw new Error('not this map'); }\nfunction onTick(view) { return []; }");
    const load = threadLoader();
    // The case named, through the real player too: side A does not load on Corridor, and the loader says side B (the Rusher) does.
    const r = await threadPlayer()(spec(dodger, house('rusher'), 'corridor', 7));
    expect(r).toMatchObject({ kind: 'done', outcome: { kind: 'load-error', side: 0, status: 'error' } });
    expect(await load(spec(dodger, house('rusher'), 'corridor', 7), 1)).toEqual({ ok: true });
    expect(await load(spec(house('rusher'), dodger, 'corridor', 7), 1)).toEqual({ ok: false, status: 'error' });
    expect(await load(spec(dodger, house('rusher'), 'ore-rush', 7), 0)).toEqual({ ok: false, status: 'error' });
    // The nearest case: on Open field it loads, as either side.
    expect(await load(spec(dodger, house('rusher'), 'open-field', 7), 0)).toEqual({ ok: true });
    expect(await load(spec(house('rusher'), dodger, 'open-field', 7), 1)).toEqual({ ok: true });
    // Another form: a syntax error and a BigInt literal fail on every map.
    expect(await load(spec(house('rusher'), visitor('function onTick( {'), 'open-field', 1), 1)).toEqual({ ok: false, status: 'syntax' });
    expect(await load(spec(visitor('var x = 10n; function onTick() {}'), house('rusher'), 'corridor', 1), 0)).toEqual({ ok: false, status: 'bigint' });
    // Unknown: a load past a scaled-down bound, and a thread that throws.
    const slow = visitor('function deep(n) { if (n === 0) { for (var i = 0; i < 400; i++) { try { null.x; } catch (e) {} } return 0; } return deep(n - 1) + 1; }\nfunction onStart() { for (var k = 0; k < 50; k++) deep(300); }\nfunction onTick() {}');
    expect(await threadLoader({ rules: { ...TIME_RULES, loadBoundMs: 2, wallLoadBoundMs: 2 } })(spec(house('rusher'), slow), 1)).toBeNull();
    expect(await threadLoader({ threadUrl: new URL('./thread-throw.ts', import.meta.url) })(spec(house('rusher'), house('idle')), 1)).toBeNull();
  }, 60_000);
});
