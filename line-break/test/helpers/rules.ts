/** Fakes for World 4's runs in the tests: a worker that says what the test tells it to, and a clock moved by hand. */
import type { Clock, WorkerLike } from '../../src/rules/runner';
import type { RunRequest, WorkerMessage } from '../../src/rules/protocol';

export class FakeWorker implements WorkerLike {
  sent: RunRequest[] = [];
  terminated = false;
  /** Says `ready` when the run is posted, as a loaded script does (R5.2-2); false for a script still loading. */
  constructor(private readonly autoReady = true) {}
  private onMessage: ((e: MessageEvent<WorkerMessage>) => void)[] = [];
  private onError: ((e: Event) => void)[] = [];
  postMessage(m: RunRequest) {
    this.sent.push(m);
    if (this.autoReady) this.say({ type: 'ready' });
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
export class FakeClock implements Clock {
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
