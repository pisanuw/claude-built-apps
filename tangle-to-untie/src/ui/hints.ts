/**
 * Asking for a hint (AC-31 to AC-33; SPEC.md section 5.5): the search runs in a Web Worker, so the page still answers
 * while it looks. A request can be cancelled: its worker is stopped and its answer, if one still comes, is dropped.
 */
import type { Diagram } from '../engine/engine';
import { hintFor, LIMIT, lineOf, type Hint } from '../engine/search';

export interface HintRequest {
  /** The puzzle's start, and the line of play from it: the hint is for its last position (AC-33 looks back along it). */
  start: Diagram;
  tokens: readonly string[];
  limit: number;
}

export interface Asked {
  /** The hint, or null when the search could not run (the worker failed). Never settles once cancelled. */
  answer: Promise<Hint | null>;
  cancel(): void;
}

export interface Hinter {
  ask(request: HintRequest): Asked;
}

/** What the worker does with a request. */
export function answer(request: HintRequest): Hint {
  const line = lineOf(request.start, request.tokens);
  if (!line) return { back: 0, way: null };
  return hintFor(line, request.limit || LIMIT);
}

/** The search in a Web Worker: one worker at a time, stopped (and made again on the next ask) when a hint is cancelled. */
export function workerHinter(make: () => Worker): Hinter {
  let worker: Worker | null = null;
  let next = 0;
  return {
    ask(request) {
      const id = ++next;
      const w = (worker ??= make());
      let live = true;
      const answer = new Promise<Hint | null>((resolve) => {
        const done = (hint: Hint | null) => {
          w.removeEventListener('message', onMessage);
          w.removeEventListener('error', onError);
          if (live) resolve(hint);
        };
        const onMessage = (e: MessageEvent) => {
          const data = e.data as { id: number; hint: Hint };
          if (data.id === id) done(data.hint);
        };
        const onError = () => {
          if (worker === w) worker = null;
          w.terminate();
          done(null);
        };
        w.addEventListener('message', onMessage);
        w.addEventListener('error', onError);
      });
      w.postMessage({ id, start: { theta: [...request.start.theta], outer: request.start.outer }, tokens: [...request.tokens], limit: request.limit });
      return {
        answer,
        cancel() {
          if (!live) return;
          live = false;
          if (worker === w) worker = null;
          w.terminate();
        },
      };
    },
  };
}

/** The search on the page itself, after the current task (where there is no Worker: tests, old browsers). */
export function localHinter(): Hinter {
  return {
    ask(request) {
      let live = true;
      const result = new Promise<Hint | null>((resolve) => {
        setTimeout(() => {
          if (live) resolve(answer(request));
        }, 0);
      });
      return {
        answer: result,
        cancel() {
          live = false;
        },
      };
    },
  };
}

/** The page's hinter: a Web Worker where there is one. */
export function defaultHinter(): Hinter {
  if (typeof Worker === 'undefined') return localHinter();
  return workerHinter(() => new Worker(new URL('./hint.worker.ts', import.meta.url), { type: 'module' }));
}
