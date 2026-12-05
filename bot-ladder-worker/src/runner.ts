/**
 * One play of a match on the hub (AC-46): the match runs in a worker thread, and the host reads the thread's
 * shared clock every `pollMs`. At the first tick past `tickBoundMs`, load past `loadBoundMs`, or at the backstop,
 * the host terminates the thread and the play is void; otherwise the thread's outcome is the play's. Time decides
 * only that: the outcome of a play that is not void is the match's own (AC-42).
 */
import { Worker } from 'node:worker_threads';
import type { MatchOutcome } from '../../bot-ladder/src/core/index.ts';
import { TIME_RULES, type TimeRules } from './limits.ts';
import { CLOCK, CLOCK_SLOTS, type MatchSpec, type ThreadRequest } from './protocol.ts';
import { Watch, type Side, type Stop } from './watch.ts';

export const THREAD_URL = new URL('./thread.ts', import.meta.url);
/** The thread's own heap limits (MB): far above a match's needs, far under the hub's 512 MB (R3b.1-3, D-78). */
export const THREAD_LIMITS = { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16 };

export type PlayResult =
  | { kind: 'done'; outcome: MatchOutcome; callMs: [number, number]; longestTickMs: [number, number]; wallMs: number }
  | { kind: 'void'; stop: Stop }
  | { kind: 'failed'; message: string };

/** Plays one match once. The runner's own is `threadPlayer`; tests give stubs (AC-46's stub sandboxes). */
export type Player = (match: MatchSpec) => Promise<PlayResult>;

export interface ThreadOptions {
  rules?: TimeRules;
  now?: () => number;
  /** For tests: sees each thread as it starts. */
  onThread?: (w: Worker) => void;
  /** For tests: a thread entry of their own (AC-97's build with a charge turned off). */
  threadUrl?: URL;
}

/** Runs a request in a thread and watches it; resolves with the thread's answer, or the stop that ended it. */
export function runThread(request: (clock: SharedArrayBuffer) => ThreadRequest, opts: ThreadOptions = {}): Promise<{ answer: unknown; watch: Watch } | { stop: Stop }> {
  const rules = opts.rules ?? TIME_RULES;
  const now = opts.now ?? (() => performance.timeOrigin + performance.now());
  const sab = new SharedArrayBuffer(CLOCK_SLOTS * 8);
  const clock = new Float64Array(sab);
  clock[CLOCK.side] = -1;
  const watch = new Watch(rules);
  return new Promise((resolve, reject) => {
    // No environment: the thread runs strangers' code, and the hub's env holds every app's secrets (R3b.1-3). A heap
    // limit of its own, so a thread that grew would be stopped by V8, not the whole hub by the container's limit.
    const worker = new Worker(opts.threadUrl ?? THREAD_URL, { workerData: request(sab), env: {}, resourceLimits: THREAD_LIMITS });
    opts.onThread?.(worker);
    watch.start(now());
    let settled = false;
    const finish = (f: () => void) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      f();
    };
    const read = () => {
      const side = clock[CLOCK.side];
      watch.observe(side === 0 || side === 1 ? (side as Side) : null, clock[CLOCK.kind] === 0 ? 'load' : 'tick', clock[CLOCK.start], [clock[CLOCK.sum0], clock[CLOCK.sum1]], [clock[CLOCK.longest0], clock[CLOCK.longest1]]);
    };
    const timer = setInterval(() => {
      read();
      const stop = watch.check(now());
      if (stop) finish(() => void worker.terminate().then(() => resolve({ stop })));
    }, rules.pollMs);
    worker.once('message', (m: { ok: boolean; out?: unknown; message?: string }) => {
      read();
      // Resolved once the thread has exited, so the round frees the hub's lock only then (S3-2, R3b.1-4 (3)).
      finish(() => void worker.terminate().then(() => {
        if (m.ok) resolve({ answer: m.out, watch });
        else reject(new Error(m.message ?? 'the match thread failed'));
      }));
    });
    // An uncaught throw or ERR_WORKER_OUT_OF_MEMORY: 'error' comes before 'exit', so this path waits for the exit too
    // (S3-2 on every path, R3b.2-3 (3)).
    worker.once('error', (e) => finish(() => void worker.terminate().then(() => reject(e))));
    worker.once('exit', (code) => finish(() => reject(new Error(`the match thread exited (${code})`))));
  });
}

export function threadPlayer(opts: ThreadOptions = {}): Player {
  const now = opts.now ?? (() => performance.timeOrigin + performance.now());
  return async (match) => {
    const t0 = now();
    try {
      const r = await runThread((clock) => ({ kind: 'match', match, clock }), opts);
      if ('stop' in r) return { kind: 'void', stop: r.stop };
      const t1 = now();
      return { kind: 'done', outcome: r.answer as MatchOutcome, callMs: r.watch.callMs(t1), longestTickMs: [r.watch.longest[0], r.watch.longest[1]], wallMs: t1 - t0 };
    } catch (e) {
      return { kind: 'failed', message: e instanceof Error ? e.message : String(e) };
    }
  };
}
