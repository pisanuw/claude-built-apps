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

export function workerRunner(makeWorker: () => WorkerLike = defaultWorker): RunMatch {
  return (req, onProgress) => {
    let settle: (r: RunResult | { type: 'cancelled' }) => void = () => {};
    const done = new Promise<RunResult | { type: 'cancelled' }>((resolve) => (settle = resolve));
    let w: WorkerLike | null = null;
    const finish = (r: RunResult | { type: 'cancelled' }) => {
      w?.terminate();
      w = null;
      settle(r);
    };
    try {
      w = makeWorker();
      w.onmessage = (e) => {
        const a = e.data;
        if (a.type === 'progress') onProgress?.(a.tick);
        else finish(a);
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
