/**
 * Runs a practice match in a Web Worker of its own: a fresh worker for each
 * run (a fresh interpreter memory), ended when the match is done or cancelled.
 */
import type { RunAnswer, RunRequest, RunResult } from '../worker/protocol.ts';

export interface RunHandle {
  done: Promise<RunResult | { type: 'cancelled' }>;
  cancel(): void;
}

export type RunMatch = (req: Omit<RunRequest, 'type'>, onProgress?: (tick: number) => void) => RunHandle;

export interface WorkerLike {
  postMessage(m: unknown): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<RunAnswer>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

export function defaultWorker(): WorkerLike {
  return new Worker(new URL('../worker/match.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}

/** How long the page waits for the next 100 ticks before it ends the worker (the worker reports every 100 ticks). */
export const STALL_MS = 15_000;
export const STALL_TEXT =
  'The match was stopped: your bot ran for 15 seconds without finishing the next 100 ticks. Something in it takes a long time without using its time budget, such as a built-in function called on something very large.';

/**
 * How long the page waits for the worker's 'ready' (its script and the interpreter downloaded and compiled,
 * about 320 KB over the wire). The bot has not run yet, so this limit has words of its own (R1.2-1).
 */
export const LOAD_MS = 120_000;
export const LOAD_TEXT =
  'The match could not start: the program that runs bots did not finish downloading in 2 minutes. Check your connection and press Run again.';

export interface Timers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (id: unknown) => void;
}

const REAL_TIMERS: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/**
 * A watchdog, not a rule of the game: the sandbox's fuel stops every loop it can see, and a built-in it
 * cannot see that runs for long makes the page say so instead of "Running the match..." for ever (D-16).
 * Its 15 seconds start at the worker's 'ready', after the download, and again at each progress report;
 * before 'ready' only the download's own, longer limit runs (R1.2-1).
 */
export function workerRunner(makeWorker: () => WorkerLike = defaultWorker, timers: Timers = REAL_TIMERS, stallMs = STALL_MS, loadMs = LOAD_MS): RunMatch {
  return (req, onProgress) => {
    let settle: (r: RunResult | { type: 'cancelled' }) => void = () => {};
    const done = new Promise<RunResult | { type: 'cancelled' }>((resolve) => (settle = resolve));
    let w: WorkerLike | null = null;
    let timer: unknown = null;
    const finish = (r: RunResult | { type: 'cancelled' }) => {
      if (timer !== null) timers.clear(timer);
      timer = null;
      w?.terminate();
      w = null;
      settle(r);
    };
    const watch = (ms: number, message: string) => {
      if (timer !== null) timers.clear(timer);
      timer = timers.set(() => {
        timer = null;
        finish({ type: 'failed', message });
      }, ms);
    };
    try {
      w = makeWorker();
      watch(loadMs, LOAD_TEXT);
      w.onmessage = (e) => {
        const a = e.data;
        if (a.type === 'ready') watch(stallMs, STALL_TEXT);
        else if (a.type === 'progress') {
          watch(stallMs, STALL_TEXT);
          onProgress?.(a.tick);
        } else finish(a);
      };
      w.onerror = (e) => {
        e.preventDefault?.();
        finish({ type: 'failed', message: 'The sandbox could not start in this browser.' });
      };
      w.postMessage({ type: 'run', ...req });
    } catch {
      finish({ type: 'failed', message: 'The sandbox could not start in this browser.' });
    }
    return { done, cancel: () => finish({ type: 'cancelled' }) };
  };
}
