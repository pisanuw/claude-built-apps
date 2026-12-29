/**
 * The referee off the page's thread (SPEC AC-35, AC-37): a Web Worker judges one program; the page shows
 * "Checking..." and can cancel. A worker that has not answered within JUDGE_MS (10 seconds) is ended and its program
 * treated as one the referee cannot prove, as is a worker that fails while judging. A browser with no Worker judges in
 * the page, and so does a page whose worker cannot start (its script cannot be fetched with the network gone): the
 * referee is in the main script too (acceptance/m6.md, observation 1; D-83).
 */
import { checkProgram, type Program } from '../core/program';
import { judge as judgeHere, type Verdict } from '../core/referee';
import { defaultSchedule, type Schedule } from './run';

export const JUDGE_MS = 10_000;

export type Judged = { kind: 'verdict'; verdict: Verdict } | { kind: 'timeout' } | { kind: 'failed' } | { kind: 'cancelled' };

/** One judging: its outcome, and a way to end it (the outcome is then `cancelled`). */
export interface Judging {
  result: Promise<Judged>;
  cancel(): void;
}

export type Judge = (p: Program) => Judging;

/**
 * What a worker answers: that it has started (sent once, when its script has loaded), then the verdict, or that the
 * program was not one (it is checked again there).
 */
export type WorkerAnswer = { ready: true } | { verdict: Verdict } | { invalid: string };

/** The worker's side: the answer to one program. */
export function answer(p: unknown): WorkerAnswer {
  const problem = checkProgram(p);
  return problem ? { invalid: problem } : { verdict: judgeHere(p as Program) };
}

/** The parts of a Worker used here, so a test can give a double. */
export interface WorkerLike {
  postMessage(p: Program): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<WorkerAnswer>) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

const realWorker = (): WorkerLike => new Worker(new URL('./referee.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

/**
 * Judges in a fresh worker for each program, with the 10-second limit. A worker that fails before it says it has
 * started, or that cannot be made, gives the program to the page's referee instead.
 */
export function workerJudge(make: () => WorkerLike = realWorker, timer: Schedule = defaultSchedule, limit = JUDGE_MS): Judge {
  return (p) => {
    let settle!: (j: Judged) => void;
    const result = new Promise<Judged>((resolve) => (settle = resolve));
    let done = false;
    let started = false;
    let w: WorkerLike | null = null;
    let stopTimer = () => undefined as void;
    let stopPage = () => undefined as void;
    const end = (j: Judged) => {
      if (done) return;
      done = true;
      stopTimer();
      stopPage();
      w?.terminate();
      settle(j);
    };
    const inPage = () => {
      stopTimer();
      w?.terminate();
      w = null;
      const here = pageJudge(p);
      stopPage = here.cancel;
      void here.result.then(end);
    };
    try {
      w = make();
      w.onmessage = (e) => {
        if ('ready' in e.data) started = true;
        else end('verdict' in e.data ? { kind: 'verdict', verdict: e.data.verdict } : { kind: 'failed' });
      };
      w.onerror = () => (started ? end({ kind: 'failed' }) : inPage());
      stopTimer = timer(() => end({ kind: 'timeout' }), limit);
      w.postMessage(p);
    } catch {
      inPage();
    }
    return { result, cancel: () => end({ kind: 'cancelled' }) };
  };
}

/** Judges in the page (no worker, no limit), for a browser without Worker. */
export const pageJudge: Judge = (p) => {
  let cancelled = false;
  const result = Promise.resolve().then((): Judged => {
    if (cancelled) return { kind: 'cancelled' };
    const a = answer(p);
    return 'verdict' in a ? { kind: 'verdict', verdict: a.verdict } : { kind: 'failed' };
  });
  return { result, cancel: () => void (cancelled = true) };
};

/** The judge a page uses: a worker where the browser has one. */
export const defaultJudge = (): Judge => (typeof Worker === 'function' ? workerJudge() : pageJudge);
