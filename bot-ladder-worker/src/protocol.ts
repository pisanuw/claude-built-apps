/** Between the host and a play's worker thread. */
import type { MatchOptions } from '../../bot-ladder/src/core/index.ts';

/** The match as the thread plays it: everything but the callbacks. */
export type MatchSpec = Omit<MatchOptions, 'onTick' | 'onCall' | 'callClock'>;

export type ThreadRequest =
  | { kind: 'match'; match: MatchSpec; clock: SharedArrayBuffer }
  | { kind: 'self-test'; clock: SharedArrayBuffer }
  /** Loads one side's bot of the match alone, under the same rules (R4.2-3, D-123): the answer is a LoadAnswer. */
  | { kind: 'load'; match: MatchSpec; side: 0 | 1; clock: SharedArrayBuffer };

/** Whether a bot loads: its source's evaluation and its `onStart`, as the match would run them. */
export type LoadAnswer = { ok: true } | { ok: false; status: string };

/**
 * The shared clock's slots (a Float64Array), written by the thread only: the running side (-1 between calls), its
 * kind (0 load, 1 tick), its start (ms since the epoch), each bot's finished calls summed, and each bot's longest tick.
 * A call shorter than the host's poll is still counted, since the thread sums the calls itself. CR-17 (D-92): the
 * thread's kernel id (0 until the thread writes it, -1 when its CPU time cannot be read), the thread's CPU time at the
 * running call's start (ms), and each bot's longest tick in CPU time.
 */
export const CLOCK = { side: 0, kind: 1, start: 2, sum0: 3, sum1: 4, longest0: 5, longest1: 6, tid: 7, cpuStart: 8, longestCpu0: 9, longestCpu1: 10 } as const;
export const CLOCK_SLOTS = 11;
