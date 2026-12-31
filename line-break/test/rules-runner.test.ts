/**
 * AC-66: the page's side of a run. The worker and the clock are fakes: a paragraph that takes more than the backstop's
 * 10 seconds (on the fake clock) ends the worker, says the run was stopped on this device and gives that paragraph no
 * score; "Stop" ends the worker at once; a syntax refusal and a fault of the worker are said; nothing the worker sends
 * after the end is taken. The real worker's code runs in Node through the same messages.
 */
import { describe, expect, it, vi } from 'vitest';
import { RuleRun, type RunEvents } from '../src/rules/runner';
import type { WorkerMessage } from '../src/rules/protocol';
import { FakeClock, FakeWorker } from './helpers/rules';
import { BACKSTOP_MS, LOAD_MS, STEP_LIMIT } from '../src/rules/limits';
import { RULE_PARAGRAPHS } from '../src/levels/world4';
import { STARTER_RULE } from '../src/rules/starter';

function setup(backstopMs?: number, autoReady = true) {
  const worker = new FakeWorker(autoReady);
  const clock = new FakeClock();
  const log: string[] = [];
  const events: RunEvents = {
    syntax: (l, c, m) => log.push(`syntax ${l}:${c} ${m}`),
    start: (i) => log.push(`start ${i}`),
    result: (i, r) => log.push(`result ${i} ${r.ok ? r.total : r.kind}`),
    end: () => log.push('end'),
    stopped: (i, why, n) => log.push(`stopped ${i} ${why}${n ? ` after ${n}` : ''}`),
    // Logged for a script that loads later (R5.2-2); a loaded one says `ready` as the run is posted.
    ready: () => void (autoReady || log.push('ready')),
  };
  const run = new RuleRun(STARTER_RULE, RULE_PARAGRAPHS.map((p) => p.scoring), events, { worker: () => worker, clock, ...(backstopMs ? { backstopMs } : {}) });
  return { worker, clock, log, run };
}

const done = (index: number): WorkerMessage => ({ type: 'done', index, result: { ok: true, answer: [], total: 7, steps: 3 }, ms: 1 });

describe('AC-66: the run in a worker', () => {
  it('sends the rule, the ten paragraphs and the step limit, and passes on each start and result, then the end', () => {
    const { worker, log, run } = setup();
    expect(worker.sent).toEqual([{ type: 'run', source: STARTER_RULE, paragraphs: RULE_PARAGRAPHS.map((p) => p.scoring), limit: STEP_LIMIT }]);
    worker.say({ type: 'start', index: 0 });
    worker.say(done(0));
    worker.say({ type: 'end' });
    expect(log).toEqual(['start 0', 'result 0 7', 'end']);
    expect(worker.terminated).toBe(true);
    expect(run.running).toBe(false);
  });

  it('the backstop: a paragraph taking more than 10 seconds ends the worker and is stopped on this device; not at 10 seconds', () => {
    const { worker, clock, log, run } = setup();
    expect(BACKSTOP_MS).toBe(10_000);
    worker.say({ type: 'start', index: 0 });
    clock.advance(9_000);
    worker.say(done(0));
    // Each paragraph has its own 10 seconds.
    worker.say({ type: 'start', index: 1 });
    clock.advance(BACKSTOP_MS - 1);
    expect(worker.terminated).toBe(false);
    expect(run.running).toBe(true);
    clock.advance(1);
    expect(worker.terminated).toBe(true);
    expect(log).toEqual(['start 0', 'result 0 7', 'start 1', 'stopped 1 backstop after 1']);
    // Anything the worker sent after that is not taken.
    worker.say(done(1));
    worker.say({ type: 'end' });
    expect(log.at(-1)).toBe('stopped 1 backstop after 1');
    expect(clock.pending).toBe(0);
  });

  it('R5.1-12: the backstop runs from the worker’s start and between paragraphs: a worker that says nothing is ended too', () => {
    const silent = setup();
    expect(silent.clock.pending).toBe(1);
    silent.clock.advance(BACKSTOP_MS - 1);
    expect(silent.worker.terminated).toBe(false);
    silent.clock.advance(1);
    expect(silent.worker.terminated).toBe(true);
    expect(silent.log).toEqual(['stopped null backstop']);
    // After a paragraph's result, the next must start within the time as well.
    const between = setup();
    between.worker.say({ type: 'start', index: 0 });
    between.worker.say(done(0));
    between.clock.advance(BACKSTOP_MS);
    expect(between.worker.terminated).toBe(true);
    expect(between.log).toEqual(['start 0', 'result 0 7', 'stopped null backstop after 1']);
  });

  it('R5.2-2: until the worker says it is ready, its script may load for 60 seconds, not 10; Stop works meanwhile; then the backstop runs', () => {
    expect(LOAD_MS).toBe(60_000);
    const slow = setup(undefined, false);
    slow.clock.advance(BACKSTOP_MS);
    expect(slow.worker.terminated).toBe(false);
    slow.clock.advance(LOAD_MS - BACKSTOP_MS - 1);
    expect(slow.worker.terminated).toBe(false);
    slow.clock.advance(1);
    expect(slow.worker.terminated).toBe(true);
    expect(slow.log).toEqual(['stopped null load']);
    // Loaded after 30 seconds: the backstop's 10 seconds start then.
    const late = setup(undefined, false);
    late.clock.advance(30_000);
    late.worker.say({ type: 'ready' });
    late.clock.advance(BACKSTOP_MS - 1);
    expect(late.worker.terminated).toBe(false);
    late.clock.advance(1);
    expect(late.log).toEqual(['ready', 'stopped null backstop']);
    // Stop before the script loads.
    const stopped = setup(undefined, false);
    stopped.run.stop();
    expect(stopped.log).toEqual(['stopped null stop']);
    // R6.2-2: an error before `ready` is the script failing to load (offline, not found), not a fault; after it, a fault.
    const failed = setup(undefined, false);
    failed.worker.fail();
    expect(failed.log).toEqual(['stopped null unloaded']);
    expect(failed.worker.terminated).toBe(true);
    const loaded = setup();
    loaded.worker.fail();
    expect(loaded.log).toEqual(['stopped null fault']);
    // A worker that sends a paragraph without `ready` (an older script) counts as loaded.
    const old = setup(undefined, false);
    old.worker.say({ type: 'start', index: 0 });
    expect(old.log).toEqual(['ready', 'start 0']);
  });

  it('a shortened backstop works the same way (the page’s own setting)', () => {
    const { worker, clock, log } = setup(50);
    worker.say({ type: 'start', index: 4 });
    clock.advance(50);
    expect(log).toEqual(['start 4', 'stopped 4 backstop']);
    expect(worker.terminated).toBe(true);
  });

  it('“Stop” ends the worker at once, naming the paragraph it was on; a second stop does nothing', () => {
    const { worker, clock, log, run } = setup();
    worker.say({ type: 'start', index: 2 });
    run.stop();
    run.stop();
    expect(worker.terminated).toBe(true);
    expect(log).toEqual(['start 2', 'stopped 2 stop']);
    expect(clock.pending).toBe(0);
  });

  it('a syntax refusal from the worker, a fault message and a worker error each end the run', () => {
    const a = setup();
    a.worker.say({ type: 'syntax', line: 2, column: 5, message: 'Line 2, column 5: no.' });
    expect(a.log).toEqual(['syntax 2:5 Line 2, column 5: no.']);
    expect(a.worker.terminated).toBe(true);
    const b = setup();
    b.worker.say({ type: 'fault' });
    expect(b.log).toEqual(['stopped null fault']);
    const c = setup();
    c.worker.say({ type: 'start', index: 0 });
    c.worker.fail();
    expect(c.log).toEqual(['start 0', 'stopped 0 fault']);
    expect(c.clock.pending).toBe(0);
  });

  it('cancel ends the worker without a word (a change of person, another route)', () => {
    const { worker, log, run } = setup();
    worker.say({ type: 'start', index: 0 });
    run.cancel();
    expect(worker.terminated).toBe(true);
    expect(log).toEqual(['start 0']);
  });

  it('the real clock is the default: the backstop fires with timers', () => {
    vi.useFakeTimers();
    try {
      const worker = new FakeWorker();
      const log: string[] = [];
      new RuleRun('x', [], { syntax: () => undefined, start: () => undefined, result: () => undefined, end: () => undefined, stopped: (i, why) => log.push(`${i} ${why}`) }, { worker: () => worker });
      worker.say({ type: 'start', index: 3 });
      vi.advanceTimersByTime(BACKSTOP_MS);
      expect(log).toEqual(['3 backstop']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('AC-66: the worker’s own code', () => {
  it('parses, runs each paragraph and reports each start, result and time, then the end; a refusal is a syntax message', async () => {
    const posted: WorkerMessage[] = [];
    const listeners: ((e: MessageEvent) => void)[] = [];
    const fakeSelf = { postMessage: (m: WorkerMessage) => posted.push(m), addEventListener: (_t: string, f: (e: MessageEvent) => void) => listeners.push(f) };
    vi.stubGlobal('self', fakeSelf);
    try {
      vi.resetModules();
      await import('../src/rules/worker');
      // R5.2-2: the loaded script's first message is `ready`, before any run is asked for.
      expect(posted).toEqual([{ type: 'ready' }]);
      posted.length = 0;
      const send = (data: unknown) => listeners.forEach((f) => f({ data } as MessageEvent));
      send({ type: 'run', source: STARTER_RULE, paragraphs: RULE_PARAGRAPHS.slice(0, 2).map((p) => p.scoring), limit: STEP_LIMIT });
      expect(posted.map((m) => m.type)).toEqual(['start', 'done', 'start', 'done', 'end']);
      const d = posted[1] as Extract<WorkerMessage, { type: 'done' }>;
      expect(d.result).toMatchObject({ ok: true, total: RULE_PARAGRAPHS[0].greedy });
      expect(d.ms).toBeGreaterThanOrEqual(0);
      posted.length = 0;
      send({ type: 'run', source: 'function breakLines(p) { return this; }', paragraphs: [], limit: 1 });
      expect(posted).toEqual([{ type: 'syntax', line: 1, column: 33, message: 'Line 1, column 33: `this` is not part of the rule language.' }]);
      posted.length = 0;
      send({ type: 'other' });
      send(null);
      expect(posted).toEqual([]);
      // A paragraph the interpreter cannot handle (no paragraph data) is that paragraph's failure, not the worker's.
      send({ type: 'run', source: STARTER_RULE, paragraphs: [null], limit: STEP_LIMIT });
      expect(posted.map((m) => m.type)).toEqual(['start', 'done', 'end']);
      expect((posted[1] as Extract<WorkerMessage, { type: 'done' }>).result).toMatchObject({ ok: false, kind: 'error', message: 'The run failed in this browser.' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
