/**
 * The run (SPEC AC-10): after the bet is settled, the turn number and the jars update until the result, within 6
 * seconds of page time for any program; "Skip to the result" ends it at once. With `prefers-reduced-motion: reduce`
 * the page does not call this at all. The frames are chosen here; the page draws them.
 */
import { run as runProgram, type Position } from '../core/interpret';
import type { Program } from '../core/program';
import type { Verdict } from '../core/referee';

/** At most this many frames, so a long run is shown in steps. */
export const MAX_FRAMES = 120;
/** The whole run takes at most about this long (page time). */
export const RUN_MS = 4500;
/** Turns shown of a program that never stops (its result needs no more). */
export const NEVER_TURNS = 40;

/** The last turn the run shows: the stop, the second of the two equal turns, or a few turns of one that never stops. */
export function lastTurnShown(v: Verdict): number {
  switch (v.kind) {
    case 'stops':
      return v.turns;
    case 'circle':
      return v.second;
    default:
      return Math.min(NEVER_TURNS, v.lastTurn);
  }
}

/** The turns shown, in order, ending on the last one. */
export function frames(last: number): number[] {
  if (last <= 0) return [];
  const step = Math.ceil(last / MAX_FRAMES);
  const out: number[] = [];
  for (let t = step; t < last; t += step) out.push(t);
  out.push(last);
  return out;
}

/** The time between two frames: the whole run in RUN_MS, each frame between 30 and 300 ms. */
export const frameMs = (count: number): number => Math.min(300, Math.max(30, Math.floor(RUN_MS / Math.max(1, count))));

export type Schedule = (fn: () => void, ms: number) => () => void;

export const defaultSchedule: Schedule = (fn, ms) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

export interface RunPlayer {
  /** Ends the run now and calls `onDone`. */
  skip(): void;
  /** Stops the run without calling `onDone`. */
  cancel(): void;
}

/**
 * Plays the run of `p`: `onFrame(turn, position, lineThatRan)` for each frame, then `onDone()`. The positions come
 * from the interpreter, so the run shows exactly what the referee judged.
 */
export function playRun(
  p: Program,
  v: Verdict,
  schedule: Schedule,
  onFrame: (turn: number, pos: Position, line: number) => void,
  onDone: () => void,
): RunPlayer {
  const last = lastTurnShown(v);
  const r = runProgram(p, last);
  const shown = frames(Math.min(last, r.positions.length - 1));
  const ms = frameMs(shown.length);
  let k = 0;
  let cancelTimer: (() => void) | null = null;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    cancelTimer?.();
    onDone();
  };
  const tick = () => {
    if (k >= shown.length) return finish();
    const t = shown[k++];
    onFrame(t, r.positions[t], r.lines[t - 1]);
    cancelTimer = schedule(tick, ms);
  };
  cancelTimer = schedule(tick, ms);
  return {
    // A skipped run still ends on its last frame, so the jars beside the result are the run's end (R1b.1-1).
    skip: () => {
      if (finished) return;
      const t = shown[shown.length - 1];
      if (t !== undefined && k < shown.length) onFrame(t, r.positions[t], r.lines[t - 1]);
      finish();
    },
    cancel: () => {
      finished = true;
      cancelTimer?.();
    },
  };
}
