/**
 * AC-66: the page's side of a run. The worker and the clock are fakes: a paragraph that takes more than the backstop's
 * 10 seconds (on the fake clock) ends the worker, says the run was stopped on this device and gives that paragraph no
 * score; "Stop" ends the worker at once; a syntax refusal and a fault of the worker are said; nothing the worker sends
 * after the end is taken. The real worker's code runs in Node through the same messages.
 */
import { describe, expect, it, vi } from 'vitest';
import { RuleRun, type Clock, type RunEvents, type WorkerLike } from '../src/rules/runner';
import type { RunRequest, WorkerMessage } from '../src/rules/protocol';
import { BACKSTOP_MS, STEP_LIMIT } from '../src/rules/limits';
import { RULE_PARAGRAPHS } from '../src/levels/world4';
import { STARTER_RULE } from '../src/rules/starter';

class FakeWorker implements WorkerLike {
  sent: RunRequest[] = [];
  terminated = false;
  private onMessage: ((e: MessageEvent<WorkerMessage>) => void)[] = [];
  private onError: ((e: Event) => void)[] = [];
  postMessage(m: RunRequest) {
    this.sent.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  addEventListener(type: 'message' | 'error', f: (e: never) => void) {
    if (type === 'message') this.onMessage.push(f as (e: MessageEvent<WorkerMessage>) => void);
    else this.onError.push(f as (e: Event) => void);
  }
  say(m: WorkerMessage) {
    for (const f of this.onMessage) f({ data: m } as MessageEvent<WorkerMessage>);
  }
  fail() {
    for (const f of this.onError) f(new Event('error'));
  }
}

/** A clock the test moves by hand. */
class FakeClock implements Clock {
  now = 0;
  private timers = new Map<number, { at: number; f: () => void }>();
  private next = 1;
  setTimeout(f: () => void, ms: number) {
    const id = this.next++;
    this.timers.set(id, { at: this.now + ms, f });
    return id;
  }
  clearTimeout(id: unknown) {
    this.timers.delete(id as number);
  }
  advance(ms: number) {
    this.now += ms;
    for (const [id, t] of [...this.timers]) if (t.at <= this.now) {
      this.timers.delete(id);
      t.f();
    }
  }
  get pending() {
    return this.timers.size;
  }
}

function setup(backstopMs?: number) {
  const worker = new FakeWorker();
  const clock = new FakeClock();
  const log: string[] = [];
  const events: RunEvents = {
    syntax: (l, c, m) => log.push(`syntax ${l}:${c} ${m}`),
    start: (i) => log.push(`start ${i}`),
    result: (i, r) => log.push(`result ${i} ${r.ok ? r.total : r.kind}`),
    end: () => log.push('end'),
    stopped: (i, why) => log.push(`stopped ${i} ${why}`),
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
    expect(log).toEqual(['start 0', 'result 0 7', 'start 1', 'stopped 1 backstop']);
    // Anything the worker sent after that is not taken.
    worker.say(done(1));
    worker.say({ type: 'end' });
    expect(log.at(-1)).toBe('stopped 1 backstop');
    expect(clock.pending).toBe(0);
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
