/**
 * The page's side of a run (AC-66): it starts the rule's worker, passes on what each paragraph gave, and ends the
 * worker on "Stop" or when one paragraph takes more than the backstop's 10 seconds (5 times the 2 seconds the step
 * limit stands for), against a fault in the interpreter: that paragraph then gets no score, and the run says it was
 * stopped on this device. The worker and the clock are passed in, so the tests use fakes.
 */
import type { PenaltyLevel } from '../core/penalties';
import { BACKSTOP_MS, LOAD_MS, STEP_LIMIT } from './limits';
import type { ParagraphResult } from './run';
import type { RunRequest, WorkerMessage } from './protocol';

/** The part of a Worker a run uses. */
export interface WorkerLike {
  postMessage(m: RunRequest): void;
  terminate(): void;
  addEventListener(type: 'message', f: (e: MessageEvent<WorkerMessage>) => void): void;
  addEventListener(type: 'error', f: (e: Event) => void): void;
}

export interface Clock {
  setTimeout(f: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export const realClock: Clock = {
  setTimeout: (f, ms) => setTimeout(f, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export const makeWorker = (): WorkerLike => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

export interface RunEvents {
  /** The rule could not be read (the worker's parse, the same as the page's). */
  syntax(line: number, column: number, message: string): void;
  start(index: number): void;
  result(index: number, result: ParagraphResult): void;
  /** Every paragraph has its result. */
  end(): void;
  /**
   * The run was ended: by "Stop", by the backstop on paragraph `index` (or, with `index` null, before the paragraph
   * after the `done` ones started), by a fault of the worker, or because its script did not load (`load`).
   */
  stopped(index: number | null, why: StopWhy, done: number): void;
  /** The worker's script has loaded (R5.2-2). */
  ready?(): void;
}

/** `load`: the script did not load in time; `unloaded`: it failed to load (offline, or not found), R6.2-2. */
export type StopWhy = 'stop' | 'backstop' | 'fault' | 'load' | 'unloaded';

export interface RunOptions {
  readonly worker?: () => WorkerLike;
  readonly clock?: Clock;
  readonly backstopMs?: number;
  readonly loadMs?: number;
  readonly limit?: number;
}

export class RuleRun {
  private worker: WorkerLike | null;
  private timer: unknown = null;
  private current: number | null = null;
  private over = false;
  private loaded = false;
  private done = 0;
  private readonly clock: Clock;
  private readonly backstopMs: number;

  constructor(source: string, paragraphs: readonly PenaltyLevel[], private readonly events: RunEvents, opts: RunOptions = {}) {
    this.clock = opts.clock ?? realClock;
    this.backstopMs = opts.backstopMs ?? BACKSTOP_MS;
    const w = (opts.worker ?? makeWorker)();
    this.worker = w;
    // Until the worker says it is ready, its script may still be loading: a longer wait, with its own words (R5.2-2).
    // From then the backstop runs, before each paragraph and between them too (R5.1-12).
    this.timer = this.clock.setTimeout(() => this.end('load'), opts.loadMs ?? LOAD_MS);
    w.addEventListener('message', (e: MessageEvent<WorkerMessage>) => this.onMessage(e.data));
    // An error before `ready` is the script failing to load, not a fault of the run (R6.2-2, D-163).
    w.addEventListener('error', () => this.end(this.loaded ? 'fault' : 'unloaded'));
    w.postMessage({ type: 'run', source, paragraphs, limit: opts.limit ?? STEP_LIMIT });
  }

  /** Whether the run is still going. */
  get running(): boolean {
    return !this.over;
  }

  /** (Re)starts the backstop's time. */
  private arm(): void {
    this.clearTimer();
    this.timer = this.clock.setTimeout(() => this.end('backstop'), this.backstopMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  private onMessage(m: WorkerMessage): void {
    if (this.over) return;
    if (!this.loaded && m.type !== 'ready') this.onLoaded();
    switch (m.type) {
      case 'ready':
        if (!this.loaded) this.onLoaded();
        return;
      case 'syntax':
        this.finish();
        this.events.syntax(m.line, m.column, m.message);
        return;
      case 'fault':
        this.end('fault');
        return;
      case 'start':
        this.current = m.index;
        this.arm();
        this.events.start(m.index);
        return;
      case 'done':
        this.current = null;
        this.done++;
        this.arm();
        this.events.result(m.index, m.result);
        return;
      case 'end':
        this.finish();
        this.events.end();
        return;
    }
  }

  private onLoaded(): void {
    this.loaded = true;
    this.arm();
    this.events.ready?.();
  }

  /** Ends the worker and the timer; nothing more is reported. */
  private finish(): void {
    this.over = true;
    this.clearTimer();
    this.worker?.terminate();
    this.worker = null;
  }

  private end(why: StopWhy): void {
    if (this.over) return;
    const index = this.current;
    this.finish();
    this.events.stopped(index, why, this.done);
  }

  /** "Stop": ends the worker at once. */
  stop(): void {
    this.end('stop');
  }

  /** Ends the worker without a word (the screen is going: a change of person, another route). */
  cancel(): void {
    this.finish();
  }
}
